// Offline flow and dye frames as interleaved raw float32 values.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFluid, hz, duration } from "./fluid.mjs";
const out = process.argv[2],
  count = Number(process.argv[3] ?? 30);
if (!out || !Number.isInteger(count) || count < 1 || count > 30 * duration)
  throw Error("Usage: node bake.mjs NEW_DIRECTORY [1..300]");
const { create, globals } = await import(process.env.DAWN_MODULE || "webgpu");
Object.assign(globalThis, globals);
const gpu = create([]);
const adapter = await gpu.requestAdapter();
const device = await adapter.requestDevice();
device.pushErrorScope("validation");
try {
  mkdirSync(out);
  const sim = createFluid(device, 144);
  for (let i = 0; i < count; i++) {
    sim.seek(i * (hz / 30));
    writeFileSync(
      join(out, String(i).padStart(3, "0") + ".f32"),
      await sim.read(),
    );
  }
  sim.destroy();
  const error = await device.popErrorScope();
  if (error) throw error;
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
