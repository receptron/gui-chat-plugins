// A shape a builder makes (a boolean, an `extrude`, a `lathe`, a placed
// value), written again the same way where it is drawn as it is, draws with
// the first one's geometry: a loop over one `define`d shape, on a grid, a
// ring or a path, holds its vertices once, as a loop of one primitive does
// (`test_shared_repeats.ts`). What must hold: `check` says one geometry and
// a fraction of the memory; the model is the model it was, mesh for mesh;
// what differs in a number is not shared, nor anything an operand's reader
// may change or free; the budgets count the allocation once and every copy
// as drawn; named copies stay apart; and the exports are byte for byte what
// they were.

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
import { disposeObject3D } from "../src/shapescript/dispose";
import { seekPose } from "../src/shapescript/pose";
import { createModelDisplay } from "../src/display/instancing";
import { sceneToGlb } from "../src/export/glb";
import { sceneToStl } from "../src/export/stl";
import { sceneToUsdz } from "../src/export/usdz";
import { checkScript, describeCheck, type CheckPassed } from "../src/cli/check";
import { objectsOf } from "../src/cli/passes";

const build = (script: string, options: ConversionOptions = {}): THREE.Group =>
  astToThreeJS(parseShapeScript(script), options);
/** As before shapes shared: every copy its own geometry. */
const apart = (script: string): THREE.Group =>
  build(script, { shareRepeats: false });

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};
const geometriesOf = (root: THREE.Object3D): Set<THREE.BufferGeometry> =>
  new Set(meshesOf(root).map((mesh) => mesh.geometry));
const usageOf = (root: THREE.Object3D) => {
  const usage = sceneInfoOf(root).usage;
  assert.ok(usage);
  return [usage.vertices.used, usage.drawnVertices.used] as const;
};
const passed = (script: string): CheckPassed => {
  const result = checkScript(script);
  assert.equal(result.ok, true);
  return result as CheckPassed;
};

const at = <T>(list: readonly T[], index: number): T => {
  const item = list[index];
  assert.ok(item !== undefined);
  return item;
};

/** Runs `run`, and answers with it how often each geometry was freed
 *  meanwhile. (By the converter's own three and its boolean engine's, neither
 *  of which need be the one this file imports. The engine frees a result once
 *  as it makes it, before anything draws with it: so a count, and not a yes
 *  or a no.) */
function freedWhile<T>(run: () => T): [T, Map<THREE.BufferGeometry, number>] {
  type Owner = { dispose: () => void };
  const sample = build(`${BRICK}\nbrick\ncube`);
  const owners = new Set<Owner>();
  for (const { geometry } of meshesOf(sample)) {
    let owner = Object.getPrototypeOf(geometry) as Owner;
    while (!Object.hasOwn(owner, "dispose"))
      owner = Object.getPrototypeOf(owner) as Owner;
    owners.add(owner);
  }
  disposeObject3D(sample);
  const freed = new Map<THREE.BufferGeometry, number>();
  const restore = [...owners].map((owner) => {
    const { dispose } = owner;
    owner.dispose = function (this: THREE.BufferGeometry) {
      freed.set(this, (freed.get(this) ?? 0) + 1);
      dispose.call(this);
    };
    return () => (owner.dispose = dispose);
  });
  try {
    return [run(), freed];
  } finally {
    for (const each of restore) each();
  }
}

/** Everything a mesh draws, as plain data: where, what and in what. */
function drawnOf(mesh: THREE.Mesh) {
  const { geometry } = mesh;
  const materials = [mesh.material].flat() as THREE.MeshStandardMaterial[];
  return {
    name: mesh.name,
    matrix: mesh.matrixWorld.toArray(),
    attributes: Object.keys(geometry.attributes)
      .sort()
      .map((name) => [name, [...geometry.getAttribute(name).array]]),
    index: [...(geometry.index?.array ?? [])],
    groups: geometry.groups,
    materials: materials.map((material) => [
      material.type,
      material.color?.toArray(),
      material.opacity,
      material.metalness,
      material.roughness,
    ]),
  };
}

