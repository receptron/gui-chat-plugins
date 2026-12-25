// A recorded line heard from a part of the model (`sound at "name"`, with
// `near` and `far`) and at a level over its time (`volume`). What must hold,
// each as numbers: a distance's gain is 1 within `near`, in inverse
// proportion past it and no less past `far`; a direction is a pan across the
// way the script's camera looks, at equal power; the gains follow the part
// and the camera as either moves, the same in every mix (a page's and a
// file's are the one function); `volume` keys go evenly from one to the next;
// reading them leaves the model standing where it stood; a line with none of
// these is mixed as it always was; and what is wrong is said with its line.
// Nothing here makes a sound of its own: every line's sound is its `audio`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ScriptCamera,
} from "../src/shapescript/toThreeJS";
import { seekPose, standingTime } from "../src/shapescript/pose";
import { cameraAt } from "../src/shapescript/stage";
import { disposeObject3D } from "../src/shapescript/dispose";
import {
  LINE_AUDIO_RATE,
  MU_LAW_TABLE,
  describeDialogue,
  encodeLineAudio,
  linePlaceOf,
  muLawByte,
  type DialogueLineInfo,
  type ScriptDialogue,
} from "../src/shapescript/dialogue";
import {
  LINE_PLACE_RATE,
  MAX_VOLUME_KEYS,
  distanceGain,
  listenerOf,
  listenerRight,
  panOf,
  placeAt,
  placedGains,
  sampleLinePlace,
  stereoGains,
  volumeAt,
  volumeKeys,
  type SoundListener,
  type Triple,
} from "../src/shapescript/spatial";
import { MIX_RATE, VOICE_GAIN, mixModelAudio } from "../src/sound/mix";

const close = (actual: number, expected: number, what: string, by = 1e-5) =>
  assert.ok(
    Math.abs(actual - expected) <= by,
    `${what}: ${actual}, expected ${expected}`,
  );

const build = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));

/** Two seconds of one steady value: a recording whose every sample is the
 *  same, so a sample of the mix is that value times its gains. */
const STEADY = encodeLineAudio(new Float32Array(2 * LINE_AUDIO_RATE).fill(0.5));
/** What that value is laid in at, by a line with no gain of its own. */
const LEVEL = (MU_LAW_TABLE[muLawByte(0.5)] as number) * VOICE_GAIN;

/** A box named "bird" that crosses from x -4 to x 4 in 2 seconds. */
const MOVER = `animate {
    name "bird"
    key 0 position -4 0 0
    key 2 position 4 0 0
    cube { size 0.5 }
}`;
/** A camera 4 in front of the middle of its path, looking down -Z. */
const CAMERA = "camera {\n    position 0 0 4\n    orientation 0 0 0\n}";

/** A script of one recorded line from 0 s with `options`, the box and a
 *  camera. */
const scene = (options: string, camera = CAMERA, mover = MOVER): string =>
  `dialogue {\n    line "bird" at 0 "chirp" audio "${STEADY}" ${options}\n}\n${mover}\n${camera}`;

const dialogueOf = (group: THREE.Group): ScriptDialogue =>
  sceneInfoOf(group).dialogue as ScriptDialogue;
const lineOf = (group: THREE.Group): DialogueLineInfo =>
  dialogueOf(group).lines[0] as DialogueLineInfo;

/** The left and right of the mix of `group`'s dialogue at `time`. */
const mixed = (group: THREE.Group): ((time: number) => [number, number]) => {
  const { audio } = mixModelAudio({ duration: 2, dialogue: dialogueOf(group) });
  return (time) => {
    const index = Math.round(time * MIX_RATE);
    return [audio[0][index] as number, audio[1][index] as number];
  };
};

/** Where the part named `name` is at `time`. */
const partAt = (group: THREE.Group, name: string, time: number): Triple => {
  seekPose(group, time);
  const part = group.getObjectByName(name) as THREE.Object3D;
  part.updateWorldMatrix(true, false);
  const at = new THREE.Vector3().setFromMatrixPosition(part.matrixWorld);
  return [at.x, at.y, at.z];
};

