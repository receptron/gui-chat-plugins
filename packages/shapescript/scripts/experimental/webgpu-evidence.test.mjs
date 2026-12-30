import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The CLI and webgpu npm module must be installed next to one another.
test(
  "WebGPU sees the foreground, distinguishes clipping and preserves colour after a probe",
  { skip: !process.env.MULMO3D_GPU_CLI },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "gpu-inspect-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const cli = resolve(process.env.MULMO3D_GPU_CLI);
    const run = (command, ...args) =>
      execFileSync(
        process.execPath,
        [
          cli,
          command,
          join(import.meta.dirname, "../../demos/review/Eclipse.shape"),
          "--backend",
          "webgpu",
          "--width",
          "380",
          "--height",
          "230",
          ...args,
        ],
        { encoding: "utf8" },
      );
    const frames = join(dir, "frames");
    const plain = join(dir, "plain");
    run(
      "render",
      "--times",
      "0,1,2,0",
      "--evidence",
      "--preview",
      join(dir, "report.html"),
      "-o",
      frames,
    );
    run("render", "--times", "0,1,2,0", "-o", plain);
    const data = [1, 2, 3, 4].map((i) => {
      const file = "frame-000" + i;
      assert.deepEqual(
        readFileSync(join(frames, file + ".png")),
        readFileSync(join(plain, file + ".png")),
      );
      return JSON.parse(readFileSync(join(frames, file + ".json"), "utf8"));
    });
    const amber = (f) => f.objects.find((o) => o.name === "Amber");
    assert.equal(data[0].backend, "webgpu");
    assert.ok(amber(data[0]).meanLuminance > 0);
    assert.equal(data[0].camera.world.length, 16);
    assert.equal(amber(data[1]).occluded, true);
    assert.equal(
      data[1].objects[amber(data[1]).occlusionSample.frontId - 1].name,
      "Pillar",
    );
    assert.equal(amber(data[2]).outsideFrustum, true);
    assert.equal(data[3].repeat.identicalPng, true);
    const report = JSON.parse(run("inspect", "--json", "--time", "1"));
    assert.deepEqual(report.checks, data[1].checks);
    assert.match(report.checks[0].advice, /Pillar/);
  },
);
