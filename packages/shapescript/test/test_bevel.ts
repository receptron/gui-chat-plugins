// `bevel { radius r; segments n; cube { … } }`: a box with rounded edges and
// corners. The geometry on its own first (closed, inside the box, on the
// rounded surface), then the block in a script: what it takes, what it
// refuses and why, and that a boolean and every export read it as a solid.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  MAX_BEVEL_SEGMENTS,
  boxPlacement,
  maxBevelRadius,
  roundedBoxGeometry,
} from "../src/shapescript/bevel";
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
import { executePresentShapeScript } from "../src/core/index";
import { at } from "../src/shapescript/at";

type Triple = [number, number, number];

/** A geometry's triangles as index triples, and its corners as points. */
function trianglesOf(geometry: THREE.BufferGeometry): {
  triangles: Triple[];
  points: THREE.Vector3[];
} {
  const position = geometry.getAttribute("position");
  const points = Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i),
  );
  const index = geometry.index;
  const corners = index?.count ?? position.count;
  const triangles: Triple[] = [];
  for (let i = 0; i < corners; i += 3)
    triangles.push(
      [0, 1, 2].map((j) => (index ? index.getX(i + j) : i + j)) as Triple,
    );
  return { triangles, points };
}

/** Edges that are not shared by exactly two triangles running opposite
 *  ways: 0 for a closed, consistently wound surface. Vertices are told apart
 *  by index, so a mesh that is only closed by coincident vertices fails. */
