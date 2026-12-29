import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { production } from "../src/cli/production";
import { encodeRgbaPng } from "../src/export/png";

it("queues failed diagnostics once per role, then each affected cut", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "production-handoffs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const scene = 'camera { position 0 0 5 }\ncube { name "Hero" }';
  await writeFile(
    join(root, "a.shape"),
    "light { color 1 1 1 }\nbackground 1 1 1\n" + scene,
  );
  await writeFile(join(root, "b.shape"), "light { color 1 0 0 }\n" + scene);
  await writeFile(
    join(root, "a.json"),
    JSON.stringify({ shots: [{ subject: "Hero", times: [0] }] }),
  );
  await writeFile(
    join(root, "b.json"),
    JSON.stringify({
      shots: [
        { subject: "Hero", times: [0, 1], maxHeight: 0 },
        { subject: "Gone", times: [0] },
      ],
    }),
  );
  for (const [name, red] of [
    ["a.png", 0],
    ["b.png", 255],
  ] as const)
    await writeFile(
      join(root, name),
      await encodeRgbaPng(new Uint8Array([red, 0, 0, 255]), 1, 1),
    );
  const plan = {
    tokenBudget: 3,
    locks: ["light", "background"],
    shots: ["a", "b", "absent"].map((id) => ({
      id,
      scene: id + ".shape",
      spec: id + ".json",
      roles: [{ name: "camera", reserve: 1 }],
    })),
    visualPairs: [
      {
        from: "a",
        to: "b",
        reference: "a.png",
        candidate: "b.png",
        maxMeanError: 0,
      },
    ],
  };
  async function review(...args: string[]) {
    await writeFile(join(root, "plan.json"), JSON.stringify(plan));
    return JSON.parse(
      await production(["production", "review", "plan.json", ...args], root),
    );
  }
  const result = await review("--handoffs", "--repair-out", "take");
  assert.equal(result.ok, false);
  assert.deepEqual(
    JSON.parse(await readFile(join(root, "take/review.json"), "utf8")),
    result,
  );
  const [continuity, animation, lighting, camera, producer, critic] =
    result.handoffs;
  assert.deepEqual(
    result.handoffs.map((item: { role: string }) => item.role),
    ["continuity", "animation", "lighting", "camera", "producer", "critic"],
  );
  assert.equal(continuity.evidence[0].issue, "Missing background");
  assert.equal(continuity.evidence[1].subject, "Gone");
  assert.equal(animation.evidence[0].time, 1);
  assert.equal(lighting.evidence[0].referenceShot, "a");
  assert.deepEqual(lighting.dependsOn, []);
  assert.deepEqual(camera.dependsOn, [continuity.id, animation.id]);
  assert.deepEqual(camera.evidence, [result.shots[1].report.samples[0]]);
  assert.deepEqual(producer.shotIds, ["absent"]);
  assert.deepEqual(critic.shotIds, ["a", "b"]);
  assert.deepEqual(critic.dependsOn, [
    continuity.id,
    animation.id,
    lighting.id,
    camera.id,
  ]);
  assert.equal(critic.evidence[0].meanError, 1 / 3);
  const { reviewSha256, ready, blocked: waiting } = result.coordination;
  assert.deepEqual(ready, [
    continuity.id,
    animation.id,
    lighting.id,
    producer.id,
  ]);
  assert.deepEqual(
    waiting,
    [camera, critic].map((task) => ({
      id: task.id,
      waitingFor: task.dependsOn,
    })),
  );
  async function resume(completed: unknown) {
    await writeFile(
      join(root, "log.json"),
      JSON.stringify({ reviewSha256, completed }),
    );
    return review("--handoffs", "--completed", "log.json", "--jobs", "1");
  }
  const done = [animation.id, continuity.id];
  const resumed = await resume(done);
  assert.equal(resumed.ok, false);
  assert.deepEqual(resumed.coordination.completed, done);
  assert.deepEqual(resumed.coordination.ready, [
    lighting.id,
    camera.id,
    producer.id,
  ]);
  assert.deepEqual(resumed.coordination.blocked, [
    { id: critic.id, waitingFor: [lighting.id, camera.id] },
  ]);
  const all = await resume([
    ...done,
    camera.id,
    lighting.id,
    producer.id,
    critic.id,
  ]);
  assert.equal(all.ok, false);
  assert.deepEqual(all.coordination.ready, []);
  assert.deepEqual(all.coordination.blocked, []);
  await assert.rejects(
    resume([animation.id, camera.id, continuity.id]),
    /Unmet dependencies/,
  );
  await assert.rejects(resume([lighting.id, lighting.id]), /duplicate/);
  await assert.rejects(resume(["task-0"]), /Unknown/);
  await assert.rejects(review("--completed", "log.json"), /production review/);
  await assert.rejects(
    review("--handoffs", "--completed", "log.json", "--repair-out", "late"),
    /production review/,
  );
  // Same contract checks and diagnostics, different input bytes.
  await writeFile(join(root, "a.json"), " ", { flag: "a" });
  await assert.rejects(resume(done), /Stale/);
  plan.tokenBudget = 0;
  assert.equal("handoffs" in (await review()), false);
  const blocked = await review("--handoffs");
  assert.deepEqual(blocked.shots, []);
  assert.deepEqual(blocked.coordination.ready, ["task-1"]);
  await assert.rejects(resume(["task-1"]), /Stale/);
  for (const invalid of [
    null,
    { completed: true },
    { completed: [], extra: true },
  ]) {
    await writeFile(
      join(root, "log.json"),
      JSON.stringify(
        invalid && {
          reviewSha256: blocked.coordination.reviewSha256,
          ...invalid,
        },
      ),
    );
    await assert.rejects(
      review("--handoffs", "--completed", "log.json"),
      /Expected|Unknown/,
    );
  }
  assert.equal(blocked.handoffs.length, 1);
  assert.deepEqual(blocked.handoffs[0].evidence, [blocked.budget]);
});
