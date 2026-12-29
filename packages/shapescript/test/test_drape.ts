import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Triangle, Vector3 } from "three";
import { buildScene } from "../src/cli/check";
import { poseModel } from "../src/shapescript/pose";
import { createVertexCache } from "../src/cli/vertexCache";
import { centre, drape } from "../demos/physics/drape";

it("replays the keyed sphere against the simulated cloth, including between samples", () => {
  const take = drape();
  assert.deepEqual(take, drape());
  const cache = createVertexCache(JSON.stringify(take));
  const root = buildScene(
    readFileSync(
      new URL("../demos/physics/drape.shape", import.meta.url),
      "utf8",
    ),
  );
  const sphere = root.getObjectByName("Ball");
  assert.ok(sphere);
  const g = cache.mesh.geometry;
  const pos = g.getAttribute("position");
  const index = g.getIndex();
  assert.ok(index);
  const pins = pos.array.slice(0, 37 * 3);
  const t = new Triangle(),
    nearest = new Vector3();
  let minimum = Infinity;
  for (let i = 0; i <= 240; i++) {
    const time = i / 60;
    poseModel(root, time);
    assert.ok(sphere.position.distanceTo(new Vector3(...centre(time))) < 1e-6);
    cache.seek(time);
    assert.deepEqual(pos.array.slice(0, pins.length), pins);
    for (let k = 0; k < index.count; k += 3) {
      t.a.fromBufferAttribute(pos, index.getX(k));
      t.b.fromBufferAttribute(pos, index.getX(k + 1));
      t.c.fromBufferAttribute(pos, index.getX(k + 2));
      t.closestPointToPoint(sphere.position, nearest);
      minimum = Math.min(minimum, sphere.position.distanceTo(nearest));
    }
  }
  assert.ok(minimum >= 0.42 && minimum < 0.435, "closest surface " + minimum);
  cache.seek(1.5);
  assert.ok((g.boundingBox?.max.z ?? 0) > 0.44);
  const saved = pos.array.slice();
  cache.seek(0);
  assert.ok((g.boundingBox?.max.z ?? 1) < 0.1);
  cache.seek(1.5);
  assert.deepEqual(pos.array, saved);
  cache.dispose();
});
