// A material's `glsl`: one pure function, not a program.
//
//   vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }
//
// or, for a surface that is not flat, the same function giving a vec4: the
// colour, and in `w` how far the surface stands out of the shape there
// (signed, in the model's units; not an opacity, and nothing is moved):
//
//   vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }
//
// Either may take two more arguments, both or neither: the material's four
// numbers (`params a b c d`, whose meaning is the function's own) and the
// scene's time in seconds:
//
//   vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { return base * (0.5 + 0.5 * cos(time * params.x)); }
//
// `validateGlsl` reads it with its own small grammar and writes it out
// again, so nothing of the author's text reaches a shader except numbers and
// the names listed here: a few typed locals that are set once, then a
// `return` of what the head says it gives (a vec3, or a vec4). Expressions
// are floats and vec2/3/4 with + - * /, unary minus, swizzles, constructors and the builtins below, each checked
// for its types as GLSL ES 3.00 would (which converts nothing by itself: a
// bare `6` is written as `6.0`). No loops, branches, assignments, comments,
// directives, samplers or calls to anything else. Locals are renamed, so a
// name can not meet a macro or a uniform of the shader it is put in.
//
// What it returns is canonical: validating it again returns the same text.
// `glslMode` says of such a text what a renderer has to do for its height:
// each value is followed, a component at a time, for whether `n` is in it.
// No DOM and no three.js here; the parser and the renderer both call it.

/** Characters of source, and of what is returned. */
export const MAX_GLSL_SOURCE = 2048;
// Each token is read once and written at most once, so these bound the
// work here and the operations of the shader.
const MAX_TOKENS = 512;
const MAX_DEPTH = 16;
const MAX_LOCALS = 16;
const MAX_NUMBER = 16;

const TOKEN =
  /[ \t\r\n]+|([A-Za-z_][A-Za-z0-9_]*)|(\d+\.?\d*|\.\d+)|([(){},;.+\-*/=])/y;

const TYPES = new Map([
  ["float", 1],
  ["vec2", 2],
  ["vec3", 3],
  ["vec4", 4],
]);
const TYPE_NAMES = ["", ...TYPES.keys()];

// A builtin: how many arguments, which of them (a bit each) may be floats
// beside vectors, and what it gives: 0 the arguments' type, 1 a float,
// 2 a vec3 from vec3s.
type Builtin = readonly [arity: number, floats: number, gives: number];
const SAME: Builtin = [1, 0, 0];
const PAIR: Builtin = [2, 0, 0];
const PAIR_FLOAT: Builtin = [2, 2, 0];
const BUILTINS = new Map<string, Builtin>([
  ...[
    "sin cos tan asin acos atan exp log exp2 log2 sqrt inversesqrt abs sign",
    "floor ceil fract radians degrees normalize",
  ]
    .join(" ")
    .split(" ")
    .map((name): [string, Builtin] => [name, SAME]),
  ["pow", PAIR],
  ["reflect", PAIR],
  ["mod", PAIR_FLOAT],
  ["min", PAIR_FLOAT],
  ["max", PAIR_FLOAT],
  ["step", [2, 1, 0]],
  ["clamp", [3, 6, 0]],
  ["mix", [3, 4, 0]],
  ["smoothstep", [3, 3, 0]],
  ["length", [1, 0, 1]],
  ["dot", [2, 0, 1]],
  ["distance", [2, 0, 1]],
  ["cross", [2, 0, 2]],
]);

// Density helpers take one vec3 position and mix all three coordinates.
const DENSITY_HELPERS = new Map([
  ["noise3D", 1],
  ["worley3D", 1],
  ["fbm", 1],
  ["ridgeNoise", 1],
  ["turbulence", 1],
  ["curlNoise", 3],
]);

// Words a local can not be called. Locals are renamed, so this is for the
// author (a clear error), not for safety.
const RESERVED =
  /^(return|if|else|for|while|do|break|continue|discard|switch|case|default|in|out|inout|const|uniform|varying|attribute|struct|void|bool|int|uint|float|true|false|precision|highp|mediump|lowp|[biu]?vec[234]|mat[234]|sampler\w*|shade|gl_\w*)$|__/;

