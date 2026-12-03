/**
 * Lecture à voix haute des chapitres : des règles pures, partagées par le
 * serveur (synthèse, tâche de chapitre) et le navigateur (atelier,
 * visionneuse).
 *
 * Les voix sont celles du module de clip (Piper sur ce serveur, Edge, Azure,
 * OpenAI, Google, ElevenLabs). Chaque zone traduite reçoit la voix de son
 * personnage, sinon celle de son type de texte ; le son est rangé sous une
 * empreinte du texte et de la voix, et se réutilise tant que ni l'un ni
 * l'autre ne change.
 */

import { cleanSpeed, isToneId, isVoiceId, voiceSourceOf } from "@/modules/clip-studio/lib/voice-settings";
import { SKIPPED_KINDS } from "./translate-zones";
import { MODULE_NAME, isId, type CastMember, type RegionKind, type RegionVoice, type ScanRegion, type VoiceCast, type VoiceRole, type VoiceWord } from "./types";

/** Sous-dossier des sons, dans les données du module. */
export const VOICES_AREA = "voices";

/** Nom d'un son de voix : l'empreinte de sa clé, en MP3. */
export const VOICE_FILE_PATTERN = /^[a-f0-9]{32}\.mp3$/;

export const voiceUrl = (file: string) => `/api/modules/${MODULE_NAME}/data/${VOICES_AREA}/${file}`;

export const VOICE_LIMITS = {
  /** Personnages par dossier. */
  characters: 80,
  /** Longueur d'un nom de personnage. */
  name: 60,
  /** Mots minutés par zone. */
  words: 2000,
  /** Texte lu d'une zone, en caractères. */
  text: 2000,
};

// ─── Texte lu ────────────────────────────────────────────────────

