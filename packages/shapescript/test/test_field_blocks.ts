import { it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Box3 } from "three";
import { runField } from "../src/cli/field";
import { scatterBlocks } from "../src/cli/fieldBlocks";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { blocks } from "../demos/fields/Blocks.json";

it("allocates 400 lots with exact bounds and no road intrusion", async () => {
  let source = "";
  await runField(
    ["scatter", "demos/fields/Blocks.json"],
    process.cwd(),
    (s) => {
      source += s;
    },
  );
  const root = astToThreeJS(parseShapeScript(source));
  try {
    assert.equal(root.children.length, 400);
    for (const child of root.children) {
      const { min, max } = new Box3().setFromObject(child);
      assert.equal(max.x - min.x, 32);
      assert.equal(max.z - min.z, 52);
      assert.ok((min.x + 480) % 96 >= 12 && (max.x + 480) % 96 <= 84);
      assert.ok((min.z + 680) % 136 >= 12 && (max.z + 680) % 136 <= 124);
    }
  } finally {
    disposeObject3D(root);
  }
});
it("keeps all other stable IDs and floor counts when excluding a plaza", () => {
  const report = JSON.parse(scatterBlocks(blocks, true));
  const blank = JSON.parse(
    scatterBlocks(
      { ...blocks, exclude: [{ x: -480, z: -680, width: 96, depth: 136 }] },
      true,
    ),
  );
  assert.equal(blank.skipped.length, 4);
  assert.deepEqual(
    blank.placements,
    report.placements.filter(
      (p: { id: string }) => !blank.skipped.includes(p.id),
    ),
  );
  assert.equal(
    new Set(report.placements.map((p: { id: string }) => p.id)).size,
    400,
  );
});
it("supports numeric generator options and matching envelopes", async () => {
  const tower = await readFile(
    new URL("../demos/fields/Tower.shape", import.meta.url),
    "utf8",
  );
  const source = scatterBlocks(
    {
      ...blocks,
      region: { x: 0, z: 0, width: 96, depth: 136 },
      items: [{ ...blocks.items[0], generator: "Tower", options: { cap: 1 } }],
    },
    false,
  );
  const root = astToThreeJS(parseShapeScript(tower + source));
  const { min, max } = new Box3().setFromObject(root);
  assert.equal(min.x, 12);
  assert.equal(max.x, 84);
  assert.equal(min.z, 12);
  assert.equal(max.z, 124);
  disposeObject3D(root);
});
it("rejects invalid regions, footprints, weights and generator overrides", () => {
  const check = (changes: object) =>
    scatterBlocks({ ...blocks, ...changes }, false);
  assert.throws(() => check({ setback: 21 }), /Setback/);
  assert.throws(() => check({ road: 0 }), /road/);
  assert.throws(
    () => check({ items: [{ ...blocks.items[0], weight: 0 }] }),
    /weight/,
  );
  assert.throws(
    () =>
      check({
        items: [
          { ...blocks.items[0], generator: "Tower", options: { position: 4 } },
        ],
      }),
    /Reserved/,
  );
  assert.throws(
    () => check({ region: { ...blocks.region, width: 999999 } }),
    /1024/,
  );
});
