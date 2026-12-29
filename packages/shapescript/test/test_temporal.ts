import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { createPostprocess } from "../src/display/postprocess";

const settings = (n: number) => {
  const result = sceneInfoOf(
    astToThreeJS(parseShapeScript(`postprocess { temporal ${n} }\ncube`)),
  ).postprocess;
  assert.ok(result);
  return result;
};

it("bounds the temporal history weight", () => {
  assert.equal(settings(0.9).temporal, 0.9);
  for (const n of [-0.1, 0.91]) assert.throws(() => settings(n), /temporal/);
});

it("reprojects continuous camera motion and invalidates history after cuts, resizes and seeks", () => {
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const reprojection = new THREE.Matrix4();
  let width = 64,
    feedback: number | undefined,
    shift: number | undefined;
  const renderer = {
    extensions: { has: () => true },
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(width, 48),
    getRenderTarget: () => null,
    setRenderTarget() {},
    render(obj: THREE.Object3D) {
      if (obj === scene) shift = camera.projectionMatrix.elements[8];
      if (obj instanceof THREE.Mesh && obj.material.uniforms.feedback) {
        const u = obj.material.uniforms;
        feedback = u.feedback.value;
        reprojection.copy(u.reprojection.value);
        assert.ok(u.currentDepth.value instanceof THREE.DepthTexture);
        if (feedback)
          assert.notEqual(u.currentDepth.value, u.previousDepth.value);
      }
    },
  } as unknown as THREE.WebGLRenderer;
  const fx = createPostprocess(renderer, settings(0.6));
  function draw(time: number, previous?: number) {
    const matrix = camera.projectionMatrix.clone(),
      inverse = camera.projectionMatrixInverse.clone();
    feedback = undefined;
    fx.render(scene, camera, time, undefined, previous);
    assert.deepEqual(camera.projectionMatrix, matrix);
    assert.deepEqual(camera.projectionMatrixInverse, inverse);
    return feedback;
  }
  assert.equal(draw(0.01, 0), 0);
  assert.equal(draw(0.02, 0.01), 0.6);
  assert.ok(shift);
  const point = new THREE.Vector3(0.4, 0, -4);
  const prior = point.clone().project(camera);
  camera.position.x += 0.05;
  camera.rotation.y += 0.02;
  camera.zoom = 1.02;
  camera.updateProjectionMatrix();
  assert.equal(draw(0.024, 0.02), 0.6);
  const mapped = point.clone().project(camera).applyMatrix4(reprojection);
  assert.ok(mapped.distanceTo(prior) < 1e-10);
  camera.rotation.y += 0.5;
  assert.equal(draw(0.027, 0.024), 0);
  camera.position.y += 1;
  assert.equal(draw(0.03, 0.027), 0);
  assert.equal(draw(0.04, 0.03), 0.6);
  width += 1;
  assert.equal(draw(0.05, 0.04), 0);
  assert.equal(draw(0.06, 0.055), 0);
  assert.equal(draw(0.36, 0.06), 0);
  assert.equal(draw(0.37), undefined);
  assert.equal(draw(0.38, 0.37), 0);
  assert.equal(draw(0.39, 0.38), 0.6);
  assert.equal(draw(0.39, 0.39), undefined);
  assert.equal(draw(0.02, 0.39), undefined);
  fx.dispose();
  const msaa = createPostprocess(renderer, { ...settings(0.6), samples: 4 });
  msaa.render(scene, camera, 0.1, undefined, 0.09);
  msaa.render(scene, camera, 0.11, undefined, 0.1);
  assert.ok(shift);
  camera.position.x += 0.03;
  msaa.render(scene, camera, 0.12, undefined, 0.11);
  assert.equal(shift, 0);
  assert.equal(feedback, 0.6);
  msaa.render(scene, camera, 0.13, undefined, 0.12);
  assert.ok(shift);
  msaa.dispose();
});
