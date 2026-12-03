"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stopJobRequest } from "@/lib/jobs/client";
import { api } from "../../lib/client";
import { chapterJobOf, jobProgress } from "../../lib/chapter-jobs";
import { errorMessage } from "../../lib/library-helpers";
import type { ReaderAudioSettings } from "../../lib/reader";
import type { ChapterReading, PageSummary, ReadingZone } from "../../lib/types";
import { useVoicePlayer, type PlayItem } from "../../lib/voice-player";

/** Une bulle de la file de lecture, avec la page où elle se trouve. */
export interface ReadingEntry {
  pageIndex: number;
  zone: ReadingZone;
}

export type VoiceJobState =
  | { state: "idle" }
  | { state: "running"; jobId?: string; stopping: boolean; settled: number; total: number }
  | { state: "error"; message: string };

/**
 * La lecture à voix haute de la visionneuse : la file des bulles du chapitre,
 * le lecteur, et ce qu'il faut pour suivre la lecture (page à montrer, bulle à
 * mettre en avant). Les voix manquantes se génèrent d'ici, sur le serveur ; la
 * file se met à jour à mesure qu'elles arrivent.
 */
export function useReaderAudio({
  chapterId,
  pages,
  settings,
  title,
  onEntry,
}: {
  chapterId: string;
  pages: PageSummary[];
  settings: ReaderAudioSettings;
  title: string;
  /** Une bulle commence : la visionneuse l'amène à l'écran, ou rend \`false\` pour arrêter la lecture. */
  onEntry: (entry: ReadingEntry) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<ChapterReading | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voiceJob, setVoiceJob] = useState<VoiceJobState>({ state: "idle" });
  const { player, state } = useVoicePlayer({
    rate: settings.rate,
    volume: settings.volume,
    gapMs: settings.gapMs,
    browserVoice: settings.browserVoice,
    language: reading?.language ?? "fr",
    title,
  });

  const load = useCallback(async () => {
    try {
      const next = await api.getChapterReading(chapterId);
      setReading(next);
      setLoadError(null);
      return next;
    } catch (error) {
      setLoadError(errorMessage(error, "Les bulles du chapitre n’ont pas pu être lues."));
      return null;
    }
  }, [chapterId]);

  const entries = useMemo<ReadingEntry[]>(() => {
    if (!reading) return [];
    const indexOf = new Map(pages.map((page, index) => [page.id, index]));
    return reading.pages.flatMap((page) => {
      const pageIndex = indexOf.get(page.pageId);
      return pageIndex === undefined ? [] : page.zones.map((zone) => ({ pageIndex, zone }));
    });
  }, [reading, pages]);

  const items = useMemo<PlayItem[]>(
    () => entries.map(({ zone }) => ({ key: zone.regionId, text: zone.text, ...(zone.voice ? { url: zone.voice.url, words: zone.voice.words } : {}) })),
    [entries],
  );

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const onEntryRef = useRef(onEntry);
  onEntryRef.current = onEntry;

  useEffect(() => {
    player.onItem = (_item, index) => {
      const entry = entriesRef.current[index];
      if (entry && !onEntryRef.current(entry)) player.stop();
    };
  }, [player]);

  // Des voix sont arrivées : la file les prend sans couper la bulle en cours.
  useEffect(() => {
    player.replaceQueue(items);
  }, [player, items]);

  /** Lit à partir de la première bulle des pages données (celles à l'écran). */
  const playFrom = useCallback(
    async (pageIndexes: number[]) => {
      setOpen(true);
      let list = entriesRef.current;
      if (!reading) {
        const loaded = await load();
        if (!loaded) return;
        const indexOf = new Map(pages.map((page, index) => [page.id, index]));
        list = loaded.pages.flatMap((page) => {
          const pageIndex = indexOf.get(page.pageId);
          return pageIndex === undefined ? [] : page.zones.map((zone) => ({ pageIndex, zone }));
        });
        entriesRef.current = list;
      }
      if (list.length === 0) return;
      const first = list.findIndex((entry) => pageIndexes.includes(entry.pageIndex));
      const after = list.findIndex((entry) => entry.pageIndex > Math.max(...pageIndexes));
      const start = first >= 0 ? first : after >= 0 ? after : 0;
      player.play(
        list.map(({ zone }) => ({ key: zone.regionId, text: zone.text, ...(zone.voice ? { url: zone.voice.url, words: zone.voice.words } : {}) })),
        start,
      );
    },
    [reading, load, pages, player],
  );

  /** L (ou le bouton) : lit, met en pause, reprend. */
  const toggle = useCallback(
    (visible: number[]) => {
      if (state.status === "playing" || state.status === "loading") player.pause();
      else if (state.status === "paused") player.resume();
      else void playFrom(visible);
    },
    [state.status, player, playFrom],
  );

  /** Lit une bulle précise (un clic sur elle). */
  const playZone = useCallback(
    (regionId: string) => {
      const index = entriesRef.current.findIndex((entry) => entry.zone.regionId === regionId);
      if (index < 0) return;
      if (state.status === "idle") player.play(items, index);
      else player.jump(index);
    },
    [state.status, player, items],
  );

  const close = useCallback(() => {
    player.stop();
    setOpen(false);
  }, [player]);

  // ---- Génération des voix manquantes ----

  const jobTimer = useRef<number | null>(null);
  const watchJob = useCallback(async () => {
    try {
      const record = await api.getChapterServerJob(chapterId);
      const job = record ? chapterJobOf(record) : null;
      if (job?.kind === "voice" && job.running) {
        const { settled, total } = jobProgress(job);
        setVoiceJob((before) => {
          // Une page de plus a ses voix : la file les reprend.
          if (before.state !== "running" || before.settled !== settled) void load();
          return { state: "running", jobId: job.jobId, stopping: job.stopping === true, settled, total };
        });
        jobTimer.current = window.setTimeout(() => void watchJob(), 2000);
        return;
      }
      setVoiceJob(job?.failure && job.kind === "voice" ? { state: "error", message: job.failure } : { state: "idle" });
      void load();
    } catch {
      jobTimer.current = window.setTimeout(() => void watchJob(), 5000);
    }
  }, [chapterId, load]);
  useEffect(() => () => {
    if (jobTimer.current !== null) window.clearTimeout(jobTimer.current);
  }, []);

  /** La fenêtre « Voix » vient de se fermer : une génération a peut-être démarré, on la suit d'ici. */
  const followJob = useCallback(() => {
    if (jobTimer.current !== null) window.clearTimeout(jobTimer.current);
    void watchJob();
  }, [watchJob]);

  /** Arrête la génération en cours : les voix déjà faites restent. */
  const stopGeneration = useCallback(() => {
    if (voiceJob.state !== "running" || !voiceJob.jobId || voiceJob.stopping) return;
    setVoiceJob({ ...voiceJob, stopping: true });
    void stopJobRequest(voiceJob.jobId).then(followJob, (error: unknown) =>
      setVoiceJob({ state: "error", message: errorMessage(error, "La génération n’a pas pu être arrêtée. Réessayez.") }),
    );
  }, [voiceJob, followJob]);

  // À l'ouverture de la lecture : une génération déjà en cours sur le serveur se suit d'ici.
  useEffect(() => {
    if (open && !reading) void load().then(() => void watchJob());
  }, [open, reading, load, watchJob]);

  const current = state.index >= 0 ? entries[state.index] : undefined;
  return {
    open,
    setOpen,
    close,
    reading,
    loadError,
    reload: load,
    entries,
    state,
    current,
    toggle,
    playZone,
    next: () => player.next(),
    previous: () => player.previous(),
    stop: () => player.stop(),
    jump: (index: number) => player.jump(index),
    voiceJob,
    followJob,
    stopGeneration,
    missing: reading ? reading.zones - reading.voiced : 0,
  };
}

export type ReaderAudio = ReturnType<typeof useReaderAudio>;
