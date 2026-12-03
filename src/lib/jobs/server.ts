/**
 * Socle des tâches longues, côté serveur : un seul registre pour tous les
 * modules, au lieu d'un fichier de tâches recopié dans chacun.
 *
 * - `startJob` enregistre la tâche, rend tout de suite son état, et fait
 *   tourner le travail en arrière-plan, hors de toute requête : fermer
 *   l'onglet ne l'arrête pas.
 * - Le travail tient son état à jour par `update` ; le registre l'écrit dans
 *   `data/jobs/jobs.json`, au plus deux fois par seconde.
 * - `listJobs` sert l'indicateur d'activité de l'en-tête et les pages des
 *   modules, depuis n'importe quelle fenêtre.
 * - Au démarrage du serveur, une tâche restée « en cours » passe
 *   « interrompue » : son travail est mort avec l'ancien processus.
 *
 * Le registre vit sur `globalThis`, pour survivre au rechargement à chaud.
 */

import fs from "fs";
import path from "path";
import { randomBytes } from "crypto";
import type { JobProgress, JobRecord, JobState } from "./types";

export type { JobProgress, JobRecord, JobState } from "./types";

/** Tâches finies gardées pour le compte rendu ; les plus anciennes partent. */
const KEPT_FINISHED = 60;
/** Une tâche finie depuis plus longtemps disparaît de la liste. */
const FINISHED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Écart minimal entre deux écritures du fichier pendant qu'une tâche avance. */
const WRITE_THROTTLE_MS = 500;
const INTERRUPTED = "Interrompue par un redémarrage du serveur : ce qui était déjà enregistré le reste.";

let rootOverride: string | null = null;

/** Pour les tests : un dossier jetable à la place de `data/jobs`. */
export function setJobsRoot(directory: string | null) {
  rootOverride = directory;
  const registry = globalRegistry();
  registry.loaded = false;
  registry.jobs.clear();
}

const jobsFile = () => path.join(/* turbopackIgnore: true */ rootOverride ?? path.join(process.cwd(), "data", "jobs"), "jobs.json");

export interface JobContext<Data> {
  signal: AbortSignal;
  /** L'arrêt est demandé. */
  readonly stopping: boolean;
  /** Met à jour l'avancement, le titre ou l'état propre au module. */
  update(patch: { progress?: JobProgress; title?: string; data?: Data | ((current: Data) => Data) }): void;
  /** L'état propre au module, tel qu'il est maintenant. */
  readonly data: Data;
}

export interface JobOutcome<Data> {
  summary?: string;
  /** `failed` : la tâche a fini sans faire ce qu'on attendait (aucun moteur ne répondait…). */
  state?: Extract<JobState, "done" | "failed" | "cancelled">;
  error?: string;
  data?: Data;
}

export interface JobSpec<Data> {
  module: string;
  kind: string;
  title: string;
  href?: string;
  target?: string;
  data: Data;
  progress?: JobProgress;
}

interface Registry {
  loaded: boolean;
  jobs: Map<string, JobRecord>;
  controllers: Map<string, AbortController>;
  writeTimer: ReturnType<typeof setTimeout> | null;
  lastWrite: number;
}

const REGISTRY_KEY = Symbol.for("sxm.jobs.registry.v1");

function globalRegistry(): Registry {
  const holder = globalThis as unknown as Record<symbol, Registry | undefined>;
  holder[REGISTRY_KEY] ??= { loaded: false, jobs: new Map(), controllers: new Map(), writeTimer: null, lastWrite: 0 };
  return holder[REGISTRY_KEY]!;
}

function load(): Registry {
  const registry = globalRegistry();
  if (registry.loaded) return registry;
  registry.loaded = true;
  let stored: JobRecord[] = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(jobsFile(), "utf-8")) as { jobs?: JobRecord[] };
    stored = Array.isArray(parsed.jobs) ? parsed.jobs : [];
  } catch {
    stored = [];
  }
  const now = Date.now();
  let changed = false;
  for (const job of stored) {
    if (!job || typeof job.id !== "string") continue;
    // Le processus qui faisait ce travail n'existe plus.
    if (job.state === "running" && !registry.controllers.has(job.id)) {
      Object.assign(job, { state: "interrupted", stopping: false, error: INTERRUPTED, finishedAt: now, updatedAt: now });
      changed = true;
    }
    registry.jobs.set(job.id, job);
  }
  if (changed) writeNow(registry);
  return registry;
}

