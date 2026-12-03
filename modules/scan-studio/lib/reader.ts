/**
 * Règles de la visionneuse, sans React : réglages de lecture et leur lecture
 * depuis le stockage du navigateur, pages groupées en doubles pages, taille
 * affichée de chaque page, paliers du zoom et raccourcis clavier.
 */

import type { ReadingFormat } from "./types";

export type ReaderLayout = "single" | "double" | "scroll";
export type ReadingDirection = "ltr" | "rtl";
/** Écran : la page entière se voit ; largeur et hauteur : elle remplit l'une des deux ; origine : sa taille en pixels. */
export type ReaderFit = "screen" | "width" | "height" | "original";
export type ReaderBackground = "dark" | "black" | "light";
export type ReaderGap = "none" | "small" | "large";
export type ReaderVersion = "translated" | "original";

export interface ReaderSettings {
  layout: ReaderLayout;
  direction: ReadingDirection;
  fit: ReaderFit;
  /** Multiplie la taille donnée par l'ajustement : 1 pour 100 %. */
  zoom: number;
  /** Espace entre deux pages en défilement. */
  gap: ReaderGap;
  background: ReaderBackground;
  /** En double page, la première page reste seule, comme une couverture. */
  coverAlone: boolean;
  version: ReaderVersion;
}

export const READER_LAYOUTS: ReaderLayout[] = ["single", "double", "scroll"];
export const READER_FITS: ReaderFit[] = ["screen", "width", "height", "original"];

export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

export const GAP_PIXELS: Record<ReaderGap, number> = { none: 0, small: 8, large: 24 };

/** Manga : page par page, de droite à gauche, la page entière à l'écran. Webtoon et manhua : défilement continu. */
export function defaultReaderSettings(format: ReadingFormat): ReaderSettings {
  const manga = format === "manga";
  return {
    layout: manga ? "single" : "scroll",
    direction: manga ? "rtl" : "ltr",
    fit: manga ? "screen" : "original",
    zoom: 1,
    gap: manga ? "small" : "none",
    background: "dark",
    coverAlone: true,
    version: "translated",
  };
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function clampZoom(zoom: number): number {
  return Number.isFinite(zoom) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) : 1;
}

/** Réglages relus du stockage : chaque champ inconnu ou abîmé reprend sa valeur par défaut. */
export function parseReaderSettings(raw: unknown, fallback: ReaderSettings): ReaderSettings {
  const saved = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    layout: oneOf(saved.layout, READER_LAYOUTS, fallback.layout),
    direction: oneOf(saved.direction, ["ltr", "rtl"] as const, fallback.direction),
    fit: oneOf(saved.fit, READER_FITS, fallback.fit),
    zoom: typeof saved.zoom === "number" ? clampZoom(saved.zoom) : fallback.zoom,
    gap: oneOf(saved.gap, ["none", "small", "large"] as const, fallback.gap),
    background: oneOf(saved.background, ["dark", "black", "light"] as const, fallback.background),
    coverAlone: typeof saved.coverAlone === "boolean" ? saved.coverAlone : fallback.coverAlone,
    version: oneOf(saved.version, ["translated", "original"] as const, fallback.version),
  };
}

/** Le palier de zoom au-dessus (1) ou au-dessous (-1) de la valeur actuelle, même si elle tombe entre deux paliers. */
export function stepZoom(zoom: number, step: 1 | -1): number {
  const epsilon = 0.001;
  if (step > 0) return ZOOM_STEPS.find((value) => value > zoom + epsilon) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((value) => value < zoom - epsilon) ?? MIN_ZOOM;
}

/** La valeur suivante d'une liste, en revenant au début après la dernière. */
export function cycle<T>(values: readonly T[], current: T): T {
  return values[(values.indexOf(current) + 1) % values.length];
}

interface PageShape {
  width: number;
  height: number;
}

function isWide(page: PageShape): boolean {
  return page.width > page.height;
}

/**
 * Les vues successives du chapitre, chacune une liste d'index de pages. En
 * double page, deux pages se suivent par vue ; une page large (déjà double
 * dans le scan) reste seule, comme la dernière d'un nombre impair et, si on
 * le demande, la couverture.
 */
export function buildSpreads(pages: PageShape[], layout: ReaderLayout, coverAlone: boolean): number[][] {
  if (layout !== "double") return pages.map((_, index) => [index]);
  const spreads: number[][] = [];
  let index = 0;
  while (index < pages.length) {
    const alone = (coverAlone && index === 0) || isWide(pages[index]) || index === pages.length - 1 || isWide(pages[index + 1]);
    spreads.push(alone ? [index] : [index, index + 1]);
    index += alone ? 1 : 2;
  }
  return spreads;
}

/** La vue qui contient une page donnée. */
export function spreadIndexOf(spreads: number[][], pageIndex: number): number {
  const found = spreads.findIndex((spread) => spread.includes(pageIndex));
  return found < 0 ? 0 : found;
}

