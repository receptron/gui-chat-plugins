import { it } from "node:test";
import assert from "node:assert/strict";
import { boardMotion, buoyancyTake, script } from "../demos/physics/buoyancy";
import { buildScene } from "../src/cli/check";
import { decodePhysicsBake } from "../src/shapescript/physicsBake";
import { disposeObject3D } from "../src/shapescript/dispose";
import { poseModel } from "../src/shapescript/pose";

it("damps a tilted drop to half-draft and responds to the slope of the waterplane", () => {
  const grid = Array.from({ length: 121 }, (_, i) => i / 30);
  const flat = boardMotion(grid, () => () => 0);
  assert.ok(Math.min(...flat.positions) < -0.03);
  assert.ok(Math.abs(Number(flat.positions.at(-2))) < 1e-5);
  assert.ok(Math.abs(Number(flat.quaternions.at(-1)) - 1) < 1e-6);
  const tilted = boardMotion(grid, () => (x, z) => 0.05 + 0.1 * x + 0.07 * z);
  assert.ok(Math.abs(Number(tilted.positions.at(-2)) - 0.05) < 1e-5);
  assert.ok(Math.abs(Number(tilted.quaternions.at(-4)) + 0.035) < 0.001);
  assert.ok(Math.abs(Number(tilted.quaternions.at(-2)) - 0.05) < 0.001);
});

it("replays wave-driven movement and tilt on reverse seek", () => {
  const take = buoyancyTake();
  const model = buildScene(
    script,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
    (scene) => decodePhysicsBake(scene, take),
  );
  try {
    const buoy = model.getObjectByName("Buoy");
    assert.ok(buoy);
    const sample = (time: number) => {
      poseModel(model, time);
      return buoy.matrixWorld.toArray();
    };
    const first = sample(1.137),
      last = sample(4);
    assert.notEqual(first[13], last[13]);
    assert.notDeepEqual(first.slice(4, 7), last.slice(4, 7));
    assert.deepEqual(first, sample(1.137));
  } finally {
    disposeObject3D(model);
  }
});