const AHEAD: SoundListener = { position: [0, 0, 0], forward: [0, 0, -1] };

describe("spatial sound: the numbers", () => {
  it("a distance: its own level within `near`, half at twice it, no less past `far`", () => {
    close(distanceGain(0, 1), 1, "at the listener");
    close(distanceGain(0.2, 1), 1, "within near");
    close(distanceGain(1, 1), 1, "at near");
    close(distanceGain(2, 1), 0.5, "twice near");
    close(distanceGain(4, 1), 0.25, "four times near");
    close(distanceGain(6, 3), 0.5, "twice a near of 3");
    close(distanceGain(10, 1, 4), 0.25, "past far");
    close(distanceGain(3, 1, 4), 1 / 3, "before far");
    close(distanceGain(Infinity, 1), 0, "nowhere");
    close(distanceGain(NaN, 1), 0, "not a distance");
    // Never louder than its own level, and never louder further away.
    let before = 1;
    for (let d = 0; d <= 20; d += 0.25) {
      const gain = distanceGain(d, 1.5, 12);
      assert.ok(gain <= before + 1e-12 && gain <= 1, `at ${d}`);
      before = gain;
    }
  });

  it("a direction: a pan across the way the listener looks", () => {
    close(panOf(AHEAD, [0, 0, -3]), 0, "ahead");
    close(panOf(AHEAD, [0, 0, 3]), 0, "behind");
    close(panOf(AHEAD, [0, 5, 0]), 0, "above");
    close(panOf(AHEAD, [5, 0, 0]), 1, "right");
    close(panOf(AHEAD, [-5, 0, 0]), -1, "left");
    close(panOf(AHEAD, [3, 0, -4]), 0.6, "3 right, 4 ahead");
    close(panOf(AHEAD, [0, 0, 0]), 0, "where the listener is");
    // Turned to look down +X, what was ahead (-Z) is on the left.
    const turned: SoundListener = { position: [0, 0, 0], forward: [1, 0, 0] };
    close(panOf(turned, [0, 0, -3]), -1, "turned right: -Z is left");
    close(panOf(turned, [0, 0, 3]), 1, "turned right: +Z is right");
    const right = listenerRight([0, 0, -1]);
    close(right[0], 1, "right x");
    close(right[2], 0, "right z");
    // Looking straight down: +X.
    close(listenerRight([0, -1, 0])[0], 1, "looking down");
  });

  it("a pan: equal power, √½ a side in the middle, one side alone at the end", () => {
    const [ml, mr] = stereoGains(0);
    close(ml, Math.SQRT1_2, "middle left");
    close(mr, Math.SQRT1_2, "middle right");
    const [rl, rr] = stereoGains(1);
    close(rl, 0, "hard right, left");
    close(rr, 1, "hard right, right");
    const [ll, lr] = stereoGains(-1);
    close(ll, 1, "hard left, left");
    close(lr, 0, "hard left, right");
    for (let pan = -1; pan <= 1; pan += 0.125) {
      const [l, r] = stereoGains(pan);
      close(l * l + r * r, 1, `power at ${pan}`, 1e-12);
      const [ol, or] = stereoGains(-pan);
      close(l, or, `mirrored at ${pan}`, 1e-12);
      close(r, ol, `mirrored at ${pan}`, 1e-12);
    }
    close(stereoGains(5)[1], 1, "kept within 1");
    close(stereoGains(NaN)[0], Math.SQRT1_2, "not a pan");
  });

  it("both: a source's gains for a listener", () => {
    const [al, ar] = placedGains(AHEAD, [0, 0, -2], 1);
    close(al, 0.5 * Math.SQRT1_2, "ahead, left");
    close(ar, 0.5 * Math.SQRT1_2, "ahead, right");
    // 3 right and 4 ahead: 5 away, pan 0.6.
    const [l, r] = placedGains(AHEAD, [3, 0, -4], 1);
    close(l, 0.2 * Math.cos((1.6 * Math.PI) / 4), "left");
    close(r, 0.2 * Math.sin((1.6 * Math.PI) / 4), "right");
    assert.ok(r > l, "louder on its side");
    const [fl, fr] = placedGains(AHEAD, [3, 0, -4], 1, 2);
    close(fl, 0.5 * Math.cos((1.6 * Math.PI) / 4), "left, past far");
    close(fr, 0.5 * Math.sin((1.6 * Math.PI) / 4), "right, past far");
    assert.deepEqual(placedGains(AHEAD, [NaN, 0, 0], 1), [0, 0]);
  });

  it("a camera as a listener: at its look, along its direction, or at the origin", () => {
    assert.equal(listenerOf(undefined), undefined);
    assert.equal(listenerOf({ direction: { x: 0, y: 0, z: -1 } }), undefined);
    const looking = listenerOf({
      position: { x: 0, y: 0, z: 5 },
      look: { x: 3, y: 0, z: 1 },
    }) as SoundListener;
    close(looking.forward[0], 0.6, "look x");
    close(looking.forward[2], -0.8, "look z");
    const along = listenerOf({
      position: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 0, z: -1 },
    }) as SoundListener;
    assert.deepEqual(along.position, [1, 2, 3]);
    close(along.forward[2], -1, "direction z");
    const neither = listenerOf({
      position: { x: 0, y: 3, z: 4 },
    }) as SoundListener;
    close(neither.forward[1], -0.6, "at the origin, y");
    close(neither.forward[2], -0.8, "at the origin, z");
    // A look where it stands: the next way that is one.
    const none = listenerOf({
      position: { x: 0, y: 0, z: 0 },
      look: { x: 0, y: 0, z: 0 },
    }) as SoundListener;
    close(none.forward[2], -1, "down -Z");
  });

  it("`volume` keys: held before the first and after the last, even between", () => {
    const volume = { times: [0, 1, 3], levels: [1, 0, 0.5] };
    close(volumeAt(undefined, 1), 1, "none");
    close(volumeAt(volume, -1), 1, "before");
    close(volumeAt(volume, 0.5), 0.5, "halfway down");
    close(volumeAt(volume, 1), 0, "on a key");
    close(volumeAt(volume, 2), 0.25, "halfway up");
    close(volumeAt(volume, 3), 0.5, "the last");
    close(volumeAt(volume, 9), 0.5, "after");
    close(volumeAt({ times: [0], levels: [0.3] }, 7), 0.3, "one level");
    assert.deepEqual(volumeKeys([0.5]), { times: [0], levels: [0.5] });
    assert.deepEqual(volumeKeys([0, 1, 2, 0.2]), {
      times: [0, 2],
      levels: [1, 0.2],
    });
    assert.throws(() => volumeKeys([0, 1, 2]), /pairs/);
    assert.throws(() => volumeKeys([]), /pairs/);
    assert.throws(() => volumeKeys([3]), /from 0 to 2/);
    assert.throws(() => volumeKeys([0, -0.1]), /from 0 to 2/);
    assert.throws(() => volumeKeys([1, 1, 1, 1]), /not after/);
    assert.throws(() => volumeKeys([-1, 1, 1, 1]), /0 or more/);
    const many = Array.from({ length: (MAX_VOLUME_KEYS + 1) * 2 }, (_, i) =>
      i % 2 === 0 ? i : 1,
    );
    assert.throws(() => volumeKeys(many), /past the most/);
  });

  it("a line's gains: read at even steps to its end, and even between two", () => {
    const asked: number[] = [];
    // A source that goes from 2 ahead to 4 ahead over the line.
    const place = sampleLinePlace({ start: 1, end: 2 }, { near: 1 }, (time) => {
      asked.push(time);
      return { source: [0, 0, -2 - 2 * (time - 1)], listener: AHEAD };
    });
    assert.equal(place.rate, LINE_PLACE_RATE);
    assert.equal(place.left.length, LINE_PLACE_RATE + 1);
    close(asked[0] as number, 1, "the first reading");
    close(asked[asked.length - 1] as number, 2, "the last reading");
    close(placeAt(place, 0)[0], Math.SQRT1_2 / 2, "at its start");
    close(placeAt(place, 0.5)[0], Math.SQRT1_2 / 3, "halfway");
    close(placeAt(place, 1)[1], Math.SQRT1_2 / 4, "at its end");
    close(placeAt(place, 5)[1], Math.SQRT1_2 / 4, "after it");
    close(placeAt(place, -1)[1], Math.SQRT1_2 / 2, "before it");
    // Between two readings: evenly from one to the next.
    const [a] = placeAt(place, 0.5);
    const [b] = placeAt(place, 0.52);
    close(placeAt(place, 0.51)[0], (a + b) / 2, "between two");
    // No listener at a reading: as the reading before.
    const lost = sampleLinePlace({ start: 0, end: 0.1 }, { near: 1 }, (time) =>
      time < 0.05
        ? { source: [0, 0, -2], listener: AHEAD }
        : { source: [0, 0, -8], listener: undefined },
    );
    close(lost.left[lost.left.length - 1] as number, Math.SQRT1_2 / 2, "held");
  });
});

