// Named camera moves for `.shape` authors: an orbit, a dolly in or out, a
// crane, a truck, a dolly zoom and a smooth path through points, each written
// out as the `key` lines of a `camera` block (`../shapescript/stage.ts` plays
// them). A library to list, search and get them by name, a check of their
// options that says everything that is wrong at once, and a sequence that
// cuts from one move to the next.
//
// Nothing here is read by the parser or the viewers: what it makes is plain
// ShapeScript, and a script that carries it needs nothing of this module.
// It imports nothing, so it runs wherever the core entry does.
//
// Lengths are in the script's units and times in seconds (or the jingle's
// beats or bars). Angles are in half-turns, as every angle of the language
// is: 0.5 is 90°, 2 is once round. An `angle` is where the camera stands
// round the vertical, seen from above: 0 is in front (+Z), 0.5 to the right
// (+X), 1 behind. A `fov` is the vertical angle of view, above 0 and under 1.

export type CameraShotPoint = readonly [number, number, number];
/** A point, or the name of a part of the model to look at (`target "lead"`,
 *  `target "lead/head"`). */
export type CameraShotTarget = CameraShotPoint | string;
/** How the block goes from key to key: `ease` of a `camera`. */
export type CameraShotEase = "linear" | "smooth" | "curve";
/** What the times count: seconds, or the jingle's beats or bars from its
 *  first beat (`key beat 4 …`, `key bar 2 …`). */
export type CameraShotUnit = "seconds" | "beat" | "bar";

export const CAMERA_SHOT_NAMES = [
  "orbit",
  "dolly-in",
  "dolly-out",
  "crane",
  "truck",
  "dolly-zoom",
  "path",
] as const;
export type CameraShotName = (typeof CAMERA_SHOT_NAMES)[number];

/** The most `key` lines a `camera` takes (`MAX_STAGE_KEYS` of stage.ts, which
 *  this module does not import; a test holds the two together). */
export const MAX_CAMERA_SHOT_KEYS = 1024;
/** The angle of a camera that names no `fov`, in half-turns: 60°. What a
 *  shot of a sequence is given where another shot of it names one. */
export const DEFAULT_CAMERA_SHOT_FOV = 1 / 3;

/** What every shot takes. */
export interface CameraShotCommonOptions {
  /** What the camera looks at: a point, or a named part of the model, which
   *  is then followed as it moves. Default: the `origin`. */
  target?: CameraShotTarget;
  /** The point the move is built around. Default: the `target` where it is
   *  a point, else 0 0 0. */
  origin?: CameraShotPoint;
  /** The time of the first key. Default 0. Not in a sequence, whose shots
   *  follow one another. */
  start?: number;
  /** How long the move takes. Default 4. */
  duration?: number;
  /** The angle of view, in half-turns. Left out, the keys name none and the
   *  viewer's 60° is used. */
  fov?: number;
  /** What `start` and `duration` count. Default "seconds". Not in a
   *  sequence, which has one of its own. */
  unit?: CameraShotUnit;
}

export interface OrbitShotOptions extends CameraShotCommonOptions {
  /** How far from the origin, level with it. Default 5. */
  radius?: number;
  /** How far above the origin. Default 1.5. */
  height?: number;
  /** Where it starts round the origin. Default 0: in front. */
  angle?: number;
  /** How far round it goes: 2 is once round, to the right first; negative
   *  goes the other way. Default 2. */
  sweep?: number;
  /** How many even steps it goes round in, with a key at each and one more
   *  half a step from each end, which keeps the ends on the circle. Default:
   *  a step every 22.5°. */
  steps?: number;
}

export interface DollyShotOptions extends CameraShotCommonOptions {
  /** How far from the origin it starts. Default 8 (in), 3 (out). */
  distance?: number;
  /** How far from the origin it ends. Default 3 (in), 8 (out). */
  toDistance?: number;
  /** The side it stands on. Default 0: in front. */
  angle?: number;
  /** How far above level it stands, seen from the origin: under 0.5, which
   *  is overhead. Default 0.05 (9°). */
  elevation?: number;
}

export interface CraneShotOptions extends CameraShotCommonOptions {
  /** How far from the origin, level with it. Default 6. */
  distance?: number;
  /** The side it stands on. Default 0: in front. */
  angle?: number;
  /** How far above the origin it starts. Default 0.5. */
  height?: number;
  /** How far above the origin it ends. Default 4. */
  toHeight?: number;
}

export interface TruckShotOptions extends CameraShotCommonOptions {
  /** How far from the origin the line it slides along is. Default 6. */
  distance?: number;
  /** The side it stands on. Default 0: in front. */
  angle?: number;
  /** How far above the origin. Default 1. */
  height?: number;
  /** How far it slides, to its own right; negative to its left. Half of it
   *  is before the origin and half after. Where the `target` is a point,
   *  what it looks at slides with it. Default 4. */
  travel?: number;
}

export interface DollyZoomShotOptions extends CameraShotCommonOptions {
  /** How far from the origin it starts. Default 8. */
  distance?: number;
  /** How far from the origin it ends. Default 3. */
  toDistance?: number;
  /** The side it stands on. Default 0: in front. */
  angle?: number;
  /** How far above level it stands. Default 0.05. */
  elevation?: number;
  /** How many keys after the first. Default 8. */
  steps?: number;
  /** The angle of view at the start. Default 0.15 (27°). The angle at each
   *  key after is the one that keeps what is at the origin the same size. */
  fov?: number;
}

