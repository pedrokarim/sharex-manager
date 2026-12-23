/**
 * Surface exposée à l'interface.
 *
 * Chaque fonction exportée devient automatiquement appelable depuis le client
 * par `/api/modules/call-function`. Le fichier reste donc volontairement mince :
 * il valide, délègue, et ne contient aucune logique métier.
 */

import { enhancePrompt as runEnhancePrompt } from "./lib/enhance";
import type { EnhanceRequest } from "./lib/enhance-options";
import fs from "fs";
import path from "path";
import type {
  GallerySourceImport,
  GallerySourceItem,
  GallerySourcePage,
  GallerySourceQuery,
  ModuleHooks,
} from "@/types/modules";
import {
  getCatalog,
  probeCliEngines,
  testApiKey,
  type CliEngineStatus,
  type CustomEngineConfig,
  type ModelAvailability,
} from "./lib/engines/registry";
import { buildEngineConfig, saveToGallery, upscaleImage } from "./lib/generate";
import { fetchRemoteImage } from "./lib/remote-image";
import { cleanCopy, inspectMany, inspectOne } from "./lib/provenance-service";
import {
  cancelJob,
  clearFinishedJobs,
  enqueueJob,
  getJob,
  listJobs,
  type EnqueueInput,
} from "./lib/jobs";
import {
  API_ENGINE_IDS,
  IMAGES_DIR,
  apiKeyComesFromEnv,
  ensureDataDirs,
  envVariableFor,
  randomSlug,
  readCollections,
  readHistory,
  readPipelines,
  readSecrets,
  historyItemFiles,
  removeImageFiles,
  resolveApiKeys,
  setInjectedSettings,
  writeCollections,
  writeHistory,
  writePipelines,
  writeSecrets,
  type Collection,
  type CollectionAnchor,
  type HistoryItem,
  type Pipeline,
} from "./lib/store";

import { assertSandboxSetting } from "./lib/engines/sandbox";
import {
  listLibrary,
  resolveLibraryReferences,
  removeLibraryEntry,
  saveToLibrary,
  updateLibraryEntry,
  type LibraryReference,
  type SaveReferenceInput,
} from "./lib/reference-library";
import type { ReferenceRole } from "./lib/reference-roles";
import type { AiModuleReport, AiProviderId } from "@/lib/ai-usage/types";
// ─── Catalogue et moteurs ────────────────────────────────────────

export interface CatalogPayload {
  models: ModelAvailability[];
  cli: CliEngineStatus[];
  apiEngines: {
    id: string;
    label: string;
    configured: boolean;
    fromEnv: boolean;
    hint: string;
    envVariable?: string;
  }[];
}

const API_ENGINE_LABELS: Record<string, string> = {
  openai: "OpenAI",
  stability: "Stability AI",
  google: "Google AI",
};

/** Renseigne l'interface sur l'état des clés sans jamais les renvoyer. */
function describeApiEngines() {
  const keys = resolveApiKeys();
  return API_ENGINE_IDS.map((id) => {
    const value = keys[id] ?? "";
    return {
      id,
      label: API_ENGINE_LABELS[id] ?? id,
      configured: value.length > 0,
      fromEnv: apiKeyComesFromEnv(id),
      // Les quatre derniers caractères suffisent à reconnaître une clé sans
      // l'exposer.
      hint: value ? `••••••••${value.slice(-4)}` : "",
      envVariable: envVariableFor(id),
    };
  });
}

/**
 * Catalogue pour le studio, ouvert à tout compte : sans le chemin des
 * exécutables, le compte connecté aux CLI (souvent une adresse e-mail) ni la
 * fin des clés, qui ne servent qu'à la page des réglages.
 */
export async function getCatalogue(): Promise<CatalogPayload> {
  const full = await getEngineDetails();
  return {
    ...full,
    cli: full.cli.map((engine) => ({ ...engine, binaryPath: null, configuredPath: undefined, account: null })),
    apiEngines: full.apiEngines.map((engine) => ({ ...engine, hint: "" })),
  };
}

