// The page `measure-instancing.ts` measures in: one canvas made as both
// viewers make theirs, the lights and the fitted view both share, and a model
// drawn either as itself ("plain": a draw call a mesh and a material) or as
// what the viewers now draw for it (`createModelDisplay`: its repeats as
// instances). For developers: nothing ships it.
import * as THREE from "three";
import { fitFraming, type Framing } from "../src/display/camera";
import {
  createModelDisplay,
  type ModelDisplayStats,
} from "../src/display/instancing";
import {
  VIEWER_FOV,
  createViewerLighting,
  type LightingMode,
  type ViewerLighting,
} from "../src/display/lighting";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

export interface Opened {
  graphics: string;
  /** The script to a model, and the model to what is drawn for it. */
  buildMs: number;
  displayMs: number;
  stats: ModelDisplayStats;
  /** The model itself: its meshes, and the geometries and materials they
   *  hold, each counted once. */
  meshes: number;
  geometries: number;
  materials: number;
}

export interface Measured {
  /** Entering the lights through the first frame: shaders, buffers, maps. */
  firstMs: number;
  /** Each frame of one turn about the model, drawn and finished. */
  frameMs: number[];
  /** Of the last frame: draw calls (a shadow's with them) and triangles. */
  calls: number;
  triangles: number;
  /** What the renderer holds: geometries, and the bytes of every buffer
   *  given to the graphics card since the page opened. */
  held: number;
  bufferBytes: number;
  /** The picture from the fitted view: a PNG, and its pixels (RGBA). */
  picture: string;
  pixels: string;
}

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let lighting: ViewerLighting;
let home: Framing;
let bufferBytes = 0;

/** Counts what is handed to the graphics card: three gives a buffer (the
 *  vertices, the index, the instances' matrices) its data in this call. */
function countBuffers(gl: WebGL2RenderingContext | WebGLRenderingContext) {
  const { bufferData } = gl;
  gl.bufferData = function (this: unknown, ...args: unknown[]) {
    const data = args[1];
    bufferBytes +=
      typeof data === "number"
        ? data
        : ((data as ArrayBufferView | null)?.byteLength ?? 0);
    return Reflect.apply(bufferData, this, args);
  } as typeof gl.bufferData;
}

/** Waits for the graphics card: a draw call only queues the work. */
function finish(): void {
  const gl = renderer.getContext();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}

function stand(turn: number): void {
  const { position, target } = home;
  const from = new THREE.Vector3(position.x, position.y, position.z);
  const at = new THREE.Vector3(target.x, target.y, target.z);
  from
    .sub(at)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), turn)
    .add(at);
  camera.position.copy(from);
  camera.lookAt(at);
  camera.updateMatrixWorld();
}

function read(): { picture: string; pixels: string } {
  const { width, height } = renderer.domElement;
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const context = copy.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2D canvas");
  context.drawImage(renderer.domElement, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  let binary = "";
  for (let at = 0; at < data.length; at += 0x8000)
    binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
  return {
    picture: copy.toDataURL("image/png").split(",")[1] as string,
    pixels: btoa(binary),
  };
}

const instancing = {
  /** Puts the model up on a canvas of `size`, under the default lights,
   *  seen as both viewers first see it. */
  open(
    script: string,
    instanced: boolean,
    size: { width: number; height: number },
  ): Opened {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(size.width, size.height, false);
    document.body.append(renderer.domElement);
    const gl = renderer.getContext();
    if (gl.isContextLost()) throw new Error("the WebGL context is lost");
    countBuffers(gl);
    scene = new THREE.Scene();
    lighting = createViewerLighting(scene, renderer);

    let from = performance.now();
    const model = astToThreeJS(parseShapeScript(script));
    const buildMs = performance.now() - from;
    from = performance.now();
    const display = createModelDisplay(model, { instancing: instanced });
    const displayMs = performance.now() - from;
    scene.add(display.object);
    lighting.setSubject(model, display.object);
    const info = sceneInfoOf(model);
    lighting.setScript(info.lights ?? null);
    scene.background = info.background
      ? new THREE.Color(...info.background)
      : null;

    // The fitted view, from the model itself: the same either way.
    const aspect = size.width / size.height;
    home = fitFraming(model, VIEWER_FOV, aspect);
    camera = new THREE.PerspectiveCamera(
      VIEWER_FOV,
      aspect,
      home.near,
      home.far,
    );

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    let meshes = 0;
    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshes++;
      geometries.add(mesh.geometry);
      for (const material of [mesh.material].flat()) materials.add(material);
    });
    const named = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      graphics: String(
        gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      ),
      buildMs,
      displayMs,
      stats: display.stats,
      meshes,
      geometries: geometries.size,
      materials: materials.size,
    };
  },

  /** Draws the first frame under `mode`, then a turn about the model of
   *  `frames` frames, then the fitted view again, which is the picture. */
  measure(mode: LightingMode, frames: number): Measured {
    const draw = (): void => {
      renderer.render(scene, camera);
      finish();
    };
    const started = performance.now();
    lighting.setMode(mode);
    stand(0);
    draw();
    const firstMs = performance.now() - started;
    const frameMs: number[] = [];
    for (let at = 1; at <= frames; at++) {
      const from = performance.now();
      stand((at / frames) * Math.PI * 2);
      draw();
      frameMs.push(performance.now() - from);
    }
    stand(0);
    draw();
    return {
      firstMs,
      frameMs,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      held: renderer.info.memory.geometries,
      bufferBytes,
      ...read(),
    };
  },
};

export type Instancing = typeof instancing;
(window as unknown as { instancing: Instancing }).instancing = instancing;