export interface PathShotOptions extends CameraShotCommonOptions {
  /** The points the camera flies through, in order: two or more. */
  points: readonly CameraShotPoint[];
  /** What it looks at from each point, in place of `target`: as many as
   *  `points`. */
  targets?: readonly CameraShotTarget[];
  /** Comes back to its first point. Default false. */
  closed?: boolean;
}

export interface CameraShotOptionsMap {
  orbit: OrbitShotOptions;
  "dolly-in": DollyShotOptions;
  "dolly-out": DollyShotOptions;
  crane: CraneShotOptions;
  truck: TruckShotOptions;
  "dolly-zoom": DollyZoomShotOptions;
  path: PathShotOptions;
}

export type CameraShotParamKind =
  | "number"
  | "integer"
  | "boolean"
  | "point"
  | "target"
  | "points"
  | "targets"
  | "unit";

/** One option of a preset, for a list of them and for the check. */
export interface CameraShotParam {
  name: string;
  kind: CameraShotParamKind;
  description: string;
  /** Absent where the option has none: it is then left out, or `required`. */
  default?: number | boolean | string | CameraShotPoint;
  required?: true;
  /** For a number: at least, at most, and more than. */
  min?: number;
  max?: number;
  above?: number;
}

/** A preset as the library lists it. */
export interface CameraShotPreset {
  name: CameraShotName;
  title: string;
  description: string;
  /** Other names it is found by (`getCameraShot`, `searchCameraShots`). */
  aliases: readonly string[];
  tags: readonly string[];
  /** The `ease` its keys are written for. */
  ease: CameraShotEase;
  params: readonly CameraShotParam[];
}

/** One `key` line: where the camera is at a time. */
export interface CameraShotKey {
  time: number;
  /** Jumped to, not gone to: the first key of a later shot of a sequence. */
  cut?: true;
  position: CameraShotPoint;
  target: CameraShotTarget;
  /** In half-turns. Absent where the shot names none. */
  fov?: number;
}

export interface CameraShotScript {
  /** The presets used, in order: one, or a sequence's. */
  shots: CameraShotName[];
  ease: CameraShotEase;
  unit: CameraShotUnit;
  /** The keys as numbers, rounded as they are written. */
  keys: CameraShotKey[];
  /** The time of the first and the last key. */
  start: number;
  end: number;
  /** The lines of the block, not indented: its `ease`, then its keys. To put
   *  in a `camera` block that has other lines of its own. */
  lines: string[];
  /** A whole `camera { … }` block. */
  script: string;
}

/** What is wrong with a shot's options: every issue, one a line. */
export class CameraShotError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(issues.join("\n"));
    this.name = "CameraShotError";
    this.issues = issues;
  }
}

// ---------------------------------------------------------------------------
// The presets.

/** The largest length or time written: far past any model, and short of
 *  where a number is written with an exponent. */
const MAX_NUMBER = 1e6;
/** The most keys one shot is asked for (`steps`, `points`). */
const MAX_STEPS = 256;
/** The keys a move that eases in and out is written with in a sequence
 *  whose block is `ease curve`: its ease is then in where the keys stand. */
const BAKED_STEPS = 8;
/** The places numbers are written to. */
const DECIMALS = 4;

const COMMON: readonly CameraShotParam[] = [
  {
    name: "target",
    kind: "target",
    description:
      'What the camera looks at: a point `[x, y, z]`, or the name of a part of the model (`"lead"`, `"lead/head"`), followed as it moves. Default: the origin.',
  },
  {
    name: "origin",
    kind: "point",
    description:
      "The point the move is built around. Default: the target where it is a point, else 0 0 0.",
  },
  {
    name: "start",
    kind: "number",
    min: 0,
    default: 0,
    description: "The time of the first key.",
  },
  {
    name: "duration",
    kind: "number",
    above: 0,
    default: 4,
    description: "How long the move takes.",
  },
  {
    name: "fov",
    kind: "number",
    above: 0,
    max: 0.95,
    description:
      "The vertical angle of view in half-turns (0.2 is 36°). Left out, the keys name none and the viewer's 60° is used.",
  },
  {
    name: "unit",
    kind: "unit",
    default: "seconds",
    description:
      'What `start` and `duration` count: "seconds", or the jingle\'s "beat" or "bar".',
  },
];

const ANGLE: CameraShotParam = {
  name: "angle",
  kind: "number",
  default: 0,
  description:
    "The side the camera stands on, in half-turns round the vertical: 0 in front (+Z), 0.5 to the right (+X), 1 behind.",
};
const ELEVATION: CameraShotParam = {
  name: "elevation",
  kind: "number",
  min: -0.45,
  max: 0.45,
  default: 0.05,
  description:
    "How far above level the camera stands, seen from the origin, in half-turns (0.05 is 9°).",
};
const length = (
  name: string,
  value: number,
  description: string,
): CameraShotParam => ({
  name,
  kind: "number",
  above: 0,
  default: value,
  description,
});
const height = (
  name: string,
  value: number,
  description: string,
): CameraShotParam => ({ name, kind: "number", default: value, description });
const steps = (description: string, value?: number): CameraShotParam => ({
  name: "steps",
  kind: "integer",
  min: 1,
  max: MAX_STEPS,
  ...(value === undefined ? {} : { default: value }),
  description,
});
/** The common options, with one of them described or defaulted otherwise. */
const commonWith = (override: CameraShotParam): CameraShotParam[] =>
  COMMON.map((param) => (param.name === override.name ? override : param));

