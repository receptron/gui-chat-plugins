import { Survey } from "../src/shapescript/survey";
import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { planWorld, runWorld } from "../src/cli/world";
import { restoreWalk, neighbors } from "../src/cli/walk";
const example = { map: ["S~T", ".=.", "X.."], seed: 3, density: 1 };
it("reserves a walk over the bridge before placing trees and keeps stable IDs", () => {
  const w = planWorld(example);
  assert.deepEqual(w.path, [0, 3, 4, 5, 2]);
  assert.deepEqual(w.trees, { 7: "tree:1:2", 8: "tree:2:2" });
  for (const [i, j] of w.path.entries())
    if (i) assert.ok(neighbors(w, Number(w.path[i - 1])).includes(j));
  assert.deepEqual(planWorld(example), w);
});
it("refuses blocked start, cliff, wrap-around and malformed world", () => {
  for (const opt of [
    { map: ["SX", "XT"] },
    { map: ["XS", "TX"] },
    { ...example, rise: 1 },
    { map: ["S~T", "X~X"] },
  ])
    assert.throws(() => planWorld(opt), /Unreachable goal/);
  for (const opt of [
    { map: ["ST", "..."] },
    { map: ["SS", "TT"] },
    { ...example, seed: -1 },
    { ...example, heights: [1] },
  ])
    assert.throws(() => planWorld(opt));
});
it("reloads cut tree deltas only into the matching map, checking reachable positions", () => {
  const w = planWorld(example),
    s = { ...restoreWalk(w, undefined), at: 7 };
  assert.throws(() => restoreWalk(w, s), /unreachable/);
  const cut = { ...s, removed: ["tree:1:2"] };
  assert.deepEqual(restoreWalk(w, JSON.parse(JSON.stringify(cut))), cut);
  for (const save of [
    { ...cut, at: 6 },
    { ...cut, dir: 4 },
    { ...cut, removed: ["tree:90:1"] },
    { ...cut, key: "old" },
  ])
    assert.throws(() => restoreWalk(w, save));
});

it("blocks every overlapped cell, preferring measured bounds over a lot", () => {
  const spec = { map: ["S..T", "...."], density: 1 };
  const lot = { x: 6, z: 0, width: 8, depth: 4 };
  const plan = (...placements: unknown[]) =>
    planWorld(spec, undefined, { placements });
  const w = plan(lot);
  assert.equal(w.cells, "SXXT....");
  assert.equal(w.blocks?.buildings.length, 1);
  assert.equal(w.blocks?.buildings[0]?.width, 8);
  assert.deepEqual(w.blocks?.covered, [1, 2]);
  assert.deepEqual(w.path, [0, 4, 5, 6, 7, 3]);
  assert.deepEqual(w.trees, {});
  assert.equal(
    plan({ ...lot, bounds: { min: [3, 0, -1], max: [5, 2, 1] } }).cells,
    "SX.T....",
  );
  assert.throws(
    () => restoreWalk(w, restoreWalk(plan(), undefined)),
    /changed map/,
  );
  assert.throws(() => plan({ ...lot, width: 8.1 }), /overlaps S/);
  assert.throws(() => plan({ ...lot, width: 0 }), /positive/);
  assert.throws(() => plan({ ...lot, bounds: {} }), /XYZ/);
  assert.throws(
    () => plan(lot, { position: [6, 1, 4], size: [1, 2, 1] }),
    /Unreachable/,
  );
});

