// `vec4 shade(vec3 p, vec3 n, vec3 base)`: a function that gives a height in
// `w` beside its colour, and `glslMode`, which says what drawing it takes.
// What is checked: that a vec3 function is written as it always was, what a
// vec4 one is written as, which mode each is (whether `n` is in `w`, followed
// a component at a time through locals, swizzles, constructors, operators
// and builtins), that the mode is the canonical text's own, what is refused
// (with what was expected and what was found, and on which line of a
// script), and that the limits are the ones a vec3 function has.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_GLSL_SOURCE,
  glslMode,
  validateGlsl,
} from "../src/shapescript/glsl";
import { parseShapeScript } from "../src/shapescript/parser";
import { ParseError } from "../src/shapescript/types";

const ARGS = "(vec3 p, vec3 n, vec3 base)";
/** A vec4 function that returns `expr`, after `locals`. */
const fn4 = (expr: string, locals = ""): string =>
  `vec4 shade${ARGS} { ${locals} return ${expr}; }`;
/** The mode of a vec4 function whose height is `w`, after `locals`. */
const modeOf = (w: string, locals = ""): number =>
  glslMode(validateGlsl(fn4(`vec4(base, ${w})`, locals)));
const refuses = (source: string, message: RegExp): void => {
  assert.throws(
    () => validateGlsl(source),
    (error: unknown) =>
      error instanceof Error &&
      error.message.startsWith("glsl: ") &&
      message.test(error.message),
    source.slice(0, 120),
  );
};

const SINE =
  "vec4 shade(vec3 p,vec3 n,vec3 base){ float h=.002*sin(120.0*p.x); return vec4(base,h); }";

// A whole material of a user's: leather, its grain and folds a height.
const LEATHER = `vec4 shade(vec3 p, vec3 n, vec3 base) {
  vec3 t = vec3(p.x-.46*p.y,p.y-.43*p.x,.57*p.x+.76*p.y);
  vec3 a = sin(21.0*p+sin(31.0*p.zxy+11.0*p.yzx));
  vec3 b = sin(121.0*p+1.4*sin(159.0*p.zxy+27.0*p.yzx)+a);
  vec3 g = fract(t*vec3(27.0,38.0,31.0)+.57*a+.127*b);
  vec3 e = min(g,1.0-g);
  float r = min(min(e.x,e.y),e.z);
  float grain = 1.0-smoothstep(0.0,.14,r);
  float w = p.y-.61*p.x+.032*sin(6.0*p.x+4.0*p.z)+.012*a.x;
  float fold = 1.0-smoothstep(.0,.032,abs(fract(1.57*w+.39)-.5));
  vec3 dye = base*(1.0+.06*a.x-.12*grain-.18*fold);
  float height = -.00085*grain-.0024*fold;
  return vec4(dye,height);
 }`;

describe("glsl height: what is written", () => {
  it("the sine sample, with its local renamed", () => {
    assert.equal(
      validateGlsl(SINE),
      "vec4 shade(vec3 p, vec3 n, vec3 base) { float shade_l0 = 0.002 * sin(120.0 * p.x); return vec4(base, shade_l0); }",
    );
    assert.equal(glslMode(validateGlsl(SINE)), 4);
  });

  it("a vec3 function as it always was, and mode 3", () => {
    const text = validateGlsl(
      "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }",
    );
    assert.equal(
      text,
      "vec3 shade(vec3 p, vec3 n, vec3 base) { float shade_l0 = sin(p.x * 6.0); return base * (0.5 + 0.5 * shade_l0); }",
    );
    assert.equal(glslMode(text), 3);
    // Whatever `n` is in: a vec3 has no height.
    assert.equal(
      glslMode(validateGlsl(`vec3 shade${ARGS} { return n * dot(n, p); }`)),
      3,
    );
  });

  it("a whole material: in the limits, a fixed point, and mode 4", () => {
    const text = validateGlsl(LEATHER);
    assert.ok(text.length <= MAX_GLSL_SOURCE);
    assert.ok(text.endsWith("return vec4(shade_l9, shade_l10); }"), text);
    assert.equal(validateGlsl(text), text);
    assert.equal(glslMode(text), 4);
  });

  it("is a fixed point, and the mode is the canonical text's own", () => {
    for (const [source, mode] of [
      [SINE, 4],
      [fn4("vec4(n, h)", "float h = p.x;"), 4],
      [fn4("vec4(base, h)", "float h = n.x;"), 5],
      [fn4("vec4(base * n.y, 0)"), 4],
      [fn4("vec4(1) * n.z"), 5],
    ] as const) {
      const text = validateGlsl(source);
      assert.equal(validateGlsl(text), text, source);
      assert.equal(glslMode(text), mode, source);
    }
  });

  it("a mode is of a validated text only", () => {
    assert.throws(() => glslMode("vec4 shade() {}"), /^Error: glsl: /);
    assert.throws(() => glslMode(""), /^Error: glsl: /);
  });
});

