// A material's `glsl` is one pure function, read by a small grammar and
// written out again (`validateGlsl`): what it lets through, exactly what it
// writes, and what it refuses — other programs, other syntax, forms of a
// builtin GLSL ES 3.00 does not have, and sources made to be large.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_GLSL_SOURCE, validateGlsl } from "../src/shapescript/glsl";

const HEAD = "vec3 shade(vec3 p, vec3 n, vec3 base)";
/** A function that returns `expr`, after `locals`. */
const fn = (expr: string, locals = ""): string =>
  `${HEAD} { ${locals} return ${expr}; }`;
/** What `expr` is written as. */
const out = (expr: string, locals = ""): string => {
  const text = validateGlsl(fn(expr, locals));
  const match = /return (.*); }$/.exec(text);
  assert.ok(match, text);
  return match?.[1] ?? "";
};
const refuses = (source: string, message?: RegExp): void => {
  assert.throws(
    () => validateGlsl(source),
    (error: unknown) =>
      error instanceof Error &&
      error.message.startsWith("glsl: ") &&
      (!message || message.test(error.message)),
    String(source).slice(0, 120),
  );
};

describe("validateGlsl: what it writes", () => {
  it("the contract's example, with its local renamed", () => {
    assert.equal(
      validateGlsl(
        "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }",
      ),
      "vec3 shade(vec3 p, vec3 n, vec3 base) { float shade_l0 = sin(p.x * 6.0); return base * (0.5 + 0.5 * shade_l0); }",
    );
  });

  it("the same text for any layout of the source", () => {
    const spread = `
      vec3
      shade ( vec3 p,\tvec3 n ,vec3 base )\r\n{
        float v=sin(p.x*6.0);
        return base*(0.5+0.5*v);
      }
    `;
    assert.equal(
      validateGlsl(spread),
      validateGlsl(fn("base * (0.5 + 0.5 * v)", "float v = sin(p.x * 6.0);")),
    );
  });

  it("is a fixed point: what it returns validates to itself", () => {
    for (const source of [
      fn("base"),
      fn("-(-base) - (n - -p) / (2 * .5)"),
      fn(
        "mix(base, c.bgr, t) * vec3(q, 1)",
        "float t = clamp(dot(n, vec3(0, 1, 0)), 0, 1); vec2 q = fract(p.xz * 4.); vec3 c = vec3(q.yx, t);",
      ),
      // A source that uses the names it writes, in another order.
      fn(
        "base * shade_l1 * shade_l0",
        "float shade_l1 = 2; float shade_l0 = 3;",
      ),
    ]) {
      const once = validateGlsl(source);
      assert.equal(validateGlsl(once), once);
    }
  });

  it("numbers as floats, since GLSL ES converts nothing", () => {
    assert.equal(out("base * 6"), "base * 6.0");
    assert.equal(out("base * .5"), "base * 0.5");
    assert.equal(out("base * 2."), "base * 2.0");
    assert.equal(out("base * 007.250"), "base * 007.250");
    assert.equal(out("vec3(1, 0, 0)"), "vec3(1.0, 0.0, 0.0)");
  });

  it("only the parentheses the meaning needs", () => {
    assert.equal(out("((base))"), "base");
    assert.equal(out("(base * 2.0) + (n * p)"), "base * 2.0 + n * p");
    assert.equal(out("base - (n - p)"), "base - (n - p)");
    assert.equal(out("(base - n) - p"), "base - n - p");
    assert.equal(out("base / (n * p)"), "base / (n * p)");
    assert.equal(out("(base + n) * p"), "(base + n) * p");
    assert.equal(out("(base + n).zyx"), "(base + n).zyx");
    assert.equal(out("(base).zyx"), "base.zyx");
    assert.equal(out("-(base + n)"), "-(base + n)");
    assert.equal(out("(-base).xyz"), "(-base).xyz");
    assert.equal(out("-base.xyz"), "-base.xyz");
  });

  it("never two minus signs together", () => {
    assert.equal(out("base - -n"), "base - -n");
    assert.equal(out("-(-base)"), "-(-base)");
    assert.equal(out("-base * -n"), "-base * -n");
    assert.ok(!validateGlsl(fn("-(-(-base)) - -(-n)")).includes("--"));
    refuses(fn("- -base"));
    refuses(fn("--base"));
    refuses(fn("base---n"));
  });

  it("locals renamed in order, each with its type", () => {
    assert.equal(
      validateGlsl(
        fn(
          "vec3(a, b.x, c.y) + d.xyz",
          "float a = 1; vec2 b = vec2(a); vec3 c = vec3(b, a); vec4 d = vec4(c, a);",
        ),
      ),
      `${HEAD} { float shade_l0 = 1.0; vec2 shade_l1 = vec2(shade_l0); vec3 shade_l2 = vec3(shade_l1, shade_l0); vec4 shade_l3 = vec4(shade_l2, shade_l0); return vec3(shade_l0, shade_l1.x, shade_l2.y) + shade_l3.xyz; }`,
    );
  });

  it("names a shader could have of its own, as locals", () => {
    const text = validateGlsl(
      fn(
        "base * PI * saturate * diffuseColor",
        "float PI = 3; float saturate = 1; float diffuseColor = 1;",
      ),
    );
    assert.ok(!/PI|saturate|diffuseColor/.test(text), text);
  });
});

