"use client";

import { Orb } from "@/components/loading";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { ScanActivity } from "../../lib/chapter-jobs";

const NAMES = { analyze: "Analyse", translate: "Traduction" } as const;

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
      <Orb size="xs" state={single?.kind === "analyze" ? "solving" : "weaving"} className="shrink-0" />
      <span className="min-w-0 truncate font-medium tabular-nums shimmer">{text}</span>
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
