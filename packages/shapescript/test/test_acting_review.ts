import { it } from "node:test";
import assert from "node:assert/strict";
import { actingReview } from "../src/cli/actingReview";
import { run } from "../src/cli/main";
it("reviews final contacts and head angles without drawing, in the requested order", async () => {
  const args = [
    "acting-review",
    "demos/acting/Rail.shape",
    "--subject",
    "Passenger",
    "--times",
    "1,2,1",
  ];
  const r = await actingReview(args, process.cwd());
  assert.ok(r.ok);
  assert.deepEqual(r.samples[0], r.samples[2]);
  assert.ok(r.contacts.some((c) => c.bone === "hand right" && c.slip < 0.0001));
  assert.ok(r.contacts.some((c) => c.bone === "foot left"));
  let stdout = "";
  assert.equal(
    await run([...args, "--max-turn", "20"], {
      stdout: (s) => (stdout = s),
      stderr: () => {},
    }),
    1,
  );
  assert.match(JSON.parse(stdout).issues[0], /head turn/);
  await assert.rejects(
    actingReview([...args.slice(0, -1), "10"], process.cwd()),
    /outside scene/,
  );
  await assert.rejects(
    actingReview([...args, "--max-slip", "-1"], process.cwd()),
    /max-slip/,
  );
});
