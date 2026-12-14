// Which edges a `bevel` rounds: `edges x` (or `y`, `z`) of a cube, the four
// edges that run along that axis of the cube's own, and `rim +z` (or `-z`) of
// an extrude, the rim of that end alone. The geometry of each first (closed,
// inside the shape it was given, on the rounded surface, the edges left out
// still sharp), then the lines in a script: what they take, that a `bevel`
// without them is what it was, what they refuse and why, and that a boolean
// and every export read the result as a solid. Last, the two samples that
// are built of them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  edgeBevelRadiusFits,
  edgeRoundedBoxGeometry,
  edgeRoundedBoxVertexBound,
  maxEdgeBevelRadius,
} from "../src/shapescript/bevel";
import {
  convexOutline,
  maxRimRadiusForDepth,
  rimRadiusFitsDepth,
  roundedPrismGeometry,
  roundedPrismVertexBound,
  type ConvexOutline,
  type RoundedRims,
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
import { samples } from "../src/core/samples";
import { at } from "../src/shapescript/at";

type Point = [number, number];
type Triple = [number, number, number];

const SQUARE: Point[] = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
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

function defined<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined);
  return value;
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

/** That every normal is a unit vector within a quarter turn of each of its
 *  triangles' facing. */
function assertNormalsFaceOut(geometry: THREE.BufferGeometry, what: string) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = defined(geometry.index);
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) =>
      new THREE.Vector3().fromBufferAttribute(position, index.getX(i + j)),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const facing = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (let j = 0; j < 3; j++) {
      const own = new THREE.Vector3().fromBufferAttribute(
        normal,
        index.getX(i + j),
      );
      assert.ok(Math.abs(own.length() - 1) < 1e-5, `${what}: not a unit`);
      assert.ok(own.dot(facing) > 0.3, `${what}: a normal faces away`);
    }
  }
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

/** The exact volume of a box of `size` with the four edges along `axis`
 *  rounded to `radius`: each loses a square less a quarter circle, all along
 *  it. */
function edgeRoundedVolume(size: Triple, radius: number, axis: number): number {
  const across = at(size, (axis + 1) % 3) * at(size, (axis + 2) % 3);
  return at(size, axis) * (across - (4 - Math.PI) * radius ** 2);
}

/** What one rounded rim takes its length of the outline's prism down to: the
 *  outline inset by `u` has the area `A - P u + c u²` (`P` its perimeter, `c`
 *  the sum of its corners' half-turn tangents), integrated over the quarter
 *  circle. And the outline's area. */
function rimVolume(
  outline: ConvexOutline,
  radius: number,
): { area: number; rim: number } {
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
  return { area, rim };
}

/** The exact volume of `outline` extruded `depth` long with one rim rounded
 *  to `radius`. */
function oneRimVolume(
  outline: ConvexOutline,
  depth: number,
  radius: number,
): number {
  const { area, rim } = rimVolume(outline, radius);
  return (depth - radius) * area + rim;
}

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

