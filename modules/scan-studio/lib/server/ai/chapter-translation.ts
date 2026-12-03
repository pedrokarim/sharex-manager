/**
 * Traduction d'une sélection de pages d'un chapitre, sur le serveur, par
 * l'IA connectée (Codex CLI avec l'abonnement du compte, ou un modèle d'API
 * quand le chapitre en a retenu un).
 *
 * La tâche tourne dans le registre commun (`@/lib/jobs/server`) : elle
 * continue quand l'onglet se ferme, et se suit depuis n'importe quelle
 * fenêtre (page du chapitre, indicateur d'activité de l'en-tête).
 *
 * Déroulé :
 *
 * 1. les zones à traduire de chaque page, dans l'ordre de lecture ; le
 *    glossaire et la mémoire du dossier répondent d'abord, sans appel ;
 * 2. le reste est découpé en lots à la taille mesurée du modèle (`budget.ts`)
 *    et part en parallèle, deux appels au plus ;
 * 3. chaque réponse est contrôlée zone par zone ; les zones refusées repartent
 *    avec la raison du refus, deux fois au plus ;
 * 4. une page s'enregistre dès que toutes ses zones sont réglées.
 *
 * L'arrêt demandé laisse finir les lots déjà partis : une réponse obtenue
 * s'enregistre toujours.
 */

import { startJob, type JobContext, type JobRecord } from "@/lib/jobs/server";
import { applyTranslations, collectTexts, statusAfterTranslation } from "../../translate-zones";
import { createJob, finishTranslation, failJob, type ChapterJob, type PageJob } from "../../chapter-job-state";
import type { ChapterTranslationResult, PageTranslationOutcome } from "../../translate-pages";
import type { ScanChapter, ScanPage, TranslationBatch, TranslationResult } from "../../types";
import { requireChapter, requireFolder, requirePage, savePage } from "../library";
import { cleanItems, translateLocally } from "../translation";
import { aiPalette, chapterTranslationModel } from "./index";
import { batchBudget, calibrationFor, modelLimits, recordCallSample, sampleOf } from "./budget";
import {
  batchPrompt,
  checkTranslation,
  localId,
  parseBatchAnswer,
  planBatches,
  polishTranslation,
  promptTokens,
  shiftedAnswers,
  TRANSLATION_SCHEMA,
  type Batch,
  type ChapterZone,
} from "./chapter-batches";
import { AiCallError, type AiPalette, type AiPaletteModel, type AiUsage } from "./providers";
import { startChapterVoices } from "../voices";

export const MODULE = "scan-studio";
export const TRANSLATION_KIND = "chapter-translation";
const FEATURE = "Traduction de chapitre";

/** Appels en même temps : Codex refuse au-delà de deux (abonnement). */
const PARALLEL_CALLS = 2;
/** Reprises d'une zone refusée, après le premier essai. */
const REPAIR_ROUNDS = 2;
/** Lots de suite sans aucune réponse : l'IA ne répond plus, inutile d'insister. */
const FAILED_BATCHES_LIMIT = 2;

export interface ChapterTranslationRequest {
  chapterId: string;
  pageIds: string[];
  /** Reprend aussi les zones déjà proposées (jamais celles corrigées ou validées). */
  retranslate?: boolean;
  /** Une fois la traduction finie, génère les voix des mêmes pages. */
  thenVoices?: boolean;
}

const count = (value: number, one: string, many: string) => `${value} ${value < 2 ? one : many}`;
const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : "Erreur inconnue.");

/** Ce qui arrive au registre : l'état de chaque page, pour la planche du chapitre. */
function setPage(context: JobContext<ChapterJob>, pageId: string, page: PageJob) {
  context.update({ data: (job) => (pageId in job.pages ? { ...job, pages: { ...job.pages, [pageId]: page } } : job) });
}

interface PagePlan {
  pageId: string;
  /** Numéro dans le chapitre, à partir de 1. */
  number: number;
  /** Zones envoyées à l'IA. */
  zones: ChapterZone[];
  /** Traductions obtenues, par zone. */
  results: Map<string, TranslationResult>;
  failed: Map<string, string>;
  /** Zones demandées en tout (glossaire et mémoire compris). */
  requested: number;
  settled: boolean;
}

