import { it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Mesh } from "three";
import { attachVertexCache } from "../src/cli/vertexReplay";
import { createModelDisplay } from "../src/display/instancing";
import { createModelPlayback } from "../src/display/playback";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

it("keeps all 54 ribbon roots pinned to the animated rail on fractional seeks", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "tassels-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "silk.json");
  const base = join(import.meta.dirname, "../demos/physics/tassels");
  execFileSync(process.execPath, [base + ".mjs", file]);
  const model = astToThreeJS(
    parseShapeScript(readFileSync(base + ".shape", "utf8")),
  );
  attachVertexCache(model, readFileSync(file, "utf8"));
  const rail = model.getObjectByName("Rail"),
    strands = model.getObjectByName("Vermilion");
  assert.ok(rail && strands instanceof Mesh);
  const display = createModelDisplay(model);
  const playback = createModelPlayback(display, { time: 0, playing: false });
  assert.ok(playback);
  t.after(() => {
    playback.dispose();
    display.dispose();
    strands.geometry.dispose();
    strands.material.dispose();
  });
  const p = strands.geometry.getAttribute("position");
  const x = (i: number) => p.getX(i) - rail.position.x;
  const rest = Array.from({ length: 54 }, (_, i) => x(i * 22));
  const tip = x(20);
  playback.seek(0.625);
  assert.ok(Math.abs(rail.position.x - 0.21) < 0.001);
  assert.ok(Math.abs(x(20) - tip) > 0.02);
  for (const time of [5, 3.832, 1.2, 0]) {
    playback.seek(time);
    rest.forEach((value, i) => assert.ok(Math.abs(value - x(i * 22)) < 0.001));
  }
  assert.equal(x(20), tip);
});