it("combines registered survey water, steps, bridges and scatter coordinates", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "trail-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const grid = [4, 3, 1.5, 0.25, 0, 1, 0, 0.25];
  await writeFile(
    join(cwd, "terrain.zip"),
    zipSync({
      "terrain.json": new TextEncoder().encode(
        JSON.stringify({
          height: grid,
          surface: grid,
          datum: 10,
          size: [12, 8],
        }),
      ),
      "height.f32": new Uint8Array(
        new Float32Array([10, 11, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10])
          .buffer,
      ),
      "surface.u8": new Uint8Array([0, 0, 9, 0, 0, 9, 0, 0, 0, 0, 0, 0]),
    }),
  );
  await writeFile(
    join(cwd, "placements.json"),
    JSON.stringify({ placements: [{ position: [2, 1, 0], size: [2, 2, 2] }] }),
  );
  const spec = { map: ["S..T", ".=..", "...."], origin: [-6, -4], density: 1 };
  async function run(config: unknown) {
    await writeFile(join(cwd, "map.json"), JSON.stringify(config));
    let output = "";
    await runWorld(
      [
        "map.json",
        "--terrain",
        "terrain.zip",
        "--placements",
        "placements.json",
      ],
      cwd,
      (s) => {
        output += s;
      },
    );
    return JSON.parse(output).world;
  }
  const w = await run(spec);
  assert.equal(w.cells, "S.~T.=X.....");
  assert.equal(w.y[1], 1);
  assert.deepEqual(w.path, [0, 4, 5, 9, 10, 11, 7, 3]);
  assert.deepEqual(
    (await run({ ...spec, step: 1, map: ["S.=T", ".=..", "...."] })).path,
    [0, 1, 2, 3],
  );
  await assert.rejects(
    run({ ...spec, map: ["S.T.", ".=..", "...."] }),
    /survey water/,
  );
  await assert.rejects(run({ ...spec, origin: [-7, -4] }), /outside terrain/);
  await assert.rejects(run({ ...spec, rise: 0 }), /Omit/);
});

