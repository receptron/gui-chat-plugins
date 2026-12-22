// Motion blur for `render-movie.ts`, asked for with `--shutter` and
// `--samples`: a frame is the average of several pictures of the model, each
// stood a little later inside that one frame. Every picture is at a time
// worked out from the frame's own (nothing is carried from the frame before),
// so a frame is the same whichever frames were rendered around it, and a
// part of a movie is the same frames as that part of the whole.
//
// Nothing here needs a DOM or Node: the page (`movie-page.ts`) averages with
// it, and the tests run it as it is.

/** The most pictures one frame is averaged from. */
export const MOST_SAMPLES = 8;
/** The pictures of a frame where only `--shutter` was given. */
export const DEFAULT_SAMPLES = 4;
/** The shutter where only `--samples` was given: open half the frame. */
export const DEFAULT_SHUTTER = 0.5;

/** Where in a frame its pictures are taken, in frames from its start: the
 *  first at the frame's own time, the rest spread evenly over the part of it
 *  the shutter is open (`shutter`, 0 to 1 of the frame). All are before the
 *  next frame's time, so none is of what comes after a cut. One picture, at
 *  0, where there is no blur to make. */
export function shutterOffsets(shutter: number, samples: number): number[] {
  if (!(shutter > 0) || !(samples > 1)) return [0];
  return Array.from(
    { length: samples },
    (_, index) => (index * Math.min(1, shutter)) / samples,
  );
}

// Light adds up as light, not as the numbers a picture stores it in: each
// 8-bit sRGB value is taken to linear light in 16 bits, the pictures are
// summed there, and the mean is taken back. The steps of 16 bits are far
// finer than those of 8 (about 20 to the smallest of them), so a value that
// is the same in every picture comes back as itself.
const TO_LINEAR = Uint16Array.from({ length: 256 }, (_, value) => {
  const part = value / 255;
  const linear =
    part <= 0.04045 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4);
  return Math.round(linear * 65535);
});
const FROM_LINEAR = Uint8Array.from({ length: 65536 }, (_, value) => {
  const linear = value / 65535;
  const part =
    linear <= 0.0031308
      ? linear * 12.92
      : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055;
  return Math.round(part * 255);
});

/** The pictures of one frame, added up: `add` each (RGBA, 8 bits, as a
 *  canvas gives them), then `mean` writes their average. Three sums a pixel:
 *  a movie's picture has nothing see-through in it. */
export interface FrameSum {
  add(rgba: ArrayLike<number>): void;
  /** Writes the mean of what was added into `rgba`, opaque. */
  mean(rgba: Uint8ClampedArray | Uint8Array): void;
}

export function frameSum(pixels: number): FrameSum {
  // (At most `MOST_SAMPLES` of 65535 each: far inside 32 bits.)
  const sum = new Uint32Array(pixels * 3);
  let count = 0;
  const sized = (length: number): void => {
    if (length !== pixels * 4)
      throw new RangeError(
        `a picture of ${pixels} pixels is ${pixels * 4} bytes, not ${length}`,
      );
  };
  return {
    add(rgba) {
      sized(rgba.length);
      if (count >= MOST_SAMPLES)
        throw new RangeError(`a frame is ${MOST_SAMPLES} pictures at most`);
      count++;
      for (let pixel = 0; pixel < pixels; pixel++)
        for (let channel = 0; channel < 3; channel++) {
          const at = pixel * 3 + channel;
          sum[at] =
            (sum[at] as number) +
            (TO_LINEAR[rgba[pixel * 4 + channel] as number] as number);
        }
    },
    mean(rgba) {
      sized(rgba.length);
      if (!count) throw new RangeError("a frame is one picture at least");
      for (let pixel = 0; pixel < pixels; pixel++) {
        for (let channel = 0; channel < 3; channel++)
          rgba[pixel * 4 + channel] = FROM_LINEAR[
            Math.round((sum[pixel * 3 + channel] as number) / count)
          ] as number;
        rgba[pixel * 4 + 3] = 255;
      }
    },
  };
}
