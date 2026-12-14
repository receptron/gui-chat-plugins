// `solidify { … }`: the open surfaces a block builds, given thickness.
//
// An open surface (a `fill`, the wall an open path extrudes to, a `mesh` of
// faces that do not close) has an edge where it stops, and nothing behind
// it: no volume, so a boolean cannot cut it and a slicer cannot print it.
// Solidifying makes it the skin of a solid: the surface as it was (the
// front), a copy of it facing the other way (the back), the two moved apart
// along the surface's normals, and a wall round every open edge to join
// them.
//
// It is done in two steps, so that what cannot be done is known before
// anything is made:
//
// - **Reading** (`surfaceOf`). A mesh's triangles do not say which of them
//   meet: a round primitive repeats its seam's vertices, a creased shape has
//   one vertex a face at each corner, and a wall drawn both ways has every
//   triangle twice. The vertices are joined by where they are, a surface
//   drawn both ways is read once (the face drawn first: `dropSecondSheets`
//   for one whose two faces are cut differently), and what is left is
//   checked to be a
//   surface a solid can be made of: no edge more than two faces share, the
//   two faces at an edge running opposite ways along it, and no point where
//   two parts of the surface meet at that point alone. Each connected part
//   is then open (it has an edge only one face uses) or closed.
// - **Building** (`solidifyGeometry`). An open part gets its front, its back
//   and its walls. A closed part is a solid already and is copied as it is.
//
// **Thickness is kept even across a crease.** A vertex moves to where the
// planes of its faces, each moved by the same distance, meet: along the
// crease of two faces by more than the distance, as a mitre is longer than
// the board is wide. Where its faces lie on more planes than three (a curved
// surface) it moves along their mean normal, by the distance over how far
// that normal leans from them. No vertex moves further than
// `MAX_SOLIDIFY_MITER` distances, so a fold sharper than that allows comes
// out thinner at the fold and not as a spike.
//
// Nothing here knows the script: lengths are the caller's units.

import * as THREE from "three";
import { at } from "./at";

/** The furthest a vertex moves, in thicknesses: what a crease of about 29
 *  degrees between two faces needs. */
export const MAX_SOLIDIFY_MITER = 4;

/** Face normals this close (as 1 minus their dot product) are one plane's. */
const SAME_PLANE = 1e-6;
/** The least three face normals' triple product may be for their planes to
 *  be met exactly. */
const MIN_CORNER = 1e-4;

/** Why a mesh is not a surface a solid can be made of: how many of each. */
export interface SurfaceProblems {
  /** Edges that three or more faces share. */
  branching: number;
  /** Edges whose two faces run the same way along them: one of the two
   *  faces the other way from its neighbour. */
  flipped: number;
  /** Points where two parts of the surface meet at the point alone. */
  pinched: number;
}

/** A mesh read as a surface: its vertices joined by where they are. */
export interface Surface {
  /** The joined vertices: x, y, z of each. */
  points: Float64Array;
  /** The triangles kept, three joined vertices each. */
  triangles: Uint32Array;
  /** Where each kept triangle is in the mesh: its first corner. */
  sources: Uint32Array;
  /** Triangles left out because another has the same three vertices: the
   *  second face of a surface drawn both ways. */
  doubled: number;
  /** Triangles left out because two of their corners are one vertex. */
  collapsed: number;
  /** For each kept triangle's three edges (triangle * 3 + the corner the
   *  edge starts at): 1 where no other triangle uses the edge. */
  boundary: Uint8Array;
  /** For each kept triangle: 1 where its part of the surface is open. */
  open: Uint8Array;
  /** Connected parts with an open edge, and without. */
  openParts: number;
  closedParts: number;
  /** Open edges, and the triangles of open parts. */
  openEdges: number;
  openTriangles: number;
  /** What stops the surface being made a solid, if anything does. The
   *  parts are not told apart then. */
  problems?: SurfaceProblems;
}

