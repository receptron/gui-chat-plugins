import {
  Expression,
  Vector3,
  Color,
  DefineNode,
  GlslParamsSpec,
  GrainSpec,
  NoiseSpec,
  RefractionSpec,
  ToonSpec,
  MaterialExpr,
  SceneField,
  SceneNode,
} from "./types";
import { noteFailure } from "./diagnostics";
import type { GlslParams } from "./glslMaterial";
export type { GlslParams };
import { GRAIN_RING, type Grain } from "./grain";
import { NOISE_CELL, type Noise } from "./noise";
import { MAX_IOR, REFRACTION_DEFAULTS, type Refraction } from "./refraction";
import { MAX_TOON_OUTLINE, TOON_DEFAULTS, type Toon } from "./toon";
import {
  type MeshValue,
  type PolygonValue,
  type BoundsValue,
  type PointValue,
  type Point3,
  boundsOf,
  centerOf,
  meshPolygons,
  meshVolume,
  trianglesOf,
  triangulatePolygon,
} from "./meshValues";
import type * as THREE from "three";
import { insetGeometry } from "./minkowski";
import { at } from "./at";

export type {
  MeshValue,
  PolygonValue,
  BoundsValue,
  PointValue,
} from "./meshValues";

/** `1 to 5 step 2` as a value: walked by `for`, tested by `in`. */
export interface RangeValue {
  kind: "range";
  from: number;
  to: number;
  step: number;
  /** Whether a `step` was written: `in` then tests only the stepped values,
   *  while an unstepped range contains every number between its bounds. */
  stepped: boolean;
}

/** A `define name(a b) { … }` function, kept as its definition node. */
export interface FunctionValue {
  kind: "function";
  definition: DefineNode;
}

/** An evaluated `material { … }` block. Colours carry alpha; a texture is
 *  kept only so the renderer can warn about it. */
export interface Surface {
  iridescence?: number;
  filmthickness?: number;
  filmior?: number;
  clearcoat?: number;
  reflections?: number;
  translucency?: number;
  coatroughness?: number;
  anisotropy?: number;
  angle?: number;
  normalmap?: string;
  roughnessmap?: string;
  metalnessmap?: string;
  displacementmap?: string;
  relief?: number;
}
/** What is wrong with a `params` line, noted at its own line. */
export function paramsError(
  message: string,
  spec: Pick<GlslParamsSpec, "line">,
): Error {
  const error = new Error(message);
  noteFailure(error, { line: spec.line });
  return error;
}

export interface VertexValue {
  glsl: string;
  maxOffset: number;
  duration: number;
  params: GlslParams;
}
export interface MaterialValue {
  stock?: GlslParams;
  response?: GlslParams;
  vertex?: VertexValue;
  scatter?: MaterialExpr["properties"]["scatter"];
  kind: "material";
  color?: RGBA;
  opacity?: number;
  metallicity?: number;
  roughness?: number;
  glow?: RGBA;
  texture?: string;
  /** Wood grain over the colour; null ends one in force. */
  grain?: Grain | null;
  /** A noise over the colour; null ends one in force. */
  noise?: Noise | null;
  /** How it bends what is behind it; null ends that. */
  refraction?: Refraction | null;
  /** Cel shading and an ink line; null ends that. */
  toon?: Toon | null;
  /** The validated `shade` function that recolours it; null ends that. */
  glsl?: string | null;
  coverageMode?: "blend" | "opaque" | "cutout" | "mask";
  /** Maximum vertex offset in scene units. */
  displacement?: number;
  surfaceStrands?: boolean;
  maxWidth?: number;
  grow?: string;
  segments?: number;
  maxBend?: number;
  shells?: number;
  lod?: readonly [number, number];
  thickness?: number;
  /** The four numbers its function is given, where they are not all 0. */
  params?: GlslParams;
  /** A preset's own opacity (`MATERIAL_PRESETS`): set, where a script's
   *  `opacity` multiplies, so one preset after another starts afresh. */
  surface?: Surface;
  iridescence?: number;
  presetOpacity?: number;
}

export type RGBA = [number, number, number, number];

/** `define Borealis aurora { … }`: a sky's aurora fields, as numbers. */
export interface AuroraValue {
  kind: "aurora";
  fields: SceneField[];
}

export type ObjectValue =
  | AuroraValue
  | RangeValue
  | FunctionValue
  | MaterialValue
  | MeshValue
  | PolygonValue
  | BoundsValue
  | PointValue;

export type Value = number | boolean | string | Value[] | ObjectValue;

export const isObjectValue = (value: Value | undefined): value is ObjectValue =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What the evaluator needs from the converter: shapes as values are built
 *  there, and a function whose body builds shapes runs there. */
export interface EvaluatorHooks {
  shape(node: SceneNode): Value;
  call(fn: FunctionValue, args: Value[]): Value;
  /** A geometry a builtin allocated that stays alive as a value: charged
   *  against the vertex budget by the converter, or refused. */
  retain(geometry: THREE.BufferGeometry): void;
  /** Called every `BUDGET_CHECK_INTERVAL` iterations of a `for` expression:
   *  the converter's wall-clock check, which otherwise runs only between
   *  scene nodes and so never gets a turn inside one long expression. */
  checkBudget?(): void;
}

/** How often a `for` expression hands control to `EvaluatorHooks.checkBudget`. */
const BUDGET_CHECK_INTERVAL = 1024;

/** Upstream's predefined colour constants (materials.md), as RGB tuples. A
 *  script may `define red …` over them. */
const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  blue: [0, 0, 1],
  green: [0, 1, 0],
  cyan: [0, 1, 1],
  red: [1, 0, 0],
  magenta: [1, 0, 1],
  purple: [0.5, 0, 0.5],
  yellow: [1, 1, 0],
  white: [1, 1, 1],
  orange: [1, 0.5, 0],
  gray: [0.5, 0.5, 0.5],
  grey: [0.5, 0.5, 0.5],
};

/** The materials a script has without defining them: `material wood`. Each
 *  is whole (colour, metallicity, roughness, opacity and grain), so one after
 *  another leaves nothing of the one before, and each is what `material { … }`
 *  makes: the properties after it (`color`, `roughness`, `metallicity`,
 *  `opacity`, `glow`, `grain`) change it as they change any material. Not
 *  upstream's. A script may `define wood …` over them, as over a colour. */
