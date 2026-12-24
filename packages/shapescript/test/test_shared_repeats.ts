// A primitive written again the same way, where it is drawn as it is, is the
// first one's geometry and material: one allocation however often a loop
// places it. What must hold: the model is the model it was, mesh for mesh
// (places, vertices, colours); nothing a boolean, a builder, a value or a
// skin reads is shared, so what changes those in place changes no other
// shape; `maxVertices` counts what is allocated and `maxDrawnVertices` what
// is drawn, a caller's `maxVertices` bounds both as it did, and an STL keeps
// the old ceiling; each refusal says its limit and what to do.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  DEFAULT_MAX_DRAWN_VERTICES,
  DEFAULT_MAX_VERTICES,
  ShapeScriptLimitError,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { createModelDisplay } from "../src/display/instancing";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";

const build = (script: string, options: ConversionOptions = {}): THREE.Group =>
  astToThreeJS(parseShapeScript(script), options);

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};

const distinct = <T>(list: readonly T[]): number => new Set(list).size;

/** A loop of `count` of `shape`, one beside the next. */
const row = (count: number, shape: string, before = ""): string =>
  `${before}\nfor i in 1 to ${count} {\n translate 1.5 0 0\n ${shape}\n}`;

/** Everything a mesh draws, as plain data: where, what and in what. */
function drawnOf(mesh: THREE.Mesh) {
  const materials = [mesh.material].flat() as THREE.MeshStandardMaterial[];
  return {
    matrix: mesh.matrixWorld.toArray(),
    position: [...mesh.geometry.getAttribute("position").array],
    normal: [...(mesh.geometry.getAttribute("normal")?.array ?? [])],
    index: [...(mesh.geometry.index?.array ?? [])],
    groups: mesh.geometry.groups,
    materials: materials.map((material) => [
      material.type,
      material.color?.toArray(),
      material.opacity,
      material.transparent,
      material.metalness,
      material.roughness,
      material.emissive?.toArray(),
      material.flatShading,
      material.side,
      material.userData,
    ]),
  };
}

