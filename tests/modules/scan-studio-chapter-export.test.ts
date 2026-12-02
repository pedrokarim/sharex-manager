import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { strToU8, zipSync, type Zippable } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shared = vi.hoisted(() => ({ uploads: "" }));
vi.mock("@/lib/config", () => ({ getAbsoluteUploadPath: () => shared.uploads }));

import * as library from "@/modules/scan-studio/lib/server/library";
import { importChapterArchive, importUploadedChapterExport } from "@/modules/scan-studio/lib/server/sources/chapter-export";
import { setDataRoot } from "@/modules/scan-studio/lib/store";

// De vraies images, leurs vignettes et des archives : dix secondes ne suffisent pas toujours dans la suite complète.
vi.setConfig({ testTimeout: 30_000 });

let root = "";
const dataDir = () => path.join(root, "data");
const assetsDir = () => path.join(dataDir(), "assets");
const assets = () => (fs.existsSync(assetsDir()) ? fs.readdirSync(assetsDir()) : []);

/** Une petite image dont la largeur dit le rang : c'est elle qu'on retrouve dans le chapitre. */
async function pageImage(rank: number, format: "png" | "jpeg" | "webp" = "png"): Promise<Uint8Array> {
  const picture = sharp({ create: { width: 20 + rank, height: 30, channels: 3, background: { r: 30, g: 90, b: 160 } } });
  return (format === "png" ? picture.png() : format === "jpeg" ? picture.jpeg() : picture.webp()).toBuffer();
}

const MANIFEST = {
  format: "sharex-manager/chapter-export",
  version: 1,
  exportedAt: "2026-12-02T22:40:00.000Z",
  exporter: { name: "SorryIDHMoney", version: "0.1", module: "sharex-exporter" },
  source: { id: "lelscanfr", name: "LelscanFR", url: "https://www.lelscanfr.com/manga/baie-tranquille/12.5" },
  series: "La Baie Tranquille",
  chapterNumber: "12.5",
  chapterTitle: "Le phare",
  language: "en",
  credit: "Équipe X",
  cover: "cover.jpg",
  pages: ["001.webp", "002.jpg", "003.png"],
};

/** L'archive telle que l'extension la produit : sans compression, la fiche en premier. */
async function exportZip(options: { manifest?: Record<string, unknown> | null; files?: Zippable } = {}): Promise<Uint8Array> {
  const files: Zippable = {};
  if (options.manifest !== null) files["sharex-export.json"] = strToU8(JSON.stringify(options.manifest ?? MANIFEST));
  Object.assign(
    files,
    options.files ?? {
      "001.webp": await pageImage(1, "webp"),
      "002.jpg": await pageImage(2, "jpeg"),
      "003.png": await pageImage(3, "png"),
      "cover.jpg": await pageImage(200, "jpeg"),
    }
  );
  return zipSync(files, { level: 0 });
}

/** Rien n'a été créé ni écrit. */
function expectNothingLeft() {
  expect(library.listFolders()).toEqual([]);
  expect(assets()).toEqual([]);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "scan-studio-export-"));
  shared.uploads = path.join(root, "uploads");
  setDataRoot(dataDir());
  vi.stubGlobal("fetch", () => Promise.reject(new Error("fetch réel appelé pendant un test")));
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  setDataRoot(null);
  fs.rmSync(root, { recursive: true, force: true });
});