export const MATERIAL_PRESETS: Readonly<Record<string, MaterialValue>> = {
  wood: {
    kind: "material",
    color: [0.72, 0.5, 0.3, 1],
    metallicity: 0,
    roughness: 0.6,
    presetOpacity: 1,
    grain: { axis: "y", scale: 1, seed: 0 },
    noise: null,
    refraction: null,
  },
  metal: {
    kind: "material",
    color: [0.78, 0.79, 0.81, 1],
    metallicity: 1,
    roughness: 0.3,
    presetOpacity: 1,
    grain: null,
    noise: null,
    refraction: null,
  },
  ceramic: {
    kind: "material",
    color: [0.94, 0.93, 0.9, 1],
    metallicity: 0,
    roughness: 0.12,
    presetOpacity: 1,
    grain: null,
    noise: null,
    refraction: null,
  },
  glass: {
    kind: "material",
    color: [0.82, 0.93, 0.95, 1],
    metallicity: 0,
    roughness: 0.05,
    presetOpacity: 0.3,
    grain: null,
    noise: null,
    refraction: null,
  },
};

// Complete finishes, including the procedural pattern or optical coating.
function finish(
  color: RGBA,
  metallicity: number,
  roughness: number,
  noise: Noise | null = null,
  iridescence = 0,
): MaterialValue {
  return {
    kind: "material",
    color,
    metallicity,
    roughness,
    noise,
    iridescence,
    presetOpacity: 1,
    grain: null,
    refraction: null,
  };
}
export const FINISHES: Readonly<Record<string, MaterialValue>> = {
  marble: finish([0.94, 0.93, 0.89, 1], 0, 0.18, {
    pattern: "vein",
    color: [0.17, 0.21, 0.27],
    scale: 6,
    seed: 3,
    bump: 0.002,
  }),
  snow: finish([0.99, 0.99, 1, 1], 0, 0.87, {
    color: [0.75, 0.85, 0.98],
    scale: 0.32,
    seed: 8,
    bump: 0.16,
  }),
  rust: finish([0.16, 0.08, 0.045, 1], 0.42, 0.85, {
    color: [0.78, 0.26, 0.06],
    scale: 1.7,
    seed: 9,
    bump: 0.24,
  }),
  ice: {
    ...finish([0.68, 0.88, 1, 1], 0, 0.11, {
      color: [0.96, 0.99, 1],
      scale: 3,
      seed: 15,
      bump: 0.035,
    }),
    presetOpacity: 0.65,
  },
  gold: {
    ...finish([1, 0.71, 0.29, 1], 1, 0.19, null),
    surface: { reflections: 1 },
  },
  silver: {
    ...finish([0.97, 0.96, 0.93, 1], 1, 0.145, null),
    surface: { reflections: 1 },
  },
  pearl: finish([1, 0.89, 0.8, 1], 0.12, 0.21, null, 0.38),
  iridescent: finish([0.28, 0.32, 0.48, 1], 0.68, 0.18, null, 1),
  hologram: {
    ...finish([0.18, 0.86, 1, 1], 0.35, 0.12, null, 1),
    presetOpacity: 0.48,
  },
  lava: finish([0.075, 0.035, 0.018, 1], 0, 0.84, {
    pattern: "vein",
    color: [1, 0.32, 0.01],
    scale: 5,
    seed: 13,
    bump: 0.07,
  }),
};

/** The most a `noise` line's `bump` may be: beyond it the shading is of a
 *  surface far steeper than any dent, and reads as speckle. */
export const MAX_NOISE_BUMP = 4;

/** Upstream's `rnd` generator, bit for bit: a 32-bit LCG kept in a double,
 *  `x = (x * 1664525 + 1013904223) mod 2^32`, returning `x / 2^32`. Matching
 *  it means `seed 57` scatters shapes exactly as it does in the upstream app.
 *  A class, not a closure, because scopes SHARE it: a nested block advances
 *  its parent's sequence, but `seed` inside the block replaces only the
 *  block's own reference (see `SymbolTable.reseed`). */
export class RandomSequence {
  private static readonly MODULUS = 4294967296;
  private state: number;

  constructor(seed: number) {
    this.state = RandomSequence.wrap(seed);
  }

  private static wrap(value: number): number {
    const wrapped = value % RandomSequence.MODULUS;
    return Number.isFinite(wrapped)
      ? wrapped < 0
        ? wrapped + RandomSequence.MODULUS
        : wrapped
      : 0;
  }

  next(): number {
    this.state = RandomSequence.wrap(this.state * 1664525 + 1013904223);
    return this.state / RandomSequence.MODULUS;
  }
}

interface Scope {
  values: Map<string, Value>;
  random: RandomSequence;
}

export class SymbolTable {
  private scopes: Scope[] = [];

  constructor(seed: number = DEFAULT_RANDOM_SEED) {
    this.scopes.push({ values: new Map(), random: new RandomSequence(seed) });
    for (const [name, value] of Object.entries({
      pi: Math.PI,
      true: true,
      false: false,
    }))
      this.set(name, value);
    for (const [name, value] of Object.entries(NAMED_COLORS))
      this.set(name, value);
    for (const [name, value] of Object.entries({
      ...MATERIAL_PRESETS,
      ...FINISHES,
    }))
      this.set(name, value);
  }

  /** Parts see only built-ins, their own locals and evaluated arguments. */
  isolated<T>(run: () => T): T {
    const outer = this.scopes;
    this.scopes = new SymbolTable().scopes;
    try {
      return run();
    } finally {
      this.scopes = outer;
    }
  }

  private innermost(): Scope {
    const scope = this.scopes[this.scopes.length - 1];
    if (scope === undefined) throw new Error("SymbolTable has no active scope");
    return scope;
  }

  pushScope(): void {
    // The child shares its parent's sequence, as upstream's child context does.
    this.scopes.push({ values: new Map(), random: this.innermost().random });
  }

  popScope(): void {
    if (this.scopes.length > 1) {
      this.scopes.pop();
    }
  }

  /** `seed N`: a fresh sequence for THIS scope only. The parent keeps the
   *  sequence it had, so `rnd` after the closing brace carries on from there. */
  reseed(seed: number): void {
    this.innermost().random = new RandomSequence(seed);
  }

  nextRandom(): number {
    return this.innermost().random.next();
  }

  set(name: string, value: Value): void {
    this.innermost().values.set(name, value);
  }

  get(name: string): Value | undefined {
    // Search from innermost to outermost scope
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const scope = this.scopes[i];
      if (scope?.values.has(name)) {
        return scope.values.get(name);
      }
    }
    return undefined;
  }

  has(name: string): boolean {
    return this.get(name) !== undefined;
  }
}

// Shared by the `length` and `normalize` built-ins — a standalone function
// rather than `builtInFunctions.length(...)`, which under
// `noUncheckedIndexedAccess` is only `((...args: Value[]) => Value) | undefined`.
function vectorLength(v: Value): number {
  let sum = 0;
  for (const component of toArray(v)) {
    const n = toNumber(component);
    sum += n * n;
  }
  return Math.sqrt(sum);
}

