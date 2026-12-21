// A `formation` that moves dancers across the stage, a camera that `follow`s
// them and looks at the middle of several, and seeded `particles` (phase 20).
// What must hold: a dancer stands on its mark at the mark's time and steps
// between marks with its feet still while they are down; a pose is of its time
// alone; a camera goes with a dancer's place on the floor; particles are the
// same at a time whatever came before, end where they began as the motion
// loops, are drawn in one instanced mesh a block beside the model and are in
// no export; what is wrong is said with its line; and the sample shows it all.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { cameraAt, describeStage } from "../src/shapescript/stage";
import {
  MAX_TRAVEL_STEP,
  travelAt,
  travelsOf,
  type TravelMark,
} from "../src/shapescript/formation";
import {
  MAX_PARTICLES,
  PARTICLE_DEFAULTS,
  particlesOf,
} from "../src/shapescript/particles";
import { disposeObject3D } from "../src/shapescript/dispose";
import { createModelDisplay, STAGE_NAME } from "../src/display/instancing";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import type { ScriptSkeleton } from "../src/shapescript/skeleton";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

const model = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));
const refused = (script: string, why: RegExp): void => {
  assert.throws(() => model(script), why);
};

const JINGLE = `jingle {
    tempo 120
    marimba "C4 E4 G4 C5 | G4 E4 C4 G3 | C4 E4 G4 C5 | C5:4"
}`;
const BEAT = 0.5;
const BAR = 4 * BEAT;

/** Two dancers that trade places in bars 1 and 2 and come back in bar 3. */
const TRADE = `${JINGLE}
formation {
    at bar 0 "a" -1 0 0
    at bar 1 "a" -1 0 0
    at bar 2 "a" 1 0 0.4
    at bar 3 "a" 1 0 0.4
    at bar 4 "a" -1 0 0
    at bar 0 "b" 1 0 0
    at bar 1 "b" 1 0 0
    at bar 2 "b" -1 0 -0.4
    at bar 3 "b" -1 0 -0.4
    at bar 4 "b" 1 0 0
}
rig humanoid {
    name "a"
    dance {
        step bars 3 with clap
        hold bars 1
    }
}
rig robot {
    name "b"
    dance {
        step bars 3
        hold bars 1
    }
}`;

/** Where a skeleton's first bone (its hips) is in the model, on the floor. */
function hipsOf(root: THREE.Group, index: number, time: number): THREE.Vector3 {
  seekPose(root, time);
  root.updateMatrixWorld(true);
  const skeleton = at(sceneInfoOf(root).skeletons ?? [], index);
  return at(skeleton.bones, 0).object.getWorldPosition(new THREE.Vector3());
}

function jointIn(skeleton: ScriptSkeleton, name: string): THREE.Vector3 {
  const bone = skeleton.bones.find((each) => each.name === name);
  assert.ok(bone, name);
  skeleton.object.updateWorldMatrix(true, true);
  const inverse = skeleton.object.matrixWorld.clone().invert();
  return bone.object
    .getWorldPosition(new THREE.Vector3())
    .applyMatrix4(inverse);
}

/** The furthest a foot strays while it is down, and how many times one is. */
function planted(
  root: THREE.Group,
  index: number,
): { slip: number; locks: number } {
  const skeleton = at(sceneInfoOf(root).skeletons ?? [], index);
  let slip = 0;
  let locks = 0;
  for (const ik of skeleton.iks ?? []) {
    const name = at(skeleton.bones, ik.end).name;
    for (const { from, to } of ik.locks) {
      locks++;
      seekPose(root, from);
      const first = jointIn(skeleton, name);
      for (let k = 1; k <= 8; k++) {
        seekPose(root, from + ((to - from) * k) / 8);
        slip = Math.max(slip, jointIn(skeleton, name).distanceTo(first));
      }
    }
  }
  return { slip, locks };
}

