/**
 * Adaptateur « Scan Read », par les pages ordinaires du site. Chapitres en
 * anglais.
 *
 * Le domaine du site n'est pas écrit dans le dépôt : il vient de la variable
 * d'environnement `SCAN_READ_HOST` (le domaine nu, sans `https://` ni `www.`).
 * Sans elle, l'adaptateur n'existe pas et la page « Sources » ne le montre
 * pas. `SCAN_READ_EXAMPLE` donne un vrai lien de chapitre pour le champ de
 * saisie et le bouton d'essai ; `SCAN_READ_IMAGE_HOST` remplace le serveur
 * d'images, `im.<domaine>` par défaut.
 *
 * Ce que le site sert à un visiteur anonyme (vérifié le 02/12/2026, une
 * requête avec l'agent du module, sans défi, compte ni confirmation d'âge ;
 * son `robots.txt` n'interdit rien) :
 *
 * - un lien de chapitre a la forme `/<série>-<n° série>/chapter-<numéro>-<n°
 *   chapitre>/`, et UNE page HTML porte tout le chapitre. Le nom de la série
 *   peut contenir des lettres accentuées ;
 * - chaque page du chapitre est une balise `<img data-index="<rang>" src="…">`,
 *   rang compté à partir de 1, sur le serveur d'images ;
 * - le titre `<h1 id="title-detail-manga">` porte le nom de la série dans un
 *   lien, puis « - Chapter <numéro> » ; `og:image` donne la couverture.
 *
 * Le serveur d'images et les fichiers de `/upload/` (couverture, icône)
 * répondent 403 à une requête sans `Referer`, et 200 avec celle de la page qui
 * les affiche. L'adaptateur déclare donc `sendsReferer` : l'import envoie
 * l'adresse du chapitre avec chaque image, comme un navigateur qui le lit
 * (voir `adapter.ts`). Rien d'autre n'est imité.
 */

import type { ChapterInfo, ResolvedChapter, SourceAdapter, SourceContext } from "./adapter";
import { SourceError } from "./adapter";
import { cleanText, findElements, findTags, humanizeSlug, imageAddress, metaImage, pageLanguage, pageTitle } from "./html";
import { assertDeclaredHosts, chapterNumberOf, chapterOf, declaredCover, escapeRegExp, fetchReaderPage, noImagesError, toPages, type ReaderPage } from "./reader";

const NAME = "Scan Read";

/**
 * `/<série>-<n° série>/chapter-<numéro>-<n° chapitre>/`. Le numéro peut avoir
 * une partie (`chapter-12-5-…` pour 12.5) : le dernier nombre est toujours
 * l'identifiant du chapitre.
 */
const CHAPTER_PATH = /^\/([^/]{1,300}?)-(\d{1,10})\/chapter-(\d{1,5}(?:-\d{1,3})?)-(\d{1,12})\/?$/i;

// ─── Configuration ───────────────────────────────────────────────

export interface ScanReadConfig {
  /** Le domaine nu du site : « exemple.org ». */
  host: string;
  /** Le serveur d'images : `im.<host>` par défaut. */
  imageHost: string;
  /** Un vrai lien de chapitre, s'il est donné et bien formé. */
  example?: string;
}

/** Un nom de domaine, au moins deux étiquettes, sans schéma, chemin ni port. */
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** « https://www.Exemple.org/ » devient « exemple.org » ; ce qui n'est pas un domaine ne donne rien. */
function hostOf(raw: string | undefined): string | undefined {
  const host = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
    .replace(/\.$/, "");
  return HOSTNAME.test(host) ? host.replace(/^www\./, "") : undefined;
}

/**
 * La configuration lue dans l'environnement, ou rien si `SCAN_READ_HOST`
 * manque. Une valeur mal formée est signalée dans le journal du serveur, et
 * l'adaptateur reste absent.
 */
