/**
 * État d’un traitement de chapitre (analyse, traduction ou voix d’une
 * sélection de pages) : des fonctions pures, partagées par la page du chapitre et par les
 * traitements qui tournent sur le serveur.
 */

import type { AnalysisProgress, AnalyzePagesResult } from "./analysis/contract";
import type { ChapterTranslationResult, TranslateProgress } from "./translate-pages";
import type { ChapterVoicesResult } from "./server/voices";

export type ChapterJobKind = "analyze" | "translate" | "voice";

/** Nom d'un traitement, en tête de phrase : « Analyse en cours ». */
export const JOB_NAMES: Record<ChapterJobKind, string> = { analyze: "Analyse", translate: "Traduction", voice: "Génération des voix" };
/** Où en est une page du traitement. */
export type PageJobState = "queued" | "running" | "done" | "skipped" | "error";

export interface PageJob {
  state: PageJobState;
  /** Ce qui se passe, ou ce qui s'est passé : « Lecture… », « 6 zones traduites ». */
  detail?: string;
}

export interface ChapterJob {
  chapterId: string;
  kind: ChapterJobKind;
  /** Pages du traitement, dans l'ordre où elles passent. */
  order: string[];
  pages: Record<string, PageJob>;
  running: boolean;
  /** L'arrêt est demandé : la page en cours finit, les suivantes ne partent pas. */
  stopping: boolean;
  /** Une phrase qui dit ce qui a été fait, une fois le traitement fini. */
  summary?: string;
  /** Le traitement s'est interrompu sur une erreur. */
  failure?: string;
  /** Analyse : pages qui semblent n'avoir rien à traduire (couvertures, bannières). */
  untranslatable?: string[];
  /** Tâche du serveur qui porte ce traitement ; absente quand il tourne dans l'onglet. */
  jobId?: string;
  /** Dossier du chapitre : la bibliothèque montre sur sa carte qu'un traitement tourne. */
  folderId?: string;
}

// ─── Fonctions pures : ce que les tests exercent ─────────────────

export function createJob(chapterId: string, kind: ChapterJobKind, pageIds: string[]): ChapterJob {
  return {
    chapterId,
    kind,
    order: [...pageIds],
    pages: Object.fromEntries(pageIds.map((id) => [id, { state: "queued" as const }])),
    running: true,
    stopping: false,
  };
}

function withPage(job: ChapterJob, pageId: string, page: PageJob): ChapterJob {
  if (!(pageId in job.pages)) return job;
  return { ...job, pages: { ...job.pages, [pageId]: page } };
}

const ANALYSIS_DETAILS: Partial<Record<AnalysisProgress["step"], string>> = {
  preparing: "Préparation…",
  reading: "Repérage et lecture…",
  saving: "Enregistrement…",
  done: "Analysée",
  skipped: "Passée",
  error: "Échec",
};

export function applyAnalysisProgress(job: ChapterJob, progress: AnalysisProgress): ChapterJob {
  const state: PageJobState = progress.step === "done" ? "done" : progress.step === "skipped" ? "skipped" : progress.step === "error" ? "error" : "running";
  return withPage(job, progress.pageId, { state, detail: progress.message || ANALYSIS_DETAILS[progress.step] });
}

const TRANSLATION_DETAILS: Partial<Record<TranslateProgress["step"], string>> = {
  reading: "Lecture de la page…",
  translating: "Traduction…",
  saving: "Enregistrement…",
};

const count = (value: number, one: string, many: string) => `${value} ${value < 2 ? one : many}`;

export function applyTranslationProgress(job: ChapterJob, progress: TranslateProgress): ChapterJob {
  const outcome = progress.outcome;
  if (!outcome) return withPage(job, progress.pageId, { state: "running", detail: TRANSLATION_DETAILS[progress.step] });
  if (outcome.state === "skipped") return withPage(job, progress.pageId, { state: "skipped", detail: "Rien à traduire" });
  if (outcome.state === "error") return withPage(job, progress.pageId, { state: "error", detail: outcome.error ?? "Échec" });
  const missing = outcome.failed.length > 0 ? `, ${count(outcome.failed.length, "zone sans réponse", "zones sans réponse")}` : "";
  return withPage(job, progress.pageId, { state: "done", detail: `${count(outcome.translated, "zone traduite", "zones traduites")}${missing}` });
}

