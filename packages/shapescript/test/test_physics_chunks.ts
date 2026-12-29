import { parseArgs } from "../src/cli/args";
import { createHash } from "node:crypto";
import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/cli/main";
import {
  packPhysics,
  samplePhysics,
  unpackPhysics,
} from "../src/cli/physicsChunks";
import {
  encodePhysicsBake,
  decodePhysicsWindow,
  validatePhysicsUpload,
} from "../src/shapescript/physicsBake";

it("samples independent pose chunks, including seams, reversals and a short endpoint", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "poses-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, "in.physics"),
    file = join(dir, "out.m3p");
  const text = fixture();
  await writeFile(source, text);
  const meta = await packPhysics(source, file, 1);
  assert.equal(meta.chunks, 3);
  assert.equal(await unpackPhysics(file), text);
  await assert.rejects(packPhysics(source, file, 1), /EEXIST/);
  for (const time of [1, 2.25, 0.875, 2.125, 0, 1]) {
    const result = await samplePhysics(file, time);
    assert.equal(result.chunk, Math.floor(time));
    assert.equal(result.sourceSha256, meta.sourceSha256);
    assert.ok(result.bytesRead < result.bytes);
    assert.equal(result.poses.length, 2);
    for (const p of result.poses) {
      assert.deepEqual(p.position, [time, p.id + 1, 0]);
      assert.ok(Math.abs((p.quaternion[2] ?? 0) - Math.sin(time)) < 1e-12);
    }
  }
  for (const time of [-1, 2.26, NaN])
    await assert.rejects(samplePhysics(file, time), /outside/);
  const bytes = await readFile(file);
  // A valid directory checksum cannot authorize a disproportionately large read.
  const padded = Buffer.concat([bytes, Buffer.alloc(65536)]);
  const lastEntry = 52 + 2 * 36;
  padded.writeUInt32LE(padded.length, lastEntry);
  const directoryEnd = lastEntry + 40 + padded.readUInt32LE(lastEntry + 36);
  createHash("sha256")
    .update(padded.subarray(0, directoryEnd))
    .digest()
    .copy(padded, directoryEnd);
  await writeFile(file, padded);
  await assert.rejects(samplePhysics(file, 2), /damaged/);
  const flip = (n: number) => {
    bytes[n] = (bytes[n] ?? 0) ^ 1;
  };
  flip(bytes.length - 1);
  await writeFile(file, bytes);
  await samplePhysics(file, 0);
  await assert.rejects(unpackPhysics(file), /damaged/);
  await assert.rejects(samplePhysics(file, 2), /damaged/);
  flip(20);
  await writeFile(file, bytes);
  await assert.rejects(samplePhysics(file, 0), /damaged/);
  await writeFile(file, bytes.subarray(0, 5));
  await assert.rejects(samplePhysics(file, 0), /damaged/);
  await writeFile(source, "{}");
  await assert.rejects(
    packPhysics(source, join(dir, "bad")),
    /Invalid physics bake/,
  );
});

function fixture() {
  const ball = {
    position: [0, 0, 0],
    velocity: [1, 0, 0],
    angularVelocity: [0, 0, 0],
    quaternion: [0, 0, 0, 1],
    radius: 1,
    friction: 0,
    restitution: 0,
  } as const;
  const times = [0, 0.5, 1, 1.5, 2, 2.25];
  return encodePhysicsBake(
    { duration: 2.25, gravity: [0, 0, 0], balls: [ball, ball], boxes: [] },
    [1, 2].map((y) => ({
      times,
      positions: times.flatMap((x) => [x, y, 0]),
      quaternions: times.flatMap((x) => [0, 0, Math.sin(x), Math.cos(x)]),
    })),
    2,
  );
}

it("CLI packs and samples relative paths, preserves existing files and reports syntax errors", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "cache-cli-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "take.physics"), fixture());
  let out = "",
    err = "";
  const cli = (...args: string[]) => {
    out = err = "";
    return run(args, {
      cwd,
      stdout: (s) => {
        out += s;
      },
      stderr: (s) => {
        err += s;
      },
    });
  };
  const pack = [
    "physics-pack",
    "take.physics",
    "-o",
    "cache.m3p",
    "--seconds",
    "1",
  ];
  assert.equal(await cli(...pack), 0, err);
  assert.equal(JSON.parse(out).chunks, 3);
  assert.equal(await cli(...pack), 1);
  assert.match(err, /EEXIST/);
  const sample = ["physics-sample", "cache.m3p"];
  assert.equal(await cli(...sample, "--time", ".25"), 0, err);
  assert.deepEqual(JSON.parse(out).poses[0].position, [0.25, 1, 0]);
  for (const args of [
    sample,
    [...sample, "--time", "Infinity"],
    [...sample, "--unknown"],
    [...pack, "--time", "1"],
    ["physics-pack", "take.physics"],
  ]) {
    assert.equal(await cli(...args), 2, err);
    assert.equal(out, "");
  }
});

