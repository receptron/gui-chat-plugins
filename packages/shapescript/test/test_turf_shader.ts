import { it } from "node:test";
import assert from "node:assert/strict";
import { Mesh, Vector3 } from "three";
import {
  Survey,
  surveyLOD,
  parseShapeScript,
  astToThreeJS,
} from "../src/core/index";
import { linkParts } from "../src/shapescript/parser";
import { seekPose } from "../src/shapescript/pose";

const ref = "demo/links@1.0";
const draw = (body: string, data?: Survey) =>
  astToThreeJS(
    parseShapeScript(
      linkParts(
        `import "${ref}" as Links
${body}`,
        new Map([
          [
            ref,
            `shader {
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base){return base;}"
}`,
          ],
        ]),
      ),
    ),
    data ? { models: new Map([["terrain.zip", data]]) } : {},
  );
it("pins a published turf shader without changing a putt or growing on the cup or bunker", () => {
  const scene = `grass {
 type green
 size 1.5 2
 bunker -.56 .38 .21 .32
 cup 0 0
 putt .054 .8 0 -1
 duration 4
 }`;
  const plain = draw(scene);
  const root = draw(
    scene.replace("type green", "type green\n turfShader Links"),
  );
  for (const t of [0, 0.4, 1.3, 3, 0.1]) {
    seekPose(root, t);
    seekPose(plain, t);
    const ball = root.getObjectByName("putt");
    assert.ok(ball);
    assert.deepEqual(ball.position, plain.getObjectByName("putt")?.position);
  }
  const ground = root.children[0] as Mesh;
  const patch = ground.children[0] as Mesh;
  const index = patch.geometry.getIndex();
  assert.ok(index && index.count > 0);
  const p = patch.geometry.getAttribute("position");
  const edges = ground.geometry.getAttribute("edges");
  for (let j = 0; j < index.count; j++) {
    const i = index.getX(j);
    assert.ok(edges.getY(i) > 0);
    assert.ok(Math.hypot(p.getX(i), p.getZ(i)) > 0.056);
  }
  root.traverse((o) => {
    if (o instanceof Mesh) assert.ok(!o.geometry.hasAttribute("rootY"));
  });
});
it("keeps the selected survey class partitioned across camera LOD changes", () => {
  const data = new Survey(
    new Float32Array([10, 12, 14, 16]),
    new Uint8Array([3, 3, 6, 3, 7, 9]),
    {
      height: [2, 2, 0.5, 0, 0.5, 0.5, -0.5, 0],
      surface: [3, 2, 1, 1, 0, 0.5, 0, 0.5],
      size: [2, 2],
      datum: 10,
    },
  );
  const root = draw(
    `terrain {
 heightMap "height.f32"
 surfaceMap "surface.u8"
 turfShader Links
 turfClass fairway
 }`,
    data,
  );
  const lod = surveyLOD(root);
  const tile = root.children[0]?.children[0] as Mesh;
  const custom = tile.children[0] as Mesh;
  for (const d of [1000, 0, 120, 1000]) {
    lod(new Vector3(0, d, 0));
    const p = custom.geometry.getAttribute("position");
    const index = custom.geometry.getIndex();
    assert.ok(index && index.count > 0);
    assert.equal(
      (tile.geometry.getIndex()?.count ?? 0) + index.count,
      6 * (Math.sqrt(p.count) - 1) ** 2,
    );
    for (const i of index.array)
      assert.equal(data.surface(p.getX(i), p.getZ(i)), 3);
  }
});
it("rejects attempts to paint a bunker and duplicate turf shaders", () => {
  assert.throws(
    () => draw("grass {\n type bunker\n turfShader Links\n}"),
    /grass surface/,
  );
  assert.throws(
    () => draw("grass {\n type green\n turfShader Links\n turfShader Links\n}"),
    /Duplicate/,
  );
});
