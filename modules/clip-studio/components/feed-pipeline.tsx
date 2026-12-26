"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, CircleDashed, LoaderCircle, SkipForward, Radio } from "lucide-react";
import { deliveryWait, queuedState, type FeedRun } from "../lib/feed-plan";
import { JOB_LABELS } from "../lib/post-types";

const states = { pending: "En attente", running: "En cours", done: "Terminé", error: "À vérifier", skipped: "Ignoré" };
const icons = { pending: CircleDashed, running: LoaderCircle, done: CheckCircle2, error: CircleAlert, skipped: SkipForward };
type Node = { label: string; state: keyof typeof states; detail?: string; status?: string; branch?: boolean };

function nodesFor(run: FeedRun) {
  const out = run.output;
  const wait = deliveryWait(run);
  const nodes: Node[] = [
    {
      label: "Sujet",
      state: run.title ? "done" : run.state === "search" ? "running" : "error",
      detail:
        !run.title && run.state === "error"
          ? run.note
          : [run.topic, run.title, run.sourceDate, run.source].filter(Boolean).join(" · ") || run.note,
    },
  ];
  for (const step of run.steps ?? [])
    nodes.push({ ...step, state: step.state === "running" && run.state === "error" ? "error" : step.state });
  nodes.push({
    label: "Projet",
    state: run.projectId ? "done" : run.state === "error" ? (run.title ? "error" : "skipped") : "pending",
    detail: run.state === "error" && !run.title ? "Le montage n’a pas démarré." : (run.projectId ?? run.note),
  });
  if (out) {
    nodes.push({
      label: "Rendu MP4",
      state: out.exportId ? "done" : out.state === "blocked" ? "error" : out.state === "rendering" ? "running" : "pending",
      status: out.state === "rendering" ? (out.progress ?? 0) + " %" : undefined,
      detail: out.exportId ?? run.note,
    });
    nodes.push({
      label: "Diffusion",
      state: out.state === "sent" ? "done" : out.state === "blocked" ? "error" : out.state === "sending" && !wait ? "running" : "pending",
      status: wait ? JOB_LABELS[wait] : out.state === "review" ? "À valider" : out.state === "scheduled" ? "Programmée" : undefined,
      detail: run.trial
        ? "Essai sans envoi automatique"
        : (run.note ??
          (out.policy.delivery === "review"
            ? run.routing?.review
              ? "Le titre impose une relecture."
              : run.routing?.skipped.length && !run.routing.accountIds.length
                ? "Aucune chaîne ne correspond au titre."
                : "Accord manuel requis"
            : out.policy.timing === "ready"
              ? "Dès la fin du rendu"
              : "À l’heure prévue")),
    });
    const targets = new Set([...(out.policy.accountIds ?? []), ...(out.accounts ?? []).map((a) => a.id)]);
    for (const id of run.routing?.skipped ?? [])
      if (!targets.has(id))
        nodes.push({ label: id, branch: true, state: "skipped", detail: "Le titre ne correspond pas à la règle de cette chaîne." });
    for (const id of targets) {
      const account = out.accounts?.find((a) => a.id === id);
      nodes.push({
        label: account?.name ?? id,
        branch: true,
        state:
          !account || queuedState(account.state)
            ? "pending"
            : account.state === "done"
              ? "done"
              : ["failed", "cancelled"].includes(account.state)
                ? "error"
                : "running",
        status: account && JOB_LABELS[account.state as keyof typeof JOB_LABELS],
        detail: account?.note ?? account?.jobId ?? id,
      });
    }
  }
  return nodes;
}

export function FeedPipeline({ run }: { run: FeedRun }) {
  const nodes = nodesFor(run);
  const [selected, select] = useState<number>();
  const focus = selected !== undefined && nodes[selected] ? selected : nodes.findIndex((n) => n.state === "error" || n.state === "running");
  const index =
    focus < 0
      ? Math.max(
          0,
          nodes.findLastIndex((n) => n.state === "done"),
        )
      : focus;
  const current = nodes[index];
  const root = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  const [paths, setPaths] = useState<string[]>([]);
  const fork = nodes.filter((n) => !n.branch).length;
  useLayoutEffect(() => {
    const box = root.current!;
    function draw() {
      const width = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) - parseFloat(getComputedStyle(box).paddingRight);
      const count = Math.max(1, Math.min(4, Math.floor((width + 28) / 178)));
      if (count !== columns) {
        setColumns(count);
        return;
      }
      const rects = Array.from(box.querySelectorAll("button"), (e) => e.getBoundingClientRect());
      const origin = box.getBoundingClientRect();
      setPaths(
        rects.slice(1).map((b, i) => {
          const branch = i >= fork - 1;
          const a = rects[branch ? fork - 1 : i];
          const x = a.left - origin.left + a.width / 2,
            y = a.top - origin.top + a.height / 2;
          const u = b.left - origin.left + b.width / 2,
            v = b.top - origin.top + b.height / 2;
          if (branch) {
            const rail = 8;
            return "M " + x + " " + y + " V " + (a.bottom - origin.top + 10) + " H " + rail + " V " + v + " H " + (b.left - origin.left);
          }
          return Math.abs(x - u) < 1 ? "M " + x + " " + y + " V " + v : "M " + x + " " + y + " H " + u;
        }),
      );
    }
    const observer = new ResizeObserver(draw);
    observer.observe(box);
    box.querySelectorAll("button").forEach((el) => observer.observe(el));
    draw();
    window.addEventListener("resize", draw);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", draw);
    };
  }, [columns, fork, nodes.length]);
  return (
    <div className="min-w-0 rounded-xl bg-muted/40 p-2">
      <div
        ref={root}
        className="relative grid min-w-0 gap-x-7 gap-y-5 py-3 pr-1"
        style={{ paddingLeft: nodes.length > fork ? 28 : 4, gridTemplateColumns: "repeat(" + columns + ",minmax(0,1fr))" }}
      >
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full text-muted-foreground"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          {paths.map((d, i) => (
            <path key={i} d={d} strokeDasharray={nodes[i + 1]?.state === "pending" ? "4 4" : undefined} />
          ))}
        </svg>
        {nodes.map(({ label, state, status, branch }, i) => {
          const Icon = icons[state];
          const row = Math.floor(i / columns);
          const col = row % 2 ? columns - (i % columns) : (i % columns) + 1;
          return (
            <button
              key={i}
              type="button"
              aria-pressed={i === index}
              onClick={() => select(i)}
              style={{ gridColumn: branch ? "1 / -1" : col, gridRow: branch ? Math.ceil(fork / columns) + 1 + i - fork : row + 1 }}
              className="relative grid min-w-0 content-center gap-1 rounded-xl border bg-card p-3 text-left text-xs shadow-sm hover:bg-muted aria-pressed:ring-2 aria-pressed:ring-primary"
            >
              <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                {branch && <Radio className="size-4 shrink-0" />}
                <span className="min-w-0">{label}</span>
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <Icon
                  className={
                    "size-4 shrink-0 " +
                    (state === "running"
                      ? "motion-safe:animate-pulse text-primary"
                      : state === "done"
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "")
                  }
                />
                <span className="min-w-0">{status ?? states[state]}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div aria-live="polite" className="grid min-w-0 gap-1 rounded-lg bg-card p-3 text-sm">
        <strong>
          {current.label} · {current.status ?? states[current.state]}
        </strong>
        <p className="text-muted-foreground">
          {current.detail ||
            (current.branch ? "Compte de diffusion" : index ? "Étape précédente : " + nodes[index - 1].label : "Recherche en cours")}
        </p>
      </div>
    </div>
  );
}
