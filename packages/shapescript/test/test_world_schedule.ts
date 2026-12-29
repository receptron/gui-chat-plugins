import { it } from "node:test";
import assert from "node:assert/strict";
import { planWorld } from "../src/cli/world";
import { scheduleWorld } from "../src/cli/worldSchedule";
const map = planWorld({ map: ["ST", "XX"], density: 0, rise: 0, cell: 4 });
const gate = {
  min: [1.8, 0, -0.5],
  max: [2.2, 2, 0.5],
  travel: [0, 0, 4],
  time: [2, 4],
};
const mesh = { sweeps: [gate] };
it("waits until a complete crossing fits and holds the final pose", () => {
  const r = scheduleWorld(map, 0, 0, mesh, "0,1,6");
  assert.deepEqual(r, {
    start: 0,
    step: 1,
    path: [0, 0, 0, 0, 1],
    arrival: 4,
    waits: 3,
  });
  assert.throws(
    () => scheduleWorld(map, 0, 0, mesh, "0,1,3"),
    /No collision-free/,
  );
  assert.equal(scheduleWorld(map, 0, 0, mesh, "5,0.5,2").arrival, 5.5);
  assert.equal(map.collision, undefined);
});
it("does not wait in the path of another obstacle", () => {
  const hazard = {
    ...gate,
    min: [-0.2, 0, -2],
    max: [0.2, 2, -1],
    time: [0, 1],
  };
  assert.throws(
    () => scheduleWorld(map, 0, 0, { sweeps: [gate, hazard] }, "0,1,6"),
    /No collision-free/,
  );
});
it("takes an earlier detour but avoids pacing on ties", () => {
  const open = planWorld({ map: ["ST", ".."], density: 0, rise: 0, cell: 4 });
  assert.deepEqual(scheduleWorld(open, 0, 0, mesh, "0,1,6").path, [0, 2, 3, 1]);
  const tied = { sweeps: [{ ...gate, time: [1, 3] }] };
  assert.deepEqual(scheduleWorld(open, 0, 0, tied, "0,1,6").path, [0, 0, 0, 1]);
  open.trees[2] = "tree:0:1";
  assert.deepEqual(
    scheduleWorld(open, 0, 0, mesh, "0,1,6").path,
    [0, 0, 0, 0, 1],
  );
});
it("rejects ambiguous and unbounded schedule inputs", () => {
  for (const t of [
    "0,-1,8",
    "0,0,4",
    "0,1,121",
    "0,1,",
    "1,2,3,4",
    "0,1,1.1",
    "0,90000,1",
  ])
    assert.throws(() => scheduleWorld(map, 0, 0, mesh, t), /schedule/);
  assert.throws(
    () => scheduleWorld(map, 0, 0, { ...mesh, window: [0, 2] }, "0,1,6"),
    /window/,
  );
});
