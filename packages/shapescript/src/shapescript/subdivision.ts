// Catmull–Clark subdivision of a polygon mesh, and the control mesh a `loft`
// is before it is cut into triangles: its sections' points, a quad between
// each two of them on neighbouring sections, and one polygon at each end.
//
// What the rules do with what is not a smooth, closed surface:
//
// - A crease is an edge with a sharpness. Infinity is sharp for good; a
//   number is sharp for that many levels and smooth after (a fraction is a
//   blend of the two rules at its last level), each level taking 1 off.
// - A boundary (an edge of one face) is a crease that is sharp for good, so
//   an open surface keeps its outline: the curve through the boundary's
//   points, and nothing of the faces beside it.
// - A vertex where exactly two sharp edges meet is on a crease and follows
//   the crease's curve; where three or more meet it is a corner and stays
//   where it is.
// - What is not a manifold is refused before anything is built: an edge of
//   three faces or more, two faces that run the same way along the edge they
//   share, a vertex whose faces are not one fan, a face that names a vertex
//   twice, and a vertex of no face.
//
// Nothing here reads a script or touches three.js's scene: numbers in,
// numbers out, and one function that hands back a BufferGeometry.

import * as THREE from "three";
import { at } from "./at";

export type SubdivisionPoint = [number, number, number];

/** The most levels a surface is divided: each is four times the faces. */
export const MAX_SUBDIVISION_LEVELS = 5;
export const DEFAULT_SUBDIVISION_LEVELS = 2;
/** The most triangles one surface is drawn in. */
export const MAX_SUBDIVISION_TRIANGLES = 1_000_000;
/** The most point pairs `alignSections` compares for one loft. */
export const MAX_ALIGNMENT_WORK = 10_000_000;
/** The point pairs `alignSections` compares: every start of every section
 *  after the first, against the section before. */
export const alignmentWork = (sections: number, points: number): number =>
  Math.max(0, sections - 1) * points * points;

/** A crease: the edge between two vertices, and how sharp it is. */
export interface SubdivisionCrease {
  a: number;
  b: number;
  /** Above 0; Infinity for an edge that is sharp at every level. */
  sharpness: number;
}

/** A polygon mesh to subdivide. */
export interface ControlMesh {
  /** Numbers a vertex: its place first (x, y, z), then anything else that is
   *  to be subdivided with it. */
  stride: number;
  values: ArrayLike<number>;
  /** Each face's vertices in order, three or more, all facing one way. */
  faces: readonly (readonly number[])[];
  creases?: readonly SubdivisionCrease[];
}

export class SubdivisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubdivisionError";
  }
}

/** What `mesh` is, counted from its faces alone. */
export interface SubdivisionTopology {
  vertices: number;
  edges: number;
  faces: number;
  /** The corners of every face together. */
  corners: number;
  /** Edges of one face. */
  boundaryEdges: number;
}

interface Edges {
  count: number;
  /** The edge between two vertices, by `keyOf`. */
  ids: Map<number, number>;
  a: Int32Array;
  b: Int32Array;
  /** The two faces of each edge; -1 where a boundary has none. */
  faces: Int32Array;
  /** The edge after each corner, in face order: corner `i` of a face is the
   *  edge from its vertex `i` to the next. */
  ofCorner: Int32Array;
  /** Where each face's corners start in `ofCorner`. */
  start: Int32Array;
}

const keyOf = (a: number, b: number, vertices: number): number =>
  a < b ? a * vertices + b : b * vertices + a;

