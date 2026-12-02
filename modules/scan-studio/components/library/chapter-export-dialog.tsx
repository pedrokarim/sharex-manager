"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Clock3, FileArchive, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropZone } from "@/components/ui/drop-zone";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { api, newId, uploadChapterExport } from "../../lib/client";
import { chapterHref, chapterLabel, countLabel, errorMessage } from "../../lib/library-helpers";
import type { ChapterExportReport } from "../../lib/types";

/** Même plafond que `uploads.maxMbByKind.archive` dans `module.json`. */
const MAX_EXPORT_MB = 300;

type ExportState = "waiting" | "uploading" | "importing" | "done" | "failed";

export interface ChapterExportItem {
  id: string;
  name: string;
  state: ExportState;
  /** Part envoyée, de 0 à 1, pendant l'envoi. */
  progress: number;
  report?: ChapterExportReport;
  error?: string;
}

const isActive = (item: ChapterExportItem) => item.state === "waiting" || item.state === "uploading" || item.state === "importing";
export const isZipFile = (file: File) => /\.zip$/i.test(file.name);

/**
 * File des exports de chapitre déposés : un à la fois, envoyé par la route
 * d'envoi du module puis rangé par le serveur. La file vit dans la page, pas
 * dans la fenêtre : la fermer n'arrête rien.
 */
export function useChapterExportQueue(onImported: () => void) {
  const [items, setItems] = useState<ChapterExportItem[]>([]);
  const pending = useRef(new Map<string, File>());
  const running = useRef(false);
  const onImportedRef = useRef(onImported);
  useEffect(() => {
    onImportedRef.current = onImported;
  }, [onImported]);

  const update = useCallback((id: string, change: Partial<ChapterExportItem>) => {
    setItems((previous) => previous.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let next = pending.current.entries().next(); !next.done; next = pending.current.entries().next()) {
        const [id, file] = next.value;
        pending.current.delete(id);
        update(id, { state: "uploading", progress: 0 });
        try {
          const uploaded = await uploadChapterExport(file, file.name, (ratio) => update(id, { progress: ratio }));
          update(id, { state: "importing" });
          const report = await api.importChapterExport(uploaded);
          update(id, { state: "done", report });
          onImportedRef.current();
        } catch (error) {
          update(id, { state: "failed", error: errorMessage(error, "Cet export n’a pas pu être rangé. Réessayez.") });
        }
      }
    } finally {
      running.current = false;
    }
  }, [update]);

  const add = useCallback(
    (files: File[]) => {
      const fresh = files.map((file): ChapterExportItem => {
        const id = newId();
        const problem = !isZipFile(file)
          ? "Ce n’est pas un fichier ZIP : déposez l’export tel que l’extension l’a téléchargé."
          : file.size > MAX_EXPORT_MB * 1024 * 1024
            ? `Export trop lourd : ${MAX_EXPORT_MB} Mo au plus.`
            : undefined;
        if (!problem) pending.current.set(id, file);
        return { id, name: file.name, state: problem ? "failed" : "waiting", progress: 0, error: problem };
      });
      setItems((previous) => [...previous, ...fresh]);
      void pump();
    },
    [pump]
  );

  const clearFinished = useCallback(() => setItems((previous) => previous.filter(isActive)), []);

  return { items, add, clearFinished, busy: items.some(isActive) };
}

export type ChapterExportQueue = ReturnType<typeof useChapterExportQueue>;

/** Ce qu'est un export de chapitre, dit pareil dans la fenêtre et sur la page « Importer ». */
export const EXPORT_DESCRIPTION =
  "Le ZIP que l’extension SorryIDHMoney prépare depuis la page d’un chapitre. Il se range dans le dossier de sa série, créé au besoin, avec ses pages dans l’ordre.";

function StatusIcon({ state }: { state: ExportState }) {
  if (state === "uploading" || state === "importing") return <Spinner aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />;
  if (state === "done") return <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  if (state === "failed") return <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />;
  return <Clock3 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" />;
}

