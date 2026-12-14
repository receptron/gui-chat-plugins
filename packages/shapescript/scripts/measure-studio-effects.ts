// Measure what each part of the studio lights does and costs, one at a time,
// and try ambient occlusion beside them — the measurements PLAN.md's first
// phase asks for. For developers: nothing ships it, and the ambient occlusion
// is in this experiment's page alone (`studio-effects-page.ts`), made of
// Three.js's own post-processing; neither viewer has it. Needs Puppeteer's
// Chromium, and no build: the page is bundled from the sources, in memory.
//
//   yarn tsx scripts/measure-studio-effects.ts <output directory> [--runs 3] [--frames 90] [--gpu]
//
// Each model of `compare-lighting.ts` (Train, Cog, Fillet, the comparison
// scene) is drawn from its fixed viewpoint on a canvas made as both viewers
// make theirs, under the lights both share, in each of these ways:
//
//   default            the default lights
//   studio             the studio lights, whole
//   no-tone-mapping    the studio lights without tone mapping
//   no-ground-shadow   … without the ground and its shadow
//   hard-shadow        … with the shadow's edge not blurred
//   composer           the studio lights through the post-processing chain,
//                      with no effect in it
//   ao                 the same chain with the ambient occlusion pass
//
// For each: the time through its first frame (shaders, maps, targets), and
// the time of each frame of one turn of the camera about the model, every
// frame finished before the next is begun. Each run is a page of its own, so
// every first frame is a cold one; a time is the median of the runs.
//
// Into the directory: `<model>-<way>.png` (the picture from the fixed
// viewpoint on a light ground), `<model>-ao-occlusion.png` (the occlusion
// alone) and `results.json`. On the terminal: the timings; how each way's
// picture differs from the studio's (the default's and the studio's from the
// default) in pixels, in alpha and in brightness; and what the chain and the
// AO pass add to a bundle that already holds three.
//
// The default lights are drawn again last: the picture must be the first
// one, pixel for pixel, or the script exits 1.
//
// Chromium's software GL (SwiftShader) by default: the pictures are then the
// same from one machine to another, and the timings are a software
// renderer's, which is what a machine without a graphics card has. `--gpu`
// leaves Chromium its own choice; those timings are the machine's.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import puppeteer from "puppeteer";
import { build } from "vite";
import { STUDIO_COMPARISON, type Viewpoint } from "../src/display/comparison";
import type { Difference, Measured, Variant } from "./studio-effects-page";

const PACKAGE = join(import.meta.dirname, "..");
const PAGE = join(import.meta.dirname, "studio-effects-page.ts");
const VIEW = join(PACKAGE, "..", "shapescript-mcp", "dist", "view.html");
const FIXTURES = join(PACKAGE, "test", "fixtures", "upstream-examples");
/** The MCP view's stage in the frame `compare-lighting.ts` shows it in, at
 *  one device pixel to a CSS pixel. */
const STAGE = { width: 800, height: 441 };
const TIMEOUT_MS = 300_000;
const POSTPROCESSING = "three/examples/jsm/postprocessing";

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

/** The models and viewpoints of `compare-lighting.ts`. */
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

/** The ways a model is drawn, and the way each is compared with. */
const VARIANTS: Array<Variant & { against: string }> = [
  { name: "default", mode: "default", against: "default" },
  { name: "studio", mode: "studio", against: "default" },
  {
    name: "no-tone-mapping",
    mode: "studio",
    settings: { toneMapping: false },
    against: "studio",
  },
  {
    name: "no-ground-shadow",
    mode: "studio",
    settings: { groundShadow: false },
    against: "studio",
  },
  {
    name: "hard-shadow",
    mode: "studio",
    settings: { shadowRadius: 0 },
    against: "studio",
  },
  { name: "composer", mode: "studio", post: "composer", against: "studio" },
  // Against the chain it is added to: what the occlusion alone does.
  { name: "ao", mode: "studio", post: "ao", against: "composer" },
];
/** The default lights again, after everything: compared, not listed. */
const AGAIN = "default-again";

