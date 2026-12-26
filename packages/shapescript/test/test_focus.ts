// Camera focus that names its subject (`focus "hero"`, `rackFocus 1 3
// "rival"`): the distance the lens is set to at a time, as the subject or the
// camera moves, against the distance measured from the camera to the object;
// that a name nothing has is refused, that a typed distance is what it was,
// and what `analyze-motion` says of it.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
import { createViewerCamera } from "../src/display/camera";
import { createModelDisplay } from "../src/display/instancing";
import {
  focusAt,
  focusSubjectAt,
  focusSubjects,
  type Postprocess,
} from "../src/display/postprocess";
import { reviewMotion } from "../src/cli/motionReview";
import {
  inspectionOf,
  type Inspection,
  type ObjectEntry,
} from "../src/cli/passData";

const TIMES = [0, 0.5, 1, 1.7, 2, 2.5, 3.3, 4];

/** A script played as the viewers play it: the model posed and the camera
 *  put where its script has it, at a time. */
function play(script: string) {
  const model = astToThreeJS(parseShapeScript(script));
  const info = sceneInfoOf(model);
  const lens = info.postprocess;
  assert.ok(lens, "the script has a postprocess block");
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  const controls = new OrbitControls(camera);
  const view = createViewerCamera(camera, controls);
  view.resize(1600, 900);
  view.setScript(info.camera ?? null);
  view.setSubject(model);
  const point = new THREE.Vector3();
  return {
    model,
    lens,
    camera,
    at(time: number) {
      seekPose(model, time);
      view.setTime(time);
      camera.lookAt(controls.target);
      return {
        focus: focusAt(lens, camera, time),
        subject: focusSubjectAt(lens, time),
        /** From the camera to the object's own place, as the crow flies. */
        measured: (name: string): number => {
          const object = model.getObjectByName(name);
          assert.ok(object, `${name} is in the model`);
          return camera
            .getWorldPosition(new THREE.Vector3())
            .distanceTo(object.getWorldPosition(point));
        },
      };
    },
  };
}

const within = (actual: number, expected: number, what: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= expected * 0.02,
    `${what}: ${actual}, not within 2% of ${expected}`,
  );

const HERO = `animate {
 name "hero"
 key 0 position 0 0 0
 key 4 position 0 0 -8
 sphere { size 0.5 }
}
cube {
 name "rival"
 position 0 0 -20
}
`;

