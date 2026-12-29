import { createHash } from "node:crypto";
import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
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

it("keeps engine and solver input selection explicit", () => {
  const args = ["bake-physics", "a.shape", "-o", "take"];
  assert.throws(() => parseArgs([...args, "--engine", "missing"]), /engine/);
  assert.throws(
    () => parseArgs([...args, "--inputs-only", "--engine", "builtin"]),
    /inputs-only/,
  );
  assert.throws(() =>
    parseArgs(["render", "a.shape", "--engine", "cannon", "-o", "f.png"]),
  );
});

it("exports solver inputs, samples both built-in solvers and checks joints", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "bake-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let errors = "",
    output = "";
  const bake = (name: string, ...flags: string[]) =>
    run(["bake-physics", "a.shape", "--fps", "23", "-o", name, ...flags], {
      cwd,
      stdout: (s) => {
        output += s;
      },
      stderr: (s) => {
        errors += s;
      },
    });
  const flight = script.replace("duration 1", "duration .51");
  await writeFile(join(cwd, "a.shape"), flight);
  assert.equal(await bake("inputs", "--inputs-only"), 0, errors);
  const data = JSON.parse(await readFile(join(cwd, "inputs"), "utf8"));
  assert.equal(data.paths, undefined);
  assert.equal(data.times.length, 13);
  assert.equal(data.times.at(-1), 0.51);
  for (const engine of ["builtin", "cannon"]) {
    output = "";
    assert.equal(await bake(engine, "--engine", engine, "--json"), 0, errors);
    const manifest = JSON.parse(output);
    assert.equal(manifest.engine, engine);
    assert.equal(manifest.samplesPerBody, 13);
    assert.equal(manifest.duration, 0.51);
    assert.equal(manifest.packedFloat64Bytes, 13 * 64);
    const raw = await readFile(join(cwd, engine));
    assert.equal(manifest.bytes, raw.length);
    assert.equal(
      manifest.sha256,
      createHash("sha256").update(raw).digest("hex"),
    );
    const text = await readFile(join(cwd, engine), "utf8");
    const path = decodePhysicsBake(data.scene, text).paths[0];
    assert.ok(path);
    assert.deepEqual(path.times, data.times);
    assert.ok(
      Math.abs((path.positions.at(-2) ?? NaN) - (2 - 4.9 * 0.51 ** 2)) < 0.02,
    );
  }
  const joint =
    "physics {\n duration 1\n box {\n mass 1\n size 2 .2 .2\n hinge 0 0 1\n pivot -1 0 0\n motor 1.57\n }\n}";
  await writeFile(join(cwd, "a.shape"), joint);
  assert.equal(await bake("hinge", "--engine", "cannon"), 0, errors);
  const text = await readFile(join(cwd, "hinge"), "utf8");
  sceneOf(joint, undefined, undefined, undefined, (input) =>
    decodePhysicsBake(input, text),
  );
  assert.equal(await bake("bad", "--engine", "builtin"), 1);
  assert.match(errors, /fixed boxes/);
  assert.equal(await bake("bad", "--engine", "physika"), 1);
  assert.match(errors, /joints/);
});

it("replays compressed poses and refuses mismatched scenes before drawing", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "m3p-replay-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const path = join(cwd, "a.shape");
  await writeFile(path, script);
  let error = "",
    draws = 0;
  const cli = (...args: string[]) =>
    run(args, {
      cwd,
      stdout: () => {},
      stderr: (s) => {
        error += s;
      },
      frames: async (job, use) => {
        assert.equal(
          job.physicsBake,
          await readFile(join(cwd, "a.physics"), "utf8"),
        );
        draws++;
        await use(async () => new Uint8Array([1]));
      },
    });
  assert.equal(
    await cli(
      "bake-physics",
      "a.shape",
      "--engine",
      "builtin",
      "-o",
      "a.physics",
    ),
    0,
    error,
  );
  assert.equal(await cli("physics-pack", "a.physics", "-o", "a.m3p"), 0, error);
  const render = [
    "render",
    "a.shape",
    "--physics",
    "a.m3p",
    "--time",
    "1.2",
    "-o",
  ];
  assert.equal(await cli(...render, "good.png"), 0, error);
  await writeFile(path, script.replace("radius .2", "radius .3"));
  assert.equal(await cli(...render, "bad.png"), 1);
  assert.match(error, /scene does not match/);
  assert.equal(draws, 1);
});
