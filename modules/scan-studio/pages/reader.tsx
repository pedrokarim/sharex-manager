"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileStack,
  Headphones,
  Keyboard,
  LayoutGrid,
  Maximize,
  Minimize,
  PenLine,
  Settings2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Orb } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { ModuleShell } from "../components/module-shell";
import { buildChapterArchive, describeArchive, renderStalePages, saveBlob } from "../components/library/archive-export";
import { LibraryNotice } from "../components/library/library-states";
import { ReaderPagesSheet, ReaderShortcutsDialog } from "../components/reader/reader-dialogs";
import { ReaderSettingsSheet } from "../components/reader/reader-settings-sheet";
import { readSavedPage, savePage, useReaderAudioSettings, useReaderSettings } from "../components/reader/use-reader-settings";
import { AudioBar, AudioCaption, ZoneLayer } from "../components/reader/reader-audio";
import { useReaderAudio, type ReadingEntry } from "../components/reader/use-reader-audio";
import { CastDialog } from "../components/voice/cast-dialog";
import { VoicesDialog } from "../components/voice/voices-dialog";
import { api } from "../lib/client";
import { LIBRARY_PATH, chapterHref, chapterLabel, countLabel, errorMessage, folderHref, readerHref } from "../lib/library-helpers";
import { pagesToRender } from "../lib/page-export";
import {
  GAP_PIXELS,
  READER_FITS,
  READER_LAYOUTS,
  buildSpreads,
  cycle,
  readerKeyAction,
  spreadIndexOf,
  spreadSizes,
  stepZoom,
  zoneRect,
  type ReaderAction,
  type ReaderFit,
  type ReaderLayout,
  type ReaderSettings,
  type ReaderVersion,
} from "../lib/reader";
import { isId, type ChapterSummary, type ChapterView, type PageSummary, type ReadingZone } from "../lib/types";

type RenderState =
  | { state: "idle" }
  | { state: "done" }
  | { state: "running"; label: string; ratio: number }
  | { state: "stopped"; remaining: number }
  | { state: "error"; message: string };

type ArchiveState = { state: "idle" } | { state: "running"; label: string; ratio: number } | { state: "done"; message: string } | { state: "error"; message: string };

/** Marge autour de la page en mode page par page, de chaque côté. */
const PAGE_PADDING = 8;

const BACKGROUNDS: Record<ReaderSettings["background"], string> = {
  dark: "bg-neutral-900",
  black: "bg-black",
  light: "bg-neutral-100",
};
const FIT_NAMES: Record<ReaderFit, string> = { screen: "écran", width: "largeur", height: "hauteur", original: "taille d’origine" };
const LAYOUT_NAMES: Record<ReaderLayout, string> = { single: "page simple", double: "double page", scroll: "défilement" };

/** L'image à montrer : le rendu traduit quand il existe, l'image d'origine sinon. */
function pageImage(page: PageSummary, version: ReaderVersion): string {
  return version === "translated" && !page.skipped && page.exportUrl ? page.exportUrl : page.imageUrl;
}

/** L'image montrée est le rendu traduit : la bulle lue se repère par la boîte de son texte traduit. */
function showsRender(page: PageSummary, version: ReaderVersion): boolean {
  return Boolean(page.exportUrl) && pageImage(page, version) === page.exportUrl;
}

const NO_ZONES: ReadingZone[] = [];

/** Une touche frappée dans un champ, un menu ou une fenêtre ouverte ne regarde pas la visionneuse. */
function keyBelongsElsewhere(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target?.closest) return false;
  if (target.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=listbox], [role=menu]")) return true;
  // Un curseur garde ses flèches ; un bouton ou un lien garde Espace et Entrée.
  if (target.closest("[role=slider]") && event.key.startsWith("Arrow")) return true;
  return (event.key === " " || event.key === "Enter") && !!target.closest("button, a");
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
 * Visionneuse d'un chapitre : ses pages comme un lecteur les verra, en page
 * simple, en double page ou en défilement continu, dans le sens de lecture
 * choisi, avec zoom, ajustement, plein écran et raccourcis clavier. En
 * version traduite, les pages traduites dont le rendu manque ou n'est plus à
 * jour sont rendues dès l'ouverture et remplacent l'image d'origine à mesure.
 */
