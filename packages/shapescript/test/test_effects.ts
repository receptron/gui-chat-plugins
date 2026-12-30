import * as THREE from "three";
import { auroraAzimuthOf, curtainFolds, skyOf } from "../src/shapescript/sky";
import { noiseOf } from "../src/shapescript/noise";
import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
const build = (s: string) => astToThreeJS(parseShapeScript(s));
const drop = `physics {
 start 2
 duration 2
 gravity 0
 ball {
 name "pea"
 position -3 0 0
 velocity 2 0 0
 }
 box { name "bell" }
}
`;
it("drives a burst and a track from the same delayed impact", () => {
  const root = build(
    drop +
      `define hit impactTime("pea" "bell")
particles stars {
 burst hit
 count impactCount("bell" "pea")
}
animate {
 name "flag"
 key hit position 0 0 0
 key (hit + 1) position 0 impactSpeed("bell" "pea" 1) 0
 cube
}`,
  );
  const info = sceneInfoOf(root);
  assert.equal(info.particles?.[0]?.instances, 1);
  assert.equal(info.physics?.impacts[0]?.time, 3);
  seekPose(root, 3.5);
  assert.equal(root.getObjectByName("flag")?.position.y, 1);
  seekPose(root, 4);
  assert.equal(root.getObjectByName("flag")?.position.y, 2);
  seekPose(root, 2);
  assert.equal(root.getObjectByName("flag")?.position.y, 0);
  assert.throws(
    () => build(drop + 'define hit impactTime("pea" "bell" 2)'),
    /No recorded/,
  );
});
it("checks optical parameters before rendering", () => {
  const options = sceneInfoOf(
    build(`postprocess {
 focus 4
 rackFocus 1 2 8
 aperture 8
 fog 0.1
 fogColor 0.1 0.2 0.3
 rays 1
 rayOrigin 0.5 0.8
}
sphere`),
  ).postprocess;
  assert.deepEqual(options?.fogColor, [0.1, 0.2, 0.3]);
  assert.equal(options?.focus, 4);
  assert.deepEqual(options?.rackFocus, [1, 2, 8]);
  for (const line of [
    "aperture 4",
    "fog -1",
    "rayOrigin 1 2",
    "focus 0",
    "rays 6",
    "fogColor .2 .3",
    "rackFocus 1 0 3",
  ])
    assert.throws(
      () => build("postprocess { " + line + " }\nsphere"),
      /postprocess/,
    );
});
const box = (joint: string) =>
  build(`physics {
 duration 2
 gravity 0
 box {
 name "bar"
 mass 1
 size 2 .1 .1
 ${joint}
 }
}`);
it("turns around a fixed local pivot and restores a spring", () => {
  const root = box("hinge 0 0 1\npivot -1 0 0\nmotor 1.570796");
  seekPose(root, 1);
  const bar = root.getObjectByName("bar");
  assert.ok(bar);
  assert.ok(
    Math.abs(bar.position.x + 1) < 0.03 && Math.abs(bar.position.y - 1) < 0.03,
    bar.position.toArray().join(),
  );
  const spring = box("spring 40 4 1\nanchor 0 2 0");
  seekPose(spring, 0.5);
  const bob = spring.getObjectByName("bar");
  assert.ok(bob && bob.position.y > 1);
  seekPose(spring, 0);
  assert.equal(bob.position.y, 0);
  for (const bad of [
    "hinge 0 0 0",
    "motor 1",
    "spring 10 1 1",
    "anchor 0 1 0",
    "pivot 1 0 0",
  ])
    assert.throws(() => box(bad));
});
it("seeks water, cloth and smoke deterministically", () => {
  for (const kind of ["water", "cloth", "smoke"]) {
    const root = build(kind + " { duration 3 }");
    const mesh = root.children[0] as import("three").Mesh;
    const p = mesh.geometry.getAttribute("position");
    const before = Array.from(p.array);
    seekPose(root, 1);
    assert.notDeepEqual(Array.from(p.array), before);
    if (kind === "cloth")
      assert.deepEqual(Array.from(p.array).slice(0, 3), before.slice(0, 3));
    seekPose(root, 0);
    assert.deepEqual(Array.from(p.array), before);
    assert.throws(() => build(kind + " { size 0 2 }"));
  }
});
it("makes finishes for both meshes and groups", () => {
  for (const finish of [
    "marble",
    "snow",
    "rust",
    "ice",
    "pearl",
    "iridescent",
    "hologram",
    "lava",
  ]) {
    const root = build("group {\n material " + finish + "\n sphere\n }");
    const mat = (root.children[0]?.children[0] as import("three").Mesh)
      .material as import("three").MeshPhysicalMaterial;
    if (["iridescent", "hologram", "pearl"].includes(finish))
      assert.ok(mat.iridescence > 0);
    else assert.ok(noiseOf(mat), finish);
  }
});

