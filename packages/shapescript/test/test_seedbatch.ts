import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { createModelDisplay } from "../src/display/instancing";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";

const grove = `export define Rice material {
 vertex {
  maxOffset .15
  params .12 0 0 0
  glsl "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) {
   return vec3(params.x * p.y * sin(time + seed), 0.0, 0.0);
  }"
 }
 scatter {
  density 4
  seed 42
  group {
   cone {
    position 0 .5 0
    size .1 1 .1
   }
   sphere {
    position 0 1 0
    size .15
   }
  }
 }
}`;
const plot = `cube {
 size 3 .01 3
 material Rice
}`;

function seedOf(
  material: THREE.Material,
  kind: "standard" | "depth" | "distance",
) {
  const shader = { ...THREE.ShaderLib[kind], uniforms: {} } as Parameters<
    typeof material.onBeforeCompile
  >[0];
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  assert.match(shader.vertexShader, /attribute float groveSeed/);
  assert.equal(
    shader.vertexShader.includes("objectNormal = groveObjectNormal"),
    kind === "standard",
  );
  assert.equal(
    shader.vertexShader.includes("cross(du, dv)"),
    kind === "standard",
  );
  return shader.uniforms.groveSeed?.value;
}

it("preserves seeded multi-mesh copies in batches, shadows and unbatched draws", () => {
  const source = astToThreeJS(parseShapeScript([grove, plot, plot].join("\n")));
  const display = createModelDisplay(source);
  assert.equal(display.stats.instances, 146);
  assert.equal(display.stats.batches, 5);
  const batches: THREE.InstancedMesh[] = [];
  display.object.traverse((o) => {
    if (
      o instanceof THREE.InstancedMesh &&
      o.geometry.hasAttribute("groveSeed")
    )
      batches.push(o);
  });
  const values: number[][] = [];
  let freed = 0;
  for (const batch of batches) {
    const attribute = batch.geometry.getAttribute("groveSeed");
    assert.ok(attribute instanceof THREE.InstancedBufferAttribute);
    const seeds = Array.from(attribute.array);
    assert.equal(seeds.length, 36);
    assert.equal(new Set(seeds).size, 36);
    assert.ok(seeds.every((s) => s >= 0 && s < 1));
    values.push(seeds);
    assert.ok(batch.customDepthMaterial && batch.customDistanceMaterial);
    assert.equal(seedOf(batch.customDepthMaterial, "depth"), seeds[0]);
    assert.equal(seedOf(batch.customDistanceMaterial, "distance"), seeds[0]);
    seeds.forEach((s, i) => {
      const original = display.sourceOf(batch, i);
      assert.ok(original instanceof THREE.Mesh);
      assert.equal(original.geometry.getAttribute("groveSeed"), undefined);
      assert.equal(seedOf(original.material, "standard"), s);
      original.geometry.addEventListener("dispose", () =>
        assert.fail("source geometry was disposed"),
      );
    });
    batch.geometry.addEventListener("dispose", () => freed++);
  }
  for (const row of values) assert.deepEqual(row, values[0]);
  for (const time of [3, 1, 3]) {
    seekPose(source, time);
    display.sync();
    for (const batch of batches)
      assert.deepEqual(
        Array.from(batch.geometry.getAttribute("groveSeed").array),
        values[0],
      );
  }
  display.dispose();
  assert.equal(freed, 4);
});
