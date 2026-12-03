"use client";

/**
 * Lecteur des voix d'un chapitre, côté navigateur : enchaîne les bulles,
 * suit le mot prononcé pour le surlignage, et peut lire une bulle sans voix
 * enregistrée avec la voix du navigateur (synthèse vocale du système).
 *
 * L'atelier et la visionneuse s'en servent tous les deux, par `useVoicePlayer`.
 */

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { VoiceWord } from "./types";
import { wordAt } from "./voice";

export interface PlayItem {
  /** Identifiant de la zone lue. */
  key: string;
  text: string;
  /** Son enregistré ; absent, l'élément le demande à `load`, sinon la voix du navigateur le lit. */
  url?: string;
  words?: VoiceWord[];
  /** Obtient le son au moment de le lire (atelier : synthèse de la zone). `null` : rien à lire. */
  load?: () => Promise<{ url: string; words: VoiceWord[] } | null>;
}

export interface PlayerOptions {
  /** Vitesse de lecture, appliquée au son (la hauteur de la voix ne change pas). */
  rate: number;
  volume: number;
  /** Silence entre deux bulles. */
  gapMs: number;
  /** Lire avec la voix du navigateur une bulle qui n'a pas de voix enregistrée. */
  browserVoice: boolean;
  /** Langue de la voix du navigateur. */
  language: string;
  /** Nom affiché par le système (écran verrouillé, touches multimédia). */
  title?: string;
}

export type PlayerStatus = "idle" | "loading" | "playing" | "paused";

export interface PlayerState {
  status: PlayerStatus;
  /** Rang de la bulle lue dans la file ; -1 hors lecture. */
  index: number;
  key: string | null;
  text: string;
  /** Mots de la bulle lue, et celui qui est prononcé (-1 avant le premier). */
  words: VoiceWord[];
  word: number;
  source: "recorded" | "browser" | null;
  /** Bulles de la file. */
  total: number;
  /** Une bulle n'a pas pu être lue : elle est sautée, la raison reste affichée. */
  error?: string;
}

const IDLE: PlayerState = { status: "idle", index: -1, key: null, text: "", words: [], word: -1, source: null, total: 0 };

export const DEFAULT_PLAYER_OPTIONS: PlayerOptions = { rate: 1, volume: 1, gapMs: 350, browserVoice: true, language: "fr" };

/** Mots d'un texte et leur position, pour suivre la voix du navigateur (qui donne une position de caractère). */
function tokenize(text: string): { words: VoiceWord[]; starts: number[] } {
  const words: VoiceWord[] = [];
  const starts: number[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) {
    words.push({ text: match[0], startMs: 0, endMs: 0 });
    starts.push(match.index ?? 0);
  }
  return { words, starts };
}

export function browserVoiceAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

export class VoicePlayer {
  private state: PlayerState = IDLE;
  private listeners = new Set<() => void>();
  private queue: PlayItem[] = [];
  private options: PlayerOptions = DEFAULT_PLAYER_OPTIONS;
  private audio: HTMLAudioElement | null = null;
  private run = 0;
  private gapTimer: number | null = null;
  private frame: number | null = null;
  private utterance: SpeechSynthesisUtterance | null = null;
  /** Une bulle commence : la visionneuse y amène la page. */
  onItem: ((item: PlayItem, index: number) => void) | null = null;
  /** La file est finie. */
  onFinish: (() => void) | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = () => this.state;

  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  setOptions(options: Partial<PlayerOptions>) {
    this.options = { ...this.options, ...options };
    if (this.audio) {
      this.audio.playbackRate = this.options.rate;
      this.audio.volume = this.options.volume;
    }
  }

