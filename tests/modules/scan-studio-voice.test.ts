/**
 * Lecture à voix haute : le texte que lit la voix, la voix qui revient à
 * chaque zone, ce qui rend une voix enregistrée périmée, le contrôle de ce qui
 * arrive du navigateur, et le surlignage du mot lu.
 */

import { describe, expect, it } from "vitest";
import { createJob, finishVoices } from "@/modules/scan-studio/lib/chapter-job-state";
import { parseAudioSettings, readerKeyAction, zoneRect, DEFAULT_AUDIO_SETTINGS } from "@/modules/scan-studio/lib/reader";
import type { RegionVoice, ScanRegion, VoiceCast } from "@/modules/scan-studio/lib/types";
import {
  alignWordsToText,
  castOf,
  defaultRole,
  isSpoken,
  isVoiceFresh,
  roleFor,
  sanitizeCast,
  sanitizeRegionVoice,
  speechText,
  voiceCacheKey,
  voiceState,
  wordAt,
} from "@/modules/scan-studio/lib/voice";

const cast: VoiceCast = {
  dialogue: { voice: "siwis", speed: 1, tone: "balanced" },
  narration: { voice: "gilles", speed: 0.9 },
  characters: [{ id: "hero00000001", name: "Kai", role: { voice: "edge:fr-FR-HenriNeural", speed: 1.1 } }],
};

const voice = (extra: Partial<RegionVoice> = {}): RegionVoice => ({
  file: "0123456789abcdef0123456789abcdef.mp3",
  text: "Bonjour.",
  voice: "siwis",
  speed: 1,
  tone: "balanced",
  durationMs: 900,
  words: [{ text: "Bonjour.", startMs: 0, endMs: 800 }],
  at: 1,
  ...extra,
});

const zone = (extra: Partial<ScanRegion> = {}) =>
  ({ kind: "dialogue", translation: { text: "Bonjour." }, ...extra }) as Pick<ScanRegion, "kind" | "speaker" | "translation" | "voice">;

describe("speechText", () => {
  it("recolle un mot coupé en fin de ligne et réunit les points de suspension", () => {
    expect(speechText("Il est réin-\ncarné...")).toBe("Il est réincarné…");
  });

  it("remet en minuscules une phrase en capitales, majuscule en tête de phrase", () => {
    expect(speechText("QUOI ?! TU ES LÀ !")).toBe("Quoi ?! Tu es là !");
  });

  it("garde un sigle court au milieu d'une phrase normale", () => {
    expect(speechText("Le QG est là")).toBe("Le QG est là");
  });

  it("ne lit pas une zone faite de ponctuation ou de signes", () => {
    expect(speechText("... !? ♪")).toBe("");
  });
});

describe("isSpoken", () => {
  it("saute les onomatopées et les zones sans traduction", () => {
    expect(isSpoken({ kind: "dialogue", translation: { text: "Salut" } } as unknown as ScanRegion)).toBe(true);
    expect(isSpoken({ kind: "sfx", translation: { text: "BOUM" } } as unknown as ScanRegion)).toBe(false);
    expect(isSpoken({ kind: "dialogue", translation: { text: "  " } } as unknown as ScanRegion)).toBe(false);
  });
});

describe("voix d'une zone", () => {
  it("prend la voix du personnage, puis celle du type de texte, puis celle des bulles", () => {
    expect(roleFor({ kind: "dialogue", speaker: "hero00000001" }, cast).voice).toBe("edge:fr-FR-HenriNeural");
    expect(roleFor({ kind: "narration" }, cast).voice).toBe("gilles");
    expect(roleFor({ kind: "thought" }, cast).voice).toBe("siwis");
    // Personnage supprimé de la distribution : la zone reprend la voix de son type.
    expect(roleFor({ kind: "dialogue", speaker: "gone00000000" }, cast).voice).toBe("siwis");
  });

  it("propose une voix locale en français, une voix d'Edge ailleurs", () => {
    expect(defaultRole("fr").voice).toBe("siwis");
    expect(defaultRole("en").voice).toMatch(/^edge:en-/);
    expect(castOf({}, "es").dialogue.voice).toMatch(/^edge:es-/);
    expect(castOf({ cast }, "es")).toBe(cast);
  });

  it("dit une voix périmée quand le texte ou la voix ont changé", () => {
    expect(voiceState(zone(), cast)).toBe("none");
    expect(voiceState(zone({ voice: voice() }), cast)).toBe("fresh");
    expect(isVoiceFresh(zone({ voice: voice(), translation: { text: "Au revoir." } as ScanRegion["translation"] }), cast)).toBe(false);
    expect(isVoiceFresh(zone({ voice: voice({ speed: 1.2 }) }), cast)).toBe(false);
    expect(isVoiceFresh(zone({ voice: voice({ tone: "lively" }) }), cast)).toBe(false);
    expect(isVoiceFresh(zone({ voice: voice(), speaker: "hero00000001" }), cast)).toBe(false);
  });

  it("partage le son entre deux zones de même voix et de même texte", () => {
    const role = { voice: "siwis", speed: 1, tone: "balanced" as const };
    expect(voiceCacheKey(role, "Oui.")).toBe(voiceCacheKey({ ...role, speed: 1.0001 }, "Oui."));
    expect(voiceCacheKey(role, "Oui.")).not.toBe(voiceCacheKey(role, "Non."));
    // L'intonation ne compte que pour une voix locale.
    expect(voiceCacheKey({ voice: "openai:nova", speed: 1, tone: "lively" }, "Oui.")).toBe(voiceCacheKey({ voice: "openai:nova", speed: 1 }, "Oui."));
  });
});

