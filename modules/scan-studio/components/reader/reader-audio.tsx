"use client";

import { AudioLines, Pause, Play, SkipBack, SkipForward, Square, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { AUDIO_RATES, zoneRect, type AudioHighlight, type ReaderAudioSettings } from "../../lib/reader";
import type { ReadingZone } from "../../lib/types";
import { alignWordsToText } from "../../lib/voice";
import type { ReaderAudio } from "./use-reader-audio";

const rateLabel = (rate: number) => `×${rate.toLocaleString("fr-FR")}`;

/**
 * La barre de la lecture à voix haute, sous la page : bulle précédente,
 * lecture, bulle suivante, où l'on en est, la vitesse, et les voix qui
 * manquent encore (à générer d'ici).
 */
export function AudioBar({
  audio,
  settings,
  onSettings,
  onToggle,
  onGenerate,
}: {
  audio: ReaderAudio;
  settings: ReaderAudioSettings;
  onSettings: (patch: Partial<ReaderAudioSettings>) => void;
  onToggle: () => void;
  /** Ouvre la fenêtre « Voix » : les pages, le coût, puis la confirmation. */
  onGenerate: () => void;
}) {
  const { state, reading, current, voiceJob, missing } = audio;
  const playing = state.status === "playing";
  const loading = state.status === "loading";
  const total = audio.entries.length;
  const position =
    state.index >= 0 && current
      ? `Bulle ${state.index + 1} sur ${total} · page ${current.pageIndex + 1}`
      : reading
        ? total === 0
          ? "Aucune bulle traduite à lire"
          : `${total} ${total < 2 ? "bulle" : "bulles"} à lire`
        : audio.loadError ?? "Lecture des bulles…";

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t bg-background px-2 py-1.5" role="group" aria-label="Lecture à voix haute">
      <div className="flex shrink-0 items-center">
        <Button variant="ghost" size="icon-sm" disabled={state.index <= 0} onClick={audio.previous} aria-label="Bulle précédente" title="Bulle précédente (B)">
          <SkipBack className="h-4 w-4" />
        </Button>
        <Button
          variant="default"
          size="icon-sm"
          disabled={reading !== null && total === 0}
          onClick={onToggle}
          aria-label={playing || loading ? "Mettre en pause" : "Lire"}
          title={playing || loading ? "Mettre en pause (L)" : "Lire (L)"}
        >
          {loading ? <Spinner className="size-4" /> : playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
        <Button variant="ghost" size="icon-sm" disabled={state.index < 0 || state.index >= total - 1} onClick={audio.next} aria-label="Bulle suivante" title="Bulle suivante (N)">
          <SkipForward className="h-4 w-4" />
        </Button>
      </div>

      <p className={cn("order-last min-w-0 basis-full truncate text-sm tabular-nums sm:order-none sm:flex-1 sm:basis-auto", audio.loadError && !reading && "text-destructive")} title={position}>
        {position}
        {state.source === "browser" && <span className="text-muted-foreground"> · voix du navigateur</span>}
        {state.error && <span className="text-destructive"> · {state.error}</span>}
      </p>

      <span className="flex-1 sm:hidden" />
      {voiceJob.state === "running" ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <Spinner className="size-3.5" />
            <span className="hidden min-[440px]:inline">Voix : page</span> {Math.min(voiceJob.total, voiceJob.settled + 1)} sur {voiceJob.total}
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            disabled={voiceJob.stopping || !voiceJob.jobId}
            onClick={audio.stopGeneration}
            title="Arrête la génération : les voix déjà faites restent"
          >
            <Square className="h-3 w-3 fill-current" />
            {voiceJob.stopping ? "Arrêt…" : "Arrêter"}
          </Button>
        </span>
      ) : (
        missing > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1.5 text-xs"
            onClick={onGenerate}
            title={voiceJob.state === "error" ? voiceJob.message : `${missing} ${missing < 2 ? "voix manquante" : "voix manquantes"} : les générer sur le serveur, avec les voix du dossier`}
            aria-label={`Générer ${missing < 2 ? "la voix manquante" : `les ${missing} voix manquantes`}`}
          >
            <AudioLines className="h-3.5 w-3.5" />
            {missing}
            <span className="hidden min-[440px]:inline">{missing < 2 ? "voix manquante" : "voix manquantes"}</span>
          </Button>
        )
      )}

      <Select value={String(settings.rate)} onValueChange={(value) => onSettings({ rate: Number(value) })}>
        <SelectTrigger size="sm" className="h-7 w-[4.5rem] shrink-0 text-xs tabular-nums" aria-label="Vitesse de lecture" title="Vitesse de lecture">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {AUDIO_RATES.map((rate) => (
            <SelectItem key={rate} value={String(rate)}>
              {rateLabel(rate)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={audio.close} aria-label="Fermer la lecture à voix haute" title="Fermer la lecture à voix haute">
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** Le texte de la bulle lue, le mot prononcé en évidence. */
export function AudioCaption({ audio }: { audio: ReaderAudio }) {
  const { state, current } = audio;
  if (state.status === "idle" || !current) return null;
  const parts = alignWordsToText(state.text, state.words);
  return (
    <div className="border-t bg-background/95 px-4 py-2" aria-live="off">
      <p className="mx-auto max-w-3xl text-center text-base leading-relaxed">
        {current.zone.speaker && <span className="mr-2 text-sm font-semibold text-primary">{current.zone.speaker}</span>}
        {parts.map((part, index) => (
          <span
            key={index}
            className={cn(
              "rounded-sm transition-colors",
              part.word >= 0 && part.word === state.word && "bg-primary text-primary-foreground",
              part.word >= 0 && part.word < state.word && "text-foreground",
              (part.word < 0 || part.word > state.word) && "text-muted-foreground"
            )}
          >
            {part.text}
          </span>
        ))}
      </p>
    </div>
  );
}

/**
 * Les bulles d'une page, posées sur son image : la bulle lue mise en avant,
 * et, quand la lecture est ouverte, chaque bulle se lit d'un clic.
 */
export function ZoneLayer({
  zones,
  translated,
  scale,
  currentId,
  highlight,
  interactive,
  onPick,
}: {
  zones: ReadingZone[];
  /** L'image montrée est le rendu traduit : la bulle se repère par la boîte du texte traduit. */
  translated: boolean;
  /** Largeur affichée sur largeur de la page. */
  scale: number;
  currentId: string | null;
  highlight: AudioHighlight;
  interactive: boolean;
  onPick: (regionId: string) => void;
}) {
  if (!scale || zones.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-0">
      {zones.map((zone) => {
        const rect = zoneRect(zone, translated, scale);
        const active = zone.regionId === currentId;
        const style = { left: rect.left, top: rect.top, width: rect.width, height: rect.height, transform: rect.rotation ? `rotate(${rect.rotation}deg)` : undefined };
        return (
          <div key={zone.regionId} className="contents">
            {active && highlight !== "none" && (
              <div
                aria-hidden
                className={cn(
                  "absolute rounded-xl transition-all duration-300",
                  highlight === "outline" ? "ring-4 ring-primary/80 ring-offset-2 ring-offset-transparent" : "shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
                )}
                style={style}
              />
            )}
            {interactive && (
              <button
                type="button"
                className="pointer-events-auto absolute cursor-pointer rounded-xl outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
                style={style}
                onClick={() => onPick(zone.regionId)}
                aria-label={`Lire la bulle : ${zone.text.slice(0, 60)}`}
                title="Lire cette bulle"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
