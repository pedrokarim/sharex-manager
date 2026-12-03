"use client";

import { useEffect, useMemo, useState } from "react";
import { TriangleAlert, Users } from "lucide-react";
import { FormStatus, useFeedback } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useVoices } from "@/modules/clip-studio/components/voice-picker";
import { voiceSourceOf, VOICE_SOURCE_LABELS } from "@/modules/clip-studio/lib/voice-settings";
import { startVoiceJob } from "../../lib/chapter-jobs";
import { api } from "../../lib/client";
import { countLabel, errorMessage, formatNumber } from "../../lib/library-helpers";
import type { ChapterVoicesPlan } from "../../lib/server/voices";
import type { PageSummary, VoiceCast } from "../../lib/types";
import { PagePicker } from "../library/page-picker";
import { CastDialog } from "./cast-dialog";

const PLAN_DELAY_MS = 350;

/** Ce que coûte une source de voix, en quelques mots. */
const SOURCE_COSTS: Record<string, string> = {
  piper: "gratuite, calculée sur ce serveur",
  edge: "gratuite, texte envoyé à Microsoft",
  azure: "comptée dans le quota Azure du mois",
  openai: "payée à l’usage sur le compte OpenAI",
  google: "payée à l’usage sur Google Cloud",
  elevenlabs: "comptée sur l’abonnement ElevenLabs",
};

interface VoicesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapterId: string;
  pages: PageSummary[];
  folder: { id: string; cast?: VoiceCast };
  language: string;
  /** Les voix du dossier ont changé (fenêtre « Voix du dossier »). */
  onCastSaved: (cast: VoiceCast) => void;
}

/**
 * « Voix » d'un chapitre : on choisit les pages, la fenêtre dit ce que la
 * génération fera (zones, voix déjà prêtes, caractères envoyés et à qui),
 * puis elle part sur le serveur. Les voix du dossier se règlent d'ici.
 */
