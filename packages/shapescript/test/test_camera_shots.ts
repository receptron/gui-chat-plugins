// Named camera shots (`src/movie/cameraShots.ts`): the library (list, search,
// get), the check of a shot's options, that what a shot writes is a `camera`
// block the parser reads key for key and the converter takes without a
// warning, and that the viewers' camera, played through it, moves as the
// shot's name says: round a circle, along a line, up, sideways, in with the
// angle widening to hold the subject's size, and through a path's points.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { parseShapeScript } from "../src/shapescript/parser";
import type { CameraNode, SceneNode } from "../src/shapescript/types";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { MAX_STAGE_KEYS, STAGE_EASES } from "../src/shapescript/stage";
import { seekPose } from "../src/shapescript/pose";
import { createViewerCamera } from "../src/display/camera";
import { VIEWER_FOV } from "../src/display/lighting";
import * as core from "../src/core/index";
import {
  CAMERA_SHOT_NAMES,
  CameraShotError,
  DEFAULT_CAMERA_SHOT_FOV,
  MAX_CAMERA_SHOT_KEYS,
  cameraSequence,
  cameraShot,
  cameraShotKeyLine,
  getCameraShot,
  listCameraShots,
  searchCameraShots,
  validateCameraSequence,
  validateCameraShot,
  type CameraShotName,
  type CameraShotScript,
} from "../src/movie/cameraShots";

/** A box named "lead" that moves from x 0 to x 6 over 60 seconds: something
 *  for the keys to play on, and for a `target "lead"` to follow. */
const MOVER = `animate {
    name "lead"
    key 0 position 0 0 0
    key 60 position 6 0 0
    cube { size 0.5 }
}`;
const withModel = (block: string): string => `${MOVER}\n${block}`;

const cameraNode = (script: string): CameraNode => {
  const found = parseShapeScript(script).find(
    (node: SceneNode): node is CameraNode => node.type === "camera",
  );
  assert.ok(found, "the script has a camera block");
  return found;
};

/** The viewers' own camera, playing a script: where it is at a time. */
function play(script: string, aspect = 16 / 9) {
  const built = astToThreeJS(parseShapeScript(script));
  const info = sceneInfoOf(built);
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera);
  const view = createViewerCamera(camera, controls);
  view.resize(1600 * aspect, 1600);
  view.setScript(info.camera ?? null);
  view.setSubject(built);
  return {
    info,
    camera,
    /** The camera at `time`, aimed as the controls aim it. */
    at(time: number) {
      seekPose(built, time);
      view.setTime(time);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
      return {
        position: camera.position.clone(),
        target: controls.target.clone(),
        fov: camera.fov,
        forward: camera.getWorldDirection(new THREE.Vector3()),
        /** Where a point of the scene is in the picture: -1 to 1 each way. */
        seen: (x: number, y: number, z: number) =>
          new THREE.Vector3(x, y, z).project(camera),
      };
    },
  };
}
const playShot = (shot: CameraShotScript) => play(withModel(shot.script));

