// A `camera` and `light`s that move on the model's timeline (phase 19): `key`
// lines in seconds, beats and bars, eases and cuts, a `target` that follows a
// part of the model by name, the lights and the camera the viewers make of
// them at a time, the user's own turn and Reset, and that none of it touches
// the model, its exports, or a script without keys.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  STAGE_BAR_BEATS,
  astToThreeJS,
  sceneInfoOf,
  type ScriptCamera,
  type ScriptLight,
} from "../src/shapescript/toThreeJS";
import {
  MAX_STAGE_KEYS,
  aimOf,
  cameraAt,
  channelAt,
  describeStage,
  lightAt,
  type StageChannel,
} from "../src/shapescript/stage";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { createViewerCamera } from "../src/display/camera";
import {
  SCRIPT_LIGHT_INTENSITY,
  SCRIPT_LIGHT_NAME,
  VIEWER_FOV,
  createViewerLighting,
} from "../src/display/lighting";
import { shapeScriptToStl } from "../src/export/stl";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";
import { at } from "../src/shapescript/at";

const model = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));
const infoOf = (script: string) => sceneInfoOf(model(script));
const cameraOf = (script: string): ScriptCamera => {
  const camera = infoOf(script).camera;
  assert.ok(camera, "the script has a camera to look from");
  return camera;
};
const close = (actual: number, expected: number, what = "value"): void =>
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `${what}: ${actual}, not ${expected}`,
  );
type Triple = { x: number; y: number; z: number };
const closeTriple = (
  actual: Triple | undefined,
  expected: Triple,
  what: string,
  within = 1e-9,
): void => {
  assert.ok(actual, `${what} is given`);
  for (const axis of ["x", "y", "z"] as const)
    assert.ok(
      Math.abs(actual[axis] - expected[axis]) <= within,
      `${what}.${axis}: ${actual[axis]}, not ${expected[axis]}`,
    );
};
const worldOf = (object: THREE.Object3D): Triple => {
  object.updateWorldMatrix(true, false);
  const { x, y, z } = new THREE.Vector3().setFromMatrixPosition(
    object.matrixWorld,
  );
  return { x, y, z };
};

/** A box that moves from x 0 to x 4 over 4 seconds, named "box", for keys to
 *  play on. */
const MOVER = `animate {
    name "box"
    key 0 position 0 0 0
    key 4 position 4 0 0
    cube { size 0.5 }
}`;

/** A camera block of these lines, after the moving box. */
const shot = (...lines: string[]): string =>
  `${MOVER}\ncamera {\n${lines.map((line) => `    ${line}\n`).join("")}}`;
/** A light block of these lines, after the moving box. */
const lamp = (...lines: string[]): string =>
  `${MOVER}\nlight {\n${lines.map((line) => `    ${line}\n`).join("")}}`;

