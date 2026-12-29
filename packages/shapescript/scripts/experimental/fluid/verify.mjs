import assert from "node:assert/strict";
import { createFluid } from "./fluid.mjs";
const { create, globals } = await import(process.env.DAWN_MODULE || "webgpu");
Object.assign(globalThis, globals);
const gpu = create([]);
const adapter = await gpu.requestAdapter();
const device = await adapter.requestDevice();
device.pushErrorScope("validation");
try {
  const f = createFluid(device, 72);
  const { width: w, height: h } = f;
  assert.throws(() => createFluid(device, 720), RangeError);
  assert.throws(() => f.seek(-1), RangeError);
  for (let k = 1; k <= 140; k++) f.seek(k);
  const seq = await f.read();
  function norm(data) {
    let total = 0;
    for (let i = 0; i < w * h; i++) {
      const j = 4 * i;
      const d =
        data[j] +
        data[j + 1] -
        (i % w ? data[j - 4] : 0) -
        (i >= w ? data[j - w * 4 + 1] : 0);
      total += d * d;
    }
    return Math.sqrt(total / (w * h));
  }
  assert.ok(seq.every(Number.isFinite));
  assert.ok(seq.some((v, i) => i % 4 === 2 && v > 0.05));
  for (let i = 0; i < w * h; i++) {
    if (
      Math.hypot((i % w) + 0.5 - w / 2, Math.floor(i / w) + 0.5 - h / 2) <
      0.143 * h
    )
      assert.ok(seq.subarray(4 * i, 4 * i + 4).every((x) => x === 0));
  }
  const before = norm(await f.beforeProjection()),
    after = norm(seq);
  assert.ok(before > after);
  f.seek(122);
  f.seek(140);
  assert.deepEqual(await f.read(), seq);
  const fresh = createFluid(device, h);
  fresh.seek(140);
  assert.deepEqual(await fresh.read(), seq);
  f.seek(360);
  f.seek(140);
  assert.deepEqual(await f.read(), seq);
  f.destroy();
  fresh.destroy();
  console.log({ before, after, seek: "identical" });
} finally {
  const err = await device.popErrorScope();
  device.destroy();
  assert.equal(err, null, err?.message);
}