describe("edgeRoundedBoxGeometry", () => {
  const SIZE: Triple = [2, 1, 3];
  const RADIUS = 0.2;

  for (const axis of [0, 1, 2]) {
    const name = at(["x", "y", "z"], axis);
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;

    it(`rounds the four edges along ${name}: closed, as large as the box, on the rounded surface`, () => {
      for (const segments of [1, 2, 3, 5, 8, 16]) {
        const geometry = edgeRoundedBoxGeometry(SIZE, RADIUS, segments, axis);
        assert.equal(openEdges(geometry), 0, `${segments} segments`);
        const { triangles, points } = welded(geometry);
        assert.equal(triangles.length, 16 * segments + 12);
        assert.equal(
          geometry.getAttribute("position").count,
          edgeRoundedBoxVertexBound(segments),
        );
        near(sizeOf(geometry), SIZE);
        near(
          boxOf(geometry).getCenter(new THREE.Vector3()).toArray(),
          [0, 0, 0],
        );

        // Every vertex is at one of the two ends, a radius from the inner
        // rectangle: on a flat side or on a corner's quarter circle.
        for (const point of points) {
          const place = point.toArray();
          near([Math.abs(at(place, axis))], [at(SIZE, axis) / 2]);
          const a = Math.abs(at(place, u)) - (at(SIZE, u) / 2 - RADIUS);
          const b = Math.abs(at(place, v)) - (at(SIZE, v) / 2 - RADIUS);
          near([Math.hypot(Math.max(a, 0), Math.max(b, 0))], [RADIUS]);
        }

        assertNormalsFaceOut(geometry, `${name}, ${segments} segments`);

        // Inscribed in the exact solid, and close to it at many segments.
        const exact = edgeRoundedVolume(SIZE, RADIUS, axis);
        const volume = volumeOf(geometry);
        assert.ok(volume > 0 && volume <= exact * (1 + 1e-6), `${volume}`);
        if (segments === 16)
          assert.ok(volume > exact * 0.9995, `${volume} of ${exact}`);
        geometry.dispose();
      }
    });

    it(`turns the normals with the rounding along ${name}, and keeps each end's own`, () => {
      const geometry = edgeRoundedBoxGeometry(SIZE, RADIUS, 4, axis);
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      let sides = 0;
      let ends = 0;
      for (let i = 0; i < position.count; i++) {
        const place = new THREE.Vector3()
          .fromBufferAttribute(position, i)
          .toArray();
        const out = new THREE.Vector3()
          .fromBufferAttribute(normal, i)
          .toArray();
        if (at(out, axis) !== 0) {
          // An end's vertex: straight along the axis, out of that end.
          ends++;
          near([at(out, axis)], [Math.sign(at(place, axis))]);
          near([at(out, u), at(out, v)], [0, 0]);
          continue;
        }
        // A side's: out from the nearest point of the inner rectangle, which
        // is the flat side's own normal where the rounding meets it.
        sides++;
        const a = Math.abs(at(place, u)) - (at(SIZE, u) / 2 - RADIUS);
        const b = Math.abs(at(place, v)) - (at(SIZE, v) / 2 - RADIUS);
        near(
          [at(out, u), at(out, v)],
          [
            (Math.sign(at(place, u)) * Math.max(a, 0)) / RADIUS,
            (Math.sign(at(place, v)) * Math.max(b, 0)) / RADIUS,
          ],
        );
      }
      // The eight edges round the two ends are creases: each end has the
      // outline's points again, with its own normal.
      assert.equal(sides, ends);
      assert.equal(sides, 2 * 4 * 5);
    });
  }

  it("cuts a chamfer's volume exactly at one segment", () => {
    // Each edge loses a right triangle with two sides of the radius.
    const geometry = edgeRoundedBoxGeometry(SIZE, RADIUS, 1, 2);
    near([volumeOf(geometry)], [3 * (2 - 2 * RADIUS ** 2)], 1e-6);
  });

  it("stays closed when the radius is half a side, where a flat side has no width", () => {
    // Half the shorter side across: a slot's section, two flat sides left.
    for (const segments of [1, 2, 5, 8]) {
      const slot = edgeRoundedBoxGeometry(SIZE, 0.5, segments, 2);
      assert.equal(openEdges(slot), 0);
      near(sizeOf(slot), SIZE);
      assert.equal(welded(slot).triangles.length, 16 * segments + 4);
      const exact = edgeRoundedVolume(SIZE, 0.5, 2);
      assert.ok(volumeOf(slot) <= exact * (1 + 1e-6));
      assertNormalsFaceOut(slot, "slot");

      // Half of both: a cylinder along the axis.
      const rod = edgeRoundedBoxGeometry([1, 4, 1], 0.5, segments, 1);
      assert.equal(openEdges(rod), 0);
      near(sizeOf(rod), [1, 4, 1]);
      assert.equal(welded(rod).triangles.length, 16 * segments - 4);
      assert.ok(volumeOf(rod) <= Math.PI * (1 + 1e-6));
      assertNormalsFaceOut(rod, "rod");
    }
    const round = edgeRoundedBoxGeometry([1, 4, 1], 0.5, 16, 1);
    assert.ok(volumeOf(round) > Math.PI * 0.998);
  });

  it("names the largest radius, which the side along the edges does not limit", () => {
    assert.equal(maxEdgeBevelRadius([4, 2, 0.1], 2), 1);
    assert.equal(maxEdgeBevelRadius([4, 2, 0.1], 0), 0.05);
    assert.equal(maxEdgeBevelRadius([4, 2, 0.1], 1), 0.05);
    assert.ok(edgeBevelRadiusFits(1, [4, 2, 0.1], 2));
    assert.ok(!edgeBevelRadiusFits(1.001, [4, 2, 0.1], 2));
    // A thin plate with its corners rounded to more than its thickness.
    const plate = edgeRoundedBoxGeometry([4, 2, 0.1], 1, 6, 2);
    assert.equal(openEdges(plate), 0);
    near(sizeOf(plate), [4, 2, 0.1]);
  });
});