/** « Rangé dans « La Baie Tranquille » › Chapitre 12.5 · 18 pages ». */
function placedLabel(report: ChapterExportReport): string {
  return `Rangé dans « ${report.folderName} » › ${chapterLabel({ number: report.chapterNumber })} · ${countLabel(report.pageCount, "page", "pages")}`;
}

function ExportRow({ item }: { item: ChapterExportItem }) {
  const percent = Math.round(item.progress * 100);
  return (
    <li className="flex min-w-0 items-start gap-3 py-2.5">
      <StatusIcon state={item.state} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-sm font-medium" title={item.name}>
          {item.name}
        </p>
        {item.state === "waiting" && <p className="text-xs text-muted-foreground">En attente</p>}
        {item.state === "uploading" && (
          <div className="flex min-w-0 items-center gap-2">
            <Progress value={percent} aria-label={`Envoi de ${item.name}`} className="h-1.5 min-w-0 flex-1" />
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">Envoi, {percent} %</span>
          </div>
        )}
        {item.state === "importing" && <p className="text-xs text-muted-foreground">Rangement dans la bibliothèque…</p>}
        {item.state === "done" && item.report && (
          <p className="truncate text-xs text-muted-foreground" title={placedLabel(item.report)}>
            {placedLabel(item.report)}
          </p>
        )}
        {item.state === "failed" && <p className="text-xs break-words text-destructive">{item.error}</p>}
      </div>
      {item.state === "done" && item.report && (
        <Button asChild variant="link" size="sm" className="h-auto shrink-0 p-0">
          <Link href={chapterHref(item.report.chapterId)}>Ouvrir</Link>
        </Button>
      )}
    </li>
  );
}

/**
 * La zone de dépôt des exports de chapitre et la liste de ceux déposés, sans
 * cadre autour : la fenêtre « Déposer un export » et la page « Importer » la
 * posent chacune à leur place, sur une file qu'elles possèdent.
 */
export function ChapterExportDropArea({ queue, className }: { queue: ChapterExportQueue; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { items, add } = queue;

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      <DropZone onFiles={add} accept={isZipFile} label="Déposer pour ranger ces chapitres">
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-6 text-center">
          <FileArchive aria-hidden className="size-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Glissez ici un ou plusieurs exports (.sxm.zip), ou choisissez-les.</p>
          <Button type="button" variant="outline" onClick={() => input.current?.click()}>
            Choisir des fichiers
          </Button>
          <input
            ref={input}
            type="file"
            accept=".zip,application/zip"
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length > 0) add(files);
            }}
          />
        </div>
      </DropZone>

      {items.length > 0 && (
        <ul aria-live="polite" aria-label="Exports déposés" className="max-h-72 min-w-0 divide-y overflow-y-auto">
          {items.map((item) => (
            <ExportRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Retire de la liste les exports rangés ou refusés ; rien s'il n'y en a pas. */
export function ClearFinishedExports({ queue }: { queue: ChapterExportQueue }) {
  if (!queue.items.some((item) => !isActive(item))) return null;
  return (
    <Button type="button" variant="ghost" onClick={queue.clearFinished}>
      Retirer les exports terminés
    </Button>
  );
}

interface ChapterExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  queue: ChapterExportQueue;
}

/**
 * Dépôt des exports de chapitre préparés par l'extension SorryIDHMoney : un
 * ou plusieurs ZIP, glissés ou choisis. Chaque fichier dit où il en est, puis
 * où il a été rangé, ou pourquoi il ne l'a pas été.
 */
export function ChapterExportDialog({ open, onOpenChange, queue }: ChapterExportDialogProps) {
  const settled = queue.items.some((item) => !isActive(item));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Déposer un export de chapitre</DialogTitle>
          <DialogDescription>{EXPORT_DESCRIPTION}</DialogDescription>
        </DialogHeader>

        <ChapterExportDropArea queue={queue} />

        <DialogFooter className={cn("items-center", settled && "sm:justify-between")}>
          <ClearFinishedExports queue={queue} />
          <Button type="button" variant={queue.busy ? "outline" : "default"} onClick={() => onOpenChange(false)}>
            {queue.busy ? "Continuer en arrière-plan" : "Fermer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
