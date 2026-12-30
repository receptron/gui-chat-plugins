// What a viewer draws for a model whose shapes repeat: each run of repeats as
// one InstancedMesh, in a tree beside the model. The model itself is never
// changed, so its report, its exports, the camera's fit and the ground under
// it are what they were; a placement or a material an instance cannot draw
// rightly keeps a mesh of its own; a ray's hit leads back to the model's own
// object; and disposing gives back what the display made and no more.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { animationOf, seekPose, setAnimation } from "../src/shapescript/pose";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneToStl } from "../src/export/stl";
import { sceneToGlb } from "../src/export/glb";
import { sceneToUsdz } from "../src/export/usdz";
import { samples } from "../src/core/samples";
import { fitFraming } from "../src/display/camera";
import { VIEWER_FOV, createViewerLighting } from "../src/display/lighting";
import {
  DISPLAY_NAME,
  INSTANCES_NAME,
  createModelDisplay,
  instanceable,
} from "../src/display/instancing";

const build = (script: string) => astToThreeJS(parseShapeScript(script));
const sample = (name: string): string =>
  (samples.find((one) => one.name === name)?.args as { script: string }).script;
const TREE = sample("Scatter");
const CITY = sample("City");

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};
const runsOf = (root: THREE.Object3D): THREE.InstancedMesh[] =>
  meshesOf(root).filter(
    (mesh): mesh is THREE.InstancedMesh =>
      (mesh as THREE.InstancedMesh).isInstancedMesh === true,
  );

/** Everything of a tree that drawing it another way could have changed. */
const stateOf = (root: THREE.Object3D): unknown[] => {
  const state: unknown[] = [];
  root.traverse((object) => {
    const mesh = object as Partial<THREE.Mesh>;
    state.push([
      object.parent?.id ?? null,
      object.children.length,
      object.visible,
      object.castShadow,
      object.layers.mask,
      object.matrix.toArray(),
      mesh.geometry?.id ?? null,
      [mesh.material ?? []].flat().map((material) => material.id),
    ]);
  });
  return state;
};

/** A where an instance is drawn: the run's own place, then its matrix. */
function placeOf(run: THREE.InstancedMesh, index: number): THREE.Matrix4 {
  const matrix = new THREE.Matrix4();
  run.getMatrixAt(index, matrix);
  return matrix.premultiply(run.matrixWorld);
}

const apart = (a: THREE.Matrix4, b: THREE.Matrix4): number =>
  Math.max(
    ...a.elements.map((value, at) =>
      Math.abs(value - (b.elements[at] as number)),
    ),
  );