// Built-in functions
const memberIndices: Record<string, number> = {
  x: 0,
  y: 1,
  z: 2,
  w: 3,
  r: 0,
  g: 1,
  b: 2,
  a: 3,
  red: 0,
  green: 1,
  blue: 2,
  alpha: 3,
  width: 0,
  height: 1,
  depth: 2,
  roll: 0,
  yaw: 1,
  pitch: 2,
};
/** `color.hue` / `.saturation` / `.brightness` — HSB of an RGB tuple. */
const hsbMembers: Record<string, number> = {
  hue: 0,
  saturation: 1,
  brightness: 2,
};

function rgbToHsb(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const hue =
    delta === 0
      ? 0
      : max === r
        ? ((g - b) / delta + 6) % 6
        : max === g
          ? (b - r) / delta + 2
          : (r - g) / delta + 4;
  return [hue / 6, max === 0 ? 0 : delta / max, max];
}

function hsbToRgb(h: number, s: number, b: number): [number, number, number] {
  const hue = ((h % 1) + 1) % 1;
  const sector = hue * 6;
  const chroma = b * s;
  const x = chroma * (1 - Math.abs((sector % 2) - 1));
  const m = b - chroma;
  const [r, g, bl] =
    sector < 1
      ? [chroma, x, 0]
      : sector < 2
        ? [x, chroma, 0]
        : sector < 3
          ? [0, chroma, x]
          : sector < 4
            ? [0, x, chroma]
            : sector < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  return [r + m, g + m, bl + m];
}
/** Upstream's ordinal members, `vector.first` … `vector.tenth`. `last`,
 *  `allButFirst` and `allButLast` depend on the length and are handled inline. */
const ordinalIndices: Record<string, number> = {
  first: 0,
  second: 1,
  third: 2,
  fourth: 3,
  fifth: 4,
  sixth: 5,
  seventh: 6,
  eighth: 7,
  ninth: 8,
  tenth: 9,
};

/** Members of the geometry-carrying values. */
function objectMember(value: ObjectValue, member: string): Value | undefined {
  switch (value.kind) {
    case "mesh":
      switch (member) {
        case "polygons":
          return meshPolygons(value);
        case "triangles":
          return trianglesOf(value.geometry);
        case "bounds":
          return boundsOf(
            meshPolygons(value).flatMap((polygon) => polygon.points),
          );
        case "volume":
          return meshVolume(value);
        case "name":
          return value.name ?? "";
        default:
          return undefined;
      }
    case "polygon":
      switch (member) {
        case "points":
          return value.points.map((position, i): PointValue => ({
            kind: "point",
            position,
            ...(value.colors?.[i] ? { color: value.colors[i] } : {}),
          }));
        case "center":
          return centerOf(value.points);
        case "bounds":
          return boundsOf(value.points);
        case "triangles": {
          const colors = value.colors;
          return triangulatePolygon(value.points).map(
            (triangle): PolygonValue => ({
              kind: "polygon",
              points: triangle.map((i) => at(value.points, i)),
              ...(colors
                ? {
                    colors: triangle.map((i) => colors[i] ?? at(colors, 0)),
                  }
                : {}),
            }),
          );
        }
        default:
          return undefined;
      }
    case "bounds": {
      const size: Point3 = [
        value.max[0] - value.min[0],
        value.max[1] - value.min[1],
        value.max[2] - value.min[2],
      ];
      switch (member) {
        case "min":
          return value.min;
        case "max":
          return value.max;
        case "center":
          return [
            (value.min[0] + value.max[0]) / 2,
            (value.min[1] + value.max[1]) / 2,
            (value.min[2] + value.max[2]) / 2,
          ];
        case "size":
          return size;
        case "width":
          return size[0];
        case "height":
          return size[1];
        case "depth":
          return size[2];
        default:
          return undefined;
      }
    }
    case "point":
      return member === "position"
        ? value.position
        : member === "color"
          ? (value.color ?? [1, 1, 1, 1])
          : undefined;
    default:
      return undefined;
  }
}

function sequenceMember(
  value: Value[] | string,
  member: string,
): Value | undefined {
  if (member === "count") return value.length;
  if (member === "last")
    return value.length > 0 ? value[value.length - 1] : undefined;
  if (member === "allButFirst")
    return typeof value === "string" ? value.slice(1) : value.slice(1);
  if (member === "allButLast")
    return typeof value === "string" ? value.slice(0, -1) : value.slice(0, -1);
  // Own keys only: `member in hsbMembers` also matched inherited names such
  // as `toString`, and answered undefined for them.
  const hsbIndex = Object.hasOwn(hsbMembers, member)
    ? hsbMembers[member]
    : undefined;
  if (Array.isArray(value) && hsbIndex !== undefined && value.length >= 3) {
    return at(
      rgbToHsb(toNumber(value[0]), toNumber(value[1]), toNumber(value[2])),
      hsbIndex,
    );
  }
  const index =
    ordinalIndices[member] ??
    (Array.isArray(value) ? memberIndices[member] : undefined);
  if (index === undefined) return undefined;
  // `pos.z` of a 2D position is 0 and `col.alpha` of an RGB colour is 1, as
  // upstream pads them; other missing components are errors.
  if (index < value.length) return value[index];
  if (
    Array.isArray(value) &&
    index < 4 &&
    (member === "alpha" || member === "a")
  )
    return 1;
  if (Array.isArray(value) && index < 3 && member in memberIndices) return 0;
  return undefined;
}
const builtInFunctions: Record<string, (...args: Value[]) => Value> = {
  // Arithmetic
  round: (x: Value) => Math.round(toNumber(x)),
  floor: (x: Value) => Math.floor(toNumber(x)),
  ceil: (x: Value) => Math.ceil(toNumber(x)),
  abs: (x: Value) => Math.abs(toNumber(x)),
  sign: (x: Value) => Math.sign(toNumber(x)),
  sqrt: (x: Value) => Math.sqrt(toNumber(x)),
  pow: (x: Value, y: Value) => Math.pow(toNumber(x), toNumber(y)),
  min: (...args: Value[]) => Math.min(...args.flat().map(toNumber)),
  max: (...args: Value[]) => Math.max(...args.flat().map(toNumber)),

  // Trigonometric (uses radians)
  sin: (x: Value) => Math.sin(toNumber(x)),
  cos: (x: Value) => Math.cos(toNumber(x)),
  tan: (x: Value) => Math.tan(toNumber(x)),
  asin: (x: Value) => Math.asin(toNumber(x)),
  acos: (x: Value) => Math.acos(toNumber(x)),
  atan: (x: Value) => Math.atan(toNumber(x)),
  atan2: (y: Value, x: Value) => Math.atan2(toNumber(y), toNumber(x)),

  // Vector operations
  dot: (a: Value, b: Value) => {
    const vecA = toArray(a);
    const vecB = toArray(b);
    let sum = 0;
    for (let i = 0; i < Math.min(vecA.length, vecB.length); i++) {
      sum += toNumber(vecA[i]) * toNumber(vecB[i]);
    }
    return sum;
  },

  cross: (a: Value, b: Value) => {
    const vecA = toArray(a);
    const vecB = toArray(b);
    if (vecA.length < 3 || vecB.length < 3) {
      throw new Error("cross product requires 3D vectors");
    }
    const x = toNumber(vecA[0]);
    const y = toNumber(vecA[1]);
    const z = toNumber(vecA[2]);
    const x2 = toNumber(vecB[0]);
    const y2 = toNumber(vecB[1]);
    const z2 = toNumber(vecB[2]);
    return [y * z2 - z * y2, z * x2 - x * z2, x * y2 - y * x2];
  },

  length: (v: Value) => vectorLength(v),

  normalize: (v: Value) => {
    const vec = toArray(v);
    const len = vectorLength(v);
    if (len === 0) return vec;
    return vec.map((component) => toNumber(component) / len);
  },

  sum: (v: Value) => {
    const vec = toArray(v);
    return vec.reduce((acc: number, val) => acc + toNumber(val), 0);
  },

  // String functions
  join: (...args: Value[]) => {
    const separator =
      args.length > 0 && typeof args[args.length - 1] === "string"
        ? (args.pop() as string)
        : "";
    return args.flat().map(String).join(separator);
  },

  trim: (s: Value) => String(s).trim(),
  split: (s: Value, separator: Value) =>
    String(s).split(String(separator ?? "")),

  // Colours: `rgb(r g b [a])` passes through, `hsb(h s b [a])` converts.
  rgb: (...args: Value[]) => args.flat(),
  hsb: (...args: Value[]) => {
    const [h = 0, s = 0, b = 0, a] = args.flat().map(toNumber);
    return a === undefined ? hsbToRgb(h, s, b) : [...hsbToRgb(h, s, b), a];
  },

  // `rand` is intercepted by the evaluator, which owns the seeded generator;
  // the entry stays so `Unknown function` still lists it as known.
  rand: () => 0,
};

