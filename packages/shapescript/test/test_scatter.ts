// `scatter { … }`: copies of a block's shapes over the triangles of its
// `surface`. The places on their own first (each triangle's share is its
// area where its mesh is placed, the same seed is the same places, a copy's
// up on the normal); then the block in a script: one geometry and its
// materials for every copy, what is refused and why, everything counted
// before a copy is made, the exports, and the cherry tree sample.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  MAX_SCATTER_COUNT,
  MAX_SCATTER_WORK,
  scatterPlaces,
  scatterSurface,
  scatterWork,
  type ScatterOptions,
} from "../src/shapescript/scatter";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  ShapeScriptLimitError,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToPrintableStl } from "../src/export/printable";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at, defined } from "../src/shapescript/at";

const OPTIONS: ScatterOptions = {
  count: 4000,
  seed: 1,
  align: false,
  size: [1, 1],
  turn: 0,
};

/** A square of side 1 in the plane z = 0, facing +z, placed by `place`. */
function square(place: (mesh: THREE.Mesh) => void = () => {}): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  place(mesh);
  mesh.updateMatrixWorld(true);
  return mesh;
}

const surfaceOf = (...meshes: THREE.Mesh[]) =>
  defined(scatterSurface(meshes), "a surface");

/** A script's model: its meshes, and what it said. */
function build<T>(
  script: string,
  read: (meshes: THREE.Mesh[], root: THREE.Group) => T,
  options: ConversionOptions = {},
): T {
  const root = astToThreeJS(parseShapeScript(script), options);
  try {
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return read(meshes, root);
  } finally {
    disposeObject3D(root);
  }
}

function refused(
  script: string,
  message: RegExp,
  options: ConversionOptions = {},
): unknown {
  let thrown: unknown;
  assert.throws(
    () => build(script, () => undefined, options),
    (error: unknown) => {
      thrown = error;
      assert.match((error as Error).message, message);
      return true;
    },
  );
  return thrown;
}

/** Where every mesh of a model is, as one list of numbers. */
const placesOf = (script: string): number[] =>
  build(script, (meshes) =>
    meshes.flatMap((mesh) => [...mesh.matrixWorld.elements]),
  );

const scatter = (lines: string, copied = "cone { size 0.1 0.3 0.1 }") =>
  `scatter {\n${lines}\nsurface {\nsphere { size 4 }\n}\n${copied}\n}`;

const TREE = (
  samples.find((sample) => sample.name === "Scatter")?.args as {
    script: string;
  }
).script;

