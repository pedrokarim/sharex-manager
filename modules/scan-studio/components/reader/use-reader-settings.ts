"use client";

import { useCallback, useEffect, useState } from "react";
import { defaultReaderSettings, parseReaderSettings, type ReaderSettings } from "../../lib/reader";
import type { ReadingFormat } from "../../lib/types";

const SETTINGS_KEY = "scan-studio:reader";
const PAGE_KEY = "scan-studio:reader-page";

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
