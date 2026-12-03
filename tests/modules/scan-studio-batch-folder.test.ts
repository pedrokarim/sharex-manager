import { describe, expect, it, vi } from "vitest";

import {
  ESTIMATE_MAX_CHARACTERS,
  ESTIMATE_MAX_ITEMS,
  analyzeRunner,
  chunkTexts,
  estimateFolderTranslation,
  runBatch,
  translateRunner,
  type BatchProgress,
} from "@/modules/scan-studio/lib/folder-batch";
import { MAX_ITEMS, MAX_TOTAL_LENGTH } from "@/modules/scan-studio/lib/server/translation";
import { createJob, type ChapterJob } from "@/modules/scan-studio/lib/chapter-job-state";
import type { JobRecord } from "@/lib/jobs/types";
import { DEFAULT_CHAPTER_SETTINGS, DEFAULT_MASK, type ChapterView, type PageView, type ScanRegion, type TranslationBatch } from "@/modules/scan-studio/lib/types";

function region(id: string, clean: string, status: ScanRegion["translation"]["status"] = "todo"): ScanRegion {
  return {
    id,
    kind: "dialogue",
    outline: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ],
    direction: "horizontal",
    reading: { raw: clean, clean, confidence: 1, engine: "manual", edited: false },
    translation: { text: status === "todo" ? "" : "déjà", status, history: [] },
    mask: { ...DEFAULT_MASK },
    text: { box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 }, style: null, autoFit: true },
  };
}

interface FakeChapter {
  id: string;
  maxLevel?: 0 | 1 | 2 | 3;
  /** Par page : les textes de ses zones ; `null` pour une page « laissée telle quelle ». */
  pages: (string[] | null)[];
}

/** Une petite bibliothèque en mémoire : chapitres, pages, et les appels reçus. */
function library(chapters: FakeChapter[]) {
  const pageViews = new Map<string, PageView>();
  const chapterViews = new Map<string, ChapterView>();
  for (const chapter of chapters) {
    const settings = { ...DEFAULT_CHAPTER_SETTINGS, maxLevel: chapter.maxLevel ?? 2 };
    const pageIds = chapter.pages.map((_, index) => `${chapter.id}-p${index + 1}`);
    chapter.pages.forEach((texts, index) => {
      const id = pageIds[index];
      pageViews.set(id, {
        page: {
          id,
          chapterId: chapter.id,
          name: `${index + 1}.png`,
          source: { file: "x.png", width: 10, height: 10 },
          regions: (texts ?? []).map((text, rank) => region(`${id}-r${rank}`, text)),
          ...(texts === null ? { skipped: true } : {}),
          status: "analyzed",
          revision: 0,
          createdAt: 0,
          updatedAt: 0,
        },
        imageUrl: "",
        chapter: { id: chapter.id, number: "1", settings, pageIds },
        folder: { id: "folder", name: "Série inventée" },
      });
    });
    chapterViews.set(chapter.id, {
      chapter: { id: chapter.id, folderId: "folder", number: "1", settings, pageIds, createdAt: 0, updatedAt: 0 },
      folder: { id: "folder", name: "Série inventée" },
      pages: pageIds.map((id, index) => ({
        id,
        chapterId: chapter.id,
        name: `${index + 1}.png`,
        width: 10,
        height: 10,
        status: "analyzed",
        skipped: chapter.pages[index] === null,
        regionCount: chapter.pages[index]?.length ?? 0,
        zones: { total: 0, translated: 0 },
        hasTranslation: false,
        imageUrl: "",
        thumbUrl: "",
        updatedAt: 0,
      })),
    });
  }
  const calls = { getChapter: [] as string[], getPage: [] as string[], translate: [] as { chapterId: string; texts: string[] }[], saved: [] as string[] };
  return {
    calls,
    getChapter: async (id: string) => {
      calls.getChapter.push(id);
      const view = chapterViews.get(id);
      if (!view) throw new Error("Chapitre introuvable.");
      return view;
    },
    getPage: async (id: string) => {
      calls.getPage.push(id);
      const view = pageViews.get(id);
      if (!view) throw new Error("Page introuvable.");
      return view;
    },
  };
}

const chaptersOf = (ids: string[]) => ids.map((id) => ({ id, label: `Chapitre ${id}` }));

