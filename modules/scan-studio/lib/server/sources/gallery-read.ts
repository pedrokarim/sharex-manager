/**
 * Adaptateur « Gallery Read », par les pages ordinaires du site. Œuvres en
 * japonais.
 *
 * Comme pour Scan Read, le domaine du site n'est pas écrit dans le dépôt : il
 * vient de `GALLERY_READ_HOST` (le domaine nu). Sans elle, l'adaptateur
 * n'existe pas. `GALLERY_READ_EXAMPLE` donne un vrai lien d'œuvre pour le
 * champ de saisie et le bouton d'essai.
 *
 * Ce que le site sert à un visiteur anonyme (vérifié le 13/12/2026 depuis le
 * serveur de production : ni défi, ni compte, ni confirmation d'âge ; son
 * `robots.txt` n'interdit que `/wp-admin/`) :
 *
 * - une œuvre a l'adresse `/<rubrique><numéro>/` (`/galerie1366/`,
 *   `/livre920/`), et UNE page HTML (WordPress) la porte entière ;
 * - ses pages sont des `<img class="manga-tate-image">`, dans l'ordre de
 *   lecture, chacune dans un `<div class="manga-tate-page" data-page="<n>">` ;
 *   les cases `data-type="blank"` ne portent qu'un lien vers le site de vente ;
 * - le site ne montre qu'un extrait de chaque œuvre (30 pages sur 82 pour
 *   `/galerie1366/`), le reste est vendu ailleurs : seul l'extrait est importé ;
 * - le titre `<h1 class="entry-title">` s'écrit « No.1366『<titre>』 », la
 *   ligne « 【術師】 » nomme l'auteur ; `og:image` est la couverture ;
 * - les images sont sur le même domaine, servies sans `Referer`.
 *
 * Les rubriques sans lecteur (tableaux, vidéos) n'ont pas d'images de pages :
 * l'import le dit et s'arrête.
 */

import type { ChapterInfo, ResolvedChapter, SourceAdapter, SourceContext } from "./adapter";
import { SourceError } from "./adapter";
import { cleanText, findElements, findTags, hasClass, imageAddress, metaImage, pageLanguage, pageTitle, splitTitle, textOf } from "./html";
import { exampleLink, hostOf } from "./private-host";
import { assertDeclaredHosts, chapterOf, declaredCover, fetchReaderPage, noImagesError, toPages, type ReaderPage } from "./reader";

const NAME = "Gallery Read";

/** `/<rubrique><numéro>/`, la rubrique en lettres, parfois suivie d'un « _ » : `/galerie1366/`, `/special_001/`. */
const WORK_PATH = /^\/([a-z]{2,20}_?)(\d{1,7})\/?$/i;

// ─── Configuration ───────────────────────────────────────────────

export interface GalleryReadConfig {
  /** Le domaine nu du site : « exemple.org ». */
  host: string;
  /** Un vrai lien d'œuvre, s'il est donné et bien formé. */
  example?: string;
}

/** La configuration lue dans l'environnement, ou rien si `GALLERY_READ_HOST` manque ou n'est pas un domaine. */
export function readGalleryReadConfig(env: Record<string, string | undefined> = process.env): GalleryReadConfig | undefined {
  const raw = env.GALLERY_READ_HOST?.trim();
  if (!raw) return undefined;
  const host = hostOf(raw);
  if (!host) {
    console.warn("[scan-studio] GALLERY_READ_HOST n’est pas un nom de domaine (« exemple.org » attendu) : la source Gallery Read est désactivée.");
    return undefined;
  }
  const example = exampleLink(env.GALLERY_READ_EXAMPLE, host, (url) => WORK_PATH.test(url.pathname), "GALLERY_READ_EXAMPLE", "GALLERY_READ_HOST");
  return { host, example };
}

// ─── Lecture d'une œuvre ─────────────────────────────────────────