describe("the places of a scatter", () => {
  it("gives each triangle its share of the area as its mesh is placed", () => {
    // Two squares built alike: one where it was, and one three times as
    // wide, 10 away. A quarter of the copies and three quarters.
    const wide = square((mesh) => {
      mesh.position.x = 10;
      mesh.scale.x = 3;
    });
    const surface = surfaceOf(square(), wide);
    assert.ok(Math.abs(surface.area - 4) < 1e-9);
    const places = scatterPlaces(surface, OPTIONS);
    assert.equal(places.length, OPTIONS.count);
    let onWide = 0;
    let onNearHalf = 0;
    for (const { position, normal, scale } of places) {
      assert.equal(position.z, 0);
      assert.ok(Math.abs(position.y) <= 0.5);
      const far = position.x > 5;
      assert.ok(Math.abs(position.x - (far ? 10 : 0)) <= (far ? 1.5 : 0.5));
      if (far) {
        onWide++;
        if (position.x < 10) onNearHalf++;
      }
      assert.deepEqual(normal.toArray(), [0, 0, 1]);
      assert.equal(scale, 1);
    }
    assert.ok(Math.abs(onWide / OPTIONS.count - 0.75) < 0.03, `${onWide}`);
    // And evenly over a square: as many on one half as on the other.
    assert.ok(Math.abs(onNearHalf / onWide - 0.5) < 0.04, `${onNearHalf}`);
  });

  it("puts nothing on a triangle of no area, and refuses a surface of none", () => {
    const flat = square((mesh) => mesh.scale.set(1, 0, 1));
    assert.equal(scatterSurface([flat]), undefined);
    assert.equal(scatterSurface([]), undefined);
    const far = square((mesh) => mesh.position.setX(Infinity));
    assert.equal(scatterSurface([far]), undefined);
    for (const { position } of scatterPlaces(surfaceOf(flat, square()), {
      ...OPTIONS,
      count: 200,
    }))
      assert.ok(Math.abs(position.y) > 0 || Math.abs(position.x) <= 0.5);
    const kept = scatterPlaces(surfaceOf(flat, square()), OPTIONS);
    // The flat one is a line along x at y = 0: nobody is exactly on it.
    assert.ok(kept.every(({ position }) => position.y !== 0));
  });

  it("is the same for the same seed, wherever it is run, and another for another", () => {
    const surface = surfaceOf(square());
    const few = { ...OPTIONS, count: 20 };
    const flat = (options: ScatterOptions) =>
      scatterPlaces(surface, options).flatMap(({ position }) =>
        position.toArray(),
      );
    assert.deepEqual(flat(few), flat(few));
    assert.notDeepEqual(flat(few), flat({ ...few, seed: 2 }));
    // The numbers themselves: integer arithmetic and a square root, so the
    // same bits on every machine.
    assert.deepEqual(
      flat({ ...few, count: 1 }),
      [-0.27150670290887313, 0.4762340954780637, 0],
    );
    // A higher count adds copies and moves none; nor do the other options.
    assert.deepEqual(flat({ ...few, count: 40 }).slice(0, 60), flat(few));
    assert.deepEqual(
      flat({ ...few, align: true, size: [0.5, 2], turn: Math.PI }),
      flat(few),
    );
  });

  it("turns a copy's up to the surface's normal, on a mirrored shape too, and varies its size and turn", () => {
    const up = new THREE.Vector3(0, 1, 0);
    for (const mirrored of [false, true]) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(2, 24, 12));
      if (mirrored) ball.scale.x = -1;
      ball.position.set(5, 0, 0);
      ball.updateMatrixWorld(true);
      const options = {
        ...OPTIONS,
        count: 300,
        align: true,
        size: [0.5, 2] as const,
        turn: Math.PI,
      };
      const places = scatterPlaces(surfaceOf(ball), options);
      const sizes = places.map(({ scale }) => scale);
      assert.ok(Math.min(...sizes) >= 0.5 && Math.min(...sizes) < 0.6);
      assert.ok(Math.max(...sizes) <= 2 && Math.max(...sizes) > 1.9);
      const headings = new Set<string>();
      for (const { position, quaternion, normal } of places) {
        const out = position.clone().sub(ball.position).normalize();
        assert.ok(normal.distanceTo(out) < 0.02, "the normal faces out");
        assert.ok(
          up.clone().applyQuaternion(quaternion).distanceTo(normal) < 1e-9,
        );
        headings.add(quaternion.w.toFixed(3));
      }
      assert.ok(headings.size > 100);
      // No `align`, no `turn`: as built.
      for (const { quaternion } of scatterPlaces(surfaceOf(ball), {
        ...OPTIONS,
        count: 5,
      }))
        assert.deepEqual(quaternion.toArray(), [0, 0, 0, 1]);
    }
  });

  it("faces the way a triangle faces where a shape has no normals", () => {
    const bare = square();
    bare.geometry.deleteAttribute("normal");
    for (const { normal } of scatterPlaces(surfaceOf(bare), {
      ...OPTIONS,
      count: 5,
    }))
      assert.ok(normal.distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-12);
  });
});

