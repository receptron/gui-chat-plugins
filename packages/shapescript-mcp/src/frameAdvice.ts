// What `render_frames` warns of by itself, from the frames a renderer already
// answered: a frame that is all but black or white, one whose highlights or
// shadows are clipped, and frames that are the same picture at different
// times. All of it is advice for an assistant to check against the picture,
// never a verdict: a night scene is dark on purpose, and a still shot is not a
// frozen one. Nothing here asks the renderer for anything more.
//
// The share of near-black and near-white pixels is the renderer's own
// (`metrics`, a sentence the page writes) where it gave one; the rest is read
// from the sheet's pixels, where the sheet is the one the page lays out.
import type { FramesResult } from "./animation";
import { decodePng } from "./png";

/** The sheet as `view/animation.ts` lays it out: a label above each tile, a
 *  1-pixel border drawn over each tile's edge. A sheet of another size is not
 *  read (no advice from its pixels, rather than advice from the wrong ones). */
const LABEL = 20;
const INSET = 2;
const columnsOf = (count: number): number =>
  count === 4 ? 2 : Math.min(count, 3);

/** Percent of a frame near black (or near white) from which it is called dark
 *  (or white), and from which its shadows (or highlights) are called clipped.
 *  "Near" is the renderer's: luma of at most 5, or at least 250, of 255. */
const MOSTLY = 90;
const CRUSHED = 60;
const BLOWN = 25;
/** Mean luma (of 255) below or above which a frame is dark or white though
 *  few of its pixels are at the very end. */
const DIM = 12;
const BRIGHT = 243;
/** Times closer than this are one time: a repeat, or two times past the end. */
const SAME_TIME = 1e-6;

export type FrameWarningKind = "dark" | "white" | "clipped" | "identical";

export interface FrameWarning {
  kind: FrameWarningKind;
  /** The frames it is about, counted from 1 as the tiles are labelled. */
  frames: number[];
  /** The times drawn in them, in seconds. */
  times: number[];
  message: string;
}

export interface FrameAdvice {
  /** What was looked for: `identical` only where the sheet could be read. */
  checked: ("exposure" | "identical")[];
  warnings: FrameWarning[];
}

type Frame = FramesResult["frames"][number];
type Exposure = {
  black: number | undefined;
  white: number | undefined;
  mean: number | undefined;
};
type Tile = { data: Uint8Array | Uint8ClampedArray; rows: [number, number][] };

/** The percent after `name` in a renderer's `metrics`, if it says one. */
function percentIn(
  metrics: string | undefined,
  name: string,
): number | undefined {
  const found = metrics?.match(new RegExp(`${name} (\\d+(?:\\.\\d+)?)%`));
  return found ? Number(found[1]) : undefined;
}

/** Each tile's rows of the sheet, as byte ranges, without its border. */
async function tilesOf(
  png: Uint8Array,
  count: number,
  width: number,
  height: number,
): Promise<Tile[] | undefined> {
  const columns = columnsOf(count);
  const sheetWidth = columns * width;
  const sheetHeight = Math.ceil(count / columns) * (height + LABEL);
  if (width <= INSET * 2 || height <= INSET * 2) return undefined;
  try {
    const sheet = await decodePng(png, {
      maxSide: Math.max(sheetWidth, sheetHeight),
      maxPixels: sheetWidth * sheetHeight,
    });
    if (sheet.width !== sheetWidth || sheet.height !== sheetHeight)
      return undefined;
    return Array.from({ length: count }, (_, index) => {
      const left = (index % columns) * width + INSET;
      const top = Math.floor(index / columns) * (height + LABEL) + LABEL;
      const rows: [number, number][] = [];
      for (let y = top + INSET; y < top + height - INSET; y++) {
        const from = (y * sheetWidth + left) * 4;
        rows.push([from, from + (width - INSET * 2) * 4]);
      }
      return { data: sheet.data, rows };
    });
  } catch {
    return undefined;
  }
}

/** A tile's exposure, counted as the renderer counts it (every other pixel). */
function exposureOf({ data, rows }: Tile): Required<Exposure> {
  let black = 0;
  let white = 0;
  let sum = 0;
  let count = 0;
  for (let row = 0; row < rows.length; row += 2) {
    const [from, to] = rows[row] as [number, number];
    for (let at = from; at < to; at += 8) {
      const luma =
        ((data[at] as number) * 54 +
          (data[at + 1] as number) * 183 +
          (data[at + 2] as number) * 19) /
        256;
      if (luma <= 5) black++;
      if (luma >= 250) white++;
      sum += luma;
      count++;
    }
  }
  const share = Math.max(1, count);
  return {
    black: (100 * black) / share,
    white: (100 * white) / share,
    mean: sum / share,
  };
}

function sameTile(a: Tile, b: Tile): boolean {
  if (a.rows.length !== b.rows.length) return false;
  return a.rows.every(([from, to], row) => {
    const [other] = b.rows[row] as [number, number];
    for (let at = 0; at < to - from; at++)
      if (a.data[from + at] !== b.data[other + at]) return false;
    return true;
  });
}

