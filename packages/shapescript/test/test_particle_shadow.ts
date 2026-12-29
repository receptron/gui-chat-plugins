import assert from "node:assert/strict";
import { it } from "node:test";
import { Float32BufferAttribute } from "three";
import { bakeParticleShadow } from "../src/shapescript/particleShadow";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

function shaded(z: number[], direction = 1, strength = 1, count = z.length) {
  const position = new Float32BufferAttribute(
    z.flatMap((d) => [0, 0, d]),
    3,
  );
  const tint = new Float32BufferAttribute(
    z.flatMap(() => [1, 0.5, 0]),
    3,
  );
  const diameter = new Float32BufferAttribute(
    z.map(() => 0.1),
    1,
  );
  bakeParticleShadow(position, diameter, tint, count, [
    0,
    0,
    direction,
    strength,
  ]);
  return [...tint.array];
}
it("attenuates the rear layer, reverses with light, and skips equal depths", () => {
  const dim = Math.fround(Math.exp(-1)),
    a = [1, 0.5, 0],
    b = [dim, dim / 2, 0];
  assert.deepEqual(shaded([1, 0]), [...a, ...b]);
  assert.deepEqual(shaded([1, 0], -1), [...b, ...a]);
  assert.deepEqual(shaded([1, 1]), [...a, ...a]);
  assert.deepEqual(shaded([1, 0], 1, 0), [...a, ...a]);
  assert.deepEqual(shaded([1, 0, 1, 0], 1, 1, 2), [...a, ...b, ...a, ...b]);
});
it("leaves separated columns unshadowed", () => {
  const t = new Float32BufferAttribute([1, 1, 1, 1, 1, 1], 3);
  bakeParticleShadow(
    new Float32BufferAttribute([0, 0, 1, 20, 0, 0], 3),
    new Float32BufferAttribute([0.1, 0.1], 1),
    t,
    2,
    [0, 0, 1, 10],
  );
  assert.deepEqual([...t.array], [1, 1, 1, 1, 1, 1]);
});
it("rejects invalid or continuous emitter shadows", () => {
  const build = (s: string) => astToThreeJS(parseShapeScript(s));
  for (const arg of ["0 0 0 1", "0 1 0", "0 1 0 65", "0 1 0 -1", "0 1 0 1 2"])
    assert.throws(
      () => build("particles glow { bakedShadow " + arg + " }"),
      /bakedshadow/i,
    );
  assert.throws(
    () => build("particles glow {\n rate 10\n bakedShadow 0 1 0 1\n}"),
    /needs bursts/,
  );
});