describe("focus by name", () => {
  it("follows a subject that moves away from a camera that stands", () => {
    const scene = play(
      `${HERO}camera {
 position 0 0 6
 target 0 0 -100
}
postprocess {
 focus "hero"
 aperture 4
}`,
    );
    assert.equal(scene.lens.focusOn, "hero");
    assert.equal(scene.lens.focus, undefined);
    const seen = TIMES.map((time) => {
      const now = scene.at(time);
      within(now.focus, now.measured("hero"), `at ${time} s`);
      assert.equal(now.subject, "hero");
      return now.focus;
    });
    // The distances the script itself says: 6 in front, then 14.
    within(seen[0] as number, 6, "at the start");
    within(seen.at(-1) as number, 14, "at the end");
    assert.ok(
      seen.every((one, index) => index === 0 || one > (seen[index - 1] ?? 0)),
      `it goes on away: ${seen.join(", ")}`,
    );
  });

  it("follows a subject from a camera that moves, aimed at it", () => {
    const scene = play(
      `${HERO}camera {
 target "hero"
 key 0 position 0 1 6
 key 4 position 9 4 -2
}
postprocess {
 focus "hero"
 aperture 4
}`,
    );
    const seen = TIMES.map((time) => {
      const now = scene.at(time);
      within(now.focus, now.measured("hero"), `at ${time} s`);
      return now.focus;
    });
    assert.ok(new Set(seen.map((one) => one.toFixed(3))).size > 4, `${seen}`);
  });

  it("is the distance in front of the camera, where the lens's plane is", () => {
    // Off to the side of where the camera looks, the plane that is sharp is
    // nearer than the object is far: 10 in front, 10 across.
    const scene = play(
      `cube {
 name "hero"
 position 10 0 -10
}
camera {
 position 0 0 0
 target 0 0 -1
}
postprocess {
 focus "hero"
 aperture 4
}`,
    );
    const now = scene.at(0);
    within(now.focus, 10, "in front");
    within(now.measured("hero"), Math.hypot(10, 10), "as the crow flies");
    // The camera is read where it now stands, not where it was last drawn.
    scene.camera.position.set(0, 0, 5);
    within(focusAt(scene.lens, scene.camera, 0), 15, "from further back");
  });

  it("racks from one name to another, each where it now is", () => {
    const scene = play(
      `${HERO}camera {
 position 0 0 6
 target 0 0 -100
}
postprocess {
 focus "hero"
 rackFocus 1 3 "rival"
 aperture 4
}`,
    );
    assert.equal(scene.lens.rackOn, "rival");
    for (const time of [0, 0.5, 1]) {
      const now = scene.at(time);
      within(now.focus, now.measured("hero"), `before the rack, ${time} s`);
      assert.equal(now.subject, "hero");
    }
    for (const time of [3, 3.5, 4]) {
      const now = scene.at(time);
      within(now.focus, now.measured("rival"), `after the rack, ${time} s`);
      within(now.focus, 26, `after the rack, ${time} s, as written`);
      assert.equal(now.subject, "rival");
    }
    const middle = scene.at(2);
    within(
      middle.focus,
      (middle.measured("hero") + middle.measured("rival")) / 2,
      "half way",
    );
    // While the lens is on its way it is set by neither: the name changes at
    // the rack's two ends, and not half way.
    for (const time of [1.001, 1.9, 2, 2.1, 2.999])
      assert.equal(scene.at(time).subject, null, `during the rack, ${time} s`);
    assert.equal(scene.at(1).subject, "hero");
    assert.equal(scene.at(3).subject, "rival");
  });

  it("stays on a name it racks back to", () => {
    // Both ends are the one object: the lens is set by it all the way.
    const scene = play(
      `${HERO}camera {
 position 0 0 6
 target 0 0 -100
}
postprocess {
 focus "hero"
 rackFocus 1 3 "hero"
 aperture 4
}`,
    );
    for (const time of [0, 1, 1.5, 2, 2.5, 3, 4]) {
      const now = scene.at(time);
      assert.equal(now.subject, "hero", `at ${time} s`);
      within(now.focus, now.measured("hero"), `at ${time} s`);
    }
  });

  it("racks between a name and a typed distance, either way round", () => {
    const camera = `camera {
 position 0 0 6
 target 0 0 -100
}
`;
    const toName = play(
      `${HERO}${camera}postprocess {
 focus 3
 rackFocus 1 3 "rival"
 aperture 4
}`,
    );
    assert.equal(toName.at(0).focus, 3);
    assert.equal(toName.at(0).subject, null);
    within(toName.at(4).focus, 26, "on the rival");
    assert.equal(toName.at(4).subject, "rival");
    const toNumber = play(
      `${HERO}${camera}postprocess {
 focus "hero"
 rackFocus 1 3 9
 aperture 4
}`,
    );
    within(toNumber.at(0.5).focus, 7, "on the hero");
    assert.equal(toNumber.at(4).focus, 9);
    assert.equal(toNumber.at(4).subject, null);
    // Under way, neither end has it; at each end, what that end is.
    for (const scene of [toName, toNumber])
      for (const time of [1.5, 2, 2.5])
        assert.equal(scene.at(time).subject, null, `at ${time} s`);
    assert.equal(toName.at(1).subject, null);
    assert.equal(toName.at(3).subject, "rival");
    assert.equal(toNumber.at(1).subject, "hero");
    assert.equal(toNumber.at(3).subject, null);
    // Two typed ends name nothing, though they are both "the same".
    const typed: Postprocess = {
      tone: "aces",
      exposure: 1,
      bloom: 0,
      threshold: 0.8,
      radius: 0.5,
      focus: 3,
      rackFocus: [1, 3, 9],
    };
    for (const time of [0, 1, 2, 3, 4])
      assert.equal(focusSubjectAt(typed, time), null);
  });

  it("has one focus and one rack: a second is refused, name or number", () => {
    // Were a second taken, a name could outlast the number written after it.
    const build = (lens: string): unknown =>
      astToThreeJS(
        parseShapeScript(
          `sphere { name "hero" }\ncube { name "rival" }\npostprocess {\n${lens}\n aperture 4\n}`,
        ),
      );
    for (const twice of [
      ' focus "hero"\n focus 4',
      ' focus 4\n focus "hero"',
      ' focus "hero"\n rackFocus 1 3 "rival"\n rackFocus 1 3 9',
      ' focus "hero"\n rackFocus 1 3 9\n rackFocus 1 3 "rival"',
      ' focus "hero"\n rackFocus 1 3 "rival"\n rackfocus 1 3 9',
    ])
      assert.throws(
        () => build(twice),
        /postprocess \(line 3\): duplicate/,
        twice,
      );
    // What is written once is all the lens has: a name, or a number.
    const lensOf = (lens: string): Postprocess =>
      sceneInfoOf(build(lens) as THREE.Group).postprocess as Postprocess;
    const named = lensOf(' focus "hero"\n rackFocus 1 3 9');
    assert.equal(named.focus, undefined);
    assert.equal("rackOn" in named, false);
    assert.equal(focusSubjectAt(named, 4), null);
    const numbered = lensOf(' focus 4\n rackFocus 1 3 "rival"');
    assert.equal("focusOn" in numbered, false);
    assert.equal(focusSubjectAt(numbered, 0), null);
    assert.equal(focusSubjectAt(numbered, 3), "rival");
  });

  it("follows the model, whatever is drawn in its place", () => {
    // Repeats are drawn as instances in a tree beside the model: the focus
    // reads the model, which is what is posed.
    const scene = play(
      `for i in 1 to 6 {
 cube {
  size 0.2
  position i 0 -3
 }
}
${HERO}camera {
 position 0 0 6
 target 0 0 -100
}
postprocess {
 focus "hero"
 aperture 4
}`,
    );
    const display = createModelDisplay(scene.model);
    assert.notEqual(display.object, scene.model, "it is drawn as instances");
    within(scene.at(4).focus, 14, "at the end");
    display.dispose();
  });

  it("refuses a name nothing has, with the block's line", () => {
    const build = (lens: string): unknown =>
      astToThreeJS(
        parseShapeScript(`sphere { name "hero" }\n\npostprocess {\n${lens}\n}`),
      );
    assert.throws(
      () => build(' focus "nobody"\n aperture 4'),
      /postprocess \(line 3\): focus "nobody" is not in the model/,
    );
    assert.throws(
      () => build(' focus "hero"\n rackFocus 1 3 "nobody"\n aperture 4'),
      /postprocess \(line 3\): rackFocus "nobody" is not in the model/,
    );
    // (A name is in the model or it is not: its case is part of it.)
    assert.throws(() => build(' focus "Hero"\n aperture 4'), /line 3/);
    assert.doesNotThrow(() => build(' focus "hero"\n aperture 4'));
    for (const bad of [
      ' focus "hero"\n rackFocus 3 1 "hero"\n aperture 4',
      ' focus "hero"\n rackFocus 1 3 "hero"',
      ' focus "hero"\n focus 4\n aperture 4',
    ])
      assert.throws(() => build(bad), /postprocess \(line 3\)/, bad);
    assert.throws(
      () => build(' focus "hero"\n rackFocus 1 "hero"\n aperture 4'),
      /takes up to 3 numbers/,
    );
  });

  it("leaves a typed distance as it was", () => {
    const typed = `postprocess {
 focus 4
 rackFocus 1 2 8
 aperture 8
}
animate {
 name "hero"
 key 0 position 0 0 0
 key 4 position 0 0 -8
 sphere
}`;
    const lens = sceneInfoOf(astToThreeJS(parseShapeScript(typed)))
      .postprocess as Postprocess;
    // Nothing more is said of it than was: no name, and nothing to follow.
    assert.deepEqual(lens, {
      tone: "aces",
      exposure: 1,
      bloom: 0,
      threshold: 0.8,
      radius: 0.5,
      focus: 4,
      rackFocus: [1, 2, 8],
      aperture: 8,
    });
    assert.equal(focusSubjects.has(lens), false);
    // The camera is not read, and the number is the one it always was.
    const camera = new THREE.PerspectiveCamera();
    camera.updateMatrixWorld = () => assert.fail("the camera was read");
    for (const time of [0, 1, 1.25, 1.5, 1.9, 2, 5])
      assert.equal(
        focusAt(lens, camera, time),
        THREE.MathUtils.lerp(4, 8, THREE.MathUtils.smoothstep(time, 1, 2)),
        `at ${time} s`,
      );
    const { rackFocus: _rack, ...still } = lens;
    assert.equal(focusAt(still, camera, 3), 4);
    assert.equal(focusSubjectAt(lens, 0), null);
    assert.equal(focusSubjectAt(lens, 5), null);
    // A random number in a typed rack is drawn once, as before: what is
    // made after it is what one draw leaves it.
    const cubeAfter = (first: string, rack: string): number | undefined =>
      astToThreeJS(
        parseShapeScript(
          `seed 7\n${first}\npostprocess {\n focus 4\n ${rack}\n aperture 8\n}\ncube {\n name "c"\n position rnd 0 0\n}`,
        ),
      ).getObjectByName("c")?.position.x;
    const once = cubeAfter("define skip rnd", "rackFocus 1 2 8");
    assert.equal(cubeAfter("", "rackFocus 1 2 (1 + rnd)"), once);
    assert.notEqual(cubeAfter("", "rackFocus 1 2 8"), once);
  });
});

