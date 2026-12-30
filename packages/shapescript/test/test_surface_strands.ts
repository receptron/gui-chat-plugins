import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { surfaceRoots } from "../src/shapescript/surfaceStrands";

const demo = readFileSync(
  new URL("../demos/materials/Velvet.shape", import.meta.url),
  "utf8",
);
const build = (script: string) => astToThreeJS(parseShapeScript(script));

it("samples scaled area independent of tessellation, with a bounded candidate count", () => {
  const scale = new THREE.Vector3(2, 3, 1);
  for (const g of [
    new THREE.PlaneGeometry(),
    new THREE.PlaneGeometry(1, 1, 15, 9).toNonIndexed(),
  ]) {
    const roots = surfaceRoots(g, scale, 4, false, 96);
    assert.equal(roots.length, 96);
    assert.deepEqual(roots, surfaceRoots(g, scale, 4, false, 96));
    assert.equal(surfaceRoots(g, scale, 4, false, 95).length, 0);
    assert.equal(surfaceRoots(g, scale, 4, true, 96).length, 0);
    for (const m of roots) {
      const p = new THREE.Vector3().setFromMatrixPosition(m);
      assert.ok(Math.abs(p.x) <= 0.5 && Math.abs(p.y) <= 0.5 && p.z === 0);
    }
  }
});

it("aligns curved roots to interpolated normals and keeps their axes through LOD and shadow passes", () => {
  const model = build(demo);
  try {
    const lod = model.getObjectByProperty("isLOD", true) as THREE.LOD;
    const [shell, blades] = lod.children as [
      THREE.InstancedMesh,
      THREE.InstancedMesh,
    ];
    const count = blades.instanceMatrix.count;
    assert.ok(count > 1000);
    const size = new THREE.Vector3(1.38, 0.97, 1.08);
    const frame = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      blades.getMatrixAt(i, frame);
      const p = new THREE.Vector3().setFromMatrixPosition(frame);
      const n = new THREE.Vector3().setFromMatrixColumn(frame, 1);
      assert.ok(p.divide(size).divide(size).normalize().dot(n) > 0.999);
    }
    const camera = new THREE.PerspectiveCamera();
    for (const [d, s, b] of [
      [1, 0, count],
      [5, 12, 0],
      [9, 0, 0],
      [1, 0, count],
    ] as const) {
      camera.position.z = d;
      camera.updateMatrixWorld();
      lod.update(camera);
      assert.equal(shell.count, s);
      assert.equal(blades.count, b);
    }
    for (const [material, lib] of [
      [blades.material as THREE.Material, THREE.ShaderLib.standard],
      [blades.customDepthMaterial, THREE.ShaderLib.depth],
      [blades.customDistanceMaterial, THREE.ShaderLib.distance],
    ] as const) {
      assert.ok(material);
      const pass = {
        ...lib,
        uniforms: THREE.UniformsUtils.clone(lib.uniforms),
      } as Parameters<THREE.Material["onBeforeCompile"]>[0];
      material.onBeforeCompile(pass, undefined as never);
      assert.match(pass.vertexShader, /vGlslNormal=strandFrame\[1\]/);
      assert.match(pass.vertexShader, /blade=grow/);
    }
  } finally {
    disposeObject3D(model);
  }
});

it("keeps shells on overflow and rejects invalid densities and duplicate strand modes", () => {
  const model = build(demo.replace("params 49", "params 1000000"));
  assert.equal(model.getObjectByProperty("isLOD", true)?.children.length, 1);
  disposeObject3D(model);
  assert.throws(
    () => build(demo.replace("params 49", "params 0")),
    /strands surface/,
  );
  assert.throws(
    () =>
      build(
        demo.replace("strands surface", "strands surface\n strands gridXZ"),
      ),
    /strands/,
  );
});
