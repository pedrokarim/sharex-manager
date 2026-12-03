/**
 * Voix de synthèse des chapitres, sur le serveur.
 *
 * Le son d'une zone est rangé dans `data/voices/` sous l'empreinte de sa clé
 * (voix, débit, intonation, texte), avec à côté un petit fichier JSON qui
 * garde sa durée et l'instant de chaque mot. La même phrase lue par la même
 * voix ne part donc jamais deux fois chez un fournisseur, même d'un chapitre
 * à l'autre.
 *
 * La génération d'un chapitre tourne dans le registre commun des tâches
 * (`@/lib/jobs/server`) : elle continue sans l'onglet et se suit depuis la
 * planche du chapitre, comme la traduction.
 */

import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { startJob, type JobContext, type JobRecord } from "@/lib/jobs/server";
import { isKnownVoice, synthesizeToFile } from "@/modules/clip-studio/lib/tts";
import { createJob, failJob, finishVoices, type ChapterJob, type PageJob } from "../chapter-job-state";
import { attachVoices, requireChapter, requireFolder, requirePage } from "./library";
import { dataRoot } from "../store";
import { boundsOf, type ChapterReading, type RegionKind, type RegionVoice, type ScanChapter, type ScanPage, type ScanRegion, type VoiceCast, type VoiceRole } from "../types";
import { VOICES_AREA, VOICE_FILE_PATTERN, castOf, isSpoken, isVoiceFresh, roleFor, speakerName, speechText, voiceCacheKey, voiceUrl } from "../voice";

export const MODULE = "scan-studio";
export const VOICES_KIND = "chapter-voices";

/** Synthèses en même temps : les voix en ligne répondent en parallèle, Piper les prend de toute façon une par une. */
const PARALLEL = 3;
/** Échecs de suite avec la même raison : la source ne répond plus, inutile d'insister. */
const FAILURE_STREAK = 4;

const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : "Erreur inconnue.");
const count = (value: number, one: string, many: string) => `${value} ${value < 2 ? one : many}`;

// ─── Sons rangés ─────────────────────────────────────────────────

const voicesDir = () => path.join(/* turbopackIgnore: true */ dataRoot(), VOICES_AREA);

function fileFor(role: VoiceRole, text: string): string {
  return `${createHash("sha256").update(voiceCacheKey(role, text)).digest("hex").slice(0, 32)}.mp3`;
}

const sidecarOf = (file: string) => path.join(voicesDir(), file.replace(/\.mp3$/, ".json"));

/** Le son et son minutage, s'ils sont déjà rangés. */
function readCached(file: string): { durationMs: number; words: RegionVoice["words"] } | null {
  if (!VOICE_FILE_PATTERN.test(file) || !fs.existsSync(path.join(voicesDir(), file))) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(sidecarOf(file), "utf-8")) as { durationMs?: unknown; words?: unknown };
    if (typeof parsed.durationMs !== "number" || !Array.isArray(parsed.words)) return null;
    return { durationMs: parsed.durationMs, words: parsed.words as RegionVoice["words"] };
  } catch {
    return null;
  }
}

const pending = new Map<string, Promise<RegionVoice>>();

/**
 * La voix d'un texte : reprise du rangement si elle y est, synthétisée sinon.
 * `fresh` refait la prise même si elle existe (une voix locale expressive ne
 * dit jamais deux fois la phrase de la même façon).
 */
