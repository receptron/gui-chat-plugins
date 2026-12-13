// A script's `camera` block: what of it the converter keeps for the viewers,
// what it reports and never refuses, that it leaves the model and its exports
// alone, and where it stands among the host's viewpoint, the user's own turn
// and the fitted view.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ScriptCamera,
} from "../src/shapescript/toThreeJS";
import { VIEWER_FOV } from "../src/display/lighting";
import type { Viewpoint } from "../src/display/comparison";
import {
  FIT_MARGIN,
  SCRIPT_CAMERA_FOV,
  createViewerCamera,
  fitFraming,
  narrowestHalfAngle,
  scriptFraming,
} from "../src/display/camera";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { at } from "../src/shapescript/at";

const fixture = (name: string): string =>
  readFileSync(
    join(import.meta.dirname, "fixtures/upstream-examples", `${name}.shape`),
    "utf8",
  );

/** The upstream examples that carry a camera, and what each camera says. */
const WITH_CAMERA = ["Ball", "Chessboard", "Cog", "Train"];
/** A script with its `camera` block commented out: every other line stays
 *  on the line it was (a GLB carries the lines of the CSG blocks). */
const uncamera = (script: string): string => {
  const without = script.replace(/^camera \{[^}]*\}$/m, (block) =>
    block.replace(/^/gm, "// "),
  );
  assert.notEqual(without, script, "the script has a camera block");
  return without;
};

const model = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));
const infoOf = (script: string) => sceneInfoOf(model(script));
const cameraOf = (script: string): ScriptCamera | undefined =>
  infoOf(script).camera;
const camera = (script: string): ScriptCamera => {
  const found = cameraOf(script);
  assert.ok(found, "the script has a camera to look from");
  return found;
};

const near = (actual: number, expected: number, message?: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
    `${message ?? "value"}: ${actual}, not ${expected}`,
  );
type Triple = { x: number; y: number; z: number };
const sameTriple = (
  actual: Triple | undefined,
  expected: Triple,
  what: string,
  within = 1e-6,
): void => {
  assert.ok(actual, `${what} is given`);
  for (const axis of ["x", "y", "z"] as const)
    assert.ok(
      Math.abs(actual[axis] - expected[axis]) <= within,
      `${what}.${axis}: ${actual[axis]}, not ${expected[axis]}`,
    );
};
const sameView = (actual: Viewpoint, expected: Viewpoint): void => {
  sameTriple(actual.position, expected.position, "position");
  sameTriple(actual.target, expected.target, "target");
};

