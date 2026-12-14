// `parametric { … point x y z }`: the surface a formula of `u` and `v` draws.
// The surface on its own first, from a grid of points (what joins, the
// normals, the uv, which way it faces, what is counted from the numbers
// alone); then the block in a script: what the formula may use, what is
// refused and why, the work counted before a point is asked for, and that a
// boolean, a print and the sample read the result.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  DEFAULT_PARAMETRIC_SEGMENTS,
  MAX_PARAMETRIC_SAMPLES,
  MAX_PARAMETRIC_SEGMENTS,
  parametricGeometry,
  parametricSize,
  parametricSurface,
  type ParametricGrid,
  type ParametricSurface,
} from "../src/shapescript/parametric";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
  type CsgEngine,
} from "../src/shapescript/toThreeJS";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

type Triple = [number, number, number];
type Formula = (u: number, v: number) => Triple;

const TAU = 2 * Math.PI;
const ball: Formula = (u, v) => [
  Math.sin(v) * Math.cos(u),
  Math.cos(v),
  -Math.sin(v) * Math.sin(u),
];
const ring: Formula = (u, v) => [
  (2 + 0.5 * Math.cos(v)) * Math.cos(u),
  0.5 * Math.sin(v),
  -(2 + 0.5 * Math.cos(v)) * Math.sin(u),
];

/** A formula's grid of points, as the converter fills it. */
function grid(
  formula: Formula,
  segments: [number, number],
  [u1, v1]: [number, number],
): Float64Array {
  const [su, sv] = segments;
  const points = new Float64Array((su + 1) * (sv + 1) * 3);
  for (let j = 0; j <= sv; j++)
    for (let i = 0; i <= su; i++)
      points.set(formula((u1 * i) / su, (v1 * j) / sv), (j * (su + 1) + i) * 3);
  return points;
}

function surfaceOf(
  formula: Formula,
  segments: [number, number],
  ends: [number, number],
  wrap: ParametricGrid["wrap"] = [false, false],
): ParametricSurface {
  const surface = parametricSurface(grid(formula, segments, ends), {
    segments,
    wrap,
  });
  if ("problem" in surface)
    throw new Error(`a problem: ${JSON.stringify(surface.problem)}`);
  return surface;
}

/** A geometry's corners as ids of its vertices welded by position, exactly:
 *  a seam's two vertices are one place written twice. */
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

/** The widest angle, in degrees, between a vertex's normal and `expected`
 *  there; every normal a unit vector. */
