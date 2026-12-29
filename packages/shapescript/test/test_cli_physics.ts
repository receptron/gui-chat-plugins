import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "../src/cli/args";
import { run } from "../src/cli/main";
import { sceneOf } from "../src/cli/check";
import {
  encodePhysicsBake,
  decodePhysicsBake,
} from "../src/shapescript/physicsBake";

const script = `physics {
 start 1
 duration 1
 ball {
 radius .2
 position 0 2 0
 }
}`;

it("only explicit physics baking accepts Python sampling options", () => {
  const cmd = ["bake-physics", "test.shape", "-o", "poses.physics"];
  assert.throws(() => parseArgs([...cmd, "--fps", "2.5"]), /whole/);
  assert.throws(
    () => parseArgs([...cmd, "--preview", "poses.physics"]),
    /html/,
  );
  assert.throws(() =>
    parseArgs(["check", "test.shape", "--physics", "poses.physics"]),
  );
  assert.throws(
    () =>
      sceneOf("cube", undefined, undefined, undefined, () => {
        throw Error("unexpected");
      }),
    /physics block/,
  );
});

it("render forwards the validated bake without Python and rejects a changed collider", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "replay-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let text = "";
  sceneOf(script, undefined, undefined, undefined, (input) => {
    text = encodePhysicsBake(
      input,
      [
        {
          times: [0, 1],
          positions: [0, 2, 0, 0, 1, 0],
          quaternions: [0, 0, 0, 1, 0, 0, 0, 1],
        },
      ],
      1,
    );
    return decodePhysicsBake(input, text);
  });
  assert.equal(
    sceneOf(script, undefined, undefined, undefined, (s) =>
      decodePhysicsBake(s, text),
    ).duration,
    2,
  );
  await writeFile(join(cwd, "poses.physics"), text);
  let calls = 0,
    errors = "";
  const render = () =>
    run(
      [
        "render",
        "scene.shape",
        "--physics",
        "poses.physics",
        "-o",
        "frame.png",
      ],
      {
        cwd,
        stdout: () => {},
        stderr: (s) => {
          errors += s;
        },
        frames: async (job, use) => {
          calls++;
          assert.equal(job.physicsBake, text);
          await use(async () => new Uint8Array([1]));
        },
      },
    );
  await writeFile(join(cwd, "scene.shape"), script);
  assert.equal(await render(), 0, errors);
  await writeFile(
    join(cwd, "scene.shape"),
    script.replace("radius .2", "radius .3"),
  );
  assert.equal(await render(), 1);
  assert.match(errors, /scene does not match/);
  assert.equal(calls, 1);
});
