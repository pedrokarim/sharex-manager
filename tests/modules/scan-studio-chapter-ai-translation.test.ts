import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Le point d'entrée du module charge aussi la galerie : rien n'en est utilisé ici.
vi.mock("@/lib/config", () => ({ getAbsoluteUploadPath: () => path.join(os.tmpdir(), "scan-studio-no-uploads") }));
vi.mock("@/lib/secure-files", () => ({ setFileSecure: async () => undefined }));
vi.mock("@/lib/gallery-events", () => ({ announceNewUpload: async () => undefined }));

import { getJob, listJobs, setJobsRoot, settledJobs, startJob, stopJob } from "@/lib/jobs/server";
import { setAiPalette } from "@/modules/scan-studio/lib/server/ai";
import { batchBudget, calibrate, codexContextWindow, DEFAULT_CALIBRATION, estimateTokens, type CallSample } from "@/modules/scan-studio/lib/server/ai/budget";
import { checkTranslation, localId, parseBatchAnswer, planBatches, polishTranslation, shiftedAnswers, type ChapterZone } from "@/modules/scan-studio/lib/server/ai/chapter-batches";
import { planChapterTranslation, startChapterTranslation, translateZones } from "@/modules/scan-studio/lib/server/ai/chapter-translation";
import type { AiPalette, AiPaletteModel, TextRequestOptions } from "@/modules/scan-studio/lib/server/ai/providers";
import { newChapterId, newFolderId, newPageId, readPage, setDataRoot, writeChapter, writeFolder, writePage } from "@/modules/scan-studio/lib/store";
import { DEFAULT_CHAPTER_SETTINGS, DEFAULT_MASK, type AutomationLevel, type ScanRegion } from "@/modules/scan-studio/lib/types";
import type { ChapterJob } from "@/modules/scan-studio/lib/chapter-job-state";

// Aucun appel réel : la palette est un faux fournisseur qui lit les zones de
// la consigne et répond comme on le lui dit. Le texte des pages est inventé.

const WRITER: AiPaletteModel = { provider: "fake", providerLabel: "Faux fournisseur", model: "text-1", label: "Texte 1", available: true };

let root = "";
let prompts: { prompt: string; options?: TextRequestOptions }[] = [];
/** Traduction rendue pour un texte d'origine ; `undefined` : la zone manque dans la réponse. */
let translate: (text: string, attempt: number) => string | undefined;
let available = true;

const zonesOf = (prompt: string) => JSON.parse(/<zones>(.*)<\/zones>/.exec(prompt)![1].replace(/\\u003c/g, "<").replace(/\\u003e/g, ">")) as { id: string; text: string }[];

const palette: AiPalette = {
  models: async () => ({ reading: [], translation: [available ? WRITER : { ...WRITER, available: false, reason: "Codex CLI est introuvable sur ce serveur." }], page: [] }),
  readImage: async () => "",
  completeText: async (_ref, prompt, _signal, options) => {
    prompts.push({ prompt, options });
    const attempt = prompts.length;
    options?.onUsage?.({ input: 15_000 + prompt.length / 3, output: 400 });
    const translations = zonesOf(prompt).flatMap((zone) => {
      const text = translate(zone.text, attempt);
      return text === undefined ? [] : [{ id: zone.id, text }];
    });
    return JSON.stringify({ translations });
  },
  editImage: async () => {
    throw new Error("non utilisé");
  },
};

function region(id: string, clean: string, status: ScanRegion["translation"]["status"] = "todo"): ScanRegion {
  return {
    id,
    kind: "dialogue",
    outline: [
      { x: 20, y: 20 },
      { x: 90, y: 20 },
      { x: 90, y: 60 },
      { x: 20, y: 60 },
    ],
    direction: "horizontal",
    reading: { raw: clean, clean, confidence: 0.9, engine: "tesseract", edited: false },
    translation: { text: status === "todo" ? "" : "Déjà là", status, history: [] },
    mask: { ...DEFAULT_MASK },
    text: { box: { x: 20, y: 20, width: 70, height: 40, rotation: 0 }, style: null, autoFit: true },
  };
}

