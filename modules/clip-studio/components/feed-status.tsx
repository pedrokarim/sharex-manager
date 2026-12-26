"use client";
import {
  CalendarClock,
  CircleCheck,
  CircleAlert,
  CircleDashed,
  Clock3,
  FilePenLine,
  Pause,
  Play,
  SkipForward,
  Square,
  Eye,
} from "lucide-react";
import { JOB_LABELS } from "../lib/post-types";
import { Spinner } from "@/components/ui/spinner";
import { deliveryWait, type Feed, type FeedRun } from "../lib/feed-plan";
export const labels = { draft: "Brouillon", active: "Actif", paused: "En pause", stopped: "Arrêté", finished: "Terminé" };
const states = { draft: FilePenLine, active: Play, paused: Pause, stopped: Square, finished: CircleCheck };

const stages = {
  search: "Recherche du sujet",
  creating: "Montage en cours",
  done: "Projet prêt",
  error: "Échec",
  skipped: "Créneau sauté",
  waiting: "En attente du rendu",
  rendering: "Encodage",
  review: "À valider",
  scheduled: "Envoi prévu",
  sending: "Diffusion en cours",
  sent: "Diffusion terminée",
  blocked: "Intervention requise",
};
const icons = {
  search: Spinner,
  creating: Spinner,
  rendering: Spinner,
  sending: Spinner,
  waiting: CircleDashed,
  review: Eye,
  scheduled: CalendarClock,
  sent: CircleCheck,
  done: CircleCheck,
  blocked: CircleAlert,
  error: CircleAlert,
  skipped: SkipForward,
};
export function failed(run: FeedRun) {
  return run.state === "error" || run.output?.state === "blocked";
}

export function failureMessage(run: FeedRun) {
  const step = run.steps?.find((step) => step.state === "error");
  const account = run.output?.accounts?.find((a) => a.note && ["failed", "cancelled"].includes(a.state));
  const phase = run.output
    ? run.output.exportId
      ? "Diffusion"
      : "Rendu MP4"
    : step?.label || (run.title || run.jobId ? "Création" : "Recherche du sujet");
  const reason = run.note || step?.detail || (account && account.name + " · " + account.note);
  return phase + " · " + (reason || "Le service n’a transmis aucun détail.");
}

export function FailureReason({ run }: { run?: FeedRun }) {
  if (!run || !failed(run)) return null;
  return <span className="block min-w-0 text-sm font-normal text-foreground [overflow-wrap:anywhere]">{failureMessage(run)}</span>;
}

export function stage(run: FeedRun) {
  const wait = deliveryWait(run);
  if (wait) return JOB_LABELS[wait];
  return stages[run.output?.state ?? run.state] + (run.output?.state === "rendering" ? " · " + (run.output.progress ?? 0) + " %" : "");
}
export function FeedState({ state }: { state: Feed["state"] }) {
  const Icon = states[state];
  return (
    <span
      className={
        "inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium " +
        (state === "active" ? "bg-primary/10 text-primary" : "bg-muted text-foreground")
      }
    >
      <Icon className="size-3" aria-hidden />
      {labels[state]}
    </span>
  );
}
export function Activity({ run, label }: { run?: FeedRun; label?: string }) {
  const state = run?.output?.state ?? run?.state;
  const Icon = run && deliveryWait(run) ? Clock3 : state ? icons[state] : Clock3;
  return (
    <span
      className={
        "inline-flex min-w-0 items-center gap-2 " + (Icon === Spinner ? "text-primary" : Icon === CircleAlert ? "text-destructive" : "")
      }
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0">{label ?? (run && stage(run))}</span>
    </span>
  );
}
export function CurrentActivity({ feed }: { feed: Feed }) {
  const running = feed.runs.find((r) => !deliveryWait(r) && icons[r.output?.state ?? r.state] === Spinner);
  const pending = feed.runs.find((r) => r.output && ["sending", "waiting", "scheduled", "blocked", "review"].includes(r.output.state));
  if (running) return <Activity run={running} />;
  if (feed.runs[0] && failed(feed.runs[0])) return <Activity run={feed.runs[0]} />;
  if (pending) return <Activity run={pending} />;
  if (feed.state === "active" && feed.next)
    return (
      <Activity
        label={feed.next.trial ? "Essai en attente" : feed.next.prepare <= Date.now() ? "En attente de démarrage" : "Préparation planifiée"}
      />
    );
  return feed.runs.length ? <Activity run={feed.runs[0]} /> : <span className="text-muted-foreground">Aucune vidéo créée</span>;
}
