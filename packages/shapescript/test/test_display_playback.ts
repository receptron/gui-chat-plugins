// Playing a model that moves, as both viewers do: only a model with keys
// after time 0 has a playback; time passes by the viewer's frames, round
// again past the end; a pause, a scrub and a held control do what they say;
// somebody who asked for less motion starts at a standstill; what is drawn
// follows the pose, with the still parts of the model still drawn as
// instances; and a model that stands still is drawn exactly as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { samples } from "../src/core/samples";
import { createViewerCamera, fitFraming } from "../src/display/camera";
import { VIEWER_FOV, createViewerLighting } from "../src/display/lighting";
import {
  DISPLAY_NAME,
  INSTANCES_NAME,
  createModelDisplay,
} from "../src/display/instancing";
import {
  MAX_REACH_KEYS,
  createModelPlayback,
  motionBounds,
  motionReach,
  playbackLabel,
  prefersReducedMotion,
  reachTimes,
} from "../src/display/playback";

const build = (script: string) => astToThreeJS(parseShapeScript(script));
const sample = (name: string): string =>
  (samples.find((one) => one.name === name)?.args as { script: string }).script;
const LAMP = sample("Keyframes");

/** A row of still boxes (a run of instances) beside an arm that swings and
 *  carries two more of the same box. */
const MIXED = `
for i in 1 to 6 {
    cube {
        position i * 2 0 0
        size 0.5
    }
}
animate {
    key 0 orientation 0
    key 2 orientation 0.5
    cube {
        position 0 3 0
        size 0.5
    }
    cube {
        position 0 5 0
        size 0.5
    }
}`;

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};

/** Where everything drawn is, to the bit: each mesh's world matrix, and each
 *  instance's. */
const drawnAt = (root: THREE.Object3D): number[] => {
  root.updateMatrixWorld(true);
  const numbers: number[] = [];
  const matrix = new THREE.Matrix4();
  for (const mesh of meshesOf(root)) {
    const run = mesh as THREE.InstancedMesh;
    if (run.isInstancedMesh)
      for (let index = 0; index < run.count; index++) {
        run.getMatrixAt(index, matrix);
        numbers.push(...matrix.premultiply(run.matrixWorld).elements);
      }
    else numbers.push(...mesh.matrixWorld.elements);
  }
  return numbers;
};

/** What a viewer would draw of `script` built anew and stood at `time`. */
const freshAt = (script: string, time: number): number[] => {
  const model = build(script);
  poseModel(model, time);
  return drawnAt(createModelDisplay(model).object);
};

describe("a model that stands still", () => {
  it("has no playback, with or without an animate block", () => {
    for (const script of [
      "cube",
      sample("Scatter"),
      // (Keys at time 0 alone: nothing to play.)
      "animate {\n    key 0 orientation 0.2\n    cube\n}",
    ]) {
      const model = build(script);
      assert.equal(createModelPlayback(createModelDisplay(model)), null);
      assert.equal(motionBounds(model), null);
    }
  });

  it("is drawn as before: the same runs, and nothing to bring up to date", () => {
    const model = build(sample("City"));
    const display = createModelDisplay(model);
    assert.ok(display.stats.batches > 0);
    const before = drawnAt(display.object);
    display.sync();
    assert.deepEqual(drawnAt(display.object), before);
    // (Its animate block's keys are all at 0: batched as any still model.)
    const still = createModelDisplay(
      build(
        "animate {\n    key 0 position 1 0 0\n    for i in 1 to 4 {\n        cube { position i * 2 0 0 }\n    }\n}",
      ),
    );
    assert.equal(still.stats.batches, 1);
    assert.equal(still.stats.instances, 4);
  });
});

