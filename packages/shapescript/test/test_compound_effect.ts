import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildScene } from "../src/cli/check";
import { particlesOf } from "../src/shapescript/particles";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneInfoOf } from "../src/shapescript/toThreeJS";
import { parseShapeScript } from "../src/shapescript/parser";

const burst = `define Burst effect {
 particles glow {
  position 1 -2 3
  count 5
  burst .25
 }
 particles stars { count 3 }
}
`;
it("places and delays all emitters together without changing another instance", () => {
  const root = buildScene(
    burst +
      `effect Burst {
 position -2 1 0
 delay .5
}
effect Burst {}`,
  );
  try {
    const info = sceneInfoOf(root)?.particles;
    assert.deepEqual(
      info?.map((p) => p.bursts),
      [[0.75], [0.5], [0.25], [0]],
    );
    const clouds = particlesOf(root)?.object.children.filter(
      (c) => c instanceof THREE.Points,
    );
    assert.deepEqual(
      clouds?.map((c) => c.material.uniforms.centre.value.toArray()),
      [
        [-1, -1, 3],
        [1, -2, 3],
      ],
    );
  } finally {
    disposeObject3D(root);
  }
});
it("bounds expansion and rejects external or unrelated effect content", () => {
  for (const child of [
    "",
    "camera {}",
    'particles glow { follow "car" }',
    "effect Burst {}",
    "particles glow {}\n light {}",
  ]) {
    assert.throws(
      () => parseShapeScript("define Bad effect { " + child + " }"),
      /effect/,
    );
  }
  for (const input of [
    "delay -1",
    "position 1 2",
    "position 10000 0 0",
    "camera 1",
    "delay 1\n delay 2",
  ]) {
    assert.throws(() => buildScene(burst + "effect Burst { " + input + " }"));
  }
  assert.throws(
    () => parseShapeScript(burst + "effect Burst {}\n".repeat(850)),
    /4096/,
  );
  assert.throws(() => buildScene(burst + "effect Burst {}\n".repeat(33)), /64/);
});
