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
// the one picture an imported part brings (`texture.png`) and the survey a
// `terrain` draws, already read from its ZIP: its numbers. The engine
// refuses the first two and draws a shape with any other texture in its
// colour; the messages say so.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createViewerCamera } from "../display/camera";
import { createModelDisplay } from "../display/instancing";
import { VIEWER_FOV, createViewerLighting } from "../display/lighting";
import { createModelPlayback, motionReach } from "../display/playback";
import { createPostprocess } from "../display/postprocess";
import { encodeGray16Png, encodeRgbaPng } from "../export/png";
import { describeWarnings, isMotionWarning } from "../shapescript/diagnostics";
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
  script: string;
  width: number;
  height: number;
  /** Faces for `text { font "…" }`, as `astToThreeJS` takes them. */
  fonts?: Record<string, Record<string, Glyph>>;
  /** `texture.png`, as a PNG data URL: an imported part's picture. */
  texture?: string;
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

/** What `./frames` calls. */
export interface MulmoPage {
  /** Keeps a piece of a survey's bytes, as base64, for the next `open`. */
  hold(piece: string): void;
  open(job: PageJob): Promise<PageOpened>;
  /** One frame at `time` seconds (kept within the motion), as a PNG data
   *  URL. */
  frame(time: number): string;
  /** That frame as a pass (`./passes`). `range` is the depths a `depth`
   *  pass's greys are spread between, in place of the frame's own. */
  pass(
    time: number,
    pass: Pass,
    range?: readonly [number, number],
  ): Promise<PageFrame>;
  /** What is seen of each object in that frame. */
  inspect(time: number): Inspection;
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

type Stage = Pick<MulmoPage, "frame" | "pass" | "inspect"> & {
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
  picture: TextureAsset | undefined,
  survey: Survey | undefined,
): PageOpened & Stage {
  const model = astToThreeJS(parseShapeScript(job.script), {
    ...(job.fonts ? { fonts: job.fonts } : {}),
    ...(picture ? { textures: { "texture.png": picture } } : {}),
    ...(survey ? { models: new Map([["terrain.zip", survey]]) } : {}),
  });
  const info = sceneInfoOf(model);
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
  const reach = motion?.room ?? null;
  const display = createModelDisplay(model);
  const detail = surveyLOD(model);
  scene.add(display.object);
  const fx = info.postprocess
    ? createPostprocess(renderer, info.postprocess)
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
    playback && info.postprocess?.motionBlur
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
  flat.width = job.width;
  flat.height = job.height;
  const paper = flat.getContext("2d");
  if (!paper) throw new Error("this browser gives no 2D canvas");

  /** Stands everything as at `asked`, and answers the time that is. */
  const pose = (asked: number): number => {
    // A model that stands has no time but 0, as in the viewers.
    playback?.seek(asked);
    const time = playback?.time ?? 0;
    follow(time);
    detail(camera.position);
    return time;
  };
  /** Draws the scene as it stands, with its overlays or without, and
   *  answers the frame as it is read: the picture over the paper. */
  const paint = (time: number, titled: boolean): string => {
    if (fx && shutter)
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
    // (Read in the task it was drawn in.)
    paper.fillStyle = PAPER;
    paper.fillRect(0, 0, flat.width, flat.height);
    paper.drawImage(renderer.domElement, 0, 0);
    return flat.toDataURL("image/png");
  };
  const passes = createPasses({ renderer, scene, camera, source: model });
  const { width, height } = job;

  return {
    duration: playback?.duration ?? 0,
    warnings,
    frame: (asked) => paint(pose(asked), true),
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
      const { entries, ids } = passes.ids();
      return inspectionOf(entries, ids, width, height, time);
    },
    dispose() {
      passes.dispose();
      for (const ink of inks) ink.dispose();
      fx?.dispose();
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
async function pictureOf(url: string): Promise<TextureAsset> {
  if (!url.startsWith("data:image/png;base64,"))
    throw new Error("texture.png is not PNG data");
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
    throw new Error(`texture.png is ${width} x ${height} pixels`);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser has no 2D canvas");
  context.drawImage(image, 0, 0);
  return {
    width,
    height,
    data: context.getImageData(0, 0, width, height).data,
  };
}

/** The survey of a job, from the bytes held for it. */
function surveyOf(
  { grid, heights }: NonNullable<PageJob["terrain"]>,
  pieces: readonly Uint8Array[],
): Survey {
  const all = new Uint8Array(
    pieces.reduce((size, piece) => size + piece.length, 0),
  );
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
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
  async open(job) {
    page.close();
    const pieces = held;
    held = [];
    const made = makeStage(
      job,
      job.texture === undefined ? undefined : await pictureOf(job.texture),
      job.terrain ? surveyOf(job.terrain, pieces) : undefined,
    );
    stage = made;
    return { duration: made.duration, warnings: made.warnings };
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
  close() {
    stage?.dispose();
    stage = undefined;
  },
};
(window as unknown as { mulmo3d: MulmoPage }).mulmo3d = page;
