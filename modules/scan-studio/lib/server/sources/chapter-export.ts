/**
 * Dépôt d'un export de chapitre : le ZIP que l'extension SorryIDHMoney
 * prépare dans le navigateur, quand un site refuse l'adresse du serveur.
 *
 *   sharex-export.json   la fiche (format, version, série, chapitre, pages…)
 *   001.webp, 002.jpg…   les pages, dans l'ordre de lecture
 *   cover.jpg            la couverture de la série, facultative
 *
 * Le rangement est celui de l'import par lien (`placement.ts`, `storePage`,
 * `importPages`, `recordChapterOrigin`, `storeCover`). Aucun adaptateur n'est
 * consulté : l'origine du chapitre est lue telle quelle dans la fiche, et
 * `source.id` n'est qu'une information (Scan Read, par exemple, peut ne plus
 * figurer parmi les sources de l'instance).
 *
 * Tout ce qui peut être contrôlé l'est avant d'écrire quoi que ce soit ; un
 * échec ensuite efface les fichiers écrits, le chapitre et le dossier créés.
 */

import fs from "fs";
import path from "path";
import { strFromU8, unzipSync, type UnzipFileInfo } from "fflate";
import type { ChapterExportReport, UploadedFile } from "../../types";
import { assetPath, dataRoot, ensureDirs, referencedAssets, removeAsset } from "../../store";
import { MAX_IMPORT_FILES, importPages, recordChapterOrigin, requireChapter, requireFolder, setFolderCover } from "../library";
import { storeCover, storePage } from "./jobs";
import { placeChapter } from "./placement";

export const CHAPTER_EXPORT_FORMAT = "sharex-manager/chapter-export";
/** La plus haute version de la fiche que cette instance sait lire. */
export const CHAPTER_EXPORT_VERSION = 1;
export const MANIFEST_NAME = "sharex-export.json";

const MIB = 1024 * 1024;
/** Même plafond que `uploads.maxMbByKind.archive` dans `module.json`. */
export const MAX_ARCHIVE_BYTES = 300 * MIB;
/** Une page décompressée ; le même plafond que l'envoi direct d'une image. */
const MAX_ENTRY_BYTES = 40 * MIB;
const MAX_MANIFEST_BYTES = 64 * 1024;

// ─── Lecture de l'archive ────────────────────────────────────────

/** Les entrées de l'archive, sans rien décompresser. */
function readIndex(data: Uint8Array): Map<string, UnzipFileInfo> {
  const entries = new Map<string, UnzipFileInfo>();
  let repeated: string | undefined;
  try {
    unzipSync(data, {
      filter: (file) => {
        if (entries.has(file.name)) repeated ??= file.name;
        entries.set(file.name, file);
        return false;
      },
    });
  } catch {
    throw new Error("Ce fichier n’est pas une archive ZIP lisible.");
  }
  if (repeated) throw new Error(`L’archive contient deux fois « ${repeated} ».`);
  return entries;
}

/** Décompresse une seule entrée, après avoir borné sa taille. */
function readEntry(data: Uint8Array, entry: UnzipFileInfo, limit: number): Uint8Array {
  if (entry.size > limit || entry.originalSize > limit) {
    throw new Error(`« ${entry.name} » dépasse la taille admise une fois décompressé.`);
  }
  if (entry.compression !== 0 && entry.compression !== 8) {
    throw new Error(`« ${entry.name} » est compressé d’une façon que ShareX Manager ne lit pas.`);
  }
  let content: Uint8Array | undefined;
  try {
    content = unzipSync(data, { filter: (file) => file.name === entry.name })[entry.name];
  } catch {
    content = undefined;
  }
  if (!content) throw new Error(`« ${entry.name} » est illisible dans l’archive : elle est sans doute abîmée.`);
  return content;
}

const toBuffer = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// ─── La fiche ────────────────────────────────────────────────────

interface ChapterExportManifest {
  series?: string;
  chapterNumber?: string;
  chapterTitle?: string;
  language?: string;
  credit?: string;
  cover?: string;
  pages: string[];
  source: { id?: string; name?: string; url?: string };
}

/** Un nom de fichier à la racine de l'archive : ni dossier, ni remontée, ni caractère de contrôle. */
function isPlainName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && !/[\\/\u0000-\u001f]/.test(name) && !name.includes("..");
}

