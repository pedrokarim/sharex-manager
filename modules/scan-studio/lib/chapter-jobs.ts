"use client";

/**
 * Traitements d'un chapitre lancés en arrière-plan : l'analyse ou la
 * traduction d'une sélection de pages.
 *
 * La traduction tourne sur le serveur (`startChapterTranslation`) : elle
 * continue sans l'onglet, et la planche la retrouve depuis n'importe quelle
 * fenêtre en interrogeant le serveur. L'analyse tourne encore dans l'onglet :
 * on peut fermer sa fenêtre, ouvrir une page dans l'atelier, revenir au
 * chapitre, elle continue ; fermer l'onglet l'arrête, ce qui est déjà
 * enregistré le reste.
 *
 * Un seul traitement à la fois par chapitre.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { announceJobsChanged, dismissJobRequest, stopJobRequest } from "@/lib/jobs/client";
import type { JobRecord } from "@/lib/jobs/types";
import { api } from "./client";
import type { AnalysisProgress, AnalyzePagesResult } from "./analysis/contract";

import {
  applyAnalysisProgress,
  createJob,
  failJob,
  finishAnalysis,
  type ChapterJob,
  type ChapterJobKind,
} from "./chapter-job-state";

export * from "./chapter-job-state";

// ─── Suivi, partagé par les pages de l'onglet ────────────────────

const jobs = new Map<string, ChapterJob>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function publish(job: ChapterJob) {
  jobs.set(job.chapterId, job);
  for (const listener of listeners) listener();
}

function update(chapterId: string, change: (job: ChapterJob) => ChapterJob) {
  const current = jobs.get(chapterId);
  if (current) publish(change(current));
}

export function getChapterJob(chapterId: string): ChapterJob | null {
  return jobs.get(chapterId) ?? null;
}

export function subscribeChapterJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Un traitement tourne-t-il quelque part dans l'onglet ? Sert à retenir la fermeture de l'onglet. */
export function anyChapterJobRunning(): boolean {
  for (const job of jobs.values()) if (job.running) return true;
  return false;
}

export interface AnalysisRunner {
  (pageIds: string[], options: { replace?: boolean; onProgress?: (progress: AnalysisProgress) => void; signal?: AbortSignal }): Promise<AnalyzePagesResult>;
}
function begin(chapterId: string, kind: ChapterJobKind, pageIds: string[]): AbortController | null {
  if (pageIds.length === 0 || jobs.get(chapterId)?.running) return null;
  const controller = new AbortController();
  controllers.set(chapterId, controller);
  publish(createJob(chapterId, kind, pageIds));
  return controller;
}

/** Lance l'analyse d'une sélection de pages. Rend `false` si un traitement tourne déjà sur ce chapitre. */
export function startAnalysisJob(chapterId: string, pageIds: string[], options: { replace?: boolean }, analyze: AnalysisRunner): boolean {
  const controller = begin(chapterId, "analyze", pageIds);
  if (!controller) return false;
  void analyze(pageIds, { replace: options.replace, signal: controller.signal, onProgress: (progress) => update(chapterId, (job) => applyAnalysisProgress(job, progress)) })
    .then((result) => update(chapterId, (job) => finishAnalysis(job, result)))
    .catch((error: unknown) => update(chapterId, (job) => failJob(job, error instanceof Error && error.message ? error.message : "Erreur inconnue.")))
    .finally(() => controllers.delete(chapterId));
  return true;
}

/**
 * Lance la traduction d'une sélection de pages, sur le serveur. Lève une
 * erreur lisible si elle ne peut pas partir (niveau du chapitre, sélection).
 */
export async function startTranslationJob(chapterId: string, pageIds: string[], options: { retranslate?: boolean }): Promise<void> {
  if (jobs.get(chapterId)?.running) throw new Error("Une analyse tourne déjà sur ce chapitre : attendez sa fin, ou arrêtez-la depuis la planche.");
  await api.startChapterTranslation(chapterId, pageIds, options);
  // Une analyse finie laisse la place : la planche montre la traduction.
  jobs.delete(chapterId);
  for (const listener of listeners) listener();
  announceJobsChanged();
}

/** Demande l'arrêt : la page (ou le lot) en cours finit, les suivantes ne partent pas. */
export function stopChapterJob(chapterId: string, job?: ChapterJob | null) {
  const local = jobs.get(chapterId);
  if (local?.running) {
    if (local.stopping) return;
    controllers.get(chapterId)?.abort();
    publish({ ...local, stopping: true });
    return;
  }
  if (job?.jobId && job.running && !job.stopping) void stopJobRequest(job.jobId);
}

/** Retire de l'écran le compte rendu d'un traitement fini. Sans effet pendant qu'il tourne. */
export function dismissChapterJob(chapterId: string, job?: ChapterJob | null) {
  const local = jobs.get(chapterId);
  if (local) {
    if (local.running) return;
    jobs.delete(chapterId);
    for (const listener of listeners) listener();
    return;
  }
  if (job?.jobId && !job.running) void dismissJobRequest(job.jobId);
}

// ─── Traduction suivie sur le serveur ────────────────────────────

const SERVER_ACTIVE_MS = 1500;
const SERVER_IDLE_MS = 15_000;

/** La tâche du serveur, telle que la planche la lit. Une page restée « en cours » d'une tâche interrompue repasse en attente. */
export function chapterJobOf(record: JobRecord<ChapterJob>): ChapterJob | null {
  if (!record.data) return null;
  const running = record.state === "running";
  const pages = running
    ? record.data.pages
    : Object.fromEntries(Object.entries(record.data.pages).map(([id, page]) => [id, page.state === "running" ? { state: "queued" as const } : page]));
  const failure = record.data.failure ?? (record.state === "failed" || record.state === "interrupted" ? record.error : undefined);
  return {
    ...record.data,
    pages,
    running,
    stopping: record.stopping === true,
    jobId: record.id,
    ...(running ? {} : { summary: record.data.summary ?? record.summary ?? (record.state === "interrupted" ? "La traduction s’est interrompue." : undefined) }),
    ...(failure ? { failure } : {}),
  };
}

/** La dernière traduction du chapitre sur le serveur, relue toutes les 1,5 s tant qu'elle tourne. */
function useServerChapterJob(chapterId: string): ChapterJob | null {
  const [job, setJob] = useState<ChapterJob | null>(null);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.visibilityState === "visible") void load();
        else schedule();
      }, running ? SERVER_ACTIVE_MS : SERVER_IDLE_MS);
    };
    const load = async () => {
      try {
        const record = await api.getChapterTranslationJob(chapterId);
        if (cancelled) return;
        const next = record ? chapterJobOf(record) : null;
        running = next?.running ?? false;
        setJob(next);
      } catch {
        // Réseau coupé : on garde le dernier état, la prochaine lecture dira.
      }
      if (!cancelled) schedule();
    };
    const wake = () => void load();
    void load();
    window.addEventListener("sxm:jobs-changed", wake);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("sxm:jobs-changed", wake);
    };
  }, [chapterId]);
  return job;
}

/**
 * Le traitement du chapitre, tenu à jour : `null` s'il n'y en a pas. Une
 * analyse de cet onglet passe avant, sauf si une traduction tourne sur le
 * serveur.
 */
export function useChapterJob(chapterId: string): ChapterJob | null {
  const local = useSyncExternalStore(
    subscribeChapterJobs,
    () => getChapterJob(chapterId),
    () => null,
  );
  const remote = useServerChapterJob(chapterId);
  if (local && (local.running || !remote?.running)) return local;
  return remote;
}