it("sweeps a walker both ways across thin walls and under elevated mesh", async (t) => {
  const spec = { map: ["ST", ".."], origin: [10, 20], density: 1 };
  const wall: [number, number, number][] = [
    [12, 0, 19],
    [12, 0, 21],
    [12, 2, 20],
  ];
  const plan = (...triangles: number[][][]) =>
    planWorld(spec, undefined, undefined, { triangles });
  const w = plan(wall);
  assert.deepEqual(w.path, [0, 2, 3, 1]);
  assert.deepEqual(neighbors(w, 1), [3]);
  assert.deepEqual(neighbors(w, 0), [2]);
  assert.deepEqual(w.trees, {});
  assert.throws(
    () => restoreWalk(w, restoreWalk(planWorld(spec), undefined)),
    /changed map/,
  );
  assert.deepEqual(plan(wall.map((p) => [p[0], p[1] + 2, p[2]])).path, [0, 1]);
  assert.throws(
    () =>
      plan(wall, [
        [9, 0, 22],
        [11, 0, 22],
        [10, 2, 22],
      ]),
    /mesh clearance/,
  );
  assert.throws(
    () =>
      plan([
        [0, 0, 0],
        [1, 1, 1],
        [2, 2, 2],
      ]),
    /Degenerate/,
  );
  const cwd = await mkdtemp(join(tmpdir(), "collision-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "map.json"), JSON.stringify(spec));
  await writeFile(
    join(cwd, "mesh.json"),
    JSON.stringify({ triangles: [wall] }),
  );
  let output = "";
  await runWorld(["map.json", "--collision", "mesh.json"], cwd, (s) => {
    output += s;
  });
  assert.deepEqual(JSON.parse(output).world, w);
});

it("caps the number of candidate cells for broad mesh faces", () => {
  const row = ".".repeat(96);
  const map = ["ST" + row.slice(2), ...Array(95).fill(row)];
  const triangles = Array(55).fill([
    [0, 2, 0],
    [400, 2, 0],
    [0, 2, 400],
  ]);
  assert.throws(
    () => planWorld({ map }, undefined, undefined, { triangles }),
    /budget exceeded/,
  );
});

it("checks headroom and footing at the actual position on a sloping walk", () => {
  for (const south of [false, true]) {
    const map = south ? ["SX", "TX"] : ["ST", "XX"];
    const point = (u: number, y: number, v: number) =>
      south ? [v, y, u] : [u, y, v];
    for (const rising of [false, true]) {
      const heights = rising ? [0, 1, 1, 0] : [1, 0, 0, 1];
      const plan = (x: number, y: number) =>
        planWorld({ map, heights, step: 1 }, undefined, undefined, {
          triangles: [[point(x, y, -1), point(x, y, 1), point(x, y + 0.01, 0)]],
        });
      const low = rising ? 1 : 3;
      assert.deepEqual(plan(low, 2.2).path, [0, south ? 2 : 1]);
      assert.deepEqual(plan(4 - low, 0.5).path, [0, south ? 2 : 1]);
      assert.throws(() => plan(low, 2.18), /mesh clearance/);
      assert.throws(() => plan(4 - low, 0.66), /mesh clearance/);
      assert.throws(() => plan(2, 1), /mesh clearance/);
    }
  }
});

it("routes around subcell survey water and ridges in either direction", () => {
  const grid = [101, 2, 50, 25, 0, 0.5, 0, 0.25];
  const terrain = new Survey(new Float32Array(202), new Uint8Array(202), {
    height: grid,
    surface: grid,
    size: [4, 4],
    datum: 0,
  });
  const spec = { map: ["ST", ".."], origin: [-2, -2], density: 1 };
  const clear = planWorld(spec, terrain);
  terrain.mask[31] = 9;
  const wet = planWorld(spec, terrain);
  assert.deepEqual(wet.path, [0, 2, 3, 1]);
  assert.deepEqual(neighbors(wet, 1), [3]);
  assert.throws(
    () => restoreWalk(wet, restoreWalk(clear, undefined)),
    /changed map/,
  );
  const bridge = { ...spec, map: ["S=", "XT"] };
  assert.deepEqual(planWorld(bridge, terrain).path, [0, 1, 3]);
  terrain.mask[31] = 0;
  terrain.heights[57] = -0.31;
  assert.deepEqual(planWorld(spec, terrain).path, [0, 2, 3, 1]);
  assert.throws(() => planWorld(bridge, terrain), /Unreachable/);
  assert.deepEqual(planWorld({ ...spec, step: 0.32 }, terrain).path, [0, 1]);
});

it("finds a height peak away from the midpoint on a rotated southward survey edge", () => {
  // Along S to T, u = v = t and height is 2t - 1.6t². The peak is
  // 0.625 at t = 0.625, higher than the 0.6 midpoint and both ends.
  const terrain = new Survey(
    new Float32Array([0, 1, 1, 0.4]),
    new Uint8Array(4),
    {
      height: [2, 2, 1, 0.25, 0.25, 0, -0.25, 0.25],
      surface: [2, 2, 0.5, 0.25, 0, 0, 0, 0.1],
      size: [4, 4],
      datum: 0,
    },
  );
  const spec = { map: ["SX", "TX"], origin: [-2, -2] };
  assert.throws(
    () => planWorld({ ...spec, step: 0.61 }, terrain),
    /Unreachable/,
  );
  assert.deepEqual(planWorld({ ...spec, step: 0.63 }, terrain).path, [0, 2]);
});

it("limits dense survey boundary checks", () => {
  const grid = [8192, 2, 4095.5, 2047.75, 0, 0.5, 0, 1 / 380];
  const terrain = new Survey(new Float32Array(16384), new Uint8Array(16384), {
    height: grid,
    surface: grid,
    size: [4, 380],
    datum: 0,
  });
  assert.throws(
    () =>
      planWorld(
        { map: ["ST", ...Array(95).fill("..")], origin: [-2, -190] },
        terrain,
      ),
    /Terrain sampling budget/,
  );
});

it("checks a ceiling parallel to the path across a whole incline", () => {
  const plan = (offset: number) =>
    planWorld(
      { map: ["ST", "XX"], heights: [0, 1, 0, 0], step: 1 },
      undefined,
      undefined,
      {
        triangles: [
          [
            [0, offset, -1],
            [0, offset, 1],
            [4, offset + 1, 0],
          ],
        ],
      },
    );
  assert.deepEqual(plan(1.94).path, [0, 1]);
  // At contact, the trailing edge is 0.35 m behind the walker centre.
  assert.throws(() => plan(1.85 + 0.35 / 4), /mesh clearance/);
});