const box = () => new THREE.BoxGeometry(1, 1, 1);
const paint = (options: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial(options);

describe("a placement an instance can have", () => {
  const placed = (change: (object: THREE.Object3D) => void): THREE.Matrix4 => {
    const object = new THREE.Object3D();
    change(object);
    object.updateMatrix();
    return object.matrix;
  };

  it("is a move, a turn and a scale along the shape's own axes", () => {
    assert.equal(instanceable(new THREE.Matrix4()), true);
    assert.equal(
      instanceable(
        placed((object) => {
          object.position.set(3, -2, 9);
          object.rotation.set(0.4, 1.1, -0.7);
          object.scale.set(2, 0.5, 7);
        }),
      ),
      true,
    );
  });

  it("is not a mirror, a skew, a flattening or anything not finite", () => {
    // Mirrored: an instance cannot turn its faces the other way round.
    assert.equal(
      instanceable(placed((object) => object.scale.set(-1, 1, 1))),
      false,
    );
    // Turned, then stretched along an axis that is no longer its own.
    const skewed = new THREE.Matrix4()
      .makeScale(3, 1, 1)
      .multiply(new THREE.Matrix4().makeRotationZ(0.5));
    assert.equal(instanceable(skewed), false);
    assert.equal(
      instanceable(placed((object) => object.scale.set(1, 0, 1))),
      false,
    );
    for (const bad of [Number.NaN, Infinity, 1e39]) {
      const matrix = new THREE.Matrix4().makeTranslation(bad, 0, 0);
      assert.equal(instanceable(matrix), false, String(bad));
    }
    const projective = new THREE.Matrix4();
    projective.elements[3] = 0.1;
    assert.equal(instanceable(projective), false);
  });
});

describe("the cherry tree, drawn for a viewer", () => {
  it("is ten objects for its 2,617 meshes, each instance where its mesh is", () => {
    const tree = build(TREE);
    const before = stateOf(tree);
    const display = createModelDisplay(tree);
    assert.deepEqual(display.stats, {
      drawables: 2617,
      drawn: 10,
      batches: 3,
      instances: 2610,
    });
    assert.equal(display.source, tree);
    assert.notEqual(display.object, tree);
    assert.equal(display.object.name, DISPLAY_NAME);
    assert.deepEqual(stateOf(tree), before, "the model is as it was");

    const runs = runsOf(display.object);
    assert.deepEqual(runs.map((run) => run.count).sort(), [150, 2200, 260]);
    const size = new THREE.Box3()
      .setFromObject(tree)
      .getSize(new THREE.Vector3());
    let seen = 0;
    for (const run of runs) {
      assert.equal(run.name, INSTANCES_NAME);
      for (let index = 0; index < run.count; index++) {
        const mesh = display.sourceOf(run, index) as THREE.Mesh;
        // The very geometry and materials: nothing is copied to draw with.
        assert.equal(run.geometry, mesh.geometry);
        assert.deepEqual(run.material, mesh.material);
        // (The matrices are 32-bit numbers, told from the run's middle.)
        assert.ok(
          apart(placeOf(run, index), mesh.matrixWorld) < size.length() * 1e-6,
        );
        seen++;
      }
    }
    assert.equal(seen, 2610);
    // The blossoms are a boolean's result, with a material a part.
    assert.equal(
      Array.isArray(runs.find((run) => run.count === 2200)?.material),
      true,
    );
    // What is not a run stands where the model has it.
    for (const drawn of display.object.children) {
      if ((drawn as THREE.InstancedMesh).isInstancedMesh) continue;
      const from = display.sourceOf(drawn) as THREE.Mesh;
      assert.equal(apart(drawn.matrixWorld, from.matrixWorld), 0);
      assert.equal((drawn as THREE.Mesh).geometry, from.geometry);
    }
  });

  it("leaves the report, the exports and the fitted view what they were", async () => {
    // (A small tree: a file of the whole one, for each format, is large.)
    const small = TREE.replace("twigCount 150", "twigCount 12")
      .replace("blossomCount 2200", "blossomCount 30")
      .replace("fallen 260", "fallen 9");
    const tree = build(small);
    const report = shapeReportOf(tree);
    const view = fitFraming(tree, VIEWER_FOV, 800 / 441);
    const [glb, usdz, stl] = [
      await sceneToGlb(tree),
      await sceneToUsdz(tree),
      await sceneToStl(tree),
    ];

    const display = createModelDisplay(tree);
    assert.equal(display.stats.instances, 51);
    const scene = new THREE.Scene().add(display.object);
    scene.updateMatrixWorld(true);
    assert.deepEqual(shapeReportOf(tree), report);
    assert.deepEqual(fitFraming(tree, VIEWER_FOV, 800 / 441), view);
    assert.deepEqual(Buffer.from(await sceneToGlb(tree)), Buffer.from(glb));
    assert.deepEqual(Buffer.from(await sceneToStl(tree)), Buffer.from(stl));
    // (An archive: its entries are dated, so by its length.)
    assert.equal((await sceneToUsdz(tree)).length, usdz.length);

    // And what is drawn fills the space the model does.
    const [a, b] = [tree, display.object].map((root) =>
      new THREE.Box3().setFromObject(root),
    ) as [THREE.Box3, THREE.Box3];
    const slack = a.getSize(new THREE.Vector3()).length() * 1e-5;
    assert.ok(
      a.min.distanceTo(b.min) < slack && a.max.distanceTo(b.max) < slack,
    );
  });

  it("is hit by a ray where the model is, and says which of its meshes", () => {
    const tree = build(TREE);
    const display = createModelDisplay(tree);
    const ray = new THREE.Raycaster();
    let hits = 0;
    for (const [x, y, z] of [
      [1.5, 6, 0.5],
      [-1.4, 6, -0.3],
      [0.3, 6, -0.1],
      [2, 6, 2],
      [0, 6, 0],
    ] as const) {
      ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0));
      const all = ray.intersectObject(tree, true);
      const drawn = ray.intersectObject(display.object, true);
      assert.equal(drawn.length, all.length);
      const [want, got] = [all[0], drawn[0]];
      assert.ok(want && got);
      assert.equal(display.sourceOf(got.object, got.instanceId), want.object);
      assert.ok(Math.abs(got.distance - want.distance) < 1e-4);
      hits++;
    }
    assert.equal(hits, 5);
    assert.equal(display.sourceOf(new THREE.Mesh()), null);
  });
});

