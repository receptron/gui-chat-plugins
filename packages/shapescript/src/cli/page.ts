import { loadGlb } from "../shapescript/glb";
import { exposureAt } from "../display/exposure";
import { attachVertexCache, replayReach } from "./vertexReplay";
import { createMeter } from "./frameMeter";
import { createFrameProfile, type FrameProfile } from "./frameProfile";
// The script of the page `mulmo3d render` and `mulmo3d movie` draw in
// (`./frames`). Bundled by itself for a browser, with the engine and three
// inside it, and carried in the command's one file as a string
// (`__MULMO_PAGE__`): it imports nothing of Node's and nothing that is
// fetched.
//
// It does what the viewers do with a script, by the viewers' code: builds the
// model with its shaders, sky and particles, stands it under the viewers'
// lights (the script's `light` blocks among them), looks from the script's
// `camera` or the fitted view, plays its motion by the one evaluator and
// draws through its `postprocess`, with its overlays on top. One model and
// one renderer are made (`open`) and every frame is drawn with them
// (`frame`), so the frames of a movie are frames of one playback.
//
// What it is not given, it cannot draw: a `vrm`, a `model` (GLB) and a
// `texture` picture are files, and the command hands it the script, the fonts,
// the pictures imported parts bring and the survey a
// `terrain` draws, already read from its ZIP: its numbers. The engine
// refuses the first two and draws a shape with any other texture in its
// colour; the messages say so.
import { withLayer } from "./layerPage";
import { enabled, type Layer } from "./layers";
import {
  decodePhysicsBake,
  decodePhysicsWindow,
} from "../shapescript/physicsBake";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createViewerCamera } from "../display/camera";
import {
  DISPLAY_NAME,
  INSTANCES_NAME,
  STAGE_NAME,
  createModelDisplay,
  setLodViewport,
  type ModelDisplay,
  type ModelDisplayStats,
} from "../display/instancing";
import { VIEWER_FOV, createViewerLighting } from "../display/lighting";
import {
  createModelPlayback,
  motionReach,
  movedRoots,
} from "../display/playback";
import {
  createPostprocess,
  focusAt,
  focusSubjectAt,
} from "../display/postprocess";
import { encodeGray16Png, encodeRgbaPng } from "../export/png";
import { describeWarnings, isMotionWarning } from "../shapescript/diagnostics";
import { bindPlume } from "../display/plumeReplay";
import { applyImpostorBundle } from "../shapescript/impostorBundle";
import { disposeObject3D } from "../shapescript/dispose";
import {
  OVERLAY_HEIGHT,
  overlayAnchorPoint,
  overlayFrame,
  type Overlay,
} from "../shapescript/overlay";
import { parseShapeScript } from "../shapescript/parser";
import { shotStartAt, stageCutTimes } from "../shapescript/stage";
import { Survey, surveyLOD, type Registration } from "../shapescript/survey";
import type { Glyph } from "../shapescript/text";
import { MAX_TEXTURE_SIZE, type TextureAsset } from "../shapescript/textures";
import {
  astToThreeJS,
  sceneInfoOf,
  type ShapeScriptSceneInfo,
} from "../shapescript/toThreeJS";
import {
  depthLevels,
  idPicture,
  inspectionOf,
  type Inspection,
  type Pass,
} from "./passData";
import { createPasses } from "./passes";

/** What is behind a model whose script names no `background`, as in a still
 *  (`../render/stillPage`): opaque, so a frame is a frame of a movie too. It
 *  is put under the picture when a frame is read, as a viewer's page is under
 *  its canvas, and is not the renderer's clear colour: that would be in the
 *  light a `postprocess` blooms and tone maps, which the viewers' is not. */
const PAPER = "#e6e9ed";

/** What the page is asked to put up. */
export interface PageJob {
  supersample?: 2 | 4;
  vertexCache?: string;
  physicsWindow?: boolean;
  physicsBake?: string;
  volumePieces?: number;
  impostorPieces?: number;
  glb?: { name: string; pieces: number };
  meter?: boolean | "preview";
  profile?: boolean;
  evidence?: boolean;
  freezeEffects?: boolean;
  script: string;
  width: number;
  height: number;
  /** Faces for `text { font "…" }`, as `astToThreeJS` takes them. */
  fonts?: Record<string, Record<string, Glyph>>;
  /** A single texture.png, or distinct linked names mapped to PNG data URLs. */
  texture?: string | Record<string, string>;
  /** The survey a `terrain` draws: how its grids lie, and how many of the
   *  bytes held (`hold`) are its heights, as little-endian Float32. The rest
   *  are its classes. */
  terrain?: { grid: Registration; heights: number };
}

