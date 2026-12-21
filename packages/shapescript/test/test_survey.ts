import { it } from "node:test";
import assert from "node:assert/strict";
import { Mesh, Vector3 } from "three";
import {
  Survey,
  surveyLOD,
  parseShapeScript,
  astToThreeJS,
} from "../src/core/index";
const grid = {
  height: [2, 2, 0.5, 0, 0.5, 0.5, -0.5, 0],
  surface: [3, 2, 1, 1, 0, 0.5, 0, 0.5],
  size: [2, 2],
  datum: 10,
};
const heights = new Float32Array([10, 12, 14, 16]);
const mask = new Uint8Array([0, 1, 2, 3, 4, 5]);
const data = new Survey(heights, mask, grid);
const source =
  'terrain {\n heightMap "height.f32"\n surfaceMap "surface.u8"\n surface 2 firstcut\n}';
const draw = (s: string) =>
  astToThreeJS(parseShapeScript(s), {
    models: new Map([["terrain.zip", data]]),
  });
it("registers independently rotated height and class rasters", () => {
  assert.equal(data.elevation(0, 0), 3);
  assert.equal(data.elevation(1, -1), 0);
  assert.equal(data.elevation(-10, 10), 6);
  assert.equal(data.surface(1, -1), 2);
  assert.equal(data.surface(-1, 1), 3);
  const root = draw(source);
  const lod = surveyLOD(root);
  const tile = root.children[0]!.children[0] as Mesh;
  const coarse = tile.geometry.getAttribute("position").count;
  lod(new Vector3());
  assert.ok(tile.geometry.getAttribute("position").count > coarse);
  lod(new Vector3(0, 1000, 0));
  assert.equal(tile.geometry.getAttribute("position").count, coarse);
});
it("rejects invalid survey dimensions, elevation, duplicate classes and missing assets", () => {
  assert.throws(() => new Survey(heights, mask.slice(1), grid), /grid/);
  assert.throws(
    () => new Survey(new Float32Array(4).fill(NaN), mask, grid),
    /elevation/,
  );
  assert.throws(
    () => draw(source.replace("firstcut", "firstcut\n surface 2 tee")),
    /Duplicate/,
  );
  assert.throws(
    () => draw(source.replace("firstcut", "sand")),
    /Invalid terrain/,
  );
  assert.throws(() => astToThreeJS(parseShapeScript(source)), /upload_model/);
});