describe("roundedPrismGeometry with one rim", () => {
  const CASES: { name: string; points: Point[]; depth: number; r: number }[] = [
    { name: "square", points: SQUARE, depth: 1, r: 0.1 },
    { name: "square to its whole depth", points: SQUARE, depth: 0.3, r: 0.3 },
    { name: "kite", points: KITE, depth: 2, r: 0.3 },
    { name: "hexagon", points: ring(6), depth: 1, r: 0.2 },
    { name: "32-gon", points: ring(32), depth: 0.6, r: 0.25 },
    { name: "32-gon as a dome", points: ring(32), depth: 0.25, r: 0.25 },
  ];

  for (const { name, points, depth, r } of CASES) {
    for (const rims of ["+z", "-z"] as const) {
      it(`rounds the ${rims} rim of a ${name}: closed, inside its extrusion, the other rim sharp`, () => {
        const outline = outlineFrom(points);
        const sides = outline.points.length;
        const end = rims === "+z" ? 1 : -1;
        const wall = depth - r;
        for (const segments of [1, 2, 3, 5, 8, 16]) {
          const geometry = roundedPrismGeometry(
            outline,
            depth,
            r,
            segments,
            rims,
          );
          assert.equal(openEdges(geometry), 0, `${segments} segments`);

          // Two caps, one rim's strips, and the walls where there are any.
          const { triangles, points: corners } = welded(geometry);
          const walls = wall > 1e-12 ? 2 * sides : 0;
          assert.equal(
            triangles.length,
            2 * (sides - 2) + 2 * sides * segments + walls,
          );
          assert.ok(
            geometry.getAttribute("position").count <=
              roundedPrismVertexBound(sides, segments),
          );

          // Exactly the extrusion's bounding box.
          const xs = outline.points.map(([x]) => x);
          const ys = outline.points.map(([, y]) => y);
          const box = boxOf(geometry);
          near(box.min.toArray(), [
            Math.min(...xs),
            Math.min(...ys),
            -depth / 2,
          ]);
          near(box.max.toArray(), [
            Math.max(...xs),
            Math.max(...ys),
            depth / 2,
          ]);

          // Every vertex is on the wall (the sharp end's are the wall's
          // foot), on the rim's quarter circle or on the rounded end's flat.
          let sharp = 0;
          for (const corner of corners) {
            const inset = insetOf(outline, corner.x, corner.y);
            const rise = Math.max(end * corner.z - (depth / 2 - r), 0);
            assert.ok(inset > -1e-6);
            assert.ok(
              Math.abs(Math.hypot(r - inset, rise) - r) < 1e-5,
              `${corner.toArray().join(", ")} is off the surface`,
            );
            if (Math.abs(corner.z + (end * depth) / 2) < 1e-6) {
              sharp++;
              assert.ok(Math.abs(inset) < 1e-6, "the sharp end is inset");
            }
          }
          // The sharp end is the outline itself, corner for corner.
          assert.equal(sharp, sides);

          assertNormalsFaceOut(geometry, `${name} ${rims}`);

          // Inscribed in the exact solid, and close to it at many segments.
          const exact = oneRimVolume(outline, depth, r);
          const volume = volumeOf(geometry);
          assert.ok(volume > 0 && volume <= exact * (1 + 1e-6), `${volume}`);
          if (segments === 16)
            assert.ok(volume > exact * 0.997, `${volume} of ${exact}`);
          geometry.dispose();
        }
      });
    }
  }

  it("is one rim's frustum less than the plain extrusion at one segment", () => {
    const frustum = (0.1 / 3) * (1 + 0.8 ** 2 + 0.8);
    for (const rims of ["+z", "-z"] as const)
      near(
        [volumeOf(roundedPrismGeometry(outlineFrom(SQUARE), 1, 0.1, 1, rims))],
        [0.9 + frustum],
        1e-6,
      );
  });

  it("builds the -z rim as the +z rim's reflection", () => {
    const places = (rims: RoundedRims, flip: number) =>
      welded(roundedPrismGeometry(outlineFrom(KITE), 1, 0.2, 4, rims))
        .points.map((point) =>
          [point.x, point.y, flip * point.z]
            .map((value) => value.toFixed(6))
            .join(" "),
        )
        .sort();
    assert.deepEqual(places("-z", -1), places("+z", 1));
    assert.notDeepEqual(places("-z", 1), places("+z", 1));
  });

  it("creases the sharp end, and shares a smooth outline's wall vertices", () => {
    // A square: per side two wall vertices at the sharp end and two a step
    // of the rounding, less the flat end's ring which the sides share; and
    // each end's own four.
    const sharp = roundedPrismGeometry(outlineFrom(SQUARE), 1, 0.1, 4, "+z");
    assert.equal(sharp.getAttribute("position").count, 4 * 2 * 5 + 4 + 4);
    assert.equal(welded(sharp).points.length, 4 * 6);
    // The sharp end's own vertices face straight out of it.
    const position = sharp.getAttribute("position");
    const normal = sharp.getAttribute("normal");
    let down = 0;
    for (let i = 0; i < position.count; i++)
      if (normal.getZ(i) === -1) {
        down++;
        near([position.getZ(i)], [-0.5]);
      } else assert.ok(normal.getZ(i) >= 0);
    assert.equal(down, 4);
    // A 32-gon: one vertex a place, but for the sharp end's ring.
    const smooth = roundedPrismGeometry(outlineFrom(ring(32)), 1, 0.1, 4, "+z");
    assert.equal(smooth.getAttribute("position").count, 32 * 7);
    // With no wall the rounding begins on the sharp end's ring.
    const dome = roundedPrismGeometry(outlineFrom(ring(32)), 0.1, 0.1, 4, "+z");
    assert.equal(dome.getAttribute("position").count, 32 * 6);
  });

  it("is what it was with both rims, named or not", () => {
    const outline = outlineFrom(ring(6));
    const implied = roundedPrismGeometry(outline, 1, 0.2, 4);
    const named = roundedPrismGeometry(outline, 1, 0.2, 4, "both");
    assert.deepEqual(
      [...implied.getAttribute("position").array],
      [...named.getAttribute("position").array],
    );
    assert.deepEqual(
      [...defined(implied.index).array],
      [...defined(named.index).array],
    );
    assert.equal(welded(implied).triangles.length, 4 * 6 * 5 - 4);
  });

  it("takes a radius of the whole depth for one rim, half of it for both", () => {
    assert.equal(maxRimRadiusForDepth(1), 0.5);
    assert.equal(maxRimRadiusForDepth(1, "both"), 0.5);
    assert.equal(maxRimRadiusForDepth(1, "+z"), 1);
    assert.equal(maxRimRadiusForDepth(-1, "-z"), 1);
    assert.ok(rimRadiusFitsDepth(1, 1, "+z"));
    assert.ok(!rimRadiusFitsDepth(1.001, 1, "-z"));
    assert.ok(!rimRadiusFitsDepth(0.501, 1));
  });
});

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

/** `bevel { radius; segments 4; <lines>; <body> }`, one statement a line. */
const bevelled = (lines: string, body: string, radius = 0.1) =>
  `bevel {\n radius ${radius}\n segments 4\n${lines ? ` ${lines}\n` : ""} ${body}\n}`;

/** The axes (0, 1, 2) along which every vertex of `world` is at one of the
 *  shape's two ends: the axis the rounded edges of a box run along. */
function straightAxes(world: THREE.BufferGeometry): number[] {
  const box = boxOf(world);
  const { points } = welded(world);
  return [0, 1, 2].filter((axis) =>
    points.every((point) => {
      const value = point.getComponent(axis);
      return (
        Math.abs(value - box.min.getComponent(axis)) < 1e-5 ||
        Math.abs(value - box.max.getComponent(axis)) < 1e-5
      );
    }),
  );
}

/** How wide `world` is across `across`, among its vertices at the low and at
 *  the high end of `along`: a rounded end is narrower by twice the radius. */
function endWidths(
  world: THREE.BufferGeometry,
  along: number,
  across: number,
): [number, number] {
  const box = boxOf(world);
  const { points } = welded(world);
  const width = (end: number): number => {
    const values = points
      .filter((point) => Math.abs(point.getComponent(along) - end) < 1e-5)
      .map((point) => point.getComponent(across));
    return Math.max(...values) - Math.min(...values);
  };
  return [
    width(box.min.getComponent(along)),
    width(box.max.getComponent(along)),
  ];
}

