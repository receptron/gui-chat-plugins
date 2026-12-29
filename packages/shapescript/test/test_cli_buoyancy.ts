import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "../src/cli/args";
import { run } from "../src/cli/main";
import { buildScene } from "../src/cli/check";
import { waterProbe } from "../src/cli/buoyancy";
import { disposeObject3D } from "../src/shapescript/dispose";
import { poseModel } from "../src/shapescript/pose";
import { Raycaster, Vector3 } from "three";
import { waterLayers } from "../src/shapescript/sea";

it("matches animated swell at the physics start offset", () => {
  const model = buildScene(`water {
 position 2 .5 1
 size 8 8
 amplitude .15
 speed 1.4
 seed 83
 }`);
  try {
    const sample = waterProbe(model, 1);
    const sheet = model.children.find((c) => waterLayers.has(c));
    assert.ok(sheet);
    for (const t of [0, 0.25, 1.45]) {
      poseModel(model, 1 + t);
      const ray = new Raycaster(
        new Vector3(2.3, 2, 1.1),
        new Vector3(0, -1, 0),
      );
      const hit: import("three").Intersection | undefined =
        ray.intersectObject(sheet)[0];
      assert.ok(
        hit && Math.abs(hit.point.y - Number(sample(2.3, 1.1, t))) < 0.01,
      );
    }
    assert.equal(sample(12, 1, 0), undefined);
  } finally {
    disposeObject3D(model);
  }
});

it("bakes separate drafts on a raised lake and rejects missing water", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "buoyancy-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const boxes = `physics {
 duration 4
 box {
 position -1 1.1 0
 size 1 .2 1
 mass 50
 }
 box {
 position 1 1.1 0
 size 1 .2 1
 mass 150
 }
 }`;
  let error = "";
  const bake = () =>
    run(
      [
        "bake-physics",
        "lake.shape",
        "--engine",
        "buoyancy",
        "--fps",
        "30",
        "-o",
        "lake.physics",
      ],
      {
        cwd,
        stdout: () => {},
        stderr: (s) => {
          error += s;
        },
      },
    );
  const file = join(cwd, "lake.shape");
  await writeFile(file, boxes);
  assert.notEqual(await bake(), 0);
  assert.match(error, /water surface/);
  await writeFile(
    file,
    `water {
 position 0 1 0
 size 6 6
 amplitude 0
 }
 ` + boxes,
  );
  assert.equal(await bake(), 0, error);
  const { paths } = JSON.parse(
    await readFile(join(cwd, "lake.physics"), "utf8"),
  );
  assert.equal(paths.length, 2);
  assert.ok(Math.abs(paths[0].positions.at(-2) - 1.05) < 0.001);
  assert.ok(Math.abs(paths[1].positions.at(-2) - 0.95) < 0.001);
});

it("uses sphere cap volume for configurable density, alongside box tracks", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "buoyballs-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, "lake.shape"),
    `water {
 position 0 1 0
 size 6 6
 amplitude 0
 }
 physics {
 duration 4
 ball {
 position 1 1.05 0
 radius .2
 }
 box {
 position -1 1.1 0
 size 1 .2 1
 mass 50
 }
 }`,
  );
  const bake = async (density?: number) => {
    let error = "",
      report = "";
    const out = "take-" + density + ".physics";
    const result = await run(
      [
        "bake-physics",
        "lake.shape",
        "--engine",
        "buoyancy",
        "--json",
        ...(density === undefined ? [] : ["--ball-density", String(density)]),
        "-o",
        out,
      ],
      {
        cwd,
        stdout: (s) => {
          report += s;
        },
        stderr: (s) => {
          error += s;
        },
      },
    );
    assert.equal(result, 0, error);
    assert.equal(JSON.parse(report).ballDensityKgPerM3, density ?? 500);
    const { paths } = JSON.parse(await readFile(join(cwd, out), "utf8"));
    assert.equal(paths.length, 2);
    assert.ok(Math.abs(paths[1].positions.at(-2) - 1.05) < 0.001);
    return paths[0].positions.at(-2);
  };
  assert.ok(Math.abs((await bake()) - 1) < 0.001);
  // A cap of height 1.5r occupies 27/32 of the sphere.
  assert.ok(Math.abs((await bake(843.75)) - 0.9) < 0.001);
  assert.ok((await bake(1200)) < 0);
});

it("limits density overrides to valid buoyancy bakes", () => {
  const cmd = [
    "bake-physics",
    "lake.shape",
    "-o",
    "take.physics",
    "--ball-density",
  ];
  assert.throws(
    () => parseArgs([...cmd, "400", "--engine", "cannon"]),
    /ball-density/,
  );
  for (const value of ["0", "49", "25001", "Infinity", "NaN"])
    assert.throws(
      () => parseArgs([...cmd, value, "--engine", "buoyancy"]),
      /ball-density/,
    );
});
