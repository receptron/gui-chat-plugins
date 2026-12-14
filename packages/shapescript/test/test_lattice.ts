// `lattice { … }`: the shapes a block builds, deformed by the moved control
// points of the box round them. The rule on its own first (what moves, what
// does not, the normal carried, a fold counted); then the block in a script:
// the face sample edited by its two numbers, a coarse shape cut first, what
// is refused and why, the work counted before it is done, and that a
// boolean and a print read the result as a solid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  MAX_LATTICE_DIVISIONS,
  MAX_LATTICE_WORK,
  latticeDeformer,
  type Lattice,
} from "../src/shapescript/lattice";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { samples } from "../src/core/samples";
import { at } from "../src/shapescript/at";

type Triple = [number, number, number];

const UNIT: Lattice["bounds"] = { min: [0, 0, 0], max: [1, 1, 1] };

/** Where a lattice takes a point, and its normal there. */
function moved(lattice: Lattice, point: Triple, normal: Triple = [0, 0, 1]) {
  const [to, carried] = [[...point], [...normal]];
  const { move, folds } = latticeDeformer(lattice);
  move(to, carried);
  return { to, carried, folds: folds() };
}

const near = (actual: readonly number[], expected: readonly number[]) =>
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - at(expected, i)) <= 1e-5,
      `${actual.join(", ")} is not ${expected.join(", ")}`,
    ),
  );

/** A geometry's corners as ids of its vertices welded by position, to 5
 *  places (a round primitive's seam is written a rounding apart). */
function welded(geometry: THREE.BufferGeometry): {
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
      .map((each) => (Math.round(each * 1e5) + 0).toString())
      .join(",");
    const id = ids.get(key) ?? points.push(point) - 1;
    ids.set(key, id);
    return id;
  };
  const { index } = geometry;
  const triangles: Triple[] = [];
  for (let i = 0; i < (index?.count ?? position.count); i += 3)
    triangles.push(
      [0, 1, 2].map((j) => idOf(index ? index.getX(i + j) : i + j)) as Triple,
    );
  return { triangles, points };
}

/** Edges not shared by exactly two triangles that run opposite ways along
 *  them: 0 for a closed surface that faces one way. */
function openEdges(geometry: THREE.BufferGeometry): number {
  const edges = new Map<string, number>();
  for (const triangle of welded(geometry).triangles)
    triangle.forEach((from, i) => {
      const to = at(triangle, (i + 1) % 3);
      if (from !== to)
        edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
    });
  let open = 0;
  for (const [key, count] of edges) {
    const [from, to] = key.split(">");
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) open++;
  }
  return open;
}

function volumeOf(geometry: THREE.BufferGeometry): number {
  const { triangles, points } = welded(geometry);
  let volume = 0;
  for (const [a, b, c] of triangles)
    volume += at(points, a).dot(at(points, b).clone().cross(at(points, c))) / 6;
  return volume;
}

/** Corners whose normal is not a unit vector, or faces away from the
 *  triangle it is a corner of. */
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
    // (A sliver of a round primitive's pole has no facing to compare.)
    if (facing.length() < 1e-12) continue;
    for (let j = 0; j < 3; j++) {
      const n = new THREE.Vector3().fromBufferAttribute(normal, i + j);
      if (Math.abs(n.length() - 1) > 1e-4 || n.dot(facing) <= 0) wrong++;
    }
  }
  return wrong;
}

/** The script's meshes in world space, and what the conversion said. */
function build<T>(
  script: string,
  check: (meshes: THREE.BufferGeometry[], warnings: string[]) => T,
  options: ConversionOptions = {},
): T {
  const group = astToThreeJS(parseShapeScript(script), options);
  try {
    group.updateMatrixWorld(true);
    const meshes: THREE.BufferGeometry[] = [];
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh)
        meshes.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
    });
    return check(meshes, sceneInfoOf(group).warnings);
  } finally {
    disposeObject3D(group);
  }
}

const boxOf = (geometry: THREE.BufferGeometry): THREE.Box3 =>
  new THREE.Box3().setFromBufferAttribute(
    geometry.getAttribute("position") as THREE.BufferAttribute,
  );

const refused = (script: string, why: RegExp, options?: ConversionOptions) =>
  assert.throws(() => build(script, () => undefined, options), why);

/** `lattice { <lines> cube }`, one statement a line. */
const cube = (...lines: string[]) => `lattice {\n${lines.join("\n")}\ncube\n}`;

const FACE = (
  samples.find((sample) => sample.name === "Lattice")?.args as {
    script: string;
  }
).script;
/** The face sample with its two numbers set. */
const face = (cheek: number, jaw: number): string => {
  assert.match(FACE, /define cheek [\d.]+ .*\ndefine jaw [\d.]+ /);
  return FACE.replace(/define cheek [\d.]+/, `define cheek ${cheek}`).replace(
    /define jaw [\d.]+/,
    `define jaw ${jaw}`,
  );
};