it("window reads retain endpoints, check time grids and skip unrelated corrupt chunks", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "window-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const input = join(cwd, "in.physics"),
    file = join(cwd, "out.m3p");
  const script =
    "physics {\n start 1\n duration 4\n ball {\n radius .2\n position 0 2 0\n }\n}";
  await writeFile(join(cwd, "a.shape"), script);
  const args = [
    "bake-physics",
    "a.shape",
    "--engine",
    "builtin",
    "--fps",
    "30",
    "-o",
    "in.physics",
  ];
  assert.equal(await run(args, { cwd, stdout: () => {} }), 0);
  await packPhysics(input, file, 0.5);
  const bytes = await readFile(file);
  // Break chunk six, outside the sampled interval.
  const offset = bytes.readUInt32LE(52 + 4 * 36);
  bytes[offset] = (bytes[offset] ?? 0) ^ 1;
  await writeFile(file, bytes);
  await assert.rejects(unpackPhysics(file));
  const raw = JSON.parse(await readFile(input, "utf8"));
  const sample = await unpackPhysics(file, { from: 1.125, to: 1.125 });
  const path = decodePhysicsWindow(raw.scene, sample).paths[0];
  assert.ok(path);
  assert.deepEqual(path.times, [0, 32 / 30, 33 / 30, 34 / 30, 35 / 30, 4]);
  assert.throws(() => validatePhysicsUpload(sample));
  const bad = JSON.parse(sample);
  bad.indices[1] = 0;
  assert.throws(
    () => decodePhysicsWindow(raw.scene, JSON.stringify(bad)),
    /sample order/,
  );
  // Clamp before/after the take. Include both sides of a shared
  // boundary only once and merge overlapping subframe requests.
  const seams = await unpackPhysics(file, {
    intervals: [
      { from: 7, to: Infinity },
      { from: -3, to: -1 },
      { from: 1 - 1 / 24, to: 1 },
      { from: 1, to: 1.02 },
    ],
  });
  const track = decodePhysicsWindow(raw.scene, seams).paths[0];
  assert.deepEqual(
    track?.times,
    [0, 1, 27, 28, 29, 30, 31, 32, 119, 120].map((i) => i / 30),
  );
  let seen = false,
    err = "";
  assert.equal(
    await run(
      [
        "render",
        "a.shape",
        "--physics",
        "out.m3p",
        "--physics-window",
        "--time",
        "2.125",
        "-o",
        "clip.png",
      ],
      {
        cwd,
        stdout: () => {},
        stderr: (s) => {
          err += s;
        },
        frames: async (job, use) => {
          assert.equal(job.physicsWindow, true);
          assert.equal(job.physicsBake, sample);
          seen = true;
          await use(async () => new Uint8Array([1]));
        },
      },
    ),
    0,
    err,
  );
  assert.ok(seen);
  assert.match(err, /3\/8 chunks/);
  // The two requested poses straddle the damaged chunk. Only load
  // their own chunks plus endpoints, even when seeking backwards.
  const requested = [4.125, 2.125, 4.125];
  const drawn: number[] = [];
  err = "";
  assert.equal(
    await run(
      [
        "render",
        "a.shape",
        "--physics",
        "out.m3p",
        "--physics-window",
        "--times",
        requested.join(","),
        "-o",
        "seeks",
      ],
      {
        cwd,
        stdout: () => {},
        stderr: (s) => {
          err += s;
        },
        frames: async (job, use) => {
          assert.ok(job.physicsBake);
          const samples = decodePhysicsWindow(raw.scene, job.physicsBake)
            .paths[0];
          const selected = [0, 32, 33, 34, 35, 92, 93, 94, 95, 120];
          assert.deepEqual(
            samples?.times,
            selected.map((i) => i / 30),
          );
          assert.deepEqual(
            samples?.positions,
            selected.flatMap((i) =>
              raw.paths[0].positions.slice(3 * i, 3 * i + 3),
            ),
          );
          await use(async (time) => {
            drawn.push(time);
            return new Uint8Array([1]);
          });
        },
      },
    ),
    0,
    err,
  );
  assert.deepEqual(drawn, requested);
  assert.match(err, /4\/8 chunks/);
  await assert.rejects(
    unpackPhysics(file, {
      intervals: [
        { from: 1.125, to: 1.125 },
        { from: 2.7, to: 2.7 },
      ],
    }),
    /damaged/,
  );
  for (const intervals of [[], [{ from: 0, to: NaN }], [{ from: 3, to: 2 }]])
    await assert.rejects(unpackPhysics(file, { intervals }), /damaged/);
  assert.throws(
    () => parseArgs(["inspect", "a.shape", "--physics-window"]),
    /needs --physics/,
  );
});