it("varies waves by seed without changing a replay or a calm surface", () => {
  const positions = (seed: number, amplitude = 0.08, time = 1) => {
    const root = build(`water {
 seed ${seed}
 amplitude ${amplitude}
 }`);
    seekPose(root, time);
    const mesh = root.children[0] as import("three").Mesh;
    return Array.from(mesh.geometry.getAttribute("position").array);
  };
  assert.deepEqual(positions(11), positions(11));
  assert.notDeepEqual(positions(11), positions(12));
  assert.deepEqual(positions(1, 0), positions(2, 0, 2));
  assert.throws(() => positions(0.5), /integer/);
});

it("keeps sky outside model bounds and seeks seeded cloud layers", () => {
  const script =
    'cube\nrainbow { secondary .4 }\nsky {}\nclouds { type cumulus\n duration 4 }\nclouds { type "cirrus" }\nclouds { type cirrocumulus }';
  const root = build(script);
  assert.equal(root.children.length, 1);
  const sky = skyOf(root);
  assert.ok(sky);
  const uniforms = sky.object.material.uniforms;
  assert.ok(uniforms.sun?.value.z > 0);
  assert.equal(uniforms.bow?.value.y, 0.4);
  const layers = uniforms.layers?.value;
  assert.equal(layers.length, 3);
  const first = layers[0].offset.clone();
  seekPose(root, 2);
  assert.ok(Math.abs(first.x - layers[0].offset.x - 0.56) < 1e-6);
  seekPose(root, 0);
  assert.deepEqual(layers[0].offset, first);
  const other = skyOf(build(script));
  assert.ok(other);
  assert.deepEqual(
    other.object.material.uniforms.layers?.value[0].offset,
    first,
  );
  other.dispose();
  sky.dispose();
  assert.equal(skyOf(build("cube")), undefined);
});
it("validates atmosphere settings and respects an explicit sun", () => {
  const sky = skyOf(build("rainbow {}\nsky { sun 0 0 -1 }\ncube"));
  assert.ok(sky);
  assert.equal(sky.object.material.uniforms.sun?.value.z, -1);
  sky.dispose();
  for (const s of [
    "sky { sun 0 0 0 }",
    "sky {}\nsky {}",
    "rainbow { secondary 2 }",
    "clouds { type rain }",
    "clouds { seed .1 }",
    "clouds { size 1 0 1 }",
    "clouds { coverage 2 }",
    "clouds {}\n".repeat(4),
  ])
    assert.throws(() => build(s + "\ncube"), /sky|clouds|rainbow/);
});