describe("what is drawn as it is", () => {
  it("is every mesh an instance would draw wrongly, and what is out of sight", () => {
    const geometry = box();
    const material = paint();
    const root = new THREE.Group();
    const mesh = (change: (mesh: THREE.Mesh) => void = () => {}) => {
      const made = new THREE.Mesh(geometry, material);
      made.position.x = root.children.length * 2;
      change(made);
      root.add(made);
      return made;
    };
    const run = [mesh(), mesh((made) => made.scale.set(1, 3, 0.5)), mesh()];
    const mirrored = mesh((made) => made.scale.set(-1, 1, 1));
    const skew = new THREE.Group();
    skew.scale.set(3, 1, 1);
    const skewed = new THREE.Mesh(geometry, material);
    skewed.rotation.z = 0.5;
    root.add(skew.add(skewed));
    const holding = mesh((made) => made.add(new THREE.Mesh(box(), paint())));
    const ordered = mesh((made) => (made.renderOrder = 1));
    mesh((made) => (made.visible = false));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(1, 1, 1),
      ]),
      new THREE.LineBasicMaterial(),
    );
    root.add(line);

    const display = createModelDisplay(root);
    // The run, the four meshes left as they are, and the line; the hidden
    // mesh is not drawn at all. The mesh another holds is a box as the
    // run's are (another geometry, the same numbers), and is drawn in it.
    assert.deepEqual(display.stats, {
      drawables: 9,
      drawn: 6,
      batches: 1,
      instances: 4,
    });
    const [instances] = runsOf(display.object);
    assert.ok(instances);
    assert.deepEqual(
      [0, 1, 2, 3].map((index) => display.sourceOf(instances, index)),
      [...run, holding.children[0]],
    );
    const alone = display.object.children
      .filter((drawn) => drawn !== instances)
      .map((drawn) => display.sourceOf(drawn));
    assert.deepEqual(new Set(alone).size, 5);
    for (const kept of [mirrored, skewed, holding, ordered, line])
      assert.ok(alone.includes(kept));
    for (const drawn of display.object.children) {
      const from = display.sourceOf(drawn, 0) as THREE.Object3D;
      if (drawn !== instances)
        assert.equal(apart(drawn.matrixWorld, from.matrixWorld), 0);
    }
  });

  it("is a material drawn in an order, or with a shader of its own", () => {
    const repeated = (line: string) =>
      build(
        `for i in 1 to 6 {\n    cube {\n        ${line}\n        position (i * 2) 0 0\n    }\n}`,
      );
    for (const line of [
      "opacity 0.5",
      "material glass",
      "material wood",
      'texture "test-pattern"',
      "noise color 1 0 0",
    ]) {
      const model = repeated(line);
      const display = createModelDisplay(model);
      assert.equal(display.object, model, line);
      assert.equal(display.stats.batches, 0, line);
      assert.equal(display.stats.drawn, 6, line);
      disposeObject3D(model);
    }
    // (Whatever says a material is drawn in an order: here, the flag alone.)
    for (const options of [{ transparent: true }, { depthWrite: false }]) {
      const material = paint(options);
      const pair = new THREE.Group().add(
        new THREE.Mesh(box(), material),
        new THREE.Mesh(box(), material),
      );
      assert.equal(createModelDisplay(pair).object, pair);
    }
    // The same six, opaque and plain, are one run.
    const model = repeated("color 1 0 0");
    assert.equal(createModelDisplay(model).stats.drawn, 1);
  });

  it("is the whole model, where it holds what this does not know or is told to", () => {
    const model = build(CITY);
    const off = createModelDisplay(model, { instancing: false });
    assert.equal(off.object, model);
    assert.equal(off.stats.drawn, off.stats.drawables);
    assert.equal(
      off.sourceOf(meshesOf(model)[5] as THREE.Mesh),
      meshesOf(model)[5],
    );

    const lit = new THREE.Group().add(
      new THREE.Mesh(box(), paint()),
      new THREE.Mesh(box(), paint()),
      new THREE.PointLight(),
    );
    assert.equal(createModelDisplay(lit).object, lit);
    const hooked = new THREE.Group().add(
      new THREE.Mesh(box(), paint()),
      new THREE.Mesh(box(), paint()),
    );
    (hooked.children[0] as THREE.Mesh).onBeforeRender = () => {};
    assert.equal(createModelDisplay(hooked).object, hooked);
    // Nothing repeats: the model itself, and nothing made.
    const single = build("cube\nsphere {\n    position 3 0 0\n}");
    assert.equal(createModelDisplay(single).object, single);
  });
});

