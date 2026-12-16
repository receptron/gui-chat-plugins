// How wide an illustrated head's cheeks and jaw are, so its mesh has its own
// drawing's outline and not the one face every figure had. Two sources: the
// block's `contour` line, or else a scan of the front picture, row by row from
// the chin to the cheek, outward from the skin on each side to the first place
// that stays not-skin (a dark outline, hair, the background). The picture is
// read where `frontPlace` lays it, so a measured width is already in head
// units, `width` included, and is never multiplied by it again.
//
// Worked out once a head, from the picture alone: no vertex reads the picture.

import {
  faceSkin,
  frontPlace,
  type AnimeHeadSpec,
  type HeadImage,
} from "./animeHead";
import { inferredHalf, sectionHalf } from "./animeIllustrated";
import { at } from "./at";

/** What an illustrated head's cheeks and jaw were made from. */
export interface HeadFit {
  source: "inferred" | "explicit" | "fallback";
  /** [height, half width] in head units, heights rising: none for a
   *  fallback. */
  points: [number, number][];
  /** Rows of the picture that agreed, of the rows scanned. */
  rows?: { used: number; scanned: number };
  /** Why the default shape was kept. */
  reason?: string;
}

/** The heights scanned, chin 0 to crown 1. */
export const FIT_ROWS: readonly number[] = Array.from(
  { length: 22 },
  (_, i) => 0.035 + i * 0.015,
);
/** The least rows that must agree, and the least height they must span. */
const MOST_NEEDED = 9;
const SPAN_NEEDED = 0.15;
/** How far a fitted width may be from the default one, as a ratio. */
export const FIT_RATIO = [0.72, 1.35] as const;

const STEP = 0.004;
/** The run of skin that starts a scan, and of not-skin that ends it: a
 *  dark line needs less than a change of colour, being thin. */
const SKIN_RUN = 0.016;
const EDGE_RUN = 0.012;
const LINE_RUN = 0.004;

type Colour = [number, number, number];

const luma = (c: readonly number[]): number =>
  0.3 * (c[0] as number) + 0.59 * (c[1] as number) + 0.11 * (c[2] as number);
const distance = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((x, i) => x - (b[i] as number)));
const median = (list: readonly number[]): number => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[half] as number)
    : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2;
};

/** The picture at a place (shares of it): undefined outside its crop, null
 *  where it is see-through. */
function pixel(
  image: HeadImage,
  px: number,
  py: number,
): Colour | null | undefined {
  const [x0, y0, x1, y1] = image.crop;
  if (px < x0 || px > x1 || py < y0 || py > y1) return undefined;
  const { width, height, data } = image.asset;
  const fx = Math.min(width - 1, Math.max(0, px * width - 0.5));
  const fy = Math.min(height - 1, Math.max(0, py * height - 0.5));
  const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
  const [jx, jy] = [Math.min(width - 1, ix + 1), Math.min(height - 1, iy + 1)];
  const [tx, ty] = [fx - ix, fy - iy];
  const cell = (c: number): number => {
    const get = (x: number, y: number): number =>
      data[(y * width + x) * 4 + c] as number;
    return (
      (get(ix, iy) * (1 - tx) + get(jx, iy) * tx) * (1 - ty) +
      (get(ix, jy) * (1 - tx) + get(jx, jy) * tx) * ty
    );
  };
  return cell(3) < 128 ? null : [cell(0), cell(1), cell(2)];
}

/** How far out on one side (`side` -1 or 1) the skin of a row ends, in head
 *  units: undefined where there is no skin to start from, or no end to it. */