/** Un dossier, un chapitre japonais, et ses pages (une liste de textes par page). */
function library(pages: (string[] | null)[], maxLevel: AutomationLevel = 2) {
  const folderId = newFolderId();
  const chapterId = newChapterId();
  const pageIds = pages.map(() => newPageId());
  const settings = { ...DEFAULT_CHAPTER_SETTINGS, maxLevel, sourceLanguage: "ja" as const, targetLanguage: "fr" };
  writeFolder({ id: folderId, name: "Série inventée", defaults: settings, glossary: [{ source: "モス", target: "Mousse" }], chapterIds: [chapterId], createdAt: 1, updatedAt: 1 });
  writeChapter({ id: chapterId, folderId, number: "1", settings, pageIds, createdAt: 1, updatedAt: 1 });
  pages.forEach((texts, index) => {
    writePage({
      id: pageIds[index],
      chapterId,
      name: `${index + 1}.png`,
      source: { file: "1760000000000-00000000aa.png", width: 200, height: 300 },
      regions: (texts ?? []).map((text, rank) => region(`${pageIds[index].slice(0, 8)}r${String(rank).padStart(3, "0")}`, text)),
      ...(texts === null ? { skipped: true } : {}),
      status: "analyzed",
      revision: 2,
      createdAt: 1,
      updatedAt: 1,
    });
  });
  return { chapterId, pageIds };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-studio-chapter-ai-"));
  setDataRoot(path.join(root, "data"));
  setJobsRoot(path.join(root, "jobs"));
  prompts = [];
  available = true;
  translate = (text) => `FR ${text.length} signes.`;
  setAiPalette(palette);
});

afterEach(async () => {
  await settledJobs().catch(() => undefined);
  setAiPalette(null);
  setDataRoot(null);
  setJobsRoot(null);
  fs.rmSync(root, { recursive: true, force: true });
});

// ─── Socle des tâches ────────────────────────────────────────────

describe("tâches longues : le registre commun", () => {
  it("rend la tâche tout de suite, la suit, et ne la lance pas deux fois sur la même cible", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = startJob({ module: "m", kind: "k", title: "Travail", target: "t1", data: { steps: 0 } }, async (context) => {
      context.update({ progress: { done: 1, total: 2, label: "Étape 1" }, data: (data) => ({ steps: data.steps + 1 }) });
      await gate;
      return { summary: "Fini." };
    });
    expect(first.started).toBe(true);
    expect(first.job.state).toBe("running");
    const again = startJob({ module: "m", kind: "k", title: "Travail", target: "t1", data: { steps: 0 } }, async () => ({}));
    expect(again).toMatchObject({ started: false, job: { id: first.job.id } });

    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(getJob(first.job.id)).toMatchObject({ progress: { done: 1, total: 2 }, data: { steps: 1 } });
    release();
    await settledJobs();
    expect(getJob(first.job.id)).toMatchObject({ state: "done", summary: "Fini." });
  });

  it("l'arrêt prévient le travail ; une erreur finit la tâche avec sa raison", async () => {
    const stopped = startJob({ module: "m", kind: "k", title: "Long", target: "t2", data: null }, (context) =>
      new Promise((resolve, reject) => context.signal.addEventListener("abort", () => reject(new DOMException("Annulé", "AbortError")))),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    stopJob(stopped.job.id);
    const failing = startJob({ module: "m", kind: "k", title: "Panne", target: "t3", data: null }, async () => {
      throw new Error("Disque plein.");
    });
    await settledJobs();
    expect(getJob(stopped.job.id)?.state).toBe("cancelled");
    expect(getJob(failing.job.id)).toMatchObject({ state: "failed", error: "Disque plein." });
  });

  it("une tâche restée en cours au redémarrage du serveur passe « interrompue »", () => {
    const directory = path.join(root, "restart");
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(
      path.join(directory, "jobs.json"),
      JSON.stringify({ jobs: [{ id: "job-aaaa-0000000000", module: "m", kind: "k", title: "Ancien", state: "running", startedAt: 1, updatedAt: Date.now() }] }),
    );
    setJobsRoot(directory);
    expect(listJobs()[0]).toMatchObject({ state: "interrupted", error: expect.stringMatching(/redémarrage/) });
  });
});

// ─── Taille des envois ───────────────────────────────────────────

