// A rendered picture beside a reference picture, as one PNG: what an
// assistant (or a person) looks at to say where a render differs from the
// picture it was meant to match. Opt-in: nothing calls this unless a host
// does. See COMPARE.md.
//
// Both pictures are PNGs handed over as bytes (or base64 of them). Nothing is
// fetched and nothing is read from a disk: an address is refused. The
// reference may be a stranger's file, so every size is checked before a byte
// is inflated, the inflated size is capped at what the header says it must
// be, and what is wrong is said in a sentence.
//
// No DOM, no Node and no dependency: the inflating and deflating are the
// platform's own (`DecompressionStream`, `CompressionStream`: Node, Workers,
// browsers), so this runs wherever a renderer's caller runs.
import { encodeRgbaPng } from "./png";

/** A picture that cannot be compared, and why. Told by its `name` too, so
 *  one thrown by another copy of this module is known. */
export class ComparisonError extends Error {
  override readonly name = "ComparisonError";
}

/** Whether `cause` is a `ComparisonError`, from this copy of the module or
 *  another (the package's entries may each hold one). */
export const isComparisonError = (cause: unknown): cause is ComparisonError =>
  cause instanceof Error && cause.name === "ComparisonError";

/** Pixels as they are compared: RGBA, a byte each, from the top row. */
export interface ComparisonPicture {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** What a picture may be before it is read. */
export interface ComparisonLimits {
  /** The most bytes of the PNG file. */
  maxBytes: number;
  /** The longest side, in pixels. */
  maxSide: number;
  /** The most pixels. */
  maxPixels: number;
}

/** The limits of either picture where a caller gives none: room for the
 *  largest sheet and still `./render` draws. */
export const COMPARISON_LIMITS: Readonly<ComparisonLimits> = {
  maxBytes: 8_000_000,
  maxSide: 4096,
  maxPixels: 2048 * 2048,
};
/** The shortest side a picture may have, and the most one side may be of the
 *  other: a sliver beside a render shows nothing of either. */
export const LEAST_COMPARISON_SIDE = 16;
export const MOST_COMPARISON_ASPECT = 8;
/** The most the comparison itself may be: its width and each panel's height
 *  in pixels, and its PNG in bytes (`maxOutputBytes` where none is given). */
export const MOST_COMPARISON_WIDTH = 2048;
export const MOST_PANEL_HEIGHT = 1024;
export const MOST_COMPARISON_BYTES = 4_000_000;
/** The least a panel is made to fit `maxOutputBytes`: below it the
 *  comparison is refused instead. */
export const LEAST_PANEL_HEIGHT = 64;

export type ComparisonOrder = "reference-first" | "render-first";
export type ComparisonLabel = "REFERENCE" | "RENDER";

export interface CompareOptions {
  /** Which picture is on the left: the reference (the default) or the
   *  render. The labels follow. */
  order?: ComparisonOrder;
  /** The most bytes the comparison's PNG may be (`MOST_COMPARISON_BYTES`):
   *  the panels are made smaller until it fits, and it is refused where it
   *  cannot. */
  maxOutputBytes?: number;
  /** Limits of the reference in place of `COMPARISON_LIMITS`. */
  referenceLimits?: Partial<ComparisonLimits>;
  /** Limits of the render in place of `COMPARISON_LIMITS`. */
  renderLimits?: Partial<ComparisonLimits>;
}

/** Where one picture is in the comparison, and what it was. */
export interface ComparisonPanel {
  label: ComparisonLabel;
  /** The picture's place in the comparison, in pixels from its top left
   *  (the label's band is above it). */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The picture as it was given. */
  source: { width: number; height: number };
}

export interface Comparison {
  png: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  /** The labels, left to right. */
  order: [ComparisonLabel, ComparisonLabel];
  /** The panels, left to right. */
  panels: [ComparisonPanel, ComparisonPanel];
}

/** A PNG as bytes, as base64 text of them, or already read. */
export type ComparisonInput = Uint8Array | string | ComparisonPicture;

const limitsOf = (given: Partial<ComparisonLimits> | undefined) => {
  const limits = { ...COMPARISON_LIMITS };
  for (const key of ["maxBytes", "maxSide", "maxPixels"] as const) {
    const value = given?.[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 1)
      throw new ComparisonError(`\`${key}\` is a number of 1 or more`);
    limits[key] = value;
  }
  return limits;
};

/** The PNG file of an input that is not yet read. */
function fileOf(
  input: unknown,
  what: string,
  limits: ComparisonLimits,
): Uint8Array {
  const tooLong = (bytes: number) =>
    new ComparisonError(
      `${what} is ${bytes} bytes, and the most is ${limits.maxBytes}`,
    );
  if (input instanceof Uint8Array) {
    if (input.length > limits.maxBytes) throw tooLong(input.length);
    return input;
  }
  if (typeof input !== "string" || input === "")
    throw new ComparisonError(
      `${what} is a PNG file as bytes, or as base64 text`,
    );
  // (Before a character is decoded: base64 is four characters to three
  // bytes, with room for the prefix of a data address.)
  if (input.length > Math.ceil((limits.maxBytes * 4) / 3) + 64)
    throw new ComparisonError(
      `${what} is longer than ${limits.maxBytes} bytes`,
    );
  let text = input;
  if (/^data:/i.test(text)) {
    const match = /^data:image\/png;base64,/i.exec(text);
    if (!match)
      throw new ComparisonError(
        `${what} is not a PNG (only \`data:image/png;base64,\` is read)`,
      );
    text = text.slice(match[0].length);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[/\\.~]/.test(text)) {
    throw new ComparisonError(
      `${what} is an address or a path, and none is fetched or read: give the PNG itself`,
    );
  }
  text = text.replace(/\s+/g, "");
  const invalid = () => new ComparisonError(`${what} is not valid base64`);
  if (
    text === "" ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(text) ||
    text.length % 4 === 1
  )
    throw invalid();
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    throw invalid();
  }
  if (binary.length > limits.maxBytes) throw tooLong(binary.length);
  const bytes = new Uint8Array(binary.length);
  for (let k = 0; k < binary.length; k++) bytes[k] = binary.charCodeAt(k);
  return bytes;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let value = n;
  for (let k = 0; k < 8; k++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = (CRC[(value ^ byte) & 0xff] as number) ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** Samples a pixel has, by PNG colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The bit depths each colour type may have. */
const DEPTHS: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

/** A picture's shape, checked against what is compared. */
function checkShape(
  width: number,
  height: number,
  what: string,
  limits: ComparisonLimits,
  kind: "comparison" | "texture" = "comparison",
): void {
  if (width < 1 || height < 1)
    throw new ComparisonError(`${what} has no pixels (its size is 0)`);
  const size = `${what} is ${width} × ${height} pixels`;
  if (width > limits.maxSide || height > limits.maxSide)
    throw new ComparisonError(
      `${size}, and the most is ${limits.maxSide} on a side`,
    );
  if (width * height > limits.maxPixels)
    throw new ComparisonError(
      `${size}, and the most is ${limits.maxPixels} pixels`,
    );
  if (kind === "texture") return;
  if (width < LEAST_COMPARISON_SIDE || height < LEAST_COMPARISON_SIDE)
    throw new ComparisonError(
      `${size}, and the least is ${LEAST_COMPARISON_SIDE} on a side`,
    );
  if (
    width > height * MOST_COMPARISON_ASPECT ||
    height > width * MOST_COMPARISON_ASPECT
  )
    throw new ComparisonError(
      `${size}, and one side may be at most ${MOST_COMPARISON_ASPECT} times the other`,
    );
}

/** The inflated bytes of `packed` (a zlib stream), which must be exactly
 *  `size` long: a stream that would be longer is stopped, not read. */
async function inflate(
  packed: Uint8Array,
  size: number,
  what: string,
): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  let at = 0;
  let longer = false;
  try {
    const reader = new Blob([packed as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > size) {
        longer = true;
        await reader.cancel().catch(() => {});
        break;
      }
      out.set(value, at);
      at += value.length;
    }
  } catch {
    throw new ComparisonError(
      `${what} has pixel data that is not valid (it does not inflate)`,
    );
  }
  if (longer)
    throw new ComparisonError(
      `${what} has more pixel data than its header says`,
    );
  if (at !== size)
    throw new ComparisonError(
      `${what} has less pixel data than its header says`,
    );
  return out;
}

/** The PNG `bytes` as RGBA pixels. Refused, with the reason, when it is not
 *  a PNG, is not whole, is interlaced, or is past `limits`. */
async function decode(
  bytes: Uint8Array,
  what: string,
  limits: ComparisonLimits,
  kind: "comparison" | "texture" = "comparison",
): Promise<ComparisonPicture> {
  if (bytes.length < 33 || SIGNATURE.some((byte, at) => bytes[at] !== byte))
    throw new ComparisonError(
      `${what} is not a PNG file (the signature is wrong)`,
    );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let header:
    { width: number; height: number; depth: number; type: number } | undefined;
  let palette: Uint8Array | undefined;
  let transparent: Uint8Array | undefined;
  const parts: Uint8Array[] = [];
  let packedBytes = 0;
  let ended = false;
  while (at + 12 <= bytes.length && !ended) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (length > bytes.length - at - 12)
      throw new ComparisonError(
        `${what} is cut short (a chunk runs past its end)`,
      );
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (
      view.getUint32(at + 8 + length) !==
      crc32(bytes.subarray(at + 4, at + 8 + length))
    )
      throw new ComparisonError(`${what} is damaged (a chunk's check fails)`);
    if (type === "IHDR") {
      if (length !== 13 || header)
        throw new ComparisonError(`${what} has a header that is wrong`);
      header = {
        width: view.getUint32(at + 8),
        height: view.getUint32(at + 12),
        depth: body[8] as number,
        type: body[9] as number,
      };
      checkShape(header.width, header.height, what, limits, kind);
      if (
        !(header.type in CHANNELS) ||
        !DEPTHS[header.type]?.includes(header.depth)
      )
        throw new ComparisonError(
          `${what} has a colour type or bit depth PNG does not allow`,
        );
      if (body[10] !== 0 || body[11] !== 0)
        throw new ComparisonError(
          `${what} has an unknown compression or filter method`,
        );
      if (body[12] !== 0)
        throw new ComparisonError(
          `${what} is interlaced (Adam7), which is not read: save it without interlacing`,
        );
    } else if (!header) {
      throw new ComparisonError(`${what} does not begin with its header`);
    } else if (type === "PLTE") {
      if (length % 3 !== 0 || length === 0 || length > 768)
        throw new ComparisonError(`${what} has a palette that is wrong`);
      palette = body;
    } else if (type === "tRNS") {
      transparent = body;
    } else if (type === "IDAT") {
      packedBytes += length;
      parts.push(body);
    } else if (type === "IEND") ended = true;
    at += 12 + length;
  }
  if (!header || !ended || parts.length === 0)
    throw new ComparisonError(
      `${what} is cut short (no pixel data, or no end)`,
    );
  const { width, height, depth, type: colour } = header;
  if (colour === 3 && !palette)
    throw new ComparisonError(`${what} has no palette for its colours`);
  const channels = CHANNELS[colour] as number;
  const bitsPerPixel = channels * depth;
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
  const packed = new Uint8Array(packedBytes);
  let offset = 0;
  for (const part of parts) {
    packed.set(part, offset);
    offset += part.length;
  }
  const raw = await inflate(packed, (rowBytes + 1) * height, what);
  // Undo each row's filter, in place: a row is read after the one above it
  // has been undone.
  const step = Math.max(1, bitsPerPixel >> 3);
  const span = rowBytes + 1;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * span] as number;
    if (filter > 4)
      throw new ComparisonError(`${what} has a row filter PNG does not have`);
    const from = y * span + 1;
    const above = y > 0 ? from - span : -1;
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= step ? (raw[from + x - step] as number) : 0;
      const up = above >= 0 ? (raw[above + x] as number) : 0;
      const corner =
        above >= 0 && x >= step ? (raw[above + x - step] as number) : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - corner);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      raw[from + x] = ((raw[from + x] as number) + predicted) & 0xff;
    }
  }
  // To RGBA, 8 bits.
  const data = new Uint8Array(width * height * 4);
  const max = (1 << Math.min(depth, 8)) - 1;
  /** The `index`th sample of the row that begins at `from`, in
   *  0..2^depth-1 (16-bit: the high byte, which is all 8 bits can show). */
  const sample = (from: number, index: number): number => {
    if (depth === 8) return raw[from + index] as number;
    if (depth === 16) return raw[from + index * 2] as number;
    const bit = index * depth;
    return (
      ((raw[from + (bit >> 3)] as number) >> (8 - depth - (bit & 7))) & max
    );
  };
  // A colour that is transparent wherever it is (grey and RGB): its samples
  // are two bytes each, and what is compared is what `sample` reads.
  const clear = transparent;
  const keyed = (colour === 0 || colour === 2) && clear !== undefined;
  const keyOf =
    keyed && clear.length >= channels * 2
      ? Array.from({ length: channels }, (_, c) =>
          depth === 16
            ? (clear[c * 2] as number)
            : (clear[c * 2 + 1] as number),
        )
      : undefined;
  for (let y = 0; y < height; y++) {
    const from = y * span + 1;
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      let r: number;
      let g: number;
      let b: number;
      let a = 255;
      if (colour === 3) {
        const index = sample(from, x);
        const pal = palette as Uint8Array;
        if (index * 3 + 2 >= pal.length)
          throw new ComparisonError(
            `${what} has a pixel that names a colour past its palette`,
          );
        r = pal[index * 3] as number;
        g = pal[index * 3 + 1] as number;
        b = pal[index * 3 + 2] as number;
        if (transparent && index < transparent.length)
          a = transparent[index] as number;
      } else if (colour === 0 || colour === 4) {
        const grey = sample(from, x * channels);
        r = g = b = depth < 8 ? Math.round((grey * 255) / max) : grey;
        if (colour === 4) a = sample(from, x * channels + 1);
        else if (keyOf && grey === keyOf[0]) a = 0;
      } else {
        r = sample(from, x * channels);
        g = sample(from, x * channels + 1);
        b = sample(from, x * channels + 2);
        if (colour === 6) a = sample(from, x * channels + 3);
        else if (keyOf && r === keyOf[0] && g === keyOf[1] && b === keyOf[2])
          a = 0;
      }
      data[to] = r;
      data[to + 1] = g;
      data[to + 2] = b;
      data[to + 3] = a;
    }
  }
  return { width, height, data };
}