describe("key lines of a camera", () => {
  it("move it from key to key, evenly by default, and hold the ends", () => {
    const camera = cameraOf(
      shot("key 0 position 0 1 5", "key 2 position 2 1 5 fov 0.2"),
    );
    assert.ok(camera.stage, "a camera with keys has a stage");
    closeTriple(cameraAt(camera, 0).position, { x: 0, y: 1, z: 5 }, "at 0");
    closeTriple(cameraAt(camera, 1).position, { x: 1, y: 1, z: 5 }, "at 1");
    closeTriple(cameraAt(camera, 3).position, { x: 2, y: 1, z: 5 }, "after");
    // The model as built, and every still that reads it, is the camera at 0.
    closeTriple(camera.position, { x: 0, y: 1, z: 5 }, "as built");
    // One key of fov: the same before and after it.
    close(cameraAt(camera, 0).fov ?? 0, 36, "fov");
  });

  it("count beats and bars from the jingle's start at its tempo", () => {
    const camera = cameraOf(
      `jingle {\n    tempo 90\n    start 0.5\n    musicbox "C5 E5 G5:2"\n}\n${shot(
        "key 0 position 0 0 5",
        "key beat 3 position 3 0 5",
        "key bar 1 position 9 0 5",
      )}`,
    );
    const beat = 60 / 90;
    const times = camera.stage?.position?.times ?? [];
    close(at(times, 1), 0.5 + 3 * beat, "beat 3");
    close(at(times, 2), 0.5 + STAGE_BAR_BEATS * beat, "bar 1");
    // Without a jingle: 120 a minute from 0.
    const plain = cameraOf(shot("key 0 position 0", "key bar 2 position 1"));
    close(at(plain.stage?.position?.times ?? [], 1), 4, "bar 2 at 120");
  });

  it("ease smooth, hold and curve", () => {
    const keys = ["key 0 position 0", "key 1 position 1", "key 3 position 1 2"];
    const smooth = cameraOf(shot("ease smooth", ...keys));
    close(cameraAt(smooth, 0.25).position?.x ?? 0, 0.15625, "smoothstep");
    const hold = cameraOf(shot("ease hold", ...keys));
    close(cameraAt(hold, 0.99).position?.x ?? 0, 0, "held");
    const curve = cameraOf(shot("ease curve", ...keys));
    // Through every key, with no corner at the middle one.
    closeTriple(cameraAt(curve, 1).position, { x: 1, y: 0, z: 0 }, "on key");
    const step = 1e-5;
    const before = cameraAt(curve, 1 - step).position as Triple;
    const after = cameraAt(curve, 1 + step).position as Triple;
    const here = cameraAt(curve, 1).position as Triple;
    for (const axis of ["x", "y"] as const)
      assert.ok(
        Math.abs(
          (here[axis] - before[axis]) / step -
            (after[axis] - here[axis]) / step,
        ) < 1e-3,
        `the curve turns smoothly through the key (${axis})`,
      );
    // Linear has the corner the curve smooths: flat in y, then rising.
    const linear = cameraOf(shot(...keys));
    const rise = (cameraAt(linear, 1 + step).position?.y ?? 0) / step;
    close(cameraAt(linear, 1 - step).position?.y ?? -1, 0, "flat before");
    assert.ok(Math.abs(rise - 1) < 1e-6, `rising after: ${rise}`);
  });

  it("a cut holds the shot before it until its time, then jumps", () => {
    const camera = cameraOf(
      shot(
        "key 0 position 0 1 5",
        "key 2 position 2 1 5",
        "key 2 cut position -3 1 1",
        "key 4 position -1 1 1",
      ),
    );
    closeTriple(
      cameraAt(camera, 1.999999).position,
      { x: 1.999999, y: 1, z: 5 },
      "before",
      1e-6,
    );
    closeTriple(
      cameraAt(camera, 2).position,
      { x: -3, y: 1, z: 1 },
      "at the cut",
    );
    closeTriple(cameraAt(camera, 3).position, { x: -2, y: 1, z: 1 }, "after");
    assert.equal(camera.stage?.cutCount, 1);
    // A cut to a later time holds what was before it until then.
    const late = cameraOf(shot("key 0 position 0", "key 2 cut position 5"));
    close(cameraAt(late, 1.9).position?.x ?? -1, 0, "held to the cut");
    close(cameraAt(late, 2).position?.x ?? -1, 5, "cut to");
  });

  it("starts from the block's own line, which a key at 0 s replaces", () => {
    const camera = cameraOf(shot("fov 0.3", "key 4 fov 0.1"));
    close(cameraAt(camera, 0).fov ?? 0, 54, "fov at 0");
    close(cameraAt(camera, 2).fov ?? 0, 36, "zooming");
    close(cameraAt(camera, 4).fov ?? 0, 18, "fov at 4");
    assert.deepEqual(camera.stage?.opens, ["fov"]);
    // (A key at 0 s is no opening, and an own line that names nothing gives
    // none.)
    const keyed = shot("fov 0.3", 'target "nobody"', "key 0 fov 0.2");
    assert.deepEqual(cameraOf(keyed).stage?.opens, []);
    const info = infoOf(shot("fov 0.3", "key 0 fov 0.1", "key 4 fov 0.2"));
    assert.ok(
      info.warnings.some((warning) =>
        warning.includes(
          "its own `fov` line is not used — it has a key of it at 0 s",
        ),
      ),
      info.warnings.join("; "),
    );
  });

  it("is the same at a time however it was reached", () => {
    const script = shot(
      "ease curve",
      'key 0 position 0 2 6 target "box"',
      "key 1.5 position 3 2 5",
      "key 4 position -2 1 3",
    );
    const built = model(script);
    const camera = sceneInfoOf(built).camera as ScriptCamera;
    const read = (time: number) => {
      seekPose(built, time);
      return JSON.stringify(cameraAt(camera, time), (key, value) =>
        key === "stage" ? undefined : value,
      );
    };
    const first = [0.3, 2.2, 3.9].map(read);
    const again = [3.9, 0.3, 2.2].map(read);
    assert.deepEqual([again[1], again[2], again[0]], first);
  });
});

