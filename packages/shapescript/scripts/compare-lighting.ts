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
// on nothing), `<model>-<view>-fitted.png` (the same with no viewpoint given:
// the view each opens a model with, which is its script's own `camera` for
// Train and Cog and the fitted view for the others),
// `<model>-<view>-fitted-no-camera.png` (Train and Cog with the `camera`
// block commented out: fitted) and `results.json`. On the terminal: a table
// of the timings, each the median of the runs, one of how the two views frame
// each model from its fixed viewpoint, and one of how they frame it when no
// viewpoint is given.
//
// Each run opens the view in a page of its own, so every first display and
// every switch to the studio lights is a cold one. Going back to the default
// lights must give the picture there was before, pixel for pixel, and the
// model must cover the same pixels of the same stage in both views: from the
// fixed viewpoint, which each view is given as a host's (so the script's
// camera must not move it, nor lend it its angle of view: Train's and Cog's
// cameras are seen through 60°, a host's viewpoint through the viewers' own
// 50°), and with no viewpoint given.
// That view, turned by a drag, must change, and Reset must then give it back,
// pixel for pixel (in the Vue View, saving the camera the drag left and
// dropping it again): back to the script's camera where the script has one.
// A script with a camera must be framed differently from the same script
// without it, which both views must still fit alike.
//
// A script's own `light` blocks are pictured on the comparison scene, a set
// for each kind (`lights-<set>-<view>-before.png`, `-studio.png`,
// `-after.png`): each set must change the picture, the studio lights must
// give the very picture they give the scene with no lights of its own, and
// going back must give the script's lights again, pixel for pixel. Where any
// of these fails, the script says so and exits 1.
//
// The Vue View is `dist/vue.js` as a host mounts it — given a runtime at
// PLUGIN_RUNTIME_KEY, the model as its result, the viewpoint as the one a host
// names (`viewState.initialCamera`), and each result it emits given back to it — in a page
// bundled in memory, its stage made the size of the MCP view's. Its grid is
// on, as it opens; the outlines are taken with the grid off.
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
  /** Where it is seen from; none for the view's own fitted view. */
  camera?: Viewpoint;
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

/** `light` blocks to put before the comparison scene, a set for each kind of
 *  light and one of several together: what a script's own lights do in each
 *  view, and that the studio lights take their place and give them back. */
const LIGHT_SETS: Array<{ name: string; blocks: string }> = [
  { name: "ambient", blocks: "light {\n    color 0.2 0.3 0.6 0.5\n}\n" },
  {
    name: "directional",
    blocks: "light {\n    orientation 0 0.25 0.2\n    color 1 0.85 0.7\n}\n",
  },
  { name: "point", blocks: "light {\n    position 0 3 3\n}\n" },
  {
    name: "spot",
    blocks:
      "light {\n    position 0 6 1\n    orientation 0 0 0.5\n    spread 0.3\n    penumbra 0.3\n}\n",
  },
  {
    name: "several",
    blocks:
      "light {\n    color 0.15\n}\nlight {\n    orientation 0 0.25 0.2\n    color 1 0.85 0.7 0.6\n}\nlight {\n    position 0 6 1\n    orientation 0 0 0.5\n    spread 0.3\n    color #88aaff\n}\n",
  },
];

/** A script with its `camera` block commented out, or undefined for one that
 *  has none. */
const uncamera = (script: string): string | undefined => {
  const without = script.replace(/^camera \{[^}]*\}$/m, (block) =>
    block.replace(/^/gm, "// "),
  );
  return without === script ? undefined : without;
};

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
  /** Selector of the button that resets the view. */
  reset: string;
  /** In-page: true once the model is up. */
  shown: string;
  /** In-page: true while the view keeps a camera the user left, where the
   *  view keeps one. */
  saved?: string;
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
  reset: "#reset",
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
 *  with the viewpoint as the host's (`viewState.initialCamera`, what the MCP
 *  view's `_meta.shape.camera` is), where there is one. A result the View
 *  emits is the one it is then given, as a host keeps it. */
const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(VUE_VIEW.replaceAll("\\", "/"))};
const { title, script, camera } = window.shape;
const selectedResult = ref({
  uuid: "compare-lighting",
  toolName: "presentShapeScript",
  message: "",
  title,
  data: { script },
  viewState: camera ? { initialCamera: camera } : {},
});
window.savedCamera = () => selectedResult.value.viewState?.cameraState ?? null;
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
      rolldownOptions: {
        input: VUE_ENTRY,
        external: ["manifold-3d"],
        // (The synthesizer is a module of its own otherwise.)
        output: { codeSplitting: false },
      },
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
  reset: '[data-testid="shapescript-reset-camera"]',
  shown: `document.querySelector(${JSON.stringify(`${VIEWPORT} canvas`)}) !== null`,
  saved: "window.savedCamera() !== null",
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

interface Fit {
  /** The stage's size, in CSS pixels. */
  stage: Size;
  /** Share of pixels that differ, exactly: the fitted view and the same view
   *  after a drag (the turn is the user's to make), the fitted view and the
   *  view after Reset (0 when the fit came back). */
  turned: number;
  unreset: number;
  /** The model alone, as the view opens it with no viewpoint given. */
  outline: string;
}