/** Une chaîne de la fiche, ou rien : une valeur d'un autre type est ignorée. */
function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function readManifest(data: Uint8Array, entries: Map<string, UnzipFileInfo>): ChapterExportManifest {
  const entry = entries.get(MANIFEST_NAME);
  if (!entry) {
    throw new Error(`Fiche « ${MANIFEST_NAME} » absente : ce ZIP n’est pas un export de chapitre de l’extension.`);
  }
  if (entry.originalSize > MAX_MANIFEST_BYTES || entry.size > MAX_MANIFEST_BYTES) {
    throw new Error(`La fiche « ${MANIFEST_NAME} » est trop lourde : 64 Kio au plus.`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(readEntry(data, entry, MAX_MANIFEST_BYTES)));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`La fiche « ${MANIFEST_NAME} » n’est pas du JSON lisible.`);
    throw error;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`La fiche « ${MANIFEST_NAME} » n’est pas un objet JSON.`);
  }
  const fields = raw as Record<string, unknown>;

  if (fields.format !== CHAPTER_EXPORT_FORMAT) {
    const named = typeof fields.format === "string" ? ` « ${fields.format.slice(0, 80)} »` : "";
    throw new Error(`Format d’export inconnu${named} : ShareX Manager lit les fiches « ${CHAPTER_EXPORT_FORMAT} ».`);
  }
  const version = fields.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new Error("La fiche n’indique pas de version lisible.");
  }
  if (version > CHAPTER_EXPORT_VERSION) {
    throw new Error(
      `Cet export est en version ${version}, cette instance de ShareX Manager lit la version ${CHAPTER_EXPORT_VERSION} au plus : mettez ShareX Manager à jour pour le déposer.`
    );
  }

  const pages = fields.pages;
  if (!Array.isArray(pages) || pages.length === 0) throw new Error("La fiche ne liste aucune page.");
  if (pages.length > MAX_IMPORT_FILES) {
    throw new Error(`Cet export compte ${pages.length} pages : un dépôt en accepte ${MAX_IMPORT_FILES} au plus.`);
  }
  const seen = new Set<string>();
  for (const page of pages) {
    if (typeof page !== "string") throw new Error("La fiche liste une page sans nom de fichier.");
    if (!isPlainName(page)) {
      throw new Error(`Nom de page refusé : « ${page.slice(0, 120)} ». Les pages se trouvent à la racine de l’archive, sans chemin.`);
    }
    if (seen.has(page)) throw new Error(`La page « ${page} » est listée deux fois dans la fiche.`);
    seen.add(page);
  }

  const cover = fields.cover === undefined || fields.cover === null ? undefined : fields.cover;
  if (cover !== undefined && (typeof cover !== "string" || !isPlainName(cover))) {
    throw new Error("Nom de couverture refusé : la couverture se trouve à la racine de l’archive, sans chemin.");
  }

  const source = fields.source && typeof fields.source === "object" && !Array.isArray(fields.source) ? (fields.source as Record<string, unknown>) : {};
  return {
    series: text(fields.series, 120),
    chapterNumber: text(fields.chapterNumber, 20),
    chapterTitle: text(fields.chapterTitle, 160),
    language: text(fields.language, 16),
    credit: text(fields.credit, 200),
    cover: cover as string | undefined,
    pages: pages as string[],
    source: { id: text(source.id, 80), name: text(source.name, 80), url: text(source.url, 500) },
  };
}

// ─── Le dépôt ────────────────────────────────────────────────────

/** Un dépôt à la fois : deux exports du même chapitre ne créent pas deux chapitres. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Range un export de chapitre dans la bibliothèque et rend ce qui a été fait.
 * Lève une erreur en français, sans rien laisser derrière soi, si l'archive
 * n'est pas un export lisible ou si le chapitre est déjà là avec ses pages.
 */
export function importChapterArchive(data: unknown): Promise<ChapterExportReport> {
  const run = queue.then(() => importNow(data));
  queue = run.catch(() => undefined);
  return run;
}