/**
 * Assistant d'écriture : corrige, enrichit ou réécrit le prompt d'une image
 * (trois niveaux), avec des renforts d'ambiance et une demande libre.
 */
export async function enhancePrompt(input: Partial<EnhanceRequest>): Promise<{ prompt: string }> {
  return runEnhancePrompt(input);
}

/** Catalogue complet, pour la page des réglages (réservé aux admins). */
export async function getEngineDetails(): Promise<CatalogPayload> {
  const config = buildEngineConfig();
  const { models, cli } = await getCatalog(config);
  return { models, cli, apiEngines: describeApiEngines() };
}

// ─── Consommation des IA (écran `/admin/services`) ─────────────────────

/** Fournisseur du registre de consommation, pour chaque moteur intégré. */
const AI_USAGE_ENGINES: Record<string, AiProviderId> = {
  openai: "openai",
  stability: "stability",
  google: "google",
  codex: "codex",
  "gemini-cli": "gemini-cli",
  claude: "claude-cli",
};

/**
 * Réservé aux administrateurs (absent de `functions`), déclaré dans
 * `aiUsage.limits`. L’état des clés et des CLI, sans aucune clé ni compte : le
 * module ne tient aucun compteur de consommation à lui.
 */
export async function getAiLimits(): Promise<AiModuleReport> {
  const settingsHref = "/m/ai-image-gen/settings";
  const report: AiModuleReport = {};
  const keys = resolveApiKeys();
  for (const id of API_ENGINE_IDS) {
    const provider = AI_USAGE_ENGINES[id];
    if (!provider) continue;
    report[provider] = { access: apiKeyComesFromEnv(id) ? "env" : keys[id] ? "key" : "none", settingsHref };
  }
  const cli = await probeCliEngines(buildEngineConfig());
  for (const status of cli) {
    const provider = AI_USAGE_ENGINES[status.id];
    if (!provider || status.custom) continue;
    const connected = Boolean(status.binaryPath) && status.authenticated !== false;
    report[provider] = { access: connected ? "cli" : "none", settingsHref };
  }
  return report;
}

/** Relance la détection des CLI, sans passer par le catalogue complet. */
export async function detectCliEngines(): Promise<CliEngineStatus[]> {
  return probeCliEngines(buildEngineConfig(), { force: true });
}

export async function getSecretsStatus() {
  return describeApiEngines();
}

export async function saveApiKey(
  engineId: string,
  value: string
): Promise<{ success: boolean }> {
  const secrets = readSecrets();
  // Une chaîne vide efface la clé, ce qui permet de retirer un moteur sans
  // toucher aux autres.
  if (value) secrets.apiKeys[engineId] = value;
  else delete secrets.apiKeys[engineId];
  writeSecrets(secrets);
  return { success: true };
}

export async function saveCliSettings(
  engineId: string,
  settings: {
    enabled?: boolean;
    binaryPath?: string;
    assumeImageCapable?: boolean;
    timeoutSeconds?: number;
    sandbox?: string;
  }
): Promise<{ success: boolean }> {
  assertSandboxSetting(settings.sandbox);
  const secrets = readSecrets();
  const current = secrets.cli[engineId] ?? {};
  const next = { ...current, ...settings };
  if (!next.binaryPath) delete next.binaryPath;
  secrets.cli[engineId] = next;
  writeSecrets(secrets);
  return { success: true };
}

export async function saveCustomEngine(
  engine: CustomEngineConfig
): Promise<{ success: boolean; id: string }> {
  if (!engine.label?.trim()) throw new Error("Le nom du moteur est vide.");
  if (!engine.binary?.trim()) throw new Error("La commande est vide.");
  if (!engine.argsTemplate?.length) {
    throw new Error("Le gabarit d'arguments est vide.");
  }

  const secrets = readSecrets();
  const id = engine.id?.trim() || `custom-${randomSlug(6)}`;
  const entry: CustomEngineConfig = { ...engine, id };
  const index = secrets.customEngines.findIndex((item) => item.id === id);
  if (index >= 0) secrets.customEngines[index] = entry;
  else secrets.customEngines.push(entry);
  writeSecrets(secrets);
  return { success: true, id };
}

