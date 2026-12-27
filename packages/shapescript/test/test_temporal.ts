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

it("only reuses live history across continuous frames with the same camera and size", () => {
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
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
      if (obj instanceof THREE.Mesh && obj.material.uniforms.feedback)
        feedback = obj.material.uniforms.feedback.value;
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
  camera.position.y += 1;
  assert.equal(draw(0.03, 0.02), 0);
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
});