describe("a camera block's fields", () => {
  it("keeps position as written, in the script's units", () => {
    assert.deepEqual(camera("camera {\n position 1 2 3\n}\ncube").position, {
      x: 1,
      y: 2,
      z: 3,
    });
    // One value is X alone, as every `position` is.
    assert.deepEqual(camera("camera {\n position 4\n}\ncube").position, {
      x: 4,
      y: 0,
      z: 0,
    });
    assert.deepEqual(
      camera("define far 10\ncamera {\n position 0 far / 2 far\n}\ncube")
        .position,
      { x: 0, y: 5, z: 10 },
    );
  });

  it("looks down -Z, turned by orientation as upstream turns it: roll yaw pitch in half-turns, clockwise", () => {
    // No orientation: no direction of the camera's own (the viewer chooses).
    assert.equal(
      camera("camera {\n position 0 0 5\n}\ncube").direction,
      undefined,
    );
    const looks = (orientation: string): Triple => {
      const { direction } = camera(
        `camera {\n orientation ${orientation}\n}\ncube`,
      );
      assert.ok(direction);
      return direction;
    };
    sameTriple(looks("0 0 0"), { x: 0, y: 0, z: -1 }, "ahead");
    // A positive yaw turns clockwise seen from above: toward +X.
    sameTriple(looks("0 0.5 0"), { x: 1, y: 0, z: 0 }, "yaw");
    // A positive pitch tips the camera down.
    sameTriple(looks("0 0 0.5"), { x: 0, y: -1, z: 0 }, "pitch");
    sameTriple(
      looks("0 0 0.25"),
      { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 },
      "half a pitch",
    );
    // Yaw, then pitch about the camera's own side.
    sameTriple(
      looks("0 0.5 0.25"),
      { x: Math.SQRT1_2, y: -Math.SQRT1_2, z: 0 },
      "yaw and pitch",
    );
  });

  it("takes fov in half-turns, as the vertical angle in degrees", () => {
    near(camera("camera {\n fov 0.3\n}\ncube").fov ?? 0, 54);
    near(camera("camera {\n fov 1 / 3\n}\ncube").fov ?? 0, 60);
    // A camera that only names its angle is still a camera.
    assert.deepEqual(Object.keys(camera("camera {\n fov 0.25\n}\ncube")), [
      "fov",
    ]);
  });

  it("says nothing of a camera it uses whole, and gives none for a block with nothing to use", () => {
    assert.deepEqual(
      infoOf(
        'camera {\n name "Front"\n position 0 0 5\n orientation 0 0 0\n fov 0.3\n}\ncube',
      ).warnings,
      [],
    );
    for (const script of ["camera\ncube", "camera {\n}\ncube", "cube"]) {
      const info = infoOf(script);
      assert.equal(info.camera, undefined, script);
      assert.deepEqual(info.warnings, [], script);
    }
  });

  it("names the fields it does not use, and uses the rest", () => {
    const info = infoOf(
      'camera {\n position 0 0 5\n width 1400\n height 1000\n background "Stars.jpg"\n width 2\n}\ncube',
    );
    assert.deepEqual(info.warnings, [
      "`camera` (line 1): `width`, `height`, `background` are not used by this viewer",
    ]);
    assert.deepEqual(info.camera, { position: { x: 0, y: 0, z: 5 } });
    assert.deepEqual(infoOf("camera {\n antialiasing 4\n}\ncube").warnings, [
      "`camera` (line 1): `antialiasing` is not used by this viewer",
    ]);
  });

  it("reports a roll it cannot keep, and still looks the way the camera looks", () => {
    const info = infoOf("camera {\n orientation 0.25 0 0\n}\ncube");
    assert.match(at(info.warnings, 0), /camera.*roll is not kept/);
    sameTriple(info.camera?.direction, { x: 0, y: 0, z: -1 }, "direction");
    // Looking straight down is no roll.
    assert.deepEqual(
      infoOf("camera {\n orientation 0 0 0.5\n}\ncube").warnings,
      [],
    );
  });

  it("reports an orthographic fov (0 or less, as upstream), and keeps the rest of the camera with no fov of its own", () => {
    for (const fov of ["0", "-0.2", "-3", "0 - 1 / 3"]) {
      const info = infoOf(
        `camera {\n position 0 0 5\n orientation 0 0 0\n fov ${fov}\n}\ncube`,
      );
      assert.deepEqual(
        info.warnings,
        [
          "`camera` (line 1): a `fov` of 0 or less (an orthographic view) is not supported — the view is in perspective, as if the camera named no `fov`",
        ],
        fov,
      );
      assert.deepEqual(
        info.camera,
        {
          position: { x: 0, y: 0, z: 5 },
          direction: { x: 0, y: 0, z: -1 },
        },
        fov,
      );
    }
    // Said once, however often written; the last `fov` is the camera's.
    const twice = infoOf("camera {\n position 0 0 5\n fov 0\n fov -1\n}\ncube");
    assert.equal(twice.warnings.length, 1);
    assert.equal(
      camera("camera {\n position 0 0 5\n fov 0.3\n fov -1\n}\ncube").fov,
      undefined,
    );
    // Nothing else in the block: nothing to look from, as an empty block.
    const alone = infoOf("camera {\n fov -0.5\n}\ncube");
    assert.equal(alone.camera, undefined);
    assert.match(at(alone.warnings, 0), /orthographic/);
  });
});

