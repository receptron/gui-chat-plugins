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

test("custom clouds recompute density before transmission only when their active clock changes", async (t) => {
  const { cloudBaker } = await import("./cloud-bake.mjs");
  const original = globalThis.GPUBufferUsage;
  if (!original) {
    globalThis.GPUBufferUsage = { UNIFORM: 1, COPY_DST: 2 };
    t.after(() => delete globalThis.GPUBufferUsage);
  }
  const passes = [];
  const writes = [];
  const device = {
    createSampler: () => ({}),
    createShaderModule: ({ code }) => code,
    createComputePipeline: ({ compute }) => ({
      ...compute,
      getBindGroupLayout: () => ({}),
    }),
    createBindGroup: (group) => group,
    createBuffer: () => ({ destroy: () => passes.push("disposed") }),
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: (pipe) => passes.push(pipe.entryPoint),
        setBindGroup() {},
        dispatchWorkgroups() {},
        end() {},
      }),
      finish() {},
    }),
    queue: {
      submit() {},
      writeBuffer: (_, offset, data) => writes.push([...data]),
    },
  };
  const bake = cloudBaker(
    {
      initTexture() {},
      backend: { device, get: () => ({ texture: { createView: () => ({}) } }) },
    },
    1,
  );
  const maps = bake({
    glsl: "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed){return fbm(p+time);}",
    quality: "low",
    size: [8, 3, 2],
    wind: [1, 0, 0],
    seed: 4,
    density: 2,
    sun: [0, 1, 0],
    params: [0, 0, 0, 0],
    erosion: 1,
    coverage: 0.5,
  });
  for (const time of [-1, 2, 2, -1, 0]) maps.update(time);
  maps.dispose();
  assert.deepEqual(passes, [
    "density",
    "lighting",
    "density",
    "lighting",
    "disposed",
  ]);
  assert.deepEqual(
    writes.map((data) => data.slice(10, 12)),
    [
      [6, 2],
      [6, 0],
    ],
  );
});
