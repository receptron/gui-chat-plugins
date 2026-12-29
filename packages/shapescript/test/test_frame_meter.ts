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
