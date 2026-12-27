import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import {
  applyGlsl,
  applyGlslDisplacement,
  applyGlslOverlay,
  attachCutoutShadows,
} from "../src/shapescript/glslMaterial";
import { applyTriplanarTexture } from "../src/shapescript/textures";

const base = {
  source: "vec4 shade(vec3 p,vec3 n,vec3 base){return vec4(base,0.001*p.x);}",
};
const mask = {
  source:
    "Surface shade(vec3 p,vec3 n,vec3 base,vec4 params,float time){return Surface(vec3(1.,0.,0.),params.x,vec3(.2),.9,.3,smoothstep(.0,.1,p.x+time));}",
  mask: true,
};
function compiled(material: THREE.Material, lib = THREE.ShaderLib.standard) {
  const program = {
    uniforms: {},
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  } as Parameters<THREE.Material["onBeforeCompile"]>[0];
  material.onBeforeCompile(program, undefined as never);
  return program;
}
it("uses each mask only over its footprint and keeps the textured backing opaque", () => {
  const material = new THREE.MeshStandardMaterial();
  applyTriplanarTexture(material, new THREE.Texture());
  applyGlslOverlay(material, undefined, [
    { ...mask, params: [0.1, 0, 0, 0] },
    { ...mask, params: [0.2, 0, 0, 0] },
  ]);
  const { fragmentShader, uniforms } = compiled(material);
  assert.equal(material.transparent, false);
  assert.equal(material.depthWrite, true);
  assert.match(fragmentShader, /triplanarWeight/);
  assert.match(fragmentShader, /glslOverlay1\(p, n, mixed,/);
  assert.match(
    fragmentShader,
    /weight \* glslLayerH\(over.w\) \+ weight1 \* glslLayerH\(over1.w\)/,
  );
  assert.match(fragmentShader, /mix\(mix\(roughness,/);
  assert.match(fragmentShader, /mix\(mix\(metalness,/);
  assert.equal(uniforms.glslOverlayParams?.value.x, 0.1);
  assert.equal(uniforms.glslOverlayParams1?.value.x, 0.2);
  const blend = new THREE.MeshStandardMaterial();
  applyGlslOverlay(blend, undefined, [
    { ...mask, mask: false },
    { ...mask, mask: false },
  ]);
  assert.equal(blend.transparent, true);
  assert.notEqual(
    material.customProgramCacheKey(),
    blend.customProgramCacheKey(),
  );
});
it("samples the same height with the same clock and limits in all three vertex passes", () => {
  const material = new THREE.MeshStandardMaterial();
  const clock = { value: 1 };
  applyGlslOverlay(material, base, mask, clock);
  const key = material.customProgramCacheKey();
  applyGlslDisplacement(material, 0.014, clock);
  assert.notEqual(key, material.customProgramCacheKey());
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  attachCutoutShadows(mesh, material);
  assert.ok(mesh.customDepthMaterial && mesh.customDistanceMaterial);
  const visible = compiled(material);
  const depth = compiled(mesh.customDepthMaterial, THREE.ShaderLib.depth);
  const distance = compiled(
    mesh.customDistanceMaterial,
    THREE.ShaderLib.distanceRGBA,
  );
  for (const pass of [visible, depth, distance]) {
    assert.equal(pass.uniforms.glslTime, clock);
    assert.equal(pass.uniforms.glslLimit?.value, 0.014);
    assert.equal(
      pass.uniforms.glslOverlayParams,
      visible.uniforms.glslOverlayParams,
    );
    assert.match(
      pass.vertexShader,
      /float rise=glslLayers\(p,n,underlying\).w/,
    );
    assert.match(pass.vertexShader, /clamp\(rise,-glslLimit,glslLimit\)/);
    assert.doesNotMatch(pass.vertexShader, /dFd[xy]/);
  }
  assert.match(visible.fragmentShader, /noiseBumped\(vRestView,/);
});
it("rejects excessive stacks, color-only masks and unbounded displacement", () => {
  const m = new THREE.MeshStandardMaterial();
  assert.throws(
    () => applyGlslOverlay(m, undefined, Array(5).fill(base)),
    /4 overlays/,
  );
  assert.throws(
    () => applyGlslOverlay(m, undefined, { ...base, mask: true }),
    /requires Surface/,
  );
  applyGlsl(m, base.source);
  for (const limit of [0, NaN, Infinity, 1e42])
    assert.throws(() => applyGlslDisplacement(m, limit), /finite/);
});