/** The edges of `faces`, refusing what two faces cannot share. */
function edgesOf(
  faces: readonly (readonly number[])[],
  vertices: number,
): Edges {
  const start = new Int32Array(faces.length + 1);
  faces.forEach((face, f) => {
    start[f + 1] = at(start, f) + face.length;
  });
  const corners = at(start, faces.length);
  const ids = new Map<number, number>();
  const a: number[] = [];
  const b: number[] = [];
  const pair: number[] = [];
  /** Whether the edge's first face runs it from its lower vertex up. */
  const forward: boolean[] = [];
  const ofCorner = new Int32Array(corners);
  faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const from = at(face, i);
      const to = at(face, (i + 1) % face.length);
      const key = keyOf(from, to, vertices);
      let edge = ids.get(key);
      if (edge === undefined) {
        edge = a.length;
        ids.set(key, edge);
        a.push(Math.min(from, to));
        b.push(Math.max(from, to));
        pair.push(f, -1);
        forward.push(from < to);
      } else {
        if (at(pair, edge * 2 + 1) !== -1)
          throw new SubdivisionError(
            `is not a manifold: the edge between vertices ${at(a, edge)} and ${at(b, edge)} is shared by three faces or more, and a surface has at most two to an edge`,
          );
        if (at(forward, edge) === from < to)
          throw new SubdivisionError(
            `is not a manifold: the two faces at the edge between vertices ${at(a, edge)} and ${at(b, edge)} face opposite ways (both run the edge the same way)`,
          );
        pair[edge * 2 + 1] = f;
      }
      ofCorner[at(start, f) + i] = edge;
    }
  });
  return {
    count: a.length,
    ids,
    a: Int32Array.from(a),
    b: Int32Array.from(b),
    faces: Int32Array.from(pair),
    ofCorner,
    start,
  };
}

/** Corners of faces round each vertex, joined across every edge of two faces
 *  that `cut` does not name: each set is one fan of faces. Answers each
 *  corner's set, as the corner that stands for it. */
function fansOf(
  faces: readonly (readonly number[])[],
  edges: Edges,
  cut?: (edge: number) => boolean,
): Int32Array {
  const parent = new Int32Array(edges.ofCorner.length).map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (at(parent, root) !== root) root = at(parent, root);
    while (at(parent, i) !== root) {
      const next = at(parent, i);
      parent[i] = root;
      i = next;
    }
    return root;
  };
  /** The corner of face `f` at vertex `v`. */
  const cornerAt = (f: number, v: number): number =>
    at(edges.start, f) + at(faces, f).indexOf(v);
  for (let edge = 0; edge < edges.count; edge++) {
    const first = at(edges.faces, edge * 2);
    const second = at(edges.faces, edge * 2 + 1);
    if (second === -1 || cut?.(edge)) continue;
    for (const v of [at(edges.a, edge), at(edges.b, edge)]) {
      const one = find(cornerAt(first, v));
      const other = find(cornerAt(second, v));
      if (one !== other) parent[Math.max(one, other)] = Math.min(one, other);
    }
  }
  return parent.map((_, i) => find(i));
}

/** Check `mesh` is what the rules take, and count it. Throws a
 *  `SubdivisionError` that says what is wrong, before anything is built. */
export function subdivisionTopology(
  mesh: Pick<ControlMesh, "faces" | "stride" | "values">,
): SubdivisionTopology {
  const vertices = Math.floor(mesh.values.length / mesh.stride);
  if (mesh.stride < 3 || mesh.values.length !== vertices * mesh.stride)
    throw new SubdivisionError("has vertices that are not whole");
  const used = new Uint8Array(vertices);
  mesh.faces.forEach((face, f) => {
    if (face.length < 3)
      throw new SubdivisionError(
        `has a face of ${face.length} vertices (face ${f}): a face has three or more`,
      );
    for (const v of face) {
      if (!Number.isInteger(v) || v < 0 || v >= vertices)
        throw new SubdivisionError(
          `has a face that names vertex ${v} (face ${f}), and there are ${vertices}`,
        );
      used[v] = 1;
    }
    if (new Set(face).size !== face.length)
      throw new SubdivisionError(
        `is not a manifold: face ${f} names a vertex twice`,
      );
  });
  const loose = used.indexOf(0);
  if (loose !== -1)
    throw new SubdivisionError(`has a vertex of no face (vertex ${loose})`);
  const edges = edgesOf(mesh.faces, vertices);
  const fans = fansOf(mesh.faces, edges);
  const fanOf = new Int32Array(vertices).fill(-1);
  mesh.faces.forEach((face, f) => {
    face.forEach((v, i) => {
      const fan = at(fans, at(edges.start, f) + i);
      if (at(fanOf, v) === -1) fanOf[v] = fan;
      else if (at(fanOf, v) !== fan)
        throw new SubdivisionError(
          `is not a manifold: the faces at vertex ${v} are not one fan (two sheets meet at the point)`,
        );
    });
  });
  let boundaryEdges = 0;
  for (let edge = 0; edge < edges.count; edge++)
    if (at(edges.faces, edge * 2 + 1) === -1) boundaryEdges++;
  return {
    vertices,
    edges: edges.count,
    faces: mesh.faces.length,
    corners: edges.ofCorner.length,
    boundaryEdges,
  };
}

