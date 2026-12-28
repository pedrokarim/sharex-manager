"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarClock, BookOpen, Clapperboard, Send, GitFork, GripVertical, RotateCcw, ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { feedBlocks, routeTitle, type FeedBlock, type FeedSettings } from "../lib/feed-plan";
import type { PublishTargets } from "./publish-shared";
import { IMAGE_SOURCE_LABELS } from "./create-options";

type Props = { settings: FeedSettings; patch: (changes: Partial<FeedSettings>) => void; targets?: PublishTargets | null };
export const blockTitles = { schedule: "Calendrier", subject: "Sujet", media: "Montage", delivery: "Diffusion", channels: "Chaînes" };
const icons = { schedule: CalendarClock, subject: BookOpen, media: Clapperboard, delivery: Send, channels: GitFork };
function accountName(targets: Props["targets"], id: string) {
  const account = targets?.accounts.find((a) => a.id === id);
  return account ? account.connectorLabel + " · " + account.displayName : id;
}

export function FeedEditor({
  settings: s,
  patch,
  targets,
  selected,
  select,
  rhythm,
}: Props & { selected: FeedBlock; select: (block: FeedBlock) => void; rhythm: string }) {
  const order = s.layout ?? [...feedBlocks];
  const current = order.indexOf(selected);
  const description = {
    schedule: rhythm,
    subject: s.topic || "Choisir le thème",
    media: s.aspect + " · " + IMAGE_SOURCE_LABELS[s.imageSource] + (s.webClips ? " · Extraits muets" : ""),
    delivery:
      s.delivery === "project"
        ? "Projet modifiable"
        : s.delivery === "review"
          ? "MP4 à valider"
          : s.timing === "ready"
            ? "Dès que prête"
            : "À l’heure prévue",
    channels: s.accountIds.length ? s.accountIds.length + " sélectionnée" + (s.accountIds.length > 1 ? "s" : "") : "Choisir les comptes",
  };
  const box = useRef<HTMLDivElement>(null);
  const [paths, draw] = useState<string[]>([]);
  const [drag, grab] = useState<FeedBlock>();
  const [over, hover] = useState<FeedBlock>();
  const marker = useId().replaceAll(":", "");
  const layout = order.join(",");
  useLayoutEffect(() => {
    const root = box.current!;
    const update = () => {
      const origin = root.getBoundingClientRect();
      const positions = feedBlocks.map((key) => root.querySelector('[data-block="' + key + '"]')!.getBoundingClientRect());
      const branches = Array.from(root.querySelectorAll("[data-branch]"), (e) => e.getBoundingClientRect());
      draw(
        [...positions.slice(1), ...branches].map((b, i) => {
          const a = positions[Math.min(i, positions.length - 1)];
          const x = a.left - origin.left + a.width / 2,
            y = a.bottom - origin.top;
          const u = b.left - origin.left + b.width / 2,
            v = b.top - origin.top;
          if (Math.abs(y - v) < 50 && y < v) return "M " + x + " " + y + " V " + (y + 14) + " H " + u + " V " + (v - 4);
          if (Math.abs(a.top - b.top) < 1) {
            const right = a.left < b.left;
            const start = (right ? a.right : a.left) - origin.left;
            const end = (right ? b.left : b.right) - origin.left;
            const mid = a.top - origin.top + a.height / 2;
            return "M " + start + " " + mid + " H " + (end + (right ? -4 : 4));
          }
          const rail = 8 + Math.min(i, 4) * 3;
          return "M " + x + " " + y + " v 12 H " + rail + " V " + (v - 14) + " H " + u + " V " + (v - 4);
        }),
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(root);
    root.querySelectorAll("[data-block],[data-branch]").forEach((node) => observer.observe(node));
    update();
    return () => observer.disconnect();
  }, [layout, s.accountIds.length]);
  function move(block: FeedBlock, index: number) {
    const next = [...order];
    next.splice(order.indexOf(block), 1);
    next.splice(index, 0, block);
    patch({ layout: next });
    select(block);
  }
  function cancel() {
    grab(undefined);
    hover(undefined);
  }
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Parcours de la vidéo</h2>
        <Button variant="ghost" size="sm" onClick={() => patch({ layout: undefined })}>
          <RotateCcw />
          Réorganiser par étape
        </Button>
      </div>
      <div
        ref={box}
        className="relative grid min-w-0 gap-8 rounded-xl bg-muted/40 py-6 pr-4 pl-7 sm:grid-cols-2"
        style={{
          backgroundImage: "radial-gradient(color-mix(in srgb, currentColor 12%, transparent) 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      >
        <svg
          className="pointer-events-none absolute inset-0 size-full text-muted-foreground"
          aria-hidden
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <defs>
            <marker id={marker} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
              <path fill="currentColor" stroke="none" d="M0 0 L6 3 L0 6Z" />
            </marker>
          </defs>
          {paths.map((path, i) => (
            <path key={i} d={path} markerEnd={"url(#" + marker + ")"} />
          ))}
        </svg>
        {order.map((key) => {
          const Icon = icons[key];
          return (
            <div
              key={key}
              data-block={key}
              className={
                "relative flex min-w-0 items-center rounded-xl border bg-card shadow-sm " +
                (over === key ? "bg-muted ring-2 ring-primary" : selected === key ? "ring-2 ring-primary" : "")
              }
            >
              <button
                type="button"
                aria-pressed={selected === key}
                className="grid min-w-0 flex-1 gap-1 rounded-xl p-3 text-left hover:bg-muted"
                onClick={() => select(key)}
              >
                <span className="flex min-w-0 items-center gap-2 font-semibold">
                  <Icon className="size-4 shrink-0 text-primary" />
                  {blockTitles[key]}
                </span>
                <span className="min-w-0 truncate text-xs text-muted-foreground" title={description[key]}>
                  {description[key]}
                </span>
              </button>
              <span
                aria-hidden
                className="flex touch-none cursor-grab items-center self-stretch px-1.5 text-muted-foreground active:cursor-grabbing"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  grab(key);
                  select(key);
                }}
                onPointerMove={(e) => {
                  if (drag === key)
                    hover(
                      document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-block]")?.dataset.block as
                        FeedBlock | undefined,
                    );
                }}
                onPointerUp={() => {
                  if (drag && over && drag !== over) move(drag, order.indexOf(over));
                  cancel();
                }}
                onLostPointerCapture={cancel}
                onPointerCancel={cancel}
              >
                <GripVertical className="size-4" />
              </span>
            </div>
          );
        })}
        {s.accountIds.map((id) => (
          <button
            type="button"
            key={id}
            data-branch
            className="relative grid min-w-0 gap-1 rounded-xl border bg-card p-3 text-left text-xs hover:bg-muted sm:col-span-2"
            onClick={() => {
              select("channels");
              requestAnimationFrame(() => document.getElementById("rule-" + id)?.focus());
            }}
          >
            <strong className="min-w-0">{accountName(targets, id)}</strong>
            <span className="min-w-0 text-muted-foreground">{ruleText(s, id)}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0">Déplacer le bloc « {blockTitles[selected]} »</span>
        <Button
          size="icon"
          variant="outline"
          aria-label="Position précédente"
          disabled={!current}
          onClick={() => move(selected, current - 1)}
        >
          <ArrowUp />
        </Button>
        <Button
          size="icon"
          variant="outline"
          aria-label="Position suivante"
          disabled={current === order.length - 1}
          onClick={() => move(selected, current + 1)}
        >
          <ArrowDown />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Glissez la poignée sur un autre bloc pour modifier la disposition. Les flèches indiquent l’ordre de traitement.
      </p>
    </div>
  );
}

function ruleText(s: FeedSettings, id: string) {
  const rule = s.routes?.find((r) => r.accountId === id);
  return rule ? (rule.mode === "include" ? "Titre contenant " : "Titre sans ") + (rule.words || "termes à préciser") : "Tous les titres";
}

export function ChannelRules({ settings: s, patch, targets }: Props) {
  const [title, setTitle] = useState("");
  const preview = routeTitle(s, title);
  return (
    <div className="grid min-w-0 gap-3">
      <h3 className="font-semibold">Conditions par chaîne</h3>
      <p className="text-muted-foreground">
        Séparez les expressions par des virgules. Une seule suffit. La recherche porte sur le titre du sujet, sans distinguer les
        majuscules.
      </p>
      {s.accountIds.map((id) => {
        const rule = s.routes?.find((r) => r.accountId === id);
        const others = (s.routes ?? []).filter((r) => r.accountId !== id);
        const name = accountName(targets, id);
        return (
          <div className="grid min-w-0 gap-2 rounded-xl bg-muted/50 p-3" key={id}>
            <label className="grid min-w-0 gap-1">
              {name}
              <Select
                value={rule?.mode ?? "all"}
                onValueChange={(mode) => {
                  patch({
                    routes:
                      mode === "include" || mode === "exclude" ? [...others, { accountId: id, mode, words: rule?.words ?? "" }] : others,
                  });
                }}
              >
                <SelectTrigger aria-label={"Condition pour " + name} id={"rule-" + id} className="w-full min-w-0 bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les titres</SelectItem>
                  <SelectItem value="include">Le titre contient</SelectItem>
                  <SelectItem value="exclude">Le titre ne contient pas</SelectItem>
                </SelectContent>
              </Select>
            </label>
            {rule && (
              <Input
                aria-label={"Expressions pour " + name}
                maxLength={512}
                placeholder="anime, manga"
                value={rule.words}
                onChange={(e) => patch({ routes: [...others, { ...rule, words: e.target.value }] })}
              />
            )}
            {rule && !rule.words.replaceAll(",", "").trim() && (
              <p role="alert">Ajoutez une expression ou choisissez « Tous les titres ».</p>
            )}
          </div>
        );
      })}
      {s.delivery === "automatic" && (
        <label className="grid min-w-0 gap-1">
          Exiger mon accord si le titre contient
          <Input
            placeholder="rumeur, fuite"
            maxLength={512}
            value={s.reviewTerms ?? ""}
            onChange={(e) => patch({ reviewTerms: e.target.value })}
          />
        </label>
      )}
      <label className="grid min-w-0 gap-1">
        Tester un titre sans lancer de vidéo
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
      </label>
      {title.trim() && (
        <div aria-live="polite" className="grid min-w-0 gap-1 rounded-xl bg-muted p-3">
          <strong>
            {s.delivery === "project"
              ? "Projet uniquement"
              : s.delivery === "review" || preview.review || !preview.accountIds.length
                ? "Accord manuel requis"
                : "Envoi automatique sous réserve des contrôles"}
          </strong>
          {s.accountIds.map((id) => (
            <p key={id}>
              {preview.accountIds.includes(id) ? "Retenue" : "Écartée"} · {accountName(targets, id)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