describe("glsl height: whether n is in w", () => {
  it("n in the colour alone is one evaluation", () => {
    assert.equal(
      glslMode(validateGlsl(fn4("vec4(n, h)", "float h = p.x;"))),
      4,
    );
    assert.equal(glslMode(validateGlsl(fn4("vec4(n, 0.001)"))), 4);
    assert.equal(
      glslMode(
        validateGlsl(
          fn4(
            "vec4(c, h)",
            "float l = max(dot(n, vec3(0, 1, 0)), 0); vec3 c = base * l; float h = .01 * sin(p.y);",
          ),
        ),
      ),
      4,
    );
  });

  it("p, base and numbers are not n", () => {
    for (const w of ["0", "p.x", "base.r * .01", "length(p) - dot(p, base)"]) {
      assert.equal(modeOf(w), 4, w);
    }
  });

  it("n in w, straight or through locals", () => {
    assert.equal(modeOf("n.x"), 5);
    assert.equal(modeOf("h", "float h = n.y * .01;"), 5);
    assert.equal(
      modeOf("c", "vec3 a = n; vec3 b = a + p; float c = b.z; float d = p.x;"),
      5,
    );
    assert.equal(modeOf("d", "vec3 a = n; float c = a.z; float d = p.x;"), 4);
  });

  it("is not reasoned about: n that cancels is still n", () => {
    for (const w of ["n.x - n.x", "n.x * 0", "p.x + 0 * length(n)"]) {
      assert.equal(modeOf(w), 5, w);
    }
  });

  it("a swizzle takes the components it names", () => {
    const locals = "vec4 v = vec4(p.x, n.y, base.z, n.x);";
    for (const [part, mode] of [
      ["x", 4],
      ["y", 5],
      ["z", 4],
      ["w", 5],
      ["b", 4],
      ["a", 5],
    ] as const) {
      assert.equal(modeOf(`v.${part}`, locals), mode, part);
    }
    assert.equal(modeOf("v.xzzx.y", locals), 4);
    assert.equal(modeOf("v.xzyx.z", locals), 5);
    assert.equal(modeOf("length(v.xz)", locals), 4);
    assert.equal(modeOf("length(v.zy)", locals), 5);
    // The return's own swizzle: `w` is the vector's first here.
    assert.equal(glslMode(validateGlsl(fn4("v.wzyx", locals))), 4);
    assert.equal(glslMode(validateGlsl(fn4("v.xzwy", locals))), 5);
  });

  it("a constructor keeps each part's own", () => {
    const mode = (expr: string, locals = ""): number =>
      glslMode(validateGlsl(fn4(expr, locals)));
    assert.equal(mode("vec4(n.x, p.yz, 0)"), 4);
    assert.equal(mode("vec4(p.x, vec2(p.y, n.z), 0)"), 4);
    assert.equal(mode("vec4(p.xy, vec2(0, n.z))"), 5);
    assert.equal(mode("vec4(vec2(n.z, 0), p.xy)"), 4);
    assert.equal(mode("vec4(p, n.x)"), 5);
    // One float is every component; one vector is itself.
    assert.equal(mode("vec4(n.x)"), 5);
    assert.equal(mode("vec4(p.x)"), 4);
    assert.equal(mode("vec4(vec4(n, 0))"), 4);
    assert.equal(mode("vec4(base, float(n.x))"), 5);
    assert.equal(mode("vec4(base, float(p.x))"), 4);
  });

  it("an operator is component by component, a float all of them", () => {
    const mode = (expr: string): number => glslMode(validateGlsl(fn4(expr)));
    assert.equal(mode("vec4(n, 0) + vec4(p, p.x)"), 4);
    assert.equal(mode("vec4(p, 0) - vec4(p, n.x)"), 5);
    assert.equal(mode("-vec4(n, 0) * vec4(base, 2) / vec4(n, 3)"), 4);
    assert.equal(mode("-vec4(p, n.x)"), 5);
    assert.equal(mode("vec4(p, 0) * n.x"), 5);
    assert.equal(mode("n.x / vec4(p, 1)"), 5);
    assert.equal(mode("vec4(n, 0) * p.x"), 4);
    assert.equal(mode("(vec4(n, 0) + 1).wwww"), 4);
  });

  it("a builtin is component by component, or all of its arguments", () => {
    const mode = (expr: string): number => glslMode(validateGlsl(fn4(expr)));
    const flat = "vec4(n, 0)";
    for (const expr of [
      `sin(${flat})`,
      `abs(fract(${flat}))`,
      `pow(${flat}, vec4(p, 2))`,
      `atan(${flat}, vec4(1))`,
      `min(${flat}, p.x)`,
      `mix(${flat}, vec4(base, 1), p.x)`,
      `clamp(${flat}, 0, 1)`,
      `smoothstep(0, 1, ${flat})`,
      `step(p.x, ${flat})`,
    ]) {
      assert.equal(mode(expr), 4, expr);
    }
    for (const expr of [
      `max(${flat}, n.x)`,
      `mix(${flat}, vec4(base, 1), n.x)`,
      `clamp(vec4(p, 0), n.y, 1)`,
      `step(n.x, vec4(p, 0))`,
      `mod(vec4(p, 0), vec4(p, n.z))`,
      // Every component of these is made of all of their arguments'.
      `normalize(${flat})`,
      `reflect(vec4(p, 1), ${flat})`,
      `vec4(base, length(n))`,
      `vec4(base, dot(p, n))`,
      `vec4(base, distance(p.xy, n.xy))`,
      `vec4(base, cross(p, n).x)`,
      `vec4(base, normalize(vec3(n.x, p.yz)).z)`,
    ]) {
      assert.equal(mode(expr), 5, expr);
    }
    assert.equal(mode("vec4(cross(n, p), length(p))"), 4);
    assert.equal(mode("vec4(normalize(n), dot(p, base))"), 4);
  });
});

