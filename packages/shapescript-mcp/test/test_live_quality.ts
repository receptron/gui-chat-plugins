import { it } from "node:test";
import assert from "node:assert/strict";
import { LiveQuality } from "../src/view/liveQuality";

function playback() {
  const quality = new LiveQuality();
  let now = 0;
  function frames(count: number, ms = 50, loading = false, backend = "WebGL") {
    for (let i = 0; i < count; i++)
      quality.frame((now += ms), backend, loading);
    return quality.scale;
  }
  return { frames, quality };
}

it("lowers live resolution only after sustained slow frames and recovers more slowly", () => {
  const { frames } = playback();
  assert.equal(frames(41), 1);
  assert.equal(frames(1), 0.75);
  assert.equal(frames(42), 0.5);
  assert.equal(frames(42), 0.5);
  assert.equal(frames(89, 16), 0.5);
  assert.equal(frames(1, 16), 0.75);
  assert.equal(frames(102, 16), 1);
});
it("discards incomplete windows on pauses, loading, long gaps and backend changes", () => {
  const { quality, frames } = playback();
  frames(41);
  quality.interrupt();
  assert.equal(frames(41), 1);
  assert.equal(frames(120, 50, true), 1);
  assert.equal(frames(41), 1);
  frames(1, 1000);
  assert.equal(frames(40), 1);
  assert.equal(frames(1), 0.75);
  assert.equal(frames(1, 50, false, "WebGPU"), 1);
  assert.equal(frames(41, 50, false, "WebGPU"), 0.75);
  quality.reset();
  assert.equal(quality.scale, 1);
});
it("keeps full resolution for isolated stalls and normal 30 fps playback", () => {
  const { frames } = playback();
  for (let i = 0; i < 12; i++) {
    frames(2, 120);
    assert.equal(frames(28, 1000 / 30), 1);
  }
});

it("does not trade resolution for CPU stalls when the GPU has headroom", () => {
  const quality = new LiveQuality();
  let now = 0;
  const play = (frames: number, ms: number, gpu: number, cadence = 1) => {
    for (let i = 0; i < frames; i++)
      quality.frame(
        (now += ms),
        "WebGL",
        false,
        i % cadence === 0 ? gpu : undefined,
      );
    return quality.scale;
  };
  assert.equal(play(72, 55, 4), 1);
  assert.equal(play(30, 55, 36, 3), 0.75);
  assert.match(quality.reason, /GPU time 36.0 ms/);
  assert.equal(play(102, 16, 21), 0.75);
  assert.equal(play(90, 16, 12), 1);
  assert.equal(play(42, 55, 4, 10), 0.75);
});

it("reports holds, sample coverage and recovery even at unchanged resolution", () => {
  const q = new LiveQuality();
  let now = 0;
  const feed = (count: number, dt: number, gpu?: number) => {
    for (let i = 0; i < count; i++) q.frame((now += dt), "WebGPU", false, gpu);
  };
  feed(42, 50, 3);
  assert.match(q.reason, /GPU has headroom.*WebGPU.*30\/30 over 40 ms.*3.0 ms/);
  feed(30, 50);
  assert.match(q.reason, /slow playback.*intervals only.*0\/5/);
  feed(12, 16);
  assert.match(q.reason, /slow playback/);
  feed(60, 16, 9);
  assert.equal(q.scale, 0.75);
  assert.match(q.reason, /Recovery window 2 of 3.*30\/30 under 22 ms/);
  feed(30, 16, 9);
  assert.equal(q.scale, 1);
  assert.match(q.reason, /smooth playback/);
  q.frame((now += 16), "WebGPU", true);
  assert.match(q.reason, /Waiting/);
  feed(1, 16);
  assert.match(q.reason, /Measuring/);
});

it("clears obsolete reasons on a pause, resize or backend change", () => {
  const { frames, quality } = playback();
  frames(42);
  assert.match(quality.reason, /slow playback/);
  quality.interrupt();
  assert.match(quality.reason, /Measuring/);
  frames(42);
  frames(42);
  assert.match(quality.reason, /Minimum resolution/);
  frames(1, 16, false, "WebGPU");
  assert.match(quality.reason, /Measuring/);
});
