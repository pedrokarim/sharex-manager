"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, FileStack, Maximize, Minimize, PenLine } from "lucide-react";
import { Orb } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { ModuleShell } from "../components/module-shell";
import { renderStalePages } from "../components/library/archive-export";
import { LibraryNotice } from "../components/library/library-states";
import { api } from "../lib/client";
import { LIBRARY_PATH, chapterHref, chapterLabel, countLabel, errorMessage, folderHref, readerHref } from "../lib/library-helpers";
import { pagesToRender } from "../lib/page-export";
import { isId, type ChapterSummary, type ChapterView, type PageSummary } from "../lib/types";

type Version = "translated" | "original";
type Layout = "scroll" | "paged";

type RenderState =
  | { state: "idle" }
  | { state: "done" }
  | { state: "running"; label: string; ratio: number }
  | { state: "stopped"; remaining: number }
  | { state: "error"; message: string };

const LAYOUT_KEY = "scan-studio:reader-layout";

/** L'image à montrer : le rendu traduit quand il existe, l'image d'origine sinon. */
function pageImage(page: PageSummary, version: Version): string {
  return version === "translated" && !page.skipped && page.exportUrl ? page.exportUrl : page.imageUrl;
}

export default function ReaderPage() {
  const id = useSearchParams().get("id");
  if (!isId(id)) {
    return (
      <ModuleShell>
        <LibraryNotice icon={FileStack} title="Chapitre introuvable" text="L’adresse ne désigne aucun chapitre de la bibliothèque.">
          <Button asChild variant="outline" size="sm">
            <Link href={LIBRARY_PATH}>Revenir à la bibliothèque</Link>
          </Button>
        </LibraryNotice>
      </ModuleShell>
    );
  }
  return <Reader key={id} chapterId={id} />;
}

/**
 * Visionneuse d'un chapitre : ses pages comme un lecteur les verra, en
 * défilement continu (webtoon, manhua) ou page par page (manga, de droite à
 * gauche). En version traduite, les pages traduites dont le rendu manque ou
 * n'est plus à jour sont rendues dès l'ouverture, l'une après l'autre, et
 * remplacent l'image d'origine à mesure.
 */