describe("spatial sound: a line of a script", () => {
  it("is mixed as it always was with none of it: the middle, at its own level", () => {
    const group = build(scene(""));
    const line = lineOf(group);
    assert.equal(line.sound, undefined);
    assert.equal(line.volume, undefined);
    assert.equal(linePlaceOf(line), undefined);
    const at = mixed(group);
    for (const time of [0.5, 1, 1.5]) {
      const [left, right] = at(time);
      close(left, LEVEL, `left at ${time}`);
      close(right, LEVEL, `right at ${time}`);
    }
    assert.ok(!/heard from/.test(describeDialogue(dialogueOf(group))));
    disposeObject3D(group);
  });

  it("follows a source that moves: left to right across the camera, loudest as it passes", () => {
    const group = build(scene('sound at "bird" near 4'));
    const line = lineOf(group);
    assert.deepEqual(line.sound, { at: "bird", near: 4 });
    assert.equal(line.voice, "recorded");
    const at = mixed(group);
    const listener = listenerOf(sceneInfoOf(group).camera) as SoundListener;
    assert.deepEqual(listener.position, [0, 0, 4]);
    for (const time of [0, 0.5, 1, 1.5, 1.9]) {
      const [gl, gr] = placedGains(listener, partAt(group, "bird", time), 4);
      const [left, right] = at(time);
      close(left, LEVEL * gl, `left at ${time}`);
      close(right, LEVEL * gr, `right at ${time}`);
    }
    // The path is the same on both sides of the camera, whatever its pace.
    const [startLeft, startRight] = at(0);
    const [midLeft, midRight] = at(1);
    const [lateLeft, lateRight] = at(1.9);
    assert.ok(startLeft > startRight * 2, "begins on the left");
    assert.ok(lateRight > lateLeft * 2, "ends on the right");
    close(midLeft, midRight, "in the middle as it passes", 1e-4);
    close(midLeft, LEVEL * Math.SQRT1_2, "at `near` as it passes", 1e-4);
    assert.ok(
      midLeft + midRight > startLeft + startRight,
      "louder near than far",
    );
    assert.match(describeDialogue(dialogueOf(group)), /1 heard from a part/);
    disposeObject3D(group);
  });

  it("is quieter with a smaller `near`, and no quieter past `far`", () => {
    const wide = build(scene('sound at "bird" near 4'));
    const narrow = build(scene('sound at "bird" near 2'));
    const floored = build(scene('sound at "bird" near 2 far 4.5'));
    assert.deepEqual(lineOf(floored).sound, { at: "bird", near: 2, far: 4.5 });
    const [wl] = mixed(wide)(1);
    const [nl] = mixed(narrow)(1);
    close(nl, wl / 2, "half the near, half as loud 4 away");
    // At 0 s the box is √32 away, past a `far` of 4.5.
    const [fl, fr] = mixed(floored)(0);
    const [ol, or] = mixed(narrow)(0);
    const far = Math.hypot(4, 4);
    close(fl / ol, far / 4.5, "left held at far", 1e-4);
    close(fr / or, far / 4.5, "right held at far", 1e-4);
    for (const group of [wide, narrow, floored]) disposeObject3D(group);
  });

  it("is heard from the camera where it then is: a camera that moves past a source that stays", () => {
    const still = `animate {\n    name "bell"\n    key 0 position 0 0 0\n    key 2 position 0 0 0\n    cube { size 0.5 }\n}`;
    const travelling =
      "camera {\n    orientation 0 0 0\n    key 0 position -4 0 4\n    key 2 position 4 0 4\n}";
    const group = build(scene('sound at "bell" near 4', travelling, still));
    const camera = sceneInfoOf(group).camera as ScriptCamera;
    assert.ok(camera.stage, "the camera moves");
    const at = mixed(group);
    for (const time of [0, 0.5, 1, 1.5]) {
      const listener = listenerOf(cameraAt(camera, time)) as SoundListener;
      const [gl, gr] = placedGains(listener, [0, 0, 0], 4);
      const [left, right] = at(time);
      close(left, LEVEL * gl, `left at ${time}`);
      close(right, LEVEL * gr, `right at ${time}`);
    }
    // The camera begins to the left of the bell: the bell is on its right.
    const [left, right] = at(0);
    assert.ok(right > left * 2, "on the right at first");
    const [lateLeft, lateRight] = at(1.9);
    assert.ok(lateLeft > lateRight * 2, "on the left at last");
    disposeObject3D(group);
  });

  it("is the same in every mix, and leaves the model standing where it stood", () => {
    const group = build(scene('sound at "bird" near 4'));
    seekPose(group, 0.7);
    const stood = partAt(group, "bird", 0.7);
    const once = mixModelAudio({ duration: 2, dialogue: dialogueOf(group) });
    assert.equal(standingTime(group), 0.7);
    const part = group.getObjectByName("bird") as THREE.Object3D;
    close(part.position.x, stood[0], "where it stood");
    // Read once: the gains are kept, and a second mix is the first.
    const place = linePlaceOf(lineOf(group));
    assert.ok(place);
    assert.equal(linePlaceOf(lineOf(group)), place);
    assert.equal(place.left.length, 2 * LINE_PLACE_RATE + 1);
    seekPose(group, 1.3);
    const again = mixModelAudio({ duration: 2, dialogue: dialogueOf(group) });
    assert.equal(standingTime(group), 1.3);
    assert.deepEqual(again.audio[0], once.audio[0]);
    assert.deepEqual(again.audio[1], once.audio[1]);
    // The same script built again: the same sound.
    const other = build(scene('sound at "bird" near 4'));
    const third = mixModelAudio({ duration: 2, dialogue: dialogueOf(other) });
    assert.deepEqual(third.audio[0], once.audio[0]);
    assert.deepEqual(third.audio[1], once.audio[1]);
    disposeObject3D(group);
    disposeObject3D(other);
  });

  it("`volume`: one level, or keys from the line's start, with or without a place", () => {
    const half = build(scene("volume 0.5"));
    assert.deepEqual(lineOf(half).volume, { times: [0], levels: [0.5] });
    const [hl, hr] = mixed(half)(1);
    close(hl, LEVEL * 0.5, "half, left");
    close(hr, LEVEL * 0.5, "half, right");

    const fading = build(scene("volume 0 1 1 0 1.5 0.5"));
    assert.deepEqual(lineOf(fading).volume, {
      times: [0, 1, 1.5],
      levels: [1, 0, 0.5],
    });
    const at = mixed(fading);
    close(at(0.25)[0], LEVEL * 0.75, "a quarter down");
    close(at(0.5)[1], LEVEL * 0.5, "halfway down");
    close(at(1)[0], 0, "silent at its key");
    close(at(1.25)[0], LEVEL * 0.25, "halfway up");
    close(at(1.75)[0], LEVEL * 0.5, "held after the last");

    // With a place: the two multiply.
    const both = build(scene('sound at "bird" near 4 volume 0 1 2 0'));
    const plain = build(scene('sound at "bird" near 4'));
    const [bl, br] = mixed(both)(0.5);
    const [pl, pr] = mixed(plain)(0.5);
    close(bl, pl * 0.75, "placed and levelled, left");
    close(br, pr * 0.75, "placed and levelled, right");
    assert.match(describeDialogue(dialogueOf(both)), /1 with `volume` keys/);
    for (const group of [half, fading, both, plain]) disposeObject3D(group);
  });

  it("with no camera to hear it from, or no such part: the middle, and a warning", () => {
    const unheard = build(scene('sound at "bird" near 4', ""));
    assert.ok(
      sceneInfoOf(unheard).warnings.some((warning) =>
        /no `camera` with a `position`/.test(warning),
      ),
      sceneInfoOf(unheard).warnings.join("\n"),
    );
    assert.equal(linePlaceOf(lineOf(unheard)), undefined);
    const [left, right] = mixed(unheard)(0.5);
    close(left, LEVEL, "left");
    close(right, LEVEL, "right");

    const nameless = build(scene('sound at "owl"'));
    assert.ok(
      sceneInfoOf(nameless).warnings.some((warning) =>
        /`sound at "owl"`, which is not in the model/.test(warning),
      ),
      sceneInfoOf(nameless).warnings.join("\n"),
    );
    assert.equal(lineOf(nameless).sound, undefined);
    const [nl, nr] = mixed(nameless)(0.5);
    close(nl, LEVEL, "left");
    close(nr, LEVEL, "right");
    // A script that hears its lines says nothing of it.
    const heard = build(scene('sound at "bird"'));
    assert.ok(
      !sceneInfoOf(heard).warnings.some((warning) => /sound at/.test(warning)),
    );
    for (const group of [unheard, nameless, heard]) disposeObject3D(group);
  });

  it("says what is wrong, with its line", () => {
    const line = (rest: string): string =>
      `dialogue {\n    line "bird" at 0 ${rest}\n}\n${MOVER}\n${CAMERA}`;
    const recorded = `"chirp" audio "${STEADY}"`;
    assert.throws(() => build(line(`${recorded} sound "bird"`)), /sound at/);
    assert.throws(() => build(line(`${recorded} sound at`)), /name of a part/);
    assert.throws(() => build(line(`${recorded} volume`)), /needs a level/);
    assert.throws(
      () => build(line(`${recorded} sound at "bird" sound at "bird"`)),
      /one `sound`/,
    );
    assert.throws(
      () => build(line('for 1 "chirp" sound at "bird"')),
      /line 2 has `sound at`, `near`, `far` or `volume` and no `audio`/,
    );
    assert.throws(() => build(line('for 1 "chirp" volume 0.5')), /no `audio`/);
    assert.throws(
      () => build(line(`${recorded} near 2`)),
      /`near` or `far` and no `sound at "name"`/,
    );
    assert.throws(
      () => build(line(`${recorded} sound at 3`)),
      /name of a part of the model/,
    );
    assert.throws(
      () => build(line(`${recorded} sound at "bird" near 0`)),
      /`near 0`/,
    );
    assert.throws(
      () => build(line(`${recorded} sound at "bird" near 4 far 2`)),
      /`far 2`/,
    );
    assert.throws(
      () => build(line(`${recorded} volume 0 1 2`)),
      /line 2 needs its `volume`/,
    );
    assert.throws(() => build(line(`${recorded} volume 3`)), /from 0 to 2/);
    assert.throws(
      () => build(line(`${recorded} volume 1 1 0.5 1`)),
      /not after the key before it/,
    );
  });
});
