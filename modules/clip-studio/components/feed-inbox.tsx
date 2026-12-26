"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { alertKey, type Feed, type FeedRun } from "../lib/feed-plan";
import { FeedSummary } from "./feed-fields";
import { failed, failureMessage } from "./feed-status";
import { feedTime } from "./feed-form";

type Alert = { feed: Feed; run: FeedRun; message: string; id: string };
function collect(feeds: Feed[], stage: (run: FeedRun) => string) {
  const groups = new Map<string, Alert[]>();
  for (const feed of feeds) {
    if (feed.state === "stopped") continue;
    for (const run of feed.runs) {
      const status = run.output?.state ?? run.state;
      const alert = alertKey(run);
      if (!alert) continue;
      const message = failed(run) ? failureMessage(run) : run.note || stage(run);
      const key = JSON.stringify([feed.id, status, message]);
      const group = groups.get(key) ?? [];
      group.push({ feed, run, message, id: feed.id + "/" + alert });
      groups.set(key, group);
    }
  }
  return [...groups.values()];
}

export function FeedInbox({
  feeds,
  stage,
  user,
  open,
  visible,
}: {
  feeds: Feed[];
  stage: (run: FeedRun) => string;
  user: string;
  open: (feed: Feed) => void;
  visible: boolean;
}) {
  const storage = "clip-inbox/" + user;
  const [enabled, enable] = useState(false);
  const [read, mark] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const previous = useRef<Set<string> | null>(null);
  const groups = collect(feeds, stage);
  const ids = groups.flatMap((group) => group.map((item) => item.id));
  const unread = ids.filter((id) => !read.includes(id));
  function remember(list: string[]) {
    mark(list);
    try {
      localStorage.setItem(storage, JSON.stringify(list));
    } catch {
      setNotice("Les lectures restent en mémoire dans cet onglet.");
    }
  }
  function inspect({ feed, run, id }: Alert) {
    remember([...read.filter((value) => ids.includes(value) && value !== id), id]);
    open(feed);
    requestAnimationFrame(() => {
      const panel = document.getElementById("video-" + run.at)?.querySelector("details");
      if (panel) {
        panel.open = true;
        panel.scrollIntoView();
        panel.querySelector("summary")?.focus({ preventScroll: true });
      }
    });
  }
  useEffect(() => {
    try {
      const history = JSON.parse(localStorage.getItem(storage) ?? "[]");
      if (Array.isArray(history)) mark(history);
      enable("Notification" in window && Notification.permission === "granted" && localStorage.getItem(storage + "/enabled") === "1");
    } catch {}
  }, [storage]);
  useEffect(() => {
    const seen = previous.current;
    previous.current = new Set(ids);
    if (!seen || !enabled || !("Notification" in window) || Notification.permission !== "granted") return;
    for (const group of groups) {
      const alert = group.find((item) => !seen.has(item.id) && !read.includes(item.id));
      if (!alert) continue;
      try {
        const notification = new Notification("Clip Studio · " + alert.feed.settings.name, {
          body: alert.message,
          tag: alert.feed.id + "/" + alert.message,
        });
        notification.onclick = () => {
          window.focus();
          inspect(alert);
          notification.close();
        };
      } catch {
        enable(false);
        setNotice("Les notifications du navigateur sont indisponibles. Retrouvez les alertes ici.");
        break;
      }
    }
  }, [feeds]);
  async function toggle() {
    try {
      if (!enabled && (!("Notification" in window) || (await Notification.requestPermission()) !== "granted")) {
        setNotice("Notifications indisponibles. Vérifiez les autorisations du navigateur.");
        return;
      }
      localStorage.setItem(storage + "/enabled", enabled ? "0" : "1");
      enable(!enabled);
      setNotice(enabled ? "" : "Les nouvelles alertes apparaîtront tant que cette page restera ouverte.");
    } catch {
      setNotice("Ce navigateur ne prend pas en charge les notifications.");
    }
  }
  if (!visible) return null;
  return (
    <section className="grid min-w-0 gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong role="status">
          À vérifier ({ids.length}) · Non lues ({unread.length})
        </strong>
        <div className="flex flex-wrap gap-2">
          {!!unread.length && (
            <Button size="sm" variant="ghost" onClick={() => remember(ids)}>
              Tout marquer comme lu
            </Button>
          )}
          <Button size="sm" variant="outline" aria-pressed={enabled} onClick={toggle}>
            {enabled ? <BellOff /> : <Bell />}
            {enabled ? "Couper les notifications" : "Activer les notifications"}
          </Button>
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      {groups.length > 0 && (
        <details className="min-w-0 rounded-xl bg-muted/60 p-4">
          <FeedSummary>Voir les alertes</FeedSummary>
          <div className="mt-2 grid min-w-0 gap-2">
            {groups.map((group) => {
              const item = group.find((a) => !read.includes(a.id)) ?? group[0];
              return (
                <div key={group[0].id} className="grid min-w-0 gap-1 rounded-lg bg-card p-3">
                  <button className="min-w-0 text-left hover:underline" onClick={() => inspect(item)}>
                    <strong>
                      {read.includes(item.id) ? "" : "Non lue · "}
                      {item.feed.settings.name}
                    </strong>{" "}
                    · {feedTime(item.run.at, item.feed.settings.zone)} · {item.message}
                  </button>
                  {group.length > 1 && (
                    <details>
                      <FeedSummary>{group.length} vidéos concernées</FeedSummary>
                      {group.map((a) => (
                        <button key={a.id} className="block w-full min-w-0 py-2 text-left hover:underline" onClick={() => inspect(a)}>
                          {feedTime(a.run.at, a.feed.settings.zone)} · {a.run.title ?? a.message}
                        </button>
                      ))}
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}
