// Where a viewer's camera stands: the fitted view, a host's viewpoint, the
// user's own turn, and what a change of the model or of the frame does to
// each. The rules are one module's, for the plugin's View and the MCP view;
// the controls are the real ones, with no element to listen to.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { VIEWER_FOV } from "../src/display/lighting";
import { HOME_VIEWPOINT, type Viewpoint } from "../src/display/comparison";
import {
  FIT_DIRECTION,
  FIT_MARGIN,
  createViewerCamera,
  fitFraming,
  framingOf,
  narrowestHalfAngle,
} from "../src/display/camera";

const model = (script: string): THREE.Object3D =>
  astToThreeJS(parseShapeScript(script));

const cubeAt = (x: number, y: number, z: number, size: number) =>
  model(`cube {\n    position ${x} ${y} ${z}\n    size ${size}\n}`);

/** A viewer's camera and controls as both viewers make them, and how many
 *  times the user was said to have moved it. */
function viewer(width = 800, height = 480) {
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera);
  controls.enableDamping = true;
  let adjusted = 0;
  const view = createViewerCamera(camera, controls, {
    onAdjust: () => adjusted++,
  });
  view.resize(width, height);
  return {
    camera,
    controls,
    view,
    adjusted: () => adjusted,
    /** The user turns the model: the controls move the camera and say so. */
    turn(by = 0.4) {
      camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), by);
      controls.update();
    },
  };
}

/** The farthest any corner of the model's box is from the middle of the
 *  picture, as a share of the way to its edge: under 1 is in sight. */
function reach(camera: THREE.PerspectiveCamera, subject: THREE.Object3D) {
  camera.updateMatrixWorld();
  const box = new THREE.Box3().setFromObject(subject);
  let farthest = 0;
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        const seen = new THREE.Vector3(x, y, z).project(camera);
        // Between the planes too: a model cut by either is not in sight.
        assert.ok(Math.abs(seen.z) < 1, `corner ${x} ${y} ${z} is clipped`);
        farthest = Math.max(farthest, Math.abs(seen.x), Math.abs(seen.y));
      }
  return farthest;
}

const near = (actual: number, expected: number, message?: string): void =>
  assert.ok(
    // (Loosely enough for a model's own corners, which are single floats.)
    Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
    `${message ?? "value"}: ${actual}, not ${expected}`,
  );
const sameView = (actual: Viewpoint, expected: Viewpoint): void => {
  for (const part of ["position", "target"] as const)
    for (const axis of ["x", "y", "z"] as const)
      near(actual[part][axis], expected[part][axis], `${part}.${axis}`);
};

const ELSEWHERE: Viewpoint = {
  position: { x: 3, y: 1.8, z: 2 },
  target: { x: 0, y: 0.55, z: 0 },
};

