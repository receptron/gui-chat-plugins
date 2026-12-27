import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { Mesh, LOD, PerspectiveCamera } from "three";
const grove = `export define Grove material {
 color .1 .2 .1
 params .08 0 .2 42
 scatter {
  density params.x
  minSpacing params.y
  size 1 - params.z 1 + params.z
  seed params.w
  turn 1
  cone { size .2 1 .2 }
 }
}`;
const plot = (params = "") => `cube {
 size 30 .02 30
 position 8 2 3
 material Grove
 ${params}
}`;
function build(source: string) {
  return astToThreeJS(parseShapeScript(source)).children.map((group) =>
    group.children.map((o) => o.position.toArray()),
  );
}
it("uses the transformed top area exactly once and keeps the support", () => {
  const [a = [], b = [], c = [], d = [], e = []] = build(
    [
      grove,
      plot(),
      plot("params .04 0 .2 42"),
      plot("params 0 0 .2 42"),
      plot("params .08 0 .2 43"),
      plot(),
    ].join("\n"),
  );
  assert.equal(a.length, 73);
  assert.equal(b.length, 37);
  assert.deepEqual(a.slice(0, 36), b.slice(0, 36));
  assert.deepEqual(a, e);
  assert.notDeepEqual(a, d);
  assert.deepEqual(c, [[8, 2, 3]]);
  for (const [x = 0, y = 0, z = 0] of a.slice(0, -1)) {
    assert.ok(
      x >= -7 && x <= 23 && Math.abs(y - 2.01) < 1e-5 && z >= -12 && z <= 18,
    );
  }
});
it("shares a prototype without duplicating a parent transform", () => {
  const [group] = astToThreeJS(
    parseShapeScript(grove + "\ntranslate 4 0 0\n" + plot("params .2 3 .1 7")),
  ).children;
  assert.ok(group);
  const copies = group.children.slice(0, -1);
  assert.ok(copies.length > 1 && copies.length < 180);
  assert.equal(group.position.x, 0);
  assert.equal(group.children.at(-1)?.position.x, 12);
  assert.equal((copies[0] as Mesh).geometry, (copies[1] as Mesh).geometry);
  for (const copy of copies)
    for (const other of copies)
      if (copy !== other)
        assert.ok(copy.position.distanceTo(other.position) >= 3);
});
it("refuses unsupported prototypes, caller variables and unbounded requests", () => {
  for (const bad of [
    "surface { cube }",
    "animate { cube }",
    "scatter { cube }",
  ])
    assert.throws(
      () => parseShapeScript(grove.replace("turn 1", bad)),
      /static prototype|implicit surface/,
    );
  assert.throws(
    () =>
      build(
        "define outside 1\n" +
          grove.replace("params.x", "outside") +
          "\n" +
          plot(),
      ),
    /outside/,
  );
  assert.throws(
    () => build(grove + "\n" + plot("params 1000 0 0 1")),
    /density/,
  );
});
it("gives each placement independent LOD selection without changing roots", () => {
  const source = grove.replace(
    "cone { size .2 1 .2 }",
    `lod {
 near 5 { cone }
 medium 12 { cube }
 far {}
 }`,
  );
  const [plotGroup] = astToThreeJS(
    parseShapeScript(source + "\n" + plot("params .01 0 0 42")),
  ).children;
  const lods = plotGroup?.children.filter((o) => o.type === "LOD") as LOD[];
  assert.equal(lods.length, 9);
  const camera = new PerspectiveCamera();
  const a = lods[0],
    b = lods[1];
  assert.ok(a && b);
  const root = a.position.clone();
  const before = b.getCurrentLevel();
  for (const [level, d] of [1, 6, 15, 1].entries()) {
    camera.position.copy(root);
    camera.position.z += d;
    camera.updateMatrixWorld();
    a.updateMatrixWorld();
    a.update(camera);
    assert.equal(a.getCurrentLevel(), level % 3);
    assert.deepEqual(a.position, root);
    assert.equal(b.getCurrentLevel(), before);
  }
});
