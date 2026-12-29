import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewTeam } from "./review-team.mjs";
const handoffs = ["animation", "lighting", "camera", "critic"].map(
  (role, i) => ({
    id: "task-" + (i + 1),
    role,
    shotIds: ["bay"],
    evidence: [],
    nextAction: "check",
    dependsOn: [[], [], ["task-1"], ["task-2", "task-3"]][i],
  }),
);
test("independent reviewers run together and the critic receives ordered advice", async () => {
  const started = [];
  const rows = await reviewTeam({ handoffs }, async ({ task, previous }) => {
    started.push(task.id);
    await Promise.resolve();
    if (task.id === "task-1") assert.equal(started.length, 2);
    assert.deepEqual(
      previous.map((r) => r.advice),
      task.dependsOn,
    );
    return task.id;
  });
  assert.deepEqual(
    rows.map((r) => r.advice),
    handoffs.map((t) => t.id),
  );
});
test("failed review blocks only its downstream tasks", async () => {
  const rows = await reviewTeam({ handoffs }, async ({ task }) =>
    task.role === "animation" ? "" : "advice",
  );
  assert.deepEqual(
    rows.map((r) => r.status),
    ["failed", "reviewed", "blocked", "blocked"],
  );
});
test("reject cycles before inference", async () => {
  let calls = 0;
  await assert.rejects(
    reviewTeam(
      {
        handoffs: [
          ...handoffs,
          { ...handoffs[0], id: "task-5", dependsOn: ["task-5"] },
        ],
      },
      () => calls++,
    ),
  );
  assert.equal(calls, 0);
});
test("resumed review skips accepted tasks and keeps them as context", async () => {
  const rows = await reviewTeam(
    { handoffs, coordination: { completed: ["task-1"] } },
    async ({ task, previous }) => {
      if (task.role === "camera") return previous[0].status;
      return "advice";
    },
  );
  assert.equal(rows[0].status, "completed");
  assert.equal(rows[2].advice, "completed");
});
