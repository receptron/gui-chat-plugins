// The page `still-study.ts` renders in: one model under the studio rig, drawn
// by the viewers' own renderer and then path traced, and what Blender needs
// to render the same scene (`still-study-blender.py`). For developers:
// nothing ships it, and neither viewer imports any of it.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { WebGPURenderer } from "three/webgpu";
// Not a dependency of this package: the driver resolves it in the directory
// it is given as `--modules`.
import {
  TRANSMISSIVE_BACKGROUND_ENVIRONMENT,
  WebGPUPathTracer,
} from "three-gpu-pathtracer/webgpu";
import { fitFraming, framingOf, type Framing } from "../src/display/camera";
import type { Viewpoint } from "../src/display/comparison";
import {
  DEFAULT_LIGHTING,
  STUDIO_LIGHTING,
  VIEWER_FOV,
  createViewerLighting,
  type ViewerLighting,
} from "../src/display/lighting";
import { sceneToGlb } from "../src/export/glb";
import { grainOf } from "../src/shapescript/grain";
import { noiseOf } from "../src/shapescript/noise";
import { parseShapeScript } from "../src/shapescript/parser";
import { withoutTextures } from "../src/shapescript/textures";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

/** The ground the tracers stand the model on, and what all three renderers
 *  show behind it. The viewer's own ground draws only a shadow. */
const GROUND = new THREE.Color(0xc8ccd2);
/** The room as a picture of every direction, as the tracers take it. */
const ROOM = { width: 512, height: 256 };
/** What a tracer makes of `opacity` below 1, which the viewers blend: that
 *  share of the light is refracted through the solid instead. The study's
 *  choice; ShapeScript has no word for it. */
const IOR = 1.5;

export interface Picture {
  /** A PNG, and its pixels (RGBA, the top row first), both in base64. */
  png: string;
  rgba: string;
}

/** The scene as a tracer needs it, in the model's own coordinates (y up). */
export interface Staged {
  size: { width: number; height: number };
  camera: Framing & { fov: number };
  /** The studio rig's key light: where it shines from, and how strongly. */
  key: { toward: number[]; intensity: number };
  /** The room: `width * height` RGBA floats, the bottom row first, a
   *  direction's column and row those of Three.js's equirectangular map. */
  room: { width: number; height: number; intensity: number; floats: string };
  ground: { centre: number[]; side: number; color: number[] };
  ior: number;
  glb: string;
  triangles: number;
  /** The model's materials, each counted once, and how many of them have
   *  what only the viewers' own shaders draw (`grain`, `noise`) or are
   *  blended (`opacity` below 1). */
  materials: { all: number; grain: number; noise: number; blended: number };
}

export interface Viewed {
  /** Entering the studio rig through the first frame, and a frame after. */
  firstMs: number;
  frameMs: number;
  picture: Picture;
  /** White where the model is, black elsewhere. */
  cover: Picture;
}

export interface Traced {
  graphics: string;
  /** The scene to the tracer: its trees, its kernels, the first sample. */
  steps: Array<{ samples: number; ms: number; picture: Picture }>;
}

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let lighting: ViewerLighting;
let model: THREE.Object3D;
let staged: Staged;
let room: Float32Array;

const base64 = (bytes: Uint8Array | Uint8ClampedArray): string => {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};

function read(source: CanvasImageSource, size = staged.size): Picture {
  const copy = document.createElement("canvas");
  copy.width = size.width;
  copy.height = size.height;
  const context = copy.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2D canvas");
  context.drawImage(source, 0, 0);
  return {
    png: copy.toDataURL("image/png").split(",")[1] as string,
    rgba: base64(context.getImageData(0, 0, size.width, size.height).data),
  };
}

/** The room the studio rig lights from (`roomEnvironment` prefilters the
 *  same one for the viewers), unrolled: no tracer reads a prefiltered map. */
