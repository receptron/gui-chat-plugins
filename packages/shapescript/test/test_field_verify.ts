import { it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