/** Enregistre une page : relue juste avant, pour ne rien écraser de ce qui a changé entre-temps. */
function savePageResults(plan: PagePlan, sentTexts: Map<string, string>): { translated: number; error?: string } {
  const results = [...plan.results.values()];
  if (results.length === 0) return { translated: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    let page: ScanPage;
    try {
      page = requirePage(plan.pageId);
    } catch (error) {
      return { translated: 0, error: messageOf(error) };
    }
    // Une zone relue ou corrigée pendant l'appel garde son nouveau texte : sa traduction n'est plus la bonne.
    const still = results.filter((result) => {
      const region = page.regions.find((entry) => entry.id === result.id);
      return region && region.reading.clean.trim() === sentTexts.get(result.id);
    });
    const { regions, applied } = applyTranslations(page.regions, still, Date.now());
    if (applied === 0) return { translated: 0 };
    try {
      savePage(plan.pageId, { regions, status: statusAfterTranslation(page.status, regions), revision: page.revision });
      return { translated: applied };
    } catch (error) {
      if (attempt === 1) return { translated: 0, error: messageOf(error) };
    }
  }
  return { translated: 0 };
}

/** Un appel au modèle pour un lot (ou une reprise), mesuré. */
async function askBatch(
  service: AiPalette,
  model: AiPaletteModel,
  prompt: string,
  estimate: { input: number; source: number },
  timeoutMs: number,
): Promise<string> {
  const started = Date.now();
  let usage: AiUsage | null = null;
  // Aucun signal d'arrêt ici : un lot parti va au bout, sa réponse s'enregistre.
  const answer = await service.completeText(model, prompt, new AbortController().signal, {
    schema: TRANSLATION_SCHEMA,
    timeoutMs,
    feature: FEATURE,
    onUsage: (measured) => (usage = measured),
  });
  if (usage) recordCallSample(model, sampleOf(estimate, usage, Date.now() - started));
  return answer;
}

interface BatchOutcome {
  accepted: Map<string, string>;
  failed: Map<string, string>;
  /** L'appel lui-même a échoué (aucune réponse exploitable). */
  callError?: AiCallError | Error;
}

/** Traduit un lot : premier essai, puis reprises des zones refusées. */
async function translateBatch(
  batch: Batch,
  service: AiPalette,
  model: AiPaletteModel,
  chapter: ScanChapter,
  series: string,
  glossary: NonNullable<ReturnType<typeof requireFolder>["glossary"]>,
  timeoutMs: number,
): Promise<BatchOutcome> {
  const settings = chapter.settings;
  const accepted = new Map<string, string>();
  /** Dernière réponse refusée pour une faute légère : gardée si les reprises n'ont rien de mieux. */
  const fallback = new Map<string, string>();
  let pending = batch.zones;
  let repairs = new Map<string, { previous: string; reason: string }>();
  let lastReason = new Map<string, string>();

  for (let round = 0; round <= REPAIR_ROUNDS && pending.length > 0; round++) {
    const prompt = batchPrompt({
      source: settings.sourceLanguage,
      target: settings.targetLanguage,
      format: settings.format,
      series,
      batch: { zones: pending, before: batch.before, after: batch.after },
      glossary,
      ...(repairs.size > 0 ? { repairs } : {}),
    });
    const sourceTokens = pending.reduce((sum, zone) => sum + promptTokens(zone.text), 0);
    let translations: Map<string, string>;
    try {
      translations = parseBatchAnswer(await askBatch(service, model, prompt, { input: promptTokens(prompt), source: sourceTokens }, timeoutMs), pending.length);
    } catch (error) {
      // Un premier essai sans réponse : le lot entier échoue. Une reprise sans réponse garde ce qui a été obtenu.
      if (round === 0) return { accepted, failed: new Map(pending.map((zone) => [zone.regionId, messageOf(error)])), callError: error instanceof Error ? error : new Error(messageOf(error)) };
      break;
    }

    const shifted = shiftedAnswers(pending, translations);
    const next: ChapterZone[] = [];
    const nextRepairs = new Map<string, { previous: string; reason: string }>();
    lastReason = new Map();
    pending.forEach((zone, index) => {
      const id = localId(index);
      const text = translations.get(id);
      const check = shifted.has(id)
        ? { severity: "hard" as const, reason: "the same translation was given to different lines: the answers seem shifted, keep one entry per zone in order" }
        : checkTranslation(zone, text, { source: settings.sourceLanguage, target: settings.targetLanguage, glossary });
      if (!check && text) {
        accepted.set(zone.regionId, polishTranslation(text, settings.targetLanguage));
        return;
      }
      if (check?.severity === "soft" && text) fallback.set(zone.regionId, polishTranslation(text, settings.targetLanguage));
      next.push(zone);
      nextRepairs.set(zone.regionId, { previous: text ?? "", reason: check?.reason ?? "no answer" });
      lastReason.set(zone.regionId, check?.reason ?? "no answer");
    });
    pending = next;
    repairs = nextRepairs;
  }

  const failed = new Map<string, string>();
  for (const zone of pending) {
    const kept = fallback.get(zone.regionId);
    if (kept) accepted.set(zone.regionId, kept);
    else failed.set(zone.regionId, `L’IA n’a pas rendu de traduction utilisable (${lastReason.get(zone.regionId) ?? "aucune réponse"}).`);
  }
  return { accepted, failed };
}