describe("a scatter in a script", () => {
  it("draws every copy with one geometry and one material, and not its surface", () => {
    build(
      scatter("count 300\nseed 3\nalign\nsize 0.5 1.5\nturn 1"),
      (meshes) => {
        assert.equal(meshes.length, 300);
        assert.equal(new Set(meshes.map((mesh) => mesh.geometry)).size, 1);
        assert.equal(new Set(meshes.map((mesh) => mesh.material)).size, 1);
        const sizes = new Set<string>();
        for (const mesh of meshes) {
          // Standing on the sphere of radius 2, up along its normal.
          const foot = new THREE.Vector3().setFromMatrixPosition(
            mesh.matrixWorld,
          );
          assert.ok(Math.abs(foot.length() - 2) < 0.03, `${foot.length()}`);
          const up = new THREE.Vector3(0, 1, 0)
            .transformDirection(mesh.matrixWorld)
            .normalize();
          assert.ok(up.distanceTo(foot.clone().normalize()) < 0.05);
          sizes.add(mesh.scale.y.toFixed(5));
        }
        // From 0.5 to 1.5 of the cone as built: three times, least to most.
        const scales = meshes.map((mesh) => mesh.scale.y);
        const spread = Math.max(...scales) / Math.min(...scales);
        assert.ok(spread > 2.8 && spread <= 3, `${spread}`);
        assert.ok(sizes.size > 250);
      },
    );
    // As converted, before anything updates it, a copy's matrix is what its
    // position, turn and scale say: `toJSON` writes the matrix, and the
    // render page draws from that.
    const root = astToThreeJS(parseShapeScript(scatter("count 3\nalign")));
    const json = root.toJSON() as unknown as {
      object: { children: { children: { matrix: number[] }[] }[] };
    };
    at(root.children, 0).children.forEach((copy, i) =>
      assert.deepEqual(
        at(at(json.object.children, 0).children, i).matrix,
        new THREE.Matrix4()
          .compose(copy.position, copy.quaternion, copy.scale)
          .toArray(),
      ),
    );
    disposeObject3D(root);
  });

  it("is the same model twice, another with another seed, and leaves the script's rnd alone", () => {
    const script = scatter("count 50\nseed 7\nalign\nsize 0.5 2\nturn 1");
    assert.deepEqual(placesOf(script), placesOf(script));
    assert.notDeepEqual(
      placesOf(script),
      placesOf(script.replace("seed 7", "seed 8")),
    );
    // No `seed` line is seed 0, and not the script's own seed.
    assert.deepEqual(
      placesOf(`seed 5\n${scatter("count 9")}`),
      placesOf(scatter("count 9\nseed 0")),
    );
    const logs = (source: string) =>
      build(source, (_, root) => sceneInfoOf(root).logs);
    assert.deepEqual(
      logs(`${scatter("count 9\nseed 3\nturn 1")}\nprint rnd`),
      logs("print rnd"),
    );
  });

  it("copies a block of several shapes as a group, their placement and colours kept", () => {
    const script = `scatter {
count 6
seed 2
size 2
surface {
cube { size 4 }
}
cube {
color 1 0 0
position 0 0.5 0
}
sphere {
color 0 0 1
position 0 1 0
size 0.5
}
}`;
    build(script, (meshes, root) => {
      assert.equal(meshes.length, 12);
      assert.equal(new Set(meshes.map((mesh) => mesh.geometry)).size, 2);
      assert.equal(new Set(meshes.map((mesh) => mesh.material)).size, 2);
      const copies = at(root.children, 0).children;
      assert.equal(copies.length, 6);
      for (const copy of copies) {
        assert.equal(copy.children.length, 2);
        assert.deepEqual(copy.scale.toArray(), [2, 2, 2]);
        const [box, ball] = copy.children as THREE.Mesh[];
        const apart = new THREE.Vector3()
          .setFromMatrixPosition(defined(ball, "ball").matrixWorld)
          .sub(
            new THREE.Vector3().setFromMatrixPosition(
              defined(box, "box").matrixWorld,
            ),
          );
        // Half a unit above the cube as built, twice that at `size 2`.
        assert.ok(apart.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-6);
      }
    });
  });

  it("places the result, takes a custom block and a value, and stands in a boolean", () => {
    const moved = scatter("count 4\nposition 10 0 0");
    const plain = placesOf(scatter("count 4"));
    placesOf(moved).forEach((value, i) =>
      assert.ok(
        Math.abs(value - at(plain, i) - (i % 16 === 12 ? 10 : 0)) < 1e-6,
      ),
    );
    const script = `define hill sphere { size 4 }
define spike {
cone { size 0.1 0.6 0.1 }
}
define spikes scatter {
count 12
align
surface {
hill
}
spike
}
difference {
hill
spikes
}`;
    build(script, (meshes, root) => {
      assert.equal(meshes.length, 1);
      assert.deepEqual(sceneInfoOf(root).warnings, []);
      const ball = new THREE.SphereGeometry(2, 16, 8);
      assert.ok(
        at(meshes, 0).geometry.getAttribute("position").count >
          ball.getAttribute("position").count,
      );
      ball.dispose();
    });
    // A script's own `scatter` is the script's.
    build("define scatter 3\ncube { size scatter }", (meshes) =>
      assert.equal(meshes.length, 1),
    );
  });

  it("refuses what it cannot scatter, on its line, with the reason", () => {
    refused(
      "\nscatter {\nsurface {\ncube\n}\ncube\n}",
      /^`scatter` \(line 2\) needs a `count`/,
    );
    for (const count of ["0", "2.5", "-1", String(MAX_SCATTER_COUNT + 1)])
      refused(
        scatter(`count ${count}`),
        /needs `count` to be a whole number from 1 to 100000, not /,
      );
    refused("scatter {\ncount 3\ncube\n}", /needs a `surface \{ … \}` block/);
    refused(
      "scatter {\ncount 3\nsurface {\n}\ncube\n}",
      /has nothing to scatter over/,
    );
    refused(
      "scatter {\ncount 3\nsurface {\ncube\n}\n}",
      /has nothing to scatter — put the shapes to copy inside its block/,
    );
    refused(
      "scatter {\ncount 3\nsurface {\npath {\npoint 0 0\npoint 1 0\n}\n}\ncube\n}",
      /its `surface` drew a line/,
    );
    refused(
      // (So far off that its corners are one number: no area is left.)
      "scatter {\ncount 3\nsurface {\ntranslate 1e39 0 0\nsquare\n}\ncube\n}",
      /has a `surface` with no area to scatter over/,
    );
    for (const size of ["0", "-1 1", "2 1", "1 2 3"])
      refused(
        scatter(`count 3\nsize ${size}`),
        /needs `size` to be one number above 0, or the least and the most/,
      );
    for (const turn of ["-0.1", "1.5"])
      refused(
        scatter(`count 3\nturn ${turn}`),
        /needs `turn` from 0 .* to 1 .*, in half-turns, not /,
      );
    refused(scatter("count 3\nseed 1 / 0"), /needs `seed` to be a number/);
    for (const [twice, word] of [
      ["count 3\ncount 4", "count"],
      ["count 3\nseed 1\nseed 2", "seed"],
      ["count 3\nalign\nalign", "align"],
      ["count 3\nsize 1\nsize 2", "size"],
      ["count 3\nturn 1\nturn 0", "turn"],
      ["count 3\nsurface {\ncube\n}", "surface"],
    ] as const)
      assert.throws(
        () => parseShapeScript(scatter(twice)),
        new RegExp(`\`scatter\` takes one \`${word}\``),
      );
    assert.throws(
      () => parseShapeScript(scatter("count 3\nsize")),
      /A `scatter`'s `size` needs what each copy is scaled by/,
    );
  });

  it("counts its copies, a scatter inside it too, before it makes one", () => {
    assert.equal(scatterWork(1000, 50, 3), 1150);
    assert.ok(scatterWork(0, MAX_SCATTER_COUNT, 1001) > MAX_SCATTER_WORK);
    const started = Date.now();
    // Objects: 300 copies of 400 copies are 120,000, over the 100,000.
    const nested = `scatter {
count 300
surface {
cube
}
scatter {
count 400
surface {
cube
}
cone
}
}`;
    assert.ok(
      refused(
        nested,
        /^`scatter` \(line 1\) exceeds 100000 objects: 300 copies of its 401 objects are 120300, and 99\d\d\d are left — lower `count`, copy fewer shapes \(a `scatter` inside it is copied whole\)/,
      ) instanceof ShapeScriptLimitError,
    );
    // Vertices: each copy's, though the copies share them.
    assert.ok(
      refused(
        scatter("count 1000", "sphere"),
        /exceeds 20000 vertices: 1000 copies of \d+ vertices are \d+, and 20000 are left — lower `count`/,
        { maxVertices: 20_000 },
      ) instanceof ShapeScriptLimitError,
    );
    refused(`${scatter("count 3", "cube")}\ncube`, /exceeds 80 vertices/, {
      maxVertices: 80,
    });
    // What it builds on the way is not charged once it is done: with the
    // surface still counted, the sphere after it would not fit.
    const ball = build(
      "sphere { size 4 }",
      (meshes) => at(meshes, 0).geometry.getAttribute("position").count,
    );
    build(
      `${scatter("count 3", "cube")}\nsphere`,
      (meshes) => assert.equal(meshes.length, 4),
      { maxVertices: ball + 24 * 4 },
    );
    refused(
      scatter("count 60", "cube"),
      /exceeds 50 objects: 60 copies of its shape are 60/,
      {
        maxNodes: 50,
      },
    );
    assert.ok(Date.now() - started < 5000);
  });
});

