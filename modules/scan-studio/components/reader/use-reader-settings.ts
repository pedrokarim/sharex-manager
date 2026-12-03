"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_AUDIO_SETTINGS, defaultReaderSettings, parseAudioSettings, parseReaderSettings, type ReaderAudioSettings, type ReaderSettings } from "../../lib/reader";
import type { ReadingFormat } from "../../lib/types";

const SETTINGS_KEY = "scan-studio:reader";
const PAGE_KEY = "scan-studio:reader-page";
const AUDIO_KEY = "scan-studio:reader-audio";

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Réglages de lecture, gardés dans le navigateur pour chaque format : un
 * manga et un webtoon ne se lisent pas pareil. `null` tant que le format du
 * chapitre n'est pas connu.
 */
export function useReaderSettings(format: ReadingFormat | undefined) {
  const [settings, setSettings] = useState<ReaderSettings | null>(null);

  useEffect(() => {
    if (!format) return;
    setSettings(parseReaderSettings(readJson(`${SETTINGS_KEY}:${format}`), defaultReaderSettings(format)));
  }, [format]);

  const update = useCallback(
    (patch: Partial<ReaderSettings>) => {
      setSettings((current) => {
        if (!current || !format) return current;
        const next = { ...current, ...patch };
        window.localStorage.setItem(`${SETTINGS_KEY}:${format}`, JSON.stringify(next));
        return next;
      });
    },
    [format]
  );

  const reset = useCallback(() => {
    if (!format) return;
    window.localStorage.removeItem(`${SETTINGS_KEY}:${format}`);
    setSettings(defaultReaderSettings(format));
  }, [format]);

  return { settings, update, reset };
}

/** La page où la lecture d'un chapitre s'est arrêtée, pour y revenir à la prochaine ouverture. */
export function readSavedPage(chapterId: string): number {
  const saved = readJson(`${PAGE_KEY}:${chapterId}`);
  return typeof saved === "number" && Number.isInteger(saved) && saved >= 0 ? saved : 0;
}

export function savePage(chapterId: string, pageIndex: number) {
  try {
    window.localStorage.setItem(`${PAGE_KEY}:${chapterId}`, JSON.stringify(pageIndex));
  } catch {
    // Stockage plein ou refusé : la lecture reprendra au début, rien de plus.
  }
}

/** Réglages de la lecture à voix haute, les mêmes pour tous les formats. */
export function useReaderAudioSettings() {
  const [audio, setAudio] = useState<ReaderAudioSettings>(DEFAULT_AUDIO_SETTINGS);
  useEffect(() => setAudio(parseAudioSettings(readJson(AUDIO_KEY))), []);
  const updateAudio = useCallback((patch: Partial<ReaderAudioSettings>) => {
    setAudio((current) => {
      const next = { ...current, ...patch };
      try {
        window.localStorage.setItem(AUDIO_KEY, JSON.stringify(next));
      } catch {
        // Stockage refusé : le réglage vaut pour cette visite seulement.
      }
      return next;
    });
  }, []);
  return { audio, updateAudio };
}
