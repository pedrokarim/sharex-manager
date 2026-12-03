"use client";

/**
 * Sortie d'un chapitre hors de l'atelier : rendu des pages traduites qui n'en
 * ont pas de récent, puis archive `.cbz`. Les pages sont lues une à une chez
 * le serveur (avec la session) et rangées au fur et à mesure dans l'archive.
 * La mise en archive elle-même est dans `lib/library-archive.ts`.
 */

import { api, uploadImage } from "../../lib/client";
import { createBlobSink, planChapterArchive, writeArchive, type ChapterArchivePlan } from "../../lib/library-archive";
import { archiveFileName, countLabel } from "../../lib/library-helpers";
import { exportChapterPages, pagesToRender, renderPageExport, type ChapterExportResult } from "../../lib/page-export";
import type { ChapterView, PageSummary } from "../../lib/types";

export interface ChapterArchive {
  fileName: string;
  blob: Blob;
  plan: ChapterArchivePlan;
  /** Rendus faits juste avant, ou `null` s'il n'y en avait aucun à faire. */
  rendered: ChapterExportResult | null;
}

/** Où en est une sortie : « Rendu : page 3 sur 12 », et la part faite, de 0 à 1. */
export type ExportProgress = (label: string, ratio: number) => void;

async function fetchBytes(url: string, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Une page n’a pas pu être lue (HTTP ${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Rend, l'une après l'autre, les pages traduites dont le rendu manque ou date
 * d'avant leur dernière modification, puis relit le chapitre. Archive,
 * galerie et visionneuse passent par là : ce qui sort montre la dernière
 * traduction. `onPage` reçoit chaque page dès qu'elle est rendue.
 */
export async function renderStalePages(
  view: ChapterView,
  options: { signal?: AbortSignal; onProgress?: ExportProgress; onPage?: (page: PageSummary) => void } = {}
): Promise<{ view: ChapterView; result: ChapterExportResult | null }> {
  const pageIds = pagesToRender(view.pages);
  if (pageIds.length === 0) return { view, result: null };
  const result = await exportChapterPages(
    pageIds,
    {
      getPage: api.getPage,
      render: renderPageExport,
      upload: uploadImage,
      register: async (pageId, file) => {
        const page = await api.registerExport(pageId, file);
        options.onPage?.(page);
        return page;
      },
    },
    {
      signal: options.signal,
      onProgress: (done, total) => options.onProgress?.(`Rendu : page ${Math.min(done + 1, total)} sur ${total}`, done / total),
    }
  );
  if (result.aborted) throw new DOMException("Interrompu", "AbortError");
  return { view: await api.getChapter(view.chapter.id), result };
}

/**
 * Construit l'archive d'un chapitre, toutes ses pages dans l'ordre de lecture :
 * les pages traduites sont d'abord rendues si leur rendu manque ou n'est plus
 * à jour, les autres partent en version originale. Lève si le chapitre est vide.
 */
export async function buildChapterArchive(view: ChapterView, options: { signal?: AbortSignal; onProgress?: ExportProgress } = {}): Promise<ChapterArchive> {
  if (view.pages.length === 0) throw new Error("Ce chapitre n’a aucune page.");
  const { view: fresh, result } = await renderStalePages(view, options);
  const plan = planChapterArchive(fresh.pages);

  const sink = createBlobSink();
  await writeArchive(
    plan.pages.map((page) => ({ name: page.name, read: () => fetchBytes(page.url, options.signal) })),
    sink,
    { signal: options.signal, onEntry: (index) => options.onProgress?.(`Archive : page ${index + 1} sur ${plan.pages.length}`, (index + 1) / plan.pages.length) }
  );
  return { fileName: archiveFileName(fresh.folder.name, fresh.chapter), blob: sink.finish(), plan, rendered: result };
}

/** « 53 pages, dont 2 en version originale, 1 rendu en échec (raison) ». */
export function describeArchive(archive: ChapterArchive): string {
  const parts = [countLabel(archive.plan.pages.length, "page", "pages")];
  if (archive.plan.original > 0) parts.push(`dont ${archive.plan.original} en version originale`);
  const failed = archive.rendered?.failed ?? 0;
  if (failed > 0) parts.push(`${countLabel(failed, "rendu en échec", "rendus en échec")}${archive.rendered?.firstError ? ` (${archive.rendered.firstError})` : ""}`);
  return parts.join(", ");
}

/** Propose un fichier au téléchargement, puis libère son adresse. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Le navigateur a besoin de l'adresse le temps de lancer le téléchargement.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