describe("the playback of a model that moves", () => {
  const playbackOf = (script: string, options = {}) => {
    const model = build(script);
    const display = createModelDisplay(model);
    const playback = createModelPlayback(display, options);
    assert.ok(playback);
    return { model, display, playback };
  };

  it("is as long as the model's motion, and starts playing at 0", () => {
    const { model, playback } = playbackOf(LAMP);
    assert.equal(playback.duration, animationOf(model)?.duration);
    assert.equal(playback.duration, 4);
    assert.equal(playback.time, 0);
    assert.equal(playback.playing, true);
  });

  it("starts at a standstill for somebody who asked for less motion", () => {
    const { playback } = playbackOf(LAMP, { reducedMotion: true });
    assert.equal(playback.playing, false);
    assert.equal(playback.frame(1000), false);
    assert.equal(playback.frame(2000), false);
    assert.equal(playback.time, 0);
    // Theirs to play.
    playback.play();
    playback.frame(3000);
    playback.frame(3500);
    assert.equal(playback.time, 0.5);
  });

  it("reads the system's wish for less motion, and none where there is no page", () => {
    const asked: string[] = [];
    const page = (matches: boolean) => ({
      matchMedia: (query: string) => {
        asked.push(query);
        return { matches };
      },
    });
    assert.equal(prefersReducedMotion(page(true)), true);
    assert.equal(prefersReducedMotion(page(false)), false);
    assert.deepEqual(asked, [
      "(prefers-reduced-motion: reduce)",
      "(prefers-reduced-motion: reduce)",
    ]);
    assert.equal(prefersReducedMotion({}), false);
    assert.equal(
      prefersReducedMotion({
        matchMedia: () => {
          throw new Error("no media here");
        },
      }),
      false,
    );
    // (Node: no page.)
    assert.equal(prefersReducedMotion(), false);
  });

  it("passes the time between the viewer's frames, round again past the end", () => {
    const { playback } = playbackOf(LAMP);
    // The first frame says when the playback began: no time has passed.
    assert.equal(playback.frame(10_000), false);
    assert.equal(playback.time, 0);
    assert.equal(playback.frame(10_250), true);
    assert.equal(playback.time, 0.25);
    assert.equal(playback.frame(11_250), true);
    assert.equal(playback.time, 1.25);
    // 3 seconds more is 4.25: a quarter of a second into the next round.
    assert.equal(playback.frame(14_250), true);
    assert.equal(playback.time, 0.25);
    // A clock that stands still or goes back passes no time.
    assert.equal(playback.frame(14_250), false);
    assert.equal(playback.frame(14_000), false);
    assert.equal(playback.time, 0.25);
  });

  it("holds the final pose before drawing a late movie frame, then loops in preview", () => {
    const { playback, display } = playbackOf(LAMP, { playing: false });
    const times: number[] = [];
    playback.listen(() => times.push(playback.time));
    playback.play({ loop: false });
    playback.frame(0);
    playback.frame(3989);
    playback.frame(4080);
    playback.frame(4200);
    assert.deepEqual(times, [0, 3.989, 4]);
    assert.equal(playback.playing, false);
    assert.deepEqual(drawnAt(display.object), freshAt(LAMP, 4));
    playback.play();
    playback.frame(5000);
    playback.frame(5250);
    assert.equal(playback.time, 0.25);
  });

  it("pauses where it is, and goes on from there without the time paused", () => {
    const { playback } = playbackOf(LAMP);
    playback.frame(0);
    playback.frame(500);
    playback.pause();
    assert.equal(playback.playing, false);
    assert.equal(playback.frame(5000), false);
    assert.equal(playback.time, 0.5);
    playback.play();
    assert.equal(playback.playing, true);
    assert.equal(playback.frame(9000), false);
    assert.equal(playback.frame(9100), true);
    assert.equal(playback.time, 0.6);
  });

  it("seeks to a time in seconds, kept within the motion, playing or not", () => {
    const { playback } = playbackOf(LAMP, { playing: false });
    playback.seek(1.5);
    assert.equal(playback.time, 1.5);
    assert.equal(playback.playing, false);
    playback.seek(99);
    assert.equal(playback.time, 4);
    playback.seek(-3);
    assert.equal(playback.time, 0);
    playback.seek(Number.NaN);
    assert.equal(playback.time, 0);
    // While playing: it goes on from where it was put.
    playback.play();
    playback.frame(0);
    playback.seek(3);
    assert.equal(playback.playing, true);
    playback.frame(500);
    assert.equal(playback.time, 3.5);
  });

  it("holds the time while its control is dragged", () => {
    const { playback } = playbackOf(LAMP);
    playback.frame(0);
    playback.frame(1000);
    playback.hold(true);
    assert.equal(playback.frame(2000), false);
    playback.seek(2);
    assert.equal(playback.frame(3000), false);
    assert.equal(playback.time, 2);
    assert.equal(playback.playing, true);
    playback.hold(false);
    // (The drag's own time is not caught up on.)
    assert.equal(playback.frame(9000), false);
    assert.equal(playback.frame(9500), true);
    assert.equal(playback.time, 2.5);
  });

  it("begins where a model built again was left", () => {
    const { playback } = playbackOf(LAMP, { time: 1.25, playing: false });
    assert.equal(playback.time, 1.25);
    assert.equal(playback.playing, false);
    const { display } = playbackOf(MIXED, { time: 1, playing: false });
    assert.deepEqual(drawnAt(display.object), freshAt(MIXED, 1));
  });

  it("tells its listeners of each change, and nobody once disposed", () => {
    const { playback } = playbackOf(LAMP);
    const told: string[] = [];
    const stop = playback.listen(() =>
      told.push(`${playback.playing ? "playing" : "paused"} ${playback.time}`),
    );
    playback.frame(0);
    playback.frame(250);
    playback.pause();
    playback.pause();
    playback.seek(2);
    playback.seek(2);
    playback.play();
    assert.deepEqual(told, [
      "playing 0.25",
      "paused 0.25",
      "paused 2",
      "playing 2",
    ]);
    stop();
    playback.seek(3);
    assert.equal(told.length, 4);

    const again: number[] = [];
    playback.listen(() => again.push(playback.time));
    playback.dispose();
    assert.equal(playback.playing, false);
    playback.play();
    playback.seek(1);
    assert.equal(playback.frame(99_000), false);
    assert.equal(playback.frame(99_500), false);
    assert.equal(playback.playing, false);
    assert.equal(playback.time, 3);
    assert.deepEqual(again, []);
  });

  it("writes times beside its control in seconds", () => {
    assert.equal(playbackLabel(0, 4), "0.0 / 4.0 s");
    assert.equal(playbackLabel(1.26, 12.5), "1.3 / 12.5 s");
  });
});

