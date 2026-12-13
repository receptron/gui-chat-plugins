// Picture the built MCP view and the built Vue View under their default
// lights, under the studio lights, and under the default ones again, for each
// of a few models seen from a fixed place — the baseline PLAN.md's first phase
// compares against. For developers: nothing ships it. Needs Puppeteer's
// Chromium and both builds (`yarn build` in packages/shapescript-mcp and
// here).
//
//   yarn tsx scripts/compare-lighting.ts <output directory> [--runs 3] [--gpu]
//
// Into the directory, for `<view>` of `mcp` and `vue`:
// `<model>-<view>-before.png`, `-studio.png` and `-after.png` (the stage
// alone, from the first run), `<model>-<view>-outline.png` (the model alone,
// on nothing) and `results.json`. On the terminal: a table of the timings,
// each the median of the runs, and one of how the two views frame each model.
//
// Each run opens the view in a page of its own, so every first display and
// every switch to the studio lights is a cold one. Going back to the default
// lights must give the picture there was before, pixel for pixel, and the
// model must cover the same pixels of the same stage in both views: where
// either fails, the script says so and exits 1.
//
// The Vue View is `dist/vue.js` as a host mounts it — given a runtime at
// PLUGIN_RUNTIME_KEY, the model as its result and the viewpoint as the
// result's saved camera — in a page bundled in memory, its stage made the
// size of the MCP view's. Its grid is on, as it opens; the outline is taken
// with the grid off.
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
import { build } from "vite";
import { STUDIO_COMPARISON, type Viewpoint } from "../src/display/comparison";

const PACKAGE = join(import.meta.dirname, "..");
const VIEW = join(PACKAGE, "..", "shapescript-mcp", "dist", "view.html");
const VUE_VIEW = join(PACKAGE, "dist", "vue.js");
const VUE_STYLE = join(PACKAGE, "dist", "style.css");
const FIXTURES = join(PACKAGE, "test", "fixtures", "upstream-examples");
/** The frame the MCP view is shown in: the stand-in host's height, at one
 *  device pixel to a CSS pixel. */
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

interface Size {
  width: number;
  height: number;
}

/** One of the two views: where to find its parts, and how to open it. */
interface Viewer {
  name: "mcp" | "vue";
  /** Selectors: the stage pictured, the Studio light button, and what the
   *  view says when the model is not up. */
  stage: string;
  light: string;
  bad: string;
  /** In-page: true once the model is up. */
  shown: string;
  /** Selector of a grid to switch off for the outline, where there is one. */
  grid?: string;
  /** The size of what was built. */
  bytes: number;
  /** Opens the view on a model; `stage` is the size its stage is to have. */
  open(page: Page, model: Model, stage?: Size): Promise<void>;
}

const bytesOf = (path: string, toBuild: string): number => {
  try {
    return statSync(path).size;
  } catch {
    console.error(`${path} is not built: run \`yarn build\` in ${toBuild}`);
    process.exit(2);
  }
};

const mcp: Viewer = {
  name: "mcp",
  stage: "#stage",
  light: "#light",
  bad: "#notice.bad",
  shown: "document.body.dataset.shown !== undefined",
  bytes: bytesOf(VIEW, "packages/shapescript-mcp"),
  // As ChatGPT's bridge hands the view what the tool answered: no host to
  // speak the handshake, and the camera a host may send.
  async open(page, { title, script, camera }) {
    await page.evaluateOnNewDocument(
      `window.openai = { toolResponseMetadata: { shape: ${JSON.stringify({ title, script, camera })} } };`,
    );
    await page.goto(pathToFileURL(VIEW).href, { waitUntil: "load" });
  },
};

/** A host for the built Vue View, as text: the runtime a host provides (no
 *  file layer, so `dispatch` is never called), and the model as a result
 *  whose saved camera is the viewpoint. */
const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(VUE_VIEW.replaceAll("\\", "/"))};
const { title, script, camera } = window.shape;
const selectedResult = {
  toolName: "presentShapeScript",
  message: "",
  title,
  data: { script },
  viewState: { cameraState: camera },
};
createApp({ render: () => h(View, { selectedResult }) })
  .provide(PLUGIN_RUNTIME_KEY, {
    locale: ref("en"),
    dispatch: () => Promise.reject(new Error("no host")),
  })
  .mount("#app");