/** What it says of the model it put up. */
export interface PageOpened {
  /** The length of the model's motion in seconds: 0 for one that stands. */
  duration: number;
  /** What the engine skipped or could not draw, in its own words. */
  warnings: string[];
}

/** A frame drawn as a pass. */
export interface PageFrame {
  /** A PNG data URL. */
  url: string;
  /** For `depth`: the depths its brightest and its darkest grey are (see
   *  `depthLevels`). */
  depth?: [near: number, far: number];
}

/** A run of repeats drawn as one: one draw call for all its instances. */
export interface DrawnBatch {
  /** The nearest `name` over its first instance, or null under none. */
  name: string | null;
  instances: number;
  /** The triangles of one instance. */
  triangles: number;
}

/** The objects of the model drawn one by one, each a draw call of its own
 *  (and one more for each further material), by why. Each is counted once,
 *  under the first that is true of it, in this order. */
export interface DrawnAlone {
  total: number;
  /** Lines, points and sprites: never instanced. */
  notMeshes: number;
  /** Under an `animate` block: placed again every frame. */
  moving: number;
  /** Not opaque: sorted and drawn back to front, object by object. */
  notOpaque: number;
  /** A mesh as large as no other left alone: a shape of its own. */
  uniqueShapes: number;
  /** A mesh as large (vertices and indices) as another left alone, and yet
   *  not one of a run: likely the same shape with another material, a
   *  shader of its own (a texture, wood, noise), or mirrored or skewed. */
  sameSizeAsAnother: number;
  /** Where most of them are: the nearest `name` over each, the most first.
   *  Null is what stands under no name. */
  byName: { name: string | null; objects: number }[];
}

/** What a frame cost the GPU: everything the renderer drew for it, the
 *  model again for each shadow map, each `postprocess` pass and the
 *  overlays among it. */
export interface FrameDraws {
  time: number;
  drawCalls: number;
  triangles: number;
}

/** How the model is drawn: what `createModelDisplay` made of it. */
export interface PageDrawStats {
  profile?: FrameProfile[];
  /** The model's drawn objects, as the script made them: what it would
   *  cost in draw calls with nothing instanced. */
  drawables: number;
  /** What is handed to the renderer in their place: the runs, and the rest
   *  one by one. Particles, the sky and ink outlines are beside these. */
  drawn: number;
  /** The runs, and the objects drawn in them. */
  batches: number;
  instances: number;
  /** The largest runs, the most instances first. */
  largestBatches: DrawnBatch[];
  alone: DrawnAlone;
  /** The last frame drawn. Absent before any. */
  frame?: FrameDraws;
}

/** How many runs, and how many names, are listed. */
export const DRAW_STATS_LISTED = 5;

/** The nearest `name` from `object` up, within the model (`source`): not a
 *  name over the model, and not the display's own groups', which the model
 *  stands under when it is drawn as it is (the stage of its particles, sky
 *  or ink lines) and a stand-in always does. */
function nameOver(
  object: THREE.Object3D | null,
  source: THREE.Object3D,
): string | null {
  for (let at = object; at; at = at.parent) {
    if (at.name === STAGE_NAME || at.name === DISPLAY_NAME) return null;
    if (at.name !== "") return at.name;
    if (at === source) return null;
  }
  return null;
}

/** Where the model's objects went when it was made ready to draw: the runs
 *  of repeats, and what is left one by one and why. Reads `display` and
 *  changes nothing. */
