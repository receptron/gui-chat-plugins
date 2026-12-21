import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { particlesOf } from "../src/shapescript/particles";
import { seekPose } from "../src/shapescript/pose";

const model = (script: string) => astToThreeJS(parseShapeScript(script));
function points(root: THREE.Group) {
  const obj = particlesOf(root)?.object.children[0];
  assert.ok(obj instanceof THREE.Points);
  return obj;
}
it("builds one seeded GPU cloud with scoped scalar motion", () => {
  const script = `particles glow {
 count 20000
 emitter disk
 radius 3
 vortex 0.8
 attraction -0.3
 color #5588FF
 color #FF88CC
 motion position cos(i) * sqrt(i) * 0.02 sin(i) * sqrt(i) * 0.02 sin(time + age + i) * 0.1
 }`;
  const p = points(model(script));
  assert.equal(p.geometry.attributes.position.count, 20000);
  assert.equal(p.material.blending, THREE.AdditiveBlending);
  assert.equal(p.material.uniforms.attraction.value, -0.3);
  assert.deepEqual(
    p.geometry.attributes.position.array,
    points(model(script)).geometry.attributes.position.array,
  );
});
it("seeks nested trails by birth time even after replacing the entire ring", () => {
  const script = `group {
 position 2 0 0
 animate {
 name "comet"
 key 0 position 0 0 0
 key 5 position 5 0 0
 sphere { size 0.1 }
 }
}
particles trail {
 follow "comet"
 rate 4
 life 1
 blend normal
}`;
  const root = model(script),
    other = model(script);
  const { geometry, material } = points(root);
  assert.equal(material.blending, THREE.NormalBlending);
  seekPose(root, 3.25);
  assert.equal(geometry.attributes.origin.getX(1), 5.25);
  assert.equal(geometry.attributes.origin.getX(2), 4.5);
  seekPose(root, 0.25);
  seekPose(other, 0.25);
  for (const name of ["birth", "origin"])
    assert.deepEqual(
      geometry.attributes[name].array,
      points(other).geometry.attributes[name].array,
    );
});
it("samples transformed mesh faces", () => {
  const p = points(
    model(`cube {
 name "face"
 position 3 0 0
 size 2
 }
 particles glow {
 surface "face"
 count 100
 }`),
  ).geometry.attributes.position;
  for (let i = 0; i < p.count; i++)
    assert.equal(
      Math.max(
        Math.abs(p.getX(i) - 3),
        Math.abs(p.getY(i)),
        Math.abs(p.getZ(i)),
      ),
      1,
    );
});
it("rejects invalid sources, formulas and aggregate allocations", () => {
  for (const [body, reason] of [
    ["trail { rate 5 }", /follow/],
    ['trail { follow "missing" }', /cannot find/],
    ["glow { rate 70000\n life 2 }", /131072/],
    ["glow { count 100000 }\nparticles glow { count 31073 }", /131072/],
    ['trail { follow "comet"\n rate 20000\n life 2 }', /32768/],
    ["glow { noise 0.1 0 }", /frequency/],
    ["glow { brightness -1 }", /brightness/],
    ["glow { scale 2 1 }", /scale/],
    ["glow { motion position rnd 0 0 }", /particle motion/],
    ["glow { rate 100\n burst 1 }", /rate replaces/],
  ] as const)
    assert.throws(() => model("particles " + body), reason);
});
it("opts into scene-wide HDR and validates the fields", () => {
  assert.equal(sceneInfoOf(model("cube")).postprocess, undefined);
  const root = model(`postprocess {
 tone reinhard
 exposure 0.8
 bloom 0.7
 radius 0.6
 threshold 1.25
 }
 cube`);
  assert.deepEqual(sceneInfoOf(root).postprocess, {
    tone: "reinhard",
    exposure: 0.8,
    bloom: 0.7,
    radius: 0.6,
    threshold: 1.25,
  });
  for (const line of [
    "tone other",
    "exposure 0",
    "radius 2",
    "bloom 6",
    "threshold -1",
    "threshold 1\n threshold 2",
    "foo 0",
  ])
    assert.throws(() => model("postprocess { " + line + " }"), /postprocess/);
  assert.throws(() => model("postprocess {}\npostprocess {}"), /one block/);
  assert.throws(() => model("group { postprocess {} }"), /root/);
});
it("keeps particle sizes and intensities in range without shifting the seeded positions", () => {
  const cloud = (extra: string) =>
    points(
      model(`particles glow {
 count 256
 emitter disk
 seed 12
 color 1 1 1
 ${extra}
 }`),
    );
  const p = cloud("brightness 0.25 3\n scale 0.02 0.12\n noise 0.13 2 0.4");
  assert.deepEqual(
    p.geometry.attributes.position.array,
    cloud("").geometry.attributes.position.array,
  );
  assert.deepEqual(p.material.uniforms.field.value.toArray(), [0.13, 2, 0.4]);
  for (const [attr, lo, hi] of [
    ["pointDiameter", 0.02, 0.12],
    ["tint", 0.25, 3],
  ] as const) {
    const data = p.geometry.attributes[attr].array;
    assert.ok(Math.min(...data) >= lo && Math.max(...data) <= hi);
    assert.ok(Math.max(...data) - Math.min(...data) > (hi - lo) * 0.9);
  }
});
it("accepts a 100k point field", () => {
  assert.equal(
    points(model("particles glow { count 100000 }")).geometry.attributes
      .position.count,
    100000,
  );
});

it("allows 64 blocks shared by solid and luminous particles", () => {
  const script = [
    ...Array(63).fill("particles glow { count 1 }"),
    "particles stars { count 1 }",
  ].join("\n");
  assert.equal(particlesOf(model(script))?.info.length, 64);
  assert.throws(
    () => model(script + "\nparticles glow { count 1 }"),
    /64 at most/,
  );
});

it("budgets 512 motion nodes per block across all three coordinates", () => {
  // 255 leaves and 254 additions, plus sin(i) and age.
  const x = Array(255).fill("i").join(" + ");
  const block = (z: string) => `particles glow {
    count 1
    motion position (${x}) sin(i) ${z}
  }`;
  const script = [block("age"), block("time")].join("\n");
  assert.equal(particlesOf(model(script))?.info.length, 2);
  assert.throws(() => model(block("sin(age)")), /512 expression nodes/);
});
