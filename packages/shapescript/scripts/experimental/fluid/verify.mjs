import assert from "node:assert/strict";
import { createFluid, createPlume } from "./fluid.mjs";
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
  const side = 32;
  assert.throws(() => createPlume(device, 128), RangeError);
  const plume = createPlume(device, side);
  const freshPlume = createPlume(device, side);
  try {
    for (let i = 0; i <= 145; i++) plume.seek(i);
    const smoke = await plume.read();
    assert.ok(smoke.every(Number.isFinite));
    function divergence(data) {
      let sum = 0;
      for (let z = 0; z < side; z++)
        for (let y = 0; y < side; y++)
          for (let x = 0; x < side; x++) {
            const i = 4 * (x + side * (y + side * z));
            const d =
              data[i] +
              data[i + 1] +
              data[i + 2] -
              (x ? data[i - 4] : 0) -
              (y ? data[i + 1 - 4 * side] : 0) -
              (z ? data[i + 2 - 4 * side * side] : 0);
            sum += d * d;
            if (
              Math.hypot(
                x + 0.5 - side / 2,
                y + 0.5 - side / 2,
                z + 0.5 - side / 2,
              ) <
              0.13 * side
            )
              assert.ok(data.subarray(i, i + 4).every((v) => v === 0));
          }
      return Math.sqrt(sum / side ** 3);
    }
    const raw = divergence(await plume.beforeProjection()),
      corrected = divergence(smoke);
    assert.ok(raw > corrected);
    assert.ok(
      smoke.some(
        (v, i) =>
          i % 4 === 3 &&
          v > 0.001 &&
          Math.floor(i / 4 / side) % side > side * 0.65,
      ),
    );
    freshPlume.seek(145);
    assert.deepEqual(await freshPlume.read(), smoke);
    plume.seek(127);
    plume.seek(145);
    assert.deepEqual(await plume.read(), smoke);
    console.log({ raw, corrected, volumeSeek: "identical" });
  } finally {
    plume.destroy();
    freshPlume.destroy();
  }
} finally {
  const err = await device.popErrorScope();
  device.destroy();
  assert.equal(err, null, err?.message);
}