/** The JSON of a GLB. */
const glbJson = (
  bytes: Uint8Array,
): { meshes: unknown[]; nodes: { mesh?: number }[]; materials: unknown[] } => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))),
  );
};

describe("a scatter in the exports", () => {
  const script = scatter("count 40\nseed 3\nalign\nsize 0.5 1.5\nturn 1");
  const triangles = build(
    script,
    (meshes) =>
      meshes.length * ((at(meshes, 0).geometry.index?.count ?? 0) / 3),
  );

  it("is written to GLB and USDZ as one shape placed forty times, and to STL whole", async () => {
    const json = glbJson(await shapeScriptToGlb(script));
    assert.equal(json.meshes.length, 1);
    assert.equal(json.materials.length, 1);
    assert.equal(json.nodes.filter((node) => node.mesh === 0).length, 40);

    const usd = new TextDecoder("latin1").decode(
      await shapeScriptToUsdz(script),
    );
    assert.equal((usd.match(/def Mesh /g) ?? []).length, 1);
    assert.equal((usd.match(/def Material /g) ?? []).length, 1);
    assert.ok((usd.match(/prepend references = /g) ?? []).length >= 40);

    assert.ok(triangles > 40);
    const stl = await shapeScriptToStl(script);
    assert.equal(new DataView(stl.buffer).getUint32(80, true), triangles);
  });

  it("prints its copies as the solids they are", async () => {
    const { report } = await shapeScriptToPrintableStl(
      scatter("count 5\nseed 1\nalign", "cube { size 0.2 }"),
    );
    assert.equal(report.bodies, 5);
  });
});