describe("a camera this viewer cannot use", () => {
  /** The camera is skipped with one warning that matches, and the cube after
   *  it is still built. */
  const skipped = (script: string, why: RegExp): void => {
    const group = model(script);
    const info = sceneInfoOf(group);
    assert.equal(info.camera, undefined, script);
    assert.equal(info.warnings.length, 1, info.warnings.join("; "));
    assert.match(at(info.warnings, 0), why, script);
    assert.match(at(info.warnings, 0), /^`camera` \(line \d+\) was skipped: /);
    assert.equal(new THREE.Box3().setFromObject(group).isEmpty(), false);
  };

  it("never stops the script: a value that is not what the field takes skips the camera, with its line", () => {
    skipped(
      'cube\ncamera {\n position "left"\n}',
      /\(line 2\).*`position` takes up to 3 numbers/,
    );
    skipped("camera {\n position 1 2 3 4\n}\ncube", /up to 3 numbers/);
    skipped("camera {\n position 1 / 0 0 0\n}\ncube", /up to 3 numbers/);
    skipped("camera {\n fov 1\n}\ncube", /`fov` is in half-turns/);
    skipped("camera {\n fov 1.5\n}\ncube", /`fov` is in half-turns/);
    skipped("camera {\n fov 0.2 0.3\n}\ncube", /`fov` takes one number/);
    skipped('camera {\n orientation "up"\n}\ncube', /rotation/);
    skipped("camera {\n position nowhere\n}\ncube", /nowhere/);
    // One bad field skips the whole camera: half a viewpoint is not one.
    skipped("camera {\n position 0 0 5\n fov 3\n}\ncube", /fov/);
  });

  it("skips a block it cannot read as fields, as every camera was skipped before", () => {
    // Two fields on a line: upstream reads `position` with five arguments.
    skipped("camera { position 1 2 3 fov 0.2 }\ncube", /fov/);
    skipped("camera {\n position\n}\ncube", /line 1/);
    skipped("camera {\n { 1 2 3 }\n}\ncube", /Expected a field name/);
    skipped("camera {\n 1 2 3\n}\ncube", /Expected a field name/);
    skipped("camera {\n cube { size 2 }\n}\ncube", /line 1/);
    // A block that never closes is the script's error, as it was.
    assert.throws(
      () => model("camera {\n position 1 2 3\ncube"),
      /Unterminated `camera` block/,
    );
  });

  it("looks only from the script's first camera", () => {
    const info = infoOf(
      "camera {\n position 0 0 5\n}\ncamera {\n position 9 9 9\n}\ncube",
    );
    assert.deepEqual(info.camera, { position: { x: 0, y: 0, z: 5 } });
    assert.deepEqual(info.warnings, [
      "`camera` (line 4) was skipped: only the script's first camera is looked from",
    ]);
  });

  it("looks only from a camera at the root, before any transform", () => {
    skipped("group {\n camera {\n position 0 0 5\n }\n cube\n}", /at the root/);
    skipped("union {\n camera {\n position 0 0 5\n }\n cube\n}", /at the root/);
    skipped("translate 1 0 0\ncamera {\n position 0 0 5\n}\ncube", /translate/);
    skipped("rotate 0.5\ncamera {\n position 0 0 5\n}\ncube", /at the root/);
    // After shapes, and after a colour, is still the root.
    assert.deepEqual(
      cameraOf("color red\ncube\ncamera {\n position 0 0 5\n}"),
      { position: { x: 0, y: 0, z: 5 } },
    );
    // A loop and a condition are not: one warning, however many times round.
    skipped(
      "for i in 1 to 3 {\n camera {\n position 0 0 i\n }\n}\ncube",
      /at the root/,
    );
    skipped(
      "if true {\n camera {\n position 0 0 5\n }\n}\ncube",
      /at the root/,
    );
    // A camera skipped for where it is does not count as the first.
    assert.deepEqual(
      cameraOf(
        "group {\n camera {\n position 9 9 9\n }\n}\ncamera {\n position 0 0 5\n}\ncube",
      ),
      { position: { x: 0, y: 0, z: 5 } },
    );
  });

  it("leaves a block the script defines under that name the script's own", () => {
    const group = model("define camera {\n cube\n}\ncamera");
    assert.equal(sceneInfoOf(group).camera, undefined);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    assert.equal(new THREE.Box3().setFromObject(group).isEmpty(), false);
  });

  it("still skips a light, with a warning", () => {
    assert.deepEqual(infoOf("light {\n position 1 1 1\n}\ncube").warnings, [
      "`light` is not rendered by this viewer and was skipped",
    ]);
  });
});