it("reads an aurora's evaluated azimuth without making anything to draw", () => {
  const near = (script: string, turns: number) => {
    const at = auroraAzimuthOf(build(script));
    assert.ok(at !== undefined, script);
    assert.ok(Math.abs(at - turns * Math.PI) < 1e-9, script + ": " + at);
  };
  near("sky { aurora { azimuth 1 } }", 1);
  near("define Borealis aurora { azimuth 1 }\nsky { aurora Borealis }", 1);
  near(
    "define B aurora {\n // azimuth 0\n azimuth (.25 * 2) // azimuth 1\n}\nsky {\n aurora B\n}",
    0.5,
  );
  near("sky { aurora { azimuth -1 / 2 } }", -0.5);
  near("sky { aurora 1 }", 0);
  // The sky's own azimuth turns the stars, not the aurora.
  near("sky {\n aurora { intensity 1 }\n azimuth .5\n}", 0);
  assert.equal(auroraAzimuthOf(build("cube")), undefined);
  assert.equal(auroraAzimuthOf(build("sky { stars 1 }")), undefined);
  assert.equal(
    auroraAzimuthOf(build("sky { aurora {\n intensity 0\n azimuth 1\n} }")),
    undefined,
  );
  // Numbers only. three numbers what it makes, so a texture, a geometry or a
  // material made in between would leave a gap.
  const ids = () => [
    new THREE.Texture().id,
    new THREE.BufferGeometry().id,
    new THREE.Material().id,
  ];
  const root = build("sky { aurora { azimuth .5 } }\ncube");
  const before = ids();
  assert.equal(auroraAzimuthOf(root), auroraAzimuthOf(root));
  const after = ids();
  assert.deepEqual(
    after,
    before.map((id) => id + 1),
  );
  // (A sky made to be drawn does leave one in each.)
  skyOf(root)?.dispose();
  ids().forEach((id, at) => assert.ok(id > (after[at] as number) + 1));
});
it("selects a repeatable night sky and lets an explicit sun override it", () => {
  const read = (fields: string) => {
    const sky = skyOf(build("sky { " + fields + " }"));
    assert.ok(sky);
    const { night, starOffset, sun } = sky.object.material.uniforms;
    sky.dispose();
    return {
      settings: night?.value.toArray(),
      offset: starOffset?.value.toArray(),
      elevation: sun?.value.y,
    };
  };
  const a = read("stars 2");
  assert.ok(a.elevation < 0);
  assert.equal(a.settings[1], 0);
  assert.deepEqual(a, read("stars 2\n seed 42"));
  assert.notDeepEqual(a.offset, read("stars 2\n seed 44").offset);
  assert.deepEqual(read("milkyWay .8\n tilt -.5\n azimuth 1").settings, [
    1,
    0.8,
    -Math.PI / 2,
    Math.PI,
  ]);
  assert.ok(read("stars 1\n sun 0 1 0").elevation > 0);
  for (const field of ["stars -1", "milkyWay 5", "azimuth 3", "seed .2"])
    assert.throws(() => read(field), /sky/);
});

