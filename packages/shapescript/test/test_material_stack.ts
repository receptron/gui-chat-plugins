import assert from "node:assert/strict";
import { it } from "node:test";
import { Evaluator } from "../src/shapescript/evaluator";
import {
  parseShapeScript,
  partDirectives,
  linkParts,
} from "../src/shapescript/parser";
const shell = `material {
 coverageMode mask
 displacement .012
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  return Surface(base,.006,vec3(.0),.7,.0,p.y);
 }"
}`;
it("retains coverage and displacement in published and imported material definitions", () => {
  const src = "export define Shell " + shell;
  const [ex] = partDirectives(src).exports;
  assert.equal(ex?.shader, "material");
  assert.equal(ex?.block, shell);
  const linked = linkParts(
    'import "demo/shell@1.0" as Plate',
    new Map([["demo/shell@1.0", shell]]),
  );
  for (const text of [src, linked, "define Local " + shell]) {
    const [def] = parseShapeScript(text);
    assert.ok(def?.type === "define" && def.value);
    const value = new Evaluator().evaluate(def.value);
    assert.ok(
      value &&
        typeof value === "object" &&
        "kind" in value &&
        value.kind === "material",
    );
    assert.equal(value.displacement, 0.012);
    assert.equal(value.coverageMode, "mask");
    assert.ok(value.glsl?.startsWith("Surface shade"));
  }
});
it("rejects invalid displacement and coverage combinations", () => {
  const shader = (body: string) =>
    parseShapeScript(`define Relief shader {\n${body}\n}`);
  const color = 'glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { return base; }"';
  const height =
    'glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base,.03); }"';
  shader(height + "\ndisplacement .04");
  for (const bad of [
    "displacement 1",
    color + "\ndisplacement 1",
    color + "\ncoverageMode mask",
    height + "\ndisplacement 0",
    height + "\ndisplacement -2",
    height + "\ndisplacement 1\ndisplacement 2",
  ])
    assert.throws(() => shader(bad));
  assert.throws(
    () =>
      parseShapeScript(
        "export define Shell " + shell.replace("mask", "cutout"),
      ),
    /displacement/,
  );
});
it("stacks four overlays in order and clears earlier layers on none", () => {
  const stack = (names: string[]) => {
    const [cube] = parseShapeScript(
      `cube {\n${names.map((n) => "overlay " + n).join("\n")}\n}`,
    );
    assert.ok(cube?.type === "shape");
    const seen = [];
    for (let layer = cube.properties.overlay; layer; layer = layer.previous)
      seen.unshift(layer.name);
    return seen;
  };
  const names = ["A", "B", "C", "D"];
  assert.deepEqual(stack(names), names);
  assert.throws(() => stack([...names, "E"]), /four overlays/);
  assert.deepEqual(stack([...names, "none", "E"]), ["E"]);
  assert.deepEqual(stack([...names, "none"]), [null]);
});

it("distinguishes named overlays on exported models from scene captions", () => {
  assert.equal(
    partDirectives("export define Panel {\n cube {\n overlay Moss\n }\n}")
      .sceneOnly,
    false,
  );
  assert.equal(partDirectives('overlay {\n text "Caption"\n}').sceneOnly, true);
});