/** The corners of a geometry's triangles, in order: through its index, or
 *  its vertices as they come. */
function cornersOf(geometry: THREE.BufferGeometry): {
  count: number;
  vertex: (corner: number) => number;
} {
  const { index } = geometry;
  const position = geometry.getAttribute("position");
  return index
    ? { count: index.count, vertex: (corner) => index.getX(corner) }
    : { count: position?.count ?? 0, vertex: (corner) => corner };
}

/** How near two vertices of `geometry` are one: a millionth of the shape's
 *  reach, and no less than what a 32-bit position that far from the origin
 *  can tell apart. */
export function weldTolerance(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position");
  if (!position || position.count === 0) return 0;
  let reach = 0;
  let far = 0;
  for (let k = 0; k < 3; k++) {
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < position.count; i++) {
      const value = position.getComponent(i, k);
      if (value < low) low = value;
      if (value > high) high = value;
    }
    reach = Math.max(reach, high - low);
    far = Math.max(far, Math.abs(low), Math.abs(high));
  }
  return Math.max(reach * 1e-6, far * 2 ** -21);
}

/** The vertices of `position` joined where they are within `tolerance` of
 *  one another on every axis: which joined vertex each is, and where the
 *  joined vertices are (the first of each to be met). */
function weld(
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  tolerance: number,
): { ids: Uint32Array; points: number[] } {
  const ids = new Uint32Array(position.count);
  const points: number[] = [];
  // Cells much wider than the tolerance, so a vertex is seldom near a
  // cell's side, and its neighbours are looked in only when it is.
  const cell = tolerance > 0 ? tolerance * 8 : 1;
  const cells = new Map<number, number[]>();
  const hash = (x: number, y: number, z: number): number =>
    ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) | 0;
  /** The cells along one axis a vertex at `value` may have its like in. */
  const along = (value: number): number[] => {
    const scaled = value / cell;
    const home = Math.floor(scaled);
    const within = scaled - home;
    if (within * cell <= tolerance) return [home, home - 1];
    if ((1 - within) * cell <= tolerance) return [home, home + 1];
    return [home];
  };
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const xs = along(x);
    const ys = along(y);
    const zs = along(z);
    let found = -1;
    for (const cx of xs) {
      for (const cy of ys) {
        for (const cz of zs) {
          const held = cells.get(hash(cx, cy, cz));
          if (!held) continue;
          for (const id of held) {
            if (
              Math.abs(at(points, id * 3) - x) <= tolerance &&
              Math.abs(at(points, id * 3 + 1) - y) <= tolerance &&
              Math.abs(at(points, id * 3 + 2) - z) <= tolerance
            ) {
              found = id;
              break;
            }
          }
          if (found >= 0) break;
        }
        if (found >= 0) break;
      }
      if (found >= 0) break;
    }
    if (found < 0) {
      found = points.length / 3;
      points.push(x, y, z);
      const key = hash(at(xs, 0), at(ys, 0), at(zs, 0));
      const held = cells.get(key);
      if (held) held.push(found);
      else cells.set(key, [found]);
    }
    ids[i] = found;
  }
  return { ids, points };
}

/** Sets of numbered things, joined two at a time. */
function sets(count: number): {
  find: (item: number) => number;
  join: (a: number, b: number) => void;
} {
  const parent = new Uint32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const find = (item: number): number => {
    let root = item;
    while (at(parent, root) !== root) root = at(parent, root);
    let each = item;
    while (at(parent, each) !== root) {
      const next = at(parent, each);
      parent[each] = root;
      each = next;
    }
    return root;
  };
  return {
    find,
    join: (a, b) => {
      const rootA = find(a);
      const rootB = find(b);
      if (rootA !== rootB) parent[rootA] = rootB;
    },
  };
}

/** The edge after `edge` round its triangle: edges are numbered triangle * 3
 *  + the corner they start at. */
const next = (edge: number): number =>
  edge - (edge % 3) + (((edge % 3) + 1) % 3);