describe("dépôt d'un export de chapitre", () => {
  it("crée le dossier et le chapitre, range les pages dans l'ordre, pose la couverture et l'origine", async () => {
    const report = await importChapterArchive(await exportZip());

    expect(report).toMatchObject({
      folderName: "La Baie Tranquille",
      chapterNumber: "12.5",
      chapterTitle: "Le phare",
      pageCount: 3,
      created: { folder: true, chapter: true },
      coverSet: true,
      source: "LelscanFR",
    });
    const view = library.getChapter(report.chapterId);
    expect(view.folder).toEqual({ id: report.folderId, name: "La Baie Tranquille" });
    expect(view.pages.map((page) => page.width)).toEqual([21, 22, 23]);
    expect(view.pages.map((page) => page.name)).toEqual(["001.webp", "002.jpg", "003.png"]);
    expect(view.chapter.origin).toEqual({ source: "LelscanFR", url: "https://www.lelscanfr.com/manga/baie-tranquille/12.5", credit: "Équipe X" });
    expect(view.chapter.settings.sourceLanguage).toBe("en");

    const folder = library.getFolder(report.folderId).folder;
    expect(folder.cover?.file).toBeTruthy();
    expect((await sharp(path.join(assetsDir(), folder.cover!.file)).metadata()).width).toBe(220);
    // Trois pages et la couverture, rien d'autre.
    expect(assets()).toHaveLength(4);
  });

  it("retrouve le dossier existant par son nom, sans tenir compte de la casse, et garde sa couverture", async () => {
    const first = await importChapterArchive(await exportZip({ manifest: { ...MANIFEST, chapterNumber: "12" } }));
    library.updateFolder(first.folderId, { name: "la baie tranquille" });
    const coverBefore = library.getFolder(first.folderId).folder.cover?.file;

    const second = await importChapterArchive(await exportZip());
    expect(second.folderId).toBe(first.folderId);
    expect(second.created).toEqual({ folder: false, chapter: true });
    expect(second.coverSet).toBe(false);
    expect(library.listFolders()).toHaveLength(1);
    expect(library.getFolder(first.folderId).folder.cover?.file).toBe(coverBefore);
    expect(library.getFolder(first.folderId).chapters.map((chapter) => chapter.number)).toEqual(["12", "12.5"]);
  });

  it("remplit un chapitre existant resté vide, sans en créer un second", async () => {
    const folder = library.createFolder({ name: "La Baie Tranquille" });
    const empty = library.createChapter(folder.id, { number: "12.5" });

    const report = await importChapterArchive(await exportZip());
    expect(report).toMatchObject({ chapterId: empty.id, folderId: folder.id, created: { folder: false, chapter: false }, pageCount: 3 });
    expect(library.getFolder(folder.id).chapters).toHaveLength(1);
  });

  it("refuse un chapitre déjà présent avec ses pages, sans rien écrire", async () => {
    const zip = await exportZip();
    const first = await importChapterArchive(zip);
    const before = assets().sort();

    await expect(importChapterArchive(zip)).rejects.toThrow(/Le chapitre 12\.5 de «\sLa Baie Tranquille\s» est déjà dans la bibliothèque, avec ses pages\./);
    expect(assets().sort()).toEqual(before);
    expect(library.getFolder(first.folderId).chapters).toHaveLength(1);
  });

  it("s'importe normalement quelle que soit la source : Scan Read, ou un site que l'instance ne connaît pas", async () => {
    for (const [index, source] of [
      { id: "scan-read", name: "Scan Read", url: "https://lecture.example.net/serie/12" },
      { id: "site-inconnu", name: "Site inconnu", url: "https://inconnu.example.org/c/3" },
    ].entries()) {
      const report = await importChapterArchive(await exportZip({ manifest: { ...MANIFEST, source, chapterNumber: String(20 + index) } }));
      expect(library.getChapter(report.chapterId).chapter.origin).toEqual({ source: source.name, url: source.url, credit: "Équipe X" });
    }
  });

  it("prend « Imports <site> » et le chapitre 1 quand la fiche ne nomme ni la série ni le numéro", async () => {
    const { series: _series, chapterNumber: _number, ...rest } = MANIFEST;
    const report = await importChapterArchive(await exportZip({ manifest: rest }));
    expect(report).toMatchObject({ folderName: "Imports LelscanFR", chapterNumber: "1" });
  });

  it("refuse une archive sans fiche", async () => {
    await expect(importChapterArchive(await exportZip({ manifest: null }))).rejects.toThrow(/Fiche «\ssharex-export\.json\s» absente/);
    expectNothingLeft();
  });

  it("refuse un fichier qui n'est pas un ZIP", async () => {
    await expect(importChapterArchive(new Uint8Array(await pageImage(1)))).rejects.toThrow(/pas une archive ZIP lisible/);
    expectNothingLeft();
  });

  it("refuse un format inconnu", async () => {
    await expect(importChapterArchive(await exportZip({ manifest: { ...MANIFEST, format: "autre-chose/export" } }))).rejects.toThrow(
      /Format d’export inconnu «\sautre-chose\/export\s»/
    );
    expectNothingLeft();
  });

  it("refuse une version plus récente que celle que l'instance lit", async () => {
    await expect(importChapterArchive(await exportZip({ manifest: { ...MANIFEST, version: 2 } }))).rejects.toThrow(/version 2.*version 1 au plus/);
    expectNothingLeft();
  });

  it("refuse une page listée dans la fiche mais absente de l'archive", async () => {
    const manifest = { ...MANIFEST, pages: ["001.webp", "002.jpg", "003.png", "004.png"] };
    await expect(importChapterArchive(await exportZip({ manifest }))).rejects.toThrow(/La page «\s004\.png\s» est listée dans la fiche mais absente de l’archive\./);
    expectNothingLeft();
  });

  it("refuse un nom de page avec un chemin", async () => {
    for (const name of ["../001.png", "pages/001.png", "..\\001.png"]) {
      const zip = await exportZip({ manifest: { ...MANIFEST, pages: [name] }, files: { [name.replace(/\\/g, "/")]: await pageImage(1) } });
      await expect(importChapterArchive(zip)).rejects.toThrow(/Nom de page refusé/);
    }
    expectNothingLeft();
  });

  it("refuse une entrée qui n'est pas une image, et ne laisse ni fichier, ni chapitre, ni dossier", async () => {
    const zip = await exportZip({
      files: {
        "001.webp": await pageImage(1, "webp"),
        "002.jpg": strToU8("<html>Accès refusé</html>"),
        "003.png": await pageImage(3),
      },
    });
    await expect(importChapterArchive(zip)).rejects.toThrow(/«\s002\.jpg\s» \(page 2\) n’est pas une image lisible/);
    expectNothingLeft();
  });

  it("refuse plus de pages qu'un import n'en accepte", async () => {
    const pages = Array.from({ length: library.MAX_IMPORT_FILES + 1 }, (_, index) => `${String(index + 1).padStart(3, "0")}.png`);
    await expect(importChapterArchive(await exportZip({ manifest: { ...MANIFEST, pages }, files: {} }))).rejects.toThrow(
      new RegExp(`${library.MAX_IMPORT_FILES + 1} pages\\s: un dépôt en accepte ${library.MAX_IMPORT_FILES} au plus`)
    );
    expectNothingLeft();
  });

  it("ignore une couverture illisible : le chapitre est rangé sans elle", async () => {
    const zip = await exportZip({
      files: {
        "001.webp": await pageImage(1, "webp"),
        "002.jpg": await pageImage(2, "jpeg"),
        "003.png": await pageImage(3),
        "cover.jpg": strToU8("pas une image"),
      },
    });
    const report = await importChapterArchive(zip);
    expect(report).toMatchObject({ pageCount: 3, coverSet: false });
    expect(assets()).toHaveLength(3);
  });
});