async function importNow(data: unknown): Promise<ChapterExportReport> {
  if (!(data instanceof Uint8Array)) throw new Error("Archive manquante.");
  if (data.byteLength === 0) throw new Error("L’archive est vide.");
  if (data.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error(`Archive trop lourde (${Math.ceil(data.byteLength / MIB)} Mo) : ${MAX_ARCHIVE_BYTES / MIB} Mo au plus.`);
  }

  const entries = readIndex(data);
  const manifest = readManifest(data, entries);
  // Toutes les pages sont dans l'archive, et d'une taille admise, avant de rien créer.
  const pageEntries = manifest.pages.map((name) => {
    const entry = entries.get(name);
    if (!entry) throw new Error(`La page « ${name} » est listée dans la fiche mais absente de l’archive.`);
    if (entry.size > MAX_ENTRY_BYTES || entry.originalSize > MAX_ENTRY_BYTES) {
      throw new Error(`La page « ${name} » est trop lourde une fois décompressée : ${MAX_ENTRY_BYTES / MIB} Mo au plus.`);
    }
    return entry;
  });
  const coverEntry = manifest.cover ? entries.get(manifest.cover) : undefined;
  const sourceName = manifest.source.name;

  const placement = placeChapter({
    series: manifest.series,
    chapterNumber: manifest.chapterNumber,
    chapterTitle: manifest.chapterTitle,
    language: manifest.language,
    fallbackSeries: `Imports ${sourceName ?? "navigateur"}`,
  });

  /** Fichiers écrits dans `assets/` par ce dépôt. */
  const written: string[] = [];
  let pageCount = 0;
  try {
    ensureDirs();
    const files: UploadedFile[] = [];
    const total = pageEntries.length;
    for (const [index, entry] of pageEntries.entries()) {
      const file = await storePage(toBuffer(readEntry(data, entry, MAX_ENTRY_BYTES)), index, total, `« ${entry.name} » (page ${index + 1})`);
      written.push(file.file);
      files.push(file);
    }
    pageCount = (await importPages(placement.chapterId, files)).length;
  } catch (error) {
    // Rien à moitié : ni fichier sans page, ni chapitre ou dossier créé pour rien.
    const used = referencedAssets();
    for (const file of written) {
      if (!used.has(file)) removeAsset(file);
    }
    placement.discard();
    throw error;
  }

  // D'où vient le chapitre, tel que la fiche le dit : montré avec sa lecture publique.
  try {
    recordChapterOrigin(placement.chapterId, { source: sourceName, url: manifest.source.url, credit: manifest.credit });
  } catch (failure) {
    console.error("[scan-studio] origine du chapitre non enregistrée :", failure);
  }

  // La couverture de la série, si l'export en porte une et que le dossier n'en a pas. Jamais indispensable.
  let coverSet = false;
  if (coverEntry && !requireFolder(placement.folder.id).cover) {
    let stored: string | undefined;
    try {
      stored = await storeCover(toBuffer(readEntry(data, coverEntry, MAX_ENTRY_BYTES)));
      setFolderCover(placement.folder.id, stored);
      coverSet = true;
    } catch (error) {
      if (stored && !referencedAssets().has(stored)) removeAsset(stored);
      console.info(`[scan-studio] couverture de l’export non reprise : ${error instanceof Error ? error.message : "erreur"}`);
    }
  }

  const chapter = requireChapter(placement.chapterId);
  const folder = requireFolder(placement.folder.id);
  return {
    folderId: folder.id,
    folderName: folder.name,
    chapterId: chapter.id,
    chapterNumber: chapter.number,
    ...(chapter.title ? { chapterTitle: chapter.title } : {}),
    pageCount,
    created: placement.created,
    coverSet,
    ...(sourceName ? { source: sourceName } : {}),
  };
}

// ─── Archive déposée par la route d'envoi ────────────────────────

/** Nom que la route d'envoi donne à une archive : `1764710400000-0a1b2c3d4e.zip`. */
const UPLOADED_ARCHIVE = /^\d{10,16}-[0-9a-f]{10}\.zip$/;
/** Une archive déposée puis jamais rangée (onglet fermé entre l'envoi et le rangement) est effacée après ce délai. */
const STALE_ARCHIVE_MS = 60 * 60 * 1000;

/** Efface les archives déposées depuis plus d'une heure qui n'ont jamais été rangées. */
function sweepStaleArchives(now = Date.now()) {
  const dir = path.join(dataRoot(), "assets");
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!UPLOADED_ARCHIVE.test(name)) continue;
    try {
      if (now - fs.statSync(assetPath(name)).mtimeMs > STALE_ARCHIVE_MS) fs.rmSync(assetPath(name), { force: true });
    } catch {
      // Déjà effacée par un autre dépôt.
    }
  }
}

/**
 * Range une archive que la route d'envoi du module vient de déposer dans
 * `assets/`. L'archive est effacée dès qu'elle est lue, que le rangement
 * réussisse ou non.
 */
export async function importUploadedChapterExport(file: unknown): Promise<ChapterExportReport> {
  if (typeof file !== "string" || !UPLOADED_ARCHIVE.test(file)) throw new Error("Archive déposée invalide.");
  sweepStaleArchives();
  const location = assetPath(file);
  let size: number;
  try {
    size = fs.statSync(location).size;
  } catch {
    throw new Error("Archive déposée introuvable : envoyez-la de nouveau.");
  }
  let data: Buffer;
  try {
    if (size > MAX_ARCHIVE_BYTES) throw new Error(`Archive trop lourde : ${MAX_ARCHIVE_BYTES / MIB} Mo au plus.`);
    data = fs.readFileSync(location);
  } finally {
    fs.rmSync(location, { force: true });
  }
  return importChapterArchive(data);
}
