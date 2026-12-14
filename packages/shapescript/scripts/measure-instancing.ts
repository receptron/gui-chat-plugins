// Measure what drawing a model's repeated shapes as instances saves, against
// drawing every mesh by itself — the comparison PLAN.md's sixth phase asks
// for. For developers: nothing ships it. Needs Puppeteer's Chromium; the
// page it measures in (`instancing-page.ts`) is bundled from the sources, in
// memory, so that part needs no build.
//
//   yarn tsx scripts/measure-instancing.ts <output directory> [--runs 3] [--frames 90] [--gpu]
//
// Two samples, each the same model every time it is built: "Cherry Blossom
// Tree" (`scatter`: 2,617 meshes of 10 geometries) and "City After Rain"
// (loops under a fixed `seed`: every storey, window, lamp, tree and car a
// mesh of its own). Each is drawn on a canvas made as both viewers make
// theirs (800 x 441, antialiased, transparent, one device pixel a pixel),
// under the lights both share, from the fitted view both open at, two ways:
//
//   plain       the model itself in the scene: what the viewers drew before
//   instanced   what they draw now (`createModelDisplay`)
//
// and under the default lights and the studio ones (a shadow pass besides).
// For each: the time through the first frame, and the time of each frame of
// one turn of the camera about the model, every frame finished (a pixel read
// back) before the next is begun; the draw calls and triangles of a frame;
// the bytes of buffers given to the graphics card; and what the page's
// JavaScript heap and its array buffers hold more than before the model was
// built, after a collection. Each run is a page of its own, so every first
// frame is a cold one; a number is the median of the runs.
//
// The two ways must give the same picture: the share of pixels that differ
// at all, and by how much at most, is printed for each, and the script exits
// 1 where more than 0.5% differ (the matrices of instances are 32-bit, so an
// edge may move by a pixel's fraction).
//
// Then, where both viewers are built (`yarn build` here and in
// ../shapescript-mcp), each is opened on each sample and the draw calls of
// its frame are counted from outside (the WebGL calls themselves), to see
// that the viewers draw what was measured.
//
// Into the directory: `<model>-<lights>-<way>.png` and `results.json`.
//
// Chromium's software GL (SwiftShader) by default: the pictures are then the
// same from one machine to another, and the timings are a software
// renderer's, where filling pixels costs far more than a draw call does.
// `--gpu` leaves Chromium its own choice; those timings are the machine's.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import type { Measured, Opened } from "./instancing-page";

const PACKAGE = join(import.meta.dirname, "..");
const PAGE = join(import.meta.dirname, "instancing-page.ts");
const VIEW = join(PACKAGE, "..", "shapescript-mcp", "dist", "view.html");
const VUE_VIEW = join(PACKAGE, "dist", "vue.js");
const VUE_STYLE = join(PACKAGE, "dist", "style.css");
/** The MCP view's stage in the frame `compare-lighting.ts` shows it in. */
const STAGE = { width: 800, height: 441 };
const TIMEOUT_MS = 600_000;
/** The share of pixels the two ways may differ in. */
const SAME = 0.005;

const scriptOf = (name: string): { title: string; script: string } => {
  const args = samples.find((sample) => sample.name === name)?.args as
    { title: string; script: string } | undefined;
  if (!args) throw new Error(`no sample named ${name}`);
  return args;
};
const MODELS = [
  { name: "tree", ...scriptOf("Scatter") },
  { name: "city", ...scriptOf("City") },
];
const LIGHTS = ["default", "studio"] as const;
const WAYS = ["plain", "instanced"] as const;

async function bundle(
  entry: string | { name: string; code: string },
): Promise<string> {
  const virtual = typeof entry === "string" ? undefined : entry;
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: virtual
      ? [
          {
            name: "measure-instancing-entry",
            resolveId: (id) => (id === virtual.name ? `\0${id}` : null),
            load: (id) => (id === `\0${virtual.name}` ? virtual.code : null),
          },
        ]
      : [],
    build: {
      write: false,
      // (Only the printable STL export imports it, which nothing here asks.)
      rolldownOptions: {
        input: virtual?.name ?? (entry as string),
        external: ["manifold-3d"],
      },
    },
  });
  const chunks = [made]
    .flat()
    .flatMap((one) => ("output" in one ? one.output : []))
    .filter((one) => one.type === "chunk");
  if (chunks.length !== 1)
    throw new Error(`the bundle is ${chunks.length} modules, not one`);
  return (chunks[0] as { code: string }).code;
}