const BRICK = `define brick {
    difference {
        cube
        cylinder {
            size 0.4 2
        }
    }
}`;
const POST = `define post {
    extrude {
        circle {
            size 0.3
        }
        along path {
            point 0 0
            point 0 1
        }
    }
}`;
const VASE = `define vase {
    lathe {
        path {
            point 0 0
            point 0.5 0
            point 0.3 1
            point 0 1
        }
    }
}`;
/** A thousand of one `define`d shape, in a row. */
const ROW = `${BRICK}
for i in 1 to 1000 {
    translate 1.5 0 0
    brick
}`;
const GRID = `${VASE}
for i in 1 to 10 {
    for j in 1 to 10 {
        vase {
            position (i * 2) 0 (j * 2)
        }
    }
}`;
const RING = `${POST}
for i in 1 to 100 {
    rotate 0 0.02 0
    post {
        position 3 0 0
    }
}`;
/** Along a path the script walks: a rise, a turn and a step each time. */
const PATH = `${BRICK}
for i in 1 to 60 {
    translate 1.2 0.1 0
    rotate 0 0.03 0
    brick
}`;

describe("a loop of 1,000 copies of one defined shape", () => {
  it("is one geometry in `check`, and under a fifth of the memory it took", () => {
    const one = passed(`${BRICK}\nbrick`);
    const all = passed(ROW);
    assert.equal(all.counts.meshes, 1000);
    assert.equal(all.counts.geometries, 1);
    assert.equal(one.counts.geometries, 1);
    // Before (8.24.0 to 8.26.0, measured): 38,408,000 bytes, a thousand
    // times the one's. Now the one's.
    assert.equal(one.memory.estimatedBytes, 38408);
    assert.equal(all.memory.estimatedBytes, one.memory.estimatedBytes);
    const before = apart(ROW);
    assert.equal(geometriesOf(before).size, 1000);
    disposeObject3D(before);
    assert.ok(all.memory.estimatedBytes <= 0.2 * 38_408_000);
    // What it draws is what it drew: every copy's triangles and vertices.
    assert.equal(all.counts.triangles, 1000 * one.counts.triangles);
    assert.equal(all.counts.drawnVertices, 1000 * (one.counts.vertices ?? 0));
    assert.equal(all.counts.vertices, one.counts.vertices);
    assert.match(
      describeCheck("row.shape", all),
      /\n.*; about 38 KB of geometry in 1 geometry\n/,
    );
  });

  it("frees each copy's own geometry as it is built, and the one with the model", () => {
    // (What the engine does to a result of its own, as it makes it.)
    const [alone, once] = freedWhile(() => apart(`${BRICK}\nbrick`));
    const made = once.get(at(meshesOf(alone), 0).geometry) ?? 0;
    const [model, freed] = freedWhile(() => build(ROW));
    const [geometry] = geometriesOf(model);
    assert.ok(geometry);
    const sizeOf = (each: THREE.BufferGeometry): string =>
      `${each.getAttribute("position")?.count}/${each.index?.count ?? -1}`;
    // The 999 results that repeated the first: freed once more than made.
    const spare = [...freed].filter(
      ([each, times]) =>
        sizeOf(each) === sizeOf(geometry) && times === made + 1,
    );
    assert.equal(spare.length, 999);
    assert.equal(freed.get(geometry) ?? 0, made);
    const [, after] = freedWhile(() => disposeObject3D(model));
    assert.equal(after.get(geometry), 1);
  });
});

describe("repeats on a grid, a ring and a path", () => {
  for (const [name, script, count] of [
    ["grid", GRID, 100],
    ["ring", RING, 100],
    ["path", PATH, 60],
  ] as const)
    it(`are one geometry on a ${name}, each mesh what it was`, () => {
      const model = build(script);
      const before = apart(script);
      const meshes = meshesOf(model);
      assert.equal(meshes.length, count);
      assert.equal(geometriesOf(model).size, 1);
      assert.equal(geometriesOf(before).size, count);
      assert.deepEqual(meshes.map(drawnOf), meshesOf(before).map(drawnOf));
      // Allocated once, and drawn as often as before.
      const [allocated, drawn] = usageOf(model);
      assert.deepEqual(usageOf(before), [drawn, drawn]);
      assert.equal(allocated * count, drawn);
      assert.equal(passed(script).counts.geometries, 1);
      // One run of instances in a viewer, each led back to its own mesh.
      const display = createModelDisplay(model);
      assert.deepEqual(
        [display.stats.batches, display.stats.instances, display.stats.drawn],
        [1, count, 1],
      );
      const run = display.object.children[0] as THREE.InstancedMesh;
      assert.equal(run.geometry, at(meshes, 0).geometry);
      assert.equal(display.sourceOf(run, count - 1), meshes[count - 1]);
      display.dispose();
      disposeObject3D(model);
      disposeObject3D(before);
    });
});

