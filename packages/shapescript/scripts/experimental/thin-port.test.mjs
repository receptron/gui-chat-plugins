import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

test(
  "WebGPU matches backlit translucency under two lights on plain and wind-instanced GLSL surfaces",
  { skip: !process.env.DAWN_DEPS },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "thin-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const out = join(dir, "comparison");
    execFileSync(
      process.execPath,
      [
        join(import.meta.dirname, "benchmark.mjs"),
        resolve(process.env.DAWN_DEPS),
        out,
        join(import.meta.dirname, "fixtures/thin.shape"),
      ],
      { cwd: resolve(import.meta.dirname, "../..") },
    );
    const read = (name) => JSON.parse(readFileSync(join(out, name), "utf8"));
    const [gpu] = read("webgpu/dawn.json");
    assert.deepEqual(gpu.gaps, []);
    assert.doesNotMatch(
      gpu.said.join("\n"),
      /GPUValidationError|pipeline creation failed/i,
    );
    const { frames } = read("metrics.json");
    assert.equal(frames.length, 2);
    for (const frame of frames) {
      assert.ok(
        frame.meanAbsError < 1 && frame.pctOverThreshold < 4,
        JSON.stringify(frame),
      );
    }
  },
);