describe("sanitizeCast", () => {
  it("garde une distribution correcte et retire l'intonation d'une voix distante", () => {
    const saved = sanitizeCast({ ...cast, characters: [{ ...cast.characters[0], role: { voice: "openai:nova", speed: 1, tone: "lively" } }] });
    expect(saved.narration?.voice).toBe("gilles");
    expect(saved.characters[0].role).toEqual({ voice: "openai:nova", speed: 1 });
  });

  it("refuse une voix inconnue, un personnage sans nom ou un identifiant en double", () => {
    expect(() => sanitizeCast({ dialogue: { voice: "../piper", speed: 1 }, characters: [] })).toThrow(/voix inconnue/);
    expect(() => sanitizeCast({ ...cast, characters: [{ id: "hero00000001", name: "  ", role: cast.dialogue }] })).toThrow(/nom/);
    expect(() => sanitizeCast({ ...cast, characters: [cast.characters[0], cast.characters[0]] })).toThrow(/identifiant/);
  });
});

describe("sanitizeRegionVoice", () => {
  it("garde une voix bien formée", () => {
    expect(sanitizeRegionVoice(voice())).toEqual(voice());
  });

  it("oublie une voix au nom de fichier douteux plutôt que de refuser la page", () => {
    expect(sanitizeRegionVoice(voice({ file: "../secret.mp3" }))).toBeUndefined();
    expect(sanitizeRegionVoice(voice({ speed: 9 }))).toBeUndefined();
    expect(sanitizeRegionVoice("x")).toBeUndefined();
  });
});

describe("surlignage", () => {
  const words = [
    { text: "Tu", startMs: 0, endMs: 200 },
    { text: "viens,", startMs: 200, endMs: 500 },
    { text: "Kai", startMs: 600, endMs: 900 },
  ];

  it("trouve le mot prononcé à un instant", () => {
    expect(wordAt(words, -5)).toBe(-1);
    expect(wordAt(words, 250)).toBe(1);
    expect(wordAt(words, 5000)).toBe(2);
  });

  it("découpe le texte affiché autour des mots minutés, ponctuation comprise", () => {
    const parts = alignWordsToText("Tu viens, Kai ?", words);
    expect(parts.map((part) => part.text).join("")).toBe("Tu viens, Kai ?");
    expect(parts.filter((part) => part.word >= 0).map((part) => part.text)).toEqual(["Tu", "viens", "Kai"]);
  });
});

describe("réglages et touches de la lecture à voix haute", () => {
  it("relit des réglages abîmés avec les valeurs par défaut", () => {
    expect(parseAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings({ rate: 9, highlight: "laser", captions: false })).toMatchObject({ rate: 2, highlight: "outline", captions: false });
  });

  it("L lit ou met en pause, N et B passent d'une bulle à l'autre", () => {
    expect(readerKeyAction({ key: "l" }, "ltr")).toEqual({ type: "audio" });
    expect(readerKeyAction({ key: "N" }, "rtl")).toEqual({ type: "bubble", step: 1 });
    expect(readerKeyAction({ key: "b" }, "ltr")).toEqual({ type: "bubble", step: -1 });
  });

  it("place la mise en avant sur la boîte traduite ou sur le texte d'origine", () => {
    const reading = { box: { x: 100, y: 50, width: 200, height: 100, rotation: 10 }, bounds: { x: 90, y: 40, width: 220, height: 120 } };
    expect(zoneRect(reading, true, 0.5, 0)).toEqual({ left: 50, top: 25, width: 100, height: 50, rotation: 10 });
    expect(zoneRect(reading, false, 0.5, 0)).toEqual({ left: 45, top: 20, width: 110, height: 60, rotation: 0 });
  });
});

describe("compte rendu de la génération des voix", () => {
  it("dit ce qui a été fait, rangé ou manqué", () => {
    const job = createJob("chapter00001", "voice", ["p1", "p2"]);
    const done = finishVoices(job, { voicedPages: 2, made: 5, fromCache: 1, failedZones: 1, failedPages: 0 });
    expect(done.summary).toBe("Voix terminées : 5 voix posées sur 2 pages, 1 déjà rangée, 1 zone sans voix.");
    const halted = finishVoices(job, { voicedPages: 0, made: 0, fromCache: 0, failedZones: 4, failedPages: 0, halted: "Clé refusée" });
    expect(halted.failure).toBe("Clé refusée");
    expect(halted.summary).toMatch(/^Voix interrompues : aucune voix à faire/);
  });
});