  private element(): HTMLAudioElement {
    if (!this.audio) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.addEventListener("ended", () => this.finishItem());
      audio.addEventListener("error", () => {
        if (this.state.source === "recorded" && this.state.status !== "idle") this.skip("Son de la bulle illisible.");
      });
      this.audio = audio;
    }
    return this.audio;
  }

  /** Lit la file à partir d'une bulle. */
  play(items: PlayItem[], start = 0) {
    this.halt();
    this.queue = items;
    if (items.length === 0) {
      this.set({ ...IDLE });
      return;
    }
    this.mediaSession();
    void this.startItem(Math.max(0, Math.min(items.length - 1, start)));
  }

  /** Remplace la file sans couper la bulle en cours (zones rechargées, voix arrivées). */
  replaceQueue(items: PlayItem[]) {
    const key = this.state.key;
    this.queue = items;
    const index = key ? items.findIndex((item) => item.key === key) : -1;
    this.set({ total: items.length, ...(index >= 0 ? { index } : {}) });
  }

  pause() {
    if (this.state.status !== "playing" && this.state.status !== "loading") return;
    this.clearGap();
    if (this.state.source === "browser") window.speechSynthesis.pause();
    else this.audio?.pause();
    this.stopTracking();
    this.set({ status: "paused" });
  }

  resume() {
    if (this.state.status !== "paused") return;
    if (this.state.source === "browser") {
      window.speechSynthesis.resume();
      this.set({ status: "playing" });
      return;
    }
    const audio = this.audio;
    // Pause pendant le silence entre deux bulles : on passe à la suivante.
    if (!audio || audio.ended || !audio.src) {
      this.finishItem();
      return;
    }
    void audio.play().catch(() => undefined);
    this.set({ status: "playing" });
    this.track();
  }

  toggle(items: () => PlayItem[], start: () => number) {
    if (this.state.status === "playing" || this.state.status === "loading") this.pause();
    else if (this.state.status === "paused") this.resume();
    else this.play(items(), start());
  }

  next() {
    if (this.state.index < 0) return;
    if (this.state.index + 1 >= this.queue.length) return this.stop();
    void this.startItem(this.state.index + 1);
  }

  previous() {
    if (this.state.index < 0) return;
    void this.startItem(Math.max(0, this.state.index - 1));
  }

  /** Lit une bulle précise de la file. */
  jump(index: number) {
    if (index < 0 || index >= this.queue.length) return;
    this.mediaSession();
    void this.startItem(index);
  }

  stop() {
    this.halt();
    this.set({ ...IDLE });
  }

  dispose() {
    this.stop();
    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      for (const action of ["play", "pause", "nexttrack", "previoustrack"] as const) navigator.mediaSession.setActionHandler(action, null);
    }
  }

  private halt() {
    this.run++;
    this.clearGap();
    this.stopTracking();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    if (this.utterance) {
      this.utterance = null;
      window.speechSynthesis.cancel();
    }
  }

  private clearGap() {
    if (this.gapTimer !== null) window.clearTimeout(this.gapTimer);
    this.gapTimer = null;
  }

  private async startItem(index: number) {
    this.halt();
    const run = this.run;
    const item = this.queue[index];
    if (!item) return this.stop();
    this.set({ status: "loading", index, key: item.key, text: item.text, words: item.words ?? [], word: -1, source: null, total: this.queue.length, error: undefined });
    this.onItem?.(item, index);
    // La page a pu arrêter la lecture en voyant la bulle (fin des pages affichées).
    if (run !== this.run) return;

    let url = item.url;
    let words = item.words ?? [];
    if (!url && item.load) {
      try {
        const loaded = await item.load();
        if (run !== this.run) return;
        if (loaded) {
          url = loaded.url;
          words = loaded.words;
        }
      } catch (error) {
        if (run !== this.run) return;
        // La synthèse a échoué : la voix du navigateur prend le relais si elle est permise.
        if (!this.options.browserVoice || !browserVoiceAvailable()) return this.skip(error instanceof Error ? error.message : "Voix indisponible.");
      }
    }

    if (url) {
      const audio = this.element();
      audio.src = url;
      audio.playbackRate = this.options.rate;
      audio.volume = this.options.volume;
      this.set({ words, source: "recorded" });
      try {
        await audio.play();
      } catch {
        if (run !== this.run) return;
        // Lecture refusée par le navigateur (pas de geste de l'utilisateur) : on attend « Lire ».
        this.set({ status: "paused" });
        return;
      }
      if (run !== this.run) return;
      this.set({ status: "playing" });
      this.track();
      return;
    }

    if (this.options.browserVoice && browserVoiceAvailable()) return this.speakWithBrowser(item, run);
    // Ni son ni voix du navigateur : la bulle est sautée sans bruit.
    this.finishItem();
  }

  private speakWithBrowser(item: PlayItem, run: number) {
    const { words, starts } = tokenize(item.text);
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.lang = this.options.language;
    utterance.rate = this.options.rate;
    utterance.volume = this.options.volume;
    const voices = window.speechSynthesis.getVoices();
    const language = this.options.language.slice(0, 2).toLowerCase();
    const voice = voices.find((entry) => entry.lang.toLowerCase().startsWith(language) && entry.localService) ?? voices.find((entry) => entry.lang.toLowerCase().startsWith(language));
    if (voice) utterance.voice = voice;
    utterance.onboundary = (event) => {
      if (run !== this.run || event.name !== "word") return;
      let found = -1;
      for (let index = 0; index < starts.length && starts[index] <= event.charIndex; index++) found = index;
      this.set({ word: found });
    };
    utterance.onend = () => {
      if (run === this.run && this.utterance === utterance) {
        this.utterance = null;
        this.finishItem();
      }
    };
    utterance.onerror = (event) => {
      if (run !== this.run || event.error === "interrupted" || event.error === "canceled") return;
      this.utterance = null;
      this.skip("La voix du navigateur n’a pas pu lire cette bulle.");
    };
    this.utterance = utterance;
    this.set({ status: "playing", source: "browser", words });
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  private skip(message: string) {
    this.set({ error: message });
    this.finishItem();
  }

  private finishItem() {
    this.stopTracking();
    const run = this.run;
    const nextIndex = this.state.index + 1;
    this.set({ word: this.state.words.length - 1 });
    if (nextIndex >= this.queue.length) {
      this.set({ ...IDLE });
      this.onFinish?.();
      return;
    }
    this.clearGap();
    this.gapTimer = window.setTimeout(() => {
      this.gapTimer = null;
      if (run === this.run && this.state.status !== "paused") void this.startItem(nextIndex);
    }, this.options.gapMs);
  }

  private track() {
    this.stopTracking();
    const step = () => {
      const audio = this.audio;
      if (!audio || this.state.source !== "recorded") return;
      const word = wordAt(this.state.words, audio.currentTime * 1000);
      if (word !== this.state.word) this.set({ word });
      this.frame = window.requestAnimationFrame(step);
    };
    this.frame = window.requestAnimationFrame(step);
  }

  private stopTracking() {
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  /** Touches multimédia et écran verrouillé du téléphone. */
  private mediaSession() {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      if (this.options.title) navigator.mediaSession.metadata = new MediaMetadata({ title: this.options.title, artist: "Lecture à voix haute" });
      navigator.mediaSession.setActionHandler("play", () => this.resume());
      navigator.mediaSession.setActionHandler("pause", () => this.pause());
      navigator.mediaSession.setActionHandler("nexttrack", () => this.next());
      navigator.mediaSession.setActionHandler("previoustrack", () => this.previous());
    } catch {
      // Navigateur sans ces commandes : la lecture marche sans elles.
    }
  }
}

/** Un lecteur pour la page, arrêté quand elle se ferme. */
export function useVoicePlayer(options: Partial<PlayerOptions>): { player: VoicePlayer; state: PlayerState } {
  const ref = useRef<VoicePlayer | null>(null);
  ref.current ??= new VoicePlayer();
  const player = ref.current;
  const state = useSyncExternalStore(player.subscribe, player.getState, () => IDLE);
  const { rate, volume, gapMs, browserVoice, language, title } = options;
  useEffect(() => {
    player.setOptions({
      ...(rate !== undefined ? { rate } : {}),
      ...(volume !== undefined ? { volume } : {}),
      ...(gapMs !== undefined ? { gapMs } : {}),
      ...(browserVoice !== undefined ? { browserVoice } : {}),
      ...(language !== undefined ? { language } : {}),
      ...(title !== undefined ? { title } : {}),
    });
  }, [player, rate, volume, gapMs, browserVoice, language, title]);
  useEffect(() => () => player.dispose(), [player]);
  return { player, state };
}
