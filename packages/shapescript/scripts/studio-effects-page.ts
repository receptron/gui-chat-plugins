// The page `measure-studio-effects.ts` measures in: one canvas made as both
// viewers make theirs, the lights both viewers share (`createViewerLighting`),
// and, only here, ambient occlusion from Three.js's own post-processing
// (`EffectComposer`, `GTAOPass`, `OutputPass`). For developers: nothing ships
// it, and neither viewer imports any of it.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import type { Viewpoint } from "../src/display/comparison";
import {
  VIEWER_FOV,
  createViewerLighting,
  type LightingMode,
  type StudioSettings,
  type ViewerLighting,
} from "../src/display/lighting";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

/** One way to draw the model: a rig, what of the studio rig is switched, and
 *  whether the frame goes through the composer, with or without the AO pass. */
export interface Variant {
  name: string;
  mode: LightingMode;
  settings?: Partial<StudioSettings>;
  /** "composer" is the post-processing chain with no effect in it: what the
   *  chain itself costs and changes, apart from the occlusion. */
  post?: "composer" | "ao";
}

export interface Measured {
  /** Entering the variant through its first frame: shaders, maps, targets. */
  firstMs: number;
  /** Each frame of one turn about the model, drawn and finished. */
  frameMs: number[];
  /** The picture from the fixed viewpoint, on the page's ground, as a PNG. */
  picture: string;
  /** The occlusion alone (white where nothing is occluded), where there is
   *  an AO pass. */
  occlusion?: string;
}

export interface Difference {
  /** Share of pixels with any channel different, and with another alpha. */
  changed: number;
  alphaChanged: number;
  /** The largest difference in alpha, of 255. */
  alphaMost: number;
  /** Share of pixels that are covered (alpha above half) in one and not in
   *  the other: the outline the viewers and their hosts rely on. */
  coverChanged: number;
  /** Mean change in brightness of the picture on the page's ground, of 255:
   *  below 0 is darker. */
  brightness: number;
  /** Share of pixels brighter by more than BRIGHTER of 255. Occlusion only
   *  takes light away, so under it these are faults. */
  brighter: number;
}

/** The ground the pictures are put on: a light page's. */
const GROUND = "#f3f4f6";
/** The occlusion's reach, as a share of the model's bounding ball's radius:
 *  the pass takes it in the model's own units, and the models differ in size
 *  by more than ten times. */
const AO_REACH = 0.15;
/** How much brighter a pixel is, of 255, to be counted as brighter: above
 *  what rounding and an edge's smoothing move it by. */
const BRIGHTER = 16;

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let lighting: ViewerLighting;
let home: Viewpoint;
let radius = 1;
const pixels = new Map<string, ImageData>();

