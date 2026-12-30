import assert from "node:assert/strict";
import { it } from "node:test";
import { particlesOf } from "../src/shapescript/particles";
import { Points, Float32BufferAttribute } from "three";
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

it("samples four morph shadow keys and matches the baked source", () => {
  const model = (option: string) =>
    astToThreeJS(
      parseShapeScript(`sphere { name "seed" }
torus { name "ring" }
particles glow {
 count 800
 seed 25
 scale .25
 surface "seed"
 morphSurface "ring" (.5+.5*sin(time))
 ${option}
}`),
    );
  const points = (option: string) => {
    const obj = particlesOf(model(option))?.object.children[0];
    assert.ok(obj instanceof Points);
    return obj.geometry;
  };
  const baked = points("bakedShadow 0 1 0 1").getAttribute("tint");
  const g = points("morphShadow 0 1 0 1"),
    keys = g.getAttribute("shadowKeys");
  assert.equal(keys.itemSize, 4);
  assert.equal(keys.count, 800);
  assert.ok(
    Array.from(keys.array as Float32Array).every((x) => x >= 0 && x <= 1),
  );
  assert.ok(
    Array.from(keys.array as Float32Array).some(
      (x, i) => x !== keys.getX(Math.floor(i / 4)),
    ),
  );
  for (let i = 0; i < 800; i++)
    assert.ok(
      Math.abs(baked.getX(i) - g.getAttribute("tint").getX(i) * keys.getX(i)) <
        1e-6,
    );
  assert.deepEqual(
    keys.array,
    points("morphShadow 0 1 0 1").getAttribute("shadowKeys").array,
  );
  for (let count = 2; count <= 8; count++) {
    const geo = points("morphShadow 0 1 0 1 " + count);
    const front = geo.getAttribute("shadowKeys");
    const end = count > 4 ? geo.getAttribute("shadowTail") : front;
    assert.equal(geo.hasAttribute("shadowTail"), count > 4);
    if (count === 4) assert.deepEqual(front.array, keys.array);
    for (let i = 0; i < 800; i++) {
      assert.equal(front.getX(i), keys.getX(i));
      assert.equal(end.getComponent(i, (count - 1) % 4), keys.getW(i));
      for (let k = count; k % 4 !== 0; k++)
        assert.equal(end.getComponent(i, k % 4), 0);
    }
  }
  for (const suffix of ["1", "9", "2.5", "4 5"])
    assert.throws(
      () => model("morphShadow 0 1 0 1 " + suffix),
      /integer sample count/,
    );
  assert.throws(
    () => model("morphShadow 0 1 0 1\n bakedShadow 0 1 0 1"),
    /morphShadow/,
  );
  assert.throws(
    () =>
      astToThreeJS(parseShapeScript("particles glow { morphShadow 0 1 0 1 }")),
    /morphShadow/,
  );
});
