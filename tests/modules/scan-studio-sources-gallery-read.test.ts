/**
 * Source « Gallery Read » : domaine lu dans l'environnement, une page par
 * œuvre, images `manga-tate-image` dans l'ordre du document, cases vers le
 * site de vente sautées.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { AbortedError, SourceError, type SourceAdapter, type SourceContext } from "@/modules/scan-studio/lib/server/sources/adapter";
import { createGalleryReadAdapter, readGalleryReadConfig } from "@/modules/scan-studio/lib/server/sources/gallery-read";
import { PoliteFetcher, hostMatches, type Clock, type TransportRequest, type TransportResponse } from "@/modules/scan-studio/lib/server/sources/fetcher";
import { detect, sourceAdapters } from "@/modules/scan-studio/lib/server/sources/registry";

// Un domaine fictif : le vrai ne vient que de l'environnement.
const HOST = "gallery-read.example.org";
const ORIGIN = `https://${HOST}`;
const PATH = "/galerie1366/";
const LINK = new URL(`${ORIGIN}${PATH}`);
const UPLOADS = `${ORIGIN}/wp-content/uploads/2026/10`;

const adapter = createGalleryReadAdapter({ host: HOST });
const ENV = { GALLERY_READ_HOST: HOST };

// ─── Une page de la forme de celles du site, écrite à la main ────

const imagePage = (rank: number, file: string) =>
  `<div class="manga-tate-page image-page skeleton-loading" data-page="${rank}" data-type="image"><div class="image-container" data-purchase-url="https://boutique.example.net/?id=1&#038;af=x"><img decoding="async" src="${UPLOADS}/${file}" width="1120" height="840" alt="漫画ページ${rank}" class="manga-tate-image image-only-protection" draggable="false" loading="lazy"></div></div>`;
const blankPage = (rank: number) =>
  `<div class="manga-tate-page blank-page" data-page="${rank}" data-type="blank"><div class="blank-page-content" data-purchase-url="https://boutique.example.net/?id=1"><span class="button-text">続きのシーンはこちら</span></div></div>`;

function workPage(pages: string[], options: { heading?: string } = {}) {
  return `<!DOCTYPE html><html dir="ltr" lang="ja" prefix="og: https://ogp.me/ns#"><head>
    <title>No.1366『港の灯り』 | 現代ギャラリー</title>
    <meta property="og:image" content="${UPLOADS}/No.1366『港の灯り』-1-1024x768.webp" />
  </head><body>
    <h1 class="entry-title">
${options.heading ?? "No.1366『港の灯り』"}</h1>
    <div class="entry-body"><div class="manga-tate-gallery" id="manga-tate-viewer"><div class="content-wrapper"><div>
      【媒体】<p><a href="${ORIGIN}/tag/manga/">漫画</a>（82ページ）</p>
      【術師】<p><a href="${ORIGIN}/tag/author/">こなまく</a></p>
    </div></div>
    <div class="manga-tate-container"><div class="manga-tate-pages-container">${pages.join("")}</div></div></div></div>
    <h1 class="mainSection-title relatedPosts_title">関連する展示作品</h1>
    <img width="400" height="300" src="${UPLOADS}/autre-1-400x300.webp" class="attachment-thumbnail size-thumbnail wp-post-image" alt="">
  </body></html>`;
}

const PAGES = [imagePage(1, "No.1366『港の灯り』-1.webp"), imagePage(2, "No.1366『港の灯り』-2-scaled.webp"), blankPage(3), imagePage(4, "No.1366『港の灯り』-3.webp")];

const html = (body: string, status = 200): TransportResponse => ({ status, headers: { "content-type": "text/html; charset=UTF-8" }, body: Buffer.from(body) });

/** L'adaptateur, branché sur un faux site. Un appel vers un domaine non déclaré fait échouer le test. */
function setup(source: SourceAdapter, respond: (request: TransportRequest) => TransportResponse) {
  let time = 1_800_000_000_000;
  const clock: Clock = {
    now: () => time,
    sleep: async (milliseconds, signal) => {
      if (signal?.aborted) throw new AbortedError();
      time += milliseconds;
    },
  };
  const declared = [...source.hosts, ...(source.requestHosts ?? [])];
  const calls: string[] = [];
  const fetcher = new PoliteFetcher({
    hosts: declared,
    allowReferer: source.sendsReferer,
    clock,
    transport: async (request) => {
      if (!declared.some((host) => hostMatches(host, request.url.hostname))) throw new Error(`Domaine non déclaré appelé : ${request.url}`);
      calls.push(request.url.toString());
      time += 40;
      return respond(request);
    },
  });
  const context: SourceContext = { fetcher, signal: new AbortController().signal, log: () => undefined };
  return { context, calls };
}

