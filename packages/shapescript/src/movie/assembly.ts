// Two helpers for `.shape` authors (ASSEMBLY.md):
//
// - `explodedView`: named parts fly apart from a point and come back, one
//   after another. Each part's body is wrapped in an `animate` block whose
//   `key` lines move it; the body is not changed.
// - `matchCut`: where a camera stands so that a second subject fills the
//   picture exactly as a first one does, for a cut from one to the other.
//
// What they make is plain ShapeScript. Like the rest of this directory it
// imports nothing from outside it and touches no DOM, so it loads in a page:
// a body is checked here as far as its braces, strings and comments, which
// is what keeps it inside its block, and the parser is the caller's.
//
// Lengths are in the script's units, times in seconds, angles in half-turns.

export type AssemblyPoint = readonly [number, number, number];
type Triple = [number, number, number];

/** The most parts of one exploded view. */
export const MAX_ASSEMBLY_PARTS = 256;
/** The most `key` lines an `animate` takes (`MAX_POSE_KEYS` of pose.ts). */
export const MAX_ASSEMBLY_KEYS = 1024;
/** The largest coordinate or time taken. */
export const MAX_ASSEMBLY_EXTENT = 1e6;

/** How a part moves: the two the language has (`ease linear`, `ease smooth`),
 *  or a curve written out as keys: `in` starts slowly, `out` ends slowly,
 *  `back` overshoots and settles. A function is given 0 to 1 and answers how
 *  far along the part is; 0 and 1 are always the ends. */
export type AssemblyEase =
  "linear" | "smooth" | "in" | "out" | "back" | ((u: number) => number);

const CURVES: Record<string, (u: number) => number> = {
  in: (u) => u ** 3,
  out: (u) => 1 - (1 - u) ** 3,
  back: (u) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
};

export interface AssemblyPart {
  /** The `name` of its block: unique, and what a camera's `target` names. */
  name: string;
  /** Its ShapeScript, in the assembled model's coordinates. */
  body: string;
  /** Where its middle is, assembled. Without it, the middle of `bounds`. */
  center?: AssemblyPoint;
  bounds?: { min: AssemblyPoint; max: AssemblyPoint };
  /** How far it moves, in place of what `origin` and `spread` work out. */
  offset?: AssemblyPoint;
}

export interface ExplodedViewOptions {
  parts: readonly AssemblyPart[];
  /** Lines written before the parts: what their bodies need (`define`s). */
  prelude?: string;
  /** The point the parts move away from. Default: the mean of their middles. */
  origin?: AssemblyPoint;
  /** How far a part moves, as a multiple of its distance from `origin`.
   *  Default 1: twice as far away. */
  spread?: number;
  /** Move along this line only (`[0, 1, 0]` stacks the parts vertically). */
  axis?: AssemblyPoint;
  /** Default "both": apart, held, then back in the reverse order.
   *  "reassemble" starts apart. */
  mode?: "explode" | "reassemble" | "both";
  /** Who leaves first: as listed (default), or by distance from `origin`. */
  order?: "listed" | "near" | "far";
  /** When the first part moves. Default 0. */
  start?: number;
  /** How long each part's move takes. Default 1.5. */
  duration?: number;
  /** The time between one part's start and the next's. Default 0.15. */
  stagger?: number;
  /** The time held apart, in "both". Default 1. */
  hold?: number;
  /** Default "smooth". */
  ease?: AssemblyEase;
  /** The keys a move of a written-out curve takes, after its first.
   *  Default 12. */
  steps?: number;
}

export interface ExplodedPart {
  name: string;
  offset: AssemblyPoint;
  /** When it leaves and when it is back: absent for a half the mode omits. */
  explodeAt?: number;
  reassembleAt?: number;
}

export interface ExplodedView {
  script: string;
  parts: ExplodedPart[];
  origin: AssemblyPoint;
  /** When every part is apart (in "reassemble": 0), and the last key. */
  apartAt: number;
  end: number;
}

/** What is wrong with the options: every issue, one a line. */
export class AssemblyError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(issues.join("\n"));
    this.name = "AssemblyError";
    this.issues = issues;
  }
}

const round = (value: number): number => Number(value.toFixed(4)) || 0;
const text = (values: readonly number[]): string =>
  values.map((value) => String(round(value))).join(" ");
