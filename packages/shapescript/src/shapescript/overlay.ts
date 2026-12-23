import * as THREE from "three";
import { layoutText, widthOf, type Glyph } from "./text";

/** Screen overlays: what an `overlay` block builds, and where each of its
 *  pieces is drawn at a time in a frame of a width. No DOM: a viewer
 *  rasterizes each sprite's shapes once and places them as `overlayFrame`
 *  says. Lengths are pixels of a frame 1080 high, y up from the bottom. */
export const OVERLAY_HEIGHT = 1080;
const MAX_UNITS = 128;
/** A `shape line`'s sprite is this long, and scaled to its length. */
const LINE_UNITS = 1080;

/** min x, min y, max x, max y. */
type Box = [number, number, number, number];
export type OverlayAspect = "portrait" | "square" | "landscape";
/** Margins as fractions of the frame: left, top, right, bottom. */
type Safe = "auto" | Box;
interface Placement {
  x?: number;
  y?: number;
  size?: number;
  safe?: Safe;
}

export interface OverlaySprite {
  shapes: THREE.Shape[];
  /** Of its shapes, in its own units. */
  box: Box;
  /** Where its origin stands in the overlay, and how it is turned there. */
  x: number;
  y: number;
  angle: number;
  /** 1 draws on along its own x, 2 grows up from its base. */
  grow: 0 | 1 | 2;
}

interface Counter {
  from: number;
  to: number;
  decimals: number;
  duration: number;
  separator: string;
  template: string;
  glyphs: Map<string, { sprite: number; advance: number; pad: number }>;
}

export type OverlayKind = "text" | "shape" | "chart" | "counter" | "image";

/** A point of the frame, in its pixels (y up). */
export interface OverlayPoint {
  x: number;
  y: number;
}

export interface Overlay {
  kind: OverlayKind;
  /** What a text says, or a counter's text around its `{}`: to name it by
   *  in a review. */
  text?: string;
  /** `image "name"`: the host's picture (a texture asset's name) a viewer
   *  draws on its one sprite, in place of the sprite's shapes. */
  image?: string;
  /** `anchor "part"`: it stands at that part of the model, as the camera
   *  sees it (`overlayAnchorPoint`), `offset` pixels right and up of it. */
  anchor?: string;
  offset: [number, number];
  /** Every sprite's shapes. */
  shapes: THREE.Shape[];
  color: THREE.Color;
  size: number;
  align: string;
  x: number;
  y: number;
  start: number;
  end: number;
  fadein: number;
  fadeout: number;
  sprites: OverlaySprite[];
  box: Box;
  /** Seconds between two units' entrances, and one's own. */
  stagger: number;
  unit: number;
  order: string;
  rise: number;
  slide: number;
  pop: number;
  safe?: Safe | undefined;
  aspects: Partial<Record<OverlayAspect, Placement>>;
  /** A `shape line`'s far end. */
  to?: [number, number];
  counter?: Counter;
}

