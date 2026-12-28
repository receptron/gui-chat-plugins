import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/cli/main";
const scene = await readFile(
  new URL("../demos/reframe/train.shape", import.meta.url),
  "utf8",
);
const spec = await readFile(
  new URL("../demos/reframe/train.json", import.meta.url),
  "utf8",
);
it("reframes all requested times, preserves scene and comments and leaves originals unchanged", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "reframe-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const input = scene
    .replace("fov .22", "fov .22 // lens")
    .replaceAll("\n", "\r\n");
  await writeFile(join(cwd, "a.shape"), input);
  await writeFile(join(cwd, "a.json"), spec);
  let stdout = "";
  const cli = (file: string, ...args: string[]) => {
    stdout = "";
    return run(
      ["reframe", "a.shape", "--spec", "a.json", "-o", file, ...args],
      {
        cwd,
        stdout: (s) => (stdout += s),
        stderr: () => {},
        frames: async () => {
          throw Error("unexpected browser");
        },
      },
    );
  };
  assert.equal(await cli("b.shape"), 0);
  const report = JSON.parse(stdout);
  assert.ok(report.attempts > 0 && report.attempts <= 8);
  assert.equal(report.history[0].ok, false);
  assert.equal(report.history.at(-1).samples.length, 3);
  const out = await readFile(join(cwd, "b.shape"), "utf8");
  assert.ok(out.includes("// lens\r\n"));
  assert.equal(
    out.slice(out.indexOf("cube")),
    input.slice(input.indexOf("cube")),
  );
  assert.equal(await readFile(join(cwd, "a.shape"), "utf8"), input);
  assert.notEqual(await cli("b.shape"), 0);
  assert.equal(
    await cli("budget.shape", "--min-pixels", "20", "--max-frames", "2"),
    1,
  );
  assert.match(stdout, /Frame budget exceeded/);
  await writeFile(join(cwd, "a.json"), spec.replace("Train", "Missing"));
  assert.equal(await cli("missing.shape"), 1);
  assert.deepEqual((await readdir(cwd)).sort(), [
    "a.json",
    "a.shape",
    "b.shape",
  ]);
});
it("verifies exact height, rejects impossible constraints and preserves a passing script", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "reframe-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const script =
    'camera {\n position 0 0 4\n target 0 0 0\n fov .3\n}\ncube { name "A" }';
  const cli = async (minHeight: number, margin: number, file: string) => {
    await writeFile(
      join(cwd, "spec.json"),
      JSON.stringify({
        shots: [
          { subject: "A", times: [0], minHeight, maxHeight: minHeight, margin },
        ],
      }),
    );
    return run(["reframe", "in.shape", "--spec", "spec.json", "-o", file], {
      cwd,
      stdout: () => {},
      stderr: () => {},
    });
  };
  await writeFile(join(cwd, "in.shape"), script);
  assert.equal(await cli(0.313, 0, "out.shape"), 0);
  const fixed = await readFile(join(cwd, "out.shape"), "utf8");
  await writeFile(join(cwd, "in.shape"), fixed);
  assert.equal(await cli(0.313, 0, "pass.shape"), 0);
  assert.equal(await readFile(join(cwd, "pass.shape"), "utf8"), fixed);
  assert.equal(await cli(0.8, 0.25, "impossible.shape"), 1);
  assert.ok(!(await readdir(cwd)).includes("impossible.shape"));
});