describe("travelling marks", () => {
  const marks: TravelMark[] = [
    { time: 0, x: 0, z: 0, face: "path" },
    { time: 2, x: 0, z: 0, face: "path" },
    { time: 4, x: 0, z: 2, face: "path" },
  ];

  it("stand on each mark at its time, start and stop gently, and hold after", () => {
    const travels = travelsOf(marks, BEAT);
    assert.equal(travels.length, 1, "standing still is no travel");
    for (const mark of marks) {
      const here = travelAt(marks, travels, mark.time);
      assert.ok(
        Math.abs(here.x - mark.x) < 1e-12 && Math.abs(here.z - mark.z) < 1e-12,
      );
    }
    const early = travelAt(marks, travels, 2 + 0.05).z;
    const middle =
      travelAt(marks, travels, 3.05).z - travelAt(marks, travels, 3).z;
    assert.ok(early < middle / 4, "it gathers speed from rest");
    assert.equal(travelAt(marks, travels, 9).z, 2);
  });

  it("face the way they go with `face path`, and the front with `face front`", () => {
    const travels = travelsOf(marks, BEAT);
    // A rig faces +x in its own space: towards +z is a quarter turn right.
    const going = travelAt(marks, travels, 3).heading;
    assert.ok(Math.abs(going + Math.PI / 2) < 1e-9, `heading ${going}`);
    assert.equal(
      travelAt(marks, travels, 4).heading,
      0,
      "and turns back on its mark",
    );
    const front = marks.map((mark) => ({ ...mark, face: "front" as const }));
    assert.equal(travelAt(front, travelsOf(front, BEAT), 3).heading, 0);
  });
});

