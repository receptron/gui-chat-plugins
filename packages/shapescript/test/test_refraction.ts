// `refraction`: glass that bends what is behind it, drawn by Three.js's
// MeshPhysicalMaterial. What is checked: how it is written and what is
// refused, that a script without it has the materials it had, what the
// material is given, that the viewers' shared parts (instances, reflections,
// omissions) treat it rightly, and what each export writes of it. How it looks
// is `scripts/verify-textures.ts --only refraction`, in a browser.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import {
  REFRACTION_DEFAULTS,
  REFRACTION_ROUGHNESS,
  refractionOf,
} from "../src/shapescript/refraction";
import { grainOf } from "../src/shapescript/grain";
import { noiseOf } from "../src/shapescript/noise";
import { createModelDisplay } from "../src/display/instancing";
import {
  METAL_REFLECTION,
  createViewerLighting,
} from "../src/display/lighting";
import { omittedEffects, sceneEffectsOf } from "../src/display/effects";
import { SHEET_DRAWS } from "../src/render/tool";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToStl } from "../src/export/stl";
import { sceneToUsdz } from "../src/export/usdz";
import { executePresentShapeScript, samples } from "../src/core/index";

const build = (script: string, options: ConversionOptions = {}): THREE.Group =>
  astToThreeJS(parseShapeScript(script), options);

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};

const drawnOn = (root: THREE.Object3D): THREE.MeshPhysicalMaterial[] =>
  meshesOf(root).map(
    (mesh) => [mesh.material].flat()[0] as THREE.MeshPhysicalMaterial,
  );

/** The material of each mesh of a script that warns of nothing. */
const materialsOf = (script: string, options: ConversionOptions = {}) => {
  const group = build(script, options);
  assert.deepEqual(sceneInfoOf(group).warnings, []);
  return drawnOn(group);
};

const materialOf = (script: string, options: ConversionOptions = {}) => {
  const [material] = materialsOf(script, options);
  assert.ok(material);
  return material;
};

const refractionsOf = (script: string) => materialsOf(script).map(refractionOf);

describe("the refraction line", () => {
  it("takes its options in any order, and the defaults for the rest", () => {
    const full = { transmission: 0.8, ior: 1.33, thickness: 2 };
    for (const line of [
      "refraction ior 1.33 thickness 2 transmission 0.8",
      "refraction transmission 0.8 ior 1.33 thickness 2",
      "refraction thickness 4 / 2 ior (1 + 0.33) transmission 0.8",
    ])
      assert.deepEqual(refractionOf(materialOf(`${line}\nsphere`)), full);
    assert.deepEqual(refractionsOf("refraction\nsphere"), [
      REFRACTION_DEFAULTS,
    ]);
    assert.deepEqual(refractionsOf("sphere { refraction ior 2 }"), [
      { ...REFRACTION_DEFAULTS, ior: 2 },
    ]);
  });

  it("is a command, a property and a line of a material", () => {
    const lens = { ...REFRACTION_DEFAULTS, ior: 1.7 };
    assert.deepEqual(
      refractionsOf(
        "group {\n refraction ior 1.7\n sphere\n cube\n}\nsphere\ncube { refraction ior 1.7 }",
      ),
      [lens, lens, undefined, lens],
    );
    assert.deepEqual(
      refractionsOf(
        "define lens material {\n color 0.9 1 1\n refraction ior 1.7\n}\nsphere { material lens }\ncube",
      ),
      [lens, undefined],
    );
  });

  it("is ended by `none` and by a preset, and begun afresh by another line", () => {
    assert.deepEqual(
      refractionsOf(
        "refraction ior 2 thickness 3\nsphere\nrefraction ior 1.2\nsphere\nrefraction none\nsphere\nrefraction\nmaterial ceramic\nsphere\nrefraction\nmaterial glass\nsphere",
      ),
      [
        { ...REFRACTION_DEFAULTS, ior: 2, thickness: 3 },
        { ...REFRACTION_DEFAULTS, ior: 1.2 },
        undefined,
        undefined,
        undefined,
      ],
    );
  });

  it("refuses what is out of range, saying the range", () => {
    for (const [line, said] of [
      ["ior 0.9", /`ior` to be from 1 .* to 2\.5 .*, not 0\.9/],
      ["ior 2.6", /`ior` to be from 1 .* to 2\.5 .*, not 2\.6/],
      ["transmission 1.1", /`transmission` to be from 0 .* to 1, not 1\.1/],
      ["transmission -0.1", /`transmission` to be from 0/],
      ["thickness -1", /`thickness` to be a finite number, 0 or more, not -1/],
      ["thickness 1 / 0", /refraction|zero|finite/i],
      ["ior 1.5 ior 1.6", /`refraction` takes one `ior`/],
      ["none ior 1.5", /`refraction none` takes nothing after it/],
    ] as const)
      assert.throws(() => build(`refraction ${line}\nsphere`), said, line);
  });

  it("keeps its ends: the least and the most of each", () => {
    assert.deepEqual(refractionsOf("refraction ior 1 thickness 0\nsphere")[0], {
      transmission: 1,
      ior: 1,
      thickness: 0,
    });
    assert.equal(materialOf("refraction ior 2.5\nsphere").ior, 2.5);
  });

  it("takes no word from a script that has its own", () => {
    const [box] = meshesOf(
      build("define refraction 2\ncube { size refraction }"),
    );
    assert.ok(box);
    const size = new THREE.Box3().setFromObject(box);
    assert.equal(size.max.x - size.min.x, 2);
    assert.deepEqual(refractionsOf("define refraction { cube }\nrefraction"), [
      undefined,
    ]);
    assert.deepEqual(
      refractionsOf(
        "define ior 1.4\ndefine thickness 3\nrefraction ior ior thickness thickness\nsphere",
      ),
      [{ transmission: 1, ior: 1.4, thickness: 3 }],
    );
  });
});