/**
 * Fin d'un traitement. Une page restée « en cours » n'a rien d'enregistré : elle
 * repasse en attente, comme celles qui n'ont pas eu leur tour.
 */
function settle(job: ChapterJob, extra: Partial<ChapterJob>): ChapterJob {
  const pages = Object.fromEntries(Object.entries(job.pages).map(([id, page]) => [id, page.state === "running" ? { state: "queued" as const } : page]));
  return { ...job, ...extra, pages, running: false };
}

export function finishAnalysis(job: ChapterJob, result: AnalyzePagesResult): ChapterJob {
  let next = job;
  // Une page en échec garde sa raison, même si l'analyse ne l'a pas signalée en cours de route.
  for (const failure of result.failed) next = withPage(next, failure.pageId, { state: "error", detail: failure.error });
  const left = countStates(next).queued + countStates(next).running;
  const parts = [count(result.analyzed, "page analysée", "pages analysées"), count(result.regions, "zone ajoutée", "zones ajoutées")];
  if (result.failed.length > 0) parts.push(count(result.failed.length, "page en échec", "pages en échec"));
  if (job.stopping && left > 0) parts.push(count(left, "page non analysée", "pages non analysées"));
  return settle(next, { summary: `${job.stopping ? "Analyse arrêtée" : "Analyse terminée"} : ${parts.join(", ")}.`, untranslatable: result.untranslatable.filter((id) => id in job.pages) });
}

export function finishTranslation(job: ChapterJob, result: ChapterTranslationResult): ChapterJob {
  const left = countStates(job).queued + countStates(job).running;
  const parts = [result.translatedPages === 0 ? "rien à traduire" : `${count(result.translatedPages, "page traduite", "pages traduites")}, ${count(result.translatedRegions, "zone", "zones")}`];
  if (result.failed.length > 0) parts.push(count(result.failed.length, "page en échec", "pages en échec"));
  if (job.stopping && left > 0) parts.push(count(left, "page non traduite", "pages non traduites"));
  const halted = result.stopped === "engines";
  const head = halted ? "Traduction interrompue" : job.stopping ? "Traduction arrêtée" : "Traduction terminée";
  return settle(job, { summary: `${head} : ${parts.join(", ")}.`, ...(halted ? { failure: result.stopReason ?? "Aucun moteur de traduction ne répond." } : {}) });
}

export function finishVoices(job: ChapterJob, result: ChapterVoicesResult): ChapterJob {
  const left = countStates(job).queued + countStates(job).running;
  const parts = [result.made === 0 ? "aucune voix à faire" : `${count(result.made, "voix posée", "voix posées")} sur ${count(result.voicedPages, "page", "pages")}`];
  if (result.fromCache > 0) parts.push(`${result.fromCache} déjà ${result.fromCache < 2 ? "rangée" : "rangées"}`);
  if (result.failedZones > 0) parts.push(count(result.failedZones, "zone sans voix", "zones sans voix"));
  if ((job.stopping || result.halted) && left > 0) parts.push(count(left, "page non lue", "pages non lues"));
  const head = result.halted ? "Voix interrompues" : job.stopping ? "Voix arrêtées" : "Voix terminées";
  return settle(job, { summary: `${head} : ${parts.join(", ")}.`, ...(result.halted ? { failure: result.halted } : {}) });
}

/** Ce qu'une tâche interrompue laisse lire. */
export function interruptedSummary(kind: ChapterJobKind): string {
  return kind === "analyze" ? "L’analyse s’est interrompue." : kind === "voice" ? "La génération des voix s’est interrompue." : "La traduction s’est interrompue.";
}

export function failJob(job: ChapterJob, message: string): ChapterJob {
  return settle(job, { summary: interruptedSummary(job.kind), failure: message });
}

export function countStates(job: ChapterJob): Record<PageJobState, number> {
  const totals: Record<PageJobState, number> = { queued: 0, running: 0, done: 0, skipped: 0, error: 0 };
  for (const id of job.order) totals[job.pages[id]?.state ?? "queued"]++;
  return totals;
}

/** Pages dont le sort est réglé, sur le total : l'avancement du traitement. */
export function jobProgress(job: ChapterJob): { settled: number; total: number } {
  const totals = countStates(job);
  return { settled: totals.done + totals.skipped + totals.error, total: job.order.length };
}
