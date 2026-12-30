import { it } from "node:test";
import assert from "node:assert/strict";
import {
  astToThreeJS,
  disposeObject3D,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";
import { features } from "../src/catalog";
import {
  gpuFailure,
  gpuUnavailable,
  layeredMaterialBlock,
} from "../src/view/gpu";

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

it("keeps WebGL for generated shells and strands while allowing unused definitions", () => {
  for (const name of ["strands surface", "strands gridXZ", "glsl shells"]) {
    const source = features.find((f) => f.name === name)?.example;
    assert.ok(source);
    const group = astToThreeJS(parseShapeScript(source));
    try {
      assert.equal(
        gpuUnavailable(layeredMaterialBlock(group), true, true, false),
        "Shell and strand rendering requires WebGL",
      );
    } finally {
      disposeObject3D(group);
    }
  }
  const velvet = features.find((f) => f.name === "strands surface")?.example;
  assert.ok(velvet);
  const unused = velvet.replace("material Velvet", "color .8 .3 .2");
  const group = astToThreeJS(parseShapeScript(unused));
  try {
    assert.equal(layeredMaterialBlock(group), undefined);
  } finally {
    disposeObject3D(group);
  }
});
