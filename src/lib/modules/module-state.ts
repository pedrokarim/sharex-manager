import fs from "fs";
import path from "path";

/**
 * État propre à l'instance : modules activés, réglages, traitement à l'envoi.
 *
 * `module.json` fait partie du code et de l'image Docker : y écrire perdait
 * tous les choix de l'administrateur au déploiement suivant. Il ne porte plus
 * que les valeurs par défaut ; ce fichier, dans le volume `data/`, les
 * surcharge.
 *
 * Le fichier est relu à chaque appel : les pages et les routes de Next.js
 * n'ont pas toutes la même instance du gestionnaire de modules, et un réglage
 * enregistré par l'une doit valoir aussitôt pour les autres.
 */
const STATE_FILE = path.join(process.cwd(), "data", "modules-state.json");

export interface ModuleState {
  enabled?: boolean;
  settings?: Record<string, unknown>;
  autoProcess?: boolean;
}

export function readModuleState(): Record<string, ModuleState> {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writeModuleState(change: (state: Record<string, ModuleState>) => void) {
  const state = readModuleState();
  change(state);
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const temporary = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
  fs.renameSync(temporary, STATE_FILE);
}

/** Réglages enregistrés par l'administrateur pour un module, sans les valeurs par défaut. */
export function savedModuleSettings(moduleName: string): Record<string, unknown> {
  return readModuleState()[moduleName]?.settings ?? {};
}

/** Réglages effectifs : valeurs par défaut de `module.json`, surchargées par l'état enregistré. */
export function effectiveModuleSettings(
  moduleName: string,
  defaults: Record<string, unknown> | undefined
): Record<string, unknown> {
  return { ...(defaults ?? {}), ...savedModuleSettings(moduleName) };
}
