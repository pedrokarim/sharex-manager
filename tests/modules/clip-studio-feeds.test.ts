import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  budgetStatus,
  forecastSlots,
  deliveryWait,
  scheduleKey,
  upcoming,
  wallTime,
  routeTitle,
  feedBlocks,
  availableDestinations,
  feedSettings,
  planSlots,
  type FeedSettings,
} from "../../modules/clip-studio/lib/feed-plan";
import { feedService } from "../../modules/clip-studio/lib/feed-service";
import { automaticOptions, feedChecks, matchesFeed } from "../../modules/clip-studio/lib/feed-checks";
import { localMedia } from "../../modules/clip-studio/lib/feed-render";
import type { ClipProject, ClipExport } from "../../modules/clip-studio/engine/types";
import type { AssistantJob } from "../../modules/clip-studio/lib/assistant";
import type { Idea } from "../../modules/clip-studio/lib/idea-types";

const base: FeedSettings = {
  name: "Actus",
  topic: "Anime",
  start: "2027-01-04",
  zone: "Europe/Paris",
  days: [1, 3, 5],
  lead: 120,
  windows: [{ from: "14:00", to: "14:00" }],
  seed: 123,
  aspect: "9:16",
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
  imageSource: "find",
  narration: true,
  kitId: null,
};
const now = Date.parse("2027-01-04T11:00:00Z");
describe("Planning des fils", () => {
  it("applique les horaires personnalisés au seul jour choisi dans le fuseau du fil", () => {
    const settings = feedSettings.parse({
      ...base,
      zone: "Asia/Tokyo",
      overrides: {
        3: [
          { from: "08:00", to: "08:00" },
          { from: "20:00", to: "20:00" },
        ],
      },
    });
    expect(planSlots(settings, now, 3).map((slot) => new Date(slot.at).toISOString())).toEqual([
      "2027-01-05T23:00:00.000Z",
      "2027-01-06T11:00:00.000Z",
      "2027-01-08T05:00:00.000Z",
    ]);
    expect(scheduleKey(settings)).not.toBe(scheduleKey({ ...settings, overrides: undefined }));
    expect(scheduleKey(base)).toBe(scheduleKey({ ...base, overrides: { 1: base.windows } }));
    for (const overrides of [{ 3: [] }, { 7: base.windows }, { 1: [...base.windows, ...base.windows] }]) {
      expect(feedSettings.safeParse({ ...base, overrides }).success).toBe(false);
    }
  });
  it("cherche les extraits muets sans autoriser la génération d’images", async () => {
    const { service, deps } = setup();
    service.save({ ...base, webClips: true, allowMissingImages: true }, undefined, true);
    await service.tick();
    expect(deps.create).toHaveBeenCalledWith(expect.objectContaining({ imageSource: "find", webClips: true, clipAudio: false }));
  });
  it("tolère les illustrations absentes uniquement sur demande et conserve le contrôle des faits", async () => {
    for (const allowMissingImages of [false, true]) {
      const { service, job } = setup();
      const f = service.save({ ...base, allowMissingImages }, undefined, true);
      await service.tick();
      job.images.missing = 2;
      job.status = "done";
      job.projectId = "clip-1";
      await service.tick();
      expect(!!service.read(f.id).runs[0].note).toBe(!allowMissingImages);
    }
    const { service, job } = setup();
    const f = service.save({ ...base, delivery: "review", allowMissingImages: true }, undefined, true);
    await service.tick();
    job.images.missing = 2;
    job.status = "done";
    job.projectId = "clip-1";
    await service.tick();
    expect(service.read(f.id).runs[0].note).toContain("faits");
  });
  it("transmet le montage et la narration du fil à la création", async () => {
    const { service, deps } = setup();
    const options = { template: "quiz", music: "chill", voice: "siwis", voiceSpeed: 1.15, targetSeconds: 30 };
    service.save({ ...base, ...options }, undefined, true);
    await service.tick();
    expect(deps.create).toHaveBeenCalledWith(expect.objectContaining(options));
    expect(feedSettings.safeParse({ ...base, targetSeconds: 61 }).success).toBe(false);
    expect(feedSettings.safeParse({ ...base, channelOptions: [{ accountId: "autre", suffix: "Texte" }] }).success).toBe(false);
  });
  it("simule trente jours et signale les départs proches sans réserver de quota", () => {
    const { service } = setup();
    const settings = { ...base, delivery: "automatic", webSearch: true, accountIds: ["a"], days: [0, 1, 2, 3, 4, 5, 6] };
    const feed = service.save(settings);
    const other = service.save({ ...settings, limit: 1 }, undefined, true);
    const slots = forecastSlots(feed, [feed, other], now);
    expect(slots).toHaveLength(30);
    expect(slots.filter((slot) => slot.conflict)).toHaveLength(1);
    expect(service.read(feed.id)).toEqual(feed);
  });
  it("n’envoie qu’une alerte pour un incident et respecte le choix du fil", async () => {
    for (const emailAlerts of [true, false]) {
      const { deps, dir } = setup();
      const notify = vi.fn(async () => {});
      deps.search.mockRejectedValue(new Error("Service indisponible"));
      const service = feedService(dir, { ...deps, notify });
      const feed = service.save({ ...base, emailAlerts }, undefined, true);
      await service.tick();
      service.command(feed.id, "pause");
      expect(notify).toHaveBeenCalledTimes(emailAlerts ? 1 : 0);
    }
  });
  it("distingue un quota en attente d’un transfert en cours", () => {
    const wait = (states: string[]) =>
      deliveryWait({
        state: "done",
        at: now,
        prepare: now,
        output: { state: "sending", revision: 0, policy: base, accounts: states.map((state) => ({ id: state, name: state, state })) },
      });
    expect(wait(["done", "waiting-quota"])).toBe("waiting-quota");
    expect(wait(["uploading", "waiting-credits"])).toBeUndefined();
  });
  it("inclut le dernier jour et prépare la veille", () => {
    const slots = planSlots({ ...base, lead: 900, end: "2027-01-06" }, now);
    expect(slots.map((s) => new Date(s.at).toISOString())).toEqual(["2027-01-04T13:00:00.000Z", "2027-01-06T13:00:00.000Z"]);
    expect(slots[0].prepare).toBe(Date.parse("2027-01-03T22:00Z"));
  });
  it("conserve le tirage et les deux créneaux", () => {
    const rule = {
      ...base,
      windows: [
        { from: "14:00", to: "16:00" },
        { from: "18:00", to: "18:00" },
      ],
    };
    const slots = planSlots(rule, now);
    expect(slots).toEqual(planSlots(rule, now + 1));
    expect(slots[0].at).toBeGreaterThanOrEqual(now + 7200000);
    expect(slots[0].at).toBeLessThanOrEqual(now + 14400000);
    expect(slots[1].at).toBe(Date.parse("2027-01-04T17:00Z"));
  });
  it("saute une heure inexistante et retient la première heure double", () => {
    const rule = { ...base, days: [0], windows: [{ from: "02:30", to: "02:30" }] };
    expect(planSlots(rule, Date.parse("2027-03-27"))[0].at).toBe(Date.parse("2027-04-04T00:30Z"));
    expect(planSlots(rule, Date.parse("2027-10-30"))[0].at).toBe(Date.parse("2027-10-31T00:30Z"));
  });
  it("rejette les paramètres incohérents", () => {
    for (const bad of [
      { days: [] },
      { end: "2027-01-01" },
      { zone: "inconnue" },
      { windows: [...base.windows, ...base.windows] },
      { lead: -1 },
      { limit: 0 },
    ])
      expect(feedSettings.safeParse({ ...base, ...bad }).success).toBe(false);
  });
});
const item = {
  kind: "news",
  id: "idea",
  title: "Annonce",
  template: "free",
  hook: "Quelle saison ?",
  prompt: "Une saison",
  why: { source: { date: "2027-01-04", url: "https://example.org/article" } },
} as Idea;
function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const job = { status: "running", steps: [], images: { missing: 0 }, id: "asst-1" } as unknown as AssistantJob;
  const deps = { enabled: () => true, search: vi.fn(async () => [item]), create: vi.fn(async () => job), job: () => job, cancel: vi.fn() };
  const dir = mkdtempSync(join(tmpdir(), "clip-feeds-"));
  return { service: feedService(dir, deps), deps, job, dir };
}
afterEach(() => vi.useRealTimers());
describe("Plafond estimé des fils", () => {
  it("exige un coût positif et des centimes entiers", () => {
    for (const bad of [{ ceilingCents: 100 }, { estimateCents: 0 }, { estimateCents: 1.5 }, { estimateCents: 2, ceilingCents: -1 }]) {
      expect(feedSettings.safeParse({ ...base, ...bad }).success).toBe(false);
    }
  });
  it("réserve avant la recherche et conserve les frais des échecs au redémarrage", async () => {
    const { service, dir, deps } = setup();
    deps.search.mockRejectedValueOnce(new Error("Service indisponible"));
    const feed = service.save({ ...base, estimateCents: 65, ceilingCents: 100 }, undefined, true);
    await service.tick();
    const restarted = feedService(dir, deps);
    expect(budgetStatus(restarted.read(feed.id), now)).toMatchObject({ usage: 1, reserved: 65, blocked: true });
    vi.setSystemTime(Date.parse("2027-01-06T11:00Z"));
    await restarted.tick();
    expect(deps.search).toHaveBeenCalledOnce();
    expect(restarted.read(feed.id).runs[0].warning).toBe("budget");
    expect(budgetStatus(restarted.read(feed.id), Date.parse("2027-02-01T10:00Z"))).toMatchObject({ usage: 0, reserved: 0, blocked: false });
  });
  it("cumule les tarifs successifs et conserve la limite exacte", async () => {
    const { service, deps } = setup();
    deps.search.mockRejectedValue(new Error("Service indisponible"));
    const feed = service.save({ ...base, estimateCents: 65, ceilingCents: 100 }, undefined, true);
    await service.tick();
    service.command(feed.id, "pause");
    service.save({ ...base, estimateCents: 35, ceilingCents: 100 }, feed.id, true);
    vi.setSystemTime(Date.parse("2027-01-06T11:00Z"));
    await service.tick();
    expect(budgetStatus(service.read(feed.id), Date.now())).toMatchObject({ usage: 2, reserved: 100, blocked: true });
  });
});
describe("Calendrier des fils", () => {
  it("déplace une vidéo sans retirer les autres heures variables", () => {
    const { service } = setup();
    const feed = service.save({ ...base, windows: [{ from: "14:00", to: "16:00" }] }, undefined, true);
    const initial = upcoming(feed);
    const old = initial[1].at;
    const moved = service.reschedule(feed.id, "slot", old, "2027-01-05T11:00", old);
    const slots = upcoming(moved);
    expect(slots[1]).toMatchObject({ at: Date.parse("2027-01-05T10:00Z"), prepare: Date.parse("2027-01-05T08:00Z"), originalAt: old });
    expect(slots.filter((_, i) => i !== 1)).toEqual(initial.filter((_, i) => i !== 1));
    expect(() => service.reschedule(feed.id, "slot", old, null, old)).toThrow();
    service.command(feed.id, "pause");
    expect(upcoming(service.command(feed.id, "start"))).toEqual(slots);
  });
  it("conserve le dernier projet même si sa nouvelle date dépasse le créneau suivant", () => {
    const { service } = setup();
    const feed = service.save({ ...base, limit: 1 }, undefined, true);
    const old = feed.next!.at;
    const moved = service.reschedule(feed.id, "slot", old, "2027-02-01T10:00", old);
    expect(upcoming(moved).map((s) => s.at)).toEqual([Date.parse("2027-02-01T09:00Z")]);
  });
  it("ne recrée pas une vidéo avancée et saute un créneau ultérieur", () => {
    const { service } = setup();
    const feed = service.save(base, undefined, true);
    const [first, second, third, fourth] = upcoming(feed);
    service.reschedule(feed.id, "slot", third.at, null, third.at);
    const moved = service.reschedule(feed.id, "slot", second.at, "2027-01-04T13:00", second.at);
    const next = service.command(feed.id, "skip", moved.next!.at);
    expect(next.next).toEqual(first);
    expect(service.command(feed.id, "skip", first.at).next).toEqual(fourth);
  });
  it("refuse les doublons, les heures absentes et les sorties de période", () => {
    const { service } = setup();
    const feed = service.save({ ...base, end: "2027-01-06" }, undefined, true);
    const old = feed.next!.at;
    for (const stamp of ["2027-01-04T11:59", "2027-01-06T14:00", "2027-01-07T12:00", "2027-02-30T12:00", "invalide"])
      expect(() => service.reschedule(feed.id, "slot", old, stamp, old)).toThrow();
    expect(wallTime("2027-03-28T02:30", base.zone)).toBeUndefined();
    expect(wallTime("2027-10-31T02:30", base.zone)).toEqual(Date.parse("2027-10-31T00:30Z"));
  });
  it("détecte la proximité de deux fils sur la même destination", () => {
    const { service } = setup();
    const settings = { ...base, delivery: "automatic", accountIds: ["a"], news: false };
    const feed = service.save(settings, undefined, true);
    service.save({ ...settings, windows: [{ from: "15:00", to: "15:00" }] }, undefined, true);
    expect(() => service.reschedule(feed.id, "slot", feed.next!.at, "2027-01-04T15:15", feed.next!.at)).toThrow(/proche/);
  });
});
describe("Rendu et diffusion", () => {
  async function prepare(settings: Partial<FeedSettings> = {}) {
    const { dir, deps, job } = setup();
    const render = vi.fn(async () => ({ id: "exp-1", postRevision: 3 }));
    const send = vi.fn(async () => [{ id: "account", name: "Test", state: "queued", jobId: "job" }]);
    const service = feedService(dir, { ...deps, render, send });
    const feed = service.save({ ...base, delivery: "automatic", accountIds: ["account"], news: false, ...settings }, undefined, true);
    await service.tick();
    job.status = "done";
    job.projectId = "clip-a";
    job.projectUpdatedAt = 2;
    await service.tick();
    await service.tick();
    return { service, feed, render, send };
  }
  it("déplace un MP4 prêt sans refaire le rendu ni changer le rythme", async () => {
    const { service, feed, render, send } = await prepare();
    const old = feed.next!.at;
    const before = service.read(feed.id).next;
    const moved = service.reschedule(feed.id, "export", old, "2027-01-05T16:00", old);
    const at = Date.parse("2027-01-05T15:00Z");
    expect(moved.next).toEqual(before);
    expect(service.destination("clip-a")?.at).toEqual(at);
    expect(moved.runs[0].until).toBe(at + 15 * 60000);
    vi.setSystemTime(old);
    await service.tick();
    expect(send).not.toHaveBeenCalled();
    vi.setSystemTime(at);
    await service.tick();
    expect(render).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
    expect(() => service.reschedule(feed.id, "export", at, "2027-01-05T17:00", old)).toThrow();
  });
  it("refuse de diffuser une actualité périmée ou de déplacer un envoi retenu", async () => {
    const { service, feed } = await prepare();
    const old = feed.next!.at;
    expect(() => service.reschedule(feed.id, "export", old, "2027-01-14T16:00", old)).toThrow(/ancienne/);
    service.command(feed.id, "hold", old);
    expect(() => service.reschedule(feed.id, "export", old, "2027-01-05T16:00", old)).toThrow();
  });
  it("limite l’envoi et la présélection aux chaînes retenues", async () => {
    const { service, feed, send } = await prepare({
      accountIds: ["account", "other"],
      routes: [
        { accountId: "account", mode: "include", words: "série, annonce" },
        { accountId: "other", mode: "exclude", words: "ANNONCE" },
      ],
      timing: "ready",
    });
    await service.tick();
    const run = service.read(feed.id).runs[0];
    expect(run.routing?.skipped).toEqual(["other"]);
    expect(run.output?.policy.accountIds).toEqual(["account"]);
    expect(service.destination("clip-a")?.accountIds).toEqual(["account"]);
    expect(send).toHaveBeenCalledOnce();
  });
  it.each([{ reviewTerms: "fuite, Annonce" }, { routes: [{ accountId: "account", mode: "include" as const, words: "gacha" }] }])(
    "retient la vidéo en relecture selon le titre",
    async (settings) => {
      const { service, feed, send } = await prepare({ ...settings, timing: "ready" });
      await service.tick();
      expect(service.read(feed.id).runs[0].output?.state).toBe("review");
      expect(send).not.toHaveBeenCalled();
    },
  );
  it("ne réserve pas le créneau d’une chaîne écartée", async () => {
    const { dir, deps } = setup();
    const conflict = vi.fn((s: FeedSettings) => s.accountIds.includes("other"));
    const service = feedService(dir, { ...deps, conflict });
    service.save(
      {
        ...base,
        news: false,
        delivery: "automatic",
        accountIds: ["account", "other"],
        routes: [{ accountId: "other", mode: "include", words: "gacha" }],
      },
      undefined,
      true,
    );
    await service.tick();
    expect(conflict).toHaveBeenCalledWith(expect.objectContaining({ accountIds: ["account"] }), expect.any(Number));
    expect(deps.create).toHaveBeenCalledOnce();
  });
  it("valide les blocs et les conditions avant enregistrement", () => {
    const { service } = setup();
    const layout = [...feedBlocks].reverse();
    const feed = service.save({ ...base, layout });
    expect(service.read(feed.id).settings.layout).toEqual(layout);
    const rule = { accountId: "a", words: "test", mode: "exclude" };
    for (const bad of [
      { layout: layout.slice(1) },
      { layout: layout.map(() => "media") },
      { routes: [rule, rule] },
      { routes: [{ ...rule, words: ", ," }] },
      { routes: [{ ...rule, accountId: "z" }] },
    ])
      expect(feedSettings.safeParse({ ...base, accountIds: ["a"], ...bad }).success).toBe(false);
    expect(routeTitle({ ...base, reviewTerms: "Été" }, "ÉTÉ").review).toBe(true);
  });
  it("garde les essais en relecture après redémarrage", async () => {
    const { dir, deps, job, service } = setup();
    const feed = service.save({ ...base, news: false, delivery: "automatic", timing: "ready", accountIds: ["account"] }, undefined, true);
    service.command(feed.id, "trial", feed.next!.at);
    const send = vi.fn();
    const restarted = feedService(dir, { ...deps, render: async () => ({ id: "test" }), send });
    await restarted.tick();
    job.status = "done";
    job.projectId = "project";
    for (let i = 0; i < 4; i++) await restarted.tick();
    expect(restarted.read(feed.id).runs[0].output?.state).toBe("review");
    expect(restarted.read(feed.id).next?.trial).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
  it("ne répète pas un envoi interrompu sans accusé de réception", async () => {
    const { dir, deps } = setup();
    const { service, feed } = await prepare({ limit: 1 });
    const saved = service.read(feed.id);
    saved.runs[0].output!.state = "sending";
    saved.runs[0].output!.policy.accountIds.push("second");
    writeFileSync(join(dir, feed.id + ".json"), JSON.stringify(saved));
    const send = vi.fn();
    const restarted = feedService(dir, { ...deps, send });
    await restarted.tick();
    expect(send).not.toHaveBeenCalled();
    expect(restarted.read(feed.id).runs[0].output?.state).toBe("blocked");
    expect(restarted.read(feed.id).runs[0].output?.accounts?.map((a) => a.id)).toEqual(["account", "second"]);
  });
  it("suspend aussi les envois du dernier créneau", async () => {
    const { service, feed, send } = await prepare({ limit: 1, timing: "ready" });
    const other = service.save(base, undefined, true);
    expect(service.pauseAll().map((f) => f.state)).toEqual(["paused", "paused"]);
    await service.tick();
    expect(send).not.toHaveBeenCalled();
    service.command(feed.id, "start");
    await service.tick();
    expect(send).toHaveBeenCalledOnce();
    expect(service.read(other.id).state).toBe("paused");
  });
  it("conserve le plafond du mois après rotation de l’historique", async () => {
    const { service, dir, deps } = setup();
    const feed = service.save({ ...base, monthlyBudget: 1 }, undefined, true);
    feed.usage = { "2027-01-01": 1 };
    writeFileSync(join(dir, feed.id + ".json"), JSON.stringify(feed));
    await service.tick();
    expect(deps.search).not.toHaveBeenCalled();
    expect(service.read(feed.id).runs[0].note).toContain("mois");
    vi.setSystemTime(Date.parse("2027-02-01T11:00Z"));
    service.command(feed.id, "pause");
    service.command(feed.id, "start");
    await service.tick();
    expect(deps.search).toHaveBeenCalledOnce();
  });
  it("diffère l’envoi même quand le dernier projet est terminé", async () => {
    const { service, feed, send, render } = await prepare({ limit: 1 });
    expect(render).toHaveBeenCalledOnce();
    await service.tick();
    expect(send).not.toHaveBeenCalled();
    vi.setSystemTime(feed.next!.at);
    await service.tick();
    await service.tick();
    expect(send).toHaveBeenCalledOnce();
    expect(service.read(feed.id).runs[0].output?.accounts?.[0].jobId).toBe("job");
  });
  it("permet de retenir un seul envoi pour relecture", async () => {
    const { service, feed, send } = await prepare();
    service.command(feed.id, "hold", feed.next!.at);
    vi.setSystemTime(feed.next!.at);
    await service.tick();
    expect(send).not.toHaveBeenCalled();
    expect(service.read(feed.id).runs[0].output?.state).toBe("review");
  });
  it("suspend les départs et redémarre sans refaire le MP4", async () => {
    const { service, feed, send, render } = await prepare({ timing: "ready" });
    service.command(feed.id, "pause");
    await service.tick();
    expect(send).not.toHaveBeenCalled();
    service.command(feed.id, "start");
    await service.tick();
    expect(send).toHaveBeenCalledOnce();
    expect(render).toHaveBeenCalledOnce();
  });
  it("réserve les actualités sans vérification complète à la relecture", async () => {
    const { service, feed } = await prepare({ news: true, webSearch: true });
    expect(service.read(feed.id).runs[0].output?.state).toBe("review");
  });
  it("bloque une modification postérieure au rendu et un retard", async () => {
    const { service, feed } = await prepare();
    const run = service.read(feed.id).runs[0];
    const project = { updatedAt: 2, tracks: [] } as unknown as ClipProject;
    const entry = { projectId: "clip-a", projectUpdatedAt: 2, post: { updatedAt: 3 } } as ClipExport;
    expect(() => feedChecks(run, project, entry, now)).not.toThrow();
    expect(() => feedChecks(run, { ...project, updatedAt: 4 }, entry, now)).toThrow(/montage/);
    expect(() => feedChecks(run, project, entry, run.until!)).toThrow(/créneau/);
    expect(() => feedChecks(run, project, { ...entry, post: undefined }, now)).toThrow(/textes/);
  });
  it("ne transforme pas une sélection privée en diffusion publique", () => {
    expect(() => automaticOptions({ publishFields: [] }, base)).toThrow(/visibilité/);
    expect(() => automaticOptions({ publishFields: [], livePublishForm: true }, { ...base, privacy: "public" })).toThrow(/confirmation/);
  });
  it("applique les domaines et les exclusions aux suggestions", () => {
    expect(matchesFeed({ ...base, domains: "example.org" }, item, now)).toBe(true);
    expect(matchesFeed({ ...base, domains: "ample.org" }, item, now)).toBe(false);
    expect(matchesFeed({ ...base, excluded: "saison" }, item, now)).toBe(false);
  });
  it("refuse les médias extérieurs et les données de configuration", () => {
    for (const url of [
      "https://example.org/a.png",
      "/api/modules/clip-studio/data/assets/test.json",
      "/api/modules/clip-studio/data/assets/../a.png",
    ]) {
      expect(() => localMedia(url)).toThrow();
    }
  });
});
describe("Préparation automatique", () => {
  it("ne remplace jamais une chaîne absente par le seul compte disponible", () => {
    const accounts = [{ id: "b", status: "connected" as const }];
    expect(availableDestinations(["a"], accounts)).toEqual([]);
    expect(availableDestinations([], accounts)).toEqual([]);
    expect(availableDestinations(["a", "b"], accounts)).toEqual(["b"]);
  });
  it("conserve les destinations du projet même après modification du fil", async () => {
    const { service, job } = setup();
    const feed = service.save({ ...base, accountIds: ["a", "b", "a"] }, undefined, true);
    await service.tick();
    job.status = "done";
    job.projectId = "clip-previous";
    await service.tick();
    service.command(feed.id, "pause");
    service.save({ ...base, accountIds: ["c"] }, feed.id);
    expect(service.destination("clip-previous")).toEqual({ feedId: feed.id, at: feed.next?.at, name: base.name, accountIds: ["a", "b"] });
    expect(service.destination("clip-unknown")).toBeUndefined();
  });
  it("laisse finir le montage en pause puis reprend au créneau suivant", async () => {
    const { service, job } = setup();
    const feed = service.save(base, undefined, true);
    await service.tick();
    service.command(feed.id, "pause");
    job.status = "done";
    job.projectId = "clip-2";
    await service.tick();
    expect(service.list()[0]).toMatchObject({ state: "paused", completed: 1 });
    expect(service.command(feed.id, "start").next?.at).toBe(Date.parse("2027-01-06T13:00Z"));
  });
  it("ne lance aucun travail désactivé et ignore les échéances dépassées", async () => {
    const { service, deps } = setup();
    service.save(base, undefined, true);
    deps.enabled = () => false;
    await service.tick();
    vi.setSystemTime(now + 4 * 3600000);
    deps.enabled = () => true;
    await service.tick();
    expect(deps.search).not.toHaveBeenCalled();
    expect(service.list()[0].runs[0].state).toBe("skipped");
  });
  it("réserve une seule fois, retrouve le projet après reprise et respecte la limite", async () => {
    const { service, deps, job, dir } = setup();
    service.save({ ...base, limit: 1 }, undefined, true);
    await Promise.all([service.tick(), service.tick()]);
    expect(deps.create).toHaveBeenCalledTimes(1);
    expect(deps.create).toHaveBeenCalledWith(expect.objectContaining({ imageSource: "find", videos: false, ideaId: "idea" }));
    job.status = "done";
    job.projectId = "clip-1";
    await feedService(dir, deps).tick();
    const [feed] = service.list();
    expect(feed.state).toBe("finished");
    expect(feed.completed).toBe(1);
    expect(feed.runs[0].projectId).toBe("clip-1");
  });
  it("n’engage aucune création après une pause en pleine recherche", async () => {
    const { service, deps } = setup();
    const feed = service.save(base, undefined, true);
    const tick = service.tick();
    service.command(feed.id, "pause");
    await tick;
    expect(deps.create).not.toHaveBeenCalled();
    expect(service.list()[0].state).toBe("paused");
  });
  it("ignore les brouillons, les créneaux sautés et les arrêts définitifs", async () => {
    const { service, deps } = setup();
    const draft = service.save(base);
    await service.tick();
    const active = service.command(draft.id, "start");
    const next = service.command(draft.id, "skip", active.next?.at);
    expect(() => service.command(draft.id, "now", active.next?.at)).toThrow();
    service.command(draft.id, "now", next.next?.at);
    await service.tick();
    expect(deps.search).toHaveBeenCalledTimes(1);
    service.command(draft.id, "stop");
    expect(deps.cancel).toHaveBeenCalledWith("asst-1");
    expect(() => service.command(draft.id, "start")).toThrow();
  });
  it("écarte les sujets périmés et les idées qui demandent un extrait manuel", async () => {
    const { service, deps } = setup();
    deps.search.mockResolvedValue([
      { ...item, sourceVideoHint: "Bande-annonce" },
      { ...item, kind: "fresh" },
      { ...item, why: { text: "", source: { title: "", date: "2026-12-01", url: "" } } },
    ]);
    service.save(base, undefined, true);
    await service.tick();
    expect(deps.create).not.toHaveBeenCalled();
    const run = service.list()[0].runs[0];
    expect(run.state).toBe("error");
    expect(run.note).toContain("3 sujets écartés");
    expect(run.note).toContain("sélection manuelle d’un média requise (1)");
    expect(run.note).toContain("hors actualité (1)");
    expect(run.note).toContain("date hors de la période admise (1)");
  });
});