describe("bevel's `edges` in a script", () => {
  it("rounds the four edges of a cube along the axis it names, and no others", () => {
    (["x", "y", "z"] as const).forEach((name, axis) => {
      solid(bevelled(`edges ${name}`, "cube {\n  size 2 1 3\n }"), (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [2, 1, 3]);
        assert.equal(welded(world).triangles.length, 16 * 4 + 12);
        assert.deepEqual(straightAxes(world), [axis]);
        const exact = edgeRoundedVolume([2, 1, 3], 0.1, axis);
        const volume = volumeOf(world);
        assert.ok(volume <= exact && volume > exact * 0.999, `${volume}`);
      });
    });
  });

  it("reads the axis as the cube's own, wherever the cube is turned to", () => {
    // A quarter turn about X stands the cube's Z along Y.
    solid(
      bevelled(
        "edges z",
        "cube {\n  position 1 2 3\n  orientation 0 0 0.5\n  size 2 1 3\n }",
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [2, 3, 1]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [1, 2, 3]);
        assert.deepEqual(straightAxes(world), [1]);
      },
    );
    // A `rotate` in the block turns the cube and its axes with it; one
    // outside the block turns the result.
    for (const script of [
      bevelled("edges z", "rotate 0 0 0.5\n cube {\n  size 2 1 3\n }"),
      `rotate 0 0 0.5\n${bevelled("edges z", "cube {\n  size 2 1 3\n }")}`,
    ])
      solid(script, (world) => {
        near(sizeOf(world), [2, 3, 1]);
        assert.deepEqual(straightAxes(world), [1]);
      });
  });

  it("keeps the cube's material and name, and a mirrored cube the right way out", () => {
    build(
      bevelled(
        "edges y",
        'cube {\n  name "leg"\n  size 1 4 1\n  color 1 0 0\n  roughness 0.2\n }',
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        assert.equal(mesh.name, "leg");
        const material = mesh.material as THREE.MeshStandardMaterial;
        near(material.color.toArray(), [1, 0, 0]);
        near([material.roughness], [0.2]);
      },
    );
    for (const body of [
      "scale -1 1 1\n cube {\n  size 2 1 3\n }",
      "cube {\n  size 2 -1 3\n }",
      "scale 1 1 -2\n cube {\n  size 2 1 1.5\n }",
    ])
      solid(bevelled("edges x", body), (world) => {
        assert.equal(openEdges(world), 0, body);
        near(sizeOf(world), [2, 1, 3]);
        assert.ok(volumeOf(world) > 0, body);
        assert.deepEqual(straightAxes(world), [0]);
      });
  });

  it("takes a radius the whole cube would not: the side along the edges does not limit it", () => {
    // A plate 0.1 thick with its four corners rounded to 0.4.
    const plate = "cube {\n  size 2 1 0.1\n }";
    solid(bevelled("edges z", plate, 0.4), (world) => {
      assert.equal(openEdges(world), 0);
      near(sizeOf(world), [2, 1, 0.1]);
    });
    refused(
      bevelled("", plate, 0.4),
      /more than half the cube's shortest side — the most a cube of 2 x 1 x 0\.1 takes is 0\.05/,
    );
    // Exactly half the shorter side across: a slot.
    solid(bevelled("edges z", plate, 0.5), (world) => {
      assert.equal(openEdges(world), 0);
      assert.equal(welded(world).triangles.length, 16 * 4 + 4);
    });
  });

  it("sizes the box and not the rounding by a `scale` in the block", () => {
    solid(bevelled("edges y", "scale 4 1 2\n cube\n", 0.25), (world) => {
      near(sizeOf(world), [4, 1, 2]);
      const exact = edgeRoundedVolume([4, 1, 2], 0.25, 1);
      assert.ok(Math.abs(volumeOf(world) - exact) < exact * 0.002);
    });
  });

  it("is what `bevel` always did without the line, or with `edges all`", () => {
    const triangles = (script: string) =>
      solid(script, (world) => {
        assert.deepEqual(straightAxes(world), []);
        return welded(world).triangles.length;
      });
    const cube = "cube {\n  size 2 1 3\n }";
    const all = 8 * 16 + 24 * 4 + 12;
    assert.equal(triangles(bevelled("", cube)), all);
    assert.equal(triangles(bevelled("edges all", cube)), all);
    // The line may come after the cube, as `radius` may.
    solid(
      "bevel {\n cube {\n  size 2 1 3\n }\n edges z\n segments 2\n radius 0.1\n}",
      (world) => assert.deepEqual(straightAxes(world), [2]),
    );
  });

  it("draws a quarter of `detail` segments when it names none", () => {
    const triangles = (script: string) =>
      solid(script, (world) => welded(world).triangles.length);
    const body = "radius 0.1\n edges x\n cube\n}";
    assert.equal(triangles(`bevel {\n ${body}`), 16 * 8 + 12);
    assert.equal(triangles(`detail 16\nbevel {\n ${body}`), 16 * 4 + 12);
  });

  it("rounds what a custom block or a loop builds, and is a value", () => {
    build(
      "define post {\n option length 1\n bevel {\n  radius 0.02\n  edges y\n  cube {\n   position 0 length / 2 0\n   size 0.1 length 0.1\n  }\n }\n}\nfor x in (-1 1) {\n post {\n  position x 0 0\n  length 2\n }\n}\ndefine rail bevel {\n radius 0.02\n edges x\n cube {\n  size 2 0.1 0.1\n }\n}\nrail\nprint rail.bounds.size",
      (meshes) => {
        assert.equal(meshes.length, 3);
        for (const mesh of meshes) assert.equal(openEdges(mesh.geometry), 0);
        const post = at(meshes, 0);
        const world = post.geometry.clone().applyMatrix4(post.matrixWorld);
        near(sizeOf(world), [0.1, 2, 0.1]);
        near(boxOf(world).min.toArray(), [-1.05, 0, -0.05]);
        assert.deepEqual(straightAxes(world), [1]);
      },
    );
  });
});

