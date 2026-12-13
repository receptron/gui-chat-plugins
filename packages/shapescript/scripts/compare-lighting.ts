// Picture the built MCP view under its default lights, under the studio
// lights, and under the default ones again, for each of a few models seen from
// a fixed place — the baseline PLAN.md's first phase compares against. For
// developers: nothing ships it. Needs Puppeteer's Chromium and the built view
// (`yarn build` in packages/shapescript-mcp).
//
//   yarn tsx scripts/compare-lighting.ts <output directory> [--runs 3] [--gpu]
//
// Into the directory: `<model>-before.png`, `<model>-studio.png` and
// `<model>-after.png` (the stage alone, from the first run) and `results.json`.
// On the terminal: a table of the timings, each the median of the runs.
//
// Each run opens the view in a page of its own, so every first display and
// every switch to the studio lights is a cold one. Going back to the default
// lights must give the picture there was before, pixel for pixel: where it
// does not, the script says so and exits 1.
//
// Chromium's software GL (SwiftShader) by default, as the renderer uses and as
// a machine without a graphics card has: the pictures are then the same from
// one machine to another, and the timings are a software renderer's. `--gpu`
// leaves Chromium its own choice.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { STUDIO_COMPARISON, type Viewpoint } from "../src/display/comparison";

const VIEW = join(
  import.meta.dirname,
  "..",
  "..",
  "shapescript-mcp",
  "dist",
  "view.html",
);
const FIXTURES = join(
  import.meta.dirname,
  "..",
  "test",
  "fixtures",
  "upstream-examples",
);
/** The frame the view is shown in: the stand-in host's height, at one device
 *  pixel to a CSS pixel. */
const FRAME = { width: 800, height: 480, deviceScaleFactor: 1 };
const TIMEOUT_MS = 60_000;

interface Model {
  name: string;
  title: string;
  script: string;
  camera: Viewpoint;
}

const upstream = (title: string, camera: Viewpoint): Model => ({
  name: title.toLowerCase(),
  title,
  script: readFileSync(join(FIXTURES, `${title}.shape`), "utf8"),
  camera,
});

/** What is pictured, each from one place that does not move: the fitted view
 *  would follow a model's bounds, and these are to be compared across
 *  changes. */
const MODELS: Model[] = [
  upstream("Train", {
    position: { x: 3, y: 1.8, z: 2 },
    target: { x: 0, y: 0.55, z: 0 },
  }),
  upstream("Cog", {
    position: { x: 1.2, y: 1.05, z: 2.55 },
    target: { x: 0, y: 0, z: 0 },
  }),
  upstream("Fillet", {
    position: { x: 1.2, y: 0.85, z: 2.3 },
    target: { x: 0, y: -0.2, z: 0 },
  }),
  {
    name: "comparison",
    title: STUDIO_COMPARISON.title,
    script: STUDIO_COMPARISON.script,
    camera: STUDIO_COMPARISON.camera,
  },
];

// In-page code is text throughout: tsx would wrap a function passed to
// evaluate() in helpers (`__name`) the page does not have.

/** Two frames on: the view draws on the frame after something changed. */
const DRAWN =
  "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))";
/** The model is up, or the view said why it is not. */
const SHOWN =
  'document.body.dataset.shown !== undefined || document.querySelector("#notice.bad") !== null';
const STATE = `({
  shown: document.body.dataset.shown ?? null,
  pressed: document.getElementById("light")?.getAttribute("aria-pressed") ?? null,
  bad: document.querySelector("#notice.bad")?.textContent ?? "",
})`;
/** Presses Studio light, and answers how long until the frame after was
 *  drawn: the switch itself and two frames of the display. */