describe("a target", () => {
  it("is looked at, and followed by name as the model moves", () => {
    const built = model(shot("position 0 2 6", 'target "box"'));
    const camera = sceneInfoOf(built).camera as ScriptCamera;
    assert.deepEqual(camera.stage?.follows, ["box"]);
    const box = built.getObjectByName("box") as THREE.Object3D;
    for (const time of [0, 1, 2.5, 4]) {
      seekPose(built, time);
      closeTriple(cameraAt(camera, time).look, worldOf(box), `at ${time}`);
      close(cameraAt(camera, time).look?.x ?? -1, time, `x at ${time}`);
    }
  });

  it("names a rig (its hips) or a bone in it, and a point", () => {
    const script = `rig humanoid {
    name "lead"
    position 1 0 0
    clip walk
}
camera {
    position 0 2 6
    key 0 target "lead"
    key 0.5 target "lead/head"
}`;
    const built = model(script);
    const camera = sceneInfoOf(built).camera as ScriptCamera;
    const lead = built.getObjectByName("lead") as THREE.Object3D;
    const hips = lead.getObjectByName("hips") as THREE.Object3D;
    const head = lead.getObjectByName("head") as THREE.Object3D;
    seekPose(built, 0);
    closeTriple(cameraAt(camera, 0).look, worldOf(hips), "the hips");
    seekPose(built, 0.6);
    closeTriple(cameraAt(camera, 0.6).look, worldOf(head), "the head");
    const point = cameraOf(shot("position 0 2 6", "target 1 2 3"));
    assert.equal(point.stage, undefined, "a point is no stage");
    closeTriple(point.look, { x: 1, y: 2, z: 3 }, "the point");
  });

  it("that is not in the model is said and not followed", () => {
    const info = infoOf(shot("position 0 2 6", 'target "nobody"'));
    assert.ok(
      info.warnings.some((warning) =>
        warning.includes('`target "nobody"` is not in the model'),
      ),
      info.warnings.join("; "),
    );
    assert.equal(info.camera?.look, undefined);
  });

  it("takes the place of an orientation, which is said", () => {
    const info = infoOf(shot("orientation 0 0.2 0", 'target "box"'));
    assert.ok(info.camera?.stage);
    assert.equal(info.camera.direction, undefined);
    assert.ok(
      info.warnings.some((warning) =>
        warning.includes(
          "its `orientation` is not used — it looks at its `target`",
        ),
      ),
    );
  });
});