/** Read a public texture with the same PNG checks, allowing thin and tiny maps. */
export function readTexturePicture(
  bytes: Uint8Array,
  what: string,
  limits: ComparisonLimits,
) {
  const within = limitsOf(limits);
  return decode(fileOf(bytes, what, within), what, within, "texture");
}

const isPicture = (input: unknown): input is ComparisonPicture =>
  typeof input === "object" &&
  input !== null &&
  !(input instanceof Uint8Array) &&
  "data" in input;

/**
 * One picture read for a comparison: a PNG as bytes or base64 text, decoded
 * within `limits`, or pixels already read, checked against the same shape.
 * `what` names it in a refusal ("the reference picture"). Throws
 * `ComparisonError`. A caller that must refuse a bad reference before it
 * spends a render reads it with this first and hands the result on.
 */
export async function readComparisonPicture(
  input: ComparisonInput,
  what = "the picture",
  limits?: Partial<ComparisonLimits>,
): Promise<ComparisonPicture> {
  const within = limitsOf(limits);
  if (isPicture(input)) {
    const { width, height, data } = input;
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      !(data instanceof Uint8Array || data instanceof Uint8ClampedArray)
    )
      throw new ComparisonError(
        `${what} is not pixels: expected { width, height, data }`,
      );
    checkShape(width, height, what, within);
    if (data.length !== width * height * 4)
      throw new ComparisonError(
        `${what} has ${data.length} bytes of pixels, and ${width} × ${height} RGBA is ${width * height * 4}`,
      );
    return input;
  }
  return decode(fileOf(input, what, within), what, within);
}

