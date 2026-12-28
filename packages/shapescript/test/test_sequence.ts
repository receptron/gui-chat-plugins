import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { production } from "../src/cli/production";

it("checks continuity and framing concurrently, suggests tagged fixes and reserves reported tokens before opening scenes", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sequence-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const plan = {
    tokenBudget: 99,
    locks: ["light", "define.Coat"],
    lessons: [
      {
        tag: "wide",
        action: "Increase FOV",
        reason: "Keep the subject in view",
      },
    ],
    shots: ["a", "b"].map((id) => ({
      id,
      scene: id + ".shape",
      spec: "shot.json",
      tags: id === "a" ? ["wide"] : [],
      roles: [{ name: "camera", used: 20, reserve: 30 }],
    })),
  };
  async function review(jobs: string) {
    await writeFile(join(root, "sequence.json"), JSON.stringify(plan));
    return JSON.parse(
      await production(
        ["production", "review", "sequence.json", "--jobs", jobs],
        root,
      ),
    );
  }
  await assert.rejects(review("5"), /jobs/);
  const excess = await review("2");
  assert.ok(!excess.ok && !excess.shots.length);
  assert.deepEqual(excess.budget, { limit: 99, used: 40, reserved: 60 });
  plan.tokenBudget = 100;
  const scene =
    'define Coat .5\nlight { color 1 1 1 1 }\ncamera { position 0 0 5 }\ncube { name "Hero" }';
  await writeFile(
    join(root, "shot.json"),
    JSON.stringify({ shots: [{ subject: "Hero", times: [0] }] }),
  );
  await writeFile(join(root, "a.shape"), scene);
  await writeFile(join(root, "b.shape"), "\n" + scene);
  const ok = await review("2");
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.equal(ok.jobs, 2);
  assert.equal(ok.shots[0].advice.length, 1);
  assert.equal(ok.shots[1].advice.length, 0);
  await writeFile(
    join(root, "b.shape"),
    scene.replace(".5", ".2").replace("Hero", "Other"),
  );
  const bad = await review("1");
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.shots[1].issues, [
    "Continuity mismatch for define.Coat",
  ]);
  assert.equal(bad.shots[1].report.ok, false);
});
