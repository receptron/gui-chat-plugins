// `subdivision { levels n … loft { … } }`: the Catmull–Clark surface of a
// loft's control mesh. The rules on their own first (the points of a level,
// creases, boundaries, what is refused as not a manifold, the counts before
// anything is built, the normals), then how a loft's sections are aligned;
// then the block in a script: what it takes, what it refuses and why, that
// a `loft` on its own is drawn as it was, that a boolean and every export
// read the surface as a solid; and the sports car sample, edited.

import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  DEFAULT_SUBDIVISION_LEVELS,
  MAX_ALIGNMENT_WORK,
  MAX_SUBDIVISION_LEVELS,
  SubdivisionError,
  alignSections,
  alignmentWork,
  controlVolume,
  loftControlMesh,
  loftUv,
  subdivide,
  subdivisionGeometry,
  subdivisionSize,
  subdivisionTopology,
  turnedOver,
  type ControlMesh,
  type SubdivisionCrease,
  type SubdivisionPoint,
} from "../src/shapescript/subdivision";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  ShapeScriptLimitError,
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import {
  TOOL_DEFINITION,
  executePresentShapeScript,
  samples,
} from "../src/core/index";
import { at } from "../src/shapescript/at";

type Triple = [number, number, number];

/** A mesh of points and faces, a place to a vertex. */
const meshOf = (
  points: readonly Triple[],
  faces: number[][],
  creases: SubdivisionCrease[] = [],
): ControlMesh => ({ stride: 3, values: points.flat(), faces, creases });

/** The cube from -1 to 1, its faces out. */
const CUBE_POINTS: Triple[] = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];
const CUBE_FACES = [
  [3, 2, 1, 0],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
];
const CUBE_EDGES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];
const cube = (creases: SubdivisionCrease[] = []) =>
  meshOf(CUBE_POINTS, CUBE_FACES, creases);
const creased = (edges: [number, number][], sharpness = Infinity) =>
  edges.map(([a, b]) => ({ a, b, sharpness }));

const pointOf = (
  mesh: { stride: number; values: ArrayLike<number> },
  v: number,
): Triple => [
  at(mesh.values, v * mesh.stride),
  at(mesh.values, v * mesh.stride + 1),
  at(mesh.values, v * mesh.stride + 2),
];

const near = (
  actual: readonly number[],
  expected: readonly number[],
  tolerance = 1e-9,
) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - at(expected, i)) <= tolerance,
      `${actual.join(", ")} is not ${expected.join(", ")}`,
    ),
  );
};

/** A geometry's triangles as index triples of its vertices welded by
 *  position, exactly: a crease's two vertices are one place written twice. */
function welded(geometry: THREE.BufferGeometry): {
  triangles: Triple[];
  points: THREE.Vector3[];
} {
  const position = geometry.getAttribute("position");
  const ids = new Map<string, number>();
  const points: THREE.Vector3[] = [];
  const idOf = (i: number): number => {
    const point = new THREE.Vector3().fromBufferAttribute(position, i);
    const key = point.toArray().join(",");
    let id = ids.get(key);
    if (id === undefined) {
      id = points.length;
      ids.set(key, id);
      points.push(point);
    }
    return id;
  };
  const index = geometry.index;
  const corners = index?.count ?? position.count;
  const triangles: Triple[] = [];
  for (let i = 0; i < corners; i += 3)
    triangles.push(
      [0, 1, 2].map((j) => idOf(index ? index.getX(i + j) : i + j)) as Triple,
    );
  return { triangles, points };
}

/** What a surface is, by its welded triangles: edges not shared by exactly
 *  two triangles running opposite ways (with triangles of two corners at one
 *  place), the bodies it is in, and vertices − edges + faces. A closed
 *  surface with no hole through it is `{ open: 0, bodies: 1, euler: 2 }`. */
