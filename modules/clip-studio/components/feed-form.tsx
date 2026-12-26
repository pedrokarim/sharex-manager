"use client";

import { useState, useEffect } from "react";
import { CalendarClock, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useBrandKits, callModule } from "../lib/client";
import { BudgetFields } from "./feed-usage";
import { FeedEditor, ChannelRules, blockTitles } from "./feed-editor";
import type { FeedBlock } from "../lib/feed-plan";
import { AccountsColumn } from "./accounts-column";
import type { PublishTargets } from "./publish-shared";
import {
  availableDestinations,
  clockTime,
  minutes,
  feedSettings,
  localDate,
  euros,
  budgetStatus,
  cursor,
  scheduleKey,
  futureSlots,
  planSlots,
  type Feed,
  type FeedSettings,
} from "../lib/feed-plan";
import { BrandPicker, AspectPicker, ChoiceChip, IMAGE_SOURCE_LABELS, IMAGE_SOURCE_HELP } from "./create-options";
import { IMAGE_SOURCE_MODES } from "../lib/image-search-types";

const presets = [
  { name: "Actus anime", topic: "Annonces officielles de nouvelles saisons d’anime en France, sans rumeurs ni spoilers." },
  { name: "Actus gacha", topic: "Nouvelles bannières et mises à jour annoncées par les éditeurs de jeux gacha." },
  { name: "", topic: "" },
];
const weekdays = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
export const feedTime = (at: number, zone: string) =>
  new Date(at).toLocaleString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  });
function defaults(): FeedSettings {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    ...presets[0],
    zone,
    seed: Math.floor(Math.random() * 2147483647),
    news: true,
    webSearch: false,
    accountIds: [],
    delivery: "project",
    timing: "scheduled",
    tolerance: 15,
    dailyBudget: 6,
    spacing: 30,
    domains: "",
    excluded: "",
    privacy: "private",
    kids: false,
    days: [1, 2, 3, 4, 5, 6, 0],
    windows: [{ from: "14:00", to: "16:00" }],
    start: localDate(Date.now(), zone),
    lead: 120,
    aspect: "9:16",
    narration: true,
    imageSource: "find",
    kitId: null,
  };
}

function RhythmPicker({ settings, patch }: { settings: FeedSettings; patch: (changes: Partial<FeedSettings>) => void }) {
  const { days, windows } = settings;
  const available = [18, 12, 9, 21, 15, 7, ...Array.from({ length: 24 }, (_, i) => i)]
    .map((hour) => clockTime(hour * 60))
    .find((time) => windows.every((w) => time < w.from || time > w.to));
  function change(index: number, from: string, to: string) {
    patch({ windows: windows.map((w, i) => (i === index ? { from, to } : w)) });
  }
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-semibold">Rythme de création</legend>
      <div className="grid grid-cols-7 gap-1">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => (
          <button
            key={day}
            type="button"
            aria-label={weekdays[day]}
            title={weekdays[day]}
            aria-pressed={days.includes(day)}
            className="min-w-0 rounded-lg border py-2 text-xs font-medium hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => patch({ days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] })}
          >
            {weekdays[day].slice(0, 3)}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{weeklyRhythm(settings)}. Une vidéo par créneau les jours sélectionnés.</p>
      {windows.map(({ from, to }, i) => (
        <div key={i} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-2">
          <Input
            aria-label={"Début du créneau " + (i + 1)}
            type="time"
            className="min-w-0 flex-1 basis-24 bg-background"
            value={from}
            onChange={(e) => change(i, e.target.value, from === to ? e.target.value : to)}
          />
          {from !== to && (
            <>
              <span>à</span>
              <Input
                type="time"
                aria-label={"Fin du créneau " + (i + 1)}
                className="min-w-0 flex-1 basis-24 bg-background"
                value={to}
                onChange={(e) => change(i, from, e.target.value)}
              />
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!from || (from === to && minutes(from) + 1 >= (windows[i + 1] ? minutes(windows[i + 1].from) : 1440))}
            onClick={() =>
              change(
                i,
                from,
                from === to ? clockTime(Math.min(minutes(from) + 120, windows[i + 1] ? minutes(windows[i + 1].from) - 1 : 1439)) : from,
              )
            }
          >
            {from === to ? "Plage variable" : "Heure fixe"}
          </Button>
          {windows.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={"Retirer le créneau " + (i + 1)}
              onClick={() => patch({ windows: windows.filter((_, index) => index !== i) })}
            >
              <X />
            </Button>
          )}
        </div>
      ))}
      {windows.length < 6 && available && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => patch({ windows: [...windows, { from: available, to: available }].sort((a, b) => a.from.localeCompare(b.from)) })}
        >
          <Plus />
          Ajouter un créneau
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        Dans une plage, Clip Studio choisit une heure différente selon la date. Les créneaux doivent se suivre sans se chevaucher.
      </p>
    </fieldset>
  );
}

