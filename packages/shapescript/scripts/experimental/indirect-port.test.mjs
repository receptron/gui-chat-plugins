// With the WebGL CLI built, set DAWN_DEPS to the benchmark's deps directory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test(
  "WebGPU indirect light matches WebGL with MSAA, lens and individual controls",
  {
    skip: !process.env.DAWN_DEPS,
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "indirect-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const out = join(dir, "comparison");
    const fixture = join(import.meta.dirname, "fixtures/ao.shape");
    const scene = readFileSync(fixture, "utf8");
    const variants = [
      [
        "lens",
        " ao 1.5\n reach .85\n bounce 1.2\n aperture 5\n focus 5\n bloom .2",
      ],
      ["occlusion", " ao 1.5"],
      ["bounce", " bounce 1.2"],
      [
        "adaptive",
        " bounce 1.2\n bounces 3\n reach .85\n autoExposure .75\n samples 4",
      ],
      ["meter", " autoExposure 1"],
    ].map(([name, options]) => {
      const path = join(dir, name + ".shape");
      writeFileSync(
        path,
        scene.replace(/postprocess \{[^}]*\}/, `postprocess {\n${options}\n}`),
      );
      return path;
    });
    execFileSync(
      process.execPath,
      [
        join(import.meta.dirname, "benchmark.mjs"),
        resolve(process.env.DAWN_DEPS),
        out,
        fixture,
        join(import.meta.dirname, "fixtures/probes.shape"),
        join(import.meta.dirname, "fixtures/anisotropy.shape"),
        ...variants,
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
    for (const frame of read("metrics.json").frames) {
      assert.ok(
        frame.meanAbsError < 0.5 && frame.pctOverThreshold < 1,
        JSON.stringify(frame),
      );
    }
  },
);
