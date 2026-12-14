// `displace h [scale s] [seed n]` in a `parametric`: the surface raised along
// its own normals by the seeded noise a `noise` line draws. The points on
// their own first; then the line in a script: the heights are the noise's,
// the normals the hills', the uv and the count the grid's, a ball stays
// closed, a `scatter` stands its copies on the hills, what is refused and
// why, and the landscape sample.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  displacedPoints,
  parametricSurface,
} from "../src/shapescript/parametric";
import { noiseValueAt } from "../src/shapescript/noise";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

/** A script's meshes, placed, and what the conversion said. */
function build<T>(
  script: string,
  read: (meshes: THREE.Mesh[], warnings: string[]) => T,
  options: ConversionOptions = {},
): T {
  const root = astToThreeJS(parseShapeScript(script), options);
  try {
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return read(meshes, sceneInfoOf(root).warnings);
  } finally {
    disposeObject3D(root);
  }
}

const refused = (script: string, why: RegExp, options?: ConversionOptions) =>
  assert.throws(() => build(script, () => undefined, options), why);

/** `parametric { <lines> }`, one statement a line. */
const block = (...lines: string[]) => `parametric {\n${lines.join("\n")}\n}`;

/** A square of side 4 facing up, 16 parts a side: a vertex every 0.25. */
const FIELD = ["range u 0 4", "range v 0 4", "segments 16", "point u 0 -v"];
const HILLS = "displace 1.5 scale 40 seed 7";
const BALL = [
  "range u 0 2 * pi",
  "range v 0 pi",
  "wrap u",
  "segments 24",
  "point sin(v) * cos(u) cos(v) -sin(v) * sin(u)",
];

const numbers = (mesh: THREE.Mesh, name: string): number[] => [
  ...mesh.geometry.getAttribute(name).array,
];
const vertex = (mesh: THREE.Mesh, name: string, i: number): THREE.Vector3 =>
  new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute(name), i);

/** A geometry's triangles, as three points each. */
function trianglesOf(mesh: THREE.Mesh): THREE.Triangle[] {
  const index = mesh.geometry.index as THREE.BufferAttribute;
  const triangles: THREE.Triangle[] = [];
  for (let t = 0; t < index.count; t += 3)
    triangles.push(
      new THREE.Triangle(
        vertex(mesh, "position", index.getX(t)),
        vertex(mesh, "position", index.getX(t + 1)),
        vertex(mesh, "position", index.getX(t + 2)),
      ),
    );
  return triangles;
}

/** Edges not shared by exactly two triangles running opposite ways, with
 *  vertices at one place counted as one: 0 for a closed surface. */