type Triple = [number, number, number];
/** Where the camera is at a part `u` (0 to 1) of its move. `look` is absent
 *  where it looks at the shot's `target`. */
interface Frame {
  u: number;
  position: Triple;
  look?: CameraShotTarget;
  fov?: number;
}
type Values = Readonly<Record<string, unknown>>;
interface Definition extends CameraShotPreset {
  /** What the options are wrong in beyond each one's own kind and range. */
  check?: (values: Values) => string[];
  /** The keys. `baked` asks a move that eases for keys that carry its ease
   *  themselves (a sequence under `ease curve`). */
  frames: (values: Values, origin: Triple, baked: boolean) => Frame[];
}

const num = (values: Values, name: string): number => values[name] as number;
const add = (a: CameraShotPoint, b: CameraShotPoint, scale = 1): Triple => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
];
const apart = (a: CameraShotPoint, b: CameraShotPoint): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The way from the origin to a camera on that side of it, that far above
 *  level: a unit vector. Both in half-turns. */
const side = (angle: number, elevation = 0): Triple => {
  const a = angle * Math.PI;
  const e = elevation * Math.PI;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
};
const smoothstep = (u: number): number => u * u * (3 - 2 * u);

/** A move that eases out of its start and into its end: two keys for a
 *  block of `ease smooth`, or as many as carry the ease themselves. */
const glide = (baked: boolean, at: (w: number) => Omit<Frame, "u">): Frame[] =>
  baked
    ? Array.from({ length: BAKED_STEPS + 1 }, (_, index) => {
        const u = index / BAKED_STEPS;
        return { u, ...at(smoothstep(u)) };
      })
    : [
        { u: 0, ...at(0) },
        { u: 1, ...at(1) },
      ];

const dolly = (
  name: "dolly-in" | "dolly-out",
  from: number,
  to: number,
): Definition => {
  const inward = name === "dolly-in";
  return {
    name,
    title: inward ? "Dolly in" : "Dolly out",
    description: inward
      ? "The camera moves straight toward what it looks at, easing out of its start and into its end: a push in on a subject."
      : "The camera moves straight back from what it looks at, easing out of its start and into its end: a pull back that shows where the subject is.",
    aliases: inward
      ? ["push-in", "push", "move-in"]
      : ["pull-back", "pull-out", "pull", "move-out"],
    tags: inward
      ? ["approach", "closer", "forward", "reveal", "emphasis", "smooth"]
      : ["retreat", "farther", "backward", "reveal", "ending", "smooth"],
    ease: "smooth",
    params: [
      length("distance", from, "How far from the origin the camera starts."),
      length("toDistance", to, "How far from the origin the camera ends."),
      ANGLE,
      ELEVATION,
      ...COMMON,
    ],
    check: (values) => {
      const [start, end] = [num(values, "distance"), num(values, "toDistance")];
      if (inward ? end < start : end > start) return [];
      return [
        inward
          ? `\`toDistance\` (${end}) is under \`distance\` (${start}) for a dolly in — "dolly-out" moves away`
          : `\`toDistance\` (${end}) is over \`distance\` (${start}) for a dolly out — "dolly-in" moves closer`,
      ];
    },
    frames: (values, origin, baked) => {
      const back = side(num(values, "angle"), num(values, "elevation"));
      const [start, end] = [num(values, "distance"), num(values, "toDistance")];
      return glide(baked, (w) => ({
        position: add(origin, back, start + (end - start) * w),
      }));
    },
  };
};