/** Every built-in a bare call may name (`max 0 1`). */
// `rand` and `inset` are served by the evaluator itself (see `evaluate`).
export const BUILT_IN_FUNCTION_NAMES: readonly string[] = [
  ...Object.keys(builtInFunctions),
  "inset",
  "impactPosition",
  "impactTime",
  "impactSpeed",
  "impactCount",
];

// Accepts `undefined` so callers can index into a `Value[]` under
// `noUncheckedIndexedAccess` without a guard at every call site; an
// out-of-range element throws here exactly as it did before.
function toNumber(value: Value | undefined): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") {
    const num = parseFloat(value);
    if (isNaN(num)) throw new Error(`Cannot convert "${value}" to number`);
    return num;
  }
  if (Array.isArray(value) && value.length > 0) {
    return toNumber(value[0]);
  }
  if (isObjectValue(value))
    throw new Error(`Cannot use a ${value.kind} as a number`);
  throw new Error(`Cannot convert ${typeof value} to number`);
}

/** Vector `+` / `-`: the left vector's length, its extra elements untouched. */
function zipKeepingLeft(
  left: Value[],
  right: Value[],
  combine: (a: number, b: number) => number,
): Value[] {
  return left.map((value, i) =>
    i < right.length ? combine(toNumber(value), toNumber(right[i])) : value,
  );
}

/** Element-wise `*` / `/`: truncated to the shorter vector. */
function zipToShorter(
  left: Value[],
  right: Value[],
  combine: (a: number, b: number) => number,
): Value[] {
  return left
    .slice(0, Math.min(left.length, right.length))
    .map((value, i) => combine(toNumber(value), toNumber(right[i])));
}

function toArray(value: Value): Value[] {
  if (Array.isArray(value)) return value;
  return [value];
}

function toBoolean(value: Value): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return false;
}

/** Whether `needle` is in `haystack`: a range (on its steps), a tuple (by
 *  value), or a string (as a substring), as upstream's `in` operator. */
function contains(needle: Value, haystack: Value): boolean {
  if (isObjectValue(haystack) && haystack.kind === "range") {
    const n = toNumber(needle);
    const { from, to, step } = haystack;
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    if (n < low || n > high) return false;
    if (!haystack.stepped) return true;
    const offset = (n - from) / step;
    return Math.abs(offset - Math.round(offset)) < 1e-9;
  }
  if (Array.isArray(haystack))
    return haystack.some((item) => valuesEqual(item, needle));
  if (typeof haystack === "string") return haystack.includes(String(needle));
  throw new Error("`in` needs a range, tuple or string on its right");
}

export function valuesEqual(a: Value, b: Value): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return (
      a.length === b.length && a.every((item, i) => valuesEqual(item, at(b, i)))
    );
  return a === b;
}

/** The values a `for` loop visits: a range walked by its step, a tuple's
 *  elements, or a lone value. The count is bounded by the caller. */
export function iterationValues(
  iterable: Value,
  limit: number,
  exceeded: () => Error,
): Value[] {
  if (isObjectValue(iterable)) {
    if (iterable.kind !== "range")
      throw new Error(`Cannot loop over a ${iterable.kind}`);
    const { from, to, step } = iterable;
    const values: number[] = [];
    for (let i = from; step > 0 ? i <= to : i >= to; i += step) {
      if (values.length >= limit) throw exceeded();
      values.push(i);
    }
    return values;
  }
  const values = Array.isArray(iterable) ? iterable : [iterable];
  if (values.length > limit) throw exceeded();
  return values;
}

/** Seeds the generator behind `rnd` / `rand()` when a caller names none.
 *
 *  The same script is evaluated TWICE for one visualization — once on the
 *  server, which validates it and reports the diagnostic, and again in the
 *  browser, which renders it. With `Math.random()` behind `rnd` those two runs
 *  can take different branches, so `if rnd < .5 { cube } else { … }` could
 *  validate clean and then fail in the viewport, which is exactly the failure
 *  the validation exists to prevent. A seeded generator makes both runs agree,
 *  and re-rendering a model on every keystroke stops reshuffling it.
 *
 *  Zero, like upstream, so a script's `rnd` values here are the ones the
 *  upstream app shows for it. */
export const DEFAULT_RANDOM_SEED = 0;

/** A function calling itself with no way out would otherwise overflow the
 *  JavaScript stack, which surfaces as a RangeError with no script context. */
const MAX_CALL_DEPTH = 256;

/** Default ceiling for a `for` expression; the converter sets its own option. */
const DEFAULT_MAX_FOR_EXPRESSION_ITERATIONS = 100_000;