describe("bevel's `rim` in a script", () => {
  const SLAB = "extrude {\n  size 2 2 1\n  square\n }";

  it("rounds the rim of the end it names, and leaves the other sharp", () => {
    const outline = outlineFrom([
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]);
    for (const [rim, widths] of [
      ["+z", [2, 1.6]],
      ["-z", [1.6, 2]],
    ] as const)
      solid(bevelled(`rim ${rim}`, SLAB, 0.2), (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [2, 2, 1]);
        assert.equal(welded(world).triangles.length, 2 * 4 * 6 - 4);
        near(endWidths(world, 2, 0), widths);
        near(endWidths(world, 2, 1), widths);
        const exact = oneRimVolume(outline, 1, 0.2);
        const volume = volumeOf(world);
        assert.ok(volume <= exact && volume > exact * 0.997, `${volume}`);
      });
  });

  it("reads the end as the extrude's own, wherever the extrude is turned to", () => {
    // A quarter turn about X stands the extrude's +Z up, along +Y.
    solid(
      bevelled(
        "rim +z",
        "extrude {\n  position 1 2 3\n  orientation 0 0 0.5\n  size 2 2 1\n  square\n }",
        0.2,
      ),
      (world) => {
        near(sizeOf(world), [2, 1, 2]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [1, 2, 3]);
        near(endWidths(world, 1, 0), [2, 1.6]);
      },
    );
    // A path turned in its own right takes the extrusion with it.
    solid(
      bevelled(
        "rim +z",
        "extrude {\n  path {\n   orientation 0 0 0.5\n   point -1 -1\n   point 1 -1\n   point 1 1\n   point -1 1\n   point -1 -1\n  }\n }",
        0.2,
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [2, 1, 2]);
        near(endWidths(world, 1, 0), [2, 1.6]);
      },
    );
  });

  it("rounds the same end of a mirrored extrude: the one its +z became", () => {
    // Mirrored across Z, the extrude's +Z end is the one at -Z.
    solid(bevelled("rim +z", `scale 1 1 -1\n ${SLAB}`, 0.2), (world) => {
      assert.equal(openEdges(world), 0);
      assert.ok(volumeOf(world) > 0);
      near(endWidths(world, 2, 0), [1.6, 2]);
    });
    // Mirrored across X, it is still the one at +Z.
    for (const body of [
      `scale -1 1 1\n ${SLAB}`,
      "extrude {\n  size -2 2 1\n  square\n }",
    ])
      solid(bevelled("rim +z", body, 0.2), (world) => {
        assert.equal(openEdges(world), 0, body);
        assert.ok(volumeOf(world) > 0, body);
        near(endWidths(world, 2, 0), [2, 1.6]);
      });
    // And an outline that is not its own reflection lands where the plain
    // extrude's does.
    const lopsided =
      "scale -1 1 1\n extrude {\n  path {\n   point 0 0\n   point 2 0\n   point 0 1\n   point 0 0\n  }\n }";
    const plain = solid(lopsided, (world) => boxOf(world));
    solid(bevelled("rim -z", lopsided), (world) => {
      near(boxOf(world).min.toArray(), plain.min.toArray());
      near(boxOf(world).max.toArray(), plain.max.toArray());
      const [low, high] = endWidths(world, 2, 0);
      near([high], [2]);
      assert.ok(low < high - 0.1);
    });
  });

  it("takes a radius of the whole depth, where no wall is left", () => {
    solid(
      bevelled("rim +z", "extrude {\n  size 2 2 0.2\n  circle\n }", 0.2),
      (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [2, 2, 0.2], 1e-4);
      },
    );
    refused(
      bevelled("", "extrude {\n  size 2 2 0.2\n  circle\n }", 0.2),
      /more than half the extrusion's depth/,
    );
  });

  it("is what `bevel` always did without the line, or with `rim both`", () => {
    for (const lines of ["", "rim both"])
      solid(bevelled(lines, SLAB, 0.2), (world) => {
        assert.equal(welded(world).triangles.length, 4 * 4 * 5 - 4);
        near(endWidths(world, 2, 0), [1.6, 1.6]);
      });
  });

  it("rounds a circle, a polygon, a roundrect and a path's outline", () => {
    for (const profile of [
      "circle",
      "polygon {\n   sides 6\n  }",
      "roundrect",
      "path {\n   point 0 1\n   curve 1 1\n   point 1 0\n   point 0 0\n   point 0 1\n  }",
    ])
      solid(bevelled("rim -z", `extrude {\n  ${profile}\n }`), (world) => {
        assert.equal(openEdges(world), 0, profile);
        assert.ok(volumeOf(world) > 0);
        const [low, high] = endWidths(world, 2, 0);
        assert.ok(low < high - 0.1, profile);
      });
  });
});

