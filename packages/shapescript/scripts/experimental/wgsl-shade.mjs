// Validated colour, height and Surface functions. Input is always checked by the
// production validator before lowering. No arbitrary shader text is spliced.
import {
  shadeTokens,
  densityTokens,
  deformTokens,
  validateGrow,
} from "../../src/shapescript/glsl.ts";

const type = (n) => (n === 1 ? "f32" : `vec${n}f`);
const as = (v, n) => (v.n === n ? v.code : `${type(n)}(${v.code})`);

export function shadeWGSL(source) {
  return lower(shadeTokens(source));
}
export function densityWGSL(source) {
  return lower(densityTokens(source));
}
export function deformWGSL(source) {
  return lower(deformTokens(source));
}
export function growWGSL(source) {
  // Only split the canonical form. Its numbers always have a decimal
  // point, so a separate dot is unambiguously a swizzle.
  return lower(validateGrow(source).match(/\d+\.\d+|\w+|\S/g));
}
function lower(tokens) {
  const surface = tokens[0] === "Surface";
  const names = new Map();
  const args = [];
  const body = [];
  let i = 3; // vec3 shade (
  const take = () => tokens[i++];
  const eat = (token) => tokens[i] === token && ++i;
  function expect(token) {
    if (!eat(token)) throw Error("WGSL probe expected " + token);
  }
  function width(name) {
    if (name === "float") return 1;
    if (/^vec[234]$/.test(name)) return Number(name[3]);
    throw Error("WGSL probe unsupported type " + name);
  }
  do {
    const n = width(take());
    const code = take();
    names.set(code, { n, code });
    args.push(code + ": " + type(n));
  } while (eat(","));
  expect(")");
  expect("{");
  // Bind each intermediate once. In particular, a chain of GLSL mod calls
  // cannot grow exponentially when translated to floor-based arithmetic.
  function bind(n, text) {
    const code = "v" + body.length;
    body.push(`let ${code}: ${type(n)} = ${text};`);
    return { n, code };
  }
  function call(name, values) {
    if (/^vec[234]$|^float$/.test(name)) {
      const n = width(name);
      return bind(
        n,
        type(n) + "(" + values.map((v) => v.code).join(", ") + ")",
      );
    }
    const n = Math.max(...values.map((v) => v.n));
    const args = values.map((v) => as(v, n));
    const [a, b] = args;
    if (name === "mod") return bind(n, `${a} - ${b} * floor(${a} / ${b})`);
    if (n === 1) {
      if (name === "dot") return bind(1, a + " * " + b);
      if (name === "normalize") return bind(1, "sign(" + a + ")");
      if (name === "reflect") return bind(1, `${a} - 2.0 * ${b} * ${a} * ${b}`);
    }
    if (name === "inversesqrt") name = "inverseSqrt";
    if (name === "atan" && b) name = "atan2";
    const size = [
      "length",
      "distance",
      "dot",
      "noise3D",
      "fbm",
      "worley3D",
      "turbulence",
      "ridgeNoise",
    ].includes(name)
      ? 1
      : n;
    return bind(size, name + "(" + args.join(", ") + ")");
  }
  function expression(level = 0) {
    let v;
    const token = take();
    if (token === "-") {
      const x = expression(3);
      v = bind(x.n, "-" + x.code);
    } else if (token === "(") {
      v = expression();
      expect(")");
    } else if (eat("(")) {
      const values = [];
      do {
        values.push(expression());
      } while (eat(","));
      expect(")");
      v = call(token, values);
    } else if (names.has(token)) v = names.get(token);
    else if (/^\d+\.\d+$/.test(token)) v = { n: 1, code: token + "f" };
    else throw Error("WGSL probe unsupported token " + token);
    while (eat(".")) {
      const parts = take();
      v = bind(parts.length, v.code + "." + parts);
    }
    for (;;) {
      const op = tokens[i];
      const prec =
        op === "+" || op === "-" ? 1 : op === "*" || op === "/" ? 2 : 0;
      if (prec <= level) return v;
      i++;
      const right = expression(prec);
      const n = Math.max(v.n, right.n);
      v = bind(n, as(v, n) + " " + op + " " + as(right, n));
    }
  }
  while (!eat("return")) {
    width(take());
    const name = take();
    expect("=");
    names.set(name, expression());
    expect(";");
  }
  // TSL supports matrix returns from native WGSL. Pack all six channels
  // into one value so their local computations stay shared.
  let result;
  if (surface) {
    expect("Surface");
    expect("(");
    const channels = [];
    do {
      channels.push(expression().code);
    } while (eat(","));
    expect(")");
    const [colour, height, emission, rough, metal, coverage] = channels;
    result = `mat4x4f(vec4f(${colour},${height}), vec4f(${emission},${rough}), vec4f(${metal},${coverage},0,0), vec4f(0))`;
  } else result = expression().code;
  expect(";");
  expect("}");
  body.push("return " + result + ";");
  return `fn ${tokens[1]}(${args.join(", ")}) -> ${surface ? "mat4x4f" : tokens[0] === "float" ? "f32" : tokens[0] + "f"} {\n  ${body.join("\n  ")}\n}`;
}