describe("validateGlsl: types", () => {
  it("floats beside vectors, and vectors of one size", () => {
    assert.equal(out("base * 2 + 1 / n - p.x"), "base * 2.0 + 1.0 / n - p.x");
    refuses(fn("base + p.xy"), /vec3 \+ vec2/);
    refuses(fn("vec4(base, 1) * base"), /vec4 \* vec3/);
    refuses(fn("p.xy / vec4(1)"));
  });

  it("a vec3 is returned", () => {
    refuses(fn("p.x"), /returns a float/);
    refuses(fn("p.xy"), /returns a vec2/);
    refuses(fn("vec4(base, 1)"), /returns a vec4/);
  });

  it("a local is given its own type", () => {
    refuses(fn("base", "float a = p;"), /float a is given a vec3/);
    refuses(fn("base", "vec3 a = 1;"));
    refuses(fn("base", "vec2 a = p;"));
    refuses(fn("base", "vec4 a = vec3(1);"));
  });

  it("swizzles within the vector, of one set of letters", () => {
    assert.equal(
      out("p.zzz + base.bgr + n.xy.yx.xxy"),
      "p.zzz + base.bgr + n.xy.yx.xxy",
    );
    assert.equal(out("vec4(p, 1).wzyx.rgb"), "vec4(p, 1.0).wzyx.rgb");
    refuses(fn("p.xyw"), /no "xyw"/);
    refuses(fn("base.rga"));
    refuses(fn("p.xy.zzz"));
    refuses(fn("p.xgb"));
    refuses(fn("p.xyzxy"));
    refuses(fn("p.stp"));
    refuses(fn("p.length"));
    refuses(fn("vec3(p.x.x)"));
    refuses(fn("vec3(1.0.x)"));
    refuses(fn("p.x()"));
    refuses(fn("p."));
    refuses(fn("p.0"));
    refuses(fn("p.(x)"));
  });

  it("constructors of exactly their parts, or of one float", () => {
    assert.equal(out("vec3(p.xy, 1)"), "vec3(p.xy, 1.0)");
    assert.equal(out("vec3(1, p.yz)"), "vec3(1.0, p.yz)");
    assert.equal(out("vec3(p)"), "vec3(p)");
    assert.equal(out("vec3(float(p.x))"), "vec3(float(p.x))");
    assert.equal(out("vec4(p.xy, n.xy).xyz"), "vec4(p.xy, n.xy).xyz");
    refuses(fn("vec3(p.xy)"), /vec3\(vec2\)/);
    refuses(fn("vec3(p, 1)"));
    refuses(fn("vec3(1, 2)"));
    refuses(fn("vec3(vec4(1))"));
    refuses(fn("vec3(1, 2, 3, 4)"));
    refuses(fn("vec3(1, 2, 3, 4, 5)"), /too many arguments/);
    refuses(fn("vec3()"));
    refuses(fn("vec3(float(p))"));
    refuses(fn("vec3(float(1, 2))"));
    refuses(fn("vec3(float())"));
  });
});