describe("a formation", () => {
  it("puts each dancer on its marks, and the motion loops where it began", () => {
    const root = model(TRADE);
    try {
      const info = sceneInfoOf(root);
      assert.deepEqual(info.warnings, []);
      assert.equal(animationOf(root)?.duration, 4 * BAR);
      const want = [
        [0, -1, 0, 1, 0],
        [BAR, -1, 0, 1, 0],
        [2 * BAR + BEAT, 1, 0.4, -1, -0.4],
        [4 * BAR, -1, 0, 1, 0],
      ] as const;
      for (const [time, ax, az, bx, bz] of want) {
        const a = hipsOf(root, 0, time);
        const b = hipsOf(root, 1, time);
        // The dance's own sway moves the hips a little about the mark.
        assert.ok(
          Math.hypot(a.x - ax, a.z - az) < 0.06,
          `a at ${time}: ${a.x}, ${a.z}`,
        );
        assert.ok(
          Math.hypot(b.x - bx, b.z - bz) < 0.06,
          `b at ${time}: ${b.x}, ${b.z}`,
        );
      }
      const said = info.formation;
      assert.ok(said);
      assert.equal(said.dancers.length, 2);
      assert.ok(said.dancers.every(({ loops }) => loops));
      assert.match(
        describeStage(info),
        /Formation: 2 dancers .*4 travels.*every dancer ends where it began\./,
      );
    } finally {
      disposeObject3D(root);
    }
  });

  it("keeps a foot still while it is down, also as the dancer travels", () => {
    const root = model(TRADE);
    try {
      for (const index of [0, 1]) {
        const { slip, locks } = planted(root, index);
        assert.ok(locks >= 8, `dancer ${index} steps (${locks} times down)`);
        assert.ok(slip < 1e-3, `dancer ${index}'s foot slips ${slip}`);
      }
      // And read off the feet themselves, 240 times a second through the
      // first travel: a foot at its lowest in two moments has not moved.
      const skeleton = at(sceneInfoOf(root).skeletons ?? [], 0);
      for (const name of ["foot left", "foot right"]) {
        const seen: THREE.Vector3[] = [];
        for (let time = BAR; time <= 2 * BAR; time += 1 / 240) {
          seekPose(root, time);
          seen.push(jointIn(skeleton, name));
        }
        const floor = Math.min(...seen.map(({ y }) => y));
        let down = 0;
        let slid = 0;
        for (let n = 1; n < seen.length; n++) {
          const [before, now] = [at(seen, n - 1), at(seen, n)];
          if (before.y > floor + 1e-4 || now.y > floor + 1e-4) continue;
          down++;
          slid = Math.max(slid, Math.hypot(now.x - before.x, now.z - before.z));
        }
        assert.ok(down > 100, `${name} is down through the travel (${down})`);
        assert.ok(slid < 1e-4, `${name} slides ${slid} while down`);
      }
      const travels = skeleton.rig?.dance?.travels;
      assert.ok(travels && travels.length === 2);
      for (const { stride } of travels) assert.ok(stride <= MAX_TRAVEL_STEP);
    } finally {
      disposeObject3D(root);
    }
  });

  it("gives the same pose at a time whatever was seen before", () => {
    const one = model(TRADE);
    const other = model(TRADE);
    try {
      for (const time of [5.3, 1.1, 7.9, 0.2]) seekPose(one, time);
      seekPose(one, 3.3);
      seekPose(other, 3.3);
      const read = (root: THREE.Group) => {
        root.updateMatrixWorld(true);
        return (sceneInfoOf(root).skeletons ?? []).flatMap(({ bones }) =>
          bones.flatMap(({ object }) => object.matrixWorld.elements),
        );
      };
      assert.deepEqual(read(one), read(other));
    } finally {
      disposeObject3D(one);
      disposeObject3D(other);
    }
  });

  it("moves a dancer turned by its rig's orientation to marks in the model", () => {
    const root = model(
      TRADE.replace('name "a"', 'name "a"\n    orientation 0 0.25 0'),
    );
    try {
      const a = hipsOf(root, 0, 2 * BAR + BEAT);
      assert.ok(Math.hypot(a.x - 1, a.z - 0.4) < 0.06, `${a.x}, ${a.z}`);
    } finally {
      disposeObject3D(root);
    }
  });

  it("says what is wrong, with its line", () => {
    refused(
      TRADE.replace('at bar 2 "a" 1 0 0.4', 'at bar 2 "a" 9 0 0.4'),
      /legs a step even at two steps a beat, and the most is 1\.6/,
    );
    refused(
      TRADE.replace('at bar 3 "a" 1 0 0.4', 'at bar 1.5 "a" 1 0 0.4'),
      /is placed by its `formation` at .* which is not after its mark before/,
    );
    refused(
      TRADE.replace('name "a"', 'name "a"\n    position 1 0 0'),
      /\(line \d+\) is placed by the `formation` \(line 5\), which says where it stands: leave out its `position`/,
    );
    refused(
      TRADE.replace('at bar 0 "a" -1 0 0', 'at bar 0 "a" -1 0'),
      /line 6 needs where the dancer stands as three numbers/,
    );
    refused(
      TRADE.replace("formation {", "formation {\n    face sideways"),
      /`face` is front or path/,
    );
    refused(`${TRADE}\nformation {\n    at 0 "a" 0 0 0\n}`, /a script has one/);
  });

  it("warns of a name it places nothing by, dancers that meet, and one that does not come back", () => {
    const warnings = (script: string) => sceneInfoOf(model(script)).warnings;
    assert.ok(
      warnings(
        TRADE.replace(
          'at bar 0 "b" 1 0 0',
          'at bar 0 "b" 1 0 0\n    at bar 0 "c" 0 0 0',
        ),
      ).some((warning) => warning.includes('"c" is no `rig` with that `name`')),
    );
    assert.ok(
      warnings(
        TRADE.replace('"b" -1 0 -0.4', '"b" 1 0 0.4').replace(
          '"b" -1 0 -0.4',
          '"b" 1 0 0.4',
        ),
      ).some((warning) => warning.includes('"a" and "b" come within')),
    );
    assert.ok(
      warnings(
        TRADE.replace('at bar 4 "a" -1 0 0', 'at bar 4 "a" 0 0 -1'),
      ).some((warning) =>
        warning.includes('"a" ends at another place than its first mark'),
      ),
    );
  });
});