describe("shapes a loop builds again", () => {
  it("are one run when they are the same in size, material and shadow", () => {
    const model = build(`for i in 1 to 5 {
    cube {
        color 1 0 0
        position (i * 2) 0 0
    }
    cube {
        color 0 0 1
        position (i * 2) 2 0
    }
    cube {
        color 1 0 0
        position (i * 2) 4 0
        size 1 1 (i / 10 + 1)
    }
}
for i in 1 to 2 {
    cylinder {
        color 1 0 0
        position (i * 2) 6 0
    }
}`);
    const display = createModelDisplay(model);
    // Red cubes, blue cubes and the cylinders; the cubes of other sizes are
    // each their own.
    assert.deepEqual(display.stats, {
      drawables: 17,
      drawn: 8,
      batches: 3,
      instances: 12,
    });
    assert.deepEqual(
      runsOf(display.object).map((run) => run.count),
      [5, 5, 2],
    );
    // One that casts no shadow is not drawn with those that do.
    const casting = build(
      "for i in 1 to 4 {\n    cube {\n        position (i * 2) 0 0\n    }\n}",
    );
    (meshesOf(casting)[0] as THREE.Mesh).castShadow = true;
    assert.deepEqual(
      runsOf(createModelDisplay(casting).object).map((run) => run.count),
      [3],
    );
  });

  it("make the city seventeen objects, the same each time it is built", () => {
    const places = () => {
      const display = createModelDisplay(build(CITY));
      assert.deepEqual(display.stats, {
        drawables: 3978,
        drawn: 17,
        batches: 16,
        instances: 3977,
      });
      return runsOf(display.object).map((run) => [
        run.position.toArray(),
        [...run.instanceMatrix.array],
      ]);
    };
    assert.deepEqual(places(), places());
  });
});

describe("the studio's shadow", () => {
  it("is cast by what is drawn, on a ground fitted to the model", () => {
    const setup = () => {
      const scene = new THREE.Scene();
      const lighting = createViewerLighting(
        scene,
        {
          toneMapping: THREE.NoToneMapping,
          toneMappingExposure: 1,
          shadowMap: { enabled: false },
        } as unknown as THREE.WebGLRenderer,
        {
          makeEnvironment: () => ({
            texture: new THREE.Texture(),
            dispose: () => {},
          }),
        },
      );
      lighting.setMode("studio");
      return { scene, lighting };
    };
    const casters = (root: THREE.Object3D) =>
      meshesOf(root).filter((mesh) => mesh.castShadow).length;

    const plain = setup();
    const model = build(TREE);
    plain.lighting.setSubject(model);
    const ground = plain.scene.getObjectByName("studio-ground");
    assert.ok(ground);

    const drawn = setup();
    const tree = build(TREE);
    const display = createModelDisplay(tree);
    drawn.scene.add(display.object);
    drawn.lighting.setSubject(tree, display.object);
    assert.equal(casters(display.object), 10);
    assert.equal(casters(tree), 0, "the model itself is not touched");
    const fitted = drawn.scene.getObjectByName("studio-ground");
    assert.ok(fitted);
    assert.deepEqual(fitted.position.toArray(), ground.position.toArray());
    assert.deepEqual(fitted.scale.toArray(), ground.scale.toArray());

    drawn.lighting.setSubject(null);
    assert.equal(casters(display.object), 0);
  });
});

describe("disposing the display", () => {
  it("gives back the instances, and leaves the model's own to the model", () => {
    const tree = build(TREE);
    const display = createModelDisplay(tree);
    const scene = new THREE.Scene().add(display.object);
    const given = { runs: 0, geometries: 0, materials: 0 };
    const runs = runsOf(display.object);
    for (const run of runs)
      run.addEventListener("dispose", () => (given.runs += 1));
    const geometries = new Set(meshesOf(tree).map((mesh) => mesh.geometry));
    const materials = new Set(
      meshesOf(tree).flatMap((mesh) => [mesh.material].flat()),
    );
    for (const geometry of geometries)
      geometry.addEventListener("dispose", () => (given.geometries += 1));
    for (const material of materials)
      material.addEventListener("dispose", () => (given.materials += 1));

    display.dispose();
    assert.deepEqual(given, { runs: 3, geometries: 0, materials: 0 });
    assert.equal(scene.children.length, 0);
    assert.equal(display.object.children.length, 0);
    assert.equal(display.sourceOf(runs[0] as THREE.Object3D, 0), null);
    display.dispose();
    assert.equal(given.runs, 3, "once");

    disposeObject3D(tree);
    assert.deepEqual(given, {
      runs: 3,
      geometries: geometries.size,
      materials: materials.size,
    });
  });
});

