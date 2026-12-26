"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight, Layers, Plus, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth-client";
import { ScreenHeader } from "../components/screen-header";
import { FeedForm, feedTime, weeklyRhythm } from "../components/feed-form";
import { callModule } from "../lib/client";
import { FeedInbox } from "../components/feed-inbox";
import { RunUsage, UsageSummary } from "../components/feed-usage";
import { FeedCalendar } from "../components/feed-calendar";
import { FeedPipeline } from "../components/feed-pipeline";
import { exportHref, publishHref } from "../components/export-card";
import { canPause, pendingOutput, budgetStatus, euros, type Feed, type FeedCommand, type FeedRun } from "../lib/feed-plan";

const labels = { draft: "Brouillon", active: "Actif", paused: "En pause", stopped: "Arrêté", finished: "Terminé" };
const stages = {
  search: "Recherche du sujet",
  creating: "Montage en cours",
  done: "Projet prêt",
  error: "Échec",
  skipped: "Créneau sauté",
};

const outputs = {
  waiting: "En attente du rendu",
  rendering: "Encodage",
  review: "À valider",
  scheduled: "Envoi prévu",
  sending: "Diffusion en cours",
  sent: "Diffusion terminée",
  blocked: "Intervention requise",
};
function stage(run: FeedRun) {
  return run.output
    ? outputs[run.output.state] + (run.output.state === "rendering" ? " · " + (run.output.progress ?? 0) + " %" : "")
    : stages[run.state];
}
function Progress({ run, zone, control }: { run: FeedRun; zone: string; control?: (action: FeedCommand) => void }) {
  const out = run.output;
  return (
    <article className="min-w-0 space-y-3 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            {run.trial && "Essai · "}
            {feedTime(run.prepare, zone)} · Préparation prévue
          </p>
          {run.title && <h3 className="font-medium">{run.title}</h3>}
        </div>
        {run.projectId && (
          <Button asChild size="sm" variant="outline">
            <Link href={"/m/clip-studio/edit?id=" + encodeURIComponent(run.projectId)}>
              Ouvrir le projet
              <ChevronRight />
            </Link>
          </Button>
        )}
      </div>
      {run.state !== "skipped" && <FeedPipeline run={run} />}
      <RunUsage run={run} />
      {run.note && <p className="text-sm text-muted-foreground">{run.note}</p>}
      {out && (
        <div className="flex min-w-0 flex-wrap gap-2">
          {out.exportId && (
            <Button asChild size="sm" variant="outline">
              <Link href={exportHref(out.exportId)}>Voir le MP4</Link>
            </Button>
          )}
          {control && !run.trial && out.exportId && ["review", "blocked"].includes(out.state) && (
            <Button asChild size="sm">
              <Link href={publishHref(out.exportId)}>Vérifier et publier</Link>
            </Button>
          )}
          {control && out.policy.delivery === "automatic" && ["waiting", "rendering", "scheduled"].includes(out.state) && (
            <Button size="sm" variant="outline" onClick={() => control("hold")}>
              Exiger mon accord
            </Button>
          )}
          {control && out.state === "blocked" && !out.exportId && (
            <Button size="sm" variant="outline" onClick={() => control("render")}>
              Relancer le rendu
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

export default function AutomationsPage() {
  const { data: session } = useSession();
  const admin = session?.user?.role === "admin";
  const [feeds, setFeeds] = useState<Feed[]>();
  const [view, setView] = useState<"list" | "calendar" | "form" | "detail">("list");
  const [id, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  useEffect(() => {
    let alive = true;
    async function load() {
      const current = ++version.current;
      try {
        const items = await callModule<Feed[]>("listFeeds");
        if (alive && version.current === current) setFeeds(items);
      } catch {
        if (alive) setError("Impossible de charger les fils.");
      }
    }
    void load();
    const timer = setInterval(
      () => {
        if (!document.hidden || ("Notification" in window && Notification.permission === "granted")) void load();
      },
      view === "detail" ? 4000 : 15000,
    );
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [view]);
  const selected = feeds?.find((f) => f.id === id);
  function open(feed?: Feed) {
    select(feed?.id);
    setError("");
    setView(feed ? "detail" : "list");
  }
  async function change(method: string, ...args: unknown[]) {
    setBusy(true);
    setError("");
    try {
      const updated = await callModule<Feed>(method, ...args);
      version.current++;
      setFeeds((items) => [updated, ...(items ?? []).filter((f) => f.id !== updated.id)]);
      open(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Le fil n’a pas pu être enregistré.");
    } finally {
      setBusy(false);
    }
  }
  async function pauseAll() {
    if (!window.confirm("Un transfert déjà commencé peut se terminer. Suspendre tous les fils et les départs prévus ?")) return;
    setBusy(true);
    setError("");
    try {
      const items = await callModule<Feed[]>("pauseFeeds");
      version.current++;
      setFeeds(items);
    } catch {
      setError("Vérifiez les fils. La suspension a pu être partielle.");
    } finally {
      setBusy(false);
    }
  }
  function actions(feed: Feed) {
    if (!admin || feed.state === "stopped") return null;
    if (feed.state === "finished")
      return feed.runs.some(pendingOutput) ? (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Arrêter les envois restants ?")) void change("controlFeed", feed.id, "stop");
          }}
        >
          Arrêter les envois
        </Button>
      ) : null;
    const blocked = budgetStatus(feed, Date.now()).blocked;
    const active = feed.state === "active";
    const running = ["search", "creating"].includes(feed.runs[0]?.state);
    const control = (action: FeedCommand) => change("controlFeed", feed.id, action, feed.next?.at);
    return (
      <div className="flex flex-wrap gap-2">
        {active && feed.next && !running && (
          <>
            <Button disabled={busy || blocked} size="sm" onClick={() => control("now")}>
              Préparer maintenant
            </Button>
            <Button disabled={busy} size="sm" variant="outline" onClick={() => control("skip")}>
              Sauter ce créneau
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || blocked || feed.next.trial}
              onClick={() => {
                if (
                  window.confirm(
                    (feed.settings.estimateCents
                      ? "Estimation pour cet essai : " + euros(feed.settings.estimateCents) + ". "
                      : "Coût de création inconnu. ") +
                      "La création consomme le quota du fil et prépare un MP4 sans envoi automatique. Utiliser le prochain créneau pour cet essai ?",
                  )
                )
                  void control("trial");
              }}
            >
              {feed.next.trial ? "Essai en attente" : "Tester sans publier"}
            </Button>
          </>
        )}
        <Button disabled={busy} size="sm" variant="outline" onClick={() => control(active ? "pause" : "start")}>
          {active ? "Mettre en pause" : feed.state === "paused" ? "Reprendre" : "Démarrer"}
        </Button>
        {!active && !running && (
          <Button size="sm" disabled={busy} variant="outline" onClick={() => setView("form")}>
            Modifier
          </Button>
        )}
        <Button
          size="sm"
          disabled={busy}
          variant="ghost"
          onClick={() => {
            if (
              window.confirm("Arrêter définitivement ce fil et interrompre la création en cours ? Les projets terminés seront conservés.")
            )
              void control("stop");
          }}
        >
          Arrêter
        </Button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-5 pb-8 [overflow-wrap:anywhere]">
      <ScreenHeader
        icon={Workflow}
        title={view === "form" ? (selected ? "Modifier le fil" : "Créer un fil") : "Automatisations"}
        fullTitle="Automatisations"
        back={{ href: "/m/clip-studio", label: "Accueil de Clip Studio" }}
        description="Programmez la préparation de vos vidéos. Retrouvez chaque montage dans Projets."
        actions={
          view === "form" ? null : view === "detail" ? (
            <Button variant="outline" onClick={() => open()}>
              Tous les fils
            </Button>
          ) : admin ? (
            <Button
              onClick={() => {
                select(undefined);
                setError("");
                setView("form");
              }}
            >
              <Plus />
              Créer un fil
            </Button>
          ) : null
        }
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {feeds && session?.user && (
        <FeedInbox
          key={session.user.id}
          user={session.user.id}
          feeds={feeds}
          stage={stage}
          open={open}
          visible={view === "list" || view === "calendar"}
        />
      )}
      {view === "form" ? (
        <FeedForm
          feed={selected}
          busy={busy}
          close={() => open(selected)}
          save={(s, start) => void change("saveFeed", s, selected?.id ?? null, start)}
        />
      ) : !feeds ? (
        <p>Chargement des fils…</p>
      ) : view === "detail" && selected ? (
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">
              {labels[selected.state]} · Projets terminés : {selected.completed}
            </p>
            <h2 className="text-xl font-semibold">{selected.settings.name}</h2>
            <p className="text-sm">{selected.settings.topic}</p>
            <p className="text-sm text-muted-foreground">
              {selected.settings.zone} · {selected.settings.aspect} · {weeklyRhythm(selected.settings)}
              {selected.settings.accountIds.length > 0 && <> · Comptes prévus : {selected.settings.accountIds.length}</>}
            </p>
            {selected.next && (
              <div className="rounded-xl bg-muted p-4 text-sm">
                Prochaine préparation
                <div className="font-semibold">
                  {selected.next.prepare <= Date.now()
                    ? "En attente de démarrage"
                    : feedTime(selected.next.prepare, selected.settings.zone)}
                </div>
              </div>
            )}
            <UsageSummary feed={selected} />
            {actions(selected)}
            {admin && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void change(
                    "saveFeed",
                    {
                      ...selected.settings,
                      name: (selected.settings.name + " (copie)").slice(0, 80),
                      seed: Math.floor(Math.random() * 2147483647),
                    },
                    null,
                    false,
                  )
                }
              >
                Dupliquer en brouillon
              </Button>
            )}
          </section>
          <section className="min-w-0 rounded-2xl border bg-card p-5">
            <h2 className="font-semibold">Suivi des vidéos</h2>
            {!selected.runs.length && <p className="mt-2 text-sm text-muted-foreground">La première recherche de sujet apparaîtra ici.</p>}
            <div className="divide-y">
              {selected.runs.map((run, i) => (
                <div id={"video-" + run.at} key={run.at} className="scroll-mt-20">
                  <details key={run.at} open={i === 0}>
                    <summary className="cursor-pointer py-3 text-sm">
                      {feedTime(run.at, selected.settings.zone)} · {stage(run)}
                      {run.trial ? " · Essai" : ""}
                    </summary>
                    <Progress
                      key={run.at}
                      run={run}
                      zone={selected.settings.zone}
                      control={
                        admin && !busy && selected.state !== "stopped"
                          ? (action) => void change("controlFeed", selected.id, action, run.at)
                          : undefined
                      }
                    />
                  </details>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant={view === "list" ? "secondary" : "ghost"} onClick={() => setView("list")}>
              <Layers />
              Fils ({feeds.length})
            </Button>
            <Button size="sm" variant={view === "calendar" ? "secondary" : "ghost"} onClick={() => setView("calendar")}>
              <CalendarDays />
              Planning
            </Button>
            {admin && feeds.some(canPause) && (
              <Button className="ml-auto" size="sm" variant="outline" disabled={busy} onClick={pauseAll}>
                Tout mettre en pause
              </Button>
            )}
          </div>
          {!admin && (
            <p className="text-sm text-muted-foreground">Seuls les administrateurs peuvent modifier les fils et lancer des créations.</p>
          )}
          <div className="min-w-0 divide-y rounded-2xl border bg-card">
            {view === "calendar" ? (
              <FeedCalendar
                feeds={feeds}
                stage={stage}
                admin={admin}
                open={open}
                updated={(updated) => {
                  version.current++;
                  setFeeds((items) => items?.map((item) => (item.id === updated.id ? updated : item)));
                  setError("");
                }}
              />
            ) : feeds.length ? (
              feeds.map((feed) => (
                <button
                  key={feed.id}
                  onClick={() => open(feed)}
                  className="flex w-full min-w-0 items-center gap-3 p-5 text-left hover:bg-muted"
                >
                  <div className="grid min-w-0 flex-1 items-center gap-2 md:grid-cols-3">
                    <div className="min-w-0">
                      <h2 className="font-semibold">{feed.settings.name}</h2>
                      <p className="text-sm text-muted-foreground">
                        {labels[feed.state]} · Projets terminés : {feed.completed}
                      </p>
                    </div>
                    <span className="text-sm">{feed.runs.length ? stage(feed.runs[0]) : "Aucune vidéo créée"}</span>
                    <span className="text-sm tabular-nums">
                      {feed.next ? "Début " + feedTime(feed.next.prepare, feed.settings.zone) : ""}
                    </span>
                  </div>
                  <ChevronRight className="size-4 shrink-0" />
                </button>
              ))
            ) : (
              <div className="mx-auto max-w-lg space-y-3 px-5 py-14 text-center">
                <Workflow className="mx-auto size-9 text-primary" />
                <h2 className="text-xl font-semibold">Votre premier fil</h2>
                <p className="text-sm text-muted-foreground">
                  Des actus anime tous les jours ou un point gacha chaque vendredi ? Choisissez un thème et un rythme pour préparer les
                  vidéos à l’avance.
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