function unrollRoom(): Float32Array {
  const lit = new RoomEnvironment();
  const faces = new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType,
  });
  const flat = new THREE.WebGLRenderTarget(ROOM.width, ROOM.height, {
    type: THREE.FloatType,
  });
  const quad = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { faces: { value: faces.texture } },
      vertexShader:
        "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `uniform samplerCube faces; varying vec2 at;
        void main() {
          float around = (at.x - 0.5) * ${2 * Math.PI};
          float down = (1.0 - at.y) * ${Math.PI};
          gl_FragColor = textureCube(faces, vec3(sin(down) * cos(around), cos(down), sin(down) * sin(around)));
        }`,
    }),
  );
  try {
    new THREE.CubeCamera(0.1, 100, faces).update(renderer, lit);
    renderer.setRenderTarget(flat);
    quad.render(renderer);
    const floats = new Float32Array(ROOM.width * ROOM.height * 4);
    renderer.readRenderTargetPixels(
      flat,
      0,
      0,
      ROOM.width,
      ROOM.height,
      floats,
    );
    return floats;
  } finally {
    renderer.setRenderTarget(null);
    quad.material.dispose();
    quad.dispose();
    faces.dispose();
    flat.dispose();
    lit.dispose();
  }
}

const study = {
  /** Builds the model and the viewers' scene about it, seen from `view` or
   *  as both viewers first see it. */
  async open(
    script: string,
    size: { width: number; height: number },
    view: Viewpoint | null,
  ): Promise<Staged> {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(1);
    renderer.setSize(size.width, size.height, false);
    document.body.append(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = GROUND;
    lighting = createViewerLighting(scene, renderer);
    model = astToThreeJS(parseShapeScript(script));
    scene.add(model);
    lighting.setSubject(model);

    const aspect = size.width / size.height;
    const framing = view
      ? framingOf(view)
      : fitFraming(model, VIEWER_FOV, aspect);
    camera = new THREE.PerspectiveCamera(
      VIEWER_FOV,
      aspect,
      framing.near,
      framing.far,
    );
    camera.position.copy(framing.position);
    camera.lookAt(framing.target.x, framing.target.y, framing.target.z);

    const materials = new Set<THREE.MeshStandardMaterial>();
    let triangles = 0;
    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const { index, attributes } = mesh.geometry;
      triangles += (index ?? attributes.position).count / 3;
      for (const material of [mesh.material].flat())
        materials.add(material as THREE.MeshStandardMaterial);
    });
    const count = (has: (material: THREE.MeshStandardMaterial) => boolean) =>
      [...materials].filter(has).length;
    const box = new THREE.Box3().setFromObject(model);
    const ball = box.getBoundingSphere(new THREE.Sphere());
    room = unrollRoom();
    staged = {
      size,
      camera: { ...framing, fov: VIEWER_FOV },
      key: {
        toward: new THREE.Vector3(...DEFAULT_LIGHTING.key.position)
          .normalize()
          .toArray(),
        intensity: STUDIO_LIGHTING.keyIntensity,
      },
      room: {
        ...ROOM,
        intensity: STUDIO_LIGHTING.environmentIntensity,
        floats: base64(new Uint8Array(room.buffer)),
      },
      ground: {
        centre: [ball.center.x, box.min.y - ball.radius * 1e-3, ball.center.z],
        side: ball.radius * 40,
        color: GROUND.toArray(),
      },
      ior: IOR,
      glb: base64(await sceneToGlb(model)),
      triangles,
      materials: {
        all: materials.size,
        grain: count((material) => grainOf(material) !== undefined),
        noise: count((material) => noiseOf(material) !== undefined),
        blended: count((material) => material.opacity < 1),
      },
    };
    return staged;
  },

  /** The picture both viewers draw under the studio rig. */
  view(): Viewed {
    const draw = (): void => {
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    };
    let from = performance.now();
    lighting.setMode("studio");
    draw();
    const firstMs = performance.now() - from;
    from = performance.now();
    draw();
    const frameMs = performance.now() - from;
    const picture = read(renderer.domElement);

    lighting.setMode("default");
    scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    scene.background = new THREE.Color(0x000000);
    draw();
    const cover = read(renderer.domElement);
    scene.overrideMaterial.dispose();
    scene.overrideMaterial = null;
    scene.background = GROUND;
    return { firstMs, frameMs, picture, cover };
  },

  /** The same scene path traced, a picture at each of `samples` a pixel.
   *  Call it last: the model's blended materials are made to refract. */
  async trace(samples: number[]): Promise<Traced> {
    const { size, key, ground } = staged;
    const gpu = new WebGPURenderer({ trackTimestamp: true });
    await gpu.init();
    const backend = gpu.backend as unknown as {
      isWebGPUBackend?: boolean;
      device?: { adapterInfo?: { vendor: string; architecture: string } };
    };
    if (!backend.isWebGPUBackend) throw new Error("this browser has no WebGPU");
    gpu.setPixelRatio(1);
    gpu.setSize(size.width, size.height, false);
    gpu.toneMapping = THREE.NeutralToneMapping;
    gpu.toneMappingExposure = STUDIO_LIGHTING.exposure;
    document.body.append(gpu.domElement);

    // In plain colours, as an export is: the tracer does not run the
    // viewers' shaders, and would paint the map a `grain` keeps its noise in
    // as if it were the shape's picture.
    const plain = withoutTextures(model).root;
    const traced = new THREE.Scene();
    traced.add(plain);
    plain.traverse((object) => {
      for (const material of [(object as THREE.Mesh).material].flat())
        if ((object as THREE.Mesh).isMesh && material.opacity < 1)
          Object.assign(material, {
            transmission: 1 - material.opacity,
            ior: IOR,
            // (Any thickness: a solid's own walls are what refract.)
            thickness: 1,
            opacity: 1,
            transparent: false,
          });
    });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ground.side, ground.side),
      new THREE.MeshStandardMaterial({ color: GROUND, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.fromArray(ground.centre);
    const sun = new THREE.DirectionalLight(0xffffff, key.intensity);
    sun.position.fromArray(key.toward);
    traced.add(floor, sun);
    const unrolled = new THREE.DataTexture(
      Uint16Array.from(room, (value) => THREE.DataUtils.toHalfFloat(value)),
      ROOM.width,
      ROOM.height,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    unrolled.mapping = THREE.EquirectangularReflectionMapping;
    unrolled.minFilter = unrolled.magFilter = THREE.LinearFilter;
    unrolled.needsUpdate = true;
    traced.environment = unrolled;
    traced.environmentIntensity = staged.room.intensity;
    traced.background = GROUND;

    const tracer = new WebGPUPathTracer(gpu);
    tracer.dynamicLowRes = false;
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    tracer.transmissiveBackground = TRANSMISSIVE_BACKGROUND_ENVIRONMENT;
    const started = performance.now();
    await tracer.setScene(traced, camera.clone());
    const steps = [];
    for (const count of samples) {
      tracer.maxSamples = count;
      for (;;) {
        tracer.renderSample();
        if (
          tracer.complete &&
          (await tracer.getSampleCountsAsync()).min >= count
        )
          break;
        await new Promise(requestAnimationFrame);
      }
      const ms = performance.now() - started;
      // Nothing more is sampled; the picture is drawn again to be read in
      // the task that drew it.
      tracer.renderSample();
      steps.push({ samples: count, ms, picture: read(gpu.domElement) });
    }
    const { vendor = "", architecture = "" } =
      backend.device?.adapterInfo ?? {};
    tracer.dispose();
    return { graphics: `WebGPU, ${vendor} ${architecture}`.trim(), steps };
  },

  /** A PNG from elsewhere (Blender's) as its pixels. */
  async decode(png: string): Promise<Picture> {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    return read(image);
  },

  /** The pictures side by side, in one PNG. */
  async sheet(pngs: string[]): Promise<string> {
    const { width, height } = staged.size;
    const all = document.createElement("canvas");
    all.width = width * pngs.length;
    all.height = height;
    const context = all.getContext("2d");
    for (const [at, png] of pngs.entries()) {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      context?.drawImage(image, at * width, 0);
    }
    return all.toDataURL("image/png").split(",")[1] as string;
  },
};

export type Study = typeof study;
(window as unknown as { study: Study }).study = study;
