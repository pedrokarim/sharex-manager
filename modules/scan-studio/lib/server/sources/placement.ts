/**
 * Rangement d'un chapitre arrivé de l'extérieur, par son lien ou par un export
 * de chapitre : le dossier de la série se retrouve par son nom (sans casse) ou
 * se crée, le chapitre se retrouve par son numéro ou se crée. Un chapitre déjà
 * présent avec ses pages est refusé avant que rien ne soit écrit.
 *
 * `discard` défait ce que le rangement a créé : l'appelant s'en sert quand la
 * suite échoue, pour ne laisser ni chapitre ni dossier vide.
 */

import type { ScanFolder, SourceLanguage } from "../../types";
import * as library from "../library";

/** Langue source du module pour un code de langue de site : « en », « ja », « zh-hk »… */
export function sourceLanguageOf(code: string | undefined): SourceLanguage | null {
  const value = code?.toLowerCase() ?? "";
  if (value === "en" || value === "ja" || value === "ko") return value;
  if (value === "zh-hk" || value === "zh-tw" || value === "zh-hant") return "zh-Hant";
  if (value === "zh" || value === "zh-hans" || value === "zh-cn") return "zh-Hans";
  return null;
}

export interface ChapterRequest {
  series?: string;
  chapterNumber?: string;
  chapterTitle?: string;
  /** Code de langue du site : « fr », « en », « ja »… */
  language?: string;
  /** Nom du dossier quand la série n'est pas connue : « Imports MangaDex ». */
  fallbackSeries: string;
}

export interface ChapterPlacement {
  folder: ScanFolder;
  chapterId: string;
  /** Ce que le rangement a créé : rien si tout existait déjà. */
  created: { folder: boolean; chapter: boolean };
  /** Défait ce qui a été créé. Sans effet sur ce qui existait avant. */
  discard: () => void;
}

export function placeChapter(request: ChapterRequest): ChapterPlacement {
  const seriesName = (request.series?.trim() || request.fallbackSeries).slice(0, 120);
  const number = (request.chapterNumber?.trim() || "1").slice(0, 20);

  const wanted = seriesName.toLocaleLowerCase("fr");
  const known = library.listFolders().find((folder) => folder.name.trim().toLocaleLowerCase("fr") === wanted);
  const existing = known ? library.getFolder(known.id).chapters.find((chapter) => chapter.number === number) : undefined;
  if (existing && existing.pageCount > 0) {
    throw new Error(`Le chapitre ${number} de « ${seriesName} » est déjà dans la bibliothèque, avec ses pages.`);
  }

  const folder = known ? library.getFolder(known.id).folder : library.createFolder({ name: seriesName });
  const created = { folder: !known, chapter: false };
  let chapterId = existing?.id;
  const discard = () => {
    if (created.chapter && chapterId) library.deleteChapter(chapterId);
    if (created.folder) library.deleteFolder(folder.id);
  };

  try {
    if (!chapterId) {
      const chapter = library.createChapter(folder.id, { number, title: request.chapterTitle });
      chapterId = chapter.id;
      created.chapter = true;
      // La langue annoncée par le site devient la langue source du chapitre.
      const language = sourceLanguageOf(request.language);
      if (language && language !== chapter.settings.sourceLanguage) {
        library.updateChapter(chapter.id, { settings: { ...chapter.settings, sourceLanguage: language } });
      }
    }
  } catch (error) {
    discard();
    throw error;
  }
  return { folder, chapterId, created, discard };
}