function openEdges(geometry: THREE.BufferGeometry): number {
  const edges = new Map<string, number>();
  for (const triangle of trianglesOf(geometry).triangles)
    triangle.forEach((from, i) => {
      const key = `${from}>${at(triangle, (i + 1) % 3)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  let open = 0;
  for (const [key, count] of edges) {
    const [from, to] = key.split(">");
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) open++;
  }
  return open;
}

/** The volume a surface encloses; positive when its triangles face out. */
function volumeOf(geometry: THREE.BufferGeometry): number {
  const { triangles, points } = trianglesOf(geometry);
  let volume = 0;
  for (const [a, b, c] of triangles)
    volume += at(points, a).dot(at(points, b).clone().cross(at(points, c))) / 6;
  return volume;
}

/** The exact volume of a box of `size` rounded to `radius`: the inner box,
 *  a slab on each face, a quarter cylinder on each edge and an eighth of a
 *  ball on each corner. */
function roundedVolume(size: Triple, radius: number): number {
  const [a, b, c] = size.map((side) => side / 2 - radius) as Triple;
  return (
    8 * a * b * c +
    8 * radius * (a * b + b * c + c * a) +
    2 * Math.PI * radius ** 2 * (a + b + c) +
    (4 / 3) * Math.PI * radius ** 3
  );
}

function sizeOf(geometry: THREE.BufferGeometry): number[] {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  return box.getSize(new THREE.Vector3()).toArray();
}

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

describe("roundedBoxGeometry", () => {
  const SIZE: Triple = [2, 1, 0.6];

  for (const segments of [1, 2, 3, 4, 7, 16]) {
    it(`is closed and as large as the box at ${segments} segments`, () => {
      const geometry = roundedBoxGeometry(SIZE, 0.1, segments);
      assert.equal(openEdges(geometry), 0);
      near(sizeOf(geometry), SIZE);
      // 8 corner patches of (n + 1)(n + 2) / 2 vertices, and nothing else.
      assert.equal(
        geometry.getAttribute("position").count,
        4 * (segments + 1) * (segments + 2),
      );
      // n² triangles a corner, 2n an edge, 2 a face.
      assert.equal(
        trianglesOf(geometry).triangles.length,
        8 * segments ** 2 + 24 * segments + 12,
      );
      geometry.dispose();
    });
  }

  it("puts every vertex a radius from the inner box, its normal pointing out", () => {
    const radius = 0.2;
    const geometry = roundedBoxGeometry(SIZE, radius, 6);
    const normal = geometry.getAttribute("normal");
    trianglesOf(geometry).points.forEach((point, i) => {
      const inner = point
        .clone()
        .clamp(
          new THREE.Vector3(...SIZE).multiplyScalar(-0.5).addScalar(radius),
          new THREE.Vector3(...SIZE).multiplyScalar(0.5).subScalar(radius),
        );
      const out = point.clone().sub(inner);
      assert.ok(Math.abs(out.length() - radius) < 1e-6, "on the surface");
      const stored = new THREE.Vector3().fromBufferAttribute(normal, i);
      assert.ok(stored.distanceTo(out.normalize()) < 1e-5, "normal faces out");
    });
    geometry.dispose();
  });

  it("faces outwards and encloses the rounded box's volume", () => {
    // A chamfer cuts the corners straight, so it holds less; more segments
    // come up to the exact volume from below.
    const exact = roundedVolume(SIZE, 0.25);
    const volumes = [1, 4, 32].map((segments) => {
      const geometry = roundedBoxGeometry(SIZE, 0.25, segments);
      const volume = volumeOf(geometry);
      geometry.dispose();
      return volume;
    });
    const [chamfer = 0, coarse = 0, fine = 0] = volumes;
    assert.ok(chamfer > 0 && chamfer < coarse && coarse < fine && fine < exact);
    assert.ok(exact - fine < exact * 1e-3, `${fine} is not ${exact}`);
    assert.ok(exact < SIZE[0] * SIZE[1] * SIZE[2]);
  });

  it("stays closed when the radius is half a side, where a face has no width", () => {
    // Half the shortest side: no flat face across it. Half of every side of
    // a cube: a ball. Counted by index, so the halves really are joined.
    for (const [size, radius] of [
      [SIZE, 0.3],
      [[1, 1, 3], 0.5],
      [[1, 1, 1], 0.5],
    ] as [Triple, number][]) {
      for (const segments of [1, 2, 5]) {
        const geometry = roundedBoxGeometry(size, radius, segments);
        assert.equal(openEdges(geometry), 0, `${size.join(" ")} ${segments}`);
        near(sizeOf(geometry), size);
        assert.ok(volumeOf(geometry) > 0);
        geometry.dispose();
      }
    }
    const ball = roundedBoxGeometry([1, 1, 1], 0.5, 16);
    for (const point of trianglesOf(ball).points)
      assert.ok(Math.abs(point.length() - 0.5) < 1e-6);
    ball.dispose();
  });

  it("names the largest radius a box takes", () => {
    assert.equal(maxBevelRadius([2, 1, 0.6]), 0.3);
    assert.equal(maxBevelRadius([-2, 1, 4]), 0.5);
  });
});

describe("boxPlacement", () => {
  it("separates a box's scale from where it lies", () => {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(1, 2, 3),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.4, 0.5)),
      new THREE.Vector3(2, 3, 4),
    );
    const placement = boxPlacement(matrix);
    assert.ok(placement);
    near(placement.scale, [2, 3, 4]);
    const rebuilt = placement.rigid
      .clone()
      .multiply(new THREE.Matrix4().makeScale(2, 3, 4));
    near(rebuilt.elements, matrix.elements);
  });

  it("keeps a mirrored box the right way out", () => {
    const placement = boxPlacement(new THREE.Matrix4().makeScale(-2, 1, 1));
    assert.ok(placement);
    near(placement.scale, [2, 1, 1]);
    assert.ok(placement.rigid.determinant() > 0);
  });

  it("has nothing for a skewed or a flattened box", () => {
    const skewed = new THREE.Matrix4()
      .makeScale(2, 1, 1)
      .multiply(new THREE.Matrix4().makeRotationZ(0.5));
    assert.equal(boxPlacement(skewed), undefined);
    assert.equal(
      boxPlacement(new THREE.Matrix4().makeScale(1, 0, 1)),
      undefined,
    );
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

const boxOf = (geometry: THREE.BufferGeometry): THREE.Box3 => {
  geometry.computeBoundingBox();
  return geometry.boundingBox ?? new THREE.Box3();
};

const refused = (script: string, why: RegExp) =>
  assert.throws(() => build(script, () => undefined), why);

describe("bevel in a script", () => {
  it("rounds a cube, one statement a line, inside the cube's own size", () => {
    solid(
      "bevel {\n radius 0.1\n segments 4\n cube {\n  size 2 1 0.6\n }\n}",
      (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [2, 1, 0.6]);
        assert.equal(trianglesOf(world).triangles.length, 8 * 16 + 24 * 4 + 12);
        // Less than the box by what was taken off the edges and corners.
        const volume = volumeOf(world);
        assert.ok(volume < 2 * 1 * 0.6);
        assert.ok(volume > roundedVolume([2, 1, 0.6], 0.1) * 0.995);
      },
    );
  });

  it("is refused on one line, as every block's statements are", () => {
    assert.throws(
      () => parseShapeScript("bevel { radius 0.1 segments 4 cube }"),
      /one statement per line/,
    );
  });

  it("keeps the cube's position and orientation", () => {
    solid(
      "bevel {\n radius 0.1\n cube {\n  size 2 1 1\n  position 3 4 5\n  orientation 0.5\n }\n}",
      (world) => {
        // A quarter roll: the long side stands up.
        near(sizeOf(world), [1, 2, 1]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [3, 4, 5]);
        assert.equal(openEdges(world), 0);
        assert.ok(volumeOf(world) > 0);
      },
    );
  });

  it("keeps the cube's material and name", () => {
    build(
      'bevel {\n radius 0.1\n cube {\n  color 1 0 0\n  opacity 0.5\n  metallicity 0.75\n  roughness 0.25\n  name "lid"\n }\n}',
      (meshes) => {
        const mesh = at(meshes, 0);
        const material = mesh.material as THREE.MeshStandardMaterial;
        near(material.color.toArray(), [1, 0, 0]);
        assert.equal(material.opacity, 0.5);
        assert.equal(material.metalness, 0.75);
        assert.equal(material.roughness, 0.25);
        assert.equal(mesh.name, "lid");
      },
    );
    // A colour in force where the bevel is written reaches the cube in it.
    build("color 0 1 0\nbevel {\n radius 0.1\n cube\n}", (meshes) =>
      near(
        (at(meshes, 0).material as THREE.MeshStandardMaterial).color.toArray(),
        [0, 1, 0],
      ),
    );
    // …and one set inside the block.
    build("bevel {\n radius 0.1\n color 0 0 1\n cube\n}", (meshes) =>
      near(
        (at(meshes, 0).material as THREE.MeshStandardMaterial).color.toArray(),
        [0, 0, 1],
      ),
    );
  });

  it("takes transforms inside the block: they place and size the box, not the rounding", () => {
    solid(
      "bevel {\n radius 0.1\n segments 8\n translate 1 0 0\n rotate 0.5\n scale 3 1 1\n cube\n}",
      (world) => {
        near(sizeOf(world), [1, 3, 1]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [1, 0, 0]);
        assert.equal(openEdges(world), 0);
        // The volume of a 3 x 1 x 1 box rounded by 0.1 all round, which a
        // rounded unit cube stretched to three times its length is not.
        const exact = roundedVolume([3, 1, 1], 0.1);
        const volume = volumeOf(world);
        assert.ok(Math.abs(volume - exact) < exact * 2e-3, `${volume}`);
      },
    );
    // `size` and `position` lines in the block are that scale and move.
    solid(
      "bevel {\n radius 0.1\n position 0 2 0\n size 1 1 4\n cube\n}",
      (world) => {
        near(sizeOf(world), [1, 1, 4]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [0, 2, 0]);
      },
    );
  });

  it("is moved, turned and scaled from outside like any shape", () => {
    solid(
      "translate 0 5 0\nscale 2\nbevel {\n radius 0.1\n cube {\n  size 2 1 1\n }\n}",
      (world) => {
        near(sizeOf(world), [4, 2, 2]);
        near(boxOf(world).getCenter(new THREE.Vector3()).toArray(), [0, 5, 0]);
        // Scaled with the box: the rounding is 0.2 here.
        const exact = roundedVolume([4, 2, 2], 0.2);
        assert.ok(Math.abs(volumeOf(world) - exact) < exact * 5e-3);
      },
    );
    // A mirror leaves it a solid facing outwards.
    solid("scale -1 1 1\nbevel {\n radius 0.1\n cube\n}", (world) =>
      assert.equal(openEdges(world), 0),
    );
  });

  it("rounds a box that is mirrored or has a negative size inside the block", () => {
    for (const script of [
      "bevel {\n radius 0.1\n scale -2 1 1\n cube\n}",
      "bevel {\n radius 0.1\n cube {\n  size -2 1 1\n }\n}",
    ])
      solid(script, (world) => {
        near(sizeOf(world), [2, 1, 1]);
        assert.equal(openEdges(world), 0);
        assert.ok(volumeOf(world) > 0, "faces outwards");
      });
  });

  it("draws a quarter of `detail` segments when it names none", () => {
    const triangles = (script: string) =>
      solid(script, (world) => trianglesOf(world).triangles.length);
    const count = (n: number) => 8 * n ** 2 + 24 * n + 12;
    assert.equal(triangles("bevel {\n radius 0.1\n cube\n}"), count(8));
    assert.equal(
      triangles("detail 16\nbevel {\n radius 0.1\n cube\n}"),
      count(4),
    );
    assert.equal(
      triangles("detail 3\nbevel {\n radius 0.1\n cube\n}"),
      count(1),
    );
    // One segment is a chamfer: a triangle a corner, a quad an edge.
    assert.equal(
      triangles("bevel {\n radius 0.1\n segments 1\n cube\n}"),
      8 + 24 + 12,
    );
  });

  it("reads `radius` and `segments` as expressions, wherever they are in the block", () => {
    solid(
      "define radius 0.2\ndefine n 2\nbevel {\n cube\n segments n + 1\n radius radius / 2\n}",
      (world) => {
        assert.equal(trianglesOf(world).triangles.length, 8 * 9 + 24 * 3 + 12);
        const exact = roundedVolume([1, 1, 1], 0.1);
        assert.ok(Math.abs(volumeOf(world) - exact) < exact * 0.01);
      },
    );
  });

  it("takes a radius of exactly half the shortest side", () => {
    solid(
      "bevel {\n radius 0.5\n segments 6\n cube {\n  size 3 1 1\n }\n}",
      (world) => {
        assert.equal(openEdges(world), 0);
        near(sizeOf(world), [3, 1, 1]);
      },
    );
    // …also when that size came through a transform and is not exact.
    solid(
      "bevel {\n radius 0.15\n rotate 0.1 0.2 0.3\n scale 0.3\n cube\n}",
      (world) => assert.equal(openEdges(world), 0),
    );
  });

  it("rounds the cube a custom block or a loop builds", () => {
    solid(
      "define plank {\n cube {\n  size 4 0.2 1\n }\n}\nbevel {\n radius 0.05\n plank\n}",
      (world) => near(sizeOf(world), [4, 0.2, 1]),
    );
    solid("bevel {\n radius 0.1\n for i in 1 to 1 {\n  cube\n }\n}", (world) =>
      assert.equal(openEdges(world), 0),
    );
  });

  it("is a value like any shape, to place again and again", () => {
    build(
      "define tile bevel {\n radius 0.1\n cube {\n  size 1 0.2 1\n }\n}\nfor i in 0 to 2 {\n tile\n translate 1.5 0 0\n}\nassert abs(tile.bounds.size.x - 1) < 0.0001\nassert abs(tile.bounds.size.y - 0.2) < 0.0001\nassert tile.volume > 0.17 and tile.volume < 0.19",
      (meshes) => {
        assert.equal(meshes.length, 3);
        near(
          meshes.map((mesh) => mesh.getWorldPosition(new THREE.Vector3()).x),
          [0, 1.5, 3],
        );
      },
    );
  });
});

describe("what bevel refuses", () => {
  it("a radius that is missing, zero, negative or not a number", () => {
    refused("bevel {\n cube\n}", /`bevel` \(line 1\) needs a `radius`/);
    refused("bevel {\n radius 0\n cube\n}", /radius` above 0, not 0/);
    refused("\n\nbevel {\n radius -0.1\n cube\n}", /\(line 3\).*not -0\.1/);
    refused("bevel {\n radius 1 / 0\n cube\n}", /`bevel` \(line 1\)/);
  });

  it("a radius the cube is too small for, naming the most it takes", () => {
    refused(
      "cube\nbevel {\n radius 0.4\n cube {\n  size 2 1 0.6\n }\n}",
      /`bevel` \(line 2\) has a `radius` of 0\.4, more than half the cube's shortest side — the most a cube of 2 x 1 x 0\.6 takes is 0\.3/,
    );
    // The size after the block's own transforms is the one that counts.
    refused(
      "bevel {\n radius 0.3\n scale 0.5\n cube\n}",
      /cube of 0\.5 x 0\.5 x 0\.5 takes is 0\.25/,
    );
  });

  it("anything but one cube (or one extrude: test_bevel_extrude.ts)", () => {
    for (const other of [
      "sphere",
      "cylinder",
      "difference {\n  cube\n  sphere\n }",
      "hull {\n  cube\n }",
      "square",
    ])
      refused(
        `bevel {\n radius 0.1\n ${other}\n}`,
        /`bevel` \(line 1\) rounds a `cube` or a straight `extrude` only, for now/,
      );
    refused(
      "bevel {\n radius 0.1\n path {\n  point 0 0\n  point 1 0\n }\n}",
      /rounds a `cube` or a straight `extrude` only/,
    );
    refused(
      "bevel {\n radius 0.1\n cube\n cube {\n  position 2 0 0\n }\n}",
      /rounds one `cube` or `extrude`, and its block built 2 shapes/,
    );
    refused(
      "bevel {\n radius 0.1\n}",
      /rounds one `cube` or `extrude`, and its block built nothing/,
    );
    // A cube that became a value is a mesh like any other by then.
    refused(
      "define box cube\nbevel {\n radius 0.1\n box\n}",
      /`bevel` \(line 2\) rounds a `cube` or a straight `extrude` only/,
    );
  });

  it("a cube skewed by an uneven scale before a rotation, or flattened", () => {
    // The mesh of such a cube is some other box (a mesh cannot hold a skew),
    // which would otherwise be rounded as if it were the one meant.
    for (const body of [
      "scale 2 1 1\n rotate 0.125\n cube",
      "scale 2 1 1\n cube {\n  orientation 0.125\n }",
      "scale 2 1 1\n group {\n  rotate 0.125\n  cube\n }",
      "scale 1 0 1\n cube",
    ])
      refused(
        `bevel {\n radius 0.1\n ${body}\n}`,
        /`bevel` \(line 1\) cannot round a cube that is skewed or flattened/,
      );
    // The other order, and a quarter turn under any scale, leave it a box.
    solid(
      "bevel {\n radius 0.1\n rotate 0.125\n scale 2 1 1\n cube\n}",
      (world) => assert.equal(openEdges(world), 0),
    );
    solid(
      "bevel {\n radius 0.1\n scale 2 1 1\n rotate 0.5\n cube\n}",
      (world) => near(sizeOf(world), [2, 1, 1]),
    );
  });

  it("segments that are not a whole number of at least 1", () => {
    for (const segments of ["0", "-2", "2.5", "1 / 0"])
      refused(
        `bevel {\n radius 0.1\n segments ${segments}\n cube\n}`,
        /`bevel` \(line 1\) needs `segments` to be a whole number from 1 to 64/,
      );
  });

  it("an option given twice", () => {
    assert.throws(
      () => parseShapeScript("bevel {\n radius 0.1\n radius 0.2\n cube\n}"),
      /line 3.*`bevel` takes one `radius`/,
    );
    assert.throws(
      () =>
        parseShapeScript(
          "bevel {\n radius 0.1\n segments 2\n segments 3\n cube\n}",
        ),
      /line 4.*`bevel` takes one `segments`/,
    );
  });
});