describe("traduction par l'IA : taille des envois", () => {
  it("estime un signe japonais comme un jeton, quatre lettres latines comme un", () => {
    expect(estimateTokens("こんにちは")).toBe(6);
    expect(estimateTokens("abcdefgh")).toBe(2);
  });

  it("lit la fenêtre de contexte dans le cache de Codex, le plus petit des modèles proposés", () => {
    const home = path.join(root, "codex");
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(
      path.join(home, "models_cache.json"),
      JSON.stringify({
        models: [
          { visibility: "list", context_window: 272_000, effective_context_window_percent: 95 },
          { visibility: "list", context_window: 200_000, effective_context_window_percent: 90 },
          { visibility: "hide", context_window: 8_000 },
        ],
      }),
    );
    expect(codexContextWindow(home)).toBe(180_000);
    expect(codexContextWindow(path.join(root, "absent"))).toBeNull();
  });

  it("tire des mesures le surcoût fixe, le rapport d'entrée, la sortie et la vitesse", () => {
    const samples: CallSample[] = [1_000, 2_000, 4_000, 8_000].map((estimate, index) => ({
      estimatedInput: estimate,
      estimatedSource: estimate / 2,
      input: 10_000 + estimate * 1.5,
      output: estimate,
      durationMs: 5_000 + estimate * 20,
      at: index,
    }));
    const calibration = calibrate(samples, DEFAULT_CALIBRATION.codex);
    expect(calibration.overhead).toBe(10_000);
    expect(calibration.inputRatio).toBeCloseTo(1.5);
    expect(calibration.outputRatio).toBeCloseTo(2.5);
    expect(calibration.fixedMs).toBe(5_000);
    expect(calibration.msPerOutputToken).toBeCloseTo(20);
    // Sans mesure, les valeurs prudentes.
    expect(calibrate([], DEFAULT_CALIBRATION.codex)).toMatchObject({ ...DEFAULT_CALIBRATION.codex, samples: 0 });
  });

  it("borne un lot par la sortie attendue, la durée et la fenêtre", () => {
    const budget = batchBudget({ contextTokens: 258_400, maxOutputTokens: 32_000, measured: true }, { ...DEFAULT_CALIBRATION.codex, samples: 0 });
    // Sortie visée 8 000, durée : (180 s − 15 s) / 25 ms = 6 600 jetons ; quatre jetons de réponse par jeton à traduire.
    expect(budget.maxSourceEstimate).toBe(1650);
    expect(budget.maxInputEstimate).toBe(Math.floor((258_400 * 0.5 - 12_000) / 1.2));
  });
});

// ─── Découpage et contrôles ──────────────────────────────────────

const zone = (pageId: string, page: number, text: string, index = 0): ChapterZone => ({ regionId: `${pageId}-${index}`, pageId, page, kind: "dialogue", text });

