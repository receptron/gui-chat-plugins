// Run with node --import tsx --test scripts/experimental/wgsl-material.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { MeshStandardMaterial } from "three";
import {
  applyGlslOverlay,
  captureGlslStacks,
} from "../../src/shapescript/glslMaterial.ts";
import { colourShaders } from "./wgsl-material.mjs";

test("capture ordered materials and prepare the whole stack on a single mesh", () => {
  const stackOf = captureGlslStacks();
  const material = new MeshStandardMaterial();
  const base = {
    source: "vec4 shade(vec3 p,vec3 n,vec3 base){return vec4(base,n.y*.01);}",
  };
  const source =
    "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {return Surface(base,params.x,base,.7,.6,smoothstep(.1,.9,p.x));}";
  applyGlslOverlay(material, base, [
    { source, mask: true, params: [1, 0, 0, 0] },
    { source, params: [2, 0, 0, 0] },
  ]);
  const layers = stackOf(material);
  assert.deepEqual(
    layers.overlays.map((x) => [x.mask, x.params[0]]),
    [
      [true, 1],
      [false, 2],
    ],
  );
  const stage = colourShaders();
  assert.equal(stage.prepare(material), true);
  for (const k of [
    "color",
    "normal",
    "roughness",
    "metalness",
    "emissive",
    "opacity",
  ])
    assert.ok(material[k + "Node"]?.isNode, k);
  const masked = new MeshStandardMaterial();
  applyGlslOverlay(masked, undefined, { source, mask: true });
  assert.equal(stage.prepare(masked), true);
  assert.equal(masked.opacityNode, undefined);
});

test("view-dependent colour in an overlay receives a direction instead of a layer number", () => {
  const material = new MeshStandardMaterial();
  const source =
    "vec3 shade(vec3 p,vec3 n,vec3 base,vec4 params,float time,vec3 viewDir){return base*abs(dot(n,viewDir));}";
  applyGlslOverlay(material, undefined, { source });
  assert.equal(colourShaders().prepare(material), true);
  assert.ok(material.colorNode.isNode);
  assert.equal(material.normalNode, undefined);
});