async function failure(promise: Promise<unknown>): Promise<SourceError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SourceError) return error;
    throw error;
  }
  throw new Error("L'appel aurait dû échouer.");
}

const adapters = sourceAdapters(ENV);
const kindOf = (link: string) => {
  try {
    return detect(link, adapters).adapter.id;
  } catch (error) {
    return error instanceof SourceError ? error.kind : "invalide";
  }
};

beforeEach(() => {
  vi.stubGlobal("fetch", () => Promise.reject(new Error("fetch réel appelé pendant un test")));
});

describe("Gallery Read : configuration par l'environnement", () => {
  it("sans GALLERY_READ_HOST, l'adaptateur n'existe pas", () => {
    expect(readGalleryReadConfig({})).toBeUndefined();
    expect(sourceAdapters({}).map((source) => source.id)).not.toContain("gallery-read");
  });

  it("lit le domaine nu, et refuse ce qui n'en est pas un", () => {
    expect(readGalleryReadConfig({ GALLERY_READ_HOST: `https://www.${HOST}/` })).toEqual({ host: HOST, example: undefined });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(readGalleryReadConfig({ GALLERY_READ_HOST: "localhost" })).toBeUndefined();
    expect(readGalleryReadConfig({ ...ENV, GALLERY_READ_EXAMPLE: `${ORIGIN}/tag/manga/` })?.example).toBeUndefined();
    expect(readGalleryReadConfig({ ...ENV, GALLERY_READ_EXAMPLE: `${ORIGIN}${PATH}` })?.example).toBe(`${ORIGIN}${PATH}`);
    expect(warn).toHaveBeenCalled();
  });
});

describe("Gallery Read : reconnaissance des liens", () => {
  it("reconnaît une œuvre de chaque rubrique, avec ou sans barre finale", () => {
    expect(kindOf(`${ORIGIN}${PATH}`)).toBe("gallery-read");
    expect(kindOf(`${ORIGIN}/livre920`)).toBe("gallery-read");
    expect(kindOf(`https://www.${HOST}/special_001/`)).toBe("gallery-read");
  });

  it("l'accueil, une rubrique, une étiquette ou une archive ne sont pas des œuvres", () => {
    expect(kindOf(`${ORIGIN}/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/category/galerie/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/tag/manga/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/2026/12/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/about-this-gallery/`)).toBe("not-a-chapter");
  });
});

describe("Gallery Read : ce qu'un lien désigne", () => {
  it("lit le titre, l'auteur, la langue, la couverture et les pages montrées, en une seule requête", async () => {
    const { context, calls } = setup(adapter, () => html(workPage(PAGES)));
    const chapter = await adapter.resolve(new URL(`https://www.${HOST}/galerie1366?ref=x#top`), context);
    expect(chapter.info).toEqual({
      series: "港の灯り",
      language: "ja",
      credit: "こなまく",
      seriesCoverUrl: encodeURI(`${UPLOADS}/No.1366『港の灯り』-1-1024x768.webp`),
      pageCount: 3,
    });
    // La case vers le site de vente et la vignette d'une autre œuvre ne sont pas des pages.
    expect(chapter.pages.map((page) => decodeURI(page.url.split("/").pop()!))).toEqual(["No.1366『港の灯り』-1.webp", "No.1366『港の灯り』-2-scaled.webp", "No.1366『港の灯り』-3.webp"]);
    expect(calls).toEqual([`${ORIGIN}${PATH}`]);
  });

  it("sans 『』 dans le titre, retire seulement le « No.<n> »", async () => {
    const { context } = setup(adapter, () => html(workPage(PAGES, { heading: "No.920 港の灯り" })));
    expect((await adapter.resolve(LINK, context)).info.series).toBe("港の灯り");
  });

  it("une rubrique sans lecteur (tableau, vidéo) n'est pas importable, et le dit", async () => {
    const { context } = setup(adapter, () => html(`<!DOCTYPE html><html lang="ja"><body><h1 class="entry-title">No.1784『風景』</h1><p>Un tableau.</p></body></html>`));
    expect((await failure(adapter.resolve(new URL(`${ORIGIN}/tableau1784/`), context))).kind).toBe("unavailable");
  });

  it("un lecteur sans images dit que la page a changé de forme", async () => {
    const { context } = setup(adapter, () => html(workPage([blankPage(1)])));
    expect((await failure(adapter.resolve(LINK, context))).kind).toBe("adapter-outdated");
  });

  it("une œuvre retirée donne « introuvable »", async () => {
    const { context } = setup(adapter, () => html("<html><body>Not found</body></html>", 404));
    expect((await failure(adapter.resolve(LINK, context))).kind).toBe("not-found");
  });
});
