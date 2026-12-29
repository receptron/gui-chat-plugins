// `glsl`: a validated `shade` function the material's shader calls for its
// colour. What is checked here is the material's side of it: that the text
// is validated again before a shader is made of it, that the shader calls it
// for the colour the lights then fall on and nothing else of the shader is
// lost, that two functions are never one program, and what the builder does
// with it: which of a function, a noise and a grain is drawn, where it ends,
// which shapes share a material, what a host that draws no textures gets,
// and how many a model may have. The syntax is the parser's and is tested
// with it: here a script's tree is given its `glsl` directly.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  ShapeScriptLimitError,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import type { SceneNode } from "../src/shapescript/types";
import {
  MAX_GLSL_PROGRAMS,
  applyGlsl,
  glslDrawnOn,
  glslOf,
} from "../src/shapescript/glslMaterial";
import { validateGlsl } from "../src/shapescript/glsl";
import { grainAskedOf } from "../src/shapescript/grain";
import { noiseOf } from "../src/shapescript/noise";
import { createModelDisplay } from "../src/display/instancing";

const shade = (k: number): string =>
  `vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * ${k}.0); return base * (0.5 + 0.5 * v); }`;
const STRIPES = shade(6);

type Loose = {
  type: string;
  properties?: Record<string, unknown>;
  children?: Loose[];
  commands?: Loose[];
  body?: Loose[];
};
/** A script's tree, with `glsl` put where the script says `GLSL <n>` would
 *  be: each shape named `gN` gets `values[N]` as its own property, and each
 *  `opacity 1 - N` line (a line of a scope) becomes a `glsl` line of it. */
const tree = (script: string, values: (string | null)[]): SceneNode[] => {
  const nodes = parseShapeScript(script) as unknown as Loose[];
  const visit = (list: Loose[]): void => {
    list.forEach((node, i) => {
      const name = (node.properties?.name as { value?: string } | undefined)
        ?.value;
      const own = /^g(\d+)$/.exec(name ?? "");
      if (own && node.properties) {
        Reflect.deleteProperty(node.properties, "name");
        node.properties.glsl = values[Number(own[1])];
      }
      const line = node as unknown as {
        property?: string;
        value?: { type?: string; value?: number };
      };
      if (node.type === "material" && line.property === "metallicity") {
        const at = line.value?.value ?? 0;
        if (at >= 100)
          list[i] = {
            type: "material",
            property: "glsl",
            value: { type: "number", value: 0 },
            glsl: values[at - 100],
          } as unknown as Loose;
      }
      for (const inner of [node.children, node.commands, node.body])
        if (Array.isArray(inner)) visit(inner);
    });
  };
  visit(nodes);
  return nodes as unknown as SceneNode[];
};
const meshesOf = (group: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};
const build = (
  script: string,
  values: (string | null)[],
  options: ConversionOptions = {},
): THREE.MeshStandardMaterial[] => {
  const group = astToThreeJS(tree(script, values), options);
  assert.deepEqual(sceneInfoOf(group).warnings, []);
  return meshesOf(group).map(
    (mesh) => mesh.material as THREE.MeshStandardMaterial,
  );
};
/** The shader three would compile for `material`, after its own hook. */
const compiled = (material: THREE.Material) => {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    undefined as unknown as THREE.WebGLRenderer,
  );
  return shader;
};

