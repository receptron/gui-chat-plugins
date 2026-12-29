import { parseArgs } from "../src/cli/args";
import { checkScript } from "../src/cli/check";
import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  createVertexCache,
  MAX_VERTEX_CACHE_BYTES,
} from "../src/cli/vertexCache";
import { createModelDisplay } from "../src/display/instancing";

const frame = (time: number, z: number) => ({
  time,
  positions: [0, 0, 0, 1, 0, 0, 1, 1, z, 0, 1, z],
});
const sample = {
  version: 1,
  name: "cloth",
  color: [0.3, 0.7, 0.2],
  indices: [0, 1, 2, 0, 2, 3],
  frames: [frame(0, 0), frame(0.25, 2), frame(1, -1)],
};
const load = (values: Record<string, unknown> = {}) =>
  createVertexCache(JSON.stringify({ ...sample, ...values }));

it("seeks a fixed mesh independently of playback order and updates lighting and bounds", () => {
  const cache = load();
  const { duration, mesh, bounds, seek } = cache;
  assert.equal(duration, 1);
  assert.equal(mesh.name, "cloth");
  assert.ok(mesh.castShadow && mesh.receiveShadow);
  assert.equal(mesh.material.side, THREE.DoubleSide);
  assert.deepEqual(mesh.material.color.toArray(), sample.color);
  assert.deepEqual(bounds.min.toArray(), [0, 0, -1]);
  assert.deepEqual(bounds.max.toArray(), [1, 1, 2]);
  const g = mesh.geometry;
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal");
  const normal = new THREE.Vector3();
  for (const [time, z] of [
    [0, 0],
    [0.25, 2],
    [2, -1],
    [0.125, 1],
    [0.5, 1],
    [-10, 0],
    [1, -1],
    [0.125, 1],
  ] as const) {
    seek(time);
    assert.deepEqual(Array.from(p.array), frame(time, z).positions);
    assert.equal(g.getAttribute("position"), p);
    assert.deepEqual(g.boundingBox?.max.toArray(), [1, 1, Math.max(0, z)]);
    assert.equal(g.boundingSphere?.center.z, z / 2);
    for (let i = 0; i < n.count; i++)
      assert.ok(
        normal
          .fromBufferAttribute(n, i)
          .distanceTo(new THREE.Vector3(0, -z, 1).normalize()) < 1e-6,
      );
  }
  assert.equal(bounds.max.z, 2);
  assert.throws(() => seek(NaN), /finite/);
  let disposed = 0;
  mesh.material.addEventListener("dispose", () => disposed++);
  mesh.geometry.addEventListener("dispose", () => disposed++);
  cache.dispose();
  assert.equal(disposed, 2);
});

it("never instances independently sampled surfaces with matching initial poses", () => {
  const a = load(),
    b = load();
  const group = new THREE.Group();
  group.add(a.mesh, b.mesh);
  const display = createModelDisplay(group, { minInstances: 2 });
  assert.equal(display.stats.instances, 0);
  a.seek(0.25);
  assert.equal(b.mesh.geometry.getAttribute("position").getZ(2), 0);
  display.dispose();
  a.dispose();
  b.dispose();
});

it("rejects changes to topology, time order, unsafe coordinates and excessive payloads", () => {
  for (const invalid of [
    { name: " " },
    { version: 2 },
    { color: [1, 2, 3] },
    { indices: [0, 1, 4] },
    { indices: [0, 1, 1] },
    { indices: [0, 1, 2.1] },
    { indices: [] },
    { indices: [0, 1] },
    { unknown: 1 },
    { frames: [frame(0, 0)] },
    { frames: [frame(1, 0), frame(2, 0)] },
    { frames: [frame(0, 0), frame(0, 1)] },
    { frames: [frame(0, 0), frame(301, 2)] },
    { frames: [frame(0, 0), frame(0.25, 1e7)] },
    { frames: [frame(0, 0), frame(1, NaN)] },
    { frames: [frame(0, 0), { ...frame(1, 1), indices: [2, 1, 0] }] },
    { frames: [frame(0, 0), { time: 0.5, positions: [0, 0, 0] }] },
    { frames: Array(18002).fill(null) },
  ])
    assert.throws(() => load(invalid), /Invalid vertex cache/);
  assert.throws(
    () => createVertexCache(" ".repeat(MAX_VERTEX_CACHE_BYTES + 1)),
    /20 MiB/,
  );
});

it("reports local vertex replay in check without requiring a graphics context", () => {
  const script = "cube {}";
  const read = (text?: string) =>
    checkScript(script, undefined, undefined, undefined, true, text);
  const initial = read(),
    combined = read(JSON.stringify(sample));
  assert.ok(initial.ok && combined.ok);
  assert.equal(combined.duration, 1);
  assert.equal(combined.counts.triangles, initial.counts.triangles + 2);
  assert.equal(combined.counts.meshes, initial.counts.meshes + 1);
  assert.equal(combined.vertexCache?.positionBytes, 144);
  assert.equal(read("{}").ok, false);
  assert.equal(read("{").ok, false);
});
it("offline HTML requires full playback and supported options", () => {
  const args = [
    "render",
    "x.shape",
    "--vertex-cache",
    "take.json",
    "-o",
    "test.html",
  ];
  const parsed = parseArgs(args);
  assert.ok(parsed !== "help" && parsed.replayHtml);
  for (const extra of [
    ["--time", "1"],
    ["--times", "0,1"],
    ["--backend", "webgpu"],
    ["--pass", "depth"],
    ["--evidence"],
    ["--supersample", "2"],
  ])
    assert.throws(() => parseArgs([...args, ...extra]));
  assert.throws(() =>
    parseArgs([
      "check",
      "x.shape",
      "--vertex-cache",
      "take.json",
      "--bundle-geometry",
      "combined.shape",
    ]),
  );
});

it("interpolates linear RGB alongside positions in a version 2 take", () => {
  const frames = sample.frames.map((frame, i) => ({
    ...frame,
    colors: frame.positions.map((_, j) => (j % 3 === i ? 1 : 0)),
  }));
  const cache = load({ version: 2, frames });
  const attr = cache.mesh.geometry.getAttribute("color");
  assert.ok(cache.mesh.material.vertexColors);
  for (const [time, expected] of [
    [-0.3, [1, 0, 0]],
    [0.125, [0.5, 0.5, 0]],
    [2, [0, 0, 1]],
    [0.625, [0, 0.5, 0.5]],
    [0.125, [0.5, 0.5, 0]],
  ] as const) {
    cache.seek(time);
    assert.deepEqual(Array.from(attr.array.slice(0, 3)), expected);
  }
  cache.dispose();
  for (const colors of [
    undefined,
    [1, 0, 0],
    Array(12).fill(-1),
    Array(12).fill(1.1),
    Array(12).fill(null),
  ])
    assert.throws(
      () => load({ version: 2, frames: [frames[0], { ...frames[1], colors }] }),
      /Invalid vertex cache/,
    );
  assert.throws(() => load({ frames }), /Invalid vertex cache/);
  assert.throws(() => load({ version: 3, frames }), /Invalid vertex cache/);
});
