// `tube { point x y z radius r … }`: a round tube through points in space,
// with a radius at each. The geometry on its own first (closed, as thick as
// its stations say, mitred at a bend, its frame carried without a twist),
// the curve `smooth` draws and what `tubeProblem` refuses; then the block in
// a script: what it takes, what it refuses and why, and that a boolean and
// every export read it as a solid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  MAX_TUBE_POINTS,
  MAX_TUBE_SIDES,
  MAX_TUBE_STEPS,
  MAX_TUBE_TURN,
  coincidentPoint,
  smoothTube,
  tubeGeometry,
  tubeProblem,
  tubeStationCount,
  tubeVertexBound,
  type TubePoint,
  type TubeVector,
} from "../src/shapescript/tube";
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

type Triple = [number, number, number];

/** Stations from `[x, y, z, radius]` rows. */
const stationsOf = (...rows: [number, number, number, number][]): TubePoint[] =>
  rows.map(([x, y, z, radius]) => ({ position: [x, y, z], radius }));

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

const triangleCount = (geometry: THREE.BufferGeometry): number =>
  (geometry.index?.count ?? 0) / 3;
const vertexCount = (geometry: THREE.BufferGeometry): number =>
  geometry.getAttribute("position").count;

/** The area of a ring of `sides` sides drawn inside a circle of radius 1. */
const ringArea = (sides: number): number =>
  (sides / 2) * Math.sin((2 * Math.PI) / sides);

/** The volume of a straight piece `length` long from radius `from` to `to`. */
const pieceVolume = (
  sides: number,
  length: number,
  from: number,
  to: number,
): number => (ringArea(sides) * length * (from ** 2 + from * to + to ** 2)) / 3;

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

/** Ring `ring`'s vertices: the side's rings come first in a geometry, each
 *  `sides` vertices in order. */
function ringOf(
  geometry: THREE.BufferGeometry,
  ring: number,
  sides: number,
): THREE.Vector3[] {
  const position = geometry.getAttribute("position");
  return Array.from({ length: sides }, (_, j) =>
    new THREE.Vector3().fromBufferAttribute(position, ring * sides + j),
  );
}

/** How far `point` is from the line through `from` and `to`. */
function distanceToLine(
  point: THREE.Vector3,
  from: TubeVector,
  to: TubeVector,
): number {
  const start = new THREE.Vector3(...from);
  const along = new THREE.Vector3(...to).sub(start).normalize();
  const offset = point.clone().sub(start);
  return offset.addScaledVector(along, -offset.dot(along)).length();
}