describe("a camera that follows", () => {
  it("stands where it is said from a dancer's place on the floor", () => {
    const root = model(
      `${TRADE}\ncamera {\n    follow "a"\n    position 0 1.5 4\n    target "a"\n    key 0 fov 0.2\n    key bar 4 fov 0.2\n}`,
    );
    try {
      const camera = sceneInfoOf(root).camera;
      assert.ok(camera?.stage);
      // "a"'s marks as the formation has them: the camera goes along that
      // path, not with the sway and bounce of the dance above it.
      const marks: TravelMark[] = [
        [0, -1, 0],
        [BAR, -1, 0],
        [2 * BAR, 1, 0.4],
        [3 * BAR, 1, 0.4],
        [4 * BAR, -1, 0],
      ].map(([time, x, z]) => ({
        time: time as number,
        x: x as number,
        z: z as number,
        face: "front",
      }));
      const travels = travelsOf(marks, BEAT);
      for (const time of [0, 0.3, BAR + BEAT, BAR + 1.3, 2 * BAR + BEAT]) {
        seekPose(root, time);
        const path = travelAt(marks, travels, time);
        const { position } = cameraAt(camera, time);
        assert.ok(position);
        assert.ok(Math.abs(position.x - path.x) < 1e-9, `x at ${time}`);
        assert.ok(Math.abs(position.z - (path.z + 4)) < 1e-9, `z at ${time}`);
        assert.ok(Math.abs(position.y - 1.5) < 1e-9, `y at ${time}`);
      }
    } finally {
      disposeObject3D(root);
    }
  });

  it("looks at the middle of several names", () => {
    const root = model(
      `${TRADE}\ncamera {\n    position 0 2 6\n    key 0 target "a" "b"\n    key bar 4 target "a" "b"\n}`,
    );
    try {
      const camera = sceneInfoOf(root).camera;
      assert.ok(camera?.stage);
      const time = BAR + BEAT;
      seekPose(root, time);
      root.updateMatrixWorld(true);
      const middle = hipsOf(root, 0, time)
        .add(hipsOf(root, 1, time))
        .multiplyScalar(0.5);
      const { look } = cameraAt(camera, time);
      assert.ok(look);
      assert.ok(
        Math.abs(look.x - middle.x) < 0.05 &&
          Math.abs(look.z - middle.z) < 0.05,
      );
    } finally {
      disposeObject3D(root);
    }
  });

  it("warns of a follow with no position", () => {
    const { warnings } = sceneInfoOf(
      model(`${TRADE}\ncamera {\n    follow "a"\n    key 0 target "a"\n}`),
    );
    assert.ok(
      warnings.some((warning) => warning.includes("its `follow` is not used")),
    );
  });
});

const CONFETTI = `particles confetti {
    seed 5
    count 200
    burst 1
    burst 3
}`;
const BOX = `animate {
    key 0 position 0 0 0
    key 6 position 1 0 0
    cube { size 0.5 }
}`;

/** Every instance matrix of a model's particles at a time. */
function matrices(root: THREE.Group, time: number): number[] {
  seekPose(root, time);
  const field = particlesOf(root);
  assert.ok(field);
  return field.object.children.flatMap((mesh) =>
    Array.from((mesh as THREE.InstancedMesh).instanceMatrix.array),
  );
}