/** A module bundled in memory, minified as a build is. */
async function bundle(
  entry: string | { name: string; code: string },
  external: Array<string | RegExp>,
): Promise<string> {
  const virtual = typeof entry === "string" ? undefined : entry;
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: virtual
      ? [
          {
            name: "measure-studio-effects-entry",
            resolveId: (id) => (id === virtual.name ? `\0${id}` : null),
            load: (id) => (id === `\0${virtual.name}` ? virtual.code : null),
          },
        ]
      : [],
    build: {
      write: false,
      rolldownOptions: { input: virtual?.name ?? (entry as string), external },
    },
  });
  const chunks = [made]
    .flat()
    .flatMap((one) => ("output" in one ? one.output : []))
    .filter((one) => one.type === "chunk");
  if (chunks.length !== 1)
    throw new Error(`the bundle is ${chunks.length} modules, not one`);
  return chunks[0].code;
}

/** What a viewer's bundle would grow by: the passes alone, three left out
 *  (both viewers hold it already). */
async function added(
  passes: string[],
): Promise<{ bytes: number; gzip: number }> {
  const code = await bundle(
    {
      name: "virtual:passes",
      // Kept on the page, so that nothing of them is shaken out as unused.
      code: `${passes
        .map(
          (pass) => `import { ${pass} } from "${POSTPROCESSING}/${pass}.js";`,
        )
        .join("\n")}\nglobalThis.passes = { ${passes.join(", ")} };`,
    },
    [/^three$/],
  );
  return { bytes: code.length, gzip: gzipSync(code).length };
}

const GRAPHICS = `(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "no WebGL2";
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};
/** The frame time 95 frames in 100 are within. */
const p95 = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
};
const ms = (value: number): string =>
  `${value < 10 ? value.toFixed(2) : value.toFixed(1)} ms`;
const signed = (value: number, digits = 2): string =>
  `${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
const share = (value: number): string => `${(value * 100).toFixed(2)}%`;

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
    "usage: yarn tsx scripts/measure-studio-effects.ts <output directory> [--runs 3] [--frames 90] [--gpu]",
  );
  process.exit(2);
}
const out = resolve(positionals[0]);
mkdirSync(out, { recursive: true });

// `manifold-3d` is only imported by the printable STL export, which nothing
// here asks for.
const page = await bundle(PAGE, ["manifold-3d"]);
const size = {
  composer: await added(["EffectComposer", "RenderPass", "OutputPass"]),
  ao: await added(["EffectComposer", "RenderPass", "OutputPass", "GTAOPass"]),
  // What the MCP view is now, where it is built: the file a host is sent.
  viewHtml: ((): number | null => {
    try {
      return statSync(VIEW).size;
    } catch {
      return null;
    }
  })(),
};