function normalError(
  geometry: THREE.BufferGeometry,
  expected: (point: THREE.Vector3) => THREE.Vector3,
): number {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  let worst = 0;
  for (let i = 0; i < position.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    assert.ok(Math.abs(n.length() - 1) < 1e-5, `normal ${i} is not a unit`);
    const angle = n.angleTo(
      expected(new THREE.Vector3().fromBufferAttribute(position, i)),
    );
    worst = Math.max(worst, THREE.MathUtils.radToDeg(angle));
  }
  return worst;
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

const refused = (script: string, why: RegExp, options?: ConversionOptions) =>
  assert.throws(() => build(script, () => undefined, options), why);

/** `parametric { <lines> }`, one statement a line. */
const block = (...lines: string[]) => `parametric {\n${lines.join("\n")}\n}`;

const BALL = [
  "range u 0 2 * pi",
  "range v 0 pi",
  "wrap u",
  "point sin(v) * cos(u) cos(v) -sin(v) * sin(u)",
];
const RING = [
  "range u 0 2 * pi",
  "range v 0 2 * pi",
  "wrap u v",
  "define out 2 + 0.5 * cos(v)",
  "point out * cos(u) 0.5 * sin(v) -out * sin(u)",
];

const boxOf = (geometry: THREE.BufferGeometry): THREE.Box3 =>
  new THREE.Box3().setFromBufferAttribute(
    geometry.getAttribute("position") as THREE.BufferAttribute,
  );

const SHELL = (
  samples.find((sample) => sample.name === "Parametric")?.args as {
    script: string;
  }
).script;

describe("the surface of a grid of points", () => {
  it("is counted from its segments alone, and is what is made", () => {
    assert.deepEqual(parametricSize([4, 3]), {
      samples: 20,
      vertices: 20,
      triangles: 24,
    });
    const flat = surfaceOf((u, v) => [u, v, 0], [4, 3], [1, 1]);
    assert.equal(flat.positions.length, 20 * 3);
    assert.equal(flat.indices.length, 24 * 3);
    assert.equal(flat.closed, false);
    // Faces du × dv: +z here.
    for (let i = 0; i < 20; i++)
      assert.deepEqual([...flat.normals.subarray(i * 3, i * 3 + 3)], [0, 0, 1]);
    assert.equal(openEdges(parametricGeometry(flat)), 2 * (4 + 3));
  });

  it("has a uv at every vertex, 0 to 1 along u and along v, both sides of a seam", () => {
    const { uvs, positions } = surfaceOf(
      ring,
      [8, 4],
      [TAU, TAU],
      [true, true],
    );
    const columns = 9;
    for (let j = 0; j <= 4; j++)
      for (let i = 0; i <= 8; i++) {
        const k = j * columns + i;
        assert.deepEqual([uvs[k * 2], uvs[k * 2 + 1]], [i / 8, j / 4]);
      }
    // The seam: one place, uv 0 and uv 1.
    assert.deepEqual(
      [...positions.subarray(8 * 3, 8 * 3 + 3)],
      [...positions.subarray(0, 3)],
    );
  });

  it("closes a wrapped parameter exactly, with one normal across the seam", () => {
    const surface = surfaceOf(ring, [48, 24], [TAU, TAU], [true, true]);
    const geometry = parametricGeometry(surface);
    assert.equal(surface.closed, true);
    assert.equal(openEdges(geometry), 0);
    // 2 π² R r², from inside the facets.
    const volume = volumeOf(geometry);
    assert.ok(volume > 0.97 * 2 * Math.PI ** 2 * 2 * 0.25 && volume < 9.87);
    const worst = normalError(geometry, (point) => {
      const centre = new THREE.Vector3(point.x, 0, point.z).setLength(2);
      return point.clone().sub(centre).normalize();
    });
    assert.ok(worst < 1, `a normal is ${worst} degrees off`);
    const { normals } = surface;
    assert.deepEqual(
      [...normals.subarray(48 * 3, 48 * 3 + 3)],
      [...normals.subarray(0, 3)],
    );
  });

  it("makes an edge that is one point a pole: no sliver, one normal", () => {
    const surface = surfaceOf(ball, [32, 16], [TAU, Math.PI], [true, false]);
    const geometry = parametricGeometry(surface);
    assert.equal(surface.closed, true);
    // A triangle a segment at each pole, not two.
    assert.equal(surface.indices.length / 3, 2 * 32 * 16 - 2 * 32);
    assert.equal(openEdges(geometry), 0);
    assert.ok(normalError(geometry, (point) => point.clone().normalize()) < 1);
    // The south pole's sin(π) is not 0: its points are made one point.
    const south = 16 * 33;
    for (let i = 0; i <= 32; i++) {
      assert.deepEqual(
        [...surface.positions.subarray((south + i) * 3, (south + i) * 3 + 3)],
        [...surface.positions.subarray(south * 3, south * 3 + 3)],
      );
      const normal = [
        ...surface.normals.subarray((south + i) * 3, (south + i) * 3 + 3),
      ];
      assert.ok(Math.abs(at(normal, 1) + 1) < 1e-6, `pole normal ${normal}`);
    }
  });

  it("turns a closed surface faces out, whichever way it was written", () => {
    const inside: Formula = (u, v) => ball(-u, v);
    for (const formula of [ball, inside]) {
      const surface = surfaceOf(
        formula,
        [24, 12],
        [TAU, Math.PI],
        [true, false],
      );
      const geometry = parametricGeometry(surface);
      assert.ok(volumeOf(geometry) > 4);
      assert.ok(
        normalError(geometry, (point) => point.clone().normalize()) < 2,
      );
    }
    // An open one keeps the side it was written with.
    const up = surfaceOf((u, v) => [u, v, 0], [2, 2], [1, 1]);
    const down = surfaceOf((u, v) => [v, u, 0], [2, 2], [1, 1]);
    assert.equal(up.normals[2], 1);
    assert.equal(down.normals[2], -1);
  });

  it("says what cannot be drawn", () => {
    const problem = (
      formula: Formula,
      wrap: ParametricGrid["wrap"] = [false, false],
    ) => {
      const surface = parametricSurface(grid(formula, [4, 4], [1, 1]), {
        segments: [4, 4],
        wrap,
      });
      return "problem" in surface ? surface.problem : undefined;
    };
    assert.deepEqual(
      problem((u, v) => [u, v, 0], [true, false]),
      {
        kind: "seam",
        along: "u",
        index: 0,
        gap: 1,
      },
    );
    assert.deepEqual(
      problem((u, v) => [u, v * (1 + u), 0], [false, true]),
      {
        kind: "seam",
        along: "v",
        index: 0,
        gap: 1,
      },
    );
    assert.deepEqual(
      problem(() => [1, 2, 3]),
      { kind: "flat" },
    );
    assert.deepEqual(
      problem((u) => [u, u, u]),
      { kind: "flat" },
    );
  });
});

describe("a parametric block in a script", () => {
  it("draws its formula with the language's own expressions, u and v from 0 to 1", () => {
    build(block("point u * 2 v 0"), ([mesh]) => {
      const geometry = at([mesh], 0) as THREE.BufferGeometry;
      const box = boxOf(geometry);
      assert.deepEqual(box.min.toArray(), [0, 0, 0]);
      assert.deepEqual(box.max.toArray(), [2, 1, 0]);
      assert.equal(
        geometry.getAttribute("position").count,
        (DEFAULT_PARAMETRIC_SEGMENTS + 1) ** 2,
      );
      assert.ok(geometry.getAttribute("uv"));
      assert.ok(geometry.getAttribute("normal"));
    });
  });

  it("draws a closed ball and a closed ring, facing out", () => {
    for (const [lines, volume] of [
      [BALL, (4 / 3) * Math.PI],
      [RING, 2 * Math.PI ** 2 * 2 * 0.25],
    ] as [string[], number][])
      build(block(...lines, "segments 64 32"), ([mesh]) => {
        const geometry = at([mesh], 0) as THREE.BufferGeometry;
        assert.equal(openEdges(geometry), 0);
        const measured = volumeOf(geometry);
        assert.ok(measured > 0.98 * volume && measured < volume);
      });
  });

  it("reads its defines at every point, functions and vectors among them", () => {
    const script = `define scale 2\n${block(
      "segments 8 4",
      "define lift(t) {\n  t * t\n }",
      "define place (u * scale v lift(u))",
      "point place",
    )}`;
    build(script, ([mesh]) => {
      const box = boxOf(at([mesh], 0) as THREE.BufferGeometry);
      assert.deepEqual(box.max.toArray(), [2, 1, 1]);
    });
  });

  it("reads a define afresh at each point: none sees the point before's", () => {
    // `a` is the script's 0 plus 1 at every point, not one more a point.
    const script = `define a 0\n${block(
      "segments 2",
      "define a (a + 1)",
      "point u v a",
    )}\ncube {\n size a + 1\n}`;
    build(script, (meshes) => {
      const position = at(meshes, 0).getAttribute("position");
      assert.equal(position.count, 9);
      for (let i = 0; i < position.count; i++)
        assert.equal(position.getZ(i), 1, `point ${i}`);
      // And the script's own `a` is as it was, after the block.
      assert.deepEqual(boxOf(at(meshes, 1)).max.toArray(), [0.5, 0.5, 0.5]);
    });
  });

  it("closes a seam exactly, its defines read at both sides of it", () => {
    build(block(...RING, "segments 12 6"), (meshes) => {
      const geometry = at(meshes, 0);
      const position = geometry.getAttribute("position");
      const place = (i: number, j: number): number[] =>
        new THREE.Vector3().fromBufferAttribute(position, j * 13 + i).toArray();
      // sin(2π) is not 0: the ends are made the very numbers of the starts.
      for (let j = 0; j <= 6; j++)
        assert.deepEqual(place(12, j), place(0, j), `row ${j}`);
      for (let i = 0; i <= 12; i++)
        assert.deepEqual(place(i, 6), place(i, 0), `column ${i}`);
      assert.equal(openEdges(geometry), 0);
    });
  });

  it("takes segments, ranges either way round, and a shape's own options", () => {
    build(
      block(
        "position 0 10 0",
        "color 1 0 0",
        "range u 1 -1",
        "range v 0 3",
        "segments 5 2",
        "point u v 0",
      ),
      ([mesh]) => {
        const geometry = at([mesh], 0) as THREE.BufferGeometry;
        assert.equal(geometry.getAttribute("position").count, 6 * 3);
        const box = boxOf(geometry);
        assert.deepEqual(box.min.toArray(), [-1, 10, 0]);
        assert.deepEqual(box.max.toArray(), [1, 13, 0]);
        // u runs the other way: the other side faces front.
        assert.equal(geometry.getAttribute("normal").getZ(0), -1);
      },
    );
    const group = astToThreeJS(
      parseShapeScript(block("color 1 0 0", 'name "sheet"', "point u v 0")),
    );
    const mesh = group.getObjectByName("sheet") as THREE.Mesh;
    assert.deepEqual(
      (mesh.material as THREE.MeshStandardMaterial).color.toArray(),
      [1, 0, 0],
    );
    disposeObject3D(group);
  });

  it("keeps u and v its own: the script's are untouched outside the block", () => {
    const script = `define u 5\ndefine v 7\n${block("segments 2", "point u v 0")}\ncube {\n size u v 1\n}`;
    build(script, (meshes) => {
      assert.deepEqual(boxOf(at(meshes, 0)).max.toArray(), [1, 1, 0]);
      assert.deepEqual(boxOf(at(meshes, 1)).max.toArray(), [2.5, 3.5, 0.5]);
    });
    // Not a keyword: a script's own `parametric` keeps its meaning.
    build(`define parametric {\n cube\n}\nparametric {\n size 2\n}`, (meshes) =>
      assert.deepEqual(boxOf(at(meshes, 0)).max.toArray(), [1, 1, 1]),
    );
  });

  it("is a solid for a boolean under both engines, and for a print", async () => {
    await loadManifold();
    const cut = `difference {\n${block(...BALL, "segments 32 16")}\ncube {\n position 0 1 0\n size 3 2 3\n}\n}`;
    for (const csgEngine of ["three-bvh-csg", "manifold"] as CsgEngine[])
      build(
        cut,
        ([mesh], warnings) => {
          assert.deepEqual(warnings, []);
          const box = boxOf(at([mesh], 0) as THREE.BufferGeometry);
          assert.ok(Math.abs(box.max.y) < 1e-6 && box.min.y < -0.99);
        },
        { csgEngine },
      );
    const print = await shapeScriptToPrintableStl(block(...RING));
    assert.equal(print.report.bodies, 1);
    // An open surface is one once `solidify` gives it a wall.
    const sheet = await shapeScriptToPrintableStl(
      `solidify {\n thickness 0.1\n${block("point u v 0.2 * sin(u * 6)")}\n}`,
    );
    assert.equal(sheet.report.bodies, 1);
  });
});

describe("what a parametric refuses", () => {
  it("a point that is not three finite numbers, with where and what it was", () => {
    for (const [lines, why] of [
      [
        ["point u 1 / v 0"],
        /`parametric` \(line 1\) has a `point` \(line 2\) that is not three finite numbers at u = 0, v = 0: it is 0 Infinity 0 — a division by 0/,
      ],
      [
        ["segments 4", "point u sqrt(0.5 - v) 0"],
        /has a `point` \(line 3\) that is not three finite numbers at u = 0, v = 0.75: it is 0 NaN 0/,
      ],
      [["point (u v)"], /not three finite numbers at u = 0, v = 0: it is 0 0 /],
      [['point u v "a"'], /not three finite numbers .* it is 0 0 a/],
    ] as [string[], RegExp][])
      refused(block(...lines), why);
  });

  it("a point a geometry's 32-bit numbers cannot hold, before one is written", () => {
    const far = "10000000000000000000000000000000000000000";
    assert.equal(Math.fround(Number(far)), Infinity);
    for (const lines of [
      [`point u v ${far}`],
      [`point -${far} * (u + 1) v 0`],
      [`define far ${far}`, "point (u far v)"],
    ])
      refused(
        block("segments 2", ...lines),
        /`parametric` \(line 1\) has a `point` \(line \d\) too far away to draw at u = 0, v = 0: it is .*1e\+40.* — a coordinate of a surface is at most about 3\.4e38/,
      );
    // What they do hold is drawn, every number of it finite.
    build(block("segments 2", "point u * 3e38 v * 3e38 0"), (meshes) => {
      const { array } = at(meshes, 0).getAttribute("position");
      assert.ok([...array].every(Number.isFinite));
    });
  });

  it("numbers that are not a parametric's, each with the reason", () => {
    for (const [lines, why] of [
      [
        ["segments 0", "point u v 0"],
        /`parametric` \(line 1\) needs `segments` to be one whole number from 1 to 1024, or two \(along u and v\), not 0/,
      ],
      [["segments 8 2.5", "point u v 0"], /needs `segments` .* not 8 2.5/],
      [
        [`segments ${MAX_PARAMETRIC_SEGMENTS + 1} 2`, "point u v 0"],
        /needs `segments` .* not 1025 2/,
      ],
      [
        ["range u 2 2", "point u v 0"],
        /needs `range u` to be two different finite numbers, where u starts and where it ends, not 2 2/,
      ],
      [["range v 0 1 / 0", "point u v 0"], /needs `range v` .* not 0 Infinity/],
      [
        ["wrap v", "segments 8 2", "point u v 0"],
        /needs 3 or more `segments` along v to `wrap v`, not 2/,
      ],
      [
        ["wrap u", "point u v 0"],
        /`parametric` \(line 1\) cannot `wrap u`: its surface does not come back to where it started — at u = 1 it is 1 from where it is at u = 0 \(at v step 1\)\. Give `range u` one whole period/,
      ],
      [
        ["point u u u"],
        /draws no surface: its `point` \(line 2\) is at one place, or along one line/,
      ],
      [[], /`parametric` \(line 1\) needs a `point` line/],
      [
        ["define part {\n  cube\n }", "point u v 0"],
        /has a `define part` that is a shape/,
      ],
      // The options are read where the block is written: no `u` there.
      [["segments u", "point u v 0"], /Undefined variable: u/],
    ] as [string[], RegExp][])
      refused(block(...lines), why);
  });

  it("a line it cannot read, as a parse error at it", () => {
    for (const [lines, why] of [
      [["point"], /A `parametric`'s `point` needs the place of the surface/],
      [
        ["point u v"],
        /A `parametric`'s `point` needs the place of the surface/,
      ],
      [["point u v 0 1"], /Unexpected `1` after a statement/],
      [["point u v 0", "point v u 0"], /`parametric` takes one `point`/],
      [["range w 0 1"], /A `parametric`'s `range` names a parameter/],
      [["range u 0"], /A `parametric`'s `range` names a parameter/],
      [["range u 0 1", "range u 0 2"], /`parametric` takes one `range u`/],
      [["segments"], /A `parametric`'s `segments` needs the parts/],
      [["segments 4", "segments 5"], /`parametric` takes one `segments`/],
      [["wrap"], /A `parametric`'s `wrap` names the parameters/],
      [["wrap u", "wrap v"], /`parametric` takes one `wrap`/],
      [
        ["cube"],
        /Unexpected `cube` in a `parametric` — it takes `point x y z`/,
      ],
    ] as [string[], RegExp][])
      assert.throws(() => parseShapeScript(block(...lines)), why);
  });

  it("more than it has the budget for, before a point is asked for", () => {
    // A formula that fails wherever it is asked: a refusal by the count
    // shows that it never was.
    const never = "point u v 1 / 0";
    assert.ok(parametricSize([1024, 1024]).samples > MAX_PARAMETRIC_SAMPLES);
    const started = Date.now();
    refused(
      block("segments 1024", never),
      new RegExp(
        `^ShapeScriptLimitError: \`parametric\` \\(line 1\\) is more than is drawn: \`segments\` 1024 1024 are 1050625 points of its formula, and the most is ${MAX_PARAMETRIC_SAMPLES} — lower \`segments\``,
      ),
    );
    refused(
      block("segments 100", never),
      /^ShapeScriptLimitError: `parametric` \(line 1\) exceeds 10000 vertices: `segments` 100 100 take 10201, and 10000 are left — lower `segments`/,
      { maxVertices: 10_000 },
    );
    // What other shapes took is counted too.
    refused(
      `cube\n${block("segments 99", never)}`,
      /exceeds 10000 vertices: `segments` 99 99 take 10000, and 99\d\d are left/,
      { maxVertices: 10_000 },
    );
    assert.ok(Date.now() - started < 2000);
    // And the vertices it made are charged: nothing more fits beside it.
    refused(
      `${block("segments 99", "point u v 0")}\ncube`,
      /exceeds 10000 vertices/,
      {
        maxVertices: 10_000,
      },
    );
  });
});

describe("the samples of a parametric", () => {
  it("draws the seashell as one walled body, and follows its numbers", async () => {
    const sizeOf = (script: string): THREE.Vector3 =>
      build(script, (meshes, warnings) => {
        assert.deepEqual(warnings, []);
        assert.equal(meshes.length, 1);
        return boxOf(at(meshes, 0)).getSize(new THREE.Vector3());
      });
    const size = sizeOf(SHELL);
    assert.ok(size.x > 2 && size.y > 1.5 && size.z > 2);
    assert.match(SHELL, /define spire 1\.4 /);
    const taller = sizeOf(
      SHELL.replace("define spire 1.4", "define spire 2.8"),
    );
    assert.ok(taller.y > size.y + 1 && Math.abs(taller.x - size.x) < 1e-6);
    for (const edit of ["define ribs 0", "define turns 3", "define growth 2.2"])
      sizeOf(
        SHELL.replace(
          new RegExp(`${edit.split(" ", 2).join(" ")} [\\d.]+`),
          edit,
        ),
      );
    const print = await shapeScriptToPrintableStl(SHELL);
    assert.ok(print.report.bodies >= 1);
  });

  it("draws the tool definition's example", () => {
    const example = /\n {2}parametric \{\n[\s\S]*?\n {2}\}\n/.exec(
      TOOL_DEFINITION.parameters.properties.script.description,
    );
    assert.ok(example, "the definition has a parametric example");
    build(at([...example], 0), ([mesh]) =>
      assert.equal(openEdges(at([mesh], 0) as THREE.BufferGeometry), 0),
    );
  });
});