const isNumber = (value: unknown, least = -MAX_ASSEMBLY_EXTENT): boolean =>
  typeof value === "number" && value >= least && value <= MAX_ASSEMBLY_EXTENT;
const isPoint = (value: unknown): value is AssemblyPoint =>
  Array.isArray(value) && value.length === 3 && value.every((n) => isNumber(n));
const triple = (each: (axis: 0 | 1 | 2) => number): Triple => [
  each(0),
  each(1),
  each(2),
];
/** An entry the code around has already bounded. */
function item<T>(items: readonly T[], index: number): T {
  const found = items[index];
  if (found === undefined) throw new RangeError(`no entry ${index}`);
  return found;
}
const sub = (a: AssemblyPoint, b: AssemblyPoint): Triple => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const scale = (a: AssemblyPoint, by: number): Triple => [
  a[0] * by,
  a[1] * by,
  a[2] * by,
];
const dot = (a: AssemblyPoint, b: AssemblyPoint): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const indent = (source: string): string =>
  source
    .trim()
    .split("\n")
    .map((line) => (line.trim() ? `    ${line}` : ""))
    .join("\n");

/** A part's middle, or what is wrong with it. */
function middleOf(part: AssemblyPart, issues: string[]): Triple | undefined {
  const { name, center, bounds, offset } = part;
  if (center !== undefined) {
    if (isPoint(center)) return [...center];
    issues.push(`"${name}": center is three numbers`);
  } else if (bounds !== undefined) {
    const { min, max } = bounds;
    if (
      isPoint(min) &&
      isPoint(max) &&
      ([0, 1, 2] as const).every((i) => min[i] <= max[i])
    )
      return triple((i) => (min[i] + max[i]) / 2);
    issues.push(`"${name}": bounds are a min and a max, min at most max`);
  } else if (offset === undefined)
    issues.push(`"${name}": give a center, bounds or an offset`);
  return undefined;
}

/**
 * Named parts that fly apart and come back, as `.shape` source.
 *
 * Each part is one `animate` block at the root, in the order listed, with
 * `position` keys. Assumptions: a body is written in the assembled model's
 * coordinates, has no `name` line of its own at its top level, and is not
 * inside a `translate`, `rotate` or `scale` (put those in the body); the
 * parts only slide, they do not turn or grow.
 */
