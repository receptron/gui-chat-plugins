// Run against the built CLI. The output HTML is an offline record of the
// sampled change. No external media or renderer-specific timing assumptions.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [entry, output] = process.argv.slice(2);
if (!entry || !output)
  throw Error("usage: node verify-meter-trend.mjs CLI.mjs NEW_REPORT.html");
const preview = resolve(output);
const run = (times, ...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        resolve(entry),
        "benchmark",
        join(import.meta.dirname, "meter-trend.shape"),
        "--width",
        "320",
        "--height",
        "180",
        "--meter",
        "--times",
        times,
        "--json",
        ...args,
      ],
      { encoding: "utf8", timeout: 60000 },
    ),
  ).drawing;
const { meterTrend: trend, profile } = run(
  "0,.5,.75,1,1.25,1.5",
  "--preview",
  preview,
);
assert.equal(profile.length, 7);
assert.equal(profile[1].light.changeStops, null);
assert.equal(trend.jumps.length, 1);
const [jump] = trend.jumps;
assert.equal(jump.fromSeconds, 0);
assert.equal(jump.toSeconds, 0.5);
assert.ok(jump.changeStops > 3);
assert.ok(profile[2].light.pixelDeltaY > 0.2);
for (const row of profile.slice(3)) assert.ok(row.light.pixelDeltaY < 0.001);
assert.equal(trend.status, "stable");
assert.equal(trend.stableFromSeconds, 0.5);
assert.equal(trend.stableSpanSeconds, 1);
assert.equal(trend.stableSamples, 5);
const html = readFileSync(preview, "utf8");
assert.match(html, /steady from 0\.5 s/);
assert.match(html, /Pixel ΔY/);
assert.ok(profile.every((row) => !row.light.thumbnail));
const seek = run("1.5,0,.5,1").meterTrend;
assert.equal(seek.status, "non-increasing-times");
assert.equal(seek.jumps.length, 2);
assert.ok(seek.jumps[0].changeStops < -3);
console.log(JSON.stringify({ preview, trend, seek }, null, 2));
