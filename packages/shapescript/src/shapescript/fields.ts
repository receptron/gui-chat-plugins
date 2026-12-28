import { NOISE_CELL, noiseValueAt } from "./noise";
import type { Survey } from "./survey";

export type FieldPoint = {
  x: number;
  z: number;
  elevation: number;
  slope: number;
};
type Values = Record<string, number>;
type Term = (values: Values) => number;

const binary: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  min: Math.min,
  max: Math.max,
};

export function fieldNumber(value: unknown, name: string) {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw Error("Expected a finite number for " + name);
  return value;
}

// Topologically order once. Shared terms run once per point even when the
// recipe fans out. No user code is compiled or executed.
export function compileFields(fields: unknown, useCanopy = false) {
  const inputs = [
    "x",
    "z",
    "elevation",
    "slope",
    ...(useCanopy ? ["canopy"] : []),
  ];
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    throw Error("Expected a fields object");
  const nodes = new Map(Object.entries(fields));
  if (!nodes.size || nodes.size > 64) throw Error("Use 1..64 fields");
  for (const name of nodes.keys())
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,47}$/.test(name) || inputs.includes(name))
      throw Error("Invalid field name " + name);
  const visiting = new Set<string>();
  const ordered = new Map<string, Term>();
  let terms = 0;
  function visit(name: string) {
    if (ordered.has(name) || inputs.includes(name)) return;
    if (!nodes.has(name)) throw Error("Unknown field " + name);
    if (visiting.has(name)) throw Error("Cyclic field dependency at " + name);
    visiting.add(name);
    const evaluate = term(nodes.get(name), name, 0);
    ordered.set(name, evaluate);
    visiting.delete(name);
  }
  function term(expression: unknown, name: string, depth: number): Term {
    if (++terms > 512 || depth > 24)
      throw Error("Field expression budget exceeded at " + name);
    if (typeof expression === "number") {
      const value = fieldNumber(expression, name);
      return () => value;
    }
    if (typeof expression === "string") {
      visit(expression);
      return (v) => fieldNumber(v[expression], expression);
    }
    if (!Array.isArray(expression) || typeof expression[0] !== "string")
      throw Error("Invalid expression for " + name);
    const [op, a, b, c] = expression;
    if (op === "noise" && expression.length === 3) {
      const period = fieldNumber(a, name),
        seed = fieldNumber(b, name);
      if (period < 0.001 || period > 1e7)
        throw Error("Noise period outside .001..10000000 for " + name);
      const noise = { scale: period / NOISE_CELL, seed };
      return (v) =>
        noiseValueAt(noise, [fieldNumber(v.x, "x"), 0, fieldNumber(v.z, "z")]);
    }
    if (expression.length === 3 && Object.hasOwn(binary, op)) {
      const apply = binary[op] as (a: number, b: number) => number,
        left = term(a, name, depth + 1),
        right = term(b, name, depth + 1);
      return (v) => fieldNumber(apply(left(v), right(v)), name);
    }
    if (expression.length === 4 && op === "smoothstep") {
      const lo = term(a, name, depth + 1),
        hi = term(b, name, depth + 1),
        value = term(c, name, depth + 1);
      return (v) => {
        const start = lo(v),
          end = hi(v);
        if (end <= start)
          throw Error("smoothstep needs increasing bounds for " + name);
        const u = Math.max(0, Math.min(1, (value(v) - start) / (end - start)));
        return fieldNumber(u * u * (3 - 2 * u), name);
      };
    }
    throw Error(
      "Unknown operator or wrong argument count in " + name + ": " + op,
    );
  }
  for (const name of nodes.keys()) visit(name);
  return (point: FieldPoint & { canopy?: number }) => {
    const result: Values = { ...point };
    for (const input of inputs) fieldNumber(result[input], input);
    if (point.slope < 0 || point.slope > 180)
      throw Error("Expected slope in degrees from 0 to 180");
    for (const [name, evaluate] of ordered) result[name] = evaluate(result);
    return result;
  };
}

// Use survey coordinates, never tile-local edges. One-sided differences at
// the survey boundary prevent a clamped height outside it halving the slope.
export function surveyPoint(
  s: Survey,
  x: number,
  z: number,
  datum = 0,
  step = 0.5,
): FieldPoint {
  const width = fieldNumber(s.grid.size[0], "width") / 2,
    depth = fieldNumber(s.grid.size[1], "depth") / 2;
  if (Math.abs(x) > width || Math.abs(z) > depth)
    throw Error("Field point outside terrain extent");
  if (!Number.isFinite(step) || step <= 0)
    throw Error("Slope step must be positive");
  const l = Math.max(-width, x - step),
    r = Math.min(width, x + step),
    t = Math.max(-depth, z - step),
    b = Math.min(depth, z + step);
  const dx = (s.elevation(r, z) - s.elevation(l, z)) / (r - l);
  const dz = (s.elevation(x, b) - s.elevation(x, t)) / (b - t);
  return {
    x,
    z,
    elevation: s.elevation(x, z) - datum,
    slope: (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI,
  };
}
