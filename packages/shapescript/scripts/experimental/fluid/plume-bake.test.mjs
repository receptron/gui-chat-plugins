import { plumeOptions } from "./fluid.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const bake = (...args) =>
  spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./plume-bake.mjs", import.meta.url)), ...args],
    { encoding: "utf8" },
  );
test("rejects oversize bakes before starting Dawn", () => {
  for (const [frames, grid] of [
    ["301", "32"],
    ["0", "64"],
    ["1", "96"],
    ["1.2", "48"],
  ])
    assert.match(bake("invalid.plm", frames, grid).stderr, /RangeError: Usage/);
});
test(
  "plume clip is repeatable and directly seekable",
  { skip: !process.env.DAWN_MODULE },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "plume-"));
    try {
      const run = (name, opts = {}) => {
        const target = join(dir, name);
        const result = bake(target, "12", "32", JSON.stringify(opts));
        assert.equal(result.status, 0, result.stderr);
        return readFileSync(target);
      };
      const a = run("a.plm");
      assert.deepEqual(a, run("b.plm", plumeOptions()));
      const wind = { wind: [0.45, 0.1] };
      const windy = run("wind.plm", wind);
      assert.notDeepEqual(a, windy);
      const custom = { ...wind, sphere: [0.06, -0.18, 0, 0.11] };
      const obstacle = run("sphere.plm", custom);
      assert.notDeepEqual(windy, obstacle);
      assert.deepEqual(obstacle, run("repeat.plm", custom));
      assert.equal(a.toString("ascii", 0, 4), "PLM1");
      assert.deepEqual(
        [4, 8, 12].map((pos) => a.readUInt32LE(pos)),
        [32, 30, 12],
      );
      const size = 32 ** 3;
      assert.equal(a.length, 16 + 12 * size);
      assert.ok(!a.subarray(16, 16 + size).some(Boolean));
      assert.ok(a.subarray(16 + 11 * size).some(Boolean));
      assert.match(bake(join(dir, "a.plm"), "1", "32").stderr, /EEXIST/);
      assert.deepEqual(readFileSync(join(dir, "a.plm")), a);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
test("standalone player validates the cache and omits the simulator", () => {
  const dir = mkdtempSync(join(tmpdir(), "plume-player-"));
  try {
    const path = join(dir, "sample.plm");
    const data = Buffer.alloc(16 + 32 ** 3);
    data.write("PLM1");
    [32, 30, 1].forEach((x, i) => data.writeUInt32LE(x, 4 + i * 4));
    function pack(bytes) {
      writeFileSync(path, bytes);
      return spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("./standalone.mjs", import.meta.url)),
          "--cache",
          path,
        ],
        { encoding: "utf8" },
      );
    }
    const result = pack(data);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /DecompressionStream/);
    assert.doesNotMatch(
      result.stdout,
      /createComputePipeline|from ".\/fluid.mjs"/,
    );
    assert.match(pack(data.subarray(0, 24)).stderr, /Invalid PLM1/);
    for (const offset of [0, 4, 8, 12]) {
      const bad = Buffer.from(data);
      bad[offset] = 0;
      assert.match(pack(bad).stderr, /Invalid PLM1/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects invalid plume settings before starting Dawn", () => {
  for (const opts of [
    null,
    [],
    { other: 1 },
    { wind: [0, 0, 1] },
    { wind: [1, 1] },
    { wind: [NaN, 0] },
    { sphere: [0, 0, 0.1] },
    { sphere: [0, -0.2, 0, 0.2] },
    { sphere: [0.43, 0, 0, 0.1] },
    { sphere: [0, 0, 0, 0] },
  ])
    assert.throws(() => plumeOptions(opts), RangeError);
  assert.match(
    bake("invalid.plm", "1", "32", '{"wind":[2,0]}').stderr,
    /RangeError: wind/,
  );
});