// The builtins whose every component is made of all of their arguments'.
const WHOLE = /^(normalize|reflect|cross|length|dot|distance)$/;

/** [type as a count of components, text, precedence: 0 sum, 1 product,
 *  2 negation, 3 anything that needs no parentheses, and which of its
 *  components may change with an input: four bits (a component each, x
 *  first) for `n`, then four each for `base`, `time` and `params`]. */
type Value = readonly [
  type: number,
  text: string,
  precedence: number,
  normal: number,
];

/** What `glslMode` answers. */
export type GlslMode = 3 | 4 | 5;

/** What `glslInfo` answers of a validated function. */
export interface GlslInfo {
  stock?: true;
  viewDir?: true;
  /** `glslMode`'s answer. */
  mode: GlslMode;
  surface?: true;
  /** Coverage can differ from 1. The shader must opt into blending or cutout. */
  coverage?: true;
  /** How many arguments `shade` takes: 5 with `vec4 params, float time`. */
  arity: 3 | 5 | 6;
  /** Whether what it returns may change with `time`: a local that reads
   *  `time` and is no part of the result does not count. */
  time: boolean;
  /** Whether what it returns may change with `params`. */
  params: boolean;
}

// The first bit of each input's four, and where each input's begin.
const EACH = 0x1111;
const [N, BASE, TIME, PARAMS] = [0, 4, 8, 12];
const any = (bits: number, input: number): boolean =>
  ((bits >> input) & 15) !== 0;

function fail(message: string): never {
  throw new Error(`glsl: ${message}`);
}

function tokenize(source: string): string[] {
  const tokens: string[] = [];
  let at = 0;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const match = TOKEN.exec(source);
    if (!match) {
      return fail(`unexpected character ${JSON.stringify(source[at])}`);
    }
    at = TOKEN.lastIndex;
    const token = match[1] ?? match[2] ?? match[3];
    if (token === undefined) continue;
    // A number is measured as it is written (`6` as `6.0`), so what is
    // returned is never refused for a number the source was allowed.
    const tooLong = match[2]
      ? numberText(token).length > MAX_NUMBER
      : token.length > 32;
    if (tooLong) return fail(`"${token.slice(0, 16)}…" is too long`);
    if (tokens.push(token) > MAX_TOKENS) return fail("too long");
  }
  return tokens;
}

const isName = (token: string): boolean => /^[A-Za-z_]/.test(token);
const isNumber = (token: string): boolean => /^\d|^\.\d/.test(token);

/** `6` as `6.0`, `.5` as `0.5`, `2.` as `2.0`. */
function numberText(token: string): string {
  const whole = token.startsWith(".") ? `0${token}` : token;
  if (!whole.includes(".")) return `${whole}.0`;
  return whole.endsWith(".") ? `${whole}0` : whole;
}

const wrap = (value: Value, precedence: number): string =>
  value[2] < precedence ? `(${value[1]})` : value[1];

function swizzle(value: Value, name: string): Value {
  const set = ["xyzw", "rgba"].find((each) =>
    [...name].every((letter) => each.includes(letter)),
  );
  const from = TYPE_NAMES[value[0]];
  if (!set || name.length > 4 || value[0] < 2) {
    return fail(`"${name}" is not a part of a ${from}`);
  }
  if ([...name].some((letter) => set.indexOf(letter) >= value[0])) {
    return fail(`a ${from} has no "${name}"`);
  }
  const normal = [...name].reduce(
    (bits, letter, at) =>
      bits | (((value[3] >> set.indexOf(letter)) & EACH) << at),
    0,
  );
  return [name.length, `${wrap(value, 3)}.${name}`, 3, normal];
}

/** A value's bits as one of `type`'s: a float is every component of it. */
const spread = (value: Value, type: number): number =>
  value[0] === 1 ? (value[3] & EACH) * ((1 << type) - 1) : value[3];

/** Every component of `type` for each input that any component has. */
const whole = (bits: number, type: number): number =>
  ((bits | (bits >> 1) | (bits >> 2) | (bits >> 3)) & EACH) * ((1 << type) - 1);

