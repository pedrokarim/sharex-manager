/**
 * Taille des envois à un modèle de langage, pour traduire un chapitre en
 * quelques appels au lieu d'un par bulle.
 *
 * Ce qui est mesuré, pas deviné :
 *
 * - la fenêtre de contexte : pour Codex, lue dans `models_cache.json` que
 *   Codex tient à jour dans `CODEX_HOME` (fenêtre × part utilisable, le plus
 *   petit des modèles proposés) ; pour les API, la fiche du modèle ;
 * - le coût réel d'un envoi : après chaque appel, les jetons d'entrée et de
 *   sortie que le fournisseur annonce, et la durée. Une droite ajustée sur les
 *   derniers appels donne le surcoût fixe (consignes de Codex lui-même) et le
 *   rapport entre notre estimation et le compte du fournisseur ;
 *   `data/ai/calibration.json` les garde d'un redémarrage à l'autre.
 *
 * Un lot est borné par la sortie attendue (une réponse trop longue ralentit et
 * se trompe plus), par la durée attendue (bien sous le délai d'abandon) et par
 * l'entrée (jamais plus de la moitié de la fenêtre).
 */

import fs from "fs";
import os from "os";
import path from "path";
import { dataRoot, readJson, writeJson } from "../../store";
import type { AiModelRef, AiUsage } from "./providers";

// ─── Estimation des jetons ───────────────────────────────────────

/** Écritures où un signe coûte à peu près un jeton : idéogrammes, kana, hangul. */
const DENSE_SCRIPT = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿ｦ-ﾟ]/gu;

/** Jetons d'un texte, estimés sans tokenizer : un par signe dense, un pour quatre caractères ailleurs. */
export function estimateTokens(text: string): number {
  const dense = text.match(DENSE_SCRIPT)?.length ?? 0;
  const rest = text.length - dense;
  return Math.ceil(dense * 1.1 + rest / 4);
}

// ─── Ce que chaque modèle accepte ────────────────────────────────

export interface ModelLimits {
  /** Jetons d'entrée utilisables. */
  contextTokens: number;
  /** Plus longue réponse que le modèle accepte d'écrire. */
  maxOutputTokens: number;
  /** D'où vient la fenêtre : lue chez le fournisseur ou fiche par défaut. */
  measured: boolean;
}

const API_LIMITS: Record<string, Omit<ModelLimits, "measured">> = {
  "gpt-4o-mini": { contextTokens: 128_000, maxOutputTokens: 16_384 },
  "gpt-4o": { contextTokens: 128_000, maxOutputTokens: 16_384 },
  "gemini-2.5-flash": { contextTokens: 1_048_576, maxOutputTokens: 65_536 },
  "gemini-2.5-pro": { contextTokens: 1_048_576, maxOutputTokens: 65_536 },
  "gemini-3.5-flash": { contextTokens: 1_048_576, maxOutputTokens: 65_536 },
};
const FALLBACK_LIMITS: Omit<ModelLimits, "measured"> = { contextTokens: 128_000, maxOutputTokens: 16_384 };

interface CodexModelEntry {
  visibility?: unknown;
  context_window?: unknown;
  effective_context_window_percent?: unknown;
}

/** Fenêtre utilisable des modèles que Codex propose, d'après son cache ; `null` sans cache lisible. */
export function codexContextWindow(codexHome: string | undefined = process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex")): number | null {
  try {
    const cache = JSON.parse(fs.readFileSync(path.join(/* turbopackIgnore: true */ codexHome, "models_cache.json"), "utf-8")) as { models?: CodexModelEntry[] };
    const windows = (cache.models ?? [])
      .filter((model) => model.visibility === "list")
      .map((model) => {
        const window = Number(model.context_window);
        const percent = Number(model.effective_context_window_percent);
        return Number.isFinite(window) && window > 0 ? Math.floor(window * (Number.isFinite(percent) && percent > 0 ? percent / 100 : 1)) : 0;
      })
      .filter((window) => window > 0);
    return windows.length > 0 ? Math.min(...windows) : null;
  } catch {
    return null;
  }
}

