import { it } from "node:test";
import assert from "node:assert/strict";
import { Mesh, Vector3, Triangle } from "three";
import {
  shapeScriptToGlb,
  loadGlb,
  parseShapeScript,
  astToThreeJS,
} from "../src/core/index";

const slope = `parametric {
 segments 4 4
 point (4*u) (u+2*v) (4*v)
}`;
const patch = `grass {
 type fairway
 count 20
 surface {
 ${slope}
 }
 boundary {
 point 0 0
 point 4 0
 point 4 1
 point 1 1
 point 1 4
 point 0 4
 }
}`;
it("clips a sloping mesh to a concave boundary and roots tufts on the same planes", () => {
  const root = astToThreeJS(parseShapeScript(patch));
  const turf = root.children[0] as Mesh;
  const pos = turf.geometry.getAttribute("position");
  let area = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const t = new Triangle().setFromAttributeAndIndices(pos, i, i + 1, i + 2);
    area += t.getArea() * t.getNormal(new Vector3()).y;
  }
  assert.ok(Math.abs(area - 7) < 1e-5);
  const blades = (turf.children[0] as Mesh).geometry.getAttribute("position");
  assert.equal(blades.count, 300);
  for (let i = 0; i < blades.count; i += 5) {
    for (const j of [i, i + 1])
      assert.ok(
        Math.abs(blades.getY(j) - blades.getX(j) / 4 - blades.getZ(j) / 2) <
          1e-5,
      );
  }
  for (let i = 0; i < blades.count; i += 15) {
    const mid = new Vector3()
      .fromBufferAttribute(blades, i + 5)
      .lerp(new Vector3().fromBufferAttribute(blades, i + 6), 0.5);
    assert.ok(mid.x <= 1 || mid.z <= 1);
    assert.ok(Math.abs(mid.y - mid.x / 4 - mid.z / 2) < 1e-5);
  }
});
it("selects an imported node, including its placement, without changing the GLB", async () => {
  const model = await loadGlb(await shapeScriptToGlb(slope), false);
  assert.ok(model.children[0]);
  model.children[0].name = "Fairway";
  const extra = model.children[0].clone();
  extra.position.x = 50;
  extra.name = "Other";
  model.add(extra);
  const opts = { models: new Map([["model.glb", model]]) };
  const glb =
    'model "model.glb" {\n name "Course"\n position 10 1 2\n size 2\n}';
  for (const direct of [true, false]) {
    const script = `${direct ? "" : glb}
grass {
 type green
 count 0
 ${direct ? "surface {\n" + glb + "\n}" : 'target "Course"'}
 node "Fairway"
}`;
    const root = astToThreeJS(parseShapeScript(script), opts);
    assert.equal(root.children.length, direct ? 1 : 2);
    const turf = root.children.at(-1) as Mesh;
    turf.geometry.computeBoundingBox();
    assert.deepEqual(turf.geometry.boundingBox?.min.toArray(), [10, 1, 2]);
    assert.deepEqual(turf.geometry.boundingBox?.max.toArray(), [18, 7, 10]);
    assert.throws(
      () =>
        astToThreeJS(parseShapeScript(script.replace("Fairway", "Bad")), opts),
      /grass node/,
    );
  }
});
it("rejects invalid terrain selections", () => {
  for (const script of [
    'target "unknown"',
    "boundary { point 1 2 }",
    "surface { cube }\n slope 0 0",
    "surface {cube}\n boundary {point 1 2}",
    "surface {cube}\n surface {cube}",
  ])
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript("grass {\n type fairway\n" + script + "\n}"),
        ),
      /grass/,
    );
});

it("uses a horizontal fill and an explicit polygon as terrain", () => {
  for (const shape of [
    "group {\n orientation 0 0 .5\n fill { square { size 4 } }\n}",
    "mesh { polygon {\n point 0 0 0\n point 4 1 0\n point 0 0 4\n} }",
  ]) {
    const script = `grass {\n type rough\n count 1\n surface {\n${shape}\n }\n}`;
    const root = astToThreeJS(parseShapeScript(script));
    assert.equal(root.children[0]?.children.length, 1);
  }
});
