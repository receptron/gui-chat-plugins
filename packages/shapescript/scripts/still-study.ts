// One scene as a still, three ways: what both viewers draw under the studio
// rig, the same scene path traced in the browser, and (with `--blender`)
// rendered by Blender's Cycles — the comparison PLAN.md's seventh phase asks
// for. For developers: nothing ships it, and it adds no dependency. The path
// tracer is not installed here: it is read from a directory of modules made
// elsewhere, which must hold three-gpu-pathtracer and the three-mesh-bvh it
// asks for (three itself is this package's).
//
//   yarn tsx scripts/still-study.ts <output directory> --modules <node_modules>
//       [--samples 16,64,256] [--blender] [--cycles-samples 256]
//       [--only studio,swatches,bottle] [--software]
//
// Three scenes: the lighting comparison (metal and paint from mirror to
// matte), "Chair and Material Swatches" (wood grain and the four presets) and
// "Perfume Bottle" (thick glass, noise, hammered brass). Each is staged once
// in a page (`still-study-page.ts`): the model, the fitted or fixed view, the
// studio rig's key light and its room. The tracers get what the viewers do
// not need: the room unrolled, a matte ground to take the shadow, and
// `opacity` below 1 as refraction. Cycles gets the model as its GLB.
//
// For each scene: the time of each picture; how far the viewers' picture and
// the traced one are from Cycles', over the model's own pixels; how far each
// traced picture is from the one with the most samples (its noise); and what
// of the model's materials each way draws. Then what the tracer would add to
// a page that already draws with three, and what Blender takes on a disk.
//
// Into the directory: `<scene>-viewer.png`, `<scene>-traced-<samples>.png`,
// `<scene>-cycles.png`, `<scene>-compare.png` (the three side by side) and
// `results.json`; with `--blender` also what Blender was handed.
//
// The browser's own graphics card by default: path tracing needs WebGPU,
// which Chromium's software GL (`--software`) does not have. There the
// viewers' picture is still made, and the script says what was not.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import puppeteer from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import { STUDIO_COMPARISON } from "../src/display/comparison";
import type { Picture, Staged, Traced, Viewed } from "./still-study-page";

const PACKAGE = join(import.meta.dirname, "..");
const PAGE = join(import.meta.dirname, "still-study-page.ts");
const BLENDER = join(import.meta.dirname, "still-study-blender.py");
const VIEW = join(PACKAGE, "..", "shapescript-mcp", "dist", "view.html");
const SIZE = { width: 960, height: 540 };
const TIMEOUT_MS = 900_000;

const sample = (name: string) =>
  samples.find((one) => one.name === name)?.args as {
    title: string;
    script: string;
  };
const SCENES = [
  { name: "studio", ...STUDIO_COMPARISON },
  { name: "swatches", ...sample("Material Presets"), camera: null },
  { name: "bottle", ...sample("Surface Noise"), camera: null },
];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    modules: { type: "string" },
    samples: { type: "string", default: "16,64,256" },
    blender: { type: "boolean", default: false },
    "cycles-samples": { type: "string", default: "256" },
    only: { type: "string" },
    software: { type: "boolean", default: false },
  },
});
const counts = options.samples.split(",").map(Number);
const cyclesSamples = Number(options["cycles-samples"]);
const scenes = SCENES.filter(
  (scene) => !options.only || options.only.split(",").includes(scene.name),
);
if (
  positionals.length !== 1 ||
  !options.modules ||
  scenes.length === 0 ||
  ![...counts, cyclesSamples].every((n) => Number.isInteger(n) && n > 0)
) {
  console.error(
    "usage: yarn tsx scripts/still-study.ts <output directory> --modules <node_modules> [--samples 16,64,256] [--blender] [--cycles-samples 256] [--only studio,swatches,bottle] [--software]",
  );
  process.exit(2);
}
const out = resolve(positionals[0] as string);
const modules = resolve(options.modules);
mkdirSync(out, { recursive: true });

/** One script from the sources and the modules handed in. three is this
 *  package's wherever it is asked for: two copies would not know each
 *  other's objects. */
