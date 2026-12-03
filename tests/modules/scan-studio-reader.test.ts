import { describe, expect, it } from "vitest";
import {
  buildSpreads,
  defaultReaderSettings,
  parseReaderSettings,
  readerKeyAction,
  spreadIndexOf,
  spreadSizes,
  stepZoom,
} from "@/modules/scan-studio/lib/reader";

const tall = { width: 800, height: 1200 };
const wide = { width: 1600, height: 1200 };

describe("visionneuse : doubles pages", () => {
  it("garde la couverture seule, puis groupe les pages deux par deux", () => {
    expect(buildSpreads([tall, tall, tall, tall, tall], "double", true)).toEqual([[0], [1, 2], [3, 4]]);
    expect(buildSpreads([tall, tall, tall, tall, tall], "double", false)).toEqual([[0, 1], [2, 3], [4]]);
  });

  it("laisse seule une page déjà double dans le scan", () => {
    expect(buildSpreads([tall, tall, wide, tall, tall], "double", false)).toEqual([[0, 1], [2], [3, 4]]);
    expect(buildSpreads([tall, tall, tall, wide], "double", true)).toEqual([[0], [1, 2], [3]]);
  });

  it("met une page par vue hors double page, et retrouve la vue d'une page", () => {
    const spreads = buildSpreads([tall, tall, tall], "single", true);
    expect(spreads).toEqual([[0], [1], [2]]);
    expect(spreadIndexOf(buildSpreads([tall, tall, tall, tall], "double", true), 2)).toBe(1);
  });
});

describe("visionneuse : taille des pages", () => {
  const frame = { width: 1000, height: 600 };

  it("fait tenir la page entière à l'écran, ou remplit la largeur ou la hauteur", () => {
    expect(spreadSizes([tall], frame, "screen", 1)).toEqual([{ width: 400, height: 600 }]);
    expect(spreadSizes([tall], frame, "width", 1)).toEqual([{ width: 1000, height: 1500 }]);
    expect(spreadSizes([tall], frame, "height", 1)).toEqual([{ width: 400, height: 600 }]);
  });

  it("garde la taille d'origine sans dépasser la largeur, puis applique le zoom", () => {
    expect(spreadSizes([tall], frame, "original", 1)).toEqual([{ width: 800, height: 1200 }]);
    expect(spreadSizes([{ width: 2000, height: 3000 }], frame, "original", 1)).toEqual([{ width: 1000, height: 1500 }]);
    expect(spreadSizes([tall], frame, "screen", 2)).toEqual([{ width: 800, height: 1200 }]);
  });

  it("pose deux pages côte à côte à la même hauteur", () => {
    expect(spreadSizes([tall, tall], frame, "screen", 1)).toEqual([
      { width: 400, height: 600 },
      { width: 400, height: 600 },
    ]);
    expect(spreadSizes([tall, tall], { width: 600, height: 600 }, "screen", 1)).toEqual([
      { width: 300, height: 450 },
      { width: 300, height: 450 },
    ]);
  });
});

describe("visionneuse : réglages et zoom", () => {
  it("part en page simple de droite à gauche pour un manga, en défilement pour un webtoon", () => {
    expect(defaultReaderSettings("manga")).toMatchObject({ layout: "single", direction: "rtl", fit: "screen" });
    expect(defaultReaderSettings("webtoon")).toMatchObject({ layout: "scroll", direction: "ltr", fit: "original" });
  });

  it("relit des réglages abîmés sans rien casser", () => {
    const fallback = defaultReaderSettings("manga");
    expect(parseReaderSettings({ layout: "double", zoom: 99, fit: "nimporte", coverAlone: "oui" }, fallback)).toEqual({ ...fallback, layout: "double", zoom: 4 });
    expect(parseReaderSettings("pas un objet", fallback)).toEqual(fallback);
  });

  it("passe au palier de zoom voisin, même depuis une valeur entre deux paliers", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(1.3, 1)).toBe(1.5);
    expect(stepZoom(1.3, -1)).toBe(1.25);
    expect(stepZoom(4, 1)).toBe(4);
    expect(stepZoom(0.25, -1)).toBe(0.25);
  });
});

describe("visionneuse : clavier", () => {
  it("fait avancer la flèche gauche en lecture de droite à gauche, la droite sinon", () => {
    expect(readerKeyAction({ key: "ArrowLeft" }, "rtl")).toEqual({ type: "page", step: 1 });
    expect(readerKeyAction({ key: "ArrowRight" }, "rtl")).toEqual({ type: "page", step: -1 });
    expect(readerKeyAction({ key: "ArrowRight" }, "ltr")).toEqual({ type: "page", step: 1 });
    expect(readerKeyAction({ key: "ArrowLeft", shiftKey: true }, "rtl")).toEqual({ type: "chapter", step: 1 });
  });

  it("reconnaît Espace, le zoom, les lettres en majuscule et le zéro d'un clavier AZERTY", () => {
    expect(readerKeyAction({ key: " ", shiftKey: true }, "ltr")).toEqual({ type: "advance", step: -1, amount: "screen" });
    expect(readerKeyAction({ key: "+" }, "ltr")).toEqual({ type: "zoom", step: 1 });
    expect(readerKeyAction({ key: "F" }, "ltr")).toEqual({ type: "fullscreen" });
    expect(readerKeyAction({ key: "à", code: "Digit0" }, "ltr")).toEqual({ type: "zoom-reset" });
    expect(readerKeyAction({ key: "x" }, "ltr")).toBeNull();
  });
});
