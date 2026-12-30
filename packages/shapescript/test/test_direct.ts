import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, type WithFrames } from "../src/cli/main";
import { inspectionOf } from "../src/cli/passData";

it("direct ranks complete takes, measures children and never overwrites", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "direct-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const scene = await readFile(
    new URL("../demos/review/DuskTrain.shape", import.meta.url),
    "utf8",
  );
  await writeFile(join(cwd, "train.shape"), scene);
  await writeFile(
    join(cwd, "spec.json"),
    await readFile(new URL("../demos/reframe/train.json", import.meta.url)),
  );
  let calls = 0,
    hidden = false,
    stdout = "";
  const frames: WithFrames = async ({ script }, use) => {
    await use(
      async () => {
        calls++;
        return new Uint8Array([1]);
      },
      {
        async pass() {
          throw Error("unexpected pass");
        },
        async inspect(time) {
          const report = inspectionOf(
            [
              { id: 1, name: "Train", parent: null, drawables: 0 },
              { id: 2, name: "cab", parent: 1, drawables: 1 },
            ],
            Array(20).fill(hidden && time === 1 ? 0 : 2),
            5,
            4,
            time,
          );
          return {
            ...report,
            backend: "webgpu" as const,
            objects: report.objects.map((o) => ({
              ...o,
              meanLuminance: script.includes("1 .94 .86 0.32") ? 0.18 : 0.02,
            })),
          };
        },
      },
    );
  };
  const cli = (dest: string, count: number) =>
    run(
      [
        "direct",
        "train.shape",
        "--spec",
        "spec.json",
        "-o",
        dest,
        "--max-frames",
        String(count),
      ],
      { cwd, frames, stdout: (s) => (stdout = s), stderr: () => {} },
    );
  assert.equal(await cli("result", 24), 0);
  const result = JSON.parse(stdout);
  assert.equal(calls, result.frames);
  assert.ok(calls <= 24);
  assert.equal(result.takes[0].eligible, false);
  assert.equal(result.takes[0].samples[0].pixels, 20);
  const selected = await readFile(
    join(cwd, "result", "selected.shape"),
    "utf8",
  );
  assert.match(selected, /1 .94 .86 0.32/);
  assert.equal(
    await readFile(join(cwd, "result", result.selected), "utf8"),
    selected,
  );
  assert.equal(await readFile(join(cwd, "train.shape"), "utf8"), scene);
  assert.notEqual(await cli("result", 24), 0);
  hidden = true;
  calls = 0;
  assert.equal(await cli("hidden", 8), 1);
  assert.equal(calls, 6);
  assert.equal(JSON.parse(stdout).selected, null);
  assert.ok(!(await readdir(join(cwd, "hidden"))).includes("selected.shape"));
  assert.notEqual(await cli("short", 2), 0);
  assert.equal(calls, 6);
});
