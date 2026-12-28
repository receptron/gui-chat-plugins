import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { compileFields } from "../src/shapescript/fields";
import { runField } from "../src/cli/field";
import mountain from "../demos/fields/Mountain.json";

it("matches the mountain table with a neutral patch and clearing", () => {
  const evaluate = compileFields({
    ...mountain.fields,
    patch: 0.5,
    clearing: 0,
  });
  const point = { x: 0, z: 0, slope: 0, elevation: 1800 };
  const values = mountain.points.map(([, , elevation = 0, slope = 0]) => {
    const { trees, grassLimit, snow } = evaluate({
      ...point,
      elevation,
      slope,
    });
    return [trees, grassLimit, snow];
  });
  assert.deepEqual(values, [
    [1, 1, 0],
    [0.5, 1, 0],
    [0, 1, 0],
    [0, 0.5, 0],
    [0, 0, 0.5],
    [0, 0, 1],
    [0, 0, 0],
  ]);
  assert.equal(evaluate(point).weeds, 0.4);
  assert.equal(
    compileFields({ ...mountain.fields, clearing: 1 })(point).weeds,
    1,
  );
  assert.equal(
    compileFields({ ...mountain.fields, clearing: 0, canopy: 1 })(point).weeds,
    0.06,
  );
});
it("samples world noise continuously at a shared edge regardless of tile order", () => {
  const sample = compileFields(mountain.fields);
  const point = (x: number) => sample({ x, z: -4, slope: 0, elevation: 2100 });
  const left = [-2, -1, 0].map(point),
    right = [2, 1, 0].map(point);
  assert.deepEqual(left[2], right[2]);
  assert.notEqual(left[0]?.patch, right[0]?.patch);
  assert.ok(
    Math.abs(Number(point(-0.0001).patch) - Number(point(0.0001).patch)) <
      0.001,
  );
  assert.equal(
    point(0).trees,
    compileFields({ ...mountain.fields, snowLine: 3100 })({
      x: 0,
      z: -4,
      slope: 0,
      elevation: 2100,
    }).trees,
  );
});
it("rejects cycles, unchecked operators, excessive work and invalid results", () => {
  assert.throws(() => compileFields({ a: "b", b: "a" }), /Cyclic/);
  assert.throws(() => compileFields({ a: "nope" }), /Unknown/);
  assert.throws(() => compileFields({ a: ["constructor", 1, 0] }), /operator/);
  assert.throws(() => compileFields({ a: ["noise", 0, 42] }), /period/);
  assert.throws(
    () =>
      compileFields({
        a: Array.from({ length: 26 }).reduce<unknown>((a) => ["+", a, 0], 0),
      }),
    /budget/,
  );
  assert.throws(
    () =>
      compileFields({ a: ["/", 1, 0] })({ x: 0, z: 0, elevation: 0, slope: 0 }),
    /finite/,
  );
});
it("samples a local height survey on a grid, including one-sided edge slopes", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "fields-"));
  try {
    const registration = [2, 2, 0.5, 0.5, 0, 0.5, 0, 0.5];
    await writeFile(
      join(cwd, "t.zip"),
      zipSync({
        "terrain.json": new TextEncoder().encode(
          JSON.stringify({
            size: [2, 2],
            height: registration,
            surface: registration,
            datum: 2,
          }),
        ),
        "height.f32": new Uint8Array(new Float32Array([2, 4, 2, 4]).buffer),
        "surface.u8": new Uint8Array(4),
      }),
    );
    const grid = { x: -1, z: -1, step: 1, columns: 3, rows: 1 };
    const write = (columns: number) =>
      writeFile(
        join(cwd, "a.json"),
        JSON.stringify({
          grid: { ...grid, columns },
          fields: { height: "elevation" },
          datum: 1,
        }),
      );
    await write(3);
    const args = ["sample", "a.json", "--terrain", "t.zip"];
    let text = "";
    await runField(args, cwd, (s) => {
      text += s;
    });
    assert.deepEqual(
      JSON.parse(text).samples.map((s: Record<string, number>) => [
        s.height,
        s.slope,
      ]),
      [
        [-1, 45],
        [0, 45],
        [1, 45],
      ],
    );
    await write(4);
    await assert.rejects(
      runField(args, cwd, () => {}),
      /outside/,
    );
    await write(16385);
    await assert.rejects(
      runField(args, cwd, () => {}),
      /16384/,
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

import grove from "../demos/fields/Grove.json";
import { scatterFields } from "../src/cli/fieldScatter";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";

it("shares crown coverage across tile edges and preserves stable placement IDs", () => {
  const placed = (x: number, columns: number) =>
    JSON.parse(
      scatterFields(
        { ...grove, grid: { ...grove.grid, x, columns } },
        undefined,
        0,
        true,
      ),
    ).placements as { id: string; canopy: number }[];
  const all = placed(-8, 17),
    split = [...placed(0, 9), ...placed(-8, 8)];
  assert.ok(all.some((v) => v.canopy > 0 && v.canopy < 1));
  assert.equal(new Set(all.map((v) => v.id)).size, all.length);
  assert.deepEqual(
    new Map(all.map((v) => [v.id, v])),
    new Map(split.map((v) => [v.id, v])),
  );
});

it("emits buildable ShapeScript with per-copy shader parameters", async () => {
  const input = {
    ...grove,
    scatter: {
      ...grove.scatter,
      lower: {
        ...grove.scatter.lower,
        material: "Leaf",
        params: ["weeds", "patch", "canopy", 1],
      },
    },
  };
  const cwd = await mkdtemp(join(tmpdir(), "grove-"));
  try {
    await writeFile(join(cwd, "field.json"), JSON.stringify(input));
    let script = "";
    await runField(["scatter", "field.json"], cwd, (s) => {
      script += s;
    });
    assert.match(script, /material Leaf/);
    assert.ok(new Set(script.match(/params .+/g)).size > 1);
    const root = astToThreeJS(
      parseShapeScript(
        `define Leaf shader {
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return base * params.x; }"
}
` + script,
      ),
    );
    disposeObject3D(root);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
it("rejects self-dependent trees and invalid scatter options", () => {
  const check = (fields: object, scatter: object) =>
    scatterFields(
      {
        ...grove,
        fields: { ...grove.fields, ...fields },
        scatter: { ...grove.scatter, ...scatter },
      },
      undefined,
      0,
      false,
    );
  assert.throws(() => check({ trees: "canopy" }, {}), /Unknown field/);
  assert.throws(() => check({}, { radius: 9 }), /radius/);
  assert.throws(
    () => check({}, { upper: { ...grove.scatter.upper, model: "bad {" } }),
    /identifier/,
  );
  assert.throws(() => check({ trees: 2 }, {}), /accept/);
});
