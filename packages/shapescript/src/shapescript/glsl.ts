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

// Words a local can not be called. Locals are renamed, so this is for the
// author (a clear error), not for safety.
const RESERVED =
  /^(return|if|else|for|while|do|break|continue|discard|switch|case|default|in|out|inout|const|uniform|varying|attribute|struct|void|bool|int|uint|float|true|false|precision|highp|mediump|lowp|[biu]?vec[234]|mat[234]|sampler\w*|shade|gl_\w*)$|__/;

// The builtins whose every component is made of all of their arguments'.
const WHOLE = /^(normalize|reflect|cross|length|dot|distance)$/;

/** [type as a count of components, text, precedence: 0 sum, 1 product,
 *  2 negation, 3 anything that needs no parentheses, and which of its
 *  components may change with `n`: a bit each, x first]. */
type Value = readonly [
  type: number,
  text: string,
  precedence: number,
  normal: number,
];

/** What `glslMode` answers. */
export type GlslMode = 3 | 4 | 5;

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
      bits | (((value[3] >> set.indexOf(letter)) & 1) << at),
    0,
  );
  return [name.length, `${wrap(value, 3)}.${name}`, 3, normal];
}

/** A value's bits as one of `type`'s: a float is every component of it. */
const spread = (value: Value, type: number): number =>
  value[0] === 1 && value[3] ? (1 << type) - 1 : value[3];

/** The bits of what a call gives. A constructor of several parts keeps each
 *  part's own; a builtin's components are made of its arguments' same ones,
 *  or (`WHOLE`) of all of them. */
function callNormal(name: string, type: number, args: Value[]): number {
  if (TYPES.has(name) && args.length > 1) {
    return args.reduceRight((bits, each) => (bits << each[0]) | each[3], 0);
  }
  const bits = args.reduce((all, each) => all | spread(each, type), 0);
  return bits && WHOLE.test(name) ? (1 << type) - 1 : bits;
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
export const validateGlsl = (source: string): string => read(source)[0];

/**
 * What a function `validateGlsl` returned gives, and so what drawing it
 * takes: 3 a colour (`vec3 shade(…)`); 4 a colour and a height in `w` that
 * is the same whatever `n` is, so one evaluation and `dFdx`/`dFdy` of its
 * `w` give the height's slope; 5 a height that may change with `n`, whose
 * slope is two more evaluations, at `p + dFdx(p)` and `p + dFdy(p)` with the
 * same `n` and `base`. "May": `n.x - n.x` in `w` is 5. Throws as
 * `validateGlsl` does for a text it would not return.
 */
export const glslMode = (validated: string): GlslMode => read(validated)[1];

function read(source: string): [text: string, mode: GlslMode] {
  if (typeof source !== "string") return fail("expected a string");
  if (source.length > MAX_GLSL_SOURCE) {
    return fail(`longer than ${MAX_GLSL_SOURCE} characters`);
  }
  const tokens = tokenize(source);
  let at = 0;
  let depth = 0;
  const names = new Map<string, Value>(
    ["p", "n", "base"].map((name) => [
      name,
      [3, name, 3, name === "n" ? 7 : 0],
    ]),
  );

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
  const gives = peek() === "vec4" ? "vec4" : "vec3";
  const size = gives === "vec4" ? 4 : 3;
  `${gives} shade ( vec3 p , vec3 n , vec3 base ) {`.split(" ").forEach(expect);
  const body: string[] = [];
  let mode: GlslMode = 3;
  for (;;) {
    const head = next();
    if (head === "return") {
      const value = sum();
      expect(";");
      if (value[0] !== size) {
        fail(`returns a ${TYPE_NAMES[value[0]]}, not a ${gives}`);
      }
      body.push(`return ${value[1]};`);
      if (size === 4) mode = value[3] & 8 ? 5 : 4;
      break;
    }
    const type = TYPES.get(head);
    if (!type) fail(`expected a local or "return" but found "${head}"`);
    const name = next();
    if (!isName(name) || RESERVED.test(name) || BUILTINS.has(name)) {
      fail(`"${name}" can not name a local`);
    }
    if (names.has(name)) fail(`"${name}" is already defined`);
    if (names.size - 3 >= MAX_LOCALS) fail(`more than ${MAX_LOCALS} locals`);
    expect("=");
    const value = sum();
    expect(";");
    if (value[0] !== type) {
      fail(`${head} ${name} is given a ${TYPE_NAMES[value[0]]}`);
    }
    // Named after its value is read, so it can not be part of it.
    const local = `shade_l${names.size - 3}`;
    names.set(name, [value[0], local, 3, value[3]]);
    body.push(`${head} ${local} = ${value[1]};`);
  }
  expect("}");
  if (at < tokens.length) fail(`unexpected ${show(tokens[at])} after "}"`);

  const text = `${gives} shade(vec3 p, vec3 n, vec3 base) { ${body.join(" ")} }`;
  if (text.length > MAX_GLSL_SOURCE) {
    return fail(`longer than ${MAX_GLSL_SOURCE} characters`);
  }
  return [text, mode];
}
