import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import {
  waveGpu,
  waveGrid,
  waveSpray,
  type WaveOptions,
} from "../src/shapescript/waveGpu";

const options = (): WaveOptions => ({
  resolution: 128,
  damping: 0.985,
  propagation: 2.4,
  foam: 1,
  caustics: 1,
  spray: 1,
  style: "realistic",
  events: [],
});
const hit = { x: 2, z: -1, radius: 0.3, strength: 0.8, time: 1 };

it("keeps both axes within the explicit wave solver stability limit", () => {
  for (const [w, h] of [
    [0.01, 3],
    [0.1, 0.001],
    [6, 6],
    [100, 20],
  ] as const) {
    for (const propagation of [0.01, 2.4, 20]) {
      const { weights, width, height, hz } = waveGrid(w, h, {
        ...options(),
        propagation,
      });
      assert.ok(weights.x + weights.y < 1);
      assert.ok(hz >= 60 && hz <= 120);
      assert.ok(Math.min(width, height) >= 1 && Math.max(width, height) <= 128);
    }
  }
});

it("batches simultaneous impacts without advancing time and bounds replay on a seek", () => {
  const config = options();
  const field = waveGpu(10, 10, config);
  const draws: number[][] = [];
  const saved = new THREE.WebGLRenderTarget();
  let target = saved;
  const renderer = {
    extensions: { has: () => true },
    xr: { enabled: true },
    shadowMap: { autoUpdate: true },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget) => {
      target = next;
    },
    render: (quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>) => {
      const u = quad.material.uniforms;
      assert.notEqual(target.texture, u.stateMap?.value);
      draws.push(
        ["resetField", "advance", "hitCount", "roll"].map((key) =>
          Number(u[key]?.value),
        ),
      );
    },
  } as unknown as THREE.WebGLRenderer;
  config.events.push(...Array(17).fill(hit), { ...hit, time: 294 });
  field.render(renderer, 0.95);
  assert.equal(draws.length, 0);
  field.render(renderer, 1);
  assert.deepEqual(draws, [
    [1, 1, 16, 0],
    [0, 0, 1, 0],
  ]);
  field.render(renderer, 1);
  assert.equal(draws.length, 2);
  draws.length = 0;
  field.render(renderer, 299.5);
  assert.equal(draws.length, 331);
  assert.deepEqual(draws[0], [1, 1, 1, 1]);
  assert.equal(draws[180]?.[3], 1);
  assert.equal(field.uniforms.waveMix.value.y, 0.5);
  // Only checkpoints at 297, 298 and 299 remain. A fraction of a
  // second needs only the steps since its last complete checkpoint.
  draws.length = 0;
  field.render(renderer, 298.25);
  assert.equal(draws.length, 15);
  assert.equal(draws[0]?.[0], 0);
  field.render(renderer, 299);
  assert.equal(draws.length, 15);
  field.render(renderer, 1);
  assert.equal(draws.length, 17);
  assert.equal(draws[15]?.[0], 1);
  // A new tap at the paused time also invalidates later checkpoints.
  draws.length = 0;
  config.events.splice(0, 0, hit);
  field.render(renderer, 1);
  assert.deepEqual(draws, [
    [1, 1, 16, 0],
    [0, 0, 2, 0],
  ]);
  field.render(renderer, 299);
  assert.equal(draws.length, 303);
  config.events = config.events.map((e) => ({ ...e, time: 300 }));
  field.render(renderer, 299);
  assert.equal(field.uniforms.waveMix.value.x, 0);
  field.render(renderer, 0.9);
  assert.equal(field.uniforms.waveMix.value.x, 0);
  assert.equal(target, saved);
  assert.ok(renderer.xr.enabled && renderer.shadowMap.autoUpdate);
  field.dispose();
  saved.dispose();
});

it("emits repeatable spray only while a droplet is airborne", () => {
  const config = options();
  const spray = waveSpray(config, 37);
  const geometry = spray.object.geometry;
  assert.equal(geometry.drawRange.count, 0);
  config.events.push(hit);
  spray.update(0.999);
  assert.equal(geometry.drawRange.count, 0);
  spray.update(1.1);
  const count = geometry.drawRange.count;
  assert.ok(count > 0);
  const snapshot = () =>
    Array.from(geometry.getAttribute("position").array).slice(0, count * 3);
  const positions = snapshot();
  spray.update(1.3);
  spray.update(2);
  assert.equal(geometry.drawRange.count, 0);
  spray.update(1.1);
  assert.deepEqual(snapshot(), positions);
});