/** Every edge's uses, by its two vertices whichever way it runs. */
function edgeUses(
  triangles: readonly number[],
  vertices: number,
): Map<number, number[]> {
  const uses = new Map<number, number[]>();
  for (let edge = 0; edge < triangles.length; edge++) {
    const from = at(triangles, edge);
    const to = at(triangles, next(edge));
    const key = Math.min(from, to) * vertices + Math.max(from, to);
    const held = uses.get(key);
    if (held) held.push(edge);
    else uses.set(key, [edge]);
  }
  return uses;
}

/** Two triangles on one edge lie this nearly on top of one another (as the
 *  dot product of their directions away from the edge): they are the two
 *  faces of a surface drawn both ways, and not neighbours on one. */
const FOLDED_BACK = 1 - 1e-9;

/** Take out of `triangles` (and `sources`) the second face of a surface
 *  drawn both ways whose two faces are not triangle for triangle the same:
 *  a wall that a deformation has cut, each face its own way. How many
 *  triangles were taken out.
 *
 *  Such a surface has edges four triangles use, two each way. There the
 *  triangles are paired off across the edge, each with the one on the other
 *  side of it, and never with the one lying on top of it; the same at an
 *  edge two use. What is joined so is one face. A face on exactly the
 *  vertices of an earlier one is its other side, and goes. Anything else
 *  stays, for `surfaceOf` to find fault with. */
function dropSecondSheets(
  points: readonly number[],
  triangles: number[],
  sources: number[],
): number {
  const vertices = points.length / 3;
  const uses = edgeUses(triangles, vertices);
  let crowded = false;
  for (const edges of uses.values())
    if (edges.length > 2) {
      crowded = true;
      break;
    }
  if (!crowded) return 0;

  const point = (id: number): THREE.Vector3 =>
    new THREE.Vector3(
      at(points, id * 3),
      at(points, id * 3 + 1),
      at(points, id * 3 + 2),
    );
  /** The way from an edge's line to its triangle's third corner. */
  const away = (edge: number): THREE.Vector3 => {
    const from = point(at(triangles, edge));
    const along = point(at(triangles, next(edge)))
      .sub(from)
      .normalize();
    const out = point(at(triangles, next(next(edge)))).sub(from);
    return out.addScaledVector(along, -out.dot(along)).normalize();
  };
  const count = sources.length;
  const faces = sets(count);
  const join = (one: number, other: number): void => {
    if (away(one).dot(away(other)) < FOLDED_BACK)
      faces.join(Math.floor(one / 3), Math.floor(other / 3));
  };
  for (const edges of uses.values()) {
    const first = at(triangles, at(edges, 0));
    const forward = edges.filter((edge) => at(triangles, edge) === first);
    const backward = edges.filter((edge) => at(triangles, edge) !== first);
    if (forward.length === 1 && backward.length === 1)
      join(at(forward, 0), at(backward, 0));
    else if (forward.length === 2 && backward.length === 2) {
      const [f0, f1] = forward as [number, number];
      const [b0, b1] = backward as [number, number];
      // The pairing that puts both pairs on opposite sides of the edge.
      const straight = away(f0).dot(away(b0)) + away(f1).dot(away(b1));
      const crossed = away(f0).dot(away(b1)) + away(f1).dot(away(b0));
      if (straight <= crossed) {
        join(f0, b0);
        join(f1, b1);
      } else {
        join(f0, b1);
        join(f1, b0);
      }
    }
  }

  // Each face's vertices, the faces in the order they are drawn.
  const members = new Map<number, Set<number>>();
  for (let triangle = 0; triangle < count; triangle++) {
    const face = faces.find(triangle);
    let held = members.get(face);
    if (!held) members.set(face, (held = new Set()));
    for (let i = 0; i < 3; i++) held.add(at(triangles, triangle * 3 + i));
  }
  const second = new Set<number>();
  const firsts = new Map<string, Set<number>[]>();
  for (const [face, held] of members) {
    let sum = 0;
    for (const id of held) sum += id;
    const key = `${held.size}:${sum}`;
    const like = firsts.get(key) ?? [];
    if (like.some((other) => [...held].every((id) => other.has(id))))
      second.add(face);
    else {
      like.push(held);
      firsts.set(key, like);
    }
  }
  if (second.size === 0) return 0;

  let kept = 0;
  for (let triangle = 0; triangle < count; triangle++) {
    if (second.has(faces.find(triangle))) continue;
    for (let i = 0; i < 3; i++)
      triangles[kept * 3 + i] = at(triangles, triangle * 3 + i);
    sources[kept] = at(sources, triangle);
    kept++;
  }
  triangles.length = kept * 3;
  sources.length = kept;
  return count - kept;
}

