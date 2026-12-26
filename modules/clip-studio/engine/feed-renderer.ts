import { canEncodeAudio, canEncodeVideo } from "mediabunny";
import { exportProject } from "./export";
import type { ClipProject } from "./types";
import { ensureProjectFonts } from "../lib/fonts";

// Ce script ne reçoit ni session utilisateur ni adresse du serveur principal.
async function render() {
  const webm = location.search === "?webm" || !(await canEncodeVideo("avc")) || !(await canEncodeAudio("aac"));
  const project: ClipProject = await (await fetch("project")).json();
  const missing = await ensureProjectFonts(project);
  if (missing.length) throw new Error("Une police de la marque manque.");
  let last = -1;
  const { blob, durationMs } = await exportProject(project, {
    webm,
    strictAudio: true,
    onProgress: (progress) => {
      const percent = Math.floor(progress.ratio * 100);
      if (progress.phase === "video" && percent >= last + 5) {
        last = percent;
        void fetch("progress/" + percent, { method: "POST" });
      }
    },
  });
  const result = await fetch((webm ? "webm/" : "video/") + durationMs, { method: "POST", body: blob });
  if (!result.ok) throw new Error("Le serveur a refusé la vidéo.");
}
void render().catch((error) => fetch("error", { method: "POST", body: String(error?.message ?? error).slice(0, 320) }));
