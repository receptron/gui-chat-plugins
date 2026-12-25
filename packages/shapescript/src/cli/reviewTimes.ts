// The times `mulmo3d storyboard`, `compare` and `analyze-motion` look at a
// motion at: its two ends, each cut and the moment before it, and the rest
// spread over what is between. The cuts are given, as the built scene has
// them (`stageCutTimes` of ../shapescript/stage, in ./main): nothing of the
// script is read here, and a cut's time is passed on exactly as it came.

/** How long before a cut its last look is taken: a frame at 30 a second, or
 *  half the shot where the shot is shorter than two. */
const BEFORE_CUT = 1 / 30;
/** The most times asked for. */
const MOST = 32;
/** A time this chooses itself is said to a tenth of a millisecond. */
const round = (time: number): number => Math.round(time * 1e4) / 1e4;

export interface ReviewTimes {
  /** When to look, earliest first, each once. */
  times: number[];
  /** The cuts within the motion, earliest first and each once, exactly as
   *  given: every one, not only those looked at. */
  cuts: number[];
}

/** `time` rounded, where that is still between `from` and `to`. */
function within(time: number, from: number, to: number): number {
  const near = round(time);
  return near > from && near < to ? near : time;
}

/** `extra` more times between those of `chosen` (earliest first), spread
 *  evenly: each goes to the widest stretch left, and a stretch's own are
 *  evenly through it. */
function spread(chosen: readonly number[], extra: number): number[] {
  const gaps = chosen
    .slice(1)
    .map((to, index) => ({ from: chosen[index] as number, to, inside: 0 }))
    // (The moment before a cut and the cut have nothing between them.)
    .filter((gap) => gap.to - gap.from > BEFORE_CUT * 1.5);
  for (let left = extra; left > 0 && gaps.length > 0; left--) {
    let widest = gaps[0] as (typeof gaps)[number];
    for (const gap of gaps)
      if (
        (gap.to - gap.from) / (gap.inside + 1) >
        (widest.to - widest.from) / (widest.inside + 1) + 1e-9
      )
        widest = gap;
    widest.inside++;
  }
  return gaps.flatMap((gap) =>
    Array.from({ length: gap.inside }, (_, index) =>
      within(
        gap.from + ((gap.to - gap.from) * (index + 1)) / (gap.inside + 1),
        gap.from,
        gap.to,
      ),
    ),
  );
}

/** `most` of `values`, evenly through them, the first among them. */
function evenly<T>(values: readonly T[], most: number): T[] {
  if (most <= 0) return [];
  if (values.length <= most) return [...values];
  return Array.from(
    { length: most },
    (_, index) => values[Math.floor((index * values.length) / most)] as T,
  );
}

/** When to look at a motion `duration` seconds long that cuts at `cuts`,
 *  `count` times: its start and its end, then each cut, then the moment
 *  before each, then the rest evenly over what is left. A cut is looked at
 *  at its own time, unrounded, and one on the very end is a cut too. With
 *  more cuts than `count` has room for, those looked at are evenly through
 *  them; `cuts` is every one within the motion all the same. A scene with no
 *  motion is looked at once, at 0. */
export function reviewTimes(
  cuts: readonly number[],
  duration: number,
  count: number,
): ReviewTimes {
  const wanted = Math.min(MOST, Math.max(1, Math.floor(count) || 1));
  if (!(duration > 0) || !Number.isFinite(duration))
    return { times: [0], cuts: [] };
  const inside = [
    ...new Set(cuts.filter((cut) => cut > 0 && cut <= duration)),
  ].sort((one, other) => one - other);
  const chosen = new Set<number>([0]);
  if (wanted >= 2) chosen.add(duration);
  const take = (candidates: readonly number[]): void => {
    for (const time of evenly(
      candidates.filter((one) => !chosen.has(one)),
      wanted - chosen.size,
    ))
      chosen.add(time);
  };
  take(inside);
  // The moment before each cut that is looked at: the pair is what shows
  // the cut.
  take(
    inside.flatMap((cut, index) => {
      if (!chosen.has(cut)) return [];
      const from = index > 0 ? (inside[index - 1] as number) : 0;
      const before = within(
        cut - Math.min(BEFORE_CUT, (cut - from) / 2),
        from,
        cut,
      );
      return before > from && before < cut ? [before] : [];
    }),
  );
  const sorted = (): number[] => [...chosen].sort((one, other) => one - other);
  for (const time of spread(sorted(), wanted - chosen.size)) chosen.add(time);
  return { times: sorted(), cuts: inside };
}
