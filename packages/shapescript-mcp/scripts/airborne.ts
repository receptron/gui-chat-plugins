// When a motion leaves the ground, from how far its shoes are above it.

/** The shoes are off the ground while their lowest point is higher than this. */
export const AIRBORNE_CLEARANCE_METRES = 0.03;
/** A shorter time off the ground than this is not counted. */
export const AIRBORNE_LEAST_SECONDS = 0.1;

export type Events = {
  takeoff: number | null;
  apex: number | null;
  landing: number | null;
};

/**
 * The longest time off the ground: `takeoff` is the first frame above the
 * threshold, `landing` the first frame back at or under it, and `apex` the
 * frame between them where the hips are highest. All null where there is none.
 * A side the clip begins or ends in the air on has no time of its own (null).
 */
export function airborneEvents(
  times: readonly number[],
  clearance: readonly number[],
  hipsHeight: readonly number[],
): Events {
  const value = (list: readonly number[], at: number) => list[at] as number;
  const off = (at: number) => value(clearance, at) > AIRBORNE_CLEARANCE_METRES;
  let best: { from: number; to: number; seconds: number } | undefined;
  for (let at = 0; at < times.length; at++) {
    if (!off(at)) continue;
    let to = at;
    while (to < times.length && off(to)) to++;
    const end = value(times, Math.min(to, times.length - 1));
    const seconds = end - value(times, at);
    if (
      seconds >= AIRBORNE_LEAST_SECONDS - 1e-9 &&
      (!best || seconds > best.seconds)
    )
      best = { from: at, to, seconds };
    at = to;
  }
  if (!best) return { takeoff: null, apex: null, landing: null };
  let apex = best.from;
  for (let at = best.from; at < best.to; at++)
    if (value(hipsHeight, at) > value(hipsHeight, apex)) apex = at;
  return {
    takeoff: best.from === 0 ? null : value(times, best.from),
    apex: value(times, apex),
    landing: best.to === times.length ? null : value(times, best.to),
  };
}
