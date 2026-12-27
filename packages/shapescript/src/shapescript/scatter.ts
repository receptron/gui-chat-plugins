// Scattering: `scatter { count 300; seed 7; align; size 0.7 1.3; turn 1;
// surface { … }; … }`.
//
// Where the copies of a block's shapes go, on its own: places on a surface's
// triangles, each chosen by its share of the surface's area as the triangles
// lie once their shapes are placed (a shape scaled along one axis is weighed
// by the area it has then, not the one it was built with).
//
// The same script gives the same places on every machine. The numbers come
// from a generator of the scatter's own, started from its `seed`: nothing
// here reads or moves the script's `seed` and `rnd`. Every copy takes five
// numbers from it, in one order, whatever the options (its triangle, two for
// its place on the triangle, its size, its turn), so a copy stays where it
// was when `size`, `turn` or `align` is added, and the first copies of a
// higher `count` are the lower count's.
//
// Nothing here makes a mesh: the surface is read where it is, through each
// mesh's world matrix, and a place is a position, a turn and one scale.

import * as THREE from "three";
import { at } from "./at";
import { noiseSeed } from "./noise";

/** The most copies one `scatter` makes. */
export const MAX_SCATTER_COUNT = 100_000;

/** The most a `scatter` does, counted before any of it: a step a triangle of
 *  its surface, and a step for each object of each copy. */
export const MAX_SCATTER_WORK = 100_000_000;

/** The numbers a copy takes from the generator. */
const DRAWS = 5;

/** A surface to scatter over: its meshes, read where they are. */
export interface ScatterSurface {
  /** The meshes, world matrices resolved. */
  meshes: readonly THREE.Mesh[];
  /** The index of each mesh's first triangle among them all, and the count
   *  of them all last. */
  starts: readonly number[];
  /** The area of every triangle up to and with each, in the block's space. */
  cumulative: Float64Array;
  /** The area of them all. */
  area: number;
}

export interface ScatterOptions {
  spacing?: number;
  slope?: number;
  altitude?: readonly [number, number];
  count: number;
  /** The generator's start: a number of the scatter's own. */
  seed: number;
  /** Whether a copy's up (its +Y) is turned to the surface's normal. */
  align: boolean;
  /** The least and the most a copy is scaled by. */
  size: readonly [number, number];
  /** The most a copy is turned about its own up, either way, in radians. */
  turn: number;
}

/** Where one copy goes. */
export interface ScatterPlace {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
  /** The surface's normal there, a unit vector. */
  normal: THREE.Vector3;
}

/** The triangles of a mesh's geometry. */
export function triangleCount(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position");
  if (!position) return 0;
  return Math.floor((geometry.index?.count ?? position.count) / 3);
}

/** What a scatter does, to compare with `MAX_SCATTER_WORK` before it is
 *  done: `triangles` of its surface read, and `count` copies of `objects`
 *  objects each made. */
export function scatterWork(
  triangles: number,
  count: number,
  objects: number,
): number {
  return triangles + count * Math.max(1, objects);
}

/** mulberry32: 32 bits of state, the same numbers on every machine. Answers
 *  numbers from 0 up to, and never, 1. */
export function scatterRandom(seed: number): () => number {
  let state = noiseSeed(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A triangle of `mesh` in the block's space: its corners into `corners`. */
function cornersOf(
  mesh: THREE.Mesh,
  triangle: number,
  corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3],
): [number, number, number] {
  const { geometry } = mesh;
  const position = geometry.getAttribute("position");
  const { index } = geometry;
  const ids: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const id = index ? index.getX(triangle * 3 + k) : triangle * 3 + k;
    ids[k] = id;
    at(corners, k)
      .fromBufferAttribute(position, id)
      .applyMatrix4(mesh.matrixWorld);
  }
  return ids;
}

/** Read `meshes` (world matrices resolved) as a surface: the area of each
 *  triangle where its mesh is placed. Nothing when a triangle is somewhere
 *  that is not finite, or when the surface has no area at all. */
export function scatterSurface(
  meshes: readonly THREE.Mesh[],
  upwardOnly = false,
): ScatterSurface | undefined {
  const starts: number[] = [];
  let triangles = 0;
  for (const mesh of meshes) {
    starts.push(triangles);
    triangles += triangleCount(mesh.geometry);
  }
  starts.push(triangles);
  const cumulative = new Float64Array(triangles);
  const corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const [a, b, c] = corners;
  const cross = new THREE.Vector3();
  let area = 0;
  meshes.forEach((mesh, m) => {
    const facing = mesh.matrixWorld.determinant() < 0 ? -1 : 1;
    const first = at(starts, m);
    const count = at(starts, m + 1) - first;
    for (let t = 0; t < count; t++) {
      cornersOf(mesh, t, corners);
      cross.subVectors(b, a).cross(c.sub(a));
      if (!upwardOnly || facing * cross.y > 0) area += cross.length() / 2;
      cumulative[first + t] = area;
    }
  });
  if (!Number.isFinite(area) || !(area > 0)) return undefined;
  return { meshes, starts, cumulative, area };
}

