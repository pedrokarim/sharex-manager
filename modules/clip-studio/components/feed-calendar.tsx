"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarDays, List, Clock3, TriangleAlert } from "lucide-react";
import { Activity } from "./feed-status";
import { Button } from "@/components/ui/button";
import { FeedDate, FeedTime } from "./feed-fields";
import { FeedConfirmation } from "./feed-confirmation";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { callModule } from "../lib/client";
import { feedTime } from "./feed-form";
import {
  editableSlot,
  tooClose,
  upcoming,
  localDate,
  wallStamp,
  wallTime,
  pendingOutput,
  type Feed,
  type FeedRun,
  type Slot,
} from "../lib/feed-plan";

type Entry = { feed: Feed; slot: Slot; run?: FeedRun; label: string; key: string; day: string; editable: boolean };
function entries(feeds: Feed[], stage: (run: FeedRun) => string) {
  const rows: Entry[] = [];
  for (const feed of feeds) {
    const { zone } = feed.settings;
    for (const run of feed.runs) {
      if (!pendingOutput(run) && run.state !== "search" && run.state !== "creating" && run.output?.state !== "review") continue;
      const editable = editableSlot(feed, run, run);
      rows.push({ feed, slot: run, run, label: stage(run), day: localDate(run.at, zone), key: feed.id + "/export/" + run.at, editable });
    }
    for (const slot of upcoming(feed)) {
      rows.push({
        feed,
        slot,
        label: slot.trial
          ? "Essai"
          : feed.settings.delivery === "automatic" && feed.settings.timing === "scheduled"
            ? "Diffusion prévue"
            : "Objectif de création",
        day: localDate(slot.at, zone),
        key: feed.id + "/slot/" + slot.at,
        editable: editableSlot(feed, slot),
      });
    }
  }
  return rows.sort((a, b) => a.slot.at - b.slot.at);
}
function collision(entry: Entry, rows: Entry[]) {
  const policy = entry.run?.output?.policy ?? entry.feed.settings;
  if (entry.slot.trial || policy.delivery !== "automatic" || policy.timing !== "scheduled" || entry.run?.output?.state === "review")
    return false;
  return rows.some((other) => {
    const target = other.run?.output?.policy ?? other.feed.settings;
    return (
      other !== entry &&
      !other.slot.trial &&
      other.run?.output?.state !== "review" &&
      target.delivery === "automatic" &&
      target.timing === "scheduled" &&
      tooClose(policy, entry.slot.at, target, other.slot.at)
    );
  });
}
const dateLabel = (date: string) =>
  new Date(date + "T12:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
function monday(day: string) {
  return shift(day, -((new Date(day).getUTCDay() + 6) % 7));
}

type CalendarView = { week?: string; agenda: boolean };
export function FeedCalendar({
  calendar,
  setCalendar,
  feeds,
  visible,
  stage,
  admin,
  open,
  updated,
}: {
  calendar: CalendarView;
  setCalendar: (state: CalendarView) => void;
  feeds: Feed[];
  visible: Feed[];
  stage: (run: FeedRun) => string;
  admin: boolean;
  open: (feed: Feed) => void;
  updated: (feed: Feed) => void;
}) {
  const today = localDate(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const { week = monday(today), agenda } = calendar;
  const choose = (week: string) => setCalendar({ ...calendar, week });
  const toggle = (agenda: boolean) => setCalendar({ ...calendar, agenda });
  const [drag, grab] = useState<string>();
  const [over, highlight] = useState<string>();
  const [selected, select] = useState<Entry>();
  const [stamp, setStamp] = useState("");
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  const [notice, announce] = useState("");
  const all = useMemo(() => entries(feeds, stage), [feeds, stage]);
  const rows = all.filter((row) => visible.includes(row.feed));
  const days = Array.from({ length: 7 }, (_, i) => shift(week, i));
  function edit(entry: Entry, day = entry.day) {
    if (!admin || !entry.editable) {
      open(entry.feed);
      return;
    }
    warn("");
    announce("");
    select(entry);
    setStamp(day + wallStamp(entry.slot.at, entry.feed.settings.zone).slice(10));
  }
  async function save(skip = false) {
    if (!selected || busy) return;
    const { feed, run, slot } = selected;
    lock(true);
    warn("");
    try {
      const result = await callModule<Feed>(
        "rescheduleFeed",
        feed.id,
        run ? "export" : "slot",
        slot.at,
        skip ? null : stamp,
        slot.originalAt ?? slot.at,
      );
      updated(result);
      if (!skip) choose(monday(stamp.slice(0, 10)));
      announce(skip ? "Créneau sauté." : "Nouvel horaire enregistré pour « " + feed.settings.name + " ».");
      select(undefined);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Le planning a changé. Actualisez la page.");
    } finally {
      lock(false);
    }
  }
  const at = selected && wallTime(stamp, selected.feed.settings.zone);
  function card(entry: Entry) {
    const { feed, slot, run, day, label, key } = entry;
    const zone = feed.settings.zone;
    const movable = admin && entry.editable;
    const conflict = collision(entry, all);
    return (
      <button
        key={key}
        type="button"
        className={
          "grid w-full min-w-0 content-start gap-1 rounded-xl border bg-card p-2.5 text-left text-xs shadow-sm hover:bg-muted " +
          (movable ? "cursor-grab active:cursor-grabbing " : "") +
          (agenda ? "sm:grid-cols-3 sm:items-center sm:gap-4 sm:p-4 sm:text-sm" : "")
        }
        draggable={movable}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", key);
          grab(key);
        }}
        onDragEnd={() => {
          grab(undefined);
          highlight(undefined);
        }}
        onClick={() => edit(entry)}
      >
        <span className="grid min-w-0 gap-1">
          <strong className="tabular-nums">
            {agenda ? dateLabel(day) + " · " : ""}
            {wallStamp(slot.at, zone).slice(11)}
          </strong>
          <Activity run={run} label={label} />
        </span>
        <span className="grid min-w-0 gap-1">
          <strong className="min-w-0">{feed.settings.name}</strong>
          {run?.title && (
            <span className="min-w-0 truncate" title={run.title}>
              {run.title}
            </span>
          )}
        </span>
        <span className="grid min-w-0 gap-1 text-muted-foreground">
          <span>
            {run?.startedAt ? "Début" : "Préparation"} · {feedTime(run?.startedAt ?? slot.prepare, zone)}
          </span>
          <span>
            {zone}
            {feed.state === "paused" ? " · En pause" : ""}
          </span>
          {slot.originalAt && <span>Déplacé</span>}
          {conflict && (
            <span className="flex min-w-0 items-start gap-1 text-foreground">
              <TriangleAlert className="size-4 shrink-0" />
              Envois proches
            </span>
          )}
          <span className="font-medium text-foreground">{movable ? "Reprogrammer" : "Ouvrir le fil"}</span>
        </span>
      </button>
    );
  }
  return (
    <div className="grid min-w-0 gap-4 p-3 text-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant={!agenda ? "secondary" : "ghost"} aria-pressed={!agenda} onClick={() => toggle(false)}>
            <CalendarDays />
            Semaine
          </Button>
          <Button size="sm" variant={agenda ? "secondary" : "ghost"} aria-pressed={agenda} onClick={() => toggle(true)}>
            <List />
            Agenda
          </Button>
        </div>
        {!agenda && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button size="icon" variant="outline" aria-label="Semaine précédente" onClick={() => choose(shift(week, -7))}>
              <ChevronLeft />
            </Button>
            <strong>
              {dateLabel(week)} – {dateLabel(days[6])} {days[6].slice(0, 4)}
            </strong>
            <Button size="icon" variant="outline" aria-label="Semaine suivante" onClick={() => choose(shift(week, 7))}>
              <ChevronRight />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => choose(monday(today))}>
              Aujourd’hui
            </Button>
          </div>
        )}
      </div>
      <p className="text-muted-foreground">
        Les horaires suivent le fuseau de chaque fil. Le planning affiche les vidéos en cours, les sept prochains créneaux par fil et les
        déplacements enregistrés.
      </p>
      {admin && (
        <p>
          {agenda
            ? "Sélectionnez une vidéo pour changer sa date."
            : "Glissez une vidéo sur un jour ou sélectionnez-la pour changer sa date et son heure."}{" "}
          Les envois déjà engagés restent verrouillés.
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!rows.length ? (
        <p>Aucune préparation programmée.</p>
      ) : agenda ? (
        <div className="grid min-w-0 gap-2">{rows.map(card)}</div>
      ) : (
        <>
          {!rows.some((r) => days.includes(r.day)) && (
            <div className="flex flex-wrap items-center gap-2">
              Aucune vidéo cette semaine.
              <Button variant="outline" size="sm" onClick={() => choose(monday((rows.find((r) => r.day >= today) ?? rows[0]).day))}>
                Voir un créneau
              </Button>
            </div>
          )}
          <div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
            {days.map((day) => (
              <section
                key={day}
                data-day={day}
                onDragOver={(e) => {
                  if (drag) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    highlight(day);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const row = rows.find((r) => r.key === drag);
                  if (row) edit(row, day);
                  grab(undefined);
                  highlight(undefined);
                }}
                className={"grid min-w-0 content-start gap-2 rounded-xl bg-muted/50 p-2 " + (over === day ? "ring-2 ring-primary" : "")}
              >
                <h3 className="px-1 text-sm font-medium">{dateLabel(day)}</h3>
                {rows.some((r) => r.day === day) ? (
                  rows.filter((r) => r.day === day).map(card)
                ) : (
                  <p className="px-1 py-2 text-xs text-muted-foreground">Libre</p>
                )}
              </section>
            ))}
          </div>
        </>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(value) => {
          if (!value && !busy) select(undefined);
        }}
      >
        {selected && (
          <DialogContent className="[overflow-wrap:anywhere]">
            <DialogTitle className="pr-6">Reprogrammer une vidéo</DialogTitle>
            <DialogDescription>
              {selected.feed.settings.name} · {feedTime(selected.slot.at, selected.feed.settings.zone)} · {selected.feed.settings.zone}
            </DialogDescription>
            <div className="grid min-w-0 items-end gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
              <FeedDate
                label="Nouvelle date"
                value={stamp.slice(0, 10)}
                min={localDate(Date.now(), selected.feed.settings.zone)}
                max={selected.feed.settings.end}
                onChange={(date) => {
                  setStamp(date + stamp.slice(10));
                  warn("");
                }}
              />
              <div className="grid min-w-0 gap-1">
                <span>Heure</span>
                <FeedTime
                  label="Nouvelle heure"
                  value={stamp.slice(11)}
                  onChange={(time) => {
                    setStamp(stamp.slice(0, 11) + time);
                    warn("");
                  }}
                />
              </div>
            </div>
            <div className="grid min-w-0 gap-2 rounded-xl bg-muted p-3 text-sm">
              {selected.run ? (
                <p>Le MP4 est prêt. L’envoi automatique suivra le nouvel horaire.</p>
              ) : at ? (
                <p className="flex gap-2">
                  <Clock3 className="size-4 shrink-0" />
                  Préparation{" "}
                  {at - selected.feed.settings.lead * 60000 <= Date.now()
                    ? "immédiate"
                    : feedTime(at - selected.feed.settings.lead * 60000, selected.feed.settings.zone)}
                </p>
              ) : (
                <p>Vérifiez la date et l’heure locale.</p>
              )}
              <p>Les autres créneaux gardent leur horaire.</p>
              {selected.feed.settings.timing === "ready" && selected.feed.settings.delivery === "automatic" && (
                <p>Ce fil publie dès la fin du rendu.</p>
              )}
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex min-w-0 flex-wrap gap-2">
              <Button size="sm" disabled={busy || !at || at <= Date.now() || at === selected.slot.at} onClick={() => void save()}>
                Enregistrer
              </Button>
              {!selected.run && (
                <FeedConfirmation action="skip" feed={selected.feed} at={selected.slot.at} confirm={() => void save(true)}>
                  <Button size="sm" variant="outline" disabled={busy}>
                    Sauter ce créneau
                  </Button>
                </FeedConfirmation>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(selected.feed)}>
                Ouvrir le fil
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
