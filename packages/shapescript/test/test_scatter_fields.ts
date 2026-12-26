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

it("preserves scale randomness on sites shared by two masks", () => {
  const all = sample("scaleBy .1 + rnd");
  const subset = sample("accept siteId < 24\nscaleBy .1 + rnd");
  assert.deepEqual(subset, all.slice(0, 24));
});

it("leaves the enclosing random stream and names untouched", () => {
  const root = astToThreeJS(
    parseShapeScript(`define elevation 9
seed 42
define first rnd
seed 42
scatter {
 count 12
 accept rnd
 scaleBy 1 + rnd
 surface { sphere }
 cube
}
cube { position elevation rnd - first 0 }`),
    {},
  );
  try {
    assert.deepEqual(root.children.at(-1)?.position.toArray(), [9, 0, 0]);
  } finally {
    disposeObject3D(root);
  }
});

it("thins in candidate order in 3D without refilling excluded or crowded sites", () => {
  const all = sample("scaleBy 1 + rnd");
  const candidates = all.filter(
    ([x], id) => id % 3 !== 1 && Math.abs(x ?? 0) >= 0.45,
  );
  const kept: number[][] = [];
  for (const row of candidates) {
    const p = new THREE.Vector3().fromArray(row);
    if (
      kept.every((q) => p.distanceTo(new THREE.Vector3().fromArray(q)) >= 0.8)
    )
      kept.push(row);
  }
  assert.ok(kept.length > 10 && kept.length < candidates.length);
  const mask =
    "exclude abs(site.x) < .45\naccept siteId % 3 <> 1\nscaleBy 1 + rnd";
  assert.deepEqual(sample(mask + "\nminSpacing .8"), kept);
  assert.deepEqual(sample("minSpacing .8\n" + mask), kept);
  assert.deepEqual(sample(mask + "\nminSpacing 0"), candidates);
  assert.deepEqual(sample("minSpacing 100"), sample("").slice(0, 1));
  assert.deepEqual(sample("exclude siteId >= 0\nminSpacing 1"), []);
});
it("does not consume the random streams of other scatter masks", () => {
  const mask = "accept rnd\nscaleBy .5 + rnd";
  assert.deepEqual(sample(mask), sample(mask + "\nexclude rnd < 0"));
});
it("rejects bad or duplicate exclusions and thinning distances", () => {
  for (const f of [
    "exclude 1",
    "exclude siteId > 0\nexclude siteId > 1",
    "minSpacing -1",
    "minSpacing 1\nminSpacing 2",
    "minSpacing siteId",
    "minSpacing 1 > 0",
  ])
    assert.throws(() => sample(f), /exclude|minSpacing|siteId/);
});
