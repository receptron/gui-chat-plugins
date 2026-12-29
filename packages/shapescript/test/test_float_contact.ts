import assert from "node:assert/strict";
import { it } from "node:test";
import { Raycaster, Vector3 } from "three";
import { floatTake, script } from "../demos/physics/float";
import { buildScene } from "../src/cli/check";
import { decodePhysicsBake } from "../src/shapescript/physicsBake";
import { poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { waterLayers } from "../src/shapescript/sea";

it("replays baked heave and tilt on the moving water mesh across reverse seeks", () => {
  const take = floatTake();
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
    const body = model.getObjectByName("float");
    assert.ok(body);
    const water = model.children.find((c) => waterLayers.has(c));
    assert.ok(water);
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    const height = (x: number, z: number) => {
      ray.ray.origin.set(x, 2, z);
      const [hit] = ray.intersectObject(water);
      assert.ok(hit);
      return hit.point.y;
    };
    const probe = (time: number) => {
      poseModel(model, time);
      const center = body.getWorldPosition(new Vector3());
      assert.ok(Math.abs(center.y - height(0, 0)) < 0.001);
      const n = new Vector3(0, 1, 0).transformDirection(body.matrixWorld);
      assert.ok(
        Math.abs(-n.x / n.y - (height(0.24, 0) - height(-0.24, 0)) / 0.48) <
          0.01,
      );
      const slope = (height(0, 0.16) - height(0, -0.16)) / 0.32;
      assert.ok(Math.abs(-n.z / n.y - slope) < 0.01);
      return body.matrixWorld.toArray();
    };
    const start = probe(0);
    const mid = probe(0.65);
    assert.notDeepEqual(start, mid);
    probe(2);
    assert.deepEqual(probe(0.65), mid);
    assert.deepEqual(probe(0), start);
  } finally {
    disposeObject3D(model);
  }
});
