// `noise`: a solid noise drawn by the material's shader, which blends the
// shape's colour towards a second one and, with `bump`, shades the surface as
// if dented. What is checked: how it is written and what is refused, that its
// seed is its own (nothing to do with `seed` and `rnd`), that the noise as
// numbers (`noiseValueAt` and what is built on it: what an export would bake)
// is the same bits every time, that the shader is given the same noise, that
// no geometry differs for it, and what a host or a format that draws no
// noise gets: the shape's colour, with its opacity. How it looks is
// `scripts/verify-textures.ts`, in a browser, which also holds the shader's
// noise against these numbers.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { FINISHES, MATERIAL_PRESETS } from "../src/shapescript/evaluator";
import { grainOf } from "../src/shapescript/grain";
import {
  NOISE_BLEND,
  NOISE_CELL,
  NOISE_CELL_EDGE,
  noiseBlendAt,
  noiseColorAt,
  noiseDrawnOn,
  noiseFrameScale,
  noiseHeightAt,
  noiseOf,
  noiseSeed,
  noiseUniforms,
  noiseValueAt,
  type Noise,
  type NoisePoint,
} from "../src/shapescript/noise";
import { textureProjectionOf } from "../src/shapescript/textures";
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
const PERFUME = (
  samples.find((sample) => sample.name === "Surface Noise")?.args as {
    script: string;
  }
).script;
/** What a GLB says of its materials. */
const glbMaterials = async (script: string) => {
  const bytes = await shapeScriptToGlb(script);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const json = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))),
  ) as {
    images?: unknown[];
    textures?: unknown[];
    materials: {
      alphaMode?: string;
      normalTexture?: unknown;
      pbrMetallicRoughness: {
        baseColorFactor?: number[];
        baseColorTexture?: unknown;
      };
    }[];
  };
  return {
    json,
    materials: json.materials.map((m) => ({
      alphaMode: m.alphaMode ?? "OPAQUE",
      normalTexture: m.normalTexture,
      baseColorTexture: m.pbrMetallicRoughness.baseColorTexture,
      rgba: (m.pbrMetallicRoughness.baseColorFactor ?? [1, 1, 1, 1]).map(
        (c) => Math.round(c * 100) / 100,
      ),
    })),
  };
};

