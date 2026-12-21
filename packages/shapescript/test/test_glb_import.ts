import { it } from "node:test";
import assert from "node:assert/strict";
import { Box3, Mesh } from "three";
import {
  shapeScriptToGlb,
  loadGlb,
  parseShapeScript,
  astToThreeJS,
} from "../src/core/index";

it("places repeated instances of an exported GLB with native materials and transforms", async () => {
  const bytes = await shapeScriptToGlb("cube { color 1 0 0 }");
  const model = await loadGlb(bytes, false);
  const script =
    'model "box.glb" {\n position 1 0 0\n size 2\n}\nanimate {\n key 0 position 4 0 0\n key 2 position 5 0 0\n model "box.glb"\n}';
  const nodes = parseShapeScript(script);
  assert.throws(() => astToThreeJS(nodes), /No GLB/);
  const group = astToThreeJS(nodes, { models: new Map([["box.glb", model]]) });
  const bounds = new Box3().setFromObject(group);
  assert.equal(bounds.min.x, 0);
  assert.equal(bounds.max.x, 4.5);
  let count = 0;
  group.traverse((o) => {
    if (o instanceof Mesh) {
      count++;
      assert.equal(o.material.color.getHex(), 0xff0000);
    }
  });
  assert.equal(count, 2);
  assert.throws(() => parseShapeScript('model "https://example.org/a.glb"'));
  await assert.rejects(loadGlb(bytes.slice(0, -1)));
  const external = Buffer.from(bytes);
  external.write('"uri"  ', external.indexOf('"nodes"'));
  await assert.rejects(loadGlb(external), /URI/);
});
