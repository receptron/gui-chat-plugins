import { it } from "node:test";
import assert from "node:assert/strict";
import { sceneOf } from "../src/cli/check";
import { exposureAdvice } from "../src/cli/exposureAdvice";
import type { FrameProfile } from "../src/cli/frameProfile";
import { exposureAt } from "../src/display/exposure";

function scene(fields: string) {
  return sceneOf("postprocess {\n" + fields + "\n}\nsphere");
}

it("interpolates exposure in stops on the scene clock, independent of seek order", () => {
  const { info, duration } = scene(
    "exposureKey 1 1\nexposureKey 2 4\nexposure .25",
  );
  const track = info.postprocess;
  assert.ok(track);
  assert.equal(duration, 2);
  assert.deepEqual(
    [0, 0.5, 1, 1.5, 2, 3, 0.5].map((t) => exposureAt(track, t)),
    [0.25, 0.5, 1, 2, 4, 4, 0.5],
  );
  assert.equal(exposureAt({ exposure: 1.4 }, 3), 1.4);
  assert.equal(exposureAt({ exposure: 1, exposureKeys: [[0, 3]] }, 0), 3);
});
it("rejects invalid or unordered keys", () => {
  for (const invalid of [
    "1 0",
    "-1 1",
    "1 17",
    "1 1\nexposureKey 1 2",
    "2 1\nexposureKey 1 1",
  ])
    assert.throws(() => scene("exposureKey " + invalid), /exposureKey/);
});
it("suggests reusable keys for metered samples with a two-stop-per-second rate limit", () => {
  const rows = [1, 0.18, 0.001, 1].map((mean, i) => ({
    requestedTime: Math.max(0, i - 1) * 0.25,
    light: { mean },
  })) as FrameProfile[];
  const keys = exposureAdvice(rows, { exposure: 1 }, 0.5);
  assert.ok(keys);
  const track = scene(keys.join("\n")).info.postprocess;
  assert.ok(track);
  assert.ok(Math.abs(exposureAt(track, 0.25) - Math.SQRT2) < 0.00001);
  assert.equal(exposureAt(track, 0.5), 1);
  assert.equal(exposureAdvice(rows, track, 0.5), undefined);
  assert.equal(exposureAdvice(rows.reverse(), { exposure: 1 }, 0.5), undefined);
});

it("offers separate trimmed keys without changing the full-frame suggestion", () => {
  const rows = [0, 0, 1].map((requestedTime) => ({
    requestedTime,
    light: { mean: 0.72, trimmedMean: 0.18 },
  })) as FrameProfile[];
  assert.deepEqual(exposureAdvice(rows, { exposure: 1 }, 1), [
    "exposureKey 0 0.50000",
    "exposureKey 1 0.50000",
  ]);
  assert.deepEqual(exposureAdvice(rows, { exposure: 1 }, 1, "trimmedMean"), [
    "exposureKey 0 1.00000",
    "exposureKey 1 1.00000",
  ]);
  delete rows[1]?.light?.trimmedMean;
  assert.equal(
    exposureAdvice(rows, { exposure: 1 }, 1, "trimmedMean"),
    undefined,
  );
});

it("bounds automatic metering and indirect passes without changing exposure keys", () => {
  const fx = scene("autoExposure .65\nbounce .8\nbounces 2\nexposureKey 1 2")
    .info.postprocess;
  assert.equal(fx?.autoexposure, 0.65);
  assert.equal(fx?.bounces, 2);
  assert.equal(fx && exposureAt(fx, 1), 2);
  for (const invalid of [
    "autoExposure -1",
    "autoExposure 1.1",
    "bounces 2",
    "bounce 1\nbounces 0",
    "bounce 1\nbounces 1.5",
    "bounce 1\nbounces 4",
  ])
    assert.throws(() => scene(invalid), /postprocess/);
  const frames = [0, 1, 2].map((requestedTime) => ({
    requestedTime,
    light: { mean: 0.07 },
  })) as FrameProfile[];
  assert.equal(
    exposureAdvice(frames, { exposure: 1, autoexposure: 0.65 }, 2),
    undefined,
  );
});