describe("noise, as a script writes it", () => {
  it("names a colour, a scale, a seed and a bump, in any order", () => {
    const [all, other, bump, colour] = materialsOf(
      [
        "cube {\n noise color 0.3 0.2 0.1 scale 2 seed 3 bump 0.5\n}",
        "cube {\n noise bump 0.5 seed 3 scale 2 color 0.3 0.2 0.1\n}",
        "cube {\n noise bump 1\n}",
        "cube {\n noise color red\n}",
      ].join("\n"),
    );
    assert.ok(all && other && bump && colour);
    assert.deepEqual(noiseOf(all), {
      color: [0.3, 0.2, 0.1],
      scale: 2,
      seed: 3,
      bump: 0.5,
    });
    assert.deepEqual(noiseOf(other), noiseOf(all));
    assert.deepEqual(noiseOf(bump), {
      color: null,
      scale: 1,
      seed: 0,
      bump: 1,
    });
    assert.deepEqual(noiseOf(colour), {
      color: [1, 0, 0],
      scale: 1,
      seed: 0,
      bump: 0,
    });
  });

  it("reads a colour as `color` does, and expressions for the rest", () => {
    const [grey, hex, tuple, computed] = materialsOf(
      [
        "cube {\n noise color 0.5 bump 2 * 0.25\n}",
        "cube {\n noise color #ff8000 scale 3\n}",
        "define dark (0.1 0.2 0.3)\ncube {\n noise color dark seed 2\n}",
        "define n 4\ncube {\n noise seed n + 1 scale n / 2 color 1 1 0 0.5\n}",
      ].join("\n"),
    );
    assert.ok(grey && hex && tuple && computed);
    assert.deepEqual(noiseOf(grey)?.color, [0.5, 0.5, 0.5]);
    assert.equal(noiseOf(grey)?.bump, 0.5);
    assert.deepEqual(
      noiseOf(hex)?.color?.map((c) => Math.round(c * 100) / 100),
      [1, 0.5, 0],
    );
    assert.equal(noiseOf(hex)?.scale, 3);
    assert.deepEqual(noiseOf(tuple)?.color, [0.1, 0.2, 0.3]);
    // A colour's alpha is not the noise's: the opacity is the material's.
    assert.deepEqual(noiseOf(computed), {
      color: [1, 1, 0],
      scale: 2,
      seed: 5,
      bump: 0,
    });
    assert.equal(computed.opacity, 1);
  });

  it("is written wherever a material is", () => {
    const [command, property, value, inside] = materialsOf(
      [
        "group {\n noise bump 1 seed 1\n cube\n}",
        "cube {\n noise bump 1 seed 2\n}",
        "define rough material {\n color 0.5\n noise bump 1 seed 3\n}\ncube { material rough }",
        "difference {\n noise bump 1 seed 4\n cube\n sphere { position 0.5 0.5 0.5 }\n}",
      ].join("\n"),
    );
    assert.deepEqual(
      [command, property, value, inside].map(
        (material) => material && noiseOf(material)?.seed,
      ),
      [1, 2, 3, 4],
    );
  });

  it("`noise none` ends it, and it ends with its block", () => {
    const [ended, scoped, after] = materialsOf(
      "group {\n noise bump 1\n cube {\n  noise none\n }\n cube\n}\ncube",
    );
    assert.ok(ended && scoped && after);
    assert.equal(noiseOf(ended), undefined);
    assert.ok(noiseOf(scoped));
    assert.equal(noiseOf(after), undefined);
  });

  it("a noise and a grain take each other's place, and a preset ends both", () => {
    const [noisy, grained, both, preset, kept, block] = materialsOf(
      [
        "cube {\n material wood\n noise color 0.2 bump 1\n}",
        "group {\n noise bump 1\n grain x\n cube\n}",
        "group {\n noise bump 1\n grain none\n cube\n}",
        "group {\n noise bump 1\n cube { material metal }\n}",
        "cube {\n material metal\n noise bump 1\n color 0.9 0.7 0.3\n}",
        "cube {\n noise bump 1\n grain x\n}",
      ].join("\n"),
    );
    assert.ok(noisy && grained && both && preset && kept && block);
    // A shape's own lines are read together, as its `material` is read
    // before its `color` wherever each is: of the two there, the noise.
    assert.ok(noiseOf(block));
    assert.equal(grainOf(block), undefined);
    assert.ok(noiseOf(noisy));
    assert.equal(grainOf(noisy), undefined);
    assert.equal(noisy.map, null);
    assert.deepEqual(rgb(noisy), [0.72, 0.5, 0.3]);
    assert.equal(noiseOf(grained), undefined);
    assert.equal(grainOf(grained)?.axis, "x");
    // `grain none` ends a grain, and there was none: the noise stays.
    assert.ok(noiseOf(both));
    for (const name of Object.keys(MATERIAL_PRESETS))
      assert.equal(MATERIAL_PRESETS[name]?.noise, null, name);
    assert.equal(noiseOf(preset), undefined);
    // A colour after it changes the colour and keeps the noise.
    assert.ok(noiseOf(kept));
    assert.deepEqual(rgb(kept), [0.9, 0.7, 0.3]);
    assert.equal(kept.metalness, 1);
  });

  it("refuses what it cannot draw, and says why", () => {
    assert.throws(
      () => model("noise bump 1 scale 0\ncube"),
      /`noise` needs a `scale` greater than 0 .*not 0/,
    );
    assert.throws(
      () => model("noise seed 1 / 0\ncube"),
      /finite number for its `seed`/,
    );
    assert.throws(
      () => model("noise bump -1\ncube"),
      /`bump` from 0 \(none\) to 4, not -1/,
    );
    assert.throws(() => model("noise bump 5\ncube"), /to 4, not 5/);
    assert.throws(
      () => parseShapeScript("noise bump 1 bump 2\ncube"),
      /`noise` takes one `bump`/,
    );
    assert.throws(
      () => parseShapeScript("noise color red scale 2 color blue"),
      /`noise` takes one `color`/,
    );
    assert.throws(
      () => parseShapeScript("noise none seed 2"),
      /`noise none` takes nothing after it/,
    );
  });

  it("is not a keyword: a script's own `noise` and `bump` are the script's", () => {
    const sizeOf = (script: string) => {
      const mesh = at(meshesOf(model(script)), 0);
      mesh.geometry.computeBoundingBox();
      return (mesh.geometry.boundingBox as THREE.Box3)
        .getSize(new THREE.Vector3())
        .toArray();
    };
    assert.deepEqual(
      sizeOf("define noise 3\ndefine bump 2\ncube { size noise bump 1 }"),
      [3, 2, 1],
    );
    assert.deepEqual(
      sizeOf("define noise(a) {\n a * 2\n}\ncube { size noise(2) }"),
      [4, 4, 4],
    );
    // And a value named `bump` is the bump's number where a noise is written.
    assert.equal(
      noiseOf(materialOf("define deep 0.5\nnoise bump deep\ncube"))?.bump,
      0.5,
    );
  });

  it("a seed is the noise's own: not the script's `seed`, and no `rnd` is drawn", () => {
    const placed = (script: string) =>
      meshesOf(model(script)).map((mesh) => mesh.position.toArray());
    const scatter = "for i in 1 to 4 {\n cube { position rnd rnd rnd }\n}";
    assert.deepEqual(
      placed(`noise color red seed 5 bump 1\n${scatter}`),
      placed(scatter),
    );
    assert.deepEqual(
      placed(`seed 3\nnoise color red scale 2 seed 99\n${scatter}`),
      placed(`seed 3\n${scatter}`),
    );
    // The script's seed changes where the cubes are and not the noise.
    assert.deepEqual(
      noiseOf(materialOf("seed 1\nnoise bump 1 seed 5\ncube")),
      noiseOf(
        materialOf("seed 2\nnoise bump 1 seed 5\ncube { position rnd 0 0 }"),
      ),
    );
  });
});