function prune(registry: Registry) {
  const now = Date.now();
  const finished = [...registry.jobs.values()]
    .filter((job) => job.state !== "running")
    .sort((a, b) => (b.finishedAt ?? b.updatedAt) - (a.finishedAt ?? a.updatedAt));
  finished.forEach((job, index) => {
    if (index >= KEPT_FINISHED || now - (job.finishedAt ?? job.updatedAt) > FINISHED_TTL_MS) registry.jobs.delete(job.id);
  });
}

function writeNow(registry: Registry) {
  if (registry.writeTimer) {
    clearTimeout(registry.writeTimer);
    registry.writeTimer = null;
  }
  prune(registry);
  registry.lastWrite = Date.now();
  const file = jobsFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ jobs: [...registry.jobs.values()] }));
    fs.renameSync(temporary, file);
  } catch (error) {
    // Un disque plein ne doit pas faire échouer le travail : l'état reste en mémoire.
    console.error("[jobs] registre non écrit :", error);
  }
}

function scheduleWrite(registry: Registry) {
  if (registry.writeTimer) return;
  const wait = Math.max(0, WRITE_THROTTLE_MS - (Date.now() - registry.lastWrite));
  registry.writeTimer = setTimeout(() => {
    registry.writeTimer = null;
    writeNow(registry);
  }, wait);
}

const snapshot = <T>(job: T): T => structuredClone(job);

