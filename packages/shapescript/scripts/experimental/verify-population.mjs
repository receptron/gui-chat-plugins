// Integration check for the built WebGPU CLI. It writes filter-zero RGBA PNGs.
import { readFileSync, mkdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const [, , cli, out] = process.argv;
if (!cli || !out) throw Error("Pass mulmo3d.mjs and a new output directory");
mkdirSync(out);
function pixels(path) {
  const data = readFileSync(path);
  assert.equal(data.toString("ascii", 37, 41), "IDAT");
  const rows = inflateSync(data.subarray(41, 41 + data.readUInt32BE(33)));
  assert.equal(rows.length, (640 * 4 + 1) * 360);
  return rows;
}
for (const name of ["School", "Blades"]) {
  const rgb = [];
  for (const mode of ["0", "1"]) {
    const directory = resolve(out, name + mode);
    const file = resolve(
      import.meta.dirname,
      "fixtures/population",
      name + ".shape",
    );
    const run = spawnSync(
      process.execPath,
      [
        cli,
        "render",
        file,
        "--backend",
        "webgpu",
        "--width",
        "640",
        "--height",
        "360",
        "--times",
        "0,0.457,1,0.457",
        "-o",
        directory,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          MULMO3D_LOCAL_CROWD: "1",
          MULMO3D_POPULATION_COMPUTE: mode,
        },
      },
    );
    assert.equal(run.status, 0, run.stderr);
    if (mode === "1")
      assert.match(
        run.stderr,
        name === "School" ? /10000 members/ : /200000 vertices/,
      );
    else assert.doesNotMatch(run.stderr, /population compute/);
    const frames = [1, 2, 3, 4].map((i) =>
      pixels(resolve(directory, "frame-000" + i + ".png")),
    );
    assert.ok(frames[1].equals(frames[3]), name + " rewind");
    assert.ok(!frames[0].equals(frames[2]), name + " should move");
    rgb.push(frames);
  }
  for (const [index, frame] of rgb[0].entries()) {
    const other = rgb[1][index];
    const mae =
      frame.reduce((sum, n, i) => sum + Math.abs(n - other[i]), 0) /
      (640 * 360 * 3);
    console.log(name, index, mae);
    assert.ok(mae < 0.5, "CPU vs GPU mean RGB error");
  }
}