const STONE: Noise = { color: [0.2, 0.4, 0.6], scale: 2, seed: 7, bump: 0.5 };
const POINTS: NoisePoint[] = [
  [0, 0, 0],
  [0.1, 0.2, 0.3],
  [-1.25, 0.5, 2.75],
  [12.345, -6.789, 0.001],
];

describe("the noise as numbers", () => {
  it("is the same bits every time, on every machine", () => {
    assert.deepEqual(
      POINTS.map((point) => noiseValueAt(STONE, point)),
      VALUES,
    );
    assert.equal(noiseSeed(7), SEED_SEVEN);
    assert.equal(noiseSeed(-0), noiseSeed(0));
  });

  it("is between 0 and 1, about a half, and smooth", () => {
    let [sum, least, most, steepest] = [0, 1, 0, 0];
    const noise = { scale: 1, seed: 3 };
    let before = noiseValueAt(noise, [0, 0.37, -0.21]);
    for (let i = 1; i <= 4000; i++) {
      // A line through many cells, a hundredth of a cell a step.
      const value = noiseValueAt(noise, [
        i * NOISE_CELL * 0.01,
        0.37,
        i * NOISE_CELL * 0.004 - 0.21,
      ]);
      sum += value;
      least = Math.min(least, value);
      most = Math.max(most, value);
      steepest = Math.max(steepest, Math.abs(value - before));
      before = value;
    }
    assert.ok(least >= 0 && most < 1, `${least} to ${most}`);
    assert.ok(Math.abs(sum / 4000 - 0.5) < 0.08, `mean ${sum / 4000}`);
    assert.ok(most - least > 0.4, `it spans ${most - least}`);
    // No step of a hundredth of a cell is a jump: the lattices meet.
    assert.ok(steepest < 0.03, `a step of ${steepest}`);
  });

  it("another seed is another noise, and a scale only makes it larger", () => {
    const differ = POINTS.filter(
      (point) =>
        Math.abs(
          noiseValueAt({ scale: 2, seed: 7 }, point) -
            noiseValueAt({ scale: 2, seed: 8 }, point),
        ) > 1e-3,
    );
    assert.equal(differ.length, POINTS.length);
    for (const [x, y, z] of POINTS)
      assert.ok(
        Math.abs(
          noiseValueAt({ scale: 1, seed: 7 }, [x, y, z]) -
            noiseValueAt({ scale: 4, seed: 7 }, [4 * x, 4 * y, 4 * z]),
        ) < 1e-9,
      );
    // A seed that is not a whole number is a seed too.
    assert.notEqual(noiseSeed(0.5), noiseSeed(0.25));
  });

  it("blends the two colours, and raises the surface by the bump", () => {
    const base = [1, 0.8, 0.6] as const;
    for (const point of POINTS) {
      const value = noiseValueAt(STONE, point);
      const t = noiseBlendAt(STONE, point);
      assert.ok(t >= 0 && t <= 1);
      assert.equal(t === 0, value <= NOISE_BLEND[0]);
      assert.deepEqual(
        noiseColorAt(STONE, base, point),
        base.map((c, i) => c + ((STONE.color?.[i] ?? 0) - c) * t),
      );
      assert.equal(
        noiseHeightAt(STONE, point),
        STONE.bump * STONE.scale * NOISE_CELL * value,
      );
      // A noise with no colour leaves the shape's.
      assert.deepEqual(noiseColorAt({ ...STONE, color: null }, base, point), [
        ...base,
      ]);
    }
    // Somewhere the colour is the shape's own, somewhere the second.
    const blends = Array.from({ length: 400 }, (_, i) =>
      noiseBlendAt(STONE, [i * 0.05, 0, 0]),
    );
    assert.equal(Math.min(...blends), 0);
    assert.equal(Math.max(...blends), 1);
  });

  it("a built model's vertices can be coloured by it: what a bake would write", () => {
    const script =
      "cube {\n size 2 1 0.5\n position 3 0 0\n orientation 0.25\n color 1 0.8 0.6\n noise color 0.2 0.4 0.6 scale 2 seed 7\n}";
    // As an export builds it: nothing drawn, the noise still the material's.
    const bake = () => {
      const [mesh] = meshesOf(model(script, { drawTextures: false }));
      assert.ok(mesh);
      mesh.updateWorldMatrix(true, false);
      const noise = noiseOf(mesh.material as THREE.Material);
      assert.ok(noise);
      const [sx, sy, sz] = noiseFrameScale(mesh.matrixWorld);
      const base = (mesh.material as THREE.MeshStandardMaterial).color;
      const positions = mesh.geometry.getAttribute("position");
      return Array.from({ length: positions.count }, (_, i) =>
        noiseColorAt(
          noise,
          [base.r, base.g, base.b],
          [
            positions.getX(i) * sx,
            positions.getY(i) * sy,
            positions.getZ(i) * sz,
          ],
        ),
      );
    };
    const colours = bake();
    assert.deepEqual(colours, bake());
    assert.ok(colours.length >= 8);
    // The frame is the shape's own, at the model's size: a corner of the
    // cube is a point (±1, ±0.5, ±0.25) whatever its place and its turn.
    const corners = [-1, 1].flatMap((x) =>
      [-0.5, 0.5].flatMap((y) =>
        [-0.25, 0.25].map((z) =>
          noiseColorAt(
            { color: [0.2, 0.4, 0.6], scale: 2, seed: 7, bump: 0 },
            [1, 0.8, 0.6],
            [x, y, z],
          ),
        ),
      ),
    );
    assert.ok(new Set(corners.map(String)).size > 4, "the corners differ");
    for (const colour of colours)
      assert.ok(
        corners.some((corner) =>
          corner.every((c, i) => Math.abs(c - (colour[i] ?? 0)) < 1e-9),
        ),
        `${colour.join(" ")} is a corner's colour`,
      );
  });

  it("measures a point by the lengths a mesh's matrix gives its axes", () => {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(5, 6, 7),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 1.1, -0.4)),
      new THREE.Vector3(2, 3, 0.5),
    );
    assert.deepEqual(
      noiseFrameScale(matrix).map((s) => Math.round(s * 1e9) / 1e9),
      [2, 3, 0.5],
    );
  });
});

