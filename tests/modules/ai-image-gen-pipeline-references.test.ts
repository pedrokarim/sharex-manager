import { afterAll, beforeEach, expect, test, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { enqueueJob } from "@/modules/ai-image-gen/lib/jobs";
import { generateWithEngine } from "@/modules/ai-image-gen/lib/engines/registry";
import { DATA_DIR, readPipelines, type Pipeline } from "@/modules/ai-image-gen/lib/store";
import { LIBRARY_DIR, resolveLibraryReferences } from "@/modules/ai-image-gen/lib/reference-library";

vi.mock("@/lib/config", () => ({}));
vi.mock("@/lib/gallery-events", () => ({}));
vi.mock("@/modules/ai-image-gen/lib/engines/registry", () => ({
  findModel: () => ({ id: "test", sizes: ["auto"], supportsReference: true }),
  generateWithEngine: vi.fn(),
}));

// Le moteur s'arrête dès réception de la demande. Aucune écriture dans le module.
vi.mock("@/modules/ai-image-gen/lib/store", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "sxm-references-"));
  return {
    DATA_DIR: dir,
    MODULE_DIR: dir,
    WORK_DIR: dir,
    IMAGES_DIR: dir,
    ensureDataDirs: () => {},
    readSecrets: () => ({}),
    resolveApiKeys: () => ({}),
    getSettings: () => ({}),
    readPipelines: vi.fn(),
    readJson: () => [{ id: "sun", file: "sun.png", role: "style" }],
    readJobs: () => [],
    writeJobs: () => {},
    removeReferences: () => {},
    randomSlug: () => "test",
    storeReference: () => ({ file: "manual.png" }),
    loadReference: () => ({ b64: "manual", role: "subject" }),
  };
});

const request = { prompt: "Un phare", model: "test", size: "auto", n: 1, pipelineId: "test" };
const pipeline: Pipeline = {
  id: "test", name: "Soleil", createdAt: 0, updatedAt: 0,
  steps: [{ id: "one", kind: "generate", prompt: "{prompt} au matin", referenceIds: ["sun"] }],
};
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

beforeEach(() => {
  fs.mkdirSync(LIBRARY_DIR, { recursive: true });
  fs.writeFileSync(path.join(LIBRARY_DIR, "sun.png"), png);
  vi.mocked(readPipelines).mockReturnValue([pipeline]);
  vi.mocked(generateWithEngine).mockRejectedValue(new Error("Fin du test"));
});

afterAll(() => {
  fs.unlinkSync(path.join(LIBRARY_DIR, "sun.png"));
  fs.rmdirSync(LIBRARY_DIR);
  fs.rmdirSync(DATA_DIR);
});

test("transmet le style après le sujet joint au Studio et conserve le prompt", async () => {
  const job = enqueueJob({ ...request, references: [{ b64: "manual", mimeType: "image/png", role: "subject" }] });
  await vi.waitFor(() => expect(job.error).toBe("Fin du test"));
  expect(vi.mocked(generateWithEngine).mock.calls[0][0]).toMatchObject({
    prompt: "Un phare au matin",
    references: [
      { b64: "manual", role: "subject" },
      { b64: png.toString("base64"), mimeType: "image/png", role: "style" },
    ],
  });
});

test("refuse avant le premier appel une référence manquante dans une étape suivante", () => {
  vi.mocked(readPipelines).mockReturnValue([{
    ...pipeline, steps: [...pipeline.steps, { id: "two", kind: "generate", referenceIds: ["absent"] }],
  }]);
  expect(() => enqueueJob(request)).toThrow(/introuvable/);
  expect(generateWithEngine).not.toHaveBeenCalled();
});

test("accepte les anciens pipelines et refuse les doublons ou les références en trop", () => {
  expect(resolveLibraryReferences()).toEqual([]);
  expect(() => resolveLibraryReferences(["sun", "sun"])).toThrow(/distinctes/);
  expect(() => resolveLibraryReferences(["1", "2", "3", "4", "5"])).toThrow(/4 références/);
});
