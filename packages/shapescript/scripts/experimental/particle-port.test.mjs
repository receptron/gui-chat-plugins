import assert from "node:assert/strict";
import { test } from "node:test";
import { parseShapeScript } from "../../src/shapescript/parser.ts";
import { astToThreeJS } from "../../src/shapescript/toThreeJS.ts";
import { particlesOf } from "../../src/shapescript/particles.ts";
import { glowDraftOf } from "../../src/shapescript/glow.ts";
import { portParticles } from "./particle-port.mjs";

test("dispatches only visible particle blocks with changed motion inputs", () => {
  const root = astToThreeJS(
    parseShapeScript(`particles glow {
 count 10
 motion position sin(i) 0 0
}
particles glow {
 count 10
 speed 1
}`),
  );
  const [a, b] = particlesOf(root).object.children;
  const calls = [];
  const update = portParticles(particlesOf(root).object, {
    draftOf: glowDraftOf,
    renderer: { compute: (kernels) => calls.push(kernels) },
  });
  assert.deepEqual(update.unsupported, []);
  assert.equal(update.computeBlocks, 2);
  assert.equal(update.meshes[0].geometry.hasAttribute("storage_push"), false);
  assert.equal(update.meshes[1].geometry.hasAttribute("storage_push"), true);
  b.visible = false;
  update();
  update();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 1);
  b.visible = true;
  update();
  assert.equal(calls[1].length, 1);
  assert.notEqual(calls[0][0], calls[1][0]);
  a.material.uniforms.time.value = 1;
  b.material.uniforms.period.value = 2;
  update();
  assert.equal(calls[2].length, 2);
  a.geometry.getAttribute("birth").needsUpdate = true;
  update();
  assert.deepEqual(calls[3], calls[0]);
  update.dispose();
});

test("carries the matched surface into both instanced and compute ports", () => {
  for (const compute of [false, true]) {
    const root = astToThreeJS(
      parseShapeScript(`sphere { name "a" }
 torus { name "b" }
 particles glow {
 count 64
 surface "a"
 morphSurface "b" (.5-.5*cos(time*pi/3))
 }`),
    );
    const particles = particlesOf(root).object;
    const target = particles.children[0].geometry.getAttribute("morphEnd");
    const update = portParticles(particles, {
      draftOf: glowDraftOf,
      renderer: compute ? { compute: () => {} } : undefined,
    });
    assert.deepEqual(update.unsupported, []);
    update();
    const attr = update.meshes[0].geometry.getAttribute(
      compute ? "storage_morphEnd" : "morphEnd",
    );
    assert.equal(attr.count, target.count);
    for (let i = 0; i < attr.count; i++) {
      assert.equal(attr.getX(i), target.getX(i));
      assert.equal(attr.getY(i), target.getY(i));
      assert.equal(attr.getZ(i), target.getZ(i));
    }
    update.dispose();
  }
});

test("packs eight shadow samples within WebGPU's eight vertex buffers even with drift", () => {
  const root = astToThreeJS(
    parseShapeScript(`sphere { name "a" }
torus { name "b" }
particles glow {
 surface "a"
 morphSurface "b" (.5+.5*cos(time))
 morphShadow 0 1 0 1 8
 count 60
 speed .1
}`),
  );
  const scene = particlesOf(root).object;
  const original = scene.children[0].geometry;
  const port = portParticles(scene, { draftOf: glowDraftOf });
  assert.deepEqual(port.unsupported, []);
  const { attributes } = port.meshes[0].geometry;
  assert.ok(
    new Set(Object.values(attributes).map((a) => a.data ?? a)).size <= 8,
  );
  for (const name of ["pointDiameter", "tint", "shadowKeys", "shadowTail"]) {
    const a = attributes[name],
      b = original.getAttribute(name);
    for (let i = 0; i < b.count; i++)
      for (let j = 0; j < b.itemSize; j++)
        assert.equal(a.getComponent(i, j), b.getComponent(i, j));
  }
  port.dispose();
});
