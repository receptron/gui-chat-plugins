import { at, defined } from "../src/shapescript/at";
import { seekPose } from "../src/shapescript/pose";
import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  astToThreeJS,
  parseShapeScript,
  bakeImpostorBundle,
} from "../src/core/index";
import { LeafLOD, setLodViewport } from "../src/shapescript/screenLod";
import { createModelDisplay } from "../src/display/instancing";
const build = (s: string) => astToThreeJS(parseShapeScript(s));
function eye(z: number) {
  const c = new T.PerspectiveCamera(90, 1);
  c.position.z = z;
  c.updateMatrixWorld();
  setLodViewport(c, 1000);
  return c;
}
it("preserves the full tree, all wood indices and nested deterministic leaf subsets", () => {
  for (const type of ["oak", "pine", "birch", "kiawe"]) {
    const form = (p: number) =>
      build(`tree {
 type ${type}
 height 5
 leafPixels ${p}
 }`).children[0];
    const lod = form(3);
    assert.ok(lod instanceof LeafLOD);
    const meshes = lod.children as T.Mesh<T.BufferGeometry>[];
    const indices = meshes.map((m) =>
      Array.from(defined(m.geometry.index, "index").array),
    );
    const original = form(0) as T.Mesh<T.BufferGeometry>;
    assert.deepEqual(
      indices[0],
      Array.from(defined(original.geometry.index, "index").array),
    );
    const wood = new Set<number>();
    for (let i = 0; i < at(indices, 0).length;) {
      const start = at(at(indices, 0), i);
      if (at(indices, 0)[i + 1] === start + 2) {
        for (let j = 0; j < 12; j++) wood.add(start + j);
        i += 36;
      } else i += 9;
    }
    assert.ok(wood.size > 0);
    const sprays = (at(indices, 0).length - wood.size * 3) / 9;
    assert.equal(indices.length, 7);
    for (let i = 1; i < indices.length; i++) {
      const removed = (at(indices, i - 1).length - at(indices, i).length) / 9;
      assert.ok(Math.abs(removed - sprays / 8) < 1);
      assert.ok(at(indices, i).length < at(indices, i - 1).length);
      const keep = new Set(indices[i]);
      assert.deepEqual(
        at(indices, i - 1).filter((k) => keep.has(k)),
        indices[i],
      );
      assert.ok([...wood].every((k) => keep.has(k)));
      assert.equal(
        at(meshes, i).geometry.getAttribute("position"),
        at(meshes, 0).geometry.getAttribute("position"),
      );
    }
    for (const z of [1, 1e4, 1]) {
      lod.update(eye(z));
      assert.equal(lod.getCurrentLevel(), z === 1 ? 0 : 6);
    }
  }
});
it("always bakes full crowns and hides every leaf batch when the impostor is active", () => {
  const root = build(`scatter {
 count 12
 surface { cube {size 3 .01 3} }
 impostor {
  pixels 12
  resolution 24
  views 2
  tree {
   type oak
   height 5
   leafPixels 6
  }
 }
 }`);
  const display = createModelDisplay(root);
  const screen = display.object;
  assert.ok(screen instanceof T.LOD);
  const baked = bakeImpostorBundle(root);
  for (const distance of [10, 1000, 10]) {
    screen.update(eye(distance));
    const visible: T.Object3D[] = screen.children.filter((m) => m.visible);
    assert.equal(visible.length, 1);
    const mesh = visible[0] as T.InstancedMesh;
    assert.equal(mesh.count, 12);
    assert.equal(
      !!(mesh.material as T.Material).userData.impostor,
      distance === 1000,
    );
    assert.deepEqual(bakeImpostorBundle(root), baked);
  }
  display.dispose();
});
it("allows bare trees and rejects invalid thresholds", () => {
  assert.ok(
    build("tree { season winter\n leafPixels 6 }").children[0] instanceof
      T.Mesh,
  );
  for (const s of [
    "tree {leafPixels -1}",
    "tree {leafPixels 65}",
    "grass {leafPixels 6}",
  ])
    assert.throws(() => build(s), /leafPixels/i);
});

it("steps through eighth-crown changes without restarting wind on camera seeks", () => {
  const root = build(`tree {
    type oak
    seed 37
    wind .3
    leafPixels 3
  }`);
  const lod = root.children[0];
  assert.ok(lod instanceof LeafLOD);
  // At the origin the placement offset is -12%. A 90 degree field of
  // view projects a unit length to 500 pixels at depth one.
  const distance = (500 * at(lod.levels, 1).distance) / 0.88;
  function positions() {
    const mesh = lod?.children.find((o) => o.visible);
    assert.ok(mesh instanceof T.Mesh);
    return mesh.geometry.getAttribute("position").array.slice();
  }
  seekPose(root, 0.2);
  const first = positions();
  seekPose(root, 0.8);
  const second = positions();
  assert.notDeepEqual(second, first);
  for (const [width, level] of [
    [1.1, 0],
    [0.9, 1],
    [0.8, 2],
    [0.7, 3],
    [0.6, 4],
    [0.4, 5],
    [0.3, 6],
    [0.7, 3],
    [0.9, 1],
    [1.1, 0],
  ] as const) {
    lod.update(eye(distance / width));
    assert.equal(lod.getCurrentLevel(), level);
    assert.deepEqual(positions(), second);
    assert.equal(lod.children.filter((c) => c.visible).length, 1);
    seekPose(root, 0.2);
    assert.deepEqual(positions(), first);
    seekPose(root, 0.8);
  }
});

