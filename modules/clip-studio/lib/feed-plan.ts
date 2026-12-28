import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { z } from "zod";
import { IMAGE_SOURCE_MODES } from "./image-search-types";
import { isVoiceId, maxTargetSeconds, MIN_TARGET_SECONDS, SPEED_LIMITS, TONE_IDS } from "./voice-settings";
import { MOODS } from "./music-moods";
import { IDEA_ASPECTS, IDEA_TEMPLATES } from "./idea-types";
import type { AssistantJob } from "./assistant";
import type { AccountSummary } from "@/lib/connections/types";

export const feedBlocks = ["schedule", "subject", "media", "delivery", "channels"] as const;
export type FeedBlock = (typeof feedBlocks)[number];

const terms = (value: string) =>
  value
    .split(",")
    .map((word) => word.trim().normalize("NFC").toLowerCase())
    .filter(Boolean);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const windowsSchema = z
  .array(z.object({ from: clock, to: clock }))
  .min(1)
  .max(6)
  .refine((items) => items.every((w, i) => w.from <= w.to && (!i || items[i - 1].to < w.from)));
export const feedSettings = z
  .object({
    name: z.string().trim().min(1).max(80),
    topic: z.string().trim().min(3).max(300),
    news: z.boolean(),
    delivery: z.enum(["project", "review", "automatic"]).default("project"),
    timing: z.enum(["scheduled", "ready"]).default("scheduled"),
    tolerance: z.number().int().min(1).max(180).default(15),
    monthlyBudget: z.number().int().min(1).max(744).optional(),
    estimateCents: z.number().int().min(1).max(100000000).optional(),
    ceilingCents: z.number().int().min(1).max(100000000).optional(),
    dailyBudget: z.number().int().min(1).max(24).default(6),
    spacing: z.number().int().min(0).max(1440).default(30),
    domains: z.string().max(512).default(""),
    layout: z
      .array(z.enum(feedBlocks))
      .length(feedBlocks.length)
      .refine((items) => new Set(items).size === feedBlocks.length)
      .optional(),
    reviewTerms: z.string().max(512).optional(),
    routes: z
      .array(
        z.object({
          accountId: z.string().min(1).max(128),
          mode: z.enum(["include", "exclude"]),
          words: z
            .string()
            .max(512)
            .refine((value) => terms(value).length > 0),
        }),
      )
      .max(20)
      .optional(),
    excluded: z.string().max(512).default(""),
    privacy: z.enum(["private", "public"]).default("private"),
    kids: z.boolean().default(false),
    webSearch: z.boolean().default(false),
    webClips: z.boolean().optional(),
    allowMissingImages: z.boolean().optional(),
    accountIds: z
      .array(z.string().min(1).max(128))
      .max(20)
      .transform((ids) => [...new Set(ids)])
      .default([]),
    kitId: z
      .string()
      .regex(/^kit-[a-z0-9]{6,32}$/)
      .nullable(),
    aspect: z.enum(IDEA_ASPECTS),
    imageSource: z.enum(IMAGE_SOURCE_MODES),
    narration: z.boolean(),
    zone: z
      .string()
      .max(80)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat("fr", { timeZone: zone });
          return true;
        } catch {
          return false;
        }
      }),
    start: z.iso.date(),
    end: z.iso.date().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length),
    emailAlerts: z.boolean().optional(),
    windows: windowsSchema,
    overrides: z.record(z.string().regex(/^[0-6]$/), windowsSchema).optional(),
    template: z.enum(IDEA_TEMPLATES).optional(),
    targetSeconds: z.number().int().min(MIN_TARGET_SECONDS).optional(),
    voice: z.string().refine(isVoiceId).optional(),
    voiceSpeed: z.number().min(SPEED_LIMITS.min).max(SPEED_LIMITS.max).optional(),
    voiceTone: z.enum(TONE_IDS).optional(),
    music: z.enum(["auto", ...MOODS]).optional(),
    channelOptions: z
      .array(
        z.object({
          accountId: z.string().min(1).max(128),
          suffix: z.string().trim().max(500),
          privacy: z.enum(["private", "public"]).optional(),
        }),
      )
      .max(20)
      .optional(),
    lead: z.number().int().min(0).max(1440),
    seed: z.number().int().min(0).max(2147483647),
  })
  .refine(
    (s) =>
      !s.routes ||
      (new Set(s.routes.map((r) => r.accountId)).size === s.routes.length && s.routes.every((r) => s.accountIds.includes(r.accountId))),
  )
  .refine((s) => !s.ceilingCents || !!s.estimateCents)
  .refine((s) => s.delivery !== "automatic" || (s.accountIds.length > 0 && (!s.news || s.webSearch)))
  .refine((s) => !s.targetSeconds || s.targetSeconds <= maxTargetSeconds(s.aspect))
  .refine(
    (s) =>
      !s.channelOptions ||
      (new Set(s.channelOptions.map((o) => o.accountId)).size === s.channelOptions.length &&
        s.channelOptions.every((o) => s.accountIds.includes(o.accountId))),
  )
  .refine((s) => !s.end || s.end >= s.start);

