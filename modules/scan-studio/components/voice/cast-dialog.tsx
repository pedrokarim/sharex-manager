"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, UserRound } from "lucide-react";
import { FormStatus, useFeedback } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SpeedControl, ToneControl, useVoices, VoiceCredit, VoicePicker, type VoicesInfo } from "@/modules/clip-studio/components/voice-picker";
import { voiceSourceOf } from "@/modules/clip-studio/lib/voice-settings";
import { cn } from "@/lib/utils";
import { api } from "../../lib/client";
import { errorMessage } from "../../lib/library-helpers";
import type { VoiceCast, VoiceRole } from "../../lib/types";
import { VOICE_LIMITS, castOf, newCastId } from "../../lib/voice";

type RoleKey = "dialogue" | "narration" | "thought" | `character:${string}`;

const BASE_ROLES: { key: "dialogue" | "narration" | "thought"; label: string; hint: string }[] = [
  { key: "dialogue", label: "Bulles", hint: "Dialogues et cris dont le personnage n’est pas désigné." },
  { key: "narration", label: "Narration", hint: "Encadrés du narrateur." },
  { key: "thought", label: "Pensées", hint: "Bulles de pensée." },
];

/** « Siwis · Normale » : la voix d'un rôle en quelques mots. */
export function roleSummary(role: VoiceRole | undefined, voices: VoicesInfo | null): string {
  if (!role) return "Même voix que les bulles";
  const voice = voices?.voices.find((entry) => entry.id === role.voice);
  const name = voice?.label ?? role.voice.replace(/^[a-z]+:/, "").replace(/Neural$/, "");
  const pace = role.speed < 0.95 ? "posée" : role.speed > 1.05 ? "rapide" : "normale";
  return `${name} · ${pace}`;
}

/** Voix réglée dans le sélecteur : une voix locale garde son intonation, une voix en ligne n'en a pas. */
function withVoice(role: VoiceRole, voice: string): VoiceRole {
  return voiceSourceOf(voice) === "piper" ? { voice, speed: role.speed, tone: role.tone ?? "balanced" } : { voice, speed: role.speed };
}

/**
 * Les voix d'un dossier : une pour les bulles, une pour la narration et une
 * pour les pensées (ou la même que les bulles), et une par personnage. Chaque
 * zone de l'atelier peut ensuite être donnée à un personnage.
 */
