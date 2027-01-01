import assert from "node:assert/strict";
import { Group, Color } from "three";
import { addFace } from "./yui-face.mjs";
import { secondGeneration } from "./yui-retopo.mjs";
const head = new Group();
const pose = addFace(
  head,
  { iris: () => new Color(), lid: () => new Color(), fringe: [] },
  secondGeneration,
);
const g = head.getObjectByName("YuiIISkin").geometry;
const edges = new Set(),
  boundary = new Map(),
  seen = new Set();
const a = g.index.array;
const adjacent = Array.from({ length: g.attributes.position.count }, () => []);
for (let i = 0; i < a.length; i++) {
  const u = a[i],
    v = a[i % 3 === 2 ? i - 2 : i + 1];
  assert.notEqual(u, v);
  assert(!edges.has(u + ":" + v));
  edges.add(u + ":" + v);
  seen.add(u);
  adjacent[u].push(v);
  adjacent[v].push(u);
}
assert.equal(seen.size, g.attributes.position.count);
const stack = [0];
while (stack.length) {
  const i = stack.pop();
  if (seen.delete(i)) stack.push(...adjacent[i]);
}
assert.equal(seen.size, 0, "detached skin island");
for (const e of edges) {
  const [u, v] = e.split(":");
  if (!edges.has(v + ":" + u)) {
    assert(!boundary.has(u));
    boundary.set(u, v);
  }
}
const loops = [];
while (boundary.size) {
  const start = boundary.keys().next().value;
  let u = start,
    n = 0;
  do {
    const v = boundary.get(u);
    assert(boundary.delete(u));
    u = v;
    n++;
  } while (u !== start);
  loops.push(n);
}
assert.deepEqual(
  loops.sort((x, y) => x - y),
  [96, 96, 140],
);
const rest = g.attributes.position.array.slice();
for (const state of [
  { blink: 1 },
  { wink: 1, smile: 0.7 },
  { smile: 0.5, open: 0.5 },
  { smile: 1, open: 1, blink: 1 },
  {},
]) {
  pose(state);
  for (const attr of Object.values(g.attributes))
    assert(attr.array.every(Number.isFinite));
}
assert.deepEqual(g.attributes.position.array, rest);
// A scrub backwards must recover the same cheek shape and shading.
const snapshot = (amount) => {
  pose({ smile: amount, blink: amount, open: 0.94 * amount });
  return [
    g.attributes.position.array.slice(),
    g.attributes.normal.array.slice(),
  ];
};
const levels = [0.1, 0.25, 0.5, 0.75, 1];
const samples = levels.map(snapshot);
for (const i of [2, 0, 4, 1, 3])
  assert.deepEqual(snapshot(levels[i]), samples[i]);
console.log({ vertices: adjacent.length, triangles: a.length / 3, loops });
