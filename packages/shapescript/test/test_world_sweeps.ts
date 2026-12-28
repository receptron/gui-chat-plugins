import assert from "node:assert/strict";
import { it } from "node:test";
import { planWorld } from "../src/cli/world";
import { neighbors, restoreWalk } from "../src/cli/walk";

const map = { map: ["ST", ".."], origin: [10, 20], density: 0 };
const gate = { min: [11.8, 0, 17], max: [12.2, 2, 18], travel: [0, 0, 4] };
const plan = (...sweeps: unknown[]) =>
  planWorld(map, undefined, undefined, { sweeps });

it("reserves a moving gate's full crossing even when both endpoints clear the route", () => {
  const world = plan(gate);
  assert.deepEqual(world.path, [0, 2, 3, 1]);
  assert.deepEqual(neighbors(world, 0), [2]);
  assert.deepEqual(neighbors(world, 1), [3]);
  assert.equal(world.collision?.positions.length, 108);
  assert.deepEqual(
    world.collision?.sweeps?.map((s) => s.newEdges),
    [1],
  );
  const high = plan({ ...gate, min: [11.8, 1.86, 17] });
  assert.deepEqual(high.path, [0, 1]);
  assert.throws(
    () => restoreWalk(world, restoreWalk(high, undefined)),
    /changed map/,
  );
  assert.deepEqual(plan({ ...gate, min: [11.8, 1.85, 17] }).path, world.path);
});

it("checks solid interiors, negative motion and combined static obstacles", () => {
  assert.throws(
    () => plan({ min: [8, -1, 16], max: [16, 3, 17], travel: [0, 0, 10] }),
    /Unreachable.*sweep/,
  );
  assert.deepEqual(
    plan({ min: [11, 0, 21], max: [12, 2, 22], travel: [0, 0, -4] }).path,
    [0, 2, 3, 1],
  );
  assert.throws(
    () =>
      planWorld(map, undefined, undefined, {
        sweeps: [gate],
        triangles: [
          [
            [9, 0, 22],
            [11, 0, 22],
            [10, 2, 22],
          ],
        ],
      }),
    /Unreachable/,
  );
});

it("validates bounds, dimensions and final coordinates before planning", () => {
  for (const bad of [
    null,
    {},
    { ...gate, min: gate.max },
    { ...gate, travel: [1, 2] },
    { ...gate, travel: [0, 0, 1e6] },
    { ...gate, travel: [0, NaN, 0] },
  ])
    assert.throws(() => plan(bad), /sweep|XYZ|far|finite/);
  assert.throws(() => plan(...Array(1025).fill(gate)), /1024/);
});

it("tests head clearance at the crossing on both uphill and downhill steps", () => {
  const route = (heights: number[], x: number) =>
    planWorld({ ...map, heights, step: 1 }, undefined, undefined, {
      sweeps: [{ min: [x, 2.4, 17], max: [x + 0.1, 3, 18], travel: [0, 0, 4] }],
    }).path;
  assert.deepEqual(route([0, 1, 0, 1], 11), [0, 1]);
  assert.deepEqual(route([0, 1, 0, 1], 13), [0, 2, 3, 1]);
  assert.deepEqual(route([1, 0, 1, 0], 13), [0, 1]);
  assert.deepEqual(route([1, 0, 1, 0], 11), [0, 2, 3, 1]);
});

it("shares the visit budget and counts each blocked edge only once", () => {
  assert.deepEqual(
    plan(gate, gate).collision?.sweeps?.map((s) => s.newEdges),
    [1, 0],
  );
  const rows = Array(96).fill(".".repeat(96));
  rows[0] = "ST" + ".".repeat(94);
  const wide = { min: [0, 20, 0], max: [400, 21, 400], travel: [0, 1, 0] };
  assert.throws(
    () =>
      planWorld({ map: rows }, undefined, undefined, {
        sweeps: Array(55).fill(wide),
      }),
    /budget/,
  );
});
