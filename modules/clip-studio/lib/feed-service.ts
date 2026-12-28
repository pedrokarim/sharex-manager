import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  budgetStatus,
  alertKey,
  feedSettings,
  routeTitle,
  tooClose,
  editableSlot,
  scheduleKey,
  windowsFor,
  futureSlots,
  upcoming,
  wallTime,
  fixedSlot,
  cursor,
  canPause,
  pendingOutput,
  localDate,
  attempts,
  type Slot,
  type Feed,
  type FeedCommand,
  type FeedRun,
  type FeedSettings,
  type FeedDestination,
  type FeedOutput,
} from "./feed-plan";
import type { Idea } from "./idea-types";
import type { AssistantJob, AssistantRequest } from "./assistant";
import { findsImages } from "./image-search-types";
import { ideaBrief } from "./idea-prefill";
import { isFreshNews } from "./ideas";
import { rejectionReason, rejectionSummary, type Rejection } from "./feed-checks";

interface Dependencies {
  enabled(): boolean;
  notify?(feed: Feed, run: FeedRun): Promise<void>;
  search(settings: FeedSettings): Promise<Idea[]>;
  create(request: AssistantRequest & { ideaId: string }): Promise<AssistantJob>;
  job(id: string): AssistantJob | null;
  cancel(id: string): void;
  render?(run: FeedRun, signal: AbortSignal, progress: (percent: number) => void): Promise<{ id: string; postRevision?: number }>;
  send?(id: string, run: FeedRun): Promise<FeedOutput["accounts"]>;
  refresh?(run: FeedRun): void;
  cancelOutput?(run: FeedRun): void;
  conflict?(settings: FeedSettings, at: number): boolean;
}

// Les vidéos en attente restent joignables même si cinquante créneaux ont été sautés depuis.
function remember(feed: Feed, run: FeedRun) {
  feed.runs = [run, ...feed.runs].filter((r, i) => i < 50 || pendingOutput(r));
}
const running = (run?: FeedRun) => run?.state === "search" || run?.state === "creating";
function advance(feed: Feed, now: number) {
  const after = Math.max(now, cursor(feed));
  feed.exceptions = feed.exceptions?.filter((item) => item.originalAt > after || (item.at ?? 0) > after);
  feed.next = futureSlots(feed, after, 1)[0];
  if (!feed.next) feed.state = "finished";
}

// Les appels Next et le minuteur partagent le même processus Bun.
// shortcut: un seul serveur écrit les fils, passer aux réservations transactionnelles avant une réplication.
const host = globalThis as typeof globalThis & {
  clipFeeds?: {
    timer?: ReturnType<typeof setInterval>;
    busy?: boolean;
    delivering?: boolean;
    render?: { id: string; controller: AbortController };
  };
};
const worker = (host.clipFeeds ??= {} as NonNullable<typeof host.clipFeeds>);