describe("the upstream examples' cameras", () => {
  it("are read: Train's stands and looks where its script says", () => {
    const train = camera(fixture("Train"));
    assert.deepEqual(train.position, { x: 2.22, y: 1.6111, z: 1.8919 });
    // orientation 0 -0.2818 0.1264: turned 50.7° toward -X, tipped 22.8° down.
    const yaw = 0.2818 * Math.PI;
    const pitch = 0.1264 * Math.PI;
    sameTriple(
      train.direction,
      {
        x: -Math.sin(yaw) * Math.cos(pitch),
        y: -Math.sin(pitch),
        z: -Math.cos(yaw) * Math.cos(pitch),
      },
      "direction",
    );
    // No `fov` of its own: seen through upstream's default (SCRIPT_CAMERA_FOV).
    assert.equal(train.fov, undefined);
    near(camera(fixture("Chessboard")).fov ?? 0, 54);
  });

  it("look at their models: the conventions are upstream's, not a mirror of them", () => {
    // Ball's camera was saved looking straight at the ball, at the origin.
    const ball = camera(fixture("Ball"));
    assert.ok(ball.position && ball.direction);
    const toOrigin = new THREE.Vector3()
      .copy(ball.position)
      .negate()
      .normalize();
    sameTriple(ball.direction, toOrigin, "Ball's direction", 1e-3);
    // Every one of them has its model in front of it, near the middle.
    for (const name of WITH_CAMERA) {
      const group = model(fixture(name));
      const script = sceneInfoOf(group).camera;
      assert.ok(script?.position && script.direction, name);
      const middle = new THREE.Box3()
        .setFromObject(group)
        .getCenter(new THREE.Vector3())
        .sub(script.position)
        .normalize();
      const facing = middle.dot(script.direction);
      assert.ok(facing > 0.97, `${name}: its model is ${facing} off its line`);
    }
  });

  it("warn of the picture size they ask for, and nothing else", () => {
    for (const name of WITH_CAMERA) {
      const { warnings } = infoOf(fixture(name));
      assert.equal(warnings.length, 1, `${name}: ${warnings.join("; ")}`);
      assert.match(
        at(warnings, 0),
        /^`camera` \(line \d+\): `width`, `height` are not used by this viewer$/,
      );
    }
  });
});

