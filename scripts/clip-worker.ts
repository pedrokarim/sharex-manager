/** Navigateur isolé, sans réseau extérieur. Le serveur fournit une socket par rendu. */
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:net";
import { launchBrowser, listen, relay } from "../modules/clip-studio/lib/feed-browser";

const dir = process.env.CLIP_BRIDGE_DIR!;
const file = path.join(dir, "worker.sock");
if (fs.existsSync(file) && fs.lstatSync(file).isSocket()) fs.unlinkSync(file);
let busy = false;
const server = createServer((socket) => {
  socket.on("error", () => socket.destroy());
  socket.setTimeout(5000, () => socket.destroy());
  let token = "";
  socket.on("data", function receive(chunk) {
    token += chunk.toString();
    if (token.length < 36) return;
    socket.off("data", receive);
    if (busy || !/^[a-f0-9-]{36}$/.test(token)) {
      socket.destroy();
      return;
    }
    busy = true;
    socket.setTimeout(0);
    const proxy = relay(path.join(dir, token + ".sock"));
    const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
    const timer = setTimeout(() => socket.destroy(), 21 * 60000);
    void (async () => {
      await listen(proxy, 0);
      const address = proxy.address();
      if (!address || typeof address === "string") throw new Error("Port de rendu indisponible.");
      await launchBrowser("/usr/bin/chromium", "http://127.0.0.1:" + address.port + "/" + token + "/", closed);
    })()
      .catch((error) => console.error("[clip-studio]", error.message))
      .finally(() => {
        clearTimeout(timer);
        proxy.close();
        socket.destroy();
        busy = false;
      });
  });
});
await listen(server, file);
console.log("[clip-studio] Navigateur prêt.");
