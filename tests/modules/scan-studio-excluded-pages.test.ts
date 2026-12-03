/**
 * Pages exclues (couverture, crédits) : elles restent dans le chapitre mais
 * ne comptent plus dans l'avancement, et la page du chapitre propose de
 * les exclure quand elles sont seules à n'avoir jamais été analysées.
 */

import { describe, expect, it } from "vitest";
import { awaitingPageNumbers, numberList, pageTranslation, pagesLabel } from "@/modules/scan-studio/lib/library-helpers";

const page = (id: string, extra: Partial<{ skipped: boolean; status: "imported" | "analyzed"; regionCount: number }> = {}) => ({
  id,
  skipped: false,
  status: "analyzed" as const,
  regionCount: 3,
  ...extra,
});

describe("pages exclues", () => {
  it("liste les pages jamais analysées avec leur numéro, sans les pages exclues", () => {
    const pages = [page("a", { status: "imported", regionCount: 0 }), page("b"), page("c", { status: "imported", regionCount: 0, skipped: true }), page("d", { status: "imported", regionCount: 0 })];
    expect(awaitingPageNumbers(pages)).toEqual([
      { id: "a", number: 1 },
      { id: "d", number: 4 },
    ]);
  });

  it("écrit une liste de numéros en français", () => {
    expect(numberList([7])).toBe("7");
    expect(numberList([1, 53])).toBe("1 et 53");
    expect(numberList([2, 3, 9])).toBe("2, 3 et 9");
  });

  it("dit combien de pages sont exclues à côté du total", () => {
    expect(pagesLabel(53)).toBe("53 pages");
    expect(pagesLabel(53, 2)).toBe("53 pages, dont 2 exclues");
    expect(pagesLabel(1, 1)).toBe("1 page, dont 1 exclue");
  });

  it("montre une page exclue comme telle", () => {
    expect(pageTranslation({ skipped: true, status: "imported", regionCount: 0, zones: { total: 0, translated: 0 } })).toMatchObject({ short: "Exclue" });
  });
});
