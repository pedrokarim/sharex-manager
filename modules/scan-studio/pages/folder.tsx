"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, MotionConfig, Reorder, useDragControls } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  BookA,
  BookOpen,
  BookOpenText,
  Eye,
  FileArchive,
  FileStack,
  FolderOpen,
  GripVertical,
  Languages,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  ScanText,
  Settings2,
  Square,
  Trash2,
  ImageDown,
} from "lucide-react";
import { toast } from "sonner";
import { ActionStatus, useFeedback, type FeedbackState } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ActiveBeam } from "@/components/motion/active-beam";
import { ActivityLine, ActivityProgress, activityTitle } from "../components/library/activity-line";
import { TranslationProgress, TranslationText } from "../components/library/translation-progress";
import { buildChapterArchive, describeArchive, saveBlob } from "../components/library/archive-export";
import { FolderBatchDialog, type FolderBatchAction } from "../components/library/folder-batch-dialog";
import { GlossaryDialog } from "../components/library/glossary-dialog";
import { ChapterDialog, ConfirmDeleteDialog } from "../components/library/library-dialogs";
import { ChapterListSkeleton, LibraryNotice } from "../components/library/library-states";
import { ObjectContextMenu, ObjectMenuButton, type MenuEntry } from "../components/library/object-menu";
import { SettingsDialog } from "../components/library/settings-dialog";
import { useDialogTarget } from "../components/library/use-dialog-target";
import { VisibilityDialog } from "../components/library/visibility-dialog";
import { ModuleShell } from "../components/module-shell";
import { analysisBlocker, analyzePages } from "../lib/analysis";
import { stopActivity, useScanActivity, type ScanActivity } from "../lib/chapter-jobs";
import { api } from "../lib/client";
import {
  LIBRARY_PATH,
  chapterHref,
  chapterLabel,
  readerHref,
  countLabel,
  pagesLabel,
  errorMessage,
  moveItem,
  orderByIds,
  chapterTranslation,
  sameOrder,
  settingsSummary,
  suggestNextNumber,
  visibilityLabel,
} from "../lib/library-helpers";
import { isId, type ChapterSettings, type ChapterSummary, type ChapterVisibility, type FolderView, type GlossaryEntry } from "../lib/types";

/** Dossiers déjà vus : on les réaffiche tout de suite, puis on les rafraîchit. */
const snapshots = new Map<string, FolderView>();

type ChapterRequest = { mode: "create" } | { mode: "rename"; chapter: ChapterSummary };

export default function FolderPage() {
  const id = useSearchParams().get("id");
  if (!isId(id)) {
    return (
      <ModuleShell>
        <LibraryNotice icon={FolderOpen} title="Dossier introuvable" text="L’adresse ne désigne aucun dossier de la bibliothèque.">
          <Button asChild variant="outline" size="sm">
            <Link href={LIBRARY_PATH}>Revenir à la bibliothèque</Link>
          </Button>
        </LibraryNotice>
      </ModuleShell>
    );
  }
  return <FolderChapters key={id} folderId={id} />;
}

