// `material wood`, `metal`, `ceramic` and `glass`, and `grain`: the presets
// are ordinary material values a script has without defining them, and a
// grain is drawn by the material's shader over the colour. What is checked:
// what each preset sets and that the properties after it change it, that a
// script's own definitions of the same names are the script's, how a grain is
// written and what is refused, that its seed is its own (the same numbers
// every time, and nothing to do with `seed` and `rnd`), that no geometry
// differs for it, and what a host or a format that draws no grain gets: the
// colour. How it looks is `scripts/verify-materials.ts`, in a browser.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { MATERIAL_PRESETS } from "../src/shapescript/evaluator";
import {
  GRAIN_RING,
  grainNoise,
  grainOf,
  grainUniforms,
} from "../src/shapescript/grain";
import { textureProjectionOf } from "../src/shapescript/textures";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { executePresentShapeScript, samples } from "../src/core/index";
import { at } from "../src/shapescript/at";

const model = (script: string, options: ConversionOptions = {}): THREE.Group =>
  astToThreeJS(parseShapeScript(script), options);
const meshesOf = (group: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};
/** The material of each mesh a script builds, in order; no warnings. */
const materialsOf = (
  script: string,
  options: ConversionOptions = {},
): THREE.MeshStandardMaterial[] => {
  const group = model(script, options);
  assert.deepEqual(sceneInfoOf(group).warnings, []);
  return meshesOf(group).map(
    (mesh) =>
      (Array.isArray(mesh.material)
        ? at(mesh.material, 0)
        : mesh.material) as THREE.MeshStandardMaterial,
  );
};
const materialOf = (script: string, options: ConversionOptions = {}) =>
  at(materialsOf(script, options), 0);
const rgb = (material: THREE.MeshStandardMaterial): number[] =>
  material.color.toArray().map((c) => Math.round(c * 100) / 100);
const scriptOf = (name: string): string =>
  (samples.find((sample) => sample.name === name)?.args as { script: string })
    .script;

describe("material presets", () => {
  it("each sets a whole material", () => {
    for (const [name, preset] of Object.entries(MATERIAL_PRESETS)) {
      const material = materialOf(`material ${name}\ncube`);
      assert.deepEqual(rgb(material), preset.color?.slice(0, 3), name);
      assert.equal(material.metalness, preset.metallicity, name);
      assert.equal(material.roughness, preset.roughness, name);
      assert.equal(material.opacity, preset.presetOpacity, name);
      assert.equal(material.transparent, name === "glass", name);
      assert.equal(grainOf(material) !== undefined, name === "wood", name);
    }
    assert.deepEqual(Object.keys(MATERIAL_PRESETS), [
      "wood",
      "metal",
      "ceramic",
      "glass",
    ]);
  });

  it("is written wherever a material is", () => {
    const [command, property, value] = materialsOf(
      "group {\n material metal\n cube\n}\ncube { material metal }\ndefine steel metal\ncube { material steel }",
    );
    for (const material of [command, property, value]) {
      assert.equal(material?.metalness, 1);
      assert.equal(material?.roughness, 0.3);
    }
  });

  it("the properties after one change it", () => {
    const brass = materialOf(
      "material metal\ncolor 0.8 0.6 0.2\nroughness 0.1\ncube",
    );
    assert.deepEqual(rgb(brass), [0.8, 0.6, 0.2]);
    assert.equal(brass.metalness, 1);
    assert.equal(brass.roughness, 0.1);
    // A colour keeps the grain, and the glass's opacity.
    const walnut = materialOf(
      "cube {\n material wood\n color 0.4 0.26 0.16\n}",
    );
    assert.deepEqual(rgb(walnut), [0.4, 0.26, 0.16]);
    assert.equal(grainOf(walnut)?.axis, "y");
    const green = materialOf("material glass\ncolor 0.2 0.7 0.3\ncube");
    assert.equal(green.opacity, 0.3);
    // `opacity` multiplies, as it does everywhere.
    const faint = materialOf("material glass\nopacity 0.5\ncube");
    assert.ok(Math.abs(faint.opacity - 0.15) < 1e-12);
    const lit = materialOf(
      "material ceramic\nglow 0.2 0 0\nmetallicity 0.5\ncube",
    );
    assert.equal(lit.emissive.r, 0.2);
    assert.equal(lit.metalness, 0.5);
  });

  it("one after another leaves nothing of the one before", () => {
    const [glass, wood, metal] = materialsOf(
      "material glass\ncube\nmaterial wood\ncube\nmaterial metal\ncube",
    );
    assert.equal(glass?.opacity, 0.3);
    assert.equal(wood?.opacity, 1);
    assert.equal(wood?.transparent, false);
    assert.ok(wood && grainOf(wood));
    assert.ok(metal && !grainOf(metal));
    assert.equal(metal?.map, null);
    // A script's `opacity` is the scope's, and outlasts a preset as before.
    assert.equal(materialOf("opacity 0.5\nmaterial wood\ncube").opacity, 0.5);
    // A preset ends with its block.
    const [inside, outside] = materialsOf(
      "group {\n material glass\n cube\n}\ncube",
    );
    assert.equal(inside?.opacity, 0.3);
    assert.equal(outside?.opacity, 1);
    assert.equal(outside?.metalness, 0);
  });

  it("a script's own definition of the name is the script's", () => {
    // The chair as it was written before there were presets.
    const colour = materialOf(
      "define wood (0.72 0.52 0.33)\ncube { color wood }",
    );
    assert.deepEqual(rgb(colour), [0.72, 0.52, 0.33]);
    assert.equal(grainOf(colour), undefined);
    const own = materialOf(
      "define glass material {\n color 1 0 0\n roughness 0.9\n}\nmaterial glass\ncube",
    );
    assert.deepEqual(rgb(own), [1, 0, 0]);
    assert.equal(own.opacity, 1);
    assert.equal(own.roughness, 0.9);
    // Blocks, functions, options and loop variables of the names.
    assert.equal(
      materialsOf(
        "define metal {\n cube\n}\ndefine ceramic(n) {\n n * 2\n}\nmetal\ncube { size ceramic(1) }\nfor glass in 1 to 2 {\n sphere { size glass }\n}",
      ).length,
      4,
    );
    // And of `grain`, which is not a keyword either.
    assert.equal(
      materialsOf(
        "define grain 2\ncube { size grain }\ndefine y 3\ncube { size grain y 1 }",
      ).length,
      2,
    );
    const block = materialsOf(
      "define grain {\n option y 1\n cube\n}\ngrain\ngrain { y 2 }",
    );
    assert.equal(block.length, 2);
    assert.equal(grainOf(at(block, 0)), undefined);
  });
});