const DEFINITIONS: readonly Definition[] = [
  {
    name: "orbit",
    title: "Orbit",
    description:
      "The camera goes round what it looks at on a level circle, at an even pace: a turntable view of a model, or an arc round a subject.",
    aliases: ["arc", "turntable", "circle", "revolve", "360"],
    tags: ["around", "rotate", "spin", "showcase", "product", "curve"],
    ease: "curve",
    params: [
      length(
        "radius",
        5,
        "How far from the origin the camera is, level with it.",
      ),
      height("height", 1.5, "How far above the origin the camera is."),
      {
        ...ANGLE,
        description: `Where the camera starts. ${ANGLE.description}`,
      },
      {
        name: "sweep",
        kind: "number",
        min: -64,
        max: 64,
        default: 2,
        description:
          "How far round it goes, in half-turns: 2 is once round, to the right first; negative goes the other way.",
      },
      steps(
        "How many even steps it goes round in, with a key at each and one more half a step from each end, which keeps the ends on the circle. Default: a step every 22.5°.",
      ),
      ...COMMON,
    ],
    check: (values) =>
      num(values, "sweep") === 0
        ? ["`sweep` is 0 — an orbit goes somewhere (2 is once round)"]
        : [],
    frames: (values, origin) => {
      const sweep = num(values, "sweep");
      const count =
        (values.steps as number | undefined) ??
        Math.min(MAX_STEPS, Math.max(2, Math.ceil(Math.abs(sweep) / 0.125)));
      const radius = num(values, "radius");
      const lift: Triple = [0, num(values, "height"), 0];
      // A key at each even step, and one more half a step from each end:
      // the curve has only one side to take its way from there, and would
      // cut inside the circle over a whole step.
      const parts = new Set([0, 0.5 / count, 1 - 0.5 / count, 1]);
      for (let index = 1; index < count; index++) parts.add(index / count);
      return [...parts]
        .sort((a, b) => a - b)
        .map((u) => ({
          u,
          position: add(
            add(origin, lift),
            side(num(values, "angle") + sweep * u),
            radius,
          ),
        }));
    },
  },
  dolly("dolly-in", 8, 3),
  dolly("dolly-out", 3, 8),
  {
    name: "crane",
    title: "Crane",
    description:
      "The camera rises (or sinks) straight up while it keeps looking at its target, easing out of its start and into its end: an establishing shot that lifts over a scene.",
    aliases: ["jib", "boom", "pedestal", "rise", "lift"],
    tags: ["up", "down", "vertical", "establishing", "overhead", "smooth"],
    ease: "smooth",
    params: [
      length(
        "distance",
        6,
        "How far from the origin the camera is, level with it.",
      ),
      ANGLE,
      height("height", 0.5, "How far above the origin the camera starts."),
      height("toHeight", 4, "How far above the origin the camera ends."),
      ...COMMON,
    ],
    check: (values) =>
      num(values, "height") === num(values, "toHeight")
        ? ["`toHeight` is the `height` it starts at — a crane rises or sinks"]
        : [],
    frames: (values, origin, baked) => {
      const foot = add(
        origin,
        side(num(values, "angle")),
        num(values, "distance"),
      );
      const [low, high] = [num(values, "height"), num(values, "toHeight")];
      return glide(baked, (w) => ({
        position: add(foot, [0, 1, 0], low + (high - low) * w),
      }));
    },
  },
  {
    name: "truck",
    title: "Truck",
    description:
      "The camera slides sideways along a straight line, and what it looks at slides with it: a tracking shot past a row of things. With a named target it slides while it keeps looking at that part.",
    aliases: ["track", "tracking", "slide", "lateral", "crab"],
    tags: ["sideways", "left", "right", "parallax", "pan", "smooth"],
    ease: "smooth",
    params: [
      length(
        "distance",
        6,
        "How far from the origin the line the camera slides along is.",
      ),
      ANGLE,
      height("height", 1, "How far above the origin the camera is."),
      {
        name: "travel",
        kind: "number",
        default: 4,
        description:
          "How far it slides, to its own right; negative to its left. Half of it is before the origin and half after.",
      },
      ...COMMON,
    ],
    check: (values) =>
      num(values, "travel") === 0
        ? ["`travel` is 0 — a truck slides somewhere"]
        : [],
    frames: (values, origin, baked) => {
      const back = side(num(values, "angle"));
      // The camera's own right, level: +X for a camera in front.
      const right: Triple = [back[2], 0, -back[0]];
      const travel = num(values, "travel");
      const stand = add(
        add(origin, back, num(values, "distance")),
        [0, 1, 0],
        num(values, "height"),
      );
      const target = values.target as CameraShotTarget | undefined;
      const aim = typeof target === "string" ? undefined : (target ?? origin);
      return glide(baked, (w) => {
        const along = (w - 0.5) * travel;
        return {
          position: add(stand, right, along),
          ...(aim ? { look: add(aim, right, along) } : {}),
        };
      });
    },
  },
  {
    name: "dolly-zoom",
    title: "Dolly zoom",
    description:
      "The camera moves toward (or away from) what it looks at while its angle of view widens (or narrows) to keep the subject the same size, so the background swells or falls away behind it: the vertigo effect.",
    aliases: ["vertigo", "zolly", "trombone", "hitchcock", "push-pull"],
    tags: ["zoom", "fov", "perspective", "background", "unease", "linear"],
    ease: "linear",
    params: [
      length("distance", 8, "How far from the origin the camera starts."),
      length("toDistance", 3, "How far from the origin the camera ends."),
      ANGLE,
      ELEVATION,
      steps(
        "How many keys after the first: the angle of view is exact at each.",
        8,
      ),
      ...commonWith({
        name: "fov",
        kind: "number",
        above: 0,
        max: 0.95,
        default: 0.15,
        description:
          "The vertical angle of view at the start, in half-turns (0.15 is 27°). The angle at each key after is the one that keeps what is at the origin the same size.",
      }),
    ],
    check: (values) => {
      const [start, end] = [num(values, "distance"), num(values, "toDistance")];
      if (start === end)
        return [
          "`toDistance` is the `distance` it starts at — a dolly zoom moves",
        ];
      const widest =
        (2 *
          Math.atan(
            (Math.max(start, end) *
              Math.tan((num(values, "fov") * Math.PI) / 2)) /
              Math.min(start, end),
          )) /
        Math.PI;
      return widest > 0.95
        ? [
            `the angle of view would reach ${format(widest)} half-turns (${Math.round(widest * 180)}°) at the near end — keep it at 0.95 or under with a narrower \`fov\` or distances nearer each other`,
          ]
        : [];
    },
    frames: (values, origin) => {
      const back = side(num(values, "angle"), num(values, "elevation"));
      const [start, end] = [num(values, "distance"), num(values, "toDistance")];
      const count = num(values, "steps");
      // Half the height in sight at the origin, kept from key to key.
      const half = start * Math.tan((num(values, "fov") * Math.PI) / 2);
      return Array.from({ length: count + 1 }, (_, index) => {
        const u = index / count;
        const distance = start + (end - start) * u;
        return {
          u,
          position: add(origin, back, distance),
          fov: (2 * Math.atan(half / distance)) / Math.PI,
        };
      });
    },
  },
  {
    name: "path",
    title: "Smooth path",
    description:
      "The camera flies through the points given, in order, on a smooth curve with no corner at any of them and at an even pace: a fly-through or a move of your own design.",
    aliases: ["spline", "fly-through", "flythrough", "waypoints", "flight"],
    tags: ["curve", "custom", "points", "tour", "smooth", "fly"],
    ease: "curve",
    params: [
      {
        name: "points",
        kind: "points",
        required: true,
        description:
          "The points the camera flies through, in order: two or more `[x, y, z]`, no two in a row the same.",
      },
      {
        name: "targets",
        kind: "targets",
        description:
          "What it looks at from each point, in place of `target`: as many as `points`, each a point or a name.",
      },
      {
        name: "closed",
        kind: "boolean",
        default: false,
        description: "Comes back to its first point.",
      },
      ...COMMON,
    ],
    check: (values) => {
      const points = values.points as readonly CameraShotPoint[];
      const targets = values.targets as readonly CameraShotTarget[] | undefined;
      const issues: string[] = [];
      if (targets && targets.length !== points.length)
        issues.push(
          `\`targets\` has ${targets.length} and \`points\` ${points.length} — one target for each point`,
        );
      if (targets && values.target !== undefined)
        issues.push(
          "`target` and `targets` are both given — one target for the whole path, or one for each point",
        );
      const route = values.closed
        ? [...points, points[0] ?? [0, 0, 0]]
        : points;
      route.forEach((point, index) => {
        const before = route[index - 1];
        if (before && apart(before, point) < 10 ** -DECIMALS)
          issues.push(
            index === points.length
              ? "`closed` comes back to the first point, which the last point already is"
              : `\`points[${index}]\` is where \`points[${index - 1}]\` is — the camera has nowhere to go between them`,
          );
      });
      return issues;
    },
    frames: (values) => {
      const closed = values.closed === true;
      const loop = <T>(all: readonly T[]): T[] =>
        closed ? [...all, all[0] as T] : [...all];
      const points = loop(values.points as readonly CameraShotPoint[]);
      const targets = values.targets as readonly CameraShotTarget[] | undefined;
      const looks = targets && loop(targets);
      // Each key's time is how far along the path its point is.
      const along = [0];
      for (let index = 1; index < points.length; index++)
        along.push(
          (along[index - 1] ?? 0) +
            apart(points[index - 1] ?? [0, 0, 0], points[index] ?? [0, 0, 0]),
        );
      const total = along[along.length - 1] || 1;
      return points.map((point, index) => ({
        u: (along[index] ?? 0) / total,
        position: [point[0], point[1], point[2]],
        ...(looks?.[index] !== undefined ? { look: looks[index] } : {}),
      }));
    },
  },
];

