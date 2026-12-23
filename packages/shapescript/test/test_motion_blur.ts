// Motion blur in `postprocess`: what the field parses to, the times a frame
// is the mean of (bounded, a function of the frame's time alone, never before
// a cut or the start), that a block without the field draws exactly as it
// did, and that posing the samples leaves a playback, its listeners and the
// clock of its sound alone. The picture itself is drawn in a browser by
// `shapescript-mcp/scripts/verify-motion-blur.ts`.

import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { shotStartAt, stageCutTimes } from "../src/shapescript/stage";
import { createModelDisplay } from "../src/display/instancing";
import {
  createModelPlayback,
  type PlaybackClock,
} from "../src/display/playback";
import {
  MAX_MOTION_BLUR_SAMPLES,
  MOTION_BLUR_FPS,
  POSTPROCESS_LOOKS,
  createPostprocess,
  motionBlurTimes,
  type Postprocess,
} from "../src/display/postprocess";

const build = (script: string) => astToThreeJS(parseShapeScript(script));

const optionsOf = (body: string): Postprocess => {
  const options = sceneInfoOf(
    build(`postprocess {\n${body}\n}\ncube`),
  ).postprocess;
  assert.ok(options);
  return options;
};

const DEFAULTS = {
  tone: "aces",
  exposure: 1,
  bloom: 0,
  threshold: 0.8,
  radius: 0.5,
} as const;

const FRAME = 1 / MOTION_BLUR_FPS;

/** A renderer that draws nothing and says what it was asked to draw: each
 *  scene and each pass, with the target it went to and whether that target
 *  was cleared first. */
function recorder() {
  const drawn: {
    scene: boolean;
    target: THREE.WebGLRenderTarget | null;
    cleared: boolean;
    blending?: THREE.Blending;
    weight?: number | undefined;
  }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const targets = new Set<THREE.WebGLRenderTarget>();
  const renderer = {
    autoClear: true,
    extensions: { has: () => true },
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    getRenderTarget: () => target,
    setRenderTarget(to: THREE.WebGLRenderTarget | null) {
      target = to;
      if (to) targets.add(to);
    },
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(64, 48),
    render(object: THREE.Object3D) {
      const material = (object as THREE.Mesh).material as
        THREE.ShaderMaterial | undefined;
      drawn.push({
        scene: object instanceof THREE.Scene,
        target,
        cleared: renderer.autoClear,
        ...(material
          ? {
              blending: material.blending,
              weight: material.uniforms.weight?.value as number | undefined,
            }
          : {}),
      });
    },
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer & {
      autoClear: boolean;
    },
    drawn,
    targets,
  };
}

it("reads motionBlur, and no block and no look has it unasked", () => {
  assert.deepEqual(optionsOf(""), DEFAULTS);
  assert.deepEqual(optionsOf("motionBlur 0.5"), {
    ...DEFAULTS,
    motionBlur: 0.5,
  });
  assert.equal(optionsOf("motionBlur 0").motionBlur, 0);
  assert.equal(optionsOf("motionBlur 1").motionBlur, 1);
  assert.equal(optionsOf("look cinematic\n motionBlur 0.25").motionBlur, 0.25);
  for (const look of Object.values(POSTPROCESS_LOOKS))
    assert.ok(!("motionBlur" in look));
  for (const line of [
    "motionBlur 1.5",
    "motionBlur -0.1",
    "motionBlur 0.2\n motionBlur 0.4",
  ])
    assert.throws(() => optionsOf(line), /postprocess/, line);
});

