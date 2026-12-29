import type { VolumeSpec } from "../shapescript/types";

// A negative clock marks an inactive layer in a fixed WebGPU batch.
// Untimed volumes continue to hold their final pose after their duration.
export function volumeClock(v: VolumeSpec, time: number) {
  const w = v.window;
  if (w && (time < w.start || time >= w.end)) return -1;
  return Math.min(time - (w?.start ?? 0), v.duration);
}

// A camera history contains scattering and shadows of the previous active set.
export function sameVolumeWindows(
  volumes: readonly VolumeSpec[],
  previous: number,
  now: number,
) {
  return volumes.every(
    (v) =>
      !v.window || volumeClock(v, previous) < 0 === volumeClock(v, now) < 0,
  );
}