export function weeklyRhythm({ days, windows }: FeedSettings) {
  const count = days.length * windows.length;
  return count + (count > 1 ? " vidéos" : " vidéo") + " par semaine";
}

function useTargets() {
  const [targets, setTargets] = useState<PublishTargets | null>();
  useEffect(() => {
    let active = true;
    void callModule<PublishTargets>("listPublishTargets")
      .then((value) => {
        if (active) setTargets(value);
      })
      .catch(() => {
        if (active) setTargets(null);
      });
    return () => {
      active = false;
    };
  }, []);
  return targets;
}
function FeedAccounts({
  ids,
  change,
  targets,
}: {
  ids: string[];
  targets: ReturnType<typeof useTargets>;
  change: (update: (current: string[]) => string[]) => void;
}) {
  if (!targets)
    return (
      <p className="text-muted-foreground">
        {targets === null ? "Comptes indisponibles. Vous pourrez choisir les chaînes dans Publier." : "Chargement des comptes…"}
      </p>
    );
  const usable = availableDestinations(ids, targets.accounts);
  return (
    <div className="min-w-0 space-y-3">
      {targets.accounts.length ? (
        <AccountsColumn
          targets={targets}
          checked={new Set(usable)}
          onToggle={(account, on) => change((current) => (on ? [...current, account.id] : current.filter((id) => id !== account.id)))}
        />
      ) : (
        <p>Aucune chaîne vidéo connectée. Le fil peut préparer des projets sans compte.</p>
      )}
      {usable.length !== ids.length && (
        <Button variant="outline" size="sm" onClick={() => change(() => usable)}>
          Retirer les comptes indisponibles
        </Button>
      )}
      {targets.accounts.length > 0 && (
        <p className="text-muted-foreground">
          Chaque compte reçoit le même montage. Le mode de diffusion détermine si vous devez confirmer l’envoi.
        </p>
      )}
    </div>
  );
}