const GRAPHICS = `(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "no WebGL2";
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;

/** Counts the draw calls of each frame from outside the viewer: a frame
 *  begins where the canvas is cleared. */
const COUNT_DRAWS = `(() => {
  const proto = WebGL2RenderingContext.prototype;
  const draws = (window.draws = { calls: 0, instanced: 0 });
  const count = (name, instanced) => {
    const real = proto[name];
    proto[name] = function (...args) {
      draws.calls += 1;
      if (instanced) draws.instanced += 1;
      return real.apply(this, args);
    };
  };
  count("drawElements", false);
  count("drawArrays", false);
  count("drawElementsInstanced", true);
  count("drawArraysInstanced", true);
  const clear = proto.clear;
  proto.clear = function (...args) {
    draws.calls = 0;
    draws.instanced = 0;
    return clear.apply(this, args);
  };
})();`;
const DRAWN =
  "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))";

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};
const p95 = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[
    Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
  ] as number;
};
const ms = (value: number): string =>
  `${value < 10 ? value.toFixed(2) : value.toFixed(1)} ms`;
const kb = (bytes: number): string => `${(bytes / 1024).toFixed(0)} KB`;
const whole = (value: number): string => value.toLocaleString("en-US");

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: "string", default: "3" },
    frames: { type: "string", default: "90" },
    gpu: { type: "boolean", default: false },
  },
});
const runs = Number(options.runs);
const frames = Number(options.frames);
if (
  positionals.length !== 1 ||
  !Number.isInteger(runs) ||
  runs < 1 ||
  !Number.isInteger(frames) ||
  frames < 1
) {
  console.error(
    "usage: yarn tsx scripts/measure-instancing.ts <output directory> [--runs 3] [--frames 90] [--gpu]",
  );
  process.exit(2);
}
const out = resolve(positionals[0] as string);
mkdirSync(out, { recursive: true });

const page = await bundle(PAGE);
const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});

interface Run {
  opened: Opened;
  measured: Measured;
  /** What the page holds more than before the model: the JavaScript heap,
   *  and the array buffers outside it (a geometry's numbers). */
  heapBytes: number;
  arrayBytes: number;
}

/** What the page's JavaScript holds, after a collection. */
async function held(tab: Page): Promise<{ heap: number; arrays: number }> {
  const session = await tab.createCDPSession();
  try {
    await session.send("HeapProfiler.collectGarbage");
    const usage = (await session.send("Runtime.getHeapUsage")) as {
      usedSize: number;
      backingStorageSize?: number;
    };
    return { heap: usage.usedSize, arrays: usage.backingStorageSize ?? 0 };
  } finally {
    await session.detach();
  }
}

async function runOnce(
  script: string,
  lights: string,
  instanced: boolean,
): Promise<Run> {
  const tab = await browser.newPage();
  try {
    tab.setDefaultTimeout(TIMEOUT_MS);
    await tab.setViewport({ ...STAGE, deviceScaleFactor: 1 });
    await tab.setContent("<!doctype html><body style='margin:0'></body>");
    await tab.addScriptTag({ content: page, type: "module" });
    await tab.waitForFunction("window.instancing !== undefined");
    const before = await held(tab);
    // In-page code is text: tsx would wrap a function passed to evaluate()
    // in helpers the page does not have.
    const opened = (await tab.evaluate(
      `window.instancing.open(${JSON.stringify(script)}, ${instanced}, ${JSON.stringify(STAGE)})`,
    )) as Opened;
    const measured = (await tab.evaluate(
      `window.instancing.measure(${JSON.stringify(lights)}, ${frames})`,
    )) as Measured;
    const after = await held(tab);
    return {
      opened,
      measured,
      heapBytes: after.heap - before.heap,
      arrayBytes: after.arrays - before.arrays,
    };
  } finally {
    await tab.close();
  }
}

/** How two pictures of one size differ: the share of pixels with any
 *  channel different, and the most a channel differs by, of 255. */
function difference(a: string, b: string): { changed: number; most: number } {
  const [from, to] = [Buffer.from(a, "base64"), Buffer.from(b, "base64")];
  if (from.length !== to.length) return { changed: 1, most: 255 };
  let changed = 0;
  let most = 0;
  for (let at = 0; at < from.length; at += 4) {
    let apart = 0;
    for (let channel = 0; channel < 4; channel++)
      apart = Math.max(
        apart,
        Math.abs((from[at + channel] as number) - (to[at + channel] as number)),
      );
    if (apart > 0) changed++;
    most = Math.max(most, apart);
  }
  return { changed: changed / (from.length / 4), most };
}

const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(VUE_VIEW.replaceAll("\\", "/"))};
const selectedResult = ref({
  uuid: "measure-instancing",
  toolName: "presentShapeScript",
  message: "",
  title: window.shape.title,
  data: { script: window.shape.script },
});
createApp({
  render: () =>
    h(View, {
      selectedResult: selectedResult.value,
      onUpdateResult: (next) => {
        selectedResult.value = next;
      },
    }),
})
  .provide(PLUGIN_RUNTIME_KEY, {
    locale: ref("en"),
    dispatch: () => Promise.reject(new Error("no host")),
  })
  .mount("#app");
`;

