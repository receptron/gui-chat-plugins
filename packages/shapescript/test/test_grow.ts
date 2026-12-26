import { it } from "node:test";
import assert from "node:assert/strict";
import { Evaluator, type MaterialValue } from "../src/shapescript/evaluator";
import {
  validateGlsl,
  validateGrow,
  growUsesTime,
} from "../src/shapescript/glsl";
import {
  parseShapeScript,
  linkParts,
  partDirectives,
} from "../src/shapescript/parser";

const fn =
  "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) { float wind = params.z*sin(time+root.z+seed)*layer*layer; return vec4(wind,0.0,0.0,params.y); }";
const shader = (options: string) => `export define Moss shader {
 shells 8
 thickness .03
 strands gridXZ
 maxWidth .003
 lod 1 3
 params 50 .32 .02 3
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) { return Surface(base,0.0,vec3(0.0),.9,0.0,1.0); }"
 ${options}
}`;
it("checks grow independently from shade and follows time through locals", () => {
  const canonical = validateGrow(fn);
  assert.equal(validateGrow(canonical), canonical);
  assert.equal(growUsesTime(canonical), true);
  assert.equal(
    growUsesTime(validateGrow(fn.replace("vec4(wind,", "vec4(seed,"))),
    false,
  );
  assert.throws(() => validateGlsl(fn));
  for (const bad of [
    fn + fn,
    fn.replace("float seed", "float other"),
    fn.replace("root.z", "p.z"),
    fn.replace("root.z", "base.z"),
    fn.replace("sin", "dFdx"),
    fn.replace("vec4(wind,", "vec3("),
    fn.replace("vec4 grow", "vec3 grow"),
  ])
    assert.throws(() => validateGrow(bad));
});
it("keeps strand options on a pinned import, including zero bend", () => {
  const ref = "alice/moss@1.0";
  const block = partDirectives(shader(`grow "${fn}"\nsegments 8\nmaxBend 0`))
    .exports[0]?.block;
  assert.ok(block);
  const linked = linkParts(
    `import "${ref}" as Green\ncube { material Green }`,
    new Map([[ref, block]]),
  );
  const [node] = parseShapeScript(linked);
  assert.ok(node?.type === "define" && node.value);
  const material = new Evaluator().evaluate(node.value) as MaterialValue;
  assert.equal(material.grow, validateGrow(fn));
  assert.equal(material.maxBend, 0);
  assert.equal(material.segments, 8);
});
it("requires grid strands, bounded segments and explicit bend for grow", () => {
  const line = `grow "${fn}"`;
  for (const option of [
    line,
    "segments 0",
    "segments 9",
    "segments 1.5",
    "segments 1\nsegments 2",
    "maxBend -1",
    "maxBend 0\nmaxBend 1",
    line + "\n" + line + "\nmaxBend 0",
  ])
    assert.throws(() => parseShapeScript(shader(option)));
  for (const option of [line + "\nmaxBend .01", "segments 1", "maxBend 0"])
    assert.throws(
      () =>
        parseShapeScript(
          shader(option)
            .replace("strands gridXZ", "")
            .replace("maxWidth .003", ""),
        ),
      /strands/,
    );
});
