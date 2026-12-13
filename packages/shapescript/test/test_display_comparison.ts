// The scene and the viewpoint lighting is compared with: that the scene is
// what its comment says, and that a viewpoint from a host is read safely.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { shapeReportOf } from "../src/shapescript/report";
import {
  HOME_VIEWPOINT,
  STUDIO_COMPARISON,
  readViewpoint,
} from "../src/display/comparison";
import { VIEWER_FOV } from "../src/display/lighting";

const built = () => astToThreeJS(parseShapeScript(STUDIO_COMPARISON.script));

/** Each mesh's material and where it stands, in the order drawn. */
function samples(root: THREE.Object3D) {
  const found: {
    metalness: number;
    roughness: number;
    x: number;
    z: number;
  }[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const centre = new THREE.Box3()
      .setFromObject(mesh)
      .getCenter(new THREE.Vector3());
    found.push({
      metalness: material.metalness,
      roughness: material.roughness,
      x: Number(centre.x.toFixed(3)),
      z: Number(centre.z.toFixed(3)),
    });
  });
  return found;
}

describe("the lighting comparison scene", () => {
  it("builds with nothing skipped and nothing to warn of", () => {
    const group = built();
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    const report = shapeReportOf(group);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.meshes, 13);
  });

  it("stands on the ground, around the point the camera looks at", () => {
    const box = new THREE.Box3().setFromObject(built());
    assert.ok(Math.abs(box.min.y) < 1e-6, `lowest point ${box.min.y}`);
    assert.ok(box.max.y <= 1.2 + 1e-6);
    assert.ok(Math.abs(box.min.x + box.max.x) < 1e-6, "centred across");
    assert.ok(box.max.x - box.min.x < 8);
  });

  it("has a row of metal and a row of paint, each from mirror to matte", () => {
    const all = samples(built());
    const row = (metalness: number, z: number) =>
      all
        .filter((one) => one.metalness === metalness && one.z === z)
        .sort((a, b) => a.x - b.x);
    for (const [metalness, z] of [
      [1, -1.4],
      [0, 0.4],
    ] as const) {
      const spheres = row(metalness, z);
      assert.deepEqual(
        spheres.map((one) => one.roughness),
        [0, 0.25, 0.5, 0.75, 1],
      );
      assert.deepEqual(
        spheres.map((one) => one.x),
        [-3.2, -1.6, 0, 1.6, 3.2],
      );
    }
  });

  it("fits the view from its camera, with room to spare", () => {
    const { position, target } = STUDIO_COMPARISON.camera;
    // A frame as narrow as it is tall: the tighter of the two angles.
    const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    camera.updateMatrixWorld();
    const box = new THREE.Box3().setFromObject(built());
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const seen = new THREE.Vector3(x, y, z).project(camera);
          assert.ok(
            Math.abs(seen.x) < 0.95 && Math.abs(seen.y) < 0.95,
            `corner ${x} ${y} ${z} at ${seen.x.toFixed(2)} ${seen.y.toFixed(2)}`,
          );
        }
  });
});

describe("the fixed viewpoint", () => {
  it("is the comparison scene's, and no longer where the View opens", () => {
    assert.equal(STUDIO_COMPARISON.camera, HOME_VIEWPOINT);
    assert.deepEqual(HOME_VIEWPOINT, {
      position: { x: 5, y: 5, z: 10 },
      target: { x: 0, y: 0, z: 0 },
    });
    // The View opens fitted to its model, as the MCP view does
    // (test_display_camera.ts); a host names this viewpoint to see the scene
    // from it. The angle of view is from the same place as the MCP view's.
    const view = readFileSync(
      join(import.meta.dirname, "../src/vue/View.vue"),
      "utf8",
    );
    assert.doesNotMatch(view, /HOME_VIEWPOINT/);
    assert.match(view, /PerspectiveCamera\(VIEWER_FOV,/);
    assert.doesNotMatch(view, /position\.set\(5, 5, 10\)/);
  });

  it("is read from what a host sent only when every axis is a number", () => {
    assert.deepEqual(readViewpoint(HOME_VIEWPOINT), HOME_VIEWPOINT);
    assert.deepEqual(
      readViewpoint({ ...HOME_VIEWPOINT, more: 1 }),
      HOME_VIEWPOINT,
    );
    for (const bad of [
      null,
      undefined,
      "5 5 10",
      {},
      { position: { x: 5, y: 5, z: 10 } },
      { position: { x: 5, y: 5 }, target: { x: 0, y: 0, z: 0 } },
      { position: { x: "5", y: 5, z: 10 }, target: { x: 0, y: 0, z: 0 } },
      { position: { x: NaN, y: 5, z: 10 }, target: { x: 0, y: 0, z: 0 } },
      { position: { x: 1, y: 5, z: Infinity }, target: { x: 0, y: 0, z: 0 } },
      // On its own target: it looks nowhere.
      { position: { x: 1, y: 2, z: 3 }, target: { x: 1, y: 2, z: 3 } },
    ])
      assert.equal(readViewpoint(bad), null, JSON.stringify(bad));
  });
});
