// Where a viewer's camera stands: fitted to the model, where the script's
// `camera` put it, at a viewpoint a host named, or where the user turned it to. One module for the plugin's View and
// the MCP view, so a model opens framed alike in both and Reset means the same
// thing. Nothing here touches the DOM.
//
// What decides where the camera is, first to last:
//   1. the user's own turn, pan or zoom, once made, and a camera looked from
//      with `look` (the View's saved one). Kept through a change of the model
//      and a change of the frame.
//   2. the host's viewpoint (`setHome`), where it named one.
//   3. the script's own `camera` block (`setScript`), where it has one. What
//      the block leaves out is filled in from the model (`scriptFraming`).
//   4. the fitted view: the whole model in sight, whatever its size and
//      wherever it stands.
// `reset` forgets 1 and goes to 2, to 3 where there is no 2, or to 4.
//
// The angle of view is the script camera's while 3 is where `reset` goes (no
// host viewpoint), also once the user has turned from there: its `fov`, or
// SCRIPT_CAMERA_FOV where it names none. With a host viewpoint, or with no
// camera in the script, it is the viewer's own.
import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Viewpoint } from "./comparison";
import { cameraAt } from "../shapescript/stage";
import type { ScriptCamera } from "../shapescript/toThreeJS";

/** Where the fitted view looks from: above, in front and to the right. */
export const FIT_DIRECTION: Readonly<{ x: number; y: number; z: number }> =
  (() => {
    const { x, y, z } = new THREE.Vector3(0.55, 0.5, 1).normalize();
    return { x, y, z };
  })();

/** The vertical angle of view, in degrees, of a script camera that names no
 *  `fov`: upstream's default for a camera (shapescript.info/mac/cameras.html).
 *  Not the viewer's own angle (VIEWER_FOV, 50°), which a script with no
 *  camera and a host's viewpoint are seen through. */
export const SCRIPT_CAMERA_FOV = 60;

/** How much farther than touching the frame the fitted view stands. */
export const FIT_MARGIN = 1.1;

/** The near plane is this many times nearer than what is looked at, and the
 *  far plane as many times farther: a part of a millimetre and a building are
 *  both written in the same units. */
const DEPTH_RANGE = 100;

/** A viewpoint, and the planes the camera sees between from there. */
export interface Framing extends Viewpoint {
  near: number;
  far: number;
}

/** Half the narrower of a camera's two angles of view, in radians: a frame
 *  taller than wide sees less to either side than up and down. `fov` is the
 *  vertical angle, in degrees. */
export function narrowestHalfAngle(fov: number, aspect: number): number {
  const half = THREE.MathUtils.degToRad(fov / 2);
  return Math.min(half, Math.atan(Math.tan(half) * aspect));
}

/** The planes for a camera that far from what it looks at. */
function depthAt(distance: number): { near: number; far: number } {
  return { near: distance / DEPTH_RANGE, far: distance * DEPTH_RANGE };
}

/** A viewpoint as given, with the planes that suit its distance. */
export function framingOf(view: Viewpoint): Framing {
  const distance = Math.max(
    new THREE.Vector3(
      view.position.x,
      view.position.y,
      view.position.z,
    ).distanceTo(
      new THREE.Vector3(view.target.x, view.target.y, view.target.z),
    ),
    1e-6,
  );
  return {
    position: { ...view.position },
    target: { ...view.target },
    ...depthAt(distance),
  };
}

/** What a camera frames: a model, the room a model takes (for one that
 *  moves, about everywhere its playback takes it: `motionBounds`), or
 *  nothing. */
export type Framed = THREE.Object3D | THREE.Box3 | null;

/** The ball a model is framed as. Nothing to show (no model, or one with
 *  nothing in it) is a ball of radius 1 at the origin. */
function ballOf(subject: Framed): THREE.Sphere {
  const box = !subject
    ? new THREE.Box3()
    : (subject as THREE.Box3).isBox3
      ? (subject as THREE.Box3)
      : new THREE.Box3().setFromObject(subject as THREE.Object3D);
  const ball = box.isEmpty()
    ? new THREE.Sphere(new THREE.Vector3(), 1)
    : box.getBoundingSphere(new THREE.Sphere());
  ball.radius = Math.max(ball.radius, 1e-6);
  return ball;
}

type Direction = Readonly<{ x: number; y: number; z: number }>;

/** The whole of `ball` in sight, seen from the side `from` points to. */
function fitFrom(
  ball: THREE.Sphere,
  from: Direction,
  fov: number,
  aspect: number,
): Framing {
  const distance =
    (ball.radius / Math.sin(narrowestHalfAngle(fov, aspect))) * FIT_MARGIN;
  const { x, y, z } = ball.center;
  return {
    position: {
      x: x + from.x * distance,
      y: y + from.y * distance,
      z: z + from.z * distance,
    },
    target: { x, y, z },
    ...depthAt(distance),
  };
}