/** What a transparent pixel is drawn over. */
const PAPER = 255;
/** The band a label is on, the gap between the panels, and the letters. */
const BAND: [number, number, number] = [28, 32, 39];
const INK: [number, number, number] = [240, 242, 245];
const GAP = 8;
/** Dots of margin above and below a label's letters, and to its left. */
const BAND_MARGIN = 3;

/** The letters of the two labels, five dots wide and seven high, a row to a
 *  number (the left dot is the high bit). */
const GLYPHS: Record<string, readonly number[]> = {
  R: [30, 17, 17, 30, 20, 18, 17],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  N: [17, 25, 21, 19, 17, 17, 17],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
};

/** How large a label's dots are over a panel this wide, in pixels. */
const labelDot = (width: number): number =>
  width >= ("REFERENCE".length * 6 + BAND_MARGIN * 2) * 2 ? 2 : 1;

/** `source` drawn `width` × `height` into `canvas` (RGBA, `across` wide) at
 *  `left`, `top`: a box average where it is made smaller (so a thin line is
 *  not lost), the nearest pixel where larger, over white where it is
 *  transparent. */
function place(
  canvas: Uint8Array,
  across: number,
  left: number,
  top: number,
  source: ComparisonPicture,
  width: number,
  height: number,
): void {
  const { data, width: wide, height: tall } = source;
  for (let y = 0; y < height; y++) {
    // (The rows and columns of `source` under this pixel: one at least, and
    // never past its last, since `y` < `height` and `x` < `width`.)
    const y0 = Math.floor((y * tall) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * tall) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * wide) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * wide) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const at = (yy * wide + xx) * 4;
          const alpha = data[at + 3] as number;
          r += (data[at] as number) * alpha;
          g += (data[at + 1] as number) * alpha;
          b += (data[at + 2] as number) * alpha;
          a += alpha;
        }
      const whole = (y1 - y0) * (x1 - x0) * 255;
      const paper = PAPER * (whole - a);
      const to = ((top + y) * across + left + x) * 4;
      canvas[to] = Math.round((r + paper) / whole);
      canvas[to + 1] = Math.round((g + paper) / whole);
      canvas[to + 2] = Math.round((b + paper) / whole);
      canvas[to + 3] = 255;
    }
  }
}

