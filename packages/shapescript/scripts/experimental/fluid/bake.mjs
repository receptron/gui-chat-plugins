// Offline flow and dye frames as interleaved raw float32 values.
import { createRelief } from "./mesh.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFluid, hz, duration } from "./fluid.mjs";
const relief = process.argv[3] === "--relief";
const out = process.argv[2],
  count = relief ? 60 : Number(process.argv[3] ?? 30);
if (!out || !Number.isInteger(count) || count < 1 || count > 30 * duration)
  throw Error("Usage: node bake.mjs NEW_DIRECTORY [1..300 | --relief]");
const { create, globals } = await import(process.env.DAWN_MODULE || "webgpu");
Object.assign(globalThis, globals);
const gpu = create([]);
// Keep the native Dawn owner alive through allocation-heavy mesh conversion.
globalThis.gpu = gpu;
const adapter = await gpu.requestAdapter();
if (!adapter) throw Error("No local WebGPU adapter");
const device = await adapter.requestDevice();
device.pushErrorScope("validation");
try {
  mkdirSync(out);
  const sim = createFluid(device, 144);
  const mesh = relief ? createRelief(sim.width / 2, sim.height / 2) : undefined;
  for (let i = 0; i < count; i++) {
    if (mesh) {
      const tick = i * (hz / 10);
      sim.seek(tick);
      const raw = await sim.read();
      const small = new Float32Array(sim.width * sim.height);
      for (let y = 0; y < sim.height; y++)
        for (let x = 0; x < sim.width; x++) {
          const src = 4 * (y * sim.width + x),
            dst = 4 * ((y >> 1) * (sim.width / 2) + (x >> 1));
          for (let c = 2; c <= 3; c++) small[dst + c] += raw[src + c] / 4;
        }
      mesh.add(tick / hz, small);
      continue;
    }
    sim.seek(i * (hz / 30));
    writeFileSync(
      join(out, String(i).padStart(3, "0") + ".f32"),
      await sim.read(),
    );
  }
  sim.destroy();
  const error = await device.popErrorScope();
  if (error) throw error;
  if (mesh) {
    const json = JSON.stringify(mesh.take);
    if (Buffer.byteLength(json) > 20 * 1024 * 1024)
      throw Error("Relief exceeds vertex cache budget");
    writeFileSync(join(out, "relief.json"), json);
  } else
    writeFileSync(
      join(out, "clip.json"),
      JSON.stringify({
        width: sim.width,
        height: sim.height,
        fps: 30,
        count,
        channels: ["vx", "vy", "cyan", "orange"],
      }),
    );
} finally {
  device.destroy();
}