describe("tubeGeometry", () => {
  it("draws a straight tube as a closed prism of its ring", () => {
    for (const sides of [3, 8, 16, 64]) {
      const geometry = tubeGeometry(
        stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0.5]),
        sides,
      );
      assert.equal(openEdges(geometry), 0);
      assert.equal(triangleCount(geometry), 4 * sides);
      near([volumeOf(geometry)], [ringArea(sides) * 0.25 * 2], 1e-5);
      near([boxOf(geometry).min.y, boxOf(geometry).max.y], [0, 2]);
    }
    // A ring of an even number of sides reaches the radius on both axes.
    near(
      sizeOf(tubeGeometry(stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0.5]), 16)),
      [1, 2, 1],
    );
  });

  it("takes a radius at each station: the volume is the pieces' own", () => {
    const stations = stationsOf(
      [0, 0, 0, 0.5],
      [0, 1, 0, 0.3],
      [0, 3, 0, 0.4],
      [0, 3.5, 0, 0.3],
    );
    const geometry = tubeGeometry(stations, 12);
    assert.equal(openEdges(geometry), 0);
    assert.equal(triangleCount(geometry), 3 * 24 + 24);
    near(
      [volumeOf(geometry)],
      [
        pieceVolume(12, 1, 0.5, 0.3) +
          pieceVolume(12, 2, 0.3, 0.4) +
          pieceVolume(12, 0.5, 0.4, 0.3),
      ],
      1e-5,
    );
    // Each ring is its station's radius from the axis (the tapers change
    // gently here, so each station has the one ring).
    stations.forEach((station, i) => {
      for (const corner of ringOf(geometry, i, 12))
        near(
          [distanceToLine(corner, [0, 0, 0], [0, 1, 0]), corner.y],
          [station.radius, at(station.position, 1)],
        );
    });
  });

  it("ends in a point where an end's radius is 0, with no cap there", () => {
    const cone = tubeGeometry(stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0]), 10);
    assert.equal(openEdges(cone), 0);
    assert.equal(triangleCount(cone), 10 + 10);
    near([volumeOf(cone)], [pieceVolume(10, 2, 0.5, 0)], 1e-6);
    near([boxOf(cone).max.y], [2]);

    const spindle = tubeGeometry(
      stationsOf([0, 0, 0, 0], [1, 0, 0, 0.4], [3, 0, 0, 0]),
      10,
    );
    assert.equal(openEdges(spindle), 0);
    assert.equal(triangleCount(spindle), 20);
    near(
      [volumeOf(spindle)],
      [pieceVolume(10, 1, 0, 0.4) + pieceVolume(10, 2, 0.4, 0)],
      1e-6,
    );
  });

  it("mitres a bend: both pieces stay as thick as their stations up to the joint", () => {
    const corners: TubeVector[] = [
      [0, 0, 0],
      [0, 2, 0],
      [3, 2, 0],
      [3, 2, 1.5],
    ];
    const sides = 12;
    const geometry = tubeGeometry(
      corners.map((position) => ({ position, radius: 0.3 })),
      sides,
    );
    assert.equal(openEdges(geometry), 0);
    // A piece cut by a plane through a point of its axis holds what a square
    // cut would: the volume is the ring's area along the centre line.
    near([volumeOf(geometry)], [ringArea(sides) * 0.09 * (2 + 3 + 1.5)], 1e-5);
    // Every corner of the mesh but the caps' centres is the radius from the
    // axis of a piece it belongs to.
    for (const point of welded(geometry).points) {
      const offsets = [0, 1, 2].map((k) =>
        distanceToLine(point, at(corners, k), at(corners, k + 1)),
      );
      const least = Math.min(...offsets);
      assert.ok(
        Math.abs(least - 0.3) < 1e-5 || least < 1e-6,
        `${point.toArray().join(", ")} is ${least} from the axis`,
      );
    }
    // The joint's ring is in the plane that halves the turn.
    for (const corner of ringOf(geometry, 1, sides))
      near([corner.x + corner.y], [2], 1e-5);
  });

  it("keeps a crease at a sharp joint and shades a gentle one smooth", () => {
    const sides = 8;
    const caps = 2 * (sides + 1);
    const bent = (turn: number) =>
      tubeGeometry(
        stationsOf(
          [0, 0, 0, 0.2],
          [0, 2, 0, 0.2],
          [2 * Math.sin(turn), 2 + 2 * Math.cos(turn), 0, 0.2],
        ),
        sides,
      );
    assert.equal(vertexCount(bent(Math.PI / 2)), 4 * sides + caps);
    assert.equal(vertexCount(bent(Math.PI / 9)), 3 * sides + caps);
    // A change of taper is a crease too: a cylinder that runs into a cone.
    const shouldered = tubeGeometry(
      stationsOf([0, 0, 0, 0.5], [0, 1, 0, 0.5], [0, 1.2, 0, 0.1]),
      sides,
    );
    assert.equal(vertexCount(shouldered), 4 * sides + caps);
    // Either way the mesh is the same surface.
    assert.equal(triangleCount(bent(Math.PI / 2)), triangleCount(bent(0.3)));
    for (const geometry of [bent(Math.PI / 2), bent(0.3), shouldered])
      assert.equal(openEdges(geometry), 0);
  });

  it("has unit normals that face out of every triangle", () => {
    for (const stations of [
      stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0.5]),
      stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0]),
      stationsOf([0, 0, 0, 0.2], [0, 2, 0, 0.3], [2, 2, 0, 0.2], [3, 3, 1, 0]),
      stationsOf([1, 1, 1, 0.1], [2, 3, 4, 0.2], [2, 4, 6, 0.1]),
    ]) {
      const geometry = tubeGeometry(stations, 9);
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const index = geometry.index;
      assert.ok(index);
      for (let i = 0; i < normal.count; i++)
        near(
          [new THREE.Vector3().fromBufferAttribute(normal, i).length()],
          [1],
        );
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((j) =>
          new THREE.Vector3().fromBufferAttribute(position, index.getX(i + j)),
        ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
        const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        for (const j of [0, 1, 2]) {
          const own = new THREE.Vector3().fromBufferAttribute(
            normal,
            index.getX(i + j),
          );
          assert.ok(face.dot(own) > 0.3, `triangle ${i / 3} faces in`);
        }
      }
    }
  });

  it("carries its frame round a bend without a twist, through the vertical too", () => {
    // Three quarters of a circle in a plane: the tube points straight up,
    // straight down and along every axis of the plane on the way. A frame
    // carried without a twist keeps each side of the ring at one height
    // above the plane all the way round.
    const sides = 8;
    const arc = (tilt: THREE.Quaternion): TubePoint[] =>
      Array.from({ length: 37 }, (_, i) => {
        const angle = (i / 36) * 1.5 * Math.PI;
        const place = new THREE.Vector3(
          2 * Math.cos(angle),
          2 * Math.sin(angle),
          0,
        ).applyQuaternion(tilt);
        return { position: place.toArray(), radius: 0.3 };
      });
    for (const tilt of [
      new THREE.Quaternion(),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.7, -1.1, 2.3)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
    ]) {
      const stations = arc(tilt);
      assert.equal(tubeProblem(stations), undefined);
      const geometry = tubeGeometry(stations, sides);
      assert.equal(openEdges(geometry), 0);
      const above = new THREE.Vector3(0, 0, 1).applyQuaternion(tilt);
      const first = ringOf(geometry, 0, sides).map((corner) =>
        corner.dot(above),
      );
      // Not a ring that lies in the plane: its sides differ in height.
      assert.ok(Math.max(...first) - Math.min(...first) > 0.4);
      for (let ring = 1; ring < stations.length; ring++)
        near(
          ringOf(geometry, ring, sides).map((corner) => corner.dot(above)),
          first,
          1e-5,
        );
    }
  });

  it("starts its first ring the same way for the same first piece", () => {
    // The start depends on the first piece only: a tube that goes on
    // elsewhere starts where a straight one does.
    const straight = tubeGeometry(
      stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0.5]),
      6,
    );
    const bent = tubeGeometry(
      stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0.5], [1, 3, 2, 0.5]),
      6,
    );
    ringOf(straight, 0, 6).forEach((corner, j) =>
      near(corner.toArray(), at(ringOf(bent, 0, 6), j).toArray()),
    );
    near(at(ringOf(straight, 0, 6), 0).toArray(), [0.5, 0, 0]);
  });

  it("stays within the vertices it is budgeted", () => {
    const stations = stationsOf(
      [0, 0, 0, 0.2],
      [0, 2, 0, 0.2],
      [2, 2, 0, 0.2],
      [2, 2, 2, 0.2],
    );
    const geometry = tubeGeometry(stations, 8);
    assert.equal(vertexCount(geometry), tubeVertexBound(4, 8) - 2 * 8);
    assert.equal(tubeStationCount(4, 1), 4);
    assert.equal(tubeStationCount(4, 8), 25);
  });
});