// ---------------------------------------------------------------------------
// The library.

const publicOf = (definition: Definition): CameraShotPreset => ({
  name: definition.name,
  title: definition.title,
  description: definition.description,
  aliases: [...definition.aliases],
  tags: [...definition.tags],
  ease: definition.ease,
  params: definition.params.map((param) => ({ ...param })),
});

/** A name as the library keys it: "Dolly In", "dolly_in" and "dollyIn" are
 *  all "dolly-in". */
const keyOf = (name: string): string =>
  name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");

const definitionOf = (name: unknown): Definition | undefined => {
  if (typeof name !== "string") return undefined;
  const key = keyOf(name);
  return (
    DEFINITIONS.find((one) => one.name === key) ??
    DEFINITIONS.find((one) => one.aliases.includes(key))
  );
};

/** Every preset, in the order of CAMERA_SHOT_NAMES. */
export function listCameraShots(): CameraShotPreset[] {
  return DEFINITIONS.map(publicOf);
}

/** The preset of that name, or of that alias ("vertigo", "turntable",
 *  "Push In"); undefined where there is none. */
export function getCameraShot(name: string): CameraShotPreset | undefined {
  const found = definitionOf(name);
  return found && publicOf(found);
}

/** The presets that every word of `query` is found in (their name, aliases,
 *  tags, title or description), the best match first: one found by its name
 *  is before one found by a tag, and that before one found by its
 *  description. No words: every preset. */