describe("what is drawn of a model that moves", () => {
  it("is the lamp itself, standing as the same time gives a new lamp", () => {
    const model = build(LAMP);
    const display = createModelDisplay(model);
    // (Nothing in it repeats that stands still: the model is in the scene.)
    assert.equal(display.object, model);
    const playback = createModelPlayback(display, { playing: false });
    assert.ok(playback);
    const bulb = model.getObjectByName("bulb");
    assert.ok(bulb);
    const places: number[] = [];
    for (const time of [0, 0.7, 2, 3.3, 4, 1]) {
      playback.seek(time);
      assert.deepEqual(drawnAt(display.object), freshAt(LAMP, time));
      places.push(bulb.getWorldPosition(new THREE.Vector3()).x);
    }
    // It swings: over the base at neither end, and back where it began.
    assert.notEqual(places[0], places[2]);
    assert.equal(places[0], places[4]);
  });

  it("plays the lamp to where a seek puts it", () => {
    const model = build(LAMP);
    const display = createModelDisplay(model);
    const playback = createModelPlayback(display);
    assert.ok(playback);
    // 60 frames a second for a second and a half.
    for (let frame = 0; frame <= 90; frame++) playback.frame(frame * (50 / 3));
    assert.ok(Math.abs(playback.time - 1.5) < 1e-9);
    assert.deepEqual(drawnAt(display.object), freshAt(LAMP, playback.time));
  });

  it("keeps the still shapes as instances, and moves the rest with the pose", () => {
    const model = build(MIXED);
    const display = createModelDisplay(model);
    assert.equal(display.object.name, DISPLAY_NAME);
    // The six still boxes are one run; the two on the arm are the same box,
    // and are not in it.
    assert.deepEqual(display.stats, {
      drawables: 8,
      drawn: 3,
      batches: 1,
      instances: 6,
    });
    const [run, ...carried] = display.object.children;
    assert.equal(run?.name, INSTANCES_NAME);
    assert.equal(carried.length, 2);
    const runAt = drawnAt(display.object).slice(0, 6 * 16);

    const playback = createModelPlayback(display, { playing: false });
    assert.ok(playback);
    for (const time of [1, 2, 0.4, 0]) {
      playback.seek(time);
      const drawn = drawnAt(display.object);
      assert.deepEqual(drawn, freshAt(MIXED, time));
      // The run is where it was.
      assert.deepEqual(drawn.slice(0, 6 * 16), runAt);
    }
    // A quarter turn (roll, about z) lays the arm along x: the box 5 up the
    // arm is 5 to the side.
    playback.seek(2);
    // (As the renderer does before it draws.)
    display.object.updateMatrixWorld();
    const far = new THREE.Vector3().setFromMatrixPosition(
      (carried[1] as THREE.Object3D).matrixWorld,
    );
    assert.ok(Math.abs(Math.abs(far.x) - 5) < 1e-9, `x is ${far.x}`);
    assert.ok(Math.abs(far.y) < 1e-9, `y is ${far.y}`);

    // A hit on what stands in for a carried box is a hit on the model's own.
    const boxes = meshesOf(model);
    assert.equal(display.sourceOf(carried[1] as THREE.Object3D), boxes[7]);
    assert.equal(display.sourceOf(run as THREE.Object3D, 2), boxes[2]);
  });

  it("does not follow a pose it was not told of, and follows once it is", () => {
    const model = build(MIXED);
    const display = createModelDisplay(model);
    const before = drawnAt(display.object);
    poseModel(model, 2);
    assert.deepEqual(drawnAt(display.object), before);
    display.sync();
    assert.deepEqual(drawnAt(display.object), freshAt(MIXED, 2));
    display.dispose();
    // (Nothing left to move: no error, nothing drawn.)
    display.sync();
    assert.equal(display.object.children.length, 0);
  });
});

