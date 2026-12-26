import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import * as THREE from "three";

function sample(fields: string) {
  const root = astToThreeJS(
    parseShapeScript(`define band(p) { if p.y > 0 { 1 } else { 0 } }
scatter {
 count 120
 seed 12
 ${fields}
 surface { sphere { size 4 } }
 cube
}`),
    {},
  );
  const data: number[][] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh)
      data.push([...o.position.toArray(), o.scale.x]);
  });
  disposeObject3D(root);
  return data;
}
it("filters an existing set without moving surviving sites", () => {
  const all = sample("");
  assert.equal(all.length, 120);
  const top = all.filter((row) => (row[1] ?? 0) > 0);
  assert.ok(top.length > 20 && top.length < 100);
  assert.deepEqual(sample("accept band(site)"), top);
  assert.deepEqual(sample("accept elevation > 0"), top);
  assert.deepEqual(sample("accept 0"), []);
  assert.deepEqual(sample("accept 1"), all);
});
it("uses the same local slope and normal for placement and size", () => {
  const result = sample("accept slopeDegrees < 90\nscaleBy 1 + siteNormal.y");
  assert.ok(result.length > 20 && result.every((row) => (row[3] ?? 0) > 1));
  assert.deepEqual(
    result,
    sample("accept siteNormal.y > 0\nscaleBy 1 + siteNormal.y"),
  );
});
it("keeps independent streams for filtering and size", () => {
  const a = sample("accept .4");
  assert.ok(a.length > 10 && a.length < 100);
  assert.deepEqual(a, sample("accept .4"));
  assert.deepEqual(
    a.map((row) => row.slice(0, 3)),
    sample("accept .4\nscaleBy 1 + rnd").map((row) => row.slice(0, 3)),
  );
  assert.equal(sample("accept siteId < 5").length, 5);
});
it("rejects invalid fields and duplicates", () => {
  for (const line of [
    "accept 2",
    "accept -.1",
    "scaleBy 0",
    "scaleBy -1",
    "accept 1\naccept 1",
  ])
    assert.throws(() => sample(line), /accept|scaleBy/);
});
