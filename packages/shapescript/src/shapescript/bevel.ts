// `bevel { radius r … cube { … } }`: a box whose edges and corners are
// rounded, inside the box it was given. (An `extrude` in the block is
// `bevelPrism.ts`.)
//
// The solid is a box shrunk by the radius on every side, grown again by a
// ball of that radius. Its surface is therefore three kinds of piece:
//
//   - 8 corners, each an eighth of a sphere, a triangular patch with
//     `segments` steps along each of its three sides;
//   - 12 edges, each a quarter of a cylinder, a strip of `segments` quads
//     between the facing sides of two corner patches;
//   - 6 flat faces, each one quad between the tips of four corner patches.
//
// Every vertex belongs to a corner patch and the other pieces only join
// those, so the mesh is closed by construction. A vertex's normal is the
// direction it was pushed out in, which is also the flat face's normal where
// the round meets it: shaded smooth, the faces stay flat and no seam shows.

import * as THREE from "three";

/** The most steps a quarter turn is drawn in: the 64 a circle of the highest
 *  `detail` (256) has per quarter. */
export const MAX_BEVEL_SEGMENTS = 64;

/** How far a radius may pass half the shortest side and still be read as
 *  exactly half of it (a size that reached here through a matrix is not
 *  exact). */
const RADIUS_SLACK = 1e-9;

type Triple = readonly [number, number, number];

/** The largest radius a box of `size` can be rounded with: half its shortest
 *  side. */
export function maxBevelRadius(size: Triple): number {
  return Math.min(...size.map(Math.abs)) / 2;
}

/** Whether `radius` fits a box of `size`. */
export function bevelRadiusFits(radius: number, size: Triple): boolean {
  return radius <= maxBevelRadius(size) * (1 + RADIUS_SLACK);
}

/** A box of `size` about the origin with every edge and corner rounded to
 *  `radius`, a quarter turn drawn in `segments` steps (1 is a chamfer).
 *  Indexed, with normals and (empty) UVs. Its bounding box is `size`: the
 *  rounding takes material away and adds none.
 *
 *  The caller has checked the arguments (`bevelRadiusFits`, `segments` a
 *  whole number from 1 to `MAX_BEVEL_SEGMENTS`). A radius of half a side
 *  leaves no flat face across that side: the pieces that would have no area
 *  are left out, and the mesh is still closed. */
