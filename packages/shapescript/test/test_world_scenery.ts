import { it } from "node:test";
import assert from "node:assert/strict";
import { InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { planWorld } from "../src/cli/world";
import { indexScenery, walkScenery } from "../src/cli/walkScenery";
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

it("indexes placements once and retires distant batches on teleports", () => {
  const active = new Set<number>();
  const expected = new Set<number>();
  let reads = 0;
  const boxes = Array.from({ length: 4096 }, (_, i) => {
    const x = (i % 64) * 15,
      z = Math.floor(i / 64) * 15;
    return { left: x - 4, right: x + 4, top: z - 4, bottom: z + 4 };
  });
  boxes[0] = { left: -9_000_000, right: 110, top: 20, bottom: 9_000_000 };
  boxes[1] = { left: 220, right: 880, top: 0, bottom: 10 };
  const reports = boxes.map((box, id) => ({
    ...box,
    get left() {
      reads++;
      return box.left;
    },
    load() {
      assert.ok(!active.has(id));
      active.add(id);
      return () => {
        assert.ok(active.delete(id));
      };
    },
  }));
  const refresh = indexScenery(reports, 960, 960);
  for (const [x, z] of [
    [0, 0],
    [110, 0],
    [100, 0],
    [90, 0],
    [80, 0],
    [390, 180],
    [950, 950],
    [0, 0],
  ] as const) {
    for (const [id, box] of boxes.entries()) {
      const distance = Math.hypot(
        Math.max(0, box.left - x, x - box.right),
        Math.max(0, box.top - z, z - box.bottom),
      );
      if (distance <= 110) expected.add(id);
      if (distance > 130) expected.delete(id);
    }
    reads = 0;
    refresh(x, z);
    assert.deepEqual(active, expected);
    assert.ok(reads < reports.length / 4, String(reads));
  }
});