describe("what is built again", () => {
  it("is shared for every builder and for a value placed by name", () => {
    for (const [what, shape] of [
      ["a boolean", "union {\n cube\n sphere {\n position 0.5 0 0\n }\n}"],
      ["a hull", "hull {\n cube\n sphere {\n position 1 0 0\n }\n}"],
      ["a fill", "fill {\n circle\n}"],
      [
        "a mesh",
        "mesh {\n polygon {\n point 0 0\n point 1 0\n point 0 1\n }\n}",
      ],
      ["a value", "tile"],
      ["a function's", "made(0.5)"],
    ] as const) {
      const script = `define tile lathe {
    path {
        point 0 0
        point 1 0
        point 0 1
    }
}
define made(r) {
    union {
        cube
        sphere {
            size r
        }
    }
}
for i in 1 to 12 {
    translate 2 0 0
    ${shape}
}`;
      const model = build(script);
      const before = apart(script);
      assert.equal(geometriesOf(model).size, 1, what);
      assert.equal(geometriesOf(before).size, 12, what);
      assert.deepEqual(
        meshesOf(model).map(drawnOf),
        meshesOf(before).map(drawnOf),
        what,
      );
      disposeObject3D(model);
      disposeObject3D(before);
    }
  });

  it("is its own where one number differs, and shared again where it does not", () => {
    const model = build(`define ring(r) {
    difference {
        cylinder {
            size 1 0.2
        }
        cylinder {
            size r 1
        }
    }
}
for i in 1 to 6 {
    translate 2 0 0
    ring(0.2 + (i % 3) / 10)
}`);
    const meshes = meshesOf(model);
    // Three hole sizes, each written twice.
    assert.equal(geometriesOf(model).size, 3);
    for (const k of [0, 1, 2])
      assert.equal(at(meshes, k).geometry, at(meshes, k + 3).geometry);
    assert.deepEqual(
      meshes.map(drawnOf),
      meshesOf(
        apart(`define ring(r) {
    difference {
        cylinder {
            size 1 0.2
        }
        cylinder {
            size r 1
        }
    }
}
for i in 1 to 6 {
    translate 2 0 0
    ring(0.2 + (i % 3) / 10)
}`),
      ).map(drawnOf),
    );
    disposeObject3D(model);
  });

  it("keeps its colour, its name and its motion its own", () => {
    const model = build(`${BRICK}
brick {
    name "left"
    color 1 0 0
}
animate {
    key 0 position 3 0 0
    key 1 position 3 2 0
    brick {
        name "right"
        color 0 0 1
    }
}`);
    const [left, right] = meshesOf(model) as [THREE.Mesh, THREE.Mesh];
    assert.equal(left.geometry, right.geometry);
    assert.notEqual(left.material, right.material);
    const colours = [left, right].map((mesh) =>
      (
        at([mesh.material].flat(), 0) as THREE.MeshStandardMaterial
      ).color.getHexString(),
    );
    assert.deepEqual(colours, ["ff0000", "0000ff"]);
    seekPose(model, 1);
    model.updateMatrixWorld(true);
    assert.equal(left.getWorldPosition(new THREE.Vector3()).y, 0);
    assert.equal(right.getWorldPosition(new THREE.Vector3()).y, 2);
    // `inspect` and the object-id pass go by these: one each.
    const { entries, owner } = objectsOf(model);
    assert.deepEqual(
      entries.map((entry) => [entry.name, entry.drawables]),
      [
        ["left", 1],
        ["right", 1],
      ],
    );
    assert.notEqual(owner.get(left), owner.get(right));
    disposeObject3D(model);
  });

  it("is never the geometry a boolean, a builder, a value or a skin reads", () => {
    // Each of these reads its shapes' geometry and may change or free it:
    // what is drawn is freed no more often than when every shape was its
    // own (a boolean's result once, by the engine that made it), and is
    // that shape still.
    const script = `${BRICK}
brick
union {
    brick
    translate 0.5 0 0
    brick
}
mesh {
    brick
}
hull {
    brick
}
bend {
    angle 0.2
    brick
}
skeleton {
    bone "upper" {
        bone "lower" {
            position 0 1 0
            key 0 orientation 0
            key 1 orientation 0.25
        }
    }
    skinned {
        brick {
            position 0 0.5 0
        }
        brick {
            position 0 1.5 0
        }
    }
}
brick`;
    const [meshes, freed] = freedWhile(() => meshesOf(build(script)));
    const [before, freedBefore] = freedWhile(() => meshesOf(apart(script)));
    assert.ok(freed.size > 0);
    assert.deepEqual(
      meshes.map((mesh) => freed.get(mesh.geometry) ?? 0),
      before.map((mesh) => freedBefore.get(mesh.geometry) ?? 0),
    );
    assert.deepEqual(meshes.map(drawnOf), before.map(drawnOf));
    const first = at(meshes, 0);
    const alone = meshesOf(apart(`${BRICK}\nbrick`))[0] as THREE.Mesh;
    // The two drawn as they are share, and are the brick still.
    assert.equal(first.geometry, at(meshes, meshes.length - 1).geometry);
    assert.deepEqual(drawnOf(first).attributes, drawnOf(alone).attributes);
    assert.equal(
      meshes.filter((mesh) => mesh.geometry === first.geometry).length,
      2,
    );
  });
});

