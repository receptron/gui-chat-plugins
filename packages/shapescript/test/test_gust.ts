import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { Mesh, ShaderLib, type Material, type WebGLRenderer } from "three";
import { astToThreeJS, parseShapeScript } from "../src/core/index";
import { seekPose } from "../src/shapescript/pose";
import { at } from "../src/shapescript/at";

const build = (s: string) => astToThreeJS(parseShapeScript(s));
const fixture = readFileSync(
  "scripts/experimental/fixtures/gust.shape",
  "utf8",
);

it("samples the same six-second front for trees, grass, rice and bamboo", () => {
  const scene = build(fixture);
  for (const kind of [0, 1]) {
    const mesh = scene.children[kind];
    assert.ok(mesh instanceof Mesh);
    const positions = () =>
      mesh.geometry.getAttribute("position").array.slice();
    seekPose(scene, 0);
    const p = positions();
    seekPose(scene, 2);
    assert.notDeepEqual(positions(), p);
    seekPose(scene, 6);
    assert.deepEqual(positions(), p);
    seekPose(scene, 0);
    assert.deepEqual(positions(), p);
  }
  for (const kind of [2, 3]) {
    const plant = at(scene.children, kind).children[1];
    assert.ok(plant);
    let tested = 0;
    plant.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      for (const material of [
        child.material,
        child.customDepthMaterial,
        child.customDistanceMaterial,
      ] as Material[]) {
        assert.ok(material);
        const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
          Material["onBeforeCompile"]
        >[0];
        material.onBeforeCompile(shader, {} as WebGLRenderer);
        assert.match(shader.vertexShader, /mix\(sway, flow, groveGust\)/);
        assert.equal(shader.uniforms.groveGust?.value, 1);
        assert.equal(shader.uniforms.groveTime?.value, 0);
        seekPose(scene, 6);
        assert.equal(shader.uniforms.groveTime?.value, 0);
        tested++;
      }
    });
    assert.ok(tested >= 3);
  }
});

it("keeps roots fixed, aligns a translated tree with the field and retains the legacy path", () => {
  const sample = (x: number, wind: number, gust: string) => {
    const scene = build(`tree {
    type pine
    position ${x} 0 0
    height 4
    wind ${wind}
    ${gust}
   }`);
    seekPose(scene, 0);
    const mesh = scene.children[0];
    assert.ok(mesh instanceof Mesh);
    return mesh.geometry.getAttribute("position");
  };
  assert.deepEqual(sample(0, 1, "gust 0").array, sample(0, 1, "").array);
  const rest = sample(0, 0, "");
  for (const x of [0, 7.5]) {
    const bent = sample(x, 1, "gust 1");
    const phase = (-2 * Math.PI * x) / 15 + 0.28 * Math.sin(0.55 * x);
    const speed =
      0.88 *
      (0.14 +
        0.92 * (0.5 + 0.5 * Math.cos(phase)) ** 5 +
        0.07 * Math.sin(4 * phase));
    const side = 0.35 * Math.sin(2 * phase);
    for (let i = 0; i < rest.count; i++) {
      const dx =
        (((0.047 * rest.getY(i) ** 2) / 4) * speed) / Math.sqrt(1 + side ** 2);
      assert.ok(Math.abs(bent.getX(i) - rest.getX(i) - dx) < 0.000001);
      assert.ok(Math.abs(bent.getZ(i) - rest.getZ(i) - side * dx) < 0.000001);
    }
  }
});

it("rejects bad gust controls on both wind paths", () => {
  for (const value of ["-1", "1.1"]) {
    assert.throws(
      () => build(fixture.replaceAll("gust 1", "gust " + value)),
      /gust/,
    );
    assert.throws(
      () => build(fixture.replaceAll("  gust 1", "  gust " + value)),
      /gust/,
    );
  }
  assert.throws(() => build(fixture.replace("period 6", "period 0")), /period/);
  assert.throws(
    () => build(fixture.replace("period 6", "wavelength 0")),
    /wavelength/,
  );
});