describe("the fitted view", () => {
  it("is the MCP view's: the model's ball in the narrower angle, from above, in front and to the right", () => {
    const cube = model("cube { size 2 }");
    const fitted = fitFraming(cube, VIEWER_FOV, 800 / 480);
    const radius = Math.sqrt(3);
    const distance =
      (radius / Math.sin(THREE.MathUtils.degToRad(VIEWER_FOV / 2))) *
      FIT_MARGIN;
    const from = new THREE.Vector3(0.55, 0.5, 1).normalize();
    sameView(fitted, {
      position: {
        x: from.x * distance,
        y: from.y * distance,
        z: from.z * distance,
      },
      target: { x: 0, y: 0, z: 0 },
    });
    near(fitted.near, distance / 100, "near");
    near(fitted.far, distance * 100, "far");
    near(Math.hypot(FIT_DIRECTION.x, FIT_DIRECTION.y, FIT_DIRECTION.z), 1);
    assert.equal(FIT_MARGIN, 1.1);
  });

  it("holds the whole model in a wide frame, a square one and a narrow one", () => {
    const train = model(
      readFileSync(
        join(import.meta.dirname, "fixtures/upstream-examples/Train.shape"),
        "utf8",
      ),
    );
    for (const [width, height] of [
      [1600, 400],
      [800, 480],
      [480, 480],
      [320, 640],
      [120, 900],
    ]) {
      const { camera, view } = viewer(width, height);
      view.setSubject(train);
      const far = reach(camera, train);
      assert.ok(far < 1, `${width} x ${height}: a corner at ${far}`);
      // And not lost in the middle of it: the ball, not the box, is fitted.
      assert.ok(far > 0.3, `${width} x ${height}: only out to ${far}`);
    }
  });

  it("looks at a model wherever it stands, not at the origin", () => {
    const { camera, controls, view } = viewer();
    const far = cubeAt(40, 7, 12, 2);
    view.setSubject(far);
    near(controls.target.x, 40, "target x");
    near(controls.target.y, 7, "target y");
    near(controls.target.z, 12, "target z");
    assert.ok(reach(camera, far) < 1);
    // The same picture as the same cube at the origin: only moved.
    const home = fitFraming(model("cube { size 2 }"), VIEWER_FOV, 800 / 480);
    near(view.viewpoint().position.x - 40, home.position.x, "x");
    near(view.viewpoint().position.y - 7, home.position.y, "y");
    near(view.viewpoint().position.z - 12, home.position.z, "z");
  });

  it("holds a model a thousandth of a unit across and one ten thousand across, between its planes", () => {
    // How far the fitted view stands from a cube one unit across.
    const unit = new THREE.Vector3()
      .copy(
        fitFraming(model("cube { size 1 }"), VIEWER_FOV, 800 / 480).position,
      )
      .length();
    for (const size of [0.001, 1, 10000]) {
      const { camera, view } = viewer();
      const cube = model(`cube { size ${size} }`);
      view.setSubject(cube);
      const far = reach(camera, cube);
      assert.ok(far < 1 && far > 0.3, `size ${size}: out to ${far}`);
      // The same picture at every size: the planes follow the distance.
      const distance = camera.position.length();
      near(camera.near, distance / 100, `size ${size} near`);
      near(camera.far, distance * 100, `size ${size} far`);
      near(distance / size, unit, `size ${size} distance`);
    }
  });

  it("frames nothing, and a model with nothing in it, as a ball of radius 1 at the origin", () => {
    const empty = fitFraming(null, VIEWER_FOV, 1);
    assert.deepEqual(empty.target, { x: 0, y: 0, z: 0 });
    assert.deepEqual(fitFraming(new THREE.Group(), VIEWER_FOV, 1), empty);
    const { view } = viewer(480, 480);
    sameView(view.viewpoint(), empty);
  });

  it("takes the narrower angle from the frame's shape", () => {
    const half = THREE.MathUtils.degToRad(VIEWER_FOV / 2);
    near(narrowestHalfAngle(VIEWER_FOV, 2), half);
    near(narrowestHalfAngle(VIEWER_FOV, 1), half);
    near(narrowestHalfAngle(VIEWER_FOV, 0.5), Math.atan(Math.tan(half) / 2));
  });
});

describe("what decides where the camera stands", () => {
  const cube = () => model("cube { size 2 }");

  it("is the host's viewpoint, where it named one, in place of the fitted view", () => {
    const { camera, view, adjusted } = viewer();
    view.setSubject(cube());
    view.setHome(ELSEWHERE);
    sameView(view.viewpoint(), ELSEWHERE);
    const distance = framingOf(ELSEWHERE).far / 100;
    near(camera.near, distance / 100, "near");
    near(camera.far, distance * 100, "far");
    assert.equal(view.following, true);
    // Another model does not move it: the host said where to look from.
    view.setSubject(cubeAt(40, 0, 0, 9));
    sameView(view.viewpoint(), ELSEWHERE);
    // And none of it was the user's doing.
    assert.equal(adjusted(), 0);
  });

  it("is the camera looked from, over the host's and over the fitted view", () => {
    const { view, adjusted } = viewer();
    view.setSubject(cube());
    view.setHome(ELSEWHERE);
    view.look(HOME_VIEWPOINT);
    sameView(view.viewpoint(), HOME_VIEWPOINT);
    assert.equal(view.following, false);
    assert.equal(adjusted(), 0);
    // Told the host's viewpoint again (the result was written again): kept.
    view.setHome(ELSEWHERE);
    sameView(view.viewpoint(), HOME_VIEWPOINT);
  });

  it("is the user's own turn, once made: an edit and a host's viewpoint leave it", () => {
    const { view, turn, adjusted } = viewer();
    view.setSubject(cube());
    assert.equal(view.following, true);
    turn();
    assert.equal(view.following, false);
    assert.equal(adjusted(), 1);
    const turned = view.viewpoint();
    view.setSubject(cubeAt(40, 0, 0, 9));
    sameView(view.viewpoint(), turned);
    view.setHome(ELSEWHERE);
    sameView(view.viewpoint(), turned);
    assert.equal(adjusted(), 1);
  });

  it("follows an edit while nobody has turned it", () => {
    const { camera, view } = viewer();
    view.setSubject(cube());
    const moved = cubeAt(40, 0, 0, 9);
    view.setSubject(moved);
    sameView(view.viewpoint(), fitFraming(moved, VIEWER_FOV, 800 / 480));
    assert.ok(reach(camera, moved) < 1);
    // The model gone (a script that no longer builds): the empty view.
    view.setSubject(null);
    sameView(view.viewpoint(), fitFraming(null, VIEWER_FOV, 800 / 480));
  });
});

