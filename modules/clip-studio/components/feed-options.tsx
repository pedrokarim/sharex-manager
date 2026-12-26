"use client";
import { useVoices, SpeedControl, ToneControl, VoiceCredit } from "./voice-picker";
import { FeedAmount, FeedSummary } from "./feed-fields";
import { FeedSelect } from "./feed-select";
import { MOOD_LABELS } from "./music-panel";
import { TEMPLATES } from "./create-options";
import { Textarea } from "@/components/ui/textarea";
import { IDEA_TEMPLATES } from "../lib/idea-types";
import { MOODS } from "../lib/music-moods";
import { TONE_IDS, maxTargetSeconds, MIN_TARGET_SECONDS, voiceSourceOf } from "../lib/voice-settings";
import type { FeedSettings } from "../lib/feed-plan";
import type { PublishTargets } from "./publish-shared";
type Props = { settings: FeedSettings; patch: (changes: Partial<FeedSettings>) => void };
function VoiceSettings({ settings: s, patch }: Props) {
  const { info, failed } = useVoices();
  const voices = info?.voices ?? [];
  const voice = voices.find((v) => v.id === s.voice);
  return (
    <>
      <FeedSelect
        label="Voix de narration"
        value={s.voice ?? "auto"}
        options={{
          auto: "Voix de la marque ou du projet",
          ...(s.voice ? { [s.voice]: s.voice } : {}),
          ...Object.fromEntries(voices.map((v) => [v.id, v.label])),
        }}
        change={(id) => patch({ voice: id === "auto" ? undefined : id, voiceSpeed: undefined, voiceTone: undefined })}
      />
      {failed && <p role="alert">Impossible de charger les voix.</p>}
      {s.voice && (
        <>
          <VoiceCredit voice={voice} />
          <SpeedControl value={s.voiceSpeed ?? 1} onChange={(voiceSpeed) => patch({ voiceSpeed })} />
          {voiceSourceOf(s.voice) === "piper" && (
            <ToneControl value={s.voiceTone ?? "balanced"} onChange={(tone) => patch({ voiceTone: TONE_IDS.find((t) => t === tone) })} />
          )}
        </>
      )}
    </>
  );
}
export function MediaSettings({ settings: s, patch }: Props) {
  return (
    <div className="grid min-w-0 gap-3">
      <FeedSelect
        label="Modèle de montage"
        value={s.template ?? "auto"}
        options={{
          auto: "Selon le sujet",
          ...Object.fromEntries(TEMPLATES.filter((t) => IDEA_TEMPLATES.some((id) => id === t.id)).map((t) => [t.id, t.label])),
        }}
        change={(id) => patch({ template: IDEA_TEMPLATES.find((t) => t === id) })}
      />
      <FeedAmount
        label="Durée visée"
        placeholder="Selon le sujet"
        optional
        unit="s"
        min={MIN_TARGET_SECONDS}
        max={maxTargetSeconds(s.aspect)}
        value={s.targetSeconds}
        onChange={(targetSeconds) => patch({ targetSeconds })}
      />
      {s.narration && <VoiceSettings settings={s} patch={patch} />}
      <FeedSelect
        label="Musique de fond"
        value={s.music ?? "none"}
        options={{ none: "Aucune", auto: "Selon le sujet", ...MOOD_LABELS }}
        change={(id) => patch({ music: id === "auto" ? id : MOODS.find((m) => m === id) })}
      />
      {s.music && (
        <p className="text-muted-foreground">
          Clip Studio choisit dans la bibliothèque musicale. Si les droits demandent une confirmation, la vidéo attend votre accord.
        </p>
      )}
    </div>
  );
}
export function ChannelSettings({ settings: s, patch, targets }: Props & { targets?: PublishTargets | null }) {
  if (!s.accountIds.length) return null;
  return (
    <details className="min-w-0 space-y-3">
      <FeedSummary>Personnaliser les envois automatiques</FeedSummary>
      {s.accountIds.map((accountId) => {
        const account = targets?.accounts.find((a) => a.id === accountId);
        const entry = s.channelOptions?.find((o) => o.accountId === accountId) ?? { accountId, suffix: "" };
        function update(changes: Partial<typeof entry>) {
          const next = { ...entry, ...changes };
          const channelOptions = (s.channelOptions ?? []).filter((o) => o.accountId !== accountId);
          if (next.suffix || next.privacy) channelOptions.push(next);
          patch({ channelOptions });
        }
        return (
          <fieldset key={accountId} className="grid min-w-0 gap-3 rounded-xl border p-3">
            <legend className="max-w-full font-medium">{account ? account.displayName + " · " + account.connectorLabel : accountId}</legend>
            <FeedSelect
              label="Visibilité"
              value={entry.privacy ?? "default"}
              options={{
                default: s.privacy === "private" ? "Comme le fil (privée)" : "Comme le fil (publique)",
                private: "Privée",
                public: "Publique",
              }}
              change={(p) => update({ privacy: p === "public" || p === "private" ? p : undefined })}
            />
            <label className="grid min-w-0 gap-1">
              Texte ajouté à la description ou à la légende
              <Textarea value={entry.suffix} maxLength={500} onChange={(e) => update({ suffix: e.target.value })} />
            </label>
          </fieldset>
        );
      })}
    </details>
  );
}