describe("traduction par l'IA : lots et contrôles", () => {
  it("garde les pages entières, n'en coupe une que si elle dépasse seule, et joint les lignes voisines", () => {
    const zones = [
      zone("p1", 1, "あ".repeat(40), 0),
      zone("p1", 1, "い".repeat(40), 1),
      zone("p2", 2, "う".repeat(40), 0),
      ...Array.from({ length: 5 }, (_, index) => zone("p3", 3, "え".repeat(40), index)),
    ];
    const batches = planBatches(zones, { maxInputEstimate: 100_000, maxSourceEstimate: 140, maxZones: 50, timeoutMs: 1 });
    expect(batches.map((batch) => batch.zones.map((entry) => entry.regionId))).toEqual([["p1-0", "p1-1", "p2-0"], ["p3-0", "p3-1", "p3-2"], ["p3-3", "p3-4"]]);
    expect(batches[1].before.map((entry) => entry.regionId)).toEqual(["p1-0", "p1-1", "p2-0"]);
    expect(batches[0].after.map((entry) => entry.regionId)).toEqual(["p3-0", "p3-1", "p3-2", "p3-3", "p3-4"]);
  });

  it("refuse une réponse vide, non traduite, recopiée ou qui contient la consigne", () => {
    const context = { source: "ja" as const, target: "fr", glossary: [] };
    expect(checkTranslation({ text: "行くぞ！" }, "", context)?.severity).toBe("hard");
    expect(checkTranslation({ text: "行くぞ！" }, "On y va 行く", context)?.severity).toBe("hard");
    expect(checkTranslation({ text: "Let's go!" }, "Let's go!", { ...context, source: "en" })?.severity).toBe("hard");
    expect(checkTranslation({ text: "行くぞ！" }, '{"id":"z1","text":"On y va"}', context)?.severity).toBe("hard");
    expect(checkTranslation({ text: "行くぞ！" }, "On y va !", context)).toBeNull();
  });

  it("signale sans refuser un nombre perdu ou un terme imposé ignoré", () => {
    const glossary = [{ source: "モス", target: "Mousse" }];
    expect(checkTranslation({ text: "３人だ" }, "Ils sont trois", { source: "ja", target: "fr", glossary: [] })).toMatchObject({ severity: "soft", reason: expect.stringContaining("3") });
    expect(checkTranslation({ text: "モスだ" }, "C’est Moss", { source: "ja", target: "fr", glossary })).toMatchObject({ severity: "soft" });
    expect(checkTranslation({ text: "モスだ" }, "C’est Mousse", { source: "ja", target: "fr", glossary })).toBeNull();
  });

  it("repère des réponses décalées : le même texte pour des lignes différentes", () => {
    const zones = [zone("p", 1, "一", 0), zone("p", 1, "二", 1), zone("p", 1, "三", 2)];
    const answers = new Map([
      [localId(0), "Bonjour à toi"],
      [localId(1), "Bonjour à toi"],
      [localId(2), "Au revoir"],
    ]);
    expect([...shiftedAnswers(zones, answers)]).toEqual(["z1", "z2"]);
  });

  it("lit la réponse par identifiant court, même entourée de texte, et lève sur du charabia", () => {
    expect([...parseBatchAnswer('Voici :\n{"translations":[{"id":"z2","text":"B"},{"id":"z1","text":"A"},{"id":"z9","text":"?"}]}', 2)]).toEqual([
      ["z2", "B"],
      ["z1", "A"],
    ]);
    expect(() => parseBatchAnswer("pas de JSON", 1)).toThrow(/format attendu/);
    // Une espace insécable mal échappée par le modèle redevient une espace.
    expect(parseBatchAnswer(JSON.stringify({ translations: [{ id: "z1", text: "stupide\u0003a0!" }, { id: "z2", text: String.raw`Quoi\u00a0?` }] }), 2)).toEqual(
      new Map([
        ["z1", "stupide !"],
        ["z2", "Quoi ?"],
      ]),
    );
  });

  it("met la typographie française : espace insécable, points de suspension", () => {
    expect(polishTranslation("Quoi ?... Non !", "fr")).toBe("Quoi ?… Non !");
    expect(polishTranslation("What?...", "en")).toBe("What?…");
  });
});

// ─── Une traduction de chapitre complète ─────────────────────────

