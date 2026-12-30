import { Data3DTexture, LinearFilter, RedFormat } from "three";
import type { VolumeSpec } from "../shapescript/types";

export const MAX_PLUME_BYTES = 16 + 300 * 64 ** 3;

// PLM1 is a local bake, never a scene URL or part dependency.
export function readPlume(bytes: Uint8Array) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16 || header.getUint32(0) !== 0x504c4d31)
    throw Error("Invalid PLM1 header");
  const side = header.getUint32(4, true),
    rate = header.getUint32(8, true),
    frames = header.getUint32(12, true);
  const voxels = side ** 3;
  if (
    ![32, 48, 64].includes(side) ||
    rate !== 30 ||
    frames < 2 ||
    frames > 300 ||
    bytes.length !== 16 + voxels * frames
  )
    throw Error("Invalid PLM1 dimensions, rate or length");
  return { side, rate, frames, voxels, data: bytes.subarray(16) };
}

export type Plume = ReturnType<typeof readPlume>;
// Keep the potentially large cache out of scene serialization, evidence
// and shader program keys. Every renderer owns its own upload texture.
export const plumeFields = new WeakMap<VolumeSpec, Plume>();
export function bindPlume(
  volumes: readonly VolumeSpec[] | undefined,
  bytes: Uint8Array,
) {
  const candidates =
    volumes?.filter((v) => v.type === "smoke" || v.type === "steam") ?? [];
  const v = candidates[0];
  if (candidates.length !== 1 || !v || v.glsl || v.advection)
    throw Error(
      "--volume-cache needs exactly one smoke or steam volume without glsl or advection",
    );
  plumeFields.set(v, readPlume(bytes));
}

export function createPlumeTexture({
  side,
  rate,
  frames,
  voxels,
  data,
}: Plume) {
  const grid = new Uint8Array(voxels);
  const texture = new Data3DTexture(grid, side, side, side);
  texture.format = RedFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  let last = -1;
  function seek(time: number) {
    const f = Math.max(0, Math.min(frames - 1, time * rate));
    if (f === last) return;
    const a = Math.floor(f),
      mix = f - a,
      start = a * voxels;
    if (!mix) grid.set(data.subarray(start, start + voxels));
    else
      for (let i = 0; i < voxels; i++) {
        const x = Number(data[start + i]);
        grid[i] = Math.round(x + (Number(data[start + voxels + i]) - x) * mix);
      }
    texture.needsUpdate = true;
    last = f;
  }
  seek(0);
  return { texture, seek };
}
