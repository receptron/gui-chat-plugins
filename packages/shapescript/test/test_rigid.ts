import type { PhysicsImpact } from "../src/shapescript/physics";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
const build = (script: string) => astToThreeJS(parseShapeScript(script));
const dominoes = readFileSync(new URL("../README.md", import.meta.url), "utf8")
  .split("These dominoes start upright.")[1]
  ?.split("```")[1];
it("propagates through sixteen dominoes only after a push", () => {
  assert.ok(dominoes);
  const model = build(dominoes);
  const impacts = sceneInfoOf(model).physics?.impacts;
  assert.ok(impacts);
  let time = 0;
  for (let i = 1; i < 16; i++) {
    const hit: PhysicsImpact | undefined = impacts.find(
      ({ ball, other }) =>
        ball.name === "tile" + (i - 1) && other.name === "tile" + i,
    );
    assert.ok(hit && hit.time > time);
    time = hit.time;
  }
  const last = model.getObjectByName("tile15");
  assert.ok(last);
  seekPose(model, 4);
  assert.ok(Math.abs(last.position.y - 0.02) < 0.005);
  const end = last.matrixWorld.clone();
  seekPose(model, 0);
  assert.equal(last.position.y, 0.226);
  seekPose(model, 4);
  assert.deepEqual(last.matrixWorld, end);
  const still = build(dominoes.replace(/^ *(angular)?velocity.*$/gm, ""));
  seekPose(still, 4);
  assert.ok((still.getObjectByName("tile0")?.position.y ?? 0) > 0.225);
  assert.deepEqual(sceneInfoOf(still).physics?.impacts, []);
});
it("transfers momentum from a ball to a box and sounds its note", () => {
  const model = build(`physics {
 duration 1
 gravity 0
 box {
 name "target"
 mass 1
 sound marimba "C5" 1
 }
 ball {
 position -2 0 0
 velocity 2 0 0
 }
}`);
  const info = sceneInfoOf(model).physics;
  assert.equal(info?.impacts[0]?.other.name, "target");
  assert.equal(info?.music?.notes[0]?.body.name, "target");
  seekPose(model, 1);
  assert.ok((model.getObjectByName("target")?.position.x ?? 0) > 0.1);
});
it("rejects invalid masses and initial penetration", () => {
  assert.throws(
    () => build("physics {\n duration 1\n box { mass 0 }\n}"),
    /mass/,
  );
  assert.throws(
    () =>
      build(
        "physics {\n duration 1\n box { mass 1 }\n box { orientation 0.1 }\n}",
      ),
    /starts inside/,
  );
});

it("delays rigid bodies and their sound together", () => {
  const model = build(`physics {
start 25
duration 2
gravity 0
box {
name "bell"
mass 1
sound glockenspiel "C6" 1
}
ball {
position -2 0 0
velocity 2 0 0
}
}`);
  const info = sceneInfoOf(model).physics;
  const hit = info?.impacts[0]?.time;
  assert.ok(hit && Math.abs(hit - 25.5) < 0.01);
  assert.equal(info?.music?.notes[0]?.time, hit);
  seekPose(model, 26);
  assert.ok((model.getObjectByName("bell")?.position.x ?? 0) > 0);
  seekPose(model, 24);
  assert.equal(model.getObjectByName("bell")?.position.x, 0);
});
