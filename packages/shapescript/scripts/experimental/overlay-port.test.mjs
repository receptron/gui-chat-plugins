import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

test(
  "WebGPU preserves animated Japanese titles, including glyph holes and timing",
  { skip: !process.env.DAWN_DEPS },
  (t) => {
    const root = resolve(import.meta.dirname, "../..");
    const { PNG } = createRequire(
      resolve(process.env.DAWN_DEPS, "package.json"),
    )("pngjs");
    const out = mkdtempSync(join(tmpdir(), "title-"));
    t.after(() => rmSync(out, { recursive: true, force: true }));
    const frames = (backend) => {
      const dir = join(out, backend);
      execFileSync(
        process.execPath,
        [
          "dist/mulmo3d.mjs",
          "render",
          "examples/overlays/timeline-ja.shape",
          "--fonts",
          "../share-site/worker/public/fonts/v1",
          "--width",
          "640",
          "--height",
          "360",
          "--times",
          "0,4,0",
          "--backend",
          backend,
          "-o",
          dir,
        ],
        { cwd: root },
      );
      return [1, 2, 3].map(
        (n) =>
          PNG.sync.read(readFileSync(join(dir, "frame-000" + n + ".png"))).data,
      );
    };
    const [start, shown, replay] = frames("webgpu");
    const reference = frames("webgl")[1];
    assert.deepEqual(start, replay);
    let ink = 0,
      error = 0;
    for (let i = 0; i < 640 * 80 * 4; i += 4) {
      if (shown[i] > 180 && start[i] < 120) ink++;
      error += Math.abs(shown[i] - reference[i]);
    }
    assert.ok(ink > 700, "missing heading");
    assert.ok(error / (640 * 80) < 4, `heading MAE ${error / (640 * 80)}`);
  },
);
