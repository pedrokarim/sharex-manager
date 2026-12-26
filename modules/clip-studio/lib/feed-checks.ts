import type { ConnectorInfo } from "@/lib/connections/types";
import type { ClipExport, ClipProject } from "../engine/types";
import { unverifiedSources } from "./credits";
import type { FeedOutput, FeedRun, FeedSettings } from "./feed-plan";
import type { Idea } from "./idea-types";
import { isFreshNews } from "./ideas";

const entries = (text: string) =>
  text
    .toLowerCase()
    .split(/[,\n]/)
    .map((word) => word.trim())
    .filter(Boolean);

const reasons = {
  manual: "sélection manuelle d’un média requise",
  format: "hors actualité",
  source: "source manquante ou invalide",
  date: "date hors de la période admise",
  domain: "domaine non autorisé",
  excluded: "terme exclu",
  duplicate: "titre ou source déjà utilisé",
};
export type Rejection = keyof typeof reasons;
export function rejectionSummary(rejected: Rejection[]) {
  if (!rejected.length) return "La recherche n’a proposé aucun sujet.";
  const counts = new Map<Rejection, number>();
  for (const reason of rejected) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  const total = rejected.length === 1 ? "1 sujet écarté" : rejected.length + " sujets écartés";
  return total + " · " + [...counts].map(([key, n]) => reasons[key] + " (" + n + ")").join(" · ");
}

export function rejectionReason(settings: FeedSettings, item: Idea, at: number): Rejection | undefined {
  const source = item.why?.source;
  if (item.sourceVideoHint) return "manual";
  if (settings.news) {
    if (item.kind !== "news") return "format";
    if (!source) return "source";
    if (!isFreshNews(source.date, new Date(at))) return "date";
  }
  const domains = entries(settings.domains);
  if (domains.length) {
    if (!source) return "source";
    try {
      const hostname = new URL(source.url).hostname.toLowerCase();
      if (!domains.some((domain) => hostname === domain || hostname.endsWith("." + domain))) return "domain";
    } catch {
      return "source";
    }
  }
  const text = [item.title, item.hook, item.prompt].join(" ").toLowerCase();
  if (entries(settings.excluded).some((word) => text.includes(word))) return "excluded";
}

export function matchesFeed(settings: FeedSettings, item: Idea, at: number) {
  return rejectionReason(settings, item, at) === undefined;
}

export function feedChecks(run: FeedRun, project: ClipProject | null, entry: ClipExport, now: number) {
  const out = run.output;
  if (
    !out ||
    !project ||
    project.updatedAt !== out.revision ||
    entry.projectUpdatedAt !== out.revision ||
    entry.projectId !== run.projectId
  )
    throw new Error("Le montage a changé. Vérifiez le projet avant de publier.");
  if (!entry.post || entry.post.updatedAt !== out.postRevision || entry.post.unreviewed?.length)
    throw new Error("Relisez les textes modifiés dans Publier.");
  if (unverifiedSources(project).length) throw new Error("Des droits restent à vérifier dans Publier.");
  if (run.note) throw new Error(run.note);
  if (run.sourceDate && !isFreshNews(run.sourceDate, new Date(now))) throw new Error("Actualité trop ancienne.");
  if (!run.until || now >= run.until) throw new Error("Le créneau est passé. Choisissez une nouvelle date.");
}

export function automaticOptions(connector: Pick<ConnectorInfo, "publishFields" | "livePublishForm">, policy: FeedOutput["policy"]) {
  const fields = connector.publishFields.filter((f) => !f.sourceKinds || f.sourceKinds.includes("video"));
  if (connector.livePublishForm || fields.some((f) => f.kind === "select" && f.noDefault))
    throw new Error("Ce service demande une confirmation dans Publier.");
  const options: Record<string, unknown> = {};
  const privacy = fields.find((field) => field.role === "privacy");
  if (privacy?.kind === "select" && privacy.choices.some((c) => c.value === policy.privacy)) options[privacy.key] = policy.privacy;
  else if (privacy || policy.privacy !== "public") throw new Error("La visibilité demandée est indisponible sur ce service.");
  for (const field of fields) {
    if (field.role === "madeForKids") options[field.key] = policy.kids;
    if (field.role === "syntheticMedia") options[field.key] = true;
  }
  return options;
}