export type FeedSettings = z.infer<typeof feedSettings>;
export function routeTitle(settings: FeedSettings, title: string) {
  const key = title.normalize("NFC").toLowerCase();
  const matches = (value: string) => terms(value).some((term) => key.includes(term));
  const skipped = settings.accountIds.filter((id) => {
    const rule = settings.routes?.find((r) => r.accountId === id);
    return rule && (rule.mode === "include" ? !matches(rule.words) : matches(rule.words));
  });
  return { accountIds: settings.accountIds.filter((id) => !skipped.includes(id)), skipped, review: matches(settings.reviewTerms ?? "") };
}
export type FeedDestination = Pick<FeedSettings, "accountIds" | "name"> & { at: number; feedId: string };

export function availableDestinations(ids: string[], accounts: Pick<AccountSummary, "id" | "status">[]) {
  const connected = new Set(accounts.filter((account) => account.status === "connected").map((account) => account.id));
  return ids.filter((id) => connected.has(id));
}
export type Slot = { originalAt?: number; at: number; prepare: number; until?: number; trial?: boolean };
export type FeedOutput = {
  state: "waiting" | "rendering" | "review" | "scheduled" | "sending" | "sent" | "blocked";
  progress?: number;
  renderId?: string;
  exportId?: string;
  revision: number;
  postRevision?: number;
  policy: Pick<FeedSettings, "delivery" | "timing" | "accountIds" | "privacy" | "kids" | "spacing" | "channelOptions">;
  accounts?: { id: string; name: string; state: string; jobId?: string; cost?: { currency: string; amount: number }; note?: string }[];
};
export type FeedRun = Slot & {
  reservedAt?: number;
  state: "search" | "creating" | "done" | "error" | "skipped";
  title?: string;
  source?: string;
  sourceDate?: string;
  startedAt?: number;
  estimateCents?: number;
  warning?: "budget" | "quota" | "conflict" | "late";
  topic?: string;
  routing?: ReturnType<typeof routeTitle>;
  output?: FeedOutput;
  jobId?: string;
  steps?: AssistantJob["steps"];
  projectId?: string;
  note?: string;
};
export type Feed = {
  id: string;
  settings: FeedSettings;
  state: "draft" | "active" | "paused" | "stopped" | "finished";
  next?: Slot;
  exceptions?: { originalAt: number; at: number | null }[];
  pendingTrial?: number;
  completed: number;
  usage?: Record<string, number>;
  reservations?: Record<string, { total: number; count: number }>;
  runs: FeedRun[];
};
export type FeedCommand = "start" | "pause" | "stop" | "now" | "trial" | "skip" | "render" | "hold";

export const localDate = (time: number, zone: string) => formatInTimeZone(time, zone, "yyyy-MM-dd");
export function editableSlot(feed: Feed, slot: Slot, run?: FeedRun) {
  if (slot.trial) return false;
  if (!run) return feed.state === "active" && !["search", "creating"].includes(feed.runs[0]?.state);
  return (
    ["active", "finished"].includes(feed.state) &&
    run.output?.state === "scheduled" &&
    !!run.output.exportId &&
    run.output.policy.delivery === "automatic" &&
    run.output.policy.timing === "scheduled"
  );
}