/** One sprite in a frame: its centre, its scale along its own axes. */
export interface OverlayDraw {
  sprite: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  rotation: number;
  opacity: number;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const easeOut = (q: number) => 1 - (1 - q) ** 3;

function boxOf(shapes: readonly THREE.Shape[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const shape of shapes)
    for (const p of shape.getPoints(1)) {
      box[0] = Math.min(box[0], p.x);
      box[1] = Math.min(box[1], p.y);
      box[2] = Math.max(box[2], p.x);
      box[3] = Math.max(box[3], p.y);
    }
  return box;
}

type Segmenter = new (
  locale: string | undefined,
  options: { granularity: string },
) => {
  segment(text: string): Iterable<{ segment: string; isWordLike?: boolean }>;
};

/** A line's units: grapheme clusters (a kana with its dakuten, an emoji
 *  sequence), or words, where Japanese is cut by the dictionary and spaces
 *  and punctuation stay with the word before them. */
export function segmentText(text: string, by: string): string[] {
  if (by === "line") return text.split("\n");
  const Segmenter = (Intl as { Segmenter?: Segmenter }).Segmenter;
  if (!Segmenter)
    return by === "word" ? (text.match(/\S+\s*|\s+/g) ?? []) : [...text];
  if (by !== "word")
    return [
      ...new Segmenter(undefined, { granularity: "grapheme" }).segment(text),
    ].map((s) => s.segment);
  const words: string[] = [];
  let open = false;
  for (const s of new Segmenter("ja", { granularity: "word" }).segment(text)) {
    if (s.isWordLike && open) words.push("");
    if (!words.length) words.push("");
    words[words.length - 1] += s.segment;
    open ||= !!s.isWordLike;
  }
  return words;
}

export const overlayAspect = (width: number): OverlayAspect =>
  width < 0.9 * OVERLAY_HEIGHT
    ? "portrait"
    : width > 1.1 * OVERLAY_HEIGHT
      ? "landscape"
      : "square";

/** `safe auto`: title-safe 5% on a wide frame, and room for a phone app's
 *  own controls above and below a tall one. */
const AUTO_SAFE: Record<OverlayAspect, Box> = {
  landscape: [0.05, 0.05, 0.05, 0.05],
  square: [0.06, 0.06, 0.06, 0.06],
  portrait: [0.06, 0.12, 0.06, 0.2],
};

/** What an overlay is placed with in a frame of `width`: its own fields, with
 *  those named for the frame's aspect over them, and its margins. */
export function overlayPlacement(c: Overlay, width: number) {
  const aspect = overlayAspect(width);
  const p = {
    x: c.x,
    y: c.y,
    size: c.size,
    safe: c.safe,
    ...c.aspects[aspect],
  };
  const margins: Box =
    p.safe === "auto" ? AUTO_SAFE[aspect] : (p.safe ?? [0, 0, 0, 0]);
  return { ...p, aspect, margins };
}

/** The text of a `counter` at `elapsed` seconds from its start. */
export function counterText(k: Counter, elapsed: number): string {
  const q = k.duration ? clamp(elapsed / k.duration) : 1;
  const fixed = (k.from + (k.to - k.from) * easeOut(q)).toFixed(k.decimals);
  const [whole = "", fraction] = fixed.replace("-", "").split(".");
  return k.template.replace(
    "{}",
    (Number(fixed) < 0 ? "-" : "") +
      whole.replace(/\B(?=(\d{3})+$)/g, k.separator) +
      (fraction ? "." + fraction : ""),
  );
}

/** When its last unit is in, for one with no `end`. */
export const overlayEnd = (c: Overlay): number =>
  Number.isFinite(c.end)
    ? c.end
    : c.start +
      Math.max(
        c.unit + c.stagger * ((c.counter ? 1 : c.sprites.length) - 1),
        c.counter?.duration ?? 0,
      );

/** Where the part of `root` named `name` is in a frame `width` wide, seen
 *  from `camera` as it stands now: the centre of the part's box, in frame
 *  pixels. Null where there is no such part, or it is behind the camera.
 *  Reads the part's and the camera's transforms as they are (and brings
 *  their world matrices up to date), so asked each frame it follows both. */
export function overlayAnchorPoint(
  root: THREE.Object3D,
  name: string,
  camera: THREE.Camera,
  width: number,
): OverlayPoint | null {
  const part = root.getObjectByName(name);
  if (!part) return null;
  part.updateWorldMatrix(true, true);
  camera.updateWorldMatrix(true, false);
  const box = new THREE.Box3().setFromObject(part);
  const at = box.isEmpty()
    ? part.getWorldPosition(new THREE.Vector3())
    : box.getCenter(new THREE.Vector3());
  at.applyMatrix4(camera.matrixWorld.clone().invert());
  // (A camera looks down its own -z.)
  if (!(at.z < 0)) return null;
  at.applyMatrix4(camera.projectionMatrix);
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return null;
  return { x: ((at.x + 1) / 2) * width, y: ((at.y + 1) / 2) * OVERLAY_HEIGHT };
}

/** The sprites to draw at `t` seconds in a frame `width` wide. An overlay
 *  with an `anchor` is drawn at `anchor` (`overlayAnchorPoint`), and not at
 *  all without one; any other overlay does not read it. */
export function overlayFrame(
  c: Overlay,
  t: number,
  width: number,
  anchor?: OverlayPoint | null,
): OverlayDraw[] {
  if (!(t >= c.start && t < c.end) || !c.sprites.length) return [];
  if (c.anchor !== undefined && !anchor) return [];
  const H = OVERLAY_HEIGHT;
  const p = overlayPlacement(c, width);
  const [l, top, r, b] = p.margins;
  const at = (x: number, y: number): [number, number] => [
    (l + x * (1 - l - r)) * width,
    H - (top + y * (1 - top - b)) * H,
  ];
  const fade = c.fadeout ? clamp((c.end - t) / c.fadeout) : 1;
  const count = c.counter ? 1 : c.sprites.length;
  const progress = (i: number): number => {
    const turn =
      c.order === "reverse"
        ? count - 1 - i
        : c.order === "center"
          ? Math.floor(Math.abs(i - (count - 1) / 2))
          : i;
    const waited = t - c.start - turn * c.stagger;
    return c.unit ? clamp(waited / c.unit) : waited >= 0 ? 1 : 0;
  };
  if (c.to) {
    const [x0, y0] = at(p.x, p.y);
    const [x1, y1] = at(...c.to);
    const length = Math.hypot(x1 - x0, y1 - y0);
    const e = easeOut(progress(0));
    if (!(e * length > 0)) return [];
    return [
      {
        sprite: 0,
        x: x0 + ((x1 - x0) * e) / 2,
        y: y0 + ((y1 - y0) * e) / 2,
        sx: (length * e) / LINE_UNITS,
        sy: p.size,
        rotation: Math.atan2(y1 - y0, x1 - x0),
        opacity: fade,
      },
    ];
  }
  let placed = c.sprites.map((s, sprite) => ({ sprite, x: s.x, y: s.y }));
  let box = c.box;
  if (c.counter) {
    placed = [];
    let x = 0;
    for (const char of counterText(c.counter, t - c.start)) {
      const glyph = c.counter.glyphs.get(char);
      if (!glyph) continue;
      if (glyph.sprite >= 0)
        placed.push({ sprite: glyph.sprite, x: x + glyph.pad, y: 0 });
      x += glyph.advance;
    }
    box = [0, box[1], x, box[3]];
  }
  const spanX = box[2] - box[0];
  const spanY = box[3] - box[1];
  const safe = p.safe !== undefined;
  const scale = Math.min(
    p.size,
    ((safe ? 1 - l - r : 0.96) * width) / spanX,
    safe ? ((1 - top - b) * H) / spanY : Infinity,
  );
  let [gx, gy] =
    c.anchor !== undefined && anchor
      ? [anchor.x + c.offset[0], anchor.y + c.offset[1]]
      : at(p.x, p.y);
  gx +=
    ((c.align === "left" ? 1 : c.align === "right" ? -1 : 0) * spanX * scale) /
    2;
  if (safe) {
    // Kept whole inside the margins, wherever it was put.
    const hx = (spanX * scale) / 2;
    const hy = (spanY * scale) / 2;
    gx = Math.max(l * width + hx, Math.min((1 - r) * width - hx, gx));
    gy = Math.max(b * H + hy, Math.min((1 - top) * H - hy, gy));
  }
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  return placed.flatMap(({ sprite, x, y }, i) => {
    const s = c.sprites[sprite];
    const q = progress(c.counter ? 0 : i);
    if (!s || q <= 0) return [];
    const e = easeOut(q);
    const grown = s.grow === 1 ? q : e;
    const gw = s.grow === 1 ? grown : 1;
    const gh = s.grow === 2 ? grown : 1;
    // The centre of what is drawn of it, in its own units.
    const lx = s.box[0] + ((s.box[2] - s.box[0]) * gw) / 2;
    const ly = s.box[1] + ((s.box[3] - s.box[1]) * gh) / 2;
    const cos = Math.cos(s.angle);
    const sin = Math.sin(s.angle);
    const k = scale * (s.grow ? 1 : c.pop + (1 - c.pop) * e);
    const enter = s.grow ? 0 : 1 - e;
    return [
      {
        sprite,
        x: gx + (x + lx * cos - ly * sin - cx) * scale + c.slide * enter,
        y: gy + (y + lx * sin + ly * cos - cy) * scale - c.rise * enter,
        sx: k * gw,
        sy: k * gh,
        rotation: s.angle,
        opacity: s.grow ? fade : Math.min(q, fade),
      },
    ];
  });
}

/** A draw's box in the frame: min x, min y, max x, max y, turned as it is. */
function drawBox(c: Overlay, d: OverlayDraw): Box {
  const [x0, y0, x1, y1] = c.sprites[d.sprite]?.box ?? [0, 0, 0, 0];
  const w = ((x1 - x0) * Math.abs(d.sx)) / 2;
  const h = ((y1 - y0) * Math.abs(d.sy)) / 2;
  const cos = Math.abs(Math.cos(d.rotation));
  const sin = Math.abs(Math.sin(d.rotation));
  const hx = w * cos + h * sin;
  const hy = w * sin + h * cos;
  return [d.x - hx, d.y - hy, d.x + hx, d.y + hy];
}

/** The box around everything `overlayFrame` draws of an overlay at `t`, in
 *  frame pixels (y up), or null while it draws nothing. Mid-entrance it is
 *  the box of what is on screen then, not of the overlay at rest. */
export function overlayBounds(
  c: Overlay,
  t: number,
  width: number,
  anchor?: OverlayPoint | null,
): Box | null {
  const draws = overlayFrame(c, t, width, anchor);
  if (!draws.length) return null;
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const d of draws) {
    const one = drawBox(c, d);
    box[0] = Math.min(box[0], one[0]);
    box[1] = Math.min(box[1], one[1]);
    box[2] = Math.max(box[2], one[2]);
    box[3] = Math.max(box[3], one[3]);
  }
  return box;
}