/** `geometry` read as a surface (see the top of this file). `tolerance` is
 *  how near two vertices are one: `weldTolerance`'s without it. */
export function surfaceOf(
  geometry: THREE.BufferGeometry,
  tolerance = weldTolerance(geometry),
): Surface {
  const position = geometry.getAttribute("position");
  const { count, vertex } = cornersOf(geometry);
  const welded = position
    ? weld(position, tolerance)
    : { ids: new Uint32Array(0), points: [] };
  const vertices = welded.points.length / 3;

  // The triangles, less the ones with no area between their vertices and
  // the second of any two on the same three.
  const triangles: number[] = [];
  const sources: number[] = [];
  let collapsed = 0;
  let doubled = 0;
  const seen = new Map<number, number[]>();
  for (let corner = 0; corner + 2 < count; corner += 3) {
    const a = at(welded.ids, vertex(corner));
    const b = at(welded.ids, vertex(corner + 1));
    const c = at(welded.ids, vertex(corner + 2));
    if (a === b || b === c || a === c) {
      collapsed++;
      continue;
    }
    const low = Math.min(a, b, c);
    const high = Math.max(a, b, c);
    const middle = a + b + c - low - high;
    const key = low * vertices + middle;
    const thirds = seen.get(key);
    if (thirds?.includes(high)) {
      doubled++;
      continue;
    }
    if (thirds) thirds.push(high);
    else seen.set(key, [high]);
    triangles.push(a, b, c);
    sources.push(corner);
  }
  seen.clear();
  doubled += dropSecondSheets(welded.points, triangles, sources);

  const kept = sources.length;
  /** The vertex an edge starts at. */
  const startOf = (edge: number): number => at(triangles, edge);
  const uses = edgeUses(triangles, vertices);

  const boundary = new Uint8Array(kept * 3);
  // A triangle's corners, joined round each vertex through the edges two
  // triangles share there: one set a vertex where the surface is one fan
  // round it.
  const fans = sets(kept * 3);
  let branching = 0;
  let flipped = 0;
  let openEdges = 0;
  for (const edges of uses.values()) {
    if (edges.length === 1) {
      boundary[at(edges, 0)] = 1;
      openEdges++;
    } else if (edges.length > 2) branching++;
    else {
      const one = at(edges, 0);
      const other = at(edges, 1);
      if (startOf(one) === startOf(other)) flipped++;
      else {
        fans.join(one, next(other));
        fans.join(next(one), other);
      }
    }
  }
  uses.clear();

  let pinched = 0;
  if (branching === 0 && flipped === 0) {
    const fanOf = new Int32Array(vertices).fill(-1);
    const counted = new Uint8Array(vertices);
    for (let corner = 0; corner < kept * 3; corner++) {
      const point = at(triangles, corner);
      const fan = fans.find(corner);
      if (at(fanOf, point) < 0) fanOf[point] = fan;
      else if (at(fanOf, point) !== fan && !at(counted, point)) {
        counted[point] = 1;
        pinched++;
      }
    }
  }

  const surface: Surface = {
    points: Float64Array.from(welded.points),
    triangles: Uint32Array.from(triangles),
    sources: Uint32Array.from(sources),
    doubled,
    collapsed,
    boundary,
    open: new Uint8Array(kept),
    openParts: 0,
    closedParts: 0,
    openEdges,
    openTriangles: 0,
  };
  if (branching > 0 || flipped > 0 || pinched > 0) {
    surface.problems = { branching, flipped, pinched };
    return surface;
  }

  // The parts: vertices joined through the triangles. A part is open where
  // one of its edges is.
  const parts = sets(vertices);
  for (let triangle = 0; triangle < kept; triangle++) {
    parts.join(at(triangles, triangle * 3), at(triangles, triangle * 3 + 1));
    parts.join(at(triangles, triangle * 3), at(triangles, triangle * 3 + 2));
  }
  // 1 for a part met, 2 for one with an open edge.
  const state = new Uint8Array(vertices);
  for (let edge = 0; edge < kept * 3; edge++) {
    const part = parts.find(startOf(edge));
    if (at(boundary, edge)) state[part] = 2;
    else if (at(state, part) === 0) state[part] = 1;
  }
  for (const each of state) {
    if (each === 2) surface.openParts++;
    else if (each === 1) surface.closedParts++;
  }
  for (let triangle = 0; triangle < kept; triangle++) {
    if (at(state, parts.find(at(triangles, triangle * 3))) === 2) {
      surface.open[triangle] = 1;
      surface.openTriangles++;
    }
  }
  return surface;
}

