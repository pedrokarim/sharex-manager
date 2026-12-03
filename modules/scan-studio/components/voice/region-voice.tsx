"use client";

import { Play, RefreshCw, Square, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useVoices } from "@/modules/clip-studio/components/voice-picker";
import { cn } from "@/lib/utils";
import { SKIPPED_KINDS } from "../../lib/translate-zones";
import type { ScanRegion } from "../../lib/types";
import { isSpoken, roleFor, voiceState } from "../../lib/voice";
import { roleSummary } from "./cast-dialog";
import type { WorkshopVoices } from "./use-workshop-voices";

const BY_KIND = "__kind";

/** La voix d'une zone dans l'inspecteur : qui la lit, où en est sa voix, l'écouter. */
export function RegionVoiceSection({
  region,
  voices,
  onSpeakerChange,
}: {
  region: ScanRegion;
  voices: WorkshopVoices;
  onSpeakerChange: (speaker: string | undefined) => void;
}) {
  const { info } = useVoices();
  const cast = voices.cast;
  const unread = SKIPPED_KINDS.includes(region.kind);
  const spoken = isSpoken(region);
  const ready = voices.voiceOf(region);
  const state = ready ? "fresh" : voiceState(region, cast);
  const playing = voices.playingId === region.id;
  const loading = voices.loadingId === region.id;
  const error = voices.error?.regionId === region.id ? voices.error.message : null;
  const speaker = region.speaker && cast.characters.some((entry) => entry.id === region.speaker) ? region.speaker : BY_KIND;

  if (unread) {
    return <p className="text-xs text-muted-foreground">Les onomatopées et le texte du décor ne sont pas lus à voix haute.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <Select value={speaker} onValueChange={(value) => onSpeakerChange(value === BY_KIND ? undefined : value)}>
          <SelectTrigger size="sm" className="min-w-0 flex-1 text-xs [&>span]:truncate" aria-label="Personnage qui parle">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={BY_KIND}>Selon le type de zone</SelectItem>
            {cast.characters.length > 0 && <SelectSeparator />}
            {cast.characters.map((entry) => (
              <SelectItem key={entry.id} value={entry.id}>
                {entry.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" onClick={() => voices.setCastOpen(true)} aria-label="Voix du dossier" title="Voix du dossier : personnages et voix">
          <Users className="h-3.5 w-3.5" />
        </Button>
      </div>
      <p className="truncate text-xs text-muted-foreground" title={roleSummary(roleFor(region, cast), info)}>
        Voix : {roleSummary(roleFor(region, cast), info)}
      </p>

      {!spoken ? (
        <p className="text-xs text-muted-foreground">Rien à lire tant que la zone n’a pas de traduction.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" loading={loading} onClick={() => voices.listenZone(region.id)}>
              {playing && !loading ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3.5 w-3.5" />}
              {loading ? "Voix en cours…" : playing ? "Arrêter" : "Écouter la zone"}
            </Button>
            {state !== "none" && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                disabled={loading}
                onClick={() => voices.listenZone(region.id, true)}
                title="Refait la voix de cette zone : une voix locale ne dit jamais deux fois la phrase de la même façon"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Nouvelle prise
              </Button>
            )}
          </div>
          <p className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")} role={error ? "alert" : undefined}>
            {error ??
              (state === "fresh"
                ? `Voix prête${ready ? ` · ${(ready.durationMs / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s` : ""}.`
                : state === "stale"
                  ? "Le texte ou la voix ont changé : la voix sera refaite à la prochaine écoute."
                  : "Pas encore de voix : elle sera faite à la première écoute.")}
          </p>
        </>
      )}
    </div>
  );
}
