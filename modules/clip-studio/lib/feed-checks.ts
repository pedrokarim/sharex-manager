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

export function matchesFeed(settings: FeedSettings, item: Idea, at: number) {
  const source = item.why?.source;
  if (item.sourceVideoHint || (settings.news && (item.kind !== "news" || !source || !isFreshNews(source.date, new Date(at))))) return false;
  const domains = entries(settings.domains);
  if (domains.length) {
    if (!source) return false;
    try {
      const hostname = new URL(source.url).hostname.toLowerCase();
      if (!domains.some((domain) => hostname === domain || hostname.endsWith("." + domain))) return false;
    } catch {
      return false;
    }
  }
  const text = [item.title, item.hook, item.prompt].join(" ").toLowerCase();
  return !entries(settings.excluded).some((word) => text.includes(word));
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