/** The triangles `solidifyGeometry` makes of `surface`, without making any:
 *  an open part's twice over and two for each of its open edges, a closed
 *  part's as they are. */
export function solidifiedTriangleCount(surface: Surface): number {
  const kept = surface.sources.length;
  return kept + surface.openTriangles + 2 * surface.openEdges;
}

/** How far each vertex of `surface` moves for a thickness of 1 in front of
 *  it: x, y, z of each (see "Thickness is kept even" at the top). */
export function solidifyDirections(surface: Surface): Float64Array {
  const { points, triangles } = surface;
  const vertices = points.length / 3;
  const kept = triangles.length / 3;
  const point = (id: number): THREE.Vector3 =>
    new THREE.Vector3(
      at(points, id * 3),
      at(points, id * 3 + 1),
      at(points, id * 3 + 2),
    );

  // Each triangle's normal, and the angle at each of its corners.
  const normals = new Float64Array(kept * 3);
  const angles = new Float64Array(kept * 3);
  const starts = new Uint32Array(vertices + 1);
  for (let triangle = 0; triangle < kept; triangle++) {
    const corners = [0, 1, 2].map((i) =>
      point(at(triangles, triangle * 3 + i)),
    );
    const [a, b, c] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    if (normal.lengthSq() > 0) normal.normalize();
    normal.toArray(normals, triangle * 3);
    for (let i = 0; i < 3; i++) {
      const here = at(corners, i);
      const toNext = at(corners, (i + 1) % 3)
        .clone()
        .sub(here);
      const toLast = at(corners, (i + 2) % 3)
        .clone()
        .sub(here);
      const angle = toNext.angleTo(toLast);
      angles[triangle * 3 + i] = Number.isFinite(angle) ? angle : 0;
      const after = at(triangles, triangle * 3 + i) + 1;
      starts[after] = at(starts, after) + 1;
    }
  }
  // The corners at each vertex, one vertex after another.
  for (let i = 0; i < vertices; i++)
    starts[i + 1] = at(starts, i + 1) + at(starts, i);
  const filled = starts.slice(0, vertices);
  const around = new Uint32Array(kept * 3);
  for (let corner = 0; corner < kept * 3; corner++) {
    const id = at(triangles, corner);
    around[at(filled, id)] = corner;
    filled[id] = at(filled, id) + 1;
  }

  const directions = new Float64Array(vertices * 3);
  const planes: THREE.Vector3[] = [];
  const mean = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let id = 0; id < vertices; id++) {
    planes.length = 0;
    mean.set(0, 0, 0);
    let weight = 0;
    let many = false;
    for (let i = at(starts, id); i < at(starts, id + 1); i++) {
      const corner = at(around, i);
      normal.fromArray(normals, corner - (corner % 3));
      if (normal.lengthSq() === 0) continue;
      const angle = at(angles, corner);
      mean.addScaledVector(normal, angle);
      weight += angle;
      if (many || planes.some((plane) => 1 - plane.dot(normal) < SAME_PLANE))
        continue;
      if (planes.length === 3) many = true;
      else planes.push(normal.clone());
    }
    const [first, second, third] = planes;
    const direction = new THREE.Vector3();
    let exact = false;
    if (first && !second) {
      direction.copy(first);
      exact = true;
    } else if (first && second && !third && !many) {
      const facing = 1 + first.dot(second);
      if (facing > 1e-9) {
        direction.copy(first).add(second).divideScalar(facing);
        exact = true;
      }
    } else if (first && second && third && !many) {
      const volume = first.dot(second.clone().cross(third));
      if (Math.abs(volume) > MIN_CORNER) {
        direction
          .copy(second.clone().cross(third))
          .add(third.clone().cross(first))
          .add(first.clone().cross(second))
          .divideScalar(volume);
        exact = true;
      }
    }
    if (!exact && weight > 0 && mean.lengthSq() > 0) {
      // Along the mean normal, by as much more as it leans from its faces.
      direction.copy(mean).normalize();
      let lean = 0;
      for (let i = at(starts, id); i < at(starts, id + 1); i++) {
        const corner = at(around, i);
        normal.fromArray(normals, corner - (corner % 3));
        lean += at(angles, corner) * direction.dot(normal);
      }
      direction.divideScalar(Math.max(lean / weight, 1 / MAX_SOLIDIFY_MITER));
    }
    const length = direction.length();
    if (!Number.isFinite(length)) direction.set(0, 0, 0);
    else if (length > MAX_SOLIDIFY_MITER)
      direction.multiplyScalar(MAX_SOLIDIFY_MITER / length);
    direction.toArray(directions, id * 3);
  }
  return directions;
}