it("samples a bounded shutter that closes at the frame's own time", () => {
  assert.equal(MAX_MOTION_BLUR_SAMPLES, 8);
  // Off: the frame alone, whatever else is given.
  for (const amount of [undefined, 0, -1, Number.NaN])
    assert.deepEqual(motionBlurTimes(2, amount), [2]);
  assert.deepEqual(motionBlurTimes(Number.NaN, 1), [Number.NaN]);

  const full = motionBlurTimes(2, 1);
  assert.equal(full.length, MAX_MOTION_BLUR_SAMPLES);
  const half = motionBlurTimes(2, 0.5);
  assert.equal(half.length, MAX_MOTION_BLUR_SAMPLES / 2);
  assert.equal(motionBlurTimes(2, 0.01).length, 2);
  // Never more than the cap, however much is asked.
  assert.equal(motionBlurTimes(2, 50).length, MAX_MOTION_BLUR_SAMPLES);
  assert.deepEqual(motionBlurTimes(2, 50), full);
  for (const [times, open] of [
    [full, FRAME],
    [half, FRAME / 2],
  ] as const) {
    // Earliest first, evenly, after the shutter opened, and the frame last.
    assert.equal(times.at(-1), 2);
    const step = open / times.length;
    times.forEach((time, index) => {
      assert.ok(time > 2 - open - 1e-12 && time <= 2);
      assert.ok(
        Math.abs(time - (2 - open + step * (index + 1))) < 1e-12,
        `${time}`,
      );
    });
  }
  // A function of its arguments alone.
  assert.deepEqual(motionBlurTimes(2, 0.5), half);

  // Nothing from before the start: the first frame is sharp, and a frame
  // soon after it has a shorter shutter (and fewer samples), not a ghost of
  // the loop's end.
  assert.deepEqual(motionBlurTimes(0, 1), [0]);
  const early = motionBlurTimes(FRAME / 4, 1);
  assert.equal(early.length, 2);
  assert.ok(early.every((time) => time > 0 && time <= FRAME / 4));

  // Nor from before a cut: the frame at the cut is drawn once, and the
  // frames after it open no earlier than the cut.
  assert.deepEqual(motionBlurTimes(3, 1, 3), [3]);
  const after = motionBlurTimes(3 + FRAME / 2, 1, 3);
  assert.equal(after.length, 4);
  assert.ok(after.every((time) => time > 3));
  assert.equal(after.at(-1), 3 + FRAME / 2);
  // A cut long past changes nothing.
  assert.deepEqual(motionBlurTimes(5, 1, 3), motionBlurTimes(5, 1));
  assert.deepEqual(motionBlurTimes(5, 1, Number.NaN), motionBlurTimes(5, 1));
});

it("finds where each shot of a camera and of a light begins", () => {
  const model = build(`camera {
    key 0 position 0 1 5
    key 1 position 1 1 5
    key 2 cut position -3 1 1
    key 4 cut position 3 1 1 fov 0.2
}
light {
    position 0 4 0
    key 0 intensity 1
    key 3 cut intensity 0.2
    key 4 cut intensity 1
}
animate {
    key 0 position 0
    key 5 position 2 0 0
    cube
}`);
  const cuts = stageCutTimes(sceneInfoOf(model));
  assert.deepEqual(cuts, [2, 3, 4]);
  assert.equal(shotStartAt(cuts, 0), 0);
  assert.equal(shotStartAt(cuts, 1.999), 0);
  assert.equal(shotStartAt(cuts, 2), 2);
  assert.equal(shotStartAt(cuts, 3.5), 3);
  assert.equal(shotStartAt(cuts, 99), 4);
  assert.equal(shotStartAt([], 3), 0);
  // Keys that are gone to are not cuts, and a script with no stage has none.
  assert.deepEqual(
    stageCutTimes(
      sceneInfoOf(
        build(
          "camera {\n key 0 position 0 1 5\n key 2 position 1 1 5\n}\ncube",
        ),
      ),
    ),
    [],
  );
  assert.deepEqual(stageCutTimes(sceneInfoOf(build("cube"))), []);
  assert.deepEqual(stageCutTimes({}), []);
});

it("draws a block without motionBlur once, with nothing made for it", () => {
  for (const options of [
    { ...DEFAULTS },
    { ...DEFAULTS, motionBlur: 0 },
  ] satisfies Postprocess[]) {
    const { renderer, drawn, targets } = recorder();
    const fx = createPostprocess(renderer, options);
    const posed: number[] = [];
    // Even handed the way to move the scene, it does not.
    fx.render(new THREE.Scene(), new THREE.PerspectiveCamera(), 2, {
      pose: (time) => posed.push(time),
    });
    assert.deepEqual(posed, []);
    assert.equal(drawn.filter(({ scene }) => scene).length, 1);
    // The scene, then the pass to the screen: no target but the scene's.
    assert.equal(drawn.length, 2);
    assert.equal(targets.size, 1);
    assert.ok(drawn.every(({ cleared }) => cleared));
    assert.equal(renderer.autoClear, true);
    fx.dispose();
  }
});

