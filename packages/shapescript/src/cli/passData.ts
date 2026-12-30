// What `mulmo3d render --pass` and `mulmo3d inspect` say of a frame, as
// numbers: which passes there are, the colour an object's id is drawn in,
// what a buffer of ids says of each object, and a depth as grey levels.
// Nothing here draws (`./passes` does), so it runs in Node and in the page.

/** What a frame can be drawn as, in place of the picture. */
export const PASSES = [
  "depth",
  "normals",
  "object-id",
  "shadows",
  "lighting",
] as const;
export type Pass = (typeof PASSES)[number];

/** The most objects a buffer of ids can tell apart: 24 bits, less 0. */
export const MOST_OBJECTS = 0xffffff;

// Odd, so multiplying by it is one-to-one on 24 bits: neighbouring ids get
// colours far apart, and a colour is one id's only.
const SPREAD = 0x9e3779b1;
/** `SPREAD`'s inverse, modulo 2^32 (Newton's steps double the right bits). */
const UNSPREAD = (() => {
  let inverse = SPREAD;
  for (let step = 0; step < 5; step++)
    inverse = Math.imul(inverse, 2 - Math.imul(SPREAD, inverse));
  return inverse;
})();

/** The colour an object's id is drawn in, as 0xRRGGBB: 0 (nothing) is black. */
export const idColor = (id: number): number =>
  Math.imul(id, SPREAD) & MOST_OBJECTS;

/** The id a colour of `idColor` is. */
export const idOfColor = (color: number): number =>
  Math.imul(color, UNSPREAD) & MOST_OBJECTS;

const hex = (color: number): string =>
  `#${color.toString(16).padStart(6, "0")}`;

/** An object of a model: a shape or a group the script gave a `name`, or
 *  everything it gave none (`name` null). */
export interface ObjectEntry {
  /** From 1, in the model's order: what the id buffer holds. */
  id: number;
  name: string | null;
  /** The named object this one is inside, if any. */
  parent: number | null;
  /** The meshes, lines and points drawn as this object: those of the named
   *  objects inside it are theirs. 0 for one that is switched off, or that
   *  only holds others. */
  drawables: number;
  outsideFrustum?: boolean;
  occluded?: true;
  occlusionSample?: { frontId: number; x: number; y: number };
}

export interface InspectedObject extends ObjectEntry {
  /** Its colour in `render --pass object-id`. */
  color: string;
  /** The pixels of the frame it is the nearest surface in. */
  pixels: number;
  /** `pixels` as a share of the frame, 0 to 1. */
  coverage: number;
  visible: boolean;
  /** Linear luminance of the final colour frame under the ID mask. */
  meanLuminance?: number;
  /** The box of those pixels, from the frame's top left; null where none. */
  bbox: { x: number; y: number; width: number; height: number } | null;
}

export interface Inspection {
  camera?: { world: number[]; view: number[]; projection: number[] };
  backend?: "webgl" | "webgpu";
  exposure?: number;
  warnings?: string[];
  lodCounts?: Record<number, number>;
  /** The time the frame is of, in seconds, within the model's motion. */
  time: number;
  width: number;
  height: number;
  /** The pixels no object is drawn in. */
  background: number;
  /** Every object, seen or not, by id. */
  objects: InspectedObject[];
  /** Where the lens is set, for a script whose `focus` or `rackFocus` names
   *  what it follows; absent for one that types its distances. */
  focus?: FocusReading;
}

export interface FocusReading {
  /** The distance in focus, in front of the camera along where it looks. */
  distance: number;
  /** The name it is set by at this time: the `focus` one until a rack
   *  starts, the rack's from where it ends. Null where that end is a typed
   *  distance, and while a rack between two different ends is under way. */
  subject: string | null;
}

/** What a frame's ids (one a pixel, the top row first, 0 for none) say of
 *  each object: how many pixels are its own, and the box they are in. */
export function inspectionOf(
  entries: readonly ObjectEntry[],
  ids: ArrayLike<number>,
  width: number,
  height: number,
  time: number,
): Inspection {
  const count = entries.length + 1;
  const pixels = new Uint32Array(count);
  const left = new Int32Array(count).fill(width);
  const top = new Int32Array(count).fill(height);
  const right = new Int32Array(count).fill(-1);
  const bottom = new Int32Array(count).fill(-1);
  for (let y = 0, at = 0; y < height; y++)
    for (let x = 0; x < width; x++, at++) {
      const id = ids[at] as number;
      // (An id no object has is nothing this can name.)
      const slot = id < count ? id : 0;
      pixels[slot] = (pixels[slot] as number) + 1;
      if (x < (left[slot] as number)) left[slot] = x;
      if (x > (right[slot] as number)) right[slot] = x;
      if (y < (top[slot] as number)) top[slot] = y;
      bottom[slot] = y;
    }
  return {
    time,
    width,
    height,
    background: pixels[0] as number,
    objects: entries.map((entry) => {
      const seen = pixels[entry.id] as number;
      const x = left[entry.id] as number;
      const y = top[entry.id] as number;
      return {
        ...entry,
        color: hex(idColor(entry.id)),
        pixels: seen,
        coverage: seen / (width * height),
        visible: seen > 0,
        bbox:
          seen > 0
            ? {
                x,
                y,
                width: (right[entry.id] as number) - x + 1,
                height: (bottom[entry.id] as number) - y + 1,
              }
            : null,
      };
    }),
  };
}

/** The ids of a frame as the picture `--pass object-id` writes: RGBA, each
 *  object in its colour, nothing in black. */
export function idPicture(ids: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(ids.length * 4);
  for (let i = 0; i < ids.length; i++) {
    const color = idColor(ids[i] as number);
    out[i * 4] = color >> 16;
    out[i * 4 + 1] = (color >> 8) & 0xff;
    out[i * 4 + 2] = color & 0xff;
    out[i * 4 + 3] = 0xff;
  }
  return out;
}

export interface DepthLevels {
  /** 0 where nothing is drawn; else 65535 at `near` down to 1 at `far`,
   *  evenly: depth = far - (level - 1) / 65534 * (far - near). */
  levels: Uint16Array;
  /** The depths the levels are between, in the scene's units: the nearest
   *  and the farthest drawn, unless a range was given. Both 0 for a frame
   *  with nothing in it. */
  near: number;
  far: number;
}

/** A frame's depths (the distance in front of the camera, along where it
 *  looks; 0 for nothing) as 16-bit grey, nearer the brighter. With no
 *  `range` they are spread between the frame's own nearest and farthest. */
export function depthLevels(
  depths: ArrayLike<number>,
  range?: readonly [number, number],
): DepthLevels {
  let near = Infinity;
  let far = -Infinity;
  if (range) [near, far] = range;
  else
    for (let i = 0; i < depths.length; i++) {
      const depth = depths[i] as number;
      if (!(depth > 0)) continue;
      if (depth < near) near = depth;
      if (depth > far) far = depth;
    }
  const levels = new Uint16Array(depths.length);
  if (!(far >= near)) return { levels, near: 0, far: 0 };
  const span = far - near;
  for (let i = 0; i < depths.length; i++) {
    const depth = depths[i] as number;
    if (!(depth > 0)) continue;
    const share = span > 0 ? (far - depth) / span : 1;
    levels[i] = 1 + Math.round(Math.min(1, Math.max(0, share)) * 65534);
  }
  return { levels, near, far };
}