/** Signes laissés par la lecture des bulles ou le lettrage, qu'une voix prononcerait pour rien. */
const NOISE = /[[\]{}<>§|\\/_*~#^=+@¤°•·♪♫♥★☆※「」『』【】〈〉《》]/g;

/**
 * Texte d'une zone tel qu'une voix doit le lire : signes parasites retirés,
 * points de suspension réunis, et une phrase écrite toute en capitales
 * remise en minuscules (une voix épellerait parfois un mot en capitales).
 */
export function speechText(raw: string): string {
  let text = String(raw ?? "")
    // Mot coupé en fin de ligne : « ré-\nincarné ».
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, "$1$2")
    .replace(NOISE, " ")
    .replace(/\.{3,}/g, "…")
    .replace(/\s+/g, " ")
    .trim();
  const letters = text.match(/\p{L}/gu) ?? [];
  const upper = letters.filter((letter) => letter !== letter.toLowerCase() && letter === letter.toUpperCase()).length;
  if (letters.length >= 4 && upper / letters.length > 0.8) {
    text = text.toLowerCase().replace(/(^|[.!?…]\s+)(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
  }
  // Rien que de la ponctuation : rien à dire.
  return /[\p{L}\p{N}]/u.test(text) ? text.slice(0, VOICE_LIMITS.text) : "";
}

/** La zone se lit à voix haute : texte de bulle (pas onomatopée ni décor), avec une traduction. */
export function isSpoken(region: Pick<ScanRegion, "kind" | "translation">, skipKinds: RegionKind[] = SKIPPED_KINDS): boolean {
  return !skipKinds.includes(region.kind) && speechText(region.translation.text) !== "";
}

// ─── Distribution des voix ───────────────────────────────────────

/** Voix proposée d'office pour une langue : une voix locale en français, une voix d'Edge sinon. */
const DEFAULT_VOICES: Record<string, string> = {
  fr: "siwis",
  en: "edge:en-US-AriaNeural",
  es: "edge:es-ES-ElviraNeural",
  de: "edge:de-DE-KatjaNeural",
  it: "edge:it-IT-ElsaNeural",
  pt: "edge:pt-BR-FranciscaNeural",
  nl: "edge:nl-NL-ColetteNeural",
  pl: "edge:pl-PL-ZofiaNeural",
  ja: "edge:ja-JP-NanamiNeural",
  ko: "edge:ko-KR-SunHiNeural",
  zh: "edge:zh-CN-XiaoxiaoNeural",
  ar: "edge:ar-SA-ZariyahNeural",
  ru: "edge:ru-RU-SvetlanaNeural",
};

export function defaultRole(language: string): VoiceRole {
  const voice = DEFAULT_VOICES[String(language ?? "").slice(0, 2).toLowerCase()] ?? DEFAULT_VOICES.en;
  return voiceSourceOf(voice) === "piper" ? { voice, speed: 1, tone: "balanced" } : { voice, speed: 1 };
}

export function defaultCast(language: string): VoiceCast {
  return { dialogue: defaultRole(language), characters: [] };
}

/** Les voix d'un dossier, ou celles proposées d'office pour la langue de la traduction. */
export function castOf(folder: { cast?: VoiceCast }, language: string): VoiceCast {
  return folder.cast ?? defaultCast(language);
}

/** Voix d'une zone : celle de son personnage, sinon celle de son type de texte. */
export function roleFor(region: Pick<ScanRegion, "kind" | "speaker">, cast: VoiceCast): VoiceRole {
  if (region.speaker) {
    const member = cast.characters.find((entry) => entry.id === region.speaker);
    if (member) return member.role;
  }
  if (region.kind === "narration") return cast.narration ?? cast.dialogue;
  if (region.kind === "thought") return cast.thought ?? cast.dialogue;
  return cast.dialogue;
}

/** Nom du personnage d'une zone, s'il existe encore dans la distribution. */
export function speakerName(region: Pick<ScanRegion, "speaker">, cast: VoiceCast): string | undefined {
  return region.speaker ? cast.characters.find((entry) => entry.id === region.speaker)?.name : undefined;
}

/** Le débit compte au centième, et l'intonation seulement pour une voix locale. */
function sameRole(a: VoiceRole, b: VoiceRole): boolean {
  const local = voiceSourceOf(a.voice) === "piper";
  return a.voice === b.voice && Math.round(a.speed * 100) === Math.round(b.speed * 100) && (!local || (a.tone ?? "balanced") === (b.tone ?? "balanced"));
}

/** La voix enregistrée lit encore le texte de la zone, avec la voix qui lui revient. */
export function isVoiceFresh(region: Pick<ScanRegion, "kind" | "speaker" | "translation" | "voice">, cast: VoiceCast): boolean {
  const voice = region.voice;
  if (!voice) return false;
  return voice.text === speechText(region.translation.text) && sameRole(voice, roleFor(region, cast));
}

/** Où en est la voix d'une zone lue à voix haute. */
export type VoiceState = "none" | "fresh" | "stale";

export function voiceState(region: Pick<ScanRegion, "kind" | "speaker" | "translation" | "voice">, cast: VoiceCast): VoiceState {
  if (!region.voice) return "none";
  return isVoiceFresh(region, cast) ? "fresh" : "stale";
}

/** Ce qui décide du son : la voix réglée et le texte. Deux zones qui partagent la clé partagent le fichier. */
export function voiceCacheKey(role: VoiceRole, text: string): string {
  const local = voiceSourceOf(role.voice) === "piper";
  return JSON.stringify([role.voice, Math.round(cleanSpeed(role.speed) * 100) / 100, local ? (role.tone ?? "balanced") : "", text]);
}

/** Identifiant d'un personnage : douze minuscules et chiffres, comme les autres objets du module. */
export function newCastId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

// ─── Contrôle de ce qui arrive du navigateur ─────────────────────

function sanitizeRole(value: unknown, where: string): VoiceRole {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${where} : voix mal formée.`);
  const input = value as Record<string, unknown>;
  if (!isVoiceId(input.voice)) throw new Error(`${where} : voix inconnue.`);
  const role: VoiceRole = { voice: input.voice, speed: Math.round(cleanSpeed(input.speed) * 100) / 100 };
  if (voiceSourceOf(input.voice) === "piper" && isToneId(input.tone)) role.tone = input.tone;
  return role;
}

function optionalRole(value: unknown, where: string): VoiceRole | undefined {
  return value === undefined || value === null ? undefined : sanitizeRole(value, where);
}

/** Distribution des voix d'un dossier, telle qu'elle s'enregistre. Lève une erreur en français. */
export function sanitizeCast(value: unknown): VoiceCast {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Voix du dossier mal formées.");
  const input = value as Record<string, unknown>;
  const characters = Array.isArray(input.characters) ? input.characters : [];
  if (characters.length > VOICE_LIMITS.characters) throw new Error(`Trop de personnages (${VOICE_LIMITS.characters} au plus).`);
  const seen = new Set<string>();
  const members: CastMember[] = characters.map((entry, index) => {
    const where = `Personnage ${index + 1}`;
    if (!entry || typeof entry !== "object") throw new Error(`${where} : mal formé.`);
    const fields = entry as Record<string, unknown>;
    if (!isId(fields.id) || seen.has(fields.id)) throw new Error(`${where} : identifiant invalide.`);
    seen.add(fields.id);
    const name = String(fields.name ?? "").replace(/\s+/g, " ").trim().slice(0, VOICE_LIMITS.name);
    if (!name) throw new Error(`${where} : donnez-lui un nom.`);
    return { id: fields.id, name, role: sanitizeRole(fields.role, where) };
  });
  const cast: VoiceCast = { dialogue: sanitizeRole(input.dialogue, "Voix des bulles"), characters: members };
  const narration = optionalRole(input.narration, "Voix de la narration");
  const thought = optionalRole(input.thought, "Voix des pensées");
  if (narration) cast.narration = narration;
  if (thought) cast.thought = thought;
  return cast;
}

const finite = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

/**
 * Voix enregistrée d'une zone, relue avec tolérance : mal formée, elle est
 * simplement oubliée (elle se refait), sans faire refuser la page.
 */
export function sanitizeRegionVoice(value: unknown): RegionVoice | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  if (typeof input.file !== "string" || !VOICE_FILE_PATTERN.test(input.file)) return undefined;
  if (typeof input.text !== "string" || !input.text || input.text.length > VOICE_LIMITS.text) return undefined;
  if (!isVoiceId(input.voice) || !finite(input.speed, 0.5, 2) || !finite(input.durationMs, 0, 3_600_000) || !finite(input.at, 0, Number.MAX_SAFE_INTEGER)) return undefined;
  const words: VoiceWord[] = [];
  for (const entry of Array.isArray(input.words) ? input.words.slice(0, VOICE_LIMITS.words) : []) {
    const word = entry as Record<string, unknown> | null;
    if (!word || typeof word.text !== "string" || !finite(word.startMs, 0, 3_600_000) || !finite(word.endMs, 0, 3_600_000)) continue;
    words.push({ text: word.text.slice(0, 100), startMs: Math.round(word.startMs as number), endMs: Math.round(word.endMs as number) });
  }
  return {
    file: input.file,
    text: input.text,
    voice: input.voice,
    speed: input.speed as number,
    ...(typeof input.tone === "string" && isToneId(input.tone) ? { tone: input.tone } : {}),
    durationMs: Math.round(input.durationMs as number),
    words,
    at: Math.round(input.at as number),
  };
}

// ─── Surlignage ──────────────────────────────────────────────────

/** Mot prononcé à un instant du son ; -1 avant le premier mot. */
export function wordAt(words: readonly VoiceWord[], timeMs: number): number {
  let found = -1;
  for (let index = 0; index < words.length; index++) {
    if (words[index].startMs <= timeMs) found = index;
    else break;
  }
  return found;
}

/**
 * Découpe le texte affiché en morceaux, chacun rattaché au mot minuté qu'il
 * contient : de quoi surligner le mot lu dans le texte tel qu'il s'écrit,
 * ponctuation comprise. Un mot minuté introuvable dans le texte est sauté.
 */
export function alignWordsToText(text: string, words: readonly VoiceWord[]): { text: string; word: number }[] {
  const parts: { text: string; word: number }[] = [];
  const lower = text.toLowerCase();
  let cursor = 0;
  words.forEach((word, index) => {
    const needle = word.text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!needle) return;
    const at = lower.indexOf(needle, cursor);
    if (at < 0 || at - cursor > 80) return;
    if (at > cursor) parts.push({ text: text.slice(cursor, at), word: -1 });
    parts.push({ text: text.slice(at, at + needle.length), word: index });
    cursor = at + needle.length;
  });
  if (cursor < text.length) parts.push({ text: text.slice(cursor), word: -1 });
  return parts;
}