describe("repeated shapes", () => {
  it("share one geometry and one material where they are drawn as they are", () => {
    const group = build(row(50, "sphere"));
    const meshes = meshesOf(group);
    assert.equal(meshes.length, 50);
    assert.equal(distinct(meshes.map((mesh) => mesh.geometry)), 1);
    assert.equal(distinct(meshes.map((mesh) => mesh.material)), 1);
    // …and each is where it was written.
    assert.deepEqual(
      meshes.map((mesh) => mesh.getWorldPosition(new THREE.Vector3()).x),
      Array.from({ length: 50 }, (_, i) => 1.5 * (i + 1)),
    );
    disposeObject3D(group);
  });

  it("are told apart by every number that builds them, and by colour", () => {
    const meshes = meshesOf(
      build(`
        cube { size 1 }
        cube { size 1 }
        cube { size 1 1 2 }
        sphere
        sphere { detail 8 }
        sphere { color 1 0 0 }
        cylinder
        cylinder { radiusTop 0.25 }
        cone
        torus
        circle
        square
        polygon { sides 5 }
        polygon { sides 6 }
        roundrect
        roundrect { radius 0.1 }
        icosphere
        cube { size -1 1 1 }`),
    );
    const [cube, again, longer, sphere, coarse, red] = meshes as [
      THREE.Mesh,
      THREE.Mesh,
      THREE.Mesh,
      THREE.Mesh,
      THREE.Mesh,
      THREE.Mesh,
    ];
    assert.equal(cube.geometry, again.geometry);
    assert.equal(cube.material, again.material);
    assert.notEqual(cube.geometry, longer.geometry);
    assert.notEqual(sphere.geometry, coarse.geometry);
    // The same sphere in red: one geometry, two materials.
    assert.equal(sphere.geometry, red.geometry);
    assert.notEqual(sphere.material, red.material);
    // A sphere's material is never a cube's, whose picture is laid otherwise.
    assert.notEqual(sphere.material, cube.material);
    // Every other shape is its own.
    assert.equal(
      distinct(meshes.map((mesh) => mesh.geometry)),
      meshes.length - 2,
    );
  });

  it("draw what they drew when each was built on its own", () => {
    const script = `
      seed 3
      for i in 1 to 12 {
        translate 1 0 0
        rotate 0 0.1 0
        color (i % 3) / 3 0.5 0.2
        sphere { size 0.5 + (i % 2) / 4 }
        cube { opacity 0.5 }
        cylinder {
          position 0 1 0
          orientation 0.25 0 0
        }
        if i % 4 = 0 {
          scale 1 -1 1
          cone
        }
        polygon {
          sides 3 + i % 3
          metallicity 0.5
        }
        torus { size 1 + rnd * 0.001 }
      }
      difference { cube \n sphere { size 1.2 } }
      mesh { cube \n translate 2 0 0 \n cube }
      scatter { count 30 \n surface { sphere { size 4 } } \n cube { size 0.1 } }`;
    const shared = build(script);
    const own = build(script, { shareRepeats: false });
    const a = meshesOf(shared);
    const b = meshesOf(own);
    assert.equal(a.length, b.length);
    a.forEach((mesh, i) =>
      assert.deepEqual(drawnOf(mesh), drawnOf(b[i] as THREE.Mesh)),
    );
    // And far fewer things to draw them with.
    assert.ok(
      distinct(a.map((mesh) => mesh.geometry)) <
        distinct(b.map((mesh) => mesh.geometry)) / 2,
    );
    disposeObject3D(shared);
    disposeObject3D(own);
  });

  it("are never shared with what a boolean, a builder, a value or a skin reads", () => {
    // Each of these reads its shapes' geometry and may change it in place
    // (a skin moves its vertices into the skeleton's space): the cube drawn
    // beside them must keep the vertices of a cube of size 1 at the origin.
    const script = `
      cube
      union { cube \n translate 0.5 0 0 \n cube }
      difference { cube \n cube { size 0.5 } }
      mesh { cube }
      define block cube
      block
      skeleton {
        bone "upper" {
          bone "lower" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation 0.25
          }
        }
        skinned {
          cube { position 0 0.5 0 }
          cube { position 0 1.5 0 }
        }
      }
      cube`;
    // What reads an operand frees it when done: nothing drawn may be freed.
    const freed = new Set<THREE.BufferGeometry>();
    const dispose = THREE.BufferGeometry.prototype.dispose;
    THREE.BufferGeometry.prototype.dispose = function (
      this: THREE.BufferGeometry,
    ) {
      freed.add(this);
      dispose.call(this);
    };
    let meshes: THREE.Mesh[];
    try {
      meshes = meshesOf(build(script));
    } finally {
      THREE.BufferGeometry.prototype.dispose = dispose;
    }
    assert.deepEqual(
      meshes
        .filter((mesh) => freed.has(mesh.geometry))
        .map((mesh) => mesh.name),
      [],
    );
    const first = meshes[0] as THREE.Mesh;
    const last = meshes.at(-1) as THREE.Mesh;
    const fresh = new THREE.BoxGeometry(1, 1, 1);
    assert.deepEqual(
      [...first.geometry.getAttribute("position").array],
      [...fresh.getAttribute("position").array],
    );
    // The two drawn as they are share; nothing else has their geometry.
    assert.equal(first.geometry, last.geometry);
    assert.equal(
      meshes.filter((mesh) => mesh.geometry === first.geometry).length,
      2,
    );
  });

  it("are one run of instances in a viewer, and one mesh in a GLB", async () => {
    const group = build(row(200, "sphere { detail 8 }"));
    const display = createModelDisplay(group);
    assert.deepEqual(
      [display.stats.batches, display.stats.instances, display.stats.drawn],
      [1, 200, 1],
    );
    display.dispose();
    disposeObject3D(group);
    const glb = await shapeScriptToGlb(row(200, "sphere { detail 8 }"));
    const length = new DataView(glb.buffer).getUint32(12, true);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + length)),
    ) as { meshes: unknown[]; nodes: unknown[] };
    assert.equal(json.meshes.length, 1);
    assert.ok(json.nodes.length >= 200);
  });

  it("take a size each from a group's `scale`, and still share", () => {
    // The README's example: `sphere { size … }` a size each is a geometry
    // each; a `group` that moves and scales one sphere is one geometry.
    const script = `
      for i in 1 to 100 {
        group {
          translate i * 2 0 0
          scale 0.5 + i / 100
          sphere
        }
      }`;
    const group = build(script);
    const meshes = meshesOf(group);
    assert.equal(meshes.length, 100);
    assert.equal(distinct(meshes.map((mesh) => mesh.geometry)), 1);
    assert.equal(distinct(meshes.map((mesh) => mesh.material)), 1);
    const sizes = meshes.map(
      (mesh) =>
        new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).x,
    );
    sizes.forEach((size, i) =>
      assert.ok(Math.abs(size - (0.5 + (i + 1) / 100)) < 1e-6, `${size}`),
    );
    assert.deepEqual(
      meshes.map((mesh) => mesh.getWorldPosition(new THREE.Vector3()).x),
      Array.from({ length: 100 }, (_, i) => 2 * (i + 1)),
    );
    disposeObject3D(group);
    const own = build(
      "for i in 1 to 100 {\n translate 2 0 0\n sphere { size 0.5 + i / 100 }\n}",
    );
    assert.equal(distinct(meshesOf(own).map((mesh) => mesh.geometry)), 100);
    disposeObject3D(own);
  });

  it("free their one geometry once, with the model", () => {
    const group = build(row(3, "cube"));
    let freed = 0;
    meshesOf(group)[0]?.geometry.addEventListener("dispose", () => freed++);
    disposeObject3D(group);
    assert.equal(freed, 1);
  });
});