export function voiceFor(role: VoiceRole, text: string, options: { fresh?: boolean } = {}): Promise<RegionVoice & { cached: boolean }> {
  const file = fileFor(role, text);
  const base = { file, text, voice: role.voice, speed: role.speed, ...(role.tone ? { tone: role.tone } : {}) };
  const cached = options.fresh ? null : readCached(file);
  // La date du fichier : l'adresse du son (`?v=`) ne change que si le son change.
  if (cached) return Promise.resolve({ ...base, ...cached, at: Math.round(fs.statSync(path.join(voicesDir(), file)).mtimeMs), cached: true });
  const running = pending.get(file);
  if (running) return running.then((voice) => ({ ...voice, cached: false }));
  if (!isKnownVoice(role.voice)) return Promise.reject(new Error("Cette voix n’est pas disponible sur ce serveur : choisissez-en une autre dans les voix du dossier."));
  const task = (async () => {
    const output = path.join(voicesDir(), file);
    const speech = await synthesizeToFile({ text, voice: role.voice, speed: role.speed, tone: role.tone, feature: "Lecture à voix haute" }, output);
    const words = speech.words.map((word) => ({ text: word.text, startMs: Math.round(word.startMs), endMs: Math.round(word.endMs) }));
    fs.writeFileSync(sidecarOf(file), JSON.stringify({ durationMs: speech.durationMs, words }));
    return { ...base, durationMs: speech.durationMs, words, at: Date.now() };
  })().finally(() => pending.delete(file));
  pending.set(file, task);
  return task.then((voice) => ({ ...voice, cached: false }));
}

// shortcut: les sons d'une zone supprimée ou retraduite restent dans data/voices, faire le ménage quand le dossier dépasse quelques centaines de Mo.

function chapterCast(chapter: ScanChapter): VoiceCast {
  return castOf(requireFolder(chapter.folderId), chapter.settings.targetLanguage);
}

// ─── Une zone de l'atelier ───────────────────────────────────────

export interface ZoneVoiceRequest {
  chapterId: string;
  /** Traduction telle qu'elle est dans l'atelier, enregistrée ou non. */
  text: string;
  kind: RegionKind;
  speaker?: string;
  fresh?: boolean;
  /** Zone de la page enregistrée : la voix s'y pose si son texte enregistré est le même. */
  pageId?: string;
  regionId?: string;
}

/**
 * Voix d'une zone ouverte dans l'atelier. Elle se pose dans la page
 * enregistrée quand la zone y a déjà ce texte, sans toucher à sa date (le
 * rendu reste à jour) ; sinon elle reste rangée, et la génération du chapitre
 * la reprendra sans rien redemander.
 */
export async function speakZone(request: ZoneVoiceRequest): Promise<{ voice: RegionVoice; url: string; cached: boolean }> {
  const chapter = requireChapter(request.chapterId);
  const text = speechText(request.text);
  if (!text) throw new Error("Rien à lire : la zone n’a pas de traduction.");
  const role = roleFor({ kind: request.kind, speaker: request.speaker }, chapterCast(chapter));
  const { cached, ...voice } = await voiceFor(role, text, { fresh: request.fresh });
  if (request.pageId && request.regionId && chapter.pageIds.includes(request.pageId)) {
    try {
      attachVoices(request.pageId, new Map([[request.regionId, voice]]));
    } catch {
      // La page a disparu entre-temps : la voix reste rangée, c'est tout.
    }
  }
  return { voice, url: `${voiceUrl(voice.file)}?v=${voice.at}`, cached };
}

// ─── Lecture dans la visionneuse ─────────────────────────────────

/** Les zones de chaque page à lire à voix haute, dans l'ordre, avec leur voix quand elle est prête. */
export function chapterReading(chapterId: string): ChapterReading {
  const chapter = requireChapter(chapterId);
  const cast = chapterCast(chapter);
  const reading: ChapterReading = { pages: [], zones: 0, voiced: 0, language: chapter.settings.targetLanguage };
  for (const pageId of chapter.pageIds) {
    let page: ScanPage;
    try {
      page = requirePage(pageId);
    } catch {
      continue;
    }
    if (page.skipped) {
      reading.pages.push({ pageId, zones: [] });
      continue;
    }
    const zones = page.regions.filter((region) => isSpoken(region)).map((region) => {
      const ready = isVoiceFresh(region, cast) && region.voice && fs.existsSync(path.join(voicesDir(), region.voice.file));
      reading.zones++;
      if (ready) reading.voiced++;
      const speaker = speakerName(region, cast);
      return {
        regionId: region.id,
        kind: region.kind,
        box: region.text.box,
        bounds: boundsOf(region.outline),
        text: speechText(region.translation.text),
        ...(speaker ? { speaker } : {}),
        ...(ready && region.voice ? { voice: { url: `${voiceUrl(region.voice.file)}?v=${region.voice.at}`, durationMs: region.voice.durationMs, words: region.voice.words } } : {}),
      };
    });
    reading.pages.push({ pageId, zones });
  }
  return reading;
}

