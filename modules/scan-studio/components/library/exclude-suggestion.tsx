"use client";

import { ImageOff } from "lucide-react";
import { ActionStatus, type FeedbackState } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { awaitingPageNumbers, numberList } from "../../lib/library-helpers";
import type { PageSummary } from "../../lib/types";

/** Au-delà, ce ne sont plus des couvertures oubliées mais un chapitre à analyser. */
const MAX_SUGGESTED = 6;

/**
 * Quelques pages jamais analysées dans un chapitre analysé ailleurs : le plus
 * souvent la couverture et la page de fin. Elles retiennent l'avancement tant
 * qu'elles ne sont pas exclues ; on propose de le faire ici, d'un clic.
 */
export function ExcludeSuggestion({ pages, onExclude, status }: { pages: PageSummary[]; onExclude: (pageIds: string[]) => void; status: FeedbackState | null }) {
  const awaiting = awaitingPageNumbers(pages);
  const counted = pages.filter((page) => !page.skipped).length;
  if (awaiting.length === 0 || awaiting.length > MAX_SUGGESTED || awaiting.length === counted) return null;
  const one = awaiting.length === 1;
  const numbers = numberList(awaiting.map((entry) => entry.number));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">
        {one ? `La page ${numbers} n’a jamais été analysée.` : `Les pages ${numbers} n’ont jamais été analysées.`} Une couverture ou une page de crédits peut être exclue{" "}: elle
        ne compte plus dans l’avancement et sort telle quelle.
      </p>
      <Button type="button" size="sm" variant="outline" className="gap-2" onClick={() => onExclude(awaiting.map((entry) => entry.id))}>
        <ImageOff className="h-4 w-4" />
        {one ? `Exclure la page ${numbers}` : `Exclure les pages ${numbers}`}
      </Button>
      <ActionStatus state={status} />
    </div>
  );
}