/** The whole model in sight: its bounding ball inside the narrower of the two
 *  angles of view, seen from FIT_DIRECTION. Nothing to show (no model, or one
 *  with nothing in it) is framed as a ball of radius 1 at the origin. */
export function fitFraming(
  subject: Framed,
  fov: number,
  aspect: number,
  /** The side to see it from, in place of FIT_DIRECTION: a unit vector. */
  from: Readonly<{ x: number; y: number; z: number }> = FIT_DIRECTION,
): Framing {
  return fitFrom(ballOf(subject), from, fov, aspect);
}

/** Where a script's `camera` block puts the camera, with what it leaves out
 *  filled in from the model:
 *
 *  - `position` and `orientation`: stands there and looks that way. What the
 *    viewer turns about is the point on that line nearest the model's middle.
 *  - `position` alone: stands there and looks at the model's middle.
 *  - `orientation` alone: looks that way at the whole model, from as far as
 *    the fitted view stands.
 *  - neither (a `fov` alone): the fitted view.
 *
 *  A camera standing on the model's middle with no orientation has nowhere to
 *  look: the fitted view. `fov` is the angle the camera has by then (the
 *  script's or SCRIPT_CAMERA_FOV, set by `createViewerCamera`). */
export function scriptFraming(
  script: ScriptCamera,
  subject: Framed,
  fov: number,
  aspect: number,
): Framing {
  const ball = ballOf(subject);
  const { position, direction, look } = script;
  if (look) {
    // It looks at the point its `target` says: from where it stands, or,
    // where it says not, from where the fitted view would stand.
    const at = new THREE.Vector3(look.x, look.y, look.z);
    if (!position)
      return fitFrom(
        new THREE.Sphere(at, ball.radius),
        FIT_DIRECTION,
        fov,
        aspect,
      );
    const from = new THREE.Vector3(position.x, position.y, position.z);
    const distance = from.distanceTo(at);
    if (distance > ball.radius * 1e-6)
      return {
        position: { ...position },
        target: { ...look },
        near: distance / DEPTH_RANGE,
        far: (from.distanceTo(ball.center) + ball.radius) * DEPTH_RANGE,
      };
  }
  if (!position) {
    if (!direction) return fitFrom(ball, FIT_DIRECTION, fov, aspect);
    const { x, y, z } = direction;
    return fitFrom(ball, { x: -x, y: -y, z: -z }, fov, aspect);
  }
  const from = new THREE.Vector3(position.x, position.y, position.z);
  const toMiddle = ball.center.clone().sub(from);
  const apart = toMiddle.length();
  let target: THREE.Vector3;
  if (direction) {
    const along = new THREE.Vector3(direction.x, direction.y, direction.z);
    const ahead = toMiddle.dot(along);
    // A model behind the camera, or beside it: turn about a point as far
    // ahead as the model is away, so a turn can still bring it in sight.
    const reach =
      ahead > ball.radius * 1e-6 ? ahead : Math.max(apart, ball.radius);
    target = from.clone().addScaledVector(along, reach);
  } else {
    if (apart <= ball.radius * 1e-6)
      return fitFrom(ball, FIT_DIRECTION, fov, aspect);
    target = ball.center;
  }
  const distance = from.distanceTo(target);
  return {
    position: { ...position },
    target: { x: target.x, y: target.y, z: target.z },
    // The far side of the model too, where the camera stands close to it.
    near: distance / DEPTH_RANGE,
    far: (distance + ball.radius) * DEPTH_RANGE,
  };
}

export interface ViewerCameraOptions {
  /** Called when the user turned, panned or zoomed: not for a move this
   *  module made itself. */
  onAdjust?: () => void;
}

export interface ViewerCamera {
  /** True while the camera is where `reset` would put it: it then follows a
   *  change of the model. False once the user moved it, or after `look`. */
  readonly following: boolean;
  /** The model to frame, or null for none. Fitted again while `following`
   *  and no host viewpoint is set; otherwise the camera stays. A model that
   *  moves is given as the room it takes over its motion, so the view is the
   *  same whenever in its playback it is fitted. */
  setSubject(subject: Framed): void;
  /** The host's viewpoint, in place of the script's camera and the fitted
   *  view, or null for none. Gone to while `following`; otherwise the camera
   *  stays. */
  setHome(view: Viewpoint | null): void;
  /** The script's `camera` block (`sceneInfoOf(model).camera`), in place of
   *  the fitted view, or null for none. Gone to while `following` and no host
   *  viewpoint is set; otherwise the camera stays. Its `fov`, or
   *  SCRIPT_CAMERA_FOV where it has none, is the camera's angle of view
   *  while no host viewpoint is set. */
  setScript(script: ScriptCamera | null): void;
  /** The time of the model's playback, in seconds, for a script camera that
   *  moves or follows something (`key`, `target`): while `following` and no
   *  host viewpoint is set, it goes where the script has it then
   *  (`cameraAt`, read where the model now stands), and Reset and a change
   *  of the frame's shape go there too. Any other camera stays. */
  setTime(time: number): void;
  /** Looks from a given place, as the user left it: kept until `reset`. */
  look(view: Viewpoint): void;
  /** The host's viewpoint; where it named none, the script's camera; where
   *  the script has none, the fitted view. */
  reset(): void;
  /** The frame's size, in any unit. A fitted view (also a script camera's
   *  that names no position) is fitted to the new shape; any other steps back along its own line by as much as the frame
   *  narrowed (and forward as it widened), so what was in sight stays in
   *  sight. A frame with no size is ignored. */
  resize(width: number, height: number): void;
  /** Where the camera is now. */
  viewpoint(): Viewpoint;
  /** Stops listening to the controls. */
  dispose(): void;
}