describe("what bevel leaves alone", () => {
  it("the frame, the colour and the names around it", () => {
    // A move, a colour and a name set in the block end with the block.
    build(
      "bevel {\n radius 0.1\n translate 5 0 0\n color 1 0 0\n define inner 3\n cube\n}\ncube",
      (meshes) => {
        assert.equal(meshes.length, 2);
        const after = at(meshes, 1);
        near(after.getWorldPosition(new THREE.Vector3()).toArray(), [0, 0, 0]);
        near(
          (after.material as THREE.MeshStandardMaterial).color.toArray(),
          [0.8, 0.8, 0.8],
        );
      },
    );
    refused(
      "bevel {\n radius 0.1\n define inner 3\n cube\n}\ncube {\n size inner\n}",
      /inner/,
    );
  });

  it("a plain cube, which is the box it always was", () => {
    solid("cube {\n size 2 1 1\n}", (world) => {
      assert.equal(trianglesOf(world).triangles.length, 12);
      near(sizeOf(world), [2, 1, 1]);
    });
  });

  it("the script's random sequence", () => {
    // The cube's own values are read once: the `rnd` after the bevel is the
    // one after a plain cube's.
    const after = (first: string) =>
      build(
        `${first}\ncube {\n position rnd 0 0\n}`,
        (meshes) => at(meshes, 1).getWorldPosition(new THREE.Vector3()).x,
      );
    assert.equal(
      after("bevel {\n radius 0.1\n cube {\n  size 1 + rnd\n }\n}"),
      after("cube {\n size 1 + rnd\n}"),
    );
  });
});