function Reader({ chapterId }: { chapterId: string }) {
  const router = useRouter();
  const [view, setView] = useState<ChapterView | null>(null);
  const [failed, setFailed] = useState(false);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [render, setRender] = useState<RenderState>({ state: "idle" });
  const [archive, setArchive] = useState<ArchiveState>({ state: "idle" });
  const { settings, update, reset } = useReaderSettings(view?.chapter.settings.format);
  const { audio: audioSettings, updateAudio } = useReaderAudioSettings();
  const [castOpen, setCastOpen] = useState(false);
  const [voicesOpen, setVoicesOpen] = useState(false);

  const [pageIndex, setPageIndex] = useState(() => readSavedPage(chapterId));
  const [showEnd, setShowEnd] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [immersive, setImmersive] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [hud, setHud] = useState<{ text: string; at: number } | null>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [rootHeight, setRootHeight] = useState<number | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<(HTMLElement | null)[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const renderController = useRef<AbortController | null>(null);
  const archiveController = useRef<AbortController | null>(null);
  // Après un retour arrière au clavier, la page précédente s'ouvre par le bas.
  const enterFrom = useRef<"top" | "bottom">("top");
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
        if (alive && folder) setChapters(folder.chapters);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      renderController.current?.abort();
      archiveController.current?.abort();
    };
  }, [chapterId]);

  const pages = useMemo(() => view?.pages ?? [], [view]);
  const last = pages.length - 1;
  const layout = settings?.layout ?? "single";
  const rtl = settings?.direction === "rtl";
  const version = settings?.version ?? "translated";
  const paged = layout !== "scroll";
  const spreads = useMemo(() => buildSpreads(pages, layout, settings?.coverAlone ?? true), [pages, layout, settings?.coverAlone]);
  const current = Math.min(pageIndex, Math.max(last, 0));
  const spreadAt = spreadIndexOf(spreads, current);
  const visible = useMemo(() => (paged ? (spreads[spreadAt] ?? []) : [current]), [paged, spreads, spreadAt, current]);

  // ---- Lecture à voix haute ----

  /** Une bulle commence : la visionneuse l'amène à l'écran. Rend `false` pour arrêter la lecture. */
  const entryHandler = useRef<(entry: ReadingEntry) => boolean>(() => true);
  /** La page vient d'être tournée par la lecture, pas par le lecteur. */
  const turnedByAudio = useRef(false);
  const [follow, setFollow] = useState<{ entry: ReadingEntry; at: number } | null>(null);
  const audio = useReaderAudio({
    chapterId,
    pages,
    settings: audioSettings,
    title: view ? `${view.folder.name} · ${chapterLabel(view.chapter)}` : "Lecture",
    onEntry: (entry) => entryHandler.current(entry),
  });
  const zonesByPage = useMemo(() => new Map((audio.reading?.pages ?? []).map((page) => [page.pageId, page.zones])), [audio.reading]);
  const currentZoneId = audio.state.status === "idle" ? null : audio.state.key;

  const at = chapters.findIndex((chapter) => chapter.id === chapterId);
  const previousChapter = at > 0 ? chapters[at - 1] : undefined;
  const nextChapter = at >= 0 ? chapters[at + 1] : undefined;

  // Un chapitre lu jusqu'au bout se rouvre au début.
  useEffect(() => {
    if (pages.length > 0 && pageIndex >= last && last > 0 && readSavedPage(chapterId) >= last) setPageIndex(0);
    // Seulement au chargement du chapitre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages.length]);
  useEffect(() => {
    if (pages.length > 0) savePage(chapterId, current);
  }, [chapterId, current, pages.length]);

  const flash = useCallback((text: string) => setHud({ text, at: Date.now() }), []);
  useEffect(() => {
    if (!hud) return;
    const timer = window.setTimeout(() => setHud(null), 1400);
    return () => window.clearTimeout(timer);
  }, [hud]);

  // ---- Rendu des pages traduites ----

  const startRender = useCallback(async (shown: ChapterView) => {
    renderController.current?.abort();
    const running = new AbortController();
    renderController.current = running;
    setRender({ state: "running", label: "Préparation", ratio: 0 });
    try {
      const { view: fresh, result } = await renderStalePages(shown, {
        signal: running.signal,
        onProgress: (label, ratio) => setRender({ state: "running", label, ratio }),
        // Chaque page rendue prend sa place aussitôt, sans attendre les suivantes.
        onPage: (page) => setView((before) => before && { ...before, pages: before.pages.map((entry) => (entry.id === page.id ? page : entry)) }),
      });
      setView(fresh);
      if (result && result.failed > 0) {
        setRender({ state: "error", message: `${countLabel(result.failed, "page n’a pas pu être rendue", "pages n’ont pas pu être rendues")}${result.firstError ? ` : ${result.firstError}` : ""}` });
      } else setRender({ state: "done" });
    } catch (error) {
      if (running.signal.aborted) {
        const before = shownRef.current;
        setRender({ state: "stopped", remaining: before ? pagesToRender(before.pages).length : 0 });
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

  // ---- Archive .cbz ----

  const download = useCallback(async () => {
    const shown = shownRef.current;
    if (!shown || archiveController.current) return;
    // L'archive rend elle-même ce qui manque : le rendu de fond s'arrête pour ne pas rendre deux fois.
    renderController.current?.abort();
    const running = new AbortController();
    archiveController.current = running;
    setArchive({ state: "running", label: "Préparation", ratio: 0 });
    try {
      const built = await buildChapterArchive(shown, { signal: running.signal, onProgress: (label, ratio) => setArchive({ state: "running", label, ratio }) });
      saveBlob(built.blob, built.fileName);
      setArchive({ state: "done", message: `Archive téléchargée : ${describeArchive(built)}.` });
      const fresh = await api.getChapter(chapterId);
      setView(fresh);
      const remaining = pagesToRender(fresh.pages).length;
      setRender(remaining > 0 ? { state: "stopped", remaining } : { state: "done" });
    } catch (error) {
      setArchive(running.signal.aborted ? { state: "idle" } : { state: "error", message: errorMessage(error, "Export de l’archive impossible.") });
    } finally {
      archiveController.current = null;
    }
  }, [chapterId]);

  // ---- Mesures ----

  // Hors plein écran, la visionneuse prend la hauteur visible sous l'en-tête du module.
  useLayoutEffect(() => {
    if (immersive) return;
    const measure = () => {
      const box = root.current;
      if (!box) return;
      const top = box.getBoundingClientRect().top + window.scrollY;
      setRootHeight(Math.max(320, Math.floor(window.innerHeight - top - 24)));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [immersive, view, settings === null]);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(() => setFrame({ width: box.clientWidth, height: box.clientHeight }));
    observer.observe(box);
    setFrame({ width: box.clientWidth, height: box.clientHeight });
    return () => observer.disconnect();
  }, [view, settings === null]);

  const pagedFrame = { width: frame.width - 2 * PAGE_PADDING, height: frame.height - 2 * PAGE_PADDING };
  const spreadPages = visible.map((index) => pages[index]).filter(Boolean);
  const sizes = settings && paged ? spreadSizes(spreadPages, pagedFrame, settings.fit, settings.zoom) : [];
  const spreadWidth = sizes.reduce((sum, size) => sum + size.width, 0);
  const overflowX = paged ? spreadWidth > pagedFrame.width + 1 : false;

  // ---- Navigation ----

  const scrollToPage = useCallback((index: number, behavior: ScrollBehavior = "auto") => {
    const box = scroller.current;
    const target = pageRefs.current[index];
    if (box && target) box.scrollTo({ top: target.offsetTop - 16, behavior });
  }, []);

  const goToPage = useCallback(
    (index: number) => {
      const target = Math.max(0, Math.min(last, index));
      setShowEnd(false);
      enterFrom.current = "top";
      setPageIndex(target);
      if (layout === "scroll") scrollToPage(target);
    },
    [last, layout, scrollToPage]
  );

  const goChapter = useCallback(
    (step: 1 | -1) => {
      const target = step > 0 ? nextChapter : previousChapter;
      if (target) router.push(readerHref(target.id));
    },
    [nextChapter, previousChapter, router]
  );

  /** Tourne d'une vue dans l'ordre de lecture ; après la dernière, la fin du chapitre. */
  const turn = useCallback(
    (step: 1 | -1, from: "top" | "bottom" = "top") => {
      if (layout === "scroll") {
        if (step > 0 && current >= last) endRef.current?.scrollIntoView({ block: "center" });
        else scrollToPage(Math.max(0, current + step));
        return;
      }
      if (showEnd) {
        if (step < 0) setShowEnd(false);
        else goChapter(1);
        return;
      }
      const target = spreadAt + step;
      if (target >= spreads.length) setShowEnd(true);
      else if (target >= 0) {
        enterFrom.current = from;
        setPageIndex(spreads[target][0]);
      }
    },
    [layout, current, last, scrollToPage, showEnd, goChapter, spreadAt, spreads]
  );

  /** Espace et flèches verticales : on défile d'abord, et au bord de la page, on la tourne. */
  const advance = useCallback(
    (step: 1 | -1, amount: "line" | "screen") => {
      const box = scroller.current;
      if (!box) return;
      const canScroll = step > 0 ? box.scrollTop + box.clientHeight < box.scrollHeight - 2 : box.scrollTop > 2;
      if (canScroll || layout === "scroll") {
        box.scrollBy({ top: step * (amount === "screen" ? box.clientHeight * 0.85 : 120), behavior: amount === "screen" ? "smooth" : "auto" });
      } else turn(step, step < 0 ? "bottom" : "top");
    },
    [layout, turn]
  );

  entryHandler.current = (entry) => {
    const offscreen = !visible.includes(entry.pageIndex) || (paged && showEnd);
    if (offscreen) {
      if (!audioSettings.autoTurn) {
        flash("Fin des pages affichées");
        return false;
      }
      if (paged) {
        turnedByAudio.current = true;
        setShowEnd(false);
        enterFrom.current = "top";
        setPageIndex(entry.pageIndex);
      }
    }
    setFollow({ entry, at: Date.now() });
    return true;
  };

  // La bulle lue reste à l'écran : on fait défiler jusqu'à elle si elle en sort.
  useEffect(() => {
    if (!follow) return;
    const frameId = window.requestAnimationFrame(() => {
      const box = scroller.current;
      const holder = pageRefs.current[follow.entry.pageIndex];
      const page = pages[follow.entry.pageIndex];
      if (!box || !holder || !page) return;
      const scale = holder.clientWidth / page.width;
      const rect = zoneRect(follow.entry.zone, showsRender(page, version), scale);
      const boxRect = box.getBoundingClientRect();
      const holderRect = holder.getBoundingClientRect();
      const top = holderRect.top - boxRect.top + box.scrollTop + rect.top;
      const left = holderRect.left - boxRect.left + box.scrollLeft + rect.left;
      const margin = 24;
      const next: ScrollToOptions = { behavior: "smooth" };
      if (top < box.scrollTop + margin || top + rect.height > box.scrollTop + box.clientHeight - margin) next.top = Math.max(0, top - box.clientHeight * 0.3);
      if (left < box.scrollLeft + margin || left + rect.width > box.scrollLeft + box.clientWidth - margin) next.left = Math.max(0, left - box.clientWidth * 0.3);
      if (next.top !== undefined || next.left !== undefined) box.scrollTo(next);
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [follow, pages, version, spreadAt]);

  // Le lecteur tourne la page pendant la lecture : elle reprend à la première bulle des pages affichées.
  useEffect(() => {
    if (!paged || audio.state.status !== "playing" || !audio.current) return;
    if (turnedByAudio.current) {
      turnedByAudio.current = false;
      return;
    }
    if (showEnd || visible.includes(audio.current.pageIndex)) return;
    const index = audio.entries.findIndex((entry) => visible.includes(entry.pageIndex));
    if (index >= 0) audio.jump(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement quand la vue change
  }, [spreadAt]);

  // Page par page : chaque nouvelle vue s'ouvre en haut (ou en bas après un retour), du côté où la lecture commence.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || !paged) return;
    box.scrollTop = enterFrom.current === "bottom" ? box.scrollHeight : 0;
    box.scrollLeft = rtl ? box.scrollWidth : 0;
    enterFrom.current = "top";
  }, [paged, spreadAt, showEnd, rtl]);

  // En défilement, la page courante est celle qui passe au tiers haut de l'écran.
  const onScroll = useCallback(() => {
    if (layout !== "scroll") return;
    const box = scroller.current;
    if (!box) return;
    const line = box.scrollTop + box.clientHeight / 3;
    let found = 0;
    pageRefs.current.forEach((image, index) => {
      if (image && image.offsetTop <= line) found = index;
    });
    setPageIndex((before) => (before === found ? before : found));
  }, [layout]);

  // En passant en défilement, ou à l'ouverture, on se place sur la page en cours.
  const placed = useRef<ReaderLayout | null>(null);
  useLayoutEffect(() => {
    if (!settings || pages.length === 0 || frame.width === 0) return;
    if (placed.current === layout) return;
    placed.current = layout;
    if (layout === "scroll") scrollToPage(current);
  }, [settings, pages.length, frame.width, layout, current, scrollToPage]);

  // Les pages suivantes se chargent pendant qu'on lit celle-ci.
  useEffect(() => {
    if (!paged) return;
    for (const spread of spreads.slice(spreadAt + 1, spreadAt + 3)) {
      for (const index of spread) {
        const preload = new Image();
        preload.src = pageImage(pages[index], version);
      }
    }
  }, [paged, spreads, spreadAt, pages, version]);

  // ---- Plein écran ----

  const inFullscreen = useRef(false);
  const toggleImmersive = useCallback(() => {
    if (immersive) {
      if (document.fullscreenElement) void document.exitFullscreen();
      setImmersive(false);
      return;
    }
    setImmersive(true);
    // Le document entier passe en plein écran : les panneaux de réglages, rendus hors de la visionneuse, restent visibles.
    void document.documentElement
      .requestFullscreen?.()
      .then(() => {
        inFullscreen.current = true;
      })
      .catch(() => undefined);
  }, [immersive]);
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && inFullscreen.current) {
        inFullscreen.current = false;
        setImmersive(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // ---- Clavier ----

  const runAction = useCallback(
    (action: ReaderAction): boolean => {
      if (!settings) return false;
      switch (action.type) {
        case "page":
          turn(action.step);
          return true;
        case "edge":
          goToPage(action.to === "first" ? 0 : (spreads[spreads.length - 1]?.[0] ?? last));
          return true;
        case "advance":
          advance(action.step, action.amount);
          return true;
        case "chapter":
          goChapter(action.step);
          return true;
        case "zoom": {
          const zoom = stepZoom(settings.zoom, action.step);
          update({ zoom });
          flash(`Zoom ${Math.round(zoom * 100)} %`);
          return true;
        }
        case "zoom-reset":
          update({ zoom: 1 });
          flash("Zoom 100 %");
          return true;
        case "fit": {
          const fit = cycle(READER_FITS, settings.fit);
          update({ fit });
          flash(`Ajustement : ${FIT_NAMES[fit]}`);
          return true;
        }
        case "layout": {
          const next = cycle(READER_LAYOUTS, settings.layout);
          update({ layout: next });
          flash(`Mode : ${LAYOUT_NAMES[next]}`);
          return true;
        }
        case "version": {
          const next = settings.version === "translated" ? "original" : "translated";
          update({ version: next });
          flash(next === "translated" ? "Version traduite" : "Version originale");
          return true;
        }
        case "fullscreen":
          toggleImmersive();
          return true;
        case "chrome":
          setChrome((shown) => !shown);
          return true;
        case "pages":
          setPagesOpen(true);
          return true;
        case "settings":
          setSettingsOpen(true);
          return true;
        case "help":
          setHelpOpen(true);
          return true;
        case "audio":
          audio.toggle(visible);
          return true;
        case "bubble":
          if (audio.state.status === "idle") return false;
          if (action.step > 0) audio.next();
          else audio.previous();
          return true;
        case "escape":
          if (immersive && !document.fullscreenElement) {
            setImmersive(false);
            return true;
          }
          if (!chrome) {
            setChrome(true);
            return true;
          }
          return false;
      }
    },
    [settings, turn, goToPage, spreads, last, advance, goChapter, update, flash, toggleImmersive, immersive, chrome, audio, visible]
  );

  const runActionRef = useRef(runAction);
  runActionRef.current = runAction;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || keyBelongsElsewhere(event)) return;
      const action = readerKeyAction(event, rtl ? "rtl" : "ltr");
      if (action && runActionRef.current(action)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rtl]);

  // Ctrl et la molette (ou le pincement d'un pavé tactile) zooment la page au lieu de toute la fenêtre.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      runActionRef.current({ type: "zoom", step: event.deltaY < 0 ? 1 : -1 });
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, [view, settings === null]);

  // ---- Souris et doigt ----

  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean; touch: boolean } | null>(null);
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = scroller.current;
    if (!box || event.button !== 0 || (event.target as HTMLElement).closest("button, a")) return;
    drag.current = { x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop, moved: false, touch: event.pointerType !== "mouse" };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = scroller.current;
    const start = drag.current;
    if (!box || !start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) > 5) start.moved = true;
    // À la souris, une page plus grande que l'écran se fait glisser comme sous la main.
    if (!start.touch && start.moved && (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight)) {
      box.scrollLeft = start.left - dx;
      box.scrollTop = start.top - dy;
    }
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    // Au doigt, un glissé horizontal tourne la page, dans le sens de lecture.
    if (start.touch && paged && !overflowX && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      const towardLeft = dx < 0;
      turn(towardLeft === !rtl ? 1 : -1);
      start.moved = true;
    }
  };
  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const start = drag.current;
    drag.current = null;
    if (start?.moved || (event.target as HTMLElement).closest("button, a")) return;
    const box = scroller.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    // Un clic sur un bord tourne la page, au milieu il montre ou masque l'interface.
    if (paged && !showEnd && x < 0.3) turn(rtl ? 1 : -1);
    else if (paged && !showEnd && x > 0.7) turn(rtl ? -1 : 1);
    else if (x >= 0.3 && x <= 0.7) setChrome((shown) => !shown);
  };

  // Après un clic dans les barres, le clavier revient à la page : Espace ne relance pas le dernier bouton cliqué.
  const releaseFocus = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const bar = event.currentTarget;
    window.requestAnimationFrame(() => {
      if (bar.contains(document.activeElement)) scroller.current?.focus({ preventScroll: true });
    });
  };

  // ---- Affichage ----

  const label = view ? chapterLabel(view.chapter) : "";
  const crumbs = view
    ? [{ label: view.folder.name, href: folderHref(view.folder.id) }, { label, href: chapterHref(chapterId) }, { label: "Lecture" }]
    : [];
  const visibleLabel = visible.length > 1 ? `Pages ${visible[0] + 1}-${visible[visible.length - 1] + 1}` : `Page ${(visible[0] ?? 0) + 1}`;
  const showsOriginal = version === "translated" && visible.some((index) => pages[index] && pages[index].hasTranslation && !pages[index].skipped && !pages[index].exportUrl);
  const forwardDisabled = paged ? showEnd && !nextChapter : false;
  const backwardDisabled = paged ? spreadAt === 0 && !showEnd : false;

  const status =
    archive.state !== "idle" ? (
      <StatusLine
        tone={archive.state === "running" ? "running" : archive.state === "error" ? "error" : "info"}
        text={archive.state === "running" ? archive.label : archive.message}
        ratio={archive.state === "running" ? archive.ratio : undefined}
        actionLabel={archive.state === "running" ? "Arrêter" : undefined}
        onAction={() => archiveController.current?.abort()}
        onDismiss={archive.state === "running" ? undefined : () => setArchive({ state: "idle" })}
      />
    ) : version === "translated" && (render.state === "running" || render.state === "stopped" || render.state === "error") ? (
      <StatusLine
        tone={render.state === "running" ? "running" : render.state === "error" ? "error" : "info"}
        text={
          render.state === "running"
            ? render.label
            : render.state === "error"
              ? render.message
              : render.remaining > 0
                ? `Rendu arrêté : ${countLabel(render.remaining, "page traduite s’affiche", "pages traduites s’affichent")} encore en version originale.`
                : "Rendu arrêté."
        }
        ratio={render.state === "running" ? render.ratio : undefined}
        actionLabel={render.state === "running" ? "Arrêter" : render.state === "error" ? "Réessayer" : "Reprendre"}
        onAction={() => (render.state === "running" ? renderController.current?.abort() : view && void startRender(view))}
      />
    ) : null;

  const endCard = view && (
    <EndOfChapter
      ref={endRef}
      label={label}
      next={nextChapter}
      folderLink={folderHref(view.folder.id)}
      onRestart={() => goToPage(0)}
    />
  );

  return (
    <ModuleShell crumbs={crumbs}>
      {failed ? (
        <LibraryNotice icon={FileStack} title="Chapitre indisponible" text="Ce chapitre n’a pas pu être chargé. Il a peut-être été supprimé.">
          <Button asChild variant="outline" size="sm">
            <Link href={LIBRARY_PATH}>Revenir à la bibliothèque</Link>
          </Button>
        </LibraryNotice>
      ) : !view || !settings ? (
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
        <div
          ref={root}
          className={cn("flex min-w-0 flex-col overflow-hidden", immersive ? "fixed inset-0 z-50" : "rounded-lg border", BACKGROUNDS[settings.background])}
          style={immersive || rootHeight === null ? undefined : { height: rootHeight }}
        >
          {chrome && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-background px-2 py-2" onPointerUp={releaseFocus}>
              <div className="flex min-w-0 basis-full items-center gap-1 sm:flex-1 sm:basis-auto">
                <Button variant="ghost" size="icon-sm" disabled={!previousChapter} onClick={() => goChapter(-1)} aria-label="Chapitre précédent" title="Chapitre précédent">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                {chapters.length > 0 && at >= 0 ? (
                  <Select value={chapterId} onValueChange={(id) => id !== chapterId && router.push(readerHref(id))}>
                    <SelectTrigger size="sm" className="min-w-0 flex-1 sm:max-w-72 [&>span]:truncate" aria-label="Chapitre">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {chapters.map((chapter) => (
                        <SelectItem key={chapter.id} value={chapter.id}>
                          {chapter.title ? `${chapterLabel(chapter)} – ${chapter.title}` : chapterLabel(chapter)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="min-w-0 flex-1 truncate px-2 text-sm font-medium">{label}</span>
                )}
                <Button variant="ghost" size="icon-sm" disabled={!nextChapter} onClick={() => goChapter(1)} aria-label="Chapitre suivant" title="Chapitre suivant">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  rovingFocus={false}
                  value={version}
                  onValueChange={(next) => next && update({ version: next as ReaderVersion })}
                  aria-label="Version affichée"
                >
                  <ToggleGroupItem value="translated" title="Version traduite (O)">
                    Traduit
                  </ToggleGroupItem>
                  <ToggleGroupItem value="original" title="Version originale (O)">
                    Original
                  </ToggleGroupItem>
                </ToggleGroup>
                <div className="hidden items-center sm:flex">
                  <Button variant="ghost" size="icon-sm" onClick={() => runAction({ type: "zoom", step: -1 })} aria-label="Dézoomer" title="Dézoomer (−)">
                    <ZoomOut className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="sm" className="w-16 px-1 tabular-nums" onClick={() => runAction({ type: "zoom-reset" })} title="Zoom à 100 % (0)">
                    {Math.round(settings.zoom * 100)} %
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => runAction({ type: "zoom", step: 1 })} aria-label="Zoomer" title="Zoomer (+)">
                    <ZoomIn className="h-4 w-4" />
                  </Button>
                </div>
                <Button
                  variant={audio.open ? "secondary" : "ghost"}
                  size="icon-sm"
                  aria-pressed={audio.open}
                  onClick={() => (audio.open ? audio.close() : audio.toggle(visible))}
                  aria-label={audio.open ? "Fermer la lecture à voix haute" : "Lecture à voix haute"}
                  title={audio.open ? "Fermer la lecture à voix haute" : "Lecture à voix haute (L)"}
                >
                  <Headphones className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => setPagesOpen(true)} aria-label="Toutes les pages" title="Toutes les pages (G)">
                  <LayoutGrid className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void download()}
                  disabled={archive.state === "running"}
                  aria-label="Télécharger le chapitre en .cbz"
                  title="Télécharger le chapitre en .cbz"
                >
                  <Download className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => setSettingsOpen(true)} aria-label="Réglages de lecture" title="Réglages de lecture (R)">
                  <Settings2 className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="hidden md:inline-flex" onClick={() => setHelpOpen(true)} aria-label="Raccourcis clavier" title="Raccourcis clavier (?)">
                  <Keyboard className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={toggleImmersive}
                  aria-label={immersive ? "Quitter le plein écran" : "Plein écran"}
                  title={immersive ? "Quitter le plein écran (F)" : "Plein écran (F)"}
                >
                  {immersive ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                </Button>
                <Button asChild variant="ghost" size="icon-sm" aria-label="Modifier le chapitre" title="Modifier le chapitre">
                  <Link href={chapterHref(chapterId)}>
                    <PenLine className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </div>
          )}
          {chrome && status}

          <div className="relative min-h-0 flex-1">
            <div
              ref={scroller}
              tabIndex={-1}
              onScroll={onScroll}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => {
                drag.current = null;
              }}
              onClick={onClick}
              className={cn(
                "absolute inset-0 overflow-auto overscroll-contain outline-none [scrollbar-gutter:stable_both-edges]",
                paged && (overflowX || sizes.some((size) => size.height > pagedFrame.height + 1)) && "cursor-grab active:cursor-grabbing"
              )}
              style={{ touchAction: paged && !overflowX ? "pan-y pinch-zoom" : "auto" }}
            >
              {paged ? (
                <div className="flex min-h-full w-max min-w-full" style={{ padding: PAGE_PADDING }}>
                  {showEnd ? (
                    <div className="m-auto">{endCard}</div>
                  ) : (
                    <div className={cn("m-auto flex", rtl && "flex-row-reverse")}>
                      {visible.map((index, slot) => (
                        <div
                          key={pages[index].id}
                          ref={(node) => {
                            pageRefs.current[index] = node;
                          }}
                          className="relative shrink-0"
                          style={{ width: sizes[slot]?.width, height: sizes[slot]?.height }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- pages servies par le module, avec la session */}
                          <img
                            src={pageImage(pages[index], version)}
                            alt={`Page ${index + 1}`}
                            draggable={false}
                            decoding="async"
                            style={{ width: sizes[slot]?.width, height: sizes[slot]?.height }}
                            className="max-w-none select-none bg-muted/10 object-contain"
                          />
                          {audio.open && (
                            <ZoneLayer
                              zones={zonesByPage.get(pages[index].id) ?? NO_ZONES}
                              translated={showsRender(pages[index], version)}
                              scale={(sizes[slot]?.width ?? 0) / pages[index].width}
                              currentId={currentZoneId}
                              highlight={audioSettings.highlight}
                              interactive
                              onPick={audio.playZone}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex w-max min-w-full flex-col items-center py-4" style={{ gap: GAP_PIXELS[settings.gap] }}>
                  {pages.map((page, index) => {
                    const [size] = spreadSizes([page], frame, settings.fit, settings.zoom);
                    return (
                      <div
                        key={page.id}
                        ref={(node) => {
                          pageRefs.current[index] = node;
                        }}
                        className="relative shrink-0"
                        style={{ width: size.width, height: size.height }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- pages servies par le module, avec la session */}
                        <img
                          src={pageImage(page, version)}
                          alt={`Page ${index + 1}`}
                          loading={Math.abs(index - current) < 3 ? "eager" : "lazy"}
                          decoding="async"
                          draggable={false}
                          style={{ width: size.width, height: size.height }}
                          className="max-w-none select-none bg-muted/10"
                        />
                        {audio.open && (
                          <ZoneLayer
                            zones={zonesByPage.get(page.id) ?? NO_ZONES}
                            translated={showsRender(page, version)}
                            scale={size.width / page.width}
                            currentId={currentZoneId}
                            highlight={audioSettings.highlight}
                            interactive
                            onPick={audio.playZone}
                          />
                        )}
                      </div>
                    );
                  })}
                  <div className="px-4 py-10">{endCard}</div>
                </div>
              )}
            </div>

            {paged && chrome && (
              <>
                <SideArrow side="left" disabled={rtl ? forwardDisabled : backwardDisabled} label={rtl ? "Page suivante" : "Page précédente"} onClick={() => turn(rtl ? 1 : -1)} />
                <SideArrow side="right" disabled={rtl ? backwardDisabled : forwardDisabled} label={rtl ? "Page précédente" : "Page suivante"} onClick={() => turn(rtl ? -1 : 1)} />
              </>
            )}
            {!chrome && (
              <Button
                variant="outline"
                size="icon-sm"
                className="absolute top-2 right-2 opacity-60 hover:opacity-100"
                onClick={() => setChrome(true)}
                aria-label="Montrer l’interface"
                title="Montrer l’interface (I)"
              >
                <Eye className="h-4 w-4" />
              </Button>
            )}
            {hud && (
              <div key={hud.at} role="status" className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-md border bg-background/95 px-3 py-1.5 text-sm font-medium shadow-sm">
                {hud.text}
              </div>
            )}
          </div>

          {audio.open && audioSettings.captions && <AudioCaption audio={audio} />}
          {audio.open && chrome && (
            <div onPointerUp={releaseFocus}>
              <AudioBar audio={audio} settings={audioSettings} onSettings={updateAudio} onToggle={() => audio.toggle(visible)} onGenerate={() => setVoicesOpen(true)} />
            </div>
          )}
          {chrome && (
            <div className="flex min-w-0 items-center gap-3 border-t bg-background px-3 py-2" onPointerUp={releaseFocus}>
              <span className="shrink-0 text-sm tabular-nums">
                {showEnd ? "Fin du chapitre" : `${visibleLabel} sur ${pages.length}`}
              </span>
              {pages.length > 1 && (
                <Slider
                  className="min-w-0 flex-1"
                  min={0}
                  max={last}
                  step={1}
                  value={[current]}
                  inverted={rtl}
                  onValueChange={([value]) => goToPage(value)}
                  aria-label="Page"
                />
              )}
              {showsOriginal && <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">Rendu en attente : version originale</span>}
            </div>
          )}
        </div>
      )}

      {settings && view && (
        <>
          <ReaderSettingsSheet
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            settings={settings}
            format={view.chapter.settings.format}
            onChange={update}
            onReset={reset}
            audio={audioSettings}
            onAudioChange={updateAudio}
            onOpenCast={() => setCastOpen(true)}
          />
          <VoicesDialog
            open={voicesOpen}
            onOpenChange={(open) => {
              setVoicesOpen(open);
              if (!open) audio.followJob();
            }}
            chapterId={chapterId}
            pages={pages}
            folder={view.folder}
            language={view.chapter.settings.targetLanguage}
            onCastSaved={(cast) => {
              setView((before) => before && { ...before, folder: { ...before.folder, cast } });
              void audio.reload();
            }}
          />
          <CastDialog
            open={castOpen}
            onOpenChange={setCastOpen}
            folderId={view.folder.id}
            cast={view.folder.cast}
            language={view.chapter.settings.targetLanguage}
            onSaved={(cast) => {
              setView((before) => before && { ...before, folder: { ...before.folder, cast } });
              // Les voix qui ne correspondent plus à la distribution sont à refaire : la file le dit.
              void audio.reload();
            }}
          />
          <ReaderPagesSheet
            open={pagesOpen}
            onOpenChange={setPagesOpen}
            pages={pages}
            visible={visible}
            onPick={(index) => {
              setPagesOpen(false);
              goToPage(index);
            }}
          />
          <ReaderShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} direction={settings.direction} />
        </>
      )}
    </ModuleShell>
  );
}

/** Grande flèche sur un bord de la page, comme sur les lecteurs de scans. */
function SideArrow({ side, disabled, label, onClick }: { side: "left" | "right"; disabled: boolean; label: string; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <Button
      variant="outline"
      size="icon-lg"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn("absolute top-1/2 -translate-y-1/2 rounded-full bg-background/80 shadow-sm backdrop-blur-sm disabled:opacity-0", side === "left" ? "left-3" : "right-3")}
    >
      <Icon className="size-5" />
    </Button>
  );
}

/** Fin du chapitre : le suivant, ou le retour au dossier, et la relecture depuis le début. */
function EndOfChapter({ ref, label, next, folderLink, onRestart }: { ref?: React.Ref<HTMLDivElement>; label: string; next?: ChapterSummary; folderLink: string; onRestart: () => void }) {
  return (
    <div ref={ref} className="mx-auto grid w-full max-w-sm gap-4 rounded-lg border bg-background p-6 text-center shadow-sm">
      <div className="grid gap-1">
        <p className="text-base font-semibold">{label.startsWith("Chapitre") ? `Fin du ${label.replace(/^Chapitre/, "chapitre")}` : `Fin de « ${label} »`}</p>
        <p className="text-sm text-muted-foreground">{next ? `${chapterLabel(next)} ensuite.` : "C’est le dernier chapitre du dossier."}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={onRestart}>
          Relire depuis le début
        </Button>
        {next ? (
          <Button asChild className="gap-2">
            <Link href={readerHref(next.id)}>
              {chapterLabel(next)}
              <ChevronRight className="h-4 w-4" />
            </Link>
          </Button>
        ) : (
          <Button asChild variant="secondary">
            <Link href={folderLink}>Revenir au dossier</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Une tâche en cours au-dessus des pages : rendu des pages traduites ou archive .cbz. */
function StatusLine({
  tone,
  text,
  ratio,
  actionLabel,
  onAction,
  onDismiss,
}: {
  tone: "running" | "info" | "error";
  text: string;
  ratio?: number;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 border-b bg-background px-3 py-2" role="status">
      {tone === "running" && <Orb size="sm" state="weaving" className="shrink-0 text-primary" />}
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className={cn("min-w-0 text-sm", tone === "running" ? "truncate font-medium tabular-nums" : "break-words", tone === "error" ? "text-destructive" : tone === "info" && "text-muted-foreground")} title={text}>
          {text}
        </p>
        {ratio !== undefined && <Progress value={Math.round(ratio * 100)} aria-label={text} className="h-1" />}
      </div>
      {actionLabel && onAction && (
        <Button variant="outline" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
      {onDismiss && (
        <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Fermer" title="Fermer">
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
