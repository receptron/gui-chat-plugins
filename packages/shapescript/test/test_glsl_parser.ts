// `glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { … }"`: how the line is read.
// What is checked: where it may be written (a shape, a `material { }`, a
// `shader` definition, a line of its own), that what is kept is what
// `validateGlsl` returned and nothing else, what is refused and on which
// line, `glsl none`, that a script's own `glsl` is still the script's, and
// that a part's export holds the source whole. What `validateGlsl` accepts is
// its own test's; how a material is drawn is `glslMaterial`'s.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  linkParts,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import { Evaluator, type MaterialValue } from "../src/shapescript/evaluator";
import { validateGlsl } from "../src/shapescript/glsl";
import { ParseError } from "../src/shapescript/types";
import type { SceneNode } from "../src/shapescript/types";

const BODY =
  "{ float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }" as const;
const SHADE = `vec3 shade(vec3 p, vec3 n, vec3 base) ${BODY}`;
const LINE = `glsl "${SHADE}"`;
/** The same function over four lines of the script. */
const MULTILINE = `glsl "vec3 shade(vec3 p, vec3 n, vec3 base) {
  float v = sin(p.x * 6.0);
  return base * (0.5 + 0.5 * v);
}"`;
const CANONICAL = validateGlsl(SHADE);

const only = (script: string): SceneNode => {
  const nodes = parseShapeScript(script);
  assert.equal(nodes.length, 1);
  return nodes[0] as SceneNode;
};

/** What a script's first shape was given. */
const shapeGlsl = (script: string): string | null | undefined => {
  const node = parseShapeScript(script).find((n) => n.type === "shape");
  assert.ok(node?.type === "shape");
  return node.properties.glsl;
};

/** The material a `define` of the script's first line evaluates to. */
const materialOf = (script: string): MaterialValue => {
  const node = parseShapeScript(script)[0];
  assert.ok(node?.type === "define" && node.value);
  const value = new Evaluator().evaluate(node.value);
  assert.ok(
    typeof value === "object" && value !== null && "kind" in value,
    "a material",
  );
  assert.equal(value.kind, "material");
  return value as MaterialValue;
};

/** The parse error a script is refused with. */
const refusal = (script: string): ParseError => {
  let caught: unknown;
  try {
    parseShapeScript(script);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof ParseError, `refused: ${script}`);
  return caught;
};

describe("glsl: where it is written", () => {
  it("is a shape's property, kept as validateGlsl returned it", () => {
    assert.equal(shapeGlsl(`cube { ${LINE} }`), CANONICAL);
    assert.equal(
      shapeGlsl(`sphere {\n  color 1 0 0\n  ${LINE}\n  size 2\n}`),
      CANONICAL,
    );
  });

  it("runs over lines, and what follows it is read from the right line", () => {
    assert.equal(shapeGlsl(`cube {\n${MULTILINE}\n}`), validateGlsl(SHADE));
    assert.equal(
      shapeGlsl(`cube {\n${MULTILINE}\n}`),
      validateGlsl(MULTILINE.slice(6, -1)),
    );
    // The string is lines 2 to 5; `sides` is line 6.
    const error = refusal(`cube {\n${MULTILINE}\n  sides\n}`);
    assert.equal(error.line, 6);
  });

  it("is a line of a `material { }` value, and the evaluator passes it on", () => {
    const material = materialOf(
      `define striped material {\n  color 1 0.5 0\n  ${LINE}\n}`,
    );
    assert.equal(material.glsl, CANONICAL);
    assert.ok(material.color);
    assert.equal(
      "glsl" in materialOf("define plain material { color 1 0 0 }"),
      false,
    );
  });

  it("is a line of a `shader` definition", () => {
    const node = only(`define Stripes shader {\n  roughness 0.4\n  ${LINE}\n}`);
    assert.ok(node.type === "define" && node.shader === "material");
    assert.ok(node.value?.type === "material");
    assert.equal(node.value.properties.glsl, CANONICAL);
    assert.equal(
      materialOf(`define Stripes shader { ${LINE} }`).glsl,
      CANONICAL,
    );
  });

  it("is a scoped command on a line of its own", () => {
    const [command] = parseShapeScript(`${LINE}\ncube`);
    assert.ok(command?.type === "material");
    assert.equal(command.property, "glsl");
    assert.equal(command.glsl, CANONICAL);
    const inner = only(`group {\n  ${LINE}\n  cube\n}`);
    assert.match(JSON.stringify(inner), /"property":"glsl"/);
  });

  it("keeps the validated text, not what was written", () => {
    const spaced = `glsl "  vec3   shade(vec3 p, vec3 n, vec3 base)\n${BODY}  "`;
    assert.equal(
      shapeGlsl(`cube { ${spaced} }`),
      validateGlsl(`  vec3   shade(vec3 p, vec3 n, vec3 base)\n${BODY}  `),
    );
  });
});