describe("the rule a lattice moves a point by", () => {
  it("moves nothing with no control point moved, and everything alike with all moved alike", () => {
    const still: Lattice = { bounds: UNIT, divisions: [2, 3, 4], moves: [] };
    assert.deepEqual(moved(still, [0.3, 0.6, 0.9]), {
      to: [0.3, 0.6, 0.9],
      carried: [0, 0, 1],
      folds: 0,
    });
    const moves: Lattice["moves"][number][] = [];
    for (let i = 0; i <= 2; i++)
      for (let j = 0; j <= 3; j++)
        for (let k = 0; k <= 4; k++)
          moves.push({ index: [i, j, k], offset: [0.5, -1, 2] });
    const all = moved({ ...still, moves }, [0.3, 0.6, 0.9]);
    near(all.to, [0.8, -0.4, 2.9]);
    near(all.carried, [0, 0, 1]);
  });

  it("pulls most at the control point, and not at all on the box's far faces", () => {
    // One part an axis: the corner's weight is x * y * z.
    const corner: Lattice = {
      bounds: { min: [0, 0, 0], max: [2, 2, 2] },
      divisions: [1, 1, 1],
      moves: [{ index: [1, 1, 1], offset: [0.5, 0, 0] }],
    };
    near(moved(corner, [2, 2, 2]).to, [2.5, 2, 2]);
    near(moved(corner, [1, 2, 1]).to, [1 + 0.5 * 0.25, 2, 1]);
    for (const far of [
      [0, 2, 2],
      [2, 0, 2],
      [2, 2, 0],
    ] as Triple[])
      near(moved(corner, far).to, far);
    // Three parts: the second control point's weight is 3 t (1 - t)^2.
    const inner: Lattice = {
      bounds: UNIT,
      divisions: [1, 3, 1],
      moves: [{ index: [1, 1, 1], offset: [1, 0, 0] }],
    };
    near(moved(inner, [1, 1 / 3, 1]).to, [1 + 4 / 9, 1 / 3, 1]);
    near(moved(inner, [1, 1, 1]).to, [1, 1, 1]);
  });

  it("carries a normal to stand on the deformed surface", () => {
    const lattice: Lattice = {
      bounds: UNIT,
      divisions: [2, 2, 2],
      moves: [
        { index: [2, 1, 2], offset: [0.9, 0.3, -0.6] },
        { index: [0, 2, 1], offset: [-0.3, 0.75, 0.45] },
        { index: [1, 1, 1], offset: [0.6, -0.6, 0.3] },
      ],
    };
    const point: Triple = [0.7, 0.4, 0.8];
    const normal = new THREE.Vector3(1, 2, 3).normalize();
    const across = new THREE.Vector3(1, 0, 0).cross(normal).normalize();
    const along = normal.clone().cross(across);
    const step = 1e-5;
    const to = (offset: THREE.Vector3) =>
      new THREE.Vector3(
        ...moved(
          lattice,
          new THREE.Vector3(...point).addScaledVector(offset, step).toArray(),
        ).to,
      );
    const here = to(new THREE.Vector3());
    // What the surface's two directions there became, and so its facing.
    const facing = to(across).sub(here).cross(to(along).sub(here)).normalize();
    const { carried, folds } = moved(lattice, point, normal.toArray());
    assert.equal(folds, 0);
    const turned = new THREE.Vector3(...carried).normalize();
    assert.ok(turned.dot(facing) > 1 - 1e-6, `${turned.dot(facing)}`);
    assert.ok(turned.dot(normal) < 0.999, `it turned: ${turned.dot(normal)}`);
  });

  it("counts the points a control point moved past its neighbours folds through", () => {
    const fold = (far: number): number =>
      moved(
        {
          bounds: UNIT,
          divisions: [1, 1, 1],
          moves: [{ index: [0, 0, 0], offset: [far, far, far] }],
        },
        [0.1, 0.1, 0.1],
      ).folds;
    assert.equal(fold(0.3), 0);
    assert.equal(fold(2), 1);
  });
});