describe("what bevel refuses of a selection", () => {
  it("`edges` that names no axis, or two", () => {
    for (const edges of ["edges", "edges w", "edges 1", "edges +x", "edges -z"])
      refused(
        bevelled(edges, "cube"),
        /Parse error at line 4.*`bevel` needs `edges` to name the axis the rounded edges run along — `edges x`, `edges y` or `edges z` \(or `edges all`, which is what it does without the line\)/,
      );
    for (const edges of ["edges x y", "edges x z", "edges all x"])
      refused(
        bevelled(edges, "cube"),
        /Parse error at line 4.*`bevel` rounds the edges along one axis or all of them, not along two — `edges x`, `edges y`, `edges z` or no `edges` line/,
      );
  });

  it("`rim` that names no end of the extrusion", () => {
    for (const rim of ["rim", "rim z", "rim +x", "rim -y", "rim top", "rim 1"])
      refused(
        bevelled(rim, "extrude {\n  square\n }"),
        /Parse error at line 4.*`bevel` needs `rim` to name an end of the extrusion — `rim \+z` or `rim -z` \(or `rim both`, which is what it does without the line\); an `extrude` runs along its own Z/,
      );
    refused(
      bevelled("rim +z -z", "extrude {\n  square\n }"),
      /Parse error at line 4/,
    );
  });

  it("either line twice", () => {
    refused(
      bevelled("edges x\n edges y", "cube"),
      /Parse error at line 5.*`bevel` takes one `edges`/,
    );
    refused(
      bevelled("edges all\n edges y", "cube"),
      /`bevel` takes one `edges`/,
    );
    refused(
      bevelled("rim +z\n rim -z", "extrude {\n  square\n }"),
      /Parse error at line 5.*`bevel` takes one `rim`/,
    );
  });

  it("the other shape's line, naming the one that serves", () => {
    refused(
      `\n${bevelled("rim +z", "cube")}`,
      /`bevel` \(line 2\) has a `rim` line, which chooses an end of an `extrude` — of a `cube`, `edges x`, `edges y` or `edges z` chooses the four edges along that axis/,
    );
    refused(
      bevelled("edges z", "extrude {\n  square\n }"),
      /`bevel` \(line 1\) has an `edges` line, which chooses the edges of a `cube` along one axis — of an `extrude`, `rim \+z` or `rim -z` chooses the end whose rim is rounded, and the edges along it are the outline's own/,
    );
    // The lines that choose everything are either shape's.
    solid(bevelled("rim both", "cube"), (world) =>
      assert.equal(openEdges(world), 0),
    );
    solid(bevelled("edges all", "extrude {\n  square\n }"), (world) =>
      assert.equal(openEdges(world), 0),
    );
  });

  it("a radius the chosen edges are too large for, naming the most they take", () => {
    refused(
      bevelled("edges x", "cube {\n  size 5 1 2\n }", 0.6),
      /`bevel` \(line 1\) has a `radius` of 0\.6, more than half the cube's shorter side across its x edges — with `edges x` the most a cube of 5 x 1 x 2 takes is 0\.5/,
    );
    refused(
      bevelled("edges y", "scale 1 1 0.5\n cube {\n  size 5 1 2\n }", 0.6),
      /with `edges y` the most a cube of 5 x 1 x 1 takes is 0\.5/,
    );
    refused(
      bevelled("rim -z", "extrude {\n  size 4 4 1\n  square\n }", 1.2),
      /`bevel` \(line 1\) has a `radius` of 1\.2, more than the extrusion's depth — with `rim -z` the most an `extrude` 1 deep takes is 1/,
    );
    // One rim is still held to the outline: the end keeps every side.
    refused(
      bevelled("rim +z", "extrude {\n  size 1 1 4\n  square\n }", 0.5),
      /which leaves the ends no flat part — a side of the outline closes up at 0\.5/,
    );
  });

  it("what it refused before, with a selection as without", () => {
    refused(
      bevelled("edges x", "sphere"),
      /rounds a `cube` or a straight `extrude` only, for now/,
    );
    refused(
      bevelled("edges x", "cube\n cube"),
      /rounds one `cube` or `extrude`, and its block built 2 shapes/,
    );
    refused(
      bevelled("edges x", "scale 2 1 1\n rotate 0.125\n cube"),
      /cannot round a cube that is skewed or flattened/,
    );
    refused(
      bevelled(
        "rim +z",
        "extrude {\n  path {\n   point 0 0\n   point 1 0\n   point 0.2 0.2\n   point 0 1\n   point 0 0\n  }\n }",
      ),
      /cannot round an `extrude` whose outline is concave/,
    );
    refused(
      bevelled(
        "rim +z",
        "extrude {\n  circle\n  along path {\n   point 0 0\n   point 3 0\n  }\n }",
      ),
      /rounds a straight `extrude` only, for now — this one is swept `along` a path/,
    );
  });

  it("more vertices than the budget", () => {
    for (const script of [
      "bevel {\n radius 0.1\n segments 64\n edges x\n cube\n}",
      "bevel {\n radius 0.1\n segments 64\n rim +z\n extrude {\n  circle\n }\n}",
    ])
      assert.throws(
        () => astToThreeJS(parseShapeScript(script), { maxVertices: 1000 }),
        /exceeds 1000 vertices/,
      );
  });
});

describe("the names `edges` and `rim` stay the script's to use", () => {
  it("as a value, a function or a custom block, in a bevel too", () => {
    // A value of the name: the line is a statement, as it was.
    solid(
      "define edges 0.1\ndefine rim 2\nbevel {\n radius edges\n segments rim\n cube\n}",
      (world) => assert.equal(welded(world).triangles.length, 8 * 4 + 48 + 12),
    );
    // A custom block of the name builds the cube.
    solid(
      "define rim {\n cube {\n  size 2 1 1\n }\n}\nbevel {\n radius 0.1\n segments 2\n edges x\n rim\n}",
      (world) => {
        near(sizeOf(world), [2, 1, 1]);
        assert.deepEqual(straightAxes(world), [0]);
      },
    );
    solid(
      "define edges {\n extrude {\n  square\n }\n}\nbevel {\n radius 0.1\n segments 2\n rim -z\n edges\n}",
      (world) => near(endWidths(world, 2, 0), [0.8, 1]),
    );
    // Outside a bevel neither word means anything of this package's.
    build(
      "define edges 3\ndefine rim(n) {\n n * 2\n}\ncube {\n size rim(edges)\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [6, 6, 6]),
    );
  });

  it("and an axis is a name, not the script's value of that name", () => {
    solid(
      "define z 5\ndefine x 7\nbevel {\n radius 0.1\n segments 2\n edges z\n cube {\n  size 2 1 3\n }\n}",
      (world) => assert.deepEqual(straightAxes(world), [2]),
    );
  });
});