describe("the samples of a scatter", () => {
  it("draws the cherry tree the same every time, by a few geometries, and follows its numbers", () => {
    const count = (name: string): number =>
      Number(defined(new RegExp(`define ${name} (\\d+)`).exec(TREE), name)[1]);
    const [twigs, blossoms, fallen] = [
      count("twigCount"),
      count("blossomCount"),
      count("fallen"),
    ];
    const read = (script: string) =>
      build(script, (meshes, root) => {
        assert.deepEqual(sceneInfoOf(root).warnings, []);
        return {
          meshes: meshes.length,
          geometries: new Set(meshes.map((mesh) => mesh.geometry)).size,
          materials: new Set(meshes.flatMap((mesh) => mesh.material)).size,
          places: meshes.flatMap((mesh) => [...mesh.matrixWorld.elements]),
          box: new THREE.Box3().setFromObject(root),
        };
      });
    const tree = read(TREE);
    // A trunk, five boughs and a lawn; then the copies.
    assert.equal(tree.meshes, 7 + twigs + blossoms + fallen);
    assert.equal(tree.geometries, 7 + 3);
    // (A material for each of the blossom's six parts, as a `union` keeps.)
    assert.equal(tree.materials, 7 + 1 + 6 + 1);
    assert.deepEqual(read(TREE).places, tree.places);
    const size = tree.box.getSize(new THREE.Vector3());
    assert.ok(size.y > 4 && size.y < 7 && size.x > 5 && size.z > 5);
    // Every blossom stands on a twig the model draws: within a blossom's
    // reach of the tree, none on the ground or in the air.
    assert.ok(tree.box.min.y > -0.21);

    const fewer = read(
      TREE.replace(
        `define blossomCount ${blossoms}`,
        "define blossomCount 300",
      ),
    );
    assert.equal(fewer.meshes, 7 + twigs + 300 + fallen);
    // Fewer blossoms are the first of the many, where they were.
    const before = 16 * (6 + twigs);
    assert.deepEqual(
      fewer.places.slice(before, before + 16 * 300),
      tree.places.slice(before, before + 16 * 300),
    );
    assert.notDeepEqual(
      read(TREE.replace("seed 9", "seed 10")).places,
      tree.places,
    );
  });

  it("draws the tool definition's example", () => {
    const example = /\n {2}scatter \{\n[\s\S]*?\n {2}\}\n/.exec(
      TOOL_DEFINITION.parameters.properties.script.description,
    );
    assert.ok(example, "the definition has a scatter example");
    build(at([...example], 0), (meshes) => {
      assert.equal(meshes.length, 200);
      assert.equal(new Set(meshes.map((mesh) => mesh.geometry)).size, 1);
    });
  });
});

