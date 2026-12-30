import { LiveGpuTimer } from "./liveGpuTimer";
import { LiveQuality } from "./liveQuality";
import { physicsOptions } from "../modelAsset";
import { gpuSwitch, hasLayeredMaterial, previewUrl } from "./gpu";
import { streamParts, type StreamView } from "./stream";
import { castVoice } from "../characters";
// The model on screen: a Three.js scene the user turns, with the engine's own
// lights (those of the plugin's View, so a model looks the same in both).
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  surveyLOD,
  prepareImpostorCache,
  VIEWER_FOV,
  astToThreeJS,
  createModelDisplay,
  setLodViewport,
  createModelPlayback,
  createViewerCamera,
  createPostprocess,
  createViewerLighting,
  disposeObject3D,
  findTextureAsset,
  isMotionWarning,
  motionReach,
  OVERLAY_HEIGHT,
  overlayAnchorPoint,
  overlayFrame,
  parseShapeScript,
  prefersReducedMotion,
  reviewOverlays,
  sceneInfoOf,
  shapeReportOf,
  shotStartAt,
  stageCutTimes,
  textureFromAsset,
  type JingleScore,
  type LightingMode,
  type ModelDisplay,
  type ModelPlayback,
  type MotionWarning,
  type Overlay,
  type OverlayPoint,
  type OverlayReview,
  type ScriptDialogue,
  type ScriptLight,
  type ShapeReport,
  type TextureAssets,
  type Viewpoint,
  type VrmLibrary,
} from "@gui-chat-plugin/shapescript";

/** A VRM's toon materials are drawn for one directional light of intensity π
 *  and a little ambient, as three-vrm's examples light it: the viewers' own
 *  brighter lights wash it out. (A script light's intensity is times π.) */
const TOON_LIGHTS: readonly ScriptLight[] = [
  {
    kind: "directional",
    color: [1, 1, 1],
    intensity: 1,
    direction: { x: -0.267, y: -0.535, z: -0.802 },
  },
  { kind: "ambient", color: [1, 1, 1], intensity: 0.25 / Math.PI },
];

/** What drawing a script told: what the report says of it, and what the
 *  engine skipped or printed. */
export interface Drawn {
  report: ShapeReport;
  skipped: string[];
  /** How far `motion` formulas are from what is drawn, a formula each: said
   *  apart from `skipped`, which then has none of their sentences. */
  motion: MotionWarning[];
  /** The playback of a model that moves (`animate` blocks with keys after
   *  time 0), which the stage draws each frame of: playing from the start,
   *  or standing there for somebody who asked for less motion. Null for a
   *  model that stands still. The stage's own: gone with the model. */
  playback: ModelPlayback | null;
  /** The music to play it with, where the script has a `jingle`. */
  jingle: JingleScore | undefined;
  sounds: ReturnType<typeof sceneInfoOf>["sounds"];
  /** What it says, where the script has a `dialogue` (and the model moves):
   *  its captions and its lines' sound. */
  dialogue: ScriptDialogue | undefined;
}

/** What `Stage.overlays` reads of one frame. */
export interface StageOverlays {
  /** The script's overlays, in its order. */
  overlays: readonly Overlay[];
  /** The time read, and the frame's width where it is `OVERLAY_HEIGHT` high. */
  time: number;
  width: number;
  /** Where each anchored overlay's part is on screen (null: nowhere). */
  anchors: (OverlayPoint | null | undefined)[];
  review: OverlayReview;
}

const refusals = new WeakSet<object>();
/** Whether `cause` is what the engine threw at a script in `Stage.draw`
 *  (reading or building it), and not a failure of the stage's own. */
export const refusedByEngine = (cause: unknown): boolean =>
  typeof cause === "object" && cause !== null && refusals.has(cause);

