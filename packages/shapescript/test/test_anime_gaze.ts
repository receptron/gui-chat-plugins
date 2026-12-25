// `rig anime { gaze … }`: a `vrm`'s gaze on the rig's own bones and drawn
// irises. What must hold: a rig with no `gaze` is as it was; the head and the
// irises turn toward the script's camera, within a VRM's limits; a pose is of
// its time alone, across a camera's cut too; what is wrong is said. And the
// cap of a bob or a shoulder cut goes on down under the hair behind the ears.

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { VRM_GAZE_HEAD_LIMIT } from "../src/shapescript/vrmGaze";
import { ANIME_IRIS_REACH } from "../src/shapescript/animeGaze";
import { HANGING_CAP, capEdge } from "../src/shapescript/animeIllustrated";

const made: THREE.Object3D[] = [];
const build = (script: string): THREE.Group => {
  const model = astToThreeJS(parseShapeScript(script));
  made.push(model);
  return model;
};
/** An anime rig at the origin, facing +X, with these lines. */
const rig = (lines = "", rest = ""): string =>
  `${rest}\nrig anime {\n${lines}\n}`;
const named = (model: THREE.Object3D, name: string): THREE.Object3D => {
  const found = model.getObjectByName(name);
  assert.ok(found, `no "${name}"`);
  return found;
};
const warningsOf = (model: THREE.Group): string =>
  sceneInfoOf(model).warnings.join("\n");

const PLAIN = rig();
/** Which way the head faces at a time, in the world: +X as the rig stands. */
const facing = (
  model: THREE.Group,
  time: number,
  plain = build(PLAIN),
): THREE.Vector3 => {
  poseModel(model, time);
  poseModel(plain, 0);
  const world = (root: THREE.Object3D): THREE.Quaternion =>
    named(root, "head").getWorldQuaternion(new THREE.Quaternion());
  return new THREE.Vector3(1, 0, 0).applyQuaternion(
    world(model).multiply(world(plain).invert()),
  );
};
/** To the rig's right (+Z) is above 0. */
const yawOf = (to: THREE.Vector3): number => Math.atan2(to.z, to.x);

/** To the rig's front right, at the height of its eyes. */
const CAMERA = "camera {\n position 3 1.4 3\n}";
/** The same place for two seconds, then cut to the front left. */
const CUT = `camera {
  key 0 position 3 1.4 3 target 0 1.4 0
  key 2 position 3 1.4 3 target 0 1.4 0
  key 2 cut position 3 1.4 -3 target 0 1.4 0
  key 4 position 3 1.4 -3 target 0 1.4 0
}`;

/** Every number a gaze writes, at a time. */
const pose = (model: THREE.Group, time: number): number[] => {
  poseModel(model, time);
  return [
    ...["neck", "head"].flatMap((name) =>
      named(model, name).quaternion.toArray(),
    ),
    ...["anime iris left", "anime iris right"].flatMap((name) => [
      ...named(model, name).position.toArray(),
      ...named(model, name).quaternion.toArray(),
    ]),
  ];
};

after(() => made.forEach(disposeObject3D));

