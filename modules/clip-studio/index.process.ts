/**
 * Fonctions serveur de Clip Studio, appelables via `/api/modules/call-function`.
 *
 * Le serveur ne calcule aucune image : l'aperçu et l'export se font dans le
 * navigateur. Il range les projets, les médias importés et les clips
 * produits.
 */

import type { GallerySourceImport, GallerySourceItem, GallerySourcePage, GallerySourceQuery } from "@/types/modules";
import { isMailConfigured } from "@/lib/email/transporter";
import { sendMail } from "@/lib/email/send";
import { createElement } from "react";
import fs from "fs";
import path from "path";
import { randomBytes } from "crypto";
import { ModuleHooks } from "@/types/modules";
import { getAbsoluteUploadPath } from "@/lib/config";
import { announceNewUpload } from "@/lib/gallery-events";
import { prepareVideo } from "@/lib/media/video";
import type { ClipAsset, ClipExport, ClipProject } from "./engine/types";
import { MAX_MOVE_KEYS, MAX_STROKE_PATHS, MAX_STROKE_POINTS, MAX_TEXT_MARKS } from "./engine/types";
import {
  ASSETS_DIR,
  EXPORTS_DIR,
  assertFileName,
  assertId,
  ensureDirs,
  listProjectFiles,
  readAssets,
  readExports,
  readProject,
  removeProject,
  writeAssets,
  writeExports,
  writeProject,
} from "./lib/store";
import { prefetchTts, prepareVoice as downloadVoice, respeak, synthesize, voiceSample, voiceStatuses, type SpeakInput } from "./lib/tts";
import {
  isCloudProvider,
  isKeyProvider,
  openAiApiKey,
  openAiVoiceAccess,
  providerStatuses,
  readElevenLabsBalance,
  saveAzureRegion,
  saveProviderKey,
  setEdgeEnabled,
  voiceUsageReport,
  type ProviderStatus,
} from "./lib/cloud-tts";
import type { AiLimit, AiModuleReport } from "@/lib/ai-usage/types";
import {
  addMusic,
  downloadTrack,
  listMusic,
  prefetchMusic,
  removeMusic,
  searchMusic as searchOpenverse,
  type MusicCandidate,
  type MusicEntry,
} from "./lib/music";
import { publishRightsProblem } from "./lib/rights-warnings";
import { checkTrackRights, getTrackRightsRecord, isTrackRightsState, setTrackRightsNote, startMusicRightsChecks } from "./lib/music-rights";
import { TRACK_RIGHTS_LABELS, type TrackRightsRecord, type TrackRightsState } from "./lib/rights-types";
import {
  cancelAssistantJob,
  getAssistantJob as readAssistantJob,
  listAssistantJobs as readAssistantJobs,
  startAssistant as launchAssistant,
  type AssistantJob,
  type AssistantRequest,
} from "./lib/assistant";
import {
  cancelTranscriptionJob,
  getTranscriptionJob as readTranscriptionJob,
  startTranscriptionJob,
  type TranscriptionJob,
  type TranscriptionRequest,
} from "./lib/transcription-jobs";
import {
  cancelClipJob as abandonClipJob,
  createClipsFromMoments as makeClipsFromMoments,
  getClipJob as readClipJob,
  noteUploadedAsset,
  startClipping as launchClipping,
  startSubtitleClip as launchSubtitleClip,
  type ClipJob,
} from "./lib/clip-jobs";
import { cancelTakeEditJob, getTakeEditJob as readTakeEditJob, startTakeEdit as launchTakeEdit, type TakeEditJob } from "./lib/take-edit";
import {
  cancelEditorChat as stopEditorChat,
  clearEditorChat as emptyEditorChat,
  getEditorChat as readEditorChat,
  recordEditorChatOutcome as storeEditorChatOutcome,
  sendEditorChat as askEditorChat,
  startIssueChat,
  type EditorChat,
} from "./lib/editor-chat";
import { isTranscriptionEngine, saveTranscriptionEngine, transcriptionEngine, type TranscriptionSettings } from "./lib/transcription-settings";
import { ensureWhisperCpp, whisperCppStatus } from "@/lib/media/whisper-cpp";
import {
  cancelRemoteImportJob,
  getRemoteImportJob as readRemoteImportJob,
  listRemoteImportJobs,
  probeRemote,
  startRemoteImport as launchRemoteImport,
  type RemoteImportJob,
  type RemoteProbe,
} from "./lib/remote-import";
import {
  clearYoutubeCookies,
  savePexelsKey as storePexelsKey,
  savePixabayKey as storePixabayKey,
  saveYoutubeCookies as storeYoutubeCookies,
  videoSourcesStatus,
  type VideoSourcesStatus,
} from "./lib/video-sources";
import { startWorkDirSweeper } from "./lib/job-safety";
import { DATA_DIR } from "./lib/store";
import { feedService } from "./lib/feed-service";
import { renderFeedProject, rendererAvailable } from "./lib/feed-render";
import { feedChecks, automaticOptions } from "./lib/feed-checks";
import type { FeedRun } from "./lib/feed-plan";
import type { PublishJob } from "@/lib/connections/types";
import { randomUUID } from "node:crypto";
import { readModuleState } from "@/lib/modules/module-state";
import { cleanFoundImages, importFoundImageById, searchFoundImages } from "./lib/image-search";
import type { FoundImage, ImportedImage } from "./lib/image-search-types";
import { pexelsUsageReport, type FoundVideo, type ImportedVideo, type VideoProviderId } from "./lib/video-search";
import { importStockVideoById, searchStockVideos, usableVideoProviders } from "./lib/video-providers";
import { clipSourcesStatus } from "./lib/clip-sourcing";
import { pixabayUsageReport } from "./lib/video-pixabay";
import { wikimediaUsageReport } from "./lib/video-wikimedia";
import {
  enqueuePublish,
  cancelJob,
  getJob,
  listAccounts,
  listConnectors,
  listJobs,
  type AccountSummary,
  type ConnectorInfo,
  type PublishField,
  type PublishJobSummary,
  type PublishSource,
} from "@/lib/connections";
import type { PublishFollowUpsInput } from "@/lib/connections/types";
import { projectCredits, sanitizeCredits } from "./lib/credits";
import { validateSrt, projectToSrt } from "./lib/subtitles";
import { fieldValuesFor, firstCommentFor, postRulesFor, resolvePostTexts, sanitizeExportPost } from "./lib/post-texts";
import type { ExportDetails, ExportPost, PublishTarget } from "./lib/post-types";
import {
  brandHashtagRules,
  changeExport,
  cleanLoudness,
  exportPath,
  findExport,
  isKitId,
  isLanguage,
  loadExportBrand,
  postForExport,
  removeExportFiles,
  siblingName,
  storeCover,
  type CoverInput,
} from "./lib/exports";
import { draftExportPost, type DraftRequest, type DraftResult } from "./lib/post-draft";
import { MAX_TAGS, MAX_TAG_LENGTH, isProjectOrigin, type ProjectPage, type ProjectSummary } from "./lib/library";
import {
  allProjectSummaries,
  deleteMany,
  duplicateMany,
  duplicateOne,
  exportPublicationDetails,
  importOne,
  liveExports,
  overview,
  publicationsOverview,
  searchExportPage,
  searchProjectPage,
  storeThumbnail,
  tagMany,
  updateDetails,
  type ExportPage,
  type ExportPublicationDetails,
  type PublicationsOverview,
  type StudioOverview,
} from "./lib/library-service";
import { apiModuleManager } from "@/lib/modules/module-manager.api";
import { askCodex, findCodex } from "./lib/codex";
import { channelReadCost, quotaForAccount, readChannelVideos } from "@/lib/connections";
import { cleanScriptText } from "./lib/script-rules";
import type { HistoryEntry, IdeaBrand } from "./lib/ideas";
import type { ConceptBank, Idea, IdeaTask } from "./lib/idea-types";
import {
  addReferenceChannel as addChannelToBank,
  answerSuggestedChannel,
  chooseIdeaHook as pickIdeaHook,
  getBoard,
  getTask,
  linkIdeaToJob,
  searchIdeas,
  cleanSettings,
  removeConcept as dropConcept,
  removeReferenceChannel as dropChannel,
  setIdeaStatus as changeIdeaStatus,
  startChannelSuggestions as launchChannelSuggestions,
  startHookVariants,
  startIdeaSearch as launchIdeaSearch,
  startStudy,
  cancelTask as stopIdeaTask,
  type IdeaDeps,
  type IdeasBoard,
} from "./lib/idea-service";
import { youtubePublicReader } from "./lib/niche-public-default";
import {
  isPublicationService,
  listPublicationIssues,
  parseStudioClaim,
  recordPublicationIssue,
  resolvePublicationIssue,
  startPublicationHealthChecks,
  type ParsedStudioClaim,
} from "./lib/publication-issues";
import type { PublicationIssue, PublicationIssueClaim, PublicationIssueKind, PublicationIssueResolutionState } from "./lib/rights-types";
import { briefForAssistant, buildIssueBrief, createIssueFix as makeIssueFix, issueOpening, noteIssueFixExport, type IssueBrief, type IssueFixResult } from "./lib/issue-fixes";
import { listIssueFixes, type IssueFixSolution } from "./lib/publication-issues";

export type { ProjectSummary } from "./lib/library";

const ITEM_TYPES = new Set(["image", "video", "audio", "text", "shape"]);
/** Trente minutes à 60 images par seconde : au-delà, un projet est forcément abîmé. */
const MAX_FRAME = 30 * 60 * 60;

/**
 * Adresse d'un média : un chemin de ce site sous `/api/`. Une adresse
 * extérieure ferait charger n'importe quelle page à qui ouvre le projet.
 */
function isLocalMediaUrl(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length <= 1000 &&
    /^\/api\/[A-Za-z0-9._~%!$&'()*+,;=:@\/-]+$/.test(value) &&
    !value.startsWith("//") &&
    !value.includes("..")
  );
}

function isFrame(value: unknown, min: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= MAX_FRAME;
}

/**
 * Contrôle de forme à l'enregistrement. Il ne décrit pas chaque réglage
 * d'un élément, mais écarte ce qui casserait la liste des projets, figerait
 * l'éditeur (durées démesurées) ou ferait charger une adresse extérieure.
 */
