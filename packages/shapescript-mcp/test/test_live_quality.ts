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
