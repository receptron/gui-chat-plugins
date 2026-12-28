import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
function compiled(m: T.Material) {
  const shader = {
    uniforms: {} as Record<string, T.IUniform>,
    vertexShader: T.ShaderLib.physical.vertexShader,
    fragmentShader: T.ShaderLib.physical.fragmentShader,
  };
  m.onBeforeCompile(
    shader as unknown as T.WebGLProgramParametersWithUniforms,
    undefined as unknown as T.WebGLRenderer,
  );
  return shader;
}
import { readFileSync } from "node:fs";
const build = (s: string) => astToThreeJS(parseShapeScript(s));
const receiver = (lines: string) => `cube {
 weathering {
  ${lines}
 }
}`;
const source = `group {
 position 2 1 0
 cube {
  name "canopy"
  position 1 1 0
  size 2 1 3
 }
}`;
it("resolves world bounds from a later named mesh, preserving per-material uniforms", () => {
  const model = build(
    [
      receiver('source "canopy"'),
      receiver('source "canopy"\nseed 2\nstrength .44'),
      source,
    ].join("\n"),
  );
  const surfaces: T.Material[] = [];
  model.traverse((object) => {
    if (object instanceof T.Mesh) surfaces.push(object.material);
  });
  const [a, b, c] = surfaces;
  assert.ok(a && b && c);
  assert.notEqual(a, b);
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
  assert.notEqual(a.customProgramCacheKey(), c.customProgramCacheKey());
  const x = compiled(a),
    y = compiled(b);
  assert.deepEqual(x.uniforms.weatherLow?.value[0].toArray(), [2, 1.5, -1.5]);
  assert.deepEqual(x.uniforms.weatherHigh?.value[0].toArray(), [4, 2.5, 1.5]);
  assert.equal(x.uniforms.weatherStyle?.value.z, 0.85);
  assert.equal(y.uniforms.weatherStyle?.value.z, 0.44);
  assert.notEqual(
    x.uniforms.weatherTint?.value.w,
    y.uniforms.weatherTint?.value.w,
  );
  assert.match(x.vertexShader, /instanceMatrix \* runoffVertex/);
  assert.match(x.fragmentShader, /roughnessFactor = mix/);
  assert.doesNotMatch(compiled(c).fragmentShader, /weatherRunoff/);
});
it("supports multiple groups and composes with existing noise", () => {
  const scene = build(
    readFileSync(
      new URL("../demos/afterlight/Weathering.shape", import.meta.url),
      "utf8",
    ),
  );
  const wall = scene.children[0];
  assert.ok(wall instanceof T.Mesh);
  const shader = compiled(wall.material);
  assert.equal(shader.uniforms.weatherCount?.value, 3);
  assert.match(shader.fragmentShader, /weatherRunoff/);
  assert.match(shader.fragmentShader, /noise/i);
});
it("diagnoses invalid sources and out of range weathering", () => {
  assert.throws(() => build(receiver("")), /needs a source/);
  assert.throws(() => build(receiver('source "missing"')), /was not found/);
  assert.throws(
    () => build([receiver('source "canopy"'), source, source].join("\n")),
    /ambiguous/,
  );
  assert.throws(
    () =>
      build(
        receiver(
          Array.from({ length: 9 }, (_, i) => `source "x${i}"`).join("\n"),
        ),
      ),
    /eight sources/,
  );
  for (const line of [
    "length 0",
    "reach -.1",
    "seed 1.5",
    "strength 2",
    "roughness -.1",
    "bogus .1",
    "strength .1\nstrength .4",
  ]) {
    assert.throws(
      () => build([receiver('source "canopy"\n' + line), source].join("\n")),
      /weathering/,
    );
  }
});
