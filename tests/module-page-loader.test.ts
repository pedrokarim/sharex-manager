import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Une page déclarée dans le `module.json` d'un module ne s'affiche que si le
 * chargeur des pages de module sait l'importer. Sans entrée, l'adresse répond
 * « Page de module introuvable » alors que le menu la propose.
 */
const root = process.cwd();
const loader = fs.readFileSync(path.join(root, "src/app/(app)/m/[moduleName]/[[...path]]/module-page-loader.tsx"), "utf8");

const modules = fs
  .readdirSync(path.join(root, "modules"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, "modules", entry.name, "module.json")))
  .map((entry) => ({
    name: entry.name,
    config: JSON.parse(fs.readFileSync(path.join(root, "modules", entry.name, "module.json"), "utf8")) as {
      pages?: { path: string; component: string }[];
    },
  }));

describe("pages de module", () => {
  it.each(modules.filter((entry) => entry.config.pages?.length))("chaque page de $name a son import dans le chargeur", ({ name, config }) => {
    const missing = (config.pages ?? [])
      .filter((page) => !loader.includes(`import("@/modules/${name}/${page.component.replace(/\.tsx?$/, "")}")`))
      .map((page) => page.path || "(accueil)");
    expect(missing).toEqual([]);
  });
});