export function CastDialog({
  open,
  onOpenChange,
  folderId,
  cast,
  language,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folderId: string;
  cast: VoiceCast | undefined;
  /** Langue de la traduction : elle décide de la voix proposée d'office. */
  language: string;
  onSaved: (cast: VoiceCast) => void;
}) {
  const { info, failed, prepare } = useVoices();
  const [draft, setDraft] = useState<VoiceCast>(() => castOf({ cast }, language));
  const [selected, setSelected] = useState<RoleKey>("dialogue");
  const [saving, setSaving] = useState(false);
  const feedback = useFeedback();

  useEffect(() => {
    if (!open) return;
    setDraft(structuredClone(castOf({ cast }, language)));
    setSelected("dialogue");
    feedback.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- à l'ouverture seulement
  }, [open]);

  const member = selected.startsWith("character:") ? draft.characters.find((entry) => `character:${entry.id}` === selected) : undefined;
  const baseKey = selected.startsWith("character:") ? null : (selected as "dialogue" | "narration" | "thought");
  const inherits = baseKey !== null && baseKey !== "dialogue" && !draft[baseKey];
  const role: VoiceRole = member ? member.role : baseKey ? (draft[baseKey] ?? draft.dialogue) : draft.dialogue;
  const selectedVoice = useMemo(() => info?.voices.find((entry) => entry.id === role.voice), [info, role.voice]);
  const local = voiceSourceOf(role.voice) === "piper";

  const setRole = (next: VoiceRole) =>
    setDraft((before) => {
      if (member) return { ...before, characters: before.characters.map((entry) => (entry.id === member.id ? { ...entry, role: next } : entry)) };
      if (baseKey) return { ...before, [baseKey]: next };
      return before;
    });

  const addCharacter = () => {
    if (draft.characters.length >= VOICE_LIMITS.characters) return;
    const id = newCastId();
    setDraft((before) => ({ ...before, characters: [...before.characters, { id, name: `Personnage ${before.characters.length + 1}`, role: { ...before.dialogue } }] }));
    setSelected(`character:${id}`);
  };

  const removeCharacter = (id: string) => {
    setDraft((before) => ({ ...before, characters: before.characters.filter((entry) => entry.id !== id) }));
    setSelected("dialogue");
  };

  const save = async () => {
    const unnamed = draft.characters.find((entry) => !entry.name.trim());
    if (unnamed) {
      setSelected(`character:${unnamed.id}`);
      feedback.error("Donnez un nom à chaque personnage.");
      return;
    }
    setSaving(true);
    feedback.clear();
    try {
      const folder = await api.updateFolder(folderId, { cast: draft });
      onSaved(folder.cast ?? draft);
      onOpenChange(false);
    } catch (error) {
      feedback.error(errorMessage(error, "Les voix n’ont pas pu être enregistrées."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Voix du dossier</DialogTitle>
          <DialogDescription>
            Qui lit quoi dans la lecture à voix haute. Une zone donnée à un personnage prend sa voix ; les autres prennent celle de leur type de texte.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:overflow-hidden">
          <nav aria-label="Rôles" className="flex min-w-0 flex-col gap-1 sm:overflow-y-auto">
            {BASE_ROLES.map((entry) => (
              <RoleButton
                key={entry.key}
                active={selected === entry.key}
                label={entry.label}
                summary={roleSummary(entry.key === "dialogue" ? draft.dialogue : draft[entry.key], info)}
                onClick={() => setSelected(entry.key)}
              />
            ))}
            <p className="mt-3 px-2 text-xs font-medium text-muted-foreground">Personnages</p>
            {draft.characters.length === 0 && <p className="px-2 text-xs text-muted-foreground">Aucun pour l’instant.</p>}
            {draft.characters.map((entry) => (
              <RoleButton
                key={entry.id}
                active={selected === `character:${entry.id}`}
                label={entry.name || "Sans nom"}
                summary={roleSummary(entry.role, info)}
                icon
                onClick={() => setSelected(`character:${entry.id}`)}
              />
            ))}
            <Button type="button" variant="ghost" size="sm" className="mt-1 justify-start gap-2" disabled={draft.characters.length >= VOICE_LIMITS.characters} onClick={addCharacter}>
              <Plus className="h-4 w-4" />
              Ajouter un personnage
            </Button>
          </nav>

          <section className="flex min-w-0 flex-col gap-3 sm:overflow-y-auto sm:pr-1" aria-label="Voix du rôle choisi">
            {member ? (
              <div className="flex min-w-0 items-end gap-2">
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <Label htmlFor="scan-cast-name">Nom du personnage</Label>
                  <Input
                    id="scan-cast-name"
                    value={member.name}
                    maxLength={VOICE_LIMITS.name}
                    onChange={(event) => {
                      const name = event.target.value;
                      setDraft((before) => ({ ...before, characters: before.characters.map((entry) => (entry.id === member.id ? { ...entry, name } : entry)) }));
                    }}
                  />
                </div>
                <Button type="button" variant="outline" size="icon" onClick={() => removeCharacter(member.id)} aria-label={`Retirer ${member.name || "ce personnage"}`} title="Retirer ce personnage">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{BASE_ROLES.find((entry) => entry.key === baseKey)?.hint}</p>
            )}

            {baseKey && baseKey !== "dialogue" && (
              <div className="flex items-center justify-between gap-4 rounded-md border px-3 py-2">
                <Label htmlFor="scan-cast-inherit" className="font-normal">
                  Même voix que les bulles
                </Label>
                <Switch
                  id="scan-cast-inherit"
                  checked={inherits}
                  onCheckedChange={(checked) =>
                    setDraft((before) => {
                      const next = { ...before };
                      if (checked) delete next[baseKey];
                      else next[baseKey] = { ...before.dialogue };
                      return next;
                    })
                  }
                />
              </div>
            )}

            {failed ? (
              <p className="text-sm text-destructive">La liste des voix n’a pas pu être lue : le module Clip Studio, qui fournit les voix, est peut-être désactivé.</p>
            ) : inherits ? null : (
              <>
                <VoicePicker value={role.voice} onChange={(voice) => setRole(withVoice(role, voice))} voices={info} onPrepare={prepare} speed={role.speed} tone={role.tone} remember={false} />
                <div className={cn("grid gap-3", local && "sm:grid-cols-2")}>
                  <div className="grid min-w-0 gap-1.5">
                    <span className="text-xs font-medium">Débit</span>
                    <SpeedControl value={role.speed} onChange={(speed) => setRole({ ...role, speed })} />
                  </div>
                  {local && (
                    <div className="grid min-w-0 gap-1.5">
                      <span className="text-xs font-medium">Intonation</span>
                      <ToneControl value={role.tone ?? "balanced"} onChange={(tone) => setRole({ ...role, tone })} />
                    </div>
                  )}
                </div>
                <VoiceCredit voice={selectedVoice} />
              </>
            )}
          </section>
        </div>

        <div>
          <FormStatus state={feedback.state} className="pb-4" />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="button" loading={saving} onClick={() => void save()}>
              Enregistrer les voix
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RoleButton({ active, label, summary, icon, onClick }: { active: boolean; label: string; summary: string; icon?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-primary/10 text-foreground" : "hover:bg-muted"
      )}
    >
      {icon && <UserRound aria-hidden className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />}
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-sm font-medium" title={label}>
          {label}
        </span>
        <span className="truncate text-xs text-muted-foreground" title={summary}>
          {summary}
        </span>
      </span>
    </button>
  );
}
