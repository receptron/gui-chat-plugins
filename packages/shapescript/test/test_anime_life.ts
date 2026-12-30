import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { poseModel, animationOf } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";

function build(script: string) {
  return astToThreeJS(parseShapeScript("rig anime {\n" + script + "\n}"));
}

function named(actor: ReturnType<typeof build>, name: string) {
  const object = actor.getObjectByName(name);
  assert.ok(object);
  return object;
}

it("life reconstructs eye and torso motion from seed and time", () => {
  const make = (seed: number) =>
    build(
      "life {\nseed " +
        seed +
        "\nbreathing .7\nblink .8\neyeMotion .6\nweightShift .4\nsecondaryMotion .8\n}\nface {key 8 hands peace right}",
    );
  const read = (actor: ReturnType<typeof make>, t: number) => {
    poseModel(actor, t);
    return [
      named(actor, "chest").quaternion.toArray(),
      named(actor, "anime iris left").position.toArray(),
    ];
  };
  const actor = make(42);
  assert.equal(animationOf(actor)?.duration, 10);
  const pose = read(actor, 1);
  const next = read(actor, 4.2);
  assert.notDeepEqual(pose[0], next[0]);
  assert.notDeepEqual(pose[1], next[1]);
  assert.deepEqual(read(actor, 1), pose);
  const same = make(42),
    other = make(43);
  assert.deepEqual(read(same, 1), pose);
  assert.notDeepEqual(read(other, 1), pose);
  for (const rig of [actor, same, other]) disposeObject3D(rig);
});

it("weights interpolate eye opening between keys and preserve manual blinks", () => {
  const actor = build(
    "life { blink 0 }\nface {\nkey 0 expression surprised weight 0\nkey 2 expression surprised weight 1\nkey 3 blink\n}",
  );
  const at = (t: number) => {
    poseModel(actor, t);
    return named(actor, "open eye left").scale.y;
  };
  assert.ok(at(2) > at(0));
  assert.ok(Math.abs(at(1) - (at(0) + at(2)) / 2) < 0.001);
  assert.ok(at(3) < 0.01);
  disposeObject3D(actor);
});

it("rejects invalid life settings and weights", () => {
  for (const line of [
    "blink 2",
    "seed -1",
    "seed 1.2",
    "blink .4\nblink .4",
    "sway 1",
  ])
    assert.throws(() => build("life {" + line + "}"), /life/);
  assert.throws(
    () => build("face { key 1 expression happy weight 1.1 }"),
    /weight/,
  );
  assert.throws(() => parseShapeScript("rig humanoid {life {}}"), /life/);
});
