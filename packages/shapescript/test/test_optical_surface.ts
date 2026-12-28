import { impacts } from "../src/shapescript/impacts";
import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import {
  linkParts,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

const build = (s: string) =>
  astToThreeJS(parseShapeScript(s, { authoring: true }));
const positions = (s: string) => {
  const root = build(s);
  const p = (root.children[0] as THREE.Mesh).geometry.getAttribute("position");
  seekPose(root, 1);
  const snapshot = Array.from(p.array);
  seekPose(root, 3);
  seekPose(root, 1);
  assert.deepEqual(Array.from(p.array), snapshot);
  return snapshot;
};

it("orients a static surface, with independent pinned overrides", () => {
  const block = `surface {
    orientation 0 0 -.5
    reflection 1
    roughness .2
  }`;
  const part = partDirectives("export define Glass " + block).exports[0];
  assert.equal(part?.shader, "surface");
  assert.equal(part?.block, block);
  assert.ok(!part?.unsafe);
  const root = build(
    linkParts(
      'import "example/glass@1.0" as Pane\nsurface Pane { roughness .6 }\nsurface Pane {}',
      new Map([["example/glass@1.0", block]]),
    ),
  );
  assert.equal(animationOf(root)?.duration ?? 0, 0);
  assert.deepEqual(
    root.children.map(
      (o) =>
        (o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>)
          .material.roughness,
    ),
    [0.6, 0.2],
  );
  const [pane] = root.children;
  assert.ok(pane);
  const face = new THREE.Vector3(0, 1, 0).applyQuaternion(pane.quaternion);
  assert.ok(face.distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-6);
});

it("keeps nested surfaces and terrain labels portable", () => {
  for (const s of [
    "grass { surface { cube } }",
    "scatter { surface { sphere } }",
    "terrain { surface 9 water }",
  ])
    assert.equal(partDirectives(s).sceneOnly, false);
  for (const s of ["surface {}", "surface Glass {}"])
    assert.equal(partDirectives(s).sceneOnly, true);
});

it("keeps seeded geometric waves identical to water and supports independent impacts", () => {
  const wave = "{ amplitude .18\n seed 7 }";
  assert.deepEqual(positions("surface " + wave), positions("water " + wave));
  for (const field of ["amplitude .1", "rain .2", "drops 1"])
    assert.equal(animationOf(build("surface { " + field + " }"))?.duration, 8);
  assert.equal(animationOf(build("surface { duration 3 }"))?.duration, 3);
  assert.doesNotThrow(() =>
    build(
      "surface { refraction 1\n ior 1.5\n depth 2\n absorption 0 1 2\n drops 1\n radius 1\n lifetime 1\n impact 1 }",
    ),
  );
});

it("checks surface fields without changing the water vocabulary", () => {
  for (const line of [
    "reflection 2",
    "reflectionBlur 1.1",
    "wetness -.1",
    "wetness 1.01",
    "puddleScale 0",
    "refraction -1",
    "ior .9",
    "ior 3",
    "roughness 2",
    "depth 0",
    "absorption -1 1 1",
    "absorption 1 2",
    "orientation 0 0",
    "drops 101",
    "impact 1.1",
    "radius 0",
    "lifetime 11",
    "drops 2\n radius 1\n lifetime 1",
    "reflection 1\n reflection 1",
  ])
    assert.throws(() => build("surface { " + line + " }"), /surface/);
  assert.throws(
    () => build("surface { size 129 128\n drops 1\n lifetime 1 }"),
    /16,?384|cells/,
  );
  assert.throws(() => build("water { reflection 1 }"), /unknown/);
  assert.throws(() => build("group { surface {} }"), /root/);
});

it("starts each ring at the falling tip and reproduces the field on a seek", () => {
  const rain = impacts(1, 1, 42, 1, 1);
  rain.update(0);
  const state = () => Array.from(rain.texture.image.data ?? []);
  const hit = 1 - Number(state()[2]);
  rain.update(hit - 0.001);
  const position = rain.streaks.geometry.getAttribute("position");
  assert.equal(rain.streaks.geometry.drawRange.count, 2);
  const x = position.getX(0),
    z = position.getZ(0);
  assert.ok(Math.abs(position.getY(0) - 0.006) < 1e-5);
  rain.update(hit + 0.001);
  const field = state();
  assert.ok(Math.abs(Number(field[0]) - 0.5 - x) < 1e-5);
  assert.ok(Math.abs(Number(field[1]) - 0.5 - z) < 1e-5);
  assert.ok(Math.abs(Number(field[2]) - 0.001) < 1e-5);
  rain.update(7.7);
  rain.update(hit + 0.001);
  assert.deepEqual(state(), field);
});

it("preserves independent wet masks in a pinned optical part", () => {
  const block = `surface {
    reflection .6
    reflectionBlur .5
    wetness .6
    puddleScale 2
    seed 13
  }`;
  const root = build(
    linkParts(
      'import "example/paving@1.0" as Floor\nsurface Floor {}\nsurface Floor { wetness 0 }\nsurface Floor { reflectionBlur 0\n wetness 1 }',
      new Map([["example/paving@1.0", block]]),
    ),
  );
  const sheets = root.children.map((node) => {
    const material = (
      node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
    ).material;
    const uniforms: Record<string, THREE.IUniform> = {};
    material.onBeforeCompile(
      { uniforms, vertexShader: "", fragmentShader: "" } as Parameters<
        typeof material.onBeforeCompile
      >[0],
      {} as THREE.WebGLRenderer,
    );
    return { uniforms, key: material.customProgramCacheKey() };
  });
  assert.equal(new Set(sheets.map((s) => s.key)).size, 3);
  const [wet, dry, mirror] = sheets;
  assert.ok(wet && dry && mirror);
  assert.deepEqual(wet.uniforms.sheetWetness?.value, new THREE.Vector2(0.6, 2));
  assert.equal(wet.uniforms.sheetBlur?.value, 0.5);
  assert.equal(wet.uniforms.seaMirror?.value.generateMipmaps, true);
  assert.equal(dry.uniforms.seaMirror?.value, null);
  assert.equal(mirror.uniforms.sheetWetness, undefined);
  assert.equal(mirror.uniforms.sheetBlur, undefined);
  assert.equal(mirror.uniforms.seaMirror?.value.generateMipmaps, false);
});