describe("a material with a `glsl` function", () => {
  it("is given only what validates, again, and is untouched by what does not", () => {
    const material = new THREE.MeshStandardMaterial();
    for (const bad of [
      "",
      "void main() { gl_FragColor = vec4(1.0); }",
      "float shade(vec3 p) { return 1.0; }",
    ]) {
      assert.throws(() => applyGlsl(material, bad), Error, bad);
      assert.equal(glslOf(material), undefined);
      assert.equal(glslDrawnOn(material), false);
      assert.equal(Object.hasOwn(material, "onBeforeCompile"), false);
      assert.equal(Object.hasOwn(material, "customProgramCacheKey"), false);
    }
    // What is kept and compiled is what the validator gave back.
    const spaced = STRIPES.replace("{ ", "{\n  ").replace("; }", ";\n}\n");
    applyGlsl(material, spaced);
    assert.equal(glslOf(material), validateGlsl(spaced));
    assert.ok(glslDrawnOn(material));
    assert.ok(compiled(material).fragmentShader.includes(validateGlsl(spaced)));
    // A copy is a plain material.
    assert.equal(glslOf(material.clone()), undefined);
  });

  it("is called for the colour the lights fall on, in the shape's own frame", () => {
    const material = new THREE.MeshStandardMaterial();
    applyGlsl(material, STRIPES);
    const { vertexShader, fragmentShader } = compiled(material);
    const plain = THREE.ShaderLib.physical;
    // Declared once, before `main`; called once, with the colour so far,
    // after the colour is read and before anything is lit.
    const declared = fragmentShader.indexOf("vec3 shade(");
    const call = fragmentShader.indexOf(
      "shade(vGlslPosition, glslNormal, diffuseColor.rgb)",
    );
    assert.ok(declared > 0 && declared < fragmentShader.indexOf("void main()"));
    assert.equal(fragmentShader.split("vec3 shade(").length, 2);
    assert.ok(call > fragmentShader.indexOf("#include <color_fragment>"));
    assert.ok(
      call < fragmentShader.indexOf("#include <lights_physical_fragment>"),
    );
    assert.match(fragmentShader, /diffuseColor\.rgb = vec3\(\s*glslShaded/);
    // Everything the shader had is still there, in its order.
    const chunks = (text: string) => text.match(/#include <\w+>/g);
    assert.deepEqual(chunks(fragmentShader), chunks(plain.fragmentShader));
    assert.deepEqual(chunks(vertexShader), chunks(plain.vertexShader));
    // The point and the normal are the shape's own, in the model's units.
    assert.match(vertexShader, /vGlslPosition = position \* glslFrame;/);
    assert.match(vertexShader, /vGlslNormal = normal \/ glslFrame;/);
  });

  it("is a program of its own function, and one for the same function", () => {
    const made = (source: string): THREE.MeshStandardMaterial => {
      const material = new THREE.MeshStandardMaterial();
      applyGlsl(material, source);
      return material;
    };
    const [a, b, c] = [made(STRIPES), made(STRIPES), made(shade(7))];
    assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
    assert.notEqual(a.customProgramCacheKey(), c.customProgramCacheKey());
    // (Three tells two hooks apart by their text, which is the same here.)
    assert.equal(a.onBeforeCompile.toString(), c.onBeforeCompile.toString());
    assert.notEqual(compiled(a).fragmentShader, compiled(c).fragmentShader);
    // Given another, a material is the other's program.
    applyGlsl(a, shade(7));
    assert.equal(a.customProgramCacheKey(), c.customProgramCacheKey());
    assert.equal(compiled(a).fragmentShader, compiled(c).fragmentShader);
  });
});

describe("`glsl`, as a model is built with it", () => {
  it("is the shape's, its scope's, and ended by `glsl none` and by its block", () => {
    const [own, scoped, ended, inner, after] = build(
      [
        'cube { name "g0" }',
        'group {\n metallicity 101\n cube\n cube { name "g2" }\n cube { name "g0" }\n}',
        "cube",
      ].join("\n"),
      [STRIPES, shade(7), null],
    ) as [
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
    ];
    assert.equal(glslOf(own), validateGlsl(STRIPES));
    assert.ok(glslDrawnOn(own));
    assert.equal(glslOf(scoped), validateGlsl(shade(7)));
    assert.equal(glslOf(ended), undefined);
    assert.equal(Object.hasOwn(ended, "onBeforeCompile"), false);
    // A shape's own takes its scope's place.
    assert.equal(glslOf(inner), validateGlsl(STRIPES));
    assert.equal(glslOf(after), undefined);
    // Nothing is left on the material for a host to trip on.
    for (const material of [own, scoped, ended])
      assert.equal("glsl" in material.userData, false);
    // The colour is the shape's all the same: what an export shows.
    assert.deepEqual(own.color.toArray(), after.color.toArray());
  });

  it("takes a noise's and a grain's place, and they take its", () => {
    const [overNoise, overGrain, noisy, grained, both, none] = build(
      [
        "group {\n noise bump 1\n metallicity 100\n cube\n}",
        "group {\n grain x\n metallicity 100\n cube\n}",
        "group {\n metallicity 100\n noise bump 1\n cube\n}",
        "group {\n metallicity 100\n cube { grain x }\n}",
        // Read together, of one shape's own lines: the function.
        'cube {\n name "g0"\n noise bump 1\n grain x\n}',
        // `glsl none` ends a function, and there was none: the noise stays.
        "group {\n noise bump 1\n metallicity 101\n cube\n}",
      ].join("\n"),
      [STRIPES, null],
    ) as THREE.MeshStandardMaterial[] as [
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
    ];
    for (const material of [overNoise, overGrain, both]) {
      assert.ok(glslDrawnOn(material));
      assert.equal(noiseOf(material), undefined);
      assert.equal(grainAskedOf(material), undefined);
      assert.equal(material.map, null);
    }
    assert.equal(glslOf(noisy), undefined);
    assert.ok(noiseOf(noisy));
    assert.equal(glslOf(grained), undefined);
    assert.ok(grainAskedOf(grained));
    assert.equal(glslOf(none), undefined);
    assert.ok(noiseOf(none));
  });

  it("is one material for shapes alike, and another for another function", () => {
    // A repeat written the same way takes the first one's material; a
    // shape alike but for its function does not.
    const materials = build(
      [
        'for i in 1 to 3 {\n cube {\n  name "g0"\n  position (i * 2) 0 0\n }\n}',
        'cube {\n name "g1"\n position 0 2 0\n}',
        'cube {\n name "g0"\n position 0 4 0\n}',
        "cube {\n position 0 6 0\n}",
      ].join("\n"),
      [STRIPES, shade(7)],
    );
    assert.equal(materials.length, 6);
    assert.equal(new Set(materials).size, 3);
    assert.deepEqual(
      materials.map((material) => materials.indexOf(material)),
      [0, 0, 0, 3, 0, 5],
    );
    assert.deepEqual(materials.map(glslOf), [
      ...Array.from({ length: 3 }, () => validateGlsl(STRIPES)),
      validateGlsl(shade(7)),
      validateGlsl(STRIPES),
      undefined,
    ]);
  });

  it("batches repeated geometry with the same validated GLSL material", () => {
    const group = astToThreeJS(
      tree(
        'for i in 1 to 6 {\n cube {\n  name "g0"\n  position (i * 2) 0 0\n }\n}',
        [STRIPES],
      ),
    );
    const display = createModelDisplay(group);
    assert.equal(display.stats.instances, 6);
    assert.equal(display.stats.batches, 1);
    assert.equal(display.stats.drawn, 1);
  });

  it("is kept and not drawn where no textures are, or a picture is", () => {
    const [plain] = build('cube { name "g0" }', [STRIPES], {
      drawTextures: false,
    }) as [THREE.MeshStandardMaterial];
    assert.equal(glslOf(plain), validateGlsl(STRIPES));
    assert.equal(glslDrawnOn(plain), false);
    assert.equal(Object.hasOwn(plain, "onBeforeCompile"), false);
    const group = astToThreeJS(
      tree('cube {\n name "g0"\n texture "test-pattern"\n}', [STRIPES]),
    );
    const [pictured] = meshesOf(group).map(
      (mesh) => mesh.material as THREE.MeshStandardMaterial,
    ) as [THREE.MeshStandardMaterial];
    assert.equal(glslOf(pictured), undefined);
  });

  it("is refused before a shader is made, where it is not a function", () => {
    assert.throws(
      () =>
        astToThreeJS(tree('cube { name "g0" }', ["void main() { discard; }"])),
      Error,
    );
  });

  it(`is ${MAX_GLSL_PROGRAMS} functions a model at most`, () => {
    const cubes = (n: number) =>
      Array.from(
        { length: n },
        (_, i) => `cube {\n name "g${i}"\n position ${i * 2} 0 0\n}`,
      ).join("\n");
    const sources = Array.from({ length: MAX_GLSL_PROGRAMS + 1 }, (_, i) =>
      shade(i + 1),
    );
    const most = build(cubes(MAX_GLSL_PROGRAMS), sources);
    assert.equal(new Set(most.map(glslOf)).size, MAX_GLSL_PROGRAMS);
    // The same function again is not another.
    build(cubes(MAX_GLSL_PROGRAMS + 1), [
      ...sources.slice(0, MAX_GLSL_PROGRAMS),
      shade(1),
    ]);
    for (const options of [{}, { drawTextures: false as const }])
      assert.throws(
        () =>
          astToThreeJS(tree(cubes(MAX_GLSL_PROGRAMS + 1), sources), options),
        (error: unknown) =>
          error instanceof ShapeScriptLimitError &&
          error.message.includes(`${MAX_GLSL_PROGRAMS} different functions`),
      );
  });
});