describe("glsl none", () => {
  it("is null wherever a glsl line is written", () => {
    assert.equal(shapeGlsl("cube { glsl none }"), null);
    assert.equal(materialOf("define plain material { glsl none }").glsl, null);
    assert.equal(materialOf("define Plain shader { glsl none }").glsl, null);
    const [command] = parseShapeScript("glsl none\ncube");
    assert.ok(command?.type === "material" && command.property === "glsl");
    assert.equal(command.glsl, null);
  });

  it("is told from no glsl line at all", () => {
    assert.equal(shapeGlsl("cube { size 2 }"), undefined);
    assert.equal("glsl" in materialOf("define m material { }"), false);
  });

  it("takes nothing after it", () => {
    const error = refusal(`cube {\n  glsl none "${SHADE}"\n}`);
    assert.match(error.message, /glsl none/);
    assert.equal(error.line, 2);
  });
});

describe("glsl: what is refused, and where", () => {
  it("refuses what validateGlsl refuses, on the string's own line", () => {
    for (const bad of [
      "void main() { gl_FragColor = vec4(1.0); }",
      `vec3 tint(vec3 p, vec3 n, vec3 base) ${BODY}`,
      "",
    ]) {
      assert.throws(() => validateGlsl(bad), `validateGlsl refuses: ${bad}`);
      const error = refusal(`cube\nsphere {\n  size 2\n  glsl "${bad}"\n}`);
      assert.equal(error.line, 4, bad);
      assert.equal(error.column, 8, bad);
      assert.match(error.message, /^Parse error at line 4, column 8: glsl: /);
      // `validateGlsl` already names itself: once, not `glsl: glsl: …`.
      assert.doesNotMatch(error.message, /glsl: glsl: /);
    }
  });

  it("says what validateGlsl said", () => {
    let said = "";
    try {
      validateGlsl("void main() {}");
    } catch (error) {
      said = (error as Error).message;
    }
    assert.ok(said);
    assert.ok(refusal('cube { glsl "void main() {}" }').message.endsWith(said));
  });

  it("refuses it in a material, a shader and a line of its own alike", () => {
    const bad = 'glsl "void main() {}"';
    assert.equal(refusal(`define m material {\n  ${bad}\n}`).line, 2);
    assert.equal(
      refusal(`define M shader {\n  color 1 0 0\n  ${bad}\n}`).line,
      3,
    );
    assert.equal(refusal(`cube\n${bad}\ncube`).line, 2);
    assert.equal(refusal(`export define M shader {\n  ${bad}\n}`).line, 2);
  });

  it("takes a string as written, never an expression", () => {
    // A name that holds the text, a sum of strings, a second string, a bare
    // word: nothing the parser could not validate where it stands.
    assert.match(
      refusal(`cube { ${LINE} + "x" }`).message,
      /not an expression/,
    );
    assert.match(refusal(`cube { ${LINE} "x" }`).message, /not an expression/);
    assert.match(refusal("cube {\n  glsl\n}").message, /takes one string/);
    assert.equal(refusal("cube {\n  glsl\n}").line, 2);
    assert.throws(() =>
      parseShapeScript(`define source "${SHADE}"\ncube { glsl source }`),
    );
    assert.throws(() => parseShapeScript("cube { glsl 3 }"));
  });

  it("reports an unterminated source as the string it is", () => {
    assert.match(
      refusal(`cube {\n  glsl "${SHADE}\n}`).message,
      /line 2.*Unterminated string/,
    );
  });
});