function surfaceOf(geometry: THREE.BufferGeometry): {
  open: number;
  bodies: number;
  euler: number;
} {
  const { triangles, points } = welded(geometry);
  const edges = new Map<string, number>();
  let open = 0;
  const parent = points.map((_, i) => i);
  const find = (i: number): number => {
    while (at(parent, i) !== i) i = at(parent, i);
    return i;
  };
  for (const triangle of triangles) {
    if (new Set(triangle).size < 3) open++;
    triangle.forEach((from, i) => {
      const to = at(triangle, (i + 1) % 3);
      const key = `${from}>${to}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
      parent[find(from)] = find(to);
    });
  }
  let undirected = 0;
  for (const [key, count] of edges) {
    const [from, to] = key.split(">");
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) open++;
    if (Number(from) < Number(to) || !edges.has(`${to}>${from}`)) undirected++;
  }
  return {
    open,
    bodies: new Set(points.map((_, i) => find(i))).size,
    euler: points.length - undirected + triangles.length,
  };
}

const CLOSED = { open: 0, bodies: 1, euler: 2 };

/** The volume a surface encloses; above 0 when its triangles face out. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  const { triangles, points } = welded(geometry);
  let volume = 0;
  for (const [a, b, c] of triangles)
    volume += at(points, a).dot(at(points, b).clone().cross(at(points, c))) / 6;
  return volume;
}

function boxOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox ?? new THREE.Box3();
}
const sizeOf = (geometry: THREE.BufferGeometry): number[] =>
  boxOf(geometry).getSize(new THREE.Vector3()).toArray();
const triangleCount = (geometry: THREE.BufferGeometry): number =>
  (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
/** The triangles a loft of `sections` rings of `points` points is drawn in
 *  at `levels` levels, from 1: two a quad, a quad a corner of each face of
 *  the level before. */
const drawnIn = (sections: number, points: number, levels: number): number =>
  2 * ((sections - 1) * points * 4 + 2 * points) * 4 ** (levels - 1);
const vertexCount = (geometry: THREE.BufferGeometry): number =>
  geometry.getAttribute("position").count;

/** Each vertex's place and normal. */
function verticesOf(
  geometry: THREE.BufferGeometry,
): { place: THREE.Vector3; normal: THREE.Vector3 }[] {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  return Array.from({ length: position.count }, (_, i) => ({
    place: new THREE.Vector3().fromBufferAttribute(position, i),
    normal: new THREE.Vector3().fromBufferAttribute(normal, i),
  }));
}

/** How far the surface's shading turns across one edge of a triangle, at
 *  the most, in degrees: the angle between the normals at its two ends.
 *  The two sides of a hard crease are two vertices, and are not compared. */
function sharpestTurn(geometry: THREE.BufferGeometry): number {
  const vertices = verticesOf(geometry);
  const index = geometry.index;
  let most = 0;
  for (let i = 0; i < (index?.count ?? 0); i += 3)
    for (let j = 0; j < 3; j++) {
      const a = at(vertices, index?.getX(i + j) ?? 0);
      const b = at(vertices, index?.getX(i + ((j + 1) % 3)) ?? 0);
      most = Math.max(most, a.normal.angleTo(b.normal));
    }
  return (most * 180) / Math.PI;
}

/** The least a vertex's normal has of the way its triangles face: above 0
 *  when every normal is on the outside of every triangle it shades. */
function leastFacing(geometry: THREE.BufferGeometry): number {
  const vertices = verticesOf(geometry);
  const index = geometry.index;
  let least = Infinity;
  for (let i = 0; i < (index?.count ?? 0); i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) =>
      at(vertices, index?.getX(i + j) ?? 0),
    ) as [(typeof vertices)[0], (typeof vertices)[0], (typeof vertices)[0]];
    const face = b.place
      .clone()
      .sub(a.place)
      .cross(c.place.clone().sub(a.place))
      .normalize();
    for (const corner of [a, b, c])
      least = Math.min(least, corner.normal.dot(face));
  }
  return least;
}

/** How far two geometries' welded points are apart: each of one's from the
 *  nearest of the other's, at the most. */
function apart(one: THREE.BufferGeometry, other: THREE.BufferGeometry): number {
  const a = welded(one).points;
  const b = welded(other).points;
  if (a.length !== b.length) return Infinity;
  let most = 0;
  for (const p of a)
    most = Math.max(most, Math.min(...b.map((q) => p.distanceTo(q))));
  return most;
}

describe("a level of Catmull–Clark", () => {
  it("puts a point on each face, edge and vertex of a cube", () => {
    const { values, faces, stride } = subdivide(cube(), 1);
    assert.equal(values.length / stride, 8 + 12 + 6);
    assert.equal(faces.length, 24);
    assert.ok(faces.every((face) => face.length === 4));
    const mesh = { values, stride };
    // A corner: a third of its faces' points and two thirds of its edges'
    // middles, over 3.
    near(pointOf(mesh, 6), [5 / 9, 5 / 9, 5 / 9]);
    near(pointOf(mesh, 0), [-5 / 9, -5 / 9, -5 / 9]);
    // An edge: the middle of its ends and its two faces' points. The first
    // edge met is 3–2, of the faces z = -1 and y = 1.
    near(pointOf(mesh, 8), [0, 0.75, -0.75]);
    // A face: its middle. The faces come last, in order.
    near(pointOf(mesh, 8 + 12), [0, 0, -1]);
    near(pointOf(mesh, 8 + 12 + 1), [0, 0, 1]);
  });

  it("keeps a closed surface closed, facing out and inside its control points", () => {
    let before = 8;
    for (let levels = 0; levels <= 4; levels++) {
      const geometry = subdivisionGeometry(subdivide(cube(), levels));
      assert.deepEqual(surfaceOf(geometry), CLOSED, `${levels}`);
      const volume = volumeOf(geometry);
      assert.ok(volume > 0 && volume <= before + 1e-9, `${levels}: ${volume}`);
      before = volume;
      const box = boxOf(geometry);
      assert.ok(box.max.x <= 1 && box.min.x >= -1);
      geometry.dispose();
    }
    // Toward the limit surface: rounder than the cube, and well inside it.
    assert.ok(before > 2.5 && before < 2.8, `${before}`);
  });

  it("takes faces of any number of sides, and makes quads of them", () => {
    // A prism of a pentagon: two faces of five sides.
    const ring = (z: number): Triple[] =>
      Array.from({ length: 5 }, (_, i): Triple => {
        const angle = (2 * Math.PI * i) / 5;
        return [Math.cos(angle), Math.sin(angle), z];
      });
    const control = loftControlMesh([ring(0), ring(1)]);
    assert.equal(control.faces.length, 5 + 2);
    const one = subdivide(control, 1);
    assert.equal(one.faces.length, 5 * 4 + 5 * 2);
    assert.ok(one.faces.every((face) => face.length === 4));
    const geometry = subdivisionGeometry(one);
    assert.deepEqual(surfaceOf(geometry), CLOSED);
    geometry.dispose();
  });

  it("carries a vertex's other numbers with its place", () => {
    const control: ControlMesh = {
      stride: 4,
      values: CUBE_POINTS.flatMap((point) => [...point, point[0] * 10]),
      faces: CUBE_FACES,
    };
    const { values, stride } = subdivide(control, 2);
    for (let v = 0; v < values.length / stride; v++)
      near([at(values, v * stride + 3)], [at(values, v * stride) * 10]);
  });

  it("takes a whole number of levels, up to the most", () => {
    for (const levels of [-1, 1.5, MAX_SUBDIVISION_LEVELS + 1, NaN])
      assert.throws(
        () => subdivide(cube(), levels),
        /takes a whole number of levels from 0 to 5/,
      );
    assert.equal(DEFAULT_SUBDIVISION_LEVELS, 2);
  });
});

describe("creases", () => {
  it("keep a cube a cube when every edge is sharp for good", () => {
    for (const levels of [1, 3]) {
      const geometry = subdivisionGeometry(
        subdivide(cube(creased(CUBE_EDGES)), levels),
      );
      assert.deepEqual(surfaceOf(geometry), CLOSED);
      near([volumeOf(geometry)], [8]);
      near(sizeOf(geometry), [2, 2, 2]);
      geometry.dispose();
    }
  });

  it("draw the crease's own curve where two sharp edges meet, and a corner where three do", () => {
    // The four edges of the top face: each of its corners has two.
    const top = creased(CUBE_EDGES.slice(4, 8));
    const one = subdivide(cube(top), 1);
    // (6 × itself + its two neighbours along the crease) / 8.
    near(pointOf(one, 6), [0.75, 0.75, 1]);
    // And the crease's edge points are the middles of its edges.
    const flat = subdivisionGeometry(subdivide(cube(top), 4));
    near([boxOf(flat).max.z], [1]);
    // The top's outline has gone toward its curve, the one a square's four
    // points draw (11/12 of the way out at the middle of a side, 2/3 at a
    // corner); it has not left z = 1.
    near([boxOf(flat).max.x], [11 / 12], 2e-3);
    near(pointOf(subdivide(cube(top), 4), 6), [2 / 3, 2 / 3, 1], 2e-3);
    flat.dispose();
    // One more sharp edge at a corner pins it.
    const pinned = subdivide(
      cube([...top, { a: 2, b: 6, sharpness: Infinity }]),
      3,
    );
    near(pointOf(pinned, 6), [1, 1, 1]);
    assert.ok(pointOf(pinned, 5)[0] < 0.75);
  });

  it("stay sharp for as many levels as their sharpness, then round", () => {
    const volume = (sharpness: number | undefined, levels = 4) => {
      const geometry = subdivisionGeometry(
        subdivide(
          cube(sharpness === undefined ? [] : creased(CUBE_EDGES, sharpness)),
          levels,
        ),
      );
      const result = volumeOf(geometry);
      geometry.dispose();
      return result;
    };
    const smooth = volume(undefined);
    assert.ok(volume(0.5) > smooth);
    assert.ok(volume(1) > volume(0.5));
    assert.ok(volume(1.5) > volume(1));
    assert.ok(volume(2) > volume(1.5));
    assert.ok(volume(3) > volume(2));
    assert.ok(volume(3) < 8);
    // Sharp for as many levels as are drawn is sharp.
    near([volume(4)], [8]);
    near([volume(1, 1)], [8]);
    // Half a level is half way between the two rules.
    const one = (sharpness: number | undefined) =>
      pointOf(
        subdivide(
          cube(sharpness === undefined ? [] : creased(CUBE_EDGES, sharpness)),
          1,
        ),
        8,
      );
    near(one(0.5), [0, (0.75 + 1) / 2, -(0.75 + 1) / 2]);
    near(one(undefined), [0, 0.75, -0.75]);
  });

  it("are refused where no face has the edge, or with no sharpness", () => {
    assert.throws(
      () => subdivide(cube([{ a: 0, b: 6, sharpness: 1 }]), 1),
      /has a crease between vertices 0 and 6, which no face has as an edge/,
    );
    for (const sharpness of [0, -1, NaN])
      assert.throws(
        () => subdivide(cube([{ a: 0, b: 1, sharpness }]), 1),
        /has a crease with a sharpness of .*: it is above 0/,
      );
  });
});

describe("boundaries", () => {
  /** A flat sheet of `n` by `n` squares in z = 0, a unit each. */
  const sheet = (n: number, lift = 0): ControlMesh => {
    const points: Triple[] = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++)
        points.push([i, j, i > 0 && i < n && j > 0 && j < n ? lift : 0]);
    const faces: number[][] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        faces.push([a, a + 1, a + n + 2, a + n + 1]);
      }
    return meshOf(points, faces);
  };

  it("are counted, and a closed surface has none", () => {
    assert.equal(subdivisionTopology(cube()).boundaryEdges, 0);
    assert.deepEqual(subdivisionTopology(sheet(2)), {
      vertices: 9,
      edges: 12,
      faces: 4,
      corners: 16,
      boundaryEdges: 8,
    });
  });

  it("keep their outline: the curve through the boundary's own points", () => {
    // Lifting the middle of the sheet moves no point of its edge.
    const flat = subdivide(sheet(3), 3);
    const lifted = subdivide(sheet(3, 5), 3);
    const count = flat.values.length / 3;
    // The vertices of an edge that only one face has.
    const uses = new Map<string, number>();
    for (const face of flat.faces)
      face.forEach((a, i) => {
        const b = at(face, (i + 1) % face.length);
        const key = `${Math.min(a, b)},${Math.max(a, b)}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      });
    const onEdge = new Set(
      [...uses]
        .filter(([, n]) => n === 1)
        .flatMap(([key]) => key.split(",").map(Number)),
    );
    assert.equal(onEdge.size, 4 * 3 * 8);
    for (const v of onEdge) near(pointOf(lifted, v), pointOf(flat, v));
    let highest = 0;
    for (let v = 0; v < count; v++)
      highest = Math.max(highest, pointOf(lifted, v)[2]);
    assert.ok(highest > 1);
    // A corner of the outline is rounded by the curve's own rule.
    near(pointOf(subdivide(sheet(3), 1), 0), [0.125, 0.125, 0]);
    // And a flat sheet stays flat.
    for (let v = 0; v < count; v++) near([pointOf(flat, v)[2]], [0]);
  });

  it("are shaded apart from nothing: an open surface is drawn, open", () => {
    const geometry = subdivisionGeometry(subdivide(sheet(2), 2));
    assert.equal(triangleCount(geometry), 4 * 16 * 2);
    assert.equal(surfaceOf(geometry).open, 8 * 4);
    for (const { normal } of verticesOf(geometry))
      near(normal.toArray(), [0, 0, 1]);
    geometry.dispose();
  });
});