const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
let failed = false;
try {
  // A page that only asks what draws, before any that is measured: the
  // browser's first WebGL context is made while its graphics process is
  // still starting, and a model opened in that one was not drawn at all.
  const bench = await browser.newPage();
  const graphics = (await bench.evaluate(GRAPHICS)) as string;
  await bench.close();
  const results = [];
  const timings: string[] = [];
  const pictures: string[] = [];
  for (const model of MODELS) {
    const made: Array<Record<string, Measured>> = [];
    let differences: Record<string, Difference> = {};
    let unrestored = 0;
    for (let at = 0; at < runs; at++) {
      const tab = await browser.newPage();
      try {
        tab.setDefaultTimeout(TIMEOUT_MS);
        await tab.setViewport({ ...STAGE, deviceScaleFactor: 1 });
        await tab.setContent("<!doctype html><body style='margin:0'></body>");
        await tab.addScriptTag({ content: page, type: "module" });
        await tab.waitForFunction("window.effects !== undefined");
        // In-page code is text: tsx would wrap a function passed to
        // evaluate() in helpers the page does not have.
        const drawnBy = (await tab.evaluate(
          `window.effects.open(${JSON.stringify({ script: model.script, camera: model.camera })}, ${JSON.stringify(STAGE)})`,
        )) as string;
        if (drawnBy !== graphics)
          throw new Error(`drawn by ${drawnBy}, not by ${graphics}`);
        const measure = async (variant: Variant): Promise<Measured> =>
          (await tab.evaluate(
            `window.effects.measure(${JSON.stringify(variant)}, ${frames}, ${JSON.stringify(variant.name)})`,
          )) as Measured;
        const compare = async (from: string, to: string): Promise<Difference> =>
          (await tab.evaluate(
            `window.effects.compare(${JSON.stringify(from)}, ${JSON.stringify(to)})`,
          )) as Difference;
        const run: Record<string, Measured> = {};
        for (const variant of VARIANTS)
          run[variant.name] = await measure(variant);
        await measure({ name: AGAIN, mode: "default" });
        made.push(run);
        // The pictures are the same from run to run under software GL; the
        // first run's are the ones kept, and compared.
        unrestored = Math.max(
          unrestored,
          (await compare("default", AGAIN)).changed,
        );
        if (at > 0) continue;
        for (const variant of VARIANTS) {
          differences[variant.name] = await compare(
            variant.against,
            variant.name,
          );
          writeFileSync(
            join(out, `${model.name}-${variant.name}.png`),
            Buffer.from(run[variant.name].picture, "base64"),
          );
        }
        if (run.ao.occlusion)
          writeFileSync(
            join(out, `${model.name}-ao-occlusion.png`),
            Buffer.from(run.ao.occlusion, "base64"),
          );
      } finally {
        await tab.close();
      }
    }
    if (unrestored !== 0) failed = true;
    const ways = VARIANTS.map((variant) => {
      const measured = made.map((run) => run[variant.name]);
      return {
        way: variant.name,
        against: variant.against,
        firstMs: median(measured.map((one) => one.firstMs)),
        frameMs: median(measured.map((one) => median(one.frameMs))),
        frameP95Ms: median(measured.map((one) => p95(one.frameMs))),
        difference: differences[variant.name],
        runs: measured.map((one) => ({
          firstMs: one.firstMs,
          frameMs: median(one.frameMs),
          frameP95Ms: p95(one.frameMs),
        })),
      };
    });
    const frameOf = (way: string): number =>
      ways.find((one) => one.way === way)?.frameMs ?? Number.NaN;
    for (const way of ways) {
      const base = frameOf(way.against);
      timings.push(
        `| ${model.title} | ${way.way} | ${ms(way.firstMs)} | ${ms(way.frameMs)} | ${ms(way.frameP95Ms)} | ${way.way === way.against ? "–" : `${signed(way.frameMs - base)} ms (×${(way.frameMs / base).toFixed(2)}) vs ${way.against}`} |`,
      );
      if (way.way === way.against) continue;
      const {
        changed,
        alphaChanged,
        alphaMost,
        coverChanged,
        brightness,
        brighter,
      } = way.difference;
      pictures.push(
        `| ${model.title} | ${way.way} | ${way.against} | ${share(changed)} | ${share(alphaChanged)} | ${alphaMost} | ${share(coverChanged)} | ${signed(brightness)} | ${share(brighter)} |`,
      );
    }
    results.push({
      model: model.title,
      camera: model.camera,
      unrestored,
      ways,
    });
    differences = {};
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
  console.log(
    "| Model | Drawn | Through the first frame | Frame in the turn (median) | Frame (95th percentile) | Frame against |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const line of timings) console.log(line);
  console.log(
    "\n| Model | Drawn | Against | Pixels changed | Pixels with another alpha | Largest alpha change (of 255) | Pixels covered in one only | Brightness (of 255) | Pixels brighter by over 16 |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const line of pictures) console.log(line);
  console.log(
    `\nAdded to a bundle that holds three, minified: the chain alone ${size.composer.bytes} bytes (${size.composer.gzip} gzipped); with the AO pass ${size.ao.bytes} bytes (${size.ao.gzip} gzipped)${size.viewHtml === null ? "" : `; the MCP view's view.html is ${size.viewHtml} bytes`}.`,
  );
  console.log(
    `Default lights after everything: ${failed ? "not the picture they first gave ✗" : "the picture they first gave, pixel for pixel ✓"}`,
  );
  writeFileSync(
    join(out, "results.json"),
    `${JSON.stringify({ environment, size, results }, null, 2)}\n`,
  );
  console.log(`\nPictures and results.json: ${out}`);
} finally {
  await browser.close();
}
if (failed) {
  console.error(
    "A model did not look as it first did under the default lights once every way had been drawn.",
  );
  process.exit(1);
}