const PRESS = `(async () => {
  const started = performance.now();
  document.getElementById("light").click();
  await ${DRAWN};
  return performance.now() - started;
})()`;
const GRAPHICS = `(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "no WebGL2";
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;
const DIFFER = `async ([left, right]) => {
  const load = (src) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = "data:image/png;base64," + src;
  });
  const pixels = (image) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height).data;
  };
  const [p, q] = (await Promise.all([load(left), load(right)])).map(pixels);
  if (p.length !== q.length) return 1;
  let differing = 0;
  for (let i = 0; i < p.length; i += 4)
    if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2] || p[i + 3] !== q[i + 3]) differing++;
  return differing / (p.length / 4);
}`;

interface State {
  shown: string | null;
  pressed: string | null;
  bad: string;
}

async function state(page: Page): Promise<State> {
  return (await page.evaluate(STATE)) as State;
}

/** The stage alone, as base64 PNG: the bar above it says the same thing in
 *  every picture but for the button pressed. */
async function picture(page: Page): Promise<string> {
  const stage = await page.$("#stage");
  if (!stage) throw new Error("the view has no stage");
  return stage.screenshot({ encoding: "base64" });
}

async function press(page: Page, to: "true" | "false"): Promise<number> {
  const took = (await page.evaluate(PRESS)) as number;
  const now = await state(page);
  if (now.bad) throw new Error(now.bad);
  if (now.pressed !== to)
    throw new Error(`Studio light is ${String(now.pressed)}, not ${to}`);
  return took;
}

interface Run {
  /** From opening the built view (a file) to the model's first frame. */
  firstMs: number;
  /** Default to studio, and back, each through the frame after. */
  studioMs: number;
  restoreMs: number;
  /** Share of pixels that differ, exactly: before and studio (the lights do
   *  something), before and after (0 when the default ones came back). */
  changed: number;
  unrestored: number;
  pictures: { before: string; studio: string; after: string };
}

async function run(
  browser: Awaited<ReturnType<typeof puppeteer.launch>>,
  address: string,
  model: Model,
): Promise<Run> {
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(TIMEOUT_MS);
    await page.setViewport(FRAME);
    await page.emulateMediaFeatures([
      { name: "prefers-color-scheme", value: "light" },
    ]);
    // As ChatGPT's bridge hands the view what the tool answered: no host to
    // speak the handshake, and the camera a host may send.
    const shape = {
      title: model.title,
      script: model.script,
      camera: model.camera,
    };
    await page.evaluateOnNewDocument(
      `window.openai = { toolResponseMetadata: { shape: ${JSON.stringify(shape)} } };`,
    );
    const started = Date.now();
    await page.goto(address, { waitUntil: "load" });
    await page.waitForFunction(SHOWN);
    await page.evaluate(DRAWN);
    const firstMs = Date.now() - started;
    const first = await state(page);
    if (first.shown === null)
      throw new Error(first.bad || "the model was not shown");
    if (first.pressed !== "false")
      throw new Error("the view did not start under its default lights");

    const before = await picture(page);
    const studioMs = await press(page, "true");
    const studio = await picture(page);
    const restoreMs = await press(page, "false");
    const after = await picture(page);
    const differ = async (left: string, right: string): Promise<number> =>
      (await page.evaluate(
        `(${DIFFER})(${JSON.stringify([left, right])})`,
      )) as number;
    return {
      firstMs,
      studioMs,
      restoreMs,
      changed: await differ(before, studio),
      unrestored: await differ(before, after),
      pictures: { before, studio, after },
    };
  } finally {
    await page.close();
  }
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};
const ms = (value: number): string => `${Math.round(value)} ms`;
const share = (value: number): string => `${(value * 100).toFixed(2)}%`;

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: "string", default: "3" },
    gpu: { type: "boolean", default: false },
  },
});
const runs = Number(options.runs);
if (positionals.length !== 1 || !Number.isInteger(runs) || runs < 1) {
  console.error(
    "usage: yarn tsx scripts/compare-lighting.ts <output directory> [--runs 3] [--gpu]",
  );
  process.exit(2);
}
const out = resolve(positionals[0]);

let viewBytes: number;
try {
  viewBytes = statSync(VIEW).size;
} catch {
  console.error(
    `${VIEW} is not built: run \`yarn build\` in packages/shapescript-mcp first`,
  );
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
let failed = false;
try {
  const probe = await browser.newPage();
  const graphics = (await probe.evaluate(GRAPHICS)) as string;
  await probe.close();
  const environment = {
    browser: await browser.version(),
    graphics,
    platform: `${process.platform} ${process.arch}`,
    node: process.version,
    frame: FRAME,
    viewBytes,
    runs,
  };
  console.log(
    `${environment.browser}, ${graphics}, ${environment.platform}, Node ${environment.node}`,
  );
  console.log(
    `view.html ${environment.viewBytes} bytes; frame ${FRAME.width} x ${FRAME.height}; median of ${runs} run(s)\n`,
  );
  console.log(
    "| Model | First display | Default → studio | Studio → default | Pixels changed by studio | Pixels not restored |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");

  const results = [];
  for (const model of MODELS) {
    const made: Run[] = [];
    for (let at = 0; at < runs; at++)
      made.push(await run(browser, pathToFileURL(VIEW).href, model));
    for (const kind of ["before", "studio", "after"] as const)
      writeFileSync(
        join(out, `${model.name}-${kind}.png`),
        Buffer.from(made[0].pictures[kind], "base64"),
      );
    const result = {
      model: model.title,
      camera: model.camera,
      firstMs: median(made.map((one) => one.firstMs)),
      studioMs: median(made.map((one) => one.studioMs)),
      restoreMs: median(made.map((one) => one.restoreMs)),
      // The worst of the runs: one that did not restore is a failure.
      changed: Math.min(...made.map((one) => one.changed)),
      unrestored: Math.max(...made.map((one) => one.unrestored)),
      runs: made.map(({ pictures: _pictures, ...numbers }) => numbers),
    };
    results.push(result);
    const restored = result.unrestored === 0;
    const lit = result.changed > 0;
    if (!restored || !lit) failed = true;
    console.log(
      `| ${model.title} | ${ms(result.firstMs)} | ${ms(result.studioMs)} | ${ms(result.restoreMs)} | ${share(result.changed)}${lit ? "" : " ✗"} | ${share(result.unrestored)} ${restored ? "✓" : "✗"} |`,
    );
  }
  writeFileSync(
    join(out, "results.json"),
    `${JSON.stringify({ environment, results }, null, 2)}\n`,
  );
  console.log(`\nPictures and results.json: ${out}`);
} finally {
  await browser.close();
}
if (failed) {
  console.error(
    "A model did not look as before once back under the default lights, or the studio lights changed nothing.",
  );
  process.exit(1);
}
