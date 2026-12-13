// Where a viewer's camera stands: fitted to the model, at a viewpoint a host
// named, or where the user turned it to. One module for the plugin's View and
// the MCP view, so a model opens framed alike in both and Reset means the same
// thing. Nothing here touches the DOM.
//
// What decides where the camera is, first to last:
//   1. the user's own turn, pan or zoom, once made, and a camera looked from
//      with `look` (the View's saved one). Kept through a change of the model
//      and a change of the frame.
//   2. the host's viewpoint (`setHome`), where it named one.
//   3. the fitted view: the whole model in sight, whatever its size and
//      wherever it stands.
// `reset` forgets 1 and goes to 2, or to 3 where there is no 2.
import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Viewpoint } from "./comparison";

/** Where the fitted view looks from: above, in front and to the right. */
export const FIT_DIRECTION: Readonly<{ x: number; y: number; z: number }> =
  (() => {
    const { x, y, z } = new THREE.Vector3(0.55, 0.5, 1).normalize();
    return { x, y, z };
  })();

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

/** The whole model in sight: its bounding ball inside the narrower of the two
 *  angles of view, seen from FIT_DIRECTION. Nothing to show (no model, or one
 *  with nothing in it) is framed as a ball of radius 1 at the origin. */
export function fitFraming(
  subject: THREE.Object3D | null,
  fov: number,
  aspect: number,
): Framing {
  const box = subject
    ? new THREE.Box3().setFromObject(subject)
    : new THREE.Box3();
  const ball = box.isEmpty()
    ? new THREE.Sphere(new THREE.Vector3(), 1)
    : box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(ball.radius, 1e-6);
  const distance =
    (radius / Math.sin(narrowestHalfAngle(fov, aspect))) * FIT_MARGIN;
  const { x, y, z } = ball.center;
  return {
    position: {
      x: x + FIT_DIRECTION.x * distance,
      y: y + FIT_DIRECTION.y * distance,
      z: z + FIT_DIRECTION.z * distance,
    },
    target: { x, y, z },
    ...depthAt(distance),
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
   *  and no host viewpoint is set; otherwise the camera stays. */
  setSubject(subject: THREE.Object3D | null): void;
  /** The host's viewpoint, in place of the fitted view, or null for none.
   *  Gone to while `following`; otherwise the camera stays. */
  setHome(view: Viewpoint | null): void;
  /** Looks from a given place, as the user left it: kept until `reset`. */
  look(view: Viewpoint): void;
  /** The host's viewpoint, or the fitted view where it named none. */
  reset(): void;
  /** The frame's size, in any unit. A fitted view is fitted to the new
   *  shape; any other steps back along its own line by as much as the frame
   *  narrowed (and forward as it widened), so what was in sight stays in
   *  sight. A frame with no size is ignored. */
  resize(width: number, height: number): void;
  /** Where the camera is now. */
  viewpoint(): Viewpoint;
  /** Stops listening to the controls. */
  dispose(): void;
}

/** Puts `camera` and `controls` under the rules at the top of this file. The
 *  camera's own `fov` is the angle fitted to. */
export function createViewerCamera(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  options: ViewerCameraOptions = {},
): ViewerCamera {
  let subject: THREE.Object3D | null = null;
  let home: Viewpoint | null = null;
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

  const goHome = (): void =>
    frame(
      home ? framingOf(home) : fitFraming(subject, camera.fov, camera.aspect),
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
      if (following) goHome();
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
      if (following && !home) return goHome();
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
