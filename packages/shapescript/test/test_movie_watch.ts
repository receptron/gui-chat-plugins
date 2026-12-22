// examples/movie/watch: the NOVA / 01 film. Four scenes of one watch, a
// score and an edit. Each script is read by the parser and built by the
// converter with nothing reported; each is as long as the edit plays it; the
// watch is the same lines in every scene; and the edit's frames add up.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

const DIR = join(import.meta.dirname, "../examples/movie/watch");
const read = (name: string): string => readFileSync(join(DIR, name), "utf8");

/** Each scene and its length in seconds. */
const SCENES: Record<string, number> = {
  "macro.shape": 6,
  "assembly.shape": 10,
  "orbit.shape": 10,
  "hero.shape": 5.5,
};
const WATCH_BEGINS = "// ---- NOVA / 01: the watch";
const WATCH_ENDS = "// ---- end of the watch ----";

const watchOf = (script: string): string => {
  const from = script.indexOf(WATCH_BEGINS);
  const to = script.indexOf(WATCH_ENDS);
  assert.ok(from >= 0 && to > from, "the scene marks where the watch is");
  return script.slice(from, to);
};

interface Movie {
  name: string;
  fps: number;
  scenes: { name: string; source: string }[];
  shots: {
    name: string;
    scene: string;
    frames: number;
    transition?: { kind: string; frames: number };
  }[];
}
const movie = (): Movie => JSON.parse(read("watch.movie.json")) as Movie;

describe("examples/movie/watch", () => {
  for (const [name, seconds] of Object.entries(SCENES)) {
    it(`${name} parses, converts with no warning and lasts ${seconds} s`, () => {
      const model = astToThreeJS(parseShapeScript(read(name)));
      const info = sceneInfoOf(model);
      assert.deepEqual(info.warnings, []);
      assert.equal(animationOf(model)?.duration, seconds);
      // A camera that moves, lights of the script's own, and the frame's look.
      const stage = info.camera?.stage;
      assert.ok(stage && stage.keys >= 2, "the camera has keys");
      assert.ok(stage.position, "the camera's position is keyed");
      assert.ok((info.lights?.length ?? 0) >= 4, "studio lights");
      assert.ok(info.postprocess, "a postprocess block");
      assert.equal(info.jingle, undefined, "the music is music.shape's");
    });
  }

  it("has the same watch in every scene, named NOVA / 01", () => {
    const [first = "", ...others] = Object.keys(SCENES).map((name) =>
      watchOf(read(name)),
    );
    assert.ok(first.length > 5000, "the watch is written out");
    for (const other of others) assert.equal(other, first);
    assert.match(first, /text "NOVA"/);
    assert.match(first, /text "\/ 01"/);
    assert.match(
      read("hero.shape"),
      /\("N" "O" "V" "A"\) \("\/"\) \("0" "1"\)/,
    );
  });

  it("loads nothing from outside the script", () => {
    for (const name of [...Object.keys(SCENES), "music.shape"])
      assert.doesNotMatch(
        read(name),
        /^\s*(texture|import|model|font|vrm|audio|normalMap|displacementMap|roughnessMap|metalnessMap)\b/m,
        name,
      );
  });

  it("runs the train and the seconds hand, and brings the parts home", () => {
    const model = astToThreeJS(parseShapeScript(read("assembly.shape")));
    const boxAt = (time: number): THREE.Box3 => {
      seekPose(model, time);
      model.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(model);
    };
    // Exploded along the axis of the hands at the start, closed at the end.
    const open = boxAt(0);
    const closed = boxAt(10);
    assert.ok(open.max.z > 6, `the bezel hangs in front (${open.max.z})`);
    assert.ok(closed.max.z < 1, `the watch is closed (${closed.max.z})`);
    // Something still turns in the closed watch: the wheels and the hand.
    const turning = (animationOf(model)?.tracks ?? []).length;
    assert.ok(turning >= 12, `${turning} parts move`);
  });

  it("has a score of 30 s whose every note ends within it", () => {
    const model = astToThreeJS(parseShapeScript(read("music.shape")));
    const info = sceneInfoOf(model);
    assert.deepEqual(info.warnings, []);
    assert.equal(animationOf(model)?.duration, 30);
    const score = info.jingle;
    assert.ok(score, "music.shape has a jingle");
    assert.equal(score.length.seconds, 30);
    assert.equal(score.tempo, 96);
    assert.equal(score.tracks.length, 4);
    for (const track of score.tracks) {
      assert.ok(track.notes.length > 0, track.instrument);
      for (const note of track.notes)
        assert.ok(note.at.seconds + note.len.seconds <= 30 + 1e-9);
    }
    // Twelve bars of four: the last bar of each line begins at 27.5 s.
    const last = Math.max(
      ...score.tracks.flatMap((track) => track.notes.map((n) => n.at.seconds)),
    );
    assert.ok(last >= 27.5 && last < 30, `the last note begins at ${last}`);
  });

  it("is cut by watch.movie.json to 720 frames at 24 a second", () => {
    const edit = movie();
    assert.deepEqual(Object.keys(edit), ["name", "fps", "scenes", "shots"]);
    assert.equal(edit.name, "NOVA / 01");
    assert.equal(edit.fps, 24);
    assert.deepEqual(
      edit.scenes.map((scene) => scene.source),
      Object.keys(SCENES),
    );
    for (const scene of edit.scenes) {
      assert.deepEqual(Object.keys(scene), ["name", "source"]);
      assert.ok(existsSync(join(DIR, scene.source)), scene.source);
    }
    assert.equal(edit.shots.length, 4);
    let net = 0;
    edit.shots.forEach((shot, index) => {
      const scene = edit.scenes.find((one) => one.name === shot.scene);
      assert.ok(scene, `shot ${shot.name} plays a scene of the edit`);
      // A shot is its whole scene, from 0 s.
      assert.equal(shot.frames, (SCENES[scene.source] ?? 0) * edit.fps);
      if (index === 0) assert.equal(shot.transition, undefined);
      else assert.deepEqual(shot.transition, { kind: "dissolve", frames: 12 });
      net += shot.frames - (shot.transition?.frames ?? 0);
    });
    assert.deepEqual(
      edit.shots.map((shot) => shot.frames),
      [144, 240, 240, 132],
    );
    assert.equal(net, 720);
    // As long as the score.
    assert.equal(net / edit.fps, 30);
  });
});