export function searchCameraShots(query: string): CameraShotPreset[] {
  const words = keyOf(query).split("-").filter(Boolean);
  if (words.length === 0) return listCameraShots();
  const scored = DEFINITIONS.flatMap((definition, order) => {
    const names = [definition.name, ...definition.aliases];
    const prose = `${definition.title} ${definition.description}`.toLowerCase();
    let score = 0;
    for (const word of words) {
      const found = names.some((name) => name.split("-").includes(word))
        ? 8
        : names.some((name) => name.includes(word))
          ? 6
          : definition.tags.includes(word)
            ? 4
            : definition.tags.some((tag) => tag.includes(word))
              ? 3
              : prose.includes(word)
                ? 1
                : 0;
      if (found === 0) return [];
      score += found;
    }
    // (The whole query as a name or an alias is the best match there is.)
    if (names.includes(words.join("-"))) score += 100;
    return [{ definition, score, order }];
  });
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ definition }) => publicOf(definition));
}

// ---------------------------------------------------------------------------
// The check.

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isPoint = (value: unknown): value is CameraShotPoint =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((each) => isNumber(each) && Math.abs(each) <= MAX_NUMBER);
/** A name the parser reads back as written, in quotes on a key's line. */
const isName = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && !/["\\\r\n]/.test(value);
const isTarget = (value: unknown): value is CameraShotTarget =>
  isPoint(value) || isName(value);
const shown = (value: unknown): string => {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return String(value);
  try {
    const text = JSON.stringify(value) ?? String(value);
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  } catch {
    return String(value);
  }
};
const POINT = `three numbers \`[x, y, z]\`, each within ±${MAX_NUMBER}`;
const NAME =
  'the name of a part of the model (`"lead"`), with no quote, backslash or line break in it';

/** What `value` is wrong in as that option; undefined where it is right. */
function wrongIn(param: CameraShotParam, value: unknown): string | undefined {
  const is = `\`${param.name}\` is`;
  switch (param.kind) {
    case "number":
    case "integer": {
      if (!isNumber(value)) return `${is} a number, not ${shown(value)}`;
      if (param.kind === "integer" && !Number.isInteger(value))
        return `${is} a whole number, not ${value}`;
      if (param.above !== undefined && !(value > param.above))
        return `${is} above ${param.above}, not ${value}`;
      if (param.min !== undefined && value < param.min)
        return `${is} ${param.min} or more, not ${value}`;
      if (param.max !== undefined && value > param.max)
        return `${is} ${param.max} or less, not ${value}`;
      if (Math.abs(value) > MAX_NUMBER)
        return `${is} within ±${MAX_NUMBER}, not ${value}`;
      return undefined;
    }
    case "boolean":
      return typeof value === "boolean"
        ? undefined
        : `${is} true or false, not ${shown(value)}`;
    case "unit":
      return value === "seconds" || value === "beat" || value === "bar"
        ? undefined
        : `${is} "seconds", "beat" or "bar", not ${shown(value)}`;
    case "point":
      return isPoint(value) ? undefined : `${is} ${POINT}, not ${shown(value)}`;
    case "target":
      return isTarget(value)
        ? undefined
        : `${is} a point (${POINT}) or ${NAME}, not ${shown(value)}`;
    case "points":
    case "targets": {
      const each = param.kind === "points" ? isPoint : isTarget;
      const what =
        param.kind === "points" ? POINT : `a point (${POINT}) or ${NAME}`;
      if (!Array.isArray(value)) return `${is} a list, not ${shown(value)}`;
      if (param.kind === "points" && value.length < 2)
        return `\`points\` has ${value.length} — a path goes through two or more`;
      if (value.length > MAX_STEPS)
        return `\`${param.name}\` has ${value.length} — ${MAX_STEPS} at most`;
      const bad = value.findIndex((one) => !each(one));
      return bad < 0
        ? undefined
        : `\`${param.name}[${bad}]\` is ${what}, not ${shown(value[bad])}`;
    }
  }
}

interface Resolved {
  definition: Definition;
  values: Values;
  origin: Triple;
}

/** The options with their defaults, or what is wrong with them. */
function resolve(
  name: unknown,
  options: unknown,
  inSequence: boolean,
): { issues: string[]; resolved?: Resolved } {
  const definition = definitionOf(name);
  if (!definition) {
    const near =
      typeof name === "string"
        ? searchCameraShots(name).map((p) => p.name)
        : [];
    return {
      issues: [
        `${shown(name)} is not a camera shot — ${
          near.length > 0
            ? `did you mean ${near.map((one) => `"${one}"`).join(" or ")}? The shots are`
            : "the shots are"
        } ${CAMERA_SHOT_NAMES.join(", ")}`,
      ],
    };
  }
  if (
    options !== undefined &&
    (options === null || typeof options !== "object" || Array.isArray(options))
  )
    return {
      issues: [
        `the options of "${definition.name}" are an object, not ${shown(options)}`,
      ],
    };
  const given = (options ?? {}) as Record<string, unknown>;
  const issues: string[] = [];
  const values: Record<string, unknown> = {};
  for (const key of Object.keys(given)) {
    if (given[key] === undefined) continue;
    if (!definition.params.some((param) => param.name === key))
      issues.push(
        `\`${key}\` is not an option of "${definition.name}" — it takes ${definition.params.map((param) => param.name).join(", ")}`,
      );
    else if (inSequence && (key === "start" || key === "unit"))
      issues.push(
        `\`${key}\` is the sequence's to say, not a shot's — each shot starts where the one before it ends`,
      );
  }
  let sound = true;
  for (const param of definition.params) {
    const value = given[param.name];
    if (value === undefined) {
      if (param.required) {
        issues.push(`\`${param.name}\` is needed: ${param.description}`);
        sound = false;
      } else if (param.default !== undefined)
        values[param.name] = param.default;
      continue;
    }
    const wrong = wrongIn(param, value);
    if (wrong) {
      issues.push(wrong);
      sound = false;
    } else values[param.name] = value;
  }
  // (What is wrong between options is said of options that are each right.)
  if (sound) issues.push(...(definition.check?.(values) ?? []));
  if (issues.length > 0) return { issues };
  const target = values.target as CameraShotTarget | undefined;
  const origin = (values.origin ??
    (typeof target === "string" ? undefined : target) ?? [0, 0, 0]) as Triple;
  return { issues, resolved: { definition, values, origin } };
}

// ---------------------------------------------------------------------------
// The keys and their lines.

const round = (value: number): number => {
  const rounded = Number(value.toFixed(DECIMALS));
  return rounded === 0 ? 0 : rounded;
};
/** A number as a script has it: rounded, with no exponent and no `-0`. */
const format = (value: number): string => String(round(value));
const point = (value: CameraShotPoint): string => value.map(format).join(" ");

/** One `key` line of a `camera` block, as the parser reads it. */
export function cameraShotKeyLine(
  key: CameraShotKey,
  unit: CameraShotUnit = "seconds",
): string {
  return [
    "key",
    ...(unit === "seconds" ? [] : [unit]),
    format(key.time),
    ...(key.cut ? ["cut"] : []),
    `position ${point(key.position)}`,
    `target ${typeof key.target === "string" ? `"${key.target}"` : point(key.target)}`,
    ...(key.fov === undefined ? [] : [`fov ${format(key.fov)}`]),
  ].join(" ");
}

/** The keys of one shot from `start`, and what is wrong with them as keys. */
function keysOf(
  { definition, values, origin }: Resolved,
  start: number,
  baked: boolean,
  fallbackFov: number | undefined,
): { keys: CameraShotKey[]; issues: string[] } {
  const duration = num(values, "duration");
  const target = (values.target ?? origin) as CameraShotTarget;
  const fov = (values.fov as number | undefined) ?? fallbackFov;
  const issues: string[] = [];
  const keys = definition
    .frames(values, origin, baked)
    .map((frame): CameraShotKey => {
      const look = frame.look ?? target;
      const angle = frame.fov ?? fov;
      return {
        time: round(start + frame.u * duration),
        position: [
          round(frame.position[0]),
          round(frame.position[1]),
          round(frame.position[2]),
        ],
        target:
          typeof look === "string"
            ? look
            : [round(look[0]), round(look[1]), round(look[2])],
        ...(angle === undefined ? {} : { fov: round(angle) }),
      };
    });
  const said = `"${definition.name}"`;
  keys.forEach((key, index) => {
    const before = keys[index - 1];
    if (before && !(key.time > before.time) && issues.length === 0)
      issues.push(
        `${said}: its keys ${index - 1} and ${index} are both at ${key.time} — a longer \`duration\` or fewer keys gives each a time of its own`,
      );
    if (typeof key.target !== "string" && apart(key.position, key.target) === 0)
      issues.push(
        `${said}: at key ${index} the camera stands on what it looks at (${point(key.position)}) — move the \`target\` or the camera`,
      );
    if (key.time > MAX_NUMBER)
      issues.push(
        `${said}: its key ${index} is at ${key.time}, past ${MAX_NUMBER}`,
      );
  });
  return { keys, issues };
}

function scriptOf(
  shots: CameraShotName[],
  ease: CameraShotEase,
  unit: CameraShotUnit,
  keys: CameraShotKey[],
): CameraShotScript {
  const lines = [
    `ease ${ease}`,
    ...keys.map((key) => cameraShotKeyLine(key, unit)),
  ];
  return {
    shots,
    ease,
    unit,
    keys,
    start: keys[0]?.time ?? 0,
    end: keys[keys.length - 1]?.time ?? 0,
    lines,
    script: `camera {\n${lines.map((line) => `    ${line}\n`).join("")}}`,
  };
}

const tooMany = (count: number): string[] =>
  count > MAX_CAMERA_SHOT_KEYS
    ? [
        `${count} keys are more than the ${MAX_CAMERA_SHOT_KEYS} a \`camera\` takes — fewer \`steps\`, points or shots`,
      ]
    : [];

/** What is wrong with a shot's options, each in a sentence that says what
 *  the option takes; empty where `cameraShot` would make its keys. Never
 *  throws, whatever it is given. */
export function validateCameraShot<N extends CameraShotName>(
  name: N,
  options?: CameraShotOptionsMap[N],
): string[];
export function validateCameraShot(name: string, options?: unknown): string[];
export function validateCameraShot(name: string, options?: unknown): string[] {
  const { issues, resolved } = resolve(name, options, false);
  if (!resolved) return issues;
  const made = keysOf(
    resolved,
    num(resolved.values, "start"),
    false,
    undefined,
  );
  return [...made.issues, ...tooMany(made.keys.length)];
}

/** The keys of a named shot, as a `camera` block and as its lines. Throws a
 *  `CameraShotError` that says everything that is wrong with the options. */
export function cameraShot<N extends CameraShotName>(
  name: N,
  options?: CameraShotOptionsMap[N],
): CameraShotScript;
export function cameraShot(name: string, options?: unknown): CameraShotScript;
export function cameraShot(name: string, options?: unknown): CameraShotScript {
  const { issues, resolved } = resolve(name, options, false);
  if (!resolved) throw new CameraShotError(issues);
  const made = keysOf(
    resolved,
    num(resolved.values, "start"),
    false,
    undefined,
  );
  const wrong = [...made.issues, ...tooMany(made.keys.length)];
  if (wrong.length > 0) throw new CameraShotError(wrong);
  return scriptOf(
    [resolved.definition.name],
    resolved.definition.ease,
    resolved.values.unit as CameraShotUnit,
    made.keys,
  );
}

/** One shot of a sequence: its name and its options, without the `start`
 *  and the `unit`, which are the sequence's. */
export type CameraSequenceShot = {
  [N in CameraShotName]: {
    shot: N;
    options?: Omit<CameraShotOptionsMap[N], "start" | "unit">;
  };
}[CameraShotName];

export interface CameraSequenceOptions {
  /** The time of the first shot's first key. Default 0. */
  start?: number;
  /** What the times count. Default "seconds". */
  unit?: CameraShotUnit;
}

function sequenceOf(
  shots: unknown,
  options: unknown,
): { issues: string[]; script?: CameraShotScript } {
  if (!Array.isArray(shots) || shots.length === 0)
    return {
      issues: [
        'a sequence is a list of one or more shots: `[{ shot: "orbit" }, { shot: "dolly-in", options: { duration: 2 } }]`',
      ],
    };
  const issues: string[] = [];
  const { start = 0, unit = "seconds" } = (
    options !== null && typeof options === "object" ? options : {}
  ) as Record<string, unknown>;
  for (const [param, value] of [
    [COMMON.find((one) => one.name === "start"), start],
    [COMMON.find((one) => one.name === "unit"), unit],
  ] as const) {
    const wrong = param && wrongIn(param, value);
    if (wrong) issues.push(`the sequence: ${wrong}`);
  }
  const resolved: Resolved[] = [];
  shots.forEach((entry: unknown, index) => {
    const { shot, options: own } = (
      entry !== null && typeof entry === "object" ? entry : {}
    ) as Record<string, unknown>;
    const one = resolve(shot, own, true);
    issues.push(...one.issues.map((issue) => `shot ${index + 1}: ${issue}`));
    if (one.resolved) resolved.push(one.resolved);
  });
  if (issues.length > 0) return { issues };
  // One `ease` for the block: the shots' own where they agree. Where they do
  // not, `curve`, which goes straight between two keys and smoothly through
  // many, with a move that eases written as keys that carry its ease.
  const eases = new Set(resolved.map(({ definition }) => definition.ease));
  const [only] = eases;
  const ease: CameraShotEase = eases.size === 1 && only ? only : "curve";
  // A `fov` in one shot is a `fov` in all: a channel with keys in some
  // shots only would drift between them.
  const fallbackFov = resolved.some(
    ({ definition, values }) =>
      values.fov !== undefined || definition.name === "dolly-zoom",
  )
    ? DEFAULT_CAMERA_SHOT_FOV
    : undefined;
  const keys: CameraShotKey[] = [];
  let time = start as number;
  resolved.forEach((one, index) => {
    const baked = ease === "curve" && one.definition.ease === "smooth";
    const made = keysOf(one, time, baked, fallbackFov);
    issues.push(...made.issues.map((issue) => `shot ${index + 1}: ${issue}`));
    const [first, ...rest] = made.keys;
    if (!first) return;
    keys.push(index > 0 ? { ...first, cut: true } : first, ...rest);
    time = made.keys[made.keys.length - 1]?.time ?? time;
  });
  issues.push(...tooMany(keys.length));
  if (issues.length > 0) return { issues };
  return {
    issues,
    script: scriptOf(
      resolved.map(({ definition }) => definition.name),
      ease,
      unit as CameraShotUnit,
      keys,
    ),
  };
}

/** What is wrong with a sequence, each issue with the number of its shot;
 *  empty where `cameraSequence` would make it. */
export function validateCameraSequence(
  shots: readonly CameraSequenceShot[],
  options?: CameraSequenceOptions,
): string[];
export function validateCameraSequence(
  shots: unknown,
  options?: unknown,
): string[];
export function validateCameraSequence(
  shots: unknown,
  options?: unknown,
): string[] {
  return sequenceOf(shots, options).issues;
}

/** Shots one after another in one `camera` block, each cut to at the time
 *  the one before it ends. The block has one `ease`: the shots' own where
 *  they agree, and `curve` where they do not (a move that eases in and out
 *  is then written with the keys that ease it). Throws a `CameraShotError`
 *  that says everything that is wrong, with the number of its shot. */
export function cameraSequence(
  shots: readonly CameraSequenceShot[],
  options?: CameraSequenceOptions,
): CameraShotScript;
export function cameraSequence(
  shots: unknown,
  options?: unknown,
): CameraShotScript;
export function cameraSequence(
  shots: unknown,
  options?: unknown,
): CameraShotScript {
  const { issues, script } = sequenceOf(shots, options);
  if (!script) throw new CameraShotError(issues);
  return script;
}