describe("reset", () => {
  it("fits again after the user turned, and follows the model again", () => {
    const { view, turn, adjusted } = viewer();
    const cube = model("cube { size 2 }");
    view.setSubject(cube);
    const fitted = view.viewpoint();
    turn();
    view.reset();
    sameView(view.viewpoint(), fitted);
    assert.equal(view.following, true);
    // Reset is not a turn of the user's: nothing to save.
    assert.equal(adjusted(), 1);
    const moved = cubeAt(0, 5, 0, 2);
    view.setSubject(moved);
    sameView(view.viewpoint(), fitFraming(moved, VIEWER_FOV, 800 / 480));
  });

  it("fits again after a camera looked from", () => {
    const { view } = viewer();
    const cube = model("cube { size 2 }");
    view.setSubject(cube);
    view.look(ELSEWHERE);
    view.reset();
    sameView(view.viewpoint(), fitFraming(cube, VIEWER_FOV, 800 / 480));
  });

  it("goes to the host's viewpoint where it named one, not to the fitted view", () => {
    const { view, turn } = viewer();
    view.setSubject(model("cube { size 2 }"));
    view.setHome(ELSEWHERE);
    turn();
    view.reset();
    sameView(view.viewpoint(), ELSEWHERE);
    // The host takes its viewpoint back: fitted from then on.
    view.setHome(null);
    sameView(
      view.viewpoint(),
      fitFraming(model("cube { size 2 }"), VIEWER_FOV, 800 / 480),
    );
  });

  it("leaves no turn still settling in the controls", () => {
    const { camera, controls, view, adjusted } = viewer();
    view.setSubject(model("cube { size 2 }"));
    const fitted = view.viewpoint();
    // A flick: the damped controls go on turning for frames after it.
    (
      controls as unknown as { _sphericalDelta: THREE.Spherical }
    )._sphericalDelta.theta = 0.3;
    controls.update();
    assert.equal(adjusted(), 1);
    view.reset();
    for (let frame = 0; frame < 5; frame++) controls.update();
    sameView(view.viewpoint(), fitted);
    assert.equal(view.following, true);
    assert.equal(adjusted(), 1);
    assert.equal(controls.enableDamping, true);
    near(
      camera.position.distanceTo(controls.target),
      framingOf(fitted).far / 100,
    );
  });
});

