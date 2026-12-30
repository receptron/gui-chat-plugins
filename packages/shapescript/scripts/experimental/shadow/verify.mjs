import assert from "node:assert/strict";
import { projection } from "./projection.mjs";
import { study } from "./study.mjs";
const { create, globals } = await import(process.env.DAWN_MODULE || "webgpu");
Object.assign(globalThis, globals);
const gpu = create([]);
const adapter = await gpu.requestAdapter();
const device = await adapter.requestDevice();
console.log(
  adapter.info.vendor,
  adapter.info.architecture,
  adapter.info.description,
);
async function read(shadow, encode) {
  device.pushErrorScope("validation");
  const staging = device.createBuffer({
    size: shadow.gain.size,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const cmd = device.createCommandEncoder();
  encode?.(cmd);
  shadow.encode(cmd);
  cmd.copyBufferToBuffer(shadow.gain, 0, staging, 0, staging.size);
  device.queue.submit([cmd.finish()]);
  const error = await device.popErrorScope();
  if (error) throw Error(error.message);
  await staging.mapAsync(GPUMapMode.READ);
  const values = new Float32Array(staging.getMappedRange().slice(0));
  staging.destroy();
  assert.ok(values.every((x) => x >= 0 && x <= 1));
  return values;
}
try {
  device.pushErrorScope("validation");
  assert.throws(() => projection(device, { size: 750001 * 16 }), RangeError);
  const p = device.createBuffer({
    size: 4 * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(
    p,
    0,
    new Float32Array([
      0, 0, 1, 0.1, 0, 0, 1, 0.1, 0, 0, -1, 0.1, 3, 0, -1, 0.1,
    ]),
  );
  const shadow = projection(device, p);
  const error = await device.popErrorScope();
  if (error) throw Error(error.message);
  const fixed = await read(shadow);
  assert.deepEqual([...fixed.slice(0, 2)], [1, 1]);
  assert.ok(Math.abs(fixed[2] - Math.exp(-2)) < 1e-6);
  assert.equal(fixed[3], 1);
  for (const bad of [
    [0, 0, 0],
    [1, 2],
    [0, Infinity, 0],
    [NaN, 1, 2],
  ])
    assert.throws(() => shadow.setLight(bad), RangeError);
  shadow.setLight([0, 0, -1]);
  const reversed = await read(shadow);
  assert.equal(reversed[2], 1);
  assert.ok(Math.abs(reversed[0] - Math.exp(-1)) < 1e-6);
  shadow.setLight([0, Number.MAX_VALUE, 0]);
  assert.deepEqual([...(await read(shadow))], [1, 1, 1, 1]);
  shadow.setLight([0, 0, 5]);
  assert.deepEqual(await read(shadow), fixed);
  for (const d of [
    [1, 0, 0],
    [0, 1, 0],
    [1, 2, -3],
    [1, 2, 3],
  ]) {
    shadow.setLight(d);
    const dir = d.map((v) => v / Math.hypot(...d));
    device.queue.writeBuffer(
      p,
      0,
      new Float32Array([
        ...dir,
        0.1,
        ...dir,
        0.1,
        ...dir.map((v) => -v),
        0.1,
        0,
        0,
        0,
        0,
      ]),
    );
    const tilted = await read(shadow);
    assert.ok(Math.abs(tilted[2] - fixed[2]) < 0.0001);
    assert.equal(tilted[0], 1);
  }
  p.destroy();
  shadow.destroy();
  for (const count of [10000, 100000, 750000]) {
    const scene = study(device, count);
    const proj = projection(device, scene.points);
    const sample = (t) => read(proj, (cmd) => scene.encode(cmd, t));
    const first = await sample(0);
    const mid = await sample(3.7);
    assert.notDeepEqual(mid, first);
    await sample(7);
    assert.deepEqual(await sample(3.7), mid);
    assert.deepEqual(await sample(0), first);
    const times = [];
    for (let i = 0; i < 19; i++) {
      const cmd = device.createCommandEncoder();
      scene.encode(cmd, i * 0.35);
      device.queue.submit([cmd.finish()]);
      await device.queue.onSubmittedWorkDone();
      const start = performance.now();
      const cast = device.createCommandEncoder();
      proj.encode(cast);
      device.queue.submit([cast.finish()]);
      await device.queue.onSubmittedWorkDone();
      if (i > 3) times.push(performance.now() - start);
    }
    console.log({
      count,
      bytes: proj.bytes,
      rewind: "identical",
      medianMs: times.sort((a, b) => a - b)[7],
    });
    scene.destroy();
    proj.destroy();
  }
} finally {
  device.destroy();
}