describe("the vertex ceilings, with built shapes that share", () => {
  const ten = `${BRICK}\nfor i in 1 to 10 {\n    translate 1.5 0 0\n    brick\n}`;
  const [one] = usageOf(build(`${BRICK}\nbrick`));

  it("charge the first to what is allocated and each repeat to what is drawn", () => {
    assert.deepEqual(usageOf(build(ten)), [one, 10 * one]);
    assert.deepEqual(usageOf(apart(ten)), [10 * one, 10 * one]);
  });

  it("build a repeat only where there is room for it, and refuse past what is drawn", () => {
    // Room for the first and for one being built beside it, not for ten.
    const model = build(ten, {
      maxVertices: 2 * one + 200,
      maxDrawnVertices: 10 * one,
    });
    assert.equal(geometriesOf(model).size, 1);
    assert.throws(
      () => build(ten, { shareRepeats: false, maxVertices: 2 * one + 200 }),
      ShapeScriptLimitError,
    );
    assert.throws(
      () =>
        build(ten, { maxVertices: 2 * one + 200, maxDrawnVertices: 9 * one }),
      (error: Error) =>
        error instanceof ShapeScriptLimitError &&
        /drawn vertices/.test(error.message),
    );
  });

  it("keep a value charged that is held to the end, beside its placed copies", () => {
    const script = `define tile lathe {
    path {
        point 0 0
        point 1 0
        point 0 1
    }
}
for i in 1 to 20 {
    translate 2 0 0
    tile
}`;
    const [held] = usageOf(build(script.replace("1 to 20", "1 to 1")));
    // The value itself and the one geometry its copies draw with.
    assert.deepEqual(usageOf(build(script)), [held, held + (19 * held) / 2]);
  });
});

describe("exports of built shapes that share", () => {
  it("are byte for byte what they were", async () => {
    for (const script of [GRID, RING, PATH]) {
      const model = build(script);
      const before = apart(script);
      assert.deepEqual(
        Buffer.from(await sceneToGlb(model)),
        Buffer.from(await sceneToGlb(before)),
      );
      assert.deepEqual(
        Buffer.from(await sceneToStl(model)),
        Buffer.from(await sceneToStl(before)),
      );
      // (An archive: its entries are dated, so by its length.)
      assert.equal(
        (await sceneToUsdz(model)).length,
        (await sceneToUsdz(before)).length,
      );
      // And the model is left sharing as it was.
      assert.equal(geometriesOf(model).size, 1);
      disposeObject3D(model);
      disposeObject3D(before);
    }
  });
});
