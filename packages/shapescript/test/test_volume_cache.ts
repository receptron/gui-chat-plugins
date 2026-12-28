import assert from "node:assert/strict";
import { it } from "node:test";
import { createVolumeCache, planCloudCache } from "../src/display/volumeCache";
import { volumeSpec } from "../src/shapescript/volume";

const cloud = volumeSpec("clouds", [], () => []);
const MiB = 1024 ** 2;
it("shares density and lighting across placements and budgets for different lighting separately", () => {
  const a = { ...cloud, quality: "low" as const };
  const b = { ...cloud, position: [2, 3, 4] as [number, number, number] };
  const c = { ...cloud, density: 0.8 };
  const fog = volumeSpec("volume", [], () => []);
  const plan = planCloudCache([a, b, c, fog], 32 * MiB);
  assert.equal(plan.keys.size, 3);
  assert.equal(plan.selected.size, 3);
  assert.equal(plan.selected.get(a), plan.selected.get(b));
  assert.notEqual(plan.selected.get(a), plan.selected.get(c));
  assert.equal(plan.selected.get(a)?.field.quality, "medium");
  assert.equal(plan.used, 96 * 67 * 96 + 2 * 4 * 48 * 36 * 48);
});
it("reserves minimum detail before upgrading and retains all cloud placements at saturation", () => {
  const clouds = Array.from({ length: 500 }, (_, seed) => ({
    ...cloud,
    seed,
    quality: "cinematic" as const,
  }));
  const small = planCloudCache(clouds.slice(0, 100), 32 * MiB);
  assert.ok(small.used <= 32 * MiB);
  assert.equal(small.reused, 0);
  assert.ok(small.reduced > 0);
  assert.ok(clouds[0]);
  assert.equal(small.selected.get(clouds[0])?.field.quality, "high");
  const sea = { ...cloud, type: "sea" as const };
  const all = [...clouds, sea];
  const full = planCloudCache(all, 32 * MiB);
  assert.ok(full.used <= 32 * MiB);
  assert.ok(full.reused > 0);
  assert.equal(full.selected.size, all.length);
  assert.equal(full.selected.get(sea)?.source.type, "sea");
  assert.deepEqual(full.keys, planCloudCache(all, 32 * MiB).keys);
});

it("reuses baked GPU grids across frames, evicts cold entries and invalidates on restore", () => {
  const renderer = {
    capabilities: { maxTextureSize: 8192 },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: () => undefined,
    render: () => undefined,
  } as unknown as import("three").WebGLRenderer;
  let slices = 0;
  const cache = createVolumeCache(renderer, () => slices++);
  function visit(seed: number) {
    const v = { ...cloud, seed, quality: "cinematic" as const };
    cache.begin([v]);
    return cache.get(v);
  }
  // Four cinematic pairs fit in the 32 MiB tier. Revisit the oldest
  // before adding a fifth, so it survives and the second one expires.
  const a = visit(1),
    b = visit(2);
  visit(3);
  visit(4);
  assert.equal(visit(1).lightMap, a.lightMap);
  assert.equal(slices, 4 * 96);
  visit(5);
  assert.equal(visit(1).field, a.field);
  assert.notEqual(visit(2).field, b.field);
  cache.dispose();
  assert.notEqual(visit(1).field, a.field);
  cache.dispose();
});

it("keys custom lighting by the actual function inputs and updates in place on seek", () => {
  const signature =
    "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed)";
  const a = {
    ...cloud,
    quality: "low" as const,
    wind: [0, 0, 0] as typeof cloud.wind,
    glsl: signature + " { return uvw.x + params.x; }",
  };
  const b = { ...a, params: [1, 0, 0, 0] as typeof cloud.params };
  const c = { ...a, glsl: signature + " { return time; }" };
  const d = { ...a, wind: cloud.wind };
  const plan = planCloudCache([a, b, c, d], 32 * MiB);
  assert.equal(plan.keys.size, 8);
  assert.equal(planCloudCache([a], 0).selected.size, 0);
  let slices = 0;
  const cache = createVolumeCache(
    {
      capabilities: { maxTextureSize: 8192 },
    } as unknown as import("three").WebGLRenderer,
    () => slices++,
  );
  function frame(t: number) {
    cache.begin([a, c, d], t);
    cache.get(a);
    cache.get(d);
    return cache.get(c);
  }
  const first = frame(0);
  assert.equal(slices, 192);
  frame(0);
  assert.equal(slices, 192);
  assert.equal(frame(1).lightMap, first.lightMap);
  assert.equal(slices, 320);
  assert.equal(frame(0).field, first.field);
  assert.equal(slices, 448);
  cache.dispose();
});
