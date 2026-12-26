// A contact sheet of frames, as one PNG: what `mulmo3d storyboard` and
// `mulmo3d compare` write. Each frame is a tile under a rail that says its
// time; given a second set of frames, each time is a pair, A beside B, and
// what changed between the two is measured as well as shown.
//
// It is drawn here, in Node, with the PNG reader and writer the package
// already has (src/export): no browser, no canvas and no ffmpeg composes it.
// A frame is decoded, drawn and let go before the next is read, so what is
// held at once is the sheet and at most two tiles.

import {
  compareContinuity,
  continuityOf,
  type RevisionContinuity,
  type Continuity,
} from "./continuity";
import { readComparisonPicture } from "../export/compare";
import { encodeRgbaPng } from "../export/png";

/** A sheet that cannot be made, and why. */
export class SheetError extends Error {
  override readonly name = "SheetError";
}

export interface SheetInput {
  /** The time of each frame, in seconds: 1 to `MOST_SHEET_FRAMES` of them. */
  times: number[];
  /** The visible tile size. The PNG has this size unless a crop is given. */
  width: number;
  height: number;
  /** Pixel origin and stride in the original PNG, for a 1:1 close look. */
  source?: { x: number; y: number; frameWidth: number; frameHeight: number };
  /** How many times are in a row (a pair counts as one). */
  columns: number;
  /** A PNG for each time. */
  before: Uint8Array[];
  /** A second PNG for each time: the sheet is then pairs, A and B. */
  after?: Uint8Array[];
  /** Request temporal comparisons, skipping cuts. */
  continuityCuts?: readonly number[];
  /** Set only for exact movie frames sampled by --around. */
  frameRate?: number;
  sharedDuration?: number;
}

/** What changed between the two frames of one time. */
export interface SheetChange {
  time: number;
  /** The share of pixels that differ, 0..1 (see `CHANGE_TOLERANCE`). */
  changedFraction: number;
  /** The mean absolute difference of R, G and B over every pixel, 0..1. */
  meanAbsoluteError: number;
}

export interface Sheet {
  png: Uint8Array;
  /** One for each time, in order: only when `after` is given. */
  changes?: SheetChange[];
  continuity?: Continuity;
  revision?: RevisionContinuity;
}

export const MOST_SHEET_FRAMES = 32;
/** The least and the most a tile's side may be, in pixels. */
export const LEAST_TILE_SIDE = 64;
export const MOST_TILE_SIDE = 2048;
/** The most pixels the whole sheet may be: it is held as RGBA, and once more
 *  while it is written. */
export const MOST_SHEET_PIXELS = 16_000_000;
/** A pixel has changed when one of its R, G and B differs by more than this
 *  many levels of 255: a level or two is rounding, not a change. */
export const CHANGE_TOLERANCE = 2;

type Rgb = readonly [number, number, number];
const BACKGROUND: Rgb = [15, 17, 21];
const BACKDROP: Rgb = [24, 27, 33]; // behind a tile: what shows through one
const EDGE: Rgb = [44, 49, 59];
const TEXT: Rgb = [222, 227, 235];
const DIM: Rgb = [132, 141, 156];
const WARM: Rgb = [255, 176, 92];
const LABEL_A: Rgb = [245, 189, 82];
const LABEL_B: Rgb = [96, 200, 232];
const INK: Rgb = [15, 17, 21];

const MARGIN = 16;
const GUTTER = 12;
/** Between the two tiles of a pair. */
const PAIR_GAP = 4;

// 5 × 7, a row a number, the leftmost column the high bit.
const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;
const GLYPHS: Record<string, readonly number[]> = {
  "0": [14, 17, 19, 21, 25, 17, 14],
  "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 2, 4, 8, 31],
  "3": [30, 1, 1, 14, 1, 1, 30],
  "4": [2, 6, 10, 18, 31, 2, 2],
  "5": [31, 16, 30, 1, 1, 17, 14],
  "6": [6, 8, 16, 30, 17, 17, 14],
  "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14],
  "9": [14, 17, 17, 15, 1, 2, 12],
  ".": [0, 0, 0, 0, 0, 12, 12],
  "-": [0, 0, 0, 31, 0, 0, 0],
  "%": [24, 25, 2, 4, 8, 19, 3],
  s: [0, 0, 15, 16, 14, 1, 30],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
};

