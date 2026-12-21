import { surfaceDistances } from "../src/shapescript/survey";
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
  const tile = root.children[0]?.children[0] as Mesh;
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

const palette = Array.from({ length: 10 }, (_, i) => i);
it("reduces staircase error on a diagonal while keeping the source codes", () => {
  const n = 64;
  const mask = Uint8Array.from({ length: n * n }, (_, i) =>
    i % n < Math.floor(i / n) / 3 + 14 ? 3 : 4,
  );
  const source = mask.slice();
  const field = surfaceDistances(mask, n, n, palette);
  let before = 0,
    after = 0;
  for (let y = 6; y < n - 6; y++) {
    const right = Math.ceil(y / 3 + 14);
    const i = 2 * (y * n + right);
    assert.equal(field[i - 2], 3);
    assert.equal(field[i], 4);
    const crossing =
      right -
      1 +
      (field[i - 1] as number) /
        ((field[i - 1] as number) + (field[i + 1] as number));
    const expected = y / 3 + 14 - 1 / 6;
    before += Math.abs(right - 0.5 - expected);
    after += Math.abs(crossing - expected);
  }
  assert.deepEqual(mask, source);
  assert.ok(after < before * 0.45, JSON.stringify({ before, after }));
});
it("preserves narrow paths, three-way contacts and merged rough codes", () => {
  const mask = Uint8Array.from({ length: 81 }, (_, i) =>
    i % 9 === 4 ? 7 : i % 9 < 4 ? 1 : i < 45 ? 4 : 6,
  );
  const field = surfaceDistances(mask, 9, 9, palette);
  for (let i = 0; i < 81; i++) {
    assert.equal(field[2 * i], mask[i]);
    if (Math.abs((i % 9) - 4) <= 1) assert.equal(field[2 * i + 1], 85);
  }
  const rough = surfaceDistances(new Uint8Array([1, 2, 2, 1]), 2, 2, [0, 1, 1]);
  assert.deepEqual([...rough], [1, 255, 1, 255, 1, 255, 1, 255]);
});

it("sculpts remapped sand without modifying the survey or adjacent turf", () => {
  const n = 65;
  const mask = Uint8Array.from({ length: n * n }, (_, i) =>
    Math.abs((i % n) - 32) < 16 ? 42 : 3,
  );
  const survey = new Survey(new Float32Array(4).fill(10), mask, {
    ...grid,
    size: [16, 16],
    surface: [n, n, 32, 4, 0, 32, 0, 4],
  });
  function make(depth: string) {
    const root = astToThreeJS(
      parseShapeScript(
        source.replace("surface 2 firstcut", "surface 42 bunker\n" + depth),
      ),
      {
        models: new Map([["terrain.zip", survey]]),
      },
    );
    const lod = surveyLOD(root);
    const mesh = root.children[0]?.children[0] as Mesh;
    assert.ok(mesh instanceof Mesh);
    for (const y of [1000, 350, 130, 10]) {
      lod(new Vector3(0, y, 0));
      const pos = mesh.geometry.getAttribute("position");
      assert.equal(pos.getY(0), 0);
      const middle = (pos.count - 1) / 2;
      assert.ok(
        Math.abs(
          pos.getY(middle) + (depth ? Number(depth.split(" ")[1]) : 0.32),
        ) < 1e-6,
      );
    }
  }
  make("");
  make("bunkerDepth 0");
  make("bunkerDepth .55");
  assert.equal(survey.elevation(0, 0), 0);
  assert.equal(survey.surface(0, 0), 42);
  assert.throws(() => make("bunkerDepth 3"), /Invalid terrain/);
  assert.throws(() => make("bunkerDepth -1"), /Invalid terrain/);
});
it("rounds a single sand spur without removing detached sand or editing the mask", () => {
  const mask = Uint8Array.from({ length: 49 }, (_, i) =>
    i >= 28 || i === 24 || i === 8 ? 6 : 3,
  );
  const field = surfaceDistances(mask, 7, 7, palette);
  assert.equal(field[48], 3);
  assert.equal(field[16], 6);
  assert.equal(field[62], 6);
  assert.equal(mask[24], 6);
});

it("keeps the verge aligned as rough gives way to fairway beside a diagonal path", () => {
  const n = 48;
  for (const road of [7, 8]) {
    const field = (split: boolean) =>
      surfaceDistances(
        Uint8Array.from({ length: n * n }, (_, i) => {
          const y = Math.floor(i / n);
          const x = (i % n) - Math.floor(y / 3) - 12;
          return x >= 0 && x < 6 ? road : split && y >= 24 ? 3 : 1;
        }),
        n,
        n,
        palette,
      );
    const plain = field(false),
      junction = field(true);
    for (let y = 18; y <= 30; y++) {
      const x = Math.floor(y / 3) + 12;
      for (const dx of [-1, 0, 5, 6]) {
        const k = 2 * (y * n + x + dx) + 1;
        assert.equal(junction[k], plain[k]);
      }
    }
  }
});