/**
 * Taille affichée, en pixels CSS, des pages d'une même vue posées côte à côte
 * à la même hauteur, dans un cadre donné. En taille d'origine, une page plus
 * large que le cadre s'y réduit ; le zoom s'applique ensuite, et ce qui
 * dépasse alors du cadre se fait défiler.
 */
export function spreadSizes(pages: PageShape[], frame: { width: number; height: number }, fit: ReaderFit, zoom: number): { width: number; height: number }[] {
  if (pages.length === 0) return [];
  const ratios = pages.map((page) => (page.width > 0 && page.height > 0 ? page.width / page.height : 2 / 3));
  const totalRatio = ratios.reduce((sum, ratio) => sum + ratio, 0);
  const frameWidth = Math.max(1, frame.width);
  const frameHeight = Math.max(1, frame.height);
  // La hauteur commune des pages de la vue, avant zoom.
  const heightForWidth = frameWidth / totalRatio;
  const height =
    fit === "width"
      ? heightForWidth
      : fit === "height"
        ? frameHeight
        : fit === "screen"
          ? Math.min(frameHeight, heightForWidth)
          : Math.min(Math.min(...pages.map((page) => page.height || heightForWidth)), heightForWidth);
  return ratios.map((ratio) => ({
    width: Math.max(1, Math.round(ratio * height * zoom)),
    height: Math.max(1, Math.round(height * zoom)),
  }));
}

/** Ce qu'une touche demande à la visionneuse. `step` suit l'ordre de lecture : 1 avance, -1 recule. */
export type ReaderAction =
  | { type: "page"; step: 1 | -1 }
  | { type: "edge"; to: "first" | "last" }
  | { type: "advance"; step: 1 | -1; amount: "line" | "screen" }
  | { type: "chapter"; step: 1 | -1 }
  | { type: "zoom"; step: 1 | -1 }
  | { type: "zoom-reset" }
  | { type: "fit" }
  | { type: "layout" }
  | { type: "version" }
  | { type: "fullscreen" }
  | { type: "chrome" }
  | { type: "pages" }
  | { type: "settings" }
  | { type: "help" }
  | { type: "escape" }
  | { type: "audio" }
  | { type: "bubble"; step: 1 | -1 };

/**
 * La touche pressée, traduite en action. Les flèches gauche et droite suivent
 * le sens de lecture : de droite à gauche, la flèche gauche avance. Les
 * lettres valent en majuscule comme en minuscule ; `code` rattrape le zéro
 * d'un clavier AZERTY, qui demande Maj sur la rangée du haut.
 */
export function readerKeyAction(key: { key: string; code?: string; shiftKey?: boolean }, direction: ReadingDirection): ReaderAction | null {
  const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
  const backward = direction === "rtl" ? "ArrowRight" : "ArrowLeft";
  if (key.key === forward || key.key === backward) {
    const step = key.key === forward ? 1 : -1;
    return key.shiftKey ? { type: "chapter", step } : { type: "page", step };
  }
  switch (key.key) {
    case "PageDown":
      return { type: "page", step: 1 };
    case "PageUp":
      return { type: "page", step: -1 };
    case " ":
      return { type: "advance", step: key.shiftKey ? -1 : 1, amount: "screen" };
    case "ArrowDown":
      return { type: "advance", step: 1, amount: "line" };
    case "ArrowUp":
      return { type: "advance", step: -1, amount: "line" };
    case "Home":
      return { type: "edge", to: "first" };
    case "End":
      return { type: "edge", to: "last" };
    case "+":
    case "=":
      return { type: "zoom", step: 1 };
    case "-":
    case "_":
      return { type: "zoom", step: -1 };
    case "?":
      return { type: "help" };
    case "Escape":
      return { type: "escape" };
  }
  if (key.key === "0" || key.code === "Digit0" || key.code === "Numpad0") return { type: "zoom-reset" };
  switch (key.key.toLowerCase()) {
    case "a":
      return { type: "fit" };
    case "m":
      return { type: "layout" };
    case "o":
      return { type: "version" };
    case "f":
      return { type: "fullscreen" };
    case "i":
      return { type: "chrome" };
    case "g":
      return { type: "pages" };
    case "r":
      return { type: "settings" };
    case "l":
      return { type: "audio" };
    case "n":
      return { type: "bubble", step: 1 };
    case "b":
      return { type: "bubble", step: -1 };
  }
  return null;
}

export interface ShortcutGroup {
  title: string;
  /** Chaque entrée de `keys` est une combinaison ; plusieurs entrées sont autant de façons de faire. */
  items: { keys: string[][]; label: string }[];
}

