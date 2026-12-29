// Build the WebGL CLI and set DAWN_DEPS to the benchmark's deps directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

test(
  "WebGPU snow matches WebGL from distant drifts down to individual grains",
  { skip: !process.env.DAWN_DEPS },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "snow-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const out = join(dir, "comparison");
    const fixture = join(import.meta.dirname, "fixtures/snow.shape");
    // Cross the grain cutoff, then approach the surface in grazing light.
    const distant = join(dir, "distant.shape");
    writeFileSync(
      distant,
      readFileSync(fixture, "utf8")
        .replace("position 0 1 2", "position 0 4 8")
        .replace("size 6 6", "size 24 24")
        .replace("orientation 0 .6 -.12", "orientation 0 .85 -.04"),
    );
    execFileSync(
      process.execPath,
      [
        join(import.meta.dirname, "benchmark.mjs"),
        resolve(process.env.DAWN_DEPS),
        out,
        fixture,
        distant,
      ],
      { cwd: resolve(import.meta.dirname, "../..") },
    );
    const read = (name) => JSON.parse(readFileSync(join(out, name), "utf8"));
    for (const entry of read("webgpu/dawn.json")) {
      assert.deepEqual(entry.gaps, []);
      assert.doesNotMatch(
        entry.said.join("\n"),
        /GPUValidationError|pipeline creation failed/i,
      );
    }
    // A few bright grains may disagree, even for a very close match overall.
    for (const frame of read("metrics.json").frames) {
      assert.ok(
        frame.meanAbsError < 0.5 && frame.pctOverThreshold < 1,
        JSON.stringify(frame),
      );
    }
  },
);