describe("lot sur un dossier : file", () => {
  it("passe les chapitres un par un, dans l'ordre, et rapporte chaque étape", async () => {
    let running = 0;
    let peak = 0;
    const order: string[] = [];
    const events: BatchProgress[] = [];
    const result = await runBatch(
      chaptersOf(["a", "b", "c"]),
      async (chapter, { report }) => {
        running++;
        peak = Math.max(peak, running);
        order.push(chapter.id);
        report("Page 1 sur 2", 0.5);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        return chapter.id === "b" ? { state: "skipped", detail: "Rien à faire" } : { state: "done", detail: "Fait" };
      },
      { onProgress: (progress) => events.push(progress) }
    );

    expect(peak).toBe(1);
    expect(order).toEqual(["a", "b", "c"]);
    expect(result.stopped).toBeUndefined();
    expect(result.remaining).toEqual([]);
    expect(result.chapters.map((chapter) => [chapter.chapterId, chapter.state])).toEqual([
      ["a", "done"],
      ["b", "skipped"],
      ["c", "done"],
    ]);
    expect(events.filter((event) => event.chapterId === "a").map((event) => [event.state, event.detail, event.progress])).toEqual([
      ["running", undefined, undefined],
      ["running", "Page 1 sur 2", 0.5],
      ["done", "Fait", undefined],
    ]);
    expect(events.every((event) => event.total === 3)).toBe(true);
  });

  it("s'arrête à la demande après le chapitre en cours, sans lancer les suivants", async () => {
    const controller = new AbortController();
    const order: string[] = [];
    const result = await runBatch(
      chaptersOf(["a", "b", "c", "d"]),
      async (chapter) => {
        order.push(chapter.id);
        if (chapter.id === "b") controller.abort();
        return { state: "done", detail: "Fait" };
      },
      { signal: controller.signal }
    );
    expect(order).toEqual(["a", "b"]);
    expect(result.stopped).toBe("aborted");
    expect(result.remaining).toEqual(["c", "d"]);
    expect(result.chapters).toHaveLength(2);

    // Arrêt demandé avant le départ : rien ne part.
    const never = vi.fn();
    const stopped = new AbortController();
    stopped.abort();
    expect((await runBatch(chaptersOf(["a"]), never, { signal: stopped.signal })).remaining).toEqual(["a"]);
    expect(never).not.toHaveBeenCalled();
  });

  it("continue après un chapitre en échec, mais s'arrête net quand une action le demande", async () => {
    const order: string[] = [];
    const result = await runBatch(chaptersOf(["a", "b", "c", "d"]), async (chapter) => {
      order.push(chapter.id);
      if (chapter.id === "a") throw new Error("Chapitre illisible.");
      if (chapter.id === "c") return { state: "error", detail: "Plus de moteur", halt: "Plus de moteur" };
      return { state: "done", detail: "Fait" };
    });
    expect(order).toEqual(["a", "b", "c"]);
    expect(result.chapters[0]).toMatchObject({ state: "error", detail: "Chapitre illisible." });
    expect(result).toMatchObject({ stopped: "halted", stopReason: "Plus de moteur", remaining: ["d"] });
  });
});

