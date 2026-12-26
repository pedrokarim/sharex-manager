import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createConnection } from "node:net";
import { launchBrowser, relay, listen } from "./feed-browser";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { childEnv } from "@/lib/child-env";
import { serveMediaFile, mediaTypeOf } from "@/lib/modules/media-response";
import type { ClipProject } from "../engine/types";

const bridge = process.env.CLIP_BRIDGE_DIR;
const bundle = path.join(process.cwd(), ".clip-renderer");
const browser = () =>
  [
    process.env.CLIP_BROWSER_PATH,
    path.join(process.env.PROGRAMFILES ?? "C:/Program Files", "BraveSoftware/Brave-Browser/Application/brave.exe"),
    path.join(process.env.PROGRAMFILES ?? "C:/Program Files", "Google/Chrome/Application/chrome.exe"),
    "/usr/bin/brave-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  ].find((item): item is string => !!item && path.isAbsolute(item) && fs.existsSync(item));

export function rendererAvailable() {
  return (
    (bridge ? fs.existsSync(path.join(bridge, "worker.sock")) : !!browser()) &&
    ["js", "css"].every((ext) => fs.existsSync(path.join(bundle, "feed-renderer." + ext)))
  );
}

// Les URL d’un projet ne doivent jamais donner accès au réseau ni aux fichiers de configuration.
export function localMedia(url: string) {
  const match =
    /^\/api\/modules\/(clip-studio|ai-image-gen|brand-kit)\/data\/(assets|resources\/(?:music|sfx)|images|kits\/kit-[a-z0-9]+\/(?:assets|exports))\/([\w.-]+)$/.exec(
      url,
    );
  if (!match || !/^(?:image|video|audio)\//.test(mediaTypeOf(match[3])))
    throw new Error("Média extérieur au projet local. Utilisez l’export manuel.");
  const [, moduleName, folder, file] = match;
  const base = path.join(process.cwd(), "modules", moduleName, "data", folder);
  const target = path.join(base, file);
  if (!fs.existsSync(target) || fs.realpathSync(target) !== target) throw new Error("Média absent ou inaccessible.");
  return target;
}

interface Options {
  output: string;
  signal: AbortSignal;
  progress: (percent: number) => void;
  readFont?: (kit: string, id: string) => Promise<string>;
}

export async function renderFeedProject(input: ClipProject, { output, signal, progress, readFont }: Options): Promise<number> {
  const executable = browser();
  if (!rendererAvailable()) throw new Error("Rendu autonome indisponible. Vérifiez le navigateur et la compilation du moteur.");
  signal.throwIfAborted();
  const project = structuredClone(input);
  const files = new Map<string, string>();
  for (const track of project.tracks)
    for (const item of track.items) {
      if (item.type !== "image" && item.type !== "audio" && item.type !== "video") continue;
      if (files.has(item.source.url)) continue;
      const key = "media/" + files.size;
      files.set(key, localMedia(item.source.url));
      item.source.url = key;
    }
  const prefix = "/" + randomUUID() + "/";
  let finish!: (ms: number) => void, fail!: (reason: Error) => void;
  const result = new Promise<number>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  let uploading = false;
  const intermediate = path.join(os.tmpdir(), "clip-" + randomUUID() + ".webm");
  const reject = () => new Response(null, { status: 403 });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize: 500 * 1024 * 1024,
    idleTimeout: 120,
    async fetch(req): Promise<Response> {
      const url = new URL(req.url);
      if (url.hostname !== "127.0.0.1") return reject();
      if (
        url.pathname === "/api/modules/call-function" &&
        req.method === "POST" &&
        readFont &&
        req.headers.get("referer") === url.origin + prefix
      ) {
        const { moduleName, functionName, args } = (await req.json()) as { moduleName: string; functionName: string; args: string[] };
        if (
          moduleName !== "brand-kit" ||
          functionName !== "readFontFile" ||
          !project.brandKitId ||
          args[0] !== project.brandKitId ||
          !project.tracks.some((t) => t.items.some((i) => i.type === "text" && i.style.font === "bk-" + args.join("-")))
        )
          return reject();
        return Response.json({ data: await readFont(args[0], args[1]) });
      }
      if (!url.pathname.startsWith(prefix)) return reject();
      const key = url.pathname.slice(prefix.length);
      if (req.method === "GET") {
        if (!key)
          return new Response(
            '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="feed-renderer.css"><script type="module" src="feed-renderer.js"></script>',
            {
              headers: {
                "Content-Type": "text/html",
                "Content-Security-Policy":
                  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'",
              },
            },
          );
        if (key === "feed-renderer.js" || key === "feed-renderer.css") return new Response(Bun.file(path.join(bundle, key)));
        if (key === "project") return Response.json(project);
        const file = files.get(key);
        if (file) return serveMediaFile(req, file);
      }
      if (req.method === "POST" && req.headers.get("origin") === url.origin) {
        if (key === "error") fail(new Error((await req.text()).slice(0, 320)));
        else if (/^progress\/\d+$/.test(key)) progress(Number(key.slice(9)));
        else if (/^(?:webm|video)\/[\d.]+$/.test(key) && req.body && !uploading) {
          uploading = true;
          const convert = key.startsWith("webm/");
          const ms = Number(key.split("/")[1]);
          if (!(ms > 0 && Number.isFinite(ms))) return reject();
          try {
            await pipeline(
              Readable.fromWeb(req.body as unknown as import("node:stream/web").ReadableStream),
              fs.createWriteStream(convert ? intermediate : output, { flags: "wx" }),
            );
            if (convert)
              await promisify(execFile)(
                "ffmpeg",
                [
                  "-nostdin",
                  "-loglevel",
                  "error",
                  "-n",
                  "-threads",
                  "1",
                  "-f",
                  "webm",
                  "-i",
                  intermediate,
                  "-c:v",
                  "libx264",
                  "-preset",
                  "veryfast",
                  "-threads",
                  "2",
                  "-pix_fmt",
                  "yuv420p",
                  "-c:a",
                  "aac",
                  "-movflags",
                  "+faststart",
                  output,
                ],
                { signal, timeout: 600000, windowsHide: true, env: childEnv() },
              );
            finish(ms);
          } catch {
            fail(new Error("Écriture du MP4 impossible."));
          }
        } else return reject();
        return new Response(null, { status: 204 });
      }
      return reject();
    },
  });
  const abort = () => fail(new Error("Rendu interrompu."));
  const timeout = setTimeout(() => fail(new Error("Le rendu a dépassé 20 minutes.")), 1200000);
  signal.addEventListener("abort", abort, { once: true });
  try {
    const port = server.port!;
    if (!bridge)
      return await launchBrowser(
        executable!,
        "http://127.0.0.1:" + port + prefix + (process.env.CLIP_RENDER_WEBM === "1" ? "?webm" : ""),
        result,
      );
    const token = prefix.slice(1, -1);
    const proxy = relay(port);
    await listen(proxy, path.join(bridge, token + ".sock"));
    const control = createConnection(path.join(bridge, "worker.sock"));
    control.on("error", fail);
    control.once("close", () => fail(new Error("Le moteur de rendu s’est arrêté. Vérifiez le navigateur.")));
    control.write(token);
    try {
      return await result;
    } finally {
      control.destroy();
      proxy.close();
    }
  } finally {
    signal.removeEventListener("abort", abort);
    clearTimeout(timeout);
    void server.stop(true);
    await fs.promises.rm(intermediate, { force: true }).catch(() => console.warn("[clip-studio] Fichier intermédiaire occupé."));
  }
}
