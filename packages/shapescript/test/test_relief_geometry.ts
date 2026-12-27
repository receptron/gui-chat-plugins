import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { refineRelief } from "../src/shapescript/reliefGeometry";
it("chooses the same displacement lattice on a seek and in the shadow pass", () => {
  const refine = refineRelief(assert.fail);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial(),
  );
  const src = mesh.geometry;
  refine(mesh);
  const g = mesh.geometry;
  assert.notEqual(g, src);
  assert.equal(src.index?.count, 6);
  assert.equal(g.drawRange.count, 3 * 2 * 256 ** 2);
  const renderer = { domElement: { height: 1000 } } as THREE.WebGLRenderer;
  const camera = new THREE.PerspectiveCamera(45, 1);
  const scene = new THREE.Scene();
  function range(z: number) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    mesh.onBeforeRender(
      renderer,
      scene,
      camera,
      g,
      mesh.material,
      null as never,
    );
    const { start, count } = g.drawRange;
    let area = 0;
    for (let i = start; i < start + count; i += 3) {
      const index = g.index;
      assert.ok(index);
      const point = (k: number) =>
        new THREE.Vector3().fromBufferAttribute(
          g.getAttribute("position"),
          index.getX(k),
        );
      const origin = point(i);
      const a =
        point(i + 1)
          .sub(origin)
          .cross(point(i + 2).sub(origin)).z / 2;
      assert.ok(a > 0);
      area += a;
    }
    assert.equal(area, 1);
    return count;
  }
  const close = range(2),
    mid = range(40);
  assert.ok(close > mid && mid > range(10000));
  assert.equal(range(2), close);
  camera.position.z = 40;
  camera.updateMatrixWorld();
  mesh.onBeforeShadow(
    renderer,
    scene,
    camera,
    new THREE.Camera(),
    g,
    mesh.material,
    null as never,
  );
  assert.equal(g.drawRange.count, mid);
});
it("shares subdivisions and stops allocating when the scene reaches its budget", () => {
  const warnings: string[] = [];
  const refine = refineRelief((msg) => warnings.push(msg));
  const src = new THREE.PlaneGeometry();
  const first = new THREE.Mesh(src),
    second = new THREE.Mesh(src);
  refine(first);
  refine(second);
  assert.equal(first.geometry, second.geometry);
  for (let i = 0; i < 7; i++) refine(new THREE.Mesh(new THREE.PlaneGeometry()));
  assert.equal(warnings.length, 1);
});