describe("particles", () => {
  it("are the same at a time whatever came before, and from a seed alone", () => {
    const one = model(`${BOX}\n${CONFETTI}`);
    const other = model(`${BOX}\n${CONFETTI}`);
    try {
      matrices(one, 5);
      matrices(one, 0.3);
      assert.deepEqual(matrices(one, 2.2), matrices(other, 2.2));
      const reseeded = model(`${BOX}\n${CONFETTI.replace("seed 5", "seed 6")}`);
      assert.notDeepEqual(matrices(reseeded, 2.2), matrices(other, 2.2));
      disposeObject3D(reseeded);
      assert.notDeepEqual(matrices(one, 2.2), matrices(one, 2.4), "they move");
    } finally {
      disposeObject3D(one);
      disposeObject3D(other);
    }
  });

  it("end where they began, so the loop has no seam", () => {
    const root = model(`${BOX}\n${CONFETTI.replace("burst 3", "burst 5")}`);
    try {
      const duration = animationOf(root)?.duration ?? 0;
      assert.equal(duration, 6);
      assert.deepEqual(matrices(root, duration), matrices(root, 0));
    } finally {
      disposeObject3D(root);
    }
  });

  it("are one instanced mesh a block, beside the model and in no export", async () => {
    const script = `${BOX}\n${CONFETTI}\nparticles stars {\n    burst 2\n}`;
    const root = model(script);
    try {
      const field = particlesOf(root);
      assert.ok(field);
      assert.equal(field.object.children.length, 2);
      const [confetti, stars] = field.object.children as THREE.InstancedMesh[];
      assert.ok(confetti?.isInstancedMesh && stars?.isInstancedMesh);
      assert.equal(confetti.count, 400);
      assert.equal(stars.count, PARTICLE_DEFAULTS.stars.count);
      let inside = false;
      root.traverse((object) => {
        if (object === field.object) inside = true;
      });
      assert.equal(inside, false, "they are not a part of the model");
      const display = createModelDisplay(root);
      assert.equal(display.object.name, STAGE_NAME);
      assert.ok(display.object.children.includes(field.object));
      display.dispose();
      assert.match(
        describeStage(sceneInfoOf(root)),
        /Particles: confetti \(line \d+\), 200 a burst at 1, 3 s, 5 s each, seed 5; stars .*: 460 in all, in 2 draw calls\./,
      );
    } finally {
      disposeObject3D(root);
    }
    const plain = await shapeScriptToStl(BOX);
    assert.deepEqual(
      await shapeScriptToStl(script),
      plain,
      "the STL is the model's",
    );
    const glb = await shapeScriptToGlb(script);
    const text = new TextDecoder().decode(glb);
    assert.ok(!text.includes("shapescript-particles"), "the GLB has none");
  });

  it("land on their floor, flat, and stars have none", () => {
    const root = model(
      `${BOX}\nparticles confetti {\n    count 50\n    life 6\n    floor 0.5\n}`,
    );
    try {
      seekPose(root, 5.5);
      const mesh = particlesOf(root)?.object.children[0] as THREE.InstancedMesh;
      const matrix = new THREE.Matrix4();
      const place = new THREE.Vector3();
      for (let n = 0; n < mesh.count; n++) {
        mesh.getMatrixAt(n, matrix);
        place.setFromMatrixPosition(matrix);
        assert.ok(Math.abs(place.y - 0.5) < 0.01, `piece ${n} at ${place.y}`);
      }
    } finally {
      disposeObject3D(root);
    }
  });

  it("give a model that moves nothing else a timeline of their own", () => {
    const root = model(`cube\n${CONFETTI}`);
    try {
      assert.equal(
        animationOf(root)?.duration,
        3 + PARTICLE_DEFAULTS.confetti.life,
      );
    } finally {
      disposeObject3D(root);
    }
  });

  it("time a burst in bars of the jingle", () => {
    const root = model(
      `${TRADE}\nparticles stars {\n    burst bar 2\n    burst beat 1\n}`,
    );
    try {
      assert.deepEqual(particlesOf(root)?.info[0]?.bursts, [BEAT, 2 * BAR]);
    } finally {
      disposeObject3D(root);
    }
  });

  it("are bounded, and say what is wrong with its line", () => {
    refused(
      `cube\nparticles confetti {\n    count ${MAX_PARTICLES}\n    burst 0\n    burst 1\n}`,
      /the most is 4096/,
    );
    refused(
      `cube\n${Array(65).fill("particles stars {\n count 1\n}").join("\n")}`,
      /64 at most/,
    );
    refused(
      `cube\nparticles snow {\n}`,
      /its kind is confetti or stars or glow or trail, not `snow`/,
    );
    refused(
      `cube\nparticles stars {\n    drag 0\n}`,
      /`drag` \(line 3\) needs a number from 0\.1 to 20/,
    );
    refused(
      `cube\nparticles stars {\n    sparkle 2\n}`,
      /`sparkle` \(line 3\) is not a line of it/,
    );
    assert.ok(
      sceneInfoOf(
        model(`${BOX}\nparticles stars {\n    burst 9\n}`),
      ).warnings.some((warning) => warning.includes("after the motion ends")),
    );
  });

  it("are quick to seek at their most", () => {
    const root = model(
      `cube\nparticles confetti {\n    count ${MAX_PARTICLES}\n}`,
    );
    try {
      const start = performance.now();
      for (let frame = 0; frame < 60; frame++) seekPose(root, frame / 30);
      const each = (performance.now() - start) / 60;
      assert.ok(
        each < 8,
        `a seek of ${MAX_PARTICLES} takes ${each.toFixed(2)} ms`,
      );
    } finally {
      disposeObject3D(root);
    }
  });

  it("are let go with the model", () => {
    const root = model(`cube\n${CONFETTI}`);
    const mesh = particlesOf(root)?.object.children[0] as THREE.InstancedMesh;
    let disposed = false;
    mesh.geometry.addEventListener("dispose", () => {
      disposed = true;
    });
    disposeObject3D(root);
    assert.ok(disposed);
  });
});

