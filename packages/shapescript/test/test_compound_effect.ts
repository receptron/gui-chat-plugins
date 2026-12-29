import { lightAt } from "../src/shapescript/stage";
import { volumeClock } from "../src/display/volumeTime";
import { animationOf, seekPose } from "../src/shapescript/pose";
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

const beacon = `define Beacon effect {
 particles glow { count 1 }
 sphere { position 0 1 0 }
 light {
  position 0 2 0
  falloff 2 5
  color 1 .3 .1 3
 }
 volume {
  type smoke
  size 2 3 2
  position 0 3 0
 }
}
`;
it("places static geometry, illumination and smoke relative to each particle effect", () => {
  const root = buildScene(
    beacon +
      `effect Beacon { position -2 0 0 }
effect Beacon {
 position 2 0 1
 delay .5
}`,
  );
  try {
    const info = sceneInfoOf(root);
    assert.deepEqual(
      info?.volumes?.map((v) => v.position),
      [
        [-2, 3, 0],
        [2, 3, 1],
      ],
    );
    assert.deepEqual(
      info?.lights?.map((v) => v.position),
      [
        { x: -2, y: 2, z: 0 },
        { x: 2, y: 2, z: 1 },
      ],
    );
    assert.deepEqual(
      info?.particles?.map((v) => v.bursts),
      [[0], [0.5]],
    );
    const centres: number[][] = [];
    root.traverse((c) => {
      if (c instanceof THREE.Mesh)
        centres.push(c.getWorldPosition(new THREE.Vector3()).toArray());
    });
    assert.deepEqual(centres, [
      [-2, 1, 0],
      [2, 1, 1],
    ]);
  } finally {
    disposeObject3D(root);
  }
});
it("keeps compound lights local and rejects unrelated content and out of range placement", () => {
  for (const bad of [
    "light { color 1 }",
    "light { position 0 1 0\n falloff 2 }",
    "volume { size 1 1 1 }",
    'sphere { texture "texture.png" }',
    "camera {}",
  ]) {
    assert.throws(
      () =>
        buildScene(
          "define Bad effect { particles glow {}\n" +
            bad +
            "\n}\neffect Bad {}",
        ),
      bad,
    );
  }
  assert.throws(
    () => buildScene(beacon + "effect Beacon { position 0 9999 0 }"),
    /translated/,
  );
});

it("activates the full effect on a recorded impact, including after rewind", () => {
  const root = buildScene(
    `physics {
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
` +
      beacon +
      `effect Beacon {
 start impactTime("pea" "bell")
 duration 1.25
 delay .25
}`,
  );
  try {
    const info = sceneInfoOf(root);
    const light = info?.lights?.[0];
    const mist = info?.volumes?.[0];
    const sparks = particlesOf(root)?.object.children[0];
    const core = root.children.find((c) => c instanceof THREE.Mesh);
    assert.ok(light && mist && sparks instanceof THREE.Points && core);
    assert.equal(animationOf(root)?.duration, 4.25);
    assert.deepEqual(info?.particles?.[0]?.bursts, [3.25]);
    for (const t of [0, 2.999, 3, 3.5, 4.25, 3.5, 0]) {
      seekPose(root, t);
      const active = t >= 3 && t < 4.25;
      assert.equal(sparks.visible, active);
      assert.equal(core.visible, active);
      assert.equal(lightAt(light, t).intensity, active ? 3 : 0);
      assert.equal(volumeClock(mist, t), active ? t - 3 : -1);
      if (active) assert.equal(sparks.material.uniforms.time.value, t - 3);
    }
  } finally {
    disposeObject3D(root);
  }
});
it("rejects incomplete and invalid windows", () => {
  for (const settings of [
    "start 1",
    "duration 0",
    "duration -1",
    "start -1\n duration 1",
    "start 99999\n duration 2",
    "duration 3\n duration 1",
  ]) {
    assert.throws(() =>
      buildScene(beacon + "effect Beacon { " + settings + " }"),
    );
  }
});