export async function deleteCustomEngine(
  id: string
): Promise<{ success: boolean }> {
  const secrets = readSecrets();
  secrets.customEngines = secrets.customEngines.filter((item) => item.id !== id);
  delete secrets.cli[id];
  writeSecrets(secrets);
  return { success: true };
}

export async function testConnection(
  engineId: string
): Promise<{ success: boolean; message: string }> {
  const keys = resolveApiKeys();
  return testApiKey(engineId, keys[engineId]);
}

// ─── Travaux ─────────────────────────────────────────────────────

export async function enqueueGeneration(input: EnqueueInput) {
  return enqueueJob(input);
}

export async function getJobs(limit = 40) {
  return listJobs(limit);
}

export async function getJobById(id: string) {
  return getJob(id) ?? null;
}

export async function cancelGeneration(id: string) {
  return cancelJob(id);
}

export async function clearJobs() {
  return clearFinishedJobs();
}

/**
 * Un seul aller-retour pour rafraîchir le studio : les travaux en cours et les
 * dernières générations. Deux appels séparés donneraient un instant où la file
 * annonce « terminé » alors que l'image n'est pas encore dans la liste.
 */
export async function getStudioState(historyLimit = 40) {
  return {
    jobs: listJobs(20),
    history: readHistory().slice(0, historyLimit),
  };
}

// ─── Images de départ ────────────────────────────────────────────

/** Télécharge une image d'un autre site pour la joindre comme image de départ. */
export async function importImageFromUrl(url: string) {
  if (typeof url !== "string" || !url.trim()) {
    throw new Error("Lien manquant");
  }
  return fetchRemoteImage(url);
}

// ─── Bibliothèque de références ───────────────────────────────────

export async function listReferenceLibrary(): Promise<LibraryReference[]> {
  return listLibrary();
}

/** Enregistre une image comme référence réutilisable, depuis le compositeur ou le studio. */
export async function saveReferenceToLibrary(input: SaveReferenceInput): Promise<LibraryReference> {
  if (!input || typeof input !== "object") throw new Error("Image manquante");
  return saveToLibrary(input);
}

export async function updateReferenceInLibrary(
  id: string,
  changes: { name?: string; role?: ReferenceRole }
): Promise<LibraryReference> {
  return updateLibraryEntry(String(id), changes ?? {});
}

export async function deleteReferenceFromLibrary(id: string): Promise<{ success: boolean }> {
  return removeLibraryEntry(String(id));
}

// ─── Historique ──────────────────────────────────────────────────

export async function getHistory(limit = 200): Promise<HistoryItem[]> {
  return readHistory().slice(0, limit);
}

/** Compteurs de la bibliothèque, calculés côté serveur pour éviter de rapatrier tout l'historique. */
export async function getStats() {
  const items = readHistory();
  const byModel = new Map<string, { label: string; count: number }>();
  let images = 0;
  let inGallery = 0;

  for (const item of items) {
    images += item.imageFiles.length;
    inGallery += Object.keys(item.savedToGallery ?? {}).length;
    const entry = byModel.get(item.model) ?? {
      label: item.modelLabel ?? item.model,
      count: 0,
    };
    entry.count++;
    byModel.set(item.model, entry);
  }

  let diskBytes = 0;
  if (fs.existsSync(IMAGES_DIR)) {
    for (const file of fs.readdirSync(IMAGES_DIR)) {
      try {
        diskBytes += fs.statSync(path.join(IMAGES_DIR, file)).size;
      } catch {
        // Fichier disparu entre le listing et le stat : sans importance ici.
      }
    }
  }

  return {
    generations: items.length,
    images,
    favorites: items.filter((item) => item.favorite).length,
    inGallery,
    diskBytes,
    byModel: [...byModel.entries()]
      .map(([model, entry]) => ({ model, ...entry }))
      .sort((a, b) => b.count - a.count),
  };
}

