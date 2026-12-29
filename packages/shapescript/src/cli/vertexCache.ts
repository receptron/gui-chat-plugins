// A sampled mesh in world coordinates. Vertex identity and winding must
// remain stable throughout the take. No simulation or GPU context needed.
import * as THREE from "three";
import { at } from "../shapescript/at";

export const MAX_VERTEX_CACHE_BYTES = 20 * 1024 * 1024;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error("Invalid vertex cache: " + message);
}

function fields(
  value: unknown,
  names: string,
): asserts value is Record<string, unknown> {
  check(
    value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).sort().join(" ") === names &&
      names.split(" ").every((key) => Object.hasOwn(value, key)),
    "expected exactly " + names,
  );
}

function readFrames(input: unknown, colored: boolean) {
  check(
    Array.isArray(input) && input.length >= 2 && input.length <= 18001,
    "expected 2 to 18001 frames",
  );
  let length = 0,
    previous = 0;
  return input.map((frame: unknown, i) => {
    fields(frame, colored ? "colors positions time" : "positions time");
    const { time, positions } = frame;
    check(
      typeof time === "number" &&
        Number.isFinite(time) &&
        (i === 0 ? time === 0 : time > previous) &&
        time <= 300,
      "start at zero and increase frame times up to 300 s",
    );
    previous = time;
    check(Array.isArray(positions), "expected XYZ positions");
    if (i === 0) {
      length = positions.length;
      check(
        length >= 9 &&
          length % 3 === 0 &&
          length <= 300000 &&
          length * input.length <= 3000000,
        "expected 3 to 100000 vertices and at most 1000000 vertex samples",
      );
    }
    check(positions.length === length, "vertex count changed at frame " + i);
    check(
      positions.every((v) => typeof v === "number" && Math.abs(v) <= 1000000),
      "invalid vertex coordinates at frame " + i,
    );
    let colors: Float32Array | undefined;
    if (colored) {
      const rgb = frame.colors;
      check(
        Array.isArray(rgb) &&
          rgb.length === length &&
          rgb.every((v) => typeof v === "number" && v >= 0 && v <= 1),
        "expected one linear RGB triple in 0..1 per vertex at frame " + i,
      );
      colors = new Float32Array(rgb);
    }
    return { time, positions: new Float32Array(positions), colors };
  });
}

export function createVertexCache(text: string) {
  check(
    typeof text === "string" &&
      text.length <= MAX_VERTEX_CACHE_BYTES &&
      new TextEncoder().encode(text).length <= MAX_VERTEX_CACHE_BYTES,
    "file exceeds 20 MiB",
  );
  const input: unknown = JSON.parse(text);
  fields(input, "color frames indices name version");
  const { version, name, color, indices } = input;
  check(version === 1 || version === 2, "expected version 1 or 2");
  check(
    typeof name === "string" && name.trim().length && name.length <= 128,
    "expected a nonblank name of at most 128 characters",
  );
  check(
    Array.isArray(color) &&
      color.length === 3 &&
      color.every((c) => typeof c === "number" && c >= 0 && c <= 1),
    "expected linear RGB in 0..1",
  );
  check(
    Array.isArray(indices) &&
      indices.length >= 3 &&
      indices.length % 3 === 0 &&
      indices.length <= 600000,
    "expected 1 to 200000 indexed triangles",
  );
  const frames = readFrames(input.frames, version === 2);
  const first = at(frames, 0);
  const count = first.positions.length / 3;
  check(
    indices.every(
      (index) => Number.isInteger(index) && index >= 0 && index < count,
    ),
    "triangle index outside the vertex table",
  );
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    check(a !== b && b !== c && c !== a, "triangle repeats a vertex");
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  const position = new THREE.BufferAttribute(
    first.positions.slice(),
    3,
  ).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(
    new Float32Array(first.positions.length),
    3,
  ).setUsage(THREE.DynamicDrawUsage);
  const rgb = first.colors
    ? new THREE.BufferAttribute(first.colors.slice(), 3).setUsage(
        THREE.DynamicDrawUsage,
      )
    : undefined;
  if (rgb) geometry.setAttribute("color", rgb);
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  // This opaque mesh changes independently even if two takes have an
  // identical first pose. NoBlending excludes it from static draw batches.
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color().fromArray(color),
    vertexColors: !!rgb,
    side: THREE.DoubleSide,
    blending: THREE.NoBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  const duration = at(frames, frames.length - 1).time;
  let lastTime: number | undefined;
  function seek(time: number) {
    check(Number.isFinite(time), "expected a finite seek time");
    const t = Math.max(0, Math.min(duration, time));
    if (t === lastTime) return;
    let lo = 0,
      hi = frames.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (at(frames, mid).time <= t) lo = mid;
      else hi = mid;
    }
    const a = at(frames, lo),
      b = at(frames, hi);
    const u = (t - a.time) / (b.time - a.time);
    function interpolate(
      attribute: THREE.BufferAttribute,
      from: Float32Array,
      to: Float32Array,
    ) {
      if (u === 0 || u === 1) attribute.array.set(u === 0 ? from : to);
      else
        for (let i = 0; i < from.length; i++)
          attribute.array[i] = at(from, i) * (1 - u) + at(to, i) * u;
      attribute.needsUpdate = true;
    }
    interpolate(position, a.positions, b.positions);
    if (rgb && a.colors && b.colors) interpolate(rgb, a.colors, b.colors);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    lastTime = t;
  }
  // Every interpolated position lies in the union of the keyframe boxes.
  const bounds = new THREE.Box3(),
    frameBox = new THREE.Box3();
  for (const frame of frames)
    bounds.union(frameBox.setFromArray(frame.positions));
  seek(0);
  return {
    mesh,
    duration,
    frameCount: frames.length,
    seek,
    bounds,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