export function feedService(dir: string, deps: Dependencies) {
  const file = (id: string) => {
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) throw new Error("Fil inconnu.");
    return path.join(dir, id + ".json");
  };
  function read(id: string): Feed {
    const feed: Feed = JSON.parse(fs.readFileSync(file(id), "utf8"));
    feed.settings = feedSettings.parse(feed.settings);
    return feed;
  }
  function writeRecord(dest: string, value: Feed | FeedDestination) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest + ".tmp", JSON.stringify(value));
    fs.renameSync(dest + ".tmp", dest);
  }
  // Les destinations d’un projet restent disponibles après modification du fil et rotation de son historique.
  const destinationPath = (projectId: string) => path.join(dir, "targets", Buffer.from(projectId).toString("base64url") + ".json");
  function destination(projectId: string): FeedDestination | undefined {
    const path = destinationPath(projectId);
    return fs.existsSync(path) ? JSON.parse(fs.readFileSync(path, "utf8")) : undefined;
  }
  function write(feed: Feed) {
    const notify = deps.notify;
    const previous = notify && feed.settings.emailAlerts && feed.state !== "stopped" && fs.existsSync(file(feed.id)) ? read(feed.id) : null;
    writeRecord(file(feed.id), feed);
    if (notify && previous?.settings.emailAlerts) {
      const seen = new Set(previous.runs.map(alertKey));
      const incident = feed.runs.find((r) => {
        const key = alertKey(r);
        return key && !seen.has(key);
      });
      if (incident) void notify(feed, incident).catch(() => console.warn("[clip-studio] Échec du courriel d’alerte"));
    }
    return feed;
  }
  function list() {
    return fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter((name) => name.endsWith(".json"))
          .map((name) => read(name.slice(0, -5)))
      : [];
  }
  function save(raw: unknown, id?: string, activate = false) {
    const parsed = feedSettings.safeParse(raw);
    if (!parsed.success) throw new Error("Vérifiez le thème, les dates et les horaires du fil.");
    const feed: Feed = id ? read(id) : { id: randomUUID(), state: "draft", settings: parsed.data, completed: 0, runs: [] };
    if (!["draft", "paused"].includes(feed.state) || running(feed.runs[0]))
      throw new Error("Mettez le fil en pause et attendez la fin de la création.");
    // Changer un fil suspendu ne doit pas laisser partir une ancienne vidéo avec d’autres réglages.
    for (const run of feed.runs) {
      const out = run.output;
      if (out?.policy.delivery === "automatic" && ["waiting", "rendering", "scheduled"].includes(out.state)) {
        out.policy.delivery = "review";
        if (out.state === "scheduled") out.state = "review";
      }
    }
    if (scheduleKey(feed.settings) !== scheduleKey(parsed.data)) feed.exceptions = undefined;
    feed.settings = parsed.data;
    feed.next = undefined;
    if (activate === true) start(feed);
    return write(feed);
  }
  function start(feed: Feed) {
    if (!["draft", "paused"].includes(feed.state)) throw new Error("Ce fil ne peut pas démarrer.");
    feed.state = "active";
    advance(feed, Date.now());
    if (feed.next && feed.next.at === feed.pendingTrial) feed.next.trial = true;
    feed.pendingTrial = undefined;
    if (feed.runs.some(pendingOutput)) return;
    if (!feed.next) throw new Error("Aucun créneau disponible. Vérifiez la fin du fil.");
  }
  function reschedule(id: string, kind: "slot" | "export", expected: number, stamp: string | null, original: number) {
    const feed = read(id);
    const s = feed.settings;
    const now = Date.now();
    const run = kind === "export" ? feed.runs.find((r) => r.at === expected) : undefined;
    const slot = kind === "slot" && feed.state === "active" ? upcoming(feed).find((item) => item.at === expected) : run;
    if (!slot || (slot.originalAt ?? slot.at) !== original || !editableSlot(feed, slot, run))
      throw new Error("Cette vidéo a changé. Actualisez le planning.");
    const at = stamp === null ? null : wallTime(stamp, s.zone);
    if (at === undefined) throw new Error("Heure locale inexistante ou date incorrecte.");
    if (at !== null) {
      const day = localDate(at, s.zone);
      if (at <= now || day < s.start || (s.end && day > s.end)) throw new Error("Choisissez une date à venir dans la période du fil.");
      if (at === expected) return feed;
      if (!run && (at <= cursor(feed) || (feed.next?.trial && at < feed.next.at))) throw new Error("Un créneau précédent est déjà engagé.");
      if (run?.sourceDate && !isFreshNews(run.sourceDate, new Date(at)))
        throw new Error("Cette actualité sera trop ancienne à cette date.");
      const policy = run?.output?.policy ?? s;
      const automatic = policy.delivery === "automatic";
      const conflict = (time: number, other: typeof policy) => tooClose(policy, at, other, time);
      let busy = automatic && deps.conflict?.({ ...s, ...policy }, at);
      for (const other of list()) {
        const same = other.id === id;
        for (const entry of other.runs) {
          if (same && run && entry.at === expected) continue;
          if (same && entry.at === at) throw new Error("Ce fil occupe déjà cet horaire.");
          if (entry.output && pendingOutput(entry) && conflict(entry.at, entry.output.policy)) busy = true;
        }
        if (!other.next) continue;
        const start = other.next.at - 1;
        const upcomingSlots: Slot[] = other.settings.limit
          ? futureSlots(
              other,
              start,
              Math.min(
                other.settings.limit,
                Math.max(
                  7,
                  Math.ceil(Math.max(0, at - start) / 86400000 + 2) *
                    Math.max(...other.settings.days.map((day) => windowsFor(other.settings, day).length)),
                ),
              ),
            )
          : futureSlots(other, Math.max(start, at - 86400001), 24 + (other.exceptions?.length ?? 0));
        for (const candidate of upcomingSlots) {
          if (same && !run && candidate.at === expected) continue;
          if (same && candidate.at === at) throw new Error("Ce fil occupe déjà cet horaire.");
          if (other.next?.trial && candidate.at === other.next.at) continue;
          if (conflict(candidate.at, other.settings)) busy = true;
        }
      }
      if (busy) throw new Error("Un autre envoi est trop proche sur la même chaîne.");
    }
    if (run) {
      if (at === null) throw new Error("Passez par le suivi pour retenir un export.");
      run.reservedAt ??= run.at;
      run.originalAt ??= run.at;
      run.at = at;
      run.until = fixedSlot(s, at).until;
      const target = run.projectId && destination(run.projectId);
      if (target && run.projectId) writeRecord(destinationPath(run.projectId), { ...target, at });
    } else {
      const changes = (feed.exceptions ?? []).filter((item) => item.originalAt !== original);
      if (at !== original) changes.push({ originalAt: original, at });
      feed.exceptions = changes;
      const previous = feed.next!;
      feed.next = futureSlots(feed, Math.max(cursor(feed), Math.min(now, previous.at - 1)), 1)[0];
      if (feed.next?.at === previous.at) feed.next = previous;
      if (!feed.next) feed.state = "finished";
    }
    return write(feed);
  }
  function command(id: string, action: FeedCommand, expected?: number) {
    const feed = read(id);
    const current = feed.runs[0];
    if (action === "hold" || action === "render") {
      const run = feed.runs.find((r) => r.at === expected);
      if (!run?.output || feed.state === "stopped") throw new Error("Vidéo indisponible.");
      if (action === "hold" && ["waiting", "scheduled", "rendering"].includes(run.output.state)) {
        run.output.policy.delivery = "review";
        if (run.output.state === "scheduled") run.output.state = "review";
      } else if (action === "render" && run.output.state === "blocked" && !run.output.exportId) {
        run.output.state = "waiting";
        run.output.policy.delivery = "review";
        run.note = undefined;
      } else throw new Error("Cette vidéo a déjà changé d’état.");
      return write(feed);
    }
    if (action === "start") start(feed);
    else if (action === "stop" && ["active", "paused", "draft", "finished"].includes(feed.state)) {
      feed.state = "stopped";
      feed.next = undefined;
      if (worker.render?.id === id) worker.render.controller.abort();
      for (const run of feed.runs)
        if (run.output && pendingOutput(run)) {
          deps.cancelOutput?.(run);
          run.output.state = "blocked";
          run.note = "Fil arrêté. Vérifiez les transferts déjà engagés.";
        }
      if (running(current)) {
        current.state = "skipped";
        current.note = "Fil arrêté.";
        if (current.jobId) deps.cancel(current.jobId);
      }
    } else if (action === "pause" && canPause(feed)) {
      feed.state = "paused";
      if (feed.next?.trial) feed.pendingTrial = feed.next.at;
      feed.next = undefined;
      if (current?.state === "search") {
        current.state = "skipped";
        current.note = "Recherche suspendue.";
      }
    } else if (feed.state === "active" && feed.next && feed.next.at === expected && !running(current)) {
      if (action === "now" || action === "trial") {
        feed.next.prepare = Date.now();
        if (action === "trial") feed.next.trial = true;
      } else if (action === "skip") {
        remember(feed, { ...feed.next, state: "skipped", note: "Créneau sauté." });

        advance(feed, Date.now());
      } else throw new Error("Action inconnue.");
    } else throw new Error("Le fil a changé. Actualisez le planning.");
    return write(feed);
  }

  function reconcile(feed: Feed) {
    const run = feed.runs[0];
    if (!running(run)) return false;
    const job = run.jobId ? deps.job(run.jobId) : null;
    if (job?.status === "running") {
      if (JSON.stringify(run.steps) !== JSON.stringify(job.steps)) {
        run.steps = job.steps;
        write(feed);
      }
      return true;
    }
    run.steps = job?.steps;
    if (job?.status === "done" && job.projectId) {
      run.state = "done";
      run.projectId = job.projectId;
      run.title ??= job.title;
      if (job.images.missing && !(feed.settings.allowMissingImages && findsImages(feed.settings.imageSource)))
        run.note = "Vérifiez les illustrations manquantes dans le montage.";
      const accountIds = run.routing?.accountIds ?? feed.settings.accountIds;
      writeRecord(destinationPath(job.projectId), {
        feedId: feed.id,
        name: feed.settings.name,
        accountIds,
        at: run.at,
      });
      feed.completed++;
      const { timing, privacy, kids, spacing, news } = feed.settings;
      const held = feed.settings.delivery === "automatic" && (run.routing?.review || !accountIds.length);
      const delivery = run.trial || held ? "review" : feed.settings.delivery;
      if (delivery !== "project") {
        if (news && (!job.facts?.web || job.facts.doubtful || !job.facts.checked)) run.note = "Relisez les faits avant publication.";
        run.output = {
          state: "waiting",
          revision: job.projectUpdatedAt ?? 0,
          policy: {
            delivery,
            timing,
            accountIds,
            privacy,
            kids,
            spacing,
            channelOptions: feed.settings.channelOptions?.filter((o) => accountIds.includes(o.accountId)),
          },
        };
      }
    } else {
      run.state = "error";
      run.note = job?.error || "Création interrompue. Vérifiez les projets avant de relancer.";
    }
    if (feed.state === "active") advance(feed, Date.now());
    write(feed);
    return false;
  }

  function update(id: string, at: number, change: (run: FeedRun, out: FeedOutput) => void) {
    const feed = read(id);
    const run = feed.runs.find((item) => item.at === at);
    if (!run?.output || feed.state === "stopped") return;
    change(run, run.output);
    write(feed);
  }
  async function outputTick(feeds: Feed[]) {
    for (const feed of feeds) {
      if (feed.state !== "active" && feed.state !== "finished") continue;
      for (const run of feed.runs) {
        const out = run.output;
        if (!out) continue;
        const { id } = feed;
        const at = run.at;
        if ((out.state === "sending" && out.accounts) || (out.exportId && (out.state === "review" || out.state === "blocked"))) {
          const before = JSON.stringify(out);
          deps.refresh?.(run);
          if (JSON.stringify(out) !== before) write(feed);
          continue;
        }
        if (out.state === "sending" && !out.accounts) {
          out.state = "blocked";
          run.note = "Envoi interrompu. Vérifiez chaque chaîne avant de reprendre.";
          // La file peut ne contenir que les premiers comptes au moment de la coupure.
          out.accounts = out.policy.accountIds.map((id) => ({
            id,
            name: id,
            state: "failed",
            note: "Aucune confirmation. Vérifiez la chaîne avant de relancer.",
          }));
          deps.refresh?.(run);
          write(feed);
          continue;
        }
        if (out.state === "scheduled" && (out.policy.timing === "ready" || Date.now() >= at)) {
          if (run.trial || out.policy.delivery !== "automatic") {
            out.state = "review";
            write(feed);
            continue;
          }
          try {
            if (!deps.send) throw new Error("Diffusion indisponible.");
            out.state = "sending";
            write(feed);
            const accounts = await deps.send(id, run);
            update(id, at, (_, output) => {
              output.accounts = accounts;
            });
          } catch (error) {
            block(id, at, error);
          }
          return true;
        }
      }
    }
    if (worker.render) return false;
    for (const feed of feeds) {
      if (feed.state !== "active" && feed.state !== "finished") continue;
      const run = feed.runs.find((item) => item.output?.state === "waiting" || item.output?.state === "rendering");
      if (!run?.output) continue;
      const { id } = feed,
        { at } = run;
      const controller = new AbortController();
      worker.render = { id, controller };
      if (run.output.state === "rendering") run.output.policy.delivery = "review";
      run.output.renderId ??= randomUUID();
      run.output.state = "rendering";
      run.output.progress = 0;
      write(feed);
      // L’encodage ne retarde ni les envois dus ni les recherches d’autres fils.
      void (async () => {
        try {
          if (!deps.render) throw new Error("Rendu indisponible.");
          const result = await deps.render(run, controller.signal, (percent) =>
            update(id, at, (_, output) => {
              output.progress = Math.max(percent, output.progress ?? 0);
            }),
          );
          update(id, at, (item, output) => {
            output.exportId = result.id;
            output.postRevision = result.postRevision;
            output.progress = 100;
            output.state = output.policy.delivery === "automatic" && !item.note ? "scheduled" : "review";
          });
        } catch (error) {
          block(id, at, error);
        } finally {
          worker.render = undefined;
        }
      })().catch((error) => console.error("[clip-studio] Rendu", error));
      break;
    }
    return false;
  }
  function block(id: string, at: number, error: unknown) {
    update(id, at, (run, out) => {
      out.state = "blocked";
      run.note = error instanceof Error ? error.message : "Intervention nécessaire.";
    });
  }
  async function tick() {
    if (worker.delivering || !deps.enabled()) return;
    worker.delivering = true;
    try {
      if (await outputTick(list())) return;
    } finally {
      worker.delivering = false;
    }
    if (worker.busy) return;
    worker.busy = true;
    try {
      const fresh = list();
      if (fresh.some(reconcile)) return;
      const now = Date.now();
      const feed = fresh
        .filter((f) => f.state === "active" && f.next && f.next.prepare <= now)
        .sort((a, b) => a.next!.prepare - b.next!.prepare)[0];
      if (!feed?.next) return;
      const settings = feed.settings;
      const today = localDate(now, settings.zone);
      if (!feed.usage) {
        feed.usage = {};
        for (const previous of feed.runs)
          if (previous.startedAt) {
            const date = localDate(previous.startedAt, settings.zone);
            feed.usage[date] = (feed.usage[date] ?? 0) + 1;
          }
      }
      const budget = budgetStatus(feed, now);
      const spent = attempts(feed, today);
      const full = attempts(feed, today.slice(0, 7)) >= (settings.monthlyBudget ?? Infinity);
      const run: FeedRun = { ...feed.next, state: "search", topic: settings.topic };
      remember(feed, run);
      feed.next = undefined;
      const conflicts = (settings: FeedSettings) =>
        !run.trial &&
        settings.delivery === "automatic" &&
        (deps.conflict?.(settings, run.at) ||
          fresh.some(
            (other) =>
              other.id !== feed.id &&
              other.runs.some(
                (r) =>
                  r.output?.policy.delivery === "automatic" &&
                  r.output.policy.accountIds.some((id) => settings.accountIds.includes(id)) &&
                  Math.abs(r.at - run.at) < Math.max(settings.spacing, r.output.policy.spacing) * 60000,
              ),
          ));
      const conditional = settings.routes?.length || settings.reviewTerms?.trim();
      const collision = !conditional && conflicts(settings);
      if (budget.blocked || run.at + 60000 <= now || full || spent >= settings.dailyBudget || collision) {
        run.state = "skipped";
        run.warning = budget.blocked ? "budget" : full || spent >= settings.dailyBudget ? "quota" : collision ? "conflict" : "late";
        run.note = budget.blocked
          ? "Plafond mensuel estimé atteint. Ajustez le budget du fil pour les prochaines créations."
          : full
            ? "Limite de créations du mois atteinte."
            : collision
              ? "Envoi trop proche sur la même chaîne."
              : spent >= settings.dailyBudget
                ? "Limite de créations du jour atteinte."
                : "Créneau dépassé.";
        advance(feed, now);
        write(feed);
        return;
      }
      if (settings.estimateCents) {
        run.estimateCents = settings.estimateCents;
        feed.reservations ??= {};
        feed.reservations[budget.month] = { total: budget.reserved + settings.estimateCents, count: budget.usage + 1 };
      }
      feed.usage[today] = spent + 1;
      run.startedAt = now;
      write(feed);
      try {
        const ideas = await deps.search(settings);
        const latest = read(feed.id);
        if (!deps.enabled() || latest.state !== "active" || latest.runs[0]?.state !== "search" || latest.runs[0].at !== run.at) return;
        const rejected: Rejection[] = [];
        const at = Math.max(Date.now(), run.at);
        const idea = ideas.find((item) => {
          const reason = rejectionReason(settings, item, at);
          if (reason) {
            rejected.push(reason);
            return false;
          }
          const source = item.why?.source;
          const duplicate = fresh.some(
            (other) =>
              (other.id === feed.id || other.settings.accountIds.some((id) => settings.accountIds.includes(id))) &&
              other.runs.some((previous) => previous.title === item.title || (source && previous.source === source.url)),
          );
          if (duplicate) rejected.push("duplicate");
          return !duplicate;
        });
        if (!idea) throw new Error(rejectionSummary(rejected));
        run.title = idea.title;
        run.routing = routeTitle(settings, idea.title);
        if (
          conditional &&
          !run.routing.review &&
          run.routing.accountIds.length &&
          conflicts({ ...settings, accountIds: run.routing.accountIds })
        ) {
          run.state = "skipped";
          run.warning = "conflict";
          run.note = "Envoi trop proche sur la même chaîne.";
          latest.runs[0] = run;
          advance(latest, Date.now());
          write(latest);
          return;
        }
        run.source = idea.why?.source?.url;
        run.sourceDate = idea.why?.source?.date;
        const job = await deps.create({
          brief: ideaBrief(idea),
          ideaId: idea.id,
          template: settings.template ?? idea.template,
          aspect: settings.aspect,
          count: idea.count,
          targetSeconds: settings.targetSeconds ?? idea.targetSeconds,
          voice: settings.narration ? settings.voice : undefined,
          voiceSpeed: settings.voiceSpeed,
          voiceTone: settings.voiceTone,
          music: settings.music,
          brandKitId: settings.kitId ?? undefined,
          imageSource: settings.imageSource,
          narration: settings.narration,
          webSearch: settings.webSearch,
          videos: false,
          webClips: settings.webClips === true && findsImages(settings.imageSource),
          clipAudio: false,
        });
        run.state = "creating";
        run.jobId = job.id;
        run.steps = job.steps;
      } catch (error) {
        const latest = read(feed.id);
        if (latest.runs[0]?.state !== "search") return;
        run.state = "error";
        run.note = error instanceof Error ? error.message : "La création a échoué.";
        latest.runs[0] = run;
        advance(latest, Date.now());
        write(latest);
        return;
      }
      const current = read(feed.id);
      if (current.runs[0]?.state !== "search" || current.runs[0].at !== run.at) {
        if (run.jobId) deps.cancel(run.jobId);
        return;
      }
      current.runs[0] = run;
      write(current);
    } finally {
      worker.busy = false;
    }
  }
  function schedule() {
    if (worker.timer) return;
    worker.timer = setInterval(() => void tick().catch((error) => console.error("[clip-studio] Planification", error)), 15000);
    worker.timer.unref?.();
  }
  function pauseAll() {
    for (const feed of list()) if (canPause(feed)) command(feed.id, "pause");
    return list();
  }
  return { list, save, reschedule, pauseAll, command, tick, schedule, destination, read };
}