export async function clearHistory(): Promise<{ success: boolean }> {
  const items = readHistory();
  for (const item of items) removeImageFiles(historyItemFiles(item));
  writeHistory([]);
  return { success: true };
}

export async function deleteHistoryItem(id: string): Promise<{ success: boolean }> {
  const items = readHistory();
  const item = items.find((entry) => entry.id === id);
  if (item) removeImageFiles(historyItemFiles(item));
  writeHistory(items.filter((entry) => entry.id !== id));
  return { success: true };
}

/** Supprime une seule image d'un lot ; la génération disparaît si elle se vide. */
export async function deleteImage(
  id: string,
  file: string
): Promise<{ success: boolean }> {
  const items = readHistory();
  const item = items.find((entry) => entry.id === id);
  if (!item) return { success: false };

  removeImageFiles([file]);
  item.imageFiles = item.imageFiles.filter((entry) => entry !== file);
  if (item.savedToGallery) delete item.savedToGallery[file];

  // Lot vidé : la génération disparaît, avec ses images de départ archivées.
  if (item.imageFiles.length === 0) removeImageFiles(historyItemFiles(item));
  writeHistory(
    item.imageFiles.length > 0 ? items : items.filter((entry) => entry.id !== id)
  );
  return { success: true };
}

export async function toggleFavorite(
  id: string
): Promise<{ success: boolean; favorite: boolean }> {
  const items = readHistory();
  const item = items.find((entry) => entry.id === id);
  if (!item) return { success: false, favorite: false };
  item.favorite = !item.favorite;
  writeHistory(items);
  return { success: true, favorite: item.favorite };
}

export async function assignCollection(
  historyId: string,
  collectionId: string | null
): Promise<{ success: boolean }> {
  const items = readHistory();
  const item = items.find((entry) => entry.id === historyId);
  if (!item) return { success: false };
  if (collectionId) item.collectionId = collectionId;
  else delete item.collectionId;
  writeHistory(items);
  return { success: true };
}

// ─── Galerie et retouches locales ────────────────────────────────

export async function sendToGallery(id: string, file: string) {
  return saveToGallery(id, file);
}

export async function sendAllToGallery(id: string) {
  const item = readHistory().find((entry) => entry.id === id);
  if (!item) return { success: false, error: "Génération introuvable" };
  const saved: Record<string, string> = {};
  for (const file of item.imageFiles) {
    const result = await saveToGallery(id, file);
    if (result.success && result.fileName) saved[file] = result.fileName;
  }
  return { success: true, saved };
}

export async function upscale(id: string, file: string, scale = 2) {
  return upscaleImage(id, file, scale);
}

// ─── Source pour la galerie ──────────────────────────────────────

/** Les rendus du studio, proposés dans la fenêtre « Ajouter » de la galerie. */
export async function listGalleryItems(query: GallerySourceQuery = {}): Promise<GallerySourcePage> {
  const search = typeof query.search === "string" ? query.search.trim().toLowerCase() : "";
  const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
  const limit = Math.min(Math.max(Math.floor(Number(query.limit) || 48), 1), 96);

  const items: GallerySourceItem[] = readHistory()
    .filter((item) => !search || item.prompt.toLowerCase().includes(search))
    .flatMap((item) =>
      item.imageFiles.map((file) => ({
        id: file,
        name: file,
        kind: "image" as const,
        thumbnail: `/api/modules/ai-image-gen/data/images/${encodeURIComponent(file)}`,
        createdAt: item.createdAt,
        caption: item.prompt.slice(0, 160),
        galleryFile: item.savedToGallery?.[file],
      }))
    );
  return { items: items.slice(offset, offset + limit), total: items.length, hasMore: offset + limit < items.length };
}

