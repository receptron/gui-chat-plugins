// `bend { … }`, `twist { … }` and `taper { … }`: the shapes a block builds,
// deformed along one of its axes. What the three share first, on its own
// (the cuts that give a low-poly shape somewhere to bend, the rule each
// moves a point by, the normal carried with it); then the blocks in a
// script: what they take, the order nested ones are done in, what they
// refuse and why, and that a boolean and every export read a deformed solid
// as a solid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  MAX_BEND_ANGLE,
  MAX_DEFORM_SEGMENTS,
  MAX_TWIST_ACROSS,
  MAX_TWIST_ANGLE,
  bendProblem,
  deformBounds,
  deformCuts,
  deformGeometry,
  deformer,
  sliceCuts,
  sliceGeometry,
  slicedTriangleBound,
  type DeformAxis,
  type Deformation,
} from "../src/shapescript/deform";
import { parseShapeScript } from "../src/shapescript/parser";
import {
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
import { at } from "../src/shapescript/at";

type Triple = [number, number, number];

/** A geometry's triangles as index triples of its vertices welded by
 *  position, exactly (no tolerance: a cut edge's vertex is one position
 *  written by both triangles), and the welded points. `places` welds to
 *  that many decimals instead, for a round primitive: three.js writes the
 *  two ends of its seam a rounding apart. */
function welded(
  geometry: THREE.BufferGeometry,
  places?: number,
): {
  triangles: Triple[];
  points: THREE.Vector3[];
} {
  const position = geometry.getAttribute("position");
  const ids = new Map<string, number>();
  const points: THREE.Vector3[] = [];
  const idOf = (i: number): number => {
    const point = new THREE.Vector3().fromBufferAttribute(position, i);
    const key = point
      .toArray()
      .map((each) =>
        places === undefined ? String(each) : (each + 0).toFixed(places),
      )
      .join(",")
      .replace(/-(0\.0+)(?=,|$)/g, "$1");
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
function openEdges(geometry: THREE.BufferGeometry, places?: number): number {
  const edges = new Map<string, number>();
  let open = 0;
  for (const triangle of welded(geometry, places).triangles) {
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
  (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;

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

/** Triangles whose own facing disagrees with a normal at one of their
 *  corners, and normals that are not unit vectors. */
function wrongNormals(geometry: THREE.BufferGeometry): number {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute("position");
  const normal = flat.getAttribute("normal");
  let wrong = 0;
  for (let i = 0; i + 2 < position.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((j) =>
      new THREE.Vector3().fromBufferAttribute(position, i + j),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const facing = b.clone().sub(a).cross(c.clone().sub(a));
    for (let j = 0; j < 3; j++) {
      const n = new THREE.Vector3().fromBufferAttribute(normal, i + j);
      if (Math.abs(n.length() - 1) > 1e-4 || n.dot(facing) <= 0) wrong++;
    }
  }
  return wrong;
}

const deformation = (
  kind: Deformation["kind"],
  amount: number,
  more: Partial<Deformation> = {},
): Deformation => ({
  kind,
  axis: 1,
  toward: 0,
  towardSign: 1,
  amount,
  low: 0,
  high: 1,
  ...more,
});

/** Where a deformation takes a point. */
function moved(rule: Deformation, point: number[]): number[] {
  const copy = [...point];
  deformer(rule)(copy);
  return copy;
}

describe("sliceGeometry", () => {
  it("cuts a cube across the axis and leaves it the closed cube it was", () => {
    for (const axis of [0, 1, 2] as DeformAxis[]) {
      const cube = new THREE.BoxGeometry(1, 2, 3);
      const span = at([1, 2, 3], axis);
      const cuts = sliceCuts(-span / 2, span / 2, 5);
      assert.equal(cuts.length, 4);
      const sliced = sliceGeometry(cube, axis, cuts);
      assert.equal(sliced.index, null);
      assert.equal(openEdges(sliced), 0);
      near([volumeOf(sliced)], [6]);
      near(sizeOf(sliced), [1, 2, 3]);
      // The four sides' eight triangles are each cut by four planes.
      assert.equal(triangleCount(sliced), 4 + 8 * (1 + 2 * 4));
      assert.equal(
        triangleCount(sliced),
        slicedTriangleBound(cube, axis, cuts),
      );
      // No triangle reaches across a plane.
      const position = sliced.getAttribute("position");
      for (let i = 0; i < position.count; i += 3) {
        const heights = [0, 1, 2].map((j) =>
          position.getComponent(i + j, axis),
        );
        for (const cut of cuts)
          assert.ok(
            Math.max(...heights) <= cut || Math.min(...heights) >= cut,
            `${heights.join(", ")} crosses ${cut}`,
          );
      }
      assert.equal(wrongNormals(sliced), 0);
    }
  });

  it("gives a cut edge one vertex, from whichever side and whichever way", () => {
    // Round shapes, turned so that no edge lies along the planes.
    const turn = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(0.3, 0.7, 1.1),
    );
    for (const shape of [
      new THREE.IcosahedronGeometry(1, 2),
      new THREE.SphereGeometry(1, 12, 7),
      new THREE.TorusGeometry(1, 0.4, 7, 11),
      new THREE.CylinderGeometry(0.5, 0.2, 2, 9),
    ]) {
      shape.applyMatrix4(turn);
      const before = openEdges(shape);
      const volume = volumeOf(shape);
      const sliced = sliceGeometry(shape, 1, sliceCuts(-1.4, 1.4, 9));
      assert.equal(openEdges(sliced), before);
      near([volumeOf(sliced)], [volume], 1e-5);
      assert.ok(triangleCount(sliced) > triangleCount(shape));
      assert.ok(
        triangleCount(sliced) <=
          slicedTriangleBound(shape, 1, sliceCuts(-1.4, 1.4, 9)),
      );
    }
  });

  it("carries every attribute to the new vertices, and keeps the groups", () => {
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const count = cube.getAttribute("position").count;
    // A colour that is the vertex's own height, so a cut's is known.
    cube.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        Array.from({ length: count }, (_, i) => {
          const y = cube.getAttribute("position").getY(i) + 0.5;
          return [y, 0, 1 - y];
        }).flat(),
        3,
      ),
    );
    const sliced = sliceGeometry(cube, 1, [0]);
    assert.deepEqual(Object.keys(sliced.attributes).sort(), [
      "color",
      "normal",
      "position",
      "uv",
    ]);
    const position = sliced.getAttribute("position");
    const color = sliced.getAttribute("color");
    let halfway = 0;
    for (let i = 0; i < position.count; i++) {
      near([color.getX(i)], [position.getY(i) + 0.5]);
      if (position.getY(i) === 0) halfway++;
    }
    assert.ok(halfway > 0);
    // A box's six faces are six groups; the two ends are not cut.
    assert.deepEqual(
      sliced.groups.map((group) => [group.materialIndex, group.count / 3]),
      [
        [0, 6],
        [1, 6],
        [2, 2],
        [3, 2],
        [4, 6],
        [5, 6],
      ],
    );
    assert.equal(
      sliced.groups.reduce((sum, group) => sum + group.count, 0),
      position.count,
    );
  });

  it("copies a shape no plane passes through", () => {
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const sliced = sliceGeometry(cube, 1, sliceCuts(-0.5, 0.5, 1));
    assert.notEqual(sliced, cube);
    assert.equal(triangleCount(sliced), 12);
    // A plane a vertex lies on cuts nothing off it.
    assert.equal(triangleCount(sliceGeometry(cube, 1, [-0.5, 0.5])), 12);
  });

  it("places its planes evenly, strictly inside the span", () => {
    assert.deepEqual(sliceCuts(0, 4, 4), [1, 2, 3]);
    assert.deepEqual(sliceCuts(0, 4, 1), []);
    const cuts = sliceCuts(0.1, 0.7, MAX_DEFORM_SEGMENTS);
    assert.equal(cuts.length, MAX_DEFORM_SEGMENTS - 1);
    cuts.forEach((cut, i) => {
      assert.equal(cut, Math.fround(cut));
      assert.ok(cut > (i === 0 ? 0.1 : at(cuts, i - 1)) && cut < 0.7);
    });
    // A span too short to hold them all holds the ones that differ.
    const tiny = sliceCuts(1, 1 + 2 ** -22, 64);
    assert.ok(tiny.length < 8);
  });
});

describe("the rule each deformation moves a point by", () => {
  it("twist turns a cross-section as `rotate` about the axis would", () => {
    const quarter = deformation("twist", Math.PI / 2, { low: -1, high: 1 });
    // Nothing at the low end, the whole angle at the high end, half between.
    near(moved(quarter, [1, -1, 0]), [1, -1, 0]);
    // `rotate 0 0.5 0` is a quarter turn clockwise seen from above.
    const turned = new THREE.Vector3(1, 1, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -Math.PI / 2,
    );
    near(moved(quarter, [1, 1, 0]), turned.toArray());
    near(moved(quarter, [1, 0, 0]), [Math.SQRT1_2, 0, Math.SQRT1_2]);
    // The axis itself stays.
    near(moved(quarter, [0, 0.3, 0]), [0, 0.3, 0]);
    for (const axis of [0, 1, 2] as DeformAxis[]) {
      const rule = deformation("twist", 1, { axis, low: 0, high: 2 });
      const point = [0.3, 0.4, 0.5];
      point[axis] = 2;
      const unit = new THREE.Vector3().setComponent(axis, 1);
      near(
        moved(rule, point),
        new THREE.Vector3(...point).applyAxisAngle(unit, -1).toArray(),
      );
    }
  });

  it("taper scales a cross-section about the axis, by the factor at the far end", () => {
    const half = deformation("taper", 0.5, { low: 0, high: 2 });
    near(moved(half, [1, 0, 1]), [1, 0, 1]);
    near(moved(half, [1, 1, 1]), [0.75, 1, 0.75]);
    near(moved(half, [1, 2, -1]), [0.5, 2, -0.5]);
    near(
      moved(deformation("taper", 3, { axis: 0, low: -1, high: 1 }), [1, 1, 2]),
      [1, 3, 6],
    );
  });

  it("bend curls the axis into an arc of its own length, toward one side", () => {
    const length = 2;
    const quarter = deformation("bend", Math.PI / 2, { low: 0, high: length });
    const radius = length / (Math.PI / 2);
    // The low end stays; the far end of the axis is a quarter round the arc.
    near(moved(quarter, [0, 0, 0]), [0, 0, 0]);
    near(moved(quarter, [0.1, 0, 0.3]), [0.1, 0, 0.3]);
    near(moved(quarter, [0, length, 0]), [radius, radius, 0]);
    // A cross-section stays flat and as wide, turned with the arc.
    near(moved(quarter, [0.1, length, 0.3]), [radius, radius - 0.1, 0.3]);
    near(moved(quarter, [-0.1, length, 0]), [radius, radius + 0.1, 0]);
    // Halfway, an eighth round.
    near(moved(quarter, [0, 1, 0]), [
      radius * (1 - Math.SQRT1_2),
      radius * Math.SQRT1_2,
      0,
    ]);
    // The other way: a negative angle, or `toward` the other side.
    near(
      moved(deformation("bend", -Math.PI / 2, { low: 0, high: length }), [
        0,
        length,
        0,
      ]),
      [-radius, radius, 0],
    );
    near(
      moved(
        deformation("bend", Math.PI / 2, {
          low: 0,
          high: length,
          towardSign: -1,
        }),
        [0.1, length, 0],
      ),
      [-radius, radius + 0.1, 0],
    );
    // Along x toward z, from where the shapes start.
    near(
      moved(
        deformation("bend", Math.PI, { axis: 0, toward: 2, low: 1, high: 3 }),
        [3, 0.5, 0],
      ),
      [1, 0.5, 4 / Math.PI],
    );
  });

  it("bends by nothing, and by next to nothing, without losing a digit", () => {
    const point = [0.3, 0.7, -0.2];
    near(moved(deformation("bend", 0), point), point, 0);
    for (const slight of [1e-12, -1e-9, 1e-6]) {
      const at1 = moved(deformation("bend", slight), point);
      near(at1, point, 1e-5);
      assert.ok(at1.every(Number.isFinite));
    }
    // Either side of where the small-angle form takes over.
    for (const angle of [1.9e-4, 2.1e-4]) {
      const exact = [
        0.3 * Math.cos(angle * 0.7) + (1 - Math.cos(angle * 0.7)) / angle,
        (1 / angle - 0.3) * Math.sin(angle * 0.7),
        -0.2,
      ];
      near(moved(deformation("bend", angle), point), exact, 1e-9);
    }
  });

  it("carries a normal to stand on the deformed surface", () => {
    // Against the surface itself: two directions in it, each moved a little.
    const rules: Deformation[] = [];
    for (const axis of [0, 1, 2] as DeformAxis[]) {
      const more = { axis, low: -0.4, high: 1.3 };
      rules.push(deformation("twist", 2.2, more));
      rules.push(deformation("twist", -0.6, more));
      rules.push(deformation("taper", 0.3, more));
      rules.push(deformation("taper", 2.5, more));
      for (const toward of [0, 1, 2] as DeformAxis[]) {
        if (toward === axis) continue;
        rules.push(deformation("bend", 1.1, { ...more, toward }));
        rules.push(
          deformation("bend", -0.8, { ...more, toward, towardSign: -1 }),
        );
      }
    }
    const step = 1e-6;
    for (const rule of rules)
      for (const [p, n] of [
        [new THREE.Vector3(0.2, 0.5, -0.3), new THREE.Vector3(1, 0, 0)],
        [new THREE.Vector3(-0.3, 0.1, 0.2), new THREE.Vector3(0, 1, 0)],
        [new THREE.Vector3(0.1, 1.1, 0.3), new THREE.Vector3(0, 0, 1)],
        [new THREE.Vector3(0.25, -0.2, 0.15), new THREE.Vector3(1, 2, -3)],
      ] as [THREE.Vector3, THREE.Vector3][]) {
        n.normalize();
        const side = new THREE.Vector3(0.3, -0.5, 0.8).cross(n).normalize();
        const other = n.clone().cross(side);
        const image = (point: THREE.Vector3) =>
          new THREE.Vector3(...moved(rule, point.toArray()));
        const origin = image(p);
        const expected = image(p.clone().addScaledVector(side, step))
          .sub(origin)
          .cross(image(p.clone().addScaledVector(other, step)).sub(origin))
          .normalize();
        const point = p.toArray();
        const normal = n.toArray();
        deformer(rule)(point, normal);
        const carried = new THREE.Vector3(...normal).normalize();
        assert.ok(
          carried.dot(expected) > 1 - 1e-6,
          `${rule.kind} along ${rule.axis}: ${carried.toArray().join(", ")} is not ${expected.toArray().join(", ")}`,
        );
      }
  });

  it("finds a bend tighter than the shapes are wide", () => {
    const bounds = (min: number, max: number) => ({
      min: [min, 0, -1] as Triple,
      max: [max, 2, 1] as Triple,
    });
    const quarter = deformation("bend", Math.PI / 2, { low: 0, high: 2 });
    const radius = 4 / Math.PI;
    assert.equal(bendProblem(quarter, bounds(-0.5, 0.5)), undefined);
    assert.equal(bendProblem(quarter, bounds(-50, 1.27)), undefined);
    assert.deepEqual(bendProblem(quarter, bounds(-0.5, 1.5)), {
      radius,
      reach: 1.5,
    });
    // The inside of the bend is the other side when it curls the other way.
    const back = deformation("bend", -Math.PI / 2, { low: 0, high: 2 });
    assert.equal(bendProblem(back, bounds(-1.27, 50)), undefined);
    assert.deepEqual(bendProblem(back, bounds(-1.5, 0.5)), {
      radius,
      reach: 1.5,
    });
    assert.deepEqual(
      bendProblem({ ...quarter, towardSign: -1 }, bounds(-1.5, 0.5)),
      { radius, reach: 1.5 },
    );
    // No bend is never too tight.
    assert.equal(
      bendProblem(deformation("bend", 0), bounds(-1e9, 1e9)),
      undefined,
    );
  });
});

describe("deformGeometry", () => {
  /** A cube of `size`, standing on the origin, cut and deformed. */
  const column = (
    size: Triple,
    rule: (low: number, high: number) => Deformation,
    segments: number,
  ) => {
    const cube = new THREE.BoxGeometry(...size).translate(0, size[1] / 2, 0);
    const moving = rule(0, size[1]);
    let sliced: THREE.BufferGeometry = cube;
    for (const { axis, cuts, snap } of deformCuts(
      moving.kind,
      1,
      defined(deformBounds([cube])),
      segments,
    ))
      sliced = sliceGeometry(sliced, axis, cuts, snap);
    assert.ok(deformGeometry(sliced, moving));
    return sliced;
  };

  it("cuts along the axis, and a twist across it too, as finely and no finer", () => {
    const bounds = { min: [-2, 0, -0.5] as Triple, max: [2, 3, 0.5] as Triple };
    const planes = (...args: Parameters<typeof deformCuts>) =>
      deformCuts(...args).map(({ axis, cuts }) => ({ axis, cuts }));
    for (const kind of ["bend", "taper"] as const)
      assert.deepEqual(planes(kind, 1, bounds, 6), [
        { axis: 1, cuts: [0.5, 1, 1.5, 2, 2.5] },
      ]);
    // Parts half a unit long: eight of them in the four across x, but no
    // more than the six along; two in the one across z.
    assert.deepEqual(planes("twist", 1, bounds, 6), [
      { axis: 1, cuts: [0.5, 1, 1.5, 2, 2.5] },
      { axis: 2, cuts: [0] },
      { axis: 0, cuts: sliceCuts(-2, 2, 6) },
    ]);
    assert.deepEqual(planes("twist", 0, bounds, 1), [
      { axis: 0, cuts: [] },
      { axis: 1, cuts: [] },
      { axis: 2, cuts: [] },
    ]);
    // And no more than the most, however fine the parts along.
    assert.deepEqual(
      planes("twist", 1, bounds, MAX_DEFORM_SEGMENTS).map(
        ({ cuts }) => cuts.length + 1,
      ),
      [MAX_DEFORM_SEGMENTS, MAX_TWIST_ACROSS, MAX_TWIST_ACROSS],
    );
    // A vertex counts as on a plane within a millionth of the reach, or
    // what a position that far out can tell apart.
    near(
      deformCuts("twist", 1, bounds, 2).map(({ snap }) => snap),
      [3e-6, 1e-6, 4e-6],
      1e-12,
    );
    const far = { min: [0, 4096, 0] as Triple, max: [1, 4097, 1] as Triple };
    near([at(deformCuts("bend", 1, far, 2), 0).snap], [4097 * 2 ** -21], 1e-12);
  });

  it("cuts no sliver beside a seam whose two ends are a rounding apart", () => {
    // three.js closes a sphere's seam at `sin(2π)`, which is not 0.
    const ball = new THREE.SphereGeometry(1, 8, 4);
    const position = ball.getAttribute("position");
    let apart = 0;
    for (let i = 0; i < position.count; i++)
      if (position.getZ(i) !== 0 && Math.abs(position.getZ(i)) < 1e-6) apart++;
    assert.ok(apart > 0);
    const slivers = (geometry: THREE.BufferGeometry) => {
      const { triangles } = welded(geometry, 6);
      return triangles.filter((triangle) => new Set(triangle).size < 3).length;
    };
    assert.equal(slivers(ball.toNonIndexed()), 0);
    assert.ok(slivers(sliceGeometry(ball, 2, [0])) > 0);
    assert.equal(slivers(sliceGeometry(ball, 2, [0], 1e-6)), 0);
    assert.equal(
      openEdges(sliceGeometry(ball, 2, [0], 1e-6), 6),
      openEdges(ball, 6),
    );
  });

  it("tapers a cube to the frustum it is, exactly and without a cut", () => {
    const tapered = column(
      [2, 3, 2],
      (low, high) => deformation("taper", 0.5, { low, high }),
      1,
    );
    assert.equal(triangleCount(tapered), 12);
    assert.equal(openEdges(tapered), 0);
    near(sizeOf(tapered), [2, 3, 2]);
    near([volumeOf(tapered)], [(3 / 3) * (4 + 1 + 2)]);
    assert.equal(wrongNormals(tapered), 0);
    // Flat sides: every corner of a face has the face's own normal.
    const flat = tapered.clone();
    flat.computeVertexNormals();
    near(
      [...tapered.getAttribute("normal").array],
      [...flat.getAttribute("normal").array],
      1e-6,
    );
  });

  it("twists a cube without changing how much it holds", () => {
    // Each cross-section is the square it was, turned: the volume comes to
    // the cube's own as the cuts are made finer, and by the square of how
    // fine (cut along the axis only, it is by no more than how fine: the
    // sides fold along their diagonals).
    const volumes = [4, 16, 64].map((segments) => {
      const twisted = column(
        [1, 3, 1],
        (low, high) => deformation("twist", Math.PI, { low, high }),
        segments,
      );
      assert.equal(openEdges(twisted), 0);
      assert.equal(wrongNormals(twisted), 0);
      near(sizeOf(twisted).slice(1, 2), [3]);
      return volumeOf(twisted);
    });
    assert.ok(
      Math.abs(at(volumes, 0) - 3) > 8 * Math.abs(at(volumes, 1) - 3),
      `${volumes.join(", ")}`,
    );
    assert.ok(Math.abs(at(volumes, 2) - 3) < 2e-3, `${volumes.join(", ")}`);
  });

  it("bends a cube into an arc that holds what the cube held", () => {
    const volumes = [4, 16, 64].map((segments) => {
      const bent = column(
        [1, 4, 1],
        (low, high) => deformation("bend", Math.PI / 2, { low, high }),
        segments,
      );
      assert.equal(openEdges(bent), 0);
      assert.equal(wrongNormals(bent), 0);
      // From the outside of the foot to the far end, a quarter round.
      const radius = 4 / (Math.PI / 2);
      const box = boxOf(bent);
      near(box.min.toArray(), [-0.5, 0, -0.5]);
      near(box.max.toArray(), [radius, radius + 0.5, 0.5], 1e-5);
      return volumeOf(bent);
    });
    assert.ok(Math.abs(at(volumes, 0) - 4) > Math.abs(at(volumes, 1) - 4));
    assert.ok(Math.abs(at(volumes, 2) - 4) < 2e-3, `${volumes.join(", ")}`);
  });

  it("shades a bent face as the curve it became, and keeps the cube's creases", () => {
    const bent = column(
      [1, 4, 1],
      (low, high) => deformation("bend", Math.PI / 2, { low, high }),
      8,
    );
    const position = bent.getAttribute("position");
    const normal = bent.getAttribute("normal");
    const radius = 4 / (Math.PI / 2);
    const centre = new THREE.Vector3(radius, 0, 0);
    const normalsAt = new Map<string, Set<string>>();
    for (let i = 0; i < position.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(position, i);
      const n = new THREE.Vector3().fromBufferAttribute(normal, i);
      const key = p.toArray().join(",");
      const seen = normalsAt.get(key) ?? new Set<string>();
      seen.add(
        n
          .toArray()
          .map((each) => each.toFixed(4))
          .join(","),
      );
      normalsAt.set(key, seen);
      // The faces that were the cube's ±x sides point along the arc's own
      // radius now, at every vertex and not once a triangle.
      if (Math.abs(n.z) < 0.5 && p.y > 1e-3 && p.x < radius - 1e-3) {
        const radial = p.clone().setZ(0).sub(centre).normalize();
        assert.ok(Math.abs(Math.abs(n.dot(radial)) - 1) < 1e-5);
      }
    }
    // One normal inside a face (where a cut crosses the face's diagonal),
    // two on an edge of the cube, where two faces meet in a crease, and
    // three at a corner.
    const counts = [...normalsAt.values()].map((seen) => seen.size);
    assert.deepEqual([...new Set(counts)].sort(), [1, 2, 3]);
    assert.equal(counts.filter((count) => count === 3).length, 8);
    assert.equal(counts.filter((count) => count === 2).length, 4 * 7);
    assert.equal(counts.filter((count) => count === 1).length, 4 * 7);
  });

  it("says when a vertex has gone out of reach of numbers", () => {
    const cube = new THREE.BoxGeometry(1e30, 1, 1e30);
    const sliced = sliceGeometry(cube, 1, []);
    assert.equal(
      deformGeometry(
        sliced,
        deformation("taper", 1e30, { low: -0.5, high: 0.5 }),
      ),
      false,
    );
  });

  it("measures the span on every shape together", () => {
    const low = new THREE.BoxGeometry(1, 1, 1).translate(0, -3, 0);
    const high = new THREE.SphereGeometry(0.5).translate(2, 4, 0);
    assert.deepEqual(deformBounds([low, high]), {
      min: [-0.5, -3.5, -0.5],
      max: [2.5, 4.5, 0.5],
    });
    assert.equal(deformBounds([]), undefined);
    assert.equal(deformBounds([new THREE.BufferGeometry()]), undefined);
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

const worldOf = (mesh: THREE.Mesh): THREE.BufferGeometry =>
  mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);

/** The one mesh a script draws, in world space. */
function solid<T>(script: string, check: (world: THREE.BufferGeometry) => T) {
  return build(script, (meshes) => {
    assert.equal(meshes.length, 1);
    const world = worldOf(at(meshes, 0));
    try {
      return check(world);
    } finally {
      world.dispose();
    }
  });
}

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

/** `name { <lines> }`, one statement a line; a nested block's lines are
 *  indented under it. */
const block = (name: string, ...lines: string[]) =>
  `${name} {\n ${lines.join("\n").replace(/\n/g, "\n ")}\n}`;

/** A post standing on the origin, two high. */
const POST = block("cube", "position 0 1 0", "size 0.4 2 0.4");
const QUARTER = 2 / (Math.PI / 2);

const boxNear = (
  world: THREE.BufferGeometry,
  min: number[],
  max: number[],
  tolerance = 1e-5,
) => {
  near(boxOf(world).min.toArray(), min, tolerance);
  near(boxOf(world).max.toArray(), max, tolerance);
};

describe("bend, twist and taper in a script", () => {
  it("bends a post over, toward x unless told another side", () => {
    solid(block("bend", "angle 0.5", POST), (world) => {
      assert.equal(openEdges(world), 0);
      assert.equal(wrongNormals(world), 0);
      boxNear(world, [-0.2, 0, -0.2], [QUARTER, QUARTER + 0.2, 0.2]);
    });
    solid(block("bend", "angle 0.5", "toward -x", POST), (world) =>
      boxNear(world, [-QUARTER, 0, -0.2], [0.2, QUARTER + 0.2, 0.2]),
    );
    solid(block("bend", "angle -0.5", POST), (world) =>
      boxNear(world, [-QUARTER, 0, -0.2], [0.2, QUARTER + 0.2, 0.2]),
    );
    solid(block("bend", "angle 0.5", "toward z", POST), (world) =>
      boxNear(world, [-0.2, 0, -0.2], [0.2, QUARTER + 0.2, QUARTER]),
    );
    solid(block("bend", "angle 0.5", "toward -Z", POST), (world) =>
      boxNear(world, [-0.2, 0, -QUARTER], [0.2, QUARTER + 0.2, 0.2]),
    );
    // A whole half-turn brings the far end back down beside the foot.
    solid(block("bend", "angle 1", POST), (world) => {
      assert.equal(openEdges(world), 0);
      boxNear(world, [-0.2, 0, -0.2], [QUARTER + 0.2, QUARTER / 2 + 0.2, 0.2]);
    });
  });

  it("bends along another axis: toward y along x, and toward x along z", () => {
    const beam = (size: string, position: string) =>
      block("cube", `position ${position}`, `size ${size}`);
    solid(
      block("bend", "angle 0.5", "axis x", beam("2 0.4 0.4", "1 0 0")),
      (world) => boxNear(world, [0, -0.2, -0.2], [QUARTER + 0.2, QUARTER, 0.2]),
    );
    solid(
      block("bend", "angle 0.5", "axis z", beam("0.4 0.4 2", "0 0 1")),
      (world) => boxNear(world, [-0.2, -0.2, 0], [QUARTER, 0.2, QUARTER + 0.2]),
    );
    solid(
      block(
        "bend",
        "angle 0.5",
        "axis z",
        "toward -y",
        beam("0.4 0.4 2", "0 0 1"),
      ),
      (world) => boxNear(world, [-0.2, -QUARTER, 0], [0.2, 0.2, QUARTER + 0.2]),
    );
  });

  it("twists a cube: its far end turned as `rotate` about the axis turns", () => {
    const top = (script: string, axis: DeformAxis) =>
      solid(script, (world) => {
        const position = world.getAttribute("position");
        const corners = new Set<string>();
        for (let i = 0; i < position.count; i++)
          if (Math.abs(position.getComponent(i, axis) - 0.5) < 1e-6)
            corners.add(
              [0, 1, 2]
                .map((k) => position.getComponent(i, k).toFixed(4))
                .join(" ")
                .replace(/-0\.0000/g, "0.0000"),
            );
        return [...corners].sort();
      });
    /** Whether the far end's corners are where the turned cube's are. (The
     *  twisted one has the cuts' vertices there as well.) */
    const turnedAs = (twisted: string, turned: string, axis: DeformAxis) => {
      const has = new Set(top(twisted, axis));
      const corners = top(turned, axis);
      assert.equal(corners.length, 4);
      return corners.every((corner) => has.has(corner));
    };
    const cube = block("cube", "size 0.6 1 0.2");
    assert.ok(
      turnedAs(
        block("twist", "angle 0.25", cube),
        `rotate 0 0.25 0\n${cube}`,
        1,
      ),
    );
    assert.ok(
      !turnedAs(
        block("twist", "angle 0.25", cube),
        `rotate 0 -0.25 0\n${cube}`,
        1,
      ),
    );
    const along = block("cube", "size 1 0.6 0.2");
    assert.ok(
      turnedAs(
        block("twist", "angle 0.25", "axis x", along),
        `rotate 0 0 0.25\n${along}`,
        0,
      ),
    );
    const deep = block("cube", "size 0.6 0.2 1");
    assert.ok(
      turnedAs(
        block("twist", "angle -0.3", "axis z", deep),
        `rotate -0.3\n${deep}`,
        2,
      ),
    );
    // The low end is where it was, and the whole is closed and as tall.
    solid(block("twist", "angle 1", cube), (world) => {
      assert.equal(openEdges(world), 0);
      assert.equal(wrongNormals(world), 0);
      near(sizeOf(world).slice(1, 2), [1]);
      const position = world.getAttribute("position");
      const foot = new THREE.Box3();
      for (let i = 0; i < position.count; i++)
        if (position.getY(i) === -0.5)
          foot.expandByPoint(
            new THREE.Vector3().fromBufferAttribute(position, i),
          );
      near(foot.min.toArray(), [-0.3, -0.5, -0.1]);
      near(foot.max.toArray(), [0.3, -0.5, 0.1]);
    });
  });

  it("tapers a cube to a frustum, and a cylinder to a cone's frustum", () => {
    solid(
      block("taper", "factor 0.5", block("cube", "size 2 3 2")),
      (world) => {
        assert.equal(triangleCount(world), 12);
        assert.equal(openEdges(world), 0);
        near([volumeOf(world)], [7]);
        boxNear(world, [-1, -1.5, -1], [1, 1.5, 1]);
      },
    );
    solid(
      block("taper", "factor 2", "axis x", block("cube", "size 3 1 1")),
      (world) => {
        near([volumeOf(world)], [1 + 4 + 2]);
        boxNear(world, [-1.5, -1, -1], [1.5, 1, 1]);
      },
    );
    solid(
      block("taper", "factor 0.25", block("cylinder", "detail 12")),
      (world) => {
        assert.equal(openEdges(world, 6), 0);
        assert.equal(wrongNormals(world), 0);
        const ring = (12 / 2) * Math.sin((2 * Math.PI) / 12) * 0.25;
        near([volumeOf(world)], [(ring * (1 + 0.25 + 0.0625)) / 3], 1e-5);
      },
    );
  });

  it("cuts a turn as a circle's arc is drawn at `detail`, or in `segments`", () => {
    // Thin enough that a twist's parts are longer than it is wide, so that
    // it is not cut across as well.
    const cube = block("cube", "size 0.001 1 0.001");
    /** A cube's triangles cut in `segments`: its four ends' and two for
     *  each side's part. */
    const cutIn = (segments: number) => 4 + 8 * (2 * segments - 1);
    const triangles = (script: string) => solid(script, triangleCount);
    // 32 round at the default `detail`: a quarter turn in 8, a whole in 32.
    assert.equal(triangles(block("bend", "angle 0.5", cube)), cutIn(8));
    assert.equal(triangles(block("twist", "angle 2", cube)), cutIn(32));
    assert.equal(triangles(block("twist", "angle -0.1", cube)), cutIn(2));
    assert.equal(triangles(block("twist", "angle -0.01", cube)), cutIn(1));
    assert.equal(
      triangles(`detail 64\n${block("bend", "angle 0.5", cube)}`),
      cutIn(16),
    );
    // A `detail` inside the block is the shapes', read after the options.
    assert.equal(
      triangles(block("bend", "angle 0.5", "detail 64", cube)),
      cutIn(8),
    );
    assert.equal(
      triangles(block("bend", "angle 0.5", "segments 10", cube)),
      cutIn(10),
    );
    assert.equal(
      triangles(
        `define parts 3\n${block("twist", "angle 4", "segments parts * 2", cube)}`,
      ),
      cutIn(6),
    );
    assert.equal(triangles(block("twist", "angle 0", cube)), cutIn(1));
    // A taper's straight sides stay straight, so it is not cut unless asked.
    assert.equal(triangles(block("taper", "factor 0.5", cube)), cutIn(1));
    assert.equal(
      triangles(block("taper", "factor 0.5", "segments 5", cube)),
      cutIn(5),
    );
    // Not above the most, whatever `detail` and the angle are.
    assert.equal(
      triangles(`detail 200\n${block("twist", "angle 64", cube)}`),
      cutIn(MAX_DEFORM_SEGMENTS),
    );
    // A twist of something wider is cut across as finely: a unit cube in
    // four each way is sixteen squares a face or more, and a bend of it is
    // not.
    assert.ok(
      triangles(block("twist", "angle 1", "segments 4", "cube")) >= 6 * 16 * 2,
    );
    assert.equal(
      triangles(
        block(
          "bend",
          "angle 1",
          "segments 4",
          "toward -x",
          block("cube", "position 0.5 0 0"),
        ),
      ),
      cutIn(4),
    );
    // A shape with vertices enough already is cut where the planes fall too.
    assert.ok(
      triangles(block("bend", "angle 0.5", "segments 1", "sphere")) <
        triangles(block("bend", "angle 0.5", "segments 6", "sphere")),
    );
  });

  it("warns and cuts at the most, over the most segments", () => {
    build(
      block("bend", "angle 1", "segments 1000", block("cube", "size 0.1 2 1")),
      (meshes, warnings) => {
        assert.equal(
          triangleCount(at(meshes, 0).geometry),
          4 + 8 * (2 * MAX_DEFORM_SEGMENTS - 1),
        );
        assert.deepEqual(warnings, [
          `\`bend\` (line 1) was cut in ${MAX_DEFORM_SEGMENTS} segments, the most its shapes are cut in, not the 1000 it asked for`,
        ]);
      },
    );
    build(
      block("taper", "factor 2", `segments ${MAX_DEFORM_SEGMENTS}`, "cube"),
      (_, warnings) => assert.deepEqual(warnings, []),
    );
  });

  it("deforms what its block builds, whatever statements build it", () => {
    // Transforms inside the block move the shapes before they are deformed:
    // a post laid along x by a `rotate`, bent along x.
    solid(
      block(
        "bend",
        "angle 0.5",
        "axis x",
        "translate 1 0 0",
        "rotate 0.5",
        block("cube", "size 0.4 2 0.4"),
      ),
      (world) => boxNear(world, [0, -0.2, -0.2], [QUARTER + 0.2, QUARTER, 0.2]),
    );
    // A loop, a custom block and a builder.
    solid(
      `define post {\n option tall 2\n cube {\n  position 0 tall / 2 0\n  size 0.4 tall 0.4\n }\n}\n${block("bend", "angle 0.5", "post { tall 2 }")}`,
      (world) => boxNear(world, [-0.2, 0, -0.2], [QUARTER, QUARTER + 0.2, 0.2]),
    );
    solid(
      block(
        "twist",
        "angle 0.5",
        "axis z",
        block("extrude", "size 1 1 2", block("square", "size 0.5")),
      ),
      (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world).slice(2), [2]);
        assert.ok(Math.abs(volumeOf(world) - 0.5) < 0.02);
      },
    );
    // A flat face is deformed as the surface it is.
    solid(
      block("bend", "angle 1", "axis x", "toward z", block("fill", "square")),
      (world) => {
        assert.ok(triangleCount(world) > 2);
        boxNear(world, [-0.5, -0.5, 0], [-0.5 + 1 / Math.PI, 0.5, 2 / Math.PI]);
      },
    );
  });

  it("deforms several shapes as one, each keeping its material and name", () => {
    build(
      block(
        "bend",
        "angle 0.5",
        "color 1 0 0",
        block("cube", 'name "foot"', "position 0 0.5 0", "size 0.4 1 0.4"),
        block(
          "cylinder",
          'name "top"',
          "color 0 0 1",
          "opacity 0.5",
          "metallicity 1",
          "position 0 1.5 0",
          "size 0.4 1 0.4",
        ),
      ),
      (meshes) => {
        assert.deepEqual(
          meshes.map((mesh) => mesh.name),
          ["foot", "top"],
        );
        const [foot, top] = meshes.map(
          (mesh) => mesh.material as THREE.MeshStandardMaterial,
        ) as [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
        assert.deepEqual(foot.color.toArray(), [1, 0, 0]);
        assert.equal(foot.opacity, 1);
        assert.deepEqual(top.color.toArray(), [0, 0, 1]);
        assert.equal(top.opacity, 0.5);
        assert.equal(top.transparent, true);
        assert.equal(top.metalness, 1);
        // One span, foot to top: the foot's half of the arc and the top's.
        const worlds = meshes.map(worldOf);
        boxNear(
          at(worlds, 0),
          [-0.2, 0, -0.2],
          [
            QUARTER - (QUARTER - 0.2) * Math.SQRT1_2,
            (QUARTER + 0.2) * Math.SQRT1_2,
            0.2,
          ],
        );
        near([boxOf(at(worlds, 1)).max.x], [QUARTER]);
        near([boxOf(at(worlds, 1)).max.y], [QUARTER + 0.2], 1e-3);
        for (const world of worlds) assert.equal(openEdges(world), 0);
      },
    );
    // A shape with a colour at each vertex (a shape kept as a value has
    // its own there) keeps them, at the cuts' new vertices too.
    build(
      `define part ${block("cube", "color 1 0 0")}\n${block("twist", "angle 0.5", "segments 4", "part")}`,
      (meshes) => {
        const { geometry, material } = at(meshes, 0);
        const color = geometry.getAttribute("color");
        assert.equal(color.count, geometry.getAttribute("position").count);
        for (let i = 0; i < color.count; i++)
          near([color.getX(i), color.getY(i), color.getZ(i)], [1, 0, 0]);
        assert.equal(
          (material as THREE.MeshStandardMaterial).vertexColors,
          true,
        );
      },
    );
    // Flat shading is the material's, and stays.
    build(block("twist", "angle 0.5", "smoothing 0", "sphere"), (meshes) =>
      assert.equal(
        (at(meshes, 0).material as THREE.MeshStandardMaterial).flatShading,
        true,
      ),
    );
  });

  it("is placed by the transforms round it, and by its own position, orientation and size", () => {
    const bent = block("bend", "angle 0.5", POST);
    solid(`translate 1 2 3\n${bent}`, (world) =>
      boxNear(world, [0.8, 2, 2.8], [1 + QUARTER, 2.2 + QUARTER, 3.2]),
    );
    solid(`scale 2\n${bent}`, (world) =>
      boxNear(world, [-0.4, 0, -0.4], [2 * QUARTER, 2 * QUARTER + 0.4, 0.4]),
    );
    // A quarter roll lays the bent post over, after it is bent.
    solid(`rotate 0.5\n${bent}`, (world) =>
      boxNear(world, [0, -QUARTER, -0.2], [QUARTER + 0.2, 0.2, 0.2]),
    );
    solid(block("bend", "angle 0.5", "position 1 2 3", POST), (world) =>
      boxNear(world, [0.8, 2, 2.8], [1 + QUARTER, 2.2 + QUARTER, 3.2]),
    );
    solid(block("bend", "angle 0.5", "orientation 0.5", POST), (world) =>
      boxNear(world, [0, -QUARTER, -0.2], [QUARTER + 0.2, 0.2, 0.2]),
    );
    solid(block("bend", "angle 0.5", POST, "size 1 2 3"), (world) =>
      boxNear(world, [-0.2, 0, -0.6], [QUARTER, 2 * QUARTER + 0.4, 0.6]),
    );
    // Mirrored: the triangles still face out of the solid.
    solid(`scale -1 1 1\n${bent}`, (world) => {
      boxNear(world, [-QUARTER, 0, -0.2], [0.2, QUARTER + 0.2, 0.2]);
      assert.ok(volumeOf(world) < 0);
    });
    solid(block("bend", "angle 0.5", "scale -1 1 1", POST), (world) => {
      assert.equal(openEdges(world), 0);
      assert.equal(wrongNormals(world), 0);
      assert.ok(volumeOf(world) > 0);
    });
    // The transforms a block has inside it end with the block.
    build(
      `${block("twist", "angle 1", "translate 0 5 0", "cube")}\ncube`,
      (meshes) =>
        near(boxOf(worldOf(at(meshes, 1))).max.toArray(), [0.5, 0.5, 0.5]),
    );
  });

  it("is a value like any shape", () => {
    solid(
      `define horn ${block("taper", "factor 0.5", block("cube", "size 2 3 2"))}\nprint horn.bounds.size\nhorn`,
      (world) => near([volumeOf(world)], [7]),
    );
    build(
      `define arch() {\n ${block("bend", "angle 1", POST).replace(/\n/g, "\n ")}\n}\narch()`,
      (meshes) => assert.equal(meshes.length, 1),
    );
  });
});

describe("the order of nested deformations", () => {
  /** The corners a script's one shape has, to four places. */
  const cornersOf = (script: string) =>
    solid(script, (world) => {
      const position = world.getAttribute("position");
      return Array.from({ length: position.count }, (_, i) =>
        new THREE.Vector3().fromBufferAttribute(position, i),
      );
    });
  const has = (points: THREE.Vector3[], point: THREE.Vector3) =>
    points.some((each) => each.distanceTo(point) < 1e-4);

  it("does the inner first: the outer deforms the inner's result, measured anew", () => {
    const inner = block("bend", "angle 0.5", "segments 6", POST);
    const outer = block("taper", "factor 0.5", "axis x", inner);
    const bent = cornersOf(inner);
    const box = new THREE.Box3().setFromPoints(bent);
    // The taper's span is the bent post's own reach along x.
    near([box.min.x, box.max.x], [-0.2, QUARTER]);
    const taper = deformer({
      kind: "taper",
      axis: 0,
      toward: 1,
      towardSign: 1,
      amount: 0.5,
      low: box.min.x,
      high: box.max.x,
    });
    const tapered = cornersOf(outer);
    for (const corner of bent) {
      const point = corner.toArray();
      taper(point);
      assert.ok(has(tapered, new THREE.Vector3(...point)));
    }
  });

  it("gives another shape in the other order, where the two do not commute", () => {
    const sizes = (script: string) => solid(script, sizeOf);
    const bend = (...lines: string[]) =>
      block("bend", "angle 0.5", "segments 8", ...lines);
    const taper = (...lines: string[]) =>
      block("taper", "factor 0.25", "segments 8", ...lines);
    const twist = (...lines: string[]) =>
      block("twist", "angle 0.5", "segments 8", ...lines);

    // Tapered, then bent: the arc is the post's, and its far end a quarter
    // as thick. Bent, then tapered along y: the arc itself is drawn in.
    near(sizes(bend(taper(POST))), [QUARTER + 0.2, QUARTER + 0.05, 0.4]);
    const drawnIn = sizes(taper(bend(POST)));
    near(drawnIn.slice(1), [QUARTER + 0.2, 0.4]);
    assert.ok(at(drawnIn, 0) < QUARTER * 0.7, `${at(drawnIn, 0)}`);
    // Twisted, then bent, is a twisted bar in an arc, as deep as the bar's
    // own diagonal; bent, then twisted about y, swings the arc's far end
    // round to z.
    near(sizes(bend(twist(POST))).slice(2), [0.4 * Math.SQRT2]);
    assert.ok(at(sizes(twist(bend(POST))), 2) > 1);
    for (const script of [
      bend(taper(POST)),
      taper(bend(POST)),
      bend(twist(POST)),
      twist(bend(POST)),
      twist(taper(bend(POST))),
    ])
      solid(script, (world) => {
        assert.equal(openEdges(world), 0, script);
        assert.equal(wrongNormals(world), 0, script);
      });
  });

  it("gives the same shape in either order, where they do: a twist and a taper about one axis", () => {
    const one = cornersOf(
      block(
        "twist",
        "angle 0.5",
        "segments 4",
        block("taper", "factor 0.5", "segments 4", POST),
      ),
    );
    const other = cornersOf(
      block(
        "taper",
        "factor 0.5",
        "segments 4",
        block("twist", "angle 0.5", "segments 4", POST),
      ),
    );
    assert.equal(one.length, other.length);
    for (const corner of one) assert.ok(has(other, corner));
    // And not about two: the taper along x after a twist along y.
    const across = cornersOf(
      block(
        "taper",
        "factor 0.5",
        "axis x",
        block("twist", "angle 0.5", "segments 4", POST),
      ),
    );
    assert.ok(across.some((corner) => !has(one, corner)));
  });

  it("reads the README's nested example, comments and all", () => {
    solid(
      [
        "bend {              // 3. the twisted, tapered post, bent over",
        "    angle 0.5",
        "    twist {         // 2. the tapered post, twisted",
        "        angle 1",
        "        taper {     // 1. the post, tapered",
        "            factor 0.5",
        "            cube {",
        "                position 0 1.5 0",
        "                size 0.6 3 0.6",
        "            }",
        "        }",
        "    }",
        "}",
      ].join("\n"),
      (world) => {
        assert.equal(openEdges(world), 0);
        assert.equal(wrongNormals(world), 0);
        const radius = 3 / (Math.PI / 2);
        near([boxOf(world).max.x], [radius]);
      },
    );
  });

  it("deforms a statement's shapes in the order the blocks are written, not the lines", () => {
    // Two blocks side by side are two deformations, each of its own shapes.
    build(
      `${block("bend", "angle 0.5", POST)}\n${block("twist", "angle 0.5", POST)}`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        near([boxOf(worldOf(at(meshes, 0))).max.x], [QUARTER]);
        assert.ok(boxOf(worldOf(at(meshes, 1))).max.x < 0.3);
      },
    );
  });
});

describe("what bend, twist and taper refuse", () => {
  it("a block without its amount, or with one that cannot be", () => {
    refused(
      block("bend", "cube"),
      /^Error: `bend` \(line 1\) needs an `angle` \(a line such as `angle 0\.5`/,
    );
    refused(block("twist", "cube"), /`twist` \(line 1\) needs an `angle`/);
    refused(
      `cube\n${block("taper", "cube")}`,
      /`taper` \(line 2\) needs a `factor` \(a line such as `factor 0\.5`/,
    );
    refused(
      block("taper", "factor 0", "cube"),
      /`taper` \(line 1\) needs a `factor` above 0, not 0 — for a point, a small one such as 0\.01/,
    );
    refused(block("taper", "factor -1", "cube"), /above 0, not -1/);
    refused(block("taper", "factor 1 / 0", "cube"), /above 0, not Infinity/);
    refused(
      block("bend", "angle 2.5", "cube"),
      new RegExp(
        `\`bend\` \\(line 1\\) needs an \`angle\` from -${MAX_BEND_ANGLE} to ${MAX_BEND_ANGLE} half-turns, not 2\\.5 — at ${MAX_BEND_ANGLE} it is a whole circle`,
      ),
    );
    refused(
      block("twist", "angle -65", "cube"),
      new RegExp(
        `needs an \`angle\` from -${MAX_TWIST_ANGLE} to ${MAX_TWIST_ANGLE} half-turns, not -65$`,
      ),
    );
    // At the most, each is drawn: a bend's two ends meet, face to face.
    solid(
      block("bend", `angle ${MAX_BEND_ANGLE}`, block("cube", "size 0.1 4 0.1")),
      (world) => {
        const radius = 4 / (2 * Math.PI);
        boxNear(
          world,
          [-0.05, -2 - radius - 0.05, -0.05],
          [2 * radius + 0.05, -2 + radius + 0.05, 0.05],
          1e-3,
        );
      },
    );
    solid(
      block("twist", `angle ${MAX_TWIST_ANGLE}`, "segments 64", "cube"),
      (world) => assert.equal(openEdges(world), 0),
    );
  });

  it("`segments` that is not a whole number from 1", () => {
    for (const [segments, said] of [
      ["0", "0"],
      ["2.5", "2.5"],
      ["-3", "-3"],
    ])
      refused(
        block("twist", "angle 1", `segments ${segments}`, "cube"),
        new RegExp(
          `\`twist\` \\(line 1\\) needs \`segments\` to be a whole number from 1 to ${MAX_DEFORM_SEGMENTS}, not ${said}$`,
        ),
      );
  });

  it("a bend toward its own axis, and an axis that is not one", () => {
    refused(
      block("bend", "angle 0.5", "toward y", "cube"),
      /`bend` \(line 1\) runs along y, so it cannot curl `toward y` — name one of the other two axes/,
    );
    refused(
      block("bend", "angle 0.5", "axis x", "toward -x", "cube"),
      /runs along x, so it cannot curl `toward x`/,
    );
    refused(
      block("twist", "angle 1", "axis up", "cube"),
      /Parse error at line 3, column 7: `twist` needs `axis` to name an axis — `axis x`, `axis y` or `axis z`/,
    );
    refused(
      block("bend", "angle 1", "toward 1 0 0", "cube"),
      /`bend` needs `toward` to name an axis/,
    );
    refused(block("taper", "factor 1", "axis", "cube"), /needs `axis` to name/);
  });

  it("an option twice, and another deformation's option", () => {
    refused(
      block("bend", "angle 0.5", "angle 1", "cube"),
      /Parse error at line 3, column 2: `bend` takes one `angle`/,
    );
    refused(
      block("taper", "factor 2", "axis x", "axis y", "cube"),
      /`taper` takes one `axis`/,
    );
    refused(
      block("twist", "segments 2", "segments 2", "cube"),
      /`twist` takes one `segments`/,
    );
    refused(
      block("taper", "angle 0.5", "cube"),
      /Parse error at line 2, column 2: `taper` has no `angle` — it takes `factor`, `axis`, `segments`, `position`, `orientation`, `size` and the shapes it deforms/,
    );
    refused(
      block("twist", "angle 1", "toward x", "cube"),
      /`twist` has no `toward` — it takes `angle`, `axis`, `segments`,/,
    );
    refused(
      block("bend", "factor 2", "cube"),
      /`bend` has no `factor` — it takes `angle`, `axis`, `toward`, `segments`,/,
    );
    refused(
      block("twist", "angle 1 2", "cube"),
      /Unexpected `2` after a statement/,
    );
  });

  it("a block that builds nothing, a line, or nothing along the axis", () => {
    refused(
      block("twist", "angle 1"),
      /`twist` \(line 1\) has nothing to deform — put the shapes inside its block/,
    );
    refused(
      block("bend", "angle 1", "translate 1 0 0", "define a 1"),
      /has nothing to deform/,
    );
    refused(
      block("bend", "angle 1", block("path", "point 0 0", "point 1 1")),
      /`bend` \(line 1\) deforms shapes with faces, and its block drew a line \(a bare `path`\) — `fill` or `extrude` it first/,
    );
    refused(
      block("twist", "angle 1", "axis z", block("fill", "square")),
      /`twist` \(line 1\) needs shapes with some length along z, and these have none — give it another `axis`, or turn the shapes/,
    );
  });

  it("a bend tighter than its shapes are wide, saying how tight and how wide", () => {
    refused(
      block("bend", "angle 1", block("cube", "size 2 1 1")),
      /`bend` \(line 1\) curls tighter than its shapes are wide: 1 half-turns over a length of 1 is an arc of radius 0\.31831, and the shapes reach 1 from the block's y axis toward its middle — lower the `angle`, make the shapes longer or thinner, or move them so the axis runs along their inside/,
    );
    // The same cube bends with the axis along its inside, or the other way.
    for (const lines of [
      ["angle 1", block("cube", "position -1 0 0", "size 2 1 1")],
      ["angle -1", block("cube", "position 1 0 0", "size 2 1 1")],
      ["angle 1", "toward -x", block("cube", "position 1 0 0", "size 2 1 1")],
      ["angle 0.25", block("cube", "size 2 1 1")],
    ])
      solid(block("bend", ...lines), (world) => {
        assert.equal(openEdges(world), 0);
        assert.equal(wrongNormals(world), 0);
        assert.ok(volumeOf(world) > 0);
      });
    refused(
      block("bend", "angle -1", block("cube", "position -1 0 0", "size 2 1 1")),
      /the shapes reach 2 from the block's y axis/,
    );
    // The one that is refused is the outer of two, by its own line.
    refused(
      block(
        "twist",
        "angle 1",
        block("bend", "angle 2", block("cube", "size 1 1 1")),
      ),
      /`bend` \(line 3\) curls tighter/,
    );
  });

  it("more vertices than the budget, before it makes them", () => {
    const script = block(
      "bend",
      "angle 1",
      "segments 200",
      block("cube", "size 0.1 2 1"),
    );
    assert.throws(
      () => build(script, () => undefined, { maxVertices: 4000 }),
      /^ShapeScriptLimitError: `bend` \(line 1\) exceeds 4000 vertices: its shapes cut in 200 segments take 9588 or more — lower `segments`, or the `detail` of the shapes/,
    );
    // A twist's cuts across are counted before they are made too.
    assert.throws(
      () =>
        build(
          block("twist", "angle 1", "segments 100", "cube"),
          () => undefined,
          { maxVertices: 50_000 },
        ),
      /`twist` \(line 1\) exceeds 50000 vertices: its shapes cut in 100 segments take \d+ or more/,
    );
    build(
      script,
      (meshes) =>
        assert.equal(
          at(meshes, 0).geometry.getAttribute("position").count,
          9588,
        ),
      { maxVertices: 9588 + 24 },
    );
    // The shapes it was built from are not counted once they are gone.
    build(`${script}\n${script}`, (meshes) => assert.equal(meshes.length, 2), {
      maxVertices: 2 * 9588 + 24,
    });
    // A shape moved out of reach of numbers.
    refused(
      block("taper", "factor 1e30", block("cube", "size 1e30 1 1e30")),
      /`taper` \(line 1\) moved its shapes out of reach of numbers/,
    );
  });
});

describe("what bend, twist and taper leave alone", () => {
  it("a script's own `bend`, `twist` and `taper`, whatever they name", () => {
    for (const name of ["bend", "twist", "taper"]) {
      // A custom block.
      solid(
        `define ${name} {\n option angle 1\n cube {\n  size angle\n }\n}\n${name} {\n angle 3\n}`,
        (world) => near(sizeOf(world), [3, 3, 3]),
      );
      // A value, and a function.
      solid(`define ${name} 2\ncube {\n size ${name}\n}`, (world) =>
        near(sizeOf(world), [2, 2, 2]),
      );
      solid(
        `define ${name}(n) {\n n * 2\n}\ncube {\n size ${name}(2)\n}`,
        (world) => near(sizeOf(world), [4, 4, 4]),
      );
    }
  });

  it("the option words outside its blocks, and a script's own inside them", () => {
    solid(
      "define angle 0.5\ndefine factor 2\ndefine segments 3\ndefine axis 1\ndefine toward 1\ncube {\n size angle factor segments\n position axis toward 0\n}",
      (world) => near(sizeOf(world), [0.5, 2, 3]),
    );
    // `angle angle`: the option, then the script's value.
    solid(
      `define angle 0.5\ndefine segments 6\n${block("bend", "angle angle", "segments segments", POST)}`,
      (world) => {
        boxNear(world, [-0.2, 0, -0.2], [QUARTER, QUARTER + 0.2, 0.2]);
        assert.equal(triangleCount(world), 4 + 8 * 11);
      },
    );
    // A script's `x` does not rename an axis.
    solid(
      `define x 7\n${block("bend", "angle 0.5", "toward x", POST)}`,
      (world) => near([boxOf(world).max.x], [QUARTER]),
    );
    // Another deformation's option word that the script has made its own.
    solid(
      `define factor {\n cube\n}\n${block("twist", "angle 0.5", "factor")}`,
      (world) => assert.equal(openEdges(world), 0),
    );
    // An arc's `angle` is the arc's.
    solid(
      block(
        "twist",
        "angle 0.5",
        "axis z",
        block(
          "extrude",
          block(
            "path",
            "point 0 0",
            "point 0 0.5",
            block("arc", "angle 0.5"),
            "point 0 0",
          ),
        ),
      ),
      (world) => assert.equal(openEdges(world), 0),
    );
  });

  it("the script's random sequence", () => {
    const after = (script: string) =>
      build(`${script}\ncube {\n size rnd + 1\n}`, (meshes) =>
        sizeOf(worldOf(at(meshes, meshes.length - 1))),
      );
    assert.deepEqual(
      after(block("bend", "angle 0.5", "segments 9", POST)),
      after(POST),
    );
  });
});

describe("a deformed shape in a boolean", () => {
  const BENT = block("bend", "angle 0.5", "segments 12", POST);
  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      const whole = solid(BENT, volumeOf);
      // Halved by a box over everything above the arc's middle height.
      build(
        block(
          "difference",
          BENT,
          block("cube", `position 0 ${QUARTER / 2 + 5} 0`, "size 10"),
        ),
        (meshes) => {
          assert.equal(meshes.length, 1);
          const world = worldOf(at(meshes, 0));
          near([boxOf(world).max.y], [QUARTER / 2], 1e-4);
          const volume = volumeOf(world);
          assert.ok(volume > whole * 0.2 && volume < whole * 0.5, `${volume}`);
        },
        { csgEngine: engine },
      );
      // A hole through a twisted bar, and a ball joined to a tapered one.
      const bar = block(
        "twist",
        "angle 0.5",
        "segments 8",
        block("cube", "size 1 3 1"),
      );
      const barVolume = solid(bar, volumeOf);
      build(
        block(
          "difference",
          bar,
          block("cylinder", "orientation 0 0 0.5", "size 0.4 4 0.4"),
        ),
        (meshes) => {
          const volume = volumeOf(worldOf(at(meshes, 0)));
          assert.ok(
            volume < barVolume - 0.08 && volume > barVolume - 0.16,
            `${volume} of ${barVolume}`,
          );
        },
        { csgEngine: engine },
      );
      build(
        block(
          "union",
          block("taper", "factor 0.2", block("cube", "size 1 2 1")),
          block("sphere", "position 0 1 0", "size 0.8"),
        ),
        (meshes) => {
          assert.equal(meshes.length, 1);
          near([boxOf(worldOf(at(meshes, 0))).max.y], [1.4], 1e-3);
        },
        { csgEngine: engine },
      );
    });

    it(`deforms a boolean's result under ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      build(
        block(
          "bend",
          "angle 0.5",
          "segments 8",
          block(
            "difference",
            POST,
            block(
              "cylinder",
              "position 0 1 0",
              "orientation 0.5",
              "size 0.2 1 0.2",
            ),
          ),
        ),
        (meshes) => {
          assert.equal(meshes.length, 1);
          const world = worldOf(at(meshes, 0));
          boxNear(world, [-0.2, 0, -0.2], [QUARTER, QUARTER + 0.2, 0.2], 1e-4);
          const post = 0.4 * 2 * 0.4;
          const volume = volumeOf(world);
          assert.ok(volume < post && volume > post * 0.9, `${volume}`);
        },
        { csgEngine: engine },
      );
    });
  }
});

describe("a deformed shape in the exports", () => {
  it("prints as one closed body: bent, twisted and tapered", async () => {
    const bent = await shapeScriptToPrintableStl(
      block("bend", "angle 0.5", "segments 32", POST),
      { unitScale: 10 },
    );
    assert.equal(bent.report.parts, 1);
    assert.equal(bent.report.bodies, 1);
    assert.equal(bent.report.genus, 0);
    assert.equal(bent.report.nonManifoldEdges, 0);
    assert.deepEqual(bent.report.warnings, []);
    assert.deepEqual(bent.report.skipped, []);
    near(
      [...bent.report.sizeMm].sort((a, b) => a - b),
      [4, 10 * QUARTER + 2, 10 * QUARTER + 2],
      1e-3,
    );
    // What the post held, to the arc's drawing in 32 straight parts.
    assert.ok(Math.abs(bent.report.volumeMm3 - 320) < 320 * 0.002);
    assert.equal(new DataView(bent.stl.buffer).getUint32(80, true), 4 + 8 * 63);

    const tapered = await shapeScriptToPrintableStl(
      block("taper", "factor 0.5", block("cube", "size 2 3 2")),
    );
    assert.equal(tapered.report.bodies, 1);
    near([tapered.report.volumeMm3], [7], 1e-4);
  });

  it("prints closed whatever is deformed, nested, mirrored and drilled", async () => {
    for (const script of [
      block("twist", "angle 1", block("cube", "size 1 3 1")),
      block("twist", "angle 0.7", "axis x", block("cylinder", "size 1 2 1")),
      block("bend", "angle 1.5", block("cylinder", "size 0.3 4 0.3")),
      block("bend", "angle 1.9", block("cylinder", "size 0.3 4 0.3")),
      block("bend", "angle 0.6", "axis z", "toward -y", "sphere"),
      block("taper", "factor 3", "axis z", "sphere"),
      block("taper", "factor 0.01", "cone"),
      block("twist", "angle 0.5", block("torus", "orientation 0 0 0.5")),
      block(
        "twist",
        "angle 1",
        block("taper", "factor 0.3", block("bend", "angle 0.5", POST)),
      ),
      `scale -1 1 1\n${block("bend", "angle 0.5", POST)}`,
      block("bend", "angle 0.5", "scale 1 -1 1", "translate 0 -2 0", POST),
      block(
        "twist",
        "angle 0.5",
        block("extrude", "size 1 1 3", "orientation 0 0 0.5", "roundrect"),
      ),
      block(
        "bend",
        "angle 0.5",
        "axis x",
        block("bevel", "radius 0.1", block("cube", "size 3 0.5 1")),
      ),
      block(
        "twist",
        "angle 0.5",
        block(
          "tube",
          "sides 8",
          "point 0 0 0 radius 0.3",
          "point 0.3 1 0 radius 0.2",
          "point 0 2 0 radius 0",
        ),
      ),
    ]) {
      const { report } = await shapeScriptToPrintableStl(script).catch(
        (error: Error) => assert.fail(`${error.message}\n${script}`),
      );
      assert.equal(report.bodies, 1, script);
      assert.equal(report.nonManifoldEdges, 0, script);
      assert.deepEqual(report.warnings, [], script);
      assert.deepEqual(report.skipped, [], script);
    }
    const drilled = await shapeScriptToPrintableStl(
      block(
        "twist",
        "angle 0.5",
        "segments 8",
        block(
          "difference",
          block("cube", "size 1 3 1"),
          block("cylinder", "orientation 0 0 0.5", "size 0.4 4 0.4"),
        ),
      ),
    );
    assert.equal(drilled.report.bodies, 1);
    assert.equal(drilled.report.genus, 1);
    assert.equal(drilled.report.nonManifoldEdges, 0);
    assert.deepEqual(drilled.report.warnings, []);
    // Two shapes bent as one are two parts that print as the one body.
    const two = await shapeScriptToPrintableStl(
      block(
        "bend",
        "angle 0.5",
        block("cube", "position 0 0.5 0", "size 0.4 1 0.4"),
        block("cube", "position 0 1.4 0", "size 0.4 1 0.4"),
      ),
    );
    assert.equal(two.report.bodies, 1);
    assert.equal(two.report.nonManifoldEdges, 0);
  });

  it("is written to STL, GLB and USDZ, and reported", async () => {
    const BENT = block("bend", "angle 0.5", "segments 6", POST);
    const TRIANGLES = 4 + 8 * 11;
    const stl = await shapeScriptToStl(BENT);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), TRIANGLES);
    assert.equal(stl.byteLength, 84 + TRIANGLES * 50);

    const glb = await shapeScriptToGlb(BENT);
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
    near(defined(position.min), [-0.2, 0, -0.2]);
    near(defined(position.max), [QUARTER, QUARTER + 0.2, 0.2]);
    assert.ok(attributes.NORMAL !== undefined, "normals are written");

    const usdz = await shapeScriptToUsdz(BENT);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");

    build(BENT, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      assert.equal(report.triangles, TRIANGLES);
      assert.deepEqual(report.warnings, []);
      near(defined(report.size), [QUARTER + 0.2, QUARTER + 0.2, 0.4]);
    });
  });
});