/** Writes `label` on the band above a panel `width` wide at `left`: what
 *  does not fit a narrow panel is left off, not drawn over the next. */
function letter(
  canvas: Uint8Array,
  across: number,
  left: number,
  width: number,
  label: string,
  dot: number,
): void {
  for (const [at, character] of [...label].entries()) {
    const rows = GLYPHS[character];
    if (!rows) continue;
    for (const [row, bits] of rows.entries())
      for (let column = 0; column < 5; column++) {
        if (!(bits & (16 >> column))) continue;
        for (let dy = 0; dy < dot; dy++)
          for (let dx = 0; dx < dot; dx++) {
            const x = (BAND_MARGIN + at * 6 + column) * dot + dx;
            const y = (BAND_MARGIN + row) * dot + dy;
            if (x >= width) continue;
            const to = (y * across + left + x) * 4;
            canvas[to] = INK[0];
            canvas[to + 1] = INK[1];
            canvas[to + 2] = INK[2];
          }
      }
  }
}

const widthAt = (picture: ComparisonPicture, height: number): number =>
  Math.max(1, Math.round((picture.width * height) / picture.height));

interface Labelled {
  label: ComparisonLabel;
  picture: ComparisonPicture;
}

/** The two pictures at one height, each as wide as its own shape makes it,
 *  with a label above each. */
