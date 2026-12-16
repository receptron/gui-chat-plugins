// Makes one HTML file that shows a ShapeScript scene with local VRM 1.0
// models and VRM Animation (`.vrma`) files, to open in a browser from disk: no
// server, no network.
//
//   yarn workspace @gui-chat-plugin/shapescript vrm-viewer \
//     scene.shape avatar.vrm [walk.vrma …] -o viewer.html
//
// A script names each file by its file name:
// `vrm "avatar.vrm" { motion "walk.vrma" }`. The files are copied into the
// page, so treat it as you treat the files.
import { readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { build } from "vite";

const PACKAGE = join(import.meta.dirname, "..");
const USAGE =
  "usage: vrm-viewer <scene.shape> <model.vrm> [more.vrm | motion.vrma …] [-o viewer.html]";

/** The page's code, as one module. */
async function bundle(): Promise<string> {
  const built = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      modulePreload: false,
      lib: {
        entry: join(PACKAGE, "scripts/vrm-viewer-page.ts"),
        formats: ["es"],
      },
      rollupOptions: { output: { codeSplitting: false } },
      minify: true,
    },
  });
  const outputs = (Array.isArray(built) ? built : [built]).flatMap((result) =>
    "output" in result ? result.output : [],
  );
  const chunk = outputs.find((output) => output.type === "chunk");
  if (!chunk) throw new Error("The viewer did not build");
  return chunk.code;
}

export async function viewerHtml(
  script: string,
  models: Readonly<Record<string, Uint8Array>>,
): Promise<string> {
  const data = JSON.stringify({
    script,
    models: Object.fromEntries(
      Object.entries(models).map(([name, bytes]) => [
        name,
        Buffer.from(bytes).toString("base64"),
      ]),
    ),
  }).replaceAll("<", "\\u003c");
  const code = (await bundle()).replaceAll("</script", "<\\/script");
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; connect-src data: blob:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ShapeScript VRM viewer</title>
<style>
  html, body { margin: 0; overflow: hidden; }
  canvas { display: block; touch-action: none; }
  header { position: fixed; top: 8px; left: 8px; font: 13px system-ui; white-space: pre-line; color: #222; }
</style>
<body>
<header><button id="reset">Reset view</button> <span id="playback" hidden><button id="play">Play</button> <input id="time" type="range" min="0" step="0.01" value="0" aria-label="Time"> <span id="clock"></span></span>
<span id="status">Loading…</span></header>
<script type="application/json" id="data">${data}</script>
<script type="module">${code}</script>
</body>
</html>
`;
}

async function main(args: readonly string[]): Promise<void> {
  // (`yarn workspace` runs here: paths are the caller's.)
  const from = process.env.INIT_CWD ?? process.cwd();
  const inputs: string[] = [];
  let out = "viewer.html";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "-o") {
      const value = args[++i];
      if (!value || value.startsWith("-")) throw new Error(USAGE);
      out = value;
    } else inputs.push(arg);
  }
  const [scene, ...files] = inputs;
  if (!scene || files.length === 0) throw new Error(USAGE);
  const models: Record<string, Uint8Array> = {};
  for (const file of files) {
    const name = basename(file);
    if (name in models) throw new Error(`Two files are named ${name}`);
    models[name] = await readFile(resolve(from, file));
  }
  const script = await readFile(resolve(from, scene), "utf8");
  const target = resolve(from, out);
  const html = await viewerHtml(script, models);
  // `wx` creates or fails: an input, a symlink to one, or any other file that
  // is already there is never written over.
  await writeFile(target, html, { flag: "wx" }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`${target} already exists: choose a new path with -o`);
  });
  console.log(`Wrote ${target}: open it in a browser.`);
}

if (resolve(process.argv[1] ?? "") === import.meta.filename)
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