describe("bevel's resolution", () => {
  it(`is capped at ${MAX_BEVEL_SEGMENTS} segments, and says so`, () => {
    build(
      "cube\nbevel {\n radius 0.1\n segments 1000\n cube\n}",
      (meshes, warnings) => {
        const n = MAX_BEVEL_SEGMENTS;
        assert.equal(
          trianglesOf(at(meshes, 1).geometry).triangles.length,
          8 * n ** 2 + 24 * n + 12,
        );
        assert.deepEqual(warnings, [
          "`bevel` (line 2) was drawn with 64 segments, the most a quarter turn is drawn in, not the 1000 it asked for",
        ]);
      },
    );
    // At the cap itself there is nothing to say.
    build(
      `bevel {\n radius 0.1\n segments ${MAX_BEVEL_SEGMENTS}\n cube\n}`,
      (_meshes, warnings) => assert.deepEqual(warnings, []),
    );
  });

  it("counts against the vertex budget", () => {
    const script = "bevel {\n radius 0.1\n segments 64\n cube\n}";
    assert.throws(
      () =>
        disposeObject3D(
          astToThreeJS(parseShapeScript(script), { maxVertices: 1000 }),
        ),
      /vertices/,
    );
  });
});

describe("the name `bevel` stays the script's to use", () => {
  it("as a value, a function or a custom block", () => {
    solid("define bevel 2\ncube {\n size bevel\n}", (world) =>
      near(sizeOf(world), [2, 2, 2]),
    );
    solid("define bevel(a) {\n a * 3\n}\ncube {\n size bevel(1)\n}", (world) =>
      near(sizeOf(world), [3, 3, 3]),
    );
    // The script's own block of that name is the one invoked: a plain,
    // sharp cube of 12 triangles.
    solid(
      "define bevel {\n option radius 1\n cube {\n  size radius\n }\n}\nbevel {\n radius 4\n}",
      (world) => {
        near(sizeOf(world), [4, 4, 4]);
        assert.equal(trianglesOf(world).triangles.length, 12);
      },
    );
  });
});

