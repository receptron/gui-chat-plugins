// The private renderer, on a machine with puppeteer's Chrome (after
// `yarn build`, which makes dist/animation.html):
//
//   RENDERER_TOKEN=$(openssl rand -hex 32) \
//     yarn workspace @gui-chat-plugin/shapescript-mcp render-server
//
// RENDERER_HOST (127.0.0.1) and RENDERER_PORT (8792) say where it listens. It
// speaks plain HTTP: anything beyond this machine goes through a TLS proxy.
// RENDERER_YOMI=on adds `/yomi` (yomiHost.ts), which sends the words of its
// jobs to the YomiScript service; without it there is none.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { puppeteerAnimationHost } from "./animationHost";
import { renderService } from "./renderService";
import { puppeteerYomiHost } from "./yomiHost";

const HOST = process.env.RENDERER_HOST || "127.0.0.1";
const PORT = Number(process.env.RENDERER_PORT || 8792);
const PAGE = join(import.meta.dirname, "../dist/animation.html");

// (Not there: said now, not at the first job.)
const page = await readFile(PAGE, "utf8").catch(() => {
  throw new Error("dist/animation.html is not built: run `yarn build` first");
});

renderService({
  token: process.env.RENDERER_TOKEN ?? "",
  host: puppeteerAnimationHost({ page: async () => page }),
  ...(process.env.RENDERER_YOMI === "on" ? { yomi: puppeteerYomiHost() } : {}),
}).listen(PORT, HOST, () => {
  console.log(`Renderer  http://${HOST}:${PORT}/`);
});