/** The first of `values` (ascending) above `target`, by halving; the last
 *  one when none is. */
function firstAbove(values: ArrayLike<number>, target: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (at(values, middle) > target) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Each accepted point occupies one cell. Splitting a cell into eight
 * half-side subcells bounds occupancy at eight for points a gap apart. */
export function scatterReservation(gap: number) {
  const squared = gap * gap;
  const cells = new Map<string, THREE.Vector3[]>();
  // Only the adjacent cells can contain a point within the exclusion radius.
  return function reserve(point: THREE.Vector3) {
    const x = Math.floor(point.x / gap),
      y = Math.floor(point.y / gap),
      z = Math.floor(point.z / gap);
    if (
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      !Number.isSafeInteger(z)
    )
      throw new Error("scatter spacing too small for surface coordinates");
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const nearby = cells.get([x + i, y + j, z + k].join());
          if (
            nearby?.some((p) =>
              squared > 0 && Number.isFinite(squared)
                ? point.distanceToSquared(p) < squared
                : Math.hypot(point.x - p.x, point.y - p.y, point.z - p.z) < gap,
            )
          )
            return false;
        }
    const key = [x, y, z].join();
    const bucket = cells.get(key) ?? [];
    bucket.push(point);
    cells.set(key, bucket);
    return true;
  };
}

/** The places of a scatter's copies over `surface`, in order: the same for
 *  the same surface and options, wherever it is run. */
export function scatterPlaces(
  surface: ScatterSurface,
  options: ScatterOptions,
): ScatterPlace[] {
  const { meshes, starts, cumulative, area } = surface;
  const random = scatterRandom(options.seed);
  const [least, most] = options.size;
  const corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  const [a, b, c] = corners;
  const up = new THREE.Vector3(0, 1, 0);
  const normalMatrix = new THREE.Matrix3();
  const cornerNormal = new THREE.Vector3();
  const flat = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const turned = new THREE.Quaternion();
  const places: ScatterPlace[] = [];
  // The mesh whose normal matrix is held.
  let held = -1;
  let facing = 1;
  const gap = options.spacing ?? 0;
  const minY = Math.cos(options.slope ?? Math.PI);
  const reserve = gap > 0 ? scatterReservation(gap) : undefined;
  const attempts = options.count + Math.min(100000, options.count * 20 + 64);
  for (let i = 0; i < attempts && places.length < options.count; i++) {
    const draws: number[] = [];
    for (let k = 0; k < DRAWS; k++) draws.push(random());
    const [pick = 0, along = 0, across = 0, grown = 0, spun = 0] = draws;

    // A triangle by its share of the area. One with no area is never the
    // first above the target, so it is never chosen.
    const triangle = firstAbove(cumulative, pick * area);
    // The mesh it is in: the last that starts at or before it.
    const m = firstAbove(starts, triangle) - 1;
    const mesh = at(meshes, m);
    const ids = cornersOf(mesh, triangle - at(starts, m), corners);

    // A place in the triangle, every place as likely as another.
    const root = Math.sqrt(along);
    const weights = [1 - root, root * (1 - across), root * across] as const;
    const position = new THREE.Vector3()
      .addScaledVector(a, weights[0])
      .addScaledVector(b, weights[1])
      .addScaledVector(c, weights[2]);

    // The surface's normal there: its vertices' normals, weighed as the
    // place is, and where they give none (no normals, or ones that cancel)
    // the way the triangle faces.
    if (held !== m) {
      held = m;
      normalMatrix.getNormalMatrix(mesh.matrixWorld);
      facing = mesh.matrixWorld.determinant() < 0 ? -1 : 1;
    }
    flat.subVectors(b, a).cross(edge.subVectors(c, a)).multiplyScalar(facing);
    const normal = new THREE.Vector3();
    const normals = mesh.geometry.getAttribute("normal");
    if (normals)
      ids.forEach((id, k) =>
        normal.addScaledVector(
          cornerNormal
            .fromBufferAttribute(normals, id)
            .applyMatrix3(normalMatrix)
            .normalize(),
          at(weights, k),
        ),
      );
    if (!(normal.lengthSq() > 1e-12)) normal.copy(flat);
    normal.normalize();

    if (
      options.altitude &&
      (position.y < options.altitude[0] || position.y > options.altitude[1])
    )
      continue;
    if (normal.y < minY - 1e-9 || (reserve && !reserve(position))) continue;
    const quaternion = new THREE.Quaternion();
    if (options.align) quaternion.setFromUnitVectors(up, normal);
    if (options.turn !== 0)
      quaternion.multiply(
        turned.setFromAxisAngle(up, (2 * spun - 1) * options.turn),
      );
    places.push({
      position,
      quaternion,
      scale: least + (most - least) * grown,
      normal,
    });
  }
  return places;
}
