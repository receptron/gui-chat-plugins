import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { tilePixels } from "../src/cli/tilePixels";

function fixture(fail = false) {
  const scene = new THREE.Scene();
  const background = new THREE.Color(0xabcdef);
  scene.background = background;
  const camera = new THREE.PerspectiveCamera();
  const roots = new Map<string, THREE.Object3D>();
  const mat = new THREE.MeshBasicMaterial();
  const meshes = ["front", "behind", "unknown"].map((name) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
    scene.add(mesh);
    roots.set(name, mesh);
    return mesh;
  });
  const previous = new THREE.WebGLRenderTarget();
  let target = previous,
    draws = 0,
    released = 0;
  const renderer = {
    domElement: { width: 3, height: 2 },
    capabilities: { maxTextureSize: 1024 },
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget) => {
      target = next;
    },
    render() {
      if (draws++ === 0) {
        target.addEventListener("dispose", () => released++);
        meshes.forEach(({ material }) =>
          material.addEventListener("dispose", () => released++),
        );
      } else {
        assert.equal(meshes[0]?.visible, false);
        if (fail) throw Error("probe failed");
      }
    },
    readRenderTargetPixels(
      _target: unknown,
      _x: number,
      _y: number,
      _w: number,
      _h: number,
      data: Uint8Array,
    ) {
      data.fill(0);
      // Bottom row on the left, top row in the middle.
      data[2] = draws;
      data[18] = draws;
    },
  } as unknown as THREE.WebGLRenderer;
  return {
    read: () => tilePixels(renderer, scene, camera, roots),
    check() {
      assert.equal(draws, 2);
      assert.equal(target, previous);
      assert.equal(scene.background, background);
      assert.equal(released, 4);
      assert.ok(meshes.every((mesh) => mesh.visible && mesh.material === mat));
    },
  };
}
it("counts top-origin tile coverage and requires uncovered pixels as evidence of occlusion", () => {
  const f = fixture(),
    samples = f.read();
  assert.deepEqual(samples.get("front"), {
    pixels: 2,
    boundsPx: [0, 0, 1, 1],
    visibility: "visible",
  });
  assert.deepEqual(samples.get("behind"), {
    pixels: 0,
    boundsPx: null,
    visibility: "occluded",
    occlusionSample: { frontId: "front", x: 0, y: 1 },
  });
  assert.equal(samples.get("unknown")?.visibility, "inconclusive");
  f.check();
});
it("restores the colour scene and releases probe resources after failure", () => {
  const f = fixture(true);
  assert.throws(f.read, /probe failed/);
  f.check();
});
