import { it } from "node:test";
import assert from "node:assert/strict";
import { planWorld } from "../src/cli/world";
import { restoreWalk, neighbors } from "../src/cli/walk";
const example = { map: ["S~T", ".=.", "X.."], seed: 3, density: 1 };
it("reserves a walk over the bridge before placing trees and keeps stable IDs", () => {
  const w = planWorld(example);
  assert.deepEqual(w.path, [0, 3, 4, 5, 2]);
  assert.deepEqual(w.trees, { 7: "tree:1:2", 8: "tree:2:2" });
  for (const [i, j] of w.path.entries())
    if (i) assert.ok(neighbors(w, Number(w.path[i - 1])).includes(j));
  assert.deepEqual(planWorld(example), w);
});
it("refuses blocked start, cliff, wrap-around and malformed world", () => {
  for (const opt of [
    { map: ["SX", "XT"] },
    { map: ["XS", "TX"] },
    { ...example, rise: 1 },
    { map: ["S~T", "X~X"] },
  ])
    assert.throws(() => planWorld(opt), /Unreachable goal/);
  for (const opt of [
    { map: ["ST", "..."] },
    { map: ["SS", "TT"] },
    { ...example, seed: -1 },
    { ...example, heights: [1] },
  ])
    assert.throws(() => planWorld(opt));
});
it("reloads cut tree deltas only into the matching map, checking reachable positions", () => {
  const w = planWorld(example),
    s = { ...restoreWalk(w, undefined), at: 7 };
  assert.throws(() => restoreWalk(w, s), /unreachable/);
  const cut = { ...s, removed: ["tree:1:2"] };
  assert.deepEqual(restoreWalk(w, JSON.parse(JSON.stringify(cut))), cut);
  for (const save of [
    { ...cut, at: 6 },
    { ...cut, dir: 4 },
    { ...cut, removed: ["tree:90:1"] },
    { ...cut, key: "old" },
  ])
    assert.throws(() => restoreWalk(w, save));
});