describe("a frame that changes shape", () => {
  const cube = () => model("cube { size 2 }");

  it("is fitted again while the view is the fitted one", () => {
    const { camera, view, adjusted } = viewer(800, 480);
    const subject = cube();
    view.setSubject(subject);
    view.resize(240, 480);
    sameView(view.viewpoint(), fitFraming(subject, VIEWER_FOV, 0.5));
    assert.ok(reach(camera, subject) < 1);
    view.resize(800, 480);
    sameView(view.viewpoint(), fitFraming(subject, VIEWER_FOV, 800 / 480));
    assert.equal(view.following, true);
    assert.equal(adjusted(), 0);
  });

  it("steps the user's own view back as it narrows, along its own line, and forward again", () => {
    const { camera, controls, view, turn, adjusted } = viewer(800, 480);
    const subject = cube();
    view.setSubject(subject);
    turn();
    const turned = view.viewpoint();
    const direction = camera.position.clone().sub(controls.target).normalize();
    const distance = camera.position.distanceTo(controls.target);
    view.resize(240, 480);
    const step =
      Math.sin(narrowestHalfAngle(VIEWER_FOV, 800 / 480)) /
      Math.sin(narrowestHalfAngle(VIEWER_FOV, 0.5));
    assert.ok(step > 1);
    near(camera.position.distanceTo(controls.target), distance * step);
    const now = camera.position.clone().sub(controls.target).normalize();
    near(now.dot(direction), 1, "the same line");
    assert.ok(reach(camera, subject) < 1);
    // Wider, with the narrower angle unchanged: nothing moves.
    view.resize(800, 480);
    sameView(view.viewpoint(), turned);
    view.resize(1600, 480);
    sameView(view.viewpoint(), turned);
    // The frame moved it, not the user: still theirs, and nothing new to save.
    assert.equal(view.following, false);
    assert.equal(adjusted(), 1);
  });

  it("steps a host's viewpoint back too, and Reset returns to it as given", () => {
    const { view } = viewer(800, 480);
    view.setSubject(cube());
    view.setHome(ELSEWHERE);
    view.resize(240, 480);
    const stepped = view.viewpoint();
    assert.ok(
      framingOf(stepped).far > framingOf(ELSEWHERE).far,
      "stepped back",
    );
    sameView({ ...stepped, position: ELSEWHERE.position }, ELSEWHERE);
    assert.equal(view.following, true);
    view.reset();
    sameView(view.viewpoint(), ELSEWHERE);
  });

  it("is not stepped back from before it had a size: a saved camera is restored as saved", () => {
    const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
    const controls = new OrbitControls(camera);
    const view = createViewerCamera(camera, controls);
    // A pane not laid out yet.
    view.resize(0, 0);
    view.look(ELSEWHERE);
    view.resize(240, 480);
    sameView(view.viewpoint(), ELSEWHERE);
    near(camera.aspect, 0.5);
  });

  it("stops listening when disposed", () => {
    const { view, turn, adjusted } = viewer();
    view.dispose();
    turn();
    assert.equal(adjusted(), 0);
    assert.equal(view.following, true);
  });
});

describe("both viewers", () => {
  const read = (path: string): string =>
    readFileSync(join(import.meta.dirname, path), "utf8");

  it("take where the camera stands from this module, and move it nowhere else", () => {
    for (const path of [
      "../src/vue/View.vue",
      "../../shapescript-mcp/src/view/stage.ts",
    ]) {
      const source = read(path);
      assert.match(source, /createViewerCamera\(camera, controls/, path);
      assert.doesNotMatch(source, /camera\.position\.(set|copy)\(/, path);
      assert.doesNotMatch(source, /controls\.target\.(set|copy)\(/, path);
      assert.doesNotMatch(source, /camera\.(near|far|aspect) =/, path);
    }
  });

  it("the View looks from its saved camera first, then the host's, and Reset drops the saved one", () => {
    const view = read("../src/vue/View.vue");
    assert.match(view, /cameraState/);
    assert.match(view, /initialCamera/);
    const open = view.slice(
      view.indexOf("function openCamera("),
      view.indexOf("function handleCameraChange("),
    );
    assert.match(open, /setHome\(hostCamera\(viewState\)\)/);
    assert.match(open, /if \(saved\) viewerCamera\.look\(saved\);/);
    assert.match(open, /else if \(fresh\) viewerCamera\.reset\(\);/);
    const reset = view.slice(
      view.indexOf("function resetCamera("),
      view.indexOf("function openCamera("),
    );
    assert.match(reset, /viewerCamera\.reset\(\)/);
    assert.match(reset, /const \{ cameraState, \.\.\.kept \}/);
    // Saved only when the user moved it.
    assert.match(view, /onAdjust: handleCameraChange/);
    assert.doesNotMatch(view, /addEventListener\("change", handleCameraChange/);
  });
});