/** What a surface of this topology is after `levels` levels, from the counts
 *  alone: nothing is built. `triangles` is what it is drawn in, and
 *  `vertices` at most what it is drawn with, where `hardEdges` of its edges
 *  (boundaries included) are creases its shading splits along. */
export function subdivisionSize(
  topology: SubdivisionTopology,
  levels: number,
  hardEdges = topology.boundaryEdges,
): { vertices: number; faces: number; triangles: number } {
  let { vertices, edges, faces } = topology;
  let triangles = topology.corners - 2 * faces;
  let hard = hardEdges;
  for (let level = 0; level < levels; level++) {
    const corners = level === 0 ? topology.corners : 4 * faces;
    vertices += edges + faces;
    edges = 2 * edges + corners;
    faces = corners;
    triangles = 2 * faces;
    hard *= 2;
  }
  return { vertices: vertices + 2 * hard, faces, triangles };
}

interface Level {
  stride: number;
  values: Float64Array;
  faces: readonly (readonly number[])[];
  /** The sharpness of each crease, by `keyOf`. */
  sharp: Map<number, number>;
}

/** One level: a point for each face, edge and vertex, and a quad for each
 *  corner of each face. */
function refine(level: Level): Level {
  const { stride, values, faces, sharp } = level;
  const V = values.length / stride;
  const edges = edgesOf(faces, V);
  const E = edges.count;
  const F = faces.length;
  const next = new Float64Array((V + E + F) * stride);

  const sharpness = new Float64Array(E);
  for (let edge = 0; edge < E; edge++)
    sharpness[edge] =
      at(edges.faces, edge * 2 + 1) === -1
        ? Infinity
        : (sharp.get(keyOf(at(edges.a, edge), at(edges.b, edge), V)) ?? 0);

  // Face points: the middle of each face's vertices.
  faces.forEach((face, f) => {
    const to = (V + E + f) * stride;
    for (const v of face)
      for (let k = 0; k < stride; k++)
        next[to + k] = at(next, to + k) + at(values, v * stride + k);
    for (let k = 0; k < stride; k++)
      next[to + k] = at(next, to + k) / face.length;
  });

  // Edge points: the middle of the edge where it is sharp, and of its ends
  // and its two faces' points where it is smooth.
  for (let edge = 0; edge < E; edge++) {
    const a = at(edges.a, edge) * stride;
    const b = at(edges.b, edge) * stride;
    const to = (V + edge) * stride;
    const weight = Math.min(1, at(sharpness, edge));
    const one = (V + E + at(edges.faces, edge * 2)) * stride;
    const other = (V + E + at(edges.faces, edge * 2 + 1)) * stride;
    for (let k = 0; k < stride; k++) {
      const middle = (at(values, a + k) + at(values, b + k)) / 2;
      next[to + k] =
        weight === 1
          ? middle
          : middle * weight +
            ((middle * 2 + at(next, one + k) + at(next, other + k)) / 4) *
              (1 - weight);
    }
  }

  // Vertex points. Round each vertex: its edges, their middles, its faces'
  // points, and the sharp edges among them.
  const valence = new Int32Array(V);
  const facesAt = new Int32Array(V);
  const middles = new Float64Array(V * stride);
  const facePoints = new Float64Array(V * stride);
  const sharpAt = new Int32Array(V);
  const sharpSum = new Float64Array(V);
  /** The far ends of a vertex's sharp edges, added up. */
  const sharpEnds = new Float64Array(V * stride);
  for (let edge = 0; edge < E; edge++) {
    const a = at(edges.a, edge);
    const b = at(edges.b, edge);
    const s = at(sharpness, edge);
    for (const [v, far] of [
      [a, b],
      [b, a],
    ] as const) {
      valence[v] = at(valence, v) + 1;
      for (let k = 0; k < stride; k++)
        middles[v * stride + k] =
          at(middles, v * stride + k) +
          (at(values, a * stride + k) + at(values, b * stride + k)) / 2;
      if (s > 0) {
        sharpAt[v] = at(sharpAt, v) + 1;
        sharpSum[v] = at(sharpSum, v) + Math.min(s, 1e6);
        for (let k = 0; k < stride; k++)
          sharpEnds[v * stride + k] =
            at(sharpEnds, v * stride + k) + at(values, far * stride + k);
      }
    }
  }
  faces.forEach((face, f) => {
    for (const v of face) {
      facesAt[v] = at(facesAt, v) + 1;
      for (let k = 0; k < stride; k++)
        facePoints[v * stride + k] =
          at(facePoints, v * stride + k) + at(next, (V + E + f) * stride + k);
    }
  });
  for (let v = 0; v < V; v++) {
    const n = at(valence, v);
    const creases = at(sharpAt, v);
    const weight = creases < 2 ? 0 : Math.min(1, at(sharpSum, v) / creases);
    for (let k = 0; k < stride; k++) {
      const i = v * stride + k;
      const own = at(values, i);
      // On a crease the curve through it; at a corner the vertex itself.
      const sharpPoint = creases === 2 ? (6 * own + at(sharpEnds, i)) / 8 : own;
      next[i] =
        weight === 1
          ? sharpPoint
          : sharpPoint * weight +
            ((at(facePoints, i) / at(facesAt, v) +
              (2 * at(middles, i)) / n +
              (n - 3) * own) /
              n) *
              (1 - weight);
    }
  }

  // A quad for each corner: the vertex, the edge after it, the face, and
  // the edge before it. The face's way round is kept.
  const quads: number[][] = [];
  faces.forEach((face, f) => {
    const first = at(edges.start, f);
    for (let i = 0; i < face.length; i++)
      quads.push([
        at(face, i),
        V + at(edges.ofCorner, first + i),
        V + E + f,
        V + at(edges.ofCorner, first + ((i + face.length - 1) % face.length)),
      ]);
  });

  // What is left of each crease, on the two halves of its edge.
  const total = V + E + F;
  const left = new Map<number, number>();
  for (let edge = 0; edge < E; edge++) {
    const rest = at(sharpness, edge) - 1;
    if (!(rest > 0) || at(edges.faces, edge * 2 + 1) === -1) continue;
    left.set(keyOf(at(edges.a, edge), V + edge, total), rest);
    left.set(keyOf(at(edges.b, edge), V + edge, total), rest);
  }
  return { stride, values: next, faces: quads, sharp: left };
}