describe("smoothTube", () => {
  const points = stationsOf(
    [0, 0, 0, 0.5],
    [0, 2, 0, 0.2],
    [1.5, 3, 1, 0.2],
    [4, 3, 1, 0.4],
  );

  it("draws a curve through every point, in `steps` pieces between each two", () => {
    const stations = smoothTube(points, 6);
    assert.equal(stations.length, tubeStationCount(points.length, 6));
    points.forEach((point, i) => {
      const station = at(stations, i * 6);
      assert.deepEqual(station.position, point.position);
      assert.equal(station.radius, point.radius);
      assert.deepEqual([station.source, station.exact], [i, true]);
    });
    assert.deepEqual(
      [at(stations, 8).source, at(stations, 8).exact],
      [1, false],
    );
    assert.equal(tubeProblem(stations), undefined);
  });

  it("turns less at each station than the points' own corners", () => {
    const turnAt = (stations: readonly TubePoint[], i: number): number => {
      const [before, here, after] = [i - 1, i, i + 1].map(
        (j) => new THREE.Vector3(...at(stations, j).position),
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      return here.clone().sub(before).angleTo(after.clone().sub(here));
    };
    const stations = smoothTube(points, 8);
    let sharpest = 0;
    for (let i = 1; i + 1 < stations.length; i++)
      sharpest = Math.max(sharpest, turnAt(stations, i));
    assert.ok(turnAt(points, 1) > 0.9);
    assert.ok(sharpest < 0.35, `${sharpest}`);
  });

  it("eases the radius from point to point without passing either", () => {
    const stations = smoothTube(points, 8);
    for (const station of stations) {
      if (station.exact) continue;
      const from = at(points, station.source).radius;
      const to = at(points, station.source + 1).radius;
      assert.ok(station.radius >= Math.min(from, to) - 1e-12);
      assert.ok(station.radius <= Math.max(from, to) + 1e-12);
    }
    // Between two points of one radius it does not swell or dip.
    for (const station of stations.slice(9, 16))
      near([station.radius], [0.2], 1e-12);
    // Down to a pointed end and no further.
    const tip = smoothTube(
      stationsOf([0, 0, 0, 0], [0, 1, 0, 0.3], [0, 3, 0, 0]),
      8,
    );
    for (const station of tip.slice(1, -1)) assert.ok(station.radius > 0);
  });

  it("leaves points in a line in a line", () => {
    const stations = smoothTube(
      stationsOf([0, 0, 0, 0.1], [1, 0, 0, 0.1], [4, 0, 0, 0.1]),
      5,
    );
    let last = -1;
    for (const station of stations) {
      const [x, y, z] = station.position;
      near([y, z], [0, 0], 1e-12);
      assert.ok(x > last);
      last = x;
    }
  });
});

describe("tubeProblem", () => {
  it("passes a tube with room for its bends", () => {
    assert.equal(
      tubeProblem(stationsOf([0, 0, 0, 0.5], [0, 2, 0, 0.5], [2, 2, 0, 0.5])),
      undefined,
    );
    assert.equal(
      tubeProblem(stationsOf([0, 0, 0, 5], [0, 0.1, 0, 5])),
      undefined,
    );
  });

  it("finds two stations at one place", () => {
    const stations = stationsOf(
      [0, 0, 0, 0.1],
      [0, 1, 0, 0.1],
      [0, 1, 0, 0.1],
      [0, 2, 0, 0.1],
    );
    assert.equal(coincidentPoint(stations), 2);
    assert.deepEqual(tubeProblem(stations), { kind: "coincident", at: 2 });
    assert.equal(coincidentPoint(stations.slice(0, 2)), undefined);
  });

  it("finds a turn sharper than the limit, and takes one at it", () => {
    const turned = (halfTurns: number) =>
      stationsOf(
        [0, 0, 0, 0.01],
        [0, 2, 0, 0.01],
        [
          2 * Math.sin(halfTurns * Math.PI),
          2 + 2 * Math.cos(halfTurns * Math.PI),
          0,
          0.01,
        ],
      );
    assert.equal(tubeProblem(turned(MAX_TUBE_TURN)), undefined);
    assert.equal(tubeProblem(turned(0.5)), undefined);
    const back = tubeProblem(turned(1));
    assert.deepEqual(back, { kind: "reversal", at: 1, turn: 1 });
    const sharp = tubeProblem(turned(0.8));
    assert.equal(sharp?.kind, "reversal");
    assert.ok(sharp?.kind === "reversal" && Math.abs(sharp.turn - 0.8) < 1e-9);
  });

  it("finds a piece too short for the mitres at its ends", () => {
    // A right angle's mitre reaches the radius along each piece.
    const elbow = (leg: number) =>
      stationsOf([0, 0, 0, 0.5], [0, leg, 0, 0.5], [2, leg, 0, 0.5]);
    assert.equal(tubeProblem(elbow(0.51)), undefined);
    const tight = tubeProblem(elbow(0.3));
    assert.ok(tight?.kind === "tight");
    assert.equal(tight.from, 0);
    near([tight.radius, tight.needed, tight.length], [0.5, 0.5, 0.3], 1e-9);
    assert.equal(tubeProblem(elbow(0.5))?.kind, "tight");
    // Two bends share the piece between them, and the thicker end counts.
    const zigzag = (middle: number, radius: number) =>
      stationsOf(
        [0, 0, 0, 0.1],
        [0, 2, 0, radius],
        [middle, 2, 0, 0.1],
        [middle, 4, 0, 0.1],
      );
    assert.equal(tubeProblem(zigzag(0.25, 0.1)), undefined);
    const shared = tubeProblem(zigzag(0.25, 0.2));
    assert.ok(shared?.kind === "tight");
    assert.equal(shared.from, 1);
  });

  it("is the rule that a curve bends wider than its tube is thick", () => {
    const circle = (bend: number, radius: number): TubePoint[] =>
      Array.from({ length: 49 }, (_, i) => {
        const angle = (i / 48) * Math.PI;
        return {
          position: [bend * Math.cos(angle), bend * Math.sin(angle), 0],
          radius,
        };
      });
    assert.equal(tubeProblem(circle(1, 0.95)), undefined);
    assert.equal(tubeProblem(circle(1, 1.05))?.kind, "tight");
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

/** `tube { <lines> }`, one statement a line. */
const tube = (...lines: string[]) => `tube {\n ${lines.join("\n ")}\n}`;

const POST = tube("point 0 0 0 radius 0.5", "point 0 2 0 radius 0.5");

describe("tube in a script", () => {
  it("draws a tube through its points, a radius at each", () => {
    solid(POST, (world) => {
      assert.equal(openEdges(world), 0);
      near(sizeOf(world), [1, 2, 1]);
      near([volumeOf(world)], [ringArea(32) * 0.25 * 2], 1e-5);
    });
    solid(
      tube(
        "sides 12",
        "point 0 0 0 radius 0.5",
        "point 0 1 0 radius 0.3",
        "point 0 3 0 radius 0.4",
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        near(
          [volumeOf(world)],
          [pieceVolume(12, 1, 0.5, 0.3) + pieceVolume(12, 2, 0.3, 0.4)],
          1e-5,
        );
      },
    );
  });

  it("is `detail` sides round, or the `sides` it names", () => {
    const triangles = (script: string) => solid(script, triangleCount);
    assert.equal(triangles(POST), 4 * 32);
    assert.equal(triangles(`detail 8\n${POST}`), 4 * 8);
    assert.equal(
      triangles(
        tube("detail 12", "point 0 0 0 radius 1", "point 0 1 0 radius 1"),
      ),
      4 * 12,
    );
    assert.equal(
      triangles(
        tube("sides 6", "point 0 0 0 radius 1", "point 0 1 0 radius 1"),
      ),
      4 * 6,
    );
    // Not above the most a tube has, whatever `detail` is.
    assert.equal(triangles(`detail 200\n${POST}`), 4 * MAX_TUBE_SIDES);
  });

  it("takes the block's `radius` for the points that name none", () => {
    solid(
      tube(
        "sides 8",
        "radius 0.25",
        "point 0 0 0",
        "point 0 1 0 radius 0.5",
        "point 0 2 0",
      ),
      (world) =>
        near([volumeOf(world)], [2 * pieceVolume(8, 1, 0.25, 0.5)], 1e-5),
    );
  });

  it("reads one to three coordinates, a vector, and what a loop makes", () => {
    const boxes = [
      tube("radius 0.5", "sides 4", "point 0", "point 3"),
      tube("radius 0.5", "sides 4", "point 0 0", "point 3 0"),
      tube("radius 0.5", "sides 4", "point 0 0 0", "point 3 0 0"),
      `define far (3 0 0)\n${tube("radius 0.5", "sides 4", "point (0 0 0)", "point far")}`,
      tube(
        "define reach 3",
        "sides 4",
        "for i in 0 to 3 {",
        " point i * reach / 3 radius 0.5",
        "}",
      ),
    ].map((script) => solid(script, (world) => boxOf(world).clone()));
    for (const box of boxes) {
      near(box.min.toArray(), at(boxes, 0).min.toArray());
      near(box.max.toArray(), at(boxes, 0).max.toArray());
    }
    near([at(boxes, 0).min.x, at(boxes, 0).max.x], [0, 3]);
    // The radius is one expression: arithmetic, not a list.
    solid(
      tube("sides 4", "point 0 0 0 radius 1 - 0.5", "point 3 0 0 radius 0.5"),
      (world) => near(boxOf(world).max.toArray(), at(boxes, 0).max.toArray()),
    );
  });

  it("is placed, sized, coloured and named as a shape is", () => {
    build(
      tube(
        "position 1 2 3",
        "orientation 0.5",
        "size 2",
        "color 1 0 0",
        'name "branch"',
        "point 0 0 0 radius 0.5",
        "point 0 2 0 radius 0.5",
      ),
      (meshes) => {
        const mesh = at(meshes, 0);
        assert.equal(mesh.name, "branch");
        const color = (mesh.material as THREE.MeshStandardMaterial).color;
        near(color.toArray(), [1, 0, 0]);
        const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        // Twice the size, on its side (a quarter turn about Z), then moved.
        near(sizeOf(world), [4, 2, 2]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [3, 2, 3]);
        world.dispose();
      },
    );
    // Transforms round it apply as to any shape.
    solid(`translate 0 1 0\nscale 1 2 1\n${POST}`, (world) => {
      assert.equal(openEdges(world), 0);
      near(sizeOf(world), [1, 4, 1]);
      near([boxOf(world).min.y], [1]);
      assert.ok(volumeOf(world) > 0);
    });
  });

  it("draws a curve through the points with `smooth`", () => {
    const BEND = [
      "radius 0.1",
      "sides 6",
      "point 0 0 0",
      "point 0 2 0",
      "point 2 2 0",
      "point 2 2 2",
    ];
    const pieces = (script: string) =>
      solid(script, (world) => {
        assert.equal(openEdges(world), 0);
        return (triangleCount(world) - 2 * 6) / 12;
      });
    assert.equal(pieces(tube(...BEND)), 3);
    assert.equal(pieces(tube("smooth", ...BEND)), 3 * 8);
    assert.equal(pieces(tube("smooth 5", ...BEND)), 3 * 5);
    assert.equal(pieces(`detail 16\n${tube("smooth", ...BEND)}`), 3 * 4);
    assert.equal(pieces(tube("smooth 1", ...BEND)), 3);
    // It still starts and ends where the points are, and cuts the corners.
    solid(tube("smooth", ...BEND), (world) => {
      const box = boxOf(world);
      // (Each end's cap is square to the curve's first and last step, which
      // lean a little from the points' own line.)
      near([box.min.y, box.max.z], [0, 2], 0.02);
      const corner = new THREE.Vector3(0, 2, 0);
      const closest = Math.min(
        ...welded(world).points.map((point) => point.distanceTo(corner)),
      );
      assert.ok(closest < 0.11, "the curve passes through the point");
    });
  });

  it("is a value like any shape", () => {
    build(
      `define branch ${tube("sides 6", "point 0 0 0 radius 0.2", "point 0 1 0 radius 0")}\nbranch\nbranch {\n position 2 0 0\n}\nprint branch.bounds.size`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        for (const mesh of meshes) assert.equal(openEdges(mesh.geometry), 0);
      },
    );
  });

  it("warns and draws at the most, over the most sides or pieces", () => {
    build(
      `\n${tube("sides 100", "point 0 0 0 radius 1", "point 0 1 0 radius 1")}`,
      (meshes, warnings) => {
        assert.equal(triangleCount(at(meshes, 0).geometry), 4 * MAX_TUBE_SIDES);
        assert.deepEqual(warnings, [
          "`tube` (line 2) was drawn with 64 sides, the most a tube has, not the 100 it asked for",
        ]);
      },
    );
    build(
      tube(
        "smooth 40",
        "sides 4",
        "point 0 0 0 radius 1",
        "point 0 1 0 radius 1",
      ),
      (meshes, warnings) => {
        assert.equal(
          triangleCount(at(meshes, 0).geometry),
          8 * MAX_TUBE_STEPS + 8,
        );
        assert.deepEqual(warnings, [
          "`tube` (line 1) was drawn in 32 pieces between points, the most `smooth` takes, not the 40 it asked for",
        ]);
      },
    );
  });
});

describe("what tube refuses", () => {
  it("fewer than two points", () => {
    refused(
      "tube {\n}",
      /`tube` \(line 1\) needs at least two `point` lines, and its block has none/,
    );
    refused(
      `\n${tube("point 0 0 0 radius 1")}`,
      /`tube` \(line 2\) needs at least two `point` lines, and its block has one/,
    );
  });

  it("a point with no radius, or with one that cannot be", () => {
    refused(
      tube("point 0 0 0 radius 1", "point 0 1 0"),
      /`tube` \(line 1\) has no radius for point 2 \(line 3\) — write `point x y z radius r`, or give the tube a `radius` line/,
    );
    refused(
      tube("point 0 0 0 radius 1", "point 0 1 0 radius -0.5"),
      /`tube` \(line 1\) has a `radius` of -0\.5 at point 2 \(line 3\) — a radius is 0 or more/,
    );
    refused(
      tube(
        "point 0 0 0 radius 1",
        "point 0 1 0 radius 0",
        "point 0 2 0 radius 1",
      ),
      /`tube` \(line 1\) has a `radius` of 0 at point 2 \(line 3\) — only the first and the last point may have none/,
    );
    refused(
      tube("point 0 0 0 radius 0", "point 0 1 0 radius 0"),
      /`tube` \(line 1\) has a `radius` of 0 at both of its two points, which leaves nothing to draw/,
    );
  });

  it("a place that is not up to three finite numbers", () => {
    refused(
      tube("radius 1", "point 0 0 0", "point 1 / 0 0 0"),
      /`tube` \(line 1\) needs up to three finite numbers for the place of point 2 \(line 4\)/,
    );
    refused(
      tube("radius 1", "point (0 0 0 0)", "point 1 0 0"),
      /needs up to three finite numbers for the place of point 1 \(line 3\)/,
    );
    refused(
      tube("point radius 1", "point 1 0 0 radius 1"),
      /A `tube`'s `point` needs coordinates/,
    );
  });

  it("two points at one place", () => {
    refused(
      tube("radius 1", "point 0 0 0", "point 0 3 0", "point 0 3 0"),
      /`tube` \(line 1\) has point 3 \(line 5\) at the same place as point 2 \(line 4\) — leave one of them out/,
    );
  });

  it("a turn back on itself", () => {
    refused(
      tube("radius 0.5", "point 0 0 0", "point 0 2 0", "point 0 0.5 0"),
      /`tube` \(line 1\) turns back on itself at point 2 \(line 4\): a turn of 1 half-turns, and the most a tube takes at one place is 0\.75 — put points round the bend, or end the tube there and start another/,
    );
    refused(
      tube("radius 0.01", "point 0 0 0", "point 0 2 0", "point 0.5 0 0"),
      /turns back on itself at point 2 \(line 4\): a turn of 0\.922021 half-turns/,
    );
    // A loop's points are told apart by their number.
    refused(
      tube("radius 0.01", "for y in (0 2 1) {", " point 0 y 0", "}"),
      /turns back on itself at point 2 \(line 4\)/,
    );
  });

  it("a bend too tight for the tube's thickness, naming the room it needs", () => {
    refused(
      tube("radius 0.5", "point 0 0 0", "point 0 0.3 0", "point 1 0.3 0"),
      /`tube` \(line 1\) is too thick for its bend between point 1 \(line 3\) and point 2 \(line 4\): at a radius of 0\.5 the turns at the two ends take up 0\.5 of the 0\.3 between them — lower the `radius` there, move the points apart or make the bend gentler/,
    );
    solid(
      tube("radius 0.25", "point 0 0 0", "point 0 0.3 0", "point 1 0.3 0"),
      (world) => assert.equal(openEdges(world), 0),
    );
  });

  it("a curve that `smooth` cannot draw at the tube's thickness", () => {
    const HAIRPIN = ["point 0 0 0", "point 0 1 0", "point 0.2 0 0"];
    refused(
      tube("smooth", "radius 0.5", ...HAIRPIN),
      /`tube` \(line 1\) is too thick for its bend between point \d \(line \d\) and point \d \(line \d\): at a radius of 0\.5 the curve's turns take up [\d.]+ of the [\d.]+ between two of its steps/,
    );
    // Thin enough, the same curve is drawn: `smooth` rounds a turn the
    // straight pieces could not take.
    refused(tube("radius 0.01", ...HAIRPIN), /turns back on itself/);
    solid(tube("smooth", "radius 0.01", ...HAIRPIN), (world) =>
      assert.equal(openEdges(world), 0),
    );
  });

  it("`sides` or `smooth` that is not a whole number in range", () => {
    for (const sides of ["2", "6.5", "0 - 4"])
      refused(
        tube(`sides ${sides}`, "point 0 0 0 radius 1", "point 0 1 0 radius 1"),
        /`tube` \(line 1\) needs `sides` to be a whole number from 3 to 64, not /,
      );
    refused(
      tube("smooth 0", "point 0 0 0 radius 1", "point 0 1 0 radius 1"),
      /`tube` \(line 1\) needs `smooth` to be a whole number from 1 to 32, not 0/,
    );
  });

  it("anything in its block that is not a point or an option", () => {
    assert.throws(
      () => parseShapeScript(tube("point 0 0 0 radius 1", "cube")),
      /line 3, column 2: Unexpected `cube` in a `tube` — it takes `point x y z radius r` lines/,
    );
    assert.throws(
      () => parseShapeScript(tube("radius 1", "curve 0 0 0", "point 0 1 0")),
      /Unexpected `curve` in a `tube`/,
    );
    assert.throws(
      () =>
        parseShapeScript(
          tube("for i in 1 to 3 {", " sides 4", " point i", "}"),
        ),
      /Unexpected `sides` in a `tube`'s loop/,
    );
    assert.throws(
      () => parseShapeScript(tube("smooth", "smooth 4", "point 0 0 0")),
      /`tube` takes one `smooth`/,
    );
    assert.throws(
      () => parseShapeScript(tube("point 0 0 0 0.5", "point 0 1 0 0.5")),
      /Unexpected `0\.5` after a statement/,
    );
  });

  it("more points than it takes, and more vertices than the budget", () => {
    refused(
      tube("radius 0.1", `for i in 0 to ${MAX_TUBE_POINTS} {`, " point i", "}"),
      /`tube` \(line 1\) has more than 1024 points, the most a tube takes — draw it as several tubes, or with fewer points and `smooth`/,
    );
    solid(
      tube(
        "radius 0.1",
        "sides 3",
        `for i in 1 to ${MAX_TUBE_POINTS} {`,
        " point i",
        "}",
      ),
      (world) =>
        assert.equal(triangleCount(world), 6 * (MAX_TUBE_POINTS - 1) + 6),
    );
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript(
            tube(
              "smooth 8",
              "radius 0.1",
              "for i in 1 to 10 {",
              " point i",
              "}",
            ),
          ),
          { maxVertices: 1000 },
        ),
      /`tube` \(line 1\) exceeds 1000 vertices: 10 points in 8 pieces each at 32 sides may take 4738 — lower `sides`, `smooth` or `detail`, or use fewer points/,
    );
  });
});

describe("what tube leaves alone", () => {
  it("a script's own `tube`, whatever it names", () => {
    build("define tube 3\ncube {\n size tube\n}", (meshes) =>
      near(sizeOf(at(meshes, 0).geometry), [3, 3, 3]),
    );
    build("define tube {\n sphere\n}\ntube {\n size 2\n}", (meshes) =>
      near(sizeOf(at(meshes, 0).geometry), [1, 1, 1], 1e-3),
    );
    build(
      "define tube(width) {\n cube {\n  size width\n }\n}\ntube(2)",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [2, 2, 2]),
    );
    // And the words it reads inside its block mean what they did outside.
    build(
      "define radius 0.25\ndefine smooth 2\ndefine sides 5\ncube {\n size radius smooth sides\n}",
      (meshes) => near(sizeOf(at(meshes, 0).geometry), [0.25, 2, 5]),
    );
    solid(
      `define radius 0.25\n${tube("sides 4", "point 0 0 0 radius radius", "point 0 1 0 radius radius * 2")}`,
      (world) => near(sizeOf(world), [1, 1, 1]),
    );
  });

  it("a path's points, and a polygon's", () => {
    solid(
      "extrude {\n path {\n  point 0 0\n  point 2 0\n  point 0 1\n  point 0 0\n }\n}",
      (world) => near(sizeOf(world), [2, 1, 1]),
    );
    assert.throws(
      () => parseShapeScript("path {\n point 0 0 radius 1\n point 1 0\n}"),
      /Unexpected `1` after a statement/,
    );
  });

  it("the script's random sequence, but for what its own lines draw", () => {
    const after = (script: string) =>
      build(
        `seed 7\n${script}\ncube {\n position rnd 0 0\n}`,
        (meshes) =>
          at(meshes, meshes.length - 1).getWorldPosition(new THREE.Vector3()).x,
      );
    assert.equal(
      after(tube("smooth", "point rnd 0 0 radius 0.1", "point 3 2 0 radius 1")),
      after("define first rnd"),
    );
  });
});

describe("a tube in a boolean", () => {
  const HALVED = `difference {\n ${tube("sides 16", "color 1 0 0", "point 0 -1 0 radius 0.5", "point 0 1 0 radius 0.5").replace(/\n/g, "\n ")}\n cube {\n  position 0 1 0\n  size 2\n }\n}`;
  const ELBOW = tube(
    "sides 16",
    "radius 0.3",
    "point -2 0 0",
    "point 0 0 0",
    "point 0 2 0",
  ).replace(/\n/g, "\n ");

  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      build(
        HALVED,
        (meshes) => {
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
          near(sizeOf(world), [1, 1, 1], 1e-4);
          const exact = ringArea(16) * 0.25;
          const volume = volumeOf(world);
          assert.ok(Math.abs(volume - exact) < exact * 0.01, `${volume}`);
          world.dispose();
        },
        engine,
      );
    });
  }

  it("drills a bent hole, and joins other shapes", async () => {
    await loadManifold();
    const DRILLED = `difference {\n cube {\n  size 2\n }\n ${ELBOW}\n}`;
    const JOINED = `union {\n sphere\n ${tube("smooth", "point 0 0 0 radius 0.2", "point 0 1 0 radius 0.15", "point 0.5 1.5 0.5 radius 0").replace(/\n/g, "\n ")}\n}`;
    for (const engine of ["three-bvh-csg", "manifold"] as const) {
      build(
        DRILLED,
        (meshes) => {
          const mesh = at(meshes, 0);
          const volume = volumeOf(
            mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
          );
          // One unit of each leg is inside the cube, mitred where they meet.
          const hole = ringArea(16) * 0.09 * 2;
          assert.ok(Math.abs(volume - (8 - hole)) < 0.02, `${volume}`);
        },
        engine,
      );
      build(
        JOINED,
        (meshes) => {
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
          const ball = (4 / 3) * Math.PI * 0.125;
          const volume = volumeOf(world);
          assert.ok(volume > ball * 1.02 && volume < ball * 1.4, `${volume}`);
          near([boxOf(world).max.y], [1.5], 1e-3);
        },
        engine,
      );
    }
  });
});

