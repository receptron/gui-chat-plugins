import { it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Mesh, type Object3D } from "three";
import { attachVertexCache, replayReach } from "../src/cli/vertexReplay";
import { createModelDisplay } from "../src/display/instancing";
import { createModelPlayback } from "../src/display/playback";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  appendPoseEffect,
  animationOf,
  setAnimation,
} from "../src/shapescript/pose";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

const build = (script = "cube") => astToThreeJS(parseShapeScript(script));
const cache = (end: number) =>
  JSON.stringify({
    version: 1,
    name: "cloth",
    color: [0.5, 0.4, 0.1],
    indices: [0, 1, 2],
    frames: [0, end].map((time) => ({
      time,
      positions: [0, 0, 0, 1, 0, 0, 0, 1, time * 2],
    })),
  });

function replay(t: TestContext, model: Object3D, end: number) {
  const bounds = attachVertexCache(model, cache(end));
  assert.ok(bounds);
  const cloth = model.getObjectByName("cloth");
  assert.ok(cloth instanceof Mesh);
  const display = createModelDisplay(model);
  const playback = createModelPlayback(display, { time: 0, playing: false });
  assert.ok(playback);
  t.after(() => {
    playback.dispose();
    display.dispose();
    cloth.geometry.dispose();
    cloth.material.dispose();
  });
  return {
    playback,
    bounds,
    z: () => cloth.geometry.getAttribute("position").getZ(2),
  };
}

it("adds a clock and a full motion framing box to a static scene only when a cache is attached", (t) => {
  const model = build();
  assert.equal(attachVertexCache(model), undefined);
  assert.equal(animationOf(model), undefined);
  const { playback, bounds, z } = replay(t, model, 3);
  assert.equal(playback.duration, 3);
  assert.equal(z(), 0);
  const reach = replayReach(model, undefined, bounds);
  assert.ok(reach);
  assert.equal(reach.max.z, 6);
  assert.ok(reach.min.x < 0);
  playback.seek(1);
  assert.equal(z(), 2);
  playback.seek(5);
  assert.equal(z(), 6);
  playback.seek(-1);
  assert.equal(z(), 0);
});

it("preserves a longer scene duration and the converter's other pose effects", (t) => {
  const model = build();
  let effect: number[] = [];
  setAnimation(
    model,
    [],
    [
      {
        end: 2,
        seek: (time, duration) => {
          effect = [time, duration];
        },
      },
    ],
    7,
  );
  const { playback, z } = replay(t, model, 1);
  assert.equal(playback.duration, 7);
  playback.seek(6);
  assert.equal(z(), 2);
  assert.deepEqual(effect, [6, 7]);
  playback.seek(0.25);
  assert.equal(z(), 0.5);
  assert.deepEqual(effect, [0.25, 7]);
});

for (const end of [1, 4])
  it(`keeps the two-second track and samples a ${end}-second cache without changing the playback clock`, (t) => {
    const model = build(
      "animate {\n key 0 position 0\n key 2 position 4 0 0\n cube\n}",
    );
    const target = model.getObjectByProperty("type", "Mesh")?.parent;
    assert.ok(target);
    let effect = 0;
    appendPoseEffect(model, {
      end: 1,
      seek: (time) => {
        effect = time;
      },
    });
    const { playback, z } = replay(t, model, end);
    assert.equal(playback.duration, Math.max(2, end));
    playback.seek(playback.duration);
    assert.equal(target.position.x, 4);
    assert.equal(z(), end * 2);
    assert.equal(effect, playback.duration);
    let notifications = 0;
    playback.listen(() => notifications++);
    playback.sample(0.5);
    assert.equal(target.position.x, 1);
    assert.equal(z(), 1);
    assert.equal(effect, 0.5);
    assert.equal(playback.time, playback.duration);
    playback.sample(playback.time);
    assert.equal(target.position.x, 4);
    assert.equal(z(), end * 2);
    assert.equal(notifications, 0);
    playback.seek(1.5);
    assert.equal(target.position.x, 3);
    assert.equal(z(), Math.min(1.5, end) * 2);
  });
