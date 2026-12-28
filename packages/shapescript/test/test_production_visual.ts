import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { production } from "../src/cli/production";
import { encodeRgbaPng } from "../src/export/png";

it("checks declared cross-shot stills against an inclusive RGB error limit", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "production-visual-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pair = {
    from: "a",
    to: "b",
    reference: "a.png",
    candidate: "b.png",
    maxMeanError: 1 / 3,
  };
  const plan = {
    tokenBudget: 0,
    shots: ["a", "b"].map((id) => ({
      id,
      scene: id + ".shape",
      spec: "shot.json",
    })),
    visualPairs: [pair],
  };
  async function review() {
    await writeFile(join(root, "plan.json"), JSON.stringify(plan));
    return JSON.parse(
      await production(["production", "review", "plan.json"], root),
    );
  }
  for (const shot of plan.shots)
    await writeFile(
      join(root, shot.scene),
      'camera { position 0 0 5 }\ncube { name "Hero" }',
    );
  await writeFile(
    join(root, "shot.json"),
    JSON.stringify({ shots: [{ subject: "Hero", times: [0] }] }),
  );
  async function still(name: string, pixels: number[]) {
    await writeFile(
      join(root, name),
      await encodeRgbaPng(Uint8Array.from(pixels), pixels.length / 4, 1),
    );
  }
  await still("a.png", [0, 0, 0, 255]);
  await still("b.png", [255, 0, 0, 255]);
  const ok = await review();
  assert.ok(ok.ok);
  assert.equal(ok.visualPairs[0].meanError, 1 / 3);
  pair.maxMeanError = 0.3;
  plan.visualPairs.push(
    { ...pair, candidate: "wide.png" },
    { ...pair, candidate: "../b.png" },
  );
  await still("wide.png", [255, 0, 0, 255, 255, 0, 0, 255]);
  const fail = await review();
  assert.equal(fail.ok, false);
  assert.equal(fail.visualPairs[0].ok, false);
  assert.match(fail.visualPairs[1].error, /dimensions/);
  assert.match(fail.visualPairs[2].error, /relative/);
  assert.equal(fail.shots[1].issues.length, 3);
  pair.to = "missing";
  await assert.rejects(review(), /shot/);
  pair.to = "b";
  pair.maxMeanError = -1;
  await assert.rejects(review(), /maxMeanError/);
});
