import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { createScatterWind } from "../src/shapescript/scatterWind";

function compile(m: THREE.Material, kind: "standard" | "depth" | "distance") {
  const shader = { ...THREE.ShaderLib[kind], uniforms: {} } as Parameters<
    typeof m.onBeforeCompile
  >[0];
  m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

it("filters projected foliage in lit passes only, using the scaled prototype axis", () => {
  const plant = new THREE.Group();
  const stem = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
  );
  stem.scale.y = 3;
  stem.position.y = 1.5;
  plant.add(stem);
  function make(screen: boolean) {
    const copy = plant.clone();
    createScatterWind(
      plant,
      {
        amplitude: 0.1,
        direction: [1, 0, 0],
        period: 4,
        wavelength: 2,
        stiffness: 2,
      },
      { value: 0 },
      screen,
    )(copy);
    return copy.children[0] as typeof stem;
  }
  const filtered = make(true);
  const original = make(false);
  assert.notEqual(
    filtered.material.customProgramCacheKey(),
    original.material.customProgramCacheKey(),
  );
  const lit = compile(filtered.material, "standard");
  assert.deepEqual(lit.uniforms.groveUp?.value.toArray(), [0, 1, 0]);
  assert.match(lit.vertexShader, /vCanopy = vec4/);
  assert.match(lit.fragmentShader, /dFdy\(vViewPosition.y \/ groveDepth\)/);
  assert.match(lit.fragmentShader, /dFdx\(vNormal\)/);
  assert.ok(
    lit.fragmentShader.indexOf("float grovePixel") <
      lit.fragmentShader.indexOf("#include <alphatest_fragment>"),
  );
  assert.ok(
    lit.fragmentShader.indexOf("groveFilter * (0.25") <
      lit.fragmentShader.indexOf("#include <lights_physical_fragment>"),
  );
  assert.ok(filtered.customDepthMaterial && filtered.customDistanceMaterial);
  for (const shader of [
    compile(original.material, "standard"),
    compile(filtered.customDepthMaterial, "depth"),
    compile(filtered.customDistanceMaterial, "distance"),
  ]) {
    assert.doesNotMatch(
      shader.vertexShader + shader.fragmentShader,
      /vCanopy|groveFilter/,
    );
  }
});