describe("the sample and what is said of it", () => {
  const sample = samples.find((one) => one.name === "Formation")?.args as {
    script: string;
  };

  it("has three dancers trade places, feet still, under confetti, and loops", () => {
    const root = model(sample.script);
    try {
      const info = sceneInfoOf(root);
      assert.deepEqual(info.warnings, []);
      assert.ok(Math.abs((animationOf(root)?.duration ?? 0) - 15) < 1e-9);
      assert.equal(info.formation?.dancers.length, 3);
      assert.ok(info.formation?.dancers.every(({ loops }) => loops));
      for (const index of [0, 1, 2]) {
        const { slip } = planted(root, index);
        assert.ok(slip < 1e-3, `dancer ${index}'s foot slips ${slip}`);
      }
      assert.ok((info.formation?.closest?.distance ?? 0) > 0.6);
      assert.ok((particlesOf(root)?.info.length ?? 0) === 2);
      const camera = info.camera;
      assert.ok(camera);
      const [start, end] = [cameraAt(camera, 0), cameraAt(camera, 15)];
      assert.ok(start.position && end.position);
      for (const axis of ["x", "y", "z"] as const)
        assert.ok(
          Math.abs(start.position[axis] - end.position[axis]) < 1e-9,
          `the camera comes back: ${axis}`,
        );
      assert.deepEqual(matrices(root, 15), matrices(root, 0));
      assert.match(describeStage(info), /Formation: 3 dancers/);
    } finally {
      disposeObject3D(root);
    }
  });

  it("README's and the language description's examples are read as said", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "..", "README.md"),
      "utf8",
    );
    const section = readme.slice(readme.indexOf("### Formations"));
    const example = /```\n([\s\S]*?)```/.exec(section)?.[1] ?? "";
    assert.ok(example.includes("formation"), "README has the example");
    const info = sceneInfoOf(model(example));
    assert.deepEqual(info.warnings, []);
    assert.ok(info.formation && particlesOf(model(example)));
    const said = JSON.stringify(TOOL_DEFINITION);
    for (const word of [
      "formation",
      "follow",
      "particles confetti",
      "face path",
    ])
      assert.ok(said.includes(word), word);
  });
});