// ─── Un chapitre, sur le serveur ─────────────────────────────────

export interface ChapterVoicesRequest {
  chapterId: string;
  pageIds: string[];
  /** Refait aussi les voix à jour (nouvelle prise). */
  redo?: boolean;
}

interface ZoneTask {
  region: ScanRegion;
  role: VoiceRole;
  text: string;
}

function tasksOf(page: ScanPage, cast: VoiceCast, redo: boolean): { spoken: number; tasks: ZoneTask[] } {
  const spoken = page.regions.filter((region) => isSpoken(region));
  const tasks = spoken
    .filter((region) => redo || !isVoiceFresh(region, cast) || !fs.existsSync(path.join(voicesDir(), region.voice!.file)))
    .map((region) => ({ region, role: roleFor(region, cast), text: speechText(region.translation.text) }));
  return { spoken: spoken.length, tasks };
}

export interface ChapterVoicesPlan {
  /** Pages qui ont au moins une zone à lire. */
  pages: number;
  /** Zones lues à voix haute en tout. */
  zones: number;
  /** Zones dont la voix est déjà prête. */
  ready: number;
  /** Zones à faire, dont celles que le rangement a déjà (rien ne part). */
  toMake: number;
  fromCache: number;
  /** Caractères qui partiraient chez un fournisseur (ou vers Piper). */
  characters: number;
  /** Voix employées, avec leur nombre de zones à faire. */
  voices: { voice: string; zones: number; characters: number; available: boolean }[];
}

/** Ce que la génération ferait, sans rien synthétiser : de quoi confirmer avant de lancer. */
export function planChapterVoices(request: ChapterVoicesRequest): ChapterVoicesPlan {
  const chapter = requireChapter(request.chapterId);
  const cast = chapterCast(chapter);
  const plan: ChapterVoicesPlan = { pages: 0, zones: 0, ready: 0, toMake: 0, fromCache: 0, characters: 0, voices: [] };
  const byVoice = new Map<string, ChapterVoicesPlan["voices"][number]>();
  for (const pageId of request.pageIds.filter((id) => chapter.pageIds.includes(id))) {
    let page: ScanPage;
    try {
      page = requirePage(pageId);
    } catch {
      continue;
    }
    if (page.skipped) continue;
    const { spoken, tasks } = tasksOf(page, cast, request.redo === true);
    if (spoken === 0) continue;
    plan.pages++;
    plan.zones += spoken;
    plan.ready += spoken - tasks.length;
    for (const task of tasks) {
      plan.toMake++;
      if (!request.redo && readCached(fileFor(task.role, task.text))) {
        plan.fromCache++;
        continue;
      }
      plan.characters += task.text.length;
      const entry = byVoice.get(task.role.voice) ?? { voice: task.role.voice, zones: 0, characters: 0, available: isKnownVoice(task.role.voice) };
      entry.zones++;
      entry.characters += task.text.length;
      byVoice.set(task.role.voice, entry);
    }
  }
  plan.voices = [...byVoice.values()].sort((a, b) => b.zones - a.zones);
  return plan;
}

function setPage(context: JobContext<ChapterJob>, pageId: string, page: PageJob) {
  context.update({ data: (job) => (pageId in job.pages ? { ...job, pages: { ...job.pages, [pageId]: page } } : job) });
}

export interface ChapterVoicesResult {
  /** Pages dont au moins une voix a été posée. */
  voicedPages: number;
  /** Voix posées, et parmi elles celles reprises du rangement. */
  made: number;
  fromCache: number;
  /** Zones restées sans voix. */
  failedZones: number;
  failedPages: number;
  /** La source ne répondait plus : la génération s'est arrêtée là. */
  halted?: string;
}

