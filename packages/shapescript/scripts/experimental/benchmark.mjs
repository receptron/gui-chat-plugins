// Run both paths against the same trusted samples in a fresh output directory.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const [deps, out, ...inputs] = process.argv.slice(2);
if (!deps || !out)
  throw Error("Use benchmark.mjs DEPS NEW_DIR [sample.shape ...]");
const samples = (
  inputs.length
    ? inputs
    : [
        "examples/sky/sakura-dusk.shape",
        "examples/effects/coast33.shape",
        "examples/effects/harbor-lights.shape",
        "examples/effects/island33.shape",
      ]
).map((f) => resolve(f));
const names = samples.map((f) => basename(f, ".shape"));
if (
  samples.some((f) => !f.endsWith(".shape")) ||
  names.some((n) => !/^[\w-]+$/.test(n)) ||
  new Set(names.flatMap((n) => [n, n + "-1"]).map((n) => n.toLowerCase()))
    .size !==
    names.length * 2
)
  throw Error(
    "Use unique .shape filenames with letters, digits, underscore or hyphen and no overlapping frame names",
  );
mkdirSync(out);
const gl = join(out, "webgl"),
  gpu = join(out, "webgpu");
mkdirSync(gl);
function run(entry, args) {
  execFileSync(process.execPath, [join(import.meta.dirname, entry), ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      SKY_PORT: "1",
      SEA_PORT: "1",
      PARTICLE_PORT: "1",
      EXTRA_TIME: "",
      COMPARE_LABELS: "WebGL,Dawn WebGPU",
    },
  });
}
for (const [i, file] of samples.entries()) {
  const frames = join(out, "reference-" + i);
  run("../../dist/mulmo3d.mjs", [
    "render",
    file,
    "--width",
    "640",
    "--height",
    "360",
    "--times",
    "0,1",
    "-o",
    frames,
  ]);
  for (const [frame, suffix] of [
    ["1", ""],
    ["2", "-1"],
  ])
    copyFileSync(
      join(frames, "frame-000" + frame + ".png"),
      join(gl, names[i] + suffix + ".png"),
    );
}
run("dawn.mjs", [deps, gpu, ...samples]);
run("compare.mjs", [deps, gl, gpu, out]);
const report = JSON.parse(readFileSync(join(out, "metrics.json"), "utf8"));
if (report.summary.compared !== 2 * samples.length || report.summary.flagged)
  throw Error("Missing, invalid or blank frame. Check metrics.json");
console.table(
  report.frames.map(({ name, time, meanAbsError, pctOverThreshold }) => ({
    name,
    time,
    meanAbsError,
    pctOverThreshold,
  })),
);
