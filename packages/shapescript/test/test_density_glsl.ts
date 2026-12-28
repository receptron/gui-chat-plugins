import assert from "node:assert/strict";
import { it } from "node:test";
import {
  densityInfo,
  normalizeDensity,
  validateGlsl,
  validateGrow,
  normalizeDeform,
} from "../src/shapescript/glsl";

const legacy = "float densityAt(vec3 p, vec4 params, float time)";
const extended =
  "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed)";

it("preserves both density signatures, including legacy locals called size and seed", () => {
  const source = `${legacy} { float size = params.x; float seed = p.z; return size + seed; }`;
  assert.deepEqual(densityInfo(source), { extended: false, dynamic: false });
  assert.deepEqual(densityInfo(`${legacy} { return time; }`), {
    extended: false,
    dynamic: true,
  });
  const newer = `${extended} { float unused = time; return fbm(uvw * size + p + seed + params.w); }`;
  assert.deepEqual(densityInfo(newer), { extended: true, dynamic: false });
  for (const text of [source, newer]) {
    const normalized = normalizeDensity(text);
    assert.equal(normalizeDensity(normalized), normalized);
    assert.deepEqual(densityInfo(normalized), densityInfo(text));
  }
});

it("mixes all coordinate dependencies in scalar noise and vector curl", () => {
  for (const name of [
    "noise3D",
    "worley3D",
    "fbm",
    "ridgeNoise",
    "turbulence",
  ]) {
    const source = `${extended} { float h = ${name}(vec3(p.xy,time)); return curlNoise(vec3(p.xy,h)).x; }`;
    assert.deepEqual(densityInfo(source), { extended: true, dynamic: true });
    assert.throws(
      () => normalizeDensity(`${legacy} { return ${name}(p.xy); }`),
      /vec3/,
    );
    assert.throws(
      () => normalizeDensity(`${legacy} { return ${name}(p,p); }`),
      /vec3/,
    );
    assert.throws(
      () =>
        validateGlsl(
          `vec3 shade(vec3 p, vec3 n, vec3 base) { return base * ${name}(p); }`,
        ),
      /not a function/,
    );
  }
  assert.throws(
    () => normalizeDensity(`${legacy} { return curlNoise(p); }`),
    /returns a vec3/,
  );
  assert.throws(
    () =>
      validateGrow(
        "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) { return vec4(curlNoise(root),1); }",
      ),
    /not a function/,
  );
  assert.throws(
    () =>
      normalizeDeform(
        "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) { return curlNoise(p); }",
      ),
    /not a function/,
  );
});

it("rejects invalid density inputs and partial extensions", () => {
  for (const head of [
    extended.replace("vec3 size", "float size"),
    extended.replace("vec3 uvw", "vec3 uv"),
    extended.replace(", float seed", ""),
    extended.replace(", vec3 uvw, vec3 size", ""),
    extended.replace("float seed", "int seed"),
  ])
    assert.throws(() => normalizeDensity(`${head} { return p.x; }`), /glsl/);
  for (const expr of ["seed", "uvw.x", "size.z"])
    assert.throws(
      () => normalizeDensity(`${legacy} { return ${expr}; }`),
      /not a name/,
    );
});