/** A subdivided surface: polygons still, quads from the first level on. */
export interface SubdividedMesh {
  stride: number;
  values: Float64Array;
  faces: readonly (readonly number[])[];
  /** The edges that are still sharp (a level's worth of sharpness left, or
   *  for good): what shading splits along. Boundaries are not listed. */
  hard: [number, number][];
}

/** `mesh` after `levels` levels of Catmull–Clark. Checked first
 *  (`subdivisionTopology`); a crease that names no edge is refused too. */
export function subdivide(mesh: ControlMesh, levels: number): SubdividedMesh {
  if (
    !Number.isInteger(levels) ||
    levels < 0 ||
    levels > MAX_SUBDIVISION_LEVELS
  )
    throw new SubdivisionError(
      `takes a whole number of levels from 0 to ${MAX_SUBDIVISION_LEVELS}, not ${levels}`,
    );
  const { vertices } = subdivisionTopology(mesh);
  const known = edgesOf(mesh.faces, vertices).ids;
  const sharp = new Map<number, number>();
  for (const { a, b, sharpness } of mesh.creases ?? []) {
    const key = keyOf(a, b, vertices);
    if (a === b || !known.has(key))
      throw new SubdivisionError(
        `has a crease between vertices ${a} and ${b}, which no face has as an edge`,
      );
    if (!(sharpness > 0))
      throw new SubdivisionError(
        `has a crease with a sharpness of ${sharpness}: it is above 0`,
      );
    sharp.set(key, Math.max(sharp.get(key) ?? 0, sharpness));
  }
  let level: Level = {
    stride: mesh.stride,
    values: Float64Array.from(mesh.values),
    faces: mesh.faces,
    sharp,
  };
  for (let i = 0; i < levels; i++) level = refine(level);
  const count = level.values.length / level.stride;
  const hard: [number, number][] = [];
  for (const [key, sharpness] of level.sharp)
    if (sharpness >= 1) hard.push([Math.floor(key / count), key % count]);
  return {
    stride: level.stride,
    values: level.values,
    faces: level.faces,
    hard,
  };
}