function validateProject(project: ClipProject) {
  if (!project || typeof project !== "object" || project.version !== 1) {
    throw new Error("Projet invalide");
  }
  assertId(project.id, "Identifiant de projet");
  if (typeof project.name !== "string" || project.name.length > 200) {
    throw new Error("Nom de projet invalide");
  }
  if (!Number.isFinite(project.fps) || project.fps < 1 || project.fps > 60) {
    throw new Error("Cadence invalide");
  }
  for (const size of [project.width, project.height]) {
    if (!Number.isInteger(size) || size < 16 || size > 4096) throw new Error("Dimensions invalides");
  }
  if (typeof project.background !== "string" || project.background.length > 64) {
    throw new Error("Fond invalide");
  }
  if (!Array.isArray(project.tracks) || project.tracks.length > 50) {
    throw new Error("Pistes invalides");
  }

  let count = 0;
  for (const track of project.tracks) {
    if (!track || typeof track !== "object" || !Array.isArray(track.items)) throw new Error("Piste invalide");
    if (track.kind !== "visual" && track.kind !== "audio") throw new Error("Type de piste invalide");
    if (typeof track.name !== "string" || track.name.length > 100) throw new Error("Nom de piste invalide");
    for (const item of track.items) {
      count++;
      if (!item || typeof item !== "object" || !ITEM_TYPES.has(item.type)) throw new Error("Élément invalide");
      if (!isFrame(item.start, 0) || !isFrame(item.duration, 1)) throw new Error("Durée d'élément invalide");
      if ("source" in item) {
        const source = item.source;
        if (!source || typeof source !== "object" || !isLocalMediaUrl(source.url)) {
          throw new Error("Adresse de média invalide : seuls les médias de ce site sont acceptés");
        }
      }
      if (item.type === "text" && (typeof item.text !== "string" || item.text.length > 5000)) {
        throw new Error("Texte invalide");
      }
      // Images clés, tracés et marques : bornés, pour qu'un projet ne fige pas l'aperçu.
      if ("keys" in item && item.keys !== undefined && (!Array.isArray(item.keys) || item.keys.length > MAX_MOVE_KEYS)) {
        throw new Error("Images clés invalides");
      }
      if (item.type === "shape" && item.stroke !== undefined) {
        const paths = item.stroke?.paths;
        if (!Array.isArray(paths) || paths.length > MAX_STROKE_PATHS || paths.some((entry) => !Array.isArray(entry?.points) || entry.points.length > MAX_STROKE_POINTS)) {
          throw new Error("Tracé invalide");
        }
      }
      if (item.type === "text" && item.marks !== undefined && (!Array.isArray(item.marks) || item.marks.length > MAX_TEXT_MARKS)) {
        throw new Error("Marques de texte invalides");
      }
    }
  }
  if (count > 2000) throw new Error("Trop d'éléments dans le projet");
  if (project.tags !== undefined && (!Array.isArray(project.tags) || project.tags.length > MAX_TAGS || project.tags.some((tag) => typeof tag !== "string" || tag.length > MAX_TAG_LENGTH))) {
    throw new Error("Étiquettes invalides");
  }
  if (project.origin !== undefined && !isProjectOrigin(project.origin)) throw new Error("Origine du projet invalide");

  // Demande de l'assistant : relue par Codex pour rédiger les textes de publication.
  if (project.brief !== undefined) {
    const brief = project.brief;
    if (
      !brief ||
      typeof brief !== "object" ||
      typeof brief.prompt !== "string" ||
      brief.prompt.length > 4000 ||
      (brief.title !== undefined && (typeof brief.title !== "string" || brief.title.length > 200)) ||
      (brief.script !== undefined && (!Array.isArray(brief.script) || brief.script.length > 100 || brief.script.some((line) => typeof line !== "string" || line.length > 2000))) ||
      (brief.checkedAt !== undefined && (typeof brief.checkedAt !== "number" || !Number.isFinite(brief.checkedAt))) ||
      (brief.sources !== undefined && !validBriefSources(brief.sources)) ||
      (brief.montage !== undefined && (typeof brief.montage !== "string" || brief.montage.length > 400)) ||
      (brief.visualNotes !== undefined && (!Array.isArray(brief.visualNotes) || brief.visualNotes.length > 200 || brief.visualNotes.some((note) => !note || typeof note.text !== "string" || note.text.length > 200 || !Number.isInteger(note.line) || (note.kind !== "board" && note.kind !== "show"))))
    ) {
      throw new Error("Demande de l'assistant invalide");
    }
  }
}

/** Sources de la vérification des faits : adresses https bornées, comme `fact-check.ts` les range. */
function validBriefSources(sources: unknown): boolean {
  if (!Array.isArray(sources) || sources.length > 300) return false;
  return sources.every((source) => {
    if (!source || typeof source !== "object") return false;
    const { segment, url, title } = source as { segment?: unknown; url?: unknown; title?: unknown };
    if (!Number.isInteger(segment) || (segment as number) < 0 || (segment as number) > 100) return false;
    if (typeof title !== "string" || title.length > 300) return false;
    if (typeof url !== "string" || url.length > 500) return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  });
}

// ─── Projets ─────────────────────────────────────────────────────

export async function listProjects(): Promise<ProjectSummary[]> {
  return allProjectSummaries();
}

/**
 * Une page de projets : recherche, filtres (format, marque, origine,
 * étiquette, exporté ou non, période), tri, et les valeurs que proposent les
 * filtres, comptées sur toute la bibliothèque.
 */
export async function searchProjects(query: unknown = {}): Promise<ProjectPage> {
  return searchProjectPage(query);
}

/** Renomme un projet ou change ses étiquettes. */
export async function updateProjectDetails(input: { id: string; name?: string; tags?: string[] }): Promise<ProjectSummary> {
  return updateDetails(input);
}

/** Ajoute ou retire des étiquettes à plusieurs projets d'un coup. */
export async function tagProjects(input: { ids: string[]; add?: string[]; remove?: string[] }): Promise<{ updated: number }> {
  return tagMany(input);
}

export async function deleteProjects(ids: string[]): Promise<{ deleted: number }> {
  return deleteMany(ids);
}

export async function duplicateProjects(ids: string[]): Promise<{ created: ProjectSummary[] }> {
  return duplicateMany(ids);
}

/** Importe un projet enregistré en JSON (« Télécharger le projet » d'une autre instance ou d'une sauvegarde). */
export async function importProject(project: unknown): Promise<{ project: ProjectSummary; missingMedia: number }> {
  return importOne(project, validateProject);
}

/** Vignette d'un projet, rendue par le navigateur (`drawFrame`) puis réencodée ici. */
export async function setProjectThumbnail(id: string, renderedAt: number, image: unknown): Promise<{ thumbnail: string }> {
  return storeThumbnail(id, renderedAt, image);
}

/** L'accueil du module : projets à reprendre, derniers exports, activité. */
export async function getStudioOverview(): Promise<StudioOverview> {
  return overview();
}

export async function getProject(id: string): Promise<ClipProject | null> {
  return readProject(id);
}

export async function saveProject(project: ClipProject): Promise<{ updatedAt: number }> {
  validateProject(project);
  const saved = { ...project, updatedAt: Date.now() };
  writeProject(saved);
  return { updatedAt: saved.updatedAt };
}

export async function deleteProject(id: string): Promise<{ success: boolean }> {
  assertId(id, "Identifiant de projet");
  removeProject(id);
  return { success: true };
}

/** Copie d'un projet ; avec `aspect`, la copie passe à ce format (l'original reste intact). */
export async function duplicateProject(id: string, aspect?: string): Promise<ProjectSummary> {
  return duplicateOne(id, aspect);
}

// ─── Médias importés ─────────────────────────────────────────────