describe("what is not a manifold", () => {
  const refused = (mesh: ControlMesh, why: RegExp) => {
    assert.throws(
      () => subdivisionTopology(mesh),
      (error: unknown) =>
        error instanceof SubdivisionError && why.test(error.message),
    );
    assert.throws(() => subdivide(mesh, 1), why);
  };

  it("an edge of three faces", () => {
    // Three squares on the edge 0–1: a book of three pages.
    refused(
      meshOf(
        [
          [0, 0, 0],
          [0, 0, 1],
          [1, 0, 0],
          [1, 0, 1],
          [0, 1, 0],
          [0, 1, 1],
          [-1, 0, 0],
          [-1, 0, 1],
        ],
        [
          [0, 1, 3, 2],
          [1, 0, 4, 5],
          [0, 1, 7, 6],
        ],
      ),
      /is not a manifold: the edge between vertices 0 and 1 is shared by three faces or more/,
    );
  });

  it("two faces that face opposite ways", () => {
    const faces = CUBE_FACES.map((face, f) =>
      f === 1 ? [...face].reverse() : face,
    );
    refused(
      meshOf(CUBE_POINTS, faces),
      /is not a manifold: the two faces at the edge between vertices \d and \d face opposite ways/,
    );
  });

  it("two sheets that meet at a point", () => {
    // Two squares with one corner in common.
    refused(
      meshOf(
        [
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
          [-1, 0, 0],
          [-1, -1, 0],
          [0, -1, 0],
        ],
        [
          [0, 1, 2, 3],
          [0, 4, 5, 6],
        ],
      ),
      /is not a manifold: the faces at vertex 0 are not one fan/,
    );
  });

  it("a face that is not one, and a vertex of none", () => {
    refused(
      meshOf(CUBE_POINTS, [...CUBE_FACES, [0, 1]]),
      /has a face of 2 vertices \(face 6\)/,
    );
    refused(
      meshOf(CUBE_POINTS, [[0, 1, 2, 1]]),
      /is not a manifold: face 0 names a vertex twice/,
    );
    refused(
      meshOf(CUBE_POINTS, [[0, 1, 2, 8]]),
      /has a face that names vertex 8 \(face 0\), and there are 8/,
    );
    refused(
      meshOf([...CUBE_POINTS, [5, 5, 5]], CUBE_FACES),
      /has a vertex of no face \(vertex 8\)/,
    );
  });
});

describe("what a surface comes to, before it is built", () => {
  it("is the faces, the triangles and no fewer than the vertices drawn", () => {
    const ring = (z: number, n: number): Triple[] =>
      Array.from({ length: n }, (_, i): Triple => {
        const angle = (2 * Math.PI * i) / n;
        return [Math.cos(angle), Math.sin(angle), z];
      });
    for (const [control, hard] of [
      [cube(), 0],
      [cube(creased(CUBE_EDGES)), 12],
      [loftControlMesh([ring(0, 7), ring(1, 7), ring(3, 7)]), 0],
      [
        loftControlMesh(
          [ring(0, 6), ring(1, 6)],
          [
            { along: "section", index: 0, sharpness: Infinity },
            { along: "rail", index: 2, sharpness: Infinity },
          ],
        ),
        6 + 1,
      ],
    ] as const) {
      const topology = subdivisionTopology(control);
      for (let levels = 0; levels <= 3; levels++) {
        const size = subdivisionSize(topology, levels, hard);
        const drawn = subdivide(control, levels);
        assert.equal(size.faces, drawn.faces.length);
        const geometry = subdivisionGeometry(drawn);
        assert.equal(size.triangles, triangleCount(geometry));
        assert.ok(size.vertices >= vertexCount(geometry));
        assert.ok(size.vertices <= vertexCount(geometry) * 2);
        geometry.dispose();
      }
    }
    // Four times the faces a level, from the first.
    const topology = subdivisionTopology(cube());
    assert.equal(subdivisionSize(topology, 1).faces, 24);
    assert.equal(subdivisionSize(topology, 5).triangles, 2 * 24 * 4 ** 4);
  });
});

describe("the normals of a surface", () => {
  it("are of length 1, face out, and turn a little from vertex to vertex", () => {
    const geometry = subdivisionGeometry(subdivide(cube(), 4));
    for (const { place, normal } of verticesOf(geometry)) {
      near([normal.length()], [1], 1e-6);
      // Nearly a ball: a normal is nearly the way out from the middle.
      assert.ok(normal.dot(place.clone().normalize()) > 0.97);
    }
    assert.ok(leastFacing(geometry) > 0.98);
    assert.ok(sharpestTurn(geometry) < 10, `${sharpestTurn(geometry)}`);
    // One vertex a place: nothing is split on a smooth surface. Of quads,
    // that is two more vertices than faces.
    assert.equal(vertexCount(geometry), welded(geometry).points.length);
    assert.equal(vertexCount(geometry), 24 * 4 ** 3 + 2);
    geometry.dispose();
  });

  it("are apart on the two sides of a crease that is sharp for good", () => {
    const box = subdivisionGeometry(subdivide(cube(creased(CUBE_EDGES)), 2));
    // Each face its own vertices, and its own normal.
    assert.equal(vertexCount(box), 6 * 25);
    for (const { normal } of verticesOf(box))
      near([Math.max(...normal.toArray().map(Math.abs))], [1], 1e-6);
    assert.equal(sharpestTurn(box), 0);
    box.dispose();

    // The top's rim only: the top is flat and shaded flat, the rest smooth.
    const lidded = subdivisionGeometry(
      subdivide(cube(creased(CUBE_EDGES.slice(4, 8))), 3),
    );
    const top = verticesOf(lidded).filter(
      ({ normal }) => Math.abs(normal.z - 1) < 1e-6,
    );
    assert.equal(top.length, 9 * 9);
    for (const { place } of top) near([place.z], [1]);
    // The rim's places are written twice: once for the top, once below.
    assert.equal(vertexCount(lidded) - welded(lidded).points.length, 4 * 8);
    assert.deepEqual(surfaceOf(lidded), CLOSED);
    lidded.dispose();
  });

  it("are one across a crease that has rounded", () => {
    const geometry = subdivisionGeometry(
      subdivide(cube(creased(CUBE_EDGES, 1)), 3),
    );
    assert.equal(vertexCount(geometry), welded(geometry).points.length);
    // And apart while a level of it is left.
    const still = subdivisionGeometry(
      subdivide(cube(creased(CUBE_EDGES, 3)), 2),
    );
    assert.equal(vertexCount(still), 6 * 25);
    geometry.dispose();
    still.dispose();
  });
});