describe("validateGlsl: builtins and their forms", () => {
  it("each builtin with every size", () => {
    const ONE =
      "sin cos tan asin acos atan exp log exp2 log2 sqrt inversesqrt abs sign floor ceil fract radians degrees normalize";
    for (const name of ONE.split(" ")) {
      assert.equal(out(`${name}(p)`), `${name}(p)`);
      assert.equal(
        out(`vec3(${name}(p.x), ${name}(p.xy))`),
        `vec3(${name}(p.x), ${name}(p.xy))`,
      );
      refuses(fn(`${name}(p, n)`.replace("atan(p, n)", "atan(p, n, n)")));
      refuses(fn(`${name}()`));
    }
    for (const name of [
      "pow",
      "reflect",
      "mod",
      "min",
      "max",
      "step",
      "atan",
    ]) {
      assert.equal(out(`${name}(p, n)`), `${name}(p, n)`);
      refuses(fn(`${name}(p, n.xy)`));
      refuses(fn(`${name}(p, n, n)`));
    }
  });

  it("a float beside a vector only where GLSL has that form", () => {
    for (const ok of [
      "mod(p, 2.0)",
      "min(p, 0.5)",
      "max(p, 0.5)",
      "step(0.5, p)",
      "clamp(p, 0.0, 1.0)",
      "clamp(p, n, base)",
      "mix(base, n, 0.5)",
      "mix(base, n, p)",
      "smoothstep(0.0, 1.0, p)",
      "smoothstep(n, base, p)",
      "vec3(smoothstep(0.0, 1.0, p.x))",
      "vec3(pow(p.x, 2.0), atan(p.y, p.x), mod(p.z, 1.0))",
    ]) {
      assert.equal(out(ok), ok);
    }
    for (const bad of [
      "mod(2.0, p)",
      "min(0.5, p)",
      "max(0.5, p)",
      "step(p, 0.5)",
      "pow(p, 2.0)",
      "pow(2.0, p)",
      "atan(p, 1.0)",
      "reflect(p, 1.0)",
      "clamp(p, 0.0, n)",
      "clamp(p, n, 1.0)",
      "clamp(0.5, n, base)",
      "clamp(p, n.xy, n.xy)",
      "mix(base, 0.5, n)",
      "mix(0.5, base, n)",
      "mix(base, n, p.xy)",
      "smoothstep(0.0, n, p)",
      "smoothstep(n, base, 0.5)",
      "smoothstep(0.0, 1.0, p) * smoothstep(p.xy, p.xy, p)",
    ]) {
      refuses(fn(bad), /is not a form of/);
    }
  });

  it("dot, length and distance give floats; cross takes vec3s", () => {
    assert.equal(out("base * dot(n, p)"), "base * dot(n, p)");
    assert.equal(
      out("base * length(p.xy) * distance(p.xz, n.xz)"),
      "base * length(p.xy) * distance(p.xz, n.xz)",
    );
    assert.equal(out("cross(n, p)"), "cross(n, p)");
    refuses(fn("dot(n, p)"), /returns a float/);
    refuses(fn("length(p)"), /returns a float/);
    refuses(fn("base * dot(n, p.xy)"));
    refuses(fn("base * dot(n, 1.0)"));
    refuses(fn("vec3(cross(n.xy, p.xy), 1)"));
    refuses(fn("cross(n, 1.0)"));
    refuses(fn("cross(vec4(n, 1), vec4(p, 1)).xyz"));
  });

  it("nothing else can be called", () => {
    for (const name of [
      "texture",
      "texture2D",
      "texelFetch",
      "dFdx",
      "fwidth",
      "noise3",
      "shade",
      "main",
      "mat3",
      "int",
      "ivec3",
      "bool",
      "saturate",
      "atan2",
      "constructor",
      "toString",
      "hasOwnProperty",
      "__proto__",
      "valueOf",
    ]) {
      refuses(fn(`${name}(p)`));
      refuses(fn(`base * ${name}(p.x)`));
    }
    refuses(fn("p(n)"));
    refuses(fn("base(1)"));
    refuses(fn("v(p)", "vec3 v = p;"));
  });
});