describe("the face sample, edited by its two numbers", () => {
  /** The widest the front of the skin reaches beside the mouth, and round
   *  the jaw. */
  const measure = (cheek: number, jaw: number) =>
    build(face(cheek, jaw), (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      assert.equal(meshes.length, 4);
      const skin = at(meshes, 0);
      const position = skin.getAttribute("position");
      const widest = (low: number, high: number): number => {
        let most = 0;
        for (let i = 0; i < position.count; i++)
          if (
            position.getY(i) >= low &&
            position.getY(i) < high &&
            position.getZ(i) > 0.3
          )
            most = Math.max(most, Math.abs(position.getX(i)));
        return most;
      };
      for (const mesh of meshes) {
        assert.equal(openEdges(mesh), 0);
        assert.equal(wrongNormals(mesh), 0);
      }
      const box = boxOf(skin);
      return {
        vertices: position.count,
        cheeks: widest(0.75, 0.95),
        jaw: widest(0.15, 0.4),
        crown: box.max.y,
        // How far off the middle the face is: 0 for a symmetric one.
        lean: box.min.x + box.max.x,
        volume: volumeOf(skin),
      };
    });

  it("is the shapes as written at 0, and closed, facing out and symmetric at any setting", () => {
    const plain = FACE.replace(
      /lattice \{[^]*?(?=\n {4}smoothUnion)/,
      "group {",
    );
    const still = measure(0, 0);
    build(plain, (meshes) => {
      assert.equal(meshes.length, 4);
      near([still.volume], [volumeOf(at(meshes, 0))]);
      near([still.crown], [boxOf(at(meshes, 0)).max.y]);
    });
    for (const [cheek, jaw] of [
      [0, 0],
      [0.25, 0.2],
      [-0.2, -0.2],
    ] as const) {
      const edited = measure(cheek, jaw);
      // Topology is the shapes': a move moves vertices and makes none.
      assert.equal(edited.vertices, still.vertices);
      assert.ok(Math.abs(edited.lean) < 1e-4, `${edited.lean}`);
      // The crown is on the box's far face from the jaw's control points.
      near([edited.crown], [still.crown]);
    }
  });

  it("moves the cheeks with `cheek` and the jaw with `jaw`, each more than the other's", () => {
    const still = measure(0, 0);
    const puffed = measure(0.25, 0);
    const hollow = measure(-0.25, 0);
    const square = measure(0, 0.2);
    const said = JSON.stringify({ still, puffed, hollow, square });
    assert.ok(puffed.cheeks > still.cheeks + 0.02, said);
    assert.ok(hollow.cheeks < still.cheeks - 0.02, said);
    assert.ok(square.jaw > still.jaw + 0.04, said);
    assert.ok(puffed.volume > still.volume && still.volume > hollow.volume);
    // The box's weights are smooth, so each reaches the other's place too:
    // less than its own.
    assert.ok(puffed.cheeks - still.cheeks > puffed.jaw - still.jaw, said);
    assert.ok(square.jaw - still.jaw > square.cheeks - still.cheeks, said);
  });

  it("prints as one closed body", async () => {
    const printed = await shapeScriptToPrintableStl(face(0.25, 0.2));
    assert.equal(printed.report.bodies, 1);
    assert.equal(printed.report.nonManifoldEdges, 0);
    assert.deepEqual(printed.report.warnings, []);
  });
});

describe("lattice in a script", () => {
  it("cuts a coarse shape in `segments` first, and leaves it closed", () => {
    // The middle of the top's control points, lifted: weight 1/4 there.
    build(cube("segments 4", "move 2 3 2 0 0.5 0"), (meshes) => {
      const lifted = at(meshes, 0);
      assert.equal(openEdges(lifted), 0);
      assert.equal(wrongNormals(lifted), 0);
      near(boxOf(lifted).max.toArray(), [0.5, 0.5 + 0.5 / 4, 0.5]);
      near(boxOf(lifted).min.toArray(), [-0.5, -0.5, -0.5]);
      assert.ok(volumeOf(lifted) > 1.02);
      // Uncut, a cube has no vertex there to lift.
      build(cube("move 2 3 2 0 0.5 0"), (flat) =>
        near(boxOf(at(flat, 0)).max.toArray(), [0.5, 0.5, 0.5]),
      );
    });
  });

  it("deforms several shapes as one, is placed like any shape, and nests", () => {
    build(
      `lattice {\n position 0 10 0\n divisions 1\n move 2 2 2 1 0 0\n color 1 0 0\n cube\n sphere {\n  position 0 2 0\n }\n}`,
      (meshes) => {
        assert.equal(meshes.length, 2);
        // The box is both shapes', three high: the cube's top is a third of
        // the way up it to the corner that moved.
        near([boxOf(at(meshes, 0)).max.x], [0.5 + 1 / 3]);
        near([boxOf(at(meshes, 0)).min.y], [9.5]);
      },
    );
    build(
      `twist {\n angle 0.5\n${cube("segments 2", "move 3 3 3 0.2 0.2 0.2")}\n}`,
      (twisted) => assert.equal(openEdges(at(twisted, 0)), 0),
    );
  });

  for (const engine of ["three-bvh-csg", "manifold"] as const)
    it(`is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      const bulged = cube("segments 4", "move 2 3 2 0 0.5 0");
      const whole = build(bulged, (meshes) => volumeOf(at(meshes, 0)));
      build(
        `difference {\n${bulged}\ncube {\n position 0 0 5\n size 10\n}\n}`,
        (meshes) => {
          assert.equal(meshes.length, 1);
          // Half of it, to how the bulge's quads are cut in triangles.
          const half = volumeOf(at(meshes, 0));
          assert.ok(Math.abs(half * 2 - whole) < whole * 0.005, `${half}`);
        },
        { csgEngine: engine },
      );
    });

  it("leaves a script's own `lattice`, `move` and `divisions` alone", () => {
    build(
      `define lattice {\n option move 1\n cube {\n  size move\n }\n}\nlattice {\n move 3\n}`,
      (meshes) => near(boxOf(at(meshes, 0)).max.toArray(), [1.5, 1.5, 1.5]),
    );
    build(
      `define move 2\ndefine divisions 1\ncube {\n size move + divisions\n}`,
      (meshes) => near(boxOf(at(meshes, 0)).max.toArray(), [1.5, 1.5, 1.5]),
    );
  });
});

describe("what a lattice refuses", () => {
  it("numbers that are not a lattice's, each with its line and the reason", () => {
    for (const [lines, why] of [
      [
        ["divisions 9"],
        /`lattice` \(line 1\) needs `divisions` to be one whole number from 1 to 8, or three \(along x, y and z\), not 9/,
      ],
      [["divisions 2 2"], /needs `divisions` .* not 2 2/],
      [["divisions 1.5 2 2"], /needs `divisions` .* not 1.5 2 2/],
      [
        ["move 1 1 1 0.1 0"],
        /`lattice` \(line 1\) has a `move` \(line 2\) of 5 values — it takes six numbers/,
      ],
      [
        ["divisions 2 3 2", "move 1 5 1 0.1 0 0"],
        /has a `move` \(line 3\) that names control point 1 5 1, and its box has 3 by 4 by 3: they are numbered 1 to 3, 4, 3 along x, y and z/,
      ],
      [["move 0 1 1 0.1 0 0"], /names control point 0 1 1/],
      [["move 1.5 1 1 0.1 0 0"], /names control point 1.5 1 1/],
      [
        ["move 1 1 1 1e200 * 1e200 0 0"],
        /has a `move` \(line 2\) that moves its control point by Infinity 0 0 — the three are numbers/,
      ],
      [
        ["move 1 1 1 0.1 0 0", "move 1 1 1 0 0.1 0"],
        /has a second `move` \(line 3\) for control point 1 1 1 — a control point takes one `move`: add the two together/,
      ],
      [
        ["divisions 1", "move 1 1 1 3 3 3"],
        /`lattice` \(line 1\) folds its shapes through themselves at \d+ of a shape's vertices: a control point was moved past its neighbours/,
      ],
    ] as [string[], RegExp][])
      refused(cube(...lines), why);
  });

  it("a block with nothing to deform, or nothing to stand a box on", () => {
    refused(`lattice {\n}`, /`lattice` \(line 1\) has nothing to deform/);
    refused(
      `lattice {\n fill {\n  square\n }\n}`,
      /`lattice` \(line 1\) needs shapes with some size along x, y and z, and these have none along z/,
    );
  });

  it("a line it cannot read, as a parse error at it", () => {
    for (const [lines, why] of [
      [["move"], /A `lattice`'s `move` needs a control point/],
      [["divisions"], /A `lattice`'s `divisions` needs the parts/],
      [["divisions 2", "divisions 3"], /`lattice` takes one `divisions`/],
      [
        ["angle 1"],
        /`lattice` has no `angle` — it takes `divisions`, `move`, `segments`/,
      ],
    ] as [string[], RegExp][])
      assert.throws(() => parseShapeScript(cube(...lines)), why);
  });

  it("more than it has the budget for, before it does it", () => {
    refused(
      cube("segments 64", "move 1 1 1 0.1 0 0"),
      /^ShapeScriptLimitError: `lattice` \(line 1\) exceeds 20000 vertices: its shapes cut in 64 segments take \d+ or more/,
      { maxVertices: 20_000 },
    );
    // Every control point of the finest lattice moved, on a shape fine
    // enough that the weights are over the most.
    const moves: string[] = [];
    const points = MAX_LATTICE_DIVISIONS + 1;
    for (let i = 1; i <= points; i++)
      for (let j = 1; j <= points; j++)
        for (let k = 1; k <= points; k++)
          moves.push(`move ${i} ${j} ${k} 0.01 0 0`);
    const started = Date.now();
    refused(
      cube(`divisions ${MAX_LATTICE_DIVISIONS}`, "segments 64", ...moves),
      new RegExp(
        `^ShapeScriptLimitError: \`lattice\` \\(line 1\\) is more than is moved: \\d+ vertices by 729 moved control points are \\d+ weights, and the most is ${MAX_LATTICE_WORK} — move fewer control points`,
      ),
    );
    assert.ok(Date.now() - started < 5000);
  });
});