export class Evaluator {
  private symbols: SymbolTable;
  private callDepth = 0;
  /** Set by the converter, which owns geometry. */
  hooks: EvaluatorHooks | undefined;
  /** The same per-loop ceiling the converter applies to `for` statements.
   *  For `for` EXPRESSIONS it is also the ceiling of a whole nest: each loop
   *  alone was capped, but nested loops multiply, so `for i in 1 to 100000
   *  { for j in 1 to 100000 { j } }` passed both checks and tried to build
   *  10^10 values (gui-chat-plugins#14). */
  maxLoopIterations = DEFAULT_MAX_FOR_EXPRESSION_ITERATIONS;
  /** How deep the `for` expressions being evaluated are nested. */
  private forExpressionDepth = 0;
  /** Iterations run by the outermost `for` expression in progress and every
   *  one nested in it, reset when a new outermost one starts. */
  private forExpressionWork = 0;

  impact?: (query: string, args: Value[]) => number | number[];
  constructor(symbols?: SymbolTable, seed?: number) {
    this.symbols = symbols || new SymbolTable(seed);
    if (seed !== undefined) this.symbols.reseed(seed);
  }

  /** Count one iteration of a `for` expression against the nest's shared
   *  ceiling, and let the converter check its clock now and then. */
  private chargeForExpressionIteration(): void {
    if (++this.forExpressionWork > this.maxLoopIterations) {
      throw new Error(
        `Nested \`for\` expressions exceed ${this.maxLoopIterations} iterations in total — use smaller ranges, or a \`for\` statement for geometry`,
      );
    }
    if (this.forExpressionWork % BUDGET_CHECK_INTERVAL === 0)
      this.hooks?.checkBudget?.();
  }

  private random(): number {
    return this.symbols.nextRandom();
  }

  /** The `seed` command. Scoped: see `SymbolTable.reseed`. */
  reseed(seed: number): void {
    if (!Number.isFinite(seed)) throw new Error("`seed` needs a finite number");
    this.symbols.reseed(seed);
  }

  getSymbols(): SymbolTable {
    return this.symbols;
  }

  evaluate(expr: Expression | number | string | Vector3 | Color): Value {
    // Handle literal values
    if (typeof expr === "number") {
      return expr;
    }
    if (typeof expr === "string") {
      return expr;
    }
    if (Array.isArray(expr)) {
      return expr;
    }

    // Handle expression nodes
    switch (expr.type) {
      case "string":
      case "number":
        return expr.value;

      case "identifier": {
        // Handle built-in random number generator
        if (expr.name === "rnd") {
          return this.random();
        }

        const value = this.symbols.get(expr.name);
        if (value === undefined) {
          throw new Error(`Undefined variable: ${expr.name}`);
        }
        return value;
      }

      case "binary": {
        const left = this.evaluate(expr.left);
        if (expr.operator === "and" && !toBoolean(left)) return false;
        if (expr.operator === "or" && toBoolean(left)) return true;
        const right = this.evaluate(expr.right);

        switch (expr.operator) {
          case "+":
            if (Array.isArray(left) && Array.isArray(right))
              return zipKeepingLeft(left, right, (a, b) => a + b);
            return toNumber(left) + toNumber(right);

          case "-":
            if (Array.isArray(left) && Array.isArray(right))
              return zipKeepingLeft(left, right, (a, b) => a - b);
            return toNumber(left) - toNumber(right);

          case "*":
            if (Array.isArray(left) && Array.isArray(right))
              return zipToShorter(left, right, (a, b) => a * b);
            if (Array.isArray(left)) {
              // Scalar multiplication
              return left.map((v) => toNumber(v) * toNumber(right));
            }
            if (Array.isArray(right)) {
              // Scalar multiplication
              return right.map((v) => toNumber(left) * toNumber(v));
            }
            return toNumber(left) * toNumber(right);

          case "/":
            if (Array.isArray(left) && Array.isArray(right))
              return zipToShorter(left, right, (a, b) => a / b);
            if (Array.isArray(left)) {
              // Scalar division
              return left.map((v) => toNumber(v) / toNumber(right));
            }
            return toNumber(left) / toNumber(right);

          case "%":
            return toNumber(left) % toNumber(right);

          // Recursive, with no numeric coercion, as `in` and `switch` compare:
          // converting each element to a number compared only the first
          // component of nested tuples and threw on strings (#19).
          case "=":
            return valuesEqual(left, right);

          case "<>":
            return !valuesEqual(left, right);

          case "<":
            return toNumber(left) < toNumber(right);

          case "<=":
            return toNumber(left) <= toNumber(right);

          case ">":
            return toNumber(left) > toNumber(right);

          case ">=":
            return toNumber(left) >= toNumber(right);

          case "and":
            return toBoolean(left) && toBoolean(right);

          case "or":
            return toBoolean(left) || toBoolean(right);

          case "in":
            return contains(left, right);

          default:
            throw new Error(`Unknown binary operator: ${expr.operator}`);
        }
      }

      case "unary": {
        const operand = this.evaluate(expr.operand);

        switch (expr.operator) {
          case "+":
            return Array.isArray(operand)
              ? operand.map(toNumber)
              : toNumber(operand);
          case "-":
            if (Array.isArray(operand)) {
              return operand.map((v) => -toNumber(v));
            }
            return -toNumber(operand);

          case "not":
            return !toBoolean(operand);

          default:
            throw new Error(`Unknown unary operator: ${expr.operator}`);
        }
      }

      case "call": {
        // Own-property check: a plain object literal inherits `constructor`,
        // `toString` and friends from `Object.prototype`, so `constructor()`
        // used to resolve to a function and return an object that later
        // coerced to `false` — a silently skipped `if` branch instead of
        // "Unknown function".
        const custom = this.symbols.get(expr.name);
        if (isObjectValue(custom) && custom.kind === "function")
          return this.callFunction(custom, expr.args);
        const name = expr.name.toLowerCase();
        // `rand()` shares the seeded generator behind `rnd`, so it cannot be
        // served from the shared function table.
        if (
          this.impact &&
          [
            "impactposition",
            "impacttime",
            "impactspeed",
            "impactcount",
          ].includes(name)
        )
          return this.impact(
            name,
            expr.args.map((arg) => this.evaluate(arg)),
          );
        if (name === "rand") return this.random();
        if (name === "inset")
          return this.inset(expr.args.map((arg) => this.evaluate(arg)));
        const func = Object.prototype.hasOwnProperty.call(
          builtInFunctions,
          name,
        )
          ? builtInFunctions[name]
          : undefined;
        if (!func) {
          throw new Error(`Unknown function: ${expr.name}`);
        }

        const args = expr.args.map((arg) => this.evaluate(arg));
        return func(...args);
      }

      case "tuple": {
        return expr.elements.map((el) => this.evaluate(el));
      }

      case "range":
        return this.evaluateRange(expr.from, expr.to, expr.step);

      case "material":
        return this.evaluateMaterial(expr);

      case "shape":
        if (!this.hooks)
          throw new Error("A shape cannot be used as a value here");
        return this.hooks.shape(expr.node);

      case "for": {
        const values = iterationValues(
          this.evaluate(expr.iterable),
          this.maxLoopIterations,
          () =>
            new Error(
              `\`for\` expression exceeds ${this.maxLoopIterations} iterations`,
            ),
        );
        if (this.forExpressionDepth === 0) this.forExpressionWork = 0;
        this.forExpressionDepth++;
        this.symbols.pushScope();
        try {
          return values.map((value) => {
            this.chargeForExpressionIteration();
            this.symbols.set(expr.variable, value);
            return this.evaluate(expr.body);
          });
        } finally {
          this.symbols.popScope();
          this.forExpressionDepth--;
        }
      }

      case "if": {
        if (this.evaluateToBoolean(expr.condition))
          return this.evaluate(expr.then);
        if (expr.else === undefined)
          throw new Error("`if` used as a value needs an `else`");
        return this.evaluate(expr.else);
      }

      case "member": {
        const value = this.evaluate(expr.object);
        const result =
          Array.isArray(value) || typeof value === "string"
            ? sequenceMember(value, expr.member)
            : isObjectValue(value)
              ? objectMember(value, expr.member)
              : undefined;
        if (result === undefined)
          throw new Error(`Unknown member: ${expr.member}`);
        return result;
      }
      case "subscript": {
        const value = this.evaluate(expr.object);
        const index = this.evaluate(expr.index);
        if (!Array.isArray(value) && typeof value !== "string")
          throw new Error("Subscripting requires a tuple or string");
        // `v["y"]` is `v.y`; `v[-1]` counts from the end, as upstream.
        if (typeof index === "string") {
          const member = sequenceMember(value, index);
          if (member === undefined) throw new Error(`Unknown member: ${index}`);
          return member;
        }
        if (
          typeof index !== "number" ||
          !Number.isInteger(index) ||
          index < -value.length ||
          index >= value.length
        )
          throw new Error(`Subscript out of range: ${String(index)}`);
        return at(value, index < 0 ? value.length + index : index);
      }

      default:
        throw new Error(
          `Unknown expression type: ${(expr as { type: string }).type}`,
        );
    }
  }