/** The bits of what a call gives. A constructor of several parts keeps each
 *  part's own; a builtin's components are made of its arguments' same ones,
 *  or (`WHOLE`) of all of them. */
function callNormal(name: string, type: number, args: Value[]): number {
  if (TYPES.has(name) && args.length > 1) {
    return args.reduceRight((bits, each) => (bits << each[0]) | each[3], 0);
  }
  const bits = args.reduce((all, each) => all | spread(each, type), 0);
  return WHOLE.test(name) ? whole(bits, type) : bits;
}

/** The type a call gives, or an error. */
function callType(name: string, args: Value[]): number {
  const types = args.map((each) => each[0]);
  const given = types.map((each) => TYPE_NAMES[each]).join(", ");
  const size = TYPES.get(name);
  if (size) {
    // A constructor: one float for every component, or exactly its parts.
    const total = types.reduce((sum, each) => sum + each, 0);
    if (total !== size && (size === 1 || given !== "float")) {
      return fail(`${name}(${given}) does not make a ${name}`);
    }
    return size;
  }
  // atan is the one builtin with two forms: atan(y_over_x) and atan(y, x).
  const builtin =
    name === "atan" && args.length === 2 ? PAIR : BUILTINS.get(name);
  if (!builtin) return fail(`"${name}" is not a function that can be called`);
  const [arity, floats, gives] = builtin;
  const wrong = (): never => fail(`${name}(${given}) is not a form of ${name}`);
  if (args.length !== arity) return wrong();
  const isFloat = (index: number): boolean => ((floats >> index) & 1) === 1;
  // The arguments that set the type agree; the others are all that type or
  // all floats.
  const type = types.find((_, index) => !isFloat(index)) ?? wrong();
  const other = types.find((_, index) => isFloat(index)) ?? type;
  const fits = types.every(
    (each, index) => each === (isFloat(index) ? other : type),
  );
  if (!fits || (other !== type && other !== 1)) return wrong();
  if (gives === 2 && type !== 3) return wrong();
  return gives === 1 ? 1 : type;
}

/**
 * Check a material's `glsl` function and return it in canonical form: the
 * same `vec3 shade(vec3 p, vec3 n, vec3 base)` (or `vec4 shade(…)`, which
 * gives a height in `w`), written from what was understood and not from the
 * source. Throws an Error that says what is wrong.
 */
export function validateGlsl(source: string, allowCoverage = false): string {
  const [text, info] = read(source);
  if (info.coverage && !allowCoverage)
    fail(
      "Surface coverage requires coverageMode blend, mask or cutout in a named shader",
    );
  return text;
}

/**
 * Whether the height (`w`) of a function `validateGlsl` returned may change
 * with `n` or with `base`, whichever of the two heads it has: false for a
 * `vec3 shade(…)`. What an `overlay` asks: its `base` is another function's
 * colour, which changes from pixel to pixel as `n` may.
 */
export const glslHeightHeld = (validated: string): boolean =>
  read(validated)[2];

/**
 * What a function `validateGlsl` returned gives, and so what drawing it
 * takes: 3 a colour (`vec3 shade(…)`); 4 a colour and a height in `w` that
 * is the same whatever `n` is, so one evaluation and `dFdx`/`dFdy` of its
 * `w` give the height's slope; 5 a height that may change with `n`, whose
 * slope is two more evaluations, at `p + dFdx(p)` and `p + dFdy(p)` with the
 * same `n` and `base`. "May": `n.x - n.x` in `w` is 5. Throws as
 * `validateGlsl` does for a text it would not return.
 */
export const glslMode = (validated: string): GlslMode =>
  read(validated)[1].mode;

/**
 * `glslMode`'s answer and the rest a renderer asks of a function
 * `validateGlsl` returned: whether it is the five-argument form
 * (`…, vec4 params, float time)`), and whether its result reads either. In
 * that form a height (`w`) that may change with `n` or with `base` is mode 5,
 * drawn with `n`, `base`, `params` and `time` held; the three-argument form
 * is as it was (only `n` makes it 5).
 */