describe("a camera and the model", () => {
  /** Every vertex of every mesh and line, in the order built. */
  const built = (group: THREE.Group): number[] => {
    const numbers: number[] = [];
    group.updateMatrixWorld(true);
    group.traverse((object) => {
      const { geometry } = object as Partial<THREE.Mesh>;
      if (!geometry) return;
      numbers.push(...object.matrixWorld.elements);
      numbers.push(...geometry.getAttribute("position").array);
    });
    return numbers;
  };

  it("adds nothing to the scene, and moves nothing in it", () => {
    for (const name of WITH_CAMERA) {
      const script = fixture(name);
      assert.deepEqual(
        built(model(script)),
        built(model(uncamera(script))),
        name,
      );
    }
    const group = model("camera {\n position 0 0 5\n}");
    assert.equal(group.children.length, 0);
  });

  it("leaves the exports byte for byte what they are without it", async () => {
    const same = (left: Uint8Array, right: Uint8Array, what: string): void =>
      assert.ok(Buffer.from(left).equals(Buffer.from(right)), what);
    const script = fixture("Train");
    same(
      await shapeScriptToStl(script),
      await shapeScriptToStl(uncamera(script)),
      "Train's STL",
    );
    // A GLB carries the root's `userData` (the warnings among it) as it
    // always did, so the camera compared is one with nothing to warn of: it
    // is not in `userData`, and so not in the file.
    const used = script.replace(/^ {4}(width|height) \d+\n/gm, "");
    assert.deepEqual(infoOf(used).warnings, []);
    assert.ok(infoOf(used).camera);
    assert.equal("camera" in model(used).userData, false);
    same(
      await shapeScriptToGlb(used),
      await shapeScriptToGlb(uncamera(used)),
      "Train's GLB",
    );
  });

  it("draws no random numbers from the script's sequence, and defines nothing in it", () => {
    const scatter =
      "for i in 1 to 4 {\n cube {\n position rnd rnd rnd\n size 0.2\n }\n}";
    assert.deepEqual(
      built(model(`camera {\n position rnd rnd 5 + rnd\n}\n${scatter}`)),
      built(model(scatter)),
    );
    assert.deepEqual(
      built(model(`camera {\n position 5 * rnd\n fov 3\n}\n${scatter}`)),
      built(model(scatter)),
    );
  });
});

describe("where a script camera puts the viewer", () => {
  const cube = () => model("cube { size 2 }");
  const ASPECT = 800 / 480;

  it("stands and looks as written, turning about the point of its line nearest the model", () => {
    const framing = scriptFraming(
      { position: { x: 0, y: 3, z: 10 }, direction: { x: 0, y: 0, z: -1 } },
      cube(),
      VIEWER_FOV,
      ASPECT,
    );
    sameView(framing, {
      position: { x: 0, y: 3, z: 10 },
      target: { x: 0, y: 3, z: 0 },
    });
    near(framing.near, 0.1, "near");
    // The far side of the model is inside the far plane.
    assert.ok(framing.far > 10 + Math.sqrt(3));
  });

  it("looks at the model's middle from a position alone, wherever the model stands", () => {
    const far = model("cube {\n position 40 7 12\n size 2\n}");
    sameView(
      scriptFraming({ position: { x: 0, y: 0, z: 5 } }, far, VIEWER_FOV, 1),
      { position: { x: 0, y: 0, z: 5 }, target: { x: 40, y: 7, z: 12 } },
    );
  });

  it("fits the whole model along an orientation alone", () => {
    const subject = cube();
    const framing = scriptFraming(
      { direction: { x: -1, y: 0, z: 0 } },
      subject,
      VIEWER_FOV,
      ASPECT,
    );
    const distance =
      (Math.sqrt(3) / Math.sin(narrowestHalfAngle(VIEWER_FOV, ASPECT))) *
      FIT_MARGIN;
    sameView(framing, {
      position: { x: distance, y: 0, z: 0 },
      target: { x: 0, y: 0, z: 0 },
    });
  });

  it("is the fitted view for a camera that names only its angle, or stands on the model's middle", () => {
    const subject = cube();
    const fitted = fitFraming(subject, 54, ASPECT);
    assert.deepEqual(scriptFraming({ fov: 54 }, subject, 54, ASPECT), fitted);
    assert.deepEqual(
      scriptFraming({ position: { x: 0, y: 0, z: 0 } }, subject, 54, ASPECT),
      fitted,
    );
  });

  it("still turns about a point ahead when the model is behind the camera", () => {
    const framing = scriptFraming(
      { position: { x: 0, y: 0, z: 10 }, direction: { x: 0, y: 0, z: 1 } },
      cube(),
      VIEWER_FOV,
      ASPECT,
    );
    sameView(framing, {
      position: { x: 0, y: 0, z: 10 },
      target: { x: 0, y: 0, z: 20 },
    });
  });

  it("puts Train in sight from its own camera", () => {
    const train = model(fixture("Train"));
    const script = sceneInfoOf(train).camera;
    assert.ok(script);
    // Train's camera names no `fov`: upstream's default.
    const lens = new THREE.PerspectiveCamera(
      SCRIPT_CAMERA_FOV,
      ASPECT,
      0.1,
      1000,
    );
    const framing = scriptFraming(script, train, SCRIPT_CAMERA_FOV, ASPECT);
    lens.position.copy(framing.position);
    lens.near = framing.near;
    lens.far = framing.far;
    lens.lookAt(new THREE.Vector3().copy(framing.target));
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    // The line it looks along is the script's.
    sameTriple(
      lens.getWorldDirection(new THREE.Vector3()),
      script.direction ?? { x: 0, y: 0, z: 0 },
      "direction",
    );
    // The middle of the train is near the middle of the picture, in depth.
    const middle = new THREE.Box3()
      .setFromObject(train)
      .getCenter(new THREE.Vector3())
      .project(lens);
    assert.ok(Math.abs(middle.x) < 0.2 && Math.abs(middle.y) < 0.2);
    assert.ok(Math.abs(middle.z) < 1);
  });
});

