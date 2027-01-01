// node fit-depth.mjs [input.json] > output.json   (defaults to stdin)
// Square pixels, row-major RGB in [0,255], linear camera normals (+Y up,
// +Z toward camera). Base depth and pixel spacing use the same scene units.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function check(name, values, count, min = -Infinity, max = Infinity) {
  if (!Array.isArray(values) || values.length !== count)
    throw new Error(`${name} needs ${count} flat numbers`);
  for (const x of values)
    if (!Number.isFinite(x) || x < min || x > max)
      throw new Error(
        `Invalid ${name} sample (expected finite ${min} to ${max})`,
      );
}

function fit({
  width,
  height,
  normals,
  base,
  mask,
  spacing = 1,
  screen = 0.04,
  iterations = 100,
}) {
  const n = width * height;
  if (
    ![width, height, n, iterations].every(
      (x) => Number.isSafeInteger(x) && x > 0,
    )
  )
    throw new Error("width, height and iterations must be positive integers");
  if (![screen, spacing].every((x) => Number.isFinite(x) && x > 0))
    throw new Error("screen and spacing must be finite and positive");
  check("normals", normals, 3 * n, 0, 255);
  check("base", base, n);
  if (mask !== undefined) check("mask", mask, n, 0, 1);

  const weight = new Float64Array(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = normals[i * 3] - 127.5,
      y = normals[i * 3 + 1] - 127.5,
      z = normals[i * 3 + 2] - 127.5;
    // Ignore grazing, back-facing and nearly zero vectors before dividing.
    if (z <= Math.max(1, 0.2 * Math.hypot(x, y, z))) continue;
    weight[i] = mask?.[i] ?? 1;
    dx[i] = (-spacing * x) / z;
    dy[i] = (spacing * y) / z; // image row increases downward
  }
  // Minimize edge gradient error plus screen * squared residual depth.
  // No wrap at image edges. Masked nodes remain pinned at zero correction.
  const rhs = new Float64Array(n);
  const residual = new Float64Array(n);
  function edge(i, j, slope) {
    const confidence = Math.min(weight[i], weight[j]);
    if (!confidence) return;
    const delta =
      confidence * ((slope[i] + slope[j]) * 0.5 - (base[j] - base[i]));
    rhs[i] -= delta;
    rhs[j] += delta;
  }
  for (let i = 0; i < n; i++) {
    if (i % width !== width - 1) edge(i, i + 1, dx);
    if (i + width < n) edge(i, i + width, dy);
  }
  for (let pass = 0; pass < iterations; pass++) {
    for (let i = 0; i < n; i++) {
      if (!weight[i]) continue;
      let sum = rhs[i],
        degree = 0;
      if (i % width > 0) {
        sum += residual[i - 1];
        degree++;
      }
      if (i % width < width - 1) {
        sum += residual[i + 1];
        degree++;
      }
      if (i >= width) {
        sum += residual[i - width];
        degree++;
      }
      if (i + width < n) {
        sum += residual[i + width];
        degree++;
      }
      residual[i] = sum / (degree + screen);
    }
  }
  const depth = base.map((z, i) => z + residual[i]);
  check("depth", depth, n);
  return { width, height, depth, residual: Array.from(residual) };
}

function test() {
  const input = {
    width: 5,
    height: 3,
    normals: Array(15).fill([95.5, 143.5, 255]).flat(),
    base: Array(15).fill(2),
    spacing: 0.75,
  };
  const { depth } = fit(input);
  assert.ok(depth[8] > depth[6] && depth[12] > depth[2]);
  const plane = input.base.map(
    (v, i) =>
      v + (input.spacing * (32 * (i % 5) + 16 * Math.floor(i / 5))) / 127.5,
  );
  assert.ok(
    fit({ ...input, base: plane }).residual.every((v) => Math.abs(v) < 1e-12),
  );
  const flat = Array(15).fill([127.5, 127.5, 255]).flat();
  assert.deepEqual(fit({ ...input, normals: flat }).depth, input.base);
  assert.deepEqual(
    fit({ ...input, mask: Array(15).fill(0) }).depth,
    input.base,
  );
  assert.throws(() => fit({ ...input, mask: [0] }), /mask/);
  assert.throws(() => fit({ ...input, mask: Array(15).fill(2) }), /mask/);
  assert.deepEqual(
    fit({ ...input, normals: Array(45).fill(0) }).depth,
    input.base,
  );
  console.log("Depth fit tests passed");
}

try {
  if (process.argv[2] === "--self-test") test();
  else
    console.log(
      JSON.stringify(
        fit(JSON.parse(readFileSync(process.argv[2] ?? 0, "utf8"))),
      ),
    );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