export function readScanReadConfig(env: Record<string, string | undefined> = process.env): ScanReadConfig | undefined {
  const raw = env.SCAN_READ_HOST?.trim();
  if (!raw) return undefined;
  const host = hostOf(raw);
  if (!host) {
    console.warn("[scan-studio] SCAN_READ_HOST n’est pas un nom de domaine (« exemple.org » attendu) : la source Scan Read est désactivée.");
    return undefined;
  }

  const imageRaw = env.SCAN_READ_IMAGE_HOST?.trim();
  const imageHost = imageRaw ? hostOf(imageRaw) : `im.${host}`;
  if (!imageHost) {
    console.warn("[scan-studio] SCAN_READ_IMAGE_HOST n’est pas un nom de domaine : la source Scan Read est désactivée.");
    return undefined;
  }

  let example: string | undefined;
  const exampleRaw = env.SCAN_READ_EXAMPLE?.trim();
  if (exampleRaw) {
    try {
      const url = new URL(exampleRaw);
      if (hostOf(url.hostname) === host && CHAPTER_PATH.test(url.pathname)) example = url.toString();
    } catch {
      // Lien illisible : signalé juste après.
    }
    if (!example) console.warn("[scan-studio] SCAN_READ_EXAMPLE n’est pas un lien de chapitre du site de SCAN_READ_HOST : il est ignoré.");
  }
  return { host, imageHost, example };
}

// ─── Lecture d'un chapitre ───────────────────────────────────────

interface ChapterParts {
  slug: string;
  seriesId: string;
  chapter: string;
  chapterId: string;
  /** Le chemin du chapitre, tel que le site l'écrit, barre finale comprise. */
  path: string;
}

function partsOf(url: URL, origin: string): ChapterParts {
  const match = CHAPTER_PATH.exec(url.pathname);
  if (!match) throw new SourceError("not-a-chapter", `Un lien de chapitre ${NAME} a la forme ${origin}/<série>-<numéro>/chapter-<numéro>-<identifiant>/.`);
  const [, slug, seriesId, chapter, chapterId] = match;
  return { slug, seriesId, chapter, chapterId, path: `/${slug}-${seriesId}/chapter-${chapter}-${chapterId}/` };
}

/** Les images du chapitre, rangées d'après `data-index` ; une image sans rang n'est pas une page. */
function chapterImages(page: ReaderPage): string[] {
  const ranked = new Map<number, string>();
  for (const tag of findTags(page.html, "img")) {
    const rank = tag.attributes["data-index"]?.trim() ?? "";
    if (!/^\d{1,5}$/.test(rank) || ranked.has(Number(rank))) continue;
    const address = imageAddress(tag, page.url);
    if (address) ranked.set(Number(rank), address);
  }
  const addresses = [...ranked.entries()].sort(([left], [right]) => left - right).map(([, address]) => address);
  // Une même image sous deux rangs (doublon d'un `<noscript>`) n'est comptée qu'une fois.
  return [...new Set(addresses)];
}

/** Le titre `<h1>` du chapitre, qui porte la série et le numéro. */
const titleHeading = (page: ReaderPage) => findElements(page.html, "h1").find((element) => element.attributes.id === "title-detail-manga");

/** Le nom de la série : le lien du titre, sinon le lien vers sa fiche, sinon le titre de la page, sinon son adresse. */
function seriesName(page: ReaderPage, parts: ChapterParts): string | undefined {
  const heading = titleHeading(page);
  const linked = heading ? findElements(heading.inner, "a")[0]?.text : undefined;
  if (linked) return cleanText(linked, 200);

  const fiche = new Set([`/${parts.slug}-${parts.seriesId}`, `/manga/${parts.slug}-${parts.seriesId}`].map((path) => path.toLowerCase()));
  for (const link of findElements(page.html, "a")) {
    if (!link.text || !link.attributes.href) continue;
    try {
      // Les deux côtés sont des chemins encodés par `URL` : une lettre accentuée s'écrit pareil dans le lien collé et dans la page.
      if (fiche.has(new URL(link.attributes.href.trim(), page.url).pathname.replace(/\/$/, "").toLowerCase())) return cleanText(link.text, 200);
    } catch {
      // Lien illisible : au suivant.
    }
  }
  // « <série> Chapter <numéro> - <nom du site> - … »
  const number = chapterNumberOf(parts.chapter) ?? parts.chapter;
  const titled = new RegExp(`^(.+?)\\s+Chapter\\s+${escapeRegExp(number)}\\b`, "i").exec(pageTitle(page.html) ?? "")?.[1];
  return cleanText(titled, 200) ?? humanizeSlug(parts.slug);
}