export function modelLimits(ref: AiModelRef): ModelLimits {
  if (ref.provider === "codex") {
    const window = codexContextWindow();
    return { contextTokens: window ?? FALLBACK_LIMITS.contextTokens, maxOutputTokens: 32_000, measured: window !== null };
  }
  const known = API_LIMITS[ref.model];
  return { ...(known ?? FALLBACK_LIMITS), measured: false };
}

// ─── Mesures des appels ──────────────────────────────────────────

export interface CallSample {
  /** Jetons que nous avions estimés pour tout le texte envoyé. */
  estimatedInput: number;
  /** Jetons estimés des seuls textes à traduire. */
  estimatedSource: number;
  input: number;
  output: number;
  durationMs: number;
  at: number;
}

export interface Calibration {
  /** Jetons ajoutés à chaque appel par le fournisseur (consignes de l'outil…). */
  overhead: number;
  /** Jetons comptés par le fournisseur pour un jeton estimé. */
  inputRatio: number;
  /** Jetons de réponse (raisonnement compris) par jeton de texte à traduire. */
  outputRatio: number;
  /** Durée d'un appel : une part fixe et une part par jeton de réponse. */
  fixedMs: number;
  msPerOutputToken: number;
  samples: number;
}

/** Ce qu'on suppose avant toute mesure : prudent, pour ne jamais envoyer trop. */
export const DEFAULT_CALIBRATION: Record<string, Omit<Calibration, "samples">> = {
  codex: { overhead: 12_000, inputRatio: 1.2, outputRatio: 4, fixedMs: 15_000, msPerOutputToken: 25 },
  api: { overhead: 200, inputRatio: 1.2, outputRatio: 3, fixedMs: 3_000, msPerOutputToken: 15 },
};

const KEPT_SAMPLES = 30;
const calibrationFile = () => path.join(/* turbopackIgnore: true */ dataRoot(), "ai", "calibration.json");
const familyOf = (ref: AiModelRef) => (ref.provider === "codex" ? "codex" : `${ref.provider}:${ref.model}`);

type SampleStore = Record<string, CallSample[]>;

function readSamples(): SampleStore {
  return readJson<SampleStore>(calibrationFile()) ?? {};
}