export function drawStatsOf(
  display: Pick<ModelDisplay, "source" | "object" | "sourceOf"> & {
    stats: ModelDisplayStats;
  },
): PageDrawStats {
  const { source, stats } = display;
  const runs: DrawnBatch[] = [];
  /** Each object drawn alone, as the model has it. */
  const singles: THREE.Object3D[] = [];
  if (stats.batches === 0)
    // The model itself is drawn.
    source.traverseVisible((object) => {
      const one = object as Partial<THREE.Mesh & THREE.Line & THREE.Points> & {
        isSprite?: boolean;
      };
      if (one.isMesh || one.isLine || one.isPoints || one.isSprite)
        singles.push(object);
    });
  else {
    // The tree beside it: alone, or first in the stage's group.
    const made = (object: THREE.Object3D | undefined): boolean =>
      object !== undefined && display.sourceOf(object, 0) !== null;
    const tree = made(display.object.children[0])
      ? display.object
      : (display.object.children.find((child) => made(child.children[0])) ??
        display.object);
    for (const child of tree.children) {
      const run = child as Partial<THREE.InstancedMesh>;
      if (run.isInstancedMesh === true && child.name === INSTANCES_NAME) {
        const geometry = run.geometry as THREE.BufferGeometry;
        const corners =
          geometry.index?.count ?? geometry.getAttribute("position").count;
        runs.push({
          name: nameOver(display.sourceOf(child, 0), source),
          instances: run.count ?? 0,
          triangles: Math.floor(corners / 3),
        });
      } else singles.push(display.sourceOf(child) ?? child);
    }
  }

  const moving = new Set<THREE.Object3D>();
  for (const moved of movedRoots(source))
    moved.traverse((object) => moving.add(object));
  const sizeOf = (mesh: THREE.Mesh): string => {
    const geometry = mesh.geometry as THREE.BufferGeometry | undefined;
    return `${geometry?.getAttribute("position")?.count ?? -1}/${geometry?.index?.count ?? -1}`;
  };
  const alone: DrawnAlone = {
    total: singles.length,
    notMeshes: 0,
    moving: 0,
    notOpaque: 0,
    uniqueShapes: 0,
    sameSizeAsAnother: 0,
    byName: [],
  };
  const still: THREE.Mesh[] = [];
  const names = new Map<string | null, number>();
  for (const object of singles) {
    const name = nameOver(object, source);
    names.set(name, (names.get(name) ?? 0) + 1);
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh !== true) alone.notMeshes++;
    else if (moving.has(object)) alone.moving++;
    else if (
      [mesh.material]
        .flat()
        .some((material) => material?.transparent || material?.opacity < 1)
    )
      alone.notOpaque++;
    else still.push(mesh);
  }
  const sizes = new Map<string, number>();
  for (const mesh of still)
    sizes.set(sizeOf(mesh), (sizes.get(sizeOf(mesh)) ?? 0) + 1);
  for (const mesh of still)
    if ((sizes.get(sizeOf(mesh)) ?? 1) > 1) alone.sameSizeAsAnother++;
    else alone.uniqueShapes++;
  alone.byName = [...names]
    .map(([name, objects]) => ({ name, objects }))
    .sort((a, b) => b.objects - a.objects)
    .slice(0, DRAW_STATS_LISTED);

  return {
    drawables: stats.drawables,
    drawn: stats.drawn,
    batches: stats.batches,
    instances: stats.instances,
    largestBatches: runs
      .sort((a, b) => b.instances - a.instances)
      .slice(0, DRAW_STATS_LISTED),
    alone,
  };
}

/** What `./frames` calls. */
export interface MulmoPage {
  /** Keeps a piece of a survey's bytes, as base64, for the next `open`. */
  hold(piece: string): void;
  open(job: PageJob, embeddedPlume?: Uint8Array): Promise<PageOpened>;
  /** One frame at `time` seconds (kept within the motion), as a PNG data
   *  URL. */
  present(time: number): void;
  frame(time: number): string;
  layer(
    time: number,
    step: Layer,
  ): { url: string; time: number; milliseconds: number; drawCalls: number };
  probe(
    time: number,
    axis: "x" | "y" | "z",
    offset: number,
    reverse: boolean,
  ): {
    url: string;
    position: number[];
    direction: number[];
    time: number;
    fov: number;
  };
  /** That frame as a pass (`./passes`). `range` is the depths a `depth`
   *  pass's greys are spread between, in place of the frame's own. */
  pass(
    time: number,
    pass: Pass,
    range?: readonly [number, number],
  ): Promise<PageFrame>;
  /** What is seen of each object in that frame. */
  inspect(time: number): Inspection;
  /** How the model is drawn, and what the last frame drawn cost. Draws
   *  nothing. */
  draws(): PageDrawStats;
  close(): void;
}

/** How many `motion`s off their formulas are said, the most serious. */
const MOTION_NOTES = 8;