export function explodedView(options: ExplodedViewOptions): ExplodedView {
  const issues: string[] = [];
  const parts: readonly AssemblyPart[] = options.parts;
  const {
    prelude = "",
    spread = 1,
    axis,
    mode = "both",
    order = "listed",
    start = 0,
    duration = 1.5,
    stagger = 0.15,
    hold = 1,
    ease = "smooth",
    steps = 12,
  } = options;
  if (!Array.isArray(options.parts) || parts.length < 1)
    throw new AssemblyError(["parts: one or more"]);
  if (parts.length > MAX_ASSEMBLY_PARTS)
    throw new AssemblyError([
      `parts: ${parts.length}, at most ${MAX_ASSEMBLY_PARTS}`,
    ]);

  const check = (ok: boolean, issue: string) => ok || issues.push(issue);
  check(isNumber(spread), "spread is a number");
  check(isNumber(start, 0), "start is 0 or more");
  check(isNumber(duration, 0.01), "duration is 0.01 or more");
  check(isNumber(stagger, 0), "stagger is 0 or more");
  check(isNumber(hold, 0), "hold is 0 or more");
  check(
    ["explode", "reassemble", "both"].includes(mode),
    'mode is "explode", "reassemble" or "both"',
  );
  check(
    ["listed", "near", "far"].includes(order),
    'order is "listed", "near" or "far"',
  );
  const curve =
    typeof ease === "function" ? ease : (CURVES[ease] ?? ((u: number) => u));
  const native = ease === "linear" || ease === "smooth";
  check(
    native || typeof ease === "function" || Object.hasOwn(CURVES, ease),
    'ease is "linear", "smooth", "in", "out", "back" or a function',
  );
  const moves = mode === "both" ? 2 : 1;
  check(
    Number.isInteger(steps) &&
      steps >= 2 &&
      steps * moves + moves <= MAX_ASSEMBLY_KEYS,
    `steps is a whole number from 2 to ${MAX_ASSEMBLY_KEYS / moves - 1}`,
  );
  check(
    native || !isNumber(duration, 0.01) || duration / steps >= 0.001,
    "duration / steps is 0.001 or more",
  );
  check(axis === undefined || isPoint(axis), "axis is three numbers");
  const length = isPoint(axis) ? Math.hypot(...axis) : 1;
  check(length > 1e-9, "axis has no length");
  check(
    options.origin === undefined || isPoint(options.origin),
    "origin is three numbers",
  );

  const outside = typeof prelude === "string" && sourceIssue(prelude, false);
  check(typeof prelude === "string", "prelude is ShapeScript");
  if (outside) issues.push(`prelude ${outside}`);
  const names = new Set<string>();
  const middles = parts.map((part) => {
    const name: unknown = part?.name;
    if (typeof name !== "string" || !/^[^"\\\n\r]+$/.test(name)) {
      issues.push(`a part's name is text without quotes or line breaks`);
      return undefined;
    }
    check(!names.has(name), `"${name}": named twice`);
    names.add(name);
    if (typeof part.body !== "string" || part.body.trim() === "")
      issues.push(`"${name}": body is ShapeScript`);
    else {
      const issue = sourceIssue(part.body, true);
      if (issue) issues.push(`"${name}": body ${issue}`);
    }
    check(
      part.offset === undefined || isPoint(part.offset),
      `"${name}": offset is three numbers`,
    );
    return middleOf(part, issues);
  });
  const known = middles.filter((middle) => middle !== undefined);
  const origin: Triple = isPoint(options.origin)
    ? [...options.origin]
    : known.length > 0
      ? triple((i) => known.reduce((sum, m) => sum + m[i], 0) / known.length)
      : [0, 0, 0];
  if (issues.length > 0) throw new AssemblyError(issues);

  const unit = axis && scale(axis, 1 / length);
  const offsets = parts.map((part, index): Triple => {
    if (part.offset) return [...part.offset];
    const away = sub(item(middles, index) ?? origin, origin);
    return scale(unit ? scale(unit, dot(away, unit)) : away, spread);
  });
  check(
    offsets.some((offset) => Math.hypot(...offset) > 1e-4),
    "nothing moves: every part is at the origin (give an origin, an axis the parts differ along, or offsets)",
  );
  check(
    offsets.every(isPoint),
    `a part moves further than ${MAX_ASSEMBLY_EXTENT}`,
  );

  // Who leaves when: `rank[i]` is part i's place in the order.
  const far = offsets.map((offset) => Math.hypot(...offset));
  const sorted = parts
    .map((_, index) => index)
    .sort((a, b) =>
      order === "listed"
        ? a - b
        : (item(far, a) - item(far, b)) * (order === "near" ? 1 : -1) || a - b,
    );
  const rank = parts.map((_, index) => sorted.indexOf(index));
  const last = (parts.length - 1) * stagger;
  const apartAt = mode === "reassemble" ? 0 : start + last + duration;
  const backFrom = mode === "reassemble" ? start : apartAt + hold;
  const end = mode === "explode" ? apartAt : backFrom + last + duration;
  check(end <= MAX_ASSEMBLY_EXTENT, `the last key is past ${end} seconds`);
  if (issues.length > 0) throw new AssemblyError(issues);

  /** The keys of one move: how far apart (0 to 1) at each time. */
  const move = (from: number, to: number, at: number): [number, number][] =>
    (native
      ? [0, 1]
      : Array.from({ length: steps + 1 }, (_, k) => k / steps)
    ).map((u) => {
      const eased = native || u === 0 || u === 1 ? u : curve(u);
      return [at + u * duration, from + (to - from) * eased];
    });

  const described: ExplodedPart[] = [];
  const blocks = parts.map((part, index) => {
    const [place, offset] = [item(rank, index), item(offsets, index)];
    const explodeAt =
      mode === "reassemble" ? undefined : start + place * stagger;
    const reassembleAt =
      mode === "explode"
        ? undefined
        : backFrom + (parts.length - 1 - place) * stagger;
    const keys = [
      ...(explodeAt === undefined ? [] : move(0, 1, explodeAt)),
      ...(reassembleAt === undefined ? [] : move(1, 0, reassembleAt)),
    ];
    const lines: string[] = [];
    let before = -1;
    for (const [time, apart] of keys) {
      if (!Number.isFinite(apart))
        issues.push(`ease answers ${apart}, which is no number`);
      if (round(time) <= before) continue; // No hold: the two moves meet.
      before = round(time);
      lines.push(`key ${before} position ${text(scale(offset, apart))}`);
    }
    described.push({
      name: part.name,
      offset: triple((i) => round(offset[i])),
      ...(explodeAt === undefined ? {} : { explodeAt: round(explodeAt) }),
      ...(reassembleAt === undefined
        ? {}
        : { reassembleAt: round(reassembleAt) }),
    });
    return [
      "animate {",
      `    name "${part.name}"`,
      `    ease ${ease === "smooth" ? "smooth" : "linear"}`,
      ...lines.map((line) => `    ${line}`),
      indent(part.body),
      "}",
    ].join("\n");
  });
  if (issues.length > 0) throw new AssemblyError([...new Set(issues)]);

  const head = prelude.trim() ? [prelude.trim()] : [];
  const script = [...head, ...blocks].join("\n");
  return {
    script,
    parts: described,
    origin: triple((i) => round(origin[i])),
    apartAt: round(apartAt),
    end: round(end),
  };
}

/** What is wrong with a piece of source as the inside of a block, read as
 *  the tokenizer reads it (strings with backslash escapes, `//` comments and
 *  nested block comments): its braces pair, so it stays inside the block it
 *  is written in, and with `named` it has no `name` line at its top level,
 *  which would rename that block. */
function sourceIssue(source: string, named: boolean): string | undefined {
  let [depth, comment, quoted, fresh] = [0, 0, false, true];
  for (let i = 0; i < source.length; i++) {
    const [char, pair] = [source[i], source.slice(i, i + 2)];
    if (quoted) {
      if (char === "\\") i++;
      else if (char === '"') quoted = false;
    } else if (comment > 0) {
      if (pair === "/*") comment++;
      else if (pair === "*/") comment--;
      if (pair === "/*" || pair === "*/") i++;
    } else if (pair === "//") {
      const end = source.indexOf("\n", i);
      i = end < 0 ? source.length : end - 1;
    } else if (pair === "/*") {
      comment = 1;
      i++;
    } else {
      if (char === '"') quoted = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth < 0)
        return "closes a block it did not open";
      else if (
        named &&
        fresh &&
        depth === 0 &&
        /^name[ \t]+\S/.test(source.slice(i, i + 64))
      )
        return "has a `name` line of its own";
      if (char === "\n") fresh = true;
      else if (char !== " " && char !== "\t" && char !== "\r") fresh = false;
    }
  }
  if (quoted) return "has a string that never closes";
  if (comment > 0) return "has a comment that never closes";
  return depth > 0 ? "leaves a block open" : undefined;
}