describe("aligning a loft's sections", () => {
  const square = (z: number, size = 1): SubdivisionPoint[] => [
    [-size, -size, z],
    [size, -size, z],
    [size, size, z],
    [-size, size, z],
  ];
  const turned = <T>(ring: T[], start: number): T[] =>
    ring.map((_, i) => at(ring, (i + start) % ring.length));
  const over = <T>(ring: T[]): T[] => [at(ring, 0), ...ring.slice(1).reverse()];

  it("leaves sections that go together as they are", () => {
    const sections = [square(0), square(1, 2), square(3, 0.5)];
    const aligned = alignSections(sections);
    assert.deepEqual(aligned.sections, sections);
    assert.deepEqual(aligned.changes, [
      { reversed: false, start: 0 },
      { reversed: false, start: 0 },
      { reversed: false, start: 0 },
    ]);
  });

  it("starts each section where the one before does, whichever way it is wound", () => {
    const sections = [square(0), square(1, 2), square(3, 0.5), square(4)];
    for (let start = 0; start < 4; start++)
      for (const flip of [false, true]) {
        const written = [
          at(sections, 0),
          flip
            ? over(turned(at(sections, 1), start))
            : turned(at(sections, 1), start),
          at(sections, 2),
          turned(over(at(sections, 3)), start),
        ];
        const aligned = alignSections(written);
        assert.deepEqual(aligned.sections, sections, `${start} ${flip}`);
        assert.equal(at(aligned.changes, 1).reversed, flip);
        assert.equal(at(aligned.changes, 3).reversed, true);
      }
    // The start it names is the section's own point, as written.
    const { changes } = alignSections([square(0), turned(square(1), 3)]);
    assert.deepEqual(changes[1], { reversed: false, start: 1 });
  });

  it("is not fooled by a section that is elsewhere, small, or tilted", () => {
    const moved = square(5, 0.1).map(([x, y, z]): SubdivisionPoint => [
      x + 40,
      y * 0.5 - 7,
      z + x * 0.5,
    ]);
    const aligned = alignSections([square(0), turned(moved, 2)]);
    assert.deepEqual(aligned.sections[1], moved);
  });

  it("keeps a turn the script drew, up to half a step", () => {
    const spun = (angle: number): SubdivisionPoint[] =>
      square(1).map(([x, y, z]) => [
        x * Math.cos(angle) - y * Math.sin(angle),
        x * Math.sin(angle) + y * Math.cos(angle),
        z,
      ]);
    // A square's step is a quarter turn: 40° stays, 50° is the next corner.
    assert.equal(at(alignSections([square(0), spun(0.7)]).changes, 1).start, 0);
    assert.equal(
      at(alignSections([square(0), spun(-0.7)]).changes, 1).start,
      0,
    );
    assert.equal(at(alignSections([square(0), spun(0.9)]).changes, 1).start, 3);
    // Exactly half a step is as near either way: as written.
    assert.equal(
      at(alignSections([square(0), spun(Math.PI / 4)]).changes, 1).start,
      0,
    );
  });

  it("makes the control mesh a loft is: its rings, quads between, an end each", () => {
    const control = loftControlMesh([square(0), square(1), square(2)]);
    assert.deepEqual(subdivisionTopology(control), {
      vertices: 12,
      edges: 4 * 3 + 4 * 2,
      faces: 8 + 2,
      corners: 8 * 4 + 2 * 4,
      boundaryEdges: 0,
    });
    assert.ok(controlVolume(control) > 0);
    near([controlVolume(control) / 6], [8]);
    near([controlVolume(turnedOver(control)) / 6], [-8]);
    // Round the ring and along the loft, each from 0 to 1.
    const uv = (v: number) =>
      loftUv(Array.from(control.values).slice(v * 6 + 3, v * 6 + 6));
    near(uv(0), [0, 0]);
    near(uv(1), [0.25, 0]);
    near(uv(3), [0.75, 0]);
    near(uv(4 + 2), [0.5, 0.5]);
    near(uv(8), [0, 1]);
  });
});

/** The script's meshes, with world matrices resolved, and what the
 *  conversion said. */
function build<T>(
  script: string,
  check: (meshes: THREE.Mesh[], warnings: string[]) => T,
  options: ConversionOptions = {},
): T {
  const group = astToThreeJS(parseShapeScript(script), options);
  try {
    group.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return check(meshes, sceneInfoOf(group).warnings);
  } finally {
    disposeObject3D(group);
  }
}

/** The one mesh a script draws, in world space. */
function solid<T>(
  script: string,
  check: (world: THREE.BufferGeometry, mesh: THREE.Mesh) => T,
  options: ConversionOptions = {},
) {
  return build(
    script,
    (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(meshes.length, 1);
      const mesh = at(meshes, 0);
      const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      try {
        return check(world, mesh);
      } finally {
        world.dispose();
      }
    },
    options,
  );
}

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

const lines = (...each: string[]) => each.join("\n");
const inset = (text: string) => text.replace(/\n/g, "\n ");

/** A closed `path` through `points`, at `z` along the loft. */
const path = (z: number, points: [number, number][]) =>
  lines(
    "path {",
    ` position 0 0 ${z}`,
    ...[...points, at(points, 0)].map(([x, y]) => ` point ${x} ${y}`),
    "}",
  );
const CORNERS = (size = 1): [number, number][] => [
  [-size, -size],
  [size, -size],
  [size, size],
  [-size, size],
];
const square = (z: number, size = 1) => path(z, CORNERS(size));
const loft = (...sections: string[]) =>
  lines("loft {", ...sections.map((section) => ` ${inset(section)}`), "}");
/** `subdivision { <options> <the loft> }`. */
const subdivision = (options: string[], ...sections: string[]) =>
  lines(
    "subdivision {",
    ...options.map((option) => ` ${option}`),
    ` ${inset(loft(...sections))}`,
    "}",
  );

const BOX = [square(-1), square(1)];

