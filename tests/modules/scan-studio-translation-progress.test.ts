import { describe, expect, it } from "vitest";
import { chapterTranslation, pageTranslation } from "@/modules/scan-studio/lib/library-helpers";
import { pagesToRender } from "@/modules/scan-studio/lib/page-export";
import { awaitsAnalysis, zoneProgress } from "@/modules/scan-studio/lib/translate-zones";
import type { ScanRegion } from "@/modules/scan-studio/lib/types";

/** Une zone réduite à ce que les comptes regardent. */
function zone(kind: ScanRegion["kind"], source: string, translation = ""): ScanRegion {
  return { kind, reading: { clean: source }, translation: { text: translation } } as unknown as ScanRegion;
}

describe("avancement compté en zones", () => {
  it("compte les zones à traduire, hors onomatopées, décor et zones vides", () => {
    const regions = [zone("dialogue", "Hello", "Salut"), zone("dialogue", "Bye"), zone("sfx", "BOOM"), zone("background", "SHOP"), zone("dialogue", "  ")];
    expect(zoneProgress(regions)).toEqual({ total: 2, translated: 1 });
  });

  it("repère une page jamais analysée, pas une page laissée telle quelle", () => {
    expect(awaitsAnalysis({ status: "imported", regions: [] })).toBe(true);
    expect(awaitsAnalysis({ status: "imported", regions: [], skipped: true })).toBe(false);
    expect(awaitsAnalysis({ status: "analyzed", regions: [] })).toBe(false);
  });

  it("dit un chapitre fini seulement quand tout est traduit et tout est analysé", () => {
    // Le cas qui a trompé : toutes les zones traduites, mais deux pages jamais analysées.
    expect(chapterTranslation({ pageCount: 53, zones: { total: 286, translated: 286 }, unanalyzed: 2 })).toEqual({
      tone: "pending",
      text: "286 sur 286 zones traduites",
      note: "2 pages à analyser",
      ratio: 1,
    });
    expect(chapterTranslation({ pageCount: 53, zones: { total: 286, translated: 286 }, unanalyzed: 0 })).toMatchObject({ tone: "done", ratio: 1 });
    expect(chapterTranslation({ pageCount: 4, zones: { total: 12, translated: 3 }, unanalyzed: 0 })).toEqual({
      tone: "pending",
      text: "3 sur 12 zones traduites",
      ratio: 0.25,
    });
    expect(chapterTranslation({ pageCount: 4, zones: { total: 0, translated: 0 }, unanalyzed: 4 })).toMatchObject({ tone: "pending", text: "4 pages à analyser" });
    expect(chapterTranslation({ pageCount: 0, zones: { total: 0, translated: 0 }, unanalyzed: 0 })).toMatchObject({ tone: "idle", text: "Aucune page" });
  });

  it("montre pour chaque page ses zones traduites sur ses zones à traduire", () => {
    const base = { skipped: false, status: "analyzed" as const, regionCount: 12 };
    expect(pageTranslation({ ...base, zones: { total: 12, translated: 9 } })).toMatchObject({ tone: "pending", text: "9 sur 12 zones traduites", short: "9/12 zones" });
    expect(pageTranslation({ ...base, zones: { total: 12, translated: 12 } })).toMatchObject({ tone: "done" });
    expect(pageTranslation({ ...base, zones: { total: 1, translated: 1 } })).toMatchObject({ text: "1 sur 1 zone traduite" });
    expect(pageTranslation({ ...base, regionCount: 0, status: "imported", zones: { total: 0, translated: 0 } })).toMatchObject({ tone: "pending", text: "À analyser" });
    expect(pageTranslation({ ...base, skipped: true, zones: { total: 3, translated: 0 } })).toMatchObject({ tone: "idle", text: "Exclue, sort telle quelle", short: "Exclue" });
  });
});

describe("pages à rendre avant une sortie", () => {
  it("rend les pages traduites sans rendu ou au rendu dépassé, et rien d'autre", () => {
    const page = (id: string, fields: Partial<{ skipped: boolean; exportUrl: string; exportFresh: boolean; hasTranslation: boolean }>) => ({
      id,
      skipped: false,
      hasTranslation: true,
      ...fields,
    });
    expect(
      pagesToRender([
        page("jamais-rendue", {}),
        page("a-jour", { exportUrl: "/a.png", exportFresh: true }),
        page("modifiee-depuis", { exportUrl: "/b.png", exportFresh: false }),
        page("sans-traduction", { hasTranslation: false }),
        page("couverture", { skipped: true }),
      ])
    ).toEqual(["jamais-rendue", "modifiee-depuis"]);
  });
});
