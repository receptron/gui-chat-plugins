import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
const score = {
  format: "jinglescript/1",
  tempo: 60,
  length: { seconds: 0.25 },
  master: { reverb: "none" },
  instruments: {
    tap: { kind: "sfx", blocks: [{ noise: "pink", decay: 0.1 }] },
  },
  tracks: [{ instrument: "tap", notes: [{ at: 0 }] }],
};
const def =
  "define Tap sound { score " + JSON.stringify(JSON.stringify(score)) + " }\n";
const info = (s: string) => sceneInfoOf(astToThreeJS(parseShapeScript(s)));
it("schedules independent local and exported sound parts", () => {
  for (const prefix of ["", "export ", "part "]) {
    const { sounds } = info(
      prefix +
        def +
        "cube\nsound Tap { time .25 gain .8 seed 77 pitch .5 }\nsound Tap {}",
    );
    assert.equal(sounds?.length, 2);
    assert.deepEqual(sounds[0], {
      time: 0.25,
      gain: 0.8,
      seed: 77,
      pitch: 0.5,
      score,
      seconds: 0.25,
    });
    assert.equal(sounds[1]?.pitch, 1);
  }
});
it("rejects incorrect sound commands before synthesis", () => {
  for (const line of [
    "sound Unknown {}",
    "sound Tap { gain 2 }",
    "sound Tap { seed .1 }",
    "sound Tap { time 300 }",
    "sound Tap { pitch 0 }",
    "sound Tap { gain 1 gain 1 }",
    "sound Tap { url 0 }",
    "sound Tap {}\n".repeat(257),
  ])
    assert.throws(() => info(def + "cube\n" + line), /sound|budget/i);
});
it("uses impact times for custom sound and keeps jingle events separate", () => {
  const { sounds, physics, jingle } = info(
    def +
      `physics {
 duration 3
 gravity 9.8
 restitution 0
 box {
  name "bar"
  position 0 -.1 0
  size 2 .2 2
  sound Tap .65
 }
 ball {
  radius .25
  position 0 2.25 0
  sound marimba "C5"
 }
}`,
  );
  assert.equal(sounds?.length, 1);
  assert.equal(sounds[0]?.time, physics?.impacts[0]?.time);
  assert.equal(sounds[0]?.gain, 0.65);
  assert.equal(jingle?.tracks.length, 1);
});