// `pattern cells`: the edges between seeded cells. What is checked: how it is
// written and refused, that a noise without it is what it was (the pinned
// values above) and a finish's veins are its own, the numbers (pinned, 1 on
// an edge and 0 inside a cell, solid, seeded), that a bump cuts the edges in,
// and that the shader is given the same and is another program's.
describe("pattern cells", () => {
  const CRACKS: Noise = {
    pattern: "cells",
    color: [0.9, 0.95, 1],
    scale: 2,
    seed: 7,
    bump: 0.5,
  };
  // The same noise with no pattern: the plain one.
  const { pattern: _pattern, ...PLAIN } = CRACKS;
  const line = "noise pattern cells color 0.9 0.95 1 scale 2 seed 7 bump 0.5";

  it("is written among a noise's options, in any order, and alone", () => {
    assert.deepEqual(noiseOf(materialOf(`${line}\ncube`)), CRACKS);
    assert.deepEqual(
      noiseOf(
        materialOf(
          "cube {\n noise bump 0.5 color 0.9 0.95 1 pattern cells seed 7 scale 2\n}",
        ),
      ),
      CRACKS,
    );
    assert.deepEqual(noiseOf(materialOf("noise pattern cells\ncube")), {
      pattern: "cells",
      color: null,
      scale: 1,
      seed: 0,
      bump: 0,
    });
    assert.deepEqual(
      noiseOf(
        materialOf(
          `define Ice material {\n color 0.6 0.8 1\n ${line}\n}\ncube { material Ice }`,
        ),
      ),
      CRACKS,
    );
    // A line says the whole noise: the next one has no pattern, and a noise
    // that names none has no such key, as before.
    const plain = noiseOf(materialOf(`${line}\nnoise bump 1\ncube`));
    assert.deepEqual(plain, { color: null, scale: 1, seed: 0, bump: 1 });
    assert.equal(noiseOf(materialOf(`${line}\nnoise none\ncube`)), undefined);
  });

  it("refuses any other pattern, and a second one", () => {
    for (const script of [
      "noise pattern vein\ncube",
      "noise pattern stripes scale 2\ncube",
      "noise pattern 1\ncube",
      'noise pattern "cells"\ncube',
      "noise scale 2 pattern\ncube",
      "define cells 1\nnoise pattern cells + 1\ncube",
    ])
      assert.throws(
        () => model(script),
        /`noise pattern` needs `cells`|Unexpected/,
        script,
      );
    assert.throws(
      () => parseShapeScript("noise pattern cells pattern cells\ncube"),
      /`noise` takes one `pattern`/,
    );
    assert.throws(
      () => parseShapeScript("noise none pattern cells"),
      /`noise none` takes nothing after it/,
    );
    assert.throws(() => model("noise pattern cells scale 0\ncube"), /scale/);
    assert.throws(() => model("noise pattern cells bump 5\ncube"), /to 4/);
  });

  it("is not a keyword: a script's own `pattern` and `cells` are the script's", () => {
    const [first, second] = materialsOf(
      "define pattern 3\ndefine cells 2\nnoise scale pattern bump cells pattern cells\ncube { size pattern cells 1 }\nnoise bump 1\ncube { size pattern }",
    );
    assert.deepEqual(first && noiseOf(first), {
      pattern: "cells",
      color: null,
      scale: 3,
      seed: 0,
      bump: 2,
    });
    assert.equal(second && noiseOf(second)?.pattern, undefined);
    // A block of that name on the line after a noise is still the block.
    assert.equal(
      meshesOf(model("define pattern { cube }\nnoise scale 2\npattern")).length,
      1,
    );
  });

  it("leaves a noise without it, and a finish's veins, as they were", () => {
    // (The plain noise's bits are pinned above, `VALUES`.)
    assert.equal(FINISHES.marble?.noise?.pattern, "vein");
    assert.equal(noiseOf(materialOf("material marble\ncube"))?.pattern, "vein");
    assert.equal(noiseOf(materialOf("material lava\ncube"))?.pattern, "vein");
    assert.equal(
      noiseOf(materialOf("material rust\ncube"))?.pattern,
      undefined,
    );
    const vein = { scale: 6, seed: 3, pattern: "vein" } as const;
    assert.deepEqual(
      POINTS.map((point) => noiseValueAt(vein, point)),
      VEINS,
    );
  });

  it("is the same bits every time: 1 on an edge, 0 inside a cell", () => {
    assert.deepEqual(
      POINTS.map((point) => noiseValueAt(CRACKS, point)),
      CELLS,
    );
    let [least, most, sum, steepest] = [1, 0, 0, 0];
    let before = noiseValueAt(CRACKS, [0, 0.37, -0.21]);
    for (let i = 1; i <= 4000; i++) {
      // A line through many cells, a hundredth of a cell a step.
      const value = noiseValueAt(CRACKS, [
        i * 2 * NOISE_CELL * 0.01,
        0.37,
        i * 2 * NOISE_CELL * 0.004 - 0.21,
      ]);
      [least, most, sum] = [
        Math.min(least, value),
        Math.max(most, value),
        sum + value,
      ];
      steepest = Math.max(steepest, Math.abs(value - before));
      before = value;
    }
    assert.ok(least > 0 && least < 0.01, `inside a cell ${least}`);
    assert.ok(most > 0.9 && most <= 1, `on an edge ${most}`);
    // Lines, not patches: most of the surface is inside a cell.
    assert.ok(sum / 4000 < 0.35, `mean ${sum / 4000}`);
    // No jump where the nearest cell changes: the two distances are equal
    // there. (The steepest it falls is twice the edge's rate a cell.)
    assert.ok(steepest <= 2 * NOISE_CELL_EDGE * 0.011, `a step of ${steepest}`);
  });

  it("is solid, seeded and scaled as the plain noise is", () => {
    for (const [x, y, z] of POINTS) {
      assert.ok(
        Math.abs(
          noiseValueAt({ ...CRACKS, scale: 1 }, [x, y, z]) -
            noiseValueAt({ ...CRACKS, scale: 4 }, [4 * x, 4 * y, 4 * z]),
        ) < 1e-9,
      );
      assert.notEqual(
        noiseValueAt(CRACKS, [x, y, z]),
        noiseValueAt(PLAIN, [x, y, z]),
      );
    }
    const along = (noise: Noise, axis: 0 | 1 | 2) =>
      Array.from({ length: 300 }, (_, i) => {
        const point: [number, number, number] = [0.013, 0.027, 0.041];
        point[axis] = i * 0.01;
        return noiseValueAt(noise, point);
      });
    // Edges are crossed along every axis: cells, not stripes or columns.
    for (const axis of [0, 1, 2] as const)
      assert.ok(Math.max(...along(CRACKS, axis)) > 0.8, `axis ${axis}`);
    assert.notDeepEqual(along(CRACKS, 0), along({ ...CRACKS, seed: 8 }, 0));
  });

  it("colours the edges, and a bump cuts them into the surface", () => {
    const base = [0.6, 0.8, 1] as const;
    const depth = CRACKS.bump * CRACKS.scale * NOISE_CELL;
    for (const point of POINTS) {
      const value = noiseValueAt(CRACKS, point);
      assert.equal(noiseBlendAt(CRACKS, point) === 0, value <= NOISE_BLEND[0]);
      const height = noiseHeightAt(CRACKS, point);
      assert.equal(height, -depth * value);
      assert.ok(height <= 0 && height >= -depth);
      // The plain noise raises, as it did.
      assert.ok(noiseHeightAt(PLAIN, point) > 0);
    }
    const blends = Array.from({ length: 400 }, (_, i) =>
      noiseBlendAt(CRACKS, [i * 0.005, 0.02, 0.03]),
    );
    assert.equal(Math.min(...blends), 0);
    assert.equal(Math.max(...blends), 1);
    const edge = blends.indexOf(1) * 0.005;
    assert.deepEqual(
      noiseColorAt(CRACKS, base, [edge, 0.02, 0.03]),
      [0.9, 0.95, 1],
    );
  });

  it("is drawn by a program of its own, with its numbers in the uniforms", () => {
    const [cells, flat, plain, marble, again] = materialsOf(
      [
        `cube {\n ${line}\n}`,
        "cube {\n noise pattern cells color 0\n}",
        "cube {\n noise color 0.9 0.95 1 scale 2 seed 7 bump 0.5\n}",
        "cube {\n material marble\n}",
        `cube {\n ${line}\n}`,
      ].join("\n"),
    );
    assert.ok(cells && flat && plain && marble && again);
    // The defines choose the program (three.js keys a program by them).
    const defines = (material: THREE.Material) =>
      Object.keys(material.defines ?? {})
        .filter((name) => name.startsWith("NOISE_"))
        .sort();
    assert.deepEqual(defines(cells), ["NOISE_BUMP", "NOISE_CELLS"]);
    assert.deepEqual(defines(flat), ["NOISE_CELLS"]);
    assert.deepEqual(defines(plain), ["NOISE_BUMP"]);
    assert.deepEqual(defines(marble), ["NOISE_BUMP", "NOISE_VEIN"]);
    // The same noise is one material, and not the plain noise's.
    assert.equal(cells, again);
    assert.notEqual(cells, plain);
    const uniforms = noiseUniforms(CRACKS);
    assert.deepEqual(uniforms.colour.toArray(), [0.9, 0.95, 1, 1]);
    // The bump's height is below the surface; the rest is the plain noise's.
    assert.deepEqual(uniforms.shape.toArray(), [
      1 / (2 * NOISE_CELL),
      -0.5 * 2 * NOISE_CELL,
    ]);
    assert.deepEqual(noiseUniforms(PLAIN).shape.y, 0.1);
    assert.equal(uniforms.seed, SEED_SEVEN);
    // One source for every pattern: the cells are in it, behind their define,
    // with the edge's rate the numbers use.
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    cells.onBeforeCompile(
      shader as unknown as THREE.WebGLProgramParametersWithUniforms,
      undefined as unknown as THREE.WebGLRenderer,
    );
    assert.match(
      shader.fragmentShader,
      new RegExp(
        `#ifdef NOISE_CELLS[^#]*exp\\(-${NOISE_CELL_EDGE}\\. \\* \\(f\\.y - f\\.x\\)\\)[^#]*#else[^]*#ifdef NOISE_VEIN[^]*#endif\\s+}\\s+#endif`,
      ),
    );
    assert.equal(cells.customProgramCacheKey(), plain.customProgramCacheKey());
    assert.deepEqual(
      (shader.uniforms.noiseShape?.value as THREE.Vector2).toArray(),
      uniforms.shape.toArray(),
    );
    assert.equal(noiseDrawnOn(cells), true);
    // Not drawn, it is still known.
    const undrawn = materialOf(`${line}\ncube`, { drawTextures: false });
    assert.deepEqual(noiseOf(undrawn), CRACKS);
    assert.equal(noiseDrawnOn(undrawn), false);
    assert.equal("NOISE_CELLS" in (undrawn.defines ?? {}), false);
  });
});