describe("the two viewers", () => {
  const read = (path: string) =>
    readFileSync(join(import.meta.dirname, path), "utf8");

  it("draw the display, and fit the camera and the ground to the model", () => {
    const view = read("../src/vue/View.vue");
    assert.match(view, /const display = createModelDisplay\(group\);/);
    assert.match(view, /scene\.add\(display\.object\);/);
    // (`modelReach`: the room a model that moves takes, null for any other,
    // which is then fitted by its own box as before.)
    assert.match(
      view,
      /lighting\?\.setSubject\(group, display\.object, modelReach, motion\?\.poses\);/,
    );
    assert.match(
      view,
      /setSubject\(modelReach \?\? sceneObjects\[0\]\?\.source \?\? null\)/,
    );
    assert.match(
      view,
      /display\.dispose\(\);\s+disposeObject3D\(display\.source\);/,
    );

    const stage = read("../../shapescript-mcp/src/view/stage.ts");
    assert.match(stage, /display = createModelDisplay\(group\);/);
    assert.match(stage, /scene\.add\(display\.object\);/);
    assert.match(
      stage,
      /lighting\.setSubject\(group, display\.object, reach, motion\?\.poses\);/,
    );
    assert.match(stage, /view\.setSubject\(reach \?\? group\);/);
    assert.match(stage, /display\?\.dispose\(\);\s+release\(model\);/);
  });
});

it("batches vetted scatter shaders by material identity and refuses a replacement hook", () => {
  const item = (x: number) => `scatter {
  position ${x} 0 0
  count 12
  surface { cube {} }
  cube {
   size .05
   glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { return base*abs(p); }"
  }
}`;
  const model = build(item(0) + "\n" + item(2));
  const display = createModelDisplay(model);
  assert.deepEqual(
    runsOf(display.object).map((m) => m.count),
    [12, 12],
  );
  display.dispose();
  for (const m of meshesOf(model)) {
    assert.ok(!Array.isArray(m.material));
    m.material.onBeforeCompile = () => {};
  }
  const custom = createModelDisplay(model);
  assert.equal(custom.stats.batches, 0);
  custom.dispose();
  disposeObject3D(model);
});

it("moves WebGPU Surface batches with their track and leaves nested animations independent", () => {
  const model = build(`define Metal shader {
  glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {return Surface(base,0.,vec3(0.),.8,.45,1.);}"
 }
 animate {
  key 0 position 1 0 0
  key 2 position 9 0 0
  for i in 1 to 4 {
   cube {
    material Metal
    position 0 i 0
   }
  }
  animate {
   key 0 position 0 0 0
   key 2 position 0 0 8
   cube { material Metal }
  }
 }`);
  const display = createModelDisplay(model, { webgpu: true });
  const runs = runsOf(display.object);
  assert.equal(runs.length, 1);
  const run = runs[0];
  assert.ok(run);
  assert.equal(run.count, 4);
  for (const t of [1, 2, 0]) {
    seekPose(model, t);
    display.sync();
    display.object.updateMatrixWorld(true);
    for (let i = 0; i < run.count; i++) {
      const source = display.sourceOf(run, i);
      assert.ok(source);
      assert.ok(apart(placeOf(run, i), source.matrixWorld) < 1e-5);
    }
    const single: THREE.Mesh | undefined = meshesOf(display.object).find(
      (m) => m !== run,
    );
    assert.ok(single);
    assert.equal(single.matrixWorld.elements[14], 4 * t);
  }
  display.dispose();
  disposeObject3D(model);
});

it("keeps multiple tracks for one moving target out of WebGPU batches", () => {
  const model = build(`animate {
  key 0 position 0 0 0
  key 1 position 1 0 0
  cube {}
  cube { position 0 2 0 }
 }`);
  const track = animationOf(model)?.tracks[0];
  assert.ok(track);
  setAnimation(model, [
    track,
    {
      ...track,
      visibility: { times: [0, 1], values: [1, 0] },
    },
  ]);
  const display = createModelDisplay(model, { webgpu: true });
  assert.equal(display.stats.batches, 0);
  display.dispose();
  disposeObject3D(model);
});