/** `surface`, which was read from `geometry`, as solids: each open part its
 *  front (moved `front` along its normals), its back (moved `back` against
 *  them, and facing the other way) and a wall round each open edge; each
 *  closed part as it is. Every attribute is carried to the new vertices, and
 *  the material groups are kept. The answer has no index.
 *
 *  A front vertex keeps the normal it had and a back one its opposite, so
 *  the two are shaded as the surface was; a wall is flat, and takes its
 *  other attributes from the edge it stands on. */
export function solidifyGeometry(
  geometry: THREE.BufferGeometry,
  surface: Surface,
  front: number,
  back: number,
): THREE.BufferGeometry {
  const solid = new THREE.BufferGeometry();
  const position = geometry.getAttribute("position");
  if (!position) return solid;
  const directions = solidifyDirections(surface);
  const { points, triangles, sources, boundary, open } = surface;

  // The attributes as one record a corner, the position first.
  const names = [
    "position",
    ...Object.keys(geometry.attributes).filter((name) => name !== "position"),
  ];
  const attributes = names.map((name) => geometry.getAttribute(name));
  const offsets: number[] = [];
  let stride = 0;
  for (const attribute of attributes) {
    offsets.push(stride);
    stride += attribute.itemSize;
  }
  const normalAt = names.indexOf("normal");
  const normalOffset = normalAt < 0 ? -1 : at(offsets, normalAt);
  const { count, vertex } = cornersOf(geometry);

  const out = new Float32Array(solidifiedTriangleCount(surface) * 3 * stride);
  let written = 0;
  /** A corner of the mesh as a record: where it was, or moved `by` along
   *  its joined vertex's direction, its normal turned round for the back. */
  const read = (corner: number, id: number, by?: number): Float32Array => {
    const record = out.subarray(written, written + stride);
    written += stride;
    const from = vertex(corner);
    attributes.forEach((attribute, a) => {
      for (let k = 0; k < attribute.itemSize; k++)
        record[at(offsets, a) + k] = attribute.getComponent(from, k);
    });
    if (by === undefined) return record;
    for (let k = 0; k < 3; k++)
      record[k] = at(points, id * 3 + k) + by * at(directions, id * 3 + k);
    if (by < 0 && normalOffset >= 0)
      for (let k = 0; k < 3; k++)
        record[normalOffset + k] = 0 - at(record, normalOffset + k);
    return record;
  };
  const flat = new THREE.Vector3();
  const edgeA = new THREE.Vector3();
  const edgeB = new THREE.Vector3();
  /** The three records last written, given the normal of their triangle. */
  const flatten = (): void => {
    if (normalOffset < 0) return;
    const start = written - 3 * stride;
    const corner = (i: number, into: THREE.Vector3): THREE.Vector3 =>
      into.fromArray(out, start + i * stride);
    corner(0, flat);
    corner(1, edgeA).sub(flat);
    corner(2, edgeB).sub(flat);
    flat.crossVectors(edgeA, edgeB);
    if (flat.lengthSq() > 0) flat.normalize();
    for (let i = 0; i < 3; i++)
      flat.toArray(out, start + i * stride + normalOffset);
  };

  // `-back`, and never 0: the sign says which face a record is of.
  const behind = back > 0 ? -back : -Number.MIN_VALUE;
  const emit = (triangle: number): void => {
    const source = at(sources, triangle);
    const ids = [0, 1, 2].map((i) => at(triangles, triangle * 3 + i));
    if (!at(open, triangle)) {
      for (let i = 0; i < 3; i++) read(source + i, at(ids, i));
      return;
    }
    for (let i = 0; i < 3; i++) read(source + i, at(ids, i), front);
    for (const i of [0, 2, 1]) read(source + i, at(ids, i), behind);
    for (let i = 0; i < 3; i++) {
      if (!at(boundary, triangle * 3 + i)) continue;
      const j = (i + 1) % 3;
      const [a, b] = [at(ids, i), at(ids, j)];
      // The edge runs from a to b on the front, so the wall runs it back.
      read(source + j, b, front);
      read(source + i, a, front);
      read(source + i, a, behind);
      flatten();
      read(source + j, b, front);
      read(source + i, a, behind);
      read(source + j, b, behind);
      flatten();
    }
  };

  /** The first kept triangle at or after `corner` of the mesh. */
  const firstFrom = (corner: number): number => {
    let from = 0;
    let to = sources.length;
    while (from < to) {
      const middle = (from + to) >> 1;
      if (at(sources, middle) < corner) from = middle + 1;
      else to = middle;
    }
    return from;
  };
  const ranges =
    geometry.groups.length > 0
      ? geometry.groups
      : [{ start: 0, count, materialIndex: undefined }];
  for (const range of ranges) {
    const start = written / stride;
    const end = Math.min(count, range.start + range.count);
    for (
      let triangle = firstFrom(range.start);
      triangle < sources.length && at(sources, triangle) + 2 < end;
      triangle++
    )
      emit(triangle);
    if (range.materialIndex !== undefined)
      solid.addGroup(start, written / stride - start, range.materialIndex);
  }

  const made = written / stride;
  attributes.forEach((attribute, a) => {
    const values = new Float32Array(made * attribute.itemSize);
    for (let i = 0; i < made; i++)
      for (let k = 0; k < attribute.itemSize; k++)
        values[i * attribute.itemSize + k] = at(
          out,
          i * stride + at(offsets, a) + k,
        );
    solid.setAttribute(
      at(names, a),
      new THREE.Float32BufferAttribute(values, attribute.itemSize),
    );
  });
  return solid;
}