it("seeks the aurora and validates water and optical controls", () => {
  const scene = build(`sky {
 aurora 1
 duration 5
 ibl .5
}
water {
 rain .7
 foam .6
}
postprocess {
 ao 1
 reach .3
 bounce .65
 samples 4
}`);
  const sky = skyOf(scene);
  assert.ok(sky);
  seekPose(scene, 3);
  assert.equal(sky.object.material.uniforms.aurora?.value.y, 3);
  seekPose(scene, 1);
  assert.equal(sky.object.material.uniforms.aurora?.value.y, 1);
  assert.equal(sceneInfoOf(scene).postprocess?.samples, 4);
  sky.dispose();
  for (const source of [
    "water { foam 2 }",
    "cloth { rain 1 }",
    "sky { ibl -1 }",
    "postprocess { samples 3 }",
  ])
    assert.throws(() => build(source + "\nsphere"));
});
it("reads an aurora block, keeps the scalar form and bounds every control", () => {
  const read = (fields: string) => {
    const scene = build("sky {\n" + fields + "\n}");
    const sky = skyOf(scene);
    assert.ok(sky);
    const { aurora, curtain, shimmer, sun } = sky.object.material.uniforms;
    sky.dispose();
    return {
      scene,
      aurora: aurora?.value,
      curtain: curtain?.value.toArray(),
      shimmer: shimmer?.value.toArray(),
      night: sun?.value.y < 0,
    };
  };
  const plain = read(" aurora 1\n seed 43");
  assert.equal(plain.aurora.x, 1);
  assert.deepEqual(plain.curtain, [3, 0.3, 1, 0.5]);
  assert.deepEqual(plain.shimmer.slice(0, 3), [0.7, 1, 0]);
  assert.ok(plain.night);
  const block = `aurora {
 intensity .8
 curtains 4
 altitude .32
 spread 1.4
 turbulence .6
 rays .85
 speed .4
 azimuth .5
 seed 43
}
duration 6`;
  const nested = read(block);
  assert.ok(Math.abs(nested.aurora.x - 0.8) < 1e-6);
  assert.deepEqual(nested.curtain, [4, 0.32, 1.4, 0.6]);
  assert.deepEqual(nested.shimmer.slice(0, 3), [0.85, 0.4, Math.PI / 2]);
  assert.ok(nested.night);
  // The block's seed chooses the folds; without one the sky's seed does.
  assert.equal(nested.shimmer[3], plain.shimmer[3]);
  assert.deepEqual(read(block).shimmer, nested.shimmer);
  assert.notEqual(read(" aurora {\n seed 44\n }").shimmer[3], plain.shimmer[3]);
  assert.equal(read(" aurora {}").aurora.x, 1);
  // Time is the only thing that moves it, forwards or back, to the duration.
  for (const [t, at] of [
    [4, 4],
    [1, 1],
    [9, 6],
  ] as const) {
    seekPose(nested.scene, t);
    assert.equal(nested.aurora.y, at);
  }
  assert.deepEqual(nested.curtain, [4, 0.32, 1.4, 0.6]);
  for (const field of [
    "aurora 4",
    "aurora 1\n aurora { }",
    "aurora { intensity 4 }",
    "aurora { curtains 6 }",
    "aurora { curtains 2.5 }",
    "aurora { altitude 0 }",
    "aurora { spread 4 }",
    "aurora { turbulence 3 }",
    "aurora { rays -1 }",
    "aurora { speed 5 }",
    "aurora { azimuth 3 }",
    "aurora { seed .5 }",
    "aurora { colour 1 }",
    "aurora { rays 1\n rays 1 }",
  ])
    assert.throws(() => read(field), /sky.*aurora/, field);
});
it("hashes the aurora's curtains off the GPU and squares without pow", () => {
  const read = (seed: number) => {
    const sky = skyOf(build(`sky {\n aurora 1\n seed ${seed}\n}`));
    assert.ok(sky);
    const { uniforms, fragmentShader } = sky.object.material;
    sky.dispose();
    const folds: number[] = uniforms.folds?.value;
    return { folds, phase: uniforms.shimmer?.value.w, fragmentShader };
  };
  const { folds, phase, fragmentShader } = read(43);
  // What a seed looks like must not depend on a driver's sin: these are the
  // single-precision values, exact in a float uniform.
  assert.deepEqual(
    folds,
    [0.43359375, 0.662109375, 0.4921875, 0.265625, 0.63671875],
  );
  assert.deepEqual(folds, curtainFolds(phase));
  for (const fold of folds) {
    assert.ok(fold >= 0 && fold < 1);
    assert.equal(fold, Math.fround(fold));
  }
  assert.notDeepEqual(read(44).folds, folds);
  assert.match(fragmentShader, /uniform float folds\[5\];/);
  const start = fragmentShader.indexOf("vec3 curtains(");
  const body = fragmentShader.slice(
    start,
    fragmentShader.indexOf("\n}", start),
  );
  assert.match(body, /float hash=folds\[i\];/);
  assert.doesNotMatch(body, /fract\(sin\(/);
  // pow of a negative base is undefined in GLSL; the only ones left are
  // constant positive bases.
  for (const [, base] of body.matchAll(/pow\(([^,]*),/g))
    assert.match(base ?? "", /^\.\d+$/);
});
it("grows reproducible groves and grass, with reversible wind", () => {
  for (const spec of [
    "tree { type pine",
    "tree { type oak",
    "tree { type kiawe",
    "tree { type birch",
    "grass { count 40000",
  ]) {
    const grow = (seed: number) =>
      build(spec + "\n wind .5\n seed " + seed + "\n}");
    const positions = (root: ReturnType<typeof build>) =>
      (root.children[0] as import("three").Mesh).geometry.getAttribute(
        "position",
      ).array;
    const root = grow(3),
      original = positions(root).slice();
    assert.deepEqual(original, positions(grow(3)));
    assert.notDeepEqual(original, positions(grow(4)));
    seekPose(root, 1);
    assert.notDeepEqual(original, positions(root));
    seekPose(root, 0);
    assert.deepEqual(original, positions(root));
  }
  for (const invalid of [
    "tree {type grass}",
    "tree {count 41}",
    "grass {count 40001}",
    "tree {wind 2}",
    "grass {size 0 3}",
    "grass {seed .5}",
  ])
    assert.throws(() => build(invalid));
});
it("uses polished metals and respects custom gold", () => {
  const material = (script: string) =>
    (
      build(script).children[0] as import("three").Mesh<
        import("three").BufferGeometry,
        import("three").MeshStandardMaterial
      >
    ).material;
  for (const name of ["gold", "silver"]) {
    const m = material("sphere { material " + name + " }");
    assert.equal(m.metalness, 1);
    assert.equal(m.userData.localReflection, 1);
  }
  assert.equal(
    material("define gold material { color 1 0 0 }\nsphere { material gold }")
      .color.g,
    0,
  );
  assert.throws(() => build("sphere {finish {reflections 2}}"));
});
it("rolls on the triangulated turf, slows down by cut, and seeks from rest", () => {
  const distances = ["green", "fairway", "firstcut", "rough", "bunker"].map(
    (type) => {
      const root = build(`grass {
 type ${type}
 count 0
 putt 0 0 1.5 0
 start 1
 }`);
      const ball = root.getObjectByName("putt");
      assert.ok(ball);
      seekPose(root, 0.8);
      assert.equal(ball.position.x, 0);
      seekPose(root, 1.2);
      const q = ball.quaternion.clone();
      seekPose(root, 6);
      const x = ball.position.x;
      seekPose(root, 1.2);
      assert.ok(ball.quaternion.equals(q));
      return x;
    },
  );
  assert.deepEqual(
    distances,
    [...distances].sort((a, b) => b - a),
  );
  assert.equal(new Set(distances).size, 5);
  const root = build(`grass {
 type green
 count 0
 size 4 6
 slope .025 0
 putt .2 1.5 0 -1.32
 cup 0 0
 }`);
  const ball = root.getObjectByName("putt");
  assert.ok(ball);
  seekPose(root, 1.4);
  assert.ok(ball.position.x < 0.1);
  assert.ok(
    Math.abs(ball.position.y - 0.02135 - 0.025 * ball.position.x) < 0.00001,
  );
  seekPose(root, 3);
  assert.ok(ball.position.y < -0.09);
  seekPose(root, 0);
  assert.equal(ball.position.x, 0.2);
});
it("validates golf patches and accounts for their child meshes", () => {
  const script = `grass {
 type fairway
 green 2 1
 bunker 4 0 1 1
 count 2000
 slope .02 0
 undulation .15
 mowing stripes
 direction 30
 }`;
  assert.ok(build(script));
  assert.throws(
    () => astToThreeJS(parseShapeScript(script), { maxVertices: 20000 }),
    /vertices/,
  );
  for (const field of [
    "cup 8 0",
    "putt 0 0 1",
    "mowing bad",
    "slope 1 0",
    "resistance 0",
    "bunker 0 0 -1 2",
    "count 40001",
    "stripe 0",
    "start 1",
    "direction 0\ndirection 1",
  ])
    assert.throws(() => build("grass {type green\n" + field + "\n}"));
});

it("matches the original spatial gust at arbitrary seek times", () => {
  const tree = (wind: number) =>
    build(`tree { type birch
      seed 31
      height 7
      wind ${wind}
      duration 15
    }`);
  const positions = (root: THREE.Object3D) =>
    (root.children[0] as THREE.Mesh).geometry.getAttribute("position");
  const rest = positions(tree(0));
  const root = tree(0.7);
  const moved = positions(root);
  for (const time of [0, 11.5, 0.125, 11.5]) {
    seekPose(root, time);
    let maxError = 0;
    for (let i = 0; i < rest.count; i++) {
      const x = rest.getX(i),
        y = rest.getY(i),
        z = rest.getZ(i);
      const gust =
        ((0.7 * y * y) / 7) *
        0.047 *
        (0.48 * Math.sin(time * 2.8 - x * 1.7 + z) +
          0.32 * Math.sin(time * 4 - x * 3.4 - z * 2) +
          0.32);
      maxError = Math.max(
        maxError,
        Math.abs(moved.getX(i) - x - gust),
        Math.abs(moved.getZ(i) - z - 0.31 * gust),
        Math.abs(moved.getY(i) - y),
      );
    }
    assert.ok(maxError < 1e-6, `gust error ${maxError} at ${time}s`);
  }
});
for (const rigid of [false, true]) {
  it("places a marker at the recorded off-axis contact, rigid=" + rigid, () => {
    const scene = drop
      .replace("-3 0 0", "-3 .18 -.14")
      .replace(
        'box { name "bell" }',
        'box {\n name "bell"\n' + (rigid ? " mass 1\n" : "") + "}",
      );
    const root = build(
      scene +
        'cube {\n name "marker"\n position impactPosition("bell" "pea" 1)\n}',
    );
    const info = sceneInfoOf(root);
    const hit = info.physics?.impacts[0];
    assert.ok(hit);
    assert.ok(Math.abs(hit.position[0] + 0.5) < 0.01);
    assert.ok(Math.abs(hit.position[1] - 0.18) < 0.001);
    assert.ok(Math.abs(hit.position[2] + 0.14) < 0.001);
    assert.deepEqual(
      root.getObjectByName("marker")?.position.toArray(),
      hit.position,
    );
    assert.throws(
      () => build(scene + 'define p impactPosition("pea" "bell" 2)'),
      /No recorded/,
    );
  });
}