class Canvas {
  readonly data: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height * 4);
    this.fill(0, 0, width, height, BACKGROUND);
  }

  fill(x: number, y: number, w: number, h: number, [r, g, b]: Rgb): void {
    if (w <= 0 || h <= 0) return;
    const { data, width } = this;
    const first = (y * width + x) * 4;
    for (let i = 0; i < w; i++) {
      const at = first + i * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = 255;
    }
    const row = data.subarray(first, first + w * 4);
    for (let j = 1; j < h; j++) data.set(row, first + j * width * 4);
  }

  text(text: string, x: number, y: number, scale: number, colour: Rgb): void {
    let left = x;
    for (const character of text) {
      const rows = GLYPHS[character];
      if (rows)
        rows.forEach((bits, row) => {
          for (let column = 0; column < GLYPH_WIDTH; column++)
            if (bits & (1 << (GLYPH_WIDTH - 1 - column)))
              this.fill(
                left + column * scale,
                y + row * scale,
                scale,
                scale,
                colour,
              );
        });
      left += (GLYPH_WIDTH + 1) * scale;
    }
  }
}

const widthOf = (text: string, scale: number) =>
  text.length ? (text.length * (GLYPH_WIDTH + 1) - 1) * scale : 0;

/** A time as the rail says it: `0.50s`. */
export const timeLabel = (time: number) => `${time.toFixed(2)}s`;

const isCount = (value: unknown, least: number, most: number) =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= least &&
  value <= most;

const isPng = (value: unknown) =>
  value instanceof Uint8Array && value.length > 0;

/** How the sheet is laid out, with everything about `input` checked but the
 *  PNGs themselves. */
function layoutOf(input: SheetInput) {
  const { times, width, height, columns, before, after } = input;
  if (!Array.isArray(times) || !isCount(times.length, 1, MOST_SHEET_FRAMES))
    throw new SheetError(
      `a sheet has 1 to ${MOST_SHEET_FRAMES} times, and ${Array.isArray(times) ? times.length : "none"} were given`,
    );
  if (!times.every((time) => typeof time === "number" && Number.isFinite(time)))
    throw new SheetError("every time of a sheet is a number of seconds");
  for (const [name, value] of [
    ["width", width],
    ["height", height],
  ] as const)
    if (!isCount(value, LEAST_TILE_SIDE, MOST_TILE_SIDE))
      throw new SheetError(
        `a tile's ${name} is a whole number from ${LEAST_TILE_SIDE} to ${MOST_TILE_SIDE}, not ${String(value)}`,
      );
  if (input.source) {
    const { x, y, frameWidth, frameHeight } = input.source;
    if (
      !isCount(frameWidth, width, MOST_TILE_SIDE) ||
      !isCount(frameHeight, height, MOST_TILE_SIDE) ||
      !isCount(x, 0, frameWidth - width) ||
      !isCount(y, 0, frameHeight - height)
    )
      throw new SheetError("the tile must fit inside the source frame");
  }
  if (!isCount(columns, 1, MOST_SHEET_FRAMES))
    throw new SheetError(
      `the columns of a sheet are a whole number from 1 to ${MOST_SHEET_FRAMES}, not ${String(columns)}`,
    );
  for (const [name, frames] of [
    ["before", before],
    ["after", after],
  ] as const) {
    if (name === "after" && frames === undefined) continue;
    if (!Array.isArray(frames) || frames.length !== times.length)
      throw new SheetError(
        `there are ${times.length} times and ${Array.isArray(frames) ? frames.length : "no"} \`${name}\` frames: one for each is needed`,
      );
    if (!frames.every(isPng))
      throw new SheetError(`every \`${name}\` frame is the bytes of a PNG`);
  }

  const paired = after !== undefined;
  const scale = width >= 160 ? 2 : 1;
  const pad = scale === 2 ? 5 : 3;
  const rail = GLYPH_HEIGHT * scale + pad * 2;
  const across = Math.min(columns, times.length);
  const down = Math.ceil(times.length / across);
  const cellWidth = paired ? width * 2 + PAIR_GAP : width;
  const cellHeight = rail + height;
  const sheetWidth = MARGIN * 2 + across * cellWidth + (across - 1) * GUTTER;
  const sheetHeight = MARGIN * 2 + down * cellHeight + (down - 1) * GUTTER;
  if (sheetWidth * sheetHeight > MOST_SHEET_PIXELS)
    throw new SheetError(
      `the sheet would be ${sheetWidth} × ${sheetHeight} pixels, and the most is ${MOST_SHEET_PIXELS} in all: ask for fewer frames or smaller tiles`,
    );
  return {
    paired,
    scale,
    pad,
    rail,
    across,
    cellWidth,
    cellHeight,
    sheetWidth,
    sheetHeight,
  };
}