describe("the room a model takes over its motion", () => {
  it("holds every pose, and leaves the model as it stood", () => {
    const model = build(LAMP);
    const stood = drawnAt(model);
    const reach = motionBounds(model);
    assert.ok(reach);
    assert.deepEqual(drawnAt(model), stood);
    const start = new THREE.Box3().setFromObject(model);
    assert.ok(reach.containsBox(start));
    const slack = new THREE.Vector3(1e-9, 1e-9, 1e-9);
    const room = reach.clone().expandByVector(slack);
    for (let step = 0; step <= 48; step++) {
      poseModel(model, (4 * step) / 48);
      assert.ok(room.containsBox(new THREE.Box3().setFromObject(model)));
    }
    // The lamp leans both ways: wider than as it stands at the start.
    assert.ok(reach.max.x - reach.min.x > start.max.x - start.min.x + 0.1);
    // Standing where a playback has it, it is left there.
    poseModel(model, 1.5);
    const at = drawnAt(model);
    motionBounds(model, 1.5);
    assert.deepEqual(drawnAt(model), at);
  });

  it("holds the pose at every key, however near the keys are to each other", () => {
    // (Out and back within the first fifth of a second of a minute: no even
    // step of the minute is anywhere near it.)
    const model = build(`
animate {
    key 0 position 0 0 0
    key 0.1 position 100 0 0
    key 0.2 position 0 0 0
    key 60 position 0 0 0
    cube
}`);
    const reach = motionBounds(model);
    assert.ok(reach);
    const slack = new THREE.Vector3(1e-9, 1e-9, 1e-9);
    const room = reach.clone().expandByVector(slack);
    for (const time of [0, 0.05, 0.1, 0.15, 0.2, 60]) {
      poseModel(model, time);
      const now = new THREE.Box3().setFromObject(model);
      assert.ok(room.containsBox(now), `at ${time}`);
    }
    assert.ok(reach.max.x >= 100);
    // The ball the camera and the shadow are fitted to holds the far pose.
    poseModel(model, 0.1);
    const far = new THREE.Box3().setFromObject(model);
    const ball = reach.getBoundingSphere(new THREE.Sphere());
    for (const corner of [far.min, far.max])
      assert.ok(corner.distanceTo(ball.center) <= ball.radius + 1e-9);
  });

  it("reads a turn between two near keys partway, not only at its ends", () => {
    // (Half a turn in a tenth of a second of a minute: at both keys the arm
    // lies along x, and only between them does it point anywhere else.)
    const model = build(`
animate {
    key 0 orientation 0
    key 0.1 orientation 1
    key 60 orientation 1
    cube {
        position 10 0 0
    }
}`);
    const reach = motionBounds(model);
    assert.ok(reach);
    const size = reach.getSize(new THREE.Vector3());
    assert.ok(Math.max(size.y, size.z) > 9);
  });

  it("reads no more than a set number of times, the same ones each time", () => {
    const script = (count: number): string =>
      [
        "animate {",
        ...Array.from(
          { length: count },
          (_, index) => `    key ${index * 0.25} position ${index % 2} 0 0`,
        ),
        "    cube",
        "}",
      ].join("\n");
    const few = animationOf(build(script(5)));
    assert.ok(few);
    const read = reachTimes(few);
    // (Every key, and halfway between each and the next.)
    for (const time of [0, 0.25, 0.5, 0.75, 1, 0.125, 0.375, 0.625, 0.875])
      assert.ok(read.includes(time), `reads ${time}`);
    assert.deepEqual(
      read,
      [...new Set(read)].sort((one, other) => one - other),
    );

    const many = animationOf(build(script(1000)));
    assert.ok(many);
    const capped = reachTimes(many);
    assert.ok(capped.length <= 49 + 2 * MAX_REACH_KEYS);
    assert.ok(capped.length >= MAX_REACH_KEYS);
    assert.equal(capped[0], 0);
    assert.equal(capped[capped.length - 1], many.duration);
    assert.ok(capped.every((time) => time >= 0 && time <= many.duration));
    assert.deepEqual(reachTimes(many), capped);
  });

  it("is what the ground and the shadow are fitted to, in place of the box", () => {
    const scene = new THREE.Scene();
    const renderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      shadowMap: { enabled: false },
    } as unknown as THREE.WebGLRenderer;
    const lighting = createViewerLighting(scene, renderer, {
      makeEnvironment: () => ({
        texture: new THREE.Texture(),
        dispose: () => {},
      }),
    });
    const model = build(MIXED);
    const reach = motionBounds(model);
    assert.ok(reach);
    lighting.setMode("studio");
    const groundOf = () => scene.getObjectByName("studio-ground");
    const key = scene.children.find(
      (one): one is THREE.DirectionalLight =>
        (one as THREE.DirectionalLight).isDirectionalLight === true &&
        one.castShadow,
    );
    assert.ok(key);

    lighting.setSubject(model);
    const own = {
      scale: groundOf()?.scale.x,
      lens: key.shadow.camera.right,
    };
    lighting.setSubject(model, undefined, reach);
    const ball = reach.getBoundingSphere(new THREE.Sphere());
    assert.equal(groundOf()?.scale.x, ball.radius * 8);
    assert.equal(key.shadow.camera.right, ball.radius * 1.05);
    assert.equal(groundOf()?.position.x, ball.center.x);
    assert.ok(key.shadow.camera.right > (own.lens as number));
    // Every pose is inside what the shadow's camera sees.
    for (const time of [0, 1, 2]) {
      poseModel(model, time);
      const now = new THREE.Box3().setFromObject(model);
      assert.ok(
        now
          .getBoundingSphere(new THREE.Sphere())
          .center.distanceTo(ball.center) <= ball.radius,
      );
    }
    // The next model, with no reach, is fitted to its own box again.
    lighting.setSubject(model);
    poseModel(model, 0);
    lighting.setSubject(model);
    assert.equal(groundOf()?.scale.x, own.scale);
    lighting.dispose();
  });

  describe("with the box of each pose", () => {
    /** A small model under the studio lights, as a viewer puts it there. */
    const studio = (script: string) => {
      const scene = new THREE.Scene();
      const lighting = createViewerLighting(
        scene,
        { shadowMap: {} } as unknown as THREE.WebGLRenderer,
        {
          makeEnvironment: () => ({
            texture: new THREE.Texture(),
            dispose: () => {},
          }),
        },
      );
      const model = build(script);
      const motion = motionReach(model);
      assert.ok(motion);
      lighting.setMode("studio");
      const key = scene.children.find(
        (one): one is THREE.DirectionalLight => one.castShadow,
      );
      assert.ok(key);
      lighting.setSubject(model, undefined, motion.room);
      const whole = key.shadow.camera.right;
      lighting.setSubject(model, undefined, motion.room, motion.poses);
      /** The model's corners as the shadow's camera sees them, the farthest
       *  from its middle: within 1, it is all in the map. */
      const farthest = (): number => {
        key.updateMatrixWorld();
        key.shadow.updateMatrices(key);
        const { camera } = key.shadow;
        const seen = new THREE.Matrix4().multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        );
        const box = new THREE.Box3().setFromObject(model, true);
        let most = 0;
        for (let corner = 0; corner < 8; corner++) {
          const at = new THREE.Vector3(
            corner & 1 ? box.max.x : box.min.x,
            corner & 2 ? box.max.y : box.min.y,
            corner & 4 ? box.max.z : box.min.z,
          ).applyMatrix4(seen);
          most = Math.max(most, Math.abs(at.x), Math.abs(at.y), Math.abs(at.z));
        }
        return most;
      };
      return { scene, lighting, model, motion, key, whole, farthest };
    };
    const CART =
      "animate {\n key 0 position -9 0 0\n key 2 position 9 0 0\n cube\n}";

    it("is the same room, and a box for each pose within it", () => {
      const model = build(MIXED);
      const motion = motionReach(model);
      assert.ok(motion);
      assert.deepEqual(motion.room, motionBounds(model));
      for (const pose of motion.poses) assert.ok(motion.room.containsBox(pose));
      assert.equal(motionReach(build("cube")), null);
    });

    it("has the shadow map follow a model that travels, whole in every pose", () => {
      const { lighting, model, key, whole, farthest } = studio(CART);
      const half = key.shadow.camera.right;
      assert.ok(half < whole / 5, `${half} of ${whole}`);
      const toward = key.position.clone().sub(key.target.position).normalize();
      for (const time of [0, 0.31, 1, 1.7, 2]) {
        poseModel(model, time);
        lighting.update();
        assert.ok(farthest() <= 1, `at ${time}`);
        // It moves; which way the light shines, and so the shading, does not.
        const now = key.position.clone().sub(key.target.position).normalize();
        assert.ok(now.distanceTo(toward) < 1e-9);
        assert.equal(key.shadow.camera.right, half);
      }
      // By whole texels: an edge that stands still does not shimmer.
      const texel = (half * 2) / key.shadow.mapSize.width;
      const right = new THREE.Vector3(8, 0, -6).normalize();
      const steps = key.target.position.dot(right) / texel;
      assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6);
      lighting.dispose();
    });

    it("is not followed without `update`, under the default lights, or once left", () => {
      const { lighting, model, key } = studio(CART);
      const at = key.target.position.clone();
      poseModel(model, 2);
      assert.deepEqual(key.target.position, at);
      lighting.setMode("default");
      lighting.update();
      assert.deepEqual(key.position.toArray(), [6, 10, 8]);
      // Entered again, it is where the model now is.
      lighting.setMode("studio");
      assert.ok(Math.abs(key.target.position.x - 9) < 0.1);
      lighting.setSubject(null);
      lighting.update();
      lighting.dispose();
    });

    it("stays where it is for a model that moves in its place", () => {
      const { lighting, model, key, whole, farthest } = studio(
        `cube {\n size 20 1 20\n}\n${CART}`,
      );
      assert.ok(key.shadow.camera.right <= whole);
      const at = key.target.position.clone();
      for (const time of [0, 1, 2]) {
        poseModel(model, time);
        lighting.update();
        assert.deepEqual(key.target.position, at);
        assert.ok(farthest() <= 1);
      }
      lighting.dispose();
    });
  });

  it("is what the camera is fitted to, the same whenever it is fitted", () => {
    const model = build(LAMP);
    const reach = motionBounds(model);
    assert.ok(reach);
    const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
    const listeners = new Map<string, () => void>();
    const controls = {
      target: new THREE.Vector3(),
      update: () => false,
      addEventListener: (name: string, listener: () => void) =>
        listeners.set(name, listener),
      removeEventListener: (name: string) => listeners.delete(name),
    };
    const view = createViewerCamera(camera, controls as never);
    view.resize(800, 450);
    view.setSubject(reach);
    const fitted = view.viewpoint();
    assert.deepEqual(
      fitted.position,
      fitFraming(reach, VIEWER_FOV, 800 / 450).position,
    );
    poseModel(model, 2);
    view.reset();
    assert.deepEqual(view.viewpoint(), fitted);
    // Further back than the fit of the lamp as it stands at the start.
    poseModel(model, 0);
    const still = fitFraming(model, VIEWER_FOV, 800 / 450);
    const far = (at: { x: number; y: number; z: number }, to: typeof at) =>
      Math.hypot(at.x - to.x, at.y - to.y, at.z - to.z);
    assert.ok(
      far(fitted.position, fitted.target) > far(still.position, still.target),
    );
    view.dispose();
  });
});