async function bundle(entry: string | { code: string }): Promise<string> {
  const virtual = typeof entry === "string" ? undefined : "virtual:still-study";
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    resolve: {
      alias: {
        "three-gpu-pathtracer/webgpu": join(
          modules,
          "three-gpu-pathtracer/src/webgpu/index.js",
        ),
      },
      dedupe: ["three"],
    },
    plugins: virtual
      ? [
          {
            name: "still-study-entry",
            resolveId: (id) => (id === virtual ? `\0${id}` : null),
            load: (id) =>
              id === `\0${virtual}` ? (entry as { code: string }).code : null,
          },
        ]
      : [],
    build: {
      write: false,
      rolldownOptions: {
        input: virtual ?? (entry as string),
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

/** How far two pictures are apart, of 255: the mean over the colour channels
 *  of the pixels `cover` is white in (all of them without one), and the
 *  root of the mean square. */
function apart(a: Picture, b: Picture, cover?: Picture) {
  const [from, to] = [a, b].map((one) => Buffer.from(one.rgba, "base64"));
  const mask = cover && Buffer.from(cover.rgba, "base64");
  let sum = 0;
  let squares = 0;
  let channels = 0;
  for (let at = 0; at < from.length; at += 4) {
    if (mask && (mask[at] as number) < 128) continue;
    for (let channel = 0; channel < 3; channel++) {
      const by = (from[at + channel] as number) - (to[at + channel] as number);
      sum += Math.abs(by);
      squares += by * by;
      channels++;
    }
  }
  return { mean: sum / channels, rms: Math.sqrt(squares / channels) };
}

const save = (name: string, png: string): void =>
  writeFileSync(join(out, name), Buffer.from(png, "base64"));
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(2)} MB`;
const sized = (code: string) => ({
  bytes: Buffer.byteLength(code),
  gzip: gzipSync(code).length,
});

interface Cycles {
  blender: string;
  device: string;
  denoised: boolean;
  viewTransform: string;
  refracting: number;
  stageMs: number;
  renderMs: number;
  moduleBytes: number;
  /** The whole command, with starting Python and loading Blender. */
  wallMs: number;
}

/** Hands Blender the staged scene and returns what it said, with its
 *  picture written beside the others. */
function cycles(name: string, staged: Staged): Cycles {
  writeFileSync(join(out, `${name}.glb`), Buffer.from(staged.glb, "base64"));
  writeFileSync(
    join(out, `${name}-room.f32`),
    Buffer.from(staged.room.floats, "base64"),
  );
  writeFileSync(
    join(out, `${name}.json`),
    JSON.stringify({
      ...staged,
      glb: `${name}.glb`,
      room: { ...staged.room, floats: `${name}-room.f32` },
      samples: cyclesSamples,
      picture: `${name}-cycles.png`,
    }),
  );
  const from = Date.now();
  const said = execFileSync(
    "uv",
    [
      ..."run --isolated --no-project --python 3.11 --with bpy==4.5.3 python".split(
        " ",
      ),
      BLENDER,
      join(out, `${name}.json`),
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const line = said.split("\n").find((one) => one.startsWith("still-study "));
  if (!line) throw new Error(`Blender said nothing of ${name}`);
  return {
    ...JSON.parse(line.slice("still-study ".length)),
    wallMs: Date.now() - from,
  };
}

const page = await bundle(PAGE);
// What the tracer adds to a page that already draws with three.
const DRAWS =
  'import { WebGLRenderer } from "three"; globalThis.kept = [WebGLRenderer];';
const TRACES = `${DRAWS}
import { WebGPURenderer } from "three/webgpu";
import { WebGPUPathTracer } from "three-gpu-pathtracer/webgpu";
globalThis.kept.push(WebGPURenderer, WebGPUPathTracer);`;
const [draws, traces] = [
  sized(await bundle({ code: DRAWS })),
  sized(await bundle({ code: TRACES })),
];

const browser = await puppeteer.launch({
  headless: true,
  args: options.software
    ? ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"]
    : ["--enable-unsafe-webgpu"],
});
const results = [];
try {
  for (const scene of scenes) {
    const tab = await browser.newPage();
    tab.setDefaultTimeout(TIMEOUT_MS);
    await tab.setViewport({ ...SIZE, deviceScaleFactor: 1 });
    // WebGPU is only in a secure context, which a page of no address is
    // not: this one is answered here, at an address nothing listens on.
    await tab.setRequestInterception(true);
    tab.on("request", (request) =>
      request.respond({
        contentType: "text/html",
        body: "<!doctype html><body style='margin:0'></body>",
      }),
    );
    await tab.goto("http://localhost/");
    await tab.addScriptTag({ content: page, type: "module" });
    await tab.waitForFunction("window.study !== undefined");
    // In-page code is text: tsx would wrap a function passed to evaluate()
    // in helpers the page does not have.
    const ask = <T>(call: string): Promise<T> =>
      tab.evaluate(`window.study.${call}`) as Promise<T>;
    const staged = await ask<Staged>(
      `open(${JSON.stringify(scene.script)}, ${JSON.stringify(SIZE)}, ${JSON.stringify(scene.camera)})`,
    );
    const viewed = await ask<Viewed>("view()");
    save(`${scene.name}-viewer.png`, viewed.picture.png);
    let traced: Traced | null = null;
    let untraced: string | undefined;
    try {
      traced = await ask<Traced>(`trace(${JSON.stringify(counts)})`);
      for (const step of traced.steps)
        save(`${scene.name}-traced-${step.samples}.png`, step.picture.png);
    } catch (error) {
      untraced = String((error as Error).message).split("\n")[0];
    }
    let rendered: (Cycles & { picture: Picture }) | null = null;
    if (options.blender) {
      const told = cycles(scene.name, staged);
      const png = readFileSync(join(out, `${scene.name}-cycles.png`));
      const picture = await ask<Picture>(
        `decode(${JSON.stringify(png.toString("base64"))})`,
      );
      rendered = { ...told, picture };
    }
    const last = traced?.steps.at(-1);
    const side = [viewed.picture, last?.picture, rendered?.picture]
      .filter((one) => one !== undefined)
      .map((one) => one.png);
    save(
      `${scene.name}-compare.png`,
      await ask<string>(`sheet(${JSON.stringify(side)})`),
    );
    await tab.close();

    const { glb: _glb, room: _room, ...stage } = staged;
    const { picture: _picture, ...told } = rendered ?? { picture: null };
    results.push({
      scene: scene.name,
      title: scene.title,
      ...stage,
      glbBytes: Buffer.from(staged.glb, "base64").length,
      viewer: { firstMs: viewed.firstMs, frameMs: viewed.frameMs },
      traced: traced && {
        graphics: traced.graphics,
        steps: traced.steps.map((step) => ({
          samples: step.samples,
          ms: step.ms,
          // Its noise: how far it is from the picture with the most samples.
          fromLast: apart(step.picture, (last as typeof step).picture),
        })),
      },
      untraced,
      cycles: rendered && told,
      // Over the model's own pixels: the ground is not the viewers' to draw.
      fromCycles: rendered && {
        viewer: apart(viewed.picture, rendered.picture, viewed.cover),
        traced: last && apart(last.picture, rendered.picture, viewed.cover),
      },
      viewerFromTraced:
        last && apart(viewed.picture, last.picture, viewed.cover),
    });
  }

  const environment = {
    browser: await browser.version(),
    platform: `${process.platform} ${process.arch}`,
    node: process.version,
    size: SIZE,
    cyclesSamples,
  };
  let viewBytes: number | null = null;
  try {
    viewBytes = statSync(VIEW).size;
  } catch {
    // Not built: the tracer's size is given without it.
  }
  const size = {
    drawing: draws,
    tracing: traces,
    added: {
      bytes: traces.bytes - draws.bytes,
      gzip: traces.gzip - draws.gzip,
    },
    viewBytes,
    blenderBytes: results.find((one) => one.cycles)?.cycles?.moduleBytes,
  };
  writeFileSync(
    join(out, "results.json"),
    `${JSON.stringify({ environment, size, results }, null, 2)}\n`,
  );

  console.log(
    `${environment.browser}, ${environment.platform}, Node ${environment.node}; pictures of ${SIZE.width} x ${SIZE.height}\n`,
  );
  console.log(
    "| Scene | Triangles | Materials (grain, noise, blended) | Viewer: first frame, a frame | Traced: samples → time (noise) | Cycles: render, whole command |",
  );
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const one of results) {
    const { all, grain, noise, blended } = one.materials;
    const steps = one.traced?.steps.map(
      (step) =>
        `${step.samples} → ${seconds(step.ms)} (${step.fromLast.rms.toFixed(1)})`,
    );
    console.log(
      `| ${one.title} | ${one.triangles.toLocaleString("en-US")} | ${all} (${grain}, ${noise}, ${blended}) | ${one.viewer.firstMs.toFixed(0)} ms, ${one.viewer.frameMs.toFixed(1)} ms | ${steps?.join("; ") ?? `not traced: ${one.untraced}`} | ${one.cycles ? `${seconds(one.cycles.renderMs)}, ${seconds(one.cycles.wallMs)}` : "–"} |`,
    );
  }
  console.log(
    "\n| Scene | Viewer from Cycles (mean, rms of 255) | Traced from Cycles | Viewer from traced |",
  );
  console.log("| --- | --- | --- | --- |");
  const pair = (by?: { mean: number; rms: number } | null): string =>
    by ? `${by.mean.toFixed(1)}, ${by.rms.toFixed(1)}` : "–";
  for (const one of results)
    console.log(
      `| ${one.title} | ${pair(one.fromCycles?.viewer)} | ${pair(one.fromCycles?.traced)} | ${pair(one.viewerFromTraced)} |`,
    );
  const told = results.find((one) => one.cycles)?.cycles;
  if (told)
    console.log(
      `\nBlender ${told.blender}, Cycles on ${told.device}, ${cyclesSamples} samples${told.denoised ? ", denoised" : ""}, ${told.viewTransform}`,
    );
  const graphics = results.find((one) => one.traced)?.traced?.graphics;
  if (graphics) console.log(`Traced on ${graphics}`);
  console.log(
    `\nThe tracer, to a page that draws with three: +${mb(size.added.bytes)} (gzip +${mb(size.added.gzip)}), from ${mb(draws.bytes)} to ${mb(traces.bytes)}${viewBytes ? `; the MCP view is ${mb(viewBytes)}` : ""}`,
  );
  if (size.blenderBytes)
    console.log(`Blender's module on the disk: ${mb(size.blenderBytes)}`);
} finally {
  await browser.close();
}
