import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, type TestContext } from "node:test";
import { tileDiff } from "../src/cli/tileDiff";

const matrix = Array(16).fill(1);
const tile = (id: string) => ({
  id,
  state: "resident",
  displayedLevel: 0,
  targetLevel: 0,
  reducedForBudget: false,
  pixels: 3,
  visibility: "visible",
});
const report = (...tiles: unknown[]) => ({
  version: 1,
  width: 12,
  height: 15,
  camera: { world: matrix, view: matrix, projection: matrix },
  complete: true,
  tiles,
});
async function compare(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), "tile-diff-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return async (a: unknown, b: unknown, json = true) => {
    await writeFile(join(cwd, "a"), JSON.stringify(a));
    await writeFile(join(cwd, "b"), JSON.stringify(b));
    return tileDiff(["tile-diff", "a", "b", ...(json ? ["--json"] : [])], cwd);
  };
}
it("matches IDs across Snapshot and tile-shot, separating fallback, coverage and budget", async (t) => {
  const diff = await compare(t);
  const a = { report: report(tile("a"), tile("b"), tile("d")) };
  const b = report(
    {
      ...tile("b"),
      state: "loading",
      targetLevel: 1,
      displayedLevel: 2,
      reducedForBudget: true,
    },
    { ...tile("a"), pixels: 0, visibility: "occluded" },
    tile("c"),
  );
  b.width = 16;
  b.camera.view = Array(16).fill(0);
  b.complete = false;
  const { summary, changes, warnings } = JSON.parse(await diff(a, b));
  assert.equal(summary.lost, 1);
  assert.equal(summary.gained, 0);
  assert.equal(summary.downgraded, 1);
  assert.equal(summary.budgetReduced, 1);
  assert.equal(summary.added, 1);
  assert.equal(summary.removed, 1);
  assert.equal(changes[0].after.reason, "occluded");
  assert.equal(changes[1].after.fallback, true);
  assert.equal(warnings.length, 3);
  assert.match(
    await diff(b, a, false),
    /gained 1.*upgraded 1.*budgetRestored 1/,
  );
});
it("avoids invented visibility changes for missing observations and compares absent tiles", async (t) => {
  const diff = await compare(t);
  const a = report(tile("x"), tile("y"));
  const b = report(
    { ...tile("x"), visibility: undefined, pixels: undefined },
    {
      ...tile("y"),
      displayedLevel: null,
      targetLevel: null,
      state: "over-budget",
      visibility: undefined,
      pixels: undefined,
    },
  );
  const { summary, changes } = JSON.parse(await diff(a, b));
  assert.equal(summary.lost, 1);
  assert.equal(summary.unmeasured, 1);
  assert.equal(changes[1].after.reason, "over-budget");
  assert.equal(JSON.parse(await diff(a, a)).changes.length, 0);
});
it("rejects duplicates, invalid evidence, malformed camera and incorrect options", async (t) => {
  const diff = await compare(t);
  const ok = report(tile("a"));
  for (const bad of [
    report(tile("a"), tile("a")),
    report({ ...tile("a"), pixels: -1 }),
    report({ ...tile("a"), pixels: 0 }),
    { ...ok, camera: {} },
    { version: 2 },
  ]) {
    await assert.rejects(diff(bad, ok), /Expected a valid/);
  }
  await assert.rejects(
    tileDiff(["tile-diff", "a", "b", "--bad"], "."),
    /tile-diff/,
  );
});
it("does not infer area changes from resizes or missing probes", async (t) => {
  const diff = await compare(t);
  const a = report(tile("x"), tile("y"));
  const b = report(
    { ...tile("x"), pixels: 12 },
    { ...tile("y"), visibility: undefined, pixels: undefined },
  );
  b.width *= 2;
  b.height *= 2;
  const result = JSON.parse(await diff(a, b));
  assert.equal(result.sameViewport, false);
  assert.equal(result.sameCamera, true);
  assert.deepEqual(
    result.changes.map((c: { id: string }) => c.id),
    ["y"],
  );
  assert.ok(!result.changes[0].changes.includes("coverage"));
  b.width /= 2;
  b.height /= 2;
  assert.ok(
    !JSON.parse(await diff(a, b)).changes[1].changes.includes("coverage"),
  );
});
it("does not count budget omission as restored quality and refuses contradictory levels", async (t) => {
  const diff = await compare(t);
  const a = report({
    ...tile("x"),
    targetLevel: 1,
    displayedLevel: 1,
    reducedForBudget: true,
  });
  const b = report({
    ...tile("x"),
    targetLevel: null,
    displayedLevel: null,
    state: "over-budget",
    pixels: undefined,
    visibility: undefined,
  });
  assert.equal(JSON.parse(await diff(a, b)).summary.budgetRestored, 0);
  await assert.rejects(
    diff(a, report({ ...tile("x"), targetLevel: null })),
    /valid/,
  );
  await assert.rejects(
    diff(a, report({ ...tile("x"), state: "failed" })),
    /valid/,
  );
});

it("compares the observed foreground tile even when the hidden building stays hidden", async (t) => {
  const diff = await compare(t);
  const hidden = (frontId: string) =>
    report(tile("east"), tile("west"), {
      ...tile("tower"),
      pixels: 0,
      visibility: "occluded",
      occlusionSample: { frontId, x: 0, y: 3 },
    });
  const result = JSON.parse(await diff(hidden("east"), hidden("west")));
  assert.deepEqual(result.changes[0].changes, ["front-sample"]);
  assert.equal(result.changes[0].after.frontId, "west");
  await assert.rejects(diff(hidden("east"), hidden("tower")), /valid v1/);
});