export function VoicesDialog({ open, onOpenChange, chapterId, pages, folder, language, onCastSaved }: VoicesDialogProps) {
  const candidates = useMemo(() => pages.map((page, index) => ({ page, number: index + 1 })).filter((entry) => !entry.page.skipped), [pages]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [redo, setRedo] = useState(false);
  const [plan, setPlan] = useState<ChapterVoicesPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [castOpen, setCastOpen] = useState(false);
  const [castVersion, setCastVersion] = useState(0);
  const feedback = useFeedback();
  const { info } = useVoices();

  const selectedIds = useMemo(() => candidates.filter((entry) => selected.has(entry.page.id)).map((entry) => entry.page.id), [candidates, selected]);
  const selectionKey = selectedIds.join(",");

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(candidates.map((entry) => entry.page.id)));
    setRedo(false);
    setPlan(null);
    setPlanError(null);
    feedback.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- à l'ouverture seulement
  }, [open]);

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
        .planChapterVoices(chapterId, ids, { redo })
        .then((next) => !cancelled && setPlan(next))
        .catch((error: unknown) => {
          if (cancelled) return;
          setPlan(null);
          setPlanError(errorMessage(error, "L’aperçu n’a pas pu être fait."));
        })
        .finally(() => !cancelled && setPlanning(false));
    }, PLAN_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, selectionKey, redo, chapterId, castVersion]);

  const unavailable = plan?.voices.filter((entry) => !entry.available) ?? [];
  const nothingToDo = plan !== null && plan.toMake === 0;
  const voiceLabel = (id: string) => info?.voices.find((entry) => entry.id === id)?.label ?? id.replace(/^[a-z]+:/, "");

  const start = async () => {
    if (!plan || plan.toMake === 0 || starting) return;
    setStarting(true);
    try {
      await startVoiceJob(chapterId, selectedIds, { redo });
      onOpenChange(false);
    } catch (error) {
      feedback.error(errorMessage(error, "La génération des voix n’a pas pu être lancée."));
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Voix du chapitre</DialogTitle>
            <DialogDescription>
              Chaque bulle traduite reçoit sa voix de synthèse, gardée pour la lecture à voix haute. Une voix déjà faite pour la même phrase n’est jamais redemandée.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
              <p className="min-w-0 text-sm text-muted-foreground">
                {folder.cast ? `${countLabel(folder.cast.characters.length, "personnage", "personnages")} dans la distribution.` : "Voix proposées d’office pour la langue de la traduction."}
              </p>
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => setCastOpen(true)}>
                <Users className="h-4 w-4" />
                Voix du dossier
              </Button>
            </div>

            {candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune page à lire dans ce chapitre.</p>
            ) : (
              <PagePicker pages={candidates} selected={selected} onChange={setSelected} purpose="à lire" />
            )}

            {selected.size === 0 ? (
              <p className="text-sm text-muted-foreground">Cochez au moins une page.</p>
            ) : plan === null ? (
              planning ? (
                <div className="grid gap-2" aria-busy="true" aria-label="Aperçu en cours">
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-4 w-full max-w-sm" />
                </div>
              ) : (
                <FormStatus state={{ tone: "error", message: `${planError ?? "L’aperçu n’a pas pu être fait."} Cochez ou décochez une page pour le relancer.`, id: 0 }} />
              )
            ) : plan.zones === 0 ? (
              <p className="text-sm">
                Aucune bulle traduite dans les pages cochées. <span className="text-muted-foreground">Les onomatopées et le texte du décor ne sont pas lus.</span>
              </p>
            ) : (
              <div className={planning ? "grid gap-3 opacity-60 transition-opacity" : "grid gap-3 transition-opacity"} aria-busy={planning}>
                <p className="text-sm tabular-nums">
                  {countLabel(plan.zones, "bulle à lire", "bulles à lire")} sur {countLabel(plan.pages, "page", "pages")}
                  {plan.ready > 0 && <span className="text-muted-foreground"> · {formatNumber(plan.ready)} déjà avec leur voix</span>}
                </p>
                {nothingToDo ? (
                  <p className="text-sm">Toutes les voix sont prêtes. Cochez « Refaire aussi les voix à jour » pour une nouvelle prise.</p>
                ) : (
                  <>
                    <p className="text-sm tabular-nums">
                      <span className="font-medium">{countLabel(plan.toMake, "voix à faire", "voix à faire")}</span>
                      {plan.fromCache > 0 && <span className="text-muted-foreground">, dont {formatNumber(plan.fromCache)} déjà rangées (rien ne part pour elles)</span>}
                      {plan.characters > 0 && <span className="text-muted-foreground"> · {formatNumber(plan.characters)} caractères</span>}
                    </p>
                    {plan.voices.length > 0 && (
                      <ul className="grid gap-1.5 rounded-md border p-2">
                        {plan.voices.map((entry) => {
                          const source = voiceSourceOf(entry.voice);
                          return (
                            <li key={entry.voice} className="min-w-0 text-sm">
                              <span className="block min-w-0 break-words">
                                <span className="font-medium">{voiceLabel(entry.voice)}</span>
                                <span className="text-muted-foreground">
                                  {" "}
                                  ({VOICE_SOURCE_LABELS[source]}) · {countLabel(entry.zones, "bulle", "bulles")}, {SOURCE_COSTS[source]}
                                </span>
                                {!entry.available && <span className="block text-destructive">Indisponible sur ce serveur : changez-la dans les voix du dossier.</span>}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {unavailable.length > 0 && (
                      <p className="flex items-start gap-2 text-sm text-destructive">
                        <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Une voix choisie n’est pas disponible : ses bulles resteraient sans voix.</span>
                      </p>
                    )}
                    <p className="text-sm text-muted-foreground">La génération tourne sur le serveur : vous pouvez fermer cet onglet.</p>
                  </>
                )}
              </div>
            )}

            <div className="flex items-start justify-between gap-4">
              <Label htmlFor="scan-studio-voices-redo" className="flex flex-col items-start gap-0.5 font-normal">
                <span className="font-medium">Refaire aussi les voix à jour</span>
                <span className="text-xs leading-snug text-muted-foreground">Une nouvelle prise remplace l’ancienne. Une voix locale ne dit jamais deux fois la phrase de la même façon.</span>
              </Label>
              <Switch id="scan-studio-voices-redo" checked={redo} onCheckedChange={setRedo} />
            </div>
          </div>

          <div>
            <FormStatus state={feedback.state} className="pb-4" />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Annuler
              </Button>
              <Button type="button" disabled={planning || starting || plan === null || nothingToDo || (plan.voices.length > 0 && unavailable.length === plan.voices.length)} onClick={() => void start()}>
                {plan && plan.toMake > 0 ? `Générer ${countLabel(plan.toMake, "voix", "voix")}` : "Générer les voix"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      <CastDialog
        open={castOpen}
        onOpenChange={setCastOpen}
        folderId={folder.id}
        cast={folder.cast}
        language={language}
        onSaved={(cast) => {
          onCastSaved(cast);
          setCastVersion((value) => value + 1);
        }}
      />
    </>
  );
}