describe("analyze-motion: whether the subject is the focused object", () => {
  const entries: ObjectEntry[] = [
    { id: 1, name: "hero", parent: null, drawables: 1 },
    { id: 2, name: "rival", parent: null, drawables: 1 },
    { id: 3, name: "head", parent: 2, drawables: 1 },
  ];
  const frame = (
    time: number,
    focus?: Inspection["focus"],
  ): { time: number; inspection: Inspection } => ({
    time,
    inspection: {
      ...inspectionOf(entries, [1, 1, 2, 3, 0, 0, 0, 0], 4, 2, time),
      ...(focus ? { focus } : {}),
    },
  });
  const frames = [
    frame(0, { distance: 6, subject: "hero" }),
    frame(1, { distance: 7.5, subject: "hero" }),
    frame(2, { distance: 12.123456, subject: "rival/head" }),
    frame(3, { distance: 9, subject: null }),
  ];

  it("says at each time whether the subject is in focus", () => {
    const report = reviewMotion(frames, [], "hero");
    const [hero] = report.subjects;
    assert.deepEqual(
      hero?.samples.map((sample) => sample.focused),
      [true, true, false, false],
    );
    assert.equal(hero?.stats.focused, 2);
    assert.deepEqual(report.focus, [
      { time: 0, subject: "hero", distance: 6 },
      { time: 1, subject: "hero", distance: 7.5 },
      { time: 2, subject: "rival/head", distance: 12.1235 },
      { time: 3, subject: null, distance: 9 },
    ]);
    // A part of the subject in focus is the subject in focus.
    const rival = reviewMotion(frames, [], "rival").subjects[0];
    assert.deepEqual(
      rival?.samples.map((sample) => sample.focused),
      [false, false, true, false],
    );
  });

  it("says nothing of focus for a script that names none", () => {
    const plain = reviewMotion([frame(0), frame(1)], [], "hero");
    assert.equal("focus" in plain, false);
    assert.equal("focused" in (plain.subjects[0]?.stats ?? {}), false);
    for (const sample of plain.subjects[0]?.samples ?? [])
      assert.equal("focused" in sample, false);
  });
});
