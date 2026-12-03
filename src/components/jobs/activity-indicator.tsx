"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { Orb } from "@/components/loading/orb";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { dismissJobRequest, stopJobRequest, useActivity } from "@/lib/jobs/client";
import type { JobRecord } from "@/lib/jobs/types";
import { cn } from "@/lib/utils";

/** Une tâche finie reste visible dans l'en-tête pendant ce temps. */
const RECENT_MS = 30 * 60 * 1000;

const isRegistryJob = (job: JobRecord) => job.id.startsWith("job-");

function percentOf(job: JobRecord): number | null {
  const progress = job.progress;
  if (!progress || progress.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((progress.done / progress.total) * 100)));
}

function JobRow({ job }: { job: JobRecord }) {
  const running = job.state === "running";
  const percent = percentOf(job);
  const failed = job.state === "failed" || job.state === "interrupted";
  const detail = running
    ? [job.stopping ? "Arrêt après l’étape en cours…" : job.progress?.label, job.progress && job.progress.total > 0 ? `${job.progress.done} sur ${job.progress.total}` : null].filter(Boolean).join(" · ")
    : (failed ? job.error : null) ?? job.summary ?? (job.state === "cancelled" ? "Arrêtée" : "Terminée");

  return (
    <li className="flex min-w-0 flex-col gap-1.5 rounded-md px-2 py-2 hover:bg-muted/50">
      <div className="flex min-w-0 items-center gap-2">
        {running ? (
          <Orb size="xs" state="working" className="shrink-0 text-primary" />
        ) : failed ? (
          <TriangleAlert aria-hidden className="h-4 w-4 shrink-0 text-destructive" />
        ) : (
          <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={job.title}>
          {job.title}
        </span>
      </div>
      {running && percent !== null ? <Progress value={percent} className="h-1" aria-label={`Avancement : ${percent} %`} /> : null}
      {detail ? <p className={cn("break-words text-xs", failed ? "text-destructive" : "text-muted-foreground")}>{detail}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-1">
        {job.href ? (
          <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
            <Link href={job.href}>Ouvrir</Link>
          </Button>
        ) : null}
        {running && isRegistryJob(job) ? (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={job.stopping} onClick={() => void stopJobRequest(job.id)}>
            Arrêter
          </Button>
        ) : null}
        {!running && isRegistryJob(job) ? (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => void dismissJobRequest(job.id)}>
            Retirer
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Indicateur d'activité de l'en-tête : ce qui tourne sur le serveur, quel que
 * soit le module et la page ouverte. Rien ne s'affiche quand rien ne tourne et
 * que rien n'a fini dans la dernière demi-heure.
 */
export function ActivityIndicator() {
  const { jobs } = useActivity();
  const [open, setOpen] = useState(false);
  const { running, recent } = useMemo(() => {
    const now = Date.now();
    return {
      running: jobs.filter((job) => job.state === "running"),
      recent: jobs.filter((job) => job.state !== "running" && now - (job.finishedAt ?? job.updatedAt) < RECENT_MS),
    };
  }, [jobs]);

  if (running.length === 0 && recent.length === 0) return null;
  const failures = recent.filter((job) => job.state === "failed" || job.state === "interrupted").length;
  const label = running.length > 0 ? `${running.length} en cours` : failures > 0 ? `${failures} en échec` : "Terminé";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0 gap-2 px-2" aria-label={`Tâches en arrière-plan : ${label}`}>
          {running.length > 0 ? (
            <Orb size="xs" state="working" className="text-primary" />
          ) : failures > 0 ? (
            <TriangleAlert aria-hidden className="h-4 w-4 text-destructive" />
          ) : (
            <CheckCircle2 aria-hidden className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          )}
          <span className="hidden text-xs tabular-nums sm:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[min(70vh,32rem)] w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 overflow-y-auto p-2">
        {running.length > 0 ? (
          <section className="flex min-w-0 flex-col gap-1">
            <h2 className="px-2 pt-1 text-xs font-medium text-muted-foreground">En cours</h2>
            <ul className="flex min-w-0 flex-col">
              {running.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </ul>
          </section>
        ) : null}
        {recent.length > 0 ? (
          <section className="flex min-w-0 flex-col gap-1">
            <h2 className="px-2 pt-1 text-xs font-medium text-muted-foreground">Terminé récemment</h2>
            <ul className="flex min-w-0 flex-col">
              {recent.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </ul>
          </section>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