describe("what a camera or light with keys may not be", () => {
  const skipped = (script: string, why: RegExp): void => {
    const info = infoOf(script);
    assert.ok(
      info.warnings.some(
        (warning) => / was skipped: /.test(warning) && why.test(warning),
      ),
      `${why}: ${info.warnings.join("; ")}`,
    );
  };
  it("is skipped with a warning, and the model is still built", () => {
    skipped(
      shot("key 2 position 0", "key 1 position 1"),
      /line 9 is at 1 s, not after the key before it/,
    );
    skipped(
      shot("key 1 position 0", "key 1 position 1"),
      /a key at the same time is a `cut`/,
    );
    skipped(
      shot("ease bouncy", "key 0 position 0"),
      /`ease` is linear, smooth, hold, curve, not `bouncy`/,
    );
    skipped(shot("key 0 fov 1.2"), /`fov` is in half-turns/);
    skipped(shot("key 0 fov 0"), /in a `key`/);
    skipped(shot("key -1 position 0"), /its time is 0 or more/);
    skipped(shot("key 1"), /needs what it is at its time/);
    skipped(shot("key position 1"), /needs its time/);
    skipped(shot("key 1 position 0 position 1"), /takes one `position`/);
    skipped(lamp("key 1 color -1 0 0"), /no negative value/);
    skipped(lamp("key 1 intensity -1"), /`intensity` is 0 or more/);
    const many = Array.from(
      { length: MAX_STAGE_KEYS + 1 },
      (_, index) => `key ${index / 100} position ${index}`,
    );
    skipped(shot(...many), new RegExp(`more than ${MAX_STAGE_KEYS}`));
    assert.ok(
      model(shot("key 2 position 0", "key 1 position 1")).children.length > 0,
    );
  });

  it("is said when nothing moves, and when a key is past the end", () => {
    const still = infoOf(
      "cube\ncamera {\n    key 0 position 0 0 5\n    key 2 position 1 0 5\n}",
    );
    assert.ok(
      still.warnings.some((warning) =>
        warning.includes("nothing in the model moves"),
      ),
    );
    const late = infoOf(shot("key 0 position 0", "key 6 position 1"));
    assert.ok(
      late.warnings.some((warning) =>
        warning.includes("is after the motion ends at 4 s"),
      ),
    );
  });

  it("a script's own `key` keeps a camera as it was read before", () => {
    // (`define key …` makes the word the script's, as in an `animate`.)
    const info = infoOf("define key 1\ncamera {\n    position 0 0 5\n}\ncube");
    assert.equal(info.camera?.stage, undefined);
    closeTriple(info.camera?.position, { x: 0, y: 0, z: 5 }, "position");
  });
});