describe("the vertex ceilings, with shapes that share", () => {
  /** One sphere at `detail 32`. */
  const SPHERE = 33 * 33;

  it("charge a repeat to what is drawn, and its first to what is allocated", () => {
    // 8,000 spheres are 8.7M drawn: past the allocation ceiling, which
    // refused them before they shared, and inside the drawn one.
    const group = build(row(8000, "sphere"));
    assert.equal(meshesOf(group).length, 8000);
    disposeObject3D(group);
    assert.ok(8000 * SPHERE > DEFAULT_MAX_VERTICES);
    assert.ok(8000 * SPHERE < DEFAULT_MAX_DRAWN_VERTICES);
  });

  it("refuse the first repeat past `maxDrawnVertices`, saying so", () => {
    const options = { maxDrawnVertices: 3 * SPHERE };
    disposeObject3D(build(row(3, "sphere"), options));
    assert.throws(
      () => build(row(4, "sphere"), options),
      (error: Error) =>
        error instanceof ShapeScriptLimitError &&
        error.message ===
          `Mulmo3DScript exceeds ${3 * SPHERE} drawn vertices: its shapes draw ${4 * SPHERE}, ${3 * SPHERE} of them repeats of shapes built once — lower \`detail\` or use fewer shapes`,
    );
  });

  it("hold a caller's `maxVertices` for every copy, as before", () => {
    const options = { maxVertices: 3 * SPHERE };
    disposeObject3D(build(row(3, "sphere"), options));
    assert.throws(
      () => build(row(4, "sphere"), options),
      /^ShapeScriptLimitError: Mulmo3DScript exceeds 3267 vertices: its shapes draw 4356, 3267 of them repeats/,
    );
    // Its own drawn ceiling, given as well, is its own.
    disposeObject3D(
      build(row(4, "sphere"), { ...options, maxDrawnVertices: 4 * SPHERE }),
    );
  });

  it("count every copy as allocated with `shareRepeats: false`", () => {
    const options = { shareRepeats: false, maxVertices: 3 * SPHERE };
    assert.throws(
      () =>
        build(row(4, "sphere"), {
          ...options,
          maxDrawnVertices: 100 * SPHERE,
        }),
      /^ShapeScriptLimitError: Mulmo3DScript exceeds 3267 vertices: its shapes take 4356 — lower `detail` or use fewer shapes$/,
    );
  });

  it("say, past the allocation ceiling, that a repeat is built once", () => {
    assert.throws(
      () =>
        build(row(4, "sphere { size 1 + i / 100 }"), {
          maxVertices: 3 * SPHERE,
          maxDrawnVertices: 100 * SPHERE,
        }),
      /^ShapeScriptLimitError: Mulmo3DScript exceeds 3267 vertices: its shapes take 4356 — lower `detail` or use fewer shapes\. A shape repeated with the same size, `detail` and colour, outside a boolean or a builder, is built once$/,
    );
  });

  it("charge a `scatter`'s copies to what is drawn", () => {
    // 400 cubes of 24 vertices: 9,600 drawn, one cube allocated.
    const script =
      "scatter { count 400 \n surface { square { size 10 } } \n cube { size 0.1 } }";
    disposeObject3D(
      build(script, { maxVertices: 2000, maxDrawnVertices: 9600 + 2000 }),
    );
    assert.throws(
      () => build(script, { maxVertices: 2000, maxDrawnVertices: 9000 }),
      /`scatter` \(line 1\) exceeds 9000 drawn vertices: 400 copies of 24 vertices are 9600/,
    );
    // An operand's copies are each its own, and charged so.
    assert.throws(
      () =>
        build(`union { ${script} }`, {
          maxVertices: 2000,
          maxDrawnVertices: 100_000,
        }),
      /`scatter` \(line 1\) exceeds 2000 vertices: 400 copies of 24 vertices are 9600/,
    );
  });

  describe("charge what is built outside a mesh in either order", () => {
    // A line, a text outline and a retained value are charged where they are
    // built, not by `makeMesh`: each must be held to both ceilings, so the
    // least ceiling a model fits is the same whether it comes before the
    // repeats or after them.
    const EXTRAS: { name: string; script: string; vertices?: number }[] = [
      {
        name: "a path",
        script: "path {\n point 0 0\n point 1 0\n}",
        vertices: 2,
      },
      { name: "a text outline", script: 'text "H"' },
      {
        name: "a defined value",
        script: "define block sphere { detail 4 }\nblock",
      },
      {
        name: "a boolean",
        script: "union {\n sphere { detail 4 }\n cube { size 0.5 }\n}",
      },
    ];
    const CUBES = "cube\ncube";
    const fits = (script: string, options: ConversionOptions): boolean => {
      try {
        disposeObject3D(build(script, options));
        return true;
      } catch (error) {
        if (error instanceof ShapeScriptLimitError) return false;
        throw error;
      }
    };
    /** The least `ceiling` the script fits. */
    const least = (
      script: string,
      ceiling: (limit: number) => ConversionOptions,
    ): number => {
      let low = 0;
      let high = 100_000;
      assert.ok(fits(script, ceiling(high)));
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (fits(script, ceiling(middle))) high = middle;
        else low = middle;
      }
      return high;
    };
    const CEILINGS: [string, (limit: number) => ConversionOptions][] = [
      ["maxVertices", (limit) => ({ maxVertices: limit })],
      [
        "maxDrawnVertices",
        (limit) => ({ maxVertices: 100_000, maxDrawnVertices: limit }),
      ],
    ];

    for (const extra of EXTRAS)
      for (const [ceiling, options] of CEILINGS)
        it(`${extra.name}, against \`${ceiling}\``, () => {
          const after = least(`${CUBES}\n${extra.script}`, options);
          const before = least(`${extra.script}\n${CUBES}`, options);
          assert.equal(after, before);
          // Both cubes are drawn: 24 allocated, 24 a repeat.
          if (extra.vertices !== undefined)
            assert.equal(after, 48 + extra.vertices);
        });

    it("the reported case: two cubes and a path refused at 49, either order", () => {
      const path = "path {\n point 0 0\n point 1 0\n}";
      for (const script of [`cube\ncube\n${path}`, `${path}\ncube\ncube`]) {
        assert.throws(
          () => build(script, { maxVertices: 49 }),
          /^ShapeScriptLimitError: Mulmo3DScript exceeds 49 vertices/,
        );
        assert.throws(
          () => build(script, { maxVertices: 1000, maxDrawnVertices: 49 }),
          /^ShapeScriptLimitError: Mulmo3DScript exceeds 49 drawn vertices/,
        );
        disposeObject3D(build(script, { maxVertices: 50 }));
        // Allocated, they are 26: the allocation ceiling alone lets them be.
        disposeObject3D(
          build(script, { maxVertices: 26, maxDrawnVertices: 50 }),
        );
      }
    });
  });

  it("keep an STL to the allocation ceiling, which writes every copy out", async () => {
    // 100 spheres at `detail 256` are 6.6M drawn: a viewer's, not an STL's.
    const script = row(100, "sphere", "detail 256");
    disposeObject3D(build(script));
    await assert.rejects(
      shapeScriptToStl(script),
      /exceeds 5000000 vertices: its shapes draw \d+/,
    );
    const small = await shapeScriptToStl(row(3, "cube"));
    assert.equal(new DataView(small.buffer).getUint32(80, true), 36);
  });
});
