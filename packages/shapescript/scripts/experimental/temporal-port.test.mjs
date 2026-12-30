import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OrthographicCamera,
  PerspectiveCamera,
  DepthTexture,
  RenderTarget,
} from "three";
import { texture } from "three/tsl";
import { temporalPass } from "./temporal-port.mjs";

function setup(camera, samples = 0) {
  const target = (w, h) => new RenderTarget(w, h);
  const input = target(160, 90);
  const source = texture(input.texture);
  input.depthTexture = new DepthTexture(160, 90);
  input.samples = samples;
  const stage = { material: {} };
  const pass = temporalPass(input, source, 0.6, target, () => stage, input, {
    initRenderTarget() {},
  });
  const offset = camera.isPerspectiveCamera ? 8 : 12;
  function draw(time, previous, failed = false) {
    const p = camera.projectionMatrix.clone();
    const inverse = camera.projectionMatrixInverse.clone();
    pass.begin(camera, time, previous);
    const active = previous !== undefined && time > previous;
    assert.equal(stage.enabled, active);
    assert.equal(source.value, active ? stage.dest.texture : input.texture);
    const shift = [offset, offset + 1].map(
      (i) => camera.projectionMatrix.elements[i] - p.elements[i],
    );
    if (!failed) pass.commit(time);
    pass.restore(camera);
    assert.ok(camera.projectionMatrix.equals(p));
    assert.ok(camera.projectionMatrixInverse.equals(inverse));
    return shift;
  }
  return { draw, source };
}

test("continuous playback alternates buffers and cycles four quarter-pixel offsets", () => {
  for (const camera of [new PerspectiveCamera(), new OrthographicCamera()]) {
    const { draw, source } = setup(camera);
    const x = 0.5 / 160,
      y = 0.5 / 90;
    assert.deepEqual(draw(0.1, 0), [0, 0]);
    const first = source.value;
    assert.deepEqual(draw(0.2, 0.1), [-x, -y]);
    assert.notEqual(source.value, first);
    assert.deepEqual(draw(0.3, 0.2), [x, -y]);
    assert.equal(source.value, first);
    assert.deepEqual(draw(0.4, 0.3), [x, y]);
    assert.deepEqual(draw(0.5, 0.4), [-x, y]);
    assert.deepEqual(draw(0.6, 0.5), [-x, -y]);
  }
});

test("seeks, camera cuts, dropped frames and failed draws invalidate history", () => {
  const camera = new PerspectiveCamera();
  const { draw } = setup(camera);
  const still = [0, 0];
  draw(0.1, 0);
  assert.deepEqual(draw(0.2), still);
  assert.deepEqual(draw(0.3, 0.2), still);
  assert.deepEqual(draw(0.5, 0.3), still);
  assert.deepEqual(draw(0.6, 0.55), still);
  camera.position.x++;
  assert.deepEqual(draw(0.7, 0.6), still);
  camera.zoom++;
  camera.updateProjectionMatrix();
  assert.deepEqual(draw(0.8, 0.7), still);
  assert.notDeepEqual(draw(0.9, 0.8, true), still);
  assert.deepEqual(draw(1, 0.9), still);
  assert.deepEqual(draw(1, 1), still);
  assert.deepEqual(draw(0.1, 1), still);
});

test("small pans, rotations and zooms keep history until a camera cut", () => {
  for (const camera of [new PerspectiveCamera(), new OrthographicCamera()]) {
    const { draw } = setup(camera);
    draw(0.1, 0);
    camera.position.x = 0.05;
    assert.notDeepEqual(draw(0.2, 0.1), [0, 0]);
    camera.rotation.y = 0.01;
    assert.notDeepEqual(draw(0.3, 0.2), [0, 0]);
    camera.zoom = 1.01;
    camera.updateProjectionMatrix();
    assert.notDeepEqual(draw(0.4, 0.3), [0, 0]);
    camera.rotation.y = 0.6;
    assert.deepEqual(draw(0.5, 0.4), [0, 0]);
  }
});

test("moving MSAA keeps the coverage pattern fixed until the camera stops", () => {
  const camera = new PerspectiveCamera();
  const { draw } = setup(camera, 4);
  draw(0.1, 0);
  camera.position.y = 0.01;
  assert.deepEqual(draw(0.2, 0.1), [0, 0]);
  assert.notDeepEqual(draw(0.3, 0.2), [0, 0]);
});
