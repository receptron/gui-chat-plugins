import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createPlume, plumeOptions } from "./fluid.mjs";
import { bakeWater, waterOptions } from "./water.mjs";

test("bounded fluid settings and single obstacle compatibility", () => {
  assert.deepEqual(plumeOptions().sphere, [0, 0, 0, 0.13]);
  assert.deepEqual(plumeOptions({ obstacles: [] }).obstacles, []);
  for (const options of [
    { iterations: 3 },
    { iterations: 42 },
    { medium: "steam" },
    { sphere: [0, 0, 0, 0.1], obstacles: [] },
    { obstacles: Array(9).fill([0, 0, 0, 0.1]) },
    { obstacles: [[0, 0, 0, 0.8, 2, 0.1]] },
    { obstacles: [[0, 0, 0, NaN]] },
  ])
    assert.throws(() => plumeOptions(options), RangeError);
  for (const options of [
    { drops: [] },
    { drops: [[3, 0, 0, 0.2]] },
    { drops: [[0, Infinity, 0, 0]] },
    { wind: [0, 1] },
  ])
    assert.throws(() => waterOptions(options), RangeError);
});
const gpuTest = { skip: !process.env.DAWN_MODULE };
test(
  "WebGPU projects fire and smoke around multiple obstacles and reproduces clipped waves",
  gpuTest,
  async () => {
    const { create, globals } = await import(
      pathToFileURL(process.env.DAWN_MODULE)
    );
    const gpu = create([]);
    const adapter =
      (await gpu.requestAdapter()) ??
      (await gpu.requestAdapter({ forceFallbackAdapter: true }));
    const device = await adapter.requestDevice();
    try {
      const obstacles = [
        [0, -0.2, 0, 0.2, 0.12, 0.24],
        [0.2, 0.07, 0, 0.1],
      ];
      let previous;
      for (const medium of ["smoke", "fire"]) {
        const sim = createPlume(
          device,
          32,
          { medium, obstacles, iterations: 16 },
          globals,
        );
        try {
          sim.seek(62);
          const f = await sim.read(),
            u = await sim.beforeProjection();
          let before = 0,
            after = 0;
          for (let i = 0; i < 32 ** 3; i++) {
            const x = i % 32,
              y = Math.floor(i / 32) % 32,
              z = Math.floor(i / 1024);
            const [a, b, c] = [x, y, z].map((k) => (k + 0.5) / 32 - 0.5);
            const k = 4 * i;
            if (
              (Math.abs(a) < 0.1 &&
                Math.abs(b + 0.2) < 0.06 &&
                Math.abs(c) < 0.12) ||
              Math.hypot(a - 0.2, b - 0.07, c) < 0.1
            )
              assert.ok(f.subarray(k, k + 4).every((v) => v === 0));
            const div = (v) =>
              v[k] +
              v[k + 1] +
              v[k + 2] -
              (x ? v[k - 4] : 0) -
              (y ? v[k + 1 - 128] : 0) -
              (z ? v[k + 2 - 4096] : 0);
            before += div(u) ** 2;
            after += div(f) ** 2;
          }
          assert.ok(after < before);
          assert.notDeepEqual(f, previous);
          previous = f;
          sim.seek(60);
          sim.seek(62);
          assert.deepEqual(await sim.read(), f);
        } finally {
          sim.destroy();
        }
      }
      const wave = (obstacles) =>
        bakeWater(device, 26, 32, waterOptions({ obstacles }), globals);
      const blocked = await wave([[0, 0, 0, 0.1, 0.4, 1]]);
      const open = await wave([]);
      assert.ok(blocked.indices.length < open.indices.length);
      const right = (mesh) =>
        mesh.frames
          .at(-1)
          .positions.some(
            (v, i, a) =>
              i % 3 === 1 && a[i - 1] > 0.07 && Math.abs(v) > 0.00001,
          );
      assert.ok(right(open) && !right(blocked));
      const nearWall = await bakeWater(
        device,
        26,
        32,
        {
          obstacles: [[0, 0, 0, 0.04, 0.4, 1]],
          drops: [[0, -0.04, 0, 0.06]],
        },
        globals,
      );
      assert.ok(!right(nearWall));
      assert.deepEqual(blocked, await wave([[0, 0, 0, 0.1, 0.4, 1]]));
    } finally {
      device.destroy();
      assert.ok(gpu);
    }
  },
);