function edge(
  read: (z: number) => Colour | null | undefined,
  side: -1 | 1,
  [from, expected, to]: readonly [number, number, number],
  skin: Colour,
): number | undefined {
  // Tighter for a darker skin, where hair is nearer to it.
  const limit = Math.min(44, Math.max(20, 12 + 0.22 * luma(skin)));
  let near: Colour = [...skin];
  let run = 0;
  let started = false;
  let edgeFrom: number | undefined;
  let line = 0;
  let other = 0;
  for (let z = from; z <= to + EDGE_RUN; z += STEP) {
    const c = read(side * z);
    // The picture's own edge says nothing of the face's.
    if (c === undefined) return undefined;
    const isSkin = c !== null && distance(c, near) <= limit;
    if (!started) {
      run = isSkin ? run + STEP : 0;
      started = run >= SKIN_RUN;
      if (!started && z > expected) return undefined;
      continue;
    }
    if (isSkin) {
      [line, other, edgeFrom] = [0, 0, undefined];
      // Follows the shading across a cheek, never far from the face's own.
      const next = near.map(
        (v, i) => v + (at(c as Colour, i) - v) * 0.2,
      ) as Colour;
      if (distance(next, skin) <= limit) near = next;
      continue;
    }
    edgeFrom ??= z;
    other += STEP;
    line = c !== null && luma(c) < luma(near) * 0.55 ? line + STEP : 0;
    if (other >= EDGE_RUN - 1e-9 || line >= LINE_RUN - 1e-9)
      return edgeFrom <= to ? edgeFrom : undefined;
  }
  return undefined;
}

/** Nearest values that never fall as the list goes on (pool adjacent
 *  violators): a jaw only widens on its way up to the cheek. */
function rising(values: readonly number[]): number[] {
  const blocks: { sum: number; n: number }[] = [];
  for (const value of values) {
    blocks.push({ sum: value, n: 1 });
    while (blocks.length > 1) {
      const last = at(blocks, blocks.length - 1);
      const before = at(blocks, blocks.length - 2);
      if (before.sum / before.n <= last.sum / last.n) break;
      before.sum += last.sum;
      before.n += last.n;
      blocks.pop();
    }
  }
  return blocks.flatMap(({ sum, n }) => Array<number>(n).fill(sum / n));
}

/** The steepest a jaw widens: half width for height. */
const STEEPEST = 1.8;

/** The widths with their slope never growing on the way up (and never below
 *  level), as a jaw and cheek are: no step, fold or wave is left in them. */
function rounded(ys: readonly number[], halves: readonly number[]): number[] {
  // (The rows are evenly spaced, so each slope weighs the same.)
  const slopes = halves
    .slice(1)
    .map((h, i) => (h - at(halves, i)) / (at(ys, i + 1) - at(ys, i)));
  const out = [0];
  rising([...slopes].reverse())
    .reverse()
    .forEach((s, i) => {
      const slope = Math.min(STEEPEST, Math.max(0, s));
      out.push(at(out, i) + slope * (at(ys, i + 1) - at(ys, i)));
    });
  const lift =
    halves.reduce((sum, h, i) => sum + h - at(out, i), 0) / halves.length;
  return out.map((h) => h + lift);
}

const fallback = (reason: string, used = 0): HeadFit => ({
  source: "fallback",
  points: [],
  rows: { used, scanned: FIT_ROWS.length },
  reason,
});

/** The cheeks and jaw the front picture draws, or a fallback that says why
 *  there is nothing to go by. */