/** What a frame's lettering does wrong, for a review: nothing is moved. */
export interface OverlayReview {
  /** Each overlay's box (`overlayBounds`), by its place in the script. */
  bounds: (Box | null)[];
  /** Text and counters partly or wholly outside the frame: how many pixels
   *  past its left, bottom, right and top edges (0 for an edge kept). */
  outOfFrame: { overlay: number; box: Box; past: Box }[];
  /** Pairs of text or counters whose boxes overlap, and the overlap. */
  collisions: { overlays: [number, number]; box: Box }[];
}

/** Reads one frame's overlays (`sceneInfoOf(model).overlays`) at `t` in a
 *  frame `width` wide: where each is, which text leaves the frame and which
 *  texts lie over each other. Boxes, not glyph outlines: two texts reported
 *  as colliding have overlapping boxes, which a reviewer then looks at.
 *  Shapes, charts and images are measured and not judged: a plate under a
 *  title, or one that bleeds off the frame, is meant. `anchors` gives the
 *  point of each anchored overlay, by its place (`overlayAnchorPoint`).
 *  Pure: the same answer for the same arguments, and nothing is drawn. */
export function reviewOverlays(
  overlays: readonly Overlay[],
  t: number,
  width: number,
  anchors: readonly (OverlayPoint | null | undefined)[] = [],
): OverlayReview {
  const bounds = overlays.map((c, i) => overlayBounds(c, t, width, anchors[i]));
  const lettered = (i: number): Box | null =>
    overlays[i]?.kind === "text" || overlays[i]?.kind === "counter"
      ? (bounds[i] ?? null)
      : null;
  // (Half a pixel of rounding is not an overlap, nor out of the frame.)
  const slack = 0.5;
  const review: OverlayReview = { bounds, outOfFrame: [], collisions: [] };
  overlays.forEach((_, i) => {
    const a = lettered(i);
    if (!a) return;
    const past: Box = [
      Math.max(0, -a[0]),
      Math.max(0, -a[1]),
      Math.max(0, a[2] - width),
      Math.max(0, a[3] - OVERLAY_HEIGHT),
    ];
    if (past.some((n) => n > slack))
      review.outOfFrame.push({ overlay: i, box: a, past });
    for (let j = i + 1; j < overlays.length; j++) {
      const b = lettered(j);
      if (!b) continue;
      const box: Box = [
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
        Math.min(a[2], b[2]),
        Math.min(a[3], b[3]),
      ];
      if (box[2] - box[0] > slack && box[3] - box[1] > slack)
        review.collisions.push({ overlays: [i, j], box });
    }
  });
  return review;
}

