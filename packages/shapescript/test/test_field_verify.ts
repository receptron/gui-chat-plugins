import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { blocks } from "../demos/fields/Blocks.json";
import { runField } from "../src/cli/field";
import { scatterBlocks } from "../src/cli/fieldBlocks";
import { buildScene } from "../src/cli/check";
import { disposeObject3D } from "../src/shapescript/dispose";

const source = await readFile(
  new URL("../demos/fields/Tower.shape", import.meta.url),
  "utf8",
);
const small = { ...blocks, region: { x: 0, z: 0, width: 96, depth: 136 } };
it("checks 400 real envelopes and emits a reusable, self-contained scene", async () => {
  const args = [
    "scatter",
    "demos/fields/Blocks.json",
    "--verify",
    "demos/fields/Tower.shape",
  ];
  let json = "";
  await runField([...args, "--json"], process.cwd(), (s) => {
    json += s;
  });
  const result = JSON.parse(json);
  assert.equal(result.verified, 400);
  for (const lot of result.placements) {
    assert.equal(lot.generator, "Tower");
    assert.equal(lot.bounds.min[0], lot.x - lot.width / 2);
    assert.equal(lot.bounds.max[2], lot.z + lot.depth / 2);
    assert.ok(Math.abs(lot.bounds.max[1] - lot.height) < 0.0001);
  }
  let shape = "";
  await runField(args, process.cwd(), (s) => {
    shape += s;
  });
  assert.ok(shape.startsWith(source));
  const root = buildScene(shape);
  try {
    assert.equal(root.children.length, 400);
  } finally {
    disposeObject3D(root);
  }
});
it("reports footprint, roof and below-ground violations by lot and axis", () => {
  for (const [src, axis] of [
    [source.replace("size width", "size (width + 1)"), "x"],
    [source.replace("size width cap depth", "size width cap (depth + 1)"), "z"],
    [source.replace("h - cap / 2", "h + cap / 2"), "y"],
    [source.replace("h - cap) / 2", "h - cap) / 2 - 1"), "y"],
  ] as const)
    assert.throws(
      () => scatterBlocks(small, true, src),
      new RegExp("lot:28:38 exceeds " + axis),
    );
});
it("refuses unrelated generators, missing inputs, unknown options and stray geometry", () => {
  assert.throws(
    () => scatterBlocks(small, true, source + "cube {}"),
    /single export/,
  );
  assert.throws(
    () =>
      scatterBlocks(small, true, source.replace("option width", "option span")),
    /needs option width/,
  );
  const supplied = (generator: string) => ({
    ...small,
    items: [{ ...blocks.items[0], generator, options: { wrong: 0 } }],
  });
  assert.throws(
    () => scatterBlocks(supplied("Missing"), false, source),
    /Cannot verify/,
  );
  assert.throws(
    () => scatterBlocks(supplied("Tower"), false, source),
    /Unknown Tower option/,
  );
});
it("refuses verification on a vegetation recipe", async () => {
  await assert.rejects(
    runField(
      [
        "scatter",
        "demos/fields/Grove.json",
        "--verify",
        "demos/fields/Tower.shape",
      ],
      process.cwd(),
      () => assert.fail(),
    ),
    /blocks recipe/,
  );
});

const step = await readFile(
  new URL("../demos/fields/StepTower.shape", import.meta.url),
  "utf8",
);
const mixed = {
  ...small,
  unit: "m",
  region: { ...small.region, width: 384 },
  items: [
    { ...blocks.items[0], generator: "Tower", options: { cap: 1 } },
    { ...blocks.items[1], generator: "StepTower", options: { taper: 0.6 } },
  ],
};
it("verifies a mixture by export name regardless of file order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "verify-lots-"));
  try {
    const file = join(dir, "lots.json");
    await writeFile(file, JSON.stringify({ blocks: mixed }));
    let result = "";
    await runField(
      [
        "scatter",
        file,
        "--verify",
        "demos/fields/StepTower.shape",
        "--verify",
        "demos/fields/Tower.shape",
        "--json",
      ],
      process.cwd(),
      (s) => {
        result += s;
      },
    );
    assert.equal(result, scatterBlocks(mixed, true, [source, step]));
    const { placements, verified } = JSON.parse(result);
    assert.equal(verified, 16);
    assert.deepEqual(
      new Set(placements.map((lot: { generator: string }) => lot.generator)),
      new Set(["Tower", "StepTower"]),
    );
    for (const lot of placements)
      assert.ok(Math.abs(lot.bounds.max[1] - lot.height) < 0.0001);
    assert.throws(
      () =>
        scatterBlocks(mixed, false, [
          source,
          step.replace("size width", "size (width + 1)"),
        ]),
      /lot:.* exceeds x/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("checks generator names, units and types before choosing any lots", () => {
  assert.throws(() => scatterBlocks(small, true, [source, step]), /every item/);
  assert.throws(
    () => scatterBlocks(mixed, true, [source, source]),
    /Duplicate generator/,
  );
  assert.throws(
    () => scatterBlocks({ ...mixed, unit: "cm" }, true),
    /unit "m"/,
  );
  const unselected = {
    ...mixed,
    items: [mixed.items[0], { ...mixed.items[1], weight: 0 }],
  };
  const verify = (replacement: string) =>
    scatterBlocks(unselected, true, [source, replacement]);
  const withUnit = step.replace(
    "option width",
    'option unit "m"\n option width',
  );
  assert.equal(verify(withUnit), verify(step));
  assert.throws(() => verify(withUnit.replace('"m"', '"cm"')), /unit "m"/);
  assert.throws(
    () => verify(step.replace("width 32", 'width "32"')),
    /width.*StepTower/,
  );
  assert.throws(
    () => verify(step.replace(".3 .4 .5", ".3 .4")),
    /paint.*StepTower/,
  );
  assert.throws(
    () => verify(step.replace("taper .78", "taper .78 .78")),
    /taper.*StepTower/,
  );
});
