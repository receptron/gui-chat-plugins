// The pixels of a `luma` transition: a dissolve that does not happen
// everywhere at once but in the order of the leaving picture's brightness.
// Its brightest parts give way to the arriving shot first (or its darkest,
// `order: "dark"`), each over a band of brightness `softness` wide. Nothing
// here needs a DOM or Node: the offline renderer's page and the editor's
// preview both hand it the `ImageData` of their two shots, and the tests run
// it on arrays.

import { DEFAULT_MOVIE_LUMA_SOFTNESS } from "./types";
import type { MovieLumaOrder } from "./types";

/** The most pixels a picture may have here (8K is 33 million). */
export const MAX_LUMA_PIXELS = 36_000_000;

/** RGBA bytes, row by row from the top: an `ImageData` is one. */
export interface LumaPicture {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface LumaDissolveOptions {
  /** `bright` unless given. */
  order?: MovieLumaOrder;
  /** 0..1; `DEFAULT_MOVIE_LUMA_SOFTNESS` unless given. */
  softness?: number;
}

// The narrowest band: one step of 8-bit brightness, so that even the hardest
// edge leaves nothing of the arriving shot at 0 and all of it at 1.
const HARDEST = 1 / 255;

function checked(picture: LumaPicture, name: string): number {
  const { data, width, height } = picture;
  const pixels = width * height;
  // Each on its own: two negatives multiply to a positive count.
  const whole = Number.isInteger(width) && Number.isInteger(height);
  if (!whole || !(width > 0) || !(height > 0))
    throw new RangeError(`${name} is ${width} by ${height}: not a picture`);
  if (pixels > MAX_LUMA_PIXELS)
    throw new RangeError(
      `${name} is ${width} by ${height}: more than ${MAX_LUMA_PIXELS} pixels`,
    );
  if (data.length < pixels * 4)
    throw new RangeError(
      `${name} has ${data.length} bytes, fewer than its ${width} by ${height} pixels need`,
    );
  return pixels;
}

// Where each pixel across (or down) `out` is read from in a picture `size`
// wide (or high): the nearest one, as a byte offset scaled by `step`.
function nearest(count: number, size: number, step: number): Int32Array {
  return Int32Array.from({ length: count }, (_, at) => {
    const index = Math.floor(((at + 0.5) * size) / count);
    return Math.min(size - 1, index) * step;
  });
}

/** Writes into `out` the frame of a luma dissolve `progress` of the way from
 *  `from` to `to` (0..1; outside is taken as the nearer end, and not a number
 *  as 0). At 0 it is `from` exactly and at 1 `to` exactly, whatever the
 *  softness; between them each pixel only ever moves towards `to`, a brighter
 *  one of `from` never behind a darker (the other way with `order: "dark"`).
 *  The pictures may differ in size: each is read at the nearest pixel to
 *  `out`'s. `out` may be `from` or `to` itself where they are the same size
 *  as it. Nothing outside `out`'s `width` by `height` pixels is written. */
export function lumaDissolve(
  out: { data: Uint8ClampedArray | Uint8Array; width: number; height: number },
  from: LumaPicture,
  to: LumaPicture,
  progress: number,
  options: LumaDissolveOptions = {},
): void {
  checked(out, "out");
  checked(from, "from");
  checked(to, "to");
  const { width, height } = out;
  for (const drawn of [from, to])
    if (
      drawn.data === out.data &&
      (drawn.width !== width || drawn.height !== height)
    )
      throw new RangeError(
        "out is a picture it is drawn from, at another size",
      );
  const amount = Math.min(1, Math.max(0, progress)) || 0;
  const given = options.softness ?? DEFAULT_MOVIE_LUMA_SOFTNESS;
  const soft = Math.min(1, Math.max(HARDEST, given)) || HARDEST;
  const dark = options.order === "dark";
  // The edge runs from 0 to 1 + soft, so the last pixel has finished at 1.
  const edge = amount * (1 + soft);
  const fromX = nearest(width, from.width, 4);
  const toX = nearest(width, to.width, 4);
  const fromY = nearest(height, from.height, from.width * 4);
  const toY = nearest(height, to.height, to.width * 4);
  const a = from.data;
  const b = to.data;
  const target = out.data;
  for (let y = 0; y < height; y++) {
    const rowA = fromY[y] ?? 0;
    const rowB = toY[y] ?? 0;
    for (let x = 0; x < width; x++) {
      const i = rowA + (fromX[x] ?? 0);
      const j = rowB + (toX[x] ?? 0);
      const o = (y * width + x) * 4;
      const r = a[i] ?? 0;
      const g = a[i + 1] ?? 0;
      const bl = a[i + 2] ?? 0;
      const alpha = a[i + 3] ?? 255;
      // Rec. 709 luma, 0..1: the weights add up to 256.
      const luma = (54 * r + 183 * g + 19 * bl) / 65280;
      const linear = (edge - (dark ? luma : 1 - luma)) / soft;
      const part = linear <= 0 ? 0 : linear >= 1 ? 1 : linear;
      const share = part * part * (3 - 2 * part);
      // (Rounded here: the two kinds of byte array round differently.)
      target[o] = Math.round(r + ((b[j] ?? 0) - r) * share);
      target[o + 1] = Math.round(g + ((b[j + 1] ?? 0) - g) * share);
      target[o + 2] = Math.round(bl + ((b[j + 2] ?? 0) - bl) * share);
      target[o + 3] = Math.round(alpha + ((b[j + 3] ?? 255) - alpha) * share);
    }
  }
}
