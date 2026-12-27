// The script of the page a viewer-quality still is drawn in
// (`renderShapeScriptStill`). Built by itself into `dist/still-page.js`
// (`vite.still.config.ts`), with the engine inside and `three` left to the
// page's import map: no entry of the package imports it, and it is the one
// module under `render/` that needs a DOM.
//
// The sheet's page is handed triangles and draws them under a light of its
// own. This one is handed the script and does what the plugin's View does
// with it: builds the model with its shaders (wood grain, noise), stands it
// under the viewers' lights (`createViewerLighting`, the script's `light`
// blocks included, or the studio rig), draws repeated shapes as the viewers
// do (`createModelDisplay`), and looks from the script's `camera` or the
// fitted view. So what it draws is the viewers' picture by the viewers' code,
// not a second description of it. It fetches the request beside itself and
// nothing else.
import * as THREE from "three";
import { createPostprocess } from "../display/postprocess";
import { createModelDisplay, setLodViewport } from "../display/instancing";
import { createViewerLighting } from "../display/lighting";
import { motionReach } from "../display/playback";
import { poseModelAt } from "../shapescript/pose";
import { grainOf } from "../shapescript/grain";
import { noiseDrawnOn } from "../shapescript/noise";
import { parseShapeScript } from "../shapescript/parser";
import { cameraAt } from "../shapescript/stage";
import { astToThreeJS, sceneInfoOf } from "../shapescript/toThreeJS";
import { stillCamera, type StillAnswer, type StillRequest } from "./stillScene";

/** What is behind a model whose script names no `background`: the viewers
 *  show their host's own ground there, and a still has none. A light grey, so
 *  a white model and the studio's shadow both stand out. */
const PAPER = 0xe6e9ed;

async function draw(): Promise<StillAnswer> {
  const response = await fetch("./still.json");
  if (!response.ok) throw new Error(`still.json: HTTP ${response.status}`);
  const request = (await response.json()) as StillRequest;

  // The faces the driver was given, if any: data in the request, like the
  // script. Nothing is fetched for them here.
  const model = astToThreeJS(
    parseShapeScript(request.script),
    request.fonts ? { fonts: request.fonts } : {},
  );
  const info = sceneInfoOf(model);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(request.width, request.height, false);
  renderer.setClearColor(PAPER, 1);

  const scene = new THREE.Scene();
  scene.background = info.background
    ? new THREE.Color(
        info.background[0],
        info.background[1],
        info.background[2],
      )
    : null;
  const lighting = createViewerLighting(scene, renderer);
  // A still at a time is a frame of the viewers' playback, fitted as that is:
  // to the room the whole motion takes. (The model is at time 0 again after
  // the reading.) With no time, nothing here differs from before.
  const motion = request.time === undefined ? null : motionReach(model);
  const reach = motion?.room ?? null;
  const display = createModelDisplay(model);
  scene.add(display.object);
  lighting.setScript(info.lights ?? null);
  if (request.lighting === "studio") {
    try {
      lighting.setMode("studio");
    } catch {
      // The default rig is entered again, and the answer says so.
    }
  }
  lighting.setSubject(model, display.object, reach, motion?.poses);
  if (request.time !== undefined) {
    // The one evaluator, then what is drawn brought up to it, as a frame of a
    // playback is.
    poseModelAt(model, request.time);
    display.sync();
    lighting.update();
    // (The script's lights and camera that move, as they are then.)
    lighting.setTime(request.time);
  }

  const aspect = request.width / request.height;
  const view = stillCamera(
    reach ?? model,
    info.camera && cameraAt(info.camera, request.time ?? 0, aspect),
    request,
    aspect,
  );
  const camera = new THREE.PerspectiveCamera(
    view.fov,
    aspect,
    view.framing.near,
    view.framing.far,
  );
  camera.position.copy(view.framing.position);
  setLodViewport(camera, renderer.domElement.height);
  camera.lookAt(
    view.framing.target.x,
    view.framing.target.y,
    view.framing.target.z,
  );

  if (info.postprocess) {
    const fx = createPostprocess(renderer, info.postprocess, info.volumes);
    try {
      fx.render(scene, camera, request.time);
    } finally {
      fx.dispose();
    }
  } else renderer.render(scene, camera);
  const png = renderer.domElement.toDataURL("image/png");

  const materials = new Set<THREE.Material>();
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh)
      for (const material of [mesh.material].flat()) materials.add(material);
  });
  const count = (has: (material: THREE.Material) => boolean): number =>
    [...materials].filter(has).length;
  return {
    png,
    drawn: {
      camera: view.from,
      fov: view.fov,
      lighting: lighting.mode,
      scriptLights:
        lighting.mode === "default" ? (info.lights?.length ?? 0) : 0,
      grain: count((material) => grainOf(material) !== undefined),
      noise: count(noiseDrawnOn),
      reflections: lighting.reflections,
    },
  };
}

const answer = (value: StillAnswer): void => {
  (window as unknown as { __shapeStill: StillAnswer }).__shapeStill = value;
};
draw().then(answer, (error: unknown) =>
  answer({ error: error instanceof Error ? error.message : String(error) }),
);