/** A surface's triangles, with a normal at each vertex: the faces round it
 *  added up, each by its area, and apart on either side of a hard edge or a
 *  boundary, where a vertex is written once for each side.
 *
 *  `uv` reads a vertex's texture coordinates from its numbers after the
 *  place; without it none are written. */
export function subdivisionGeometry(
  mesh: SubdividedMesh,
  uv?: (extra: ArrayLike<number>) => [number, number],
): THREE.BufferGeometry {
  const { stride, values, faces } = mesh;
  const V = values.length / stride;
  const edges = edgesOf(faces, V);
  const hard = new Set(mesh.hard.map(([a, b]) => keyOf(a, b, V)));
  const fans = fansOf(faces, edges, (edge) =>
    hard.has(keyOf(at(edges.a, edge), at(edges.b, edge), V)),
  );

  // Each fan is one vertex of the geometry.
  const vertexOf = new Int32Array(fans.length).fill(-1);
  const source: number[] = [];
  faces.forEach((face, f) => {
    face.forEach((v, i) => {
      const fan = at(fans, at(edges.start, f) + i);
      if (at(vertexOf, fan) === -1) {
        vertexOf[fan] = source.length;
        source.push(v);
      }
    });
  });
  const positions = new Float32Array(source.length * 3);
  source.forEach((v, i) => {
    for (let k = 0; k < 3; k++)
      positions[i * 3 + k] = at(values, v * stride + k);
  });

  const normals = new Float32Array(source.length * 3);
  const indices: number[] = [];
  faces.forEach((face, f) => {
    // Newell's sum: the face's normal, as long as twice its area.
    let nx = 0,
      ny = 0,
      nz = 0;
    for (let i = 0; i < face.length; i++) {
      const p = at(face, i) * stride;
      const q = at(face, (i + 1) % face.length) * stride;
      nx +=
        (at(values, p + 1) - at(values, q + 1)) *
        (at(values, p + 2) + at(values, q + 2));
      ny +=
        (at(values, p + 2) - at(values, q + 2)) *
        (at(values, p) + at(values, q));
      nz +=
        (at(values, p) - at(values, q)) *
        (at(values, p + 1) + at(values, q + 1));
    }
    const corners = face.map((_, i) =>
      at(vertexOf, at(fans, at(edges.start, f) + i)),
    );
    for (const corner of corners) {
      normals[corner * 3] = at(normals, corner * 3) + nx;
      normals[corner * 3 + 1] = at(normals, corner * 3 + 1) + ny;
      normals[corner * 3 + 2] = at(normals, corner * 3 + 2) + nz;
    }
    for (let i = 1; i < corners.length - 1; i++)
      indices.push(at(corners, 0), at(corners, i), at(corners, i + 1));
  });
  for (let i = 0; i < normals.length; i += 3) {
    const length =
      Math.hypot(at(normals, i), at(normals, i + 1), at(normals, i + 2)) || 1;
    normals[i] = at(normals, i) / length;
    normals[i + 1] = at(normals, i + 1) / length;
    normals[i + 2] = at(normals, i + 2) / length;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  if (uv) {
    const uvs = new Float32Array(source.length * 2);
    source.forEach((v, i) => {
      const [s, t] = uv(
        Array.prototype.slice.call(values, v * stride + 3, (v + 1) * stride),
      );
      uvs[i * 2] = s;
      uvs[i * 2 + 1] = t;
    });
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }
  geometry.setIndex(indices);
  return geometry;
}

/** Six times the volume `faces` enclose (each cut into a fan from its first
 *  vertex): above 0 when they face out. */
export function controlVolume(
  mesh: Pick<ControlMesh, "faces" | "stride" | "values">,
): number {
  const { stride, values } = mesh;
  let volume = 0;
  for (const face of mesh.faces) {
    const a = at(face, 0) * stride;
    for (let i = 1; i < face.length - 1; i++) {
      const b = at(face, i) * stride;
      const c = at(face, i + 1) * stride;
      volume +=
        at(values, a) *
          (at(values, b + 1) * at(values, c + 2) -
            at(values, b + 2) * at(values, c + 1)) +
        at(values, a + 1) *
          (at(values, b + 2) * at(values, c) -
            at(values, b) * at(values, c + 2)) +
        at(values, a + 2) *
          (at(values, b) * at(values, c + 1) -
            at(values, b + 1) * at(values, c));
    }
  }
  return volume;
}

/** A ring's plane normal by Newell's sum; its sign is the way the ring is
 *  wound. */
function ringNormal(ring: readonly SubdivisionPoint[]): SubdivisionPoint {
  const normal: SubdivisionPoint = [0, 0, 0];
  ring.forEach((p, i) => {
    const q = at(ring, (i + 1) % ring.length);
    normal[0] += (p[1] - q[1]) * (p[2] + q[2]);
    normal[1] += (p[2] - q[2]) * (p[0] + q[0]);
    normal[2] += (p[0] - q[0]) * (p[1] + q[1]);
  });
  return normal;
}

const middleOf = (ring: readonly SubdivisionPoint[]): SubdivisionPoint => {
  const sum: SubdivisionPoint = [0, 0, 0];
  for (const p of ring)
    for (let k = 0; k < 3; k++) sum[k] = at(sum, k) + at(p, k);
  return [sum[0] / ring.length, sum[1] / ring.length, sum[2] / ring.length];
};

/** A loft's sections, each wound the way the one before it is and started
 *  at the point that goes with the one before's first, so the surface
 *  between them does not twist.
 *
 *  The first section is as it was written. Each other is turned over when
 *  its normal is against the one before's (keeping its first point), then
 *  turned round to the start at which its points, each measured from its
 *  section's middle, lie nearest the one before's: the start as written
 *  where that is as near as any, so a section drawn turned by less than
 *  half a step stays turned. Every section has the same number of points;
 *  none is moved. It is `alignmentWork` comparisons: the caller bounds it. */
export function alignSections(
  sections: readonly (readonly SubdivisionPoint[])[],
): {
  sections: SubdivisionPoint[][];
  /** How each section was changed: turned over, and the point it now starts
   *  at (0 for the one it was written from). */
  changes: { reversed: boolean; start: number }[];
} {
  const aligned: SubdivisionPoint[][] = [];
  const changes: { reversed: boolean; start: number }[] = [];
  sections.forEach((section, r) => {
    const n = section.length;
    const before = aligned[r - 1];
    if (before === undefined) {
      aligned.push(section.map((p) => [...p]));
      changes.push({ reversed: false, start: 0 });
      return;
    }
    const one = ringNormal(before);
    const other = ringNormal(section);
    const reversed =
      one[0] * other[0] + one[1] * other[1] + one[2] * other[2] < 0;
    const ring = reversed
      ? [at(section, 0), ...section.slice(1).reverse()]
      : [...section];
    const from = middleOf(before);
    const to = middleOf(ring);
    const fit = (shift: number): number => {
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const p = at(before, i);
        const q = at(ring, (i + shift) % n);
        for (let k = 0; k < 3; k++)
          sum += (at(p, k) - at(from, k)) * (at(q, k) - at(to, k));
      }
      return sum;
    };
    // Shifts in order of how far each turns the section, either way.
    const shifts = Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => Math.min(a, n - a) - Math.min(b, n - b) || a - b,
    );
    let best = 0;
    let bestFit = fit(0);
    const scale = Math.abs(bestFit) + 1e-300;
    for (const shift of shifts) {
      const value = fit(shift);
      if (value > bestFit + 1e-9 * Math.max(scale, Math.abs(value))) {
        best = shift;
        bestFit = value;
      }
    }
    aligned.push(
      Array.from({ length: n }, (_, i) => [...at(ring, (i + best) % n)]),
    );
    // Where the section's own points now start, counted as it was written.
    changes.push({
      reversed,
      start: reversed ? (n - best) % n : best,
    });
  });
  return { sections: aligned, changes };
}