/** The draw calls of a frame of each built viewer, or null where one is not
 *  built. */
async function viewers(): Promise<Array<{
  viewer: string;
  model: string;
  calls: number;
  instanced: number;
}> | null> {
  try {
    for (const built of [VIEW, VUE_VIEW, VUE_STYLE]) statSync(built);
  } catch {
    return null;
  }
  const vueHost = await bundle({ name: "virtual:vue-host", code: VUE_HOST });
  const vueStyle = readFileSync(VUE_STYLE, "utf8");
  const counted = [];
  for (const model of MODELS) {
    const shape = { title: model.title, script: model.script };
    for (const viewer of ["mcp", "vue"]) {
      const tab = await browser.newPage();
      try {
        tab.setDefaultTimeout(TIMEOUT_MS);
        await tab.setViewport({ width: 800, height: 480 });
        if (viewer === "mcp") {
          // As ChatGPT's bridge hands the view what the tool answered.
          await tab.evaluateOnNewDocument(
            `${COUNT_DRAWS}window.openai = { toolResponseMetadata: { shape: ${JSON.stringify(shape)} } };`,
          );
          await tab.goto(pathToFileURL(VIEW).href, { waitUntil: "load" });
          await tab.waitForFunction(
            "document.body.dataset.shown !== undefined",
          );
        } else {
          await tab.setContent('<!doctype html><div id="app"></div>');
          await tab.addStyleTag({
            content: `${vueStyle}\nbody { margin: 0; }\n#app { height: 100vh; }`,
          });
          await tab.evaluate(
            `${COUNT_DRAWS}window.shape = ${JSON.stringify(shape)};`,
          );
          await tab.addScriptTag({ content: vueHost, type: "module" });
          await tab.waitForFunction(
            "document.querySelector('[data-testid=\"shapescript-viewport\"] canvas') !== null",
          );
        }
        await tab.evaluate(DRAWN);
        const draws = (await tab.evaluate("window.draws")) as {
          calls: number;
          instanced: number;
        };
        counted.push({ viewer, model: model.name, ...draws });
      } finally {
        await tab.close();
      }
    }
  }
  return counted;
}