describe("the material of a refracting shape", () => {
  it("leaves glass and opacity without the line what they were", () => {
    const materials = materialsOf(
      "cube\nmaterial glass\nsphere\nopacity 0.5\nsphere",
    );
    for (const material of materials) {
      assert.equal(material.type, "MeshStandardMaterial");
      assert.equal(material.transmission, undefined);
    }
    assert.deepEqual(
      materials.map((one) => [one.opacity, one.transparent]),
      [
        [1, false],
        [0.3, true],
        [0.15, true],
      ],
    );
  });

  it("is clear by its transmission, not the preset's opacity", () => {
    const glass = materialOf(
      "sphere {\n material glass\n color 0.9 1 1\n refraction\n}",
    );
    assert.equal(glass.type, "MeshPhysicalMaterial");
    assert.equal(glass.opacity, 1);
    assert.equal(glass.transparent, false);
    const faded = materialOf(
      "sphere {\n material glass\n opacity 0.5\n refraction\n}",
    );
    assert.equal(faded.opacity, 0.5);
    assert.equal(faded.transparent, true);
  });

  it("is polished unless the script says how rough", () => {
    assert.equal(
      materialOf("refraction\nsphere").roughness,
      REFRACTION_ROUGHNESS,
    );
    assert.equal(
      materialOf("roughness 0.6\nrefraction\nsphere").roughness,
      0.6,
    );
  });

  it("is an ordinary one at transmission 0", () => {
    const solid = materialOf("refraction transmission 0\nsphere");
    assert.equal(solid.type, "MeshStandardMaterial");
  });

  it("is not a metal's, and says so", () => {
    const group = build("material metal\nrefraction\nsphere");
    assert.equal(drawnOn(group)[0]?.type, "MeshStandardMaterial");
    const { warnings } = sceneInfoOf(group);
    assert.equal(warnings.length, 1);
    assert.match(String(warnings[0]), /refraction.*metallicity/);
  });

  it("keeps its refraction through a clone of the model", () => {
    const group = build("refraction ior 1.7 thickness 2\nsphere");
    const [copy] = drawnOn(group.clone());
    assert.ok(copy);
    const lens = { transmission: 1, ior: 1.7, thickness: 2 };
    assert.deepEqual(refractionOf(copy), lens);
    assert.deepEqual(refractionOf(copy.clone()), lens);
  });

  it("is kept on each side of a cut, where the ior alone differs too", () => {
    for (const [line, ior] of [
      ["refraction none", undefined],
      ["refraction ior 1.3", 1.3],
    ] as const) {
      const group = build(
        `difference {\n sphere { refraction ior 1.7 }\n cube {\n position 0.5 0 0\n ${line}\n }\n}`,
      );
      const iors = meshesOf(group)
        .flatMap((mesh) => mesh.material)
        .map((one) => refractionOf(one)?.ior);
      assert.ok(iors.includes(1.7), line);
      assert.ok(iors.includes(ior), line);
    }
  });

  /** The fragment shader a material compiles to, from Three's own. */
  const shaderOf = (material: THREE.Material): string => {
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    material.onBeforeCompile(
      shader as unknown as Parameters<THREE.Material["onBeforeCompile"]>[0],
      {} as THREE.WebGLRenderer,
    );
    return shader.fragmentShader;
  };
  const CLEARED = /clamp\( 2\.0 \* transmittedLight\.a - 1\.0/;

  it("shows the page through it: the place it patches is still Three's", () => {
    assert.match(shaderOf(materialOf("refraction\nsphere")), CLEARED);
    assert.doesNotMatch(
      shaderOf(materialOf("material glass\nsphere")),
      CLEARED,
    );
  });

  it("keeps the shader of a noise and of a grain", () => {
    for (const [line, has] of [
      ["noise color 1 0 0", noiseOf],
      ["grain x", grainOf],
    ] as const) {
      const plain = materialOf(`${line}\nsphere`);
      const glass = materialOf(`${line}\nrefraction\nsphere`);
      assert.ok(has(glass), line);
      assert.match(shaderOf(glass), CLEARED);
      assert.ok(shaderOf(glass).length > shaderOf(plain).length, line);
      assert.notEqual(
        glass.customProgramCacheKey(),
        plain.customProgramCacheKey(),
      );
    }
  });

  it("is refracting, with no shader of ours, where pictures are not drawn", () => {
    const material = materialOf("refraction ior 1.7\nsphere", {
      drawTextures: false,
    });
    assert.equal(refractionOf(material)?.ior, 1.7);
    assert.doesNotMatch(shaderOf(material), CLEARED);
  });
});

describe("a refracting shape in the viewers", () => {
  it("is drawn by itself, where the same shapes without it are instances", () => {
    // Without its pictures: the shader a refraction has with them would keep
    // it from being an instance whatever the display thought of it.
    const many = (line: string) => {
      const group = build(
        `${line}\nfor i in 1 to 40 {\n sphere { position i 0 0 }\n}`,
        { drawTextures: false },
      );
      return createModelDisplay(group).stats.batches;
    };
    assert.equal(many("color red"), 1);
    assert.equal(many("refraction"), 0);
  });

  it("reflects the room under the default lights, and plain glass does not", () => {
    const texture = new THREE.Texture();
    const lighting = createViewerLighting(
      new THREE.Scene(),
      {
        toneMapping: THREE.NoToneMapping,
        toneMappingExposure: 1,
        shadowMap: { enabled: false },
      } as unknown as THREE.WebGLRenderer,
      { makeEnvironment: () => ({ texture, dispose: () => {} }) },
    );
    const group = build(
      "roughness 0\nrefraction transmission 0.5\nsphere\nmaterial glass\nsphere",
    );
    lighting.setSubject(group);
    const [lens, plain] = drawnOn(group);
    assert.equal(lens?.envMap, texture);
    assert.equal(lens?.envMapIntensity, METAL_REFLECTION / 2);
    assert.equal(plain?.envMap, null);
    lighting.setSubject(null);
    assert.equal(lens?.envMap, null);
    lighting.dispose();
  });

  it("is counted, and named where a picture leaves it out", () => {
    const effects = sceneEffectsOf(build("refraction\nsphere"));
    assert.equal(effects.refraction, 1);
    assert.equal(effects.blended, 0);
    assert.deepEqual(omittedEffects(effects, SHEET_DRAWS), []);
    assert.match(
      omittedEffects(effects, { ...SHEET_DRAWS, refraction: false }).join(),
      /`refraction` on 1 material \(drawn solid\)/,
    );
  });
});

describe("a refracting shape in an export", () => {
  interface GlbMaterial {
    alphaMode?: string;
    extensions?: Record<string, Record<string, number>>;
  }
  const glbOf = (bytes: Uint8Array): { materials: GlbMaterial[] } => {
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    const json = bytes.subarray(20, 20 + view.getUint32(12, true));
    return JSON.parse(new TextDecoder().decode(json)) as {
      materials: GlbMaterial[];
    };
  };

  it("is in a GLB by the format's own extensions", async () => {
    const { materials } = glbOf(
      await shapeScriptToGlb(
        "refraction ior 1.7 thickness 2 transmission 0.8\nsphere",
      ),
    );
    assert.equal(materials.length, 1);
    assert.equal(materials[0]?.alphaMode ?? "OPAQUE", "OPAQUE");
    const said = materials[0]?.extensions ?? {};
    assert.equal(said.KHR_materials_transmission?.transmissionFactor, 0.8);
    assert.equal(said.KHR_materials_volume?.thicknessFactor, 2);
    assert.equal(said.KHR_materials_ior?.ior, 1.7);
  });

  it("shares a GLB material between shapes alike, and not between two iors", async () => {
    const two = (second: string) =>
      build(
        `group {\n refraction ior 1.7\n sphere\n}\ngroup {\n refraction ior ${second}\n cube\n}`,
      );
    const count = async (second: string) =>
      glbOf(await sceneToGlb(two(second))).materials.length;
    assert.equal(await count("1.7"), 1);
    assert.equal(await count("1.6"), 2);
  });

  it("says nothing of it in a GLB of plain glass", async () => {
    const { materials } = glbOf(await shapeScriptToGlb("material glass\ncube"));
    assert.equal(materials[0]?.alphaMode, "BLEND");
    assert.doesNotMatch(JSON.stringify(materials), /transmission|volume/);
  });

  it("is see-through in a USDZ, and the model is left as it was", async () => {
    const group = build(
      "refraction ior 1.7\nsphere\nrefraction transmission 0.5\ncube { position 2 0 0 }\nrefraction none\ncube { position 4 0 0 }",
    );
    const before = drawnOn(group);
    // The archive is stored, not compressed: its text is there to read.
    const text = new TextDecoder("latin1").decode(await sceneToUsdz(group));
    const opacities = [...text.matchAll(/inputs:opacity = ([\d.]+)/g)].map(
      (match) => Math.round(Number(match[1]) * 1000) / 1000,
    );
    assert.deepEqual(opacities.sort(), [0.3, 0.65, 1]);
    assert.match(text, /inputs:ior = 1\.7\b/);
    assert.deepEqual(drawnOn(group), before);
    assert.deepEqual(
      before.map((one) => [refractionOf(one)?.transmission, one.opacity]),
      [
        [1, 1],
        [0.5, 1],
        [undefined, 1],
      ],
    );
  });

  it("is the shape alone in an STL", async () => {
    assert.deepEqual(
      await shapeScriptToStl("refraction\nsphere"),
      await shapeScriptToStl("sphere"),
    );
  });
});

describe("the refraction sample", () => {
  const sample = samples.find((one) => one.name === "Refraction");
  const { script } = sample?.args as { script: string };

  it("has one refracting ball, with all that is behind it opaque", async () => {
    const effects = sceneEffectsOf(build(script));
    assert.equal(effects.refraction, 1);
    assert.equal(effects.blended, 0);
    assert.ok(effects.metal > 0);
    assert.equal(effects.lights, 0, "seen under the default lights");
    const result = await executePresentShapeScript({} as never, {
      title: "Crystal Ball on Brass",
      script,
    });
    assert.doesNotMatch(result.message, /Not rendered|error|warning/i);
  });
});
