import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { production } from "../src/cli/production";

it("replays only tagged camera repairs and records decisions without editing originals", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "production-repair-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scene = await readFile(
    new URL("../demos/reframe/train.shape", import.meta.url),
    "utf8",
  );
  const spec = await readFile(
    new URL("../demos/reframe/train.json", import.meta.url),
    "utf8",
  );
  await writeFile(join(root, "train.shape"), scene);
  await writeFile(
    join(root, "other.shape"),
    scene.replace("background .48", "background .4"),
  );
  await writeFile(join(root, "train.json"), spec);
  await writeFile(join(root, "missing.json"), spec.replace("Train", "Absent"));
  const lesson = {
    tag: "wide",
    action: "Fit train",
    reason: "Avoid clipping",
    repair: "reframe",
  };
  const plan = {
    tokenBudget: 0,
    locks: ["background"],
    lessons: [lesson],
    shots: ["fix", "manual", "missing", "mismatch"].map((id) => ({
      id,
      scene: id === "mismatch" ? "other.shape" : "train.shape",
      spec: id === "missing" ? "missing.json" : "train.json",
      tags: id === "manual" ? [] : ["wide"],
    })),
  };
  async function review(...args: string[]) {
    await writeFile(join(root, "plan.json"), JSON.stringify(plan));
    return JSON.parse(
      await production(["production", "review", "plan.json", ...args], root),
    );
  }
  const args = ["--repair-out", "fixed", "--handoffs"];
  const result = await review(...args);
  assert.equal(result.ok, false);
  const [fix, manual, missing, mismatch] = result.shots;
  assert.equal(fix.decision.status, "adopted");
  assert.ok(fix.decision.attempts > 0 && fix.decision.attempts <= 8);
  assert.equal(fix.report.ok, true);
  assert.ok(
    result.handoffs.every(
      (task: { shotIds: string[] }) => !task.shotIds.includes("fix"),
    ),
  );
  assert.equal(fix.report.samples.length, 3);
  assert.equal(manual.decision.status, "skipped");
  assert.equal(missing.decision.status, "rejected");
  assert.equal(mismatch.decision.status, "skipped");
  assert.match(mismatch.issues.join(), /Continuity/);
  assert.deepEqual((await readdir(join(root, "fixed"))).sort(), [
    "1.shape",
    "review.json",
  ]);
  assert.deepEqual(
    JSON.parse(await readFile(join(root, "fixed", "review.json"), "utf8")),
    result,
  );
  assert.equal(await readFile(join(root, "train.shape"), "utf8"), scene);
  await assert.rejects(review(...args), /EEXIST/);
  await assert.rejects(review("--repair-out", "../outside"), /directory/);
  plan.shots.splice(1);
  assert.equal((await review()).ok, false);
  assert.ok(plan.shots[0]);
  plan.shots[0].scene = "fixed/1.shape";
  const pass = await review("--repair-out", "again", "--handoffs");
  assert.deepEqual(pass.handoffs, []);
  assert.ok(pass.ok);
  assert.equal(pass.shots[0].decision.status, "skipped");
  lesson.repair = "shell";
  await assert.rejects(review(), /repair/);
});
