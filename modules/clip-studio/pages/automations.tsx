"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { CalendarDays, Pause, Play, ChevronRight, Layers, Plus, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth-client";
import { ScreenHeader } from "../components/screen-header";
import { FeedForm, useTargets, feedTime, weeklyRhythm } from "../components/feed-form";
import { callModule } from "../lib/client";
import { FeedInbox } from "../components/feed-inbox";
import { RunUsage, UsageSummary } from "../components/feed-usage";
import { FeedSummary } from "../components/feed-fields";
import { FeedConfirmation } from "../components/feed-confirmation";
import { FeedCalendar } from "../components/feed-calendar";
import { FeedPipeline } from "../components/feed-pipeline";
import { exportHref, publishHref } from "../components/export-card";
import { canPause, pendingOutput, budgetStatus, type Feed, type FeedCommand, type FeedRun } from "../lib/feed-plan";

import { Activity, CurrentActivity, failed, FailureReason, FeedState, labels, stage } from "../components/feed-status";
import { useFeedNavigation } from "../components/feed-navigation";
import { FeedSelect } from "../components/feed-select";
import { Spinner } from "@/components/ui/spinner";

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
      {run.note && !failed(run) && <p className="text-sm text-muted-foreground">{run.note}</p>}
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
  const nav = useFeedNavigation();
  const { view, id } = nav;
  const [stateFilter, filterState] = useState("all");
  const [account, filterAccount] = useState("all");
  const targets = useTargets();
  const [calendar, setCalendar] = useState<{ week?: string; agenda: boolean }>({ agenda: false });
  const accountIds = new Set(feeds?.flatMap((f) => f.settings.accountIds));
  const accounts = Object.fromEntries(
    [...accountIds].map((id) => {
      const a = targets?.accounts.find((a) => a.id === id);
      return [id, a ? a.displayName + " · " + a.connectorLabel : "Compte " + id];
    }),
  );
  const visible =
    feeds?.filter(
      (f) => (stateFilter === "all" || f.state === stateFilter) && (account === "all" || f.settings.accountIds.includes(account)),
    ) ?? [];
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
  useEffect(() => {
    if (!selected || view !== "detail" || !/^#video-\d+$/.test(location.hash)) return;
    const panel = document.getElementById(location.hash.slice(1))?.querySelector("details");
    if (panel) {
      panel.open = true;
      panel.scrollIntoView({ block: "start" });
    }
  }, [selected?.id, view]);
  function open(feed: Feed) {
    setError("");
    nav.detail(feed.id);
  }
  useEffect(() => setError(""), [view, id]);
  async function change(method: string, ...args: unknown[]) {
    setBusy(true);
    setError("");
    try {
      const updated = await callModule<Feed>(method, ...args);
      version.current++;
      setFeeds((items) =>
        items?.some((f) => f.id === updated.id) ? items.map((f) => (f.id === updated.id ? updated : f)) : [updated, ...(items ?? [])],
      );
      if (method === "saveFeed") open(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Le fil n’a pas pu être enregistré.");
    } finally {
      setBusy(false);
    }
  }
  async function pauseAll() {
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
        <FeedConfirmation action="finish" feed={feed} confirm={() => void change("controlFeed", feed.id, "stop")}>
          <Button variant="outline" disabled={busy}>
            Arrêter les envois
          </Button>
        </FeedConfirmation>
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
            <FeedConfirmation action="skip" feed={feed} at={feed.next.at} confirm={() => void control("skip")}>
              <Button disabled={busy} size="sm" variant="outline">
                Sauter ce créneau
              </Button>
            </FeedConfirmation>
            <FeedConfirmation action="trial" feed={feed} at={feed.next.at} confirm={() => void control("trial")}>
              <Button size="sm" variant="outline" disabled={busy || blocked || feed.next.trial}>
                {feed.next.trial ? "Essai en attente" : "Tester sans publier"}
              </Button>
            </FeedConfirmation>
          </>
        )}
        <Button disabled={busy} size="sm" variant="outline" onClick={() => control(active ? "pause" : "start")}>
          {active ? "Mettre en pause" : feed.state === "paused" ? "Reprendre" : "Démarrer"}
        </Button>
        {!active && !running && (
          <Button size="sm" disabled={busy} variant="outline" onClick={() => nav.edit(feed.id)}>
            Modifier
          </Button>
        )}
        <FeedConfirmation action="stop" feed={feed} confirm={() => void control("stop")}>
          <Button size="sm" disabled={busy} variant="ghost">
            Arrêter
          </Button>
        </FeedConfirmation>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-5 pb-8 [overflow-wrap:anywhere]">
      <ScreenHeader
        icon={Workflow}
        title={view === "form" ? (selected ? "Modifier le fil" : "Créer un fil") : "Automatisations"}
        fullTitle={view === "form" ? (id ? "Modifier le fil" : "Créer un fil") : "Automatisations"}
        back={nav.header}
        description="Programmez la préparation de vos vidéos. Retrouvez chaque montage dans Projets."
        actions={
          view === "form" ? null : view === "detail" ? (
            <Button variant="outline" onClick={nav.list}>
              Tous les fils
            </Button>
          ) : admin ? (
            <Button onClick={() => nav.edit()}>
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
      {!feeds ? (
        <p className="flex items-center gap-2">
          <Spinner />
          Chargement des fils…
        </p>
      ) : view === "form" && (!admin || (selected && !["paused", "draft"].includes(selected.state))) ? (
        <p role="alert">La modification demande un compte administrateur et un fil en pause ou en brouillon.</p>
      ) : id && !selected ? (
        <p role="alert">Ce fil est introuvable.</p>
      ) : view === "form" ? (
        <FeedForm
          key={id ?? "new"}
          feed={selected}
          feeds={feeds}
          busy={busy}
          close={nav.back}
          targets={targets}
          save={(s, start) => void change("saveFeed", s, selected?.id ?? null, start)}
        />
      ) : view === "detail" && selected ? (
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">
              <FeedState state={selected.state} /> · Projets terminés : {selected.completed}
            </p>
            <h2 className="text-xl font-semibold">{selected.settings.name}</h2>
            <p className="text-sm">{selected.settings.topic}</p>
            <p className="text-sm text-muted-foreground">
              {selected.settings.zone} · {selected.settings.aspect} · {weeklyRhythm(selected.settings)}
              {selected.settings.accountIds.length > 0 && <> · Comptes prévus : {selected.settings.accountIds.length}</>}
            </p>
            {selected.next && (
              <div className="rounded-xl bg-muted p-4 text-sm">
                <Activity label="Prochaine préparation" />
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
                    <FeedSummary className="py-3 text-sm">
                      <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
                        {feedTime(run.at, selected.settings.zone)} <Activity run={run} />
                      </span>
                      {run.trial ? " · Essai" : ""}
                      <FailureReason run={run} />
                    </FeedSummary>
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
            <Button size="sm" variant={view === "list" ? "secondary" : "ghost"} onClick={nav.list}>
              <Layers />
              Fils ({feeds.length})
            </Button>
            <Button size="sm" variant={view === "calendar" ? "secondary" : "ghost"} onClick={nav.planning}>
              <CalendarDays />
              Planning
            </Button>
            {admin && feeds.some(canPause) && (
              <FeedConfirmation action="pause" count={feeds.filter(canPause).length} confirm={() => void pauseAll()}>
                <Button className="ml-auto" size="sm" variant="outline" disabled={busy}>
                  Tout mettre en pause
                </Button>
              </FeedConfirmation>
            )}
          </div>
          {!admin && (
            <p className="text-sm text-muted-foreground">Seuls les administrateurs peuvent modifier les fils et lancer des créations.</p>
          )}
          {feeds.length > 0 && (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <FeedSelect label="État du fil" value={stateFilter} options={{ all: "Tous les états", ...labels }} change={filterState} />
              <FeedSelect label="Chaîne" value={account} options={{ all: "Toutes les chaînes", ...accounts }} change={filterAccount} />
            </div>
          )}
          <div className="min-w-0 divide-y rounded-2xl border bg-card">
            {feeds.length && !visible.length ? (
              <div className="space-y-3 p-5 text-center">
                <p>Aucun fil pour ces filtres.</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    filterAccount("all");
                    filterState("all");
                  }}
                >
                  Effacer les filtres
                </Button>
              </div>
            ) : view === "calendar" ? (
              <FeedCalendar
                calendar={calendar}
                setCalendar={setCalendar}
                feeds={feeds}
                visible={visible}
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
              visible.map((feed) => (
                <div
                  key={feed.id}
                  className="relative isolate flex min-w-0 flex-wrap items-center gap-3 px-4 py-3 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-muted/50 has-[:focus-visible]:bg-muted/50"
                >
                  <button
                    onClick={() => open(feed)}
                    className="flex min-w-0 flex-1 basis-64 cursor-pointer items-center gap-3 rounded-[inherit] text-left after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                  >
                    <div className="grid min-w-0 flex-1 items-center gap-2 md:grid-cols-3">
                      <div className="min-w-0">
                        <h2 className="font-semibold">{feed.settings.name}</h2>
                        <p className="text-sm text-muted-foreground">
                          <FeedState state={feed.state} /> · Projets terminés : {feed.completed}
                        </p>
                      </div>
                      <span className="text-sm">
                        <CurrentActivity feed={feed} />
                      </span>
                      <span className="text-sm tabular-nums">
                        {feed.next ? "Début " + feedTime(feed.next.prepare, feed.settings.zone) : ""}
                      </span>
                      {feed.runs[0] && failed(feed.runs[0]) && (
                        <span className="min-w-0 md:col-span-3">
                          <FailureReason run={feed.runs[0]} />
                        </span>
                      )}
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                  {admin && (feed.state === "active" || feed.state === "paused") && (
                    <Button
                      className="relative z-10 disabled:pointer-events-auto"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void change("controlFeed", feed.id, feed.state === "active" ? "pause" : "start", feed.next?.at)}
                    >
                      {feed.state === "active" ? (
                        <>
                          <Pause />
                          Mettre en pause
                        </>
                      ) : (
                        <>
                          <Play />
                          Reprendre
                        </>
                      )}
                    </Button>
                  )}
                </div>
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