let failed = false;
try {
  // A page that only asks what draws, before any that is measured: the
  // browser's first WebGL context is made while its graphics process is
  // still starting.
  const bench = await browser.newPage();
  const graphics = (await bench.evaluate(GRAPHICS)) as string;
  await bench.close();

  const results = [];
  const lines: string[] = [];
  const memory: string[] = [];
  const pictures: string[] = [];
  const calls = new Map<string, number>();
  for (const model of MODELS) {
    for (const lights of LIGHTS) {
      const made: Record<string, Run[]> = {};
      for (const way of WAYS) {
        made[way] = [];
        for (let at = 0; at < runs; at++)
          made[way].push(
            await runOnce(model.script, lights, way === "instanced"),
          );
        const first = made[way][0] as Run;
        if (first.opened.graphics !== graphics)
          throw new Error(`drawn by ${first.opened.graphics}`);
        writeFileSync(
          join(out, `${model.name}-${lights}-${way}.png`),
          Buffer.from(first.measured.picture, "base64"),
        );
      }
      const summary = WAYS.map((way) => {
        const all = made[way] as Run[];
        const first = all[0] as Run;
        const of = (pick: (run: Run) => number): number =>
          median(all.map(pick));
        return {
          way,
          stats: first.opened.stats,
          meshes: first.opened.meshes,
          geometries: first.opened.geometries,
          materials: first.opened.materials,
          calls: first.measured.calls,
          triangles: first.measured.triangles,
          held: first.measured.held,
          bufferBytes: first.measured.bufferBytes,
          buildMs: of((run) => run.opened.buildMs),
          displayMs: of((run) => run.opened.displayMs),
          firstMs: of((run) => run.measured.firstMs),
          frameMs: of((run) => median(run.measured.frameMs)),
          frameP95Ms: of((run) => p95(run.measured.frameMs)),
          heapBytes: of((run) => run.heapBytes),
          arrayBytes: of((run) => run.arrayBytes),
        };
      });
      const [plain, instanced] = summary as [
        (typeof summary)[number],
        (typeof summary)[number],
      ];
      const apart = difference(
        (made.plain?.[0] as Run).measured.pixels,
        (made.instanced?.[0] as Run).measured.pixels,
      );
      if (apart.changed > SAME) failed = true;
      if (lights === "default") calls.set(model.name, instanced.calls);
      for (const one of summary) {
        lines.push(
          `| ${model.title} | ${lights} | ${one.way} | ${whole(one.calls)} | ${whole(one.triangles)} | ${ms(one.frameMs)} | ${ms(one.frameP95Ms)} | ${ms(one.firstMs)} | ${ms(one.displayMs)} |`,
        );
        memory.push(
          `| ${model.title} | ${lights} | ${one.way} | ${whole(one.stats.drawn)} | ${one.held} | ${kb(one.bufferBytes)} | ${kb(one.heapBytes)} | ${kb(one.arrayBytes)} |`,
        );
      }
      pictures.push(
        `| ${model.title} | ${lights} | ${(apart.changed * 100).toFixed(3)}% | ${apart.most} | ×${(plain.frameMs / instanced.frameMs).toFixed(2)} | ×${(plain.calls / instanced.calls).toFixed(0)} |`,
      );
      results.push({
        model: model.title,
        lights,
        difference: apart,
        ways: summary,
      });
    }
  }

  const environment = {
    browser: await browser.version(),
    graphics,
    platform: `${process.platform} ${process.arch}`,
    node: process.version,
    stage: STAGE,
    runs,
    frames,
  };
  console.log(
    `${environment.browser}, ${graphics}, ${environment.platform}, Node ${environment.node}`,
  );
  console.log(
    `canvas ${STAGE.width} x ${STAGE.height}; one turn of ${frames} frames; median of ${runs} run(s)\n`,
  );
  const first = results[0]?.ways[0];
  for (const model of MODELS) {
    const one = results.find((result) => result.model === model.title)?.ways[1];
    if (one)
      console.log(
        `${model.title}: ${whole(one.meshes)} meshes of ${one.geometries} geometries and ${one.materials} materials; ${whole(one.stats.instances)} of them drawn in ${one.stats.batches} runs, ${one.stats.drawn} objects in all`,
      );
  }
  if (first) console.log("");
  console.log(
    "| Model | Lights | Drawn | Draw calls a frame | Triangles a frame | Frame in the turn (median) | Frame (95th percentile) | Through the first frame | Making the display |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const line of lines) console.log(line);
  console.log(
    "\n| Model | Lights | Drawn | Objects in the scene | Geometries the renderer holds | Buffers given to the graphics card | JavaScript heap held | Array buffers held |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const line of memory) console.log(line);
  console.log(
    "\n| Model | Lights | Pixels that differ, instanced from plain | Most a channel differs (of 255) | Frame time, plain over instanced | Draw calls, plain over instanced |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const line of pictures) console.log(line);

  const seen = await viewers();
  if (!seen)
    console.log(
      "\nThe viewers are not built (`yarn build` here and in ../shapescript-mcp): their own draw calls were not counted.",
    );
  else {
    console.log(
      "\n| Viewer | Model | Draw calls of its frame | Of them instanced | The page's, instanced |",
    );
    console.log("| --- | --- | --- | --- | --- |");
    for (const one of seen) {
      const measured = calls.get(one.model) ?? 0;
      // (The plugin's View draws its grid besides.)
      if (one.instanced === 0 || one.calls > measured + 1) failed = true;
      console.log(
        `| ${one.viewer} | ${one.model} | ${one.calls} | ${one.instanced} | ${measured} |`,
      );
    }
  }
  console.log(
    `\nThe two ways' pictures: ${failed ? "apart, or a viewer draws otherwise ✗" : `the same within ${SAME * 100}% of the pixels ✓`}`,
  );
  writeFileSync(
    join(out, "results.json"),
    `${JSON.stringify({ environment, results, viewers: seen }, null, 2)}\n`,
  );
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