/** Puts `camera` and `controls` under the rules at the top of this file. The
 *  `fov` the camera comes with is the viewer's own angle: what a model with
 *  no script camera is fitted to and a host's viewpoint is seen through, and
 *  what a script camera's angle stands in for. */
export function createViewerCamera(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  options: ViewerCameraOptions = {},
): ViewerCamera {
  let subject: Framed = null;
  let home: Viewpoint | null = null;
  let script: ScriptCamera | null = null;
  /** The playback's time, which a script camera that moves is read at. */
  let time = 0;
  const ownFov = camera.fov;
  let following = true;
  /** True once the frame has had a size: the first one is nothing to step
   *  back from. */
  let sized = false;
  /** True while this module moves the camera: the controls say `change` for
   *  that too, and it is not the user's. */
  let moving = false;

  const narrowest = (): number => narrowestHalfAngle(camera.fov, camera.aspect);

  /** Runs a move of this module's own, from controls with no turn left in
   *  them: a damped turn still settling would carry on from the new place
   *  and read as the user's. */
  const move = (to: () => void): void => {
    moving = true;
    const damped = controls.enableDamping;
    try {
      controls.enableDamping = false;
      controls.update();
      to();
      camera.updateProjectionMatrix();
      controls.update();
    } finally {
      controls.enableDamping = damped;
      moving = false;
    }
  };

  const frame = ({ position, target, near, far }: Framing): void =>
    move(() => {
      camera.position.set(position.x, position.y, position.z);
      camera.near = near;
      camera.far = far;
      controls.target.set(target.x, target.y, target.z);
    });

  /** The angle of view for the host's viewpoint and the script as they now
   *  are. */
  const lens = (): void => {
    const shot = script && cameraAt(script, time, camera.aspect);
    const fov = home || !shot ? ownFov : (shot.fov ?? SCRIPT_CAMERA_FOV);
    if (camera.fov === fov) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  };

  const goHome = (): void =>
    frame(
      home
        ? framingOf(home)
        : script
          ? scriptFraming(
              cameraAt(script, time, camera.aspect),
              subject,
              camera.fov,
              camera.aspect,
            )
          : fitFraming(subject, camera.fov, camera.aspect),
    );

  const changed = (): void => {
    if (moving) return;
    following = false;
    options.onAdjust?.();
  };
  controls.addEventListener("change", changed);

  return {
    get following() {
      return following;
    },
    setSubject(next) {
      subject = next;
      if (following && !home) goHome();
    },
    setHome(view) {
      home = view;
      lens();
      if (following) goHome();
    },
    setScript(next) {
      script = next;
      lens();
      if (following && !home) goHome();
    },
    setTime(next) {
      time = Number.isFinite(next) ? next : 0;
      if (!script?.stage || !following || home) return;
      lens();
      goHome();
    },
    look(view) {
      following = false;
      frame(framingOf(view));
    },
    reset() {
      following = true;
      goHome();
    },
    resize(width, height) {
      if (!(width > 0 && height > 0)) return;
      const before = narrowest();
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const first = !sized;
      sized = true;
      // (A script camera that says where it stands is a viewpoint as the
      // host's is; one that does not is fitted, so fitted again. One that
      // moves is where it is at the time, whatever the frame.)
      if (following && !home && (!script?.position || script.stage))
        return goHome();
      const step = Math.sin(before) / Math.sin(narrowest());
      if (first || step === 1) return;
      move(() => {
        camera.position
          .sub(controls.target)
          .multiplyScalar(step)
          .add(controls.target);
        camera.near *= step;
        camera.far *= step;
      });
    },
    viewpoint() {
      const { position } = camera;
      const { target } = controls;
      return {
        position: { x: position.x, y: position.y, z: position.z },
        target: { x: target.x, y: target.y, z: target.z },
      };
    },
    dispose() {
      controls.removeEventListener("change", changed);
    },
  };
}
