// Offline 3D density cache, fixed stride for direct frame access.
import { writeFileSync } from "node:fs";
import { bakePlume } from "./bakePlume.mjs";
import { duration, plumeOptions } from "./fluid.mjs";

const [out, frames = "30", grid = "48", settings = "{}"] =
  process.argv.slice(2);
const count = Number(frames),
  side = Number(grid),
  fps = 30;
if (
  !out ||
  !Number.isInteger(count) ||
  count < 1 ||
  count > duration * fps ||
  ![32, 48, 64].includes(side) ||
  process.argv.length > 6
)
  throw RangeError(
    "Usage: node plume-bake.mjs NEW_FILE [1..300] [32|48|64] [JSON]",
  );
const options = plumeOptions(JSON.parse(settings));

const { create, globals } = await import(process.env.DAWN_MODULE || "webgpu");
Object.assign(globalThis, globals);
const gpu = create([]);
globalThis.gpu = gpu;
const adapter = await gpu.requestAdapter();
if (!adapter) throw Error("No local WebGPU adapter");
const device = await adapter.requestDevice();
try {
  const file = await bakePlume(device, count, side, options);
  writeFileSync(out, file, { flag: "wx" });
} finally {
  device.destroy();
}