/** How long a turn is left to settle where the view saves nothing to wait
 *  for: Reset is pressed with whatever is left of it. */
const TURN_MS = 400;

/** Opens the view on a model with no viewpoint, turns it by a drag, and
 *  resets it. */
async function fit(
  browser: Awaited<ReturnType<typeof puppeteer.launch>>,
  viewer: Viewer,
  model: Model,
  stage?: Size,
): Promise<Fit> {
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(TIMEOUT_MS);
    await page.setViewport(FRAME);
    await page.emulateMediaFeatures([
      { name: "prefers-color-scheme", value: "light" },
    ]);
    await viewer.open(page, { ...model, camera: undefined }, stage);
    await page.waitForFunction(
      `${viewer.shown} || ${find(viewer.bad)} !== null`,
    );
    const first = await state(page, viewer);
    if (first.bad || !first.shown)
      throw new Error(first.bad || "the model was not shown");
    if (viewer.grid) await page.evaluate(click(viewer.grid));
    await page.addStyleTag({
      content: "*, *::before, *::after { background: transparent !important; }",
    });
    await page.evaluate(DRAWN);
    const outline = await picture(page, viewer, true);
    const saved = async (): Promise<boolean> =>
      viewer.saved ? ((await page.evaluate(viewer.saved)) as boolean) : false;
    if (await saved())
      throw new Error("the view saved a camera nobody turned it to");

    const frame = await (await page.$(viewer.stage))?.boundingBox();
    if (!frame) throw new Error("the view has no stage");
    const from = {
      x: frame.x + frame.width / 2,
      y: frame.y + frame.height / 2,
    };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 140, from.y + 50, { steps: 8 });
    await page.mouse.up();
    // The View saves the camera the user left, once it has stood still.
    if (viewer.saved) await page.waitForFunction(viewer.saved);
    else await new Promise((done) => setTimeout(done, TURN_MS));
    await page.evaluate(DRAWN);
    const turned = await picture(page, viewer, true);

    await page.evaluate(click(viewer.reset));
    await page.evaluate(DRAWN);
    if (await saved())
      throw new Error("Reset left the saved camera with the result");
    const back = await picture(page, viewer, true);
    const differ = async (left: string, right: string): Promise<number> =>
      (await page.evaluate(
        `(${DIFFER})(${JSON.stringify([left, right])})`,
      )) as number;
    return {
      stage: (await page.evaluate(
        `(({ clientWidth, clientHeight }) => ({ width: clientWidth, height: clientHeight }))(${find(viewer.stage)})`,
      )) as Size,
      turned: await differ(outline, turned),
      unreset: await differ(outline, back),
      outline,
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
  const fittings: string[] = [];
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

    // The same model with no viewpoint given: each view's own fitted view,
    // on a stage of the same size, then turned and reset.
    const fits = [];
    for (const viewer of [mcp, vue]) {
      const { outline, ...numbers } = await fit(browser, viewer, model, stage);
      writeFileSync(
        join(out, `${model.name}-${viewer.name}-fitted.png`),
        Buffer.from(outline, "base64"),
      );
      fits.push({ view: viewer.name, outline, ...numbers });
    }
    const fitted = (await bench.evaluate(
      `(${FRAMING})(${JSON.stringify(fits.map((one) => one.outline))})`,
    )) as { boxes: number[][]; apart: number };
    const alike =
      fitted.apart === 0 &&
      fits[0].stage.width === fits[1].stage.width &&
      fits[0].stage.height === fits[1].stage.height;
    const obeyed = fits.every((one) => one.turned > 0 && one.unreset === 0);
    if (!alike || !obeyed) failed = true;

    // A script with a `camera` of its own opened from that camera, above,
    // not fitted: the same script without the block is framed differently,
    // and alike in both views (the fitted view, as before cameras were read).
    // (The MCP view's stage is another height without the line that says
    // what of the camera was not used, so the two views are compared on that
    // stage, and the camera's effect is measured in the Vue View, whose stage
    // is whatever it is given.)
    const plain = uncamera(model.script);
    let scripted: { changed: number; plainApart: number } | undefined;
    if (plain !== undefined) {
      const bare = { ...model, script: plain };
      const inMcp = await fit(browser, mcp, bare);
      const inVue = await fit(browser, vue, bare, inMcp.stage);
      for (const [viewer, { outline }] of [
        [mcp, inMcp],
        [vue, inVue],
      ] as const)
        writeFileSync(
          join(out, `${model.name}-${viewer.name}-fitted-no-camera.png`),
          Buffer.from(outline, "base64"),
        );
      const plainApart = (
        (await bench.evaluate(
          `(${FRAMING})(${JSON.stringify([inMcp.outline, inVue.outline])})`,
        )) as { apart: number }
      ).apart;
      const onSameStage = await fit(browser, vue, bare, stage);
      const changed = (await bench.evaluate(
        `(${DIFFER})(${JSON.stringify([fits[1].outline, onSameStage.outline])})`,
      )) as number;
      scripted = { changed, plainApart };
      if (changed === 0 || plainApart !== 0) failed = true;
    }
    fittings.push(
      `| ${model.title} | ${scripted ? "its script's" : "fitted"} | ${fitted.boxes.map((box) => box.join(", ")).join(" | ")} | ${share(fitted.apart)} ${alike ? "✓" : "✗"} | ${fits.map((one) => `${share(one.turned)}${one.turned > 0 ? "" : " ✗"} | ${share(one.unreset)} ${one.unreset === 0 ? "✓" : "✗"}`).join(" | ")} | ${scripted ? `${share(scripted.changed)}${scripted.changed > 0 ? "" : " ✗"} | ${share(scripted.plainApart)} ${scripted.plainApart === 0 ? "✓" : "✗"}` : "– | –"} |`,
    );
    results.push({
      model: model.title,
      camera: model.camera,
      views,
      framing,
      fitted: {
        ...fitted,
        views: fits.map(({ outline: _outline, ...numbers }) => numbers),
        ...(scripted ? { scriptCamera: scripted } : {}),
      },
    });
  }
  // A script's own `light` blocks, on the comparison scene from its fixed
  // viewpoint: each set must change the picture the default lights give, the
  // studio lights must give the picture they give the scene without them
  // (they take the script's lights' place), and leaving them must give the
  // script's lights back, pixel for pixel.
  const lightings: string[] = [];
  const scriptLights = [];
  const scene: Model = {
    name: "lights-none",
    title: STUDIO_COMPARISON.title,
    script: STUDIO_COMPARISON.script,
    camera: STUDIO_COMPARISON.camera,
  };
  let lightStage: Size | undefined;
  for (const viewer of [mcp, vue]) {
    const unlit = await run(browser, viewer, scene, lightStage);
    lightStage ??= unlit.stage;
    const differ = async (left: string, right: string): Promise<number> =>
      (await bench.evaluate(
        `(${DIFFER})(${JSON.stringify([left, right])})`,
      )) as number;
    for (const set of LIGHT_SETS) {
      const lit = await run(
        browser,
        viewer,
        {
          ...scene,
          name: `lights-${set.name}`,
          script: set.blocks + scene.script,
        },
        lightStage,
      );
      for (const kind of ["before", "studio", "after"] as const)
        writeFileSync(
          join(out, `lights-${set.name}-${viewer.name}-${kind}.png`),
          Buffer.from(lit.pictures[kind], "base64"),
        );
      const one = {
        lights: set.name,
        view: viewer.name,
        stage: lit.stage,
        // The script's lights against the default ones alone.
        changed: await differ(unlit.pictures.before, lit.pictures.before),
        // The studio lights against the script's.
        studioChanged: lit.changed,
        unrestored: lit.unrestored,
        // The studio lights with the script's lights against without.
        studioApart: await differ(unlit.pictures.studio, lit.pictures.studio),
      };
      scriptLights.push(one);
      const good =
        one.changed > 0 &&
        one.studioChanged > 0 &&
        one.unrestored === 0 &&
        one.studioApart === 0;
      if (!good) failed = true;
      lightings.push(
        `| ${set.name} | ${viewer.name} | ${share(one.changed)}${one.changed > 0 ? "" : " ✗"} | ${share(one.studioChanged)}${one.studioChanged > 0 ? "" : " ✗"} | ${share(one.studioApart)} ${one.studioApart === 0 ? "✓" : "✗"} | ${share(one.unrestored)} ${one.unrestored === 0 ? "✓" : "✗"} |`,
      );
    }
  }

  console.log(
    "\n| Model | MCP stage | Vue stage | MCP model box | Vue model box | Pixels framed differently |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const line of framings) console.log(line);
  console.log(
    "\n| Model, no viewpoint given | Opens from | MCP model box | Vue model box | Pixels framed differently | MCP: changed by a drag | MCP: not restored by Reset | Vue: changed by a drag | Vue: not restored by Reset | Pixels changed by taking the camera out (Vue) | Without it: pixels framed differently |",
  );
  console.log(
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const line of fittings) console.log(line);
  console.log(
    "\n| Script lights (comparison scene) | View | Pixels changed by the script's lights | Pixels changed by studio | Studio: pixels unlike the scene without them | Pixels not restored |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const line of lightings) console.log(line);
  writeFileSync(
    join(out, "results.json"),
    `${JSON.stringify({ environment, results, scriptLights }, null, 2)}\n`,
  );
  console.log(`\nPictures and results.json: ${out}`);
} finally {
  await browser.close();
}
if (failed) {
  console.error(
    "A model did not look as before once back under the default lights, the studio lights changed nothing, the two views framed a model differently (from its fixed viewpoint, from its script's camera or fitted), a drag did not turn a view nobody had turned, Reset did not give that view back, a script's camera changed nothing, or a script's lights changed nothing, showed under the studio lights or did not come back after them.",
  );
  process.exit(1);
}
