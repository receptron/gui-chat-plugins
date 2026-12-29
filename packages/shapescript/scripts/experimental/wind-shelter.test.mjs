import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Group, Mesh, BoxGeometry, Vector3 } from "three";
import { astToThreeJS, parseShapeScript } from "../../src/core/index.ts";
import { seekPose } from "../../src/shapescript/pose.ts";
import { installWindShelter } from "./wind-shelter.mjs";
import { prepareWind } from "./wind-port.mjs";

test("windbreak wake follows world bounds, recovers and fades above the roof", () => {
  const scene = new Group();
  scene.position.set(4, 0, -2);
  const wall = new Mesh(new BoxGeometry(1, 2, 4));
  wall.position.y = 1;
  scene.add(wall);
  assert.equal(installWindShelter(scene), undefined);
  wall.name = "windbreak";
  const field = installWindShelter(scene);
  const sample = (x, y, z) => field.exposure(new Vector3(x, y, z));
  assert.equal(sample(3, 0, -2), 1);
  assert.equal(sample(5, 0, 1), 1);
  assert.equal(sample(5, 3, -2), 1);
  assert.equal(sample(10, 0, -2), 1);
  assert.ok(sample(5, 0, -2) < 0.1);
  assert.ok(sample(5, 0, -2) < sample(5, 2, -2));
  assert.ok(sample(5, 0, -2) < sample(7, 0, -2));
  assert.deepEqual(
    field.project({ x: 0, z: -1 })[0].extent.toArray(),
    [2, 0.5, 2],
  );
  assert.deepEqual(field.project({ x: 0, z: 0 }), []);
  for (let i = 0; i < 8; i++) scene.add(wall.clone());
  assert.throws(() => installWindShelter(scene), /up to 8/);
});

test("one static shelter attenuates tree and grass gusts and supplies scatter materials", () => {
  const script = readFileSync(
    new URL("./fixtures/windbreak.shape", import.meta.url),
    "utf8",
  );
  const model = astToThreeJS(parseShapeScript(script));
  const positions = (time) => {
    seekPose(model, time);
    return model.children
      .slice(1, 3)
      .map((node) => node.geometry.attributes.position.array.slice());
  };
  const start = positions(0);
  const end = positions(2);
  const shelter = installWindShelter(model);
  const a = positions(0);
  const b = positions(2);
  assert.deepEqual(positions(6), a);
  for (const i of [0, 1]) {
    const distance = (x, y) =>
      x.reduce((sum, v, j) => sum + Math.abs(v - y[j]), 0);
    const ratio = distance(a[i], b[i]) / distance(start[i], end[i]);
    assert.ok(ratio > 0 && ratio < (i === 0 ? 0.2 : 0.9), String(ratio));
  }
  let compiled = 0;
  model.children[3].traverse((node) => {
    if (node.isMesh && prepareWind(node, node.material, shelter)) compiled++;
  });
  assert.ok(compiled > 0);
});
