// `bevel { radius r; segments n; extrude { … } }`: a straight extrusion of a
// convex outline with the rim of its two ends rounded. The outline's checks
// first, then the geometry on its own (closed, inside the extrusion, on the
// rounded surface), then the block in a script: what it takes, what it
// refuses and why, and that a boolean and every export read it as a solid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  SMOOTH_CORNER,
  convexOutline,
  outlineCollapse,
  rimRadiusFitsDepth,
  rimRadiusFitsOutline,
  roundedPrismGeometry,
  roundedPrismVertexBound,
  type ConvexOutline,
} from "../src/shapescript/bevelPrism";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type CsgEngine,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { shapeReportOf } from "../src/shapescript/report";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { at } from "../src/shapescript/at";

type Point = [number, number];
type Triple = [number, number, number];

const SQUARE: Point[] = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
];
const TRIANGLE: Point[] = [
  [0, 0],
  [2, 0],
  [0, 1],
];
const KITE: Point[] = [
  [0, -1],
  [0.8, 0],
  [0, 0.6],
  [-1.3, 0.1],
];
const ring = (sides: number, radius = 0.5): Point[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = (i / sides) * Math.PI * 2;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });

function outlineFrom(points: readonly Point[]): ConvexOutline {
  const outline = convexOutline(points);
  assert.equal(typeof outline, "object", `not convex: ${String(outline)}`);
  return outline as ConvexOutline;
}

/** A geometry's triangles as index triples of its vertices welded by
 *  position, exactly (no tolerance: a crease's two vertices are one position
 *  written twice), and the welded points. */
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

/** Edges that are not shared by exactly two triangles running opposite
 *  ways, and triangles with two corners at one place: 0 for a closed,
 *  consistently wound surface. */