/** Waits for the graphics card: a draw call only queues the work. */
function finish(): void {
  const gl = renderer.getContext();
  renderer.setRenderTarget(null);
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

/** What is on the canvas now, as it is and on the page's ground. */
function read(): { data: ImageData; picture: string } {
  const { width, height } = renderer.domElement;
  const copy = document.createElement("canvas");
  copy.width = width;
  copy.height = height;
  const context = copy.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2D canvas");
  context.drawImage(renderer.domElement, 0, 0);
  const data = context.getImageData(0, 0, width, height);
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = GROUND;
  context.fillRect(0, 0, width, height);
  return { data, picture: copy.toDataURL("image/png").split(",")[1] };
}

/** The post-processing chain, drawing to the canvas. Its target is
 *  multisampled as the canvas is, so an edge is as smooth with it as
 *  without. */
function chain(ao: boolean): { composer: EffectComposer; gtao?: GTAOPass } {
  const { width, height } = renderer.domElement;
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  let gtao: GTAOPass | undefined;
  if (ao) {
    gtao = new GTAOPass(scene, camera, width, height);
    gtao.updateGtaoMaterial({ radius: radius * AO_REACH });
    composer.addPass(gtao);
  }
  // Tone mapping and the colour space: the renderer applies neither when it
  // draws to a target, so the chain ends with the pass that does.
  composer.addPass(new OutputPass());
  return { composer, gtao };
}

const effects = {
  /** Puts the model up on a canvas of `size`, under the default lights. */
  open(
    shape: { script: string; camera: Viewpoint },
    size: { width: number; height: number },
  ): string {
    // As both viewers make theirs: antialiased, and transparent where the
    // model is not.
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(size.width, size.height, false);
    document.body.append(renderer.domElement);
    scene = new THREE.Scene();
    lighting = createViewerLighting(scene, renderer);
    const model = astToThreeJS(parseShapeScript(shape.script));
    scene.add(model);
    lighting.setSubject(model);
    lighting.setScript(sceneInfoOf(model).lights ?? null);
    radius = new THREE.Box3()
      .setFromObject(model)
      .getBoundingSphere(new THREE.Sphere()).radius;
    home = shape.camera;
    const { position, target } = home;
    const distance = new THREE.Vector3(
      position.x - target.x,
      position.y - target.y,
      position.z - target.z,
    ).length();
    // The viewers' own planes: a hundredth and a hundred times the distance.
    camera = new THREE.PerspectiveCamera(
      VIEWER_FOV,
      size.width / size.height,
      distance / 100,
      distance * 100,
    );
    const gl = renderer.getContext();
    if (gl.isContextLost()) throw new Error("the WebGL context is lost");
    const named = gl.getExtension("WEBGL_debug_renderer_info");
    return String(
      gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    );
  },

  /** Draws the model one way: the first frame, a turn about the model of
   *  `frames` frames, and the picture from the fixed viewpoint, kept under
   *  `key` to compare. Leaves the default lights and nothing of its own. */
  measure(variant: Variant, frames: number, key: string): Measured {
    const started = performance.now();
    lighting.setMode(variant.mode, variant.settings);
    const post = variant.post ? chain(variant.post === "ao") : undefined;
    const draw = (): void => {
      if (post) post.composer.render();
      else renderer.render(scene, camera);
      finish();
    };
    try {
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
      const { data, picture } = read();
      pixels.set(key, data);
      let occlusion: string | undefined;
      if (post?.gtao) {
        post.gtao.output = GTAOPass.OUTPUT.Denoise;
        draw();
        occlusion = read().picture;
      }
      return { firstMs, frameMs, picture, occlusion };
    } finally {
      if (post) {
        for (const pass of post.composer.passes) pass.dispose();
        // (Its two targets with it.)
        post.composer.dispose();
        renderer.setRenderTarget(null);
      }
      lighting.setMode("default");
    }
  },

  /** How the picture kept under `to` differs from the one under `from`. */
  compare(from: string, to: string): Difference {
    const a = pixels.get(from)?.data;
    const b = pixels.get(to)?.data;
    if (!a || !b || a.length !== b.length)
      throw new Error(`nothing to compare: ${from}, ${to}`);
    // The page's ground, to put both on.
    const ground = new THREE.Color(GROUND).convertLinearToSRGB();
    const under = [ground.r * 255, ground.g * 255, ground.b * 255];
    const luma = (data: Uint8ClampedArray, at: number): number => {
      const alpha = data[at + 3] / 255;
      const over = (channel: number): number =>
        data[at + channel] * alpha + under[channel] * (1 - alpha);
      return 0.2126 * over(0) + 0.7152 * over(1) + 0.0722 * over(2);
    };
    const count = a.length / 4;
    let changed = 0;
    let alphaChanged = 0;
    let alphaMost = 0;
    let coverChanged = 0;
    let brightness = 0;
    let brighter = 0;
    for (let at = 0; at < a.length; at += 4) {
      const alpha = Math.abs(a[at + 3] - b[at + 3]);
      if (alpha > 0) alphaChanged++;
      alphaMost = Math.max(alphaMost, alpha);
      if (a[at + 3] > 127 !== b[at + 3] > 127) coverChanged++;
      if (
        alpha > 0 ||
        a[at] !== b[at] ||
        a[at + 1] !== b[at + 1] ||
        a[at + 2] !== b[at + 2]
      )
        changed++;
      const lit = luma(b, at) - luma(a, at);
      brightness += lit;
      if (lit > BRIGHTER) brighter++;
    }
    return {
      changed: changed / count,
      alphaChanged: alphaChanged / count,
      alphaMost,
      coverChanged: coverChanged / count,
      brightness: brightness / count,
      brighter: brighter / count,
    };
  },
};

export type Effects = typeof effects;
(window as unknown as { effects: Effects }).effects = effects;