/** Where the frames are on a sheet. */
export interface SheetPlaces {
  /** The size of the whole sheet, in pixels. */
  width: number;
  height: number;
  /** The top left of each time's tile, in order: of its A, and of its B on
   *  a sheet of pairs. */
  tiles: { a: [x: number, y: number]; b?: [x: number, y: number] }[];
}

/** Where `makeSheet` puts each frame of such a sheet (of pairs, with
 *  `paired`): what reads the frames of a sheet back out of it. Throws
 *  `SheetError` as `makeSheet` does. */
export function sheetPlaces(
  input: Omit<SheetInput, "before" | "after">,
  paired = false,
): SheetPlaces {
  const count = Array.isArray(input.times) ? input.times.length : 0;
  const stand = Array.from({ length: count }, () => new Uint8Array(1));
  const layout = layoutOf({
    ...input,
    before: stand,
    ...(paired ? { after: stand } : {}),
  });
  return {
    width: layout.sheetWidth,
    height: layout.sheetHeight,
    tiles: Array.from({ length: count }, (_, index) => {
      const [x, y] = cellAt(layout, index);
      const top = y + layout.rail;
      return paired
        ? { a: [x, top], b: [x + input.width + PAIR_GAP, top] }
        : { a: [x, top] };
    }),
  };
}

/** The top left of the cell of the frame at `index`: its rail. */
const cellAt = (
  layout: { across: number; cellWidth: number; cellHeight: number },
  index: number,
): [x: number, y: number] => [
  MARGIN + (index % layout.across) * (layout.cellWidth + GUTTER),
  MARGIN + Math.floor(index / layout.across) * (layout.cellHeight + GUTTER),
];

/** One frame, read: RGBA of exactly `width` × `height`. */
async function tileOf(
  png: Uint8Array,
  width: number,
  height: number,
  what: string,
): Promise<Uint8Array | Uint8ClampedArray> {
  let picture;
  try {
    // Nothing larger than the requested frame is inflated.
    picture = await readComparisonPicture(png, what, {
      maxSide: Math.max(width, height),
      maxPixels: width * height,
    });
  } catch (cause) {
    throw new SheetError(
      cause instanceof Error ? cause.message : String(cause),
    );
  }
  if (picture.width !== width || picture.height !== height)
    throw new SheetError(
      `${what} is ${picture.width} × ${picture.height}, and the tiles are ${width} × ${height}`,
    );
  return picture.data;
}

/** `tile` drawn into `canvas` with its top left at (`x`, `y`), over the
 *  backdrop where it is transparent. */
function drawTile(
  canvas: Canvas,
  tile: Uint8Array | Uint8ClampedArray,
  x: number,
  y: number,
  width: number,
  height: number,
  source: SheetInput["source"],
): void {
  const { data } = canvas;
  for (let row = 0; row < height; row++) {
    let to = ((y + row) * canvas.width + x) * 4;
    let from = source
      ? ((source.y + row) * source.frameWidth + source.x) * 4
      : row * width * 4;
    for (let column = 0; column < width; column++, to += 4, from += 4) {
      const alpha = tile[from + 3] as number;
      if (alpha === 255) {
        data[to] = tile[from] as number;
        data[to + 1] = tile[from + 1] as number;
        data[to + 2] = tile[from + 2] as number;
      } else
        for (let c = 0; c < 3; c++)
          data[to + c] = Math.round(
            ((tile[from + c] as number) * alpha +
              (BACKDROP[c] as number) * (255 - alpha)) /
              255,
          );
      // (The alpha is already 255: the canvas is opaque.)
    }
  }
}

/** What differs between two tiles already drawn on `canvas`, so as they are
 *  seen: a transparent pixel is compared as the backdrop it shows. */
