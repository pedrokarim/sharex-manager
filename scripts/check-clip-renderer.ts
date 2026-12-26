/** Essai autonome du moteur avec une image du module et une seconde de silence. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createProject, createTextItem, createAudioItem, createImageItem } from "../modules/clip-studio/engine/edit";
import { renderFeedProject } from "../modules/clip-studio/lib/feed-render";

import { feedService } from "../modules/clip-studio/lib/feed-service";
import type { AssistantJob } from "../modules/clip-studio/lib/assistant";
import type { Idea } from "../modules/clip-studio/lib/idea-types";

const project = createProject("Essai du rendu", "9:16");
const id = "test-" + randomUUID();
const root = process.cwd();
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "clip-work-"));
process.chdir(workspace);
const dir = path.resolve("modules/clip-studio/data/assets");
const output = path.join(os.tmpdir(), id + ".mp4");
const image = path.join(dir, id + ".png");
const audio = path.join(dir, id + ".wav");
const url = "/api/modules/clip-studio/data/assets/" + id;
fs.mkdirSync(dir, { recursive: true });
try {
  fs.copyFileSync(path.join(root, "modules/clip-studio/branding/logo-96.png"), image);
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "1", audio], { windowsHide: true });
  const title = createTextItem("title", 0, 30, "Test");
  const logo = createImageItem({ kind: "image", name: "Logo", ref: id, url: url + ".png", width: 96, height: 96 }, 0, 30);
  project.tracks[0].items.push(title);
  project.tracks[1].items.push({ ...logo, duration: 90 });
  project.tracks[2].items.push(createAudioItem({ kind: "audio", name: "Silence", ref: id, url: url + ".wav", durationMs: 1000 }, 0, 30));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "clip-proof-"));
  const job = {
    id,
    status: "done",
    projectId: project.id,
    projectUpdatedAt: project.updatedAt,
    images: { missing: 0 },
    steps: [],
  } as unknown as AssistantJob;
  const idea = { id, title: "Essai", template: "free", hook: "Essai", prompt: "Silence" } as Idea;
  let duration = 0;
  let sends = 0;
  const service = feedService(scratch, {
    enabled: () => true,
    search: async () => [idea],
    create: async () => job,
    job: () => job,
    cancel: () => {},
    render: async (run, signal, progress) => {
      if (run.projectId !== project.id) throw new Error("Projet inattendu.");
      duration = await renderFeedProject(project, { output, signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]), progress });
      return { id };
    },
    send: async (_, run) => {
      if (run.output?.exportId !== id || !fs.existsSync(output)) throw new Error("Export absent.");
      sends++;
      return [{ id, name: "Simulation", state: "done" }];
    },
    refresh: (run) => {
      if (run.output?.accounts?.[0]?.state === "done") run.output.state = "sent";
    },
  });
  const start = new Date().toISOString().slice(0, 10);
  const feed = service.save(
    {
      name: "Essai",
      topic: "Essai local",
      news: false,
      delivery: "automatic",
      timing: "ready",
      accountIds: [id],
      kitId: null,
      aspect: "9:16",
      imageSource: "find",
      narration: false,
      zone: "UTC",
      start,
      limit: 1,
      days: [0, 1, 2, 3, 4, 5, 6],
      windows: [{ from: "12:00", to: "12:00" }],
      lead: 0,
      seed: 1,
    },
    undefined,
    true,
  );
  service.command(feed.id, "now", feed.next!.at);
  const deadline = Date.now() + 100000;
  do {
    await service.tick();
    const run = service.read(feed.id).runs[0];
    if (run?.note) throw new Error(run.note);
    if (run?.output?.state === "sent") break;
    await Bun.sleep(200);
  } while (Date.now() < deadline);
  if (sends !== 1 || service.read(feed.id).runs[0]?.output?.state !== "sent") throw new Error("Diffusion simulée incomplète.");
  console.log("Diffusion simulée terminée. Pic mémoire de Bun (Kio)", process.resourceUsage().maxRSS);
  fs.unlinkSync(path.join(scratch, feed.id + ".json"));
  fs.unlinkSync(path.join(scratch, "targets", Buffer.from(project.id).toString("base64url") + ".json"));
  fs.rmdirSync(path.join(scratch, "targets"));
  fs.rmdirSync(scratch);
  const metadata = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "stream=codec_name,width,height,duration,nb_frames", "-of", "compact", output],
    { encoding: "utf8", windowsHide: true },
  );
  console.log(metadata);
  if (
    duration !== 3000 ||
    !metadata.includes("codec_name=h264") ||
    !metadata.includes("codec_name=aac") ||
    !metadata.includes("nb_frames=90")
  )
    throw new Error("Pistes ou durée incorrectes.");
} finally {
  process.chdir(root);
  for (const file of [image, audio, output]) fs.rmSync(file, { force: true });
  for (let folder = dir; folder.startsWith(workspace + path.sep); folder = path.dirname(folder)) fs.rmdirSync(folder);
  fs.rmdirSync(workspace);
}
