// Compile validated straight-line expressions into a bounded list of numeric
// operations. No eval, generated JavaScript, dynamic property access or GPU.
import { shadeTokens } from "./glsl";

type Vec = readonly number[];
type Op = (a: number, b: number, c: number) => number;
const unit = (v: number) => Math.min(1, Math.max(0, v));
const ops: Record<string, Op> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  exp: Math.exp,
  log: Math.log,
  exp2: (x) => 2 ** x,
  log2: Math.log2,
  sqrt: Math.sqrt,
  inversesqrt: (x) => 1 / Math.sqrt(x),
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  fract: (x) => x - Math.floor(x),
  radians: (x) => (x * Math.PI) / 180,
  degrees: (x) => (x * 180) / Math.PI,
  pow: Math.pow,
  // Round before floor, or e.g. 1 / float(0.1) wraps one period too late.
  mod: (a, b) => a - b * Math.floor(Math.fround(a / b)),
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  step: (edge, x) => (x < edge ? 0 : 1),
  clamp: (x, a, b) => Math.min(Math.max(x, a), b),
  mix: (a, b, x) => a * (1 - x) + b * x,
  smoothstep: (a, b, x) => {
    const t = unit((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
};
function compile(source: string) {
  const tokens = shadeTokens(source);
  let at = tokens.indexOf("{") + 1;
  const take = () => tokens[at++] ?? "";
  const eat = (t: string) => tokens[at] === t && ++at;
  const expect = (t: string) => {
    if (!eat(t)) throw Error("CPU shader expected " + t);
  };
  const actions: (() => void)[] = [];
  const names = new Map<string, number[]>();
  const input = (name: string, n: number) => {
    const v = new Array<number>(n).fill(0);
    names.set(name, v);
    return v;
  };
  const p = input("p", 3),
    n = input("n", 3),
    base = input("base", 3),
    params = input("params", 4),
    time = input("time", 1);
  const viewDir = input("viewDir", 3);
  const layer = input("layer", 1);
  const stock = input("stock", 4);
  function vector(length: number, calc: (i: number) => number) {
    const dst = new Array<number>(length).fill(0);
    actions.push(() => {
      for (let i = 0; i < length; i++) dst[i] = Math.fround(calc(i));
    });
    return dst;
  }
  function call(name: string, args: number[][]) {
    const [a = [], b = [], c = []] = args;
    const x = (i: number) => a[i % a.length] ?? 0,
      y = (i: number) => b[i % b.length] ?? 0;
    if (name.startsWith("vec") || name === "Surface") {
      const slots = args.flatMap((v) => v.map((_, i) => () => v[i] ?? 0));
      return vector(
        name === "Surface" ? slots.length : Number(name[3]),
        (i) => slots[i % slots.length]?.() ?? 0,
      );
    }
    const dot = () => a.reduce((s, v, i) => s + v * y(i), 0);
    switch (name) {
      case "dot":
        return vector(1, dot);
      case "length":
        return vector(1, () => Math.hypot(...a));
      case "distance":
        return vector(1, () =>
          Math.sqrt(a.reduce((s, v, i) => s + (v - y(i)) ** 2, 0)),
        );
      case "reflect":
        return vector(a.length, (i) => x(i) - 2 * dot() * y(i));
      case "normalize":
        return vector(a.length, (i) => x(i) / Math.hypot(...a));
      case "cross":
        return vector(3, (i) => x(i + 1) * y(i + 2) - x(i + 2) * y(i + 1));
    }
    if (name === "float") return a;
    const op = name === "atan" && args.length === 2 ? Math.atan2 : ops[name];
    if (!op) throw Error("Unsupported CPU operation " + name);
    return vector(Math.max(a.length, b.length, c.length), (i) =>
      op(x(i), y(i), c[i % c.length] ?? 0),
    );
  }
  function expression(level = 0): number[] {
    let value: number[];
    const token = take();
    if (token === "-") {
      const operand = expression(3);
      value = vector(operand.length, (i) => -(operand[i] ?? 0));
    } else if (token === "(") {
      value = expression();
      expect(")");
    } else if (eat("(")) {
      const args: number[][] = [];
      do {
        args.push(expression());
      } while (eat(","));
      expect(")");
      value = call(token, args);
    } else value = names.get(token) ?? [Math.fround(Number(token))];
    while (eat(".")) {
      const v = value,
        indices = [...take()].map((c) => "xyzwrgba".indexOf(c) % 4);
      value = vector(indices.length, (i) => v[indices[i] ?? 0] ?? 0);
    }
    for (;;) {
      const op = tokens[at] ?? "";
      const prec =
        op === "+" || op === "-" ? 1 : op === "*" || op === "/" ? 2 : 0;
      if (prec <= level) return value;
      at++;
      value = call(op, [value, expression(prec)]);
    }
  }
  const locals = new Map<string, Vec>();
  while (!eat("return")) {
    take();
    const name = take();
    expect("=");
    const value = expression();
    names.set(name, value);
    locals.set(name, value);
    expect(";");
  }
  const result = expression();
  expect(";");
  expect("}");
  const copy = (dest: number[], src: Vec) => {
    for (let i = 0; i < dest.length; i++) dest[i] = Math.fround(src[i] ?? 0);
  };
  return (
    pos: Vec,
    normal: Vec,
    color: Vec,
    controls: Vec,
    seconds: number,
    block: Vec,
    trace?: Record<string, Vec>,
    depth = 0,
    eye: Vec = normal,
  ) => {
    copy(viewDir, eye);
    copy(stock, block);
    copy(p, pos);
    copy(n, normal);
    copy(base, color);
    copy(params, controls);
    time[0] = Math.fround(seconds);
    layer[0] = Math.fround(depth);
    for (const run of actions) run();
    if (trace) {
      for (const [name, value] of locals) trace[name] = value.slice();
      trace.return = result.slice();
    }
    const finite = (i: number, fallback = 0) =>
      Number.isFinite(result[i]) ? Number(result[i]) : fallback;
    // Match GLSL_CLAMP in glslMaterial: positive infinity saturates, NaN is black.
    const rgb = (x = 0) => (x > 0 ? Math.min(x, 1) : 0);
    return {
      color: [rgb(result[0]), rgb(result[1]), rgb(result[2])],
      height: finite(3),
      ...(result.length === 10
        ? {
            emission: [4, 5, 6].map((i) => Math.max(0, finite(i))),
            roughness: unit(finite(7, 0.5)),
            metallicity: unit(finite(8)),
            coverage: unit(finite(9)),
          }
        : {}),
    };
  };
}
const programs = new Map<string, ReturnType<typeof compile>>();
export function evaluateShade(
  source: string,
  p: Vec,
  n: Vec,
  base: Vec,
  params: Vec,
  time: number,
  stock: Vec = [],
  trace?: Record<string, Vec>,
  layer = 0,
  // Camera-free probes and texture bakes sample along the surface normal.
  viewDir: Vec = n,
) {
  let program = programs.get(source);
  if (!program) {
    program = compile(source);
    if (programs.size >= 64)
      programs.delete(programs.keys().next().value ?? "");
    programs.set(source, program);
  }
  return program(p, n, base, params, time, stock, trace, layer, viewDir);
}
