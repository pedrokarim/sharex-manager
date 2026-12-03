"use client";

/**
 * Suivi des tâches longues dans le navigateur : une seule interrogation du
 * serveur pour toute la fenêtre, partagée par l'indicateur de l'en-tête et
 * les pages qui veulent l'état d'une tâche.
 *
 * Toutes les 2 s tant qu'une tâche tourne, toutes les 20 s sinon, jamais
 * quand l'onglet est caché. `announceJobsChanged()` relance tout de suite une
 * lecture, par exemple juste après avoir lancé une tâche.
 */

import { useSyncExternalStore } from "react";
import type { JobRecord } from "./types";

const ACTIVE_DELAY_MS = 2000;
const IDLE_DELAY_MS = 20_000;
const CHANGED_EVENT = "sxm:jobs-changed";

interface Snapshot {
  jobs: JobRecord[];
  loaded: boolean;
}

let snapshot: Snapshot = { jobs: [], loaded: false };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let inflight: Promise<void> | null = null;

function emit(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

async function refresh(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await fetch("/api/jobs", { cache: "no-store" });
      if (response.ok) {
        const payload = (await response.json()) as { jobs?: JobRecord[] };
        emit({ jobs: Array.isArray(payload.jobs) ? payload.jobs : [], loaded: true });
      }
    } catch {
      // Réseau coupé : on garde le dernier état, la prochaine lecture dira.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (listeners.size === 0) return;
  const busy = snapshot.jobs.some((job) => job.state === "running");
  timer = setTimeout(async () => {
    timer = null;
    if (document.visibilityState === "visible") await refresh();
    schedule();
  }, busy ? ACTIVE_DELAY_MS : IDLE_DELAY_MS);
}

function wake() {
  void refresh().then(schedule);
}

function onVisibility() {
  if (document.visibilityState === "visible") wake();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener(CHANGED_EVENT, wake);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", wake);
    wake();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener(CHANGED_EVENT, wake);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", wake);
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
}

const EMPTY: Snapshot = { jobs: [], loaded: false };

/** Les tâches de toute l'application, tenues à jour. */
export function useActivity(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

/** Une tâche vient d'être lancée, arrêtée ou retirée : relire tout de suite. */
export function announceJobsChanged() {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export async function stopJobRequest(id: string): Promise<void> {
  await fetch(`/api/jobs/${encodeURIComponent(id)}`, { method: "POST" });
  announceJobsChanged();
}

export async function dismissJobRequest(id: string): Promise<void> {
  await fetch(`/api/jobs/${encodeURIComponent(id)}`, { method: "DELETE" });
  announceJobsChanged();
}
