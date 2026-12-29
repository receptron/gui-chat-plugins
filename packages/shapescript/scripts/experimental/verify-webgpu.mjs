// Runs the *distributed CLI*, once per fixture. No browser is required unless
// --compare is explicit. Failure in one scene leaves the rest available.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { readTexturePicture } from "../../src/export/compare.ts";

const [file, directory, flag] = process.argv.slice(2);
if (!file || !directory || (flag && flag !== "--compare"))
  throw Error("usage: verify-webgpu.mjs CLI.mjs NEW_DIRECTORY [--compare]");
const root = resolve(directory);
mkdirSync(root);
const cases = {
  "param-plots": [],
  puffs: [],
  toon: [],
  relief: [],
  titles: [],
  snow: [],
  coast33: [],
  ao: [],
  mist: [],
  probes: [],
  anisotropy: [],
  gust: [],
  canopy: [],
  deform: [],
  wind: [],
  stripes: [],
  surface: [],
  overlay: [],
  bloom: [],
  focus: [],
  cloud: [],
  density: [],
  maps: [
    "--texture",
    "tiles.png=tiles.png",
    "--texture",
    "bands.png=bands.png",
    "--supersample",
    "2",
  ],
  survey: ["--terrain", "survey.zip"],
};
const scenes = join(import.meta.dirname, "fixtures");
const results = [];
function difference(a, b) {
  let sum = 0,
    max = 0;
  for (let i = 0; i < a.length; i++)
    if (i % 4 !== 3) {
      const d = Math.abs(a[i] - b[i]);
      sum += d;
      max = Math.max(max, d);
    }
  return { mae: sum / (a.length * 0.75), max };
}
for (const [name, flags] of Object.entries(cases)) {
  let reference;
  for (const backend of flag ? ["webgl", "webgpu"] : ["webgpu"]) {
    const folder = join(root, name + "-" + backend);
    const entry = { name, backend };
    results.push(entry);
    try {
      const start = performance.now();
      const run = spawnSync(
        process.execPath,
        [
          resolve(file),
          "render",
          name + ".shape",
          "--backend",
          backend,
          "--width",
          "480",
          "--height",
          "270",
          "--times",
          "0,1,0",
          "-o",
          folder,
          ...flags,
        ],
        { cwd: scenes, encoding: "utf8", timeout: 180000 },
      );
      entry.ms = Math.round(performance.now() - start);
      entry.diagnostics = run.stderr?.slice(-2400);
      if (run.error || run.status !== 0)
        throw run.error ?? Error("process failed: " + run.status);
      const frames = [];
      for (const i of [1, 2, 3]) {
        const png = readFileSync(join(folder, "frame-000" + i + ".png"));
        const img = await readTexturePicture(png, name, {
          maxBytes: 2000000,
          maxSide: 480,
          maxPixels: 480 * 270,
        });
        if (img.width !== 480 || img.height !== 270)
          throw Error("wrong dimensions");
        frames.push(img.data);
      }
      entry.replayDelta = difference(frames[0], frames[2]);
      entry.seeks = entry.replayDelta.max === 0;
      entry.moves = difference(frames[0], frames[1]).max > 0;
      if (reference)
        entry.delta = reference
          .slice(0, 2)
          .map((f, i) => difference(f, frames[i]));
      else reference = frames;
      // Inverting only the view-space Y derivative gives a plausible image
      // but moves specular highlights. Catch this even when replay is stable.
      if (
        [
          "param-plots",
          "toon",
          "puffs",
          "relief",
          "surface",
          "snow",
          "titles",
          "overlay",
          "canopy",
          "deform",
        ].includes(name) &&
        entry.delta?.some(({ mae }) => mae > 1)
      )
        throw Error("shading diverges from WebGL (MAE > 1)");
      if (!entry.seeks) throw Error("0 → 1 → 0 differs");
      if (
        [
          "snow",
          "gust",
          "ao",
          "anisotropy",
          "wind",
          "stripes",
          "puffs",
          "relief",
          "surface",
          "cloud",
          "focus",
        ].includes(name) &&
        !entry.moves
      )
        throw Error("unexpected still image");
    } catch (e) {
      entry.error = e.message;
      process.exitCode = 1;
    }
    console.log(
      name,
      backend,
      entry.ms,
      entry.error ?? "ok",
      entry.delta?.map((d) => d.mae.toFixed(3)) ?? "",
    );
    writeFileSync(join(root, "results.json"), JSON.stringify(results, null, 2));
  }
}
