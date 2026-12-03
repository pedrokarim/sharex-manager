"use client";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { TranslationState, TranslationTone } from "../../lib/library-helpers";

/** Vert quand c'est fini, rouge tant que ça ne l'est pas, neutre quand il n'y a rien à traduire. */
const TEXT: Record<TranslationTone, string> = {
  done: "text-emerald-700 dark:text-emerald-400",
  pending: "text-red-700 dark:text-red-400",
  idle: "text-muted-foreground",
};

const BAR: Record<TranslationTone, string> = {
  done: "bg-emerald-500/20 [&>[data-slot=progress-indicator]]:bg-emerald-500",
  pending: "bg-red-500/15 [&>[data-slot=progress-indicator]]:bg-red-500",
  idle: "",
};

/** « 9 sur 12 zones traduites », dans la couleur de son état. */
export function TranslationText({ state, className }: { state: TranslationState; className?: string }) {
  return (
    <p className={cn("truncate text-xs font-medium tabular-nums", TEXT[state.tone], className)} title={state.text}>
      {state.text}
    </p>
  );
}

/** La barre des zones traduites, et son texte dessous. */
export function TranslationProgress({ state, label }: { state: TranslationState; label: string }) {
  return (
    <>
      <Progress value={Math.round(state.ratio * 100)} aria-label={`Traduction de ${label} : ${state.text}`} className={cn("h-1.5", BAR[state.tone])} />
      <TranslationText state={state} />
    </>
  );
}