/** Copie des rendus dans la galerie. Un rendu déjà copié n'est pas dupliqué. */
export async function importGalleryItems(ids: string[]): Promise<GallerySourceImport> {
  const result: GallerySourceImport = { saved: [], failed: [] };
  if (!Array.isArray(ids)) return result;
  for (const id of ids.slice(0, 60)) {
    const file = imageFileName(id);
    const item = file && readHistory().find((entry) => entry.imageFiles.includes(file));
    if (!file || !item) {
      result.failed.push({ id: String(id), error: "Rendu introuvable" });
      continue;
    }
    const saved = await saveToGallery(item.id, file);
    if (saved.success && saved.fileName) result.saved.push({ id: file, fileName: saved.fileName });
    else result.failed.push({ id: file, error: saved.error ?? "Copie impossible" });
  }
  return result;
}

// ─── Marques d'origine ───────────────────────────────────────────

/** Indicateur d'origine de plusieurs images : un appel pour toute une page de la grille. */
export async function inspectImages(files: string[]) {
  return inspectMany(files);
}

/** Tout ce que le fichier porte, et ce que donnerait le retrait des métadonnées. */
export async function inspectImageDetail(file: string) {
  return inspectOne(file);
}

/** La même image sans ses métadonnées, pixels identiques. L'original n'est pas touché. */
export async function getCleanImage(file: string) {
  return cleanCopy(file);
}

// ─── Collections ─────────────────────────────────────────────────

