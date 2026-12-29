import assert from "node:assert/strict";
import { test } from "node:test";
import { DataUtils, Vector2 } from "three/webgpu";
import { vec2 } from "three/tsl";
import { impacts } from "../../src/shapescript/impacts.ts";
import { rippleResponse } from "./ripple-port.mjs";
import { wetSurface } from "./wet-port.mjs";

test("dispersive slopes travel outward and settle before a cell is reused", () => {
  const map = rippleResponse();
  const { width, height, data } = map.image;
  const peak = [];
  for (let y = 0; y < height; y++) {
    const row = Array.from(
      data.subarray(y * width, (y + 1) * width),
      DataUtils.fromHalfFloat,
    );
    assert.ok(row.every(Number.isFinite));
    assert.equal(row[0], 0);
    assert.equal(row.at(-1), 0);
    const amplitude = row.map(Math.abs);
    const max = Math.max(...amplitude);
    peak.push({ max, radius: amplitude.indexOf(max) });
  }
  assert.equal(peak[0].max, 0);
  assert.equal(peak.at(-1).max, 0);
  const early = peak[Math.floor(height / 16)],
    late = peak[Math.floor(height / 2)];
  assert.ok(early.max > 0.02 && early.max < 0.05);
  assert.ok(late.radius > early.radius && late.max > 0 && late.max < early.max);
  map.dispose();
});

test("both ring modes follow the same packed streak events across seeks", () => {
  const { grid, dims, texture, update } = impacts(144, 2, 82, 1, 1);
  const uniforms = {
    impactGrid: { value: grid },
    impactDims: { value: dims },
    impactData: { value: texture },
    impactParams: { value: new Vector2(0.5, 1) },
  };
  const response = rippleResponse();
  const slope = (map) =>
    wetSurface({}, uniforms, vec2(0), vec2(0), map).impact.parameters;
  const legacy = slope(),
    gravity = slope(response);
  assert.equal(legacy.length, 5);
  assert.equal(legacy[1].value, texture);
  assert.equal(gravity[1].value, texture);
  assert.equal(gravity[5].value, response);
  update(0.25);
  const first = texture.image.data.slice();
  update(2);
  assert.notDeepEqual(gravity[1].value.image.data, first);
  update(0.25);
  assert.deepEqual(gravity[1].value.image.data, first);
  response.dispose();
  texture.dispose();
});
