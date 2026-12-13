// The model on screen: a Three.js scene the user turns, with the engine's own
// lights (those of the plugin's View, so a model looks the same in both).
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  VIEWER_FOV,
  astToThreeJS,
  createViewerLighting,
  parseShapeScript,
  sceneInfoOf,
  shapeReportOf,
  type LightingMode,
  type ShapeReport,
  type Viewpoint,
} from "@gui-chat-plugin/shapescript";

/** What drawing a script told: what the report says of it, and what the
 *  engine skipped or printed. */
export interface Drawn {
  report: ShapeReport;
  skipped: string[];
}

export interface Stage {
  /** Builds the script and puts it up in place of what was there. Throws what
   *  the engine throws for a script that does not build. */
  draw(script: string): Drawn;
  /** Looks at the whole model again, from where it was first seen. */
  reset(): void;
  /** Looks from a given place at a given point, in place of the fitted view:
   *  the same picture as another viewer's from there. `reset` fits again. */
  look(view: Viewpoint): void;
  /** The lights the model is under: the default ones, or the studio ones to
   *  compare with them. Throws, and stays under the default ones, where the
   *  studio's environment map cannot be made. */
  light(mode: LightingMode): void;
  dispose(): void;
}

/** Releases what a model holds on the graphics card: taking it out of the
 *  scene drops only the reference. */
function release(root: THREE.Object3D): void {
  root.traverse((object) => {
    const held = object as Partial<THREE.Mesh>;
    held.geometry?.dispose();
    const materials = Array.isArray(held.material)
      ? held.material
      : held.material
        ? [held.material]
        : [];
    for (const material of materials) material.dispose();
  });
}

/** Where the camera looks from: above, in front and to the right. */
const FROM = new THREE.Vector3(0.55, 0.5, 1).normalize();

/** Throws where the browser gives no WebGL context. */
export function makeStage(holder: HTMLElement): Stage {
  // Transparent, so the page's own ground shows behind a model whose script
  // names no background.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  holder.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  const lighting = createViewerLighting(scene, renderer);

  let model: THREE.Object3D | undefined;

  // Drawn when something changed and while a turn is still settling, not on
  // every frame of the display: a model stands still, and a conversation may
  // hold several views.
  let frame = 0;
  const redraw = (): void => {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      // True while the damped turn is still moving; its `change` asks again.
      controls.update();
      renderer.render(scene, camera);
    });
  };
  /** Half the narrower of the camera's two angles of view. */
  const narrowest = (): number => {
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    return Math.min(half, Math.atan(Math.tan(half) * camera.aspect));
  };
  const size = (): void => {
    const width = holder.clientWidth;
    const height = holder.clientHeight;
    if (width === 0 || height === 0) return;
    renderer.setSize(width, height, false);
    // A frame made narrower sees less to either side: the camera steps back
    // by as much, along the line it is on, so what was in sight stays in
    // sight and the user's own turn and zoom are kept.
    const before = narrowest();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const after = narrowest();
    if (after !== before)
      camera.position
        .sub(controls.target)
        .multiplyScalar(Math.sin(before) / Math.sin(after))
        .add(controls.target);
    redraw();
  };
  const watcher = new ResizeObserver(size);
  watcher.observe(holder);
  size();

  /** The whole model in sight, whatever its size: a part of a millimetre and
   *  a building are both written in the same units. */
  const reset = (): void => {
    const box = model
      ? new THREE.Box3().setFromObject(model)
      : new THREE.Box3();
    const ball = box.isEmpty()
      ? new THREE.Sphere(new THREE.Vector3(), 1)
      : box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(ball.radius, 1e-6);
    // Far enough that the ball fits the narrower of the two angles of view.
    const distance = (radius / Math.sin(narrowest())) * 1.1;
    camera.position.copy(ball.center).addScaledVector(FROM, distance);
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    controls.target.copy(ball.center);
    controls.update();
    redraw();
  };

  controls.addEventListener("change", redraw);
  redraw();

  return {
    draw(script) {
      const group = astToThreeJS(parseShapeScript(script));
      if (model) {
        // (The lights hold the model, to fit the ground under it.)
        lighting.setSubject(null);
        scene.remove(model);
        release(model);
      }
      model = group;
      scene.add(group);
      lighting.setSubject(group);
      const info = sceneInfoOf(group);
      scene.background = info.background
        ? new THREE.Color(
            info.background[0],
            info.background[1],
            info.background[2],
          )
        : null;
      size();
      reset();
      return { report: shapeReportOf(group), skipped: info.warnings };
    },
    reset,
    look(view) {
      const from = new THREE.Vector3(
        view.position.x,
        view.position.y,
        view.position.z,
      );
      const target = new THREE.Vector3(
        view.target.x,
        view.target.y,
        view.target.z,
      );
      const distance = Math.max(from.distanceTo(target), 1e-6);
      camera.position.copy(from);
      camera.near = distance / 100;
      camera.far = distance * 100;
      camera.updateProjectionMatrix();
      controls.target.copy(target);
      controls.update();
      redraw();
    },
    light(mode) {
      try {
        lighting.setMode(mode);
      } finally {
        redraw();
      }
    },
    dispose() {
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", redraw);
      watcher.disconnect();
      controls.dispose();
      // Before the renderer: their environment and shadow maps are its to
      // free.
      lighting.dispose();
      if (model) release(model);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