export function scanContour(spec: AnimeHeadSpec): HeadFit {
  const image = spec.front;
  if (!image) return fallback("there is no front picture");
  const place = frontPlace(spec, image);
  const read = (z: number, y: number): Colour | null | undefined =>
    pixel(image, ...place(z, y));
  const skin = faceSkin(spec, (z, y) => read(z, y) ?? [0, 0, 0]);
  const expected = (y: number): number => sectionHalf(y) * spec.width;
  const found: { row: number; ratio: number }[] = [];
  FIT_ROWS.forEach((y, row) => {
    const half = expected(y);
    const window = [
      half * 0.55,
      half,
      Math.min(half * 1.55, 0.55 * spec.width),
    ] as const;
    const sides = ([-1, 1] as const).flatMap((side) => {
      const z = edge((z) => read(z, y), side, window, skin);
      return z === undefined ? [] : [z];
    });
    if (sides.length === 0) return;
    const widest = Math.max(...sides);
    // Both sides agree: their middle. Else one is covered (hair over a
    // cheek only ever narrows it), and the wider is the face's.
    const both =
      sides.length === 2 && widest - Math.min(...sides) <= widest * 0.14;
    const measured = both ? (at(sides, 0) + at(sides, 1)) / 2 : widest;
    found.push({ row, ratio: measured / half });
  });
  const kept = found.filter(({ row, ratio }) => {
    const around = found
      .filter((other) => Math.abs(other.row - row) <= 3)
      .map((other) => other.ratio);
    return around.length >= 3 && Math.abs(ratio - median(around)) <= 0.1;
  });
  const tooFew = (): HeadFit =>
    fallback(
      `an outline was found on ${kept.length} of ${FIT_ROWS.length} rows, too few to go by`,
      kept.length,
    );
  if (kept.length < MOST_NEEDED) return tooFew();
  const first = at(kept, 0).row;
  const last = at(kept, kept.length - 1).row;
  if (at(FIT_ROWS, last) - at(FIT_ROWS, first) < SPAN_NEEDED) return tooFew();
  const steps = kept
    .slice(1)
    .map((next, i) => Math.abs(next.ratio - at(kept, i).ratio));
  if (median(steps) > 0.05)
    return fallback("the rows do not agree with each other", kept.length);
  // Every row from the first kept to the last, the missing ones between.
  let ratios = Array.from({ length: last - first + 1 }, (_, i) => {
    const row = first + i;
    const next = kept.findIndex((each) => each.row >= row);
    const b = at(kept, next);
    const a = b.row === row ? b : at(kept, next - 1);
    const t = b.row === a.row ? 0 : (row - a.row) / (b.row - a.row);
    return a.ratio + (b.ratio - a.ratio) * t;
  });
  for (let pass = 0; pass < 2; pass++)
    ratios = ratios.map((r, i) =>
      i === 0 || i === ratios.length - 1
        ? r
        : (at(ratios, i - 1) + 2 * r + at(ratios, i + 1)) / 4,
    );
  const ys = ratios.map((_, i) => at(FIT_ROWS, first + i));
  const halves = rounded(
    ys,
    rising(
      ratios.map(
        (r, i) =>
          expected(at(ys, i)) *
          Math.min(FIT_RATIO[1], Math.max(FIT_RATIO[0], r)),
      ),
    ),
  );
  return {
    source: "inferred",
    points: ys.map((y, i): [number, number] => [y, at(halves, i)]),
    rows: { used: kept.length, scanned: FIT_ROWS.length },
  };
}

/** The fit of a head, when it has one to make: its `contour`, or its front
 *  picture's where it is `illustrated`. */
export function fitHead(spec: AnimeHeadSpec): HeadFit | undefined {
  if (spec.contour) return { source: "explicit", points: spec.contour };
  return spec.illustrated && spec.front ? scanContour(spec) : undefined;
}

/** What a check says of a head's shape, with a `contour` line to start an
 *  override from. */
export function describeHeadFit(fit: HeadFit): string {
  if (fit.source === "fallback")
    return `Head shape: the default (fallback) — ${fit.reason}. To set it, add \`contour Y HALF_WIDTH …\` to the \`animeHead\`, measured from the front picture's face outline.`;
  if (fit.source === "explicit")
    return `Head shape: from the \`contour\` line (explicit, ${fit.points.length} points).`;
  // Evenly up the whole head, the inferred crown too, so that the line
  // written as it is gives much the same head.
  const half = inferredHalf(fit.points);
  const from = at(fit.points, 0)[0];
  const shown = Array.from({ length: 10 }, (_, i): [number, number] => {
    const y = from + ((0.9 - from) * i) / 9;
    return [y, half(y)];
  });
  return `Head shape: inferred from the front picture (${fit.rows?.used} of ${fit.rows?.scanned} rows). To adjust it, write and edit: \`contour ${shown.map(([y, half]) => `${Number(y.toFixed(3))} ${half.toFixed(3)}`).join(" ")}\``;
}