const polygon = (points: [number, number][]): THREE.Shape =>
  new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));

/** An ellipse in a `w` by `h` box, or with `radius` a rectangle whose corners
 *  are rounded by it. */
function roundShape(w: number, h: number, radius?: number): THREE.Shape {
  const rx = radius === undefined ? w / 2 : Math.min(radius, w / 2, h / 2);
  const ry = radius === undefined ? h / 2 : rx;
  const points: [number, number][] = [];
  // Its corners, anticlockwise from the top right, a quarter turn each.
  [
    [w - rx, h - ry],
    [rx, h - ry],
    [rx, ry],
    [w - rx, ry],
  ].forEach(([cx = 0, cy = 0], corner) => {
    for (let i = 0; i <= (rx ? 16 : 0); i++) {
      const a = ((corner + i / 16) * Math.PI) / 2;
      points.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
  });
  return polygon(points);
}

const bar = (x0: number, y0: number, x1: number, y1: number): THREE.Shape =>
  polygon([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);

const FIELDS =
  /^(text|font|weight|color|align|x|y|size|start|end|fadein|fadeout|by|stagger|order|rise|slide|pop|shape|width|height|radius|thickness|to|chart|values|max|gap|counter|from|decimals|duration|separator|safe|image|anchor|offset)$/;
const ASPECT_FIELD = /^(portrait|square|landscape)(x|y|size|safe)$/;

/** Builds an `overlay` from its fields' values (numbers, words and strings,
 *  lists of numbers) and the colour and face read for it. Throws what is
 *  wrong with them. */
export function makeOverlay(
  raw: Readonly<Record<string, unknown>>,
  color: THREE.Color,
  face?: Record<string, Glyph>,
  /** An `image`'s width over its height, where the host supplied it. */
  imageAspect = 16 / 9,
): { overlay: Overlay; missing: string[]; points: number } {
  const bad = (name: string) => Error("Invalid overlay " + name);
  const num = (name: string, fallback: number, lo = 0, hi = Infinity) => {
    const v = raw[name] ?? fallback;
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi)
      throw bad(name);
    return v;
  };
  const list = (name: string): number[] => {
    const v = raw[name];
    const all = Array.isArray(v) ? v : v === undefined ? [] : [v];
    if (all.some((n) => typeof n !== "number" || !Number.isFinite(n)))
      throw bad(name);
    return all as number[];
  };
  const word = (name: string, words: string[]) => {
    const v = raw[name] ?? words[0];
    if (typeof v !== "string" || !words.includes(v)) throw bad(name);
    return v;
  };
  const safeOf = (name: string): Safe | undefined => {
    if (raw[name] === undefined) return undefined;
    if (raw[name] === "auto") return "auto";
    const v = list(name);
    const [a = -1, b = a, c = a, d = b] = v;
    if (![1, 2, 4].includes(v.length) || v.some((n) => n < 0 || n > 0.45))
      throw bad(name);
    return v.length === 4 ? [a, b, c, d] : [a, b, a, b];
  };
  const aspects: Overlay["aspects"] = {};
  for (const name of Object.keys(raw)) {
    const m = ASPECT_FIELD.exec(name);
    if (!m && !FIELDS.test(name)) throw Error("Unknown overlay field " + name);
    if (!m) continue;
    const [, aspect, field] = m as unknown as [string, OverlayAspect, string];
    const at = (aspects[aspect] ??= {});
    if (field === "safe") at.safe = safeOf(name) ?? "auto";
    else if (field === "size") at.size = num(name, 1, 1e-3, 4096);
    else at[field as "x" | "y"] = num(name, 0, 0, 1);
  }
  const kinds = (
    ["text", "shape", "chart", "counter", "image"] as const
  ).filter((name) => raw[name] !== undefined);
  const kind =
    kinds[0] === "text" && kinds[1] === "counter" ? "counter" : kinds[0];
  if (!kind || kinds.length > (kind === "counter" ? 2 : 1))
    throw Error(
      "Give an overlay one of text, shape, chart or counter (or image)",
    );
  const named = (field: "image" | "anchor"): string | undefined => {
    const v = raw[field];
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !v || v.length > 256) throw bad(field);
    return v;
  };
  const anchor = named("anchor");
  const offset = list("offset");
  if ((offset.length !== 2 || anchor === undefined) && raw.offset !== undefined)
    throw Error("An overlay's offset is two numbers, with an anchor");
  if (offset.some((n) => Math.abs(n) > 4096)) throw bad("offset");
  const lettering = kind === "text" || kind === "counter";
  const c: Overlay = {
    kind,
    ...(anchor === undefined ? {} : { anchor }),
    offset: [offset[0] ?? 0, offset[1] ?? 0],
    shapes: [],
    color,
    size: num("size", lettering ? 64 : 1, lettering ? 1 : 1e-3, 4096),
    align: word("align", ["center", "left", "right"]),
    x: num("x", 0.5, 0, 1),
    y: num("y", 0.85, 0, 1),
    start: num("start", 0),
    end: raw.end === undefined ? Infinity : num("end", 0, 0, 300),
    fadein: num("fadein", 0),
    fadeout: num("fadeout", 0),
    sprites: [],
    box: [0, 0, 0, 0],
    stagger: num("stagger", 0, 0, 10),
    unit: 0,
    order: word("order", ["forward", "reverse", "center"]),
    rise: num("rise", 0, -4096, 4096),
    slide: num("slide", 0, -4096, 4096),
    pop: num("pop", 1, 0, 8),
    safe: safeOf("safe"),
    aspects,
  };
  c.unit = c.fadein;
  const missing: string[] = [];
  let points = 0;
  const sprite = (
    shapes: THREE.Shape[],
    x = 0,
    y = 0,
    grow: OverlaySprite["grow"] = 0,
    angle = 0,
  ): number => {
    if (!shapes.length) return -1;
    return (
      c.sprites.push({ shapes, box: boxOf(shapes), x, y, angle, grow }) - 1
    );
  };
  const letters = (text: string, x = 0): number => {
    const layout = layoutText(text, {
      face,
      lineSpacing: 0.18,
      curveSegments: 8,
    });
    points += layout.rings.reduce((n, ring) => n + ring.length, 0);
    missing.push(...layout.missing);
    return sprite(layout.shapes, x);
  };
  const text = raw.text === undefined ? "{}" : String(raw.text);
  if (lettering && (!text.trim() || text.length > 256)) throw bad("text");
  if (lettering) c.text = text;
  if (kind === "text") {
    const by = word("by", ["all", "grapheme", "word", "line"]);
    if (by === "all") letters(text);
    else
      text.split("\n").forEach((line, row) => {
        let before = "";
        for (const unit of by === "line" ? [line] : segmentText(line, by)) {
          // (Laid out on its own row, so every unit shares one baseline grid.)
          letters("\n".repeat(row) + unit, widthOf(before, face));
          before += unit;
        }
      });
  } else if (kind === "counter") {
    const k: Counter = {
      from: num("from", 0, -1e12, 1e12),
      to: num("counter", 0, -1e12, 1e12),
      decimals: Math.round(num("decimals", 0, 0, 6)),
      duration: num("duration", 1, 0, 300),
      separator: String(raw.separator ?? ""),
      template: text,
      glyphs: new Map(),
    };
    if (!text.includes("{}") || text.includes("\n") || k.separator.length > 1)
      throw Error("A counter's text is one line with {} for its number");
    const digits = [..."0123456789"];
    const cell = Math.max(...digits.map((d) => widthOf(d, face)));
    for (const char of new Set(
      [...text, ...digits, ".-", k.separator].join(""),
    )) {
      const tabular = digits.includes(char);
      const pad = tabular ? (cell - widthOf(char, face)) / 2 : 0;
      k.glyphs.set(char, {
        sprite: letters(char),
        advance: tabular ? cell : widthOf(char, face),
        pad,
      });
    }
    c.counter = k;
  } else if (kind === "image") {
    c.image = named("image") as string;
    const w = num("width", 480, 1, 8192);
    sprite([bar(0, 0, w, num("height", w / imageAspect, 1, 8192))]);
  } else if (kind === "shape") {
    const shape = word("shape", ["rect", "ellipse", "line"]);
    const w = num("width", 200, 1, 8192);
    const h = num("height", shape === "ellipse" ? w : 100, 1, 8192);
    if (shape === "line") {
      const to = list("to");
      const half = num("thickness", 6, 0.5, 1080) / 2;
      if (to.length !== 2 || to.some((n) => n < 0 || n > 1)) throw bad("to");
      if (anchor !== undefined) throw Error("A line overlay takes no anchor");
      c.to = [to[0] ?? 0, to[1] ?? 0];
      sprite([bar(0, -half, LINE_UNITS, half)]);
    } else
      sprite([
        shape === "ellipse"
          ? roundShape(w, h)
          : roundShape(w, h, num("radius", 0, 0, 4096)),
      ]);
  } else {
    const chart = word("chart", ["bars", "line"]);
    const values = list("values");
    const w = num("width", 600, 1, 8192);
    const h = num("height", 300, 1, 8192);
    const lo = Math.min(0, ...values);
    const span = num("max", Math.max(...values, lo + 1e-9), lo + 1e-9) - lo;
    const top = (v: number) => clamp((v - lo) / span) * h;
    if (
      values.length < (chart === "line" ? 2 : 1) ||
      values.length > 64 ||
      (chart === "bars" && lo < 0)
    )
      throw bad("values");
    if (chart === "bars") {
      const slot = w / values.length;
      const inset = (slot * num("gap", 0.25, 0, 0.9)) / 2;
      values.forEach((v, i) =>
        sprite(
          [
            bar(
              i * slot + inset,
              0,
              (i + 1) * slot - inset,
              Math.max(top(v), 1),
            ),
          ],
          0,
          0,
          2,
        ),
      );
    } else {
      const half = num("thickness", 6, 0.5, 100) / 2;
      const step = w / (values.length - 1);
      values.slice(1).forEach((v, i) => {
        const y0 = top(values[i] ?? 0);
        const rise = top(v) - y0;
        // (Square ends past each point close the corners.)
        sprite(
          [bar(-half, -half, Math.hypot(step, rise) + half, half)],
          i * step,
          y0,
          1,
          Math.atan2(rise, step),
        );
      });
      // Drawn through once in `fadeIn` seconds (1 without).
      c.unit = (c.fadein || 1) / c.sprites.length;
      c.stagger = c.unit;
    }
    c.box = [0, 0, w, h];
  }
  c.shapes = c.sprites.flatMap((s) => s.shapes);
  if (kind !== "chart") {
    // (Each sprite's box where it stands: none of these is turned.)
    c.box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of c.sprites) {
      c.box[0] = Math.min(c.box[0], s.x + s.box[0]);
      c.box[1] = Math.min(c.box[1], s.box[1]);
      c.box[2] = Math.max(c.box[2], s.x + s.box[2]);
      c.box[3] = Math.max(c.box[3], s.box[3]);
    }
  }
  if (c.sprites.length > MAX_UNITS)
    throw Error(`Use up to ${MAX_UNITS} animated units in an overlay`);
  if (
    c.end <= c.start ||
    overlayEnd(c) > 300 ||
    (c.fadeout && !Number.isFinite(c.end))
  )
    throw Error("Invalid overlay text, alignment or timing");
  return { overlay: c, missing, points };
}
