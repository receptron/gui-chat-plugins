import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import {
  batchSize,
  visibleVolumes,
  volumeTiles,
} from "../src/display/volumeTiles";
import { volumeSpec } from "../src/shapescript/volume";
import type { VolumeSpec } from "../src/shapescript/types";

const camera = new T.PerspectiveCamera(90, 1, 0.1, 1000);
const cloud = (x: number, z: number): VolumeSpec => ({
  ...volumeSpec("clouds", [], () => []),
  quality: "cinematic",
  position: [x, 0, z],
  size: [2, 2, 2],
});
it("culls outside the frustum, preserves the near plane and reduces distant grids without changing the source", () => {
  const distant = cloud(0, -100);
  const entries = visibleVolumes(
    [cloud(0, 8), distant, cloud(0, 0), cloud(8, -2), cloud(0, -5)],
    camera,
    camera.projectionMatrix,
  );
  assert.deepEqual(
    entries.map((e) => [e.index, e.spec.quality]),
    [
      [2, "cinematic"],
      [4, "high"],
      [1, "low"],
    ],
  );
  assert.equal(distant.quality, "cinematic");
  assert.equal(batchSize(16), 12);
  assert.equal(batchSize(12), 9);
});
it("covers odd sized targets without gaps or duplicate visits and skips unrelated tiles", () => {
  const entries = visibleVolumes(
    [cloud(0, 0), cloud(7, -10), cloud(-7, -10)],
    camera,
    camera.projectionMatrix,
  );
  const tiles = volumeTiles(entries, 501, 403);
  assert.equal(tiles.length, 9);
  assert.equal(
    tiles.reduce((n, t) => n + t.w * t.h, 0),
    501 * 403,
  );
  for (const t of tiles) {
    assert.ok(t.items.some((e) => e.index === 0));
    assert.ok(t.items.length <= 2);
    if (t.x === 0) assert.ok(!t.items.some((e) => e.index === 1));
  }
});
