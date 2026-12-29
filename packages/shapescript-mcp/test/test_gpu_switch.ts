import { it } from "node:test";
import assert from "node:assert/strict";
import { gpuFailure, gpuUnavailable } from "../src/view/gpu";

it("separates secure context, missing API, and scene restrictions before loading WebGPU", () => {
  assert.equal(gpuUnavailable(undefined, true, true, true), undefined);
  assert.match(gpuUnavailable(undefined, false, false, false) ?? "", /HTTPS/);
  assert.match(
    gpuUnavailable(undefined, true, false, true) ?? "",
    /in this view/,
  );
  assert.match(
    gpuUnavailable(undefined, true, false, false) ?? "",
    /WebGPU-enabled browser/,
  );
  assert.equal(
    gpuUnavailable("VRM avatar", true, false, false),
    "VRM avatar requires WebGL",
  );
});
it("attributes WebGPU errors to the failing phase and preserves the diagnostic", () => {
  assert.match(gpuFailure("load", new TypeError("offline")), /module.*offline/);
  assert.match(
    gpuFailure("start", new Error("No WebGPU adapter")),
    /adapter.*acceleration/,
  );
  assert.match(gpuFailure("start", new Error("pipeline")), /startup.*pipeline/);
  assert.match(gpuFailure("device", "lost"), /device.*lost/);
  assert.match(gpuFailure("draw", "invalid state"), /draw.*invalid state/);
});