describe("glsl: a script's own `glsl` is still the script's", () => {
  it("as a value", () => {
    const nodes = parseShapeScript(
      'define glsl 3\ncube { size glsl }\nprint glsl\ndefine label "glsl"',
    );
    assert.equal(nodes.length, 4);
    const print = nodes[2];
    assert.ok(print?.type === "print");
    assert.deepEqual(print.value, { type: "identifier", name: "glsl" });
  });

  it("as a string value, which no line takes for a shader", () => {
    // `glsl "…"` after `define glsl …` is not a glsl line: the string is not
    // validated, and nothing is kept as a shader.
    const nodes = parseShapeScript(
      'define glsl "not a shader"\ncube { size 1 }\nprint glsl',
    );
    assert.equal(JSON.stringify(nodes).includes('"property":"glsl"'), false);
  });

  it("as a block", () => {
    const nodes = parseShapeScript(
      "define glsl {\n  cube\n}\nglsl\nglsl { position 1 0 0 }",
    );
    assert.equal(nodes.length, 3);
    assert.equal(JSON.stringify(nodes).includes('"property":"glsl"'), false);
  });

  it("as a function", () => {
    const nodes = parseShapeScript(
      "define glsl(a) {\n  a * 2\n}\ncube { size glsl(2) }",
    );
    assert.equal(nodes.length, 2);
  });

  it("as a value a function or a loop answers with, on a line of its own", () => {
    // `glsl` alone on a line, and `glsl none`: lines a glsl line would take.
    const [, f] = parseShapeScript(
      "define glsl 3\ndefine f() {\n  glsl\n}\ncube { size f() }",
    );
    assert.ok(f?.type === "define");
    assert.deepEqual(f.value, { type: "identifier", name: "glsl" });
    parseShapeScript("define glsl 3\ndefine xs for i in 1 to 3 {\n  glsl\n}");
    parseShapeScript("define glsl(a) {\n  a\n}\ndefine f() {\n  glsl\n}");
    const pair = parseShapeScript(
      "define none 2\ndefine glsl 3\ndefine f() {\n  glsl none\n}",
    )[2];
    assert.ok(pair?.type === "define");
    assert.equal(pair.value?.type, "tuple");
  });

  it("as a statement of its own, where a glsl line would be one", () => {
    // The script's value or function alone on a line, as it parsed before.
    for (const script of [
      "define glsl 3\nglsl",
      "define glsl 3\ngroup {\n  glsl\n}",
      "define glsl 3\nfor i in 1 to 2 {\n  glsl\n}",
      "define glsl(a) {\n  a\n}\nglsl",
    ]) {
      const text = JSON.stringify(parseShapeScript(script));
      assert.equal(text.includes('"property":"glsl"'), false, script);
    }
    // And its string is not taken for a shader's source.
    const error = refusal('define glsl "a"\nglsl "b"');
    assert.doesNotMatch(error.message, /glsl: |takes one string/);
  });

  it("as an option of a block, given a string", () => {
    // In a call of the script's own block a word is the block's option, on
    // the first line and after a property alike: never validated as a shader.
    const tile = 'define Tile {\n  option glsl "a"\n  cube\n}\n';
    for (const call of [
      'Tile { glsl "wood" }',
      'Tile {\n  color 1 0 0\n  glsl "wood"\n  size 2\n}',
    ]) {
      const node = parseShapeScript(tile + call)[1];
      assert.ok(node?.type === "customShape");
      assert.deepEqual(node.properties.glsl, { type: "string", value: "wood" });
    }
    // What a call's own line holds is still read as a material's.
    const node = parseShapeScript(
      `${tile}Tile {\n  material material { ${LINE} }\n}`,
    )[1];
    assert.ok(node?.type === "customShape");
    assert.match(JSON.stringify(node.properties.material), /vec3 shade/);
  });

  it("as an option of a block, given a number", () => {
    const nodes = parseShapeScript(
      "define Tile {\n  option glsl 1\n  cube { size glsl }\n}\nTile { glsl 2 }",
    );
    assert.equal(nodes.length, 2);
    assert.equal(JSON.stringify(nodes).includes('"property":"glsl"'), false);
  });

  it("is refused in a call of a block that declares no such option", () => {
    // It would be kept as an option nothing reads, and the shader dropped
    // without a word: say where a shader is written instead.
    const tile = "define Tile {\n  option width 1\n  cube { size width }\n}\n";
    for (const call of [
      `Tile { ${LINE} }`,
      `Tile {\n  width 2\n  ${LINE}\n}`,
      `Tile {\n  color 1 0 0\n  ${LINE}\n}`,
      "Tile {\n  width 2\n  glsl none\n}",
      `group {\n  Tile {\n    ${LINE}\n  }\n}`,
    ]) {
      const error = refusal(tile + call);
      assert.match(error.message, /`glsl` is not an option of `Tile`/, call);
      assert.match(error.message, /shape inside `define Tile/, call);
      assert.match(error.message, /`group \{ … \}` around this call/, call);
    }
    // On the `glsl` word's own line and column.
    const error = refusal(`${tile}Tile {\n  width 2\n  ${LINE}\n}`);
    assert.equal(error.line, 7);
    assert.equal(error.column, 3);
    // Whatever else the script calls `glsl`: in a call the word is an option.
    assert.match(
      refusal(`define glsl 3\n${tile}Tile { ${LINE} }`).message,
      /not an option of `Tile`/,
    );
    // Where the message sends it, it is read: inside the block, and around
    // the call.
    const inside = parseShapeScript(
      `define Tile {\n  cube { ${LINE} }\n}\nTile`,
    );
    assert.match(JSON.stringify(inside[0]), /vec3 shade/);
    const around = parseShapeScript(`${tile}group {\n  ${LINE}\n  Tile\n}`);
    assert.match(JSON.stringify(around[1]), /"property":"glsl"/);
    // A block that declares it inside itself is given it there too, and a
    // number for an undeclared `glsl` is an unknown option as any other is.
    parseShapeScript(
      'define Tile {\n  option glsl "a"\n  cube\n  if 0 {\n    Tile { glsl "b" }\n  }\n}',
    );
    parseShapeScript(`${tile}Tile { glsl 2 }`);
  });

  it("and a shader definition reads the line whatever the script defined", () => {
    // Nothing outside a `shader`'s braces has a meaning inside them.
    const nodes = parseShapeScript(
      `define glsl 3\ndefine Stripes shader { ${LINE} }`,
    );
    const shader = nodes[1];
    assert.ok(shader?.type === "define" && shader.value?.type === "material");
    assert.equal(shader.value.properties.glsl, CANONICAL);
  });

  it("is a word and not a keyword elsewhere", () => {
    parseShapeScript('cube { name "glsl" }');
    parseShapeScript(
      "define shade 2\ndefine base 3\ncube { size shade base 1 }",
    );
  });
});

describe("glsl: parts", () => {
  // To `partDirectives` the source is text, whatever it holds: braces that
  // do not balance, keywords, a scene's words. (It validates nothing.)
  const TRICKY = `vec3 shade(vec3 p, vec3 n, vec3 base) {
  // } export define camera { light import
  float water = sin(p.y * 4.0);
  if (water > 0.0) { return base * 0.5; }
  return base;
}`;
  // One the validator takes, its names a scene's words and a script's.
  const NAMED = `vec3 shade(vec3 p, vec3 n, vec3 base) {
  float water = sin(p.y * 4.0);
  float light = 0.5 + 0.5 * water;
  return base * light;
}`;

  it("exports a shader definition whole, its braces being the source's", () => {
    const block = `shader {\n  color 0.2 0.4 1\n  glsl "${TRICKY}"\n}`;
    const source = `export define Ripple ${block}\ncube { material Ripple }`;
    const { imports, exports, sceneOnly } = partDirectives(source);
    assert.equal(imports.length, 0);
    assert.equal(sceneOnly, false);
    assert.deepEqual(exports, [{ name: "Ripple", block, shader: "material" }]);
  });

  it("exports a block of shapes that holds one, and what follows it", () => {
    const block = `{\n  cube {\n    glsl "${TRICKY}"\n  }\n}`;
    const second = "{\n  sphere { glsl none }\n}";
    const { exports, sceneOnly } = partDirectives(
      `export define Tile ${block}\nexport define Ball ${second}\nTile\nBall`,
    );
    assert.equal(sceneOnly, false);
    assert.deepEqual(exports, [
      { name: "Tile", block },
      { name: "Ball", block: second },
    ]);
  });

  it("validates an exported definition's source when the script is parsed", () => {
    const good = `export define Ripple shader {\n  glsl "${NAMED}"\n}\ncube { material Ripple }`;
    const [define] = parseShapeScript(good);
    assert.ok(define?.type === "define" && define.value?.type === "material");
    assert.equal(define.value.properties.glsl, validateGlsl(NAMED));
    const bad = `export define Ripple shader {\n  color 1 0 0\n  glsl "void main() {}"\n}`;
    // The directives are found either way; it is the parse that refuses.
    assert.equal(partDirectives(bad).exports.length, 1);
    assert.equal(refusal(bad).line, 3);
    assert.equal(
      refusal(
        `export define Tile {\n  cube {\n    glsl "void main() {}"\n  }\n}`,
      ).line,
      3,
    );
  });

  it("validates a linked part's source where it is imported", () => {
    const ref = "alice/ripple@1.0";
    const script = `import "${ref}" as Ripple\ncube { material Ripple }`;
    const linked = linkParts(
      script,
      new Map([[ref, `shader {\n  glsl "${NAMED}"\n}`]]),
    );
    const define = parseShapeScript(linked).find((n) => n.type === "define");
    assert.ok(define?.type === "define" && define.value?.type === "material");
    assert.equal(define.value.properties.glsl, validateGlsl(NAMED));
    assert.equal(partDirectives(linked).imports.length, 0);
    // A part someone else published is validated like the script's own.
    const hostile = linkParts(
      script,
      new Map([[ref, 'shader {\n  glsl "void main() {}"\n}']]),
    );
    assert.match(refusal(hostile).message, /glsl: /);
  });

  it("a shader definition takes glsl and still refuses a shape's lines", () => {
    assert.match(
      refusal(`define Stripes shader {\n  ${LINE}\n  size 2\n}`).message,
      /cannot take `size`/,
    );
  });
});
