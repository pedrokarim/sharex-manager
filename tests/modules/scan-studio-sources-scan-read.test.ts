import { beforeEach, describe, expect, it, vi } from "vitest";
import { AbortedError, SourceError, type SourceAdapter, type SourceContext } from "@/modules/scan-studio/lib/server/sources/adapter";
import { PoliteFetcher, USER_AGENT, hostMatches, type Clock, type TransportRequest, type TransportResponse } from "@/modules/scan-studio/lib/server/sources/fetcher";
import { detect, sourceAdapters } from "@/modules/scan-studio/lib/server/sources/registry";
import { createScanReadAdapter, readScanReadConfig } from "@/modules/scan-studio/lib/server/sources/scan-read";

// Un domaine fictif : le vrai ne vient que de l'environnement.
const HOST = "scan-read.example.org";
const ORIGIN = `https://${HOST}`;
const PATH = "/baie-tranquille-46070/chapter-12-5-131551/";
const LINK = new URL(`${ORIGIN}${PATH}`);
const IMAGES = `https://im.${HOST}/manga/2025/01/46070/131551`;

const adapter = createScanReadAdapter({ host: HOST, imageHost: `im.${HOST}`, example: `${ORIGIN}${PATH}` });
const ENV = { SCAN_READ_HOST: HOST };

// ─── Pages de la forme de celles du site, écrites à la main ──────

const image = (rank: number) => `<img alt="La Baie Tranquille Chapter 12.5 - page ${rank}" data-index="${rank}" src="${IMAGES}/${rank}.webp.webp">`;

function chapterPage(images: string[], options: { title?: string; heading?: string; cover?: string } = {}) {
  return `<!DOCTYPE html><html lang="en-US" prefix="og: https://ogp.me/ns#"><head>
    <title>${options.title ?? "La Baie Tranquille Chapter 12.5 - Site de lecture - Read Free Manga Online"}</title>
    <base href="${ORIGIN}/"/>
    <meta property="og:image" content="${options.cover ?? `${ORIGIN}/upload/pages/2025/01/cover.jpg`}" />
  </head><body>
    <img src="upload/logos/2023/12/logo.png" alt="Logo" height="24">
    <ol class="breadcrumb">
      <li class="breadcrumb-item"><a href="/manga/baie-tranquille-46070/">La Baie Tranquille</a></li>
      <li class="breadcrumb-item">Chapter 12.5</li>
    </ol>
    ${options.heading ?? `<h1 class="txt-primary" id="title-detail-manga" data-manga="46070" data-chapter="131551"><a href="/baie-tranquille-46070/">La Baie Tranquille</a> <span>- Chapter 12.5</span></h1>`}
    <div class="reading-detail box_doc">${images.map((tag, index) => `<div id="page_${index + 1}" class="page-chapter">${tag}</div>`).join("")}</div>
  </body></html>`;
}

const PAGES = [image(1), image(2), image(3)];

const html = (body: string, status = 200, headers: Record<string, string> = {}): TransportResponse => ({
  status,
  headers: { "content-type": "text/html; charset=UTF-8", ...headers },
  body: Buffer.from(body),
});

