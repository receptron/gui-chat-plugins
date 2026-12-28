import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

function tree(type: string, fields = "") {
  const script = `tree { type ${type}
    ${fields}
  }`;
  const mesh = astToThreeJS(parseShapeScript(script)).children[0];
  assert.ok(mesh instanceof T.Mesh);
  return mesh.geometry as T.BufferGeometry;
}
const species = ["oak", "birch", "pine", "kiawe"];
const positions = (g: T.BufferGeometry) => g.getAttribute("position").array;
const colors = (g: T.BufferGeometry) => g.getAttribute("color").array;

it("keeps the original tree at maturity and narrows a sapling relative to its height", () => {
  const size = (g: T.BufferGeometry) =>
    new T.Box3()
      .setFromBufferAttribute(g.getAttribute("position") as T.BufferAttribute)
      .getSize(new T.Vector3());
  for (const type of species) {
    const original = tree(type);
    const mature = tree(type, "age 1\n pruning 0\n season summer");
    assert.deepEqual(positions(original), positions(mature));
    assert.deepEqual(colors(original), colors(mature));
    const h = size(original),
      small = size(tree(type, "age 0"));
    assert.ok(Math.abs(small.y / h.y - 0.35) < 1e-6);
    assert.ok(small.x / small.y < h.x / h.y);
  }
});

it("prunes lower tiers without resampling surviving branches or grove placements", () => {
  for (const type of species) {
    const full = positions(tree(type, "count 2"));
    const lifted = positions(tree(type, "count 2\n pruning 1"));
    if (type === "kiawe") {
      assert.equal(lifted.length, full.length);
      assert.ok(Number(lifted[4]) > Number(full[4]));
    } else {
      assert.ok(lifted.length < full.length);
      assert.deepEqual(lifted.slice(-150), full.slice(-150));
    }
  }
});

it("changes leaf palettes with seasons and sheds deciduous foliage only", () => {
  for (const type of species) {
    const summer = tree(type),
      winter = tree(type, "season winter");
    for (const season of ["spring", "autumn"]) {
      const other = tree(type, "season " + season);
      assert.deepEqual(positions(other), positions(summer));
      assert.notDeepEqual(colors(other), colors(summer));
    }
    if (type === "birch" || type === "oak")
      assert.ok(positions(winter).length < positions(summer).length / 4);
    else assert.deepEqual(positions(winter), positions(summer));
  }
  const custom = "color .1 .2 .3";
  assert.deepEqual(
    colors(tree("oak", custom)),
    colors(tree("oak", custom + "\n season autumn")),
  );
});

it("restricts maturity, pruning and seasons to valid tree fields", () => {
  for (const bad of [
    "age -.1",
    "pruning 1.01",
    "season fall",
    "season 1",
    "age .2\nage .4",
  ])
    assert.throws(() => tree("oak", bad), /tree/);
  for (const field of ["age .4", "pruning 1", "season autumn"])
    assert.throws(
      () => astToThreeJS(parseShapeScript("grass { " + field + " }")),
      /grass/,
    );
});