describe("what decides where the camera stands, with a script camera", () => {
  const SCRIPT: ScriptCamera = {
    position: { x: 0, y: 3, z: 10 },
    direction: { x: 0, y: 0, z: -1 },
  };
  const SCRIPT_VIEW: Viewpoint = {
    position: { x: 0, y: 3, z: 10 },
    target: { x: 0, y: 3, z: 0 },
  };
  const HOST: Viewpoint = {
    position: { x: 3, y: 1.8, z: 2 },
    target: { x: 0, y: 0.55, z: 0 },
  };
  const SAVED: Viewpoint = {
    position: { x: -4, y: 1, z: 1 },
    target: { x: 0, y: 0, z: 0 },
  };
  const cube = () => model("cube { size 2 }");

  function viewer(width = 800, height = 480) {
    const lens = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
    const controls = new OrbitControls(lens);
    controls.enableDamping = true;
    let adjusted = 0;
    const view = createViewerCamera(lens, controls, {
      onAdjust: () => adjusted++,
    });
    view.resize(width, height);
    return {
      lens,
      view,
      adjusted: () => adjusted,
      turn(by = 0.4) {
        lens.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), by);
        controls.update();
      },
    };
  }

  it("is the script's camera in place of the fitted view, and none of it is the user's doing", () => {
    const { view, adjusted } = viewer();
    const subject = cube();
    view.setScript(SCRIPT);
    view.setSubject(subject);
    sameView(view.viewpoint(), SCRIPT_VIEW);
    assert.equal(view.following, true);
    assert.equal(adjusted(), 0);
    // The script loses its camera (an edit): fitted from then on.
    view.setScript(null);
    sameView(view.viewpoint(), fitFraming(subject, VIEWER_FOV, 800 / 480));
  });

  it("is the host's viewpoint over the script's camera, whichever is told first", () => {
    for (const hostFirst of [true, false]) {
      const { view } = viewer();
      view.setSubject(cube());
      if (hostFirst) view.setHome(HOST);
      view.setScript(SCRIPT);
      if (!hostFirst) view.setHome(HOST);
      sameView(view.viewpoint(), HOST);
      // The host takes its viewpoint back: the script's camera.
      view.setHome(null);
      sameView(view.viewpoint(), SCRIPT_VIEW);
    }
  });

  it("is a camera the user left, over the script's and the host's", () => {
    const { view } = viewer();
    view.setSubject(cube());
    view.setScript(SCRIPT);
    view.look(SAVED);
    sameView(view.viewpoint(), SAVED);
    // Told the script's camera again (an edit applied): the user's is kept.
    view.setScript({ ...SCRIPT, position: { x: 9, y: 9, z: 9 } });
    view.setSubject(cube());
    sameView(view.viewpoint(), SAVED);
    view.setHome(HOST);
    sameView(view.viewpoint(), SAVED);
  });

  it("is the user's own turn, once made: an edit to the script's camera leaves it", () => {
    const { view, turn, adjusted } = viewer();
    view.setScript(SCRIPT);
    view.setSubject(cube());
    turn();
    assert.equal(adjusted(), 1);
    const turned = view.viewpoint();
    view.setScript({ position: { x: 9, y: 9, z: 9 } });
    view.setSubject(cube());
    sameView(view.viewpoint(), turned);
    assert.equal(adjusted(), 1);
  });

  it("follows an edit to the script's camera while nobody has turned it", () => {
    const { view } = viewer();
    view.setScript(SCRIPT);
    view.setSubject(cube());
    view.setScript({ position: { x: 0, y: 0, z: 7 } });
    view.setSubject(cube());
    sameView(view.viewpoint(), {
      position: { x: 0, y: 0, z: 7 },
      target: { x: 0, y: 0, z: 0 },
    });
    // A camera with no position follows the model as the fitted view does.
    view.setScript({ direction: { x: 0, y: 0, z: -1 } });
    const moved = model("cube {\n position 40 0 0\n size 2\n}");
    view.setSubject(moved);
    sameTriple(view.viewpoint().target, { x: 40, y: 0, z: 0 }, "target");
  });

  it("resets to the host's viewpoint, then the script's camera, then the fitted view", () => {
    const { view, turn } = viewer();
    const subject = cube();
    view.setSubject(subject);
    view.setScript(SCRIPT);
    view.setHome(HOST);
    turn();
    view.reset();
    sameView(view.viewpoint(), HOST);

    view.setHome(null);
    turn();
    view.reset();
    sameView(view.viewpoint(), SCRIPT_VIEW);
    assert.equal(view.following, true);

    view.setScript(null);
    turn();
    view.reset();
    sameView(view.viewpoint(), fitFraming(subject, VIEWER_FOV, 800 / 480));

    // And from a camera the user left, as from a turn.
    view.setScript(SCRIPT);
    view.look(SAVED);
    view.reset();
    sameView(view.viewpoint(), SCRIPT_VIEW);
  });

  it("has the script's angle of view while the script's camera is where Reset goes, and its own otherwise", () => {
    const { lens, view, turn } = viewer();
    view.setSubject(cube());
    view.setScript({ ...SCRIPT, fov: 54 });
    near(lens.fov, 54);
    // The user's turn from there is seen through the same angle.
    turn();
    near(lens.fov, 54);
    // A host's viewpoint is the host's picture: the viewer's own angle.
    view.setHome(HOST);
    near(lens.fov, VIEWER_FOV);
    view.setHome(null);
    near(lens.fov, 54);
    view.setScript({ fov: 20 });
    near(lens.fov, 20);
    // No camera in the script: the viewer's own.
    view.setScript(null);
    near(lens.fov, VIEWER_FOV);
  });

  it("has upstream's 60° for a script camera that names no fov, and its own 50° under a host's viewpoint or with no script camera", () => {
    assert.equal(SCRIPT_CAMERA_FOV, 60);
    assert.equal(VIEWER_FOV, 50);
    const { lens, view, turn } = viewer();
    const subject = cube();
    view.setSubject(subject);
    near(lens.fov, VIEWER_FOV);
    view.setScript(SCRIPT);
    near(lens.fov, SCRIPT_CAMERA_FOV);
    turn();
    near(lens.fov, SCRIPT_CAMERA_FOV);
    view.reset();
    near(lens.fov, SCRIPT_CAMERA_FOV);
    // Whichever of the host and the script is told first.
    view.setHome(HOST);
    near(lens.fov, VIEWER_FOV);
    view.setScript(null);
    view.setScript(SCRIPT);
    near(lens.fov, VIEWER_FOV);
    view.setHome(null);
    near(lens.fov, SCRIPT_CAMERA_FOV);
    // A camera that only says which way it looks is fitted through 60° too.
    const turned: ScriptCamera = { direction: { x: -1, y: 0, z: 0 } };
    view.setScript(turned);
    near(lens.fov, SCRIPT_CAMERA_FOV);
    sameView(
      view.viewpoint(),
      scriptFraming(turned, subject, SCRIPT_CAMERA_FOV, 800 / 480),
    );
    // The script loses its camera: fitted through the viewer's own again.
    view.setScript(null);
    near(lens.fov, VIEWER_FOV);
    sameView(view.viewpoint(), fitFraming(subject, VIEWER_FOV, 800 / 480));
  });

  it("sees a camera whose orthographic fov was dropped through 60°, from where it stands", () => {
    const { lens, view } = viewer();
    const group = model("camera {\n position 0 3 10\n fov -0.5\n}\ncube");
    view.setScript(sceneInfoOf(group).camera ?? null);
    view.setSubject(group);
    near(lens.fov, SCRIPT_CAMERA_FOV);
    sameTriple(view.viewpoint().position, { x: 0, y: 3, z: 10 }, "position");
  });

  it("fits to the script's angle of view when the camera names only that", () => {
    const { view } = viewer();
    const subject = cube();
    view.setScript({ fov: 20 });
    view.setSubject(subject);
    sameView(view.viewpoint(), fitFraming(subject, 20, 800 / 480));
  });

  it("steps a script camera with a position back as the frame narrows, and Reset returns to it as written", () => {
    const { view } = viewer(800, 480);
    view.setScript(SCRIPT);
    view.setSubject(cube());
    view.resize(240, 480);
    const stepped = view.viewpoint();
    assert.ok(stepped.position.z > 10, "stepped back");
    sameTriple(stepped.target, SCRIPT_VIEW.target, "target");
    assert.equal(view.following, true);
    view.reset();
    sameView(view.viewpoint(), SCRIPT_VIEW);
  });

  it("fits a script camera with no position to a frame that changes shape", () => {
    const { view } = viewer(800, 480);
    const subject = cube();
    const script: ScriptCamera = { direction: { x: 0, y: 0, z: -1 } };
    view.setScript(script);
    view.setSubject(subject);
    view.resize(240, 480);
    sameView(
      view.viewpoint(),
      scriptFraming(script, subject, SCRIPT_CAMERA_FOV, 0.5),
    );
  });
});

describe("both viewers and the script's camera", () => {
  const read = (path: string): string =>
    readFileSync(join(import.meta.dirname, path), "utf8");

  it("give the shared camera the script's own before the model, on every draw", () => {
    const stage = read("../../shapescript-mcp/src/view/stage.ts");
    assert.match(
      stage,
      /view\.setScript\(info\.camera \?\? null\);\s+view\.setSubject\(group\);\s+view\.setHome\(home \?\? null\);/,
    );
    const view = read("../src/vue/View.vue");
    assert.match(view, /scriptCamera = info\.camera \?\? null;/);
    assert.match(
      view,
      /viewerCamera\?\.setScript\(scriptCamera\);\s+viewerCamera\?\.setSubject\(/,
    );
    // A script that no longer builds has no camera to look from.
    const load = view.slice(
      view.indexOf("function loadShapeScript("),
      view.indexOf("function animate("),
    );
    assert.match(load, /clearScene\(\);\s+scriptCamera = null;/);
  });
});