describe("lot sur un dossier : traduction", () => {
  /**
   * Un faux serveur de tâches : chaque chapitre lancé devient une tâche qui
   * avance d'une étape par lecture, puis finit comme `ending` le dit.
   */
  function translation(chapters: FakeChapter[], ending: (chapterId: string) => { state: JobRecord["state"]; failure?: string } = () => ({ state: "done" })) {
    const books = library(chapters);
    const started: { chapterId: string; pageIds: string[] }[] = [];
    const stopped: string[] = [];
    const jobs = new Map<string, JobRecord<ChapterJob>>();
    const reads = new Map<string, number>();
    const runner = translateRunner({
      getChapter: books.getChapter,
      startTranslation: async (chapterId, pageIds) => {
        started.push({ chapterId, pageIds });
        const job: JobRecord<ChapterJob> = {
          id: `job-${chapterId}`,
          module: "scan-studio",
          kind: "chapter-translation",
          title: chapterId,
          state: "running",
          startedAt: 0,
          updatedAt: 0,
          progress: { done: 0, total: 2, label: "Lot 1 sur 2" },
          data: createJob(chapterId, "translate", pageIds),
        };
        jobs.set(chapterId, job);
        return job;
      },
      getTranslation: async (chapterId) => {
        const job = jobs.get(chapterId)!;
        const count = (reads.get(chapterId) ?? 0) + 1;
        reads.set(chapterId, count);
        if (count < 2 && !job.stopping) return { ...job, progress: { done: 1, total: 2, label: "Lot 2 sur 2" } };
        const end = job.stopping ? { state: "cancelled" as const } : ending(chapterId);
        const pages = Object.fromEntries(job.data!.order.map((id) => [id, { state: end.state === "done" ? ("done" as const) : ("queued" as const) }]));
        const finished = { ...job, state: end.state, data: { ...job.data!, running: false, pages, ...(end.failure ? { failure: end.failure } : {}) } };
        jobs.set(chapterId, finished);
        return finished;
      },
      stopTranslation: async (jobId) => {
        stopped.push(jobId);
        for (const job of jobs.values()) if (job.id === jobId) job.stopping = true;
      },
      wait: async () => undefined,
    });
    return { books, runner, started, stopped };
  }

  it("suit la tâche du serveur de chaque chapitre jusqu'à sa fin, sans les pages laissées telles quelles", async () => {
    const { runner, started } = translation([
      { id: "a", pages: [["Hello", "World"], null, ["Again"]] },
      { id: "b", pages: [["Third"], []] },
    ]);
    const result = await runBatch(chaptersOf(["a", "b"]), runner);

    expect(started).toEqual([
      { chapterId: "a", pageIds: ["a-p1", "a-p3"] },
      { chapterId: "b", pageIds: ["b-p1", "b-p2"] },
    ]);
    expect(result.stopped).toBeUndefined();
    expect(result.chapters.map((chapter) => [chapter.state, chapter.detail])).toEqual([
      ["done", "2 pages traduites"],
      ["done", "2 pages traduites"],
    ]);
  });

  it("s'arrête au lieu d'insister quand l'IA connectée ne répond plus", async () => {
    const { runner, started } = translation(
      [
        { id: "a", pages: [["Un"]] },
        { id: "b", pages: [["Deux"]] },
        { id: "c", pages: [["Trois"]] },
      ],
      () => ({ state: "failed", failure: "Codex CLI : quota atteint." }),
    );
    const result = await runBatch(chaptersOf(["a", "b", "c"]), runner);
    expect(started.map((entry) => entry.chapterId)).toEqual(["a"]);
    expect(result).toMatchObject({ stopped: "halted", stopReason: "Codex CLI : quota atteint.", remaining: ["b", "c"] });
  });

  it("ne traduit pas un chapitre dont le niveau l'interdit, et le dit", async () => {
    const { runner, started } = translation([
      { id: "manual", maxLevel: 1, pages: [["Un"]] },
      { id: "empty", pages: [null] },
      { id: "open", pages: [["Deux"]] },
    ]);
    const result = await runBatch(chaptersOf(["manual", "empty", "open"]), runner);
    expect(started.map((entry) => entry.chapterId)).toEqual(["open"]);
    expect(result.chapters.map((chapter) => chapter.state)).toEqual(["skipped", "skipped", "done"]);
    expect(result.chapters[0].detail).toMatch(/niveau/);
  });

  it("transmet l'arrêt demandé à la tâche du serveur", async () => {
    const late = new AbortController();
    const { runner, stopped } = translation([{ id: "c", pages: [["Trois"]] }]);
    const result = await runBatch(chaptersOf(["c"]), (chapter, context) => {
      late.abort();
      return runner(chapter, { ...context, signal: late.signal });
    });
    expect(stopped).toEqual(["job-c"]);
    expect(result.chapters).toHaveLength(1);
  });
});