function newJobId(): string {
  return `job-${Date.now().toString(36)}-${randomBytes(5).toString("hex")}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Erreur inconnue.";
}

const isAbort = (error: unknown) => error instanceof Error && error.name === "AbortError";

/**
 * Lance une tâche. Si une tâche de la même sorte tourne déjà sur la même
 * cible, elle est rendue telle quelle et rien ne repart.
 */
export function startJob<Data>(spec: JobSpec<Data>, work: (context: JobContext<Data>) => Promise<JobOutcome<Data>>): { job: JobRecord<Data>; started: boolean } {
  const registry = load();
  if (spec.target) {
    const running = [...registry.jobs.values()].find((job) => job.state === "running" && job.module === spec.module && job.kind === spec.kind && job.target === spec.target);
    if (running) return { job: snapshot(running) as JobRecord<Data>, started: false };
  }

  const now = Date.now();
  const job: JobRecord<Data> = {
    id: newJobId(),
    module: spec.module,
    kind: spec.kind,
    title: spec.title,
    ...(spec.href ? { href: spec.href } : {}),
    ...(spec.target ? { target: spec.target } : {}),
    state: "running",
    ...(spec.progress ? { progress: spec.progress } : {}),
    startedAt: now,
    updatedAt: now,
    data: spec.data,
  };
  // Une tâche finie sur la même cible laisse la place : la page n'en montre qu'une.
  if (spec.target) {
    for (const [id, other] of registry.jobs) {
      if (other.state !== "running" && other.module === spec.module && other.kind === spec.kind && other.target === spec.target) registry.jobs.delete(id);
    }
  }
  registry.jobs.set(job.id, job as JobRecord);
  const controller = new AbortController();
  registry.controllers.set(job.id, controller);
  writeNow(registry);

  const context: JobContext<Data> = {
    signal: controller.signal,
    get stopping() {
      return job.stopping === true;
    },
    get data() {
      return job.data as Data;
    },
    update(patch) {
      if (job.state !== "running") return;
      if (patch.progress) job.progress = patch.progress;
      if (patch.title) job.title = patch.title;
      if (patch.data !== undefined) {
        job.data = typeof patch.data === "function" ? (patch.data as (current: Data) => Data)(job.data as Data) : patch.data;
      }
      job.updatedAt = Date.now();
      scheduleWrite(registry);
    },
  };

  const finish = (state: JobState, extra: { summary?: string; error?: string; data?: Data }) => {
    const end = Date.now();
    Object.assign(job, { state, stopping: false, updatedAt: end, finishedAt: end });
    if (extra.summary) job.summary = extra.summary;
    if (extra.error) job.error = extra.error;
    if (extra.data !== undefined) job.data = extra.data;
    registry.controllers.delete(job.id);
    writeNow(registry);
  };

  // Au tour suivant de la boucle : l'appelant reçoit l'état avant le premier pas du travail.
  setTimeout(() => {
    work(context)
      .then((outcome) => finish(outcome.state ?? (job.stopping ? "cancelled" : "done"), outcome))
      .catch((error: unknown) => finish(isAbort(error) ? "cancelled" : "failed", isAbort(error) ? {} : { error: messageOf(error) }));
  }, 0);

  return { job: snapshot(job), started: true };
}

export interface JobFilter {
  module?: string;
  kind?: string;
  target?: string;
  /** Seulement les tâches en cours. */
  active?: boolean;
}

/** Tâches connues, les plus récentes d'abord. */
export function listJobs(filter: JobFilter = {}): JobRecord[] {
  const registry = load();
  return [...registry.jobs.values()]
    .filter((job) => (!filter.module || job.module === filter.module) && (!filter.kind || job.kind === filter.kind) && (!filter.target || job.target === filter.target) && (!filter.active || job.state === "running"))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(snapshot);
}

export function getJob(id: string): JobRecord | null {
  const job = load().jobs.get(id);
  return job ? snapshot(job) : null;
}

/** La dernière tâche d'une sorte sur une cible, en cours ou finie. */
export function findJob(module: string, kind: string, target: string): JobRecord | null {
  return listJobs({ module, kind, target })[0] ?? null;
}

/** Demande l'arrêt : le travail le voit par `signal` et `stopping`. */
export function stopJob(id: string): JobRecord | null {
  const registry = load();
  const job = registry.jobs.get(id);
  if (!job) return null;
  if (job.state === "running" && !job.stopping) {
    job.stopping = true;
    job.updatedAt = Date.now();
    registry.controllers.get(id)?.abort();
    writeNow(registry);
  }
  return snapshot(job);
}

/** Retire de la liste une tâche finie. Sans effet sur une tâche en cours. */
export function dismissJob(id: string): boolean {
  const registry = load();
  const job = registry.jobs.get(id);
  if (!job || job.state === "running") return false;
  registry.jobs.delete(id);
  writeNow(registry);
  return true;
}

/** Pour les tests : attend la fin de toutes les tâches en cours. */
export async function settledJobs(timeoutMs = 10_000): Promise<void> {
  const registry = load();
  const deadline = Date.now() + timeoutMs;
  while ([...registry.jobs.values()].some((job) => job.state === "running")) {
    if (Date.now() > deadline) throw new Error("Des tâches tournent encore.");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  writeNow(registry);
}

// ─── Tâches tenues ailleurs ──────────────────────────────────────

/**
 * Un module qui garde encore ses tâches dans son propre fichier les montre à
 * l'indicateur d'activité par une source : une fonction qui les rend au
 * format commun. Elle est appelée à chaque lecture de la liste et doit
 * rester rapide (aucun appel réseau).
 */
export type JobSource = () => JobRecord[] | Promise<JobRecord[]>;

const SOURCES_KEY = Symbol.for("sxm.jobs.sources.v1");

function sources(): Map<string, JobSource> {
  const holder = globalThis as unknown as Record<symbol, Map<string, JobSource> | undefined>;
  holder[SOURCES_KEY] ??= new Map();
  return holder[SOURCES_KEY]!;
}

/** Déclare (ou remplace) une source de tâches, sous un nom unique. */
export function registerJobSource(name: string, source: JobSource) {
  sources().set(name, source);
}

/** Tout ce qui tourne ou vient de finir, registre commun et sources des modules, les plus récents d'abord. */
export async function listActivity(filter: JobFilter = {}): Promise<JobRecord[]> {
  const extra = await Promise.all(
    [...sources().entries()].map(async ([name, source]) => {
      try {
        return await source();
      } catch (error) {
        console.error(`[jobs] source « ${name} » illisible :`, error);
        return [];
      }
    }),
  );
  const matches = (job: JobRecord) =>
    (!filter.module || job.module === filter.module) && (!filter.kind || job.kind === filter.kind) && (!filter.target || job.target === filter.target) && (!filter.active || job.state === "running");
  return [...listJobs(filter), ...extra.flat().filter(matches)].sort((a, b) => b.startedAt - a.startedAt);
}
