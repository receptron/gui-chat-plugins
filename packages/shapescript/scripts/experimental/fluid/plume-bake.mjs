// Offline 3D density cache, fixed stride for direct frame access.
import { writeFileSync } from "node:fs";
import { createPlume, duration, hz } from "./fluid.mjs";

const [out, frames = "30", grid = "48"] = process.argv.slice(2);
const count = Number(frames),
  side = Number(grid),
  fps = 30;
if (
  !out ||
  !Number.isInteger(count) ||
  count < 1 ||
  count > duration * fps ||
  ![32, 48, 64].includes(side) ||
  process.argv.length > 5
)
  throw RangeError("Usage: node plume-bake.mjs NEW_FILE [1..300] [32|48|64]");

const { create, globals } = await import(process.env.DAWN_MODULE || "webgpu");
Object.assign(globalThis, globals);
const gpu = create([]);
globalThis.gpu = gpu;
const adapter = await gpu.requestAdapter();
if (!adapter) throw Error("No local WebGPU adapter");
const device = await adapter.requestDevice();
const voxels = side ** 3;
const file = Buffer.alloc(16 + voxels * count);
file.write("PLM1");
file.writeUInt32LE(side, 4);
file.writeUInt32LE(fps, 8);
file.writeUInt32LE(count, 12);
try {
  device.pushErrorScope("validation");
  const plume = createPlume(device, side);
  try {
    for (let i = 0; i < count; i++) {
      plume.seek(i * (hz / fps));
      const state = await plume.read();
      for (let j = 0; j < voxels; j++) {
        const d = state[4 * j + 3];
        if (!Number.isFinite(d))
          throw Error("Non-finite density at frame " + i);
        file[16 + i * voxels + j] = Math.round(
          Math.min(3, Math.max(0, d)) * 85,
        );
      }
    }
  } finally {
    plume.destroy();
  }
  const error = await device.popErrorScope();
  if (error) throw error;
} finally {
  device.destroy();
}
writeFileSync(out, file, { flag: "wx" });