export async function listCollections(): Promise<Collection[]> {
  return readCollections().sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Texte libre borné, ou absent. */
function optionalText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** Fichier d'image du module : un nom simple, jamais un chemin. */
function imageFileName(value: unknown): string | undefined {
  return typeof value === "string" && value && value === path.basename(value) && !value.startsWith(".")
    ? value.slice(0, 200)
    : undefined;
}

/**
 * Champs modifiables d'une collection. Fusionner l'objet reçu tel quel
 * laissait le navigateur réécrire l'identifiant ou glisser des chemins de
 * fichiers arbitraires.
 */
function collectionFields(input: Partial<Collection>) {
  return {
    name: String(input.name ?? "").trim().slice(0, 120),
    description: optionalText(input.description, 1000),
    synopsis: optionalText(input.synopsis, 4000),
    styleNotes: optionalText(input.styleNotes, 2000),
    anchors: (Array.isArray(input.anchors) ? input.anchors : [])
      .slice(0, 40)
      .flatMap((anchor) => {
        const file = imageFileName(anchor?.file);
        if (!file) return [];
        return [{
          id: String(anchor.id ?? `anchor-${randomSlug(6)}`).slice(0, 60),
          label: String(anchor.label ?? "").slice(0, 120),
          file,
          note: optionalText(anchor.note, 500),
        }];
      }),
    coverFile: imageFileName(input.coverFile),
  };
}

export async function saveCollection(
  input: Partial<Collection> & { name: string }
): Promise<Collection> {
  if (!input.name?.trim()) throw new Error("Le nom de la collection est vide.");

  const collections = readCollections();
  const now = Date.now();
  const existing = input.id
    ? collections.find((entry) => entry.id === input.id)
    : undefined;

  if (existing) {
    Object.assign(existing, collectionFields({ ...existing, ...input }), { updatedAt: now });
    writeCollections(collections);
    return existing;
  }

  const created: Collection = {
    id: `col-${now}-${randomSlug(6)}`,
    ...collectionFields(input),
    createdAt: now,
    updatedAt: now,
  };
  collections.push(created);
  writeCollections(collections);
  return created;
}

export async function deleteCollection(id: string): Promise<{ success: boolean }> {
  writeCollections(readCollections().filter((entry) => entry.id !== id));
  const items = readHistory();
  let touched = false;
  for (const item of items) {
    if (item.collectionId === id) {
      delete item.collectionId;
      touched = true;
    }
  }
  if (touched) writeHistory(items);
  return { success: true };
}

/**
 * Une ancre fige une image comme repère visuel de la série. Elle sera jointe à
 * toutes les générations de la collection, ce qui tient un personnage ou un
 * décor cohérent d'une scène à l'autre.
 */
export async function addCollectionAnchor(
  collectionId: string,
  file: string,
  label: string,
  note?: string
): Promise<{ success: boolean; anchor?: CollectionAnchor }> {
  const collections = readCollections();
  const collection = collections.find((entry) => entry.id === collectionId);
  if (!collection) return { success: false };

  if (!fs.existsSync(path.join(IMAGES_DIR, path.basename(file)))) {
    return { success: false };
  }

  const anchor: CollectionAnchor = {
    id: `anchor-${Date.now()}-${randomSlug(4)}`,
    label: label?.trim() || "Référence",
    file: path.basename(file),
    note,
  };
  collection.anchors = [...(collection.anchors ?? []), anchor];
  collection.updatedAt = Date.now();
  writeCollections(collections);
  return { success: true, anchor };
}

export async function removeCollectionAnchor(
  collectionId: string,
  anchorId: string
): Promise<{ success: boolean }> {
  const collections = readCollections();
  const collection = collections.find((entry) => entry.id === collectionId);
  if (!collection) return { success: false };
  collection.anchors = (collection.anchors ?? []).filter(
    (anchor) => anchor.id !== anchorId
  );
  collection.updatedAt = Date.now();
  writeCollections(collections);
  return { success: true };
}

// ─── Pipelines ───────────────────────────────────────────────────

export async function listPipelines(): Promise<Pipeline[]> {
  return readPipelines().sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Nombre maximal d'étapes d'un pipeline. */
const MAX_PIPELINE_STEPS = 12;

export async function savePipeline(
  input: Partial<Pipeline> & { name: string; steps: Pipeline["steps"] }
): Promise<Pipeline> {
  if (!input.name?.trim()) throw new Error("Le nom du pipeline est vide.");
  if (!input.steps?.length) throw new Error("Un pipeline sans étape ne sert à rien.");
  // Chaque étape peut lancer une génération payante : un pipeline reste court.
  if (input.steps.length > MAX_PIPELINE_STEPS) {
    throw new Error(`Un pipeline compte ${MAX_PIPELINE_STEPS} étapes au plus.`);
  }
  for (const step of input.steps) {
    if (step.kind === "generate") resolveLibraryReferences(step.referenceIds);
  }

  const pipelines = readPipelines();
  const now = Date.now();
  const existing = input.id
    ? pipelines.find((entry) => entry.id === input.id)
    : undefined;

  if (existing) {
    Object.assign(existing, {
      name: input.name.trim().slice(0, 120),
      description: optionalText(input.description, 1000),
      steps: input.steps,
      updatedAt: now,
    });
    writePipelines(pipelines);
    return existing;
  }

  const created: Pipeline = {
    id: `pipe-${now}-${randomSlug(6)}`,
    name: input.name.trim().slice(0, 120),
    description: optionalText(input.description, 1000),
    steps: input.steps.map((step, index) => ({
      ...step,
      id: step.id || `step-${index}-${randomSlug(4)}`,
    })),
    createdAt: now,
    updatedAt: now,
  };
  pipelines.push(created);
  writePipelines(pipelines);
  return created;
}

export async function deletePipeline(id: string): Promise<{ success: boolean }> {
  writePipelines(readPipelines().filter((entry) => entry.id !== id));
  return { success: true };
}

// ─── Cycle de vie ────────────────────────────────────────────────

const moduleHooks: ModuleHooks = {
  onInit: () => {
    ensureDataDirs();
    console.log("Module AI Image Gen initialisé");
  },
  onEnable: () => console.log("Module AI Image Gen activé"),
  onDisable: () => console.log("Module AI Image Gen désactivé"),
};

export function initModule(config: any) {
  setInjectedSettings(config?.settings ?? {});
  ensureDataDirs();
  return moduleHooks;
}

export default moduleHooks;
