// `glsl` and the materials a script has without defining them (`material
// gold`, `wood`, `marble` …), from the script's text to the material: the
// real parser, nothing put into its tree. What is checked: that a function
// written on a shape, on a line of a scope and in a `material { … }` is the
// one the material holds, as the validator gave it back; that `glsl none`
// ends it there and a line that says nothing of it leaves it; and that every
// preset ends a function in force, as it ends a grain and a noise, whether
// or not it has a pattern of its own, while what follows the preset is still
// laid over it. How a line is read is `test_glsl_parser`'s; how the shader is
// made, and which of a function, a noise and a grain is drawn,
// `test_glsl_material`'s.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { FINISHES, MATERIAL_PRESETS } from "../src/shapescript/evaluator";
import { validateGlsl } from "../src/shapescript/glsl";
import { glslOf } from "../src/shapescript/glslMaterial";
import { grainAskedOf } from "../src/shapescript/grain";
import { noiseOf } from "../src/shapescript/noise";
import { at } from "../src/shapescript/at";

const shade = (k: number): string =>
  `vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * ${k}.0); return base * (0.5 + 0.5 * v); }`;
const A = shade(6);
const B = shade(7);
const KEPT_A = validateGlsl(A);
const KEPT_B = validateGlsl(B);

/** The material of each mesh a script builds, in order; no warnings. */
const materialsOf = (script: string): THREE.MeshStandardMaterial[] => {
  const group = astToThreeJS(parseShapeScript(script));
  assert.deepEqual(sceneInfoOf(group).warnings, []);
  const materials: THREE.MeshStandardMaterial[] = [];
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    materials.push(
      (Array.isArray(mesh.material)
        ? at(mesh.material, 0)
        : mesh.material) as THREE.MeshStandardMaterial,
    );
  });
  return materials;
};
/** The function of each mesh a script builds, in order. */
const functionsOf = (script: string): (string | undefined)[] =>
  materialsOf(script).map(glslOf);

const PRESETS = { ...MATERIAL_PRESETS, ...FINISHES };
const NAMES = Object.keys(PRESETS);

describe("`glsl` in a script, from its text to the material", () => {
  it("is the shape's own, and no other shape's", () => {
    assert.deepEqual(functionsOf(`cube { glsl "${A}" }\ncube`), [
      KEPT_A,
      undefined,
    ]);
    // Written over several lines, it is the same function.
    const spread = A.replace("{ ", "{\n  ").replace("; }", ";\n}");
    assert.notEqual(spread, A);
    assert.deepEqual(functionsOf(`cube { glsl "${spread}" }`), [KEPT_A]);
  });

  it("is a scope's from its line on, until `glsl none` or the block's end", () => {
    assert.deepEqual(
      functionsOf(
        [
          "cube",
          "group {",
          `  glsl "${A}"`,
          "  cube",
          `  cube { glsl "${B}" }`,
          "  cube { glsl none }",
          "  cube { color 1 0 0 }",
          "  group { cube }",
          "  glsl none",
          "  cube",
          "}",
          "cube",
        ].join("\n"),
      ),
      [
        undefined,
        KEPT_A,
        KEPT_B,
        undefined,
        KEPT_A,
        KEPT_A,
        undefined,
        undefined,
      ],
    );
  });

  it("is a defined material's, and `glsl none` in one ends the one in force", () => {
    const script = [
      `define striped material {\n color 0.2 0.4 0.8\n glsl "${A}"\n}`,
      "define plain material { glsl none }",
      "define red material { color 1 0 0 }",
      "cube { material striped }",
      "group {",
      "  material striped",
      "  cube",
      // A material that says nothing of a function leaves it.
      "  cube { material red }",
      "  cube { material plain }",
      `  cube {\n material striped\n glsl "${B}"\n}`,
      "  material plain",
      "  cube",
      "}",
    ].join("\n");
    assert.deepEqual(functionsOf(script), [
      KEPT_A,
      KEPT_A,
      KEPT_A,
      undefined,
      KEPT_B,
      undefined,
    ]);
    const [, , red] = materialsOf(script);
    assert.deepEqual(red?.color.toArray(), [1, 0, 0]);
  });

  it("takes the place of a grain and a noise, and they of it", () => {
    const [overGrain, overNoise, grained, noised] = materialsOf(
      [
        `group {\n grain y\n cube { glsl "${A}" }\n}`,
        `group {\n noise color 1 0 0\n cube { glsl "${A}" }\n}`,
        `group {\n glsl "${A}"\n cube { grain y }\n}`,
        `group {\n glsl "${A}"\n cube { noise color 1 0 0 }\n}`,
      ].join("\n"),
    );
    assert.ok(overGrain && overNoise && grained && noised);
    assert.equal(glslOf(overGrain), KEPT_A);
    assert.equal(grainAskedOf(overGrain), undefined);
    assert.equal(glslOf(overNoise), KEPT_A);
    assert.equal(noiseOf(overNoise), undefined);
    assert.equal(glslOf(grained), undefined);
    assert.ok(grainAskedOf(grained));
    assert.equal(glslOf(noised), undefined);
    assert.ok(noiseOf(noised));
  });
});