const close = (
  actual: number,
  expected: number,
  what: string,
  within = 1e-6,
): void =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${what}: ${actual}, not ${expected} (within ${within})`,
  );
const closePoint = (
  actual: THREE.Vector3,
  expected: readonly [number, number, number],
  what: string,
  within = 1e-6,
): void =>
  (["x", "y", "z"] as const).forEach((axis, index) =>
    close(actual[axis], expected[index] ?? 0, `${what}.${axis}`, within),
  );
const smoothstep = (u: number): number => u * u * (3 - 2 * u);
const issuesOf = (make: () => unknown): readonly string[] => {
  try {
    make();
  } catch (error) {
    assert.ok(error instanceof CameraShotError, String(error));
    assert.equal(error.message, error.issues.join("\n"));
    return error.issues;
  }
  return assert.fail("it should have thrown a CameraShotError");
};

/** One of each shot, with nothing but what it needs. */
const EACH: Record<CameraShotName, () => CameraShotScript> = {
  orbit: () => cameraShot("orbit"),
  "dolly-in": () => cameraShot("dolly-in"),
  "dolly-out": () => cameraShot("dolly-out"),
  crane: () => cameraShot("crane"),
  truck: () => cameraShot("truck"),
  "dolly-zoom": () => cameraShot("dolly-zoom"),
  path: () =>
    cameraShot("path", {
      points: [
        [0, 1, 6],
        [4, 2, 2],
        [3, 3, -4],
      ],
    }),
};

describe("the camera shot library", () => {
  it("lists every preset, with what each takes", () => {
    const all = listCameraShots();
    assert.deepEqual(
      all.map((preset) => preset.name),
      [...CAMERA_SHOT_NAMES],
    );
    assert.deepEqual(
      [...CAMERA_SHOT_NAMES],
      [
        "orbit",
        "dolly-in",
        "dolly-out",
        "crane",
        "truck",
        "dolly-zoom",
        "path",
      ],
    );
    for (const preset of all) {
      assert.ok(preset.title && preset.description.length > 40, preset.name);
      assert.ok(preset.tags.length > 0 && preset.aliases.length > 0);
      assert.ok((STAGE_EASES as readonly string[]).includes(preset.ease));
      const names = preset.params.map((param) => param.name);
      assert.equal(new Set(names).size, names.length, "each option once");
      for (const common of [
        "target",
        "origin",
        "start",
        "duration",
        "fov",
        "unit",
      ])
        assert.ok(names.includes(common), `${preset.name} takes ${common}`);
      for (const param of preset.params)
        assert.ok(
          param.description.length > 10,
          `${preset.name}.${param.name}`,
        );
    }
    assert.equal(MAX_CAMERA_SHOT_KEYS, MAX_STAGE_KEYS);
  });

  it("gives a copy: a caller's change is not the library's", () => {
    const first = getCameraShot("orbit");
    assert.ok(first);
    (first.tags as string[]).push("mine");
    (first.params[0] as { default?: unknown }).default = 99;
    assert.ok(!getCameraShot("orbit")?.tags.includes("mine"));
    assert.equal(getCameraShot("orbit")?.params[0]?.default, 5);
    assert.equal(cameraShot("orbit").keys[0]?.position[2], 5);
  });

  it("gets a preset by its name or an alias, however it is written", () => {
    for (const name of CAMERA_SHOT_NAMES)
      assert.equal(getCameraShot(name)?.name, name);
    assert.equal(getCameraShot("Dolly In")?.name, "dolly-in");
    assert.equal(getCameraShot("dolly_zoom")?.name, "dolly-zoom");
    assert.equal(getCameraShot("dollyOut")?.name, "dolly-out");
    assert.equal(getCameraShot(" VERTIGO ")?.name, "dolly-zoom");
    assert.equal(getCameraShot("turntable")?.name, "orbit");
    assert.equal(getCameraShot("jib")?.name, "crane");
    assert.equal(getCameraShot("spline")?.name, "path");
    assert.equal(getCameraShot("tracking")?.name, "truck");
    assert.equal(getCameraShot("steadicam"), undefined);
    assert.equal(getCameraShot(""), undefined);
  });

  it("searches names, aliases, tags and descriptions, best first", () => {
    const names = (query: string): string[] =>
      searchCameraShots(query).map((preset) => preset.name);
    assert.deepEqual(names(""), [...CAMERA_SHOT_NAMES]);
    assert.deepEqual(names("   "), [...CAMERA_SHOT_NAMES]);
    assert.deepEqual(names("vertigo"), ["dolly-zoom"]);
    // A name before the others that share a word of it.
    assert.deepEqual(names("dolly"), ["dolly-in", "dolly-out", "dolly-zoom"]);
    assert.equal(names("dolly zoom")[0], "dolly-zoom");
    assert.equal(names("Push In")[0], "dolly-in");
    assert.deepEqual(names("sideways"), ["truck"]);
    assert.deepEqual(names("spline"), ["path"]);
    assert.equal(names("around")[0], "orbit");
    // Every word must be found.
    assert.deepEqual(names("dolly sideways"), []);
    assert.deepEqual(names("helicopter"), []);
    // A tag several share, in the library's order.
    assert.deepEqual(names("smooth"), [
      "dolly-in",
      "dolly-out",
      "crane",
      "truck",
      "path",
    ]);
    // A word of a description alone still finds it, after the others.
    assert.ok(names("establishing").includes("crane"));
    assert.deepEqual(names("past"), ["truck"]);
    assert.deepEqual(names("background"), ["dolly-zoom"]);
  });

  it("is exported from the core entry", () => {
    assert.equal(core.cameraShot, cameraShot);
    assert.equal(core.cameraSequence, cameraSequence);
    assert.equal(core.listCameraShots, listCameraShots);
    assert.equal(core.searchCameraShots, searchCameraShots);
    assert.equal(core.getCameraShot, getCameraShot);
    assert.equal(core.validateCameraShot, validateCameraShot);
    assert.equal(core.validateCameraSequence, validateCameraSequence);
    assert.equal(core.cameraShotKeyLine, cameraShotKeyLine);
    assert.equal(core.CameraShotError, CameraShotError);
    assert.equal(core.CAMERA_SHOT_NAMES, CAMERA_SHOT_NAMES);
  });

  it("imports nothing: it runs wherever a script is written", () => {
    const source = readFileSync(
      join(import.meta.dirname, "../src/movie/cameraShots.ts"),
      "utf8",
    );
    assert.doesNotMatch(source, /^\s*import\s/m);
    assert.doesNotMatch(source, /\b(document|window|process|require)\b\s*[.(]/);
  });
});

describe("what a camera shot writes", () => {
  for (const name of CAMERA_SHOT_NAMES)
    it(`"${name}" is a camera block the parser reads key for key`, () => {
      const shot = EACH[name]();
      assert.deepEqual(shot.shots, [name]);
      assert.equal(shot.ease, getCameraShot(name)?.ease);
      assert.equal(
        shot.script,
        `camera {\n${shot.lines.map((line) => `    ${line}\n`).join("")}}`,
      );
      assert.equal(shot.lines[0], `ease ${shot.ease}`);
      assert.equal(shot.lines.length, shot.keys.length + 1);

      const node = cameraNode(shot.script);
      assert.equal(node.unread, undefined, "the parser read the block");
      const [ease, ...keys] = node.fields;
      assert.deepEqual(ease, {
        name: "ease",
        value: { type: "string", value: shot.ease },
      });
      assert.equal(keys.length, shot.keys.length);
      keys.forEach((field, index) => {
        const key = shot.keys[index];
        assert.ok(key && field.key, `key ${index}`);
        assert.equal(field.name, "key");
        assert.equal(field.key.unit, undefined);
        assert.equal(field.key.cut, undefined);
        assert.equal(field.key.line, index + 3);
        assert.deepEqual(
          field.key.fields.map((one) => one.name),
          key.fov === undefined
            ? ["position", "target"]
            : ["position", "target", "fov"],
        );
      });

      // The converter makes of it the keys the shot says it wrote.
      const { info } = playShot(shot);
      assert.deepEqual(info.warnings, []);
      const stage = info.camera?.stage;
      assert.ok(stage, "the camera moves");
      assert.equal(stage.ease, shot.ease);
      assert.equal(stage.keys, shot.keys.length);
      assert.equal(stage.cutCount, 0);
      assert.equal(stage.end, shot.end);
      assert.deepEqual(
        stage.position?.times,
        shot.keys.map((key) => key.time),
      );
      assert.deepEqual(
        stage.position?.values,
        shot.keys.map((key) => [...key.position]),
      );
      assert.deepEqual(
        stage.look?.values,
        shot.keys.map((key) => [...(key.target as readonly number[])]),
      );
      assert.deepEqual(
        stage.fov?.values,
        shot.keys[0]?.fov === undefined
          ? undefined
          : shot.keys.map((key) => [(key.fov ?? 0) * 180]),
      );
      assert.equal(shot.start, 0);
      assert.equal(shot.end, 4);
    });

  it("writes numbers the parser reads back: negative, small, and no -0", () => {
    const shot = cameraShot("orbit", {
      origin: [-1.23456789, 0, 1e-9],
      target: [-0.00001, -2, 3],
      radius: 2,
      height: -0.5,
      angle: 1,
      sweep: -1,
      steps: 1,
      start: 0.33333333,
      duration: 1 / 3,
      fov: 0.123456,
    });
    assert.deepEqual(shot.lines, [
      "ease curve",
      "key 0.3333 position -1.2346 -0.5 -2 target 0 -2 3 fov 0.1235",
      "key 0.5 position 0.7654 -0.5 0 target 0 -2 3 fov 0.1235",
      "key 0.6667 position -1.2346 -0.5 2 target 0 -2 3 fov 0.1235",
    ]);
    for (const line of shot.lines)
      assert.doesNotMatch(line, /-0( |$)|e[-+]?\d/);
    const stage = playShot(shot).info.camera?.stage;
    assert.deepEqual(stage?.position?.values, [
      [-1.2346, -0.5, -2],
      [0.7654, -0.5, 0],
      [-1.2346, -0.5, 2],
    ]);
    assert.deepEqual(stage?.look?.values[0], [0, -2, 3]);
    assert.equal(shot.keys[1]?.time, 0.5);
  });

  it("counts in the jingle's beats or bars where asked", () => {
    const shot = cameraShot("crane", { unit: "bar", start: 2, duration: 2 });
    assert.equal(shot.unit, "bar");
    assert.deepEqual(shot.lines.slice(1), [
      "key bar 2 position 0 0.5 6 target 0 0 0",
      "key bar 4 position 0 4 6 target 0 0 0",
    ]);
    const node = cameraNode(shot.script);
    assert.deepEqual(
      node.fields.slice(1).map((field) => field.key?.unit),
      ["bar", "bar"],
    );
    // Without a jingle a bar is four beats at 120 a minute: 2 s.
    const { info } = playShot(shot);
    assert.deepEqual(info.warnings, []);
    assert.deepEqual(info.camera?.stage?.position?.times, [4, 8]);
    assert.match(
      cameraShot("truck", { unit: "beat" }).lines[2] ?? "",
      /^key beat 4 position /,
    );
  });

  it("names a part of the model to look at, which is then followed", () => {
    const shot = cameraShot("dolly-in", {
      target: "lead",
      origin: [0, 0.5, 0],
      elevation: 0,
      duration: 10,
    });
    assert.equal(
      shot.lines[1],
      'key 0 position 0 0.5 8 target "lead" fov 0.3333'.replace(
        " fov 0.3333",
        "",
      ),
    );
    const played = playShot(shot);
    assert.deepEqual(played.info.warnings, []);
    assert.deepEqual(played.info.camera?.stage?.follows, ["lead"]);
    // The box is at x = time / 10.
    closePoint(played.at(5).target, [0.5, 0, 0], "the box at 5 s");
    closePoint(played.at(10).target, [1, 0, 0], "the box at 10 s");
    closePoint(played.at(10).position, [0, 0.5, 3], "the camera at 10 s");
  });

  it("writes one key line as the parser reads it", () => {
    assert.equal(
      cameraShotKeyLine({ time: 1.5, position: [1, 2, 3], target: [0, 0, 0] }),
      "key 1.5 position 1 2 3 target 0 0 0",
    );
    assert.equal(
      cameraShotKeyLine(
        {
          time: 2,
          cut: true,
          position: [-1, 0.25, 3],
          target: "lead/head",
          fov: 0.2,
        },
        "beat",
      ),
      'key beat 2 cut position -1 0.25 3 target "lead/head" fov 0.2',
    );
  });
});

describe("the viewers' camera, played through a shot", () => {
  it("orbit: goes round a level circle at an even pace, looking in", () => {
    const origin = [1, 0.5, -2] as const;
    const options = {
      origin,
      target: [1, 1, -2] as const,
      radius: 4,
      height: 2,
      angle: 0.25,
      sweep: 2,
      duration: 8,
      fov: 0.2,
    };
    const shot = cameraShot("orbit", options);
    assert.equal(shot.keys.length, 19, "every 22.5°, and two by the ends");
    const played = playShot(shot);
    for (let time = 0; time <= 8; time += 0.125) {
      const { position, target, forward, fov } = played.at(time);
      const [dx, dz] = [position.x - origin[0], position.z - origin[2]];
      close(Math.hypot(dx, dz), 4, `radius at ${time}`, 0.004 * 4);
      close(position.y, 2.5, `height at ${time}`, 1e-9);
      // 0 is in front (+Z) and 0.5 to the right (+X).
      const turned = Math.atan2(dx, dz) / Math.PI;
      const expected = 0.25 + (2 * time) / 8;
      const off = ((((turned - expected) % 2) + 3) % 2) - 1;
      close(off, 0, `angle at ${time}`, 0.004);
      closePoint(target, [1, 1, -2], `target at ${time}`);
      const toward = target.clone().sub(position).normalize();
      close(forward.dot(toward), 1, `looks at its target at ${time}`, 1e-9);
      close(fov, 36, `fov at ${time}`, 1e-9);
      // What it looks at is in the middle of the picture.
      const middle = played.at(time).seen(1, 1, -2);
      close(Math.hypot(middle.x, middle.y), 0, `centred at ${time}`, 1e-9);
    }
    // To the right first; the other way with a negative sweep.
    const quarter = played.at(1).position;
    assert.ok(quarter.x - origin[0] > 2.8 && quarter.z - origin[2] < 0.1);
    const back = playShot(cameraShot("orbit", { sweep: -1, duration: 4 }));
    closePoint(
      back.at(2).position,
      [-5, 1.5, 0],
      "half way, to the left",
      1e-3,
    );
    closePoint(back.at(4).position, [0, 1.5, -5], "behind at the end", 1e-3);
    // `steps` says how many keys.
    assert.equal(cameraShot("orbit", { steps: 40 }).keys.length, 43);
    assert.equal(cameraShot("orbit", { sweep: 0.1 }).keys.length, 5);
    assert.deepEqual(
      cameraShot("orbit", { steps: 4, duration: 8 }).keys.map(
        (key) => key.time,
      ),
      [0, 1, 2, 4, 6, 7, 8],
    );
  });

  it("dolly in and out: along the line to the target, easing at both ends", () => {
    const inward = cameraShot("dolly-in", {
      target: [0, 1, 0],
      distance: 10,
      toDistance: 2,
      angle: 0.5,
      elevation: 0.25,
      duration: 4,
    });
    assert.equal(inward.keys.length, 2);
    assert.equal(inward.keys[0]?.fov, undefined, "no fov unless asked");
    const played = playShot(inward);
    const way = new THREE.Vector3(Math.SQRT1_2, Math.SQRT1_2, 0);
    let before = Infinity;
    let size = 0;
    for (let time = 0; time <= 4; time += 0.25) {
      const { position, forward, fov, seen } = played.at(time);
      const distance = 10 - 8 * smoothstep(time / 4);
      closePoint(
        position,
        [way.x * distance, 1 + way.y * distance, 0],
        `at ${time}`,
        1e-3,
      );
      close(forward.dot(way), -1, `looks down the line at ${time}`, 1e-9);
      close(fov, 60, "the viewer's angle for a camera with no fov", 1e-9);
      assert.ok(distance <= before, "never backs away");
      before = distance;
      // The subject grows in the picture as the camera nears it.
      const tall = Math.abs(seen(0, 1, 0.5).x - seen(0, 1, -0.5).x);
      assert.ok(tall >= size, `the subject grows at ${time}`);
      size = tall;
    }
    // It eases: it has gone a little way a quarter in, and half way at half.
    close(
      played.at(1).position.x,
      way.x * (10 - 8 * 0.15625),
      "a quarter in",
      1e-3,
    );
    closePoint(
      played.at(9).position,
      [way.x * 2, 1 + way.y * 2, 0],
      "after",
      1e-3,
    );

    const outward = playShot(cameraShot("dolly-out", { elevation: 0 }));
    closePoint(outward.at(0).position, [0, 0, 3], "out: starts near");
    closePoint(outward.at(2).position, [0, 0, 5.5], "out: half way");
    closePoint(outward.at(4).position, [0, 0, 8], "out: ends far");
    // The default stands a little above level: 9°.
    const lifted = cameraShot("dolly-out").keys[0]?.position ?? [0, 0, 0];
    close(lifted[1], 3 * Math.sin(0.05 * Math.PI), "default elevation", 1e-4);
    close(Math.hypot(...lifted), 3, "at its distance", 1e-4);
  });

  it("crane: rises straight up, looking at its target all the way", () => {
    const played = playShot(
      cameraShot("crane", {
        target: [0, 1, 0],
        distance: 5,
        angle: 1.5,
        height: 0,
        toHeight: 6,
        duration: 6,
      }),
    );
    let pitch = Infinity;
    for (let time = 0; time <= 6; time += 0.5) {
      const { position, target, forward } = played.at(time);
      closePoint(
        position,
        [-5, 1 + 6 * smoothstep(time / 6), 0],
        `at ${time}`,
        1e-3,
      );
      closePoint(target, [0, 1, 0], `target at ${time}`);
      assert.ok(forward.y <= pitch + 1e-12, `tilts down as it rises (${time})`);
      pitch = forward.y;
    }
    close(played.at(0).forward.y, 0, "level at the start", 1e-9);
    // Down as well as up.
    const sinking = playShot(cameraShot("crane", { height: 4, toHeight: 0.5 }));
    closePoint(sinking.at(4).position, [0, 0.5, 6], "sunk");
  });

  it("truck: slides sideways with what it looks at, never turning", () => {
    const played = playShot(
      cameraShot("truck", {
        target: [0, 1, 0],
        distance: 6,
        height: 0,
        travel: 8,
        duration: 4,
      }),
    );
    for (let time = 0; time <= 4; time += 0.5) {
      const { position, target, forward } = played.at(time);
      const along = (smoothstep(time / 4) - 0.5) * 8;
      closePoint(position, [along, 1, 6], `at ${time}`, 1e-3);
      closePoint(target, [along, 1, 0], `target at ${time}`, 1e-3);
      closePoint(forward, [0, 0, -1], `looks the same way at ${time}`, 1e-9);
    }
    // Its own right, from wherever it stands: from the right (+X) that is -Z.
    const side = playShot(cameraShot("truck", { angle: 0.5, height: 0 }));
    closePoint(side.at(0).position, [6, 0, 2], "from the right: starts");
    closePoint(side.at(4).position, [6, 0, -2], "from the right: ends");
    closePoint(side.at(4).target, [0, 0, -2], "from the right: looks");
    // To its left with a negative travel.
    const left = playShot(cameraShot("truck", { travel: -4 }));
    closePoint(left.at(4).position, [-2, 1, 6], "to the left");
    // A named target is looked at as the camera slides past.
    const named = cameraShot("truck", { target: "lead" });
    assert.match(named.lines[1] ?? "", /^key 0 position -2 1 6 target "lead"$/);
    const past = playShot(named);
    closePoint(past.at(4).target, [0.4, 0, 0], "the box at 4 s");
    assert.ok(past.at(4).forward.x < -0.2, "turned back to look at it");
  });

  it("dolly zoom: holds the subject's size while the background changes", () => {
    const shot = cameraShot("dolly-zoom", {
      distance: 10,
      toDistance: 2.5,
      elevation: 0,
      fov: 0.1,
      duration: 4,
    });
    assert.equal(shot.ease, "linear");
    assert.equal(shot.keys.length, 9);
    // The angle at each key is the one that sees the same height there.
    const half = 10 * Math.tan((0.1 * Math.PI) / 2);
    for (const key of shot.keys) {
      const distance = key.position[2];
      close(
        distance * Math.tan(((key.fov ?? 0) * Math.PI) / 2),
        half,
        `the height in sight at ${key.time}`,
        1e-3,
      );
    }
    const played = playShot(shot);
    const first = played.at(0);
    close(first.fov, 18, "starts at its fov", 1e-9);
    const subject = first.seen(0, 0.5, 0).y;
    assert.ok(subject > 0.3, "the subject is well in the picture");
    const backgroundAtFirst = first.seen(0, 0.5, -20).y;
    let background = backgroundAtFirst;
    let angle = first.fov;
    for (let time = 0.125; time <= 4; time += 0.125) {
      const { position, fov, seen } = played.at(time);
      close(position.z, 10 - 7.5 * (time / 4), `distance at ${time}`, 1e-3);
      close(position.x, 0, "on its line", 1e-9);
      // Exact at the keys, and within a few hundredths between them.
      const onKey = Number.isInteger(time * 2);
      close(
        seen(0, 0.5, 0).y,
        subject,
        `the subject's size at ${time}`,
        onKey ? 1e-3 : 0.03 * subject,
      );
      assert.ok(fov > angle, `the angle widens at ${time}`);
      angle = fov;
      const behind = seen(0, 0.5, -20).y;
      assert.ok(behind < background, `the background shrinks at ${time}`);
      background = behind;
    }
    close(
      angle,
      (2 * Math.atan(half / 2.5) * 180) / Math.PI,
      "ends wide",
      0.02,
    );
    assert.ok(background < 0.5 * backgroundAtFirst);
    // Away, with the angle narrowing, is the same shot backwards.
    const away = cameraShot("dolly-zoom", { distance: 3, toDistance: 8 });
    const [start, end] = [away.keys[0], away.keys[away.keys.length - 1]];
    assert.ok(start?.fov === 0.15 && end?.fov && end.fov < 0.06);
    assert.equal(cameraShot("dolly-zoom", { steps: 3 }).keys.length, 4);
  });

  it("path: through every point on a smooth curve, at an even pace", () => {
    const points = [
      [0, 1, 6],
      [3, 1, 6],
      [3, 5, 6],
      [3, 5, -6],
    ] as const;
    // 3, 4 and 12 long: the keys are at 3/19, 7/19 and all of 19 s.
    const shot = cameraShot("path", {
      points,
      target: [0, 0, 0],
      duration: 19,
    });
    assert.equal(shot.ease, "curve");
    assert.deepEqual(
      shot.keys.map((key) => key.time),
      [0, 3, 7, 19],
    );
    const played = playShot(shot);
    points.forEach((point, index) =>
      closePoint(
        played.at(shot.keys[index]?.time ?? 0).position,
        point,
        `through point ${index}`,
      ),
    );
    // No corner at a point in the middle: it leaves as fast as it came.
    const step = 1e-4;
    for (const time of [3, 7]) {
      const [a, b, c] = [time - step, time, time + step].map(
        (each) => played.at(each).position,
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const coming = b.clone().sub(a).divideScalar(step);
      const going = c.clone().sub(b).divideScalar(step);
      assert.ok(
        coming.distanceTo(going) < 1e-2,
        `smooth through the key at ${time}: ${coming.toArray()} / ${going.toArray()}`,
      );
      assert.ok(coming.length() > 0.5, "and it does not stop there");
    }
    // It leaves the straight line between two points to round the corner.
    assert.ok(played.at(5).position.x > 3.05, "rounds the corner");

    // One target for each point: the look moves with the camera.
    const looking = cameraShot("path", {
      points: [
        [0, 1, 5],
        [4, 1, 5],
      ],
      targets: [[0, 1, 0], "lead"],
      duration: 2,
      fov: 0.25,
    });
    assert.deepEqual(looking.lines.slice(1), [
      "key 0 position 0 1 5 target 0 1 0 fov 0.25",
      'key 2 position 4 1 5 target "lead" fov 0.25',
    ]);
    assert.deepEqual(playShot(looking).info.warnings, []);

    // Closed: back to where it began.
    const closed = cameraShot("path", {
      points: [
        [0, 0, 4],
        [4, 0, 0],
        [0, 0, -4],
        [-4, 0, 0],
      ],
      closed: true,
      duration: 8,
    });
    assert.equal(closed.keys.length, 5);
    assert.deepEqual(closed.keys[4]?.position, [0, 0, 4]);
    assert.deepEqual(
      closed.keys.map((key) => key.time),
      [0, 2, 4, 6, 8],
    );
    const round = playShot(closed);
    // (The straight line between the two points is 2.83 from the middle.)
    assert.ok(round.at(3).position.length() > 3.4, "bows out between points");
  });
});