export interface Stage {
  readonly liveResolution: HTMLSelectElement;
  /** Builds the script and puts it up in place of what was there, seen from
   *  `view` where a host named one (the same picture as another viewer's from
   *  there), else from the script's own `camera` where it has one, and fitted
   *  to the frame otherwise. Throws what the engine throws for a script that
   *  does not build. A model that moves opens standing at `time` (seconds),
   *  paused, where one is given, in place of playing from the start. */
  draw(
    script: string,
    view?: Viewpoint,
    time?: number,
    /** The loaded files a `vrm` of the script places, where it has one. */
    vrm?: VrmLibrary,
    /** The model on screen built again: the user's view of it is kept. */
    again?: boolean,
    stream?: StreamView,
  ): Drawn;
  /** The speech made of `yomi` lines, for the models drawn from now on. */
  voice(audio: ReadonlyMap<string, Uint8Array>): void;
  fonts(faces: import("../fonts").Faces | undefined): void;
  /** The pictures the models drawn from now on may draw for
   *  `texture "name"`, as the server sent them, or none; the engine's
   *  generated `test-pattern` is there besides. An overlay's `image "name"`
   *  draws one of them too. */
  supply(
    textures: TextureAssets | undefined,
    models?: ReadonlyMap<string, THREE.Group>,
  ): void;
  /** Looks at the model again from where it was first seen: the host's
   *  viewpoint, the script's camera, or the fitted view. */
  reset(): void;
  /** The lights the model is under: the default ones (with the script's own
   *  `light` blocks, where it has any), or the studio ones to compare with
   *  them, which no script light is lit under. Throws, and stays under the default ones, where the
   *  studio's environment map cannot be made. */
  light(mode: LightingMode): void;
  /** Stands the model drawn at `time`, its lights and a script camera with
   *  it, and renders it now (`render` false: poses only), for what reads or
   *  copies it in the same task. */
  at(
    time: number,
    render?: boolean,
  ): {
    time: number;
    canvas: HTMLCanvasElement;
    model: THREE.Object3D;
    camera: THREE.PerspectiveCamera;
  };
  /** The script's overlays as the stage stands now (its time, its camera,
   *  its frame's shape): where each is, which text leaves the frame and which
   *  texts lie over each other. Nothing is drawn or moved. Null for a model
   *  with no overlay. Call it after `at`, for that time. */
  overlays(): StageOverlays | null;
  /** Fixes the drawing buffer at `size` (as the browser really gives it: what
   *  it clamps is told back), against a solid `ground` where the script names
   *  no background, and takes the user's hands off the camera, for a
   *  recording. The model, its lights and its camera are as they were. Call it
   *  again to change the size; `release` puts the stage back as it was. */
  hold(
    size: { width: number; height: number },
    ground: number,
  ): { width: number; height: number; canvas: HTMLCanvasElement };
  /** Gives the stage back to the user and to the frame. Safe to call without
   *  a hold. */
  release(): void;
  dispose(): void;
}

/** Releases what a model holds on the graphics card (its geometries, its
 *  materials and their textures): taking it out of the scene drops only the
 *  reference. */
const release = disposeObject3D;