describe("lights with keys", () => {
  it("change colour and brightness, and a cut jumps", () => {
    const light = at(
      infoOf(
        lamp(
          "color 1 0 0",
          "key 2 color 0 0 1 3",
          "key 3 cut intensity 0.5",
          "key 4 intensity 2",
        ),
      ).lights ?? [],
      0,
    );
    assert.equal(light.kind, "ambient");
    assert.deepEqual(lightAt(light, 0).color, [1, 0, 0]);
    assert.deepEqual(lightAt(light, 1).color, [0.5, 0, 0.5]);
    close(lightAt(light, 1).intensity, 2, "brightness from the alpha");
    close(lightAt(light, 2.99).intensity, 3, "held to the cut");
    close(lightAt(light, 3).intensity, 0.5, "cut");
    close(lightAt(light, 3.5).intensity, 1.25, "and on");
  });

  it("an intensity takes the place of the colour's alpha, in a line or a key", () => {
    const [plain, keyed] = [
      lamp("intensity 2", "color 1 1 1 0.5"),
      lamp("key 0 intensity 2 color 1 1 1 0.5", "key 1 color red"),
    ].map((script) => at(infoOf(script).lights ?? [], 0));
    close(plain?.intensity ?? 0, 2, "line");
    assert.equal(plain?.stage, undefined);
    close(lightAt(keyed as ScriptLight, 0).intensity, 2, "key");
  });

  it("a spotlight aims at its target from its position, as it moves", () => {
    const built = model(lamp("position 0 5 0", 'target "box"', "spread 0.1"));
    const light = at(sceneInfoOf(built).lights ?? [], 0);
    assert.equal(light.kind, "spot");
    seekPose(built, 2);
    const now = lightAt(light, 2);
    closeTriple(now.look, { x: 2, y: 0, z: 0 }, "look");
    const way = aimOf(now) as Triple;
    const expected = new THREE.Vector3(2, -5, 0).normalize();
    closeTriple(way, expected, "aim", 1e-9);
    // A point to aim at, with no keys, is a spotlight that stays.
    const still = at(
      infoOf(lamp("position 0 5 0", "target 0 0 0")).lights ?? [],
      0,
    );
    assert.equal(still.kind, "spot");
    assert.equal(still.stage, undefined);
    closeTriple(still.direction, { x: 0, y: -1, z: 0 }, "down");
  });

  it("a target without a position is said and not used", () => {
    const info = infoOf(lamp('target "box"', "color 0.5"));
    assert.equal(at(info.lights ?? [], 0).kind, "ambient");
    assert.ok(
      info.warnings.some((warning) =>
        warning.includes("a light aims at one from its `position`"),
      ),
    );
  });

  it("are brought to a time by the viewers' lights, and no light else", () => {
    const built = model(
      lamp(
        "position 0 5 0",
        'target "box"',
        "key 0 color 1 0 0",
        "key 4 color 0 0 1 2",
      ),
    );
    const scene = new THREE.Scene();
    // (The part of a renderer the lights set: no context is needed here.)
    const renderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      shadowMap: { enabled: false },
    } as unknown as THREE.WebGLRenderer;
    const lighting = createViewerLighting(scene, renderer, {
      makeEnvironment: () => ({ texture: new THREE.Texture(), dispose() {} }),
    });
    lighting.setScript(sceneInfoOf(built).lights ?? null);
    const spot = scene.children.find(
      (one) => one.name === SCRIPT_LIGHT_NAME,
    ) as THREE.SpotLight;
    assert.ok(spot.isSpotLight);
    seekPose(built, 2);
    lighting.setTime(2);
    close(spot.color.r, 0.5, "red");
    close(spot.color.b, 0.5, "blue");
    close(spot.intensity, SCRIPT_LIGHT_INTENSITY * 1.5, "brightness");
    closeTriple(
      spot.target.position,
      new THREE.Vector3(2, -5, 0).normalize().add(new THREE.Vector3(0, 5, 0)),
      "aimed at the box",
      1e-9,
    );
    // `update()` (the shadow's) leaves them where they are.
    seekPose(built, 4);
    lighting.update();
    close(spot.color.r, 0.5, "kept");
    // A light with no keys is not touched by a time.
    const plain = new THREE.Scene();
    const still = createViewerLighting(plain, renderer);
    still.setScript(
      infoOf(lamp("position 0 5 0", "color 1 0 0")).lights ?? null,
    );
    const point = plain.children.find(
      (one) => one.name === SCRIPT_LIGHT_NAME,
    ) as THREE.PointLight;
    point.color.setRGB(0, 1, 0);
    still.setTime(3);
    assert.equal(point.color.g, 1);
    still.dispose();
    lighting.dispose();
  });

  it("both viewers bring the camera and the lights to each time, and the first", () => {
    const root = join(import.meta.dirname, "..");
    for (const file of [
      join(root, "src", "vue", "View.vue"),
      join(root, "..", "shapescript-mcp", "src", "view", "stage.ts"),
    ]) {
      const source = readFileSync(file, "utf8");
      const listened =
        /listen\(\(\) => \{\s+lighting\??\.setTime\((\w+)\??\.time[^)]*\);\s+(viewerCamera\?|view)\.setTime\(\1\??\.time[^)]*\);\s+\}\);/.exec(
          source,
        );
      assert.ok(listened, `${file} tells them of each change of time`);
      assert.match(source, /\n\s+lighting\??\.setTime\(\w+\?\.time \?\? 0\);/);
      assert.match(
        source,
        /\n\s+(viewerCamera\?|view)\.setTime\(\w+\?\.time \?\? 0\);/,
      );
    }
  });
});

/** A viewer's camera and controls as both viewers make them. */
function viewer() {
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera);
  controls.enableDamping = true;
  const view = createViewerCamera(camera, controls);
  view.resize(800, 480);
  return { camera, controls, view };
}