describe("lot sur un dossier : analyse", () => {
  it("analyse les pages de travail de chaque chapitre, et passe ceux qui ne s'y prêtent pas", async () => {
    const books = library([
      { id: "a", pages: [["x"], null, ["y"]] },
      { id: "blocked", maxLevel: 0, pages: [["z"]] },
      { id: "covers", pages: [null] },
    ]);
    const analyzed: string[][] = [];
    const runner = analyzeRunner(
      {
        getChapter: books.getChapter,
        blocker: (settings) => (settings.maxLevel < 1 ? "Analyse coupée pour ce chapitre." : null),
        analyze: async (pageIds, options) => {
          analyzed.push(pageIds);
          for (const pageId of pageIds) options?.onProgress?.({ pageId, step: "done", progress: 1 });
          return { analyzed: pageIds.length, regions: 5, failed: [], untranslatable: [] };
        },
      },
      { replace: true }
    );
    const events: BatchProgress[] = [];
    const result = await runBatch(chaptersOf(["a", "blocked", "covers"]), runner, { onProgress: (progress) => events.push(progress) });

    expect(analyzed).toEqual([["a-p1", "a-p3"]]);
    expect(result.chapters.map((chapter) => [chapter.state, chapter.detail])).toEqual([
      ["done", "2 pages analysées, 5 zones ajoutées"],
      ["skipped", "Analyse coupée pour ce chapitre."],
      ["skipped", "Aucune page à analyser"],
    ]);
    expect(events.some((event) => event.chapterId === "a" && event.progress === 1)).toBe(true);
  });
});

describe("lot sur un dossier : estimation", () => {
  it("additionne ce que chaque chapitre enverrait, sans appeler de moteur", async () => {
    const books = library([
      { id: "a", pages: [["Hello", "World"], null, ["Again"]] },
      { id: "manual", maxLevel: 1, pages: [["Jamais"]] },
      { id: "b", pages: [["Third"], []] },
      { id: "empty", pages: [[]] },
    ]);
    const estimated: { chapterId: string; texts: string[] }[] = [];
    const estimate = await estimateFolderTranslation(["a", "manual", "b", "empty"], {
      getChapter: books.getChapter,
      getPage: books.getPage,
      estimateTranslation: async (chapterId, texts) => {
        estimated.push({ chapterId, texts });
        const characters = texts.join("").length;
        return { characters, known: 1, toSend: characters - 1, engine: chapterId === "b" ? "libretranslate" : "deepl" };
      },
    });

    expect(estimated).toEqual([
      { chapterId: "a", texts: ["Hello", "World", "Again"] },
      { chapterId: "b", texts: ["Third"] },
    ]);
    expect(estimate).toEqual({ chapters: 2, blockedChapters: 1, pages: 3, regions: 4, characters: 20, known: 2, toSend: 18, engine: "deepl", unreadable: 0 });
    // Les pages laissées telles quelles et le chapitre interdit ne sont même pas lus.
    expect(books.calls.getPage).toEqual(["a-p1", "a-p3", "b-p1", "b-p2", "empty-p1"]);
  });

  it("découpe un gros chapitre en paquets que le serveur accepte", async () => {
    expect(ESTIMATE_MAX_ITEMS).toBe(MAX_ITEMS);
    expect(ESTIMATE_MAX_CHARACTERS).toBe(MAX_TOTAL_LENGTH);

    expect(chunkTexts([])).toEqual([]);
    expect(chunkTexts(["a", "b", "c", "d", "e"], 2).map((chunk) => chunk.length)).toEqual([2, 2, 1]);
    expect(chunkTexts(["aaaa", "bbbb", "cc", "dddddddd"], 10, 8)).toEqual([["aaaa", "bbbb"], ["cc"], ["dddddddd"]]);

    const texts = Array.from({ length: 950 }, (_, index) => `Phrase ${index}`);
    const books = library([{ id: "big", pages: [texts] }]);
    const sizes: number[] = [];
    const estimate = await estimateFolderTranslation(["big"], {
      getChapter: books.getChapter,
      getPage: books.getPage,
      estimateTranslation: async (_, chunk) => {
        sizes.push(chunk.length);
        return { characters: chunk.length, known: 0, toSend: chunk.length };
      },
    });
    expect(sizes).toEqual([400, 400, 150]);
    expect(estimate).toMatchObject({ regions: 950, characters: 950, toSend: 950, pages: 1 });
    expect(estimate.engine).toBeUndefined();
  });

  it("compte les pages illisibles sans faire échouer l'estimation", async () => {
    const books = library([{ id: "a", pages: [["Un"], ["Deux"]] }]);
    const estimate = await estimateFolderTranslation(["a"], {
      getChapter: books.getChapter,
      getPage: async (id) => {
        if (id === "a-p2") throw new Error("Page introuvable.");
        return books.getPage(id);
      },
      estimateTranslation: async (_, texts) => ({ characters: texts.join("").length, known: 0, toSend: texts.join("").length }),
    });
    expect(estimate).toMatchObject({ pages: 1, regions: 1, unreadable: 1 });
  });
});