describe("a preset material and a `glsl` function", () => {
  it("has presets with and without a pattern of their own to test", () => {
    // `gold` has neither a grain nor a noise to take the function's place:
    // the case a preset's own pattern does not cover.
    for (const name of ["gold", "silver", "metal", "ceramic", "glass"]) {
      assert.equal(PRESETS[name]?.grain, null, name);
      assert.equal(PRESETS[name]?.noise, null, name);
    }
    assert.ok(PRESETS.wood?.grain);
    assert.ok(PRESETS.marble?.noise);
    // None says anything of a function itself.
    for (const name of NAMES) assert.equal(PRESETS[name]?.glsl, undefined);
  });

  for (const name of NAMES) {
    it(`\`material ${name}\` ends the function in force`, () => {
      const preset = PRESETS[name];
      assert.ok(preset);
      const [onShape, sibling, afterLine, plain] = materialsOf(
        [
          "group {",
          `  glsl "${A}"`,
          `  cube { material ${name} }`,
          "  cube",
          `  material ${name}`,
          "  cube",
          "}",
          `cube { material ${name} }`,
        ].join("\n"),
      );
      assert.ok(onShape && sibling && afterLine && plain);
      // The shape's preset is the shape's: the scope's function goes on.
      assert.equal(glslOf(onShape), undefined);
      assert.equal(glslOf(sibling), KEPT_A);
      assert.equal(glslOf(afterLine), undefined);
      // And it is the preset whole, as it is where no function was.
      for (const material of [onShape, afterLine]) {
        assert.deepEqual(material.color.toArray(), plain.color.toArray());
        assert.equal(material.metalness, plain.metalness);
        assert.equal(material.roughness, plain.roughness);
        assert.equal(material.opacity, plain.opacity);
        assert.deepEqual(grainAskedOf(material), grainAskedOf(plain));
        assert.deepEqual(noiseOf(material), noiseOf(plain));
        assert.deepEqual(grainAskedOf(material), preset.grain ?? undefined);
        assert.deepEqual(noiseOf(material), preset.noise ?? undefined);
      }
    });

    it(`a function after \`material ${name}\` is laid over it`, () => {
      const preset = PRESETS[name];
      assert.ok(preset);
      const [own, scoped, reversed] = materialsOf(
        [
          `cube {\n material ${name}\n glsl "${A}"\n}`,
          `group {\n material ${name}\n glsl "${B}"\n cube\n}`,
          // A shape's own lines are read together: the preset first.
          `cube {\n glsl "${A}"\n material ${name}\n}`,
        ].join("\n"),
      );
      assert.ok(own && scoped && reversed);
      assert.equal(glslOf(own), KEPT_A);
      assert.equal(glslOf(scoped), KEPT_B);
      assert.equal(glslOf(reversed), KEPT_A);
      // The function takes the preset's pattern's place; the rest stays.
      for (const material of [own, scoped, reversed]) {
        assert.equal(grainAskedOf(material), undefined);
        assert.equal(noiseOf(material), undefined);
        assert.equal(material.metalness, preset.metallicity);
        assert.equal(material.roughness, preset.roughness);
      }
    });
  }

  it("is not ended by a script's own material of a preset's name", () => {
    assert.deepEqual(
      functionsOf(
        [
          "define gold material { color 1 0.8 0.2 }",
          `glsl "${A}"`,
          "cube { material gold }",
          "material gold",
          "cube",
        ].join("\n"),
      ),
      [KEPT_A, KEPT_A],
    );
  });

  it("one preset after another leaves no function between them", () => {
    assert.deepEqual(
      functionsOf(
        [
          "material wood",
          `glsl "${A}"`,
          "cube",
          "material gold",
          "cube",
          "material marble",
          "cube",
          "glsl none",
          "cube",
        ].join("\n"),
      ),
      [KEPT_A, undefined, undefined, undefined],
    );
  });
});
