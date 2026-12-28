import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeRgbaPng } from "../src/export/png";
import { material } from "../src/cli/material";
import { srgb } from "../src/cli/materialImage";

it("recovers opposing lights and shared highlight width from registered swatches", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-lights-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  async function map(
    name: string,
    paint: (x: number, y: number, z: number) => number[],
    size = 32,
  ) {
    const pixels = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const x = ((i % size) - size / 2) / size,
        y = (Math.floor(i / size) - size / 2) / size,
        z = Math.sqrt(1 - x * x - y * y);
      pixels.set([...paint(x, y, z), 255], i * 4);
    }
    await writeFile(join(dir, name), await encodeRgbaPng(pixels, size, size));
  }
  await map("normal", (...n) => n.map((x) => (x + 1) * 127.5));
  await map("flat", () => [128, 128, 255]);
  await map("paint", () => Array(3).fill(srgb(0.4)));
  await map("tiny", () => [50, 50, 50], 4);
  for (const dx of [-0.6, 0.6])
    for (const gloss of [0.3, 0]) {
      await map(String(dx) + "-" + gloss, (x, _y, z) => {
        const level =
          0.4 * (0.12 + 0.75 * (x * dx + z * 0.8)) +
          gloss * ((x * dx + z * 1.8) / Math.hypot(dx, 1.8)) ** 32;
        return Array(3).fill(srgb(level));
      });
    }
  const run = (...files: string[]) =>
    material(["material", "lighting", ...files], dir);
  const fit = JSON.parse(await run("normal", "paint", "./-0.6-0.3", "0.6-0.3"));
  assert.equal(fit.exponent, 32);
  assert.ok(fit.rmse < 0.006 && fit.rmse < fit.diffuseOnlyRmse * 0.2);
  for (const [i, l] of fit.lights.entries()) {
    assert.deepEqual(l.capture.warnings, []);
    assert.ok(l.capture.ambientOnlyRmse > l.rmse);
    assert.ok(Math.abs(l.direction[0] - (i ? 0.6 : -0.6)) < 0.02);
    assert.ok(Math.abs(l.specular - 0.3) < 0.02);
    assert.ok(Math.abs(l.diffuse - 0.75) < 0.04);
  }
  const matte = JSON.parse(await run("normal", "paint", "0.6-0"));
  assert.equal(matte.exponent, null);
  assert.equal(matte.lights[0].specular, 0);
  await t.test("diagnoses compromised lighting captures", async () => {
    // Contrast in a patterned albedo alone gives no evidence for a light direction.
    await map("pattern", (x) => Array(3).fill(x < 0 ? 80 : 170));
    const uniform = JSON.parse(await run("normal", "pattern", "pattern"))
      .lights[0];
    assert.equal(uniform.capture.ambientOnlyRmse, 0);
    assert.match(uniform.capture.warnings.join(" "), /Weak directional signal/);
    await map("clipped", () => [80, 255, 80]);
    await assert.rejects(
      run("normal", "paint", "clipped"),
      /usable 0\/1024, clipped 1024/,
    );
    await map("badNormal", (...n) =>
      n[0] < -0.25 ? [0, 0, 0] : n.map((x) => (x + 1) * 127.5),
    );
    await map("darkPaint", (x) => Array(3).fill(x < -0.375 ? 0 : 120));
    await map("shadows", (x, y) => {
      if (x < -0.4375) return [255, 10, 10];
      if (x < 0) return [4, 4, 4];
      return Array(3).fill((y * 32) % 2 === 0 ? 50 : 180);
    });
    const degraded = JSON.parse(await run("badNormal", "darkPaint", "shadows"))
      .lights[0];
    assert.equal(degraded.samples, 768);
    const {
      gridSamples,
      clipped,
      darkAlbedo,
      invalidNormals,
      nearBlack,
      warnings,
    } = degraded.capture;
    assert.deepEqual(
      [gridSamples, clipped, darkAlbedo, invalidNormals, nearBlack],
      [1024, 64, 64, 128, 256],
    );
    assert.match(warnings.join(" "), /Reduce exposure/);
    assert.match(warnings.join(" "), /near black/);
    assert.match(warnings.join(" "), /Large residual/);
  });
  await assert.rejects(run("flat", "paint", "0.6-0"), /normals varying/);
  await assert.rejects(run("normal", "paint", "tiny"), /same dimensions/);
  await assert.rejects(run("normal", "paint"), /1–6/);
});