/** Les raccourcis tels que la fenêtre d’aide les montre, dans le sens de lecture choisi. */
export function readerShortcuts(direction: ReadingDirection): ShortcutGroup[] {
  const [next, previous] = direction === "rtl" ? ["←", "→"] : ["→", "←"];
  return [
    {
      title: "Lecture",
      items: [
        { keys: [[next], ["Page suiv."]], label: "Page suivante" },
        { keys: [[previous], ["Page préc."]], label: "Page précédente" },
        { keys: [["Espace"]], label: "Descendre d’un écran, puis page suivante" },
        { keys: [["Maj", "Espace"]], label: "Remonter d’un écran" },
        { keys: [["↓"], ["↑"]], label: "Défiler" },
        { keys: [["Début"], ["Fin"]], label: "Première ou dernière page" },
        { keys: [["Maj", next]], label: "Chapitre suivant" },
        { keys: [["Maj", previous]], label: "Chapitre précédent" },
      ],
    },
    {
      title: "Affichage",
      items: [
        { keys: [["+"], ["−"]], label: "Zoomer, dézoomer" },
        { keys: [["Ctrl", "molette"]], label: "Zoomer à la souris" },
        { keys: [["0"]], label: "Zoom à 100 %" },
        { keys: [["A"]], label: "Ajustement suivant : écran, largeur, hauteur, origine" },
        { keys: [["M"]], label: "Mode suivant : page simple, double page, défilement" },
        { keys: [["O"]], label: "Version originale ou traduite" },
        { keys: [["F"]], label: "Plein écran" },
        { keys: [["I"]], label: "Masquer ou montrer l’interface" },
      ],
    },
    {
      title: "Lecture à voix haute",
      items: [
        { keys: [["L"]], label: "Lire, mettre en pause" },
        { keys: [["N"]], label: "Bulle suivante" },
        { keys: [["B"]], label: "Bulle précédente" },
      ],
    },
    {
      title: "Fenêtres",
      items: [
        { keys: [["G"]], label: "Toutes les pages" },
        { keys: [["R"]], label: "Réglages de lecture" },
        { keys: [["?"]], label: "Cette aide" },
      ],
    },
  ];
}

// ─── Lecture à voix haute ────────────────────────────────────────

/** Mise en avant de la bulle lue : un contour, ou le reste de la page assombri. */
export type AudioHighlight = "outline" | "spotlight" | "none";

export interface ReaderAudioSettings {
  /** Vitesse de lecture du son, sans changer la hauteur de la voix. */
  rate: number;
  volume: number;
  /** Silence entre deux bulles. */
  gapMs: number;
  /** La lecture tourne les pages ; sinon elle s'arrête à la fin des pages affichées. */
  autoTurn: boolean;
  highlight: AudioHighlight;
  /** Le texte lu s'affiche sous la page, le mot prononcé en évidence. */
  captions: boolean;
  /** Une bulle sans voix enregistrée est lue par la voix du navigateur. */
  browserVoice: boolean;
}

export const AUDIO_RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const AUDIO_HIGHLIGHTS: AudioHighlight[] = ["outline", "spotlight", "none"];

export const DEFAULT_AUDIO_SETTINGS: ReaderAudioSettings = {
  rate: 1,
  volume: 1,
  gapMs: 400,
  autoTurn: true,
  highlight: "outline",
  captions: true,
  browserVoice: true,
};

/** Réglages de la lecture à voix haute relus du navigateur : une valeur abîmée reprend sa valeur par défaut. */
export function parseAudioSettings(raw: unknown): ReaderAudioSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_AUDIO_SETTINGS };
  const input = raw as Record<string, unknown>;
  const number = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  return {
    rate: number(input.rate, AUDIO_RATES[0], AUDIO_RATES[AUDIO_RATES.length - 1], DEFAULT_AUDIO_SETTINGS.rate),
    volume: number(input.volume, 0, 1, DEFAULT_AUDIO_SETTINGS.volume),
    gapMs: Math.round(number(input.gapMs, 0, 3000, DEFAULT_AUDIO_SETTINGS.gapMs)),
    autoTurn: flag(input.autoTurn, DEFAULT_AUDIO_SETTINGS.autoTurn),
    highlight: AUDIO_HIGHLIGHTS.includes(input.highlight as AudioHighlight) ? (input.highlight as AudioHighlight) : DEFAULT_AUDIO_SETTINGS.highlight,
    captions: flag(input.captions, DEFAULT_AUDIO_SETTINGS.captions),
    browserVoice: flag(input.browserVoice, DEFAULT_AUDIO_SETTINGS.browserVoice),
  };
}

/**
 * Rectangle de la bulle à mettre en avant, en pixels de l'image affichée :
 * la boîte du texte traduit sur une page rendue, le contour du texte d'origine
 * sinon. `scale` : largeur affichée sur largeur de la page.
 */
export function zoneRect(
  zone: { box: { x: number; y: number; width: number; height: number; rotation: number }; bounds: { x: number; y: number; width: number; height: number } },
  translated: boolean,
  scale: number,
  margin = 6,
): { left: number; top: number; width: number; height: number; rotation: number } {
  const source = translated ? zone.box : zone.bounds;
  return {
    left: source.x * scale - margin,
    top: source.y * scale - margin,
    width: source.width * scale + 2 * margin,
    height: source.height * scale + 2 * margin,
    rotation: translated ? zone.box.rotation : 0,
  };
}
