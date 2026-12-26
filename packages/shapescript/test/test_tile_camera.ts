import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { tileCamera } from "../src/cli/tilePage";

const path = `camera {
 key 0 position -5 3 10 target 0 1 0 fov .2
 key 4 position 5 3 10 target 2 1 0 fov .3
}`;
const box = new THREE.Box3(
  new THREE.Vector3(-1, -1, -1),
  new THREE.Vector3(1, 1, 1),
);

it("frames a tile path identically after seeking and sampling a future view", () => {
  const pose = tileCamera(path, 4);
  const eye = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 1000);
  const ahead = eye.clone();
  assert.deepEqual(pose(eye, box, 1), { x: 0.5, y: 1, z: 0 });
  assert.deepEqual(eye.position.toArray(), [-2.5, 3, 10]);
  assert.equal(eye.fov, 40.5);
  const frame = eye.matrixWorldInverse.clone();
  pose(ahead, box, 3.5);
  assert.deepEqual(ahead.position.toArray(), [3.75, 3, 10]);
  assert.ok(frame.equals(eye.matrixWorldInverse));
  pose(eye, box, 4);
  pose(eye, box, 1);
  assert.ok(frame.equals(eye.matrixWorldInverse));
});

it("requires a single camera block and finite in-range frame times", () => {
  assert.throws(() => tileCamera(path + "\ncube", 4), /single camera/);
  assert.throws(() => tileCamera(path, Infinity), /duration/);
  const pose = tileCamera(path, 4);
  for (const t of [-1, 4.1, NaN])
    assert.throws(
      () => pose(new THREE.PerspectiveCamera(), box, t),
      /outside timeline/,
    );
});