  /** `from to to [step]`, or `range step s` when `to` is absent. */
  private evaluateRange(
    fromExpr: Expression,
    toExpr: Expression | undefined,
    stepExpr: Expression | undefined,
  ): RangeValue {
    const from = this.evaluate(fromExpr);
    const step =
      stepExpr === undefined ? undefined : toNumber(this.evaluate(stepExpr));
    if (toExpr === undefined) {
      if (!isObjectValue(from) || from.kind !== "range")
        throw new Error("`step` needs a range before it");
      return {
        ...from,
        step: step ?? from.step,
        stepped: step !== undefined || from.stepped,
      };
    }
    const range: RangeValue = {
      kind: "range",
      from: toNumber(from),
      to: toNumber(this.evaluate(toExpr)),
      step: step ?? 1,
      stepped: step !== undefined,
    };
    if (
      range.step === 0 ||
      ![range.from, range.to, range.step].every(Number.isFinite)
    )
      throw new Error(
        "Loop bounds and step must be finite, with a nonzero step",
      );
    return range;
  }

  evaluateSurface(fields: import("./types").SceneField[]) {
    const result: Surface = {};
    for (const { name, value } of fields) {
      if (Object.hasOwn(result, name)) throw Error("duplicate finish " + name);
      if (
        name === "normalmap" ||
        name === "roughnessmap" ||
        name === "metalnessmap" ||
        name === "displacementmap"
      ) {
        const v = this.evaluate(value);
        if (typeof v !== "string" || !v)
          throw Error(name + " needs a texture name");
        result[name] = v;
      } else if (
        name === "iridescence" ||
        name === "filmthickness" ||
        name === "filmior" ||
        name === "clearcoat" ||
        name === "reflections" ||
        name === "translucency" ||
        name === "coatroughness" ||
        name === "anisotropy" ||
        name === "angle" ||
        name === "relief"
      ) {
        const v = this.evaluateToNumber(value);
        if (
          !Number.isFinite(v) ||
          (name === "filmthickness"
            ? v < 1 || v > 2000
            : name === "filmior"
              ? v < 1 || v > 3
              : name === "angle"
                ? Math.abs(v) > 2
                : name === "relief"
                  ? Math.abs(v) > 10
                  : v < 0 || v > 1)
        )
          throw Error("invalid finish " + name);
        result[name] = v;
      } else throw Error("unknown finish " + name);
    }
    return result;
  }
  evaluateVertex(
    spec: NonNullable<MaterialExpr["properties"]["vertex"]>,
  ): VertexValue {
    const maxOffset = this.evaluateToNumber(spec.maxOffset);
    const duration = spec.duration ? this.evaluateToNumber(spec.duration) : 12;
    if (!(
      Math.fround(maxOffset) > 0 && Number.isFinite(Math.fround(maxOffset))
    ))
      throw paramsError("vertex needs positive finite maxOffset", spec);
    if (!(duration > 0 && duration <= 3600))
      throw paramsError(
        "vertex duration must be positive and at most 3600 seconds",
        spec,
      );
    return {
      glsl: spec.glsl,
      maxOffset,
      duration,
      params: spec.params ? this.evaluateParams(spec.params) : [0, 0, 0, 0],
    };
  }

  private evaluateMaterial(expr: MaterialExpr): MaterialValue {
    const material: MaterialValue = { kind: "material" };
    const { color, opacity, metallicity, roughness, glow, texture } =
      expr.properties;
    if (color) material.color = this.evaluateToRGBA(color);
    if (glow) material.glow = this.evaluateToRGBA(glow);
    if (opacity !== undefined)
      material.opacity = this.evaluateToNumber(opacity);
    if (metallicity !== undefined)
      material.metallicity = this.evaluateToNumber(metallicity);
    if (roughness !== undefined)
      material.roughness = this.evaluateToNumber(roughness);
    if (texture) material.texture = String(this.evaluate(texture));
    if (expr.properties.response) {
      const spec = expr.properties.response;
      const [depth, dark, rough, seconds] = this.evaluateImprintNumbers(
        spec,
        4,
      ) as unknown as GlslParams;
      if (
        Math.abs(depth) > 10 ||
        dark < 0 ||
        dark > 1 ||
        rough < 0 ||
        rough > 1 ||
        seconds < 0.001 ||
        seconds > 3600
      )
        throw paramsError(
          "response takes depth (-10 to 10), darkening (0–1), roughness (0–1), and seconds (.001–3600)",
          spec,
        );
      material.response = [depth, dark, rough, seconds];
    }
    if (expr.properties.vertex)
      material.vertex = this.evaluateVertex(expr.properties.vertex);
    if (expr.properties.scatter) material.scatter = expr.properties.scatter;
    if (expr.properties.finish)
      material.surface = this.evaluateSurface(expr.properties.finish);
    if (expr.properties.grain)
      material.grain = this.evaluateGrain(expr.properties.grain);
    if (expr.properties.noise)
      material.noise = this.evaluateNoise(expr.properties.noise);
    if (expr.properties.refraction)
      material.refraction = this.evaluateRefraction(expr.properties.refraction);
    if (expr.properties.toon)
      material.toon = this.evaluateToon(expr.properties.toon);
    if (expr.properties.stock)
      material.stock = this.evaluateParams(
        expr.properties.stock,
        false,
        "stock",
      );
    if (expr.properties.glsl !== undefined)
      material.glsl = expr.properties.glsl;
    if (expr.properties.coverageMode)
      material.coverageMode = expr.properties.coverageMode;
    if (expr.properties.displacement !== undefined)
      material.displacement = expr.properties.displacement;
    if (expr.properties.shells) {
      material.shells = expr.properties.shells;
      if (expr.properties.surfaceStrands) material.surfaceStrands = true;
      if (expr.properties.maxWidth)
        material.maxWidth = expr.properties.maxWidth;
      if (expr.properties.grow) material.grow = expr.properties.grow;
      if (expr.properties.segments)
        material.segments = expr.properties.segments;
      if (expr.properties.maxBend !== undefined)
        material.maxBend = expr.properties.maxBend;
      material.thickness = expr.properties.thickness ?? 0;
      if (expr.properties.lod) material.lod = expr.properties.lod;
    }
    if (expr.properties.params)
      material.params = this.evaluateParams(
        expr.properties.params,
        !!material.scatter,
      );
    return material;
  }