describe("a bevelled box in a boolean", () => {
  const DRILLED =
    "difference {\n bevel {\n  radius 0.2\n  segments 6\n  cube {\n   size 2 1 2\n   color 1 0 0\n  }\n }\n cylinder {\n  size 0.5 3\n }\n}";
  const hole = Math.PI * 0.25 ** 2 * 1;

  for (const engine of ["three-bvh-csg", "manifold"] as const) {
    it(`is cut as a solid by ${engine}`, async () => {
      if (engine === "manifold") await loadManifold();
      build(
        DRILLED,
        (meshes) => {
          assert.equal(meshes.length, 1);
          const mesh = at(meshes, 0);
          const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
          near(sizeOf(world), [2, 1, 2], 1e-4);
          // The rounded box less the drilled hole.
          const exact = roundedVolume([2, 1, 2], 0.2) - hole;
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
    const SLOT =
      "difference {\n cube {\n  size 3 1 3\n }\n bevel {\n  radius 0.2\n  cube {\n   size 1 2 1\n  }\n }\n}";
    const JOINED =
      "union {\n bevel {\n  radius 0.2\n  cube\n }\n bevel {\n  radius 0.2\n  cube {\n   position 0.5 0.5 0\n  }\n }\n}";
    for (const engine of ["three-bvh-csg", "manifold"] as const) {
      build(
        SLOT,
        (meshes) => {
          const mesh = at(meshes, 0);
          const volume = volumeOf(
            mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
          );
          // 9 less a 1 x 1 slot with rounded corners right through.
          const slot = 1 - (4 - Math.PI) * 0.2 ** 2;
          assert.ok(Math.abs(volume - (9 - slot)) < 0.02, `${volume}`);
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
          const one = roundedVolume([1, 1, 1], 0.2);
          assert.ok(volume > one * 1.2 && volume < one * 2, `${volume}`);
        },
        engine,
      );
    }
  });
});

describe("a bevelled box in the exports", () => {
  const BOX =
    "bevel {\n radius 0.1\n segments 4\n cube {\n  size 2 1 0.6\n }\n}";
  const TRIANGLES = 8 * 16 + 24 * 4 + 12;

  it("prints as one closed body of the cube's size", async () => {
    const { report, stl } = await shapeScriptToPrintableStl(BOX, {
      unitScale: 10,
    });
    assert.equal(report.parts, 1);
    assert.equal(report.bodies, 1);
    assert.equal(report.genus, 0);
    assert.equal(report.nonManifoldEdges, 0);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.skipped, []);
    // Print coordinates: Z up.
    near(report.sizeMm, [20, 6, 10], 1e-3);
    const exact = roundedVolume([20, 10, 6], 1);
    assert.ok(Math.abs(report.volumeMm3 - exact) < exact * 0.005);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), TRIANGLES);
  });

  it("prints closed at a radius of half a side, and when drilled", async () => {
    const pill = await shapeScriptToPrintableStl(
      "bevel {\n radius 0.5\n segments 5\n cube {\n  size 3 1 1\n }\n}",
    );
    assert.equal(pill.report.bodies, 1);
    assert.equal(pill.report.genus, 0);
    assert.equal(pill.report.nonManifoldEdges, 0);
    assert.deepEqual(pill.report.warnings, []);
    near(pill.report.sizeMm, [3, 1, 1], 1e-4);

    const drilled = await shapeScriptToPrintableStl(
      "difference {\n bevel {\n  radius 0.2\n  cube {\n   size 2 1 2\n  }\n }\n cylinder {\n  size 0.5 3\n }\n}",
    );
    assert.equal(drilled.report.bodies, 1);
    assert.equal(drilled.report.genus, 1);
    assert.equal(drilled.report.nonManifoldEdges, 0);
    assert.deepEqual(drilled.report.warnings, []);
  });

  it("is written to STL, GLB and USDZ", async () => {
    const stl = await shapeScriptToStl(BOX);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), TRIANGLES);
    assert.equal(stl.byteLength, 84 + TRIANGLES * 50);

    const glb = await shapeScriptToGlb(BOX);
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
    assert.equal(position.count, 4 * 5 * 6);
    near(position.min ?? [], [-1, -0.5, -0.3]);
    near(position.max ?? [], [1, 0.5, 0.3]);
    assert.ok(attributes.NORMAL !== undefined, "smooth normals are written");

    const usdz = await shapeScriptToUsdz(BOX);
    assert.ok(usdz.byteLength > 1000);
    assert.equal(new TextDecoder().decode(usdz.subarray(0, 2)), "PK");
  });

  it("is reported with the cube's size, and presented", async () => {
    build(BOX, (meshes) => {
      const report = shapeReportOf(at(meshes, 0));
      near(report.size ?? [], [2, 1, 0.6]);
      assert.equal(report.meshes, 1);
      assert.equal(report.triangles, TRIANGLES);
      assert.deepEqual(report.warnings, []);
    });
    const context = {} as Parameters<typeof executePresentShapeScript>[0];
    const result = await executePresentShapeScript(context, {
      title: "Rounded box",
      script: BOX,
    });
    assert.match(result.message ?? "", /2 x 1 x 0\.6|2 × 1 × 0\.6/);
    const failed = await executePresentShapeScript(context, {
      title: "Too round",
      script: "bevel {\n radius 2\n cube\n}",
    });
    assert.match(
      JSON.stringify(failed),
      /`bevel` \(line 1\) has a `radius` of 2, more than half/,
    );
  });
});