function Reader({ chapterId }: { chapterId: string }) {
  const [view, setView] = useState<ChapterView | null>(null);
  const [failed, setFailed] = useState(false);
  const [neighbours, setNeighbours] = useState<{ previous?: ChapterSummary; next?: ChapterSummary }>({});
  const [version, setVersion] = useState<Version>("translated");
  const [layout, setLayout] = useState<Layout | null>(null);
  const [index, setIndex] = useState(0);
  const [render, setRender] = useState<RenderState>({ state: "idle" });
  const [fullscreen, setFullscreen] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  // Le chapitre tel qu'il est affiché, pour compter ce qui reste à rendre après un arrêt.
  const shownRef = useRef(view);
  shownRef.current = view;

  useEffect(() => {
    let alive = true;
    api
      .getChapter(chapterId)
      .then(async (loaded) => {
        if (!alive) return;
        setView(loaded);
        const folder = await api.getFolder(loaded.folder.id).catch(() => null);
        const at = folder?.chapters.findIndex((chapter) => chapter.id === chapterId) ?? -1;
        if (alive && folder && at >= 0) setNeighbours({ previous: folder.chapters[at - 1], next: folder.chapters[at + 1] });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      controller.current?.abort();
    };
  }, [chapterId]);

  // Défilement pour le webtoon et le manhua, page par page pour le manga ; le dernier choix fait est gardé.
  const format = view?.chapter.settings.format;
  const rightToLeft = format === "manga";
  useEffect(() => {
    if (!format || layout) return;
    const saved = window.localStorage.getItem(`${LAYOUT_KEY}:${format}`);
    setLayout(saved === "scroll" || saved === "paged" ? saved : format === "manga" ? "paged" : "scroll");
  }, [format, layout]);
  const chooseLayout = (next: Layout) => {
    setLayout(next);
    if (format) window.localStorage.setItem(`${LAYOUT_KEY}:${format}`, next);
  };

  const startRender = useCallback(async (current: ChapterView) => {
    controller.current?.abort();
    const running = new AbortController();
    controller.current = running;
    setRender({ state: "running", label: "Préparation", ratio: 0 });
    try {
      const { view: fresh, result } = await renderStalePages(current, {
        signal: running.signal,
        onProgress: (label, ratio) => setRender({ state: "running", label, ratio }),
        // Chaque page rendue prend sa place aussitôt, sans attendre les suivantes.
        onPage: (page) => setView((shown) => shown && { ...shown, pages: shown.pages.map((entry) => (entry.id === page.id ? page : entry)) }),
      });
      setView(fresh);
      if (result && result.failed > 0) {
        setRender({ state: "error", message: `${countLabel(result.failed, "page n’a pas pu être rendue", "pages n’ont pas pu être rendues")}${result.firstError ? ` : ${result.firstError}` : ""}` });
      } else setRender({ state: "done" });
    } catch (error) {
      if (running.signal.aborted) {
        const shown = shownRef.current;
        setRender({ state: "stopped", remaining: shown ? pagesToRender(shown.pages).length : 0 });
      } else setRender({ state: "error", message: errorMessage(error, "Rendu des pages impossible.") });
    }
  }, []);

  // Le rendu part de lui-même, une fois, dès que la version traduite est à l'écran.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!view || version !== "translated" || autoStarted.current) return;
    autoStarted.current = true;
    if (pagesToRender(view.pages).length > 0) void startRender(view);
  }, [view, version, startRender]);

  const pages = useMemo(() => view?.pages ?? [], [view]);
  const last = pages.length - 1;
  const current = Math.min(index, Math.max(last, 0));
  const go = useCallback((step: number) => setIndex((at) => Math.max(0, Math.min(last, at + step))), [last]);

  // Clavier en mode page par page : les flèches suivent le sens de lecture.
  useEffect(() => {
    if (layout !== "paged") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const forward = rightToLeft ? "ArrowLeft" : "ArrowRight";
      const backward = rightToLeft ? "ArrowRight" : "ArrowLeft";
      if (event.key === forward || event.key === " " || event.key === "PageDown") go(1);
      else if (event.key === backward || event.key === "PageUp") go(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [layout, rightToLeft, go]);

  // La page suivante se charge pendant qu'on lit celle-ci.
  useEffect(() => {
    if (layout !== "paged" || !pages[current + 1]) return;
    const preload = new Image();
    preload.src = pageImage(pages[current + 1], version);
  }, [layout, pages, current, version]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  // Page par page : la page tient dans la hauteur visible, flèches comprises. La place prise au-dessus
  // (en-têtes, ligne du rendu) se mesure, elle change avec la fenêtre, le plein écran et le rendu.
  const pageFrame = useRef<HTMLDivElement>(null);
  const [pageHeight, setPageHeight] = useState<number | null>(null);
  const showRenderLine = version === "translated" && (render.state === "running" || render.state === "stopped" || render.state === "error");
  useLayoutEffect(() => {
    if (layout !== "paged") return;
    const measure = () => {
      const frame = pageFrame.current;
      if (!frame) return;
      // Haut de la page par rapport au haut de sa zone de défilement : il ne bouge pas quand on défile.
      const scroller = fullscreen ? stage.current : null;
      const top = frame.getBoundingClientRect().top - (scroller ? scroller.getBoundingClientRect().top - scroller.scrollTop : -window.scrollY);
      // Sous la page : les flèches (36 px), l'écart (12 px) et une marge (24 px).
      setPageHeight(Math.max(240, window.innerHeight - top - 72));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [layout, fullscreen, showRenderLine, view]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.current?.requestFullscreen().catch(() => undefined);
  };

  const label = view ? chapterLabel(view.chapter) : "";
  const crumbs = view
    ? [{ label: view.folder.name, href: folderHref(view.folder.id) }, { label, href: chapterHref(chapterId) }, { label: "Lecture" }]
    : [];

  return (
    <ModuleShell
      crumbs={crumbs}
      actions={
        <>
          <ToggleGroup type="single" variant="outline" value={version} onValueChange={(next) => next && setVersion(next as Version)} aria-label="Version affichée">
            <ToggleGroupItem value="translated">Traduit</ToggleGroupItem>
            <ToggleGroupItem value="original">Original</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="single" variant="outline" value={layout ?? ""} onValueChange={(next) => next && chooseLayout(next as Layout)} aria-label="Mise en page">
            <ToggleGroupItem value="scroll">Défilement</ToggleGroupItem>
            <ToggleGroupItem value="paged">Page par page</ToggleGroupItem>
          </ToggleGroup>
          <Button variant="outline" size="icon" onClick={toggleFullscreen} aria-label={fullscreen ? "Quitter le plein écran" : "Plein écran"} title={fullscreen ? "Quitter le plein écran" : "Plein écran"}>
            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link href={chapterHref(chapterId)}>
              <PenLine className="h-4 w-4" />
              Modifier
            </Link>
          </Button>
        </>
      }
    >
      {failed ? (
        <LibraryNotice icon={FileStack} title="Chapitre indisponible" text="Ce chapitre n’a pas pu être chargé. Il a peut-être été supprimé.">
          <Button asChild variant="outline" size="sm">
            <Link href={LIBRARY_PATH}>Revenir à la bibliothèque</Link>
          </Button>
        </LibraryNotice>
      ) : !view || !layout ? (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3" aria-busy>
          <Skeleton className="aspect-[2/3] w-full" />
        </div>
      ) : pages.length === 0 ? (
        <LibraryNotice icon={FileStack} title="Aucune page à lire" text="Ce chapitre n’a pas encore de page.">
          <Button asChild variant="outline" size="sm">
            <Link href={chapterHref(chapterId)}>Ajouter des pages</Link>
          </Button>
        </LibraryNotice>
      ) : (
        <div ref={stage} className={cn("flex flex-col gap-4", fullscreen && "overflow-y-auto bg-background p-4")}>
          {showRenderLine && <RenderLine render={render} onStop={() => controller.current?.abort()} onRetry={() => view && void startRender(view)} />}

          {layout === "scroll" ? (
            <div className={cn("mx-auto flex w-full flex-col", format === "manga" ? "max-w-4xl gap-3" : "max-w-3xl")}>
              {pages.map((page, at) => (
                // eslint-disable-next-line @next/next/no-img-element -- pages servies par le module, avec la session
                <img
                  key={page.id}
                  src={pageImage(page, version)}
                  width={page.width}
                  height={page.height}
                  alt={`Page ${at + 1}`}
                  loading={at < 3 ? "eager" : "lazy"}
                  decoding="async"
                  draggable={false}
                  className="h-auto w-full max-w-full bg-muted"
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div ref={pageFrame} className="relative flex w-full justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- pages servies par le module, avec la session */}
                <img
                  key={pages[current].id}
                  src={pageImage(pages[current], version)}
                  width={pages[current].width}
                  height={pages[current].height}
                  alt={`Page ${current + 1}`}
                  draggable={false}
                  style={pageHeight ? { maxHeight: pageHeight } : undefined}
                  className="h-auto max-h-[70dvh] w-auto max-w-full select-none bg-muted object-contain"
                />
                {/* Un clic sur un bord tourne la page, dans le sens de lecture. */}
                <button type="button" aria-label={rightToLeft ? "Page suivante" : "Page précédente"} className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize" onClick={() => go(rightToLeft ? 1 : -1)} />
                <button type="button" aria-label={rightToLeft ? "Page précédente" : "Page suivante"} className="absolute inset-y-0 right-0 w-1/3 cursor-e-resize" onClick={() => go(rightToLeft ? -1 : 1)} />
              </div>
              <div className="flex items-center gap-3" dir={rightToLeft ? "rtl" : "ltr"}>
                <Button variant="outline" size="icon" disabled={current === 0} onClick={() => go(-1)} aria-label="Page précédente">
                  {rightToLeft ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                </Button>
                <span className="min-w-20 text-center text-sm tabular-nums" dir="ltr" aria-live="polite">
                  {current + 1} sur {pages.length}
                </span>
                <Button variant="outline" size="icon" disabled={current === last} onClick={() => go(1)} aria-label="Page suivante">
                  {rightToLeft ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          )}

          {(layout === "scroll" || current === last) && (neighbours.previous || neighbours.next) && (
            <nav aria-label="Chapitres voisins" className="flex flex-wrap items-center justify-center gap-2 pb-2">
              {neighbours.previous && (
                <Button asChild variant="outline" className="gap-2">
                  <Link href={readerHref(neighbours.previous.id)}>
                    <ChevronLeft className="h-4 w-4" />
                    {chapterLabel(neighbours.previous)}
                  </Link>
                </Button>
              )}
              {neighbours.next && (
                <Button asChild className="gap-2">
                  <Link href={readerHref(neighbours.next.id)}>
                    {chapterLabel(neighbours.next)}
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                </Button>
              )}
            </nav>
          )}
        </div>
      )}
    </ModuleShell>
  );
}

/** Où en est le rendu des pages traduites, au-dessus des pages : en cours, arrêté ou en échec. */
function RenderLine({ render, onStop, onRetry }: { render: RenderState; onStop: () => void; onRetry: () => void }) {
  if (render.state === "idle" || render.state === "done") return null;
  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 items-center gap-3 rounded-lg border bg-background px-3 py-2" role="status">
      {render.state === "running" ? (
        <>
          <Orb size="sm" state="weaving" className="shrink-0 text-primary" />
          <div className="grid min-w-0 flex-1 gap-1.5">
            <p className="truncate text-sm font-medium tabular-nums" title={`${render.label} (pages traduites)`}>
              {render.label}
            </p>
            <Progress value={Math.round(render.ratio * 100)} aria-label="Rendu des pages traduites" className="h-1" />
          </div>
          <Button variant="outline" size="sm" onClick={onStop}>
            Arrêter
          </Button>
        </>
      ) : (
        <>
          <p className={cn("min-w-0 flex-1 text-sm", render.state === "error" ? "text-destructive" : "text-muted-foreground")}>
            {render.state === "error"
              ? render.message
              : render.remaining > 0
                ? `Rendu arrêté : ${countLabel(render.remaining, "page traduite s’affiche", "pages traduites s’affichent")} encore en version originale.`
                : "Rendu arrêté."}
          </p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            {render.state === "error" ? "Réessayer" : "Reprendre"}
          </Button>
        </>
      )}
    </div>
  );
}