describe("the noise as the shader draws it", () => {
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

  it("is put in three.js's shader, with the noise in its uniforms", () => {
    const [a, b, flat, plain] = materialsOf(
      [
        "cube {\n color 1 0.8 0.6\n noise color 0.2 0.4 0.6 scale 2 seed 7 bump 0.5\n}",
        "cube {\n noise bump 1 seed 1\n}",
        "cube {\n noise color 0.2 0.4 0.6\n}",
        "cube",
      ].join("\n"),
    );
    assert.ok(a && b && flat && plain);
    const shader = compiled(a);
    // The places the shader is put in are still three.js's.
    assert.match(shader.vertexShader, /vNoisePosition = position \*/);
    assert.match(shader.fragmentShader, /uniform highp uint noiseSeed;/);
    assert.match(
      shader.fragmentShader,
      /#include <color_fragment>\s+highp vec3 noiseAt/,
    );
    assert.match(
      shader.fragmentShader,
      /#include <normal_fragment_maps>\s+#ifdef NOISE_BUMP\s+normal = noiseBumped/,
    );
    // What it is given is what the numbers above are made from.
    const uniforms = noiseUniforms(STONE);
    assert.deepEqual(
      (shader.uniforms.noiseColour?.value as THREE.Vector4).toArray(),
      [0.2, 0.4, 0.6, 1],
    );
    assert.deepEqual(
      (shader.uniforms.noiseShape?.value as THREE.Vector2).toArray(),
      [1 / (2 * NOISE_CELL), 0.5 * 2 * NOISE_CELL],
    );
    assert.deepEqual(
      (shader.uniforms.noiseShape?.value as THREE.Vector2).toArray(),
      uniforms.shape.toArray(),
    );
    assert.equal(shader.uniforms.noiseSeed?.value, SEED_SEVEN);
    // A noise with no colour blends none in; one with no bump has none.
    assert.equal(
      (compiled(b).uniforms.noiseColour?.value as THREE.Vector4).w,
      0,
    );
    assert.equal("NOISE_BUMP" in (a.defines ?? {}), true);
    assert.equal("NOISE_BUMP" in (b.defines ?? {}), true);
    assert.equal("NOISE_BUMP" in (flat.defines ?? {}), false);
    assert.equal("NOISE_BUMP" in (plain.defines ?? {}), false);
    // One program's source for every noise, and not the plain material's.
    assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
    assert.notEqual(a.customProgramCacheKey(), plain.customProgramCacheKey());
    // The colour stays the shape's, and no texture is held.
    assert.deepEqual(rgb(a), [1, 0.8, 0.6]);
    assert.equal(a.map, null);
    assert.equal(a.bumpMap, null);
    assert.equal(textureProjectionOf(a), undefined);
    assert.equal(noiseDrawnOn(a), true);
    assert.equal(noiseDrawnOn(plain), false);
  });

  it("changes no geometry, and leaves nothing in the material's data", () => {
    const board = "bevel {\n radius 0.1\n cube { size 1 2 1 }\n}";
    const [noisy] = meshesOf(
      model(`noise color 0.2 0.4 0.6 seed 4 bump 2\n${board}`),
    );
    const [bare] = meshesOf(model(board));
    assert.ok(noisy && bare);
    for (const name of ["position", "normal", "uv"])
      assert.deepEqual(
        noisy.geometry.getAttribute(name)?.array,
        bare.geometry.getAttribute(name)?.array,
        name,
      );
    assert.deepEqual(noisy.geometry.index?.array, bare.geometry.index?.array);
    assert.deepEqual(Object.keys((noisy.material as THREE.Material).userData), [
      "colored",
    ]);
  });

  it("a texture in force is drawn in its place", () => {
    const material = materialOf(
      'noise color red bump 1\ntexture "test-pattern"\ncube',
    );
    assert.equal(textureProjectionOf(material), "triplanar");
    assert.equal(noiseOf(material), undefined);
    // And a name with no picture leaves the noise.
    const group = model('noise color red bump 1\ntexture "none.png"\ncube');
    assert.equal(sceneInfoOf(group).warnings.length, 1);
    assert.ok(
      noiseOf(at(meshesOf(group), 0).material as THREE.MeshStandardMaterial),
    );
  });
});