/** Les images des pages, dans l'ordre du document ; une même image n'est comptée qu'une fois. */
function workImages(page: ReaderPage): string[] {
  const seen = new Set<string>();
  for (const tag of findTags(page.html, "img")) {
    if (!hasClass(tag, "manga-tate-image")) continue;
    const address = imageAddress(tag, page.url);
    if (address) seen.add(address);
  }
  return [...seen];
}

/** Le titre de l'œuvre : ce qui est entre 『』 dans le titre `<h1>`, sinon ce titre sans son « No.<n> », sinon celui de la page. */
function workTitle(page: ReaderPage): string | undefined {
  const heading = findElements(page.html, "h1").find((element) => hasClass(element, "entry-title"));
  const text = textOf(heading?.inner ?? "", 300) ?? splitTitle(pageTitle(page.html))[0];
  if (!text) return undefined;
  const quoted = /『([^』]{1,200})』/.exec(text)?.[1];
  return cleanText(quoted ?? text.replace(/^No\.\s*\d+\s*/i, ""), 200);
}

/** L'auteur, sur la ligne « 【術師】 » de la fiche. */
function workAuthor(page: ReaderPage): string | undefined {
  const line = /【術師】\s*<p\b[^>]*>([\s\S]{0,600}?)<\/p>/i.exec(page.html)?.[1];
  return line ? textOf(line, 200) : undefined;
}

/** L'adaptateur, pour un domaine donné. */
export function createGalleryReadAdapter(config: GalleryReadConfig): SourceAdapter {
  const origin = `https://${config.host}`;

  function pathOf(url: URL): { path: string; id: string } {
    const match = WORK_PATH.exec(url.pathname);
    if (!match) throw new SourceError("not-a-chapter", `Un lien d’œuvre ${NAME} a la forme ${origin}/<rubrique><numéro>/.`);
    return { path: `/${match[1]}${match[2]}/`, id: `${match[1]}${match[2]}`.toLowerCase() };
  }

  async function resolve(url: URL, context: SourceContext): Promise<ResolvedChapter> {
    const { path, id } = pathOf(url);
    // L'adresse de l'œuvre, sans rien de ce qui a pu être collé avec (paramètres, ancre).
    const page = await fetchReaderPage(`${origin}${path}`, context, NAME);
    const landed = WORK_PATH.exec(page.url.pathname);
    if (!landed || `${landed[1]}${landed[2]}`.toLowerCase() !== id) {
      throw new SourceError("not-found", `${NAME} renvoie ce lien vers une autre page que celle de cette œuvre : elle a pu être retirée.`);
    }

    const images = workImages(page);
    if (images.length === 0) {
      const looksLikeWork = page.html.includes("manga-tate-viewer") || page.html.includes("manga-tate-page");
      throw noImagesError(page, NAME, looksLikeWork);
    }
    assertDeclaredHosts(images, context, NAME);

    return chapterOf(
      {
        series: workTitle(page),
        language: pageLanguage(page.html) ?? "ja",
        credit: workAuthor(page),
        seriesCoverUrl: declaredCover(metaImage(page.html, page.url), context),
      },
      toPages(images)
    );
  }

  return {
    id: "gallery-read",
    name: NAME,
    homepage: `${origin}/`,
    hosts: [config.host, `www.${config.host}`],
    example: config.example ?? `${origin}/<rubrique><numéro>/`,
    notes:
      "Œuvres en japonais. Par les pages ordinaires du site, sans compte : une page par œuvre, puis ses images l’une après l’autre. Le site ne montre qu’un extrait de chaque œuvre, le reste étant vendu ailleurs : seules les pages qu’il affiche sont importées. Si le site demande une vérification du navigateur ou un compte, l’import s’arrête : rien n’est contourné.",
    match: (url) => WORK_PATH.test(url.pathname),
    describe: async (url, context): Promise<ChapterInfo> => (await resolve(url, context)).info,
    resolve,
  };
}

/** L'adaptateur configuré par l'environnement, ou rien. */
export function galleryReadFromEnv(env: Record<string, string | undefined> = process.env): SourceAdapter | undefined {
  const config = readGalleryReadConfig(env);
  return config ? createGalleryReadAdapter(config) : undefined;
}