describe("a sequence of camera shots", () => {
  it("cuts from each shot to the next in one block", () => {
    const sequence = cameraSequence(
      [
        { shot: "dolly-in", options: { duration: 2, elevation: 0 } },
        { shot: "crane", options: { duration: 3, angle: 0.5 } },
        { shot: "truck", options: { duration: 1 } },
      ],
      { start: 1 },
    );
    assert.deepEqual(sequence.shots, ["dolly-in", "crane", "truck"]);
    // They agree on their ease, so it is the block's and each has two keys.
    assert.equal(sequence.ease, "smooth");
    assert.deepEqual(sequence.lines, [
      "ease smooth",
      "key 1 position 0 0 8 target 0 0 0",
      "key 3 position 0 0 3 target 0 0 0",
      "key 3 cut position 6 0.5 0 target 0 0 0",
      "key 6 position 6 4 0 target 0 0 0",
      "key 6 cut position -2 1 6 target -2 0 0",
      "key 7 position 2 1 6 target 2 0 0",
    ]);
    assert.equal(sequence.start, 1);
    assert.equal(sequence.end, 7);
    const node = cameraNode(sequence.script);
    assert.deepEqual(
      node.fields.slice(1).map((field) => field.key?.cut === true),
      [false, false, true, false, true, false],
    );
    const played = playShot(sequence);
    assert.deepEqual(played.info.warnings, []);
    assert.equal(played.info.camera?.stage?.cutCount, 2);
    closePoint(played.at(0).position, [0, 0, 8], "before it starts");
    closePoint(played.at(2).position, [0, 0, 5.5], "in the first shot");
    closePoint(played.at(2.999999).position, [0, 0, 3], "to its end", 1e-4);
    closePoint(played.at(3).position, [6, 0.5, 0], "cut to the second");
    closePoint(played.at(4.5).position, [6, 2.25, 0], "in the second");
    closePoint(played.at(6).position, [-2, 1, 6], "cut to the third");
    closePoint(played.at(8).position, [2, 1, 6], "held after the last");
  });

  it("gives shots of different eases one curve, each moving as its own", () => {
    const sequence = cameraSequence([
      { shot: "orbit", options: { sweep: 1, duration: 4, height: 0 } },
      {
        shot: "dolly-in",
        options: { distance: 9, toDistance: 1, duration: 4, elevation: 0 },
      },
      { shot: "dolly-zoom", options: { duration: 2, elevation: 0 } },
    ]);
    assert.equal(sequence.ease, "curve");
    // 11 of the orbit, 9 that carry the dolly's ease, 9 of the zoom.
    assert.equal(sequence.keys.length, 29);
    assert.deepEqual(
      sequence.keys.flatMap((key, index) => (key.cut ? [index] : [])),
      [11, 20],
    );
    // A fov in one shot is a fov in all: 60° where a shot names none.
    assert.equal(
      sequence.keys[0]?.fov,
      Number(DEFAULT_CAMERA_SHOT_FOV.toFixed(4)),
    );
    assert.ok(sequence.keys.every((key) => key.fov !== undefined));
    const played = playShot(sequence);
    assert.deepEqual(played.info.warnings, []);
    for (let time = 0; time < 4; time += 0.25) {
      const { position, fov } = played.at(time);
      close(position.length(), 5, `the orbit's radius at ${time}`, 0.02);
      close(fov, 60, `the orbit's fov at ${time}`, 1e-2);
    }
    // The dolly still eases out of its start and into its end.
    closePoint(played.at(7.999).position, [0, 0, 1], "the dolly's end", 0.01);
    for (let time = 4; time < 8; time += 0.25)
      closePoint(
        played.at(time).position,
        [0, 0, 9 - 8 * smoothstep((time - 4) / 4)],
        `the dolly at ${time}`,
        0.05,
      );
    close(played.at(8).fov, 27, "cut to the zoom's angle", 1e-2);
    closePoint(played.at(8).position, [0, 0, 8], "and to its start");
    closePoint(played.at(10).position, [0, 0, 3], "the zoom's end", 1e-3);
  });

  it("says what is wrong, with the number of the shot", () => {
    assert.deepEqual(validateCameraSequence([{ shot: "orbit" }]), []);
    const issues = validateCameraSequence(
      [
        { shot: "orbit", options: { start: 2 } },
        { shot: "zoom" },
        { shot: "crane", options: { unit: "bar", distance: 0 } },
      ],
      { start: -1, unit: "frames" },
    );
    assert.equal(issues.length, 6, issues.join("\n"));
    assert.match(
      issues[0] ?? "",
      /^the sequence: `start` is 0 or more, not -1$/,
    );
    assert.match(issues[1] ?? "", /^the sequence: `unit` is "seconds", "beat"/);
    assert.match(issues[2] ?? "", /^shot 1: `start` is the sequence's to say/);
    assert.match(
      issues[3] ?? "",
      /^shot 2: "zoom" is not a camera shot — did you mean "dolly-zoom"\?/,
    );
    assert.match(issues[4] ?? "", /^shot 3: `unit` is the sequence's to say/);
    assert.match(issues[5] ?? "", /^shot 3: `distance` is above 0, not 0$/);
    assert.deepEqual(
      issuesOf(() =>
        cameraSequence([{ shot: "orbit", options: { start: 2 } }]),
      ),
      [
        "shot 1: `start` is the sequence's to say, not a shot's — each shot starts where the one before it ends",
      ],
    );
    for (const nothing of [[], null, undefined, "orbit", {}])
      assert.match(
        validateCameraSequence(nothing)[0] ?? "",
        /^a sequence is a list of one or more shots/,
      );
    assert.equal(validateCameraSequence([null, 3, "orbit"]).length, 3);
    // More keys than a camera takes.
    const many = Array.from({ length: 5 }, () => ({
      shot: "orbit" as const,
      options: { steps: 256 },
    }));
    assert.match(
      validateCameraSequence(many)[0] ?? "",
      /^1295 keys are more than the 1024 a `camera` takes/,
    );
    // In beats or bars as a whole.
    const bars = cameraSequence(
      [{ shot: "crane", options: { duration: 2 } }, { shot: "truck" }],
      { unit: "bar" },
    );
    assert.deepEqual(
      bars.lines.map((line) => line.split(" position")[0]),
      ["ease smooth", "key bar 0", "key bar 2", "key bar 2 cut", "key bar 6"],
    );
    assert.deepEqual(
      playShot(bars).info.camera?.stage?.position?.times,
      [0, 4, 4, 12],
    );
  });
});

describe("the check of a camera shot's options", () => {
  it("passes every shot as it comes, and what the document shows", () => {
    for (const name of CAMERA_SHOT_NAMES)
      if (name !== "path") assert.deepEqual(validateCameraShot(name), []);
    assert.deepEqual(validateCameraShot("orbit", {}), []);
    assert.deepEqual(
      validateCameraShot("orbit", { radius: undefined, target: "lead" }),
      [],
    );
    assert.deepEqual(validateCameraShot("Dolly Zoom"), []);
  });

  it("says everything that is wrong at once, and what each option takes", () => {
    const issues = validateCameraShot("orbit", {
      radius: -1,
      sweeep: 2,
      target: 'a"b',
      origin: [0, 0],
      steps: 2.5,
      duration: 0,
      fov: 1,
      unit: "frames",
      start: Number.NaN,
    });
    assert.deepEqual(issues, [
      '`sweeep` is not an option of "orbit" — it takes radius, height, angle, sweep, steps, target, origin, start, duration, fov, unit',
      "`radius` is above 0, not -1",
      "`steps` is a whole number, not 2.5",
      '`target` is a point (three numbers `[x, y, z]`, each within ±1000000) or the name of a part of the model (`"lead"`), with no quote, backslash or line break in it, not "a\\"b"',
      "`origin` is three numbers `[x, y, z]`, each within ±1000000, not [0,0]",
      "`start` is a number, not NaN",
      "`duration` is above 0, not 0",
      "`fov` is 0.95 or less, not 1",
      '`unit` is "seconds", "beat" or "bar", not "frames"',
    ]);
    assert.deepEqual(
      issuesOf(() => cameraShot("orbit", { radius: -1, fov: 0 })),
      ["`radius` is above 0, not -1", "`fov` is above 0, not 0"],
    );
  });

  it("names the shots there are for a name that is none", () => {
    assert.deepEqual(validateCameraShot("dolly"), [
      '"dolly" is not a camera shot — did you mean "dolly-in" or "dolly-out" or "dolly-zoom"? The shots are orbit, dolly-in, dolly-out, crane, truck, dolly-zoom, path',
    ]);
    assert.deepEqual(validateCameraShot("steadicam"), [
      '"steadicam" is not a camera shot — the shots are orbit, dolly-in, dolly-out, crane, truck, dolly-zoom, path',
    ]);
    assert.match(
      issuesOf(() => cameraShot("nope"))[0] ?? "",
      /not a camera shot/,
    );
  });

  it("checks what each shot needs of its options together", () => {
    const one = (name: string, options: unknown): string => {
      const issues = validateCameraShot(name, options);
      assert.equal(issues.length, 1, issues.join("\n"));
      return issues[0] ?? "";
    };
    assert.match(one("orbit", { sweep: 0 }), /`sweep` is 0/);
    assert.match(one("orbit", { sweep: 100 }), /`sweep` is 64 or less/);
    assert.match(one("orbit", { steps: 0 }), /`steps` is 1 or more/);
    assert.match(one("orbit", { steps: 257 }), /`steps` is 256 or less/);
    assert.match(
      one("dolly-in", { distance: 2, toDistance: 5 }),
      /for a dolly in — "dolly-out" moves away/,
    );
    assert.match(
      one("dolly-out", { distance: 5, toDistance: 5 }),
      /for a dolly out — "dolly-in" moves closer/,
    );
    assert.match(
      one("dolly-in", { elevation: 0.5 }),
      /`elevation` is 0.45 or less/,
    );
    assert.match(one("crane", { height: 4 }), /a crane rises or sinks/);
    assert.match(one("truck", { travel: 0 }), /a truck slides somewhere/);
    assert.match(one("dolly-zoom", { toDistance: 8 }), /a dolly zoom moves/);
    assert.match(
      one("dolly-zoom", { distance: 50, toDistance: 1, fov: 0.3 }),
      /the angle of view would reach 0\.9\d+ half-turns \(17\d°\) at the near end/,
    );
    assert.match(one("path", {}), /`points` is needed: The points the camera/);
    assert.match(
      one("path", { points: [[0, 0, 1]] }),
      /`points` has 1 — a path/,
    );
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [0, 1],
        ],
      }),
      /`points\[1\]` is three numbers/,
    );
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [0, 0, 1],
          [1, 1, 1],
        ],
      }),
      /`points\[1\]` is where `points\[0\]` is/,
    );
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [1, 1, 1],
          [0, 0, 1],
        ],
        closed: true,
      }),
      /`closed` comes back to the first point, which the last point already is/,
    );
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [1, 1, 1],
        ],
        targets: ["lead"],
      }),
      /`targets` has 1 and `points` 2/,
    );
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [1, 1, 1],
        ],
        targets: ["lead", ""],
      }),
      /`targets\[1\]` is a point/,
    );
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [1, 1, 1],
        ],
        targets: ["lead", "lead"],
        target: "lead",
      }),
      /`target` and `targets` are both given/,
    );
    assert.match(one("path", { points: "round" }), /`points` is a list/);
    assert.match(
      one("path", {
        points: [
          [0, 0, 1],
          [1, 1, 1],
        ],
        closed: 1,
      }),
      /`closed` is true or false, not 1/,
    );
    // A camera that would stand on what it looks at.
    assert.match(
      one("path", {
        points: [
          [0, 0, 0],
          [1, 1, 1],
        ],
      }),
      /"path": at key 0 the camera stands on what it looks at \(0 0 0\)/,
    );
    // Keys that rounding would put at one time.
    assert.match(
      one("orbit", { duration: 0.001, steps: 100 }),
      /"orbit": its keys \d+ and \d+ are both at 0(\.\d+)? — a longer `duration`/,
    );
    assert.match(one("orbit", { radius: 2e6 }), /`radius` is within ±1000000/);
    assert.match(one("orbit", []), /the options of "orbit" are an object/);
    assert.match(one("orbit", "wide"), /the options of "orbit" are an object/);
  });

  it("never throws, whatever it is given", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    for (const name of [undefined, null, 3, {}, "", "orbit", "path"])
      for (const options of [
        null,
        3,
        "x",
        [],
        { points: circular, target: circular, steps: 10n, radius: Symbol("r") },
        { points: [null, undefined], targets: 5, closed: "yes" },
      ])
        assert.ok(
          validateCameraShot(name as never, options as never).length > 0,
          `${String(name)} with ${typeof options}`,
        );
  });

  it("what passes the check is made, and what does not is not", () => {
    const cases: [string, unknown][] = [
      ["orbit", { sweep: 0 }],
      ["orbit", { sweep: 0.5, steps: 3 }],
      ["crane", { height: 4 }],
      ["dolly-zoom", { distance: 1, toDistance: 30, fov: 0.9 }],
      ["dolly-zoom", { distance: 30, toDistance: 1, fov: 0.9 }],
      [
        "path",
        {
          points: [
            [1, 2, 3],
            [3, 2, 1],
          ],
          closed: true,
        },
      ],
      [
        "path",
        {
          points: [
            [1, 2, 3],
            [3, 2, 1],
          ],
          target: [1, 2, 3],
        },
      ],
    ];
    for (const [name, options] of cases) {
      const issues = validateCameraShot(name, options);
      if (issues.length === 0) {
        const shot = cameraShot(name, options);
        assert.deepEqual(playShot(shot).info.warnings, [], shot.script);
      } else
        assert.deepEqual(
          issuesOf(() => cameraShot(name, options)),
          issues,
        );
    }
  });
});

