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

it("reserves a rotating gate only on the swept side of its pivot", () => {
  // Place a small box east of a pivot 1 m north of the direct crossing.
  const arm = {
    yawDegrees: 180,
    min: [12.9, 0, 18.95],
    max: [13.1, 2, 19.05],
    pivot: [12, 0, 19],
  };
  assert.deepEqual(plan(arm).path, [0, 1]);
  const turned = plan({ ...arm, yawDegrees: -180 });
  assert.deepEqual(turned.path, [0, 2, 3, 1]);
  assert.deepEqual(neighbors(turned, 1), [3]);
  assert.equal(turned.collision?.positions.length, 108 * 12);
  assert.equal(turned.collision?.sweeps?.[0]?.segments, 12);
  assert.deepEqual(plan({ ...arm, travel: [0, 0, 1] }).path, [0, 2, 3, 1]);
  assert.deepEqual(
    plan({ ...arm, yawDegrees: -180, min: [12.9, 1.86, 18.95] }).path,
    [0, 1],
  );
});

it("keeps the centre of a broad orbit clear and bounds angular work", () => {
  const orbit = {
    min: [17, 0, 19.95],
    max: [17.1, 2, 20.05],
    pivot: [12, 0, 20],
    yawDegrees: 360,
  };
  assert.deepEqual(plan(orbit).path, [0, 1]);
  for (const bad of [
    { yawDegrees: 361 },
    { yawDegrees: NaN },
    { pivot: undefined },
    { pivot: [12, 20] },
    { yawDegrees: undefined },
  ])
    assert.throws(() => plan({ ...orbit, ...bad }), /sweep|XYZ|finite/);
  assert.throws(() => plan(...Array(171).fill(orbit)), /4096/);
});

it("blocks an arc that grazes the walker between two clear endpoint poses", () => {
  const angle = Math.PI / 24;
  const x = 12 + 2 * Math.sin(angle),
    z = 17.655 + 2 * Math.cos(angle);
  const arm = {
    min: [x - 0.001, 0, z - 0.001],
    max: [x + 0.001, 2, z + 0.001],
    pivot: [12, 0, 17.655],
  };
  assert.deepEqual(plan({ ...arm, yawDegrees: 0 }).path, [0, 1]);
  assert.deepEqual(plan({ ...arm, yawDegrees: -15 }).path, [0, 2, 3, 1]);
});

const during = (window: unknown, ...sweeps: unknown[]) =>
  planWorld(map, undefined, undefined, { window, sweeps });

it("holds endpoint poses and clips the slide to the same interval for the route, viewer and saves", () => {
  const timed = { ...gate, time: [2, 6] };
  const early = during([0, 1], timed);
  assert.deepEqual(early.path, [0, 1]);
  assert.equal(early.collision?.sweeps?.[0]?.max[2], -2);
  const mid = during([4, 4], timed);
  assert.deepEqual(mid.path, [0, 2, 3, 1]);
  assert.deepEqual(neighbors(mid, 1), [3]);
  assert.ok(mid.collision);
  assert.deepEqual(mid.collision.window, [4, 4]);
  assert.equal(mid.collision?.sweeps?.[0]?.max[2], 0);
  assert.equal(
    Math.max(...mid.collision.positions.filter((_, i) => i % 3 === 2)),
    0,
  );
  assert.throws(
    () => restoreWalk(mid, restoreWalk(early, undefined)),
    /changed map/,
  );
  assert.deepEqual(during([7, 8], timed).path, [0, 1]);
  assert.deepEqual(during([3, 6], timed).path, mid.path);
  assert.deepEqual(during([0, 0], gate).path, mid.path);
  assert.deepEqual(plan(timed).path, mid.path);
});

it("turns and translates around a moving pivot only within the selected interval", () => {
  const arm = {
    min: [12.9, 0, 17.95],
    max: [13.1, 2, 18.05],
    pivot: [12, 0, 18],
    travel: [0, 0, 2],
    yawDegrees: -180,
    time: [1, 5],
  };
  assert.deepEqual(during([1, 1], arm).path, [0, 1]);
  const crossing = during([3, 3], arm);
  assert.deepEqual(crossing.path, [0, 2, 3, 1]);
  assert.equal(crossing.collision?.sweeps?.[0]?.segments, 1);
  assert.equal(during([2, 4], arm).collision?.sweeps?.[0]?.segments, 6);
  assert.deepEqual(during([0, 0], { ...arm, time: [3, 7] }).path, [0, 1]);
  assert.deepEqual(during([5, 5], arm).path, crossing.path);
});

it("rejects invalid sweep timing and out-of-range endpoints even when viewing only the start", () => {
  for (const invalid of [
    null,
    1,
    [],
    [1],
    [0, 1, 2],
    [-1, 2],
    [2, 1],
    [0, Infinity],
    ["0", 1],
  ]) {
    assert.throws(() => during(invalid, gate), /window/);
    assert.throws(() => plan({ ...gate, time: invalid }), /time/);
  }
  assert.throws(() => plan({ ...gate, time: [2, 2] }), /time/);
  assert.throws(
    () => during([0, 0], { ...gate, time: [1, 2], travel: [0, 0, 2e6] }),
    /far/,
  );
});