it("draws motionBlur as the mean of its samples, and only of a scene that moves", () => {
  const options: Postprocess = { ...DEFAULTS, motionBlur: 0.5 };
  const { renderer, drawn } = recorder();
  const fx = createPostprocess(renderer, options);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();

  // A viewer that hands no way to move the scene (a still, a model that
  // stands) gets the one draw it always had.
  fx.render(scene, camera, 2);
  assert.equal(drawn.filter((one) => one.scene).length, 1);
  assert.equal(drawn.length, 2);

  drawn.length = 0;
  const posed: number[] = [];
  const pose = (time: number) => posed.push(time);
  fx.render(scene, camera, 2, { pose });
  const expected = motionBlurTimes(2, 0.5);
  assert.deepEqual(posed, expected);
  assert.equal(posed.at(-1), 2);
  const scenes = drawn.filter((one) => one.scene);
  assert.equal(scenes.length, expected.length);
  assert.ok(scenes.length <= MAX_MOTION_BLUR_SAMPLES);
  // Each sample is weighed into one mean: the first replaces what it held
  // (nothing is cleared between them), the rest add.
  const sums = drawn.filter((one) => one.weight !== undefined);
  assert.equal(sums.length, expected.length);
  assert.ok(sums.every((one) => one.weight === 1 / expected.length));
  assert.ok(
    sums.every((one) => !one.cleared && one.target === sums[0]?.target),
  );
  assert.deepEqual(
    sums.map((one) => one.blending),
    [THREE.NoBlending, ...sums.slice(1).map(() => THREE.CustomBlending)],
  );
  assert.equal(renderer.autoClear, true);
  // One pass to the screen, after them all.
  assert.equal(drawn.filter((one) => one.target === null).length, 1);
  assert.equal(drawn.at(-1)?.target, null);

  // The frame at a cut, and the first frame: drawn once, not posed.
  for (const [time, since] of [
    [2, 2],
    [0, 0],
  ] as const) {
    drawn.length = 0;
    posed.length = 0;
    fx.render(scene, camera, time, { pose, since });
    assert.deepEqual(posed, []);
    assert.equal(drawn.filter((one) => one.scene).length, 1);
    assert.equal(drawn.length, 2);
  }

  // A sought frame is the same frame, whatever was drawn before it.
  posed.length = 0;
  fx.render(scene, camera, 2, { pose });
  assert.deepEqual(posed, expected);

  // Whatever stops the samples, the scene is stood back at the frame's time.
  posed.length = 0;
  assert.throws(
    () =>
      fx.render(scene, camera, 2, {
        pose(time) {
          posed.push(time);
          if (posed.length === 2) throw new Error("lost");
        },
      }),
    /lost/,
  );
  assert.equal(posed.at(-1), 2);
  assert.equal(posed.length, 3);
  assert.equal(renderer.autoClear, true);
  fx.dispose();
});

it("stands the samples by the playback: its time, listeners and clock stay", () => {
  const model = build(`postprocess {
    motionBlur 1
}
animate {
    key 0 position 0
    key 4 position 8 0 0
    cube
}`);
  const moved = model.getObjectByProperty("type", "Mesh")?.parent;
  assert.ok(moved);
  const display = createModelDisplay(model);
  const playback = createModelPlayback(display, { time: 2, playing: true });
  assert.ok(playback);
  const calls: string[] = [];
  const clock: PlaybackClock = {
    start: (time) => calls.push(`start ${time}`),
    stop: () => calls.push("stop"),
    time: () => undefined,
  };
  playback.follow(clock);
  playback.listen(() => calls.push("told"));
  assert.deepEqual(calls, ["start 2"]);
  const where = () => {
    moved.updateWorldMatrix(true, false);
    return new THREE.Vector3().setFromMatrixPosition(moved.matrixWorld).x;
  };
  const stood = where();
  assert.ok(Math.abs(stood - 4) < 1e-9);

  // What the view's stage does for each sample of the frame at 2 s.
  const seen: number[] = [];
  const times = motionBlurTimes(playback.time, 1);
  for (const time of times) {
    playback.sample(time);
    seen.push(where());
  }
  // The samples were of other poses, and the last is the frame's own.
  assert.ok((seen[0] ?? stood) < stood - 0.05);
  assert.equal(seen.at(-1), stood);
  assert.equal(where(), stood);
  assert.equal(playback.time, 2);
  assert.equal(playback.playing, true);
  assert.deepEqual(calls, ["start 2"]);
  // Even left at a sample, the playback goes on from its own time.
  playback.sample(1);
  assert.equal(playback.time, 2);
  playback.frame(1000);
  playback.frame(1500);
  assert.equal(playback.time, 2.5);
  assert.ok(Math.abs(where() - 5) < 1e-9);
  playback.dispose();
  // A playback that is gone moves nothing.
  playback.sample(0);
  assert.ok(Math.abs(where() - 5) < 1e-9);
  display.dispose();
});

it("is wired into the MCP view's stage through the playback, cuts and all", () => {
  const stage = readFileSync(
    join(import.meta.dirname, "../../shapescript-mcp/src/view/stage.ts"),
    "utf8",
  );
  assert.match(stage, /info\.postprocess\?\.motionBlur/);
  assert.match(stage, /played\.sample\(at\)/);
  assert.match(stage, /since: shotStartAt\(shutter\.cuts, time\)/);
  // The overlay is drawn after the blurred frame, not into it.
  assert.ok(
    stage.indexOf("fx.render(scene, camera, time, {") <
      stage.indexOf("renderer.render(titles, screen)"),
  );
});