/** Le travail de la tâche. */
async function runTranslation(request: ChapterTranslationRequest, context: JobContext<ChapterJob>): Promise<{ summary?: string; state?: "done" | "failed" | "cancelled"; error?: string; data?: ChapterJob }> {
  const chapter = requireChapter(request.chapterId);
  const folder = requireFolder(chapter.folderId);
  const glossary = Array.isArray(folder.glossary) ? folder.glossary : [];
  const result: ChapterTranslationResult = { pages: [], translatedPages: 0, translatedRegions: 0, sentCharacters: 0, fallbacks: [], failed: [], remaining: [] };
  const finish = (extra: Partial<ChapterTranslationResult> = {}) => {
    // L’arrêt est demandé au registre : la planche le lit dans l’état du chapitre.
    const job = finishTranslation({ ...context.data, stopping: context.stopping }, { ...result, ...extra });
    return { summary: job.summary, data: job, ...(job.failure ? { state: "failed" as const, error: job.failure } : {}) };
  };

  // 1. Les zones de chaque page ; glossaire et mémoire d'abord.
  const plans: PagePlan[] = [];
  const sentTexts = new Map<string, string>();
  for (const pageId of request.pageIds) {
    setPage(context, pageId, { state: "running", detail: "Lecture de la page…" });
    let page: ScanPage;
    try {
      page = requirePage(pageId);
    } catch (error) {
      setPage(context, pageId, { state: "error", detail: messageOf(error) });
      result.failed.push({ pageId, error: messageOf(error) });
      continue;
    }
    if (page.skipped) {
      setPage(context, pageId, { state: "skipped", detail: "Laissée telle quelle" });
      continue;
    }
    const items = collectTexts(page, { retranslate: request.retranslate });
    if (items.length === 0) {
      setPage(context, pageId, { state: "skipped", detail: "Rien à traduire" });
      continue;
    }
    for (const item of items) sentTexts.set(item.id, item.text);
    const local = await translateLocally(chapter.id, items).catch(() => []);
    const known = new Set(local.map((entry) => entry.id));
    const number = chapter.pageIds.indexOf(pageId) + 1;
    const zones = items
      .filter((item) => !known.has(item.id))
      .map((item) => ({ regionId: item.id, pageId, page: number, kind: page.regions.find((region) => region.id === item.id)?.kind ?? "dialogue", text: item.text }));
    plans.push({ pageId, number, zones, results: new Map(local.map((entry) => [entry.id, entry])), failed: new Map(), requested: items.length, settled: false });
    setPage(context, pageId, { state: "queued" });
  }

  const settle = (plan: PagePlan) => {
    if (plan.settled) return;
    plan.settled = true;
    const saved = savePageResults(plan, sentTexts);
    const failed = [...plan.failed].map(([id, error]) => ({ id, error }));
    const outcome: PageTranslationOutcome = {
      pageId: plan.pageId,
      state: saved.error || (saved.translated === 0 && failed.length > 0) ? "error" : "done",
      requested: plan.requested,
      translated: saved.translated,
      failed,
      sentCharacters: plan.zones.reduce((sum, zone) => sum + zone.text.length, 0),
      enginesDown: false,
      ...(saved.error ? { error: saved.error } : saved.translated === 0 && failed.length > 0 ? { error: failed[0].error } : {}),
    };
    result.pages.push(outcome);
    result.sentCharacters += outcome.sentCharacters;
    if (saved.translated > 0) {
      result.translatedPages++;
      result.translatedRegions += saved.translated;
    }
    if (outcome.state === "error") {
      result.failed.push({ pageId: plan.pageId, error: outcome.error ?? "Erreur inconnue." });
      setPage(context, plan.pageId, { state: "error", detail: outcome.error ?? "Échec" });
    } else {
      const missing = failed.length > 0 ? `, ${count(failed.length, "zone sans traduction", "zones sans traduction")}` : "";
      setPage(context, plan.pageId, { state: "done", detail: `${count(saved.translated, "zone traduite", "zones traduites")}${missing}` });
    }
  };

  // Les pages que glossaire et mémoire ont suffi à traduire s'enregistrent tout de suite.
  for (const plan of plans) if (plan.zones.length === 0) settle(plan);
  const zones = plans.flatMap((plan) => plan.zones);
  if (zones.length === 0) return finish();

  // 2. Le modèle, et la taille de ses lots.
  const choice = await chapterTranslationModel(chapter);
  if (!("model" in choice)) {
    for (const plan of plans) if (!plan.settled) setPage(context, plan.pageId, { state: "queued" });
    return finish({ stopped: "engines", stopReason: `L’IA connectée n’est pas disponible : ${choice.reason}`, remaining: plans.filter((plan) => !plan.settled).map((plan) => plan.pageId) });
  }
  const model = choice.model;
  const service = await aiPalette();
  const budget = batchBudget(modelLimits(model), calibrationFor(model));
  const batches = planBatches(zones, budget);
  const byPage = new Map(plans.map((plan) => [plan.pageId, plan]));
  const outstanding = new Map(plans.map((plan) => [plan.pageId, new Set(plan.zones.map((zone) => zone.regionId))]));
  let finished = 0;
  let consecutiveFailures = 0;
  let stopReason: string | undefined;

  const progressLabel = () => `${model.label} · lot ${Math.min(finished + 1, batches.length)} sur ${batches.length}`;
  context.update({ progress: { done: 0, total: batches.length, label: progressLabel() } });

  // 3. Les lots, deux à la fois.
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      if (context.stopping || stopReason) return;
      const batch = batches[next++];
      for (const pageId of new Set(batch.zones.map((zone) => zone.pageId))) {
        setPage(context, pageId, { state: "running", detail: "Traduction par l’IA…" });
      }
      const outcome = await translateBatch(batch, service, model, chapter, folder.name, glossary, budget.timeoutMs);
      finished++;
      if (outcome.callError) {
        consecutiveFailures++;
        const unrecoverable = outcome.callError instanceof AiCallError && (outcome.callError.kind === "unauthorized" || outcome.callError.kind === "invalid-request");
        if (unrecoverable || consecutiveFailures >= FAILED_BATCHES_LIMIT) stopReason = `${model.label} : ${outcome.callError.message}`;
      } else {
        consecutiveFailures = 0;
      }
      for (const zone of batch.zones) {
        const plan = byPage.get(zone.pageId)!;
        const text = outcome.accepted.get(zone.regionId);
        if (text) plan.results.set(zone.regionId, { id: zone.regionId, text, source: "engine", label: model.label });
        else plan.failed.set(zone.regionId, outcome.failed.get(zone.regionId) ?? "Aucune réponse.");
        outstanding.get(zone.pageId)?.delete(zone.regionId);
      }
      // 4. Chaque page complète s'enregistre aussitôt.
      for (const pageId of new Set(batch.zones.map((zone) => zone.pageId))) {
        if (outstanding.get(pageId)?.size === 0) settle(byPage.get(pageId)!);
      }
      context.update({ progress: { done: finished, total: batches.length, label: progressLabel() } });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_CALLS, batches.length) }, worker));

  // Une page coupée par un arrêt garde ce qui a été obtenu pour elle.
  const unsettled = plans.filter((plan) => !plan.settled);
  for (const plan of unsettled) {
    if (plan.results.size > 0) settle(plan);
    else setPage(context, plan.pageId, { state: "queued" });
  }
  const remaining = unsettled.filter((plan) => !plan.settled).map((plan) => plan.pageId);
  if (stopReason) return finish({ stopped: "engines", stopReason, remaining });
  if (context.stopping) return { ...finish({ stopped: "aborted", remaining }), state: "cancelled" };
  return finish({ remaining });
}