function openEdges(mesh: THREE.Mesh): number {
  const ids = new Map<string, number>();
  const idOf = (point: THREE.Vector3): number => {
    const key = point.toArray().join(",");
    const id = ids.get(key) ?? ids.size;
    ids.set(key, id);
    return id;
  };
  const edges = new Map<string, number>();
  for (const { a, b, c } of trianglesOf(mesh)) {
    const corners = [a, b, c].map(idOf);
    corners.forEach((from, i) => {
      const key = `${from}>${at(corners, (i + 1) % 3)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  }
  let open = 0;
  for (const [key, count] of edges) {
    const [from, to] = key.split(">");
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) open++;
  }
  return open;
}

describe("the points of a displaced surface", () => {
  // Four points of a square facing +y, and four facing -x.
  const flat = {
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]),
    normals: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  };

  it("moves each along its normal by the height times the noise there", () => {
    const noise = { scale: 3, seed: 5 };
    const points = displacedPoints(flat, { height: 2, ...noise });
    const heights = [0, 1, 2, 3].map((k) => at(points, k * 3 + 1));
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [1, 0, 1],
    ].forEach((point, k) => {
      const value = noiseValueAt(noise, point as [number, number, number]);
      assert.equal(at(heights, k), 2 * value);
      assert.deepEqual(
        [at(points, k * 3), at(points, k * 3 + 2)],
        [point[0], point[2]],
      );
    });
    assert.ok(new Set(heights).size > 1, "the heights differ");
    const sideways = displacedPoints(
      { ...flat, normals: flat.normals.map((_, i) => (i % 3 === 0 ? -1 : 0)) },
      { height: 2, ...noise },
    );
    assert.equal(at(sideways, 3), 1 - at(heights, 1));
    assert.equal(at(sideways, 4), 0);
  });

  it("is the same for the same seed, and other hills for another", () => {
    const of = (seed: number) => [
      ...displacedPoints(flat, { height: 1, scale: 3, seed }),
    ];
    assert.deepEqual(of(5), of(5));
    assert.notDeepEqual(of(5), of(6));
    // A negative height dents: the same noise, the other way.
    const dents = displacedPoints(flat, { height: -1, scale: 3, seed: 5 });
    assert.deepEqual(
      [...dents].map((each) => each + 0),
      [...of(5).map((each, i) => (i % 3 === 1 ? -each : each) + 0)],
    );
  });

  it("gives points a surface is made of, with the hills' own normals", () => {
    const grid = new Float64Array(9 * 3);
    for (let k = 0; k < 9; k++) grid.set([k % 3, 0, -Math.floor(k / 3)], k * 3);
    const options = { segments: [2, 2], wrap: [false, false] } as const;
    const level = parametricSurface(grid, options);
    assert.ok(!("problem" in level));
    const raised = parametricSurface(
      displacedPoints(level, { height: 3, scale: 20, seed: 1 }),
      options,
    );
    assert.ok(!("problem" in raised));
    assert.deepEqual(raised.uvs, level.uvs);
    assert.deepEqual(raised.indices, level.indices);
    assert.notDeepEqual(raised.normals, level.normals);
  });
});

describe("displace in a script", () => {
  it("raises a field by the noise of its scale and seed, 0 to the height", () => {
    build(block(...FIELD, HILLS), ([mesh]) => {
      assert.ok(mesh);
      const count = mesh.geometry.getAttribute("position").count;
      assert.equal(count, 17 * 17);
      for (let k = 0; k < count; k++) {
        const [i, j] = [k % 17, Math.floor(k / 17)];
        const { x, y, z }: THREE.Vector3 = vertex(mesh, "position", k);
        assert.deepEqual([x, z], [i / 4, -j / 4 + 0]);
        const value = noiseValueAt({ scale: 40, seed: 7 }, [x, 0, z]);
        assert.ok(Math.abs(y - 1.5 * value) < 1e-6, `height at ${i} ${j}`);
        assert.ok(y >= 0 && y <= 1.5);
      }
      const heights = numbers(mesh, "position").filter((_, i) => i % 3 === 1);
      assert.ok(Math.max(...heights) - Math.min(...heights) > 0.3);
    });
  });

  it("keeps the grid's vertices, triangles and uv, and reads the options in either order", () => {
    // Its numbers are read where the block is written, as `segments` is.
    const read = (...lines: string[]) =>
      build(`define h 3\n${block(...FIELD, ...lines)}`, ([mesh]) => {
        assert.ok(mesh);
        return {
          position: numbers(mesh, "position"),
          uv: numbers(mesh, "uv"),
          index: [...(mesh.geometry.index as THREE.BufferAttribute).array],
        };
      });
    const level = read();
    const hills = read(HILLS);
    assert.deepEqual(hills.uv, level.uv);
    assert.deepEqual(hills.index, level.index);
    assert.notDeepEqual(hills.position, level.position);
    assert.deepEqual(read("displace 1.5 seed 7 scale 40"), hills);
    assert.deepEqual(read("displace h / 2 scale 4 * 10 seed 7"), hills);
    // Without them: a `noise` line's scale 1 and seed 0. And no height at
    // all is the surface as it was.
    assert.deepEqual(read("displace 1.5"), read("displace 1.5 scale 1 seed 0"));
    assert.notDeepEqual(read("displace 1.5"), hills);
    assert.deepEqual(read("displace 0 scale 40 seed 7"), level);
  });

  it("gives the hills their own normals: units, square to the faces round them", () => {
    build(block(...FIELD, HILLS), ([mesh]) => {
      assert.ok(mesh);
      const index = mesh.geometry.index as THREE.BufferAttribute;
      const faces = trianglesOf(mesh);
      let [worst, tilted] = [0, 0];
      faces.forEach((face, t) => {
        const facing = face.getNormal(new THREE.Vector3());
        assert.ok(facing.y > 0, "a face looks up");
        for (let corner = 0; corner < 3; corner++) {
          const normal = vertex(mesh, "normal", index.getX(t * 3 + corner));
          assert.ok(Math.abs(normal.length() - 1) < 1e-5);
          worst = Math.max(worst, normal.angleTo(facing));
          if (normal.y < 0.999) tilted++;
        }
      });
      assert.ok(THREE.MathUtils.radToDeg(worst) < 25, `${worst} rad`);
      assert.ok(tilted > faces.length, "the normals are not the field's");
    });
  });

  it("gives a part of a grid the hills of the whole", () => {
    const rows = (...lines: string[]) =>
      build(block(...lines, HILLS, "point u 0 -v"), ([mesh]) => {
        assert.ok(mesh);
        return numbers(mesh, "position");
      });
    const whole = rows("range u 0 4", "range v 0 4", "segments 16");
    const part = rows("range u 0 4", "range v 1 3", "segments 16 8");
    assert.deepEqual(part, whole.slice(4 * 17 * 3, 13 * 17 * 3));
  });

  it("raises a ball outwards and leaves it closed, whichever way it was written", () => {
    const inwards = BALL.map((line) => line.replace("-sin(v)", "sin(v)"));
    for (const lines of [BALL, inwards])
      build(block(...lines, "displace 0.3 scale 6 seed 2"), ([mesh]) => {
        assert.ok(mesh);
        assert.equal(openEdges(mesh), 0);
        const count = mesh.geometry.getAttribute("position").count;
        const radii: number[] = [];
        for (let k = 0; k < count; k++) {
          const point = vertex(mesh, "position", k);
          radii.push(point.length());
          assert.ok(vertex(mesh, "normal", k).dot(point) > 0, "faces out");
        }
        assert.ok(Math.min(...radii) >= 1 - 1e-6);
        assert.ok(Math.max(...radii) <= 1.3 + 1e-6);
        assert.ok(Math.max(...radii) - Math.min(...radii) > 0.05);
      });
  });

  it("is somewhere for a scatter to stand its copies, upright on the slope", () => {
    const script = `define land {
    ${block(...FIELD, "displace 1.5 scale 30 seed 3")}
}
land
scatter {
    count 60
    seed 2
    align
    surface {
        land
    }
    cone { size 0.1 }
}`;
    build(script, ([land, ...copies]) => {
      assert.ok(land);
      assert.equal(copies.length, 60);
      const faces = trianglesOf(land);
      for (const copy of copies) {
        const place = new THREE.Vector3().setFromMatrixPosition(
          copy.matrixWorld,
        );
        const face = faces.find(
          (each) =>
            each
              .closestPointToPoint(place, new THREE.Vector3())
              .distanceTo(place) < 1e-5,
        );
        assert.ok(face, `a copy at ${place.toArray().join(" ")} is on a hill`);
        const up = new THREE.Vector3()
          .setFromMatrixColumn(copy.matrixWorld, 1)
          .normalize();
        assert.ok(up.dot(face.getNormal(new THREE.Vector3())) > 0.9);
        assert.ok(up.y < 1, "and not on the level field");
      }
      const heights = copies.map((copy) => at(copy.matrixWorld.elements, 13));
      assert.ok(Math.max(...heights) - Math.min(...heights) > 0.2);
    });
  });

  it("has a seed of its own: the script's rnd is where it was", () => {
    const next = (...lines: string[]) =>
      build(
        `seed 4\n${block(...FIELD, ...lines)}\ncube { position rnd 0 0 }`,
        ([, cube]) => at(at([cube], 0)?.matrixWorld.elements ?? [], 12),
      );
    assert.equal(next("displace 1 seed 9"), next());
  });

  it("is not a reserved word", () => {
    build("define displace 0.5\ncube { size displace }", ([cube]) => {
      assert.ok(cube);
      const box = new THREE.Box3().setFromObject(cube);
      assert.deepEqual(
        box.getSize(new THREE.Vector3()).toArray(),
        [0.5, 0.5, 0.5],
      );
    });
  });
});

describe("what a displace refuses", () => {
  it("numbers that are not its own, each with the reason", () => {
    const far = "10000000000000000000000000000000000000000";
    for (const [line, why] of [
      [
        "displace 1 / 0",
        /`parametric` \(line 1\) needs `displace` to be a finite number, how far its surface is raised where the noise is highest, not Infinity/,
      ],
      [
        "displace 1 scale 0",
        /`parametric` \(line 1\) needs its `displace` to have a `scale` greater than 0 \(1 makes hills about 0\.1 wide\), not 0/,
      ],
      ["displace 1 scale -2", /a `scale` greater than 0 .* not -2/],
      [
        "displace 1 seed 1 / 0",
        /`parametric` \(line 1\) needs a finite number for its `displace`'s `seed`/,
      ],
      [
        `displace ${far}`,
        /`parametric` \(line 1\) has a `displace` of 1e\+40 that takes its surface too far away to draw — a coordinate of a surface is at most about 3\.4e38/,
      ],
    ] as [string, RegExp][])
      refused(block(...FIELD, line), why);
  });

  it("a line it cannot read, as a parse error at it", () => {
    for (const [lines, why] of [
      [
        ["displace"],
        /A `parametric`'s `displace` needs how far its surface is raised by a noise — `displace 1\.5 scale 40 seed 7`/,
      ],
      [["displace 1", "displace 2"], /`parametric` takes one `displace`/],
      [
        ["displace 1 scale 2 scale 3"],
        /`parametric` takes one `scale` for its `displace`/,
      ],
      [
        ["displace 1 seed 2 seed 3"],
        /`parametric` takes one `seed` for its `displace`/,
      ],
      [["displace 1 2"], /./],
    ] as [string[], RegExp][])
      assert.throws(() => parseShapeScript(block(...FIELD, ...lines)), why);
  });

  it("more than a parametric has the budget for, before a point is asked for", () => {
    const never = "point u v 1 / 0";
    refused(
      block("segments 1024", "displace 1", never),
      /^ShapeScriptLimitError: `parametric` \(line 1\) is more than is drawn/,
    );
    refused(
      block("segments 100", "displace 1", never),
      /^ShapeScriptLimitError: `parametric` \(line 1\) exceeds 10000 vertices/,
      { maxVertices: 10_000 },
    );
    // The most it takes is drawn.
    build(
      block("segments 499", "displace 0.2 scale 2 seed 1", "point u 0 -v"),
      ([mesh]) =>
        assert.equal(mesh?.geometry.getAttribute("position").count, 250_000),
    );
  });
});

describe("the samples of a terrain", () => {
  const LAKE = (
    samples.find((sample) => sample.name === "Terrain")?.args as {
      script: string;
    }
  ).script;

  /** The land's points, and where every copy of each scattered shape is. */
  const read = (script: string) =>
    build(script, (meshes, warnings) => {
      assert.deepEqual(warnings, []);
      const [land] = meshes;
      assert.ok(land);
      const copies = new Map<THREE.BufferGeometry, THREE.Vector3[]>();
      for (const mesh of meshes) {
        const places = copies.get(mesh.geometry) ?? [];
        places.push(
          new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld),
        );
        copies.set(mesh.geometry, places);
      }
      return {
        meshes: meshes.length,
        land: numbers(land, "position"),
        copies: [...copies.values()],
        matrices: meshes.flatMap((mesh) => mesh.matrixWorld.elements),
      };
    });

  it("draws the lake's hills and trees the same every time, the trees out of the water", () => {
    const lake = read(LAKE);
    // The land, the water, 420 pines of four parts, 60 maples of two, 90 rocks.
    assert.equal(lake.meshes, 2 + 420 * 4 + 60 * 2 + 90);
    assert.deepEqual(
      lake.copies.map((places) => places.length).sort((a, b) => a - b),
      [1, 1, 60, 60, 90, 420, 420, 420, 420],
    );
    for (const places of lake.copies)
      if (places.length === 420 || places.length === 60)
        for (const place of places)
          assert.ok(place.y > 0, `a tree stands in the water at ${place.y}`);
    const heights = lake.land.filter((_, i) => i % 3 === 1);
    assert.ok(Math.min(...heights) < -0.3, "the lake has a floor");
    assert.ok(Math.max(...heights) > 3, "and a ridge behind it");
    const again = read(LAKE);
    assert.deepEqual(again.land, lake.land);
    assert.deepEqual(again.matrices, lake.matrices);
  });

  it("follows its numbers", () => {
    const lake = read(LAKE);
    assert.match(LAKE, /define landSeed 3 /);
    const other = read(LAKE.replace("define landSeed 3", "define landSeed 4"));
    assert.equal(other.land.length, lake.land.length);
    assert.notDeepEqual(other.land, lake.land);
    assert.equal(other.meshes, lake.meshes);
    const fewer = read(LAKE.replace("define pines 420", "define pines 40"));
    assert.equal(fewer.meshes, lake.meshes - 380 * 4);
    assert.deepEqual(fewer.land, lake.land);
    read(LAKE.replace("define hills 2.2", "define hills 0.5"));
  });

  it("draws the tool definition's example", () => {
    const examples = [
      ...TOOL_DEFINITION.parameters.properties.script.description.matchAll(
        /\n {2}parametric \{\n[\s\S]*?\n {2}\}\n/g,
      ),
    ].map(([example]) => example);
    const example = examples.find((each) => each.includes("displace"));
    assert.ok(example, "the definition has a displace example");
    build(example, ([mesh]) => {
      assert.ok(mesh);
      const box = new THREE.Box3().setFromObject(mesh);
      assert.ok(box.max.y - box.min.y > 0.3 && box.min.y >= 0);
    });
  });
});