// ---------------------------------------------------------------------------
// A match cut.

/** What the picture is matched on: a ball round the subject. */
export interface MatchCutSubject {
  center: AssemblyPoint;
  /** Above 0: what its size in the picture is measured by. */
  radius: number;
  /** How it is turned about the vertical, as its `orientation 0 yaw 0` line
   *  has it. Default 0. */
  yaw?: number;
}

export interface MatchCutCamera {
  position: AssemblyPoint;
  target: AssemblyPoint;
  /** The vertical angle of view. Left out, nothing names one (60°). */
  fov?: number;
}

export interface MatchCutOptions {
  from: MatchCutSubject;
  to: MatchCutSubject;
  /** The camera of the first shot. */
  camera: MatchCutCamera;
  /** When the one-scene `script` cuts. Default 2. */
  at?: number;
}

export interface MatchCut {
  /** The camera of each shot, rounded as written. */
  from: MatchCutCamera;
  to: MatchCutCamera;
  /** The angle the subject's ball fills, in both shots. */
  angularSize: number;
  /** Where the subject's middle is in both pictures, from the picture's
   *  middle, in half picture heights: right and up. */
  center: [number, number];
  /** One scene with both subjects: a `camera` block that cuts at `at`. */
  script: string;
  /** Two scenes: a still `camera` block for each. */
  scripts: [string, string];
}

