// What the walking robot sample costs, and pictures of its stride. For
// developers: nothing ships it. Needs Puppeteer's Chromium.
//
//   yarn build && yarn tsx scripts/measure-skeleton.ts <output directory> [--gpu]
//     [--sample IK]
//
// `--sample` measures another sample with a skeleton, by its name.
//
// In Node: the time to parse and build it, a seek and a seek with the world
// matrices, its objects, bones and tracks, and its GLB with the animation.
// In Chrome (the sources bundled here, and the model drawn as both viewers
// draw it, by `createModelDisplay`, on a canvas of 1600 x 1000):
// the build, a seek, and a frame while it plays, each a median of many. A
// frame ends with a `readPixels`, so the GPU's part of it is in the number.
// `--gpu` draws with the machine's GPU; without it, SwiftShader does.
//
// Into the directory: `stride-<time>.png`, the viewer still at eight times
// of a stride and four of the round, and `results.json`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import puppeteer from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import { shapeScriptToGlb } from "../src/export/glb";
import { executeRenderShapeScript } from "../src/render/tool";
import { animationOf, poseModel, seekPose } from "../src/shapescript/pose";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

const PACKAGE = join(import.meta.dirname, "..");
const { values: options, positionals } = parseArgs({
  options: {
    gpu: { type: "boolean", default: false },
    sample: { type: "string", default: "Skeleton" },
  },
  allowPositionals: true,
});
const out = resolve(positionals[0] ?? "skeleton-check");
mkdirSync(out, { recursive: true });

const sample = samples.find((each) => each.name === options.sample);
if (!sample) throw new Error(`no sample is named ${options.sample}`);
const { script } = sample.args as { script: string };

const median = (times: number[]): number =>
  [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0;
const timed = (count: number, run: (index: number) => void): number =>
  median(
    Array.from({ length: count }, (_, index) => {
      const from = performance.now();
      run(index);
      return performance.now() - from;
    }),
  );
const rounded = (ms: number): number => Number(ms.toFixed(4));

const model = astToThreeJS(parseShapeScript(script));
let objects = 0;
let meshes = 0;
model.traverse((object) => {
  objects += 1;
  if ("isMesh" in object) meshes += 1;
});
const node = {
  buildMs: rounded(timed(9, () => void astToThreeJS(parseShapeScript(script)))),
  seekMs: rounded(timed(2000, (i) => void seekPose(model, (i * 0.37) % 8))),
  poseMs: rounded(timed(500, (i) => void poseModel(model, (i * 0.37) % 8))),
  objects,
  meshes,
  bones: sceneInfoOf(model).skeletons?.[0]?.bones.length,
  tracks: animationOf(model)?.tracks.length,
  glbBytes: (await shapeScriptToGlb(script)).byteLength,
  glbAnimatedBytes: (await shapeScriptToGlb(script, { animation: true }))
    .byteLength,
};

const PAGE = `
import * as THREE from "three";
import { parseShapeScript } from ${JSON.stringify(join(PACKAGE, "src/shapescript/parser.ts"))};
import { astToThreeJS } from ${JSON.stringify(join(PACKAGE, "src/shapescript/toThreeJS.ts"))};
import { seekPose } from ${JSON.stringify(join(PACKAGE, "src/shapescript/pose.ts"))};
import { createModelDisplay } from ${JSON.stringify(join(PACKAGE, "src/display/instancing.ts"))};
const median = (all) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)];
window.measure = (script) => {
  const builds = [];
  let model;
  for (let i = 0; i < 9; i++) {
    const from = performance.now();
    model = astToThreeJS(parseShapeScript(script));
    builds.push(performance.now() - from);
  }
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(1600, 1000);
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1), new THREE.DirectionalLight(0xffffff, 2));
  const display = createModelDisplay(model);
  scene.add(display.object);
  const camera = new THREE.PerspectiveCamera(36, 1.6, 0.1, 100);
  camera.position.set(3.6, 1.6, 6.2);
  camera.lookAt(0, 0, 0);
  if (${JSON.stringify(options.sample !== "Skeleton")}) {
    // The robot's camera is the one its numbers were taken with; another
    // sample is drawn whole.
    const ball = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere());
    camera.position.setLength(ball.radius * 3.3).add(ball.center);
    camera.far = ball.radius * 10;
    camera.updateProjectionMatrix();
    camera.lookAt(ball.center);
  }
  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  const seeks = [], frames = [];
  for (let i = 0; i < 340; i++) {
    const from = performance.now();
    for (let k = 0; k < 50; k++) seekPose(model, (i * 0.37 + k * 0.11) % 8);
    const sought = performance.now();
    seekPose(model, (i / 60) % 8);
    const start = performance.now();
    display.sync();
    renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (i >= 40) {
      seeks.push((sought - from) / 50);
      frames.push(performance.now() - start);
    }
  }
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    buildMs: median(builds),
    seekMs: median(seeks),
    frameMs: median(frames),
    frameP95Ms: [...frames].sort((a, b) => a - b)[Math.floor(frames.length * 0.95)],
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    display: display.stats,
    gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "",
  };
};
`;
const made = await build({
  configFile: false,
  root: PACKAGE,
  logLevel: "error",
  plugins: [
    {
      name: "measure-skeleton-entry",
      resolveId: (id) => (id === "virtual:skeleton" ? `\0${id}` : null),
      load: (id) => (id === "\0virtual:skeleton" ? PAGE : null),
    },
  ],
  build: {
    write: false,
    rolldownOptions: {
      input: "virtual:skeleton",
      external: ["manifold-3d"],
      output: { codeSplitting: false },
    },
  },
});
const code = [made]
  .flat()
  .flatMap((one) => ("output" in one ? one.output : []))
  .flatMap((one) => (one.type === "chunk" ? [one.code] : []))
  .join("\n");

const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
let chrome: unknown;
try {
  const tab = await browser.newPage();
  await tab.setContent("<!doctype html><body></body>");
  await tab.addScriptTag({ content: code, type: "module" });
  await tab.waitForFunction("window.measure !== undefined");
  chrome = await tab.evaluate(`window.measure(${JSON.stringify(script)})`);
} finally {
  await browser.close();
}

const times = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 2, 3.3, 4.6, 6];
for (const time of times) {
  const result = await executeRenderShapeScript(
    {
      readShape: () => Promise.reject(new Error("no files")),
      saveImage: (base64) => {
        writeFileSync(
          join(out, `stride-${time}.png`),
          Buffer.from(base64, "base64"),
        );
        return Promise.resolve("saved");
      },
    },
    { script, time, quality: "viewer" },
  );
  if (time === 0) console.log(result.message);
}
const results = { node, chrome };
writeFileSync(
  join(out, "results.json"),
  `${JSON.stringify(results, null, 2)}\n`,
);
console.log(JSON.stringify(results, null, 2));
