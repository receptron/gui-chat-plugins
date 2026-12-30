import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { particlesOf } from "../src/shapescript/particles";
import { seekPose } from "../src/shapescript/pose";

function cloud(script: string) {
  const root = astToThreeJS(parseShapeScript(script));
  const points = particlesOf(root)?.object.children[0];
  assert.ok(points instanceof THREE.Points);
  return { root, points };
}

it("enables curl only on request and reads a preset override", () => {
  const source = readFileSync(
    new URL("../examples/vfx/CurlStream.shape", import.meta.url),
    "utf8",
  );
  const { points } = cloud(
    source.replace(
      "particles CurlStream {}",
      "particles CurlStream { curlFlow 2 .5 -1 }",
    ),
  );
  assert.deepEqual(
    points.material.uniforms.curlFlow.value.toArray(),
    [2, 0.5, -1],
  );
  assert.match(points.material.vertexShader, /uniform float salt;/);
  const both = cloud("particles glow {\n noise .1 3 2\n curlFlow 1 1 1\n}");
  assert.equal(
    both.points.material.vertexShader.match(/uniform float salt;/g)?.length,
    1,
  );
  assert.match(points.material.vertexShader, /sin\(coord.zxy\)/);
  assert.doesNotMatch(
    cloud("particles glow { count 40 }").points.material.vertexShader,
    /curlFlow/,
  );
});

it("seeks a flowing trail back to the same origins and clock", () => {
  const { root, points } = cloud(`animate {
 name "source"
 key 0 position -2 0 0
 key 6 position 2 0 0
 sphere { size .1 }
}
particles trail {
 follow "source"
 rate 32
 life 1
 curlFlow .8 2 2
}`);
  const sample = (seconds: number) => {
    seekPose(root, seconds);
    return [
      points.material.uniforms.time.value,
      ...points.geometry.attributes.origin.array,
    ];
  };
  const first = sample(0.75);
  assert.notDeepEqual(sample(4), first);
  assert.deepEqual(sample(0.75), first);
});

it("validates curlFlow arity, ranges and emitter type", () => {
  for (const args of [
    "1 1",
    "1 1 1 1",
    "-1 1 1",
    "101 1 1",
    "1 0 1",
    "1 1001 1",
    "1 1 -101",
  ])
    assert.throws(
      () => cloud(`particles glow { curlFlow ${args} }`),
      /needs strength/,
    );
  assert.throws(
    () => cloud("particles confetti { curlFlow 1 2 3 }"),
    /is not a line/,
  );
});