const seconds = (time: number): string => `t = ${time.toFixed(2)} s`;
const percent = (value: number): string => `${value.toFixed(1)}%`;

function exposureWarning(
  { time }: Frame,
  index: number,
  { black, white, mean }: Exposure,
): FrameWarning | undefined {
  const warning = (kind: FrameWarningKind, what: string): FrameWarning => ({
    kind,
    frames: [index + 1],
    times: [time],
    message: `${seconds(time)} (frame ${index + 1}) ${what}`,
  });
  const measured = (name: string, value: number | undefined): string =>
    value === undefined
      ? `mean brightness ${(mean as number).toFixed(0)}/255`
      : `near-${name} ${percent(value)}`;
  if ((black ?? 0) >= MOSTLY || (mean ?? DIM) < DIM)
    return warning(
      "dark",
      `is almost all dark (${measured("black", (black ?? 0) >= MOSTLY ? black : undefined)}): check the lights, the exposure and what the camera faces.`,
    );
  if ((white ?? 0) >= MOSTLY || (mean ?? BRIGHT) > BRIGHT)
    return warning(
      "white",
      `is almost all white (${measured("white", (white ?? 0) >= MOSTLY ? white : undefined)}): check the exposure, the lights and whether the camera is against a bright surface.`,
    );
  const clipped = [
    ...((white ?? 0) >= BLOWN
      ? [`highlights (near-white ${percent(white as number)})`]
      : []),
    ...((black ?? 0) >= CRUSHED
      ? [`shadows (near-black ${percent(black as number)})`]
      : []),
  ];
  return clipped.length
    ? warning(
        "clipped",
        `may be clipped in its ${clipped.join(" and ")}: detail there is lost unless a plain background is meant.`,
      )
    : undefined;
}

/** Frames that are the same picture, where their times are not the same. */
function identicalWarnings(frames: Frame[], tiles: Tile[]): FrameWarning[] {
  const grouped = new Set<number>();
  const warnings: FrameWarning[] = [];
  frames.forEach((_, first) => {
    if (grouped.has(first)) return;
    const group = [first];
    for (let other = first + 1; other < frames.length; other++)
      if (
        !grouped.has(other) &&
        sameTile(tiles[first] as Tile, tiles[other] as Tile)
      )
        group.push(other);
    // (A time drawn twice is the same picture by rights: one of it is kept.)
    const distinct = group.filter(
      (index, at) =>
        !group
          .slice(0, at)
          .some(
            (earlier) =>
              Math.abs(
                (frames[earlier] as Frame).time - (frames[index] as Frame).time,
              ) <= SAME_TIME,
          ),
    );
    if (distinct.length < 2) return;
    for (const index of group) grouped.add(index);
    const times = distinct.map((index) => (frames[index] as Frame).time);
    warnings.push({
      kind: "identical",
      frames: distinct.map((index) => index + 1),
      times,
      message: `frames ${distinct.map((index) => index + 1).join(", ")} (t = ${times.map((time) => time.toFixed(2)).join(", ")} s) are the same picture, pixel for pixel: the motion may be held, not started or over there, or nothing in view moves. Not proof of a freeze.`,
    });
  });
  return warnings;
}

/** The advice for a renderer's frames, drawn `width` × `height` each. */
export async function frameAdvice(
  drawn: Pick<FramesResult, "png" | "frames">,
  size: { width: number; height: number },
): Promise<FrameAdvice> {
  const { frames } = drawn;
  const tiles = await tilesOf(
    drawn.png,
    frames.length,
    size.width,
    size.height,
  );
  const exposures = frames.map(({ metrics }, index): Exposure => {
    const read = tiles ? exposureOf(tiles[index] as Tile) : undefined;
    return {
      black: percentIn(metrics, "near-black") ?? read?.black,
      white: percentIn(metrics, "near-white") ?? read?.white,
      mean: read?.mean,
    };
  });
  const exposed = exposures.some(
    ({ black, white, mean }) =>
      black !== undefined || white !== undefined || mean !== undefined,
  );
  const warnings = [
    ...frames.flatMap((frame, index) => {
      const warning = exposureWarning(
        frame,
        index,
        exposures[index] as Exposure,
      );
      return warning ? [warning] : [];
    }),
    ...(tiles ? identicalWarnings(frames, tiles) : []),
  ];
  return {
    checked: [
      ...(exposed ? (["exposure"] as const) : []),
      ...(tiles ? (["identical"] as const) : []),
    ],
    warnings,
  };
}

/** The advice in sentences, after the frames' own: nothing where there is no
 *  warning. */
export const describeFrameAdvice = ({ warnings }: FrameAdvice): string =>
  warnings.length
    ? `\nAutomatic warnings (advisory, from pixel statistics: confirm in the picture): ${warnings.map(({ message }) => message).join(" ")}`
    : "";