describe("the viewers' camera", () => {
  const script = shot(
    'target "box"',
    "key 0 position 0 2 6 fov 0.3",
    "key 4 position 4 2 6 fov 0.1",
  );

  it("goes where the script has it at the playback's time", () => {
    const built = model(script);
    const info = sceneInfoOf(built);
    const { camera, controls, view } = viewer();
    view.setScript(info.camera ?? null);
    view.setSubject(built);
    for (const time of [0, 1, 3]) {
      seekPose(built, time);
      view.setTime(time);
      closeTriple(camera.position, { x: time, y: 2, z: 6 }, `at ${time}`, 1e-9);
      closeTriple(
        controls.target,
        { x: time, y: 0, z: 0 },
        `looks at the box at ${time}`,
        1e-6,
      );
      close(camera.fov, 54 - (36 * time) / 4, `zoom at ${time}`);
    }
    assert.ok(view.following, "the camera is the script's, still");
  });

  it("stays where the user turned it, until Reset, which goes to the time", () => {
    const built = model(script);
    const { camera, controls, view } = viewer();
    view.setScript(sceneInfoOf(built).camera ?? null);
    view.setSubject(built);
    view.setTime(1);
    // The user turns it.
    camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
    controls.update();
    assert.equal(view.following, false);
    const left = camera.position.clone();
    seekPose(built, 3);
    view.setTime(3);
    assert.ok(camera.position.equals(left), "the user's camera stays");
    view.reset();
    closeTriple(
      camera.position,
      { x: 3, y: 2, z: 6 },
      "reset to the script at 3",
      1e-9,
    );
    assert.ok(view.following);
  });

  it("gives way to a host's viewpoint, and leaves a camera with no keys be", () => {
    const built = model(script);
    const { camera, view } = viewer();
    view.setScript(sceneInfoOf(built).camera ?? null);
    view.setHome({
      position: { x: 9, y: 9, z: 9 },
      target: { x: 0, y: 0, z: 0 },
    });
    view.setTime(2);
    closeTriple(camera.position, { x: 9, y: 9, z: 9 }, "the host's", 1e-9);
    assert.equal(camera.fov, VIEWER_FOV);
    // A camera without keys is where it always was, whatever the time.
    const still = viewer();
    still.view.setScript(cameraOf("cube\ncamera {\n    position 0 0 5\n}"));
    const before = still.camera.position.clone();
    still.view.setTime(3);
    assert.ok(still.camera.position.equals(before));
  });
});

describe("what the stage leaves alone", () => {
  it("the model and its exports", async () => {
    const plain = `${MOVER}\nsphere { position 0 2 0 }`;
    const staged = `${plain}\ncamera {\n    key 0 position 0 1 5 target "box"\n    key 3 cut position 1 1 5\n}\nlight {\n    position 0 4 0\n    target "box"\n    key 0 color red\n    key 2 color blue\n}`;
    for (const time of [0, 1.5]) {
      const [one, other] = await Promise.all([
        shapeScriptToStl(plain, { time }),
        shapeScriptToStl(staged, { time }),
      ]);
      assert.deepEqual(
        Buffer.from(other),
        Buffer.from(one),
        `the STL at ${time}`,
      );
    }
    assert.equal(
      animationOf(model(staged))?.duration,
      4,
      "the timeline is the model's",
    );
  });

  it("a camera and lights without keys, as every sample had them", () => {
    for (const sample of samples) {
      const { script } = sample.args as { script: string };
      const info = infoOf(script);
      // The samples written to show a stage that moves (phases 19 to 22).
      if (["Stage", "Formation", "Anime", "Dialogue"].includes(sample.name))
        continue;
      assert.equal(info.camera?.stage, undefined, sample.name);
      for (const light of info.lights ?? [])
        assert.equal(light.stage, undefined, sample.name);
      assert.equal(describeStage(info), "", sample.name);
    }
  });

  it("`name` on a rig, a skeleton and an animate is the group's", () => {
    const built = model(
      `rig robot {\n    name "tin"\n}\nskeleton {\n    name "bones"\n    bone "a" { position 0 1 0 }\n}\nanimate {\n    name "mover"\n    key 0 position 0\n    key 1 position 1\n    cube\n}`,
    );
    for (const name of ["tin", "bones", "mover"])
      assert.ok(built.getObjectByName(name), name);
  });
});

describe("channels", () => {
  it("are read from the key before, and a NaN time is the first key's", () => {
    const channel: StageChannel = {
      times: [1, 2],
      cuts: [false, false],
      values: [[0], [10]],
    };
    assert.deepEqual(channelAt(channel, 0, "linear"), [0]);
    assert.deepEqual(channelAt(channel, Number.NaN, "linear"), [0]);
    assert.deepEqual(channelAt(channel, 1.5, "linear"), [5]);
    assert.deepEqual(channelAt(channel, 9, "linear"), [10]);
  });
});

