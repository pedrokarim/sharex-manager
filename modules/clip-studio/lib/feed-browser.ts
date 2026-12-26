import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { createServer, createConnection, type Server } from "node:net";
import { childEnv } from "@/lib/child-env";

// Le relais ne dessert qu’un port local temporaire. Aucune destination fournie par le navigateur.
export function relay(destination: string | number) {
  return createServer((client) => {
    const peer = typeof destination === "number" ? createConnection(destination, "127.0.0.1") : createConnection(destination);
    client.on("error", () => peer.destroy()).on("close", () => peer.destroy());
    peer.on("error", () => client.destroy()).on("close", () => client.destroy());
    peer.pipe(client).pipe(peer);
  });
}

export function listen(server: Server, address: string | number) {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    const ready = () => {
      server.removeListener("error", reject);
      resolve();
    };
    if (typeof address === "number") server.listen(address, "127.0.0.1", ready);
    else server.listen(address, ready);
  });
}

export async function launchBrowser<T>(executable: string, url: string, result: Promise<T>) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "clip-render-"));
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-dev-shm-usage",
      "--user-data-dir=" + profile,
      url,
    ],
    {
      windowsHide: true,
      env: childEnv({ extra: { HOME: profile, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile } }),
      stdio: "ignore",
    },
  );
  const stopped = new Promise<never>((_, reject) => {
    child.once("error", reject);
    child.once("exit", () => reject(new Error("Le navigateur de rendu s’est arrêté avant la fin. Vérifiez sa configuration.")));
  });
  try {
    return await Promise.race([result, stopped]);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
      child.kill();
      await Promise.race([closed, Bun.sleep(2000)]);
    }
    // Le navigateur libère ses fichiers de profil après la sortie du processus principal.
    for (const delay of [250, 500, 1000, 2000, 4000]) {
      await Bun.sleep(delay);
      try {
        await fs.promises.rm(profile, { recursive: true, force: true });
        break;
      } catch {
        if (delay === 4000) console.warn("[clip-studio] Profil de rendu encore occupé.");
      }
    }
  }
}