`;
const VUE_ENTRY = "virtual:compare-lighting";

/** The host and the View in one module, kept in memory. `manifold-3d` is only
 *  imported by the printable STL export, which nothing here asks for. */
async function bundleVueHost(): Promise<string> {
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: [
      {
        name: "compare-lighting-entry",
        resolveId: (id) => (id === VUE_ENTRY ? `\0${VUE_ENTRY}` : null),
        load: (id) => (id === `\0${VUE_ENTRY}` ? VUE_HOST : null),
      },
    ],
    build: {
      write: false,
      rolldownOptions: { input: VUE_ENTRY, external: ["manifold-3d"] },
    },
  });
  const chunks = [made]
    .flat()
    .flatMap((one) => ("output" in one ? one.output : []))
    .filter((one) => one.type === "chunk");
  if (chunks.length !== 1)
    throw new Error(`the Vue host built to ${chunks.length} modules, not one`);
  return chunks[0].code;
}

const VIEWPORT = '[data-testid="shapescript-viewport"]';
/** The View's border on either side of its viewport, in CSS pixels. */
const VUE_BORDER = 2;
bytesOf(VUE_STYLE, "packages/shapescript");
const vueStyle = readFileSync(VUE_STYLE, "utf8");
let vueHost = "";

const vue: Viewer = {
  name: "vue",
  stage: VIEWPORT,
  light: '[data-testid="shapescript-studio-lighting"]',
  bad: '[data-testid="shapescript-parse-error"]',
  shown: `document.querySelector(${JSON.stringify(`${VIEWPORT} canvas`)}) !== null`,
  grid: '[data-testid="shapescript-grid"]',
  bytes: bytesOf(VUE_VIEW, "packages/shapescript"),
  async open(page, { title, script, camera }, stage) {
    await page.setContent('<!doctype html><div id="app"></div>');
    // The pane a host gives the View, of a size that leaves its viewport the
    // other view's stage.
    const pane = stage
      ? `#app { width: ${stage.width + VUE_BORDER}px; }
         ${VIEWPORT} { flex: none !important; height: ${stage.height}px !important; }`
      : "";
    await page.addStyleTag({
      content: `${vueStyle}\nbody { margin: 0; }\n${pane}`,
    });
    await page.evaluate(
      `window.shape = ${JSON.stringify({ title, script, camera })};`,
    );
    await page.addScriptTag({ content: vueHost, type: "module" });
  },
};

// In-page code is text throughout: tsx would wrap a function passed to
// evaluate() in helpers (`__name`) the page does not have.

const find = (selector: string): string =>
  `document.querySelector(${JSON.stringify(selector)})`;
/** Two frames on: the views draw on the frame after something changed. */
const DRAWN =
  "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))";
/** Clicks something, and answers how long until the frame after was drawn:
 *  the click's own work and two frames of the display. */
const click = (selector: string): string => `(async () => {
  const started = performance.now();
  ${find(selector)}.click();
  await ${DRAWN};
  return performance.now() - started;
})()`;
const GRAPHICS = `(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "no WebGL2";
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;
/** A base64 PNG's pixels. */
const PIXELS = `(src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    resolve(context.getImageData(0, 0, image.width, image.height));
  };
  image.onerror = reject;
  image.src = "data:image/png;base64," + src;
})`;
/** The share of two pictures' pixels that differ, exactly. */
const DIFFER = `async (pictures) => {
  const [p, q] = (await Promise.all(pictures.map(${PIXELS}))).map((image) => image.data);
  if (p.length !== q.length) return 1;
  let differing = 0;
  for (let i = 0; i < p.length; i += 4)
    if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2] || p[i + 3] !== q[i + 3]) differing++;
  return differing / (p.length / 4);
}`;
/** Where the model is in each of two outlines (the box around the pixels more
 *  than half covered: left, top, right, bottom), and the share of pixels the
 *  model covers in one and not the other. */
const FRAMING = `async (outlines) => {
  const images = await Promise.all(outlines.map(${PIXELS}));
  const covered = (image, at) => image.data[at * 4 + 3] > 127;
  const box = (image) => {
    const found = [image.width, image.height, -1, -1];
    for (let at = 0; at < image.width * image.height; at++) {
      if (!covered(image, at)) continue;
      const x = at % image.width;
      const y = Math.floor(at / image.width);
      found[0] = Math.min(found[0], x);
      found[1] = Math.min(found[1], y);
      found[2] = Math.max(found[2], x);
      found[3] = Math.max(found[3], y);
    }
    return found;
  };
  const [left, right] = images;
  let apart = left.data.length === right.data.length ? 0 : left.width * left.height;
  if (apart === 0)
    for (let at = 0; at < left.width * left.height; at++)
      if (covered(left, at) !== covered(right, at)) apart++;
  return { boxes: images.map(box), apart: apart / (left.width * left.height) };
}`;

interface State {
  shown: boolean;
  pressed: string | null;
  bad: string;
}

async function state(page: Page, viewer: Viewer): Promise<State> {
  return (await page.evaluate(`({
    shown: ${viewer.shown},
    pressed: ${find(viewer.light)}?.getAttribute("aria-pressed") ?? null,
    bad: ${find(viewer.bad)}?.textContent ?? "",
  })`)) as State;
}

/** The stage alone, as base64 PNG: what is around it says the same thing in
 *  every picture but for the button pressed. */
async function picture(
  page: Page,
  viewer: Viewer,
  omitBackground = false,
): Promise<string> {
  const stage = await page.$(viewer.stage);
  if (!stage) throw new Error("the view has no stage");
  return stage.screenshot({ encoding: "base64", omitBackground });
}

/** Presses Studio light, and answers how long the switch took. */
async function press(
  page: Page,
  viewer: Viewer,
  to: "true" | "false",
): Promise<number> {
  const took = (await page.evaluate(click(viewer.light))) as number;
  const now = await state(page, viewer);
  if (now.bad) throw new Error(now.bad);
  if (now.pressed !== to)
    throw new Error(`Studio light is ${String(now.pressed)}, not ${to}`);
  return took;
}

interface Run {
  /** From opening the built view to the model's first frame: the MCP view
   *  from its file, the Vue View from the module in memory. */
  firstMs: number;
  /** Default to studio, and back, each through the frame after. */
  studioMs: number;
  restoreMs: number;
  /** Share of pixels that differ, exactly: before and studio (the lights do
   *  something), before and after (0 when the default ones came back). */
  changed: number;
  unrestored: number;
  /** The stage's size, in CSS pixels. */
  stage: Size;
  /** `outline` is the model alone under the default lights, with nothing
   *  behind it: every background made transparent, and no grid. */
  pictures: { before: string; studio: string; after: string; outline: string };
}

async function run(
  browser: Awaited<ReturnType<typeof puppeteer.launch>>,
  viewer: Viewer,
  model: Model,
  stage?: Size,
): Promise<Run> {
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(TIMEOUT_MS);
    await page.setViewport(FRAME);
    await page.emulateMediaFeatures([
      { name: "prefers-color-scheme", value: "light" },
    ]);
    const started = Date.now();
    await viewer.open(page, model, stage);
    await page.waitForFunction(
      `${viewer.shown} || ${find(viewer.bad)} !== null`,
    );
    await page.evaluate(DRAWN);
    const firstMs = Date.now() - started;
    const first = await state(page, viewer);
    if (first.bad || !first.shown)
      throw new Error(first.bad || "the model was not shown");
    if (first.pressed !== "false")
      throw new Error("the view did not start under its default lights");

    const before = await picture(page, viewer);
    const studioMs = await press(page, viewer, "true");
    const studio = await picture(page, viewer);
    const restoreMs = await press(page, viewer, "false");
    const after = await picture(page, viewer);
    const differ = async (left: string, right: string): Promise<number> =>
      (await page.evaluate(
        `(${DIFFER})(${JSON.stringify([left, right])})`,
      )) as number;
    const changed = await differ(before, studio);
    const unrestored = await differ(before, after);

    // Last, as it takes the view apart: both draw on a transparent canvas.
    if (viewer.grid) await page.evaluate(click(viewer.grid));
    await page.addStyleTag({
      content: "*, *::before, *::after { background: transparent !important; }",
    });
    await page.evaluate(DRAWN);
    const outline = await picture(page, viewer, true);
    return {
      firstMs,
      studioMs,
      restoreMs,
      changed,
      unrestored,
      stage: (await page.evaluate(
        `(({ clientWidth, clientHeight }) => ({ width: clientWidth, height: clientHeight }))(${find(viewer.stage)})`,
      )) as Size,
      pictures: { before, studio, after, outline },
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
mkdirSync(out, { recursive: true });
vueHost = await bundleVueHost();

const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
let failed = false;
try {
  // Kept open: the two views' outlines are compared in it.
  const bench = await browser.newPage();
  const graphics = (await bench.evaluate(GRAPHICS)) as string;
  const environment = {
    browser: await browser.version(),
    graphics,
    platform: `${process.platform} ${process.arch}`,
    node: process.version,
    frame: FRAME,
    viewBytes: mcp.bytes,
    vueViewBytes: vue.bytes,
    vueHostBytes: vueHost.length,
    runs,
  };
  console.log(
    `${environment.browser}, ${graphics}, ${environment.platform}, Node ${environment.node}`,
  );
  console.log(
    `view.html ${mcp.bytes} bytes; vue.js ${vue.bytes} bytes (${vueHost.length} with its host, vue and three); frame ${FRAME.width} x ${FRAME.height}; median of ${runs} run(s)\n`,
  );
  console.log(
    "| Model | View | First display | Default → studio | Studio → default | Pixels changed by studio | Pixels not restored |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- |");

  const results = [];
  const framings: string[] = [];
  for (const model of MODELS) {
    const outlines: string[] = [];
    const views = [];
    let stage: Size | undefined;
    for (const viewer of [mcp, vue]) {
      const made: Run[] = [];
      // The Vue View's stage is made the size the MCP view's came out.
      for (let at = 0; at < runs; at++)
        made.push(await run(browser, viewer, model, stage));
      stage ??= made[0].stage;
      for (const [kind, data] of Object.entries(made[0].pictures))
        writeFileSync(
          join(out, `${model.name}-${viewer.name}-${kind}.png`),
          Buffer.from(data, "base64"),
        );
      outlines.push(made[0].pictures.outline);
      const view = {
        view: viewer.name,
        stage: made[0].stage,
        firstMs: median(made.map((one) => one.firstMs)),
        studioMs: median(made.map((one) => one.studioMs)),
        restoreMs: median(made.map((one) => one.restoreMs)),
        // The worst of the runs: one that did not restore is a failure.
        changed: Math.min(...made.map((one) => one.changed)),
        unrestored: Math.max(...made.map((one) => one.unrestored)),
        runs: made.map(({ pictures: _pictures, ...numbers }) => numbers),
      };
      views.push(view);
      const restored = view.unrestored === 0;
      const lit = view.changed > 0;
      if (!restored || !lit) failed = true;
      console.log(
        `| ${model.title} | ${viewer.name} | ${ms(view.firstMs)} | ${ms(view.studioMs)} | ${ms(view.restoreMs)} | ${share(view.changed)}${lit ? "" : " ✗"} | ${share(view.unrestored)} ${restored ? "✓" : "✗"} |`,
      );
    }
    const framing = (await bench.evaluate(
      `(${FRAMING})(${JSON.stringify(outlines)})`,
    )) as { boxes: number[][]; apart: number };
    const sizes = views.map(
      ({ stage: size }) => `${size.width} x ${size.height}`,
    );
    const same = framing.apart === 0 && sizes[0] === sizes[1];
    if (!same) failed = true;
    framings.push(
      `| ${model.title} | ${sizes.join(" | ")} | ${framing.boxes.map((box) => box.join(", ")).join(" | ")} | ${share(framing.apart)} ${same ? "✓" : "✗"} |`,
    );
    results.push({
      model: model.title,
      camera: model.camera,
      views,
      framing,
    });
  }
  console.log(
    "\n| Model | MCP stage | Vue stage | MCP model box | Vue model box | Pixels framed differently |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const line of framings) console.log(line);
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
    "A model did not look as before once back under the default lights, the studio lights changed nothing, or the two views framed a model differently.",
  );
  process.exit(1);
}