export const glslInfo = (validated: string): GlslInfo => read(validated)[1];

/** Vertex-only function for strands. Uses the same restricted expression grammar. */
export const validateGrow = (source: string): string => read(source, "grow")[0];
export const growUsesTime = (source: string): boolean =>
  read(source, "grow")[1].time;

export const normalizeDensity = (source: string): string =>
  read(source, "densityAt")[0];
/** Select the call signature and invalidate cached fields only for time-dependent results. */
export function densityInfo(source: string): {
  extended: boolean;
  dynamic: boolean;
} {
  const [, info] = read(source, "densityAt");
  return { extended: info.arity === 6, dynamic: info.time };
}

export const normalizeDeform = (source: string): string =>
  read(source, "deform")[0];
export const deformUsesTime = (source: string): boolean =>
  read(source, "deform")[1].time;

function read(
  source: string,
  entry?: "grow" | "deform" | "densityAt",
): [text: string, info: GlslInfo, heightHeld: boolean] {
  if (typeof source !== "string") return fail("expected a string");
  if (source.length > MAX_GLSL_SOURCE) {
    return fail(`longer than ${MAX_GLSL_SOURCE} characters`);
  }
  const tokens = tokenize(source);
  let at = 0;
  let depth = 0;
  const names = new Map<string, Value>([
    ["p", [3, "p", 3, 0]],
    ["n", [3, "n", 3, 7 << N]],
    ["base", [3, "base", 3, 7 << BASE]],
  ]);

  const show = (token: string | undefined): string =>
    token === undefined ? "the end" : `"${token}"`;
  const peek = (): string | undefined => tokens[at];
  const next = (): string => tokens[at++] ?? fail("ends too soon");
  const expect = (token: string): void => {
    if (tokens[at] !== token) {
      fail(`expected "${token}" but found ${show(tokens[at])}`);
    }
    at += 1;
  };
  const nested = <T>(read: () => T): T => {
    if (++depth > MAX_DEPTH) fail("nested too deep");
    const value = read();
    depth -= 1;
    return value;
  };

  const primary = (): Value => {
    const token = next();
    if (token === "(") {
      const value = nested(sum);
      expect(")");
      return value;
    }
    if (isNumber(token)) return [1, numberText(token), 3, 0];
    if (!isName(token)) return fail(`expected a value but found "${token}"`);
    if (peek() !== "(") {
      return names.get(token) ?? fail(`"${token}" is not a name here`);
    }
    at += 1;
    const args: Value[] = [];
    nested(() => {
      do {
        if (args.push(sum()) > 4) fail(`too many arguments to ${token}`);
      } while (peek() === "," && ++at);
    });
    expect(")");
    const text = `${token}(${args.map((each) => each[1]).join(", ")})`;
    const helper = density && DENSITY_HELPERS.get(token);
    if (helper) {
      const input = args[0];
      if (args.length !== 1 || !input || input[0] !== 3)
        return fail(`${token} expects one vec3 position`);
      return [helper, text, 3, whole(input[3], helper)];
    }
    const type = callType(token, args);
    return [type, text, 3, callNormal(token, type, args)];
  };

  const postfix = (): Value => {
    let value = primary();
    while (peek() === ".") {
      at += 1;
      value = swizzle(value, next());
    }
    return value;
  };

  // One minus at a time: `- -x` would be written `--x`, which is another
  // thing in GLSL. `-(-x)` says the same.
  const unary = (): Value => {
    if (peek() !== "-") return postfix();
    at += 1;
    const value = postfix();
    return [value[0], `-${wrap(value, 3)}`, 2, value[3]];
  };

  const binary = (level: number, ops: string, operand: () => Value) => {
    return (): Value => {
      let left = operand();
      for (let op = peek(); op && ops.includes(op); op = peek()) {
        at += 1;
        const right = operand();
        const [a, b] = [left[0], right[0]];
        if (a !== b && a !== 1 && b !== 1) {
          fail(`${TYPE_NAMES[a]} ${op} ${TYPE_NAMES[b]} have different sizes`);
        }
        const text = `${wrap(left, level)} ${op} ${wrap(right, level + 1)}`;
        const type = Math.max(a, b);
        left = [type, text, level, spread(left, type) | spread(right, type)];
      }
      return left;
    };
  };
  const product = binary(1, "*/", unary);
  const sum: () => Value = binary(0, "+-", product);

  // The one choice a source has in its head: what `shade` gives. A vec4 is
  // the colour and, in its fourth number, the surface's height there.
  const density = entry === "densityAt";
  const grow = entry === "grow";
  const deform = entry === "deform";
  const surface = !entry && peek() === "Surface";
  const gives = density
    ? "float"
    : surface
      ? "Surface"
      : grow || (!deform && peek() === "vec4")
        ? "vec4"
        : "vec3";
  const size = density ? 1 : gives === "vec4" ? 4 : 3;
  const prefix = density
    ? "float densityAt(vec3 p"
    : deform
      ? "vec3 deform(vec3 p, vec3 root, vec3 n"
      : grow
        ? "vec4 grow(vec3 root, vec3 n"
        : `${gives} shade(vec3 p, vec3 n, vec3 base`;
  if (density) {
    names.delete("n");
    names.delete("base");
  } else if (entry) {
    if (grow) names.delete("p");
    names.delete("base");
    names.set("root", [3, "root", 3, 0]);
  }
  tokenize(prefix).forEach(expect);
  const extendedDensity =
    density && peek() === "," && tokens[at + 1] === "vec3";
  if (extendedDensity) {
    tokenize(", vec3 uvw, vec3 size").forEach(expect);
    names.set("uvw", [3, "uvw", 3, 0]);
    names.set("size", [3, "size", 3, 0]);
  }
  // And whether it takes the material's four numbers and the scene's time:
  // both or neither. In the three-argument form the two words name nothing,
  // so a local may have them, as before.
  let arity: GlslInfo["arity"] = peek() === "," ? 5 : 3;
  if (density && arity !== 5)
    fail(
      "densityAt needs (vec3 p, vec4 params, float time) or (vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed)",
    );
  if (deform && arity !== 5) fail("deform needs six arguments");
  if (grow && arity !== 5) fail("grow needs six arguments");
  if (surface && arity !== 5)
    fail("Surface shade needs five arguments including params and time");
  if (arity === 5) {
    if (!entry && tokens[at + 3] === ")") {
      fail("shade takes 3 arguments, or 5: …, vec4 params, float time");
    }
    ", vec4 params , float time".split(" ").forEach(expect);
    names.set("params", [4, "params", 3, 15 << PARAMS]);
    names.set("time", [1, "time", 3, 1 << TIME]);
    if (deform || extendedDensity) {
      ", float seed".split(" ").forEach(expect);
      names.set("seed", [1, "seed", 3, 0]);
      arity = 6;
    } else if (!entry && gives === "vec3" && peek() === ",") {
      tokenize(", vec3 viewDir").forEach(expect);
      names.set("viewDir", [3, "viewDir", 3, 0]);
      arity = 6;
    } else if (surface && peek() === "," && tokens[at + 1] === "vec4") {
      tokenize(", vec4 stock").forEach(expect);
      names.set("stock", [4, "stock", 3, 0]);
      arity = 6;
    } else if (grow || (surface && peek() === ",")) {
      ", float layer".split(" ").forEach(expect);
      names.set("layer", [1, "layer", 3, 0]);
      if (grow) {
        ", float seed".split(" ").forEach(expect);
        names.set("seed", [1, "seed", 3, 0]);
      }
      arity = 6;
    }
  }
  ") {".split(" ").forEach(expect);
  if (density && !extendedDensity) arity = 3;
  const inputs = names.size;
  const usesStock = names.has("stock");
  const viewDir = names.has("viewDir");
  const head =
    (extendedDensity ? ", vec3 uvw, vec3 size" : "") +
    (names.has("params") ? ", vec4 params, float time" : "") +
    (viewDir ? ", vec3 viewDir" : "") +
    (names.has("stock") ? ", vec4 stock" : "") +
    (names.has("layer") ? ", float layer" : "") +
    (names.has("seed") ? ", float seed" : "");
  const body: string[] = [];
  let info: GlslInfo;
  let heightHeld = false;
  for (;;) {
    const word = next();
    if (word === "return") {
      if (surface) {
        // A single fixed constructor, only here. User expressions cannot
        // declare structures or use the result as a general-purpose value.
        expect("Surface");
        expect("(");
        const channels = [
          "color",
          "height",
          "emission",
          "roughness",
          "metallicity",
          "coverage",
        ];
        let inputsUsed = 0;
        let coverage = false;
        const values = channels.map((channel, i) => {
          if (i) expect(",");
          const value = sum();
          const type = i === 0 || i === 2 ? 3 : 1;
          if (value[0] !== type)
            fail(
              "Surface " +
                channel +
                " expects " +
                TYPE_NAMES[type] +
                ", got " +
                TYPE_NAMES[value[0]],
            );
          if (i === 5) coverage = Number(value[1]) !== 1;
          if (i === 1) heightHeld = any(value[3], N) || any(value[3], BASE);
          inputsUsed |= value[3];
          return value[1];
        });
        expect(")");
        expect(";");
        body.push("return Surface(" + values.join(", ") + ");");
        info = {
          surface: true,
          ...(usesStock ? { stock: true as const } : {}),
          ...(coverage ? { coverage: true as const } : {}),
          mode: heightHeld ? 5 : 4,
          arity,
          time: any(inputsUsed, TIME),
          params: any(inputsUsed, PARAMS),
        };
        break;
      }
      const value = sum();
      expect(";");
      if (value[0] !== size) {
        fail(`returns a ${TYPE_NAMES[value[0]]}, not a ${gives}`);
      }
      body.push(`return ${value[1]};`);
      const bits = value[3];
      // The height's own inputs: `n` alone as it was, and in the form with
      // five arguments `base` too.
      const held = (8 << N) | (arity === 5 ? 8 << BASE : 0);
      info = {
        ...(viewDir ? { viewDir: true as const } : {}),
        mode: size === 3 ? 3 : bits & held ? 5 : 4,
        arity,
        time: any(bits, TIME),
        params: any(bits, PARAMS),
      };
      heightHeld = size === 4 && (bits & ((8 << N) | (8 << BASE))) !== 0;
      break;
    }
    const type = TYPES.get(word);
    if (!type) fail(`expected a local or "return" but found "${word}"`);
    const name = next();
    if (
      (entry && name === entry) ||
      !isName(name) ||
      RESERVED.test(name) ||
      BUILTINS.has(name)
    ) {
      fail(`"${name}" can not name a local`);
    }
    if (names.has(name)) fail(`"${name}" is already defined`);
    if (names.size - inputs >= MAX_LOCALS) {
      fail(`more than ${MAX_LOCALS} locals`);
    }
    expect("=");
    const value = sum();
    expect(";");
    if (value[0] !== type) {
      fail(`${word} ${name} is given a ${TYPE_NAMES[value[0]]}`);
    }
    // Named after its value is read, so it can not be part of it.
    const local = `shade_l${names.size - inputs}`;
    names.set(name, [value[0], local, 3, value[3]]);
    body.push(`${word} ${local} = ${value[1]};`);
  }
  expect("}");
  if (at < tokens.length) fail(`unexpected ${show(tokens[at])} after "}"`);

  const text = `${prefix}${head}) { ${body.join(" ")} }`;
  if (text.length > MAX_GLSL_SOURCE) {
    return fail(`longer than ${MAX_GLSL_SOURCE} characters`);
  }
  return [text, info, heightHeld];
}

// CPU consumers use the same validated, renamed tokens as the GPU.
export const shadeTokens = (source: string) =>
  tokenize(validateGlsl(source, true));

/** Validated, canonical density expression for WebGPU lowering. */
export const densityTokens = (source: string) =>
  tokenize(normalizeDensity(source));
export const deformTokens = (source: string) =>
  tokenize(normalizeDeform(source));