/**
 * The camera that shows `to` as `camera` shows `from`: its middle at the same
 * place in the picture, its ball the same angle across, and seen from the
 * same side.
 *
 * It is the first camera carried by the move that takes one subject to the
 * other (a slide, a turn about the vertical and a scale by the radii), so
 * the match is exact for a subject that is the other one moved that way, and
 * for any other it matches the ball. Assumptions: the viewers hold the
 * horizon level, so the subjects differ by a `yaw` only, not a roll or a
 * pitch; the angle of view is the same in both shots.
 */
export function matchCut(options: MatchCutOptions): MatchCut {
  const { from, to, camera, at = 2 } = options;
  const issues: string[] = [];
  const check = (ok: boolean, issue: string) => ok || issues.push(issue);
  for (const [name, subject] of [
    ["from", from],
    ["to", to],
  ] as const) {
    check(isPoint(subject?.center), `${name}.center is three numbers`);
    check(isNumber(subject?.radius, 1e-6), `${name}.radius is above 0`);
    check(
      subject?.yaw === undefined || isNumber(subject.yaw),
      `${name}.yaw is a number`,
    );
  }
  check(isPoint(camera?.position), "camera.position is three numbers");
  check(isPoint(camera?.target), "camera.target is three numbers");
  const fov = camera?.fov;
  check(
    fov === undefined || (isNumber(fov, 1e-4) && fov < 1),
    "camera.fov is above 0 and under 1",
  );
  check(isNumber(at, 0.001), "at is above 0");
  if (issues.length > 0) throw new AssemblyError(issues);

  const look = sub(camera.target, camera.position);
  const reach = Math.hypot(...look);
  const level = Math.hypot(look[0], look[2]);
  check(
    level > 1e-6 * Math.max(reach, 1),
    "camera looks straight up or down, or nowhere",
  );
  const seen = sub(from.center, camera.position);
  const distance = Math.hypot(...seen);
  check(distance > from.radius, "camera is inside the first subject's ball");
  const depth = dot(seen, look) / (reach || 1);
  check(depth > 0, "the first subject is behind the camera");
  if (issues.length > 0) throw new AssemblyError(issues);

  // The move from one subject to the other, applied to the camera.
  const by = to.radius / from.radius;
  const turn = -((to.yaw ?? 0) - (from.yaw ?? 0)) * Math.PI;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const carry = (point: AssemblyPoint): Triple => {
    const [x, y, z] = sub(point, from.center);
    return [
      to.center[0] + by * (x * cos + z * sin),
      to.center[1] + by * y,
      to.center[2] + by * (z * cos - x * sin),
    ];
  };
  const view = (position: Triple, target: Triple): MatchCutCamera => ({
    position: triple((i) => round(position[i])),
    target: triple((i) => round(target[i])),
    ...(fov === undefined ? {} : { fov: round(fov) }),
  });
  const cameras: [MatchCutCamera, MatchCutCamera] = [
    view([...camera.position], [...camera.target]),
    view(carry(camera.position), carry(camera.target)),
  ];
  check(
    cameras.every((each) => isPoint(each.position) && isPoint(each.target)),
    `the second camera is further than ${MAX_ASSEMBLY_EXTENT}`,
  );
  if (issues.length > 0) throw new AssemblyError(issues);

  // The picture's right and up, for a camera with a level horizon.
  const right: Triple = [-look[2] / level, 0, look[0] / level];
  const forward = scale(look, 1 / reach);
  const up: Triple = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  const half = depth * Math.tan(((fov ?? 1 / 3) * Math.PI) / 2);
  /** A camera's lines: of a still block, or after `key t` on one line. */
  const lines = (each: MatchCutCamera): string[] => [
    `position ${text(each.position)}`,
    `target ${text(each.target)}`,
    ...(each.fov === undefined ? [] : [`fov ${each.fov}`]),
  ];
  const still = (each: MatchCutCamera): string =>
    ["camera {", ...lines(each).map((line) => `    ${line}`), "}"].join("\n");
  return {
    from: cameras[0],
    to: cameras[1],
    angularSize: (2 * Math.asin(from.radius / distance)) / Math.PI,
    center: [dot(seen, right) / half, dot(seen, up) / half],
    script: [
      "camera {",
      `    key 0 ${lines(cameras[0]).join(" ")}`,
      `    key ${round(at)} cut ${lines(cameras[1]).join(" ")}`,
      "}",
    ].join("\n"),
    scripts: [still(cameras[0]), still(cameras[1])],
  };
}