describe("subdivision in a script", () => {
  it("draws the loft's sections as a smooth, closed surface", () => {
    solid(subdivision([], ...BOX), (world) => {
      assert.deepEqual(surfaceOf(world), CLOSED);
      // Two levels unless it says: 4 sides and 2 ends of 4 quads, ×4, ×2.
      assert.equal(triangleCount(world), (4 + 2) * 4 * 4 * 2);
      const volume = volumeOf(world);
      assert.ok(volume > 4 && volume < 8, `${volume}`);
      // Flat ends where the sections are; the sides drawn in from the cage.
      near([boxOf(world).min.z, boxOf(world).max.z], [-1, 1], 1e-6);
      assert.ok(boxOf(world).max.x < 0.95);
      assert.ok(leastFacing(world) > 0.5);
    });
    // It is the kernel's surface of the loft's control mesh.
    const corners = (z: number) =>
      CORNERS().map(([x, y]): SubdivisionPoint => [x, y, z]);
    const expected = subdivisionGeometry(
      subdivide(
        loftControlMesh(
          [corners(-1), corners(1)],
          [
            { along: "section", index: 0, sharpness: Infinity },
            { along: "section", index: 1, sharpness: Infinity },
          ],
        ),
        3,
      ),
    );
    solid(subdivision(["levels 3"], ...BOX), (world) => {
      assert.equal(vertexCount(world), vertexCount(expected));
      assert.ok(apart(world, expected) < 1e-6);
    });
    expected.dispose();
  });

  it("is divided `levels` times: none is the loft itself", () => {
    const triangles = (levels: number) =>
      solid(subdivision([`levels ${levels}`], ...BOX), triangleCount);
    assert.equal(triangles(0), 12);
    assert.equal(triangles(1), 24 * 2);
    assert.equal(triangles(4), 24 * 64 * 2);
    solid(subdivision(["levels 0"], ...BOX), (world) => {
      near([volumeOf(world)], [8], 1e-6);
      solid(loft(...BOX), (plain) => assert.ok(apart(world, plain) < 1e-6));
    });
    // An expression, read in the scope the block is written in.
    assert.equal(
      solid(
        `define n 1\n${subdivision(["levels n + 1"], ...BOX)}`,
        triangleCount,
      ),
      triangles(2),
    );
  });

  it("aligns the sections: where one starts, and its winding, change nothing", () => {
    const sections = (start: number, flip: boolean) => {
      const turned = CORNERS(2).map((_, i) => at(CORNERS(2), (i + start) % 4));
      return [
        square(-1),
        path(0, flip ? [...turned].reverse() : turned),
        square(1),
      ];
    };
    solid(subdivision(["levels 3"], ...sections(0, false)), (straight) => {
      assert.deepEqual(surfaceOf(straight), CLOSED);
      for (let start = 0; start < 4; start++)
        for (const flip of [false, true])
          solid(subdivision(["levels 3"], ...sections(start, flip)), (world) =>
            assert.ok(apart(world, straight) < 1e-6, `${start} ${flip}`),
          );
    });
    // And at no levels it is the loft with its sections aligned: the full
    // box, where the loft of the same sections is twisted.
    const twisted = [
      square(-1),
      path(
        1,
        CORNERS().map((_, i) => at(CORNERS(), (i + 1) % 4)),
      ),
    ];
    solid(subdivision(["levels 0"], ...twisted), (world) =>
      near([volumeOf(world)], [8], 1e-6),
    );
  });

  it("leaves a `loft` on its own as it was: twisted where its sections are", () => {
    const turned = CORNERS().map((_, i) => at(CORNERS(), (i + 1) % 4));
    // A quarter turn between the two squares: the sides fold in.
    solid(loft(square(-1), path(1, turned)), (world) => {
      assert.equal(triangleCount(world), 12);
      assert.equal(vertexCount(world), 8);
      assert.ok(volumeOf(world) < 6, `${volumeOf(world)}`);
    });
    // And sections of different numbers of points are still resampled.
    solid("loft {\n square\n translate 0 0 2\n circle\n}", (world) => {
      assert.equal(vertexCount(world), 64);
      assert.deepEqual(surfaceOf(world), CLOSED);
    });
  });

  it("keeps its ends flat, or rounds them with `ends round`", () => {
    for (const options of [[], ["ends flat"]])
      solid(subdivision(["levels 3", ...options], ...BOX), (world) => {
        near([boxOf(world).min.z, boxOf(world).max.z], [-1, 1], 1e-6);
        // Each end is flat, and shaded flat: 9 × 9 vertices facing along z.
        for (const way of [-1, 1]) {
          const end = verticesOf(world).filter(
            ({ normal }) => Math.abs(normal.z - way) < 1e-6,
          );
          assert.equal(end.length, 81);
          for (const { place } of end) near([place.z], [way], 1e-6);
        }
        assert.deepEqual(surfaceOf(world), CLOSED);
      });
    solid(subdivision(["levels 3", "ends round"], ...BOX), (world) => {
      assert.ok(boxOf(world).max.z < 0.9);
      assert.deepEqual(surfaceOf(world), CLOSED);
      // Nothing is split, and the shading turns a little at a time.
      assert.equal(vertexCount(world), welded(world).points.length);
      assert.ok(sharpestTurn(world) < 20, `${sharpestTurn(world)}`);
      assert.ok(leastFacing(world) > 0.9);
    });
  });

  it("creases a rail or a section, for good or for some levels", () => {
    const volume = (...options: string[]) =>
      solid(
        subdivision(
          ["levels 3", "ends round", ...options],
          square(-1),
          square(0),
          square(1),
        ),
        (world) => {
          assert.deepEqual(surfaceOf(world), CLOSED);
          return volumeOf(world);
        },
      );
    const smooth = volume();
    assert.ok(volume("crease rail 1") > smooth);
    assert.ok(volume("crease rail 1 2 3 4") > volume("crease rail 1"));
    near([volume("crease rail (1 2)")], [volume("crease rail 1 2")], 1e-9);
    near(
      [volume("crease rail 1", "crease rail 2")],
      [volume("crease rails 1 2")],
      1e-9,
    );
    // A crease round a section is a ridge where the loft turns there.
    const ridge = (...options: string[]) =>
      solid(
        subdivision(
          ["levels 3", ...options],
          square(-1),
          square(0, 2),
          square(1),
        ),
        (world) => ({
          volume: volumeOf(world),
          split: vertexCount(world) - welded(world).points.length,
          widest: boxOf(world).max.x,
        }),
      );
    assert.ok(ridge("crease section 2").widest > ridge().widest + 0.1);
    assert.ok(ridge("crease section 2").volume > ridge().volume);
    // Shaded apart along it: its 32 places written twice, with the ends'.
    assert.equal(ridge("crease section 2").split - ridge().split, 32);
    assert.ok(
      volume("crease rail 1 sharpness 1") < volume("crease rail 1 sharpness 2"),
    );
    assert.ok(volume("crease rail 1 sharpness 2") < volume("crease rail 1"));
    near(
      [volume("crease rail 1 sharpness 3")],
      [volume("crease rail 1")],
      1e-9,
    );
    // `ends flat` is a crease round the first section and the last.
    near(
      [volume("crease sections 1 3")],
      [
        solid(
          subdivision(["levels 3"], square(-1), square(0), square(1)),
          volumeOf,
        ),
      ],
      1e-9,
    );
    // Every rail and every section sharp is the loft, whatever the levels.
    near([volume("crease rail 1 2 3 4", "crease section 1 3")], [8], 1e-6);
  });

  it("numbers a rail by the first section's points as written, whatever the outline's start", () => {
    // Flat ends and one rail: where they meet is a corner, which stays.
    const cornerAt = (first: [number, number][], rail: number) =>
      solid(
        subdivision(
          ["levels 3", `crease rail ${rail}`],
          path(-1, first),
          square(1),
        ),
        (world) =>
          welded(world)
            .points.filter(
              (point) =>
                Math.abs(point.z + 1) < 1e-6 &&
                Math.abs(Math.abs(point.x) - 1) < 1e-6 &&
                Math.abs(Math.abs(point.y) - 1) < 1e-6,
            )
            .map((point) => [point.x, point.y]),
      );
    for (let start = 0; start < 4; start++)
      for (const flip of [false, true]) {
        const turned = CORNERS().map((_, i) => at(CORNERS(), (i + start) % 4));
        const written = flip
          ? [at(turned, 0), ...turned.slice(1).reverse()]
          : turned;
        for (const rail of [1, 2, 4])
          assert.deepEqual(
            cornerAt(written, rail),
            [at(written, rail - 1)],
            `${start} ${flip} ${rail}`,
          );
      }
    // The sharp line runs the length of the loft: a corner at its far end.
    solid(subdivision(["levels 3", "crease rail 3"], ...BOX), (world) =>
      assert.equal(
        welded(world).points.filter((point) => point.x === 1 && point.y === 1)
          .length,
        8 + 1,
      ),
    );
  });

  it("is placed as its loft is, and by what it is written in", () => {
    const placed = lines(
      "subdivision {",
      " levels 2",
      " loft {",
      "  position 3 0 0",
      "  orientation 0 0 0.5",
      "  size 1 2 3",
      `  ${inset(inset(square(-1)))}`,
      `  ${inset(inset(square(1)))}`,
      " }",
      "}",
    );
    solid(placed, (world) => {
      assert.deepEqual(surfaceOf(world), CLOSED);
      const box = boxOf(world);
      // Its length (z, three times over) is turned to y; its ends are flat.
      near([box.min.y, box.max.y], [-3, 3], 1e-5);
      near([(box.min.x + box.max.x) / 2], [3], 1e-5);
      assert.ok(volumeOf(world) > 0);
    });
    solid(`translate 0 5 0\nscale 2\n${subdivision([], ...BOX)}`, (world) =>
      near([boxOf(world).min.z, boxOf(world).max.z], [-2, 2], 1e-5),
    );
    // Whichever way the sections run or are wound, and under a mirror of
    // the loft's own, it faces out.
    for (const script of [
      subdivision([], square(1), square(-1)),
      `subdivision {\n loft {\n  size -1 1 1\n  ${inset(inset(square(-1)))}\n  ${inset(inset(square(1)))}\n }\n}`,
      subdivision(
        [],
        path(-1, [...CORNERS()].reverse()),
        path(1, [...CORNERS()].reverse()),
      ),
    ])
      solid(script, (world) => {
        assert.deepEqual(surfaceOf(world), CLOSED);
        assert.ok(volumeOf(world) > 4, script);
        assert.ok(leastFacing(world) > 0.5, script);
      });
  });

  it("takes the loft's material, and is a value like any shape", () => {
    const named = lines(
      "subdivision {",
      " loft {",
      "  color 1 0 0",
      "  roughness 0.25",
      `  ${inset(inset(square(-1)))}`,
      `  ${inset(inset(square(1)))}`,
      " }",
      "}",
    );
    solid(named, (_world, mesh) => {
      const material = mesh.material as THREE.MeshStandardMaterial;
      assert.deepEqual(material.color.toArray(), [1, 0, 0]);
      assert.equal(material.roughness, 0.25);
      assert.ok(mesh.geometry.hasAttribute("uv"));
      assert.ok(mesh.geometry.hasAttribute("normal"));
    });
    // A colour set in the block before the loft is the loft's too.
    solid(
      `subdivision {\n color 0 0 1\n ${inset(loft(...BOX))}\n}`,
      (_world, mesh) =>
        assert.deepEqual(
          (mesh.material as THREE.MeshStandardMaterial).color.toArray(),
          [0, 0, 1],
        ),
    );
    build(
      `define body ${subdivision(["levels 1"], ...BOX)}\nbody\nbody {\n position 5 0 0\n}`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        assert.equal(triangleCount(at(meshes, 1).geometry), 48);
      },
    );
  });

  it("takes sections that are not written as paths: primitives, values, open paths", () => {
    solid(
      "subdivision {\n levels 1\n loft {\n  detail 8\n  circle\n  translate 0 0 1\n  circle\n }\n}",
      (world) => {
        assert.deepEqual(surfaceOf(world), CLOSED);
        assert.equal(triangleCount(world), (8 * 4 + 8 * 2) * 2);
      },
    );
    solid(
      "define ring(z w) {\n path {\n  position 0 0 z\n  point -w -1\n  point w -1\n  point w 1\n  point -w 1\n  point -w -1\n }\n}\nsubdivision {\n loft {\n  ring(0 1)\n  ring(1 2)\n  ring(2 1)\n }\n}",
      (world) => assert.deepEqual(surfaceOf(world), CLOSED),
    );
    // An open path is closed, as a loft closes it.
    const open = (z: number) =>
      `path {\n position 0 0 ${z}\n point -1 -1\n point 1 -1\n point 1 1\n point -1 1\n}`;
    solid(subdivision(["levels 3"], open(-1), open(1)), (world) =>
      solid(subdivision(["levels 3"], ...BOX), (closed) =>
        assert.ok(apart(world, closed) < 1e-6),
      ),
    );
    // A curved point is the points it is drawn through.
    solid(
      subdivision(
        ["levels 1"],
        "path {\n point -1 0\n curve 0 -1\n point 1 0\n curve 0 1\n point -1 0\n}",
        "path {\n position 0 0 2\n point -1 0\n curve 0 -1\n point 1 0\n curve 0 1\n point -1 0\n}",
      ),
      (world) => assert.deepEqual(surfaceOf(world), CLOSED),
    );
  });

  it("warns and draws at the most, over the most levels", () => {
    build(subdivision(["levels 9"], ...BOX), (meshes, warnings) => {
      assert.deepEqual(warnings, [
        "`subdivision` (line 1) was drawn at 5 levels, the most a subdivision has, not the 9 it asked for",
      ]);
      assert.equal(triangleCount(at(meshes, 0).geometry), 24 * 4 ** 4 * 2);
    });
  });
});

