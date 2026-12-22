// A shot's speed over its frames, and how much source that plays. Speed is
// constant before the first key and after the last, and between two keys it
// ramps in a straight line (or holds), so the source played is the area under
// straight segments: exact, with nothing stepped or accumulated.

import type { MovieSpeedKey } from "./types";

// The area from the first key's frame to `frame`.
function areaFromFirstKey(
  keys: readonly MovieSpeedKey[],
  frame: number,
): number {
  const first = keys[0];
  if (first === undefined) return frame;
  if (frame <= first.frame) return (frame - first.frame) * first.speed;
  let area = 0;
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index];
    if (key === undefined) break;
    const next = keys[index + 1];
    if (next === undefined) return area + (frame - key.frame) * key.speed;
    const span = next.frame - key.frame;
    const reach = Math.min(frame, next.frame) - key.frame;
    const reached = key.hold
      ? key.speed
      : key.speed + (next.speed - key.speed) * (reach / span);
    area += ((key.speed + reached) / 2) * reach;
    if (frame <= next.frame) return area;
  }
  return area;
}

/** How many frames of source have played by `frame` of the shot, counted
 *  from its frame 0. Negative before it (a head handle). */
export function speedArea(
  keys: readonly MovieSpeedKey[],
  frame: number,
): number {
  return areaFromFirstKey(keys, frame) - areaFromFirstKey(keys, 0);
}
