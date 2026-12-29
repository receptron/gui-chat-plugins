import { createPlume, duration, hz } from "./fluid.mjs";

export async function bakePlume(device, count, side, options, api) {
  const fps = 30;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > duration * fps ||
    ![32, 48, 64].includes(side)
  )
    throw RangeError("Invalid PLM1 frame count or grid");
  const voxels = side ** 3;
  const file = Buffer.alloc(16 + voxels * count);
  file.write("PLM1");
  file.writeUInt32LE(side, 4);
  file.writeUInt32LE(fps, 8);
  file.writeUInt32LE(count, 12);
  let error;
  device.pushErrorScope("validation");
  try {
    const plume = createPlume(device, side, options, api);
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
  } finally {
    error = await device.popErrorScope();
  }
  if (error) throw error;
  return file;
}