it("respects elevation, slope and separation with bounded retries", () => {
  const scatter = (gap: number) =>
    astToThreeJS(
      parseShapeScript(`scatter {
 count 20
 seed 4
 altitude .4 .6
 slope .1
 spacing ${gap}
 surface { cube { size 8 1 8 } }
 sphere { size .1 }
}`),
    );
  const points: THREE.Vector3[] = [];
  scatter(0.6).traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const p = o.position;
      assert.ok(Math.abs(p.y - 0.5) < 1e-12);
      for (const q of points) assert.ok(q.distanceTo(p) >= 0.6);
      points.push(p);
    }
  });
  assert.equal(points.length, 20);
  assert.throws(() => scatter(20), /placed/);
  assert.throws(() => scatter(-1), /spacing/);
});

describe("scatter density", () => {
  // Surface area 2*(2*3 + 3*4 + 2*4) = 52.
  const box = (lines: string) =>
    scatter(lines + "\nseed 19", "cube").replace(
      "sphere { size 4 }",
      "cube { size 2 3 4 }",
    );

  it("floors once over the transformed surface, before masks, with a stable prefix", () => {
    const low = placesOf(box("density .1"));
    const high = placesOf(box("density .2"));
    assert.deepEqual(low, placesOf(box("count 5")));
    assert.equal(high.length, 10 * 16);
    assert.deepEqual(high.slice(0, low.length), low);
    assert.deepEqual(placesOf(box("density .2\nexclude siteId >= 5")), low);
    assert.deepEqual(
      placesOf("define density .1\n" + box("density density")),
      low,
    );
  });
  it("permits empty placements", () => {
    for (const d of [0, 0.01])
      assert.deepEqual(placesOf(box("density " + d)), []);
  });
  it("validates the rate and charges budgets before filtering", () => {
    refused(box("density -1"), /finite nonnegative/);
    refused(box("density (1 2)"), /finite nonnegative/);
    refused(box("density 1\ncount 2"), /not both/);
    refused(box("density 1\ndensity 2"), /takes one/);
    refused(box("density 2000\naccept 0"), /exceeding 100000/);
    refused(box("density 1"), /lower `density`/, { maxNodes: 20 });
  });
});
