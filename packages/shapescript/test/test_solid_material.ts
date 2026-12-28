import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Mesh } from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { evaluateShade } from "../src/shapescript/shadeCpu";
import { glslInfo } from "../src/shapescript/glsl";

const source = (name: string) =>
  readFileSync(
    new URL("../demos/materials/" + name + ".shape", import.meta.url),
    "utf8",
  );
for (const name of ["Cedar", "Marble"]) {
  it(name + " reproduces the two sides of the original cut", () => {
    const script = source(name);
    const shader = script.split('"')[1];
    assert.ok(shader);
    const sample = (sign: number, seed = 42) =>
      evaluateShade(
        shader,
        [sign * 0.32, 0.12, 0.18],
        [0, 1, 0],
        [0.52, 0.33, 0.15],
        name === "Cedar" ? [17, 0.042, 0.0007, 0.26] : [7, 0.34, 0.085, 0.2],
        0,
        [-sign * 0.32, 0, 0, seed],
      );
    assert.deepEqual(sample(-1), sample(1));
    assert.notDeepEqual(sample(-1), sample(1, 12));
    const group = astToThreeJS(parseShapeScript(script));
    const offsets: number[] = [];
    group.traverse((o) => {
      if (o instanceof Mesh) offsets.push(o.material.userData.glslStock[0]);
    });
    assert.deepEqual(offsets, [-0.32, 0.32].map(Math.fround));
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript(script.replace("stock 0 0 0", "stock 0 0")),
        ),
      /stock|four|4/,
    );
  });
}
it("stock and layer remain distinct from locals of the same name", () => {
  const f =
    "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec4 stock) {float layer = 1.; return Surface(base,layer,vec3(0.),.5,0.,1.);}";
  assert.ok(glslInfo(f).stock);
  assert.ok(
    !glslInfo(
      f
        .replace("vec4 stock", "float layer")
        .replace("float layer =", "float stock ="),
    ).stock,
  );
  assert.throws(
    () => astToThreeJS(parseShapeScript("cube { stock 0 0 0 42 }")),
    /stock/,
  );
});
it("samples signed relief, RGB and all independent surface outputs", () => {
  const f =
    "Surface shade(vec3 p,vec3 n,vec3 base,vec4 params,float time){vec3 axis=cross(p,n);return Surface(axis.zxy,-params.x*time,base*4.,.25,.5,.75);}";
  assert.deepEqual(
    evaluateShade(f, [1, 0, 0], [0, 1, 0], [0.5, 1, -1], [0.25, 0, 0, 0], 2),
    {
      color: [1, 0, 0],
      height: -0.5,
      emission: [2, 4, 0],
      roughness: 0.25,
      metallicity: 0.5,
      coverage: 0.75,
    },
  );
  assert.throws(() =>
    evaluateShade(f.replace("cross(p,n)", "dFdx(p)"), [], [], [], [], 0),
  );
});