/**
 * Lance la traduction d'une sélection de pages. Rend la tâche, en cours ou
 * déjà lancée sur ce chapitre.
 */
export function startChapterTranslation(request: ChapterTranslationRequest): JobRecord<ChapterJob> {
  const chapter = requireChapter(request.chapterId);
  if (chapter.settings.maxLevel < 2) throw new Error("Le niveau d’automatisation de ce chapitre n’autorise pas la traduction : passez-le au niveau 2 dans ses réglages.");
  const pageIds = request.pageIds.filter((id) => chapter.pageIds.includes(id));
  if (pageIds.length === 0) throw new Error("Aucune page de ce chapitre à traduire.");
  const label = chapter.title ? `Chapitre ${chapter.number} · ${chapter.title}` : `Chapitre ${chapter.number}`;
  const { job } = startJob<ChapterJob>(
    {
      module: MODULE,
      kind: TRANSLATION_KIND,
      title: `Traduction · ${label}`,
      href: `/m/scan-studio/chapter?id=${encodeURIComponent(chapter.id)}`,
      target: chapter.id,
      data: { ...createJob(chapter.id, "translate", pageIds), folderId: chapter.folderId },
    },
    (context) =>
      runTranslation({ ...request, pageIds }, context)
        .then((outcome) => {
          // Les voix suivent une traduction allée à son terme ; arrêtée ou en échec, on ne lance rien de plus.
          if (request.thenVoices && !outcome.state) {
            try {
              startChapterVoices({ chapterId: chapter.id, pageIds });
            } catch (error) {
              console.error("[scan-studio] voix non lancées après la traduction :", error);
            }
          }
          return outcome;
        })
        .catch((error: unknown) => {
          const job = failJob(context.data, messageOf(error));
          return { summary: job.summary, state: "failed" as const, error: messageOf(error), data: job };
        }),
  );
  return job;
}