  /** A `params` line as its four numbers, each as a shader has it (a
   *  float32). Anything else is an error at the line. */
  evaluateImprintNumbers(spec: GlslParamsSpec, count: number) {
    const values = this.evaluate(spec.value);
    if (
      !Array.isArray(values) ||
      values.length !== count ||
      !values.every(
        (x) => typeof x === "number" && Number.isFinite(Math.fround(x)),
      )
    )
      throw paramsError(
        (count === 4 ? "response" : "imprint") +
          " takes " +
          count +
          " finite numbers",
        spec,
      );
    return (values as number[]).map(Math.fround);
  }

  evaluateParams(
    spec: GlslParamsSpec,
    placement = false,
    label = "params",
  ): GlslParams {
    const value = this.evaluate(spec.value);
    const numbers = (Array.isArray(value) ? value : [value]).map((each) =>
      typeof each === "number" ? Math.fround(each) : NaN,
    );
    if (numbers.length !== 4 || !numbers.every(Number.isFinite))
      throw paramsError(
        numbers.length === 4
          ? "`" +
              label +
              "` takes four finite numbers, each within a 32-bit float"
          : `\`${label}\` takes four numbers, and ${numbers.length} ${numbers.length === 1 ? "is" : "are"} given`,
        spec,
      );
    // Keep author precision for area × density and integer seeds. For
    // instance fround(.08) × 900 would lose the 72nd candidate.
    return (placement ? value : numbers) as unknown as GlslParams;
  }

  /** A `toon` line as values: null for `toon none`. */
  evaluateToon(spec: ToonSpec): Toon | null {
    if (spec.none) return null;
    const colour = (
      expr: Expression | undefined,
      otherwise: readonly [number, number, number],
      what: string,
    ): [number, number, number] => {
      if (expr === undefined) return [...otherwise];
      const [r, g, b] = this.evaluateToRGBA(expr);
      if (![r, g, b].every((each) => Number.isFinite(each) && each >= 0))
        throw new Error(
          `\`toon\` needs its \`${what}\` to be a colour of finite numbers, 0 or more`,
        );
      return [r, g, b];
    };
    const number = (
      expr: Expression | undefined,
      otherwise: number,
      what: string,
      most: number,
    ): number => {
      if (expr === undefined) return otherwise;
      const value = toNumber(this.evaluate(expr));
      if (!Number.isFinite(value) || value < 0 || value > most)
        throw new Error(
          `\`toon\` needs its \`${what}\` to be from 0 to ${most}, not ${value}`,
        );
      return value;
    };
    return {
      shade: colour(spec.shade, TOON_DEFAULTS.shade, "shade"),
      outline: number(
        spec.outline,
        TOON_DEFAULTS.outline,
        "outline",
        MAX_TOON_OUTLINE,
      ),
      ink: colour(spec.ink, TOON_DEFAULTS.ink, "ink"),
      gloss: number(spec.gloss, TOON_DEFAULTS.gloss, "gloss", 4),
    };
  }

  /** A `noise` line as values: null for `noise none`. Its `seed` is a number
   *  of its own and draws nothing from the `rnd` sequence; its colour's alpha
   *  is not used (the opacity is the material's). */
  evaluateNoise(spec: NoiseSpec): Noise | null {
    if (spec.none) return null;
    const number = (expr: Expression | undefined, otherwise: number) =>
      expr === undefined ? otherwise : toNumber(this.evaluate(expr));
    const [scale, seed, bump] = [
      number(spec.scale, 1),
      number(spec.seed, 0),
      number(spec.bump, 0),
    ];
    if (!Number.isFinite(scale) || scale <= 0)
      throw new Error(
        `\`noise\` needs a \`scale\` greater than 0 (1 draws features about ${NOISE_CELL} wide), not ${scale}`,
      );
    if (!Number.isFinite(seed))
      throw new Error(`\`noise\` needs a finite number for its \`seed\``);
    if (!Number.isFinite(bump) || bump < 0 || bump > MAX_NOISE_BUMP)
      throw new Error(
        `\`noise\` needs a \`bump\` from 0 (none) to ${MAX_NOISE_BUMP}, not ${bump}`,
      );
    let color: Noise["color"] = null;
    if (spec.color) {
      const [r, g, b] = this.evaluateToRGBA(spec.color);
      if (![r, g, b].every(Number.isFinite))
        throw new Error(`\`noise\` needs finite numbers for its \`color\``);
      color = [r, g, b];
    }
    return {
      ...(spec.pattern && { pattern: spec.pattern }),
      color,
      scale,
      seed,
      bump,
    };
  }

  /** A `refraction` line as values: null for `refraction none`. */
  evaluateRefraction(spec: RefractionSpec): Refraction | null {
    if (spec.none) return null;
    const read = (
      option: "ior" | "thickness" | "transmission",
      least: number,
      most: number,
      range: string,
    ): number => {
      const expr = spec[option];
      if (expr === undefined) return REFRACTION_DEFAULTS[option];
      const value = toNumber(this.evaluate(expr));
      if (!Number.isFinite(value) || value < least || value > most)
        throw new Error(
          `\`refraction\` needs its \`${option}\` to be ${range}, not ${value}`,
        );
      return value;
    };
    return {
      transmission: read(
        "transmission",
        0,
        1,
        "from 0 (no light goes through) to 1",
      ),
      ior: read(
        "ior",
        1,
        MAX_IOR,
        `from 1 (nothing is bent) to ${MAX_IOR} (glass is 1.5)`,
      ),
      thickness: read("thickness", 0, Infinity, "a finite number, 0 or more"),
    };
  }

