import { test } from "node:test";
import assert from "node:assert/strict";
import { densityWGSL } from "./wgsl-shade.mjs";
test("density lowering validates signatures, scalar noise and vector curl", () => {
  const first =
    "float densityAt(vec3 p, vec4 params, float time){return params.x*exp(-abs(p.y));}";
  assert.match(
    densityWGSL(first),
    /fn densityAt\(p: vec3f, params: vec4f, time: f32\) -> f32/,
  );
  const second =
    "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed){return fbm(p+curlNoise(uvw))+worley3D(p)+noise3D(p)+ridgeNoise(p)+turbulence(p);}";
  const code = densityWGSL(second);
  assert.match(code, /vec3f = curlNoise/);
  for (const name of ["fbm", "worley3D", "noise3D", "ridgeNoise", "turbulence"])
    assert.ok(code.includes("f32 = " + name + "("));
  assert.throws(() => densityWGSL(first + " void main(){}"));
  assert.throws(() => densityWGSL(first.replace("abs", "dFdx")));
});
