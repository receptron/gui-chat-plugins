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

it("applies a bounded force field after emission in world space, independent of seek history", () => {
  const at = (x: number, pull: number, spin = 0) => {
    const root = model(`particles stars {
      position ${x} 2 0
      area 0 0 0
      count 1
      gravity 0
      velocity 0 0 0
      speed 0
      forceField 1 2 0 2 ${pull} ${spin}
    }`);
    const stars = particlesOf(root)?.object.children[0];
    assert.ok(stars instanceof THREE.InstancedMesh);
    const sample = (time: number) => {
      seekPose(root, time);
      const matrix = new THREE.Matrix4();
      stars.getMatrixAt(0, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    };
    const first = sample(1);
    sample(0.3);
    assert.deepEqual(sample(1), first);
    return first;
  };
  assert.deepEqual(at(1, -3, 2).toArray(), [1, 2, 0]);
  assert.deepEqual(at(3, 3, 2).toArray(), [3, 2, 0]);
  assert.deepEqual(at(4, -3, 2).toArray(), [4, 2, 0]);
  assert.equal(at(2, 1).x, 2 - 9 / 32);
  assert.equal(at(2, -1).x, 2 + 9 / 32);
  assert.ok(
    at(2, 0, (8 * Math.PI) / 9).distanceTo(new THREE.Vector3(1, 2, 1)) < 1e-6,
  );
});

it("shares field defaults and per-instance overrides without touching ordinary glow", () => {
  const root = model(`export define Flare particles glow {
    count 5
    forceField 1 2 3 4 -5 6
  }
  particles Flare {}
  particles Flare { forceField 0 0 0 2 0 0 }`);
  const one = points(root),
    two = particlesOf(root)?.object.children[1];
  assert.ok(two instanceof THREE.Points);
  assert.deepEqual(
    one.material.uniforms.fieldCentre.value.toArray(),
    [1, 2, 3],
  );
  assert.deepEqual(
    one.material.uniforms.fieldRates.value.toArray(),
    [4, -5, 6],
  );
  assert.match(one.material.vertexShader, /world\.xz/);
  assert.equal(two.material.uniforms.fieldRates, undefined);
  assert.doesNotMatch(two.material.vertexShader, /fieldCentre/);
  for (const field of [
    "0 0 0 1 2",
    "0 0 0 0 1 1",
    "0 0 0 1 101 0",
    "0 0 0 1 1 1001",
    "0 0 0 1 1 1 1",
  ])
    assert.throws(
      () => model(`particles glow { forceField ${field} }`),
      /forcefield/i,
    );
});

it("pulls through all three axes with forceField3D, including particle overrides", () => {
  const root = model(`export define Fall particles stars {
 position 0 1 0
 area 0 0 0
 count 1
 gravity 0
 velocity 0 0 0
 speed 0
 forceField 0 0 0 2 1 0
 }
 particles Fall { forceField3D 0 0 0 2 1 0 }
 particles Fall { forceField3D 0 0 0 2 -1 0 }
 particles Fall {}
 `);
  for (const t of [1, 0.25, 1]) {
    seekPose(root, t);
    const ys = particlesOf(root)?.object.children.map((stars) => {
      assert.ok(stars instanceof THREE.InstancedMesh);
      const matrix = new THREE.Matrix4();
      stars.getMatrixAt(0, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix).y;
    });
    const shift = ((9 / 16) * t) / (1 + t);
    assert.deepEqual(ys, [Math.fround(1 - shift), Math.fround(1 + shift), 1]);
  }
  const glow = points(model("particles glow { forceField3D 0 0 0 3 1 0 }"));
  assert.match(glow.material.vertexShader, /world\.y\+=/);
  assert.throws(
    () =>
      model(`particles glow {
 forceField3D 0 0 0 2 1 0
 forceField 0 0 0 2 1 0
 }`),
    /either forceField/,
  );
});
it("morphs from motion offsets toward emitter-local targets and permits preset overrides", () => {
  const source = `define Swirl particles glow {
 motion position cos(i) 0 0
 morph 0 0 0 0
}
particles Swirl {
 morph (.5+.5*cos(time)) sin(i) age 1
}`;
  const p = points(model(source));
  const shader = p.material.vertexShader;
  assert.match(shader, /targetPoint=vec4\(.*cos\(time\).*sin\(i\),age,1e\+0\)/);
  assert.match(shader, /mix\(p,targetPoint.yzw,clamp\(targetPoint.x,0.,1.\)\)/);
  assert.ok(
    shader.indexOf("position+vec3(cos(i)") < shader.indexOf("targetPoint="),
  );
  assert.doesNotMatch(
    points(model("particles glow {}")).material.vertexShader,
    /targetPoint/,
  );
  for (const bad of ["0 1 2", "0 1 2 3 4", "rnd 1 2 3", "1 0 0 unknown(i)"])
    assert.throws(
      () => model("particles glow { morph " + bad + " }"),
      /morph|particle motion/,
    );
});

const morphPair = `cube {
 name "from"
 size 2
}
cube {
 name "to"
 size 2
 position 4 1 0
}
particles glow {
 surface "from"
 count 4096
 seed 78
 life 6
 morphSurface "to" (.5-.5*cos(time*pi/3))
}`;

it("matches seeded surfaces by spatial rank without changing the source draws", () => {
  const root = model(morphPair);
  const { geometry, material } = points(root);
  const { position: p, morphEnd: t } = geometry.attributes;
  const plain = points(model(morphPair.replace(/ morphSurface.*/, "")));
  assert.deepEqual(p.array, plain.geometry.attributes.position.array);
  assert.equal(plain.geometry.attributes.morphEnd, undefined);
  assert.match(material.vertexShader, /float morphAmount=clamp\(.*0\.,1\.\);/);
  assert.match(material.vertexShader, /mix\(p,morphEnd,morphAmount\)/);
  let error = 0;
  for (let i = 0; i < t.count; i++) {
    const x = t.getX(i) - 4,
      y = t.getY(i) - 1,
      z = t.getZ(i);
    assert.equal(Math.max(Math.abs(x), Math.abs(y), Math.abs(z)), 1);
    error += (x - p.getX(i)) ** 2 + (y - p.getY(i)) ** 2 + (z - p.getZ(i)) ** 2;
  }
  // Randomly paired points on unit cubes have mean squared distance ~3.33.
  assert.ok(error / t.count < 0.6);
  seekPose(root, 5);
  seekPose(root, 0.2);
  assert.deepEqual(
    t.array,
    points(model(morphPair)).geometry.attributes.morphEnd.array,
  );
});
it("requires both mesh endpoints and exactly one valid blend expression", () => {
  for (const script of [
    morphPair.replace('surface "from"', ""),
    morphPair.replace('morphSurface "to"', 'morphSurface "missing"'),
    morphPair.replace('morphSurface "to"', 'morphSurface "to" 2'),
    morphPair.replace('morphSurface "to"', 'morphSurface "to" bad'),
    morphPair.replace('morphSurface "to"', 'morph 0 1 2 3\n morphSurface "to"'),
  ])
    assert.throws(
      () => model(script),
      /morphSurface|morphsurface|particle motion|cannot find/,
    );
});