describe("the examples that document subdivision", () => {
  /** The first `subdivision { … }` in `text`, to its closing brace. */
  const exampleIn = (text: string): string => {
    const start = text.indexOf("subdivision {\n");
    assert.ok(start !== -1);
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === "{") depth++;
      if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
    }
    throw new Error("The example's block is not closed");
  };

  it("draw closed, smooth bodies: the tool's prompt and the README", () => {
    const prompt = exampleIn(
      TOOL_DEFINITION.parameters.properties.script.description,
    );
    const readme = exampleIn(
      readFileSync(new URL("../README.md", import.meta.url), "utf8"),
    );
    assert.notEqual(prompt, readme);
    for (const script of [prompt, readme])
      solid(script, (world) => {
        assert.deepEqual(surfaceOf(world), CLOSED, script);
        assert.equal(triangleCount(world), drawnIn(3, 5, 3));
        near([boxOf(world).min.x], [-boxOf(world).max.x], 1e-6);
        assert.ok(volumeOf(world) > 1);
        assert.ok(leastFacing(world) > 0.3, `${leastFacing(world)}`);
      });
  });
});

describe("what subdivision refuses", () => {
  it("a block that does not build one loft", () => {
    refused(
      "subdivision {\n levels 2\n}",
      /`subdivision` \(line 1\) smooths one `loft`, and its block built nothing/,
    );
    refused(
      `subdivision {\n ${inset(loft(...BOX))}\n ${inset(loft(...BOX))}\n}`,
      /`subdivision` \(line 1\) smooths one `loft`, and its block built 2 shapes/,
    );
    for (const other of [
      "cube",
      "extrude {\n  square\n }",
      `difference {\n  ${inset(inset(loft(...BOX)))}\n  sphere\n }`,
    ])
      refused(
        `subdivision {\n ${other}\n}`,
        /`subdivision` \(line 1\) smooths a `loft` only, for now — its block built another shape/,
      );
    refused(
      `define hull ${loft(...BOX)}\n\nsubdivision {\n hull\n}`,
      /`subdivision` \(line \d+\) smooths a `loft` only, for now/,
    );
  });

  it("sections of different numbers of points", () => {
    refused(
      "subdivision {\n loft {\n  square\n  translate 0 0 2\n  circle\n }\n}",
      /`subdivision` \(line 1\) needs every section of its loft to have the same number of points, and section 1 has 4 where section 2 has 32 — they are the surface's control points, joined one to one from section to section: write each section as a `path` of as many points/,
    );
  });

  it("levels that are not a whole number from 0", () => {
    for (const levels of ["2.5", "-1"])
      refused(
        subdivision([`levels ${levels}`], ...BOX),
        /`subdivision` \(line 1\) needs `levels` to be a whole number from 0 to 5, not/,
      );
  });

  it("a crease of a rail or a section there is not, or of no sharpness", () => {
    refused(
      subdivision(["crease rail 5"], ...BOX),
      /`subdivision` \(line 1\) has a `crease rail` \(line 2\) that names rail 5, and its loft's sections have 4 points: rails are numbered 1 to 4, by the points of the first section in order/,
    );
    refused(
      subdivision(["crease section 0"], ...BOX),
      /has a `crease section` \(line 2\) that names section 0, and its loft has 2: sections are numbered 1 to 2, in the order written/,
    );
    refused(subdivision(["crease rail 1.5"], ...BOX), /that names rail 1\.5/);
    refused(
      subdivision(["crease rail 1 sharpness 0"], ...BOX),
      /has a `crease rail` \(line 2\) with a `sharpness` of 0 — it is above 0/,
    );
  });

  it("a loft whose sections enclose nothing", () => {
    refused(subdivision([], square(0), square(0)), /enclose no volume/);
  });

  it("lines it cannot read, where they are", () => {
    const parse =
      (...options: string[]) =>
      () =>
        parseShapeScript(subdivision(options, ...BOX));
    assert.throws(
      parse("levels 1", "levels 2"),
      /`subdivision` takes one `levels`/,
    );
    assert.throws(
      parse("levels"),
      /`levels` needs a whole number — `levels 2`/,
    );
    assert.throws(
      parse("ends flat", "ends round"),
      /`subdivision` takes one `ends`/,
    );
    assert.throws(
      parse("ends open"),
      /`subdivision` needs `ends` to say how the loft's two ends are drawn — `ends flat` .* or `ends round`/,
    );
    assert.throws(
      parse("crease 3"),
      /A `subdivision`'s `crease` names what it runs along — `crease rail 3` .* or `crease section 2`/,
    );
    assert.throws(
      parse("crease rail"),
      /A `subdivision`'s `crease rail` needs the number of a rail, from 1 — `crease rail 1`/,
    );
    assert.throws(
      parse("crease section sharpness 2"),
      /`crease section` needs the number of a section/,
    );
    assert.throws(
      parse("crease rail 1 sharpness"),
      /`sharpness` needs a number above 0 — `sharpness 2`/,
    );
    assert.throws(
      parse("levels 2 ends round"),
      /Unexpected `ends` after a statement/,
    );
  });

  it("more triangles or vertices than are drawn, before any is made", () => {
    // Three rings of 256 points: 1,310,720 triangles at 5 levels.
    const rings =
      "detail 256\n  circle\n  translate 0 0 1\n  circle\n  translate 0 0 1\n  circle";
    const started = Date.now();
    assert.throws(
      () =>
        build(
          `subdivision {\n levels 5\n loft {\n  ${rings}\n }\n}`,
          () => undefined,
        ),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        /`subdivision` \(line 1\) is more than is drawn: 3 sections of 256 points at `levels` 5 are 1310720 triangles and up to 688130 vertices, and the most is 1000000 triangles — `levels` 4 fits/.test(
          error.message,
        ),
    );
    assert.ok(Date.now() - started < 1000);
    assert.throws(
      () =>
        build(subdivision(["levels 4"], ...BOX), () => undefined, {
          maxVertices: 500,
        }),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        /`subdivision` \(line 1\) is more than is drawn: 2 sections of 4 points at `levels` 4 are 3072 triangles and up to 1794 vertices, and the most is 500 vertices in all, of which 492 are left — `levels` 2 fits/.test(
          error.message,
        ),
    );
  });

  it("more points than are aligned, before a start is tried, at any levels", () => {
    // Two rings of 30,000 points: 900,000,000 comparisons to align them.
    const ring = `path {\n${Array.from({ length: 30000 }, (_, i) => {
      const a = (i / 30000) * 2 * Math.PI;
      return `point ${Math.cos(a)} ${Math.sin(a)}`;
    }).join("\n")}\n}`;
    assert.equal(alignmentWork(2, 30000), 900_000_000);
    assert.ok(alignmentWork(3, 2236) <= MAX_ALIGNMENT_WORK);
    const started = Date.now();
    assert.throws(
      () =>
        build(
          `subdivision {\n levels 0\n loft {\n${ring}\ntranslate 0 0 1\n${ring}\n }\n}`,
          () => undefined,
        ),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        /`subdivision` \(line 1\) has more points than are aligned: 2 sections of 30000 points are 900000000 comparisons, and the most is 10000000 — write sections of 3162 points or fewer/.test(
          error.message,
        ),
    );
    assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
  });
});