describe("a tube in the exports", () => {
  const BRANCH = tube(
    "sides 8",
    "point 0 0 0 radius 0.4",
    "point 0 2 0 radius 0.3",
    "point 2 2 0 radius 0.2",
    "point 2 2 1 radius 0",
  );
  // Three pieces, the last to a point, and one cap.
  const TRIANGLES = 16 + 16 + 8 + 8;

  it("prints as one closed body", async () => {
    const { report, stl } = await shapeScriptToPrintableStl(
      tube("sides 16", "point 0 0 0 radius 0.5", "point 0 2 0 radius 0.5"),
      { unitScale: 10 },
    );
    assert.equal(report.parts, 1);
    assert.equal(report.bodies, 1);
    assert.equal(report.genus, 0);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.skipped, []);
    near([...report.sizeMm].sort(), [10, 10, 20], 1e-3);
    const exact = ringArea(16) * 25 * 20;
    assert.ok(Math.abs(report.volumeMm3 - exact) < exact * 0.001);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), 64);
  });

  it("prints closed when bent, creased, pointed, smooth and drilled", async () => {
    for (const script of [
      BRANCH,
      // Mirrored: the exports turn its triangles back out.
      `scale -1 1 1\n${BRANCH}`,
      tube(
        "smooth",
        "sides 8",
        "point 0 0 0 radius 0.4",
        "point 0 2 0 radius 0.3",
        "point 2 2 0 radius 0.2",
        "point 2 2 1 radius 0",
      ),
      tube(
        "radius 0.1",
        "smooth 6",
        "point 0 0 0",
        "point 1 1 1",
        "point 2 0 3",
      ),
      tube(
        "radius 0.05",
        "for i in 0 to 60 {",
        " point cos(i / 5) i / 40 sin(i / 5)",
        "}",
      ),
      tube(
        "point 0 0 0 radius 0",
        "point 1 0 0 radius 0.5",
        "point 3 0 0 radius 0",
      ),
    ]) {
      const { report } = await shapeScriptToPrintableStl(script);
      assert.equal(report.bodies, 1, script);
      assert.equal(report.genus, 0, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
    }
    const drilled = await shapeScriptToPrintableStl(
      `difference {\n ${tube("point 0 -1 0 radius 0.5", "point 0 1 0 radius 0.5").replace(/\n/g, "\n ")}\n ${tube("point -1 0 0 radius 0.2", "point 1 0 0 radius 0.2").replace(/\n/g, "\n ")}\n}`,
    );
    assert.equal(drilled.report.bodies, 1);
    assert.equal(drilled.report.genus, 1);
    assert.equal(drilled.report.nonManifoldEdges, 0);
    assert.deepEqual(drilled.report.warnings, []);
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    const stl = await shapeScriptToStl(BRANCH);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), TRIANGLES);
    assert.equal(stl.byteLength, 84 + TRIANGLES * 50);

    const glb = await shapeScriptToGlb(BRANCH);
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
    near([defined(position.min)[1] ?? NaN], [0]);
    near([defined(position.max)[2] ?? NaN], [1]);
    assert.ok(attributes.NORMAL !== undefined, "normals are written");

    const usdz = await shapeScriptToUsdz(BRANCH);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

    build(BRANCH, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      assert.equal(report.triangles, TRIANGLES);
      assert.deepEqual(report.warnings, []);
      // From the first ring's reach behind the path to the point in front.
      near([defined(report.size)[2] ?? NaN], [1.4]);
    });
  });
});