/** L'adaptateur, branché sur un faux site. Un appel vers un domaine non déclaré fait échouer le test. */
function setup(source: SourceAdapter, respond: (request: TransportRequest, index: number) => TransportResponse) {
  let time = 1_800_000_000_000;
  const clock: Clock = {
    now: () => time,
    sleep: async (milliseconds, signal) => {
      if (signal?.aborted) throw new AbortedError();
      time += milliseconds;
    },
  };
  const declared = [...source.hosts, ...(source.requestHosts ?? [])];
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = new PoliteFetcher({
    hosts: declared,
    allowReferer: source.sendsReferer,
    clock,
    transport: async (request) => {
      if (!declared.some((host) => hostMatches(host, request.url.hostname))) throw new Error(`Domaine non déclaré appelé : ${request.url}`);
      calls.push({ url: request.url.toString(), headers: request.headers });
      time += 40;
      return respond(request, calls.length - 1);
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

describe("Scan Read : configuration par l'environnement", () => {
  it("sans SCAN_READ_HOST, l'adaptateur n'existe pas", () => {
    expect(readScanReadConfig({})).toBeUndefined();
    expect(readScanReadConfig({ SCAN_READ_HOST: "  " })).toBeUndefined();
    expect(sourceAdapters({}).map((source) => source.id)).not.toContain("scan-read");
  });

  it("lit le domaine nu, même écrit avec https://, www. ou une barre finale ; le serveur d'images en découle", () => {
    for (const raw of [HOST, `https://www.${HOST}/`, ` ${HOST.toUpperCase()} `]) {
      expect(readScanReadConfig({ SCAN_READ_HOST: raw }), raw).toEqual({ host: HOST, imageHost: `im.${HOST}`, example: undefined });
    }
    expect(readScanReadConfig({ SCAN_READ_HOST: HOST, SCAN_READ_IMAGE_HOST: "img.example.net" })?.imageHost).toBe("img.example.net");
  });

  it("une valeur qui n'est pas un domaine désactive l'adaptateur, avec un message", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const raw of ["localhost", "exemple", "https://exemple.org/chemin", "exemple.org:8080", "a b.org"]) {
      expect(readScanReadConfig({ SCAN_READ_HOST: raw }), raw).toBeUndefined();
    }
    expect(readScanReadConfig({ SCAN_READ_HOST: HOST, SCAN_READ_IMAGE_HOST: "pas un domaine" })).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("garde un lien d'exemple seulement s'il désigne un chapitre de ce site", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(readScanReadConfig({ ...ENV, SCAN_READ_EXAMPLE: `${ORIGIN}${PATH}` })?.example).toBe(`${ORIGIN}${PATH}`);
    expect(readScanReadConfig({ ...ENV, SCAN_READ_EXAMPLE: `https://ailleurs.example.net${PATH}` })?.example).toBeUndefined();
    expect(readScanReadConfig({ ...ENV, SCAN_READ_EXAMPLE: `${ORIGIN}/baie-tranquille-46070/` })?.example).toBeUndefined();
  });

  it("configuré, il vient en dernier dans le registre, sous le nom Scan Read", () => {
    expect(adapters.map((source) => source.id).at(-1)).toBe("scan-read");
    expect(adapters.at(-1)).toMatchObject({ name: "Scan Read", homepage: `${ORIGIN}/`, hosts: [HOST, `www.${HOST}`], requestHosts: [`im.${HOST}`], sendsReferer: true });
  });
});

describe("Scan Read : reconnaissance des liens", () => {
  it("reconnaît un lien de chapitre, avec ou sans barre finale, www ou paramètres de suivi", () => {
    expect(kindOf(`${ORIGIN}${PATH}`)).toBe("scan-read");
    expect(kindOf(`${ORIGIN}/baie-tranquille-46070/chapter-1-131551`)).toBe("scan-read");
    expect(kindOf(`https://www.${HOST}${PATH}`)).toBe("scan-read");
    expect(detect(`${ORIGIN}${PATH}?utm_source=discord&fbclid=abc`, adapters).url.toString()).toBe(`${ORIGIN}${PATH}`);
  });

  it("reconnaît un nom de série avec des lettres accentuées", () => {
    expect(kindOf(`${ORIGIN}/la-baie-tranquille-ūmi-61576/chapter-1-170001/`)).toBe("scan-read");
  });

  it("une fiche de série, une page sans chapitre, l'accueil ou une image ne sont pas des chapitres", () => {
    expect(kindOf(`${ORIGIN}/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/baie-tranquille-46070/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/manga/baie-tranquille-46070/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/baie-tranquille-46070/-/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}/genres/manga/`)).toBe("not-a-chapter");
    expect(kindOf(`${ORIGIN}${PATH}extra/`)).toBe("not-a-chapter");
  });

  it("le serveur d'images ou un domaine qui ressemble n'est pas le site", () => {
    expect(kindOf(`${IMAGES}/1.webp.webp`)).toBe("unsupported");
    expect(kindOf(`https://${HOST}.example.net${PATH}`)).toBe("unsupported");
  });
});

describe("Scan Read : ce qu'un lien désigne", () => {
  it("lit la série, le numéro, la langue, la couverture et les pages en une seule requête", async () => {
    const { context, calls } = setup(adapter, () => html(chapterPage(PAGES)));
    const chapter = await adapter.resolve(LINK, context);
    expect(chapter.info).toEqual({
      series: "La Baie Tranquille",
      chapterNumber: "12.5",
      language: "en",
      seriesCoverUrl: `${ORIGIN}/upload/pages/2025/01/cover.jpg`,
      pageCount: 3,
    });
    expect(chapter.pages).toEqual([
      { index: 0, url: `${IMAGES}/1.webp.webp` },
      { index: 1, url: `${IMAGES}/2.webp.webp` },
      { index: 2, url: `${IMAGES}/3.webp.webp` },
    ]);
    // La page qui affiche les images : c'est elle que l'import citera en `Referer`.
    expect(chapter.readerUrl).toBe(`${ORIGIN}${PATH}`);
    expect(calls.map((call) => call.url)).toEqual([`${ORIGIN}${PATH}`]);
    // La page elle-même se lit sans `Referer`, avec l'agent de l'application et rien d'un compte.
    expect(calls[0].headers["user-agent"]).toBe(USER_AGENT);
    expect(Object.keys(calls[0].headers).sort()).toEqual(["accept", "user-agent"]);
  });

  it("l'aperçu rend les mêmes informations, sans rien télécharger d'autre", async () => {
    const { context, calls } = setup(adapter, () => html(chapterPage(PAGES)));
    expect((await adapter.describe!(LINK, context)).pageCount).toBe(3);
    expect(calls).toHaveLength(1);
  });

  it("demande l'adresse du chapitre, sans ce qui a été collé avec", async () => {
    const { context, calls } = setup(adapter, () => html(chapterPage(PAGES)));
    await adapter.resolve(new URL(`https://www.${HOST}/baie-tranquille-46070/chapter-12-5-131551?page=3#commentaires`), context);
    expect(calls[0].url).toBe(`${ORIGIN}${PATH}`);
  });

  it("range les pages d'après `data-index`, ignore les images sans rang, ne compte pas deux fois une page", async () => {
    const images = [image(3), image(1), `<img src="${IMAGES}/pub.webp">`, image(10), image(2), image(2)];
    const { context } = setup(adapter, () => html(chapterPage(images)));
    const chapter = await adapter.resolve(LINK, context);
    expect(chapter.pages.map((page) => page.url.split("/").pop())).toEqual(["1.webp.webp", "2.webp.webp", "3.webp.webp", "10.webp.webp"]);
  });

  it("lit le titre du chapitre quand le site en écrit un", async () => {
    const heading = `<h1 id="title-detail-manga"><a href="/baie-tranquille-46070/">La Baie Tranquille</a> <span>- Chapter 12.5: Le phare &amp; la brume</span></h1>`;
    const { context } = setup(adapter, () => html(chapterPage(PAGES, { heading })));
    expect((await adapter.resolve(LINK, context)).info.chapterTitle).toBe("Le phare & la brume");
  });

  it("sans titre `<h1>`, prend la série dans le fil d'Ariane, puis dans le titre, puis dans l'adresse", async () => {
    const crumb = setup(adapter, () => html(chapterPage(PAGES, { heading: "" })));
    expect((await adapter.resolve(LINK, crumb.context)).info.series).toBe("La Baie Tranquille");

    const noCrumb = (page: string) => page.replace(/<ol class="breadcrumb">[\s\S]*?<\/ol>/, "");
    const titled = setup(adapter, () => html(noCrumb(chapterPage(PAGES, { heading: "" }))));
    expect((await adapter.resolve(LINK, titled.context)).info.series).toBe("La Baie Tranquille");

    const bare = setup(adapter, () => html(noCrumb(chapterPage(PAGES, { heading: "", title: "Lecture" }))));
    expect((await adapter.resolve(LINK, bare.context)).info.series).toBe("Baie Tranquille");
  });

  it("une couverture hors des domaines déclarés n'est pas donnée", async () => {
    const { context } = setup(adapter, () => html(chapterPage(PAGES, { cover: "https://cdn.ailleurs.example.net/cover.jpg" })));
    expect((await adapter.resolve(LINK, context)).info.seriesCoverUrl).toBeUndefined();
  });
});

describe("Scan Read : ce qui empêche de lire", () => {
  it("vérification du navigateur : `unavailable`, sans nouvelle tentative", async () => {
    const challenge = "<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={};</script></body></html>";
    const { context, calls } = setup(adapter, () => html(challenge, 403, { "cf-mitigated": "challenge" }));
    const error = await failure(adapter.resolve(LINK, context));
    expect(error.kind).toBe("unavailable");
    expect(error.message).toContain("ne la contourne pas");
    expect(calls).toHaveLength(1);
  });

  it("chapitre inconnu (404) : `not-found`", async () => {
    const { context } = setup(adapter, () => html("<html><head><title>404</title></head><body>Not found</body></html>", 404));
    expect((await failure(adapter.resolve(LINK, context))).kind).toBe("not-found");
  });

  it("renvoyé vers un autre chapitre ou vers la fiche : `not-found`", async () => {
    for (const location of ["/baie-tranquille-46070/", "/baie-tranquille-46070/chapter-1-999999/"]) {
      const { context } = setup(adapter, (request) => (request.url.pathname === PATH ? { status: 301, headers: { location }, body: Buffer.alloc(0) } : html(chapterPage(PAGES))));
      expect((await failure(adapter.resolve(LINK, context))).kind, location).toBe("not-found");
    }
  });

  it("page du chapitre sans images : l'adaptateur est à revoir", async () => {
    const { context } = setup(adapter, () => html(chapterPage([])));
    expect((await failure(adapter.resolve(LINK, context))).kind).toBe("adapter-outdated");
  });

  it("images sur un serveur non déclaré : signalé, pas appelé", async () => {
    const elsewhere = `<img data-index="1" src="https://cdn.ailleurs.example.net/1.webp">`;
    const { context } = setup(adapter, () => html(chapterPage([elsewhere])));
    const error = await failure(adapter.resolve(LINK, context));
    expect(error.kind).toBe("adapter-outdated");
    expect(error.message).toContain("cdn.ailleurs.example.net");
  });
});