describe("where no noise is drawn", () => {
  it("`drawTextures: false` builds the shape in its colour, the noise still known", () => {
    const script = "color 1 0.8 0.6\nnoise color 0.2 0.4 0.6 bump 1\ncube";
    const material = materialOf(script, { drawTextures: false });
    const plain = materialOf("color 1 0.8 0.6\ncube");
    assert.equal(noiseDrawnOn(material), false);
    assert.equal(
      material.customProgramCacheKey(),
      plain.customProgramCacheKey(),
    );
    assert.deepEqual(material.defines, plain.defines);
    assert.deepEqual(rgb(material), [1, 0.8, 0.6]);
    assert.deepEqual(Object.keys(material.userData), ["colored"]);
    assert.deepEqual(noiseOf(material), noiseOf(materialOf(script)));
  });

  it("a GLB carries the shape's colour and its opacity, and no picture", async () => {
    const { json, materials } = await glbMaterials(
      [
        "cube {\n color 1 0.8 0.6\n noise color 0.2 0.4 0.6 bump 1\n}",
        "cube {\n position 2 0 0\n material glass\n noise color 1 0 0 bump 1\n}",
        "cube {\n position 4 0 0\n color 0.5 0.5 1 0.5\n noise bump 1\n}",
      ].join("\n"),
    );
    assert.equal(json.images, undefined);
    assert.equal(json.textures, undefined);
    const [stone, glass, tinted] = materials;
    assert.ok(stone && glass && tinted);
    for (const material of materials) {
      assert.equal(material.baseColorTexture, undefined);
      assert.equal(material.normalTexture, undefined);
    }
    assert.deepEqual(stone.rgba, [1, 0.8, 0.6, 1]);
    assert.equal(stone.alphaMode, "OPAQUE");
    assert.deepEqual(glass.rgba, [0.82, 0.93, 0.95, 0.3]);
    assert.equal(glass.alphaMode, "BLEND");
    assert.deepEqual(tinted.rgba, [0.5, 0.5, 1, 0.5]);
    assert.equal(tinted.alphaMode, "BLEND");
  });

  it("a USDZ carries the shape's colour and its opacity, and no picture", async () => {
    const bytes = await shapeScriptToUsdz(
      "cube {\n color 1 0.8 0.6\n noise color 0.2 0.4 0.6 bump 1\n}\ncube {\n position 2 0 0\n material glass\n noise color 1 0 0 bump 1\n}",
    );
    // The archive is stored, not compressed: its text is there to read.
    const text = new TextDecoder("latin1").decode(bytes);
    assert.match(text, /inputs:opacity = 0\.3\b/);
    assert.match(text, /inputs:opacity = 1\b/);
    assert.match(text, /inputs:diffuseColor = \(1, 0\.8\d*, 0\.6\d*\)/);
    assert.doesNotMatch(
      text,
      /\.png|inputs:diffuseColor\.connect|inputs:normal/,
    );
  });
});

