import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";

const model = (text: string) => astToThreeJS(parseShapeScript(text));
const point = (root: ReturnType<typeof model>, name: string, time: number) => {
  poseModel(root, time);
  const bone = root.getObjectByName(name);
  assert.ok(bone);
  return bone.getWorldPosition(new Vector3());
};
it("a planted shoe accounts for ankle height as the right hand eases into a hold", (t) => {
  const root = model(
    readFileSync(
      new URL("../demos/acting/Rail.shape", import.meta.url),
      "utf8",
    ),
  );
  t.after(() => disposeObject3D(root));
  assert.deepEqual(sceneInfoOf(root).warnings, []);
  const wrist = (time: number) => point(root, "hand right", time);
  const hold = wrist(1.37);
  assert.ok(hold.distanceTo(new Vector3(0.31, 1.1, 0.19)) < 1e-6);
  assert.ok(wrist(0.5).x > 0 && wrist(0.5).x < 0.31);
  assert.ok(wrist(0).distanceTo(wrist(3)) < 1e-6);
  assert.deepEqual(wrist(1.37), hold);
  for (const time of [0, 2.62, 1.37, 3]) {
    const left = point(root, "foot left", time);
    const right = point(root, "foot right", time);
    assert.ok(Math.abs(left.y - right.y - 0.05) < 1e-6);
  }
});
it("replaces the chosen gait foot lock and preserves the other leg", (t) => {
  const base = "rig humanoid {\nclip walk\n";
  const a = model(base + "plant left { lock 0 .2 position 0 .05 -.1 }\n}");
  const b = model(base + "}");
  t.after(() => {
    disposeObject3D(a);
    disposeObject3D(b);
  });
  assert.ok(
    point(a, "foot left", 0).distanceTo(point(a, "foot left", 0.15)) < 0.001,
  );
  assert.ok(
    point(a, "foot right", 0.15).distanceTo(point(b, "foot right", 0.15)) <
      1e-6,
  );
});
it("rejects unsupported rigs, ambiguous sides and partial ground coordinates", () => {
  assert.throws(
    () => model("rig bird { plant left { lock 0 1 position 0 0 0 } }"),
    /requires a biped/,
  );
  assert.throws(
    () => model("rig robot { reach front { lock 0 1 } }"),
    /left or right/,
  );
  assert.throws(
    () => model("rig chibi { plant right { lock 0 1 position 0 0 } }"),
    /separate ground/,
  );
});
it("the wrist stays at the rail while the torso breathes", (t) => {
  const root = model(`rig anime {
 height 1.6
 life {
 seed 42
 breathing 1
 weightShift 1
 }
 face {
 key 0 hands relaxed
 key 3 hands relaxed
 }
 reach right {
 lock 0 3 position .31 1.1 .19
 }
}`);
  t.after(() => disposeObject3D(root));
  assert.ok(
    point(root, "upper arm right", 0.18).distanceTo(
      point(root, "upper arm right", 1.77),
    ) > 0.0001,
  );
  for (const time of [1.91, 0.5, 2.777, 0, 1.91]) {
    assert.ok(
      point(root, "hand right", time).distanceTo(new Vector3(0.31, 1.1, 0.19)) <
        0.0001,
    );
  }
});