export async function listAssets(): Promise<ClipAsset[]> {
  return readAssets()
    .filter((asset) => fs.existsSync(path.join(ASSETS_DIR, asset.file)))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Enregistre les métadonnées d'un fichier déposé par la route d'upload des
 * modules (dimensions et durée lues par le navigateur).
 */
export async function registerAsset(asset: ClipAsset): Promise<ClipAsset> {
  assertFileName(asset.file);
  if (!fs.existsSync(path.join(ASSETS_DIR, asset.file))) {
    throw new Error("Fichier introuvable");
  }
  if (!["image", "video", "audio"].includes(asset.kind)) throw new Error("Type invalide");
  const clean: ClipAsset = {
    file: asset.file,
    kind: asset.kind,
    originalName: String(asset.originalName ?? asset.file).slice(0, 200),
    size: Number(asset.size) || 0,
    width: Number(asset.width) || undefined,
    height: Number(asset.height) || undefined,
    durationMs: Number(asset.durationMs) || undefined,
    // Vidéo : présence d'une piste son, lue par le navigateur (absente : inconnue).
    ...(asset.kind === "video" && typeof asset.hasAudio === "boolean" ? { hasAudio: asset.hasAudio } : {}),
    createdAt: Date.now(),
  };
  writeAssets([clean, ...readAssets().filter((entry) => entry.file !== clean.file)]);
  // Vidéo reçue à l'instant : une création (découpe) pourra la réclamer comme la sienne, côté serveur.
  if (clean.kind === "video") noteUploadedAsset(clean.file);
  return clean;
}

export async function deleteAsset(file: string): Promise<{ success: boolean }> {
  assertFileName(file);
  fs.rmSync(path.join(ASSETS_DIR, file), { force: true });
  writeAssets(readAssets().filter((asset) => asset.file !== file));
  return { success: true };
}

// ─── Exports ─────────────────────────────────────────────────────

export async function listExports(): Promise<ClipExport[]> {
  return liveExports();
}

/** Une page d'exports : recherche, format, marque, projet, période et tri. */
export async function searchExports(query: unknown = {}): Promise<ExportPage> {
  return searchExportPage(query, false);
}

/**
 * Comme `searchExports`, avec les publications de chaque export et les
 * filtres par service et par état. Absente de `functions` dans module.json :
 * réservée aux administrateurs, comme toute la publication.
 */
export async function searchExportsWithPublications(query: unknown = {}): Promise<ExportPage> {
  return searchExportPage(query, true);
}

/**
 * Publications de Clip Studio pour l'accueil : états des exports demandés,
 * totaux par service, dates des publications, meilleures publications d'après
 * les statistiques déjà lues (`readStats` : les demander aux services).
 * Réservée aux administrateurs.
 */
export async function getPublicationsOverview(input: { exportIds?: string[]; readStats?: boolean } = {}): Promise<PublicationsOverview> {
  return publicationsOverview(input);
}

/** Publications d'un export, une ligne par compte, avec leurs statistiques (administrateurs). */
export async function getExportPublications(id: string, options: { refresh?: boolean } = {}): Promise<ExportPublicationDetails> {
  const entry = findExport(id);
  return exportPublicationDetails(entry.id, options?.refresh === true);
}

/**
 * Range un clip exporté. Le navigateur l'a d'abord déposé comme média
 * importé ; on le déplace dans `exports/` pour ne pas le mélanger aux sources.
 */
export interface RegisterExportInput {
  file: string;
  projectId: string;
  projectName: string;
  width: number;
  height: number;
  durationMs: number;
  /** Crédits relevés dans le projet au moment du rendu ; absents : relevés par le serveur. */
  credits?: string[];
  /** Volume mesuré du fichier rendu. */
  loudness?: { lufs: number; peakDb: number };
  /** Sous-titres au format SubRip, rendus à côté de la vidéo. */
  subtitles?: { srt: string; language?: string };
  /** Marque du projet au moment du rendu ; absente : celle du projet enregistré. */
  brandKitId?: string;
  /** `updatedAt` du projet rendu. */
  projectUpdatedAt?: number;
}

/** Sous-titres d'un export : même base de nom que la vidéo, 512 Kio au plus, format SubRip contrôlé. */
const SUBTITLES_MAX_BYTES = 512 * 1024;

/** Boîte `ftyp` d'un MP4 (marques vidéo courantes), lue sur les premiers octets. */
function isMp4File(file: string): boolean {
  const head = Buffer.alloc(12);
  let handle: number | undefined;
  try {
    handle = fs.openSync(file, "r");
    fs.readSync(handle, head, 0, 12, 0);
  } catch {
    return false;
  } finally {
    if (handle !== undefined) fs.closeSync(handle);
  }
  if (head.subarray(4, 8).toString("latin1") !== "ftyp") return false;
  const brand = head.subarray(8, 12).toString("latin1");
  return /^(isom|iso[2-9]|mp4[12]|avc1|M4V |mp42|dash)$/.test(brand);
}

/**
 * Range un clip exporté. Le navigateur l'a d'abord déposé comme média
 * importé ; on le déplace dans `exports/` pour ne pas le mélanger aux
 * sources. Crédits, volume, sous-titres et marque suivent l'export ; ses
 * textes de publication partent de la marque.
 */
export async function registerExport(input: RegisterExportInput): Promise<ClipExport> {
  assertFileName(input.file);
  assertId(input.projectId, "Identifiant de projet");
  ensureDirs();
  const from = path.join(ASSETS_DIR, input.file);
  if (!fs.existsSync(from)) throw new Error("Fichier exporté introuvable");
  // Un export est une vidéo MP4 rendue par le navigateur : n'importe quel média déposé ne le devient pas.
  if (!isMp4File(from)) throw new Error("Le fichier exporté n'est pas une vidéo MP4");
  // Contrôlés avant de déplacer la vidéo : un refus ne laisse rien à moitié rangé.
  const srt = input.subtitles?.srt !== undefined ? validateSrt(input.subtitles.srt, SUBTITLES_MAX_BYTES) : null;
  const project = readProject(input.projectId);
  const brandKitId = isKitId(input.brandKitId) ? input.brandKitId : project?.brandKitId;
  const brand = await loadExportBrand(brandKitId);

  const to = path.join(EXPORTS_DIR, input.file);
  fs.renameSync(from, to);

  const now = Date.now();
  const projectUpdatedAt = Number(input.projectUpdatedAt);
  const entry: ClipExport = {
    id: `exp-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    projectId: input.projectId,
    projectName: String(input.projectName).slice(0, 200),
    file: input.file,
    width: Number(input.width) || 0,
    height: Number(input.height) || 0,
    durationMs: Number(input.durationMs) || 0,
    sizeBytes: fs.statSync(to).size,
    createdAt: now,
    credits: Array.isArray(input.credits) ? sanitizeCredits(input.credits) : projectCredits(project, brand?.language),
    ...(cleanLoudness(input.loudness) ? { loudness: cleanLoudness(input.loudness) } : {}),
    ...(brandKitId ? { brandKitId } : {}),
    ...(Number.isFinite(projectUpdatedAt) && projectUpdatedAt > 0
      ? { projectUpdatedAt: Math.round(projectUpdatedAt) }
      : project
        ? { projectUpdatedAt: project.updatedAt }
        : {}),
  };
  if (srt) {
    const file = siblingName(input.file, "subtitles", "srt");
    fs.writeFileSync(exportPath(file), srt, "utf-8");
    entry.subtitles = { file, language: isLanguage(input.subtitles?.language) ? input.subtitles!.language! : (brand?.language ?? "fr") };
  }
  try {
    entry.post = postForExport(entry, project, brand, now);
  } catch {
    // Un modèle illisible ne doit pas faire perdre le rendu : les textes restent à écrire.
  }
  writeExports([entry, ...readExports()]);
  // Rendu depuis une copie faite pour régler un blocage : le blocage passe réglé, avec le lien vers ce nouvel export.
  try {
    noteIssueFixExport(entry.projectId, entry.id);
  } catch (error) {
    console.error("[clip-studio] lien du blocage non rangé :", error instanceof Error ? error.message : error);
  }
  return entry;
}

export async function deleteExport(id: string): Promise<{ success: boolean }> {
  assertId(id, "Identifiant d'export");
  const exports = readExports();
  const entry = exports.find((item) => item.id === id);
  if (entry) removeExportFiles(entry);
  writeExports(exports.filter((item) => item.id !== id));
  return { success: true };
}

/** Un export, son projet d'origine et sa marque. */
export async function getExport(id: string): Promise<ExportDetails> {
  const entry = findExport(id);
  if (!fs.existsSync(path.join(EXPORTS_DIR, entry.file))) throw new Error("Fichier exporté introuvable");
  const project = readProject(entry.projectId);
  const brand = await loadExportBrand(entry.brandKitId ?? project?.brandKitId);
  return {
    export: entry,
    feed: feeds.destination(entry.projectId),
    project: project ? { exists: true, name: project.name, updatedAt: project.updatedAt, brandKitId: project.brandKitId } : { exists: false },
    projectChanged: Boolean(project && entry.projectUpdatedAt && project.updatedAt > entry.projectUpdatedAt),
    brand: brand ? { id: brand.id, name: brand.name } : null,
    hashtagRules: brandHashtagRules(brand),
  };
}

const connectorIds = () => listConnectors().map((connector) => connector.id);

/**
 * Enregistre le jeu de textes d'un export, validé et borné. Avec
 * `expectedUpdatedAt`, refuse un jeu modifié ailleurs entre-temps.
 */
export async function updateExportPost(id: string, post: ExportPost, expectedUpdatedAt?: number): Promise<ExportPost> {
  const clean = sanitizeExportPost(post, connectorIds());
  const saved = changeExport(String(id), (entry) => {
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null && entry.post && Number(expectedUpdatedAt) !== entry.post.updatedAt) {
      throw new Error("Ces textes ont changé ailleurs entre-temps : rechargez la fiche avant de continuer.");
    }
    // Une seconde modification dans la même milliseconde garde un horodatage croissant.
    const updatedAt = Math.max(clean.updatedAt, (entry.post?.updatedAt ?? 0) + 1);
    return { ...entry, post: { ...clean, updatedAt } };
  });
  return saved.post!;
}

/**
 * Fixe la couverture d'un export : une image du clip au curseur (PNG, JPEG
 * ou WebP déposé par la route d'upload du module), ou une image de la
 * galerie ; `null` la retire. Réencodée en JPEG au cadre de la vidéo.
 */
export async function setExportCover(id: string, input: CoverInput | null): Promise<ClipExport> {
  const entry = findExport(id);
  const previous = entry.cover?.file;
  const cover = input ? await storeCover(entry, input) : undefined;
  try {
    const saved = changeExport(entry.id, (current) => {
      const next = { ...current };
      if (cover) next.cover = cover;
      else delete next.cover;
      return next;
    });
    if (previous && previous !== cover?.file) fs.rmSync(exportPath(previous), { force: true });
    return saved;
  } catch (error) {
    if (cover) fs.rmSync(exportPath(cover.file), { force: true });
    throw error;
  }
}

/** Le jeu de textes tiré de la marque, sans l'enregistrer (« Reprendre la marque »). */
export async function defaultPostTexts(id: string): Promise<ExportPost> {
  const entry = findExport(id);
  const project = readProject(entry.projectId);
  const brand = await loadExportBrand(entry.brandKitId ?? project?.brandKitId);
  return postForExport(entry, project, brand);
}

/**
 * Propositions de l'assistant (Codex) pour tout le jeu de textes, ou pour
 * quelques champs, avec une variante courte pour chaque service visé dont
 * les limites l'exigent. Rien n'est enregistré : l'écran marque les champs
 * proposés « à relire ».
 */
export async function draftPostTexts(id: string, request: DraftRequest): Promise<DraftResult> {
  const entry = findExport(id);
  const project = readProject(entry.projectId);
  const brand = await loadExportBrand(entry.brandKitId ?? project?.brandKitId);
  return draftExportPost({ entry, project, brand, connectors: listConnectors(), request });
}

/**
 * Copie un clip exporté dans la galerie, comme une capture ShareX : public
 * par défaut, avec sa couverture et sa durée. Un second envoi ne duplique
 * pas le fichier tant que la copie existe.
 */
export async function sendExportToGallery(id: string): Promise<{ fileName: string }> {
  assertId(id, "Identifiant d'export");
  const exports = readExports();
  const entry = exports.find((item) => item.id === id);
  if (!entry) throw new Error("Export introuvable");
  const source = path.join(EXPORTS_DIR, entry.file);
  if (!fs.existsSync(source)) throw new Error("Fichier exporté introuvable");

  const uploads = getAbsoluteUploadPath();
  if (entry.galleryFile && fs.existsSync(path.join(uploads, entry.galleryFile))) {
    return { fileName: entry.galleryFile };
  }

  const fileName = `${randomBytes(9).toString("base64url")}.mp4`;
  fs.mkdirSync(uploads, { recursive: true });
  fs.copyFileSync(source, path.join(uploads, fileName));
  await prepareVideo(fileName);

  entry.galleryFile = fileName;
  writeExports(exports);
  await announceNewUpload(fileName);
  return { fileName };
}

// ─── Publication (comptes connectés du cœur) ─────────────────────

export interface ExportFile {
  path: string;
  file: string;
  bytes: number;
  name: string;
  width: number;
  height: number;
  durationMs: number;
  mimeType?: string;
}

/** Identifiants des fichiers liés à un export, pour la file : `<export>-cover`, `<export>-subtitles`. */
const coverFileId = (exportId: string) => `${exportId}-cover`;
const LINKED_FILE_ID = /^(exp-[a-z0-9]+)-(cover|subtitles)$/;

/**
 * Chemin contrôlé d'un export, pour la file de publication du cœur : la
 * vidéo, ou sa couverture et ses sous-titres. La file les demande par
 * `resolveExportFile(id, { file, purpose })` (suites de publication) ; la
 * couverture d'une source a aussi son identifiant (`<export>-cover`).
 * Déclarée `public` dans module.json : la route `call-function` la refuse
 * toujours, seul le serveur l'atteint. Aucun chemin ne vient du navigateur.
 */
export async function resolveExportFile(id: string, linkedFile?: string | { file?: string; purpose?: "subtitles" | "cover" }): Promise<ExportFile> {
  assertId(id, "Identifiant d'export");
  const linked = LINKED_FILE_ID.exec(id);
  const entry = readExports().find((item) => item.id === (linked ? linked[1] : id));
  if (!entry) throw new Error("Export introuvable");
  const request: { file?: string; purpose?: string } = typeof linkedFile === "string" ? { file: linkedFile } : (linkedFile ?? {});
  let kind: "video" | "cover" | "subtitles" = linked ? (linked[2] as "cover" | "subtitles") : "video";
  if (request.purpose === "cover" || request.purpose === "subtitles") kind = request.purpose;
  else if (!linked && typeof request.file === "string" && request.file !== entry.file) {
    if (request.file === entry.cover?.file) kind = "cover";
    else if (request.file === entry.subtitles?.file) kind = "subtitles";
    else throw new Error("Fichier inconnu pour cet export");
  }
  const name = kind === "cover" ? entry.cover?.file : kind === "subtitles" ? entry.subtitles?.file : entry.file;
  if (!name) throw new Error(kind === "cover" ? "Cet export n'a pas de couverture" : "Cet export n'a pas de sous-titres");
  // Le fichier demandé doit être celui de l'export : une couverture remplacée entre-temps est refusée.
  if (request.purpose && typeof request.file === "string" && request.file !== name) throw new Error("Ce fichier n'est plus celui de l'export");
  const full = exportPath(name);
  if (!fs.existsSync(full)) throw new Error("Fichier exporté introuvable");
  return {
    path: full,
    file: name,
    bytes: fs.statSync(full).size,
    name: entry.projectName,
    width: kind === "cover" ? entry.cover!.width : entry.width,
    height: kind === "cover" ? entry.cover!.height : entry.height,
    durationMs: kind === "video" ? entry.durationMs : 0,
    // La vidéo garde le type déduit de son extension (MP4, WebM ou MOV selon le navigateur).
    ...(kind === "cover" ? { mimeType: "image/jpeg" } : kind === "subtitles" ? { mimeType: "application/x-subrip" } : {}),
  };
}

/**
 * Comptes capables de publier une vidéo (sans jeton) et descriptions
 * publiques de leurs services, avec les champs de publication à dessiner.
 */
export async function listPublishTargets(): Promise<{ accounts: AccountSummary[]; connectors: ConnectorInfo[]; queueScheduling: boolean }> {
  const accounts = listAccounts({ capability: "publish.video" });
  const used = new Set(accounts.map((account) => account.connector));
  // La file tient elle-même une date de publication, pour les services qui ne
  // programment pas : la fenêtre peut la proposer à tous.
  return { accounts, connectors: listConnectors().filter((connector) => used.has(connector.id)), queueScheduling: true };
}

/** Champs d'un service qui valent pour une vidéo. */
const videoFields = (connector: ConnectorInfo | undefined): PublishField[] =>
  (connector?.publishFields ?? []).filter((field) => !field.sourceKinds || field.sourceKinds.includes("video"));

/**
 * Met un export en file de publication, un travail par compte. Chaque cible
 * reçoit les textes de l'export résolus pour son service (variante, sinon
 * texte commun, règle des hashtags de la marque ou du service), calculés ici
 * et non dans le navigateur ; les options envoyées par l'écran les
 * surchargent. Premier commentaire, sous-titres et couverture partent en
 * suites de publication. Absente de `functions` dans module.json : réservée
 * aux administrateurs.
 */
interface ClipPublication {
  exportId: string;
  targets: PublishTarget[];
  /** Morceaux revendiqués ou retirés que l'on publie quand même, confirmés sur l'écran Publier. */
  confirmedTracks?: string[];
}

export async function publishExport(input: ClipPublication) {
  return queueClip(input);
}

async function queueClip(
  input: ClipPublication,
  automation?: PublishJob["automation"],
  suffix?: string,
): Promise<{ jobs: PublishJobSummary[]; failed: { accountId: string; error: string }[] }> {
  const exportId = String(input?.exportId ?? "");
  const file = await resolveExportFile(exportId);
  const entry = findExport(exportId);
  const targets = Array.isArray(input?.targets) ? input.targets.slice(0, 20) : [];
  if (targets.length === 0) throw new Error("Choisissez au moins un compte.");

  const project = readProject(entry.projectId);
  // Le garde-fou de l'écran Publier ne suffit pas : un appel direct passe aussi par ici.
  const rightsProblem = publishRightsProblem(project, listMusic(), input?.confirmedTracks);
  if (rightsProblem) throw new Error(rightsProblem);
  const brand = await loadExportBrand(entry.brandKitId ?? project?.brandKitId);
  // Un export d'avant les textes de publication reprend ceux de la marque.
  const post = entry.post ?? postForExport(entry, project, brand);
  const brandRules = brandHashtagRules(brand);
  const accounts = new Map(listAccounts({ capability: "publish.video" }).map((account) => [account.id, account]));
  const connectors = new Map(listConnectors().map((connector) => [connector.id, connector]));

  const seen = new Set<string>();
  const jobs: PublishJobSummary[] = [];
  const failed: { accountId: string; error: string }[] = [];
  for (const target of targets) {
    const accountId = String(target?.accountId ?? "");
    if (seen.has(accountId)) continue;
    seen.add(accountId);
    try {
      const previous = listJobs({ sourceModule: "clip-studio", sourceId: exportId, accountId });
      if (automation) {
        if (!allowAutomatedPublish(automation, exportId, accountId)) throw new Error("Fil interrompu ou vidéo à relire.");
        if (previous.length) {
          jobs.push(previous[0]);
          continue;
        }
      } else if (previous.some((job) => job.automation && !["cancelled", "failed"].includes(job.state))) {
        throw new Error("Ce fil a déjà programmé ou envoyé la vidéo sur ce compte.");
      }
      const connectorId = accounts.get(accountId)?.connector;
      const fields = videoFields(connectorId ? connectors.get(connectorId) : undefined);
      const rules = postRulesFor(connectorId ?? "", fields, connectorId ? brandRules[connectorId] : undefined, {
        hasCover: Boolean(entry.cover) && target?.followUps?.cover !== false,
        hasSubtitles: Boolean(entry.subtitles) && target?.followUps?.subtitles !== false,
      });
      const texts = resolvePostTexts(post, connectorId ?? "");
      if (automation && suffix) {
        const { description, caption } = texts;
        if (description || !caption) texts.description = [description, suffix].filter(Boolean).join("\n\n");
        if (caption || !description) texts.caption = [caption, suffix].filter(Boolean).join("\n\n");
      }
      const screen = target?.options && typeof target.options === "object" && !Array.isArray(target.options) ? target.options : {};
      const options = { ...fieldValuesFor(fields, texts, rules), ...screen };

      const wanted = target?.followUps ?? {};
      // Une couverture dont le fichier a disparu ne bloque pas la publication : elle part sans.
      const coverPath = entry.cover ? exportPath(entry.cover.file) : null;
      const coverBytes = coverPath && fs.existsSync(coverPath) ? fs.statSync(coverPath).size : 0;
      const comment = wanted.comment === false ? "" : typeof wanted.comment === "string" ? wanted.comment.trim().slice(0, 5000) : firstCommentFor(texts, rules);
      const followUps: PublishFollowUpsInput = {
        ...(comment ? { comment } : {}),
        ...(entry.subtitles && wanted.subtitles !== false ? { subtitles: { file: entry.subtitles.file, language: entry.subtitles.language } } : {}),
        ...(entry.cover && coverBytes > 0 && wanted.cover !== false
          ? {
              cover: {
                id: coverFileId(entry.id),
                file: entry.cover.file,
                mimeType: "image/jpeg",
                width: entry.cover.width,
                height: entry.cover.height,
                bytes: coverBytes,
              },
            }
          : {}),
      };
      const source: PublishSource = {
        module: "clip-studio",
        id: entry.id,
        file: file.file,
        bytes: file.bytes,
        kind: "video",
        name: file.name,
        width: file.width,
        height: file.height,
        durationMs: file.durationMs,
      };
      jobs.push(
        enqueuePublish({
          automation,
          accountId,
          source,
          options,
          // Date tenue par la file ; elle borne et contrôle la valeur reçue.
          publishAt: typeof target?.publishAt === "number" ? target.publishAt : undefined,
          ...(Object.keys(followUps).length > 0 ? { followUps } : {}),
        }),
      );
    } catch (error) {
      failed.push({ accountId, error: error instanceof Error ? error.message : "Publication impossible" });
    }
  }
  return { jobs, failed };
}

/** Publications d'un export, retrouvées dans la file par leur source (réservé aux administrateurs). */
export async function listExportPublications(id: string): Promise<PublishJobSummary[]> {
  const entry = findExport(id);
  return listJobs({ sourceModule: "clip-studio", sourceId: entry.id });
}

/** Suivi des travaux de publication lancés depuis Clip Studio (réservé aux administrateurs). */
export async function getPublishJobs(ids: string[]): Promise<PublishJobSummary[]> {
  const wanted = Array.isArray(ids) ? ids.slice(0, 50).map(String) : [];
  return listJobs({ ids: wanted }).filter((job) => job.source.module === "clip-studio");
}

// ─── Source pour la galerie ──────────────────────────────────────

/** Les clips exportés, proposés dans la fenêtre « Ajouter » de la galerie. */
export async function listGalleryItems(query: GallerySourceQuery = {}): Promise<GallerySourcePage> {
  const search = typeof query.search === "string" ? query.search.trim().toLowerCase() : "";
  const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
  const limit = Math.min(Math.max(Math.floor(Number(query.limit) || 48), 1), 96);

  const items: GallerySourceItem[] = (await listExports())
    .filter((entry) => !search || entry.projectName.toLowerCase().includes(search))
    .map((entry) => ({
      id: entry.id,
      name: entry.projectName,
      kind: "video" as const,
      thumbnail: `/api/modules/clip-studio/data/exports/${encodeURIComponent(entry.file)}`,
      createdAt: entry.createdAt,
      caption: `${entry.width} × ${entry.height}`,
      durationMs: entry.durationMs,
      galleryFile: entry.galleryFile,
    }));
  return { items: items.slice(offset, offset + limit), total: items.length, hasMore: offset + limit < items.length };
}

/** Copie des clips dans la galerie. Un clip déjà copié n'est pas dupliqué. */
export async function importGalleryItems(ids: string[]): Promise<GallerySourceImport> {
  const result: GallerySourceImport = { saved: [], failed: [] };
  if (!Array.isArray(ids)) return result;
  for (const id of ids.slice(0, 20)) {
    try {
      const { fileName } = await sendExportToGallery(String(id));
      result.saved.push({ id: String(id), fileName });
    } catch (error) {
      result.failed.push({ id: String(id), error: error instanceof Error ? error.message : "Copie impossible" });
    }
  }
  return result;
}

// ─── Assistant IA ────────────────────────────────────────────────

/**
 * Lance la création d'un short par l'assistant ; le suivi se fait par
 * `getAssistantJob`. Avec `ideaId` (« Créer cette vidéo » de l'écran Idées),
 * l'idée devient « faite » quand le projet existe.
 */
export async function startAssistant(request: AssistantRequest & { ideaId?: string }): Promise<AssistantJob> {
  const job = launchAssistant(request);
  if (request?.ideaId) linkIdeaToJob(request.ideaId, job.id);
  return job;
}

export async function getAssistantJob(id: string): Promise<AssistantJob | null> {
  assertId(id, "Identifiant de travail");
  return readAssistantJob(id);
}

export async function listAssistantJobs(): Promise<AssistantJob[]> {
  return readAssistantJobs();
}

export async function cancelAssistant(id: string): Promise<{ success: boolean }> {
  assertId(id, "Identifiant de travail");
  cancelAssistantJob(id);
  return { success: true };
}

// ─── Transcription (Whisper d’OpenAI) ────────────────────────────

/**
 * Lance la transcription de la parole d’une vidéo ou d’un son, une fois par
 * média : les mots sont rangés avec lui et réutilisés. Suivi par
 * `getTranscriptionJob`.
 */
export async function startTranscription(request: TranscriptionRequest): Promise<TranscriptionJob> {
  if (!request || typeof request !== "object") throw new Error("Demande de transcription invalide");
  return startTranscriptionJob(request);
}

export async function getTranscriptionJob(id: string): Promise<TranscriptionJob | null> {
  return readTranscriptionJob(String(id ?? ""));
}

export async function cancelTranscription(id: string): Promise<{ success: boolean }> {
  return { success: cancelTranscriptionJob(String(id ?? "")) };
}

// ─── Créations à partir d’une vidéo (dossier 01, V4) ─────────────

/**
 * « Sous-titrer un clip » : une adresse ou un média du module → récupération,
 * transcription, projet sous-titré à la marque. Suivi par `getClipJob`.
 */
export async function startSubtitleClip(options: unknown): Promise<ClipJob> {
  return launchSubtitleClip(options);
}

/**
 * « Découper une vidéo » : récupération (2 h au plus), transcription, puis
 * passages forts proposés par Codex ; le travail attend le choix (`review`).
 */
export async function startClipping(options: unknown): Promise<ClipJob> {
  return launchClipping(options);
}

/** Crée un clip sous-titré par passage choisi (titres et bornes retouchés compris). */
export async function createClipsFromMoments(input: { jobId: string; moments: unknown; keepSource?: boolean }): Promise<ClipJob> {
  return makeClipsFromMoments(input);
}

export async function getClipJob(id: string): Promise<ClipJob | null> {
  return readClipJob(id);
}

export async function cancelClipJob(id: string): Promise<{ success: boolean }> {
  return { success: abandonClipJob(id) };
}

// ─── Monter une prise de parole (dossier 01, V6) ─────────────────

/**
 * « Monter ma prise » : une ou plusieurs prises face caméra → transcription
 * mot pour mot, coupe des blancs et des reprises, plan des temps forts,
 * planches, sous-titres, musique. Suivi par `getTakeEditJob`.
 */
export async function startTakeEdit(options: unknown): Promise<TakeEditJob> {
  return launchTakeEdit(options);
}

export async function getTakeEditJob(id: string): Promise<TakeEditJob | null> {
  return readTakeEditJob(id);
}

export async function cancelTakeEdit(id: string): Promise<{ success: boolean }> {
  return { success: cancelTakeEditJob(id) };
}

// ─── Assistant de l'éditeur ──────────────────────────────────────

/** La conversation de l'assistant de l'éditeur pour un projet, avec la demande en cours. */
export async function getEditorChat(projectId: string): Promise<EditorChat> {
  return readEditorChat(projectId);
}

/**
 * Envoie une demande à l'assistant de l'éditeur (le projet a été enregistré
 * juste avant). `image` : l'aperçu à la tête de lecture, en JPEG. Suivi par
 * `getEditorChat`.
 */
export async function sendEditorChat(request: unknown, image?: unknown): Promise<EditorChat> {
  return askEditorChat(request, image);
}

export async function cancelEditorChat(projectId: string): Promise<{ success: boolean }> {
  return stopEditorChat(projectId);
}

/** Ce que l'éditeur a appliqué ou écarté d'une réponse, ou son annulation. */
export async function recordEditorChatOutcome(input: unknown): Promise<EditorChat> {
  return storeEditorChatOutcome(input);
}

/** Repart d'une conversation vide. */
export async function clearEditorChat(projectId: string): Promise<EditorChat> {
  return emptyEditorChat(projectId);
}

// ─── Moteur de transcription ─────────────────────────────────────

function transcriptionSettings(): TranscriptionSettings {
  return { engine: transcriptionEngine(), openAiKey: Boolean(openAiApiKey()), local: whisperCppStatus() };
}

/** Réglage du moteur de transcription. Absente de `functions` : réservée aux admins. */
export async function getTranscriptionSettings(): Promise<TranscriptionSettings> {
  return transcriptionSettings();
}

/**
 * Change le moteur de transcription (`auto`, `openai`, `local`) ; avec
 * `install`, télécharge tout de suite le moteur local (sinon au premier
 * usage). Réservée aux admins.
 */
export async function saveTranscriptionSettings(input: { engine?: unknown; install?: unknown }): Promise<TranscriptionSettings> {
  if (input?.engine !== undefined) {
    if (!isTranscriptionEngine(input.engine)) throw new Error("Moteur de transcription inconnu.");
    saveTranscriptionEngine(input.engine);
  }
  if (input?.install === true) void ensureWhisperCpp();
  return transcriptionSettings();
}

// ─── Idées de vidéos ─────────────────────────────────────────────

const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

/** Liste de textes courts d'une fiche, bornée. */
const shortList = (value: unknown, max: number, length: number) =>
  (Array.isArray(value) ? value : [])
    .map((entry) => cleanScriptText(entry, length))
    .filter(Boolean)
    .slice(0, max);

/** Fiche de la marque réduite à ce que les idées transmettent à Codex, et ses comptes connectés. */
async function loadIdeaBrand(kitId: string): Promise<{ brand: IdeaBrand; accountIds: string[] } | null> {
  try {
    const record = (await apiModuleManager.callModuleFunction("brand-kit", "getKit", kitId)) as {
      kit?: {
        name?: string;
        tagline?: string;
        language?: string;
        tone?: string;
        rules?: { always?: unknown; never?: unknown };
        ai?: { scriptTone?: string };
        publishing?: { tags?: unknown; hashtags?: unknown; accountIds?: unknown };
      };
    } | null;
    const kit = record?.kit;
    if (!kit) return null;
    const tagline = cleanScriptText(kit.tagline, 140);
    const tone = cleanScriptText(kit.tone, 600);
    const scriptTone = cleanScriptText(kit.ai?.scriptTone, 400);
    return {
      brand: {
        name: cleanScriptText(kit.name, 80) || "Marque",
        ...(tagline ? { tagline } : {}),
        ...(typeof kit.language === "string" && LANGUAGE.test(kit.language) ? { language: kit.language } : {}),
        ...(tone ? { tone } : {}),
        ...(scriptTone ? { scriptTone } : {}),
        always: shortList(kit.rules?.always, 8, 160),
        never: shortList(kit.rules?.never, 8, 160),
        tags: shortList(kit.publishing?.tags, 30, 60),
        hashtags: shortList(kit.publishing?.hashtags, 30, 60),
      },
      accountIds: shortList(kit.publishing?.accountIds, 30, 80),
    };
  } catch {
    return null;
  }
}

/** Vidéos déjà faites : noms et demandes des projets, noms des exports. */
function videoHistory(): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const project of listProjectFiles()) {
    const title = cleanScriptText(project.brief?.title || project.name, 200);
    const brief = cleanScriptText(project.brief?.prompt, 600);
    entries.push({ title, ...(brief ? { brief } : {}) });
  }
  for (const entry of readExports()) entries.push({ title: cleanScriptText(entry.projectName, 200) });
  return entries.filter((entry) => entry.title).slice(0, 400);
}

const ideaDeps: IdeaDeps = {
  ask: (prompt, options) => askCodex(prompt, { ...options, origin: { module: "clip-studio", feature: "Idées de vidéos" } }),
  loadBrand: loadIdeaBrand,
  history: videoHistory,
  // Comptes connectés qui savent lire une chaîne publique (YouTube aujourd'hui).
  researchAccounts: () => listAccounts({ capability: "posts.list" }).filter((account) => channelReadCost(account.id) !== null),
  readChannel: (accountId, query, options) => readChannelVideos(accountId, query, options),
  channelCost: (accountId, options) => channelReadCost(accountId, options),
  quota: (accountId) => quotaForAccount(accountId),
  assistantJob: (id) => readAssistantJob(id),
  // Lecture publique des chaînes (yt-dlp, sans compte connecté), un lecteur neuf par étude.
  publicReader: youtubePublicReader,
  now: () => new Date(),
};

function alertAddress() {
  const address = process.env.CLIP_ALERT_EMAIL?.trim();
  return process.env.AUTH_URL && isMailConfigured() && address && /^[^\s,;<>@]+@[^\s,;<>@]+$/.test(address) ? address : undefined;
}
export function getRendererStatus() {
  return { available: rendererAvailable(), mail: !!alertAddress() };
}

async function renderRun(run: FeedRun, signal: AbortSignal, progress: (percent: number) => void) {
  const project = readProject(run.projectId!);
  if (!project || project.updatedAt !== run.output?.revision) throw new Error("Projet modifié ou indisponible. Passez par l’éditeur.");
  const file = "feed-" + (run.output.renderId ?? randomUUID()) + ".mp4";
  const saved = readExports().find((entry) => entry.file === file);
  if (saved && saved.projectId === project.id && saved.projectUpdatedAt === project.updatedAt && fs.existsSync(exportPath(file))) {
    return { id: saved.id, postRevision: saved.post?.updatedAt };
  }
  if (saved || fs.existsSync(exportPath(file))) throw new Error("Export incomplet. Vérifiez les fichiers du projet.");
  const output = path.join(ASSETS_DIR, file);
  try {
    const durationMs = await renderFeedProject(project, {
      output,
      signal,
      progress,
      readFont: (kit, id) => apiModuleManager.callModuleFunction("brand-kit", "readFontFile", kit, id),
    });
    signal.throwIfAborted();
    if (readProject(project.id)?.updatedAt !== project.updatedAt) throw new Error("Le montage a changé pendant le rendu.");
    const srt = projectToSrt(project);
    const entry = await registerExport({
      file,
      projectId: project.id,
      projectName: project.name,
      width: project.width,
      height: project.height,
      durationMs,
      projectUpdatedAt: project.updatedAt,
      ...(srt.trim() ? { subtitles: { srt } } : {}),
    });
    return { id: entry.id, postRevision: entry.post?.updatedAt };
  } finally {
    fs.rmSync(output, { force: true });
  }
}

function accountConflict(accountId: string, at: number, spacing: number, except?: string) {
  return listJobs({ accountId }).some(
    (job) =>
      !(job.source.module === "clip-studio" && job.source.id === except) &&
      !["cancelled", "failed"].includes(job.state) &&
      Math.abs((job.publishAt ?? job.createdAt) - at) < spacing * 60000,
  );
}

/** Relecture au départ, y compris après reconnexion ou remise à zéro d’un quota. */
export function allowAutomatedPublish(ticket: NonNullable<PublishJob["automation"]>, exportId: string, accountId: string): boolean {
  if (readModuleState()["clip-studio"]?.enabled === false) return false;
  const feed = feeds.read(ticket.feedId);
  if (feed.state !== "active" && feed.state !== "finished") return false;
  const run = feed.runs.find((item) => item.at === ticket.at);
  const out = run?.output;
  if (
    !run ||
    run.trial ||
    !out ||
    out.state !== "sending" ||
    out.exportId !== exportId ||
    out.policy.delivery !== "automatic" ||
    !out.policy.accountIds.includes(accountId) ||
    !feed.settings.accountIds.includes(accountId)
  )
    return false;
  const now = Date.now();
  if (out.policy.timing === "scheduled" && now < run.at) return false;
  const project = readProject(run.projectId!);
  feedChecks(run, project, findExport(exportId), now);
  if (accountConflict(accountId, now, out.policy.spacing, exportId)) throw new Error("Autre publication trop proche sur ce compte.");
  return !publishRightsProblem(project, listMusic(), []);
}

async function sendRun(feedId: string, run: FeedRun) {
  const out = run.output!;
  const exportId = out.exportId!;
  const { accounts, connectors } = await listPublishTargets();
  const ticket = { feedId, at: run.at, until: run.until! };
  const results = [];
  for (const id of out.policy.accountIds) {
    const account = accounts.find((a) => a.id === id);
    const name = account ? account.connectorLabel + " · " + account.displayName : "Compte retiré";
    try {
      const connector = connectors.find((c) => c.id === account?.connector);
      if (!account || !connector || account.status !== "connected") throw new Error("Compte à reconnecter.");
      const custom = out.policy.channelOptions?.find((o) => o.accountId === id);
      const options = automaticOptions(connector, { ...out.policy, privacy: custom?.privacy ?? out.policy.privacy });
      const result = await queueClip({ exportId, targets: [{ accountId: id, options }] }, ticket, custom?.suffix);
      const job = result.jobs[0];
      if (!job) throw new Error(result.failed[0]?.error ?? "Envoi impossible.");
      results.push({ id, name, jobId: job.id, state: job.state });
    } catch (error) {
      results.push({ id, name, state: "failed", note: error instanceof Error ? error.message : "Envoi refusé." });
    }
  }
  return results;
}

function refreshRun(run: FeedRun) {
  const out = run.output!;
  if (out.state === "review" || out.state === "blocked") {
    const jobs = listJobs({ sourceModule: "clip-studio", sourceId: out.exportId });
    if (!jobs.length) return;
    const known = out.accounts ?? [];
    const targets = listAccounts({ capability: "publish.video" });
    const ids = new Set([...known.map((account) => account.id), ...jobs.map((job) => job.accountId)]);
    out.accounts = [...ids].map((id) => {
      const job = jobs.find((candidate) => candidate.accountId === id);
      return job
        ? { id, name: targets.find((account) => account.id === id)?.displayName ?? job.connector, jobId: job.id, state: job.state }
        : known.find((a) => a.id === id)!;
    });
    out.state = "sending";
  }
  const accounts = out.accounts!;
  for (const account of accounts) {
    if (!account.jobId) continue;
    const job = getJob(account.jobId);
    if (!job) {
      account.state = "failed";
      account.note = "Travail introuvable. Vérifiez la chaîne avant tout nouvel envoi.";
      continue;
    }
    if (job.automation && Date.now() >= job.automation.until && ["queued", "waiting-quota", "waiting-credits"].includes(job.state)) {
      cancelJob(job.id);
      account.state = "cancelled";
      account.note = "Créneau dépassé.";
      continue;
    }
    account.state = job.state;
    account.cost = job.cost;
    account.note = job.error ?? job.note;
  }
  if (accounts.every((a) => a.state === "done")) out.state = "sent";
  else if (accounts.every((a) => ["done", "failed", "cancelled"].includes(a.state))) out.state = "blocked";
}

const feeds = feedService(`${DATA_DIR}/feeds`, {
  render: renderRun,
  notify: async (feed, run) => {
    const to = alertAddress();
    if (!to) return;
    const link = new URL("/m/clip-studio/automations", process.env.AUTH_URL);
    link.searchParams.set("feed", feed.id);
    link.hash = "video-" + run.at;
    const action = run.output?.state === "review" ? "Vidéo à relire" : "Intervention requise";
    await sendMail({
      to,
      subject: "Clip Studio · " + action,
      react: createElement("div", null,
        createElement("p", null, action + " · " + feed.settings.name),
        createElement("a", { href: link.href }, "Ouvrir le suivi dans Clip Studio")),
    });
  },
  send: sendRun,
  refresh: refreshRun,
  conflict: (settings, at) => settings.accountIds.some((id) => accountConflict(id, at, settings.spacing)),
  cancelOutput: (run) => {
    for (const job of listJobs({ sourceModule: "clip-studio", sourceId: run.output?.exportId })) {
      if (job.automation && job.source.id === run.output?.exportId && !job.result && !["done", "cancelled", "failed"].includes(job.state)) cancelJob(job.id);
    }
  },
  enabled: () => readModuleState()["clip-studio"]?.enabled !== false,
  search: async ({ topic, kitId, aspect, news }) =>
    (await searchIdeas({ ...cleanSettings({ topic, kitId, aspect, web: true }), newsShare: news ? 100 : 0 }, ideaDeps, undefined, true)).ideas,
  create: startAssistant,
  job: readAssistantJob,
  cancel: cancelAssistant,
});

export const listFeeds = feeds.list;
export const pauseFeeds = feeds.pauseAll;
export const saveFeed = feeds.save;
export const controlFeed = feeds.command;
export const rescheduleFeed = feeds.reschedule;

/** Idées de la marque, sa banque de concepts, les comptes qui peuvent étudier la niche et le coût estimé. */
export async function getIdeasBoard(input: { kitId?: string | null; accountId?: string } = {}): Promise<IdeasBoard> {
  return getBoard(input ?? {}, ideaDeps);
}

/** Lance « Trouver des idées » ; le suivi se fait par `getIdeaTask`. */
export async function startIdeaSearch(settings: unknown): Promise<IdeaTask> {
  return launchIdeaSearch(settings, ideaDeps);
}

export async function getIdeaTask(id: string): Promise<IdeaTask | null> {
  return getTask(id);
}

/** Garder, écarter, remettre parmi les nouvelles. */
export async function setIdeaStatus(input: { id: string; status: string }): Promise<Idea> {
  return changeIdeaStatus(input?.id, input?.status);
}

/** « Autres accroches » : trois variantes, en arrière-plan. */
export async function startIdeaHooks(id: string): Promise<IdeaTask> {
  return startHookVariants(id, ideaDeps);
}

export async function chooseIdeaHook(input: { id: string; hook: string }): Promise<Idea> {
  return pickIdeaHook(input?.id, input?.hook);
}

export async function addReferenceChannel(input: { kitId?: string | null; handle: string }): Promise<ConceptBank> {
  return addChannelToBank(input?.kitId, input?.handle);
}

export async function removeReferenceChannel(input: { kitId?: string | null; handle: string }): Promise<ConceptBank> {
  return dropChannel(input?.kitId, input?.handle);
}

/** Valide ou refuse une chaîne proposée par Codex. */
export async function answerChannelSuggestion(input: { kitId?: string | null; handle: string; accept: boolean }): Promise<ConceptBank> {
  return answerSuggestedChannel(input?.kitId, input?.handle, input?.accept);
}

/** Chaînes de référence proposées par Codex avec la recherche web, à valider. */
export async function suggestReferenceChannels(input: { kitId?: string | null; topic?: string }): Promise<IdeaTask> {
  return launchChannelSuggestions(input?.kitId, input?.topic, ideaDeps);
}

/** « Étudier la niche » : lecture des chaînes par l'API YouTube, puis rangement des succès en concepts. */
export async function startNicheStudy(input: { kitId?: string | null; accountId?: string; source?: string; force?: boolean; spoken?: boolean }): Promise<IdeaTask> {
  // `source` : « public » (yt-dlp) ou un compte connecté ; `accountId` seul reste compris (forme d'avant).
  return startStudy(input?.kitId, input?.source === "public" ? "public" : input?.accountId ?? input?.source, ideaDeps, { force: input?.force, spoken: input?.spoken });
}

/** Arrête un travail des idées en cours (l'étude de la niche surtout) ; rien n'est enregistré. */
export async function cancelIdeaTask(id: string): Promise<{ success: boolean }> {
  return { success: stopIdeaTask(id) };
}

export async function removeConcept(input: { kitId?: string | null; conceptId: string }): Promise<ConceptBank> {
  return dropConcept(input?.kitId, input?.conceptId);
}

// ─── Consommation des IA (écran `/admin/ai`) ─────────────────────

/**
 * Réservé aux administrateurs (absent de `functions`), déclaré dans
 * `aiUsage.limits`. Voix en ligne, Openverse et Codex, sans aucune clé.
 */
export async function getAiLimits(): Promise<AiModuleReport> {
  return {
    ...voiceUsageReport(),
    // La clé OpenAI des voix est celle de Clip Studio ; les textes passent par Codex (AI Image Gen).
    openai: { access: openAiVoiceAccess(), settingsHref: "/m/clip-studio/voices" },
    codex: {},
    openverse: { access: "open" },
    // Vidéos de l'assistant et de l'onglet « Trouver » : solde relevé dans les réponses, appels de l'heure comptés ici.
    pexels: pexelsUsageReport(),
    // Pixabay (clé gratuite) et Wikimedia Commons (sans clé) : mêmes usages que Pexels.
    pixabay: pixabayUsageReport(),
    wikimedia: wikimediaUsageReport(),
    // Transcription sur le serveur (whisper.cpp) : gratuite, ouverte dès que la plateforme a un exécutable.
    "whisper-local": { access: whisperCppStatus().supported ? "open" : "none", settingsHref: "/m/clip-studio/voices" },
  };
}

/** Réservé aux administrateurs, déclaré dans `aiUsage.remote` : le solde ElevenLabs. */
export async function readAiRemoteLimits(provider: string): Promise<AiLimit[] | null> {
  return provider === "elevenlabs" ? readElevenLabsBalance() : null;
}

// ─── Voix de synthèse ────────────────────────────────────────────

/** Voix disponibles, avec l'état de leur téléchargement. */
export async function getVoices() {
  return voiceStatuses();
}

/** Télécharge une voix sans attendre la première synthèse. */
export async function prepareVoice(id: string): Promise<{ success: boolean }> {
  void downloadVoice(String(id)).catch(() => undefined);
  return { success: true };
}

/**
 * Fournisseurs de voix en ligne et état de leur clé. Absente de `functions`
 * dans module.json : réservée aux admins, comme `saveTtsKey`.
 */
export async function getTtsProviders(): Promise<ProviderStatus[]> {
  return providerStatuses();
}

/**
 * Enregistre (ou efface, avec une chaîne vide) la clé d'un fournisseur, la
 * région d'Azure, ou active les voix d'Edge. Seuls les champs présents
 * changent. Réservée aux admins, comme `getTtsProviders`.
 */
export async function saveTtsKey(input: { provider: string; key?: string; region?: string; enabled?: boolean }): Promise<ProviderStatus[]> {
  if (!isCloudProvider(input?.provider)) throw new Error("Fournisseur inconnu.");
  if (input.provider === "edge") {
    if (typeof input.enabled === "boolean") setEdgeEnabled(input.enabled);
    return providerStatuses();
  }
  if (input.provider === "azure" && typeof input.region === "string") saveAzureRegion(input.region);
  if (typeof input.key === "string" && isKeyProvider(input.provider)) saveProviderKey(input.provider, input.key);
  return providerStatuses();
}

/** Lit un texte et range le son parmi les médias du module. */
export async function speak(input: SpeakInput) {
  return synthesize(input);
}

/**
 * Extrait d'écoute d'une voix, synthétisé une fois puis gardé en cache dans
 * les données du module. Renvoie son adresse de lecture.
 */
export async function previewVoice(input: { voice: string; speed?: number; tone?: string; locale?: string }): Promise<{ url: string; cached: boolean }> {
  return voiceSample({ voice: String(input?.voice ?? ""), speed: input?.speed, tone: input?.tone, locale: input?.locale });
}

/**
 * Relit une voix de la timeline avec une autre voix, à partir de son texte
 * d'origine (gardé dans la fiche du son). Sert à changer la voix d'une piste.
 */
export async function respeakVoice(input: { ref?: string; text?: string; voice: string; speed?: number; tone?: string }) {
  return respeak({
    ref: typeof input?.ref === "string" ? input.ref : undefined,
    text: typeof input?.text === "string" ? input.text.slice(0, 2000) : undefined,
    voice: String(input?.voice ?? ""),
    speed: typeof input?.speed === "number" ? input.speed : undefined,
    tone: typeof input?.tone === "string" ? input.tone : undefined,
  });
}

// ─── Blocages des publications ───────────────────────────────────
//
// Dossier 01 quater, § 5. Absentes de `functions` dans module.json :
// réservées aux administrateurs, comme toute la publication.

/** Blocages des publications d'un export, levés compris, du plus récent au plus ancien. */
export async function listExportIssues(exportId: string): Promise<PublicationIssue[]> {
  const entry = findExport(String(exportId ?? ""));
  return listPublicationIssues({ exportId: entry.id });
}

/** Texte collé depuis Studio, borné : une page « Revendications » tient largement dedans. */
const CLAIM_TEXT_MAX = 20_000;

/**
 * Blocage saisi à la main sur une publication de l'export (texte de Studio
 * relu, ou champs remplis à la main). La publication est désignée par son
 * travail : service et identifiant chez le service viennent de la file, jamais
 * du navigateur.
 */
export async function reportPublicationIssue(input: {
  exportId: string;
  jobId: string;
  kind: PublicationIssueKind;
  scope?: { worldwide: boolean; countries?: string[] };
  claim?: PublicationIssueClaim;
  /** Texte collé depuis Studio, gardé avec le blocage. */
  text?: string;
}): Promise<PublicationIssue> {
  const entry = findExport(String(input?.exportId ?? ""));
  const jobId = String(input?.jobId ?? "");
  const job = listJobs({ sourceModule: "clip-studio", sourceId: entry.id }).find((candidate) => candidate.id === jobId);
  if (!job) throw new Error("Publication introuvable pour cet export.");
  if (!job.result?.externalId) throw new Error("Cette publication n’est pas en ligne.");
  if (!isPublicationService(job.connector)) throw new Error("Les blocages de ce service ne sont pas suivis.");
  const text = typeof input?.text === "string" ? input.text.slice(0, CLAIM_TEXT_MAX) : undefined;
  return recordPublicationIssue({
    exportId: entry.id,
    jobId: job.id,
    service: job.connector,
    externalId: job.result.externalId,
    kind: input?.kind,
    scope: input?.scope,
    claim: input?.claim,
    source: "manual",
    ...(text?.trim() ? { raw: text } : {}),
  });
}

/** Lit le texte collé depuis Studio et rend les champs du blocage, à relire avant d'enregistrer. */
export async function parsePublicationClaim(text: string): Promise<ParsedStudioClaim> {
  if (typeof text !== "string" || !text.trim()) throw new Error("Collez d’abord le texte de la revendication.");
  if (text.length > CLAIM_TEXT_MAX) throw new Error("Texte trop long : collez seulement le détail de la revendication.");
  return parseStudioClaim(text);
}

/** Règle un blocage : contesté, revendication levée, musique remplacée… */
export async function resolveExportIssue(id: string, resolution: { state: PublicationIssueResolutionState; note?: string; newExportId?: string }): Promise<PublicationIssue> {
  return resolvePublicationIssue(String(id ?? ""), {
    state: resolution?.state,
    ...(typeof resolution?.note === "string" ? { note: resolution.note } : {}),
    ...(typeof resolution?.newExportId === "string" ? { newExportId: resolution.newExportId } : {}),
  });
}

/**
 * Dossier d'un blocage (§ 6.1) : éléments du projet sur la plage, droits et
 * preuve, historique, morceaux de remplacement, texte de contestation et
 * solutions avec leur coût.
 */
export async function getIssueBrief(issueId: string): Promise<IssueBrief> {
  return buildIssueBrief(String(issueId ?? ""));
}

/**
 * Crée la copie du projet qui porte une solution (musique remplacée, passage
 * à retirer, visuel à remplacer, assistant) et rend l'écran à ouvrir.
 * L'original ne bouge jamais ; rien n'est rendu ni publié ici.
 */
export async function createIssueFix(input: { issueId: string; solution: IssueFixSolution; trackId?: string }): Promise<IssueFixResult> {
  return makeIssueFix({
    issueId: String(input?.issueId ?? ""),
    solution: input?.solution,
    ...(typeof input?.trackId === "string" ? { trackId: input.trackId } : {}),
  });
}

/**
 * Ouvre l'assistant de l'éditeur sur un blocage : seulement dans une copie
 * faite pour ce blocage. Le dossier est rangé avec la conversation et le
 * premier message, écrit sans Codex, cite le média, la plage et le demandeur.
 */
export async function openIssueAssistant(input: { projectId: string; issueId: string }): Promise<EditorChat> {
  const projectId = String(input?.projectId ?? "");
  const issueId = String(input?.issueId ?? "");
  assertId(projectId, "Identifiant de projet");
  if (!listIssueFixes({ issueId, projectId }).length) throw new Error("Ce projet n’est pas une copie faite pour ce blocage.");
  const brief = buildIssueBrief(issueId);
  const opening = issueOpening(brief);
  return startIssueChat(projectId, { issueId, brief: briefForAssistant(brief), text: opening.text, solutions: opening.solutions });
}

// ─── Banque de musique ───────────────────────────────────────────

/** Morceaux de la banque, avec l'état de leur téléchargement. */
export async function getMusic(): Promise<MusicEntry[]> {
  return listMusic();
}

/** Relance le téléchargement d'un morceau (après un échec). */
export async function prepareMusic(id: string): Promise<{ success: boolean }> {
  void downloadTrack(String(id)).catch(() => undefined);
  return { success: true };
}

/** Recherche de morceaux libres (CC0, CC BY) dans Openverse. */
export async function searchMusic(input: { query: string; page?: number }): Promise<MusicCandidate[]> {
  return searchOpenverse(input);
}

export async function addMusicToLibrary(input: { id: string; mood?: string }): Promise<MusicEntry> {
  return addMusic(input);
}

export async function removeMusicFromLibrary(id: string): Promise<{ success: boolean }> {
  removeMusic(String(id));
  return { success: true };
}

function libraryTrackId(trackId: unknown): string {
  const id = String(trackId ?? "");
  if (!listMusic().some((track) => track.id === id)) throw new Error("Morceau introuvable dans la banque.");
  return id;
}

/**
 * Droits d'un morceau : preuve de licence, contrôles et historique. Absente
 * de `functions` : réservée aux admins.
 */
export async function getMusicRights(trackId: string): Promise<TrackRightsRecord> {
  const id = libraryTrackId(trackId);
  return getTrackRightsRecord(id) ?? { trackId: id, checks: [], history: [] };
}

/**
 * Pose ou lève à la main l'état des droits d'un morceau (« Licence achetée »,
 * « Contestation gagnée »), avec une note gardée dans l'historique. Absente
 * de `functions` : réservée aux admins.
 */
export async function setMusicRightsState(trackId: string, state: TrackRightsState, note: string): Promise<TrackRightsRecord> {
  const id = libraryTrackId(trackId);
  if (!isTrackRightsState(state)) throw new Error("État des droits inconnu.");
  const text = String(note ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (!text) throw new Error("Expliquez ce changement d’état dans la note.");
  setTrackRightsNote(id, { state, reason: text }, `${TRACK_RIGHTS_LABELS[state]} à la main : ${text}`);
  return getTrackRightsRecord(id)!;
}

/** Contrôle tout de suite la fiche Openverse (et Jamendo) d'un morceau. Absente de `functions` : réservée aux admins. */
export async function checkMusicRightsNow(trackId: string): Promise<TrackRightsRecord> {
  return checkTrackRights(libraryTrackId(trackId));
}

// ─── Images trouvées (onglet « Trouver ») ────────────────────────

/**
 * Cherche des images libres dans Openverse (par page), ou sur le web par
 * Codex (droits à vérifier, de vingt à soixante secondes). Les candidates du
 * web sont déjà téléchargées et contrôlées par le serveur.
 */
export async function searchImages(input: { query: string; provider: "openverse" | "web"; page?: number; kind?: "illustration" | "icon" }): Promise<FoundImage[]> {
  return searchFoundImages({ query: String(input?.query ?? ""), provider: input?.provider, page: input?.page, kind: input?.kind === "icon" ? "icon" : undefined });
}

/**
 * Importe une candidate dans les médias du module, avec sa mention et
 * l'état de ses droits. Seul l'identifiant vient du navigateur, jamais une
 * adresse.
 */
export async function importFoundImage(input: { id: string }): Promise<ImportedImage> {
  return importFoundImageById(String(input?.id ?? ""));
}

// ─── Vidéos trouvées (onglet « Trouver », source « Vidéos ») ─────

/**
 * Banques de vidéos utilisables, dans l'ordre (Pixabay et Pexels avec leur
 * clé, Wikimedia Commons toujours) ; `pexels` reste pour les écrans qui ne
 * lisent que lui. Aucune clé n'en sort.
 */
export async function getVideoSearchStatus(): Promise<{ pexels: boolean; providers: VideoProviderId[]; clips: ClipSourcesStatus }> {
  const providers = usableVideoProviders();
  // Extraits de vraies vidéos (V5) : YouTube (avec ou sans cookies), Twitch par la recherche web de Codex.
  const clips = clipSourcesStatus();
  return { pexels: providers.includes("pexels"), providers, clips: { ...clips, twitch: clips.twitch && findCodex() !== null } };
}

/** Sources des extraits de vraies vidéos, pour l'écran de création : aucun secret. */
export interface ClipSourcesStatus {
  /** « ok » : cookies enregistrés ; « rejected » : cookies refusés par YouTube, à renouveler ; « no-cookies » : sans cookies (YouTube peut refuser un serveur) ; « refused » : refusé récemment sans cookies. */
  youtube: "ok" | "rejected" | "no-cookies" | "refused";
  /** Date du refus des cookies (« rejected » seulement). */
  rejectedAt?: number;
  /** Clips Twitch trouvés par la recherche web de Codex. */
  twitch: boolean;
}

/** Cherche des vidéos libres dans une banque (`provider`), par page, dans l'orientation du projet. */
export async function searchVideos(input: { query: string; orientation?: string; page?: number; provider?: string }): Promise<FoundVideo[]> {
  return searchStockVideos({ provider: input?.provider, query: String(input?.query ?? ""), orientation: input?.orientation, page: input?.page });
}

/**
 * Importe une vidéo d'une banque dans les médias du module (le fichier dont
 * la hauteur va au format du projet), avec sa mention. Seul l'identifiant
 * (`pixabay:12`, `pexels:34`, `wikimedia:56`) vient du navigateur, jamais une
 * adresse.
 */
export async function importFoundVideo(input: { id: string; aspect?: string }): Promise<ImportedVideo> {
  const aspect = (["9:16", "16:9", "1:1", "4:5"] as const).find((entry) => entry === input?.aspect);
  return importStockVideoById(String(input?.id ?? ""), aspect ? { aspect } : {});
}

// ─── Vidéos récupérées par adresse (onglet « Adresse ») ──────────

/**
 * Lit une adresse YouTube, Twitch ou un lien direct vers une vidéo : titre,
 * auteur, durée et vignette (lue par le serveur). Rien n'est téléchargé.
 */
export async function probeRemoteVideo(input: { url: string }): Promise<RemoteProbe> {
  return probeRemote(input?.url);
}

/**
 * Récupère un passage (en secondes) d'une vidéo et le range parmi les médias
 * du module. Le suivi se fait par `getRemoteImportJob`.
 */
export async function startRemoteImport(input: { url: string; start?: number; end?: number }): Promise<RemoteImportJob> {
  return launchRemoteImport({ url: input?.url, start: input?.start, end: input?.end });
}

export async function getRemoteImportJob(id: string): Promise<RemoteImportJob | null> {
  assertId(id, "Identifiant de travail");
  return readRemoteImportJob(id);
}

export async function listRemoteImports(): Promise<RemoteImportJob[]> {
  // Une longue vidéo à découper (V4) ne se pose pas sur la timeline : l'onglet « Adresse » ne la montre pas.
  return listRemoteImportJobs().filter((job) => job.purpose !== "clipping");
}

export async function cancelRemoteImport(id: string): Promise<{ success: boolean }> {
  assertId(id, "Identifiant de travail");
  cancelRemoteImportJob(id);
  return { success: true };
}

/**
 * Réglages des sources vidéo : cookies YouTube, clés Pexels et Pixabay, jamais
 * renvoyés (seulement leur état). Absentes de `functions` dans module.json :
 * réservées aux admins, comme `getTtsProviders`.
 */
export async function getVideoSources(): Promise<VideoSourcesStatus> {
  return videoSourcesStatus();
}

/** Enregistre les cookies YouTube (texte au format Netscape) ; `null` ou vide les efface. Réservée aux admins. */
export async function saveYoutubeCookies(input: { cookies?: string | null }): Promise<VideoSourcesStatus> {
  const cookies = input?.cookies;
  if (cookies === null || cookies === undefined || (typeof cookies === "string" && !cookies.trim())) clearYoutubeCookies();
  else storeYoutubeCookies(cookies);
  return videoSourcesStatus();
}

/** Enregistre (ou efface, avec une chaîne vide) la clé de l'API Pexels. Réservée aux admins. */
export async function savePexelsKey(input: { key: string }): Promise<VideoSourcesStatus> {
  storePexelsKey(input?.key ?? "");
  return videoSourcesStatus();
}

/** Enregistre (ou efface, avec une chaîne vide) la clé de l'API Pixabay. Réservée aux admins (absente de `functions`). */
export async function savePixabayKey(input: { key: string }): Promise<VideoSourcesStatus> {
  storePixabayKey(input?.key ?? "");
  return videoSourcesStatus();
}

// ─── Cycle de vie ────────────────────────────────────────────────

const moduleHooks: ModuleHooks = {
  onInit: () => ensureDirs(),
};

export function initModule() {
  ensureDirs();
  // Moteur et voix par défaut téléchargés en arrière-plan au démarrage, une
  // seule fois : ils restent ensuite dans le volume de données du module.
  prefetchTts();
  // Banque de musique : les morceaux manquants arrivent un par un.
  prefetchMusic();
  // Droits des morceaux : premier contrôle peu après le démarrage, puis un réveil par jour.
  startMusicRightsChecks();
  // Dossiers de travail laissés par un arrêt brutal (plus de six heures) : au démarrage, puis toutes les heures.
  startWorkDirSweeper();
  feeds.schedule();
  // Santé des publications YouTube : 1 h, 6 h, 24 h, 72 h et 7 jours après la mise en ligne.
  startPublicationHealthChecks();
  // Candidates du web plus vieilles que vingt-quatre heures, jamais importées.
  try {
    cleanFoundImages();
  } catch {
    // Un dossier illisible ne doit pas empêcher le module de démarrer.
  }
  return moduleHooks;
}

export default moduleHooks;