const stages = `export define Staged effect {
 phase .5 .75 {
  particles glow { count 42 }
  sphere { size .3 }
 }
 phase 1 .5 {
  light {
   position 0 0 0
   falloff 2 3
   color 1 .1 .3 4
  }
 }
}
`;
it("seeks overlapping phases relative to each invocation and keeps trailing silence", () => {
  const root = buildScene(
    stages +
      `effect Staged {
 start 2
 duration 3
}
effect Staged {}`,
  );
  try {
    const info = sceneInfoOf(root);
    assert.equal(animationOf(root)?.duration, 5);
    assert.deepEqual(
      info?.particles?.map((p) => p.bursts),
      [[2.5], [0.5]],
    );
    const light = info?.lights?.[0];
    const points = particlesOf(root)?.object.children[0];
    const core = root.children.find((c) => c instanceof THREE.Mesh);
    assert.ok(light && points && core);
    for (const t of [0, 2.5, 3, 3.25, 3.5, 4, 3, 0]) {
      assert.equal(lightAt(light, t).intensity, t >= 3 && t < 3.5 ? 4 : 0);
      seekPose(root, t);
      assert.equal(points.visible, t >= 2.5 && t < 3.25);
      assert.equal(core.visible, points.visible);
    }
  } finally {
    disposeObject3D(root);
  }
});
it("rejects empty, nested, invalid and overflowing effect phases", () => {
  for (const line of [
    "phase 1 0 { sphere {} }",
    "phase 1 1 {}",
    "phase -1 2 { sphere {} }",
    "phase 1 2 { phase 0 1 { sphere {} } }",
    "phase 0 1 { camera {} }",
    "phase 1 1 { ",
  ])
    assert.throws(() =>
      parseShapeScript(
        "define Bad effect { particles glow {}\n" + line + "\n}",
      ),
    );
  assert.throws(
    () => buildScene(stages + "effect Staged { duration 1.3 }"),
    /phase exceeds/,
  );
});

const offAxis =
  `physics {
 start 2
 duration 2
 gravity 0
 ball {
 name "pea"
 position -3 .18 -.14
 velocity 2 0 0
 }
 box { name "bell" }
}
` + beacon;
it("onImpact takes both position and clock from the same recorded hit", () => {
  const root = buildScene(
    offAxis +
      `effect Beacon {
 onImpact "bell" "pea" 1
 duration 1
 }`,
  );
  try {
    const info = sceneInfoOf(root);
    const hit = info?.physics?.impacts[0];
    const points = particlesOf(root)?.object.children[0];
    assert.ok(hit && points instanceof THREE.Points);
    const [x, y, z] = hit.position;
    assert.deepEqual(
      points.material.uniforms.centre.value.toArray(),
      hit.position,
    );
    assert.deepEqual(info?.volumes?.[0]?.position, [x, y + 3, z]);
    assert.deepEqual(info?.particles?.[0]?.bursts, [hit.time]);
    for (const t of [hit.time, hit.time + 1, 0, hit.time]) {
      seekPose(root, t);
      assert.equal(points.visible, t === hit.time);
    }
  } finally {
    disposeObject3D(root);
  }
});
it("rejects ambiguous and missing effect contacts", () => {
  for (const settings of ["start 2", "position 0 0 0", 'onImpact "bell" "pea"'])
    assert.throws(
      () =>
        buildScene(
          offAxis +
            'effect Beacon {\n onImpact "pea" "bell"\n ' +
            settings +
            "\n duration 1\n}",
        ),
      /onImpact/,
    );
  assert.throws(
    () => buildScene(offAxis + 'effect Beacon { onImpact "pea" "bell" }'),
    /duration/,
  );
  assert.throws(
    () =>
      buildScene(
        offAxis + 'effect Beacon { onImpact "pea" "bell" 2\n duration 1\n}',
      ),
    /No recorded/,
  );
});