function compose(
  sides: [Labelled, Labelled],
  panel: number,
): {
  pixels: Uint8Array;
  width: number;
  height: number;
  panels: [ComparisonPanel, ComparisonPanel];
} {
  const widths: [number, number] = [
    widthAt(sides[0].picture, panel),
    widthAt(sides[1].picture, panel),
  ];
  const width = widths[0] + GAP + widths[1];
  // One size of letter for both labels: the one the narrower panel takes.
  const dot = Math.min(labelDot(widths[0]), labelDot(widths[1]));
  const band = (7 + BAND_MARGIN * 2) * dot;
  const height = band + panel;
  const pixels = new Uint8Array(width * height * 4);
  for (let k = 0; k < width * height; k++) {
    pixels[k * 4] = BAND[0];
    pixels[k * 4 + 1] = BAND[1];
    pixels[k * 4 + 2] = BAND[2];
    pixels[k * 4 + 3] = 255;
  }
  const panelOf = (at: 0 | 1): ComparisonPanel => {
    const { label, picture } = sides[at];
    const left = at === 0 ? 0 : widths[0] + GAP;
    place(pixels, width, left, band, picture, widths[at], panel);
    letter(pixels, width, left, widths[at], label, dot);
    return {
      label,
      left,
      top: band,
      width: widths[at],
      height: panel,
      source: { width: picture.width, height: picture.height },
    };
  };
  return { pixels, width, height, panels: [panelOf(0), panelOf(1)] };
}

