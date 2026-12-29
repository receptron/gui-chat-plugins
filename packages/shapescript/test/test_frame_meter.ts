import { it } from "node:test";
import assert from "node:assert/strict";
import { meterRGB } from "../src/cli/frameMeter";
import { parseArgs } from "../src/cli/args";
it("meters linear output luminance, separates saturated channels and handles black", () => {
  const read = (rgb: number[], prev?: number) =>
    meterRGB(new Uint8ClampedArray(rgb), prev);
  const black = read([0, 0, 0, 255]);
  assert.equal(black.mean, 0);
  assert.equal(black.nearBlack, 1);
  assert.equal(black.changeStops, null);
  const white = read([255, 255, 255, 255], 0);
  assert.ok(Number.isFinite(white.changeStops));
  assert.equal(white.nearWhite, 1);
  const red = read([255, 0, 0, 255]);
  assert.equal(red.mean, 0.2126);
  assert.equal(red.nearWhite, 0);
  assert.equal(red.clippedChannel, 1);
  const half = read([0, 0, 0, 255, 255, 255, 255, 255], 1);
  assert.equal(half.changeStops, -1);
  assert.equal(half.nearWhite, 0.5);
  assert.ok(Math.abs(read([128, 128, 128, 255]).mean - 0.21586) < 0.00001);
  assert.throws(() => read([]));
});
it("only enables the meter explicitly", () => {
  const options = parseArgs(["benchmark", "x.shape", "--meter"]);
  assert.ok(options !== "help" && options.profile && options.meter);
  const profile = parseArgs(["benchmark", "x.shape", "--profile"]);
  assert.ok(profile !== "help" && !profile.meter);
  assert.throws(() => parseArgs(["render", "x.shape", "--meter"]));
});

import { profileReport } from "../src/cli/profileReport";
import type { FrameProfile } from "../src/cli/frameProfile";

it("pairs requested samples in order and rejects unsafe image URLs", () => {
  const sample = (
    time: number,
    thumbnail: string,
    delta: number | null,
  ): FrameProfile => ({
    requestedTime: time,
    gpuMs: null,
    cpuMs: {
      pose: 0,
      scene: 0,
      shadows: 0,
      secondaryViews: 0,
      volume: 0,
      finish: 0,
      readbackAndPng: 0,
    },
    light: {
      mean: 0.2,
      nearBlack: 0,
      nearWhite: 0,
      clippedChannel: 0,
      changeStops: delta,
      thumbnail,
    },
  });
  const jpeg = "data:image/jpeg;base64,AQ==";
  const report = profileReport(
    "meter",
    64,
    64,
    {
      startupMs: 0,
      firstFrameMs: 0,
      frameMs: 0,
      slowestFrameMs: 0,
      frames: [],
      closeMs: 0,
    },
    [
      sample(8, "warmup", null),
      sample(8, jpeg, null),
      sample(1, jpeg, 1.23),
      sample(3, jpeg + '" onerror="alert(1)', 0),
      sample(4, "https://external.example/test.jpg", 0),
      sample(5, jpeg, -1),
    ],
  );
  assert.equal(report.match(/<img /g)?.length, 2);
  assert.match(report, /Scene at 8 seconds.*Scene at 1 seconds.*\+1.23 stops/);
  assert.doesNotMatch(report, /onerror|external.example|warmup/);
});

import { meterTrend, describeTrend } from "../src/cli/meterTrend";

function sequence(values: number[]) {
  const history = new Float64Array(2);
  let previous: number | undefined;
  return values.map((x, i) => {
    const light = meterRGB(
      new Uint8ClampedArray([x, x, x, 255, x, x, x, 255]),
      previous,
      history,
    );
    previous = light.mean;
    return { requestedTime: (i - 1) * 0.25, light };
  });
}
it("drops warmup, records brightness jump times and reports the stable suffix", () => {
  const trend = meterTrend(sequence([255, 0, 255, 255, 255, 255]));
  assert.equal(trend?.status, "stable");
  assert.equal(trend.stableFromSeconds, 0.25);
  assert.equal(trend.stableSpanSeconds, 0.75);
  assert.equal(trend.stableSamples, 4);
  assert.equal(trend.jumps.length, 1);
  assert.equal(trend.jumps[0]?.fromSeconds, 0);
  assert.equal(trend.jumps[0]?.toSeconds, 0.25);
  assert.match(describeTrend(trend), /steady from 0.25 s/);
});
it("does not claim stability on repeated times, seeks, missing readings or cumulative drift", () => {
  assert.equal(meterTrend([]), undefined);
  assert.equal(meterTrend(sequence([0, 0, 0, 0]))?.status, "insufficient-data");
  const samples = sequence([0, 0, 0, 0, 0]);
  assert.equal(meterTrend(samples)?.status, "stable");
  assert.equal(
    meterTrend([...samples, ...samples.slice(4)])?.status,
    "non-increasing-times",
  );
  assert.equal(
    meterTrend([...samples, ...samples.slice(1, 2)])?.status,
    "non-increasing-times",
  );
  assert.equal(
    meterTrend([...samples, { requestedTime: 1 }])?.status,
    "insufficient-data",
  );
  assert.equal(meterTrend(sequence([0, 80, 81, 82, 83]))?.status, "changing");
});
it("detects pixel changes with unchanged average brightness", () => {
  const history = new Float64Array(2);
  const a = meterRGB(
    new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]),
    undefined,
    history,
  );
  const b = meterRGB(
    new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]),
    a.mean,
    history,
  );
  assert.equal(b.changeStops, 0);
  assert.equal(b.pixelDeltaY, 1);
  assert.equal(
    meterTrend(
      [0, 1, 2, 3, 4].map((requestedTime) => ({ requestedTime, light: b })),
    )?.status,
    "changing",
  );
});

it("meters midtones independently of small highlights and deep shadows", () => {
  const read = (levels: number[]) =>
    meterRGB(new Uint8ClampedArray(levels.flatMap((x) => [x, x, x, 255])));
  const base = read([85]).mean;
  const lit = read([0, 85, 85, 85, 85, 85, 85, 85, 85, 255]);
  assert.ok(lit.mean > base);
  assert.ok(Math.abs((lit.trimmedMean ?? 0) - base) < 1e-10);
  const split = read([0, 0, 255]);
  assert.ok(Math.abs((split.trimmedMean ?? 0) - 7 / 24) < 1e-10);
});