export function FeedForm({
  feed,
  busy,
  save,
  close,
}: {
  feed?: Feed;
  busy: boolean;
  save: (settings: FeedSettings, activate: boolean) => void;
  close: () => void;
}) {
  const [s, set] = useState(() => feed?.settings ?? defaults());
  const targets = useTargets();
  const [visual, show] = useState(false);
  const [selected, select] = useState<FeedBlock>("schedule");
  const visible = (block: FeedBlock) => !visual || block === selected;
  const kits = useBrandKits();
  const [available, setAvailable] = useState<boolean>();
  useEffect(() => {
    void callModule<{ available: boolean }>("getRendererStatus")
      .then((result) => setAvailable(result.available === true))
      .catch(() => setAvailable(false));
  }, []);
  const patch = (changes: Partial<FeedSettings>) => set((prev) => ({ ...prev, ...changes }));
  const now = Date.now();
  const valid = feedSettings.safeParse(s).success;
  const blocked =
    valid && budgetStatus(feed ? { ...feed, settings: s } : { id: "", settings: s, state: "draft", runs: [], completed: 0 }, now).blocked;
  const reset = feed && feed.exceptions?.length && scheduleKey(s) !== scheduleKey(feed.settings);
  const slots = valid
    ? feed
      ? futureSlots({ ...feed, settings: s, exceptions: reset ? undefined : feed.exceptions }, Math.max(now, cursor(feed)), 5)
      : planSlots(s, now, 5)
    : [];
  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-wrap gap-2 xl:col-span-2">
        <Button size="sm" variant={!visual ? "secondary" : "ghost"} aria-pressed={!visual} onClick={() => show(false)}>
          Formulaire
        </Button>
        <Button size="sm" variant={visual ? "secondary" : "ghost"} aria-pressed={visual} onClick={() => show(true)}>
          Pipeline
        </Button>
      </div>
      {visual && (
        <section className="min-w-0 rounded-2xl border bg-card p-4 text-sm">
          <FeedEditor settings={s} targets={targets} patch={patch} rhythm={weeklyRhythm(s)} selected={selected} select={select} />
        </section>
      )}
      <div className="grid min-w-0 gap-5">
        <section className="min-w-0 space-y-5 rounded-2xl border bg-card p-4 text-sm sm:p-6">
          {visual && <h2 className="font-semibold">{blockTitles[selected]}</h2>}
          {visible("subject") && (
            <>
              {!feed && (
                <div className="flex flex-wrap gap-2">
                  {presets.map((p) => (
                    <ChoiceChip
                      key={p.name}
                      selected={p.name ? s.name === p.name : !presets.some((item) => item.name && item.name === s.name)}
                      onClick={() => patch({ ...p, news: !!p.name })}
                    >
                      {p.name || "Thème libre"}
                    </ChoiceChip>
                  ))}
                </div>
              )}
              <label className="grid min-w-0 gap-2">
                Nom du fil
                <Input value={s.name} maxLength={80} onChange={(e) => patch({ name: e.target.value })} />
              </label>
              <label className="grid min-w-0 gap-2">
                Sujet et consignes
                <Textarea rows={3} value={s.topic} maxLength={300} onChange={(e) => patch({ topic: e.target.value })} />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={s.news} onChange={(e) => patch({ news: e.target.checked })} />
                Uniquement des actualités sourcées de moins de 72 h
              </label>
              <details className="space-y-3">
                <summary className="cursor-pointer font-semibold">Filtrer les sujets</summary>
                <label className="grid gap-1">
                  Domaines autorisés, séparés par des virgules
                  <Input placeholder="exemple.fr, exemple.org" value={s.domains} onChange={(e) => patch({ domains: e.target.value })} />
                </label>
                <label className="grid gap-1">
                  Mots à exclure, séparés par des virgules
                  <Input value={s.excluded} onChange={(e) => patch({ excluded: e.target.value })} />
                </label>
              </details>
            </>
          )}
          {visible("schedule") && <RhythmPicker settings={s} patch={patch} />}
          {visible("delivery") && (
            <fieldset className="min-w-0 space-y-3">
              <legend className="font-semibold">Jusqu’où aller ?</legend>
              <div className="grid gap-2">
                {(["project", "review", "automatic"] as const).map((value, index) => (
                  <label key={value} className="flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 has-checked:bg-muted">
                    <input
                      type="radio"
                      name="delivery"
                      checked={s.delivery === value}
                      className="mt-1"
                      onChange={() => patch({ delivery: value })}
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {["Préparer le projet", "Exporter et attendre mon accord", "Publier automatiquement"][index]}
                      </span>
                      <span className="text-muted-foreground">
                        {
                          [
                            "Je termine le montage dans l’éditeur.",
                            "Le serveur crée le MP4. Je confirme dans Publier.",
                            "Le serveur envoie la vidéo aux comptes sélectionnés après contrôle.",
                          ][index]
                        }
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {s.delivery !== "project" && available === false && (
                <p role="alert">Le moteur de rendu est absent du serveur. Choisissez la préparation du projet.</p>
              )}
              {s.delivery === "automatic" && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <ChoiceChip selected={s.timing === "scheduled"} onClick={() => patch({ timing: "scheduled" })}>
                      À l’heure prévue
                    </ChoiceChip>
                    <ChoiceChip selected={s.timing === "ready"} onClick={() => patch({ timing: "ready" })}>
                      Dès que prête
                    </ChoiceChip>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ChoiceChip selected={s.privacy === "private"} onClick={() => patch({ privacy: "private" })}>
                      Privée
                    </ChoiceChip>
                    <ChoiceChip selected={s.privacy === "public"} onClick={() => patch({ privacy: "public" })}>
                      Publique
                    </ChoiceChip>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={s.kids} onChange={(e) => patch({ kids: e.target.checked })} />
                    Vidéos destinées aux enfants
                  </label>
                  <p className="text-muted-foreground">
                    Les services qui exigent un choix manuel restent en attente. L’envoi privé exige une chaîne compatible.
                  </p>
                  {!s.accountIds.length && <p role="alert">Sélectionnez au moins un compte.</p>}
                  {s.news && (
                    <label className="flex items-start gap-2">
                      <input
                        className="mt-1"
                        type="checkbox"
                        checked={s.webSearch}
                        onChange={(e) => patch({ webSearch: e.target.checked })}
                      />
                      Autoriser la vérification web obligatoire pour la diffusion automatique des actualités et la recherche web des images
                      existantes.
                    </label>
                  )}
                </>
              )}
            </fieldset>
          )}
          {visible("channels") && (
            <>
              <FeedAccounts
                targets={targets}
                ids={s.accountIds}
                change={(update) =>
                  set((current) => {
                    const accountIds = update(current.accountIds);
                    return { ...current, accountIds, routes: current.routes?.filter((r) => accountIds.includes(r.accountId)) };
                  })
                }
              />
              {(s.accountIds.length > 0 || s.reviewTerms) && <ChannelRules settings={s} targets={targets} patch={patch} />}
            </>
          )}
          {visible("schedule") && (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1">
                À partir du
                <Input type="date" value={s.start} onChange={(e) => patch({ start: e.target.value })} />
              </label>
              <label className="grid min-w-0 gap-1">
                Dernier jour (facultatif)
                <Input type="date" min={s.start} value={s.end ?? ""} onChange={(e) => patch({ end: e.target.value || undefined })} />
              </label>
              <label className="grid min-w-0 gap-1">
                Limite de projets
                <Input
                  type="number"
                  placeholder="Sans limite"
                  min={1}
                  max={1000}
                  value={s.limit ?? ""}
                  onChange={(e) => patch({ limit: e.target.value ? Number(e.target.value) : undefined })}
                />
              </label>
              <label className="grid min-w-0 gap-1">
                Avance en minutes
                <Input type="number" min={0} max={1440} value={s.lead} onChange={(e) => patch({ lead: Number(e.target.value) })} />
              </label>
              <label className="grid min-w-0 gap-1">
                Créations maximum par jour
                <Input
                  type="number"
                  min={1}
                  max={24}
                  value={s.dailyBudget}
                  onChange={(e) => patch({ dailyBudget: Number(e.target.value) })}
                />
              </label>
              <label className="grid min-w-0 gap-1">
                Créations maximum par mois
                <Input
                  type="number"
                  min={1}
                  max={744}
                  placeholder="Sans limite"
                  value={s.monthlyBudget ?? ""}
                  onChange={(e) => patch({ monthlyBudget: e.target.value ? Number(e.target.value) : undefined })}
                />
              </label>
              <BudgetFields settings={s} patch={patch} />
              {s.delivery === "automatic" && (
                <>
                  <label className="grid min-w-0 gap-1">
                    Écart entre envois (min)
                    <Input
                      type="number"
                      min={0}
                      max={1440}
                      value={s.spacing}
                      onChange={(e) => patch({ spacing: Number(e.target.value) })}
                    />
                  </label>
                  <label className="grid min-w-0 gap-1">
                    Retard admis à heure fixe (min)
                    <Input
                      type="number"
                      min={1}
                      max={180}
                      value={s.tolerance}
                      onChange={(e) => patch({ tolerance: Number(e.target.value) })}
                    />
                  </label>
                </>
              )}
            </div>
          )}
          {visible("media") && (
            <details className="min-w-0 space-y-3" open>
              <summary className="cursor-pointer font-semibold">Montage et illustrations</summary>
              {kits?.length ? <BrandPicker kits={kits} value={s.kitId} onChange={(kitId) => patch({ kitId })} /> : null}
              <AspectPicker value={s.aspect} onChange={(aspect) => patch({ aspect })} />
              <div className="flex min-w-0 flex-wrap gap-2">
                {IMAGE_SOURCE_MODES.map((mode) => (
                  <ChoiceChip key={mode} selected={s.imageSource === mode} onClick={() => patch({ imageSource: mode })}>
                    {IMAGE_SOURCE_LABELS[mode]}
                  </ChoiceChip>
                ))}
              </div>
              <p className="text-muted-foreground">{IMAGE_SOURCE_HELP[s.imageSource]}</p>
              {!(s.delivery === "automatic" && s.news) && (
                <label className="flex items-start gap-2">
                  <input className="mt-1" type="checkbox" checked={s.webSearch} onChange={(e) => patch({ webSearch: e.target.checked })} />
                  Vérifier le script sur le web et étendre la recherche d’images au web si elle est activée. Les droits restent à vérifier.
                </label>
              )}
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={s.narration} onChange={(e) => patch({ narration: e.target.checked })} />
                Narration
              </label>
            </details>
          )}
        </section>
      </div>
      <aside
        className={"min-w-0 space-y-4 rounded-2xl border bg-card p-4 text-sm sm:p-6 " + (visual ? "xl:col-span-2" : "xl:sticky xl:top-4")}
      >
        <h2 className="flex items-center gap-2 font-semibold">
          <CalendarClock className="size-5 text-primary" />
          Prochains projets
        </h2>
        <p className="text-muted-foreground">{s.zone} · Heures visées pour la fin du montage</p>
        <div aria-live="polite" className="divide-y">
          {slots.map((slot) => (
            <div key={slot.at} className="flex flex-wrap items-center justify-between gap-1 py-3 tabular-nums">
              <strong>{feedTime(slot.at, s.zone)}</strong>
              <span className="text-xs text-muted-foreground">
                Début {slot.prepare <= now ? "immédiat" : feedTime(slot.prepare, s.zone)}
              </span>
            </div>
          ))}
          {!slots.length && (
            <p>
              {valid
                ? "Aucun créneau à venir. Vérifiez la période et la limite."
                : s.ceilingCents !== undefined && !s.estimateCents
                  ? "Ajoutez une estimation par tentative dans Calendrier."
                  : s.estimateCents === 0 || s.ceilingCents === 0
                    ? "Vérifiez les montants dans Calendrier (deux décimales au maximum)."
                    : s.routes?.some((r) => !r.words.replaceAll(",", "").trim())
                      ? "Complétez les conditions dans Chaînes."
                      : s.delivery === "automatic" && !s.accountIds.length
                        ? "Sélectionnez un compte dans Chaînes."
                        : s.delivery === "automatic" && s.news && !s.webSearch
                          ? "Autorisez la vérification web dans Diffusion."
                          : "Vérifiez le nom, le sujet (3 caractères minimum), les jours et les horaires."}
            </p>
          )}
        </div>
        {s.estimateCents ? <p>Estimation par tentative : {euros(s.estimateCents)}</p> : null}
        {blocked && <p role="alert">Budget insuffisant ce mois-ci. Ajustez le plafond dans Calendrier ou conservez le brouillon.</p>}
        {reset ? <p role="alert">Ce changement de calendrier efface les déplacements et les créneaux sautés à venir.</p> : null}
        <p>Clip Studio cherche les sujets sur le web. Chaque tentative peut consommer des crédits, même si le projet échoue.</p>
        {s.delivery === "automatic" && (
          <p className="font-medium">
            Envoi {s.privacy === "private" ? "privé" : "public"} sur un maximum de {s.accountIds.length} compte
            {s.accountIds.length > 1 ? "s" : ""} {s.timing === "ready" ? "dès la fin du rendu" : "à l’heure prévue"}, sauf si une règle
            impose une relecture.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || blocked || !slots.length || (s.delivery !== "project" && !available)} onClick={() => save(s, true)}>
            Démarrer
          </Button>
          <Button variant="outline" disabled={busy || !valid} onClick={() => save(s, false)}>
            {feed?.state === "paused" ? "Enregistrer" : "Garder en brouillon"}
          </Button>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Annuler
          </Button>
        </div>
      </aside>
    </div>
  );
}
