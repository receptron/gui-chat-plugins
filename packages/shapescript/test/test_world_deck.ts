import { it } from "node:test";
import assert from "node:assert/strict";
import { planWorld } from "../src/cli/world";
import { neighbors, restoreWalk, migrateWalk } from "../src/cli/walk";
import { scheduleWorld } from "../src/cli/worldSchedule";
const spec = {
  map: ["X.X", "S.T", "X.X"],
  heights: [0, 0, 0, 3, 0, 3, 0, 0, 0],
  density: 1,
  overpasses: [{ from: [0, 1], to: [2, 1] }],
};
const below = { ...spec, map: ["XSX", "...", "XTX"] };
it("routes independently above and below the same cell", () => {
  const w = planWorld(spec);
  assert.deepEqual(w.path, [3, 13, 5]);
  assert.deepEqual(neighbors(w, 13), [5, 3]);
  assert.deepEqual(neighbors(w, 4), [1, 7]);
  const state = { ...restoreWalk(w, undefined), at: 13 };
  assert.deepEqual(restoreWalk(w, state), state);
  assert.throws(() => restoreWalk(w, { ...state, at: 4 }), /unreachable/);
  assert.deepEqual(planWorld(below).path, [1, 4, 7]);
  assert.deepEqual(migrateWalk(w, w, state).save, state);
});
it("checks swept obstacles separately at both heights and schedules across the deck", () => {
  const gate = (y: number) => ({
    sweeps: [{ min: [3, y, 3], max: [5, y + 1, 5], travel: [0, 0, 0] }],
  });
  const w = planWorld(spec, undefined, undefined, gate(0));
  assert.deepEqual(w.path, [3, 13, 5]);
  assert.deepEqual(scheduleWorld(w, 0, 0, gate(0), "0,1,2").path, w.path);
  assert.throws(
    () => scheduleWorld(w, 0, 0, gate(3), "0,1,2"),
    /No collision-free/,
  );
  assert.throws(
    () => planWorld(spec, undefined, undefined, gate(3)),
    /Unreachable/,
  );
  assert.throws(
    () => planWorld(below, undefined, undefined, gate(0)),
    /Unreachable/,
  );
  assert.deepEqual(
    planWorld(below, undefined, undefined, gate(3)).path,
    [1, 4, 7],
  );
});
it("rejects blocked, conflicting or low spans and reserves the ground below", () => {
  assert.throws(
    () => planWorld({ ...spec, map: ["X.X", "SXT", "X.X"] }),
    /overlaps/,
  );
  assert.throws(
    () =>
      planWorld({
        ...spec,
        overpasses: [...spec.overpasses, ...spec.overpasses],
      }),
    /overlaps/,
  );
  assert.throws(
    () => planWorld({ ...spec, heights: spec.heights.map((y) => (y ? 2 : 0)) }),
    /clearance/,
  );
  const w = planWorld({
    ...spec,
    map: ["X.XX", "S..T", "X.XX"],
    heights: [0, 0, 0, 0, 3, 0, 3, 3, 0, 0, 0, 0],
  });
  assert.equal(w.trees[5], undefined);
});
it("crosses several water cells south-to-north without descending", () => {
  const w = planWorld({
    map: ["XT", "X~", "X~", "XS"],
    heights: [0, 3, 0, 0, 0, 0, 0, 3],
    overpasses: [{ from: [1, 3], to: [1, 0] }],
  });
  assert.deepEqual(w.path, [7, 13, 11, 1]);
  assert.deepEqual(neighbors(w, 11), [1, 13]);
  assert.throws(
    () =>
      migrateWalk(w, planWorld({ map: ["XT", "X=", "X=", "XS"] }), {
        ...restoreWalk(w, undefined),
        at: 13,
      }),
    /no longer exists/,
  );
});