/** A crease of a loft's control mesh. */
export type LoftCrease =
  /** Along the loft, through point `index` of every section. */
  | { along: "rail"; index: number; sharpness: number }
  /** Round section `index`. */
  | { along: "section"; index: number; sharpness: number };

/** The control mesh of a loft: `sections` rings of the same number of
 *  points, already aligned; a quad between each two points and the two on
 *  the next ring; one polygon at each end. Vertex `r * n + i` is point `i`
 *  of section `r`, and after its place it carries the cosine and sine of its
 *  way round the ring and its way along the loft, which `loftUv` reads.
 *  Indices are from 0. */
export function loftControlMesh(
  sections: readonly (readonly SubdivisionPoint[])[],
  creases: readonly LoftCrease[] = [],
): ControlMesh {
  const rings = sections.length;
  const n = at(sections, 0).length;
  const stride = 6;
  const values = new Float64Array(rings * n * stride);
  sections.forEach((ring, r) => {
    ring.forEach((point, i) => {
      const angle = (2 * Math.PI * i) / n;
      values.set(
        [...point, Math.cos(angle), Math.sin(angle), r / (rings - 1)],
        (r * n + i) * stride,
      );
    });
  });
  const faces: number[][] = [];
  for (let r = 0; r < rings - 1; r++)
    for (let i = 0; i < n; i++) {
      const a = r * n + i;
      const b = r * n + ((i + 1) % n);
      faces.push([a, b, b + n, a + n]);
    }
  // The ends face away from the loft: the first against its ring's order.
  faces.push(Array.from({ length: n }, (_, i) => n - 1 - i));
  faces.push(Array.from({ length: n }, (_, i) => (rings - 1) * n + i));
  const edges: SubdivisionCrease[] = [];
  for (const crease of creases) {
    if (crease.along === "rail")
      for (let r = 0; r < rings - 1; r++)
        edges.push({
          a: r * n + crease.index,
          b: (r + 1) * n + crease.index,
          sharpness: crease.sharpness,
        });
    else
      for (let i = 0; i < n; i++)
        edges.push({
          a: crease.index * n + i,
          b: crease.index * n + ((i + 1) % n),
          sharpness: crease.sharpness,
        });
  }
  return { stride, values, faces, creases: edges };
}

/** A loft vertex's texture coordinates, from what `loftControlMesh` gave it:
 *  round the ring from 0 to 1, and along the loft from 0 to 1. */
export function loftUv(extra: ArrayLike<number>): [number, number] {
  const turn = Math.atan2(at(extra, 1), at(extra, 0)) / (2 * Math.PI);
  return [turn < 0 ? turn + 1 : turn, at(extra, 2)];
}

/** `mesh` with every face turned over. */
export function turnedOver(mesh: ControlMesh): ControlMesh {
  return { ...mesh, faces: mesh.faces.map((face) => [...face].reverse()) };
}