export function roundedBoxGeometry(
  size: Triple,
  radius: number,
  segments: number,
): THREE.BufferGeometry {
  // The inner box's half sides: where the centres of the corner spheres are.
  const inner = size.map((side) => {
    const half = Math.abs(side) / 2 - radius;
    return half > Math.abs(side) * RADIUS_SLACK ? half : 0;
  }) as [number, number, number];

  const positions: number[] = [];
  const normals: number[] = [];
  const ids = new Map<string, number>();

  /** The vertex of corner `corner` (bit 0, 1, 2 set for +X, +Y, +Z) at step
   *  `a` toward X and `b` toward Y of `segments`, the rest toward Z. Vertices
   *  at one place are one vertex, which is what closes the mesh where a
   *  radius of half a side brings two corners together. */
  const vertex = (corner: number, a: number, b: number): number => {
    const steps = [a, b, segments - a - b];
    // Sines of evenly spaced angles: along a side of the patch (one step
    // count 0) these are a point of the unit circle at even angles, so the
    // patch meets the cylinder strips exactly; inside they need normalising.
    const direction = steps.map((step) =>
      // (Exactly 1 at the tip, where the flat face begins.)
      step === segments ? 1 : Math.sin((step / segments) * (Math.PI / 2)),
    );
    const length = Math.hypot(...direction);
    const normal: number[] = [];
    const position: number[] = [];
    for (let axis = 0; axis < 3; axis++) {
      const sign = corner & (1 << axis) ? 1 : -1;
      const component = (direction[axis] ?? 0) / length;
      // (`+ 0` so that -0 and 0 are one key.)
      normal.push(sign * component + 0);
      position.push(sign * ((inner[axis] ?? 0) + radius * component) + 0);
    }
    const key = position.join(",");
    const known = ids.get(key);
    if (known !== undefined) return known;
    const id = positions.length / 3;
    ids.set(key, id);
    positions.push(...position);
    normals.push(...normal);
    return id;
  };

  const indices: number[] = [];
  const point = (id: number, from: readonly number[]) =>
    new THREE.Vector3().fromArray(from, id * 3);

  /** One triangle, wound so that it faces the way its vertices' normals do,
   *  whichever corner of the box it is in. Nothing when two of its vertices
   *  are one. */
  const triangle = (i: number, j: number, k: number): void => {
    if (i === j || j === k || k === i) return;
    const origin = point(i, positions);
    const facing = point(j, positions)
      .sub(origin)
      .cross(point(k, positions).sub(origin));
    const outward = point(i, normals)
      .add(point(j, normals))
      .add(point(k, normals));
    if (facing.dot(outward) >= 0) indices.push(i, j, k);
    else indices.push(i, k, j);
  };
  const quad = (i: number, j: number, k: number, l: number): void => {
    triangle(i, j, k);
    triangle(i, k, l);
  };

  // The corners.
  for (let corner = 0; corner < 8; corner++) {
    for (let a = 0; a < segments; a++) {
      for (let b = 0; a + b < segments; b++) {
        triangle(
          vertex(corner, a, b),
          vertex(corner, a + 1, b),
          vertex(corner, a, b + 1),
        );
        if (a + b + 1 < segments)
          triangle(
            vertex(corner, a + 1, b),
            vertex(corner, a + 1, b + 1),
            vertex(corner, a, b + 1),
          );
      }
    }
  }

  // The edges: for each axis, the four pairs of corners that differ only
  // along it, joined along the sides of their patches that face each other
  // (the side with no step toward that axis).
  /** Corner-patch steps with none toward `axis` and `t` toward the next
   *  axis round. */
  const side = (axis: number, t: number): [number, number] => {
    const steps = [0, 0, 0];
    steps[(axis + 1) % 3] = t;
    steps[(axis + 2) % 3] = segments - t;
    return [steps[0] ?? 0, steps[1] ?? 0];
  };
  for (let axis = 0; axis < 3; axis++) {
    for (let corner = 0; corner < 8; corner++) {
      if (corner & (1 << axis)) continue;
      const far = corner | (1 << axis);
      for (let t = 0; t < segments; t++) {
        quad(
          vertex(corner, ...side(axis, t)),
          vertex(far, ...side(axis, t)),
          vertex(far, ...side(axis, t + 1)),
          vertex(corner, ...side(axis, t + 1)),
        );
      }
    }
  }

  // The faces: for each axis and each end of it, the tips (every step toward
  // that axis) of the four corners at that end, in order round the face.
  for (let axis = 0; axis < 3; axis++) {
    const tip: [number, number] = [
      axis === 0 ? segments : 0,
      axis === 1 ? segments : 0,
    ];
    const u = 1 << ((axis + 1) % 3);
    const v = 1 << ((axis + 2) % 3);
    for (const end of [0, 1 << axis]) {
      quad(
        vertex(end, ...tip),
        vertex(end | u, ...tip),
        vertex(end | u | v, ...tip),
        vertex(end | v, ...tip),
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  // CSG reads UVs even from an untextured shape.
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      new Float32Array((positions.length / 3) * 2),
      2,
    ),
  );
  geometry.setIndex(indices);
  return geometry;
}

/** How a box that a matrix was applied to lies: its three sides' scales and
 *  the rigid placement (a turn and a move) of the box so scaled. Nothing for
 *  a matrix that leaves the box no box: one that skews it (an uneven scale
 *  applied after a rotation) or flattens it. */
export function boxPlacement(
  matrix: THREE.Matrix4,
): { scale: [number, number, number]; rigid: THREE.Matrix4 } | undefined {
  // (Column by column: `extractBasis` answers the identity for a matrix
  // that flattens, which is the one to refuse.)
  const x = new THREE.Vector3().setFromMatrixColumn(matrix, 0);
  const y = new THREE.Vector3().setFromMatrixColumn(matrix, 1);
  const z = new THREE.Vector3().setFromMatrixColumn(matrix, 2);
  const axes = [x, y, z];
  const scale = axes.map((axis) => axis.length()) as [number, number, number];
  if (!scale.every((length) => Number.isFinite(length) && length > 0))
    return undefined;
  axes.forEach((axis, i) => axis.divideScalar(scale[i] ?? 1));
  const SQUARE = 1e-6;
  if (
    Math.abs(x.dot(y)) > SQUARE ||
    Math.abs(y.dot(z)) > SQUARE ||
    Math.abs(z.dot(x)) > SQUARE
  )
    return undefined;
  // A mirrored box is the same box: turn one side round rather than mirror
  // the mesh, which would turn its triangles inside out.
  if (x.clone().cross(y).dot(z) < 0) z.negate();
  const rigid = new THREE.Matrix4()
    .makeBasis(x, y, z)
    .setPosition(new THREE.Vector3().setFromMatrixPosition(matrix));
  return { scale, rigid };
}

/** The largest radius the four edges of a box of `size` that run along
 *  `axis` (0, 1, 2 for X, Y, Z) can be rounded with: half the shorter of the
 *  two sides across them. The side along them does not count. */
export function maxEdgeBevelRadius(size: Triple, axis: number): number {
  return (
    Math.min(
      Math.abs(size[(axis + 1) % 3] ?? 0),
      Math.abs(size[(axis + 2) % 3] ?? 0),
    ) / 2
  );
}

/** Whether `radius` fits the edges of a box of `size` that run along
 *  `axis`. */
export function edgeBevelRadiusFits(
  radius: number,
  size: Triple,
  axis: number,
): boolean {
  return radius <= maxEdgeBevelRadius(size, axis) * (1 + RADIUS_SLACK);
}

/** The most vertices `edgeRoundedBoxGeometry` makes. */
export function edgeRoundedBoxVertexBound(segments: number): number {
  return 16 * (segments + 1);
}

/** A box of `size` about the origin with the four edges that run along
 *  `axis` (0, 1, 2 for X, Y, Z) rounded to `radius`, a quarter turn drawn in
 *  `segments` steps (1 is a chamfer), and its other eight edges left sharp.
 *  Indexed, with normals and (empty) UVs. Its bounding box is `size`.
 *
 *  The solid is a rounded rectangle carried straight along the axis: four
 *  quarter cylinders, the four flat sides between them (where the radius
 *  leaves them any width), and two flat ends. Round the axis the normals turn
 *  with the rounding and are the flat sides' own where the two meet, so one
 *  vertex a place serves both and no seam shows. Each end meets the sides in
 *  a crease, as a cube's faces do: an end has vertices of its own, at the
 *  places of the sides' (one position written twice, so welded by position,
 *  exactly, the mesh is closed).
 *
 *  The caller has checked the arguments (`edgeBevelRadiusFits`, `segments` a
 *  whole number from 1 to `MAX_BEVEL_SEGMENTS`). With every flat side there
 *  are `16 * segments + 12` triangles. */
export function edgeRoundedBoxGeometry(
  size: Triple,
  radius: number,
  segments: number,
  axis: number,
): THREE.BufferGeometry {
  // U and V are the two axes after `axis`, in turn, so that U, V and the
  // axis are a right hand whichever axis it is.
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const innerHalf = (side: number): number => {
    const half = Math.abs(side) / 2 - radius;
    return half > Math.abs(side) * RADIUS_SLACK ? half : 0;
  };
  const innerU = innerHalf(size[u] ?? 0);
  const innerV = innerHalf(size[v] ?? 0);
  const halfLength = Math.abs(size[axis] ?? 0) / 2;

  // The outline, counter-clockwise seen from the axis's far end: a quarter
  // circle about each corner of the inner rectangle. A point at one place as
  // the one before (where the radius leaves a flat side no width) is that
  // point.
  const outline: { at: [number, number]; out: [number, number] }[] = [];
  const CENTRES = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ] as const;
  const same = (a: [number, number], b: [number, number] | undefined) =>
    b !== undefined && a[0] === b[0] && a[1] === b[1];
  CENTRES.forEach(([signU, signV], quarter) => {
    for (let step = 0; step <= segments; step++) {
      // (Exactly along an axis at each end, where the flat side begins.)
      const angle = (step / segments) * (Math.PI / 2);
      let out: [number, number] = [
        step === segments ? 0 : Math.cos(angle),
        step === 0 ? 0 : step === segments ? 1 : Math.sin(angle),
      ];
      for (let turn = 0; turn < quarter; turn++) out = [-out[1], out[0]];
      // (`+ 0` so that no component is -0.)
      out = [out[0] + 0, out[1] + 0];
      const point: [number, number] = [
        signU * innerU + radius * out[0] + 0,
        signV * innerV + radius * out[1] + 0,
      ];
      if (!same(point, outline[outline.length - 1]?.at))
        outline.push({ at: point, out });
    }
  });
  while (
    outline.length > 1 &&
    same(outline[0]?.at ?? [0, 0], outline.at(-1)?.at)
  )
    outline.pop();
  const count = outline.length;

  const positions: number[] = [];
  const normals: number[] = [];
  const push = (
    pointU: number,
    pointV: number,
    along: number,
    normalU: number,
    normalV: number,
    normalAlong: number,
  ): void => {
    const position = [0, 0, 0];
    const normal = [0, 0, 0];
    position[u] = pointU;
    position[v] = pointV;
    position[axis] = along;
    normal[u] = normalU;
    normal[v] = normalV;
    normal[axis] = normalAlong;
    positions.push(...position);
    normals.push(...normal);
  };
  // Four vertices an outline point: the side's at the near and the far end,
  // then the near and the far end's own.
  for (const { at: point, out } of outline) {
    push(point[0], point[1], -halfLength, out[0], out[1], 0);
    push(point[0], point[1], halfLength, out[0], out[1], 0);
    push(point[0], point[1], -halfLength, 0, 0, -1);
    push(point[0], point[1], halfLength, 0, 0, 1);
  }

  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const a = i * 4;
    const b = next * 4;
    indices.push(a, b, b + 1, a, b + 1, a + 1);
  }
  // The ends, each a fan (the outline is convex).
  for (let i = 1; i + 1 < count; i++) {
    indices.push(3, i * 4 + 3, (i + 1) * 4 + 3);
    indices.push(2, (i + 1) * 4 + 2, i * 4 + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  // CSG reads UVs even from an untextured shape.
  geometry.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      new Float32Array((positions.length / 3) * 2),
      2,
    ),
  );
  geometry.setIndex(indices);
  return geometry;
}