  /** A `grain` line as values: null for `grain none`. Its `seed` is a number
   *  of its own and draws nothing from the `rnd` sequence. */
  evaluateGrain(spec: GrainSpec): Grain | null {
    if (spec.axis === "none") return null;
    const scale =
      spec.scale === undefined ? 1 : toNumber(this.evaluate(spec.scale));
    const seed =
      spec.seed === undefined ? 0 : toNumber(this.evaluate(spec.seed));
    if (!Number.isFinite(scale) || scale <= 0)
      throw new Error(
        `\`grain\` needs a \`scale\` greater than 0 (1 draws a growth ring about ${GRAIN_RING} wide), not ${scale}`,
      );
    if (!Number.isFinite(seed))
      throw new Error(`\`grain\` needs a finite number for its \`seed\``);
    return { axis: spec.axis, scale, seed };
  }

  /** `inset(mesh distance)`: a new mesh value with the faces moved inward.
   *  Its geometry is a fresh allocation that lives on as a value, so it is
   *  charged the way a defined shape is. */
  private inset(args: Value[]): Value {
    const [mesh, distance] = args;
    if (args.length !== 2 || !isObjectValue(mesh) || mesh.kind !== "mesh")
      throw new Error("`inset` takes a mesh and a distance");
    const by = toNumber(distance);
    if (!Number.isFinite(by))
      throw new Error("`inset` distance must be a finite number");
    if (!this.hooks)
      throw new Error("`inset` builds a mesh, which cannot be evaluated here");
    const geometry = insetGeometry(mesh.geometry, by);
    try {
      this.hooks.retain(geometry);
    } catch (error) {
      geometry.dispose();
      throw error;
    }
    // The faces move, so the polygons kept from a `mesh { }` block no longer apply.
    return {
      kind: "mesh",
      geometry,
      ...(mesh.name === undefined ? {} : { name: mesh.name }),
    };
  }

  /** Bind the parameters in a fresh scope, run the body's `define`s, and
   *  evaluate the result expression. */
  private callFunction(fn: FunctionValue, argExprs: Expression[]): Value {
    const { params = [], body = [], value, name } = fn.definition;
    const args = argExprs.map((arg) => this.evaluate(arg));
    if (args.length !== params.length)
      throw new Error(
        `Function \`${name}\` takes ${params.length} argument(s), got ${args.length}`,
      );
    if (++this.callDepth > MAX_CALL_DEPTH)
      throw new Error(
        `Function \`${name}\` recursed more than ${MAX_CALL_DEPTH} levels deep`,
      );
    try {
      // A body that builds shapes runs in the converter, which collects what
      // it produced; a body of plain defines and a result is evaluated here.
      if (body.some((node) => node.type !== "define")) {
        if (!this.hooks)
          throw new Error(
            `Function \`${name}\` builds shapes, which cannot be evaluated here`,
          );
        return this.hooks.call(fn, args);
      }
      if (value === undefined)
        throw new Error(`Function \`${name}\` returns nothing`);
      return this.withArguments(params, args, () => {
        for (const define of body)
          if (define.type === "define") this.define(define);
        return this.evaluate(value);
      });
    } finally {
      this.callDepth--;
    }
  }

  /** Bind parameters in a fresh scope around `run`. Public so the converter
   *  can run a shape-building function body under the same binding. */
  withArguments<T>(
    params: readonly string[],
    args: readonly Value[],
    run: () => T,
  ): T {
    this.symbols.pushScope();
    try {
      params.forEach((param, i) => this.symbols.set(param, at(args, i)));
      return run();
    } finally {
      this.symbols.popScope();
    }
  }

  /** A `define` of a value or a function. Custom shape blocks are stored by
   *  the converter, which owns their bodies. */
  define(node: DefineNode): boolean {
    if (node.params !== undefined) {
      this.symbols.set(node.name, { kind: "function", definition: node });
      return true;
    }
    if (node.value !== undefined) {
      this.symbols.set(node.name, this.evaluate(node.value));
      return true;
    }
    return false;
  }

  evaluateToNumber(expr: Expression | number): number {
    const value = this.evaluate(expr);
    return toNumber(value);
  }

  evaluateToBoolean(expr: Expression): boolean {
    const value = this.evaluate(expr);
    return toBoolean(value);
  }

  evaluateToVector3(expr: Expression | Vector3): Vector3 {
    if (Array.isArray(expr) && typeof expr[0] === "number") {
      return expr as Vector3;
    }

    const value = this.evaluate(expr);

    if (Array.isArray(value)) {
      const x = value.length > 0 ? toNumber(value[0]) : 0;
      const y = value.length > 1 ? toNumber(value[1]) : 0;
      const z = value.length > 2 ? toNumber(value[2]) : 0;
      return [x, y, z];
    }

    // Single number becomes uniform vector
    const n = toNumber(value);
    return [n, n, n];
  }

  evaluateToColor(expr: Expression | Color): Color {
    const [r, g, b] = this.evaluateToRGBA(expr);
    return [r, g, b];
  }

  /** A colour value with alpha, by upstream's count rules: one number is a
   *  luminance, two are luminance and alpha, three RGB, four RGBA; and a colour
   *  followed by a number (`red 0.5`, `#ff0 0.5`) is that colour with its
   *  alpha replaced. */
  evaluateToRGBA(expr: Expression | Color): RGBA {
    const value =
      Array.isArray(expr) && typeof expr[0] === "number"
        ? (expr as number[])
        : this.evaluate(expr);
    return rgbaOf(value);
  }
}

export function rgbaOf(value: Value): RGBA {
  if (typeof value === "number" || typeof value === "boolean") {
    const n = toNumber(value);
    return [n, n, n, 1];
  }
  if (!Array.isArray(value)) throw new Error("Expected numeric color channels");
  if (value.length === 2 && Array.isArray(value[0]))
    return [...rgbaOf(value[0]).slice(0, 3), toNumber(value[1])] as RGBA;
  if (value.length === 1 && Array.isArray(value[0])) return rgbaOf(value[0]);
  const channels = value.map((channel) => {
    if (typeof channel !== "number" && typeof channel !== "boolean")
      throw new Error("Expected numeric color channels");
    return toNumber(channel);
  });
  const [a = 0.8, b = 1, c = 0, d = 1] = channels;
  switch (channels.length) {
    case 0:
      return [0.8, 0.8, 0.8, 1];
    case 1:
      return [a, a, a, 1];
    case 2:
      return [a, a, a, b];
    case 3:
      return [a, b, c, 1];
    default:
      return [a, b, c, d];
  }
}