describe("validateGlsl: names", () => {
  it("only p, n, base and the locals before", () => {
    for (const name of [
      "gl_FragCoord",
      "gl_FragColor",
      "diffuseColor",
      "vUv",
      "cameraPosition",
      "PI",
      "x",
      "sin",
      "vec3",
      "float",
      "return",
      "true",
      "constructor",
      "__proto__",
      "toString",
      "shade",
      "shade_l0",
    ]) {
      refuses(fn(`base * ${name}`));
      refuses(fn(`${name}`));
    }
    refuses(fn("base * a", "float a = a;"), /"a" is not a name here/);
    refuses(fn("base * a", "float a = b; float b = 1;"));
    refuses(fn("base * b", "float a = 1;"));
  });

  it("a local is set once, under a name of its own", () => {
    refuses(fn("base", "float a = 1; float a = 2;"), /already defined/);
    refuses(fn("base", "vec3 p = n;"), /already defined/);
    refuses(fn("base", "vec3 base = n;"));
    for (const name of [
      "shade",
      "return",
      "float",
      "vec3",
      "ivec2",
      "mat4",
      "int",
      "if",
      "for",
      "while",
      "discard",
      "uniform",
      "const",
      "sampler2D",
      "true",
      "sin",
      "mix",
      "gl_FragColor",
      "gl_x",
      "a__b",
      "__proto__",
    ]) {
      refuses(fn("base", `float ${name} = 1;`), /can not name a local/);
    }
    for (const name of [
      "constructor",
      "toString",
      "hasOwnProperty",
      "_a",
      "A9",
    ]) {
      assert.equal(
        out(`base * ${name}`, `float ${name} = 1;`),
        "base * shade_l0",
      );
    }
    refuses(fn("base", "float 1a = 1;"));
    refuses(fn("base", "float = 1;"));
    refuses(fn("base", `float ${"a".repeat(33)} = 1;`), /too long/);
  });

  it("no more than sixteen locals", () => {
    const locals = (count: number): string =>
      Array.from(
        { length: count },
        (_, index) => `float a${index} = ${index};`,
      ).join(" ");
    assert.ok(validateGlsl(fn("base * a15", locals(16))).includes("shade_l15"));
    refuses(fn("base", locals(17)), /more than 16 locals/);
  });
});

