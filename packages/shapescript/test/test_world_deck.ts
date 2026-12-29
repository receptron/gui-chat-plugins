import { Survey } from "../src/shapescript/survey";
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

function ravine() {
  const grid = [9, 9, 4, 1, 0, 4, 0, 1];
  const heights = new Float32Array(81);
  heights[36] = 3;
  heights[44] = 3.25;
  return new Survey(heights, new Uint8Array(81), {
    height: grid,
    surface: grid,
    size: [8, 8],
    datum: 0,
  });
}
const crossing = {
  map: spec.map,
  origin: [-4, -4],
  overpasses: spec.overpasses,
};
it("crosses surveyed banks within one step and keeps their lower path separate", () => {
  const survey = ravine();
  const w = planWorld(crossing, survey);
  assert.deepEqual(w.path, [3, 13, 5]);
  assert.deepEqual(neighbors(w, 13), [5, 3]);
  assert.equal(w.decks?.[4]?.height, 3.25);
  assert.deepEqual(
    planWorld({ ...crossing, map: below.map }, survey).path,
    [1, 4, 7],
  );
  survey.mask[40] = 9;
  const wet = planWorld(crossing, survey);
  assert.deepEqual(wet.path, w.path);
  assert.throws(
    () => planWorld({ ...crossing, map: below.map }, survey),
    /Unreachable/,
  );
  assert.throws(() => planWorld({ ...crossing, step: 0.2 }, survey), /aligned/);
});
it("rejects ridge intrusions into the slab including subcell peaks over water", () => {
  const survey = ravine();
  survey.mask[40] = 9;
  survey.heights[41] = 3.1;
  assert.throws(() => planWorld(crossing, survey), /intersects terrain/);
  survey.heights[41] = 3;
  assert.deepEqual(planWorld(crossing, survey).path, [3, 13, 5]);
});

it("keeps subcell water barriers on the lower level of a surveyed span", () => {
  const grid = [13, 2, 6, 1, 0, 0.5, 0, 0.25];
  const survey = new Survey(new Float32Array(26), new Uint8Array(26), {
    height: grid,
    surface: grid,
    size: [12, 4],
    datum: 0,
  });
  survey.heights[0] = survey.heights[12] = 3;
  const map = {
    map: ["S..T", "XXXX"],
    origin: [-6, -2],
    overpasses: [{ from: [0, 0], to: [3, 0] }],
  };
  assert.deepEqual(neighbors(planWorld(map, survey), 1), [2]);
  survey.mask[6] = 9;
  const w = planWorld(map, survey);
  assert.deepEqual(neighbors(w, 1), []);
  assert.deepEqual(w.path, [0, 9, 10, 3]);
  survey.mask[0] = 9;
  assert.throws(
    () => planWorld({ ...map, map: ["=..T", "SXXX"] }, survey),
    /dry survey banks/,
  );
});