type SchedulePolicy = Pick<FeedSettings, "accountIds" | "spacing" | "delivery">;
export function tooClose(a: SchedulePolicy, at: number, b: SchedulePolicy, other: number) {
  return (
    a.delivery === "automatic" &&
    b.delivery === "automatic" &&
    Math.abs(at - other) < Math.max(a.spacing, b.spacing) * 60000 &&
    a.accountIds.some((id) => b.accountIds.includes(id))
  );
}
export function alertKey(run: FeedRun) {
  const status = run.output?.state ?? run.state;
  return run.warning || ["error", "review", "blocked"].includes(status) ? [run.at, status, run.warning ?? ""].join("/") : undefined;
}
export function queuedState(state: string) {
  return state === "waiting-quota" || state === "waiting-credits" || state === "queued" ? state : undefined;
}
export function deliveryWait(run: FeedRun) {
  const out = run.output;
  if (out?.state !== "sending" || out.accounts?.some((a) => ["uploading", "processing"].includes(a.state))) return;
  return out.accounts?.map((a) => queuedState(a.state)).find(Boolean);
}
export function pendingOutput(run: FeedRun) {
  return !!run.output && ["waiting", "rendering", "scheduled", "sending"].includes(run.output.state);
}

export function canPause(feed: Feed) {
  return feed.state === "active" || (feed.state === "finished" && feed.runs.some(pendingOutput));
}

export function attempts(feed: Feed, date: string) {
  const counts = feed.usage;
  if (!counts) return feed.runs.filter((r) => r.startedAt && localDate(r.startedAt, feed.settings.zone).startsWith(date)).length;
  return Object.entries(counts).reduce((sum, [key, value]) => (key.startsWith(date) ? sum + value : sum), 0);
}
export function budgetStatus(feed: Feed, now: number) {
  const month = localDate(now, feed.settings.zone).slice(0, 7);
  const { estimateCents, ceilingCents } = feed.settings;
  const usage = attempts(feed, month);
  const saved = feed.reservations?.[month] ?? { total: 0, count: 0 };
  const unknown = Math.max(0, usage - saved.count);
  const reserved = saved.total + unknown * (estimateCents ?? 0);
  return {
    month,
    usage,
    unknown,
    reserved,
    blocked: ceilingCents !== undefined && (!estimateCents || reserved + estimateCents > ceilingCents),
  };
}