/** Throws where the browser gives no WebGL context. */
export function makeStage(holder: HTMLElement): Stage {
  // Transparent, so the page's own ground shows behind a model whose script
  // names no background.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const fullRatio = () => Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(fullRatio());
  const quality = new LiveQuality();
  const gpuTimer = new LiveGpuTimer(
    renderer.getContext() as WebGL2RenderingContext,
  );
  renderer.domElement.addEventListener(
    "webglcontextlost",
    gpuTimer.contextLost,
  );
  const liveResolution = document.createElement("select");
  liveResolution.setAttribute("aria-label", "Live playback resolution");
  const automatic = new Option("Auto", "auto");
  liveResolution.append(
    new Option("Full", "1"),
    automatic,
    new Option("75%", ".75"),
    new Option("50%", ".5"),
  );
  const resolutionHint =
    "Live playback resolution. Paused frames and recordings keep full quality.";
  const describeResolution = (label: string, reason = resolutionHint) => {
    if (automatic.textContent !== label) automatic.textContent = label;
    // A new sample window may explain a hold without changing the scale.
    if (liveResolution.title !== reason) liveResolution.title = reason;
  };
  describeResolution("Auto");
  liveResolution.onchange = () => {
    gpuTimer.reset();
    quality.reset();
    describeResolution("Auto");
    redraw();
  };
  const applyScale = (scale: number) => {
    const ratio = scale * fullRatio();
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  };
  holder.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  const lighting = createViewerLighting(scene, renderer);

  // The model, and what is drawn for it: the model itself, or a tree beside
  // it where its repeated shapes are instances (one draw call a run). The
  // camera, the ground and the report read the model.
  let fx: ReturnType<typeof createPostprocess> | undefined;
  let fonts: import("../fonts").Faces | undefined;
  const titles = new THREE.Scene();
  const screen = new THREE.OrthographicCamera(0, 1, 1, 0, 0, 2);
  screen.position.z = 1;
  const labels: Array<(t: number, w: number) => void> = [];
  const inks: { dispose(): void }[] = [];
  /** The overlays of the model on the stage, for a review of them. */
  let lettering: readonly Overlay[] = [];
  /** The frame's width where it is `OVERLAY_HEIGHT` high. */
  const overlayWidth = () => {
    const canvas = renderer.domElement;
    return (OVERLAY_HEIGHT * canvas.width) / canvas.height;
  };
  let detail: ReturnType<typeof surveyLOD> | undefined;
  /** For a model that moves under `postprocess { motionBlur }`: the way to
   *  stand all that is drawn at a time, and the times its shots begin. */
  let shutter: { pose(time: number): void; cuts: number[] } | undefined;
  /** True while a frame's samples are drawn: the camera they move asks for
   *  no frame of its own. */
  let sampling = false;
  let gpu: ReturnType<typeof gpuSwitch> | undefined;
  let modeName = "default";
  let streamed: ReturnType<typeof streamParts> | undefined;
  const updateTitles = () => {
    const width = overlayWidth();
    for (const label of labels) label(playback?.time ?? 0, width);
    screen.right = width;
    screen.top = OVERLAY_HEIGHT;
    screen.updateProjectionMatrix();
    return { titles, screen };
  };
  const lodHeight = () =>
    Math.floor(logicalHeight * fullRatio()) || renderer.domElement.height;
  const renderScene = (previousTime?: number) => {
    detail?.(camera.position);
    // Preserve the same LOD decisions when only the drawing buffer changes.
    setLodViewport(camera, held ? renderer.domElement.height : lodHeight());
    streamed?.update(camera, playback?.playing ? playback.time : undefined);
    if (fx && shutter && playback) {
      const time = playback.time;
      sampling = true;
      try {
        fx.render(scene, camera, time, {
          pose: shutter.pose,
          since: shotStartAt(shutter.cuts, time),
        });
      } finally {
        sampling = false;
      }
    } else if (fx)
      fx.render(scene, camera, playback?.time, undefined, previousTime);
    else renderer.render(scene, camera);
    if (labels.length) {
      updateTitles();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      try {
        renderer.render(titles, screen);
      } finally {
        renderer.autoClear = auto;
      }
    }
  };
  let model: THREE.Object3D | undefined;
  let display: ModelDisplay | undefined;
  /** The model's playback, where it moves. */
  let playback: ModelPlayback | null = null;
  /** Takes the model down and gives back what it and its display held. */
  const clear = (): void => {
    gpuTimer.reset();
    gpu?.dispose();
    gpu = undefined;
    if (!model) return;
    streamed?.dispose();
    streamed = undefined;
    release(titles);
    titles.clear();
    labels.length = 0;
    lettering = [];
    for (const ink of inks.splice(0)) ink.dispose();
    fx?.dispose();
    fx = undefined;
    shutter = undefined;
    playback?.dispose();
    playback = null;
    // (The lights hold the model, to fit the ground under it.)
    lighting.setSubject(null);
    if (display) scene.remove(display.object);
    display?.dispose();
    release(model);
    model = undefined;
    display = undefined;
    detail = undefined;
  };
  let models: ReadonlyMap<string, THREE.Group> | undefined;
  let assets: TextureAssets | undefined;
  let voiced: ReadonlyMap<string, Uint8Array> | undefined;

  // Drawn when something changed, while a turn is still settling and while a
  // model that moves is playing, not on every frame of the display: most
  // models stand still, and a conversation may hold several views.
  let pendingAtlas: THREE.Object3D | undefined;
  let firstDraw = false;
  let frame = 0;
  const redraw = (): void => {
    if (frame !== 0 || sampling) return;
    frame = requestAnimationFrame((now) => {
      frame = 0;
      if (pendingAtlas && pendingAtlas === model) return;
      // (Its listener asks for the frame after, as does whatever pauses it,
      // plays it or drags its time.)
      // A frame requested before a long build can have a stale timestamp.
      // Start the playback clock only after the opening shot has rendered.
      const previousTime = playback?.time;
      if (!firstDraw) playback?.frame(now);
      firstDraw = false;
      // True while the damped turn is still moving; its `change` asks again.
      controls.update();
      const live = !held && playback?.playing && !document.hidden;
      const auto = liveResolution.value === "auto";
      if (!held)
        applyScale(
          live ? (auto ? quality.scale : Number(liveResolution.value)) : 1,
        );
      const usingGPU =
        !held &&
        gpu?.draw(
          playback?.time ?? 0,
          camera,
          modeName,
          previousTime,
          !!live && auto && !streamed?.loading,
          lodHeight(),
        );
      let gpuMs = usingGPU ? gpu?.timeMs() : undefined;
      if (live && auto && !usingGPU && !streamed?.loading)
        gpuMs = gpuTimer.draw(() => renderScene(previousTime));
      else {
        gpuTimer.reset();
        if (!usingGPU) renderScene(previousTime);
      }
      if (auto && live) {
        quality.frame(
          now,
          usingGPU ? "WebGPU" : "WebGL",
          !!streamed?.loading,
          gpuMs,
        );
        describeResolution("Auto " + quality.scale * 100 + "%", quality.reason);
      } else if (auto) {
        quality.interrupt();
        describeResolution("Auto");
      }
      // A frame in which no time passed (the first of a playback): the next.
      if (playback?.playing) redraw();
    });
  };
  // Where the camera stands is by the rules the plugin's View has too (the
  // fitted view, a host's viewpoint, the user's own turn, a frame that
  // changes shape): `createViewerCamera`.
  const view = createViewerCamera(camera, controls);
  /** While held for a recording: the drawing buffer asked for. */
  let held: { width: number; height: number } | undefined;
  let logicalHeight = 0;
  const size = (): void => {
    gpuTimer.reset();
    quality.interrupt();
    if (held) {
      renderer.setPixelRatio(1);
      renderer.setSize(held.width, held.height, false);
      view.resize(held.width, held.height);
      redraw();
      return;
    }
    const width = holder.clientWidth;
    const height = holder.clientHeight;
    if (width === 0 || height === 0) return;
    logicalHeight = height;
    renderer.setSize(width, height, false);
    view.resize(width, height);
    redraw();
  };
  const watcher = new ResizeObserver(size);
  watcher.observe(holder);
  size();

  controls.addEventListener("change", redraw);
  redraw();

  return {
    liveResolution,
    fonts(value) {
      fonts = value;
    },
    supply(textures, library) {
      models = library;
      assets = textures;
    },
    voice(audio) {
      voiced = audio;
    },
    draw(script, home, time, vrm, again, stream) {
      const baked = physicsOptions(models);
      let group: ReturnType<typeof astToThreeJS>;
      try {
        group = astToThreeJS(parseShapeScript(script), {
          fonts,
          ...baked,
          ...(models ? { models } : {}),
          ...(assets ? { textures: assets } : {}),
          ...(vrm ? { vrm } : {}),
          voiceForSpeaker: castVoice,
          ...(voiced ? { yomiAudio: voiced } : {}),
        });
      } catch (cause) {
        // (Thrown on as it is: only noted as the engine's, `refusedByEngine`.)
        if (typeof cause === "object" && cause !== null) refusals.add(cause);
        throw cause;
      }
      clear();
      model = group;
      if (/\bimpostor\s*\{/.test(script)) {
        pendingAtlas = group;
        const resume = () => {
          if (pendingAtlas !== group) return;
          pendingAtlas = undefined;
          if (model === group) redraw();
        };
        void prepareImpostorCache(group).then(resume, resume);
      }
      // The model stands at time 0 here, as its report is read. A model that
      // moves has a reach: about everywhere its playback takes it, which the
      // ground, the shadow and the camera are fitted to in place of its box.
      const report = shapeReportOf(group);
      const motion = motionReach(group);
      const reach = motion?.room ?? null;
      display = createModelDisplay(group);
      detail = surveyLOD(group);
      const info = sceneInfoOf(group);
      if (stream) {
        streamed = streamParts(stream, redraw, group, info.camera ?? undefined);
        scene.add(streamed.root);
      } else scene.add(display.object);
      if (previewUrl && holder.id === "stage")
        gpu = gpuSwitch(
          holder,
          renderer.domElement,
          redraw,
          script,
          {
            fonts,
            textures: assets,
            hostModel: group,
            updateTitles: info.overlays?.length ? updateTitles : undefined,
            streamRoot: streamed?.root,
            ...baked,
            terrain: models?.get("terrain.zip"),
          },
          vrm
            ? "VRM avatar"
            : models?.size &&
                (models.size !== 1 ||
                  !(models.has("terrain.zip") || models.has("scene.physics")))
              ? "external model"
              : info.dialogue
                ? "dialogue"
                : undefined,
          () =>
            streamed?.update(
              camera,
              playback?.playing ? playback.time : undefined,
            ),
          hasLayeredMaterial(group),
        );
      lettering = info.overlays ?? [];
      for (const c of lettering) {
        // Each sprite (a title, a unit of one, a shape, a bar) once:
        // supersampled, then mipmapped for smooth edges even if the WebGL
        // surface or movie target has no multisampling. Many share a budget.
        const budget = Math.min(1500000, 6000000 / c.sprites.length);
        // `image "name"`: the host's picture on the sprite, or nothing.
        const picture =
          c.image === undefined
            ? undefined
            : findTextureAsset(c.image, assets ?? {});
        if (c.image !== undefined && !picture) continue;
        const sprites = c.sprites.map((sprite) => {
          const [left, bottom, right, top] = sprite.box;
          const span = right - left;
          const height = top - bottom;
          if (picture) {
            const map: THREE.Texture = textureFromAsset(picture, c.image ?? "");
            map.wrapS = THREE.ClampToEdgeWrapping;
            const made = {
              geometry: new THREE.PlaneGeometry(span, height),
              map,
            };
            inks.push(made.geometry, made.map);
            return made;
          }
          const resolution = Math.min(
            c.size * 3,
            4092 / span,
            2044 / height,
            Math.sqrt(budget / (span * height)),
          );
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(span * resolution) + 4;
          canvas.height = Math.ceil(height * resolution) + 4;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw Error("Canvas unavailable");
          ctx.setTransform(
            resolution,
            0,
            0,
            -resolution,
            2 - left * resolution,
            2 + top * resolution,
          );
          ctx.fillStyle = "white";
          for (const path of sprite.shapes.map((s) => s.extractPoints(1))) {
            ctx.beginPath();
            for (const ring of [path.shape, ...path.holes]) {
              ring.forEach((p, i) =>
                i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
              );
              ctx.closePath();
            }
            ctx.fill("evenodd");
          }
          const made = {
            geometry: new THREE.PlaneGeometry(
              canvas.width / resolution,
              canvas.height / resolution,
            ),
            map: new THREE.CanvasTexture(canvas) as THREE.Texture,
          };
          // (A counter's digits are not all on a mesh when it is taken down.)
          inks.push(made.geometry, made.map);
          return made;
        });
        const meshes: THREE.Mesh<
          THREE.PlaneGeometry,
          THREE.MeshBasicMaterial
        >[] = [];
        labels.push((t, w) => {
          const draws = overlayFrame(
            c,
            t,
            w,
            // Where its part is, from the camera this frame was drawn from.
            c.anchor === undefined
              ? undefined
              : overlayAnchorPoint(group, c.anchor, camera, w),
          );
          draws.forEach((d, i) => {
            const made = sprites[d.sprite];
            if (!made) return;
            let mesh = meshes[i];
            if (!mesh) {
              mesh = new THREE.Mesh(
                made.geometry,
                new THREE.MeshBasicMaterial({
                  color: c.color,
                  map: made.map,
                  transparent: true,
                  depthTest: false,
                  depthWrite: false,
                  toneMapped: false,
                }),
              );
              meshes[i] = mesh;
              titles.add(mesh);
            }
            mesh.geometry = made.geometry;
            mesh.material.map = made.map;
            mesh.material.opacity = d.opacity;
            mesh.position.set(d.x, d.y, 0);
            mesh.scale.set(d.sx, d.sy, 1);
            mesh.rotation.z = d.rotation;
          });
          meshes.forEach((mesh, i) => (mesh.visible = i < draws.length));
        });
      }
      if (info.postprocess)
        fx = createPostprocess(renderer, info.postprocess, info.volumes);
      // The script's own `light` blocks: lit under the default lights, and
      // kept unlit while the studio ones are on.
      lighting.setScript(info.lights ?? (vrm ? TOON_LIGHTS : null));
      if (streamed) {
        // Frame with the stable bounds, but light the currently resident meshes.
        lighting.setSubject(group, streamed.root, reach, motion?.poses);
      } else {
        lighting.setSubject(group, display.object, reach, motion?.poses);
      }
      playback = createModelPlayback(
        display,
        time === undefined
          ? { reducedMotion: prefersReducedMotion(window) }
          : { time, playing: false },
      );
      quality.reset();
      describeResolution("Auto");
      firstDraw = true;
      playback?.listen(redraw);
      // The shadow goes where the model does, from where it opens.
      playback?.listen(() => lighting.update());
      lighting.update();
      // And the script's camera and lights that move (`key`, `target`).
      const played = playback;
      played?.listen(() => {
        lighting.setTime(played.time);
        view.setTime(played.time);
      });
      lighting.setTime(played?.time ?? 0);
      view.setTime(played?.time ?? 0);
      // Motion blur draws the scene at the times just before a frame's. The
      // playback stands them without moving its own time: its listeners and
      // the clock of its sound are as they were, and the last of them is the
      // frame's own time.
      if (played && info.postprocess?.motionBlur)
        shutter = {
          cuts: stageCutTimes(info),
          pose(at) {
            played.sample(at);
            lighting.update();
            lighting.setTime(at);
            view.setTime(at);
          },
        };
      scene.background = info.background
        ? new THREE.Color(
            info.background[0],
            info.background[1],
            info.background[2],
          )
        : null;
      size();
      // The script's own `camera`, where it has one: looked from unless the
      // host names a viewpoint, and where Reset then returns to.
      view.setScript(info.camera ?? null);
      view.setSubject(reach ?? group);
      view.setHome(home ?? null);
      // A model put up is seen from the start, wherever the last was left.
      if (!again) view.reset();
      redraw();
      return {
        report,
        skipped: info.motionWarnings
          ? info.warnings.filter((warning) => !isMotionWarning(warning))
          : info.warnings,
        motion: info.motionWarnings ?? [],
        playback,
        jingle: info.jingle,
        sounds: info.sounds,
        dialogue: playback ? info.dialogue : undefined,
      };
    },
    reset() {
      view.reset();
      redraw();
    },
    light(mode) {
      try {
        lighting.setMode(mode);
        modeName = mode;
      } finally {
        redraw();
      }
    },
    at(time, render = true) {
      if (!model) throw new Error("there is no model on the stage");
      playback?.seek(time);
      if (render) renderScene();
      return {
        time: playback?.time ?? 0,
        canvas: renderer.domElement,
        model,
        camera,
      };
    },
    overlays() {
      const built = model;
      if (!built || !lettering.length) return null;
      const width = overlayWidth();
      const time = playback?.time ?? 0;
      const anchors = lettering.map((c) =>
        c.anchor === undefined
          ? undefined
          : overlayAnchorPoint(built, c.anchor, camera, width),
      );
      return {
        overlays: lettering,
        time,
        width,
        anchors,
        review: reviewOverlays(lettering, time, width, anchors),
      };
    },
    hold(want, ground) {
      gpu?.restore();
      let { width, height } = want;
      const gl = renderer.getContext();
      renderer.setClearColor(ground, 1);
      // What the browser gives is what is recorded: where it gives less than
      // was asked (a limit of the device), the same shape at that size.
      for (let attempt = 0; attempt < 2; attempt++) {
        held = { width, height };
        size();
        const got = {
          width: gl.drawingBufferWidth,
          height: gl.drawingBufferHeight,
        };
        if (got.width === width && got.height === height) break;
        const scale = Math.min(got.width / width, got.height / height, 1);
        width = Math.max(2, Math.floor((width * scale) / 2) * 2);
        height = Math.max(2, Math.floor((height * scale) / 2) * 2);
      }
      controls.enabled = false;
      return {
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
        canvas: renderer.domElement,
      };
    },
    release() {
      if (!held) return;
      held = undefined;
      renderer.setClearColor(0x000000, 0);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      controls.enabled = true;
      size();
    },
    dispose() {
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", redraw);
      watcher.disconnect();
      view.dispose();
      controls.dispose();
      // Before the renderer: their environment and shadow maps are its to
      // free.
      clear();
      lighting.dispose();
      renderer.domElement.removeEventListener(
        "webglcontextlost",
        gpuTimer.contextLost,
      );
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