/** Le titre du chapitre, quand le site en écrit un après « Chapter <numéro> » dans le titre `<h1>`. */
function chapterTitle(page: ReaderPage, number: string): string | undefined {
  const heading = titleHeading(page);
  const span = heading ? findElements(heading.inner, "span")[0]?.text : undefined;
  return cleanText(new RegExp(`\\bChapter\\s+${escapeRegExp(number)}\\s*[-:–]\\s*(.+)$`, "i").exec(span ?? "")?.[1], 200);
}

/** L'adaptateur, pour un domaine donné. */
export function createScanReadAdapter(config: ScanReadConfig): SourceAdapter {
  const origin = `https://${config.host}`;

  async function resolve(url: URL, context: SourceContext): Promise<ResolvedChapter> {
    const parts = partsOf(url, origin);
    // L'adresse du chapitre, sans rien de ce qui a pu être collé avec (paramètres, ancre).
    const page = await fetchReaderPage(`${origin}${parts.path}`, context, NAME);
    const landed = CHAPTER_PATH.exec(page.url.pathname);
    if (!landed || landed[4] !== parts.chapterId) {
      throw new SourceError("not-found", `${NAME} renvoie ce lien vers une autre page que celle de ce chapitre : il a pu être retiré.`);
    }

    const images = chapterImages(page);
    if (images.length === 0) {
      const looksLikeChapter = page.html.includes('id="title-detail-manga"') || page.html.includes('class="reading-detail') || page.html.includes(`${config.imageHost}/manga/`);
      throw noImagesError(page, NAME, looksLikeChapter);
    }
    assertDeclaredHosts(images, context, NAME);

    const number = chapterNumberOf(parts.chapter) ?? parts.chapter;
    return {
      ...chapterOf(
        {
          series: seriesName(page, parts),
          chapterNumber: number,
          chapterTitle: chapterTitle(page, number),
          language: pageLanguage(page.html) ?? "en",
          seriesCoverUrl: declaredCover(metaImage(page.html, page.url), context),
        },
        toPages(images)
      ),
      readerUrl: page.url.toString(),
    };
  }

  return {
    id: "scan-read",
    name: NAME,
    homepage: `${origin}/`,
    hosts: [config.host, `www.${config.host}`],
    requestHosts: [config.imageHost],
    example: config.example ?? `${origin}/<série>-<numéro>/chapter-<numéro>-<identifiant>/`,
    notes:
      "Chapitres en anglais. Par les pages ordinaires du site, sans compte : une page par chapitre, puis ses images l’une après l’autre. Le serveur d’images refuse une image demandée sans en-tête Referer : l’import envoie l’adresse de la page du chapitre, comme un navigateur. Si le site demande une vérification du navigateur ou un compte, l’import s’arrête : rien n’est contourné.",
    sendsReferer: true,
    match: (url) => CHAPTER_PATH.test(url.pathname),
    describe: async (url, context): Promise<ChapterInfo> => (await resolve(url, context)).info,
    resolve,
  };
}

/** L'adaptateur configuré par l'environnement, ou rien. */
export function scanReadFromEnv(env: Record<string, string | undefined> = process.env): SourceAdapter | undefined {
  const config = readScanReadConfig(env);
  return config ? createScanReadAdapter(config) : undefined;
}