describe("what subdivision leaves alone", () => {
  it("a script's own `subdivision`, whatever it names", () => {
    build("define subdivision 3\ncube {\n size subdivision\n}", (meshes) =>
      near(sizeOf(at(meshes, 0).geometry), [3, 3, 3]),
    );
    build(
      "define subdivision {\n sphere\n}\nsubdivision {\n size 2\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [1, 1, 1], 1e-3),
    );
    // And the words it reads in its block mean what the script made them.
    build(
      "define levels 0.25\ndefine ends 2\ndefine crease 5\ncube {\n size levels ends crease\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [0.25, 2, 5]),
    );
    refused(
      `define levels 3\n${subdivision(["levels 1"], ...BOX)}`,
      /Unexpected|smooths one `loft`|unused/i,
    );
  });

  it("the script's random sequence", () => {
    const after = (script: string) =>
      build(
        `seed 7\n${script}\ncube {\n position rnd 0 0\n}`,
        (meshes) =>
          at(meshes, meshes.length - 1).getWorldPosition(new THREE.Vector3()).x,
      );
    assert.equal(
      after(subdivision(["levels 1", "crease rail 1"], ...BOX)),
      after(loft(...BOX)),
    );
  });
});

describe("a subdivision in a boolean", () => {
  const BODY = subdivision(
    ["levels 3", "ends round", "crease rail 1 2"],
    square(-2),
    square(0, 1.5),
    square(2),
  );
  const HALVED = `difference {\n ${inset(BODY)}\n cube {\n  position 0 0 2\n  size 6 6 4\n }\n}`;
  const DRILLED = `difference {\n ${inset(BODY)}\n cylinder {\n  size 0.6 6\n }\n}`;
  const JOINED = `union {\n ${inset(BODY)}\n sphere {\n  position 0 1 0\n  size 1.5\n }\n}`;

  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut, drilled and joined as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      const whole = solid(BODY, volumeOf);
      const options = { csgEngine: engine };
      solid(
        HALVED,
        (world) => {
          // The same on both sides of the middle section: half is left.
          near([volumeOf(world)], [whole / 2], whole * 0.002);
          near([boxOf(world).max.z], [0], 1e-4);
        },
        options,
      );
      solid(
        DRILLED,
        (world) => {
          const volume = volumeOf(world);
          assert.ok(volume < whole - 0.5 && volume > whole - 1, `${volume}`);
        },
        options,
      );
      solid(
        JOINED,
        (world) => assert.ok(volumeOf(world) > whole + 0.2),
        options,
      );
    });
  }
});

describe("a subdivision in the exports", () => {
  const BODY = subdivision(
    ["levels 2", "ends round"],
    square(-2),
    square(0, 1.5),
    square(2),
  );

  it("prints as one closed body", async () => {
    const { report, stl } = await shapeScriptToPrintableStl(BODY, {
      unitScale: 10,
    });
    assert.equal(report.parts, 1);
    assert.equal(report.bodies, 1);
    assert.equal(report.genus, 0);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.skipped, []);
    const triangles = solid(BODY, triangleCount);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), triangles);
    const volume = solid(BODY, volumeOf);
    near([report.volumeMm3], [volume * 1000], volume);
  });

  it("prints closed with flat ends, creases, a mirror and a hole", async () => {
    for (const [script, genus] of [
      [subdivision(["levels 3"], ...BOX), 0],
      [
        subdivision(
          ["levels 3", "crease rail 1 3", "crease section 1"],
          ...BOX,
        ),
        0,
      ],
      [
        subdivision(
          ["levels 2", "ends round", "crease rail 2 sharpness 1.5"],
          ...BOX,
        ),
        0,
      ],
      [subdivision(["levels 0"], ...BOX), 0],
      // Mirrored: the exports turn its triangles back out.
      [`scale -1 1 1\n${BODY}`, 0],
      [`difference {\n ${inset(BODY)}\n cylinder {\n  size 0.6 6\n }\n}`, 1],
    ] as const) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.genus, genus, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    const triangles = solid(BODY, triangleCount);
    const vertices = solid(BODY, vertexCount);
    assert.equal(triangles, (8 + 2) * 4 * 4 * 2);

    const stl = await shapeScriptToStl(BODY);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), triangles);
    assert.equal(stl.byteLength, 84 + triangles * 50);

    const glb = await shapeScriptToGlb(BODY);
    const view = new DataView(glb.buffer);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    ) as {
      meshes: {
        primitives: { attributes: Record<string, number>; indices: number }[];
      }[];
      accessors: { count: number; min?: number[]; max?: number[] }[];
    };
    assert.equal(json.meshes.length, 1);
    const primitive = at(at(json.meshes, 0).primitives, 0);
    const position = at(json.accessors, primitive.attributes.POSITION ?? -1);
    // Indexed as it was drawn: a vertex once, however many faces use it.
    assert.equal(position.count, vertices);
    assert.equal(at(json.accessors, primitive.indices).count, triangles * 3);
    assert.ok(primitive.attributes.NORMAL !== undefined, "normals are written");

    const usdz = await shapeScriptToUsdz(BODY);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

    build(BODY, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      assert.equal(report.triangles, triangles);
      assert.deepEqual(report.warnings, []);
    });
  });
});