describe("a selected bevel in a boolean", () => {
  const SLAB = outlineFrom([
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]);
  // The cylinder stands along Y: through the box's two flat ends, and
  // through the two walls of the extrusion it meets.
  const DRILLED_BOX =
    "difference {\n bevel {\n  radius 0.2\n  segments 6\n  edges y\n  cube {\n   size 2 1 2\n   color 1 0 0\n  }\n }\n cylinder {\n  size 0.5 3\n }\n}";
  const DRILLED_SLAB =
    "difference {\n bevel {\n  radius 0.2\n  segments 6\n  rim +z\n  extrude {\n   size 2 2 1\n   color 1 0 0\n   square\n  }\n }\n cylinder {\n  size 0.5 3\n }\n}";
  const volumes = {
    box: edgeRoundedVolume([2, 1, 2], 0.2, 1) - Math.PI * 0.25 ** 2,
    slab: oneRimVolume(SLAB, 1, 0.2) - Math.PI * 0.25 ** 2 * 2,
  };

  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      for (const [script, size, exact] of [
        [DRILLED_BOX, [2, 1, 2], volumes.box],
        [DRILLED_SLAB, [2, 2, 1], volumes.slab],
      ] as const)
        build(
          script,
          (meshes) => {
            assert.equal(meshes.length, 1);
            const mesh = at(meshes, 0);
            const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
            near(sizeOf(world), size, 1e-4);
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
    // A pocket the shape of a rounded bar, sunk half its height into a block.
    const POCKET =
      "difference {\n cube {\n  size 3 1 3\n }\n bevel {\n  radius 0.2\n  segments 6\n  edges y\n  cube {\n   position 0 0.5 0\n   size 2 1 1\n  }\n }\n}";
    // Two domes back to back: their sharp ends overlap.
    const JOINED =
      "union {\n bevel {\n  radius 0.3\n  rim +z\n  extrude {\n   position 0 0 0.2\n   size 1 1 0.5\n   circle\n  }\n }\n bevel {\n  radius 0.3\n  rim -z\n  extrude {\n   position 0 0 -0.2\n   size 1 1 0.5\n   circle\n  }\n }\n}";
    for (const engine of ["three-bvh-csg", "manifold"] as const) {
      build(
        POCKET,
        (meshes) => {
          const mesh = at(meshes, 0);
          const volume = volumeOf(
            mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
          );
          const sunk = edgeRoundedVolume([2, 1, 1], 0.2, 1) / 2;
          assert.ok(Math.abs(volume - (9 - sunk)) < 0.02, `${volume}`);
        },
        engine,
      );
      build(
        JOINED,
        (meshes) => {
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
          near(sizeOf(world), [1, 1, 0.9], 1e-3);
          // The two together are one pill 0.9 long, rounded at both ends.
          const one = oneRimVolume(outlineFrom(ring(32)), 0.45, 0.3);
          const volume = volumeOf(world);
          assert.ok(Math.abs(volume - 2 * one) < one * 0.02, `${volume}`);
        },
        engine,
      );
    }
  });
});

describe("a selected bevel in the exports", () => {
  const BAR =
    "bevel {\n radius 0.1\n segments 4\n edges z\n cube {\n  size 2 1 0.6\n }\n}";
  const BAR_TRIANGLES = 16 * 4 + 12;
  const CAP =
    "bevel {\n radius 0.1\n segments 4\n rim +z\n extrude {\n  size 2 2 0.6\n  polygon {\n   sides 6\n  }\n }\n}";
  const CAP_TRIANGLES = 2 * 6 * 6 - 4;

  it("prints as one closed body of the shape's size", async () => {
    const bar = await shapeScriptToPrintableStl(BAR, { unitScale: 10 });
    assert.equal(bar.report.parts, 1);
    assert.equal(bar.report.bodies, 1);
    assert.equal(bar.report.genus, 0);
    assert.equal(bar.report.nonManifoldEdges, 0);
    assert.deepEqual(bar.report.warnings, []);
    assert.deepEqual(bar.report.skipped, []);
    // Print coordinates: Z up.
    near(bar.report.sizeMm, [20, 6, 10], 1e-3);
    const barExact = edgeRoundedVolume([20, 10, 6], 1, 2);
    assert.ok(Math.abs(bar.report.volumeMm3 - barExact) < barExact * 0.005);
    assert.equal(
      new DataView(bar.stl.buffer).getUint32(80, true),
      BAR_TRIANGLES,
    );

    const cap = await shapeScriptToPrintableStl(CAP, { unitScale: 10 });
    assert.equal(cap.report.parts, 1);
    assert.equal(cap.report.bodies, 1);
    assert.equal(cap.report.genus, 0);
    assert.equal(cap.report.nonManifoldEdges, 0);
    assert.deepEqual(cap.report.warnings, []);
    assert.deepEqual(cap.report.skipped, []);
    near(cap.report.sizeMm, [20, 6, 20 * Math.cos(Math.PI / 6)], 1e-3);
    const capExact = oneRimVolume(outlineFrom(ring(6, 10)), 6, 1);
    assert.ok(Math.abs(cap.report.volumeMm3 - capExact) < capExact * 0.005);
    assert.equal(
      new DataView(cap.stl.buffer).getUint32(80, true),
      CAP_TRIANGLES,
    );
  });

  it("prints closed at the largest radius, with a round outline, and when drilled", async () => {
    for (const script of [
      // A slot, a rod, a plate with its corners rounded past its thickness.
      "bevel {\n radius 0.5\n segments 5\n edges z\n cube {\n  size 2 1 3\n }\n}",
      "bevel {\n radius 0.5\n edges y\n cube {\n  size 1 4 1\n }\n}",
      "bevel {\n radius 0.4\n edges z\n cube {\n  size 2 1 0.1\n }\n}",
      "bevel {\n radius 0.1\n segments 1\n edges x\n cube {\n  orientation 0.1 0.2 0.3\n }\n}",
      // A dome with no wall, a puck, a chamfered tile.
      "bevel {\n radius 0.3\n rim +z\n extrude {\n  size 2 2 0.3\n  circle\n }\n}",
      "bevel {\n radius 0.2\n rim -z\n extrude {\n  circle\n }\n}",
      "bevel {\n radius 0.1\n segments 1\n rim +z\n extrude {\n  roundrect\n }\n}",
    ]) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.genus, 0, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
    for (const script of [
      "difference {\n bevel {\n  radius 0.2\n  edges y\n  cube {\n   size 2 1 2\n  }\n }\n cylinder {\n  size 0.5 3\n }\n}",
      "difference {\n bevel {\n  radius 0.2\n  rim +z\n  extrude {\n   size 2 2 1\n   circle\n  }\n }\n cylinder {\n  orientation 0 0 0.5\n  size 0.5 3\n }\n}",
    ]) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.genus, 1, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    for (const [script, triangles, size] of [
      [BAR, BAR_TRIANGLES, [2, 1, 0.6]],
      [CAP, CAP_TRIANGLES, [2, 2 * Math.cos(Math.PI / 6), 0.6]],
    ] as const) {
      const stl = await shapeScriptToStl(script);
      assert.equal(new DataView(stl.buffer).getUint32(80, true), triangles);
      assert.equal(stl.byteLength, 84 + triangles * 50);

      const glb = await shapeScriptToGlb(script);
      const view = new DataView(glb.buffer);
      const json = JSON.parse(
        new TextDecoder().decode(
          glb.subarray(20, 20 + view.getUint32(12, true)),
        ),
      ) as {
        meshes: { primitives: { attributes: Record<string, number> }[] }[];
        accessors: { count: number; min?: number[]; max?: number[] }[];
      };
      assert.equal(json.meshes.length, 1);
      const attributes = at(at(json.meshes, 0).primitives, 0).attributes;
      const position = at(json.accessors, attributes.POSITION ?? -1);
      near(
        position.min ?? [],
        size.map((side) => -side / 2),
      );
      near(
        position.max ?? [],
        size.map((side) => side / 2),
      );
      assert.ok(attributes.NORMAL !== undefined, "normals are written");

      const usdz = await shapeScriptToUsdz(script);
      assert.ok(usdz.byteLength > 1000);
      assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

      build(script, (meshes) => {
        const report = shapeReportOf(at(meshes, 0));
        near(report.size ?? [], [...size]);
        assert.equal(report.triangles, triangles);
        assert.deepEqual(report.warnings, []);
      });
    }
  });
});

