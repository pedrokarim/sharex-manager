"use client";

import { Orb } from "@/components/loading";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { ScanActivity } from "../../lib/chapter-jobs";

const NAMES = { analyze: "Analyse", translate: "Traduction", voice: "Voix" } as const;

/** « Traduction en cours », « Analyse : arrêt demandé ». */
export function activityTitle(activity: ScanActivity): string {
  const name = NAMES[activity.kind];
  return activity.stopping ? `${name} : arrêt demandé` : `${name} en cours`;
}

/** « 3 sur 49 pages ». */
export function activityCount(activity: ScanActivity): string {
  return `${activity.settled} sur ${activity.total} ${activity.total < 2 ? "page" : "pages"}`;
}

/**
 * Une ligne qui dit qu'un traitement tourne : l'orbe animée, ce qui tourne et
 * où il en est. Pour un dossier, plusieurs chapitres se résument en un compte.
 */
export function ActivityLine({ activities, className }: { activities: ScanActivity[]; className?: string }) {
  if (activities.length === 0) return null;
  const single = activities.length === 1 ? activities[0] : null;
  const text = single ? `${activityTitle(single)} · ${activityCount(single)}` : `${activities.length} traitements en cours`;
  return (
    <p className={cn("flex min-w-0 items-center gap-1.5 text-xs text-primary", className)} role="status" title={text}>
      <Orb size="sm" state={single?.kind === "analyze" ? "solving" : "weaving"} className="shrink-0" />
      {/* Le reflet passe du texte plein à la couleur du thème : lisible, et visiblement vivant. */}
      <span className="min-w-0 truncate font-medium tabular-nums shimmer [--shimmer-base:var(--foreground)] [--shimmer-highlight:var(--primary)]">{text}</span>
    </p>
  );
}

/** L'avancement d'un traitement, en barre et en texte, à la place de l'avancement du chapitre. */
export function ActivityProgress({ activity, label }: { activity: ScanActivity; label: string }) {
  const value = activity.total > 0 ? Math.round((activity.settled / activity.total) * 100) : 0;
  return (
    <>
      <Progress value={value} aria-label={`${activityTitle(activity)} sur ${label}`} className="h-1.5" />
      <ActivityLine activities={[activity]} />
    </>
  );
}

/**
 * Sur la couverture d'un dossier : ce qui tourne dans ses chapitres, posé sur
 * un fond plein en bas de l'image pour rester lisible sur n'importe quelle
 * couverture, avec l'avancement d'ensemble.
 */
export function ActivityOverlay({ activities }: { activities: ScanActivity[] }) {
  if (activities.length === 0) return null;
  const single = activities.length === 1 ? activities[0] : null;
  const settled = activities.reduce((sum, entry) => sum + entry.settled, 0);
  const total = activities.reduce((sum, entry) => sum + entry.total, 0);
  const text = single ? `${NAMES[single.kind]} · ${single.settled}/${single.total}` : `${activities.length} en cours`;
  const full = single ? `${activityTitle(single)} · ${activityCount(single)}` : `${activities.length} traitements en cours`;
  return (
    <div className="absolute inset-x-1.5 bottom-1.5 grid gap-1.5 rounded-md border bg-background/95 px-2 py-1.5 shadow-sm" role="status" title={full}>
      <p className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
        <Orb size="sm" state={single?.kind === "analyze" ? "solving" : "weaving"} className="shrink-0 text-primary" />
        <span className="min-w-0 truncate tabular-nums shimmer [--shimmer-base:var(--foreground)] [--shimmer-highlight:var(--primary)]">{text}</span>
      </p>
      <Progress value={total > 0 ? Math.round((settled / total) * 100) : 0} aria-label={full} className="h-1" />
    </div>
  );
}