/** Note la mesure d'un appel réussi. Une mesure qui ne s'écrit pas ne fait jamais échouer la traduction. */
export function recordCallSample(ref: AiModelRef, sample: CallSample) {
  try {
    const store = readSamples();
    const family = familyOf(ref);
    store[family] = [...(store[family] ?? []), sample].slice(-KEPT_SAMPLES);
    writeJson(calibrationFile(), store);
  } catch (error) {
    console.error("[scan-studio] mesure d’appel non enregistrée :", error);
  }
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Droite des moindres carrés `y = a + b·x` ; `null` si les x ne varient pas assez pour la tracer. */
function fitLine(points: { x: number; y: number }[]): { a: number; b: number } | null {
  if (points.length < 3) return null;
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const varianceX = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  if (varianceX < 1 || varianceX / points.length < (meanX * 0.1) ** 2) return null;
  const b = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / varianceX;
  return { a: meanY - b * meanX, b };
}

/** Calibration tirée des mesures ; ce qu'elles ne disent pas reste à la valeur prudente. */
export function calibrate(samples: CallSample[], defaults: Omit<Calibration, "samples">): Calibration {
  const usable = samples.filter((sample) => sample.input > 0 && sample.estimatedInput > 0 && sample.estimatedSource > 0);
  if (usable.length === 0) return { ...defaults, samples: 0 };

  const calibration: Calibration = { ...defaults, samples: usable.length };
  const input = fitLine(usable.map((sample) => ({ x: sample.estimatedInput, y: sample.input })));
  if (input && input.b > 0.3 && input.b < 5 && input.a >= 0) {
    calibration.overhead = Math.round(input.a);
    calibration.inputRatio = input.b;
  } else {
    // Pas assez d'écart entre les envois pour séparer les deux : le surcoût
    // reste la valeur prudente, le rapport se lit sur ce qui dépasse.
    const ratios = usable.map((sample) => Math.max(0, sample.input - defaults.overhead) / sample.estimatedInput).filter((ratio) => ratio > 0.3 && ratio < 5);
    if (ratios.length > 0) calibration.inputRatio = median(ratios);
  }
  const outputs = usable.filter((sample) => sample.output > 0).map((sample) => sample.output / sample.estimatedSource);
  // La médiane, majorée d'un quart : une réponse plus longue que d'habitude ne doit pas faire déborder le lot.
  if (outputs.length > 0) calibration.outputRatio = Math.max(1, median(outputs) * 1.25);
  const timing = fitLine(usable.filter((sample) => sample.output > 0).map((sample) => ({ x: sample.output, y: sample.durationMs })));
  if (timing && timing.b > 0 && timing.a >= 0) {
    calibration.fixedMs = Math.round(timing.a);
    calibration.msPerOutputToken = timing.b;
  } else {
    const speeds = usable.filter((sample) => sample.output > 0).map((sample) => Math.max(0, sample.durationMs - defaults.fixedMs) / sample.output);
    if (speeds.length > 0) calibration.msPerOutputToken = Math.max(1, median(speeds));
  }
  return calibration;
}

export function calibrationFor(ref: AiModelRef): Calibration {
  const defaults = DEFAULT_CALIBRATION[ref.provider === "codex" ? "codex" : "api"];
  return calibrate(readSamples()[familyOf(ref)] ?? [], defaults);
}

/** Mesure à noter après un appel : ce qu'on avait estimé, ce que le fournisseur a compté. */
export function sampleOf(estimate: { input: number; source: number }, usage: AiUsage, durationMs: number, at = Date.now()): CallSample {
  return { estimatedInput: estimate.input, estimatedSource: estimate.source, input: usage.input, output: usage.output, durationMs, at };
}

// ─── Bornes d'un lot ─────────────────────────────────────────────

export interface BatchBudget {
  /** Jetons estimés (à notre façon) que le texte envoyé peut atteindre. */
  maxInputEstimate: number;
  /** Jetons estimés des seuls textes à traduire. */
  maxSourceEstimate: number;
  /** Zones par appel au plus : une réponse se vérifie zone par zone. */
  maxZones: number;
  /** Délai d'abandon d'un appel. */
  timeoutMs: number;
}

/** Réponse visée au plus par appel, même si le modèle en accepte davantage. */
export const TARGET_OUTPUT_TOKENS = 8_000;
const MAX_ZONES_PER_CALL = 160;
export const BATCH_TIMEOUT_MS = 6 * 60_000;

export function batchBudget(limits: ModelLimits, calibration: Calibration): BatchBudget {
  const outputCap = Math.min(limits.maxOutputTokens, TARGET_OUTPUT_TOKENS);
  // Un appel doit finir en moins de la moitié du délai : le reste couvre une réponse plus lente que d'habitude.
  const timeCap = Math.max(0, (BATCH_TIMEOUT_MS * 0.5 - calibration.fixedMs) / calibration.msPerOutputToken);
  const sourceByOutput = Math.min(outputCap, timeCap) / calibration.outputRatio;
  const maxInputEstimate = Math.max(1_000, Math.floor((limits.contextTokens * 0.5 - calibration.overhead) / calibration.inputRatio));
  return {
    maxInputEstimate,
    maxSourceEstimate: Math.max(200, Math.floor(sourceByOutput)),
    maxZones: MAX_ZONES_PER_CALL,
    timeoutMs: BATCH_TIMEOUT_MS,
  };
}