describe("glsl height: what is refused", () => {
  it("a return that is not what the head says, by both names", () => {
    refuses(fn4("base"), /^glsl: returns a vec3, not a vec4$/);
    refuses(fn4("p.x"), /^glsl: returns a float, not a vec4$/);
    refuses(fn4("vec4(base, 0).xy"), /^glsl: returns a vec2, not a vec4$/);
    refuses(
      `vec3 shade${ARGS} { return vec4(base, 0); }`,
      /^glsl: returns a vec4, not a vec3$/,
    );
  });

  it("a vec4 that is not made of four numbers", () => {
    refuses(fn4("vec4(base)"), /^glsl: vec4\(vec3\) does not make a vec4$/);
    refuses(
      fn4("vec4(base, p.xy)"),
      /^glsl: vec4\(vec3, vec2\) does not make a vec4$/,
    );
    refuses(
      fn4("vec4(base, 0) + base"),
      /^glsl: vec4 \+ vec3 have different sizes$/,
    );
    refuses(
      fn4("vec4(base, h)", "float h = p.xy;"),
      /^glsl: float h is given a vec2$/,
    );
    refuses(fn4("vec4(base, 0).q"), /"q" is not a part of a vec4/);
    refuses(fn4("vec4(base.xyzw)"), /a vec3 has no "xyzw"/);
  });

  it("another head: no other type, name or arguments", () => {
    for (const [head, message] of [
      [`float shade${ARGS}`, /^glsl: expected "vec3" but found "float"$/],
      [`vec2 shade${ARGS}`, /^glsl: expected "vec3" but found "vec2"$/],
      [`void shade${ARGS}`, /^glsl: expected "vec3" but found "void"$/],
      [`vec4 height${ARGS}`, /^glsl: expected "shade" but found "height"$/],
      [
        "vec4 shade(vec3 p, vec3 n, vec4 base)",
        /^glsl: expected "vec3" but found "vec4"$/,
      ],
      ["vec4 shade(vec3 p, vec3 n)", /^glsl: expected "," but found "\)"$/],
    ] as const) {
      refuses(`${head} { return vec4(base, 0); }`, message);
    }
  });

  it("more than the one function", () => {
    const one = fn4("vec4(base, 0)");
    refuses(`${one} ${one}`, /^glsl: unexpected "vec4" after "}"$/);
    refuses(
      `${one} vec3 shade${ARGS} { return base; }`,
      /^glsl: unexpected "vec3" after "}"$/,
    );
    refuses(
      `float height(vec3 p) { return p.x; } ${one}`,
      /^glsl: expected "vec3" but found "float"$/,
    );
    refuses(fn4("vec4(base, height(p))"), /"height" is not a function/);
    refuses(
      fn4("vec4(base, shade(p, n, base).w)"),
      /"shade" is not a function/,
    );
  });

  it("nothing a vec3 function is refused: no new words", () => {
    for (const w of [
      "dFdx(p.x)",
      "fwidth(p.x)",
      "texture(p.xy)",
      "gl_FragCoord.x",
    ]) {
      refuses(fn4(`vec4(base, ${w})`), /^glsl: /);
    }
    refuses(fn4("vec4(base, 0)", "h = 1;"), /expected a local or "return"/);
    refuses(
      fn4("vec4(base, 0)", "vec4 n = vec4(1);"),
      /"n" is already defined/,
    );
  });

  it("on the string's own line of a script", () => {
    const script = `cube
sphere {
  size 2
  glsl "vec4 shade(vec3 p, vec3 n, vec3 base) {
    float h = .002 * sin(120.0 * p.x);
    return vec3(base);
  }"
}`;
    let caught: unknown;
    try {
      parseShapeScript(script);
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof ParseError);
    assert.equal(caught.line, 4);
    assert.match(
      caught.message,
      /^Parse error at line 4, column 8: glsl: returns a vec3, not a vec4$/,
    );
  });
});

