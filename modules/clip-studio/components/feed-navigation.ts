"use client";
import { useEffect, useState } from "react";

type View = "list" | "calendar" | "form" | "detail";
type Route = { view: View; id?: string; calendar?: boolean };
const root: Route = { view: "list" };
function readRoute(): Route {
  const params = new URLSearchParams(location.search);
  const id = params.get("feed") || undefined;
  const calendar = params.get("planning") === "1";
  return { id, calendar, view: params.has("edit") ? "form" : id ? "detail" : calendar ? "calendar" : "list" };
}
function href({ view, id, calendar }: Route) {
  const params = new URLSearchParams();
  if (calendar) params.set("planning", "1");
  if (id) params.set("feed", id);
  if (view === "form") params.set("edit", "1");
  return "/m/clip-studio/automations" + (params.size ? "?" + params.toString() : "");
}
export function useFeedNavigation() {
  const [route, setRoute] = useState(root);
  useEffect(() => {
    const restore = () => setRoute(readRoute());
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const { view, id, calendar } = route;
  function navigate(next: Route, replace = false) {
    if (href(next) === href(route)) return;
    const previous = history.state?.feedParent;
    if (previous === href(next)) {
      history.back();
      return;
    }
    history[replace ? "replaceState" : "pushState"]({ feedParent: replace ? previous : href(route) }, "", href(next));
    setRoute(next);
  }
  const parent: Route =
    view === "form" && id
      ? { view: "detail", id, calendar }
      : calendar && view !== "calendar"
        ? { view: "calendar", calendar: true }
        : root;
  const back = () => navigate(parent);
  return {
    view,
    id,
    back,
    header:
      view === "list"
        ? { href: "/m/clip-studio", label: "Accueil de Clip Studio" }
        : {
            href: href(parent),
            label: parent.id ? "Retour au fil" : parent.calendar ? "Retour au planning" : "Retour aux automatisations",
            onBack: back,
          },
    list: () => navigate(root),
    planning: () => navigate({ view: "calendar", calendar: true }),
    edit: (id?: string) => navigate({ view: "form", id, calendar }),
    detail: (id: string) => navigate({ view: "detail", id, calendar }, view === "form"),
  };
}
