import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";

const soil = `export define Mud shader {
 response .05 .6 .1 5
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
 return Surface(base,0.,vec3(0.),.9,0.,1.);
 }"
}`;
const stamp = "stamp 1 -.5 .25 .4 1";
const draw = (lines: string) => `cube {
 material Mud
 imprints {
 ${lines}
 }
}`;
const build = (s: string) => astToThreeJS(parseShapeScript(s));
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
it("shares one imprint program while keeping logs separate and time seekable", () => {
  const group = build(
    [soil, draw(stamp), draw("wet 3 0 0 .3 .8"), "cube { material Mud }"].join(
      "\n",
    ),
  );
  const materials: T.Material[] = [];
  group.traverse((o) => {
    if (o instanceof T.Mesh) materials.push(o.material);
  });
  const [a, b, c] = materials;
  assert.ok(a && b && c);
  assert.notEqual(a, b);
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
  assert.notEqual(a.customProgramCacheKey(), c.customProgramCacheKey());
  const x = compiled(a),
    y = compiled(b);
  assert.equal(x.uniforms.markTimes?.value[1], 1);
  assert.equal(y.uniforms.markTimes?.value[1], 0);
  assert.equal(x.uniforms.markDisks?.value[0], -0.5);
  assert.match(x.fragmentShader, /Surface unmarkedSurface/);
  assert.doesNotMatch(compiled(c).fragmentShader, /markCount/);
  assert.equal(animationOf(group)?.duration, 8);
  for (const t of [4, 1, 7, 0]) {
    seekPose(group, t);
    assert.equal(x.uniforms.glslTime?.value, t);
    assert.equal(y.uniforms.glslTime?.value, t);
  }
});
it("rejects unbound, malformed and unbounded events", () => {
  for (const line of [
    "",
    "rain 1 2 3 4 5",
    Array(33).fill(stamp).join("\n"),
    "stamp 0 0 0 1",
    "wet 0 0 0 0 .3",
    "stamp -1 0 0 1 .5",
    "wet 1 0 0 1 1.5",
  ])
    assert.throws(() => build(soil + "\n" + draw(line)), /imprint|stamp|wet/);
  assert.throws(
    () => build(draw(stamp).replace("material Mud", "")),
    /response/,
  );
  assert.throws(
    () => build(soil.replace(".6 .1", "2 .1") + "\n" + draw(stamp)),
    /response/,
  );
  assert.throws(
    () =>
      build(
        soil
          .replace("Surface shade", "vec4 shade")
          .replace("Surface(base,0.,vec3(0.),.9,0.,1.)", "vec4(base,0.)"),
      ),
    /response/,
  );
});