function FolderChapters({ folderId }: { folderId: string }) {
  const router = useRouter();
  const [view, setView] = useState<FolderView | null>(snapshots.get(folderId) ?? null);
  const [failed, setFailed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const editing = useDialogTarget<ChapterRequest>();
  const deleting = useDialogTarget<ChapterSummary>();
  const sharing = useDialogTarget<ChapterSummary>();
  // Un lot ne part que de sa fenêtre, ouverte d'un clic sur l'une des trois actions.
  const [batch, setBatch] = useState<FolderBatchAction | null>(null);
  const [defaultVisibilityOpen, setDefaultVisibilityOpen] = useState(false);
  /** Ordre connu du serveur : un glisser qui ne change rien n'envoie rien. */
  const savedOrder = useRef<string[]>([]);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  // Retours sur place : sur la ligne de résumé de la liste pour ce qui touche tout le dossier
  // (ordre, glossaire, visibilité des nouveaux chapitres), sur la ligne d'un chapitre pour son échec.
  const listFeedback = useFeedback({ successDuration: 4000 });
  const rowFeedback = useFeedback();
  const [rowTarget, setRowTarget] = useState<string | null>(null);

  const store = useCallback(
    (next: FolderView) => {
      const ordered = { ...next, chapters: orderByIds(next.chapters, next.folder.chapterIds) };
      savedOrder.current = ordered.chapters.map((chapter) => chapter.id);
      snapshots.set(folderId, ordered);
      setView(ordered);
    },
    [folderId]
  );

  const refresh = useCallback(async () => {
    try {
      store(await api.getFolder(folderId));
      setFailed(false);
    } catch (error) {
      setFailed(true);
      // Sans liste affichée, la page dit elle-même que le dossier est indisponible. Une liste déjà là,
      // relue en fond après un changement, n'a pas d'autre endroit pour dire qu'elle n'est plus à jour.
      if (snapshots.has(folderId)) toast.error(errorMessage(error, "Le dossier n’a pas pu être relu : la liste n’est peut-être pas à jour."));
    }
  }, [folderId, store]);

  // Ce qui tourne sur les chapitres, où que ce soit lancé. Un traitement qui
  // finit change l'avancement de son chapitre : la liste est relue.
  const activity = useScanActivity();
  const runningKey = activity.map((entry) => entry.chapterId).sort().join(",");
  const previousRunning = useRef(runningKey);
  useEffect(() => {
    const before = previousRunning.current.split(",").filter(Boolean);
    previousRunning.current = runningKey;
    if (before.some((id) => !runningKey.split(",").includes(id))) void refresh();
  }, [runningKey, refresh]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Montre le nouvel ordre tout de suite ; l'envoi se fait à la fin du geste. */
  const showOrder = (ids: string[]) => {
    setView((previous) => previous && { ...previous, chapters: orderByIds(previous.chapters, ids) });
  };

  const commitOrder = async (ids: string[]) => {
    if (sameOrder(ids, savedOrder.current)) return;
    listFeedback.clear();
    try {
      await api.reorderChapters(folderId, ids);
      savedOrder.current = ids;
    } catch (error) {
      listFeedback.error(errorMessage(error, "Le nouvel ordre n’a pas pu être enregistré : la liste reprend l’ordre précédent."));
      void refresh();
    }
  };

  const moveChapter = (chapterId: string, offset: number) => {
    const ids = (viewRef.current?.chapters ?? []).map((chapter) => chapter.id);
    const from = ids.indexOf(chapterId);
    const next = moveItem(ids, from, from + offset);
    showOrder(next);
    void commitOrder(next);
  };

  const createChapter = async (input: { number: string; title?: string }) => {
    const chapter = await api.createChapter(folderId, input);
    void refresh();
    router.push(chapterHref(chapter.id));
  };

  const renameChapter = async (chapter: ChapterSummary, input: { number: string; title?: string }) => {
    // Un titre vidé doit s'effacer : on envoie la chaîne vide plutôt que rien.
    await api.updateChapter(chapter.id, { number: input.number, title: input.title ?? "" });
    await refresh();
  };

  // La ligne disparaît : c'est le retour ; un échec s'affiche sur elle.
  const deleteChapter = async (chapter: ChapterSummary) => {
    rowFeedback.clear();
    try {
      await api.deleteChapter(chapter.id);
      setView((previous) => previous && { ...previous, chapters: previous.chapters.filter((entry) => entry.id !== chapter.id) });
      void refresh();
    } catch (error) {
      setRowTarget(chapter.id);
      rowFeedback.error(errorMessage(error, "Le chapitre n’a pas pu être supprimé. Réessayez."));
    }
  };

  // La ligne de résumé (« par défaut, … ») reprend aussitôt les nouveaux réglages.
  const saveDefaults = async (defaults: ChapterSettings) => {
    await api.updateFolder(folderId, { defaults });
    await refresh();
  };

  const saveGlossary = async (glossary: GlossaryEntry[]) => {
    const folder = await api.updateFolder(folderId, { glossary });
    // Le glossaire rendu par le serveur fait foi : il l'a nettoyé à son tour.
    setView((previous) => {
      if (!previous) return previous;
      const next = { ...previous, folder: { ...previous.folder, glossary: folder.glossary, updatedAt: folder.updatedAt } };
      snapshots.set(folderId, next);
      return next;
    });
    // Le glossaire ne se voit pas sur la page : la ligne de résumé confirme, un instant.
    listFeedback.success("Glossaire enregistré");
  };

  const saveDefaultVisibility = async (defaultVisibility: ChapterVisibility) => {
    await api.updateFolder(folderId, { defaultVisibility });
    listFeedback.success("Visibilité des nouveaux chapitres enregistrée");
    await refresh();
  };

  // La ligne du chapitre affiche sa nouvelle visibilité ; publier laisse la fenêtre ouverte sur l'adresse.
  const saveVisibility = async (chapter: ChapterSummary, visibility: ChapterVisibility) => {
    await api.setChapterVisibility(chapter.id, visibility);
    await refresh();
  };

  /** Archive `.cbz` d'un chapitre : toutes ses pages, les traduites rendues d'abord si besoin. */
  const exportArchive = async (chapter: ChapterSummary) => {
    const label = chapterLabel(chapter);
    const pending = toast.loading(`${label} : préparation de l’archive…`);
    try {
      const archive = await buildChapterArchive(await api.getChapter(chapter.id), {
        onProgress: (step) => toast.loading(`${label} · ${step}…`, { id: pending }),
      });
      saveBlob(archive.blob, archive.fileName);
      toast.success(`${label} : ${describeArchive(archive)}`, { id: pending });
    } catch (error) {
      toast.error(errorMessage(error, "Export de l’archive impossible."), { id: pending });
    }
  };

  const chapters = view?.chapters ?? [];
  const pageCount = chapters.reduce((sum, chapter) => sum + chapter.pageCount, 0);
  // La fenêtre de visibilité suit la liste : après un changement, elle montre l'adresse neuve.
  const shared = sharing.target ? (chapters.find((chapter) => chapter.id === sharing.target?.id) ?? sharing.target) : null;
  const renaming = editing.target?.mode === "rename" ? editing.target.chapter : null;
  const doomed = deleting.target;

  return (
    <MotionConfig reducedMotion="user">
      <ModuleShell
        crumbs={view ? [{ label: view.folder.name }] : []}
        actions={
          <>
            <Button variant="outline" className="gap-2" disabled={!view} onClick={() => setGlossaryOpen(true)}>
              <BookA className="h-4 w-4" />
              Glossaire
            </Button>
            <Button variant="outline" className="gap-2" disabled={!view} onClick={() => setSettingsOpen(true)}>
              <Settings2 className="h-4 w-4" />
              Réglages du dossier
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="gap-2" disabled={!view || chapters.length === 0}>
                  <ListChecks className="h-4 w-4" />
                  Tout le dossier
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuItem onClick={() => setBatch("analyze")}>
                  <ScanText aria-hidden />
                  Analyser tous les chapitres…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setBatch("translate")}>
                  <Languages aria-hidden />
                  Traduire tous les chapitres…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setBatch("render")}>
                  <ImageDown aria-hidden />
                  Rendre les pages traduites de tous les chapitres…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setBatch("archive")}>
                  <FileArchive aria-hidden />
                  Exporter en .cbz, une archive par chapitre…
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setDefaultVisibilityOpen(true)}>
                  <Eye aria-hidden />
                  Visibilité des nouveaux chapitres…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button className="gap-2" disabled={!view} onClick={() => editing.show({ mode: "create" })}>
              <Plus className="h-4 w-4" />
              Nouveau chapitre
            </Button>
          </>
        }
      >
        {view === null ? (
          failed ? (
            <LibraryNotice icon={FolderOpen} title="Dossier indisponible" text="Ce dossier n’a pas pu être chargé. Il a peut-être été supprimé.">
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="gap-2" onClick={() => void refresh()}>
                  <RefreshCw className="h-4 w-4" />
                  Réessayer
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href={LIBRARY_PATH}>Revenir à la bibliothèque</Link>
                </Button>
              </div>
            </LibraryNotice>
          ) : (
            <ChapterListSkeleton />
          )
        ) : chapters.length === 0 ? (
          <LibraryNotice
            icon={FileStack}
            title="Aucun chapitre pour l’instant"
            text="Créez le premier chapitre de ce dossier, puis déposez-y ses pages. Il reprendra les réglages du dossier."
          >
            <Button className="gap-2" onClick={() => editing.show({ mode: "create" })}>
              <Plus className="h-4 w-4" />
              Nouveau chapitre
            </Button>
          </LibraryNotice>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="min-w-0 text-sm text-muted-foreground tabular-nums">
                {countLabel(chapters.length, "chapitre", "chapitres")}, {countLabel(pageCount, "page", "pages")} · par défaut, {settingsSummary(view.folder.defaults)}
              </p>
              <ActionStatus state={listFeedback.state} />
            </div>
            <Reorder.Group as="ol" axis="y" values={chapters.map((chapter) => chapter.id)} onReorder={showOrder} className="flex flex-col">
              <AnimatePresence initial={false}>
                {chapters.map((chapter, index) => (
                  <ChapterRow
                    key={chapter.id}
                    chapter={chapter}
                    first={index === 0}
                    last={index === chapters.length - 1}
                    onDrop={() => void commitOrder((viewRef.current?.chapters ?? []).map((entry) => entry.id))}
                    onMove={(offset) => moveChapter(chapter.id, offset)}
                    onRename={() => editing.show({ mode: "rename", chapter })}
                    onDelete={() => deleting.show(chapter)}
                    onShare={() => sharing.show(chapter)}
                    onArchive={() => void exportArchive(chapter)}
                    status={rowTarget === chapter.id ? rowFeedback.state : null}
                    activity={activity.find((entry) => entry.chapterId === chapter.id)}
                  />
                ))}
              </AnimatePresence>
            </Reorder.Group>
          </div>
        )}
      </ModuleShell>

      <ChapterDialog
        open={editing.open}
        onOpenChange={editing.onOpenChange}
        title={renaming ? "Renommer le chapitre" : "Nouveau chapitre"}
        description={
          renaming
            ? "Le numéro est libre : « 12 », « 12.5 » ou « Extra ». L’ordre de la liste ne change pas."
            : "Le numéro est libre : « 12 », « 12.5 » ou « Extra ». Le chapitre reprend les réglages du dossier."
        }
        initialNumber={renaming ? renaming.number : suggestNextNumber(chapters.map((chapter) => chapter.number))}
        initialTitle={renaming?.title ?? ""}
        submitLabel={renaming ? "Renommer" : "Créer le chapitre"}
        onSubmit={(input) => (renaming ? renameChapter(renaming, input) : createChapter(input))}
      />

      <ConfirmDeleteDialog
        open={deleting.open}
        onOpenChange={deleting.onOpenChange}
        title={`Supprimer ${doomed ? chapterLabel(doomed) : "le chapitre"} ?`}
        description={
          doomed
            ? `Le chapitre et ses ${countLabel(doomed.pageCount, "page", "pages")} seront supprimés, avec les images d’origine, les zones tracées, les traductions et les exports. C’est définitif.`
            : ""
        }
        onConfirm={() => doomed && void deleteChapter(doomed)}
      />

      {view && (
        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          title="Réglages du dossier"
          description="Ces réglages sont proposés à chaque nouveau chapitre du dossier. Les chapitres existants gardent les leurs."
          value={view.folder.defaults}
          onSave={saveDefaults}
        />
      )}

      {view && (
        <GlossaryDialog open={glossaryOpen} onOpenChange={setGlossaryOpen} folderName={view.folder.name} value={view.folder.glossary} onSave={saveGlossary} />
      )}

      {view && (
        <VisibilityDialog
          open={defaultVisibilityOpen}
          onOpenChange={setDefaultVisibilityOpen}
          title="Visibilité des nouveaux chapitres"
          description="La visibilité que reçoit chaque chapitre créé dans ce dossier. Privé par défaut."
          value={view.folder.defaultVisibility ?? "private"}
          onSave={saveDefaultVisibility}
        />
      )}

      <VisibilityDialog
        open={sharing.open}
        onOpenChange={sharing.onOpenChange}
        title={`Visibilité de ${shared ? chapterLabel(shared) : "ce chapitre"}`}
        description="Qui peut lire ce chapitre. Rien ne devient public sans le bouton de cette fenêtre."
        value={shared?.visibility ?? "private"}
        publishablePages={shared?.publishablePages ?? 0}
        publicPath={shared?.publicPath}
        onSave={(visibility) => (shared ? saveVisibility(shared, visibility) : Promise.resolve())}
      />

      <FolderBatchDialog
        action={batch}
        onClose={() => setBatch(null)}
        chapters={chapters}
        analyze={analyzePages}
        analysisBlocker={analysisBlocker}
        onChanged={() => void refresh()}
      />
    </MotionConfig>
  );
}