export function euros(cents: number) {
  return (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}

export const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
export const clockTime = (minute: number) => new Date(minute * 60000).toISOString().slice(11, 16);

// Le même créneau garde son heure entre l’aperçu, le démarrage et les reprises.
function fraction(key: string) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export const wallStamp = (at: number, zone: string) => formatInTimeZone(at, zone, "yyyy-MM-dd'T'HH:mm");

// Au changement d’heure, ignorer une heure absente et retenir le premier passage d’une heure double.
export function wallTime(stamp: string, zone: string) {
  if (typeof stamp !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(stamp)) return;
  const at = fromZonedTime(stamp, zone).getTime();
  if (!Number.isFinite(at) || wallStamp(at, zone) !== stamp) return;
  return wallStamp(at - 3600000, zone) === stamp ? at - 3600000 : at;
}

function boundedSlot(s: FeedSettings, at: number, until: number): Slot {
  const date = localDate(at, s.zone);

  return {
    at,
    prepare: at - s.lead * 60000,
    until: s.end === date ? Math.min(until, fromZonedTime(date + "T23:59", s.zone).getTime() + 60000) : until,
  };
}

export function fixedSlot(s: FeedSettings, at: number) {
  return boundedSlot(s, at, at + s.tolerance * 60000);
}
export const cursor = (feed: Feed) => feed.runs[0]?.reservedAt ?? feed.runs[0]?.at ?? 0;

export const windowsFor = (s: FeedSettings, day: number) => s.overrides?.[day] ?? s.windows;
export const scheduleKey = (s: FeedSettings) =>
  JSON.stringify([s.days, s.days.map((day) => windowsFor(s, day)), s.zone, s.seed, s.start, s.end, s.limit]);
export function futureSlots(feed: Feed, after: number, count: number): Slot[] {
  const remaining = (feed.settings.limit ?? Infinity) - feed.completed;
  if (remaining <= 0 || count <= 0) return [];
  const changes = feed.exceptions ?? [];
  const moved = changes.flatMap(({ originalAt, at }) => (at && at > after ? [{ ...fixedSlot(feed.settings, at), originalAt }] : []));
  const replaced = new Set(changes.map((item) => item.originalAt));
  const ordinary = planSlots(feed.settings, after, Math.min(count, remaining) + changes.length)
    .filter((slot) => !replaced.has(slot.at))
    .slice(0, Math.max(0, remaining - moved.length));
  return [...ordinary, ...moved].sort((a, b) => a.at - b.at).slice(0, Math.min(count, remaining));
}
export function forecastSlots(feed: Feed, others: Feed[], now: number) {
  const s = feed.settings;
  const today = localDate(now, s.zone);
  const start = s.start > today ? s.start : today;
  const end = new Date(Date.parse(start) + 29 * 86400000).toISOString().slice(0, 10);
  const horizon = (f: Feed) => {
    const other = f.id !== feed.id;
    const until = other ? new Date(Date.parse(end) + 3 * 86400000).toISOString().slice(0, 10) : end;
    const from = other ? Math.max(now, Date.parse(start) - 2 * 86400000) : now;
    const settings = { ...f.settings, end: f.settings.end && f.settings.end < until ? f.settings.end : until };
    return futureSlots({ ...f, settings }, Math.max(cursor(f), from), 36 * 6).filter(
      (slot) => localDate(slot.at, f.settings.zone) <= until,
    );
  };
  const slots = horizon(feed);
  const candidates = others
    .filter(
      (other) =>
        other.id !== feed.id && other.state === "active" && other.settings.timing === "scheduled" && tooClose(s, 0, other.settings, 0),
    )
    .flatMap((other) => horizon(other).map((slot) => ({ at: slot.at, policy: other.settings })));
  return slots.map((slot) => ({
    slot,
    conflict:
      s.timing === "scheduled" &&
      (candidates.some((c) => tooClose(s, slot.at, c.policy, c.at)) ||
        slots.some((other) => other !== slot && tooClose(s, slot.at, s, other.at))),
  }));
}
export function upcoming(feed: Feed) {
  if (!feed.next) return [];
  const slots = futureSlots(feed, feed.next.at - 1, 7 + (feed.exceptions?.length ?? 0));
  const visible = slots.filter((slot, i) => i < 7 || slot.originalAt);
  return [feed.next, ...visible.filter((slot) => slot.at !== feed.next!.at)];
}

export function planSlots(settings: FeedSettings, after: number, count = 5): Slot[] {
  if (count <= 0) return [];
  const { start, end, zone, days, seed } = settings;
  const today = localDate(after, zone);
  const day = new Date(Math.max(Date.parse(today), Date.parse(start)));
  const slots: Slot[] = [];
  for (let n = 0; n < (count + 1) * 7 && slots.length < count; n++, day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    if (end && date > end) break;
    if (!days.includes(day.getUTCDay())) continue;
    for (const { from, to } of windowsFor(settings, day.getUTCDay())) {
      const first = minutes(from);
      const minute = first + Math.floor(fraction([seed, date, from, to].join("/")) * (minutes(to) - first + 1));
      const stamp = date + "T" + clockTime(minute);
      const at = wallTime(stamp, zone);
      if (!at) continue;
      if (at > after) {
        const close = from === to ? at + settings.tolerance * 60000 : fromZonedTime(date + "T" + to, zone).getTime() + 60000;
        slots.push(boundedSlot(settings, at, close));
      }
      if (slots.length === count) break;
    }
  }
  return slots;
}