describe("archive déposée par la route d'envoi", () => {
  it("range l'archive puis l'efface", async () => {
    const name = "1764710400000-0a1b2c3d4e.zip";
    fs.mkdirSync(assetsDir(), { recursive: true });
    fs.writeFileSync(path.join(assetsDir(), name), await exportZip());

    const report = await importUploadedChapterExport(name);
    expect(report.pageCount).toBe(3);
    expect(assets()).not.toContain(name);
  });

  it("efface aussi l'archive quand le rangement échoue", async () => {
    const name = "1764710400000-0a1b2c3d4f.zip";
    fs.mkdirSync(assetsDir(), { recursive: true });
    fs.writeFileSync(path.join(assetsDir(), name), await exportZip({ manifest: { ...MANIFEST, version: 9 } }));

    await expect(importUploadedChapterExport(name)).rejects.toThrow(/version 9/);
    expectNothingLeft();
  });

  it("refuse un nom qui n'est pas celui d'une archive déposée", async () => {
    for (const name of ["../secret.zip", "1764710400000-0a1b2c3d4e.png", "cover.zip", 42]) {
      await expect(importUploadedChapterExport(name)).rejects.toThrow("Archive déposée invalide.");
    }
    await expect(importUploadedChapterExport("1764710400000-ffffffffff.zip")).rejects.toThrow(/introuvable/);
  });
});