describe("both viewers", () => {
  const view = readFileSync(
    join(import.meta.dirname, "../src/vue/View.vue"),
    "utf8",
  );
  const stage = readFileSync(
    join(import.meta.dirname, "../../shapescript-mcp/src/view/stage.ts"),
    "utf8",
  );

  it("play a model through the one playback, and neither by a way of its own", () => {
    for (const source of [view, stage]) {
      assert.match(source, /createModelPlayback\(/);
      assert.match(source, /prefersReducedMotion\(/);
      assert.match(source, /motionReach\(group\)/);
      // The shadow is told of every change of pose, and of the first.
      assert.match(source, /listen\(\(\) => lighting\??\.update\(\)\);/);
      assert.match(source, /\n\s+lighting\??\.update\(\);/);
      // The script's lights first: they say whether a metal has a map made.
      assert.ok(
        source.indexOf(".setScript(info.lights") <
          source.indexOf(".setSubject(group, display.object"),
      );
      assert.doesNotMatch(source, /seekPose|poseModel|AnimationMixer/);
    }
  });

  it("stop the playback before the model it plays is disposed", () => {
    for (const source of [view, stage]) {
      const stopped = source.indexOf("playback?.dispose()");
      assert.ok(stopped > 0);
      const freed = source.slice(stopped).search(/display\??\.dispose\(\)/);
      assert.ok(freed > 0);
    }
  });
});