describe("CAMERA-SHOTS.md", () => {
  const document = readFileSync(
    join(import.meta.dirname, "../CAMERA-SHOTS.md"),
    "utf8",
  );
  const blocks = (language: string): string[] =>
    [
      ...document.matchAll(
        new RegExp("```" + language + "\\n([\\s\\S]*?)```", "g"),
      ),
    ].map((match) => match[1] ?? "");

  it("shows scripts that parse, and cameras the viewers take whole", () => {
    const scripts = blocks("shapescript");
    assert.ok(scripts.length >= 8, `${scripts.length} scripts`);
    for (const script of scripts) {
      const whole = script.includes("animate {") ? script : withModel(script);
      const node = cameraNode(whole);
      assert.equal(node.unread, undefined, script);
      const { info } = play(whole);
      assert.deepEqual(info.warnings, [], script);
      assert.ok(info.camera?.stage, script);
    }
  });

  it("shows what the generator writes today", () => {
    // Each `cameraShot(…)` or `cameraSequence(…)` call the document shows,
    // run, is the script shown after it.
    const calls = blocks("ts").filter((code) =>
      /^\/\/ ⇒ script below/m.test(code),
    );
    const scripts = blocks("shapescript");
    assert.ok(calls.length >= 8, `${calls.length} calls`);
    for (const code of calls) {
      const body = code
        .replace(/^import .*$/gm, "")
        .replace(/^\/\/ ⇒ script below$/m, "")
        .replace(/^const \{ script \} = /m, "return ")
        .trim();
      const made = new Function("cameraShot", "cameraSequence", body)(
        cameraShot,
        cameraSequence,
      ) as CameraShotScript;
      assert.ok(
        scripts.some((script) => script.includes(made.script)),
        `the document shows the script of:\n${code}\n${made.script}`,
      );
    }
  });

  it("names every shot and every option", () => {
    for (const preset of listCameraShots()) {
      assert.ok(document.includes(`"${preset.name}"`), preset.name);
      for (const param of preset.params)
        assert.ok(
          document.includes(`\`${param.name}\``),
          `${preset.name}.${param.name}`,
        );
    }
  });
});