/** What the engine said, as lines for a terminal: the `motion`s off their
 *  formulas by line and property, the most serious first with how serious
 *  and how many times (`motionWarnings`), in place of a sentence for every
 *  block; the rest by kind, with counts, as the tools say them. */
function stageWarnings(info: ShapeScriptSceneInfo): string[] {
  const omitted = (info.omittedWarnings ?? []).filter(
    ({ like }) => !isMotionWarning(like),
  );
  const lines = describeWarnings(
    info.warnings.filter((warning) => !isMotionWarning(warning)),
    { omitted },
  );
  const motions = info.motionWarnings ?? [];
  for (const motion of motions.slice(0, MOTION_NOTES))
    lines.push(`motion ${motion.severity}: ${motion.message}`);
  const more = motions.length - MOTION_NOTES;
  if (more > 0)
    lines.push(
      `… and ${more} more \`motion\` ${more === 1 ? "note" : "notes"}, less serious, not listed`,
    );
  return lines;
}

type Stage = Pick<
  MulmoPage,
  "present" | "probe" | "layer" | "frame" | "pass" | "inspect" | "draws"
> & {
  dispose(): void;
};

/** PNG bytes as a data URL. */
function pngUrl(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return `data:image/png;base64,${btoa(text)}`;
}

/** The viewers' stage (`shapescript-mcp`'s `view/stage.ts`) with nobody at
 *  it: a fixed frame, no clock, and a frame drawn when it is asked for. */
