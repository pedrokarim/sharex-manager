"use client";

import { useState, useEffect, useMemo } from "react";
import { CalendarClock, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeedSummary, FeedAmount, FeedDate, FeedTime } from "./feed-fields";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
  windowsFor,
  forecastSlots,
  type Feed,
  type FeedSettings,
} from "../lib/feed-plan";
import { BrandPicker, AspectPicker, ChoiceChip, IMAGE_SOURCE_LABELS, IMAGE_SOURCE_HELP } from "./create-options";
import { findsImages, IMAGE_SOURCE_MODES } from "../lib/image-search-types";

import { FeedSelect } from "./feed-select";
import { MediaSettings, ChannelSettings } from "./feed-options";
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
  const { days } = settings;
  const [chosen, setChosen] = useState("shared");
  const day = days.includes(Number(chosen)) ? chosen : "shared";
  const personal = day !== "shared";
  const windows = personal ? windowsFor(settings, Number(day)) : settings.windows;
  const zones = useMemo(
    () =>
      Object.fromEntries(
        [...new Set([settings.zone, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((zone) => [zone, zone.replaceAll("_", " ")]),
      ),
    [settings.zone],
  );
  function update({ windows }: { windows: FeedSettings["windows"] }) {
    patch(personal ? { overrides: { ...settings.overrides, [day]: windows } } : { windows });
  }
  const available = [18, 12, 9, 21, 15, 7, ...Array.from({ length: 24 }, (_, i) => i)]
    .map((hour) => clockTime(hour * 60))
    .find((time) => windows.every((w) => time < w.from || time > w.to));
  function change(index: number, from: string, to: string) {
    update({ windows: windows.map((w, i) => (i === index ? { from, to } : w)) });
  }
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-semibold">Rythme de création</legend>
      <FeedSelect label="Fuseau horaire" value={settings.zone} options={zones} change={(zone) => patch({ zone })} />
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
            {settings.overrides?.[day] && days.includes(day) ? " •" : ""}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{weeklyRhythm(settings)}. Une vidéo par créneau les jours sélectionnés.</p>
      <FeedSelect
        label="Horaires à modifier"
        value={day}
        options={{
          shared: "Horaires communs",
          ...Object.fromEntries(days.map((day) => [day, weekdays[day] + (settings.overrides?.[day] ? " · personnalisé" : " · commun")])),
        }}
        change={setChosen}
      />
      {personal &&
        (settings.overrides?.[day] ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const overrides = { ...settings.overrides };
              delete overrides[day];
              patch({ overrides });
            }}
          >
            Reprendre les horaires communs
          </Button>
        ) : (
          <p>Le prochain changement s’appliquera uniquement au {weekdays[Number(day)].toLowerCase()}.</p>
        ))}
      {windows.map(({ from, to }, i) => (
        <div key={i} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-2">
          <FeedTime
            label={(from === to ? "Heure du créneau " : "Début du créneau ") + (i + 1)}
            value={from}
            min={i ? minutes(windows[i - 1].to) + 1 : 0}
            max={from !== to ? minutes(to) - 1 : windows[i + 1] ? minutes(windows[i + 1].from) - 1 : 1439}
            onChange={(time) => change(i, time, from === to ? time : to)}
          />
          {from !== to && (
            <>
              <span className="text-muted-foreground">à</span>
              <FeedTime
                label={"Fin du créneau " + (i + 1)}
                value={to}
                min={minutes(from) + 1}
                max={windows[i + 1] ? minutes(windows[i + 1].from) - 1 : 1439}
                onChange={(time) => change(i, from, time)}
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
              onClick={() => update({ windows: windows.filter((_, index) => index !== i) })}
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
          onClick={() => update({ windows: [...windows, { from: available, to: available }].sort((a, b) => a.from.localeCompare(b.from)) })}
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

export function weeklyRhythm(s: FeedSettings) {
  const count = s.days.reduce((total, day) => total + windowsFor(s, day).length, 0);
  return count + (count > 1 ? " vidéos" : " vidéo") + " par semaine";
}

export function useTargets() {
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
  feeds,
  targets,
  feed,
  busy,
  save,
  close,
}: {
  targets: ReturnType<typeof useTargets>;
  feed?: Feed;
  feeds: Feed[];
  busy: boolean;
  save: (settings: FeedSettings, activate: boolean) => void;
  close: () => void;
}) {
  const [simulate, setSimulate] = useState(false);
  const [s, set] = useState(() => feed?.settings ?? defaults());

  const [visual, show] = useState(false);
  const [selected, select] = useState<FeedBlock>("schedule");
  const visible = (block: FeedBlock) => !visual || block === selected;
  const kits = useBrandKits();
  const [mail, setMail] = useState(false);
  const [available, setAvailable] = useState<boolean>();
  useEffect(() => {
    void callModule<{ available: boolean; mail?: boolean }>("getRendererStatus")
      .then((result) => {
        setAvailable(result.available === true);
        setMail(result.mail === true);
      })
      .catch(() => setAvailable(false));
  }, []);
  const patch = (changes: Partial<FeedSettings>) => set((prev) => ({ ...prev, ...changes }));
  const now = Date.now();
  const valid = feedSettings.safeParse(s).success;
  const blocked =
    valid && budgetStatus(feed ? { ...feed, settings: s } : { id: "", settings: s, state: "draft", runs: [], completed: 0 }, now).blocked;
  const reset = feed && feed.exceptions?.length && scheduleKey(s) !== scheduleKey(feed.settings);
  const after = Math.max(now, feed ? cursor(feed) : 0);
  const preview: Feed = feed
    ? { ...feed, settings: s, exceptions: reset ? undefined : feed.exceptions }
    : { id: "", settings: s, completed: 0, runs: [], state: "draft" };
  const projection = useMemo(() => (simulate && valid ? forecastSlots(preview, feeds, now) : null), [simulate, valid, s, feed, feeds]);
  const slots = valid ? futureSlots(preview, after, 5) : [];
  const previous = feed && valid ? futureSlots(feed, after, 5) : [];
  const held = feed?.runs.filter(
    (r) => r.output?.policy.delivery === "automatic" && ["waiting", "rendering", "scheduled"].includes(r.output.state),
  ).length;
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
                <Checkbox checked={s.news} onCheckedChange={(checked) => patch({ news: checked === true })} />
                Uniquement des actualités sourcées de moins de 72 h
              </label>
              <details className="space-y-3">
                <FeedSummary>Filtrer les sujets</FeedSummary>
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
              <RadioGroup
                aria-label="Mode de diffusion"
                value={s.delivery}
                onValueChange={(delivery) => {
                  if (delivery === "project" || delivery === "review" || delivery === "automatic") patch({ delivery });
                }}
              >
                {(["project", "review", "automatic"] as const).map((value, index) => (
                  <label
                    key={value}
                    className="flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 has-[[data-state=checked]]:bg-muted"
                  >
                    <RadioGroupItem value={value} className="mt-1" />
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
              </RadioGroup>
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
                    <Checkbox checked={s.kids} onCheckedChange={(checked) => patch({ kids: checked === true })} />
                    Vidéos destinées aux enfants
                  </label>
                  <p className="text-muted-foreground">
                    Les services qui exigent un choix manuel restent en attente. L’envoi privé exige une chaîne compatible.
                  </p>
                  {!s.accountIds.length && <p role="alert">Sélectionnez au moins un compte.</p>}
                  {s.news && (
                    <label className="flex items-start gap-2">
                      <Checkbox
                        className="mt-1"
                        checked={s.webSearch}
                        onCheckedChange={(checked) => patch({ webSearch: checked === true })}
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
                    return {
                      ...current,
                      accountIds,
                      channelOptions: current.channelOptions?.filter((o) => accountIds.includes(o.accountId)),
                      routes: current.routes?.filter((r) => accountIds.includes(r.accountId)),
                    };
                  })
                }
              />
              {s.delivery === "automatic" && <ChannelSettings settings={s} patch={patch} targets={targets} />}
              {(s.accountIds.length > 0 || s.reviewTerms) && <ChannelRules settings={s} targets={targets} patch={patch} />}
            </>
          )}
          {visible("schedule") && (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <FeedDate label="À partir du" value={s.start} max={s.end} onChange={(start) => patch({ start })} />
              <FeedDate
                label="Dernier jour (facultatif)"
                value={s.end ?? ""}
                min={s.start}
                clearable
                onChange={(end) => patch({ end: end || undefined })}
              />
              <FeedAmount label="Limite de projets" optional min={1} max={1000} value={s.limit} onChange={(limit) => patch({ limit })} />
              <FeedAmount label="Avance de préparation" unit="min" min={0} max={1440} value={s.lead} onChange={(lead) => patch({ lead })} />
              <FeedAmount
                label="Créations maximum par jour"
                min={1}
                max={24}
                value={s.dailyBudget}
                onChange={(dailyBudget) => patch({ dailyBudget })}
              />
              <FeedAmount
                label="Créations maximum par mois"
                optional
                min={1}
                max={744}
                value={s.monthlyBudget}
                onChange={(monthlyBudget) => patch({ monthlyBudget })}
              />
              <BudgetFields settings={s} patch={patch} />
              <label className="flex min-w-0 items-start gap-2 sm:col-span-2">
                <Checkbox
                  className="mt-1"
                  checked={!!s.emailAlerts}
                  disabled={!mail && !s.emailAlerts}
                  onCheckedChange={(v) => patch({ emailAlerts: v === true })}
                />
                <span>
                  Envoyer les alertes et demandes de relecture par courriel à l’adresse configurée sur le serveur, même quand Clip Studio
                  est fermé.
                  {!mail && (
                    <span className="block text-muted-foreground">Adresse d’alerte ou messagerie à configurer sur le serveur.</span>
                  )}
                </span>
              </label>
              {s.delivery === "automatic" && (
                <>
                  <FeedAmount
                    label="Écart entre envois"
                    unit="min"
                    min={0}
                    max={1440}
                    value={s.spacing}
                    onChange={(spacing) => patch({ spacing })}
                  />
                  <FeedAmount
                    label="Retard admis à heure fixe"
                    unit="min"
                    min={1}
                    max={180}
                    value={s.tolerance}
                    onChange={(tolerance) => patch({ tolerance })}
                  />
                </>
              )}
            </div>
          )}
          {visible("media") && (
            <details className="min-w-0 space-y-3" open>
              <FeedSummary>Montage et illustrations</FeedSummary>
              {kits?.length ? <BrandPicker kits={kits} value={s.kitId} onChange={(kitId) => patch({ kitId })} /> : null}
              <AspectPicker value={s.aspect} onChange={(aspect) => patch({ aspect })} />
              <div className="flex min-w-0 flex-wrap gap-2">
                {IMAGE_SOURCE_MODES.map((mode) => (
                  <ChoiceChip
                    key={mode}
                    selected={s.imageSource === mode}
                    onClick={() => patch({ imageSource: mode, ...(!findsImages(mode) && { webClips: false, allowMissingImages: false }) })}
                  >
                    {IMAGE_SOURCE_LABELS[mode]}
                  </ChoiceChip>
                ))}
              </div>
              <p className="text-muted-foreground">{IMAGE_SOURCE_HELP[s.imageSource]}</p>
              {findsImages(s.imageSource) && (
                <div className="grid min-w-0 gap-3">
                  <label className="flex min-w-0 cursor-pointer items-start gap-2">
                    <Checkbox className="mt-1" checked={!!s.webClips} onCheckedChange={(value) => patch({ webClips: value === true })} />
                    <span className="min-w-0">
                      Chercher des extraits vidéo sur YouTube et Twitch
                      <span className="block text-muted-foreground">
                        Les extraits restent muets. Si la vidéo est indisponible, Clip Studio cherche une image.
                      </span>
                    </span>
                  </label>
                  <label className="flex min-w-0 cursor-pointer items-start gap-2">
                    <Checkbox
                      className="mt-1"
                      checked={!!s.allowMissingImages}
                      onCheckedChange={(value) => patch({ allowMissingImages: value === true })}
                    />
                    <span className="min-w-0">Autoriser les passages sans illustration. Les contrôles de droits restent actifs.</span>
                  </label>
                </div>
              )}
              {!(s.delivery === "automatic" && s.news) && (
                <label className="flex items-start gap-2">
                  <Checkbox className="mt-1" checked={s.webSearch} onCheckedChange={(checked) => patch({ webSearch: checked === true })} />
                  Vérifier le script sur le web et étendre la recherche d’images au web si elle est activée. Les droits restent à vérifier.
                </label>
              )}
              <label className="flex items-center gap-2">
                <Checkbox checked={s.narration} onCheckedChange={(checked) => patch({ narration: checked === true })} />
                Narration
              </label>
              <MediaSettings settings={s} patch={patch} />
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
          {slots.map((slot, index) => (
            <div key={slot.at} className="flex flex-wrap items-center justify-between gap-1 py-3 tabular-nums">
              {feed && previous[index] && (previous[index].at !== slot.at || previous[index].prepare !== slot.prepare) && (
                <span className="w-full text-xs text-muted-foreground">
                  Avant · {feedTime(previous[index].at, feed.settings.zone)} · Début {feedTime(previous[index].prepare, feed.settings.zone)}{" "}
                  ({feed.settings.zone})
                </span>
              )}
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
        {valid && previous.length > slots.length && (
          <p>
            Créneaux retirés de l’aperçu ·{" "}
            {previous
              .slice(slots.length)
              .map((slot) => feedTime(slot.at, feed!.settings.zone))
              .join(", ")}
          </p>
        )}
        {!!held && <p role="alert">Vidéos qui passeront en relecture après enregistrement : {held}.</p>}
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={simulate}
          disabled={!valid && !simulate}
          onClick={() => setSimulate(!simulate)}
        >
          <CalendarClock />
          {simulate ? "Masquer la simulation" : "Simuler sur 30 jours"}
        </Button>
        {projection && (
          <div className="grid min-w-0 gap-2 rounded-xl bg-muted p-3">
            <strong>
              {projection.length} {projection.length === 1 ? "créneau" : "créneaux"} sur 30 jours
            </strong>
            <p>
              {s.estimateCents ? "Estimation avant plafonds · " + euros(projection.length * s.estimateCents) : "Coût de création inconnu"}
            </p>
            <p className="text-xs text-foreground">
              À partir d’aujourd’hui ou de la date de début. Les conflits possibles tiennent compte des autres fils actifs avant filtrage
              des titres.
            </p>
            <div className="max-h-60 min-w-0 space-y-2 overflow-y-auto">
              {projection.map(({ slot, conflict }) => (
                <p key={slot.at} className="tabular-nums">
                  {feedTime(slot.at, s.zone)}
                  {conflict && <strong> · Envois proches</strong>}
                </p>
              ))}
            </div>
          </div>
        )}
        {s.estimateCents ? <p>Estimation par tentative : {euros(s.estimateCents)}</p> : null}
        {blocked && <p role="alert">Budget insuffisant ce mois-ci. Ajustez le plafond dans Calendrier ou conservez le brouillon.</p>}
        {reset ? <p role="alert">Ce changement de calendrier efface les déplacements et les créneaux sautés à venir.</p> : null}
        <p>Clip Studio cherche les sujets sur le web. Chaque tentative peut consommer des crédits, même si le projet échoue.</p>
        {s.delivery === "automatic" && (
          <p className="font-medium">
            {s.channelOptions?.some((o) => o.privacy === "public") && s.privacy === "private" && (
              <strong className="block">Attention, certaines chaînes diffuseront en public.</strong>
            )}
            Envoi{" "}
            {s.channelOptions?.some((o) => o.privacy && o.privacy !== s.privacy)
              ? "avec visibilité personnalisée par chaîne"
              : s.privacy === "private"
                ? "privé"
                : "public"}{" "}
            sur un maximum de {s.accountIds.length} compte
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