/**
 * `rendered` beside `reference`, as one labelled PNG.
 *
 * Both are drawn at one height, the render's own (so the render is not
 * enlarged, and a reference of another size is brought to its scale), each
 * as wide as its own shape makes it: neither is stretched or cropped. The
 * height is less where the comparison would be past `MOST_PANEL_HEIGHT`,
 * `MOST_COMPARISON_WIDTH` or `maxOutputBytes`. The reference is on the left
 * unless `order` is `"render-first"`, and a band above each says which is
 * which (`REFERENCE`, `RENDER`); `order` and `panels` of the answer say it
 * as data.
 *
 * Throws `ComparisonError`, with the reason in a sentence, for a picture that
 * is not a PNG, is damaged, is past its limits or is an address, for an
 * option that is not one, and for a comparison that cannot be made to fit.
 */
export async function compareWithReference(
  rendered: ComparisonInput,
  reference: ComparisonInput,
  options: CompareOptions = {},
): Promise<Comparison> {
  const order = options.order ?? "reference-first";
  const maxOutputBytes = options.maxOutputBytes ?? MOST_COMPARISON_BYTES;
  if (order !== "reference-first" && order !== "render-first")
    throw new ComparisonError(
      '`order` is "reference-first" or "render-first", and nothing else',
    );
  if (
    typeof maxOutputBytes !== "number" ||
    !Number.isFinite(maxOutputBytes) ||
    maxOutputBytes < 1
  )
    throw new ComparisonError("`maxOutputBytes` is a number of 1 or more");
  // The reference first: it is the one a stranger may have written.
  const theirs: Labelled = {
    label: "REFERENCE",
    picture: await readComparisonPicture(
      reference,
      "the reference picture",
      options.referenceLimits,
    ),
  };
  const ours: Labelled = {
    label: "RENDER",
    picture: await readComparisonPicture(
      rendered,
      "the rendered picture",
      options.renderLimits,
    ),
  };
  const sides: [Labelled, Labelled] =
    order === "reference-first" ? [theirs, ours] : [ours, theirs];
  const across = (height: number): number =>
    widthAt(theirs.picture, height) + GAP + widthAt(ours.picture, height);
  let panel = Math.min(ours.picture.height, MOST_PANEL_HEIGHT);
  if (across(panel) > MOST_COMPARISON_WIDTH) {
    const fits = (MOST_COMPARISON_WIDTH - GAP) / (across(panel) - GAP);
    panel = Math.max(1, Math.floor(panel * fits));
  }
  while (panel > 1 && across(panel) > MOST_COMPARISON_WIDTH) panel--;
  for (;;) {
    const drawn = compose(sides, panel);
    const png = await encodeRgbaPng(drawn.pixels, drawn.width, drawn.height);
    if (png.length <= maxOutputBytes)
      return {
        png,
        width: drawn.width,
        height: drawn.height,
        order: [sides[0].label, sides[1].label],
        panels: drawn.panels,
      };
    // Too many bytes: about half the pixels, and again.
    const smaller = Math.floor(panel * 0.7);
    if (smaller < LEAST_PANEL_HEIGHT)
      throw new ComparisonError(
        `the comparison does not fit in ${maxOutputBytes} bytes, even with panels ${panel} pixels high`,
      );
    panel = smaller;
  }
}
