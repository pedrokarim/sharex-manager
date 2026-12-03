"use client";

import { useEffect, useMemo, useState } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { FormStatus, useFeedback } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { startTranslationJob } from "../../lib/chapter-jobs";
import { api } from "../../lib/client";
import { countLabel, errorMessage, formatNumber } from "../../lib/library-helpers";
import type { ChapterTranslationPlan } from "../../lib/server/ai/chapter-translation";
import type { PageSummary } from "../../lib/types";
import { PagePicker } from "./page-picker";

interface TranslateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapterId: string;
  /** Toutes les pages du chapitre, dans l'ordre de lecture : leur rang donne leur numéro. */
  pages: PageSummary[];
}

/** Attente après le dernier clic sur une vignette avant de refaire l'aperçu. */
const PLAN_DELAY_MS = 350;

/**
 * « Traduire » un chapitre : on choisit les pages, la fenêtre dit ce que la
 * traduction fera (zones, appels à l'IA connectée), puis elle part sur le
 * serveur. Rien ne part avant le clic sur « Traduire ». La fenêtre se ferme
 * aussitôt : la planche du chapitre et l'indicateur de l'en-tête montrent
 * l'avancement, même depuis une autre fenêtre.
 */
export function TranslateDialog({ open, onOpenChange, chapterId, pages }: TranslateDialogProps) {
  // Les pages « laissées telles quelles » ne se traduisent pas : elles ne sont pas proposées.
  const candidates = useMemo(() => pages.map((page, index) => ({ page, number: index + 1 })).filter((entry) => !entry.page.skipped), [pages]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [retranslate, setRetranslate] = useState(false);
  const [thenVoices, setThenVoices] = useState(false);
  const [plan, setPlan] = useState<ChapterTranslationPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // Le refus de lancer s'affiche dans la fenêtre, au-dessus du bouton.
  const feedback = useFeedback();

  /** Les pages cochées, dans l'ordre de lecture. */
  const selectedIds = useMemo(() => candidates.filter((entry) => selected.has(entry.page.id)).map((entry) => entry.page.id), [candidates, selected]);
  const selectionKey = selectedIds.join(",");

  // Ouverture : on repart de zéro, tout est coché.
  useEffect(() => {
    if (!open) return;
    setSelected(new Set(candidates.map((entry) => entry.page.id)));
    setRetranslate(false);
    setPlan(null);
    setPlanError(null);
    feedback.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- à l'ouverture seulement
  }, [open]);

  // Aperçu : le serveur lit les pages cochées et dit ce que la traduction ferait. Rien ne part.
  useEffect(() => {
    if (!open) return;
    const ids = selectionKey === "" ? [] : selectionKey.split(",");
    if (ids.length === 0) {
      setPlan(null);
      setPlanning(false);
      return;
    }
    let cancelled = false;
    setPlanning(true);
    setPlanError(null);
    const timer = setTimeout(() => {
      api
        .planChapterTranslation(chapterId, ids, { retranslate })
        .then((next) => {
          if (!cancelled) setPlan(next);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setPlan(null);
          const message = errorMessage(error, "L’aperçu n’a pas pu être fait.");
          setPlanError(/[.!?…]$/.test(message) ? message : `${message}.`);
        })
        .finally(() => {
          if (!cancelled) setPlanning(false);
        });
    }, PLAN_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, selectionKey, retranslate, chapterId]);

  const nothingToDo = plan !== null && plan.zones === 0;
  const toAi = plan ? plan.zones - plan.fromFolder : 0;
  const noModel = plan !== null && toAi > 0 && !plan.model;

  const start = async () => {
    if (!plan || plan.zones === 0 || starting) return;
    setStarting(true);
    try {
      await startTranslationJob(chapterId, selectedIds, { retranslate, thenVoices });
      // La planche montre aussitôt où en est chaque page : pas d'autre message au lancement.
      onOpenChange(false);
    } catch (error) {
      feedback.error(errorMessage(error, "La traduction n’a pas pu être lancée."));
    } finally {
      setStarting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Traduire le chapitre</DialogTitle>
          <DialogDescription>Choisissez les pages. Voici ce que la traduction fera : rien ne part tant que vous n’avez pas confirmé.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          {candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune page à traduire dans ce chapitre.</p>
          ) : (
            <PagePicker pages={candidates} selected={selected} onChange={setSelected} purpose="à traduire" />
          )}

          {selected.size === 0 ? (
            <p className="text-sm text-muted-foreground">Cochez au moins une page.</p>
          ) : plan === null ? (
            planning ? (
              <div className="grid gap-2" aria-busy="true" aria-label="Aperçu en cours">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-4 w-full max-w-sm" />
                <Skeleton className="h-4 w-full max-w-xs" />
              </div>
            ) : (
              <FormStatus
                state={{
                  tone: "error",
                  message: `${planError ?? "L’aperçu n’a pas pu être fait."} Cochez ou décochez une page pour le relancer, ou fermez cette fenêtre et réessayez.`,
                  id: 0,
                }}
              />
            )
          ) : nothingToDo ? (
            <p className={planning ? "text-sm opacity-60 transition-opacity" : "text-sm transition-opacity"}>
              Aucune zone à traduire dans les pages cochées.{" "}
              <span className="text-muted-foreground">
                Les zones sans texte lu, les onomatopées, le texte du décor et les traductions corrigées ou validées ne partent jamais.
              </span>
            </p>
          ) : (
            <div className={planning ? "grid gap-3 opacity-60 transition-opacity" : "grid gap-3 transition-opacity"} aria-busy={planning}>
              <p className="text-sm tabular-nums">
                {countLabel(plan.zones, "zone", "zones")} sur {countLabel(plan.pages, "page", "pages")}
                {plan.fromFolder > 0 ? <span className="text-muted-foreground"> · {formatNumber(plan.fromFolder)} déjà connues du glossaire ou de la mémoire</span> : null}
              </p>
              {toAi === 0 ? (
                <p className="text-sm">Le glossaire et la mémoire du dossier suffisent : aucun appel à l’IA.</p>
              ) : plan.model ? (
                <p className="text-sm leading-6 tabular-nums">
                  <span className="font-medium">{formatNumber(toAi)}</span> {toAi < 2 ? "zone part" : "zones partent"} chez <span className="font-medium">{plan.model}</span>, regroupées en{" "}
                  {plan.batches < 2 ? "un appel." : `${countLabel(plan.batches, "appel", "appels")}, deux à la fois.`}
                </p>
              ) : null}
              {noModel ? (
                <p className="flex items-start gap-2 text-sm text-destructive">
                  <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0 break-words">L’IA connectée n’est pas disponible : {plan.reason}</span>
                </p>
              ) : (
                <p className="flex items-start gap-2 text-sm text-muted-foreground">
                  <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Seul le texte lu dans les bulles part chez l’IA ; les images des pages restent sur ce serveur. Chaque réponse est vérifiée zone par zone, et
                    une zone refusée est redemandée. La traduction tourne sur le serveur : vous pouvez fermer cet onglet.
                  </span>
                </p>
              )}
              {plan.unreadable > 0 && (
                <p className="text-sm text-destructive">
                  {plan.unreadable < 2 ? "Une page n’a pas pu être lue" : `${plan.unreadable} pages n’ont pas pu être lues`} et ne fait pas partie du lot.
                </p>
              )}
            </div>
          )}

          <div className="flex items-start justify-between gap-4">
            <Label htmlFor="scan-studio-retranslate" className="flex flex-col items-start gap-0.5 font-normal">
              <span className="font-medium">Reprendre aussi les zones déjà proposées</span>
              <span className="text-xs leading-snug text-muted-foreground">
                L’ancienne proposition reste dans l’historique de la zone. Les traductions corrigées à la main ou validées ne sont jamais reprises.
              </span>
            </Label>
            <Switch id="scan-studio-retranslate" checked={retranslate} onCheckedChange={setRetranslate} />
          </div>

          <div className="flex items-start justify-between gap-4">
            <Label htmlFor="scan-studio-then-voices" className="flex flex-col items-start gap-0.5 font-normal">
              <span className="font-medium">Générer les voix ensuite</span>
              <span className="text-xs leading-snug text-muted-foreground">
                Une fois la traduction finie, chaque bulle traduite reçoit sa voix de synthèse, avec les voix du dossier. Rien ne part si la traduction est arrêtée.
              </span>
            </Label>
            <Switch id="scan-studio-then-voices" checked={thenVoices} onCheckedChange={setThenVoices} />
          </div>
        </div>

        <div>
          <FormStatus state={feedback.state} className="pb-4" />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="button" disabled={planning || starting || plan === null || nothingToDo || noModel} onClick={() => void start()}>
              {plan && plan.pages > 0 ? `Traduire ${countLabel(plan.pages, "page", "pages")}` : "Traduire"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