function changeBetween(
  canvas: Canvas,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  width: number,
  height: number,
): Omit<SheetChange, "time"> {
  const { data } = canvas;
  let changed = 0;
  let total = 0;
  for (let row = 0; row < height; row++) {
    let a = ((ay + row) * canvas.width + ax) * 4;
    let b = ((by + row) * canvas.width + bx) * 4;
    for (let column = 0; column < width; column++, a += 4, b += 4) {
      const dr = Math.abs((data[a] as number) - (data[b] as number));
      const dg = Math.abs((data[a + 1] as number) - (data[b + 1] as number));
      const db = Math.abs((data[a + 2] as number) - (data[b + 2] as number));
      total += dr + dg + db;
      if (
        dr > CHANGE_TOLERANCE ||
        dg > CHANGE_TOLERANCE ||
        db > CHANGE_TOLERANCE
      )
        changed++;
    }
  }
  const pixels = width * height;
  return {
    changedFraction: changed / pixels,
    meanAbsoluteError: total / (pixels * 3 * 255),
  };
}

/**
 * The frames of `input.times` as one PNG: tiles of `width` × `height` in rows
 * of `columns`, each under a rail with its time. With `after`, each time is a
 * pair (A from `before`, B from `after`) and `changes` says how far the two
 * are apart. Throws `SheetError` for input that cannot be a sheet.
 */
export async function makeSheet(input: SheetInput): Promise<Sheet> {
  const layout = layoutOf(input);
  const { times, width, height, before, after } = input;
  const { scale, pad, rail } = layout;
  const canvas = new Canvas(layout.sheetWidth, layout.sheetHeight);
  const changes: SheetChange[] = [];
  const badge = (GLYPH_WIDTH + 4) * scale;

  /** A tile with its edge, and a label in the rail above it. */
  const place = async (
    png: Uint8Array,
    what: string,
    x: number,
    y: number,
    label?: { letter: string; colour: Rgb },
  ) => {
    canvas.fill(x - 1, y + rail - 1, width + 2, height + 2, EDGE);
    canvas.fill(x, y + rail, width, height, BACKDROP);
    drawTile(
      canvas,
      await tileOf(
        png,
        input.source?.frameWidth ?? width,
        input.source?.frameHeight ?? height,
        what,
      ),
      x,
      y + rail,
      width,
      height,
      input.source,
    );
    if (!label) return;
    canvas.fill(
      x,
      y + pad - scale,
      badge,
      GLYPH_HEIGHT * scale + scale * 2,
      label.colour,
    );
    canvas.text(label.letter, x + 2 * scale, y + pad, scale, INK);
  };

  for (let index = 0; index < times.length; index++) {
    const time = times[index] as number;
    const [x, y] = cellAt(layout, index);
    const said = timeLabel(time);
    if (!after) {
      await place(before[index] as Uint8Array, `frame ${index + 1}`, x, y);
      if (widthOf(said, scale) <= width)
        canvas.text(said, x, y + pad, scale, TEXT);
      continue;
    }
    const bx = x + width + PAIR_GAP;
    await place(before[index] as Uint8Array, `frame ${index + 1} (A)`, x, y, {
      letter: "A",
      colour: LABEL_A,
    });
    await place(after[index] as Uint8Array, `frame ${index + 1} (B)`, bx, y, {
      letter: "B",
      colour: LABEL_B,
    });
    const change = changeBetween(
      canvas,
      x,
      y + rail,
      bx,
      y + rail,
      width,
      height,
    );
    changes.push({ time, ...change });
    // The time beside A, and beside B how much of the frame changed.
    const room = width - badge - 3 * scale;
    if (widthOf(said, scale) <= room)
      canvas.text(said, x + badge + 3 * scale, y + pad, scale, TEXT);
    const share = `${(change.changedFraction * 100).toFixed(1)}%`;
    if (widthOf(share, scale) <= room)
      canvas.text(
        share,
        bx + width - widthOf(share, scale),
        y + pad,
        scale,
        change.changedFraction > 0 ? WARM : DIM,
      );
  }

  const png = await encodeRgbaPng(canvas.data, canvas.width, canvas.height);
  const difference = (a: number, b: number, right = false) => {
    const offset = right ? width + PAIR_GAP : 0;
    const [ax, ay] = cellAt(layout, a);
    const [bx, by] = cellAt(layout, b);
    return changeBetween(
      canvas,
      ax + offset,
      ay + rail,
      bx + offset,
      by + rail,
      width,
      height,
    );
  };
  if (after) {
    if (!input.continuityCuts) return { png, changes };
    return {
      png,
      changes,
      revision: compareContinuity(
        times,
        input.continuityCuts,
        input.sharedDuration ?? Infinity,
        difference,
        input.frameRate,
      ),
    };
  }
  if (!input.continuityCuts) return { png };
  return {
    png,
    continuity: continuityOf(
      times,
      input.continuityCuts,
      difference,
      input.frameRate,
    ),
  };
}
