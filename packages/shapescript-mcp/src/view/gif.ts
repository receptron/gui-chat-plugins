// A small GIF89a writer, for the view's short silent loop: no library, no
// worker and nothing fetched. One palette of 256 colours for the whole loop
// (median cut over 5 bits a channel), a frame as a full-size image, LZW as
// the format has it. Bounded by what it accepts: a side of at most
// `GIF_MAX_SIDE` pixels and at most `GIF_MAX_FRAMES` frames, so its work and
// its memory have a ceiling whatever the model.

/** The frames a loop may have, and so its seconds at `GIF_FPS`. */
export const GIF_MAX_FRAMES = 100;
/** Frames a second: whole hundredths of a second each, as the format counts. */
export const GIF_FPS = 10;
/** The longest side of a picture, in pixels. */
export const GIF_MAX_SIDE = 480;
/** The seconds of a motion a loop shows, from its start. */
export const GIF_MAX_SECONDS = GIF_MAX_FRAMES / GIF_FPS;

/** The size of a loop of a frame `width` by `height` pixels: the same shape,
 *  the longer side at `GIF_MAX_SIDE` at most, each side at least 1. */
export function gifSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = Math.min(1, GIF_MAX_SIDE / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** How many frames a loop of a motion of `duration` seconds has: those of its
 *  first `GIF_MAX_SECONDS`, at `GIF_FPS`, and at least one. */
export function gifFrames(duration: number): number {
  const seconds = Number.isFinite(duration)
    ? Math.min(Math.max(duration, 0), GIF_MAX_SECONDS)
    : 0;
  return Math.max(1, Math.min(GIF_MAX_FRAMES, Math.round(seconds * GIF_FPS)));
}

/** The seconds each frame of a loop of `count` frames is of the motion:
 *  evenly from the start, the last a frame short of `duration` where the
 *  whole motion is shown (the loop goes on to the start). */
export function gifTimes(duration: number, count: number): number[] {
  const span = Number.isFinite(duration)
    ? Math.min(Math.max(duration, 0), GIF_MAX_SECONDS)
    : 0;
  return Array.from({ length: count }, (_, at) => (at * span) / count);
}

const BITS = 5;
const BINS = 1 << (BITS * 3);

/** The colours of `frames` as 256 or fewer palette entries, and the entry each
 *  of the 32,768 colours (5 bits a channel) takes. */
function paletteOf(frames: readonly Uint8ClampedArray[]): {
  colors: Uint8Array;
  of: Uint8Array;
} {
  const counts = new Float64Array(BINS);
  for (const frame of frames)
    for (let at = 0; at + 3 < frame.length; at += 4) {
      const bin =
        ((frame[at] as number) >> 3) * 1024 +
        ((frame[at + 1] as number) >> 3) * 32 +
        ((frame[at + 2] as number) >> 3);
      counts[bin] = (counts[bin] as number) + 1;
    }
  type Box = { bins: number[]; weight: number };
  const used: number[] = [];
  let weight = 0;
  for (let bin = 0; bin < BINS; bin++)
    if ((counts[bin] as number) > 0) {
      used.push(bin);
      weight += counts[bin] as number;
    }
  const channel = (bin: number, axis: number): number =>
    axis === 0 ? bin >> 10 : axis === 1 ? (bin >> 5) & 31 : bin & 31;
  const boxes: Box[] = [{ bins: used, weight }];
  while (boxes.length < 256) {
    // The box with the most weight that can still be cut.
    let best = -1;
    for (let at = 0; at < boxes.length; at++) {
      const box = boxes[at] as Box;
      if (
        box.bins.length > 1 &&
        (best < 0 || box.weight > (boxes[best] as Box).weight)
      )
        best = at;
    }
    if (best < 0) break;
    const box = boxes[best] as Box;
    // Cut across the channel it spreads widest in, at the weighted middle.
    let axis = 0;
    let widest = -1;
    for (let each = 0; each < 3; each++) {
      let low = 31;
      let high = 0;
      for (const bin of box.bins) {
        const value = channel(bin, each);
        if (value < low) low = value;
        if (value > high) high = value;
      }
      if (high - low > widest) {
        widest = high - low;
        axis = each;
      }
    }
    const sorted = [...box.bins].sort(
      (one, other) => channel(one, axis) - channel(other, axis) || one - other,
    );
    let below = 0;
    let cut = 0;
    while (
      cut < sorted.length - 1 &&
      below + (counts[sorted[cut] as number] as number) < box.weight / 2
    ) {
      below += counts[sorted[cut] as number] as number;
      cut++;
    }
    // (At least one in each half.)
    cut = Math.min(Math.max(cut, 0) + 1, sorted.length - 1);
    const first = sorted.slice(0, cut);
    const second = sorted.slice(cut);
    const weigh = (bins: number[]): number =>
      bins.reduce((sum, bin) => sum + (counts[bin] as number), 0);
    boxes[best] = { bins: first, weight: weigh(first) };
    boxes.push({ bins: second, weight: weigh(second) });
  }
  const colors = new Uint8Array(256 * 3);
  const of = new Uint8Array(BINS);
  boxes.forEach((box, index) => {
    let red = 0;
    let green = 0;
    let blue = 0;
    for (const bin of box.bins) {
      const count = counts[bin] as number;
      red += (bin >> 10) * count;
      green += ((bin >> 5) & 31) * count;
      blue += (bin & 31) * count;
      of[bin] = index;
    }
    const total = box.weight || 1;
    // Back from 5 bits to 8, the middle of the step each came from.
    colors[index * 3] = Math.min(255, Math.round((red / total) * 8 + 4));
    colors[index * 3 + 1] = Math.min(255, Math.round((green / total) * 8 + 4));
    colors[index * 3 + 2] = Math.min(255, Math.round((blue / total) * 8 + 4));
  });
  return { colors, of };
}

/** LZW as GIF has it, over `indices` (each below 256), as sub-blocks. */
function lzw(indices: Uint8Array, out: number[]): void {
  const MIN = 8;
  const CLEAR = 1 << MIN;
  const END = CLEAR + 1;
  out.push(MIN);
  let block: number[] = [];
  let hold = 0;
  let held = 0;
  const flush = (): void => {
    out.push(block.length, ...block);
    block = [];
  };
  const emit = (code: number, size: number): void => {
    hold |= code << held;
    held += size;
    while (held >= 8) {
      block.push(hold & 255);
      hold >>>= 8;
      held -= 8;
      if (block.length === 255) flush();
    }
  };
  let size = MIN + 1;
  let next = END + 1;
  let table = new Map<number, number>();
  emit(CLEAR, size);
  let code = indices[0] as number;
  for (let at = 1; at < indices.length; at++) {
    const value = indices[at] as number;
    const key = (code << 8) | value;
    const found = table.get(key);
    if (found !== undefined) {
      code = found;
      continue;
    }
    emit(code, size);
    if (next === 4096) {
      emit(CLEAR, size);
      table = new Map();
      next = END + 1;
      size = MIN + 1;
    } else {
      if (next >= 1 << size) size++;
      table.set(key, next++);
    }
    code = value;
  }
  emit(code, size);
  // (The reader adds an entry for that last code too, and may widen.)
  if (next < 4096 && next >= 1 << size) size++;
  emit(END, size);
  if (held > 0) block.push(hold & 255);
  if (block.length) flush();
  out.push(0);
}

export interface GifInput {
  width: number;
  height: number;
  /** RGBA, as `ImageData.data`: `width * height * 4` bytes each. */
  frames: readonly Uint8ClampedArray[];
  /** Hundredths of a second each frame is shown for. */
  delay?: number;
}

/** A GIF that plays its frames once after another and then again, for ever.
 *  Throws for a picture or a count beyond the bounds above. Alpha is not
 *  kept: draw the frames over their ground first. */
export function encodeGif(input: GifInput): Uint8Array<ArrayBuffer> {
  const { width, height, frames } = input;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > GIF_MAX_SIDE ||
    height > GIF_MAX_SIDE
  )
    throw new Error(`a GIF is at most ${GIF_MAX_SIDE} pixels a side`);
  if (frames.length < 1 || frames.length > GIF_MAX_FRAMES)
    throw new Error(`a GIF has 1 to ${GIF_MAX_FRAMES} frames`);
  for (const frame of frames)
    if (frame.length !== width * height * 4)
      throw new Error("a frame is not the size of the picture");
  const delay = Math.min(
    Math.max(Math.round(input.delay ?? 100 / GIF_FPS), 2),
    65535,
  );
  const { colors, of } = paletteOf(frames);
  const out: number[] = [];
  const word = (value: number): void => void out.push(value & 255, value >> 8);
  out.push(...[..."GIF89a"].map((letter) => letter.charCodeAt(0)));
  // A palette of 256 for the whole picture, and the loop for ever.
  word(width);
  word(height);
  out.push(0xf7, 0, 0);
  for (const byte of colors) out.push(byte);
  out.push(0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map((l) => l.charCodeAt(0)));
  out.push(3, 1, 0, 0, 0);
  const indices = new Uint8Array(width * height);
  for (const frame of frames) {
    for (let at = 0; at < indices.length; at++)
      indices[at] = of[
        ((frame[at * 4] as number) >> 3) * 1024 +
          ((frame[at * 4 + 1] as number) >> 3) * 32 +
          ((frame[at * 4 + 2] as number) >> 3)
      ] as number;
    out.push(0x21, 0xf9, 4, 0x04);
    word(delay);
    out.push(0, 0);
    out.push(0x2c);
    word(0);
    word(0);
    word(width);
    word(height);
    out.push(0);
    lzw(indices, out);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