describe("grain", () => {
  it("names the axis, the scale and the seed", () => {
    assert.deepEqual(grainOf(materialOf("material wood\ncube")), {
      axis: "y",
      scale: 1,
      seed: 0,
    });
    for (const axis of ["x", "y", "z"] as const) {
      const expected = { axis, scale: 0.5, seed: 7 };
      // As a command, as a property, in a material value, in either order,
      // with expressions, and on a colour that is no preset's.
      for (const script of [
        `material wood\ngrain ${axis} scale 0.5 seed 7\ncube`,
        `cube {\n material wood\n grain ${axis} seed 7 scale 0.5\n}`,
        `define oak material {\n color 0.6 0.4 0.2\n grain ${axis} scale 1 / 2 seed 3 + 4\n}\nmaterial oak\ncylinder`,
        `color 0.6 0.4 0.2\ngrain ${axis} scale 0.5 seed 7\nextrude {\n square\n}`,
        `define s 0.5\ndefine board {\n option piece 0\n bevel {\n  radius 0.1\n  cube {\n   material wood\n   grain ${axis} scale s seed piece\n  }\n }\n}\nboard { piece 7 }`,
      ])
        assert.deepEqual(grainOf(materialOf(script)), expected, script);
    }
    // A line says the whole grain: what it does not name is the default.
    assert.deepEqual(
      grainOf(materialOf("grain x scale 3 seed 4\ngrain z\ncube")),
      { axis: "z", scale: 1, seed: 0 },
    );
  });

  it("`grain none` ends it, and it ends with its block", () => {
    const [painted, scoped, after] = materialsOf(
      "cube {\n material wood\n grain none\n}\ngroup {\n grain x\n cube\n}\ncube",
    );
    assert.ok(painted && scoped && after);
    assert.equal(grainOf(painted), undefined);
    assert.equal(painted.map, null);
    assert.equal(painted.roughness, 0.6);
    assert.equal(grainOf(scoped)?.axis, "x");
    assert.equal(grainOf(after), undefined);
  });

  it("refuses what it cannot draw, and says why", () => {
    assert.throws(
      () => model("grain y scale 0\ncube"),
      /`grain` needs a `scale` greater than 0 .*not 0/,
    );
    assert.throws(() => model("grain y scale -1\ncube"), /greater than 0/);
    assert.throws(
      () => model("grain y seed 1 / 0\ncube"),
      /finite number for its `seed`/,
    );
    assert.throws(
      () => parseShapeScript("grain y seed 1 seed 2\ncube"),
      /`grain` takes one `seed`/,
    );
    assert.throws(
      () => parseShapeScript("grain x scale 1 scale 2"),
      /`grain` takes one `scale`/,
    );
    assert.throws(
      () => parseShapeScript("grain none seed 2"),
      /`grain none` takes nothing after it/,
    );
    assert.throws(
      () => parseShapeScript("grain x y\ncube"),
      /one statement per line/,
    );
  });

  it("a seed is the grain's own: not the script's `seed`, and no `rnd` is drawn", () => {
    const placed = (script: string) =>
      meshesOf(model(script)).map((mesh) => mesh.position.toArray());
    const scatter = "for i in 1 to 4 {\n cube { position rnd rnd rnd }\n}";
    assert.deepEqual(
      placed(`material wood\ngrain y seed 5\n${scatter}`),
      placed(scatter),
    );
    assert.deepEqual(
      placed(`seed 3\nmaterial wood\ngrain y scale 2 seed 99\n${scatter}`),
      placed(`seed 3\n${scatter}`),
    );
    // The script's seed changes where the cubes are and not the wood.
    const pieceOf = (script: string) =>
      grainUniforms(
        grainOf(materialOf(script)) as NonNullable<ReturnType<typeof grainOf>>,
      ).piece.toArray();
    assert.deepEqual(
      pieceOf("seed 1\ngrain y seed 5\ncube"),
      pieceOf("seed 2\ngrain y seed 5\ncube { position rnd 0 0 }"),
    );
  });

  it("the same seed is the same piece of wood, and another seed another", () => {
    const piece = (seed: number) =>
      grainUniforms({ axis: "y", scale: 1, seed }).piece.toArray();
    assert.deepEqual(piece(3), piece(3));
    assert.deepEqual(piece(0), piece(-0));
    const seen = new Set<string>();
    for (const seed of [0, 1, 2, 3, -1, 0.5, 1e9, 4294967296])
      seen.add(piece(seed).join());
    assert.equal(seen.size, 8);
    // Pinned: a change to the generator changes every model's wood.
    assert.deepEqual(
      piece(0).map((n) => Math.round(n * 1e6) / 1e6),
      PIECE_ZERO,
    );
    for (const seed of [0, 7, -3.25]) {
      const [x, y, u, v] = piece(seed) as [number, number, number, number];
      const away = Math.hypot(x, y);
      assert.ok(away >= 30 && away <= 70, `the centre is ${away} rings away`);
      assert.ok(u >= 0 && u < 1 && v >= 0 && v < 1);
    }
    // The noise is the same bytes every time, whatever the seeds.
    const noise = grainNoise();
    assert.deepEqual(noise, grainNoise());
    assert.equal(noise.length, 64 * 64 * 4);
    assert.deepEqual([...noise.subarray(0, 4)], NOISE_START);
    const mean = noise.reduce((sum, byte) => sum + byte, 0) / noise.length;
    assert.ok(Math.abs(mean - 127.5) < 2, `the noise's mean is ${mean}`);
  });

  it("the frame lays the grain along the axis, one unit a ring", () => {
    for (const [axis, along] of [
      ["x", [1, 0, 0]],
      ["y", [0, 1, 0]],
      ["z", [0, 0, 1]],
    ] as const)
      for (const scale of [1, 0.4, 3]) {
        const { frame } = grainUniforms({ axis, scale, seed: 0 });
        const k = 1 / (scale * GRAIN_RING);
        // Along the axis is the wood's z; the other two are across it.
        assert.deepEqual(
          new THREE.Vector3(...along).applyMatrix3(frame).toArray(),
          [0, 0, k],
        );
        assert.ok(Math.abs(frame.determinant() - k ** 3) < 1e-6 * k ** 3);
      }
  });

  it("is drawn by the shader, with the grain in its uniforms", () => {
    const [a, b, plain] = materialsOf(
      "cube {\n material wood\n grain x scale 2 seed 1\n}\ncube {\n material wood\n grain z\n}\ncube",
    );
    assert.ok(a && b && plain);
    const compiled = (material: THREE.MeshStandardMaterial) => {
      const shader = {
        uniforms: {} as Record<string, { value: unknown }>,
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      material.onBeforeCompile(
        shader as unknown as THREE.WebGLProgramParametersWithUniforms,
        undefined as unknown as THREE.WebGLRenderer,
      );
      return shader;
    };
    const shader = compiled(a);
    // The places the shader is put in are still three.js's.
    assert.match(shader.vertexShader, /vGrainPosition = position \*/);
    assert.match(shader.fragmentShader, /uniform mat3 grainFrame;/);
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \*=/);
    assert.doesNotMatch(shader.fragmentShader, /#include <map_fragment>/);
    assert.deepEqual(
      (shader.uniforms.grainFrame?.value as THREE.Matrix3).toArray(),
      grainUniforms({ axis: "x", scale: 2, seed: 1 }).frame.toArray(),
    );
    assert.notDeepEqual(
      (compiled(b).uniforms.grainPiece?.value as THREE.Vector4).toArray(),
      (shader.uniforms.grainPiece?.value as THREE.Vector4).toArray(),
    );
    // One program for every grain, and not the plain material's.
    assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
    assert.notEqual(a.customProgramCacheKey(), plain.customProgramCacheKey());
    // The colour stays the wood's: the grain is drawn over it.
    assert.deepEqual(rgb(a), [0.72, 0.5, 0.3]);
    assert.equal(textureProjectionOf(a), undefined);
  });

  it("changes no geometry, and leaves nothing in what a GLB writes", () => {
    const board = "bevel {\n radius 0.1\n cube { size 1 2 1 }\n}";
    const [grained] = meshesOf(
      model(`material wood\ngrain x seed 4\n${board}`),
    );
    const [bare] = meshesOf(model(board));
    assert.ok(grained && bare);
    for (const name of ["position", "normal", "uv"])
      assert.deepEqual(
        grained.geometry.getAttribute(name)?.array,
        bare.geometry.getAttribute(name)?.array,
        name,
      );
    assert.deepEqual(grained.geometry.index?.array, bare.geometry.index?.array);
    assert.deepEqual(
      Object.keys((grained.material as THREE.Material).userData),
      ["colored"],
    );
  });

  it("a model holds one noise texture, which goes with it", () => {
    const group = model(
      "for i in 1 to 6 {\n cube {\n  position i 0 0\n  material wood\n  grain y seed i\n }\n}",
    );
    const maps = new Set(
      meshesOf(group).map(
        (mesh) => (mesh.material as THREE.MeshStandardMaterial).map,
      ),
    );
    assert.equal(maps.size, 1);
    const [noise] = maps;
    assert.ok(noise);
    let disposed = 0;
    noise.addEventListener("dispose", () => disposed++);
    disposeObject3D(group);
    assert.equal(disposed, 1);
  });

  it("a texture in force is drawn in its place", () => {
    const material = materialOf('material wood\ntexture "test-pattern"\ncube');
    assert.equal(textureProjectionOf(material), "triplanar");
    assert.equal(grainOf(material), undefined);
    // And a name with no picture leaves the grain.
    const group = model('material wood\ntexture "none.png"\ncube');
    assert.equal(sceneInfoOf(group).warnings.length, 1);
    assert.ok(
      grainOf(at(meshesOf(group), 0).material as THREE.MeshStandardMaterial),
    );
  });
});

describe("where no grain is drawn", () => {
  it("`drawTextures: false` builds the wood in its colour", () => {
    const material = materialOf("material wood\ngrain x\ncube", {
      drawTextures: false,
    });
    assert.equal(material.map, null);
    assert.equal(grainOf(material), undefined);
    assert.deepEqual(rgb(material), [0.72, 0.5, 0.3]);
    assert.equal(material.roughness, 0.6);
    assert.deepEqual(Object.keys(material.userData), ["colored"]);
  });

  it("a GLB carries the presets' numbers and no picture", async () => {
    const bytes = await shapeScriptToGlb(
      "material wood\ncube\nmaterial metal\ncube { position 2 0 0 }\nmaterial glass\ncube { position 4 0 0 }",
    );
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const json = JSON.parse(
      new TextDecoder().decode(
        bytes.subarray(20, 20 + view.getUint32(12, true)),
      ),
    ) as {
      images?: unknown[];
      textures?: unknown[];
      materials: {
        alphaMode?: string;
        pbrMetallicRoughness: {
          baseColorFactor?: number[];
          baseColorTexture?: unknown;
          metallicFactor?: number;
          roughnessFactor?: number;
        };
      }[];
    };
    assert.equal(json.images, undefined);
    assert.equal(json.textures, undefined);
    const [wood, metal, glass] = json.materials.map((m) => ({
      ...m.pbrMetallicRoughness,
      alphaMode: m.alphaMode,
    }));
    assert.ok(wood && metal && glass);
    assert.equal(wood.baseColorTexture, undefined);
    assert.deepEqual(
      wood.baseColorFactor?.map((c) => Math.round(c * 100) / 100),
      [0.72, 0.5, 0.3, 1],
    );
    assert.equal(wood.roughnessFactor, 0.6);
    assert.equal(wood.metallicFactor, 0);
    // (three.js leaves a factor of 1, the format's default, unwritten.)
    assert.equal(metal.metallicFactor ?? 1, 1);
    assert.equal(metal.roughnessFactor, 0.3);
    assert.equal(glass.alphaMode, "BLEND");
    assert.ok(Math.abs((glass.baseColorFactor?.[3] ?? 1) - 0.3) < 1e-6);
  });

  it("a USDZ carries the glass's opacity and no picture", async () => {
    const bytes = await shapeScriptToUsdz(
      "material wood\ncube\nmaterial glass\nsphere { position 2 0 0 }",
    );
    // The archive is stored, not compressed: its text is there to read.
    const text = new TextDecoder("latin1").decode(bytes);
    assert.match(text, /inputs:opacity = 0\.3\b/);
    assert.match(text, /inputs:opacity = 1\b/);
    assert.doesNotMatch(text, /\.png|inputs:diffuseColor\.connect/);
  });
});

describe("the samples", () => {
  it("the chair's boards are each cut along their length", () => {
    const group = model(scriptOf("BevelChair"));
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    const meshes = meshesOf(group);
    assert.equal(meshes.length, 16);
    const seeds = new Set<number>();
    const axes = new Set<string>();
    for (const mesh of meshes) {
      const grain = grainOf(mesh.material as THREE.Material);
      assert.ok(grain, "every board is grained");
      mesh.geometry.computeBoundingBox();
      const size = (mesh.geometry.boundingBox as THREE.Box3)
        .getSize(new THREE.Vector3())
        .multiply(mesh.scale)
        .toArray();
      // The grain's axis is the board's longest of its own.
      assert.equal(
        "xyz"[size.indexOf(Math.max(...size))],
        grain.axis,
        `a board of ${size.join(" × ")} has its grain along ${grain.axis}`,
      );
      assert.equal(grain.scale, 0.4);
      axes.add(grain.axis);
      seeds.add(grain.seed);
    }
    assert.deepEqual([...axes].sort(), ["x", "y", "z"]);
    assert.ok(seeds.size >= 6, `${seeds.size} pieces of wood`);
  });

  it("the swatches are the four presets beside the chair, glass among them", async () => {
    const script = scriptOf("Material Presets");
    for (const name of Object.keys(MATERIAL_PRESETS))
      assert.match(script, new RegExp(`^material ${name}$`, "m"));
    const group = model(script);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    const swatches = meshesOf(group)
      .slice(16)
      .map((mesh) => mesh.material as THREE.MeshStandardMaterial);
    assert.equal(swatches.length, 5);
    const [wood, metal, ceramic, glass, tinted] = swatches;
    assert.ok(wood && metal && ceramic && glass && tinted);
    assert.ok(grainOf(wood));
    assert.equal(metal.metalness, 1);
    assert.equal(ceramic.roughness, 0.12);
    assert.equal(glass.opacity, 0.3);
    assert.equal(glass.transparent, true);
    assert.equal(tinted.opacity, 0.3);
    assert.equal(tinted.roughness, 0.35);
    for (const material of [metal, ceramic, glass, tinted])
      assert.equal(grainOf(material), undefined);
    // As the tool runs it (no grain drawn there): presented without a word.
    const result = await executePresentShapeScript({} as never, {
      title: "Chair and Material Swatches",
      script,
    });
    assert.doesNotMatch(result.message, /Not rendered|error/i);
  });
});

// `grainUniforms({ axis: "y", scale: 1, seed: 0 }).piece`, to six places.
const PIECE_ZERO = [-3.092695, 29.853422, 0.223272, 0.146202];
// The first four bytes of `grainNoise()`.
const NOISE_START = [181, 73, 243, 26];
