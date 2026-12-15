// The page `measure-lighting-quality.ts` measures in: one canvas made as both
// viewers make theirs, and a model put under the lights as they put it. For
// developers: nothing ships it.
import * as THREE from "three";
import { fitFraming } from "../src/display/camera";
import { createModelDisplay } from "../src/display/instancing";
import {
  VIEWER_FOV,
  createViewerLighting,
  type LightingMode,
} from "../src/display/lighting";
import { createModelPlayback, motionReach } from "../src/display/playback";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

export interface Asked {
  script: string;
  mode: LightingMode;
  /** False draws as before: no reflections for a metal under the default
   *  lights, and a shadow map over the whole of a motion. */
  improved: boolean;
  /** The times of a model that moves to picture, in seconds. */
  times: number[];
  frames: number;
  size: { width: number; height: number };
}

export interface Measured {
  graphics: string;
  /** Putting the model under its lights, through its first frame. */
  firstMs: number;
  /** Each frame after it, drawn and finished: of the motion for a model that
   *  moves, of one turn of the camera for any other. */
  frameMs: number[];
  /** The side of a texel of the shadow map, in the model's units. */
  texel: number | null;
  /** Textures on the graphics card, and what is left once all is disposed. */
  textures: number;
  left: number;
  pictures: string[];
}

/** The ground the pictures are put on: a light page's. */
const GROUND = "#f3f4f6";

const measure = (asked: Asked): Measured => {
  const { width, height } = asked.size;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  document.body.append(renderer.domElement);
  const gl = renderer.getContext();
  const scene = new THREE.Scene();
  const model = astToThreeJS(parseShapeScript(asked.script));
  const info = sceneInfoOf(model);
  if (info.background) scene.background = new THREE.Color(...info.background);
  const motion = motionReach(model);
  const display = createModelDisplay(model);
  scene.add(display.object);
  const framing = fitFraming(motion?.room ?? model, VIEWER_FOV, width / height);
  const camera = new THREE.PerspectiveCamera(
    VIEWER_FOV,
    width / height,
    framing.near,
    framing.far,
  );
  const home = new THREE.Vector3().copy(framing.position);
  const target = new THREE.Vector3().copy(framing.target);
  const stand = (turn: number): void => {
    camera.position
      .copy(home)
      .sub(target)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), turn)
      .add(target);
    camera.lookAt(target);
  };
  const draw = (): void => {
    renderer.render(scene, camera);
    // (A draw call only queues the work.)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  };
  stand(0);

  const started = performance.now();
  const lighting = createViewerLighting(scene, renderer, {
    metalReflections: asked.improved,
  });
  lighting.setScript(info.lights ?? null);
  if (asked.mode === "studio") lighting.setMode("studio");
  lighting.setSubject(
    model,
    display.object,
    motion?.room,
    asked.improved ? motion?.poses : undefined,
  );
  draw();
  const firstMs = performance.now() - started;

  const playback = createModelPlayback(display, { playing: true });
  playback?.listen(() => lighting.update());
  const frameMs: number[] = [];
  for (let at = 1; at <= asked.frames; at++) {
    const from = performance.now();
    const share = at / asked.frames;
    if (playback) playback.seek(playback.duration * share);
    else stand(share * Math.PI * 2);
    draw();
    frameMs.push(performance.now() - from);
  }
  stand(0);

  const key = scene.children.find(
    (one): one is THREE.DirectionalLight => one.castShadow,
  );
  const lens = key?.shadow.camera;
  const pictures = (playback ? asked.times : [0]).map((time) => {
    if (playback) {
      // As near as somebody who zooms in on it where it now is.
      playback.seek(time);
      model.updateMatrixWorld(true);
      const near = fitFraming(model, VIEWER_FOV, width / height);
      camera.position.copy(near.position);
      camera.near = near.near;
      camera.far = near.far;
      camera.lookAt(near.target.x, near.target.y, near.target.z);
      camera.updateProjectionMatrix();
    }
    draw();
    const copy = document.createElement("canvas");
    copy.width = width;
    copy.height = height;
    const context = copy.getContext("2d");
    if (!context) throw new Error("no 2D canvas");
    context.fillStyle = GROUND;
    context.fillRect(0, 0, width, height);
    renderer.render(scene, camera);
    context.drawImage(renderer.domElement, 0, 0);
    return copy.toDataURL("image/png").split(",")[1];
  });
  const { textures } = renderer.info.memory;

  // As both viewers take a model down.
  playback?.dispose();
  lighting.setSubject(null);
  scene.remove(display.object);
  display.dispose();
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const one of [mesh.material ?? []].flat()) one.dispose();
  });
  lighting.dispose();
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    graphics: String(
      gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    ),
    firstMs,
    frameMs,
    texel:
      key && lens ? (lens.right - lens.left) / key.shadow.mapSize.width : null,
    textures,
    // (All but the one table of Three.js's own every lit material reads.)
    left: renderer.info.memory.textures - 1,
    pictures,
  };
};

/** The share of pixels two pictures differ in, and how much brighter the
 *  second is where they do, of 255. */
const compare = async (
  one: string,
  other: string,
): Promise<{ changed: number; brighter: number }> => {
  const [a, b] = await Promise.all(
    [one, other].map(async (picture) => {
      const image = new Image();
      image.src = `data:image/png;base64,${picture}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2D canvas");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    }),
  );
  let changed = 0;
  let brighter = 0;
  for (let at = 0; at < a.length; at += 4) {
    const by = [0.2126, 0.7152, 0.0722].map(
      (share, channel) => share * (b[at + channel] - a[at + channel]),
    );
    if (by.every((one) => one === 0)) continue;
    changed++;
    brighter += by[0] + by[1] + by[2];
  }
  return {
    changed: changed / (a.length / 4),
    brighter: changed === 0 ? 0 : brighter / changed,
  };
};

const quality = { measure, compare };
export type Quality = typeof quality;
(window as unknown as { quality: Quality }).quality = quality;
