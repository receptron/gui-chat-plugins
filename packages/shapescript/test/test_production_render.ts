import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { reviewSequence } from "../src/cli/sequence";
import { encodeRgbaPng } from "../src/export/png";

it("renders only bounded shot/time pairs and fails closed on changes or unavailable frames", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "production-render-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pair = {
    from: "a",
    to: "b",
    fromTime: 1.5,
    toTime: 0,
    maxMeanError: 1,
  };
  const plan = {
    tokenBudget: 0,
    shots: ["a", "b"].map((id) => ({
      id,
      scene: id + ".shape",
      spec: "shot.json",
    })),
    renderPairs: [pair],
  };
  const scene =
    'camera { position 0 0 5 }\nanimate {\n name "Hero"\n key 0 position 0 0 0\n key 2 position 0 0 0\n cube {}\n}';
  for (const shot of plan.shots) await writeFile(join(root, shot.scene), scene);
  await writeFile(
    join(root, "shot.json"),
    JSON.stringify({ shots: [{ subject: "Hero", times: [0] }] }),
  );
  const calls: string[] = [];
  const dirs = new Set<string>();
  async function review() {
    await writeFile(join(root, "plan.json"), JSON.stringify(plan));
    return JSON.parse(
      await reviewSequence(
        ["production", "review", "plan.json"],
        root,
        (x) => x,
        async (_cwd, args) => {
          const file = args[1],
            out = args[9];
          assert.ok(file && out && args[3]);
          dirs.add(dirname(file));
          assert.equal(await readFile(file, "utf8"), scene);
          assert.deepEqual(args.slice(4, 9), [
            "--width",
            "640",
            "--height",
            "360",
            "-o",
          ]);
          calls.push(args[3]);
          if (calls.length === 5) throw Error("Browser unavailable");
          if (calls.length === 6)
            await writeFile(join(root, "b.shape"), scene + "\n");
          const data = new Uint8Array(640 * 360 * 4).fill(
            args[3] === "0" ? 255 : 0,
          );
          await writeFile(out, await encodeRgbaPng(data, 640, 360));
        },
      ),
    );
  }
  plan.renderPairs = Array(9).fill(pair);
  await assert.rejects(review(), /up to 8/);
  plan.renderPairs = [{ ...pair, fromTime: -1 }];
  await assert.rejects(review(), /seconds/);
  assert.deepEqual(calls, []);
  plan.renderPairs = [pair];
  const pass = await review();
  assert.ok(pass.ok, JSON.stringify(pass));
  assert.equal(pass.renderPairs[0].meanError, 1);
  plan.renderPairs = [
    { ...pair, maxMeanError: 0 },
    { ...pair, toTime: 3 },
    pair,
    pair,
  ];
  const fail = await review();
  assert.equal(fail.ok, false);
  assert.equal(fail.renderPairs[0].ok, false);
  assert.match(fail.renderPairs[1].error, /duration/);
  assert.match(fail.renderPairs[2].error, /Browser unavailable/);
  assert.match(fail.renderPairs[3].error, /changed/);
  assert.deepEqual(calls, ["1.5", "0", "1.5", "0", "1.5", "1.5"]);
  for (const shot of fail.shots) assert.equal(shot.issues.length, 4);
  for (const dir of dirs) await assert.rejects(stat(dir), /ENOENT/);
});