describe("glsl height: the limits are a vec3 function's", () => {
  it("sixteen locals", () => {
    const locals = (count: number): string =>
      Array.from({ length: count }, (_, i) => `float a${i} = ${i};`).join(" ");
    const text = validateGlsl(fn4("vec4(base, a15)", locals(16)));
    assert.ok(text.includes("shade_l15"));
    assert.equal(glslMode(text), 4);
    refuses(fn4("vec4(base, 0)", locals(17)), /^glsl: more than 16 locals$/);
  });

  it("512 tokens", () => {
    // 21 tokens of function around the product's 2 * count - 1.
    const product = (count: number): string =>
      fn4(`vec4(base, ${Array(count).fill("1").join("*")})`);
    assert.equal(glslMode(validateGlsl(product(246))), 4);
    refuses(product(247), /^glsl: too long$/);
  });

  it("2048 characters, of the source and of what is written", () => {
    const one = fn4("vec4(base, 0)");
    const padded = one.padEnd(MAX_GLSL_SOURCE, " ");
    assert.equal(validateGlsl(padded), validateGlsl(one));
    refuses(`${padded} `, /^glsl: longer than 2048 characters$/);
    // Short to write, long once the local has the name it is written with.
    const product = (count: number): string =>
      fn4(`vec4(base, ${Array(count).fill("a").join("*")})`, "float a = p.x;");
    assert.ok(product(240).length < MAX_GLSL_SOURCE / 2);
    refuses(product(240), /^glsl: longer than 2048 characters$/);
    const once = validateGlsl(product(170));
    assert.ok(once.length <= MAX_GLSL_SOURCE);
    assert.equal(validateGlsl(once), once);
    assert.equal(glslMode(once), 4);
  });
});