describe("rig anime gaze", () => {
  it("leaves a rig with no `gaze` as it was", () => {
    const plain = build(PLAIN);
    assert.equal(plain.getObjectByName("anime iris left"), undefined);
    const bones = sceneInfoOf(plain).skeletons?.[0]?.bones ?? [];
    for (const name of ["neck", "head", "chest"])
      assert.equal(bones.find((bone) => bone.name === name)?.moves, false);
    assert.ok(Math.abs(yawOf(facing(plain, 1))) < 1e-9);
  });

  it("turns the head and the drawn irises toward the script's camera", () => {
    const model = build(rig("gaze camera duration 2 blend 0", CAMERA));
    assert.equal(warningsOf(model), "");
    const yaw = yawOf(facing(model, 1));
    // Most of the way by the head, the rest by the eyes: 45° to its right.
    assert.ok(yaw > 0.4 && yaw < Math.PI / 4, `${yaw}`);
    for (const side of ["left", "right"]) {
      const iris = named(model, `anime iris ${side}`);
      const moved = iris.position.length();
      assert.ok(iris.position.z > 1e-5, `${side}: ${iris.position.z}`);
      // (Head units to the bone's are less than one to one for a 1.58 rig.)
      assert.ok(moved < ANIME_IRIS_REACH[0], `${side}: ${moved}`);
    }
    // Past its end the head and the irises are back where they are drawn.
    assert.ok(Math.abs(yawOf(facing(model, 4))) < 1e-9);
    assert.equal(named(model, "anime iris left").position.length(), 0);
  });

  it("looks at a point or a named part too, and keeps within reach", () => {
    const point = build(rig("gaze target 0.2 1.4 5 duration 2 blend 0"));
    const yaw = yawOf(facing(point, 1));
    assert.ok(yaw > 0.8 && yaw <= VRM_GAZE_HEAD_LIMIT[0] + 1e-6, `${yaw}`);
    const orb = build(
      rig(
        'gaze target "orb" duration 2 blend 0',
        'sphere {\n name "orb"\n position 3 1.4 -3\n size 0.1\n}',
      ),
    );
    assert.equal(warningsOf(orb), "");
    assert.ok(yawOf(facing(orb, 1)) < -0.4);
  });

  it("gives the same pose however a time is reached, across a cut", () => {
    const script = rig("gaze camera duration 4 blend 0", CUT);
    const model = build(script);
    const first = pose(model, 1.3);
    const late = pose(model, 3.1);
    for (const time of [3.7, 0, 2.2, 4, 0.4, 2, 1.999]) pose(model, time);
    assert.deepEqual(pose(model, 1.3), first);
    assert.deepEqual(pose(model, 3.1), late);
    assert.deepEqual(pose(build(script), 3.1), late);
    // Before the cut it looks to its right, and after it to its left.
    assert.ok(yawOf(facing(model, 1.3)) > 0.4);
    assert.ok(yawOf(facing(model, 3.1)) < -0.4);
  });

  it("adds to a clip, the same at every seek", () => {
    const script = rig(
      "clip walk repeat 2\ngaze target 6 1.4 4 duration 1.5 blend 0.2",
    );
    const model = build(script);
    const first = pose(model, 0.7);
    for (const time of [1.4, 0, 0.9]) pose(model, time);
    assert.deepEqual(pose(model, 0.7), first);
    const walking = build(rig("clip walk repeat 2"));
    poseModel(walking, 0.7);
    poseModel(model, 0.7);
    assert.notDeepEqual(
      named(model, "head").quaternion.toArray(),
      named(walking, "head").quaternion.toArray(),
    );
  });

  it("has a rig that stands still move for as long as it looks", () => {
    const model = build(rig("gaze camera start 1 duration 9", CAMERA));
    assert.equal(warningsOf(model), "");
    assert.equal(animationOf(model)?.duration, 10);
  });

  it("says what is wrong", () => {
    assert.throws(
      () => build("rig humanoid {\n gaze camera duration 2\n}"),
      /only a `rig anime` has/,
    );
    assert.throws(
      () => build(rig("gaze camera duration 2\ngaze camera duration 3")),
      /one `gaze`/,
    );
    assert.throws(() => build(rig("gaze camera")), /needs a `duration`/);
    assert.match(
      warningsOf(build(rig("gaze camera duration 2"))),
      /no `camera` with a `position`/,
    );
  });

  it("shows itself in the example", () => {
    const script = readFileSync(
      join(import.meta.dirname, "../examples/gaze/anime-gaze.shape"),
      "utf8",
    );
    const model = build(script);
    assert.equal(warningsOf(model), "");
    assert.ok((sceneInfoOf(model).camera?.stage?.cutCount ?? 0) > 0);
    const first = pose(model, 2.5);
    pose(model, 7);
    assert.deepEqual(pose(model, 2.5), first);
  });
});

describe("the cap under a bob or a shoulder cut", () => {
  const plan = { eyeY: 0.43, eyeSize: 1 };
  const hanging = { ...plan, hanging: true };

  it("is the same in front of the ears, and at the nape", () => {
    for (const angle of [0, 0.6, 1.15, 1.4, Math.PI])
      assert.equal(capEdge(angle, hanging), capEdge(angle, plan), `${angle}`);
  });

  it("comes down behind the ears, over an ear too, and never goes up", () => {
    for (const angle of [HANGING_CAP.to, 2.2, 2.6]) {
      assert.ok(capEdge(angle, hanging) <= HANGING_CAP.low + 1e-9, `${angle}`);
      assert.ok(capEdge(-angle, hanging) <= HANGING_CAP.low + 1e-9);
    }
    assert.ok(capEdge(1.9, hanging) < capEdge(1.9, plan) - 0.05);
    const ears = { ears: { y: 0.4, size: 1, point: 0 } };
    assert.ok(
      capEdge(1.7, { ...hanging, ...ears }) <
        capEdge(1.7, { ...plan, ...ears }) - 0.05,
    );
    for (let angle = 0; angle <= Math.PI; angle += 0.05)
      assert.ok(capEdge(angle, hanging) <= capEdge(angle, plan) + 1e-12);
  });

  it("is built for both cuts, with nothing said", () => {
    for (const style of ["bob", "shoulder"]) {
      const model = build(rig(`animeHead {\n hair ${style}\n}`));
      assert.deepEqual(sceneInfoOf(model).warnings, [], style);
    }
  });
});