describe("the sports car", () => {
  const SAMPLE = (
    samples.find((sample) => sample.name === "Subdivision")?.args as {
      script: string;
    }
  ).script;
  /** The sample's definitions, and its body on its own: the `subdivision`
   *  that the sample cuts the wheel arches from. */
  const HEAD = SAMPLE.slice(0, SAMPLE.indexOf("difference {"));
  const BODY = SAMPLE.slice(
    SAMPLE.indexOf("    subdivision {"),
    SAMPLE.indexOf("    // the wheel arches"),
  );
  /** The body's rows, as the sample writes them. */
  const ROWS = [
    ...at(/define body \(\n([\s\S]*?)\n\)/.exec(SAMPLE) ?? [], 1).matchAll(
      /\(([^)]*)\)/g,
    ),
  ].map((row) => at(row, 1).trim().split(/\s+/).map(Number));
  /** The body with its rows changed. */
  const body = (rows: number[][]) =>
    `${HEAD.replace(
      /define body \(\n[\s\S]*?\n\)/,
      `define body (\n${rows.map((row) => `    (${row.join(" ")})`).join("\n")}\n)`,
    )}\n${BODY}`;
  const edited = (change: (rows: number[][]) => void): string => {
    const rows = ROWS.map((row) => [...row]);
    change(rows);
    return body(rows);
  };
  /** How far the shading turns across an edge, at the most, drawn at 3
   *  levels and at 4. Where the surface is smooth, the more it is divided
   *  the less it turns from one vertex to the next; across a crease that is
   *  not shaded apart, it turns as far however finely it is drawn. */
  const turns = (script: string): [number, number] =>
    [3, 4].map((levels) =>
      solid(script.replace("levels 3", `levels ${levels}`), sharpestTurn),
    ) as [number, number];
  /** What a body is: closed, the same on both sides, facing out, and
   *  smooth. Answers it, drawn as written. */
  const sound = (script: string) => {
    const [coarse, fine] = turns(script);
    assert.ok(fine < coarse * 0.8, `${coarse} then ${fine}`);
    return solid(script, (world) => {
      assert.deepEqual(surfaceOf(world), CLOSED, script);
      const box = boxOf(world);
      near([box.min.x], [-box.max.x], 1e-6);
      assert.ok(leastFacing(world) > 0.5, `${leastFacing(world)}`);
      return world.clone();
    });
  };

  it("is a sample the tool takes, with nothing to report", async () => {
    assert.ok(HEAD.length > 0 && BODY.length > 0);
    assert.equal(ROWS.length, 7);
    assert.ok(
      ROWS.every((row) => row.length === 7 && row.every(Number.isFinite)),
    );
    const result = await executePresentShapeScript(
      {} as never,
      { title: "Sports Car", script: SAMPLE } as never,
    );
    assert.ok(!("error" in result && result.error), JSON.stringify(result));
    build(SAMPLE, (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      // The body, the canopy, four tyres, four hubs and four lights.
      assert.equal(meshes.length, 2 + 4 + 4 + 4);
    });
  });

  it("is a closed body of seven sections, the same on both sides", () => {
    const world = sound(body(ROWS));
    // Seven sections of eight points, three levels.
    assert.equal(triangleCount(world), drawnIn(7, 8, 3));
    // As the rows it is written from draw it.
    const rows = sound(`${HEAD}\n${BODY}`);
    assert.ok(apart(rows, world) < 1e-6);
    rows.dispose();
    const box = boxOf(world);
    // Inside its sections, and most of their length, width and height.
    assert.ok(box.max.z < 2.25 && box.max.z > 1.9);
    assert.ok(box.min.z > -2.3 && box.min.z < -2);
    assert.ok(box.max.x < 1 && box.max.x > 0.85);
    assert.ok(box.max.y < 0.94 && box.max.y > 0.8);
    world.dispose();
  });

  it("follows an edited section with no twist and no crease", () => {
    const whole = sound(body(ROWS));
    const volume = volumeOf(whole);
    for (const change of [
      // A higher tail, a wider one, a lower nose, a longer one.
      (rows: number[][]) => (at(rows, 5)[5] = 1.05),
      (rows: number[][]) => (at(rows, 4)[1] = 1.15),
      (rows: number[][]) => {
        at(rows, 0)[4] = 0.42;
        at(rows, 0)[5] = 0.44;
      },
      (rows: number[][]) => (at(rows, 0)[0] = 2.8),
      // A waist, and a roof on the body itself.
      (rows: number[][]) => (at(rows, 3)[1] = 0.8),
      (rows: number[][]) => {
        at(rows, 3)[5] = 1.2;
        at(rows, 3)[6] = 0.45;
      },
      // A section taken out, and one put in.
      (rows: number[][]) => void rows.splice(3, 1),
      (rows: number[][]) =>
        void rows.splice(3, 0, [0.1, 0.9, 0.14, 0.43, 0.75, 0.82, 0.6]),
    ]) {
      const script = edited(change);
      assert.notEqual(script, body(ROWS));
      const world = sound(script);
      const changed = volumeOf(world);
      assert.ok(
        Math.abs(changed - volume) > 1e-4 && Math.abs(changed - volume) < 1.2,
        `${changed} from ${volume}`,
      );
      world.dispose();
    }
    whole.dispose();
    // The measure does see a crease: one asked for, that is still sharp at
    // both levels and not yet shaded apart, turns as far at either.
    const [coarse, fine] = turns(
      body(ROWS).replace("sharpness 2", "sharpness 3.9"),
    );
    assert.ok(fine > coarse * 0.9, `${coarse} then ${fine}`);
  });

  it("is the same body however a section's outline is written", () => {
    // The sample's sections, each a path of its own, as its loop draws them.
    const outline = (row: number[]): [number, number][] => {
      const [, w = 0, floor = 0, wide = 0, shoulder = 0, top = 0, half = 0] =
        row;
      return [
        [-0.8 * w, floor],
        [0.8 * w, floor],
        [w, wide],
        [0.94 * w, shoulder],
        [half, top],
        [-half, top],
        [-0.94 * w, shoulder],
        [-w, wide],
      ];
    };
    const written = (
      rewrite: (points: [number, number][], r: number) => [number, number][],
    ) =>
      subdivision(
        ["levels 3", "ends round", "crease rail 1 2 sharpness 2"],
        ...ROWS.map((row, r) => path(at(row, 0), rewrite(outline(row), r))),
      );
    const whole = sound(body(ROWS));
    const same = sound(written((points) => points));
    assert.ok(apart(same, whole) < 1e-5);
    same.dispose();
    // One section started at its roof and drawn the other way round, one
    // started at its far side: the floor's creases stay on the floor.
    const rewritten = sound(
      written((points, r) =>
        r === 3
          ? [...points.slice(4), ...points.slice(0, 4)].reverse()
          : r === 5
            ? [...points.slice(6), ...points.slice(0, 6)]
            : points,
      ),
    );
    assert.ok(apart(rewritten, whole) < 1e-5, `${apart(rewritten, whole)}`);
    rewritten.dispose();
    whole.dispose();
  });

  it("has a canopy that is closed and smooth too", () => {
    build(SAMPLE, (meshes) => {
      const canopy = at(meshes, 1).geometry;
      assert.deepEqual(surfaceOf(canopy), CLOSED);
      // Four sections of six points, three levels.
      assert.equal(triangleCount(canopy), drawnIn(4, 6, 3));
      assert.equal(vertexCount(canopy), welded(canopy).points.length);
      near([boxOf(canopy).min.x], [-boxOf(canopy).max.x], 1e-6);
      assert.ok(leastFacing(canopy) > 0.5);
    });
    const finer = SAMPLE.replace(/levels 3/g, "levels 4");
    const turn = (script: string) =>
      build(script, (meshes) => sharpestTurn(at(meshes, 1).geometry));
    assert.ok(turn(finer) < turn(SAMPLE) * 0.8);
  });
});