describe("traduction d'un chapitre par l'IA connectée, sur le serveur", () => {
  it("regroupe les zones, impose le format, redemande les zones refusées et enregistre chaque page", async () => {
    const { chapterId, pageIds } = library([["行くぞ！", "待って"], null, ["モスだ"], []]);
    // Au premier appel, une zone revient encore en japonais : elle est redemandée seule.
    translate = (text, attempt) => (attempt === 1 && text === "待って" ? "待って" : text === "モスだ" ? "C’est Mousse" : `Traduit (${text.length})`);

    const plan = await planChapterTranslation({ chapterId, pageIds });
    expect(plan).toMatchObject({ pages: 2, zones: 3, fromFolder: 0, batches: 1, model: "Texte 1" });

    const job = startChapterTranslation({ chapterId, pageIds });
    expect(job).toMatchObject({ state: "running", module: "scan-studio", kind: "chapter-translation", target: chapterId });
    await settledJobs();

    // Un lot, puis une reprise de la seule zone refusée, avec la raison du refus.
    expect(prompts).toHaveLength(2);
    expect(prompts[0].options?.schema).toBeDefined();
    expect(zonesOf(prompts[0].prompt).map((entry) => entry.text)).toEqual(["行くぞ！", "待って", "モスだ"]);
    const repair = zonesOf(prompts[1].prompt) as { text: string; rejected?: string; why?: string }[];
    expect(repair).toEqual([expect.objectContaining({ text: "待って", rejected: "待って", why: expect.stringContaining("Japanese characters") })]);

    const first = readPage(pageIds[0])!;
    expect(first.regions.map((entry) => [entry.translation.text, entry.translation.status, entry.translation.engine])).toEqual([
      ["Traduit (4)", "proposed", "Texte 1"],
      ["Traduit (3)", "proposed", "Texte 1"],
    ]);
    expect(first.status).toBe("translated");
    expect(first.revision).toBe(3);
    expect(readPage(pageIds[2])!.regions[0].translation.text).toBe("C’est Mousse");

    const done = getJob(job.id)!;
    const data = done.data as ChapterJob;
    expect(done.state).toBe("done");
    // Le dossier voyage avec la tâche : la bibliothèque montre sur sa carte qu'une traduction tourne.
    expect(data.folderId).toMatch(/^[a-z0-9]{12}$/);
    expect(data.pages[pageIds[0]]).toMatchObject({ state: "done", detail: "2 zones traduites" });
    expect(data.pages[pageIds[1]]).toMatchObject({ state: "skipped" });
    expect(data.pages[pageIds[3]]).toMatchObject({ state: "skipped", detail: "Rien à traduire" });
    expect(data.summary).toMatch(/^Traduction terminée\s: 2 pages traduites, 3 zones\.$/);
    // La mesure de l'appel est gardée pour régler les lots suivants.
    expect(fs.existsSync(path.join(root, "data", "ai", "calibration.json"))).toBe(true);
  });

  it("dit pourquoi rien ne part quand l'IA connectée n'est pas disponible", async () => {
    available = false;
    const { chapterId, pageIds } = library([["行くぞ！"]]);
    const job = startChapterTranslation({ chapterId, pageIds });
    await settledJobs();
    const done = getJob(job.id)!;
    expect(prompts).toHaveLength(0);
    expect(done.state).toBe("failed");
    expect(done.error).toMatch(/L’IA connectée n’est pas disponible.*Codex CLI est introuvable/);
    expect(readPage(pageIds[0])!.regions[0].translation.status).toBe("todo");
  });

  it("refuse un chapitre dont le niveau interdit la traduction, sans lancer de tâche", () => {
    const { chapterId, pageIds } = library([["行くぞ！"]], 1);
    expect(() => startChapterTranslation({ chapterId, pageIds })).toThrow(/niveau/);
    expect(listJobs()).toHaveLength(0);
  });

  it("garde la dernière réponse quand seule une faute légère subsiste après les reprises", async () => {
    const { chapterId, pageIds } = library([["３人だ"]]);
    translate = () => "Ils sont trois";
    startChapterTranslation({ chapterId, pageIds });
    await settledJobs();
    // Premier essai et deux reprises, puis la réponse est gardée.
    expect(prompts).toHaveLength(3);
    expect(readPage(pageIds[0])!.regions[0].translation.text).toBe("Ils sont trois");
  });
});

describe("traduction d'une page de l'atelier par l'IA connectée", () => {
  it("traduit les textes tels qu'ils sont dans l'éditeur, sans rien enregistrer", async () => {
    const { chapterId, pageIds } = library([["行くぞ！"]]);
    translate = (text) => (text === "待て" ? "Attends" : "?");
    const batch = await translateZones({ chapterId, pageId: pageIds[0], items: [{ id: "zone-a", text: "待て" }] });
    expect(batch).toMatchObject({ model: "Texte 1", failed: [], results: [{ id: "zone-a", text: "Attends", label: "Texte 1" }] });
    expect(readPage(pageIds[0])!.regions[0].translation.status).toBe("todo");
  });

  it("dit pourquoi l'IA n'est pas là au lieu de passer par un autre moteur", async () => {
    available = false;
    const { chapterId, pageIds } = library([["行くぞ！"]]);
    await expect(translateZones({ chapterId, pageId: pageIds[0], items: [{ id: "zone-a", text: "待て" }] })).rejects.toThrow(/Codex CLI est introuvable/);
    expect(prompts).toHaveLength(0);
  });
});