describe("the chair and the wristwatch", () => {
  const scriptOf = (name: string): string =>
    String(
      (
        samples.find((sample) => sample.name === name)?.args as
          { script?: string } | undefined
      )?.script,
    );

  for (const [name, parts, size] of [
    ["BevelChair", 16, [0.9, 1.9, 0.9]],
    ["BevelWatch", 32, [4.35, 8.7, 1]],
  ] as const) {
    it(`${name} is built of selected bevels, every part a closed solid`, () => {
      const script = scriptOf(name);
      // One definition of each kind of part, placed again and again.
      assert.match(script, /^\s+edges [xyz]$/m);
      assert.match(script, /^\s+rim \+z$/m);
      build(script, (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, parts);
        const all = new THREE.Box3();
        for (const mesh of meshes) {
          const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
          // (A boolean's result is closed as the print reads it, below: the
          // engine does not write its cuts' vertices at one exact place.)
          if (name !== "BevelWatch" || mesh !== at(meshes, 0))
            assert.equal(openEdges(world), 0, mesh.name);
          assert.ok(volumeOf(world) > 0);
          all.union(boxOf(world));
          world.dispose();
        }
        near(all.getSize(new THREE.Vector3()).toArray(), [...size], 1e-4);
      });
    });

    it(`${name} prints as one piece`, async () => {
      await loadManifold();
      const { report } = await shapeScriptToPrintableStl(scriptOf(name));
      assert.equal(report.parts, parts);
      assert.equal(report.bodies, 1);
      assert.equal(report.cavities, 0);
      assert.equal(report.nonManifoldEdges, 0);
      assert.deepEqual(report.warnings, []);
      assert.deepEqual(report.skipped, []);
    });
  }

  it("the chair stands on its four legs and its seat is square underneath", () => {
    build(scriptOf("BevelChair"), (meshes) => {
      const worlds = meshes.map((mesh) =>
        mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
      );
      // Four parts reach the floor, each with a flat foot of its full size.
      const feet = worlds.filter(
        (world) => Math.abs(boxOf(world).min.y) < 1e-6,
      );
      assert.equal(feet.length, 4);
      for (const foot of feet) assert.deepEqual(straightAxes(foot), [1]);
      // The seat: rounded on top, the outline's full size underneath.
      const seat = defined(
        worlds.find((world) => Math.abs(at(sizeOf(world), 0) - 0.9) < 1e-6),
      );
      const [under, top] = endWidths(seat, 1, 0);
      near([under], [0.9]);
      near([top], [0.9 - 2 * 0.03]);
    });
  });

  it("the watch's case is rounded on top, flat at the back, and recessed", () => {
    for (const engine of ["three-bvh-csg", "manifold"] as const)
      build(
        scriptOf("BevelWatch"),
        (meshes) => {
          const body = at(meshes, 0);
          const world = body.geometry.clone().applyMatrix4(body.matrixWorld);
          near(sizeOf(world), [4, 4, 1], 1e-4);
          const [back, front] = endWidths(world, 2, 0);
          near([back], [4], 1e-4);
          // (A circle of 48 sides: its corners move in along their
          // bisectors, a little further than the sides do.)
          near([front], [4 - (2 * 0.3) / Math.cos(Math.PI / 48)], 1e-4);
          // The case less the dial's recess, 0.2 deep.
          const whole = oneRimVolume(outlineFrom(ring(48, 2)), 1, 0.3);
          const recess = Math.PI * 1.6 ** 2 * 0.2;
          const volume = volumeOf(world);
          assert.ok(
            Math.abs(volume - (whole - recess)) < whole * 0.01,
            `${volume}`,
          );
        },
        engine,
      );
  });
});