async function runVoices(request: ChapterVoicesRequest, context: JobContext<ChapterJob>) {
  const chapter = requireChapter(request.chapterId);
  const cast = chapterCast(chapter);
  const result: ChapterVoicesResult = { voicedPages: 0, made: 0, fromCache: 0, failedZones: 0, failedPages: 0 };
  let streak = { reason: "", length: 0 };
  let done = 0;

  for (const pageId of request.pageIds) {
    if (context.stopping || result.halted) break;
    setPage(context, pageId, { state: "running", detail: "Voix…" });
    let page: ScanPage;
    try {
      page = requirePage(pageId);
    } catch (error) {
      setPage(context, pageId, { state: "error", detail: messageOf(error) });
      result.failedPages++;
      continue;
    }
    const { spoken, tasks } = page.skipped ? { spoken: 0, tasks: [] } : tasksOf(page, cast, request.redo === true);
    if (spoken === 0 || tasks.length === 0) {
      setPage(context, pageId, { state: "skipped", detail: spoken === 0 ? "Rien à lire" : "Voix à jour" });
      context.update({ progress: { done: ++done, total: request.pageIds.length } });
      continue;
    }

    const voices = new Map<string, RegionVoice>();
    let failed = 0;
    let lastError = "";
    let next = 0;
    const worker = async () => {
      while (next < tasks.length && !result.halted && !context.stopping) {
        const task = tasks[next++];
        try {
          const { cached, ...voice } = await voiceFor(task.role, task.text, { fresh: request.redo });
          voices.set(task.region.id, voice);
          if (cached) result.fromCache++;
          streak = { reason: "", length: 0 };
        } catch (error) {
          failed++;
          lastError = messageOf(error);
          streak = streak.reason === lastError ? { reason: lastError, length: streak.length + 1 } : { reason: lastError, length: 1 };
          if (streak.length >= FAILURE_STREAK) result.halted = lastError;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, tasks.length) }, worker));

    let attached = 0;
    try {
      attached = voices.size > 0 ? attachVoices(pageId, voices) : 0;
    } catch (error) {
      lastError = messageOf(error);
      failed += voices.size;
    }
    result.made += attached;
    result.failedZones += failed;
    if (attached > 0) result.voicedPages++;
    if (attached === 0 && failed > 0) {
      result.failedPages++;
      setPage(context, pageId, { state: "error", detail: lastError || "Échec" });
    } else if (attached === 0 && (context.stopping || result.halted)) {
      setPage(context, pageId, { state: "queued" });
    } else {
      const missing = failed > 0 ? `, ${count(failed, "sans voix", "sans voix")}` : "";
      setPage(context, pageId, { state: "done", detail: `${count(attached, "voix", "voix")}${missing}` });
    }
    context.update({ progress: { done: ++done, total: request.pageIds.length } });
  }

  const job = finishVoices({ ...context.data, stopping: context.stopping }, result);
  if (job.failure) return { summary: job.summary, data: job, state: "failed" as const, error: job.failure };
  return { summary: job.summary, data: job, ...(context.stopping ? { state: "cancelled" as const } : {}) };
}

/** Lance la génération des voix d'une sélection de pages. Rend la tâche, en cours ou déjà lancée sur ce chapitre. */
export function startChapterVoices(request: ChapterVoicesRequest): JobRecord<ChapterJob> {
  const chapter = requireChapter(request.chapterId);
  const pageIds = request.pageIds.filter((id) => chapter.pageIds.includes(id));
  if (pageIds.length === 0) throw new Error("Aucune page de ce chapitre à lire.");
  const label = chapter.title ? `Chapitre ${chapter.number} · ${chapter.title}` : `Chapitre ${chapter.number}`;
  const { job } = startJob<ChapterJob>(
    {
      module: MODULE,
      kind: VOICES_KIND,
      title: `Voix · ${label}`,
      href: `/m/scan-studio/chapter?id=${encodeURIComponent(chapter.id)}`,
      target: chapter.id,
      data: { ...createJob(chapter.id, "voice", pageIds), folderId: chapter.folderId },
      progress: { done: 0, total: pageIds.length },
    },
    (context) =>
      runVoices({ ...request, pageIds }, context).catch((error: unknown) => {
        const job = failJob(context.data, messageOf(error));
        return { summary: job.summary, state: "failed" as const, error: messageOf(error), data: job };
      }),
  );
  return job;
}
