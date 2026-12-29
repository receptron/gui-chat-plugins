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
