"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { api } from "../../lib/client";
import { errorMessage } from "../../lib/library-helpers";
import type { RegionVoice, ScanRegion, VoiceCast } from "../../lib/types";
import { castOf, isSpoken, isVoiceFresh, speechText, voiceUrl } from "../../lib/voice";
import { useVoicePlayer, type PlayItem } from "../../lib/voice-player";

/**
 * Les voix dans l'atelier : écouter une zone (sa voix est faite au besoin),
 * écouter la page d'un bout à l'autre, en sélectionnant chaque zone lue.
 *
 * Les voix obtenues ici ne passent pas par l'historique de la page : le
 * serveur les pose dans la page enregistrée (sans toucher à sa date, le rendu
 * reste à jour) et les garde rangées. L'atelier retient celles qu'il a
 * entendues, pour dire qu'elles sont prêtes.
 */
export function useWorkshopVoices({
  chapterId,
  pageId,
  folder,
  language,
  regions,
  onSelect,
}: {
  chapterId: string;
  pageId: string;
  folder: { id: string; cast?: VoiceCast };
  language: string;
  regions: ScanRegion[];
  onSelect: (regionId: string) => void;
}) {
  const [cast, setCast] = useState<VoiceCast | undefined>(folder.cast);
  const effectiveCast = useMemo(() => castOf({ cast }, language), [cast, language]);
  const [heard, setHeard] = useState<Map<string, RegionVoice>>(() => new Map());
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<{ regionId: string; message: string } | null>(null);
  const [castOpen, setCastOpen] = useState(false);
  // L'atelier lit des voix faites pour de bon : pas de voix du navigateur ici.
  const { player, state } = useVoicePlayer({ browserVoice: false, language, gapMs: 300 });
  const regionsRef = useRef(regions);
  regionsRef.current = regions;

  /** La voix de la zone, entendue ici ou enregistrée avec la page, si elle lit encore son texte avec la bonne voix. */
  const voiceOf = useCallback(
    (region: ScanRegion): RegionVoice | null => {
      for (const voice of [heard.get(region.id), region.voice]) {
        if (voice && isVoiceFresh({ ...region, voice }, effectiveCast)) return voice;
      }
      return null;
    },
    [heard, effectiveCast],
  );

  const itemFor = useCallback(
    (region: ScanRegion, fresh: boolean): PlayItem => {
      const ready = fresh ? null : voiceOf(region);
      const text = speechText(region.translation.text);
      if (ready) return { key: region.id, text, url: `${voiceUrl(ready.file)}?v=${ready.at}`, words: ready.words };
      return {
        key: region.id,
        text,
        load: async () => {
          setLoadingId(region.id);
          setError(null);
          try {
            const result = await api.speakZone(chapterId, { text: region.translation.text, kind: region.kind, speaker: region.speaker, fresh, pageId, regionId: region.id });
            setHeard((before) => new Map(before).set(region.id, result.voice));
            return { url: result.url, words: result.voice.words };
          } catch (failure) {
            setError({ regionId: region.id, message: errorMessage(failure, "La voix n’a pas pu être faite.") });
            throw failure;
          } finally {
            setLoadingId((current) => (current === region.id ? null : current));
          }
        },
      };
    },
    [chapterId, pageId, voiceOf],
  );

  /** Écoute une zone ; un second clic sur la zone qui joue l'arrête. */
  const listenZone = useCallback(
    (regionId: string, fresh = false) => {
      if (!fresh && state.key === regionId && state.status !== "idle") {
        player.stop();
        return;
      }
      const region = regionsRef.current.find((entry) => entry.id === regionId);
      if (!region || !isSpoken(region)) return;
      player.onItem = null;
      player.play([itemFor(region, fresh)]);
    },
    [player, itemFor, state.key, state.status],
  );

  /** Lit toutes les zones de la page dans l'ordre, à partir de la zone choisie s'il y en a une. */
  const listenPage = useCallback(
    (fromId?: string | null) => {
      if (state.status !== "idle" && state.total > 1) {
        player.stop();
        return;
      }
      const spoken = regionsRef.current.filter((region) => isSpoken(region));
      if (spoken.length === 0) return;
      const start = Math.max(0, spoken.findIndex((region) => region.id === fromId));
      player.onItem = (item) => onSelect(item.key);
      player.play(
        spoken.map((region) => itemFor(region, false)),
        start,
      );
    },
    [player, itemFor, onSelect, state.status, state.total],
  );

  return {
    cast: effectiveCast,
    folderCast: cast,
    setCast,
    castOpen,
    setCastOpen,
    voiceOf,
    listenZone,
    listenPage,
    stop: () => player.stop(),
    /** Zone lue en ce moment, et si toute la page est lue. */
    playingId: state.status === "idle" ? null : state.key,
    readingPage: state.status !== "idle" && state.total > 1,
    loadingId,
    error,
    state,
    spokenCount: regions.filter((region) => isSpoken(region)).length,
  };
}

export type WorkshopVoices = ReturnType<typeof useWorkshopVoices>;