export interface ChapterTranslationPlan {
  /** Pages qui ont au moins une zone à traduire. */
  pages: number;
  /** Zones à traduire en tout. */
  zones: number;
  /** Zones que le glossaire ou la mémoire du dossier traduisent sans appel. */
  fromFolder: number;
  /** Appels prévus à l'IA (hors reprises). */
  batches: number;
  /** Modèle qui fera le travail ; absent quand aucun n'est disponible, avec la raison. */
  model?: string;
  reason?: string;
  /** Fenêtre de contexte du modèle, en jetons, et si elle a été lue chez le fournisseur. */
  contextTokens?: number;
  measured?: boolean;
  /** Pages qui n'ont pas pu être lues. */
  unreadable: number;
}

/** Ce qu'une traduction ferait, sans rien envoyer : de quoi confirmer avant de lancer. */
export async function planChapterTranslation(request: ChapterTranslationRequest): Promise<ChapterTranslationPlan> {
  const chapter = requireChapter(request.chapterId);
  const plan: ChapterTranslationPlan = { pages: 0, zones: 0, fromFolder: 0, batches: 0, unreadable: 0 };
  const zones: ChapterZone[] = [];
  for (const pageId of request.pageIds.filter((id) => chapter.pageIds.includes(id))) {
    let page: ScanPage;
    try {
      page = requirePage(pageId);
    } catch {
      plan.unreadable++;
      continue;
    }
    if (page.skipped) continue;
    const items = collectTexts(page, { retranslate: request.retranslate });
    if (items.length === 0) continue;
    plan.pages++;
    plan.zones += items.length;
    const known = new Set((await translateLocally(chapter.id, items).catch(() => [])).map((entry) => entry.id));
    plan.fromFolder += known.size;
    const number = chapter.pageIds.indexOf(pageId) + 1;
    for (const item of items) {
      if (!known.has(item.id)) zones.push({ regionId: item.id, pageId, page: number, kind: page.regions.find((region) => region.id === item.id)?.kind ?? "dialogue", text: item.text });
    }
  }
  const choice = await chapterTranslationModel(chapter).catch((error: unknown) => ({ reason: messageOf(error) }));
  if (!("model" in choice)) return { ...plan, reason: choice.reason };
  const limits = modelLimits(choice.model);
  const budget = batchBudget(limits, calibrationFor(choice.model));
  return { ...plan, batches: planBatches(zones, budget).length, model: choice.model.label, contextTokens: limits.contextTokens, measured: limits.measured };
}