describe("the sample and what is said of it", () => {
  const sample = samples.find((one) => one.name === "Stage")?.args as {
    script: string;
  };

  it("is built without a warning, and goes round without a seam", () => {
    const built = model(sample.script);
    const info = sceneInfoOf(built);
    assert.deepEqual(info.warnings, []);
    const duration = animationOf(built)?.duration ?? 0;
    close(duration, 15, "eight bars at 128");
    const camera = info.camera as ScriptCamera;
    assert.equal(camera.stage?.cutCount, 3);
    seekPose(built, 0);
    const start = cameraAt(camera, 0);
    seekPose(built, duration);
    const end = cameraAt(camera, duration);
    closeTriple(end.position, start.position as Triple, "position", 1e-9);
    closeTriple(end.look, start.look as Triple, "look", 1e-9);
    close(end.fov ?? 0, start.fov ?? 0, "fov");
    for (const light of info.lights ?? []) {
      const [one, other] = [lightAt(light, 0), lightAt(light, duration)];
      assert.deepEqual(other.color, one.color);
      close(other.intensity, one.intensity, "brightness");
    }
    assert.match(
      describeStage(info),
      /^Stage: the camera moves: 9 keys to 15 s \(3 cuts\), curve, following "lead", "lead\/head", "partner"\. 3 lights move: /,
    );
  });

  it("README's and the language description's examples are read as said", () => {
    const readme = readFileSync(
      join(import.meta.dirname, "..", "README.md"),
      "utf8",
    );
    const section = readme.slice(
      readme.indexOf("### A camera and lights that move"),
    );
    const example = /```\n([\s\S]*?)```/.exec(section)?.[1] ?? "";
    assert.ok(example.includes("key bar"), "README has the example");
    const info = infoOf(example);
    assert.deepEqual(info.warnings, []);
    assert.ok(info.camera?.stage);
    assert.ok((info.lights ?? []).some((light) => light.stage));
    const said = TOOL_DEFINITION.description ?? "";
    const line = /Example: (camera \{[^}]*\})/.exec(
      JSON.stringify(TOOL_DEFINITION),
    )?.[1];
    assert.ok(line ?? said, "the description has its example");
    const camera = (line ?? "")
      .replaceAll(" / ", "\n")
      .replace("{ ", "{\n")
      .replace(" }", "\n}");
    const lead = `rig humanoid {\n    name "lead"\n    clip walk\n}\n${camera.replaceAll('\\"', '"')}`;
    const read = infoOf(lead);
    assert.deepEqual(
      read.warnings.filter(
        (warning) => !warning.includes("after the motion ends"),
      ),
      [],
    );
    assert.equal(read.camera?.stage?.cutCount, 1);
  });
});

it("fits a named pair, moves closer and cuts back for a portrait frame", () => {
  const camera = cameraOf(`camera {
 shot "pair" frame "a" "b"
 shot "solo" frame "a" fill 0.9
 key 0 shot "pair"
 key 2 shot "solo"
 key 3 cut shot "pair"
 }
 cube {
 name "a"
 position -2 0 0
 }
 cube {
 name "b"
 position 2 0 0
 }`);
  close(cameraAt(camera, 0).look?.x ?? NaN, 0);
  close(cameraAt(camera, 1).look?.x ?? NaN, -1);
  close(cameraAt(camera, 2.99).look?.x ?? NaN, -2);
  close(cameraAt(camera, 3).look?.x ?? NaN, 0);
  assert.ok(
    (cameraAt(camera, 0, 0.5).position?.z ?? NaN) >
      (cameraAt(camera, 0, 2).position?.z ?? NaN),
  );
  assert.ok(
    (cameraAt(camera, 0).position?.z ?? NaN) >
      (cameraAt(camera, 2).position?.z ?? NaN),
  );
});

it("only warns when a zero key overrides a conflicting explicit value", () => {
  assert.deepEqual(
    infoOf(
      shot(
        "position 0 1.5 3.4",
        "key 0 position 0 1.5 3.4 target 0 1 0",
        "key 1 position 0 1 3",
      ),
    ).warnings,
    [],
  );
  for (const color of ["0.44", "#a6ddff"])
    assert.deepEqual(
      infoOf(lamp("color " + color, "key 0 intensity 0", "key 1 intensity 0.5"))
        .warnings,
      [],
    );
  assert.match(
    infoOf(
      lamp("intensity 1", "key 0 intensity 0", "key 1 intensity 0.5"),
    ).warnings.join(" "),
    /intensity/,
  );
});