describe("validateGlsl: one function, and nothing around it", () => {
  it("exactly the signature", () => {
    for (const source of [
      "",
      " ",
      "none",
      "base",
      "return base;",
      "{ return base; }",
      "vec3 shade() { return vec3(1); }",
      "vec3 shade(vec3 p) { return p; }",
      "vec3 shade(vec3 p, vec3 n, vec3 base, vec3 extra) { return base; }",
      "vec3 shade(vec3 n, vec3 p, vec3 base) { return base; }",
      "vec3 shade(vec3 p, vec3 n, vec3 color) { return color; }",
      "vec3 shade(vec2 p, vec3 n, vec3 base) { return base; }",
      "vec3 shade(in vec3 p, vec3 n, vec3 base) { return base; }",
      "vec3 shade(vec3 p, vec3 n, inout vec3 base) { return base; }",
      "vec3 shade(const vec3 p, vec3 n, vec3 base) { return base; }",
      "vec3 shade(highp vec3 p, vec3 n, vec3 base) { return base; }",
      "vec3 shade(vec3 p, vec3 n, vec3 base,) { return base; }",
      "vec2 shade(vec3 p, vec3 n, vec3 base) { return vec2(1); }",
      "vec2 shade(vec3 p, vec3 n, vec3 base) { return base; }",
      "vec4 shade(vec3 p, vec3 n, vec3 base) { return base; }",
      "vec4 shade(vec3 p, vec3 n, vec4 base) { return base; }",
      "float shade(vec3 p, vec3 n, vec3 base) { return 1.0; }",
      "void shade(vec3 p, vec3 n, vec3 base) { }",
      "vec3 main(vec3 p, vec3 n, vec3 base) { return base; }",
      "vec3 Shade(vec3 p, vec3 n, vec3 base) { return base; }",
      "highp vec3 shade(vec3 p, vec3 n, vec3 base) { return base; }",
      "vec3 shade(vec3 p, vec3 n, vec3 base);",
      "vec3 shade(vec3 p, vec3 n, vec3 base) return base;",
      "vec3 shade(vec3 p, vec3 n, vec3 base) { return base; ",
      "vec3 shade(vec3 p, vec3 n, vec3 base) { return base }",
      "vec3 shade(vec3 p, vec3 n, vec3 base) { }",
      "vec3 shade(vec3 p, vec3 n, vec3 base) { base; }",
      "vec3 shade(vec3 p, vec3 n, vec3 base) { return; }",
      "vec3 shade(vec3 p, vec3 n, vec3 base) { float a = 1; }",
    ]) {
      refuses(source);
    }
    // The return type is vec3 or vec4 (a colour, or a colour and a height),
    // and no other: the vec4 form is written out as it was read.
    refuses(
      "vec2 shade(vec3 p, vec3 n, vec3 base) { return vec2(1); }",
      /^glsl: expected "vec3" but found "vec2"$/,
    );
    refuses(
      "vec4 shade(vec3 p, vec3 n, vec3 base) { return base; }",
      /^glsl: returns a vec3, not a vec4$/,
    );
    assert.equal(
      validateGlsl(
        "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, 1); }",
      ),
      "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, 1.0); }",
    );
  });

  it("nothing before or after it", () => {
    const ok = fn("base");
    for (const source of [
      `${ok} ${ok}`,
      `${ok};`,
      `${ok} }`,
      `${ok} void main() { gl_FragColor = vec4(1); }`,
      `${ok} uniform sampler2D map;`,
      `uniform float t; ${ok}`,
      `float helper(float x) { return x; } ${ok}`,
      `precision highp float; ${ok}`,
      `float t = 1.0; ${ok}`,
      `; ${ok}`,
      `${HEAD} { return base; } } void main() {`,
      `${HEAD} { return base; return n; }`,
      `${HEAD} { return base; float a = 1; }`,
      `${HEAD} { { return base; } }`,
      `${HEAD} { ; return base; }`,
      `${HEAD} { return base;; }`,
    ]) {
      refuses(source);
    }
  });

  it("no statements but locals and the return", () => {
    for (const locals of [
      "p = n;",
      "p.x = 1.0;",
      "float a = 1; a = 2;",
      "float a = 1; a += 2;",
      "float a = 1, b = 2;",
      "float a;",
      "float a = 1",
      "float a = 1; a++;",
      "const float a = 1;",
      "highp float a = 1;",
      "int a = 1;",
      "bool a = true;",
      "mat3 a = mat3(1);",
      "float a[2];",
      "float a = b = 1;",
      "if (p.x > 0.0) return n;",
      "if (true) { }",
      "for (int i = 0; i < 10; i++) { }",
      "for (;;) { }",
      "while (true) { }",
      "do { } while (true);",
      "discard;",
      "return n;",
      "sin(p.x);",
      "struct S { float a; };",
      "gl_FragColor = vec4(1);",
      "{ float a = 1; }",
    ]) {
      refuses(fn("base", locals));
    }
  });

  it("no comments, directives, strings or characters outside the grammar", () => {
    for (const source of [
      fn("base // comment"),
      `// comment\n${fn("base")}`,
      `${fn("base")} // comment`,
      fn("base /* comment */"),
      fn("base /* unterminated"),
      `/**/${fn("base")}`,
      `#version 300 es\n${fn("base")}`,
      `#define base vec3(1)\n${fn("base")}`,
      `#extension GL_OES_standard_derivatives : enable\n${fn("base")}`,
      fn("base", "#define a 1\n"),
      fn("base", "#include <common>\n"),
      `${HEAD} { return base; }\n#if 0`,
      fn("base \\\n * n"),
      fn('base * "1"'),
      fn("base * '1'"),
      fn("base * `1`"),
      fn("base * $x"),
      fn("base * @x"),
      fn("p.x > 0.0 ? base : n"),
      fn("base * float(p.x < 1.0)"),
      fn("base * float(p.x == 1.0)"),
      fn("base * float(!true)"),
      fn("base % 2.0"),
      fn("base ^ n"),
      fn("base & n"),
      fn("base | n"),
      fn("base << 1"),
      fn("~base"),
      fn("+base"),
      fn("base ++"),
      fn("base, n"),
      fn("(base, n)"),
      fn("base[0] * n"),
      fn("vec3[3](p, n, base)[0]"),
      fn("base * 1e3"),
      fn("base * 1.0e-3"),
      fn("base * 1.0f"),
      fn("base * 1u"),
      fn("base * 0x10"),
      fn("base * 1.2.3"),
      fn("base * 1 2"),
      fn("base n"),
      fn("base *"),
      fn("* base"),
      fn("base * ()"),
      fn("base * (n"),
      fn("base * n)"),
      fn("sin(p,)"),
      fn("sin(,p)"),
      fn("sin p"),
      fn("base\u00a0* n"),
      fn("base\u2028* n"),
      fn("base\f* n"),
      fn("base\0"),
      fn("bａse"),
      fn("base * π"),
      `\ufeff${fn("base")}`,
    ]) {
      refuses(source);
    }
    refuses(fn("base # n"), /unexpected character "#"/);
    refuses(fn("base // n"), /expected a value but found "\/"/);
  });

  it("only a string", () => {
    for (const value of [undefined, null, 1, {}, [fn("base")], { length: 0 }]) {
      refuses(value as unknown as string, /expected a string/);
    }
  });
});