describe("the perfume bottle", () => {
  it("is stone, perfume, glass, a frosted neck and a hammered cap", () => {
    const group = model(PERFUME);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    const materials = meshesOf(group).map(
      (mesh) =>
        (Array.isArray(mesh.material)
          ? at(mesh.material, 0)
          : mesh.material) as THREE.MeshStandardMaterial,
    );
    assert.equal(materials.length, 5);
    const [slab, perfume, glass, neck, cap] = materials;
    assert.ok(slab && perfume && glass && neck && cap);
    assert.deepEqual(noiseOf(slab), {
      color: [0.45, 0.43, 0.4],
      scale: 2.5,
      seed: 7,
      bump: 0.3,
    });
    assert.equal(slab.transparent, false);
    assert.equal(noiseOf(perfume), undefined);
    assert.equal(perfume.opacity, 0.75);
    assert.equal(noiseOf(glass), undefined);
    assert.equal(glass.opacity, 0.3);
    assert.equal(glass.transparent, true);
    // A bump alone: the glass's colour and opacity are as they were.
    assert.equal(noiseOf(neck)?.color, null);
    assert.equal(noiseOf(neck)?.bump, 0.6);
    assert.equal(neck.opacity, 0.3);
    assert.equal(neck.transparent, true);
    assert.deepEqual(rgb(neck), rgb(glass));
    assert.equal(cap.metalness, 1);
    assert.equal(noiseOf(cap)?.bump, 0.8);
    assert.equal(cap.transparent, false);
  });

  it("goes into a GLB and a USDZ with its transparency, and is presented without a word", async () => {
    const { json, materials } = await glbMaterials(PERFUME);
    assert.equal(json.images, undefined);
    assert.deepEqual(
      materials.map(({ alphaMode, rgba }) => [alphaMode, rgba[3]]),
      [
        ["OPAQUE", 1],
        ["BLEND", 0.75],
        ["BLEND", 0.3],
        ["BLEND", 0.3],
        ["OPAQUE", 1],
      ],
    );
    const text = new TextDecoder("latin1").decode(
      await shapeScriptToUsdz(PERFUME),
    );
    const opacities = [...text.matchAll(/inputs:opacity = ([\d.]+)/g)].map(
      (match) => Number(match[1]),
    );
    assert.deepEqual([...new Set(opacities)].sort(), [0.3, 0.75, 1]);
    assert.doesNotMatch(text, /\.png/);
    const result = await executePresentShapeScript({} as never, {
      title: "Perfume Bottle",
      script: PERFUME,
    });
    assert.doesNotMatch(result.message, /Not rendered|error/i);
  });
});

// `noiseValueAt(STONE, point)` for each of `POINTS`.
const VALUES = [
  0.5959911664326986, 0.6449255347251892, 0.3212524026477089,
  0.43800249487869436,
];
// `noiseSeed(7)`.
const SEED_SEVEN = 2405171200;
// A finish's veins (`scale 6 seed 3`) as they were before `pattern cells`, and
// the cells of `CRACKS`, at `POINTS`.
const VEINS = [
  0.0024910155015350046, 0.005438676369986525, 0.003801785126461253,
  0.0026039204638557594,
];
const CELLS = [
  0.16846971069329914, 0.06448975556726141, 0.11000983678457091,
  0.46610043963358144,
];