it("shares scatter wind time across leaf batches and both shadow passes", () => {
  const root = build(`export define Grove material {
    scatter {
      density 1
      impostor {
        pixels 0
        resolution 24
        views 2
        tree { leafPixels 3 }
      }
    }
  }
  cube {
    size 3 .01 3
    material Grove
    wind { period 5 }
  }`);
  const display = createModelDisplay(root);
  try {
    const group = display.object;
    assert.ok(group instanceof T.LOD);
    const batches = group.children
      .filter((o) => o instanceof T.InstancedMesh)
      .filter(
        (o) => !Array.isArray(o.material) && !o.material.userData.impostor,
      );
    assert.equal(batches.length, 7);
    const clocks = batches.flatMap((batch) =>
      [
        batch.material,
        batch.customDepthMaterial,
        batch.customDistanceMaterial,
      ].map((material) => {
        assert.ok(material instanceof T.Material);
        const shader = { ...T.ShaderLib.standard, uniforms: {} } as Parameters<
          typeof material.onBeforeCompile
        >[0];
        material.onBeforeCompile(shader, {} as T.WebGLRenderer);
        return shader.uniforms.groveTime;
      }),
    );
    for (const [z, time] of [
      [1, 1],
      [1e4, 4],
      [20, 2],
      [1, 1],
    ] as const) {
      group.update(eye(z));
      seekPose(root, time);
      assert.equal(
        batches.reduce((sum, batch) => sum + batch.count, 0),
        9,
      );
      for (const clock of clocks) assert.equal(clock?.value, time);
    }
  } finally {
    display.dispose();
  }
});

it("narrows only departing sprays continuously and closes every pair before a switch, including in wind", () => {
  const root = build(`tree {
 type oak
 leafPixels 3
 leafFade 1
 wind .7
 }`);
  const lod = root.children[0];
  assert.ok(lod instanceof LeafLOD);
  const distance = (500 * at(lod.levels, 1).distance) / 0.88;
  const position = new T.Vector3(),
    other = new T.Vector3();
  for (const time of [0, 1.17, 0]) {
    seekPose(root, time);
    for (let i = 0; i < 6; i++) {
      const mesh = at(lod.children, i) as T.Mesh;
      const next = at(lod.children, i + 1) as T.Mesh;
      const lower = 1 - i / 8;
      for (const [progress, expected] of [
        [0.01, 0.000298],
        [0.5, 0.5],
        [0.9999999, 1],
        [0.5, 0.5],
      ] as const) {
        lod.update(eye(distance / (lower + (1 - progress) / 8)));
        assert.equal(lod.getCurrentLevel(), i);
        assert.ok(
          Math.abs(Number(mesh.morphTargetInfluences?.[0]) - expected) < 1e-6,
        );
        if (expected !== 1) continue;
        const retained = new Set(next.geometry.index?.array);
        const index = defined(mesh.geometry.index, "index");
        let checked = 0;
        for (let j = 0; j < index.count; j += 3) {
          const a = index.getX(j);
          if (retained.has(a)) continue;
          const b = index.getX(j + 1),
            c = index.getX(j + 2);
          mesh.getVertexPosition(a, position);
          const width = position.distanceTo(mesh.getVertexPosition(b, other));
          if (width > 0.00001)
            assert.ok(
              other.distanceTo(mesh.getVertexPosition(c, position)) < 0.00001,
            );
          checked++;
        }
        assert.ok(checked > 0);
      }
    }
  }
});
it("preserves the full impostor source and rejects unsupported leaf fade options", () => {
  for (const s of [
    "tree { leafFade 1 }",
    "tree { leafPixels 3\nleafFade .4 }",
    "grass { leafFade 1 }",
  ])
    assert.throws(() => build(s), /leafFade/i);
  const form = (fade: number) =>
    build(`impostor {
 pixels 12
 resolution 24
 views 2
 tree {
 leafPixels 3
 leafFade ${fade}
 }
 }`);
  const tree = form(1);
  tree.traverse((o) => {
    if (o instanceof LeafLOD) o.update(eye(35));
  });
  assert.deepEqual(bakeImpostorBundle(tree), bakeImpostorBundle(form(0)));
});

it("tracks fractional widths in flattened displays without crossing an index threshold", () => {
  const root = build(`tree {
   type pine
   leafPixels 3
   leafFade 1
 }
 scatter {
   count 12
   surface { cube { size 6 .1 6 } }
   cube { size .1 }
 }`);
  const source = root.children[0];
  assert.ok(source instanceof LeafLOD);
  const display = createModelDisplay(root);
  try {
    const group = display.object;
    assert.ok(group instanceof T.LOD);
    const copy = group.children.find(
      (o) => o instanceof T.Mesh && o.morphTargetInfluences,
    );
    assert.ok(copy instanceof T.Mesh);
    const distance = (500 * at(source.levels, 1).distance) / 0.88;
    for (const ratio of [1.125, 1.0625, 1.125]) {
      group.update(eye(distance / ratio));
      assert.equal(copy.visible, true);
      assert.ok(
        Math.abs(
          Number(copy.morphTargetInfluences?.[0]) - (ratio === 1.125 ? 0 : 0.5),
        ) < 1e-6,
      );
    }
  } finally {
    display.dispose();
  }
});