// ─── Une page de l'atelier ───────────────────────────────────────

export interface ZonesTranslationRequest {
  chapterId: string;
  pageId: string;
  /** Les textes tels qu'ils sont dans l'éditeur, enregistrés ou non. */
  items: unknown;
}

/**
 * Traduit des zones d'une page ouverte dans l'atelier, par la même IA et les
 * mêmes contrôles qu'un chapitre : glossaire et mémoire d'abord, puis des lots
 * mesurés, vérifiés zone par zone et redemandés au besoin. Rien n'est
 * enregistré ici : l'atelier pose les propositions dans la page ouverte, où
 * Ctrl+Z les annule.
 */
export async function translateZones(request: ZonesTranslationRequest): Promise<TranslationBatch & { model?: string }> {
  const items = cleanItems(request.items);
  const chapter = requireChapter(request.chapterId);
  if (chapter.settings.maxLevel < 2) throw new Error("Le niveau de ce chapitre n’autorise pas la traduction automatique.");
  if (!chapter.pageIds.includes(request.pageId)) throw new Error("Cette page n’appartient pas au chapitre.");
  const page = requirePage(request.pageId);
  if (items.length === 0) return { results: [], failed: [], sentCharacters: 0 };

  const folder = requireFolder(chapter.folderId);
  const glossary = Array.isArray(folder.glossary) ? folder.glossary : [];
  const local = await translateLocally(chapter.id, items).catch(() => []);
  const known = new Set(local.map((entry) => entry.id));
  const number = chapter.pageIds.indexOf(page.id) + 1;
  const zones: ChapterZone[] = items
    .filter((item) => !known.has(item.id))
    .map((item) => ({ regionId: item.id, pageId: page.id, page: number, kind: page.regions.find((region) => region.id === item.id)?.kind ?? "dialogue", text: item.text }));
  const results: TranslationResult[] = [...local];
  if (zones.length === 0) return { results, failed: [], sentCharacters: 0 };

  const choice = await chapterTranslationModel(chapter);
  if (!("model" in choice)) throw new Error(`L’IA connectée n’est pas disponible : ${choice.reason}`);
  const model = choice.model;
  const service = await aiPalette();
  const budget = batchBudget(modelLimits(model), calibrationFor(model));
  const batches = planBatches(zones, budget);
  const failed: { id: string; error: string }[] = [];
  let next = 0;
  let callError: Error | undefined;
  const worker = async () => {
    while (next < batches.length) {
      const outcome = await translateBatch(batches[next++], service, model, chapter, folder.name, glossary, budget.timeoutMs);
      callError ??= outcome.callError;
      for (const [id, text] of outcome.accepted) results.push({ id, text, source: "engine", label: model.label });
      for (const [id, error] of outcome.failed) failed.push({ id, error });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_CALLS, batches.length) }, worker));
  // Rien obtenu de l'IA : sa propre erreur dit mieux ce qui s'est passé que « aucune réponse » zone par zone.
  if (callError && results.length === local.length) throw new Error(`${model.label} : ${callError.message}`);
  return { results, failed, sentCharacters: zones.reduce((sum, zone) => sum + zone.text.length, 0), model: model.label };
}
