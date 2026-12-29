import { it } from "node:test";
import assert from "node:assert/strict";
import { InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { planWorld } from "../src/cli/world";
import { walkScenery } from "../src/cli/walkScenery";
import { level, restoreWalk } from "../src/cli/walk";

function setup(map: string[], cell = 10) {
  const w = planWorld({ map, cell, density: 1 });
  const scene = new Scene();
  const point = (i: number) =>
    new Vector3((i % w.w) * cell, level(w, i), Math.floor(i / w.w) * cell);
  const update = walkScenery(w, scene, point);
  const batches = () =>
    scene.children.filter(
      (o): o is InstancedMesh => o instanceof InstancedMesh,
    );
  function shownAt(x: number, z: number) {
    const matrix = new Matrix4();
    let count = 0;
    for (const batch of batches()) {
      for (let k = 0; k < batch.count; k++) {
        batch.getMatrixAt(k, matrix);
        if (
          matrix.elements[12] === x &&
          matrix.elements[14] === z &&
          matrix.elements[5] !== 0
        )
          count++;
      }
    }
    return count;
  }
  return { w, update, shownAt, batches };
}

it("allocates only nearby cells and restores cuts after unloading the start", () => {
  const { w, update, shownAt, batches } = setup([
    "S" + ".".repeat(94) + "T",
    ...Array<string>(95).fill(".".repeat(96)),
  ]);
  const state = restoreWalk(w, undefined);
  assert.ok(update(state.at, new Set()));
  const first = batches();
  const count = first.reduce((sum, b) => sum + b.count, 0);
  assert.ok(count < 1000);
  assert.equal(shownAt(0, 10), 5);
  assert.equal(shownAt(950, 0), 0);
  const id = w.trees[96];
  assert.ok(id);
  state.removed.push(id);
  assert.ok(update(state.at, new Set(state.removed)));
  assert.equal(shownAt(0, 10), 1);
  const disposed = new Set();
  for (const batch of first)
    batch.addEventListener("dispose", () => disposed.add(batch));
  update(w.goal, new Set(state.removed));
  assert.equal(disposed.size, first.length);
  assert.equal(shownAt(0, 10), 0);
  assert.equal(shownAt(950, 0), 1);
  const restored = restoreWalk(w, JSON.parse(JSON.stringify(state)));
  update(restored.at, new Set(restored.removed));
  assert.equal(shownAt(0, 10), 1);
  update(w.start, new Set());
  assert.equal(shownAt(0, 10), 5);
  assert.equal(
    batches().reduce((sum, b) => sum + b.count, 0),
    count,
  );
});

it("keeps a tile through the hysteresis band and handles partial edge tiles", () => {
  const { update, shownAt } = setup([
    "S" + ".".repeat(23) + "T",
    ".".repeat(25),
  ]);
  update(0, new Set());
  assert.equal(shownAt(240, 0), 0);
  update(13, new Set());
  assert.equal(shownAt(240, 0), 1);
  update(11, new Set());
  assert.equal(shownAt(240, 0), 1);
  update(10, new Set());
  assert.equal(shownAt(240, 0), 0);
  update(11, new Set());
  assert.equal(shownAt(240, 0), 0);
});

it("retains all geometry on shadowed maps", () => {
  const { update, batches, shownAt } = setup([
    "S" + ".".repeat(11) + "T",
    ...Array<string>(12).fill(".".repeat(13)),
  ]);
  update(0, new Set());
  const original = batches();
  assert.equal(shownAt(120, 120), 5);
  assert.equal(update(12, new Set()), false);
  assert.deepEqual(batches(), original);
});
