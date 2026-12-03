/**
 * Choix des zones à traduire et pose des traductions dans une page : des
 * fonctions pures, partagées par le navigateur et par la traduction de
 * chapitre qui tourne sur le serveur (§ 7.5 du dossier).
 */

import type { PageStatus, RegionKind, ScanRegion, TranslationBatch, TranslationItem, TranslationResult, ZoneProgress } from "./types";

// ─── Sélection des zones ─────────────────────────────────────────

/** Onomatopées et texte du décor : repérés, laissés tels quels par défaut (§ 6.1). */
export const SKIPPED_KINDS: RegionKind[] = ["sfx", "background"];

export interface CollectOptions {
  /** Reprend aussi les zones déjà proposées. Les zones corrigées ou validées ne sont jamais reprises. */
  retranslate?: boolean;
  /** Types de zones laissés de côté ; par défaut les onomatopées et le texte du décor. */
  skipKinds?: RegionKind[];
}

/** La zone porte un texte à traduire : son type est traité et sa lecture n'est pas vide. */
export function isTranslatable(region: ScanRegion, skipKinds: RegionKind[] = SKIPPED_KINDS): boolean {
  return !skipKinds.includes(region.kind) && region.reading.clean.trim().length > 0;
}

/** Une zone corrigée à la main ou validée ne se réécrit jamais. */
export function isLocked(region: ScanRegion): boolean {
  return region.translation.status === "edited" || region.translation.status === "approved";
}

/** Zones à envoyer, dans l'ordre de lecture de la page. */
export function collectTexts(page: { regions: ScanRegion[] }, options: CollectOptions = {}): TranslationItem[] {
  const items: TranslationItem[] = [];
  for (const region of page.regions) {
    if (!isTranslatable(region, options.skipKinds) || isLocked(region)) continue;
    if (region.translation.status !== "todo" && !options.retranslate) continue;
    items.push({ id: region.id, text: region.reading.clean.trim() });
  }
  return items;
}

// ─── Pose des résultats ──────────────────────────────────────────

/** Ce que la zone retient de l'origine d'un texte : le moteur, sinon le glossaire ou la mémoire. */
export function engineLabelOf(result: TranslationResult): string {
  return result.label ?? result.engine ?? result.source;
}

/**
 * Pose les traductions rendues dans leurs zones, sans modifier les zones
 * reçues. L'ancien texte part dans l'historique. Une zone corrigée ou validée
 * n'est jamais touchée, même si le serveur rend un texte pour elle.
 */
export function applyTranslations(
  regions: ScanRegion[],
  results: TranslationResult[],
  now: number
): { regions: ScanRegion[]; applied: number } {
  const byId = new Map(results.map((result) => [result.id, result]));
  let applied = 0;
  const next = regions.map((region) => {
    const result = byId.get(region.id);
    if (!result || isLocked(region)) return region;
    const text = result.text.trim();
    if (!text) return region;
    const engine = engineLabelOf(result);
    const previous = region.translation;
    applied++;
    // La même proposition, rendue par le cache : rien à ranger dans l'historique.
    const history =
      previous.text && previous.text !== text
        ? [...previous.history, { text: previous.text, engine: previous.engine ?? "manual", at: now }]
        : previous.history;
    return { ...region, translation: { text, status: "proposed" as const, engine, history } };
  });
  return { regions: next, applied };
}

/** Zones à traduire d'une page, et combien portent déjà une traduction. */
export function zoneProgress(regions: ScanRegion[], skipKinds: RegionKind[] = SKIPPED_KINDS): ZoneProgress {
  const translatable = regions.filter((region) => isTranslatable(region, skipKinds));
  return { total: translatable.length, translated: translatable.filter((region) => region.translation.text.trim()).length };
}

/** Une page sans zone ni analyse : elle attend encore l'analyse. */
export function awaitsAnalysis(page: { skipped?: boolean; status: PageStatus; regions: unknown[] }): boolean {
  return !page.skipped && page.status === "imported" && page.regions.length === 0;
}

/** Toutes les zones à traduire de la page portent un texte, et il y en a au moins une. */
export function isFullyTranslated(regions: ScanRegion[], skipKinds: RegionKind[] = SKIPPED_KINDS): boolean {
  const translatable = regions.filter((region) => isTranslatable(region, skipKinds));
  return translatable.length > 0 && translatable.every((region) => region.translation.text.trim().length > 0);
}

/**
 * État à enregistrer avec la page : « traduite » quand tout l'est, sans jamais
 * faire reculer une page déjà relue ou exportée. `undefined` : ne rien changer.
 */
export function statusAfterTranslation(current: PageStatus, regions: ScanRegion[]): PageStatus | undefined {
  if (current !== "imported" && current !== "analyzed") return undefined;
  return isFullyTranslated(regions) ? "translated" : undefined;
}

/** Aucun moteur n'a pu répondre pour une partie du lot : inutile d'envoyer la page suivante. */
export function enginesUnavailable(batch: TranslationBatch): boolean {
  return batch.failed.length > 0;
}