interface ChapterRowProps {
  chapter: ChapterSummary;
  first: boolean;
  last: boolean;
  /** Fin d'un glisser : l'ordre affiché part au serveur. */
  onDrop: () => void;
  onMove: (offset: number) => void;
  onRename: () => void;
  onDelete: () => void;
  /** Ouvre la fenêtre de visibilité du chapitre. */
  onShare: () => void;
  /** Télécharge l'archive `.cbz` du chapitre. */
  onArchive: () => void;
  /** Échec d'une action sur ce chapitre : il prend la place de la ligne de décompte. */
  status: FeedbackState | null;
  /** Analyse ou traduction en cours sur ce chapitre. */
  activity?: ScanActivity;
}

function ChapterRow({ chapter, first, last, onDrop, onMove, onRename, onDelete, onShare, onArchive, status, activity }: ChapterRowProps) {
  const controls = useDragControls();
  const href = chapterHref(chapter.id);
  const label = chapterLabel(chapter);
  const translation = chapterTranslation(chapter);

  /** Les mêmes entrées derrière « … » et au clic droit. */
  const entries: MenuEntry[] = [
    { key: "open", label: "Ouvrir", icon: BookOpenText, href },
    { key: "read", label: "Lire", icon: BookOpen, href: readerHref(chapter.id) },
    { key: "rename", label: "Renommer", icon: Pencil, onSelect: onRename },
    ...(activity ? [{ key: "stop", label: activity.stopping ? "Arrêt demandé" : `Arrêter : ${activityTitle(activity).toLowerCase()}`, icon: Square, onSelect: () => stopActivity(activity), disabled: activity.stopping }] : []),
    { key: "share", label: "Visibilité…", icon: Eye, onSelect: onShare, separatorBefore: true },
    { key: "archive", label: "Exporter en .cbz", icon: FileArchive, onSelect: onArchive, disabled: chapter.pageCount === 0 },
    { key: "up", label: "Monter", icon: ArrowUp, onSelect: () => onMove(-1), disabled: first, separatorBefore: true },
    { key: "down", label: "Descendre", icon: ArrowDown, onSelect: () => onMove(1), disabled: last },
    { key: "delete", label: "Supprimer", icon: Trash2, onSelect: onDelete, destructive: true, separatorBefore: true },
  ];

  return (
    <Reorder.Item
      as="li"
      value={chapter.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.18 }}
      className="relative list-none overflow-hidden rounded-lg bg-background"
    >
      <ActiveBeam active={Boolean(activity)}>
        <ObjectContextMenu entries={entries}>
          <div className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/50 sm:gap-4">
            <button
              type="button"
              onPointerDown={(event) => controls.start(event)}
              aria-label={`Glisser pour déplacer ${label}`}
              title="Glisser pour réordonner"
              className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 hover:text-foreground active:cursor-grabbing"
            >
              <GripVertical className="h-4 w-4" />
            </button>
            <Link href={href} tabIndex={-1} aria-hidden className="relative block h-16 w-12 shrink-0 overflow-hidden rounded-md border bg-muted">
              {chapter.cover ? (
                // eslint-disable-next-line @next/next/no-img-element -- vignette servie par le module, avec la session
                <img src={chapter.cover} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover object-top" />
              ) : (
                <BookOpenText className="absolute inset-0 m-auto h-4 w-4 text-muted-foreground/50" />
              )}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={href} className="block truncate text-sm font-medium hover:underline">
                {label}
                {chapter.title && <span className="font-normal text-muted-foreground"> · {chapter.title}</span>}
              </Link>
              {status ? (
                <ActionStatus state={status} className="flex max-w-full" />
              ) : activity ? (
                <>
                  <p className="hidden truncate text-xs text-muted-foreground tabular-nums md:block">{pagesLabel(chapter.pageCount, chapter.excluded)}</p>
                  <ActivityLine activities={[activity]} className="md:hidden" onStop={() => stopActivity(activity)} />
                </>
              ) : (
                <>
                  <p className="truncate text-xs text-muted-foreground tabular-nums">
                    {pagesLabel(chapter.pageCount, chapter.excluded)}
                    {chapter.visibility && chapter.visibility !== "private" && ` · ${visibilityLabel(chapter.visibility).toLowerCase()}`}
                  </p>
                  <TranslationText state={translation} className="md:hidden" />
                </>
              )}
            </div>
            <div className="hidden w-56 shrink-0 flex-col gap-1.5 md:flex">
              {activity ? (
                <ActivityProgress activity={activity} label={label} onStop={() => stopActivity(activity)} />
              ) : (
                <TranslationProgress state={translation} label={label} />
              )}
            </div>
            <ObjectMenuButton entries={entries} label={`Actions de ${label}`} />
          </div>
        </ObjectContextMenu>
      </ActiveBeam>
    </Reorder.Item>
  );
}
