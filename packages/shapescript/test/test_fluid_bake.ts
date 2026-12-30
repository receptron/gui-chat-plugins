import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { run } from "../src/cli/main";
import { readVertexCache } from "../src/cli/vertexPack";
import { createVertexCache } from "../src/cli/vertexCache";

it("converts cached density without Dawn, preserves the last frame and never overwrites", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "fluid-bake-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const data = Buffer.alloc(16 + 3 * 32 ** 3);
  data.write("PLM1");
  [32, 30, 3].forEach((v, i) => data.writeUInt32LE(v, 4 + 4 * i));
  data[data.length - 1] = 255;
  await writeFile(join(cwd, "a.plm"), data);
  await writeFile(
    join(cwd, "style.json"),
    JSON.stringify({
      stride: 2,
      palette: [
        [0, 0, 1],
        [0, 1, 0],
      ],
      size: 1.3,
    }),
  );
  const args = [
    "fluid-bake",
    "a.plm",
    "--style",
    "style.json",
    "-o",
    "cells.json.gz",
  ];
  let report = "";
  const deps = {
    cwd,
    stdout: (s: string) => {
      report += s;
    },
    stderr: () => {},
  };
  assert.equal(await run(args, deps), 0);
  assert.equal(JSON.parse(report).retained, 1);
  const path = join(cwd, "cells.json.gz");
  const bytes = await readFile(path);
  const source = await readVertexCache(path);
  const cache = createVertexCache(source);
  assert.equal(cache.duration, 2 / 30);
  // A single voxel at density 3 in a 2 × 2 × 2 cell gives mean density 3/8.
  assert.deepEqual(JSON.parse(source).frames[1].colors.slice(0, 3), [
    0,
    3 / 8,
    5 / 8,
  ]);
  cache.dispose();
  assert.notEqual(await run(args, deps), 0);
  assert.deepEqual(await readFile(path), bytes);
});

it("refuses bad plume or style settings before simulation", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "fluid-error-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [file, data, expected] of [
    ["settings.json", { medium: "water", grid: 64, frames: 300 }, /800000/],
    ["settings.json", { medium: "water", drops: [[0, 0, 0, 2]] }, /drop/],
    ["settings.json", { medium: "fire", iterations: 41 }, /iterations/],
    ["settings.json", { obstacles: [[0, 0, 0, 0, 0, 0]] }, /Obstacle/],
    ["settings.json", { frames: 301 }, /frames/],
    ["settings.json", { sphere: [0, -0.5, 0, 0.2] }, /sphere/],
    ["settings.json", { wind: [2, 1] }, /wind/],
    ["style.json", { stride: 0 }, /stride/],
    ["style.json", { palette: [[1, 1, 1]] }, /palette/],
    ["style.json", { seed: 3 }, /optional/],
  ] as const) {
    await writeFile(join(cwd, file), JSON.stringify(data));
    let error = "";
    const result = await run(
      [
        "fluid-bake",
        "settings.json",
        ...(file === "style.json" ? ["--style", file] : []),
        "-o",
        "cells.json.gz",
      ],
      {
        cwd,
        stderr: (s) => {
          error += s;
        },
      },
    );
    assert.notEqual(result, 0);
    assert.match(error, expected);
  }
});