function makeStage(
  job: PageJob,
  pictures: Record<string, TextureAsset> | undefined,
  survey: Survey | undefined,
  impostors?: Uint8Array,
  volumeCache?: Uint8Array,
  localModel?: [string, THREE.Group],
): PageOpened & Stage {
  const text = job.physicsBake;
  const model = astToThreeJS(parseShapeScript(job.script), {
    ...(text !== undefined
      ? {
          physicsSolver: (input) =>
            (job.physicsWindow ? decodePhysicsWindow : decodePhysicsBake)(
              input,
              text,
            ),
        }
      : {}),
    ...(job.fonts ? { fonts: job.fonts } : {}),
    ...(pictures ? { textures: pictures } : {}),
    models: new Map<string, THREE.Group>([
      ...(localModel ? [localModel] : []),
      ...(survey ? [["terrain.zip", survey] as const] : []),
    ]),
  });
  const animatedBounds = attachVertexCache(model, job.vertexCache);
  if (impostors) {
    try {
      applyImpostorBundle(model, impostors);
    } catch (error) {
      disposeObject3D(model);
      throw error;
    }
  }
  const info = sceneInfoOf(model);
  if (volumeCache) bindPlume(info.volumes, volumeCache);
  const overlays: readonly Overlay[] = info.overlays ?? [];
  const warnings = stageWarnings(info);
  if (overlays.some((overlay) => overlay.image !== undefined))
    warnings.push(
      'an overlay\'s `image "name"` is not drawn: mulmo3d is given no pictures',
    );

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  // Three normally logs a failed shader and continues with an empty frame.
  renderer.debug.onShaderError = (context, program, vertex, fragment) => {
    const log = [
      context.getProgramInfoLog(program),
      context.getShaderInfoLog(vertex),
      context.getShaderInfoLog(fragment),
    ]
      .filter(Boolean)
      .join("\n");
    throw new Error("GPU shader compilation failed: " + log.slice(0, 1500));
  };
  renderer.setPixelRatio(1);
  renderer.setSize(job.width, job.height, false);
  // Transparent, as the viewers' stage is.
  renderer.setClearColor(0x000000, 0);
  const gl = renderer.getContext();
  if (
    gl.drawingBufferWidth !== job.width ||
    gl.drawingBufferHeight !== job.height
  ) {
    const got = `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`;
    renderer.dispose();
    disposeObject3D(model);
    throw new Error(
      `this browser draws at most ${got}, not ${job.width}x${job.height}: ask for a smaller --width and --height`,
    );
  }
  document.body.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = info.background
    ? new THREE.Color(
        info.background[0],
        info.background[1],
        info.background[2],
      )
    : null;
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  // Nobody turns it: the controls are what the viewers' camera rules move.
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = false;
  const lighting = createViewerLighting(scene, renderer);

  // The model stands at time 0 here. One that moves has a reach: about
  // everywhere its playback takes it, which the ground, the shadow and the
  // camera are fitted to in place of its box.
  const motion = motionReach(model);
  const reach = replayReach(model, motion?.room, animatedBounds);
  const display = createModelDisplay(model);
  const drawStats = drawStatsOf(display);
  // A frame is several renders (shadow maps, a `postprocess`'s passes, the
  // overlays): counted together, from one `paint` to the next.
  renderer.info.autoReset = false;
  let lastFrame: FrameDraws | undefined;
  const detail = surveyLOD(model);
  scene.add(display.object);
  const profiler = job.profile
    ? createFrameProfile(renderer, scene, camera)
    : undefined;
  const full = info.postprocess
    ? createPostprocess(
        renderer,
        job.freezeEffects
          ? { ...info.postprocess, grain: 0, motionBlur: 0 }
          : info.postprocess,
        info.volumes,
        profiler?.mark,
      )
    : undefined;
  lighting.setScript(info.lights ?? null);
  lighting.setSubject(model, display.object, reach, motion?.poses);
  const playback = createModelPlayback(display, { time: 0, playing: false });

  const view = createViewerCamera(camera, controls);
  view.resize(job.width, job.height);
  view.setScript(info.camera ?? null);
  view.setSubject(reach ?? model);
  view.reset();

  /** Everything that is drawn but the model, as at `time`: the shadow under
   *  where the model now is, the script's lights and camera that move. */
  const follow = (time: number): void => {
    lighting.update();
    lighting.setTime(time);
    view.setTime(time);
  };
  follow(0);
  // Motion blur draws the scene at the times just before a frame's.
  const shutter =
    !job.freezeEffects && playback && info.postprocess?.motionBlur
      ? {
          cuts: stageCutTimes(info),
          pose(at: number): void {
            playback.sample(at);
            follow(at);
          },
        }
      : undefined;

  // The overlays (titles, subtitles, charts), as the viewers draw them: each
  // sprite once on a canvas, supersampled, then a textured plane over the
  // frame.
  const titles = new THREE.Scene();
  const screen = new THREE.OrthographicCamera(0, 1, 1, 0, 0, 2);
  screen.position.z = 1;
  const overlayWidth = (OVERLAY_HEIGHT * job.width) / job.height;
  const inks: { dispose(): void }[] = [];
  const labels: ((time: number) => void)[] = [];
  for (const overlay of overlays) {
    if (overlay.image !== undefined) continue;
    const budget = Math.min(1500000, 6000000 / overlay.sprites.length);
    const sprites = overlay.sprites.map((sprite) => {
      const [left, bottom, right, top] = sprite.box;
      const span = right - left;
      const height = top - bottom;
      const resolution = Math.min(
        overlay.size * 3,
        4092 / span,
        2044 / height,
        Math.sqrt(budget / (span * height)),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(span * resolution) + 4;
      canvas.height = Math.ceil(height * resolution) + 4;
      const ink = canvas.getContext("2d");
      if (!ink) throw new Error("this browser gives no 2D canvas");
      ink.setTransform(
        resolution,
        0,
        0,
        -resolution,
        2 - left * resolution,
        2 + top * resolution,
      );
      ink.fillStyle = "white";
      for (const path of sprite.shapes.map((shape) => shape.extractPoints(1))) {
        ink.beginPath();
        for (const ring of [path.shape, ...path.holes]) {
          ring.forEach((point, index) =>
            index ? ink.lineTo(point.x, point.y) : ink.moveTo(point.x, point.y),
          );
          ink.closePath();
        }
        ink.fill("evenodd");
      }
      const made = {
        geometry: new THREE.PlaneGeometry(
          canvas.width / resolution,
          canvas.height / resolution,
        ),
        map: new THREE.CanvasTexture(canvas),
      };
      inks.push(made.geometry, made.map);
      return made;
    });
    const meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] =
      [];
    labels.push((time) => {
      const draws = overlayFrame(
        overlay,
        time,
        overlayWidth,
        // Where its part is, from the camera this frame was drawn from.
        overlay.anchor === undefined
          ? undefined
          : overlayAnchorPoint(model, overlay.anchor, camera, overlayWidth),
      );
      draws.forEach((draw, index) => {
        const made = sprites[draw.sprite];
        if (!made) return;
        let mesh = meshes[index];
        if (!mesh) {
          const material = new THREE.MeshBasicMaterial({
            color: overlay.color,
            map: made.map,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          });
          inks.push(material);
          mesh = new THREE.Mesh(made.geometry, material);
          meshes[index] = mesh;
          titles.add(mesh);
        }
        mesh.geometry = made.geometry;
        mesh.material.map = made.map;
        mesh.material.opacity = draw.opacity;
        mesh.position.set(draw.x, draw.y, 0);
        mesh.scale.set(draw.sx, draw.sy, 1);
        mesh.rotation.z = draw.rotation;
      });
      meshes.forEach((mesh, index) => (mesh.visible = index < draws.length));
    });
  }
  screen.right = overlayWidth;
  screen.top = OVERLAY_HEIGHT;
  screen.updateProjectionMatrix();

  // The frame as it is read: the picture over the paper.
  const flat = document.createElement("canvas");
  flat.width = job.width / (job.supersample ?? 1);
  flat.height = job.height / (job.supersample ?? 1);
  const meter = job.meter
    ? createMeter(flat, job.meter === "preview")
    : undefined;
  // Two 2:1 reductions keep the outer samples of each 4x4 footprint.
  // Allocate the intermediate canvas once per movie, never per frame.
  const half =
    job.supersample === 4 ? document.createElement("canvas") : undefined;
  if (half) {
    half.width = job.width / 2;
    half.height = job.height / 2;
  }
  const mid = half?.getContext("2d");
  if (half && !mid) throw new Error("this browser gives no 2D canvas");
  if (mid) mid.globalCompositeOperation = "copy";
  const paper = flat.getContext("2d");
  if (!paper) throw new Error("this browser gives no 2D canvas");

  /** Stands everything as at `asked`, and answers the time that is. */
  const pose = (asked: number, setDetail = true): number => {
    // A model that stands has no time but 0, as in the viewers.
    playback?.seek(asked);
    const time = playback?.time ?? 0;
    follow(time);
    if (setDetail) detail(camera.position);
    return time;
  };
  let neutral: typeof full, indirect: typeof full;
  /** Draws the scene as it stands, with its overlays or without, and
   *  answers the frame as it is read: the picture over the paper. */
  const paint = (
    time: number,
    titled: boolean,
    fx: typeof full | null = full,
    readback = true,
  ): string => {
    profiler?.paint();
    renderer.info.reset();
    setLodViewport(camera, renderer.domElement.height);
    if (fx && fx === full && shutter)
      fx.render(scene, camera, time, {
        pose: shutter.pose,
        since: shotStartAt(shutter.cuts, time),
      });
    else if (fx) fx.render(scene, camera, time);
    else renderer.render(scene, camera);
    if (titled && labels.length) {
      for (const label of labels) label(time);
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      try {
        renderer.render(titles, screen);
      } finally {
        renderer.autoClear = auto;
      }
    }
    lastFrame = {
      time,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
    if (!readback) return "";
    profiler?.readback();
    // (Read in the task it was drawn in.)
    paper.fillStyle = PAPER;
    paper.fillRect(0, 0, flat.width, flat.height);
    if (job.supersample) {
      paper.imageSmoothingEnabled = true;
      if (half && mid)
        mid.drawImage(renderer.domElement, 0, 0, half.width, half.height);
      paper.drawImage(
        half ?? renderer.domElement,
        0,
        0,
        flat.width,
        flat.height,
      );
    } else paper.drawImage(renderer.domElement, 0, 0);
    return flat.toDataURL("image/png");
  };
  const passes = createPasses({ renderer, scene, camera, source: model });
  const { width, height } = job;

  return {
    duration: playback?.duration ?? 0,
    warnings,
    probe(asked, axis, offset, reverse) {
      const time = pose(asked, false);
      const center = camera.position.clone(),
        rotation = camera.quaternion.clone();
      try {
        camera.position[axis] += offset;
        if (reverse) camera.rotateY(Math.PI);
        camera.updateMatrixWorld(true);
        detail(camera.position);
        return {
          time,
          position: camera.position.toArray(),
          direction: camera.getWorldDirection(new THREE.Vector3()).toArray(),
          fov: camera.fov,
          url: paint(time, false),
        };
      } finally {
        camera.position.copy(center);
        camera.quaternion.copy(rotation);
        camera.updateMatrixWorld(true);
      }
    },
    layer(asked, step) {
      const time = pose(asked);
      const show = enabled(step);
      // Use the same HDR target and sampling before and after AO/bounce.
      // Switching from the default framebuffer here would change edges too.
      const lens = info.postprocess;
      let pipeline = show.postprocess ? full : null;
      if (!show.postprocess && lens && (lens.ao || lens.bounce)) {
        const base = {
          samples: lens.samples ?? 0,
          bloom: 0,
          threshold: 1,
          radius: 0,
          exposure: 1,
          tone: "linear" as const,
        };
        if (show.gi) {
          indirect ??= createPostprocess(renderer, {
            ...base,
            ao: lens.ao ?? 0,
            bounce: lens.bounce ?? 0,
            ...(lens.reach !== undefined ? { reach: lens.reach } : {}),
          });
          pipeline = indirect;
        } else {
          neutral ??= createPostprocess(renderer, base);
          pipeline = neutral;
        }
      }
      const start = performance.now();
      const url = withLayer(scene, step, () => paint(time, true, pipeline));
      return {
        url,
        time,
        milliseconds: performance.now() - start,
        drawCalls: renderer.info.render.calls,
      };
    },
    present: (asked) => {
      paint(pose(asked), true, full, false);
    },
    frame: (asked) => {
      profiler?.begin(asked);
      try {
        const png = paint(pose(asked), !meter);
        if (meter) profiler?.measure(meter);
        return png;
      } finally {
        profiler?.end();
      }
    },
    async pass(asked, pass, range) {
      const time = pose(asked);
      if (pass === "lighting") {
        let url = "";
        passes.lighting(() => (url = paint(time, false)));
        return { url };
      }
      if (pass === "object-id") {
        const picture = idPicture(passes.ids().ids);
        return { url: pngUrl(await encodeRgbaPng(picture, width, height)) };
      }
      const bytes = passes.data(pass);
      if (pass !== "depth")
        return { url: pngUrl(await encodeRgbaPng(bytes, width, height)) };
      const depths = new Float32Array(bytes.buffer, 0, width * height);
      const { levels, near, far } = depthLevels(depths, range);
      return {
        url: pngUrl(await encodeGray16Png(levels, width, height)),
        depth: [near, far],
      };
    },
    inspect(asked) {
      const time = pose(asked);
      setLodViewport(camera, renderer.domElement.height);
      camera.updateMatrixWorld(true);
      model.updateMatrixWorld(true);
      const levels: Record<number, number> = {};
      model.traverseVisible((node) => {
        if (node instanceof THREE.LOD && node.levels.length) {
          if (node.autoUpdate) node.update(camera);
          const level = node.getCurrentLevel();
          levels[level] = (levels[level] ?? 0) + 1;
        }
      });
      const { entries, ids } = passes.ids(job.evidence);
      const seen = inspectionOf(entries, ids, width, height, time);
      seen.camera = {
        world: camera.matrixWorld.toArray(),
        view: camera.matrixWorldInverse.toArray(),
        projection: camera.projectionMatrix.toArray(),
      };
      seen.backend = "webgl";
      seen.exposure = info.postprocess
        ? exposureAt(info.postprocess, time)
        : renderer.toneMappingExposure;
      seen.warnings = warnings;
      seen.lodCounts = levels;
      const lens = info.postprocess;
      if (lens && (lens.focusOn ?? lens.rackOn) !== undefined)
        seen.focus = {
          distance: focusAt(lens, camera, time),
          subject: focusSubjectAt(lens, time),
        };
      return seen;
    },
    draws: () => ({
      ...drawStats,
      ...(profiler ? { profile: profiler.results() } : {}),
      ...(lastFrame ? { frame: lastFrame } : {}),
    }),
    dispose() {
      profiler?.dispose();
      passes.dispose();
      for (const ink of inks) ink.dispose();
      neutral?.dispose();
      indirect?.dispose();
      full?.dispose();
      playback?.dispose();
      view.dispose();
      controls.dispose();
      // Before the renderer: the environment and shadow maps are its to free.
      lighting.setSubject(null);
      scene.remove(display.object);
      display.dispose();
      disposeObject3D(model);
      lighting.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

/** A PNG's pixels. Only a `data:` address is read: nothing is fetched. */
async function pictureOf(name: string, url: string): Promise<TextureAsset> {
  if (!url.startsWith("data:image/png;base64,"))
    throw new Error(`${name} is not PNG data`);
  const image = new Image();
  image.src = url;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  if (
    width < 1 ||
    height < 1 ||
    width > MAX_TEXTURE_SIZE ||
    height > MAX_TEXTURE_SIZE
  )
    throw new Error(`${name} is ${width} x ${height} pixels`);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser has no 2D canvas");
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, width, height).data;
  // Release the temporary canvas before decoding the next façade.
  canvas.width = canvas.height = 0;
  image.removeAttribute("src");
  return { width, height, data };
}

function joinBytes(pieces: readonly Uint8Array[]) {
  const all = new Uint8Array(
    pieces.reduce((size, piece) => size + piece.length, 0),
  );
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

/** The survey of a job, from the bytes held for it. */
function surveyOf(
  { grid, heights }: NonNullable<PageJob["terrain"]>,
  pieces: readonly Uint8Array[],
): Survey {
  const all = joinBytes(pieces);
  if (!Number.isInteger(heights) || heights % 4 !== 0 || heights > all.length)
    throw new Error("the terrain's heights are not all here");
  return new Survey(
    new Float32Array(all.buffer, 0, heights / 4),
    all.subarray(heights),
    grid,
  );
}

let stage: Stage | undefined;
let held: Uint8Array[] = [];
const page: MulmoPage = {
  hold(piece) {
    held.push(Uint8Array.from(atob(piece), (letter) => letter.charCodeAt(0)));
  },
  async open(job, embeddedPlume) {
    page.close();
    const volumeCache =
      embeddedPlume ??
      (job.volumePieces
        ? joinBytes(held.splice(0, job.volumePieces))
        : undefined);
    const localModel = job.glb
      ? await loadGlb(
          joinBytes(held.splice(0, job.glb.pieces)),
          true,
          async (bytes, mime) => {
            const bitmap = await createImageBitmap(
              new Blob([new Uint8Array(bytes)], { type: mime }),
              { premultiplyAlpha: "none", colorSpaceConversion: "none" },
            );
            return new THREE.Texture(bitmap);
          },
        )
      : undefined;
    const pieces = held;
    held = [];
    const urls =
      typeof job.texture === "string"
        ? { "texture.png": job.texture }
        : job.texture;
    const pictures: Record<string, TextureAsset> = {};
    if (urls)
      for (const [name, url] of Object.entries(urls))
        pictures[name] = await pictureOf(name, url);
    const made = makeStage(
      job,
      urls ? pictures : undefined,
      job.terrain
        ? surveyOf(job.terrain, pieces.slice(job.impostorPieces))
        : undefined,
      job.impostorPieces
        ? joinBytes(pieces.slice(0, job.impostorPieces))
        : undefined,
      volumeCache,
      job.glb && localModel ? [job.glb.name, localModel] : undefined,
    );
    stage = made;
    return { duration: made.duration, warnings: made.warnings };
  },
  probe(...args) {
    if (!stage) throw new Error("there is no model on the stage");
    return stage.probe(...args);
  },
  layer(time, step) {
    if (!stage) throw new Error("there is no model on the stage");
    return stage.layer(time, step);
  },
  present(time) {
    if (!stage) throw Error("No model");
    stage.present(time);
  },
  frame(time) {
    if (!stage) throw new Error("there is no model on the stage");
    return stage.frame(time);
  },
  pass(time, pass, range) {
    if (!stage) throw new Error("there is no model on the stage");
    return stage.pass(time, pass, range);
  },
  inspect(time) {
    if (!stage) throw new Error("there is no model on the stage");
    return stage.inspect(time);
  },
  draws() {
    if (!stage) throw new Error("there is no model on the stage");
    return stage.draws();
  },
  close() {
    stage?.dispose();
    stage = undefined;
  },
};
// (A test reads `drawStatsOf` in Node, where there is no window.)
if (typeof window !== "undefined")
  (window as unknown as { mulmo3d: MulmoPage }).mulmo3d = page;

import { startTiles } from "./tilePage";
if (typeof document !== "undefined") startTiles();

import { openTrail } from "./walkPage";
if (typeof document !== "undefined") {
  const node = document.getElementById("walk-data");
  if (node) openTrail(node);
}