describe("validateGlsl: bounds", () => {
  it("the length of the source", () => {
    const pad = (length: number): string => fn("base").padEnd(length, " ");
    assert.equal(
      validateGlsl(pad(MAX_GLSL_SOURCE)),
      `${HEAD} { return base; }`,
    );
    refuses(pad(MAX_GLSL_SOURCE + 1), /longer than 2048/);
    refuses("(".repeat(1_000_000), /longer than/);
  });

  it("the length of what is written, so it can be validated again", () => {
    // Short to write, long once the local has the name it is written with.
    const product = (count: number): string =>
      fn(Array.from({ length: count }, () => "a").join("*"), "vec3 a = base;");
    assert.ok(product(240).length < MAX_GLSL_SOURCE / 2);
    refuses(product(240), /longer than 2048/);
    const once = validateGlsl(product(170));
    assert.ok(once.length <= MAX_GLSL_SOURCE);
    assert.equal(validateGlsl(once), once);
  });

  it("the number of tokens", () => {
    const sum = (count: number): string =>
      Array.from({ length: count }, () => "p").join("+");
    // 16 tokens of function around the expression's 2 * count - 1.
    assert.ok(validateGlsl(fn(sum(248))));
    refuses(fn(sum(249)), /too long/);
    refuses(fn(`base${".x".repeat(700)}`));
  });

  it("the depth of parentheses and calls", () => {
    const deep = (count: number): string =>
      `${"(".repeat(count)}base${")".repeat(count)}`;
    assert.equal(out(deep(16)), "base");
    refuses(fn(deep(17)), /nested too deep/);
    refuses(fn(deep(200)), /nested too deep/);
    const calls = (count: number): string =>
      `${"sin(".repeat(count)}base${")".repeat(count)}`;
    assert.ok(validateGlsl(fn(calls(16))));
    refuses(fn(calls(17)), /nested too deep/);
    const minus = (count: number): string =>
      `${"-(".repeat(count)}base${")".repeat(count)}`;
    assert.ok(validateGlsl(fn(minus(16))));
    refuses(fn(minus(17)), /nested too deep/);
    // Depth is of nesting, not of length: many groups side by side are fine.
    assert.ok(
      validateGlsl(fn(Array.from({ length: 40 }, () => "(base)").join("*"))),
    );
  });

  it("the length of a number and of a name", () => {
    assert.equal(out("base * 1234567890.12345"), "base * 1234567890.12345");
    refuses(fn(`base * ${"9".repeat(17)}`), /too long/);
    refuses(fn(`base * 0.${"0".repeat(40)}1`), /too long/);
    refuses(fn(`base * ${"a".repeat(2000)}`));
  });

  it("a number is measured as it is written, so it validates again", () => {
    // Sixteen characters once `.0` or a leading `0` is added.
    const twice = (number: string, written: string): void => {
      const once = validateGlsl(fn(`base * ${number}`));
      assert.equal(once, `${HEAD} { return base * ${written}; }`);
      assert.equal(validateGlsl(once), once);
    };
    twice("9".repeat(14), `${"9".repeat(14)}.0`);
    twice(`${"9".repeat(14)}.`, `${"9".repeat(14)}.0`);
    twice(`.${"9".repeat(14)}`, `0.${"9".repeat(14)}`);
    twice(`1.${"9".repeat(14)}`, `1.${"9".repeat(14)}`);
    // One more, and the written form would be seventeen or eighteen.
    refuses(fn(`base * ${"9".repeat(15)}`), /too long/);
    refuses(fn(`base * ${"9".repeat(16)}`), /too long/);
    refuses(fn(`base * ${"9".repeat(15)}.`), /too long/);
    refuses(fn(`base * .${"9".repeat(15)}`), /too long/);
    refuses(fn(`base * 1.${"9".repeat(15)}`), /too long/);
  });

  it("is never longer than its source by more than its numbers and names", () => {
    // Nothing is written twice: a local used many times is one name each time.
    const source = fn(
      Array.from({ length: 100 }, () => "a").join("*"),
      "vec3 a = base;",
    );
    const text = validateGlsl(source);
    assert.equal(text.split("shade_l0").length - 1, 101);
    assert.ok(text.length <= MAX_GLSL_SOURCE);
  });

  it("answers at once for sources made to be slow", () => {
    const started = Date.now();
    for (const source of [
      `${HEAD} { return ${"(".repeat(1900)}`,
      `${HEAD} { return ${"-".repeat(1900)}`,
      `${HEAD} { return ${"sin(".repeat(480)}`,
      `${HEAD} { return ${"1.".repeat(950)}`,
      `${HEAD} { return ${"9".repeat(1900)}`,
      `${HEAD} { return base${".x".repeat(950)}; }`,
      `${HEAD} {${" ".repeat(1900)}`,
      `${HEAD} { ${"float a = 1;".repeat(150)} return base; }`,
      "a".repeat(MAX_GLSL_SOURCE),
      "/".repeat(MAX_GLSL_SOURCE),
    ]) {
      for (let index = 0; index < 50; index += 1) refuses(source);
    }
    assert.ok(Date.now() - started < 2000);
  });
});