function openEdges(geometry: THREE.BufferGeometry): number {
  const edges = new Map<string, number>();
  let open = 0;
  for (const triangle of welded(geometry).triangles) {
    if (new Set(triangle).size < 3) open++;
    triangle.forEach((from, i) => {
      const key = `${from}>${at(triangle, (i + 1) % 3)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  }
  for (const [key, count] of edges) {
    const [from, to] = key.split(">");
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) open++;
  }
  return open;
}

/** The volume a surface encloses; positive when its triangles face out. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  const { triangles, points } = welded(geometry);
  let volume = 0;
  for (const [a, b, c] of triangles)
    volume += at(points, a).dot(at(points, b).clone().cross(at(points, c))) / 6;
  return volume;
}

/** The exact volume of `outline` extruded `depth` long with both rims
 *  rounded to `radius`. The outline inset by `u` has the area
 *  `A - P u + c u²` (`P` its perimeter, `c` the sum of its corners' half-turn
 *  tangents), which is integrated over the quarter circle of each rim. */
function roundedVolume(
  outline: ConvexOutline,
  depth: number,
  radius: number,
): number {
  const { points, lengths, halfTurnTangents } = outline;
  let area = 0;
  points.forEach(([x, y], i) => {
    const [nextX, nextY] = at(points, (i + 1) % points.length);
    area += (x * nextY - nextX * y) / 2;
  });
  const perimeter = lengths.reduce((sum, length) => sum + length, 0);
  const corners = halfTurnTangents.reduce((sum, tangent) => sum + tangent, 0);
  const rim =
    radius *
    (area -
      perimeter * radius * (1 - Math.PI / 4) +
      corners * radius ** 2 * (5 / 3 - Math.PI / 2));
  return 2 * (depth / 2 - radius) * area + 2 * rim;
}

function boxOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox ?? new THREE.Box3();
}
const sizeOf = (geometry: THREE.BufferGeometry): number[] =>
  boxOf(geometry).getSize(new THREE.Vector3()).toArray();

const near = (
  actual: readonly number[],
  expected: readonly number[],
  tolerance = 1e-5,
) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - at(expected, i)) <= tolerance,
      `${actual.join(", ")} is not ${expected.join(", ")}`,
    ),
  );
};

/** How far inside the outline a point is: its distance to the nearest
 *  side's line. */
function insetOf(outline: ConvexOutline, x: number, y: number): number {
  let least = Infinity;
  outline.points.forEach(([px, py], i) => {
    const [nx, ny] = at(outline.normals, i);
    least = Math.min(least, (px - x) * nx + (py - y) * ny);
  });
  return least;
}

describe("convexOutline", () => {
  it("reads an outline wound either way, closed or not, as counter-clockwise", () => {
    const forward = outlineFrom(SQUARE);
    const backward = outlineFrom([...SQUARE].reverse());
    const closed = outlineFrom([...SQUARE, at(SQUARE, 0)]);
    for (const outline of [forward, backward, closed]) {
      assert.equal(outline.points.length, 4);
      near(outline.lengths, [1, 1, 1, 1]);
      near(
        outline.turns,
        Array.from({ length: 4 }, () => Math.PI / 2),
      );
      // Each side's normal points out of the square.
      outline.points.forEach(([x, y], i) => {
        const [nx, ny] = at(outline.normals, i);
        assert.ok(x * nx + y * ny > 0);
      });
    }
  });

  it("drops a point twice running and a point in the middle of a side", () => {
    const outline = outlineFrom([
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [0, 1],
      [0, 0.5],
    ]);
    assert.equal(outline.points.length, 4);
    near([...outline.lengths].sort(), [1, 1, 2, 2]);
  });

  it("says what is wrong with an outline that is not convex", () => {
    // A dent.
    assert.equal(
      convexOutline([
        [0, 0],
        [1, 0],
        [0.2, 0.2],
        [0, 1],
      ]),
      "concave",
    );
    // A bow tie (a lopsided one: an even one's two halves cancel, and it
    // encloses no area), and a five-pointed star drawn through its middle,
    // which turns the same way at every point.
    assert.equal(
      convexOutline([
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 2],
      ]),
      "concave",
    );
    assert.equal(
      convexOutline([
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ]),
      "degenerate",
    );
    const star = ring(5);
    assert.equal(
      convexOutline([0, 2, 4, 1, 3].map((i) => at(star, i))),
      "crossing",
    );
    // No area, too few points, or not numbers.
    for (const flat of [
      [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
      [
        [0, 0],
        [1, 1],
      ],
      [
        [0, 0],
        [1, 0],
        [Number.NaN, 1],
      ],
    ] as Point[][])
      assert.equal(convexOutline(flat), "degenerate");
  });

  it("names the inset at which the first side closes up", () => {
    near([outlineCollapse(outlineFrom(SQUARE))], [0.5]);
    near(
      [
        outlineCollapse(
          outlineFrom([
            [0, 0],
            [3, 0],
            [3, 1],
            [0, 1],
          ]),
        ),
      ],
      [0.5],
    );
    // A regular polygon closes up all at once, at its inradius.
    near(
      [outlineCollapse(outlineFrom(ring(6)))],
      [0.5 * Math.cos(Math.PI / 6)],
    );
    // A 3-4-5 triangle's inradius is 1.
    near(
      [
        outlineCollapse(
          outlineFrom([
            [0, 0],
            [4, 0],
            [0, 3],
          ]),
        ),
      ],
      [1],
    );
    const square = outlineFrom(SQUARE);
    assert.ok(rimRadiusFitsOutline(0.499, square));
    assert.ok(!rimRadiusFitsOutline(0.5, square));
    assert.ok(rimRadiusFitsDepth(0.5, 1));
    assert.ok(!rimRadiusFitsDepth(0.5001, 1));
  });
});

describe("roundedPrismGeometry", () => {
  const CASES: { name: string; points: Point[]; depth: number; r: number }[] = [
    { name: "square", points: SQUARE, depth: 1, r: 0.1 },
    { name: "square to half its depth", points: SQUARE, depth: 0.4, r: 0.2 },
    { name: "triangle", points: TRIANGLE, depth: 0.5, r: 0.15 },
    { name: "kite", points: KITE, depth: 2, r: 0.3 },
    { name: "hexagon", points: ring(6), depth: 1, r: 0.2 },
    { name: "32-gon", points: ring(32), depth: 0.6, r: 0.25 },
    { name: "32-gon as a pill", points: ring(32), depth: 0.5, r: 0.25 },
  ];

  for (const { name, points, depth, r } of CASES) {
    it(`closes a ${name}, inside its extrusion and on the rounded surface`, () => {
      const outline = outlineFrom(points);
      const sides = outline.points.length;
      const wall = depth / 2 - r;
      for (const segments of [1, 2, 3, 5, 8, 16]) {
        const geometry = roundedPrismGeometry(outline, depth, r, segments);
        assert.equal(openEdges(geometry), 0, `${segments} segments`);

        // Two caps, the two rims' strips, and the walls where there are any.
        const { triangles, points: corners } = welded(geometry);
        const walls = wall > 1e-12 ? 2 * sides : 0;
        assert.equal(
          triangles.length,
          2 * (sides - 2) + 4 * sides * segments + walls,
        );
        assert.ok(
          geometry.getAttribute("position").count <=
            roundedPrismVertexBound(sides, segments),
        );

        // Exactly the extrusion's bounding box.
        const xs = outline.points.map(([x]) => x);
        const ys = outline.points.map(([, y]) => y);
        const box = boxOf(geometry);
        near(box.min.toArray(), [Math.min(...xs), Math.min(...ys), -depth / 2]);
        near(box.max.toArray(), [Math.max(...xs), Math.max(...ys), depth / 2]);

        // Every vertex is on the wall, on a rim's quarter circle or on a flat
        // end: a radius from the rounding's centre line.
        for (const corner of corners) {
          const inset = insetOf(outline, corner.x, corner.y);
          const rise = Math.abs(corner.z) - wall;
          assert.ok(inset > -1e-6 && rise > -1e-6);
          assert.ok(
            Math.abs(Math.hypot(r - inset, rise) - r) < 1e-5,
            `${corner.toArray().join(", ")} is off the surface`,
          );
        }

        // Unit normals, each within a quarter turn of its triangles' facing.
        const position = geometry.getAttribute("position");
        const normal = geometry.getAttribute("normal");
        const index = defined(geometry.index);
        for (let i = 0; i < index.count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((j) =>
            new THREE.Vector3().fromBufferAttribute(
              position,
              index.getX(i + j),
            ),
          ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
          const facing = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
          for (let j = 0; j < 3; j++) {
            const own = new THREE.Vector3().fromBufferAttribute(
              normal,
              index.getX(i + j),
            );
            assert.ok(Math.abs(own.length() - 1) < 1e-5);
            assert.ok(own.dot(facing) > 0.3, `${name}: a normal faces away`);
          }
        }

        // Inscribed in the exact solid, and close to it at many segments.
        const exact = roundedVolume(outline, depth, r);
        const volume = volumeOf(geometry);
        assert.ok(volume > 0 && volume <= exact * (1 + 1e-6), `${volume}`);
        if (segments === 16)
          assert.ok(volume > exact * 0.998, `${volume} of ${exact}`);
        geometry.dispose();
      }
    });
  }

  it("is the plain extrusion less its rims: a chamfer's volume is exact", () => {
    // One segment cuts each rim flat, a frustum at each end.
    const outline = outlineFrom(SQUARE);
    const geometry = roundedPrismGeometry(outline, 1, 0.1, 1);
    const frustum = (0.1 / 3) * (1 + 0.8 ** 2 + 0.8);
    near([volumeOf(geometry)], [0.8 + 2 * frustum], 1e-6);
  });

  it("creases an outline's sharp corners and shades its gentle ones smooth", () => {
    // A square's corners turn a quarter: each side has its own vertices on
    // the wall and the rounding, and shares the flat end's.
    const sharp = roundedPrismGeometry(outlineFrom(SQUARE), 1, 0.1, 4);
    assert.equal(sharp.getAttribute("position").count, 2 * (4 * 2 * 4 + 4));
    assert.equal(welded(sharp).points.length, 2 * 4 * 5);
    // A 32-gon's turn an eleventh of that: one vertex a place.
    assert.ok((2 * Math.PI) / 32 < SMOOTH_CORNER);
    const smooth = roundedPrismGeometry(outlineFrom(ring(32)), 1, 0.1, 4);
    assert.equal(smooth.getAttribute("position").count, 2 * 32 * 5);
    assert.equal(welded(smooth).points.length, 2 * 32 * 5);
    // With no wall the two rims begin on one ring of vertices, not two.
    const pill = roundedPrismGeometry(outlineFrom(ring(32)), 0.2, 0.1, 4);
    assert.equal(pill.getAttribute("position").count, 32 * (2 * 4 + 1));
    // A 12-gon is the last drawn smooth, an 11-gon the first with creases.
    const count = (sides: number) =>
      roundedPrismGeometry(outlineFrom(ring(sides)), 1, 0.05, 2).getAttribute(
        "position",
      ).count;
    assert.equal(count(12), 2 * 12 * 3);
    assert.equal(count(11), 2 * (11 * 2 * 2 + 11));
  });
});

function defined<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined);
  return value;
}

/** The script's meshes, with world matrices resolved, and what the
 *  conversion said. */
function build<T>(
  script: string,
  check: (meshes: THREE.Mesh[], warnings: string[]) => T,
  engine?: CsgEngine,
): T {
  const group = astToThreeJS(
    parseShapeScript(script),
    engine ? { csgEngine: engine } : {},
  );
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
function solid<T>(script: string, check: (world: THREE.BufferGeometry) => T) {
  return build(script, (meshes) => {
    assert.equal(meshes.length, 1);
    const mesh = at(meshes, 0);
    const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    try {
      return check(world);
    } finally {
      world.dispose();
    }
  });
}

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

/** `bevel { radius; segments 4; <body> }`, one statement a line. */
const bevelled = (body: string, radius = 0.1) =>
  `bevel {\n radius ${radius}\n segments 4\n ${body}\n}`;

describe("bevel of an extrude in a script", () => {
  it("rounds the rims of an extruded square, inside the extrusion's own size", () => {
    solid(bevelled("extrude {\n  size 2 1 0.6\n  square\n }"), (world) => {
      assert.equal(openEdges(world), 0);
      near(sizeOf(world), [2, 1, 0.6]);
      assert.equal(welded(world).triangles.length, 4 * 4 * 5 - 4);
      const outline = outlineFrom([
        [-1, -0.5],
        [1, -0.5],
        [1, 0.5],
        [-1, 0.5],
      ]);
      near(
        [volumeOf(world)],
        [roundedVolume(outline, 0.6, 0.1) * 0.9975],
        3e-3,
      );
      assert.ok(volumeOf(world) < roundedVolume(outline, 0.6, 0.1));
    });
  });

  it("leaves the side edges sharp: a section through the middle is the outline", () => {
    solid(bevelled("extrude {\n  square\n }"), (world) => {
      // The wall's vertices are the square's corners, at the rounding's foot.
      const corners = welded(world).points.filter(
        (point) => Math.abs(Math.abs(point.z) - 0.4) < 1e-6,
      );
      assert.equal(corners.length, 8);
      for (const corner of corners)
        near([Math.abs(corner.x), Math.abs(corner.y)], [0.5, 0.5]);
      // And each flat end is the square less the radius all round.
      const end = welded(world).points.filter(
        (point) => Math.abs(point.z - 0.5) < 1e-6,
      );
      assert.equal(end.length, 4);
      for (const corner of end)
        near([Math.abs(corner.x), Math.abs(corner.y)], [0.4, 0.4]);
    });
  });

  it("rounds a circle, a polygon, a roundrect and a path's outline", () => {
    for (const [profile, size] of [
      ["circle", [1, 1, 1]],
      ["polygon {\n   sides 6\n  }", [1, Math.cos(Math.PI / 6), 1]],
      ["roundrect", [1, 1, 1]],
      [
        "path {\n   point 0 0\n   point 2 0\n   point 0 1\n   point 0 0\n  }",
        [2, 1, 1],
      ],
      // Clockwise, and with curved points.
      [
        "path {\n   point 0 1\n   curve 1 1\n   point 1 0\n   point 0 0\n   point 0 1\n  }",
        [1, 1, 1],
      ],
    ] as [string, Triple][])
      solid(bevelled(`extrude {\n  ${profile}\n }`), (world) => {
        assert.equal(openEdges(world), 0, profile);
        near(sizeOf(world), size, 1e-4);
        assert.ok(volumeOf(world) > 0);
      });
  });

  it("keeps the extrude's position, orientation and material", () => {
    build(
      bevelled(
        "extrude {\n  position 1 2 3\n  orientation 0 0 0.5\n  size 2 1 0.6\n  color 1 0 0\n  roughness 0.2\n  square\n }",
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        const material = mesh.material as THREE.MeshStandardMaterial;
        near(material.color.toArray(), [1, 0, 0]);
        near([material.roughness], [0.2]);
        const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        // A quarter turn about X stands the extrusion's depth along Y.
        near(sizeOf(world), [2, 0.6, 1]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [1, 2, 3]);
        assert.equal(openEdges(world), 0);
      },
    );
  });

  it("is the plain extrude's box, wherever the extrude is put", () => {
    for (const body of [
      "extrude {\n  size 2 1 0.6\n  polygon {\n   sides 5\n  }\n }",
      "translate 1 0 0\n rotate 0.25\n extrude {\n  size 1 2 0.5\n  circle\n }",
      "extrude {\n  path {\n   orientation 0 0.5 0\n   point 0 0\n   point 2 0\n   point 0 1\n   point 0 0\n  }\n }",
      "extrude {\n  square {\n   position 0.5 0.25\n   size 1 0.5\n  }\n }",
      "scale 2 1 3\n extrude {\n  square\n }",
      "scale -1 1 1\n extrude {\n  path {\n   point 0 0\n   point 2 0\n   point 0 1\n   point 0 0\n  }\n }",
    ]) {
      const plain = solid(body.replace(/^ /gm, ""), (world) => boxOf(world));
      solid(bevelled(body), (world) => {
        assert.equal(openEdges(world), 0, body);
        assert.ok(volumeOf(world) > 0, body);
        near(boxOf(world).min.toArray(), plain.min.toArray(), 1e-5);
        near(boxOf(world).max.toArray(), plain.max.toArray(), 1e-5);
      });
    }
  });

  it("takes transforms inside the block: they size the extrusion, not the rounding", () => {
    // A unit square stretched to 3 x 1 x 2, each end inset by the radius.
    solid(bevelled("scale 3 1 2\n extrude {\n  square\n }", 0.2), (world) => {
      near(sizeOf(world), [3, 1, 2]);
      const end = welded(world).points.filter(
        (point) => Math.abs(point.z - 1) < 1e-6,
      );
      for (const corner of end)
        near([Math.abs(corner.x), Math.abs(corner.y)], [1.3, 0.3]);
    });
    // Outside the block the rounding is scaled with the rest.
    solid(
      `scale 3 1 2\n${bevelled("extrude {\n  square\n }", 0.2)}`,
      (world) => {
        const end = welded(world).points.filter(
          (point) => Math.abs(point.z - 1) < 1e-6,
        );
        for (const corner of end)
          near([Math.abs(corner.x), Math.abs(corner.y)], [0.9, 0.3]);
      },
    );
  });

  it("takes a radius of exactly half the depth, where no wall is left", () => {
    solid(bevelled("extrude {\n  size 2 2 0.4\n  square\n }", 0.2), (world) => {
      assert.equal(openEdges(world), 0);
      near(sizeOf(world), [2, 2, 0.4]);
      assert.equal(welded(world).triangles.length, 4 * 4 * 4 + 4);
    });
  });

  it("draws a quarter of `detail` segments when it names none", () => {
    const triangles = (script: string) =>
      solid(script, (world) => welded(world).triangles.length);
    const body = "radius 0.1\n extrude {\n  square\n }\n}";
    assert.equal(triangles(`bevel {\n ${body}`), 4 * 4 * 9 - 4);
    assert.equal(triangles(`detail 16\nbevel {\n ${body}`), 4 * 4 * 5 - 4);
    assert.equal(triangles(`bevel {\n segments 1\n ${body}`), 4 * 4 * 2 - 4);
  });

  it("is a value like any shape, and rounds what a custom block builds", () => {
    build(
      "define slab {\n extrude {\n  size 1 1 0.4\n  polygon {\n   sides 6\n  }\n }\n}\ndefine tile bevel {\n radius 0.1\n slab\n}\ntile\ntile {\n position 2 0 0\n}\nprint tile.bounds.size",
      (meshes) => {
        assert.equal(meshes.length, 2);
        for (const mesh of meshes) assert.equal(openEdges(mesh.geometry), 0);
      },
    );
  });
});

describe("what bevel refuses of an extrude", () => {
  const TRIANGLE_PATH =
    "path {\n   point 0 0\n   point 2 0\n   point 0 1\n   point 0 0\n  }";

  it("one swept along a path", () => {
    refused(
      bevelled(
        "extrude {\n  circle\n  along path {\n   point 0 0\n   point 3 0\n  }\n }",
      ),
      /`bevel` \(line 1\) rounds a straight `extrude` only, for now — this one is swept `along` a path/,
    );
  });

  it("an open path, which is a wall", () => {
    refused(
      bevelled(
        "extrude {\n  path {\n   point 0 0\n   point 2 0\n   point 0 1\n  }\n }",
      ),
      /`bevel` \(line 1\) cannot round an `extrude` of an open path/,
    );
    refused(
      bevelled(
        "extrude {\n  square\n  path {\n   point 2 0\n   point 3 0\n  }\n }",
      ),
      /cannot round an `extrude` of an open path/,
    );
  });

  it("an outline with a hole, and several outlines", () => {
    refused(
      `\n${bevelled('extrude {\n  text "o"\n }', 0.01)}`,
      /`bevel` \(line 2\) cannot round an `extrude` whose outline has a hole, for now — round the outline without it and cut the hole from the result with `difference`/,
    );
    refused(
      bevelled("extrude {\n  square\n  circle {\n   position 3 0\n  }\n }"),
      /rounds an `extrude` of one outline, and this one has 2/,
    );
  });

  it("a concave outline, and one that crosses itself", () => {
    refused(
      bevelled(
        "extrude {\n  path {\n   point 0 0\n   point 1 0\n   point 0.2 0.2\n   point 0 1\n   point 0 0\n  }\n }",
      ),
      /`bevel` \(line 1\) cannot round an `extrude` whose outline is concave \(it turns inward somewhere\), for now/,
    );
    // An L, as a filled path among the extrude's children.
    refused(
      bevelled(
        "extrude {\n  fill {\n   path {\n    point 0 0\n    point 2 0\n    point 2 1\n    point 1 1\n    point 1 2\n    point 0 2\n    point 0 0\n   }\n  }\n }",
      ),
      /outline is concave/,
    );
    // A five-pointed star drawn through its middle.
    refused(
      bevelled(
        "extrude {\n  path {\n   point 0.5 0\n   point -0.4045 0.2939\n   point 0.1545 -0.4755\n   point 0.1545 0.4755\n   point -0.4045 -0.2939\n   point 0.5 0\n  }\n }",
        0.01,
      ),
      /`bevel` \(line 1\) cannot round an `extrude` whose outline crosses itself/,
    );
  });

  it("a radius that would collapse the extrusion, naming the limit", () => {
    // Over half the depth.
    refused(
      bevelled("extrude {\n  size 2 2 0.5\n  square\n }", 0.3),
      /`bevel` \(line 1\) has a `radius` of 0\.3, more than half the extrusion's depth — the most an `extrude` 0\.5 deep takes is 0\.25/,
    );
    // Deep enough, but a side of the outline closes up: a square's at half
    // its width, a triangle's at its inradius.
    refused(
      bevelled("extrude {\n  size 1 1 4\n  square\n }", 0.5),
      /`bevel` \(line 1\) has a `radius` of 0\.5, which leaves the ends no flat part — a side of the outline closes up at 0\.5, and the radius has to be less than that/,
    );
    refused(
      bevelled(`extrude {\n  size 1 1 4\n  ${TRIANGLE_PATH}\n }`, 0.4),
      /a side of the outline closes up at 0\.381966/,
    );
    // The size after the block's own transforms is the one that counts.
    refused(
      bevelled("scale 0.5\n extrude {\n  size 1 1 4\n  square\n }", 0.3),
      /closes up at 0\.25/,
    );
    solid(bevelled("extrude {\n  size 1 1 4\n  square\n }", 0.49), (world) =>
      assert.equal(openEdges(world), 0),
    );
  });

  it("one skewed by an uneven scale before a rotation, or flattened", () => {
    for (const body of [
      "scale 2 1 1\n rotate 0.125\n extrude {\n  square\n }",
      "scale 2 1 1\n extrude {\n  orientation 0.125\n  square\n }",
      "scale 2 1 1\n extrude {\n  path {\n   orientation 0.125\n   point 0 0\n   point 1 0\n   point 0 1\n   point 0 0\n  }\n }",
      "scale 1 1 0\n extrude {\n  square\n }",
    ])
      refused(
        bevelled(body),
        /`bevel` \(line 1\) cannot round an `extrude` that is skewed or flattened/,
      );
    // The other order leaves it an extrusion.
    solid(
      bevelled("rotate 0.125\n scale 2 1 1\n extrude {\n  square\n }"),
      (world) => assert.equal(openEdges(world), 0),
    );
  });

  it("an extrude that became a value, a boolean's result or another builder", () => {
    for (const other of [
      "difference {\n  extrude {\n   square\n  }\n  sphere\n }",
      "lathe {\n  path {\n   point 0 0\n   point 1 0\n   point 0 1\n  }\n }",
      "fill {\n  square\n }",
    ])
      refused(
        bevelled(other),
        /`bevel` \(line 1\) rounds a `cube` or a straight `extrude` only, for now/,
      );
    refused(
      `define slab extrude {\n square\n}\n${bevelled("slab")}`,
      /`bevel` \(line 4\) rounds a `cube` or a straight `extrude` only/,
    );
  });
});

describe("what bevel leaves alone of an extrude", () => {
  it("a plain extrude, and the script's random sequence", () => {
    solid("extrude {\n size 2 1 0.6\n square\n}", (world) => {
      near(sizeOf(world), [2, 1, 0.6]);
      assert.equal(welded(world).points.length, 8);
    });
    // A path's own placement is read once, bevelled or not.
    const after = (script: string) =>
      build(
        `seed 7\n${script}\ncube {\n position rnd 0 0\n}`,
        (meshes) =>
          at(meshes, meshes.length - 1).getWorldPosition(new THREE.Vector3()).x,
      );
    const body =
      "extrude {\n  path {\n   position rnd 0 0\n   point 0 0\n   point 1 0\n   point 0 1\n   point 0 0\n  }\n }";
    assert.equal(after(bevelled(body)), after(body.replace(/^ /gm, "")));
  });

  it("the vertex budget, which it counts against", () => {
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript(
            "bevel {\n radius 0.1\n segments 64\n extrude {\n  circle\n }\n}",
          ),
          { maxVertices: 1000 },
        ),
      /exceeds 1000 vertices/,
    );
  });
});

describe("a bevelled extrude in a boolean", () => {
  const SLAB = outlineFrom([
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]);
  const DRILLED =
    "difference {\n bevel {\n  radius 0.2\n  segments 6\n  extrude {\n   size 2 2 1\n   color 1 0 0\n   square\n  }\n }\n cylinder {\n  size 0.5 3\n }\n}";
  // The cylinder stands along Y, through the two walls it meets.
  const hole = Math.PI * 0.25 ** 2 * 2;

  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      build(
        DRILLED,
        (meshes) => {
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
          near(sizeOf(world), [2, 2, 1], 1e-4);
          const exact = roundedVolume(SLAB, 1, 0.2) - hole;
          const volume = volumeOf(world);
          assert.ok(Math.abs(volume - exact) < exact * 0.01, `${volume}`);
          world.dispose();
        },
        engine,
      );
    });
  }

  it("is cut into, and joined to, other shapes", async () => {
    await loadManifold();
    const POCKET =
      "difference {\n cube {\n  size 3 3 1\n }\n bevel {\n  radius 0.2\n  extrude {\n   size 1 1 0.6\n   position 0 0 0.5\n   polygon {\n    sides 6\n   }\n  }\n }\n}";
    const JOINED =
      "union {\n bevel {\n  radius 0.2\n  extrude {\n   circle\n  }\n }\n bevel {\n  radius 0.2\n  extrude {\n   position 0.5 0 0.5\n   circle\n  }\n }\n}";
    const hexagon = outlineFrom(ring(6));
    for (const engine of ["three-bvh-csg", "manifold"] as const) {
      build(
        POCKET,
        (meshes) => {
          const mesh = at(meshes, 0);
          const volume = volumeOf(
            mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
          );
          // The lower half of the hexagon's depth is inside the cube: half
          // the wall and one rounded rim.
          const sunk = roundedVolume(hexagon, 0.6, 0.2) / 2;
          assert.ok(Math.abs(volume - (9 - sunk)) < 0.02, `${volume}`);
        },
        engine,
      );
      build(
        JOINED,
        (meshes) => {
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          const volume = volumeOf(
            mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
          );
          const one = roundedVolume(outlineFrom(ring(32)), 1, 0.2);
          assert.ok(volume > one * 1.2 && volume < one * 2, `${volume}`);
        },
        engine,
      );
    }
  });
});

describe("a bevelled extrude in the exports", () => {
  const HEX =
    "bevel {\n radius 0.1\n segments 4\n extrude {\n  size 2 2 0.6\n  polygon {\n   sides 6\n  }\n }\n}";
  const TRIANGLES = 4 * 6 * 5 - 4;

  it("prints as one closed body of the extrusion's size", async () => {
    const { report, stl } = await shapeScriptToPrintableStl(HEX, {
      unitScale: 10,
    });
    assert.equal(report.parts, 1);
    assert.equal(report.bodies, 1);
    assert.equal(report.genus, 0);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.skipped, []);
    // Print coordinates: Z up.
    near(report.sizeMm, [20, 6, 20 * Math.cos(Math.PI / 6)], 1e-3);
    const exact = roundedVolume(outlineFrom(ring(6, 10)), 6, 1);
    assert.ok(Math.abs(report.volumeMm3 - exact) < exact * 0.005);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), TRIANGLES);
  });

  it("prints closed with no wall, with a round outline, and when drilled", async () => {
    for (const script of [
      "bevel {\n radius 0.2\n segments 5\n extrude {\n  size 2 2 0.4\n  square\n }\n}",
      "bevel {\n radius 0.3\n extrude {\n  circle\n }\n}",
      "bevel {\n radius 0.1\n extrude {\n  roundrect\n }\n}",
    ]) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.genus, 0, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
    const drilled = await shapeScriptToPrintableStl(
      "difference {\n bevel {\n  radius 0.2\n  extrude {\n   size 2 2 1\n   circle\n  }\n }\n cylinder {\n  orientation 0 0 0.5\n  size 0.5 3\n }\n}",
    );
    assert.equal(drilled.report.bodies, 1);
    assert.equal(drilled.report.genus, 1);
    assert.equal(drilled.report.nonManifoldEdges, 0);
    assert.deepEqual(drilled.report.warnings, []);
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    const stl = await shapeScriptToStl(HEX);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), TRIANGLES);
    assert.equal(stl.byteLength, 84 + TRIANGLES * 50);

    const glb = await shapeScriptToGlb(HEX);
    const view = new DataView(glb.buffer);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    ) as {
      meshes: { primitives: { attributes: Record<string, number> }[] }[];
      accessors: { count: number; min?: number[]; max?: number[] }[];
    };
    assert.equal(json.meshes.length, 1);
    const attributes = at(at(json.meshes, 0).primitives, 0).attributes;
    const position = at(json.accessors, attributes.POSITION ?? -1);
    near(position.min ?? [], [-1, -Math.cos(Math.PI / 6), -0.3]);
    near(position.max ?? [], [1, Math.cos(Math.PI / 6), 0.3]);
    assert.ok(attributes.NORMAL !== undefined, "normals are written");

    const usdz = await shapeScriptToUsdz(HEX);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

    build(HEX, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      near(report.size ?? [], [2, 2 * Math.cos(Math.PI / 6), 0.6]);
      assert.equal(report.triangles, TRIANGLES);
      assert.deepEqual(report.warnings, []);
    });
  });
});
