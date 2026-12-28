import assert from "node:assert/strict";
import { it } from "node:test";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

it("protects existing prototypes and refuses non-shape output before rendering", () => {
  const cwd = mkdtempSync(join(tmpdir(), "impostor-apply-"));
  try {
    const run = (out: string) =>
      spawnSync(
        process.execPath,
        [
          join(import.meta.dirname, "../scripts/calibrate-impostor.mjs"),
          "--apply",
          out,
        ],
        { cwd, encoding: "utf8" },
      );
    const path = join(cwd, "model.shape");
    writeFileSync(path, "cube");
    const existing = run("model.shape");
    assert.equal(existing.status, 1);
    assert.match(existing.stderr, /already exists/);
    assert.equal(readFileSync(path, "utf8"), "cube");
    assert.match(run("invalid.txt").stderr, /--apply OUT.shape/);
    assert.equal(existsSync(join(cwd, "oak.html")), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
