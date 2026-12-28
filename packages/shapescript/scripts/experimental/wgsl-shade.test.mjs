// node --import tsx --test scripts/experimental/wgsl-shade.test.mjs
// Set DAWN_MODULE to the path to webgpu/index.js to run the GPU comparison.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { evaluateShade } from "../../src/shapescript/shadeCpu.ts";
import { shadeWGSL } from "./wgsl-shade.mjs";

const head = "vec3 shade(vec3 p, vec3 n, vec3 base";
const plain = (body) => head + ") { " + body + " }";
const cases = [
  "vec4 shade(vec3 p, vec3 n, vec3 base) {return vec4(base,-.004*n.y);}",
  "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {return vec4(base,params.z*sin(time));}",
  "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {float x=sin(time);return Surface(base,-params.y*x,base*4.0,.8,.45,.3);}",

  plain("return base;"),
  plain("float time = p.y; return vec3(base.rg, time);"),
  plain("return mod(p, .4);"),
  plain("return clamp(1.0-base*.25, .1, .9);"),
  plain("return .5 + .1 * atan(p, base);"),
  plain("return smoothstep(.0, .9, fract(1.0 / p));"),
  plain("return mix(base, n, step(.1, p));"),
  plain("return normalize(vec3(inversesqrt(base.r), length(p), dot(n,p)));"),
  plain("return vec3(abs(reflect(p.x,n.x)), dot(p.y,base.y), normalize(p.z));"),
  head +
    ", vec4 params, float time) { float q=sin(time*params.w); return base*(.5+.5*q); }",
];

test("validate before translation and reject unsupported outputs", () => {
  for (const source of cases) assert.match(shadeWGSL(source), /^fn shade\(/);
  assert.throws(() => shadeWGSL(plain("return base;") + " void main(){}"));
  assert.throws(() => shadeWGSL(plain("return dFdx(base);")));
  assert.throws(() =>
    shadeWGSL("vec4 shade(vec3 p, vec3 n, vec3 base) {return base;}"),
  );
  assert.throws(() =>
    shadeWGSL(
      "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {return Surface(base,0,1,1,0,1);}",
    ),
  );
});

test(
  "Dawn compute readback against CPU shade evaluator",
  { skip: !process.env.DAWN_MODULE },
  async () => {
    const { create, globals } = await import(
      pathToFileURL(process.env.DAWN_MODULE)
    );
    const gpu = create([]);
    const adapter = await gpu.requestAdapter();
    assert.ok(adapter);
    const device = await adapter.requestDevice();
    const { GPUBufferUsage: U, GPUMapMode } = globals;
    const output = device.createBuffer({
      size: 64,
      usage: U.STORAGE | U.COPY_SRC,
    });
    const read = device.createBuffer({
      size: 64,
      usage: U.COPY_DST | U.MAP_READ,
    });
    const values = [
      [-0.21, 0.37, 0.81],
      [0, 1, 0],
      [0.2, 0.44, 0.73],
      [1, 2, 3, 4],
      1.35,
    ];
    try {
      for (const source of cases) {
        const args = values
          .slice(0, source.includes("params") ? 5 : 3)
          .map((v) =>
            Array.isArray(v) ? `vec${v.length}f(${v.join(",")})` : v,
          );
        const writes = source.startsWith("Surface")
          ? "outColor=value;"
          : source.startsWith("vec4")
            ? "outColor[0]=value;"
            : "outColor[0]=vec4f(saturate(value),0);";
        const code = `${shadeWGSL(source)}
  @group(0) @binding(0) var<storage,read_write> outColor: mat4x4f;
  @compute @workgroup_size(1) fn main(){let value=shade(${args.join(",")});${writes}}`;
        const module = device.createShaderModule({ code });
        const pipeline = await device.createComputePipelineAsync({
          layout: "auto",
          compute: { module, entryPoint: "main" },
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: output } }],
          }),
        );
        pass.dispatchWorkgroups(1);
        pass.end();
        encoder.copyBufferToBuffer(output, 0, read, 0, 64);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const actual = new Float32Array(read.getMappedRange()).slice();
        read.unmap();
        const cpu = evaluateShade(source, ...values);
        const expected = [
          ...cpu.color,
          cpu.height,
          ...(cpu.emission
            ? [...cpu.emission, cpu.roughness, cpu.metallicity, cpu.coverage]
            : []),
        ];
        expected.forEach((x, i) =>
          assert.ok(
            Math.abs(actual[i] - x) < 0.0001,
            `${source} expected ${expected} got ${actual}`,
          ),
        );
      }
    } finally {
      output.destroy();
      read.destroy();
      device.destroy();
    }
  },
);
