import { prepareInk } from "./ink-port.mjs";
import { prepareToon } from "./toon-port.mjs";
import { computePopulation } from "./population-port.mjs";
import { pinLodCamera } from "./lod-port.mjs";
import { portSmoke } from "./smoke-port.mjs";
import { prepareThin } from "./thin-port.mjs";
import { exposureAt } from "../../src/display/exposure";
import { overlayInk } from "./overlay-port.mjs";
import { setLodViewport } from "../../src/shapescript/screenLod";
import { prepareProbes } from "./probe-port.mjs";
import { prepareSnow } from "./snow-port.mjs";
import { prepareTurf } from "./turf-port.mjs";
import { prepareNoise } from "./noise-port.mjs";
import { installWindShelter } from "./wind-shelter.mjs";
import { prepareWind } from "./wind-port.mjs";
import { prepareSurvey } from "./survey-port.mjs";
import { projectTexture } from "./webgpu-assets.mjs";
import { portVolumes } from "./volume-port.mjs";
import { colourShaders } from "./wgsl-material.mjs";
// The stage `dawn.mjs` draws on: what `src/cli/page.ts` does with a script,
// by the same engine code, with three's WebGPURenderer in place of its
// WebGLRenderer and no page. Bundled by `dawn.mjs` (esbuild) with every
// `three` import resolved to `three/webgpu`, so the engine, the examples and
// the renderer share one copy of three, and `THREE.PMREMGenerator` is the
// WebGPU one.
//
// What is not here is said in `gaps`: nothing is drawn by a second
// description of it.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RectAreaLightTexturesLib } from "three/examples/jsm/lights/RectAreaLightTexturesLib.js";
import { createViewerCamera } from "../../src/display/camera";
import { createModelDisplay } from "../../src/display/instancing";
import { VIEWER_FOV, createViewerLighting } from "../../src/display/lighting";
import { createModelPlayback, motionReach } from "../../src/display/playback";
import { describeWarnings } from "../../src/shapescript/diagnostics";
import { disposeObject3D } from "../../src/shapescript/dispose";
import { glowDraftOf } from "../../src/shapescript/glow";
import { parseShapeScript } from "../../src/shapescript/parser";
import { surveyLOD } from "../../src/shapescript/survey";
import { astToThreeJS, sceneInfoOf } from "../../src/shapescript/toThreeJS";
import { portParticles } from "./particle-port.mjs";
import { portSea } from "./sea-port.mjs";
import { portBloom } from "./bloom-port.mjs";
import { portSky } from "./sky-port.mjs";

export const REVISION = THREE.REVISION;

/** What is behind a model with no `background` (`PAPER` in the CLI's page). */
const PAPER = [0xe6, 0xe9, 0xed];

/** The canvas three asks for and, drawing to a render target, never draws
 *  on: a size and nothing else. */
const noCanvas = (width, height) => ({
  width,
  height,
  style: {},
  addEventListener() {},
  removeEventListener() {},
  getContext() {
    throw new Error("dawn: the canvas was asked for a context");
  },
});

const nameOf = (object) =>
  object.name || object.parent?.name || `(${object.type})`;

/** What the model is built into, before any renderer: timed apart. */
export function buildModel(script, options = {}) {
  const model = astToThreeJS(parseShapeScript(script), options);
  const info = sceneInfoOf(model);
  return { model, info, warnings: describeWarnings(info.warnings) };
}

/** A device from Dawn, a built model and a size; frames as RGBA bytes, top
 *  row first, sRGB, over the paper. */
export async function openStage({
  built,
  width,
  height,
  device,
  canvas,
  windShelter = false,
  particleCompute = false,
  populationCompute = true,
  profile = false,
  streamRoot,
  updateTitles,
}) {
  const limit = device.limits.maxTextureDimension2D;
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= limit))
    throw new Error(
      `WebGPU target ${width}x${height} exceeds the supported range of 1 to ${limit} per side`,
    );
  const { model, info } = built;
  const shelter = windShelter ? installWindShelter(model) : undefined;
  const gaps = new Map();
  // The browser may show approximations, but must fall back for missing features.
  // CLI diagnostics keep both kinds, independently of the message wording.
  let missing;
  const notice = (what, where) => {
    const known = gaps.get(what) ?? new Set();
    if (where) known.add(where);
    gaps.set(what, known);
  };
  const gap = (what, where) => {
    missing ??= what;
    notice(what, where);
  };

  const renderer = new THREE.WebGPURenderer({
    canvas: canvas ?? noCanvas(width, height),
    device,
    antialias: !info.postprocess || info.postprocess.samples === 4,
    alpha: true,
  });
  // No WebGL in place of it: a backend that fails, fails.
  renderer._getFallback = null;
  const began = performance.now();
  await renderer.init();
  const started = performance.now();
  // three counts its frames from `requestAnimationFrame`, which Node has
  // not: the stage turns that loop by hand, once before each frame it draws.
  let turn = null;
  if (!canvas)
    renderer._animation.setContext({
      requestAnimationFrame(update) {
        turn = update;
        return 1;
      },
      cancelAnimationFrame() {
        turn = null;
      },
    });
  if (renderer.backend.isWebGPUBackend !== true)
    throw new Error("dawn: three did not start its WebGPU backend");
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  // Area lights: the WebGPU renderer's tables, in place of the WebGL ones
  // `display/lighting` sets up.
  THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());

  // Tone mapping and sRGB are three's own output pass, into this target in
  // place of a canvas.
  const output = canvas
    ? null
    : new THREE.RenderTarget(width, height, {
        type: THREE.UnsignedByteType,
        depthBuffer: false,
      });
  if (output) renderer.setOutputRenderTarget(output);

  const scene = new THREE.Scene();
  scene.background = info.background
    ? new THREE.Color(...info.background)
    : null;
  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.1, 1000);
  const controls = new OrbitControls(camera, null);
  controls.enabled = false;
  const lighting = createViewerLighting(scene, renderer);

  const motion = motionReach(model);
  const reach = built.animatedBounds
    ? (motion?.room ?? new THREE.Box3().setFromObject(model)).union(
        built.animatedBounds,
      )
    : (motion?.room ?? null);
  const display = createModelDisplay(model);
  const detail = surveyLOD(model);
  // Borrow the live tile list, without reparenting or owning its resources.
  // The host handles LOD, eviction, and requests for both renderers.
  const subject = streamRoot ? new THREE.Group() : display.object;
  if (streamRoot) subject.children = streamRoot.children;
  if (!streamRoot) pinLodCamera(subject, camera);
  scene.add(subject);
  let bloom;
  if (info.postprocess) {
    // Its last step is the renderer's own, and three's output pass does it
    // here too. Brightness extraction and blur precede that step.
    const tone = {
      aces: THREE.ACESFilmicToneMapping,
      reinhard: THREE.ReinhardToneMapping,
      linear: THREE.LinearToneMapping,
    }[info.postprocess.tone];
    if (tone !== undefined) renderer.toneMapping = tone;
    renderer.toneMappingExposure = info.postprocess.exposure ?? 1;
    bloom = portBloom(
      renderer,
      width,
      height,
      info.postprocess,
      !!updateTitles,
    );
    if (info.postprocess.fog) {
      scene.fog = new THREE.FogExp2(
        new THREE.Color(...(info.postprocess.fogColor ?? [0.65, 0.75, 0.85])),
        info.postprocess.fog,
      );
    }
    const supported = [
      "fog",
      "fogColor",
      "waterFog",
      "samples",
      "tone",
      "exposure",
      "exposureKeys",
      "ao",
      "bounce",
      "bounces",
      "autoexposure",
      "reach",
      "bloom",
      "threshold",
      "radius",
      "painterly",
      "vignette",
      "grain",
      "contrast",
      "saturation",
      "focus",
      "aperture",
      "focusOn",
      "rackFocus",
      "rackOn",
    ];

    if (!info.postprocess.motionBlur) supported.push("temporal");
    const rest = Object.keys(info.postprocess).filter(
      (name) => !supported.includes(name),
    );
    if (rest.length) gap("postprocess: not applied: " + rest.join(", "));
  }
  const ink =
    !canvas && info.overlays?.length
      ? overlayInk(info.overlays, model, camera, width, height)
      : null;
  if (!updateTitles && info.overlays?.some((o) => o.image !== undefined))
    gap("overlay images require a host picture");
  lighting.setScript(info.lights ?? null);
  // The engine draws its environment maps here (the room a metal reflects,
  // the sky's light, the probes of `display/localReflections`). What of
  // them is GLSL, this renderer says it cannot draw, and leaves out.
  const sayError = console.error;
  let refused = 0;
  console.error = (...parts) => {
    if (/ShaderMaterial/.test(String(parts[0]))) refused += 1;
    sayError(...parts);
  };
  try {
    lighting.setSubject(model, subject, reach, motion?.poses);
  } finally {
    console.error = sayError;
  }
  if (refused)
    gap(
      `a GLSL ShaderMaterial was left out of ${refused} environment map(s): ` +
        "the sky a metal reflects and is lit by, or the light tent of its reflection probes",
    );
  const staged = performance.now();
  const playback = createModelPlayback(display, { time: 0, playing: false });

  const view = createViewerCamera(camera, controls);
  view.resize(width, height);
  view.setScript(info.camera ?? null);
  view.setSubject(reach ?? model);
  view.reset();

  // SKY_PORT=1: the engine's GLSL sky as a node material (`sky-port.mjs`),
  // in place before the first sift, which then finds nothing to take out.
  const sky = process.env.SKY_PORT === "1" ? portSky(scene, camera) : null;
  for (const what of sky?.unsupported ?? [])
    gap(`sky port: ${what} is not drawn`);
  // SEA_PORT=1: the engine's water as a node material with its mirror
  // (`sea-port.mjs`), which the sky port's callback draws the sky of.
  const sea =
    process.env.SEA_PORT === "1" ? portSea(scene, camera, renderer, sky) : null;
  for (const what of sea?.unsupported ?? []) gap(`sea port: ${what}`);

  const volumes = portVolumes(renderer, scene, info.volumes ?? [], gap, notice);
  // PARTICLE_PORT=1: each glow and trail block as an instanced quad with a
  // node material (`particle-port.mjs`), in the engine's Points' place before
  // the first sift. A block it cannot draw as written stays, and is said.
  const population = populationCompute
    ? computePopulation(model, display, renderer, device.limits)
    : null;
  const particles =
    process.env.PARTICLE_PORT === "1"
      ? portParticles(scene, {
          draftOf: glowDraftOf,
          renderer:
            particleCompute &&
            device.limits.maxStorageBuffersPerShaderStage >= 4
              ? renderer
              : null,
        })
      : null;
  for (const what of particles?.unsupported ?? [])
    gap(`particle port: not drawn: ${what}`);
  // Without postprocess WebGL draws them straight onto its sRGB canvas. Here
  // everything is blended in linear light and goes through the output pass.
  if (particles?.blocks && !info.postprocess)
    gap(
      "particle port: no postprocess, so WebGL blends the particles after sRGB encoding and does not " +
        "tone map them (toneMapped false); here they are blended in linear light and take the output " +
        `pass with the rest (tone mapping ${renderer.toneMapping})`,
    );

  /** Takes out of the picture what this renderer has no way to draw, and
   *  notes what it draws without its shader. Each frame: a playback makes
   *  and shows things as it goes. */
  const shaders = colourShaders();
  const restoreSmoke = [];
  let cold = true;
  let lightingMode = "default";
  const seen = new WeakSet();
  const sift = (root) =>
    root.traverse((object) => {
      const { material } = object;
      if (!material || seen.has(object)) return;
      seen.add(object);
      // Resident tiles belong to the WebGL host. Never rewrite their
      // materials, hooks or layer masks while switching renderers.
      if (streamRoot) {
        for (let node = object; node; node = node.parent) {
          if (node !== streamRoot) continue;
          if (
            [material]
              .flat()
              .some(
                (m) =>
                  m.isShaderMaterial || Object.hasOwn(m, "onBeforeCompile"),
              )
          )
            gap("Streamed tile uses a WebGL-specific material", nameOf(object));
          return;
        }
      }
      const restore = portSmoke(object);
      if (restore) {
        restoreSmoke.push(restore);
        return;
      }
      for (const one of [material].flat()) {
        if (one.isNodeMaterial) continue;
        try {
          const thin = prepareThin(one);
          const toon = prepareToon(one);
          if (prepareWind(object, one, shelter)) {
            shaders.prepare(one);
            continue;
          }
          if (
            prepareInk(one) ||
            prepareProbes(one) ||
            prepareSurvey(object, one, gap) ||
            prepareTurf(object, one, gap) ||
            projectTexture(one) ||
            shaders.prepare(one) ||
            prepareNoise(one) ||
            prepareSnow(one) ||
            thin ||
            toon
          )
            continue;
        } catch (error) {
          gap("WGSL translation: " + error.message, nameOf(object));
        }
        if (one.isShaderMaterial) {
          object.layers.mask = 0;
          gap(
            `${one.type} is not drawn (GLSL, no node material)`,
            nameOf(object),
          );
        } else if (Object.hasOwn(one, "onBeforeCompile"))
          gap(
            `${one.type}.onBeforeCompile is not run: drawn as the plain material`,
            nameOf(object),
          );
      }
      // A hook written for the WebGL renderer (the sea's mirror, a glow's
      // size) is run until it fails here, then left out.
      if (Object.hasOwn(object, "onBeforeRender")) {
        const hook = object.onBeforeRender;
        object.onBeforeRender = (...given) => {
          try {
            hook.apply(object, given);
          } catch (error) {
            object.onBeforeRender = () => {};
            gap(
              `onBeforeRender failed and was left out (${error.message})`,
              nameOf(object),
            );
          }
        };
      }
      for (const key of ["customDepthMaterial", "customDistanceMaterial"])
        if (object[key]?.isShaderMaterial) {
          object[key] = undefined;
          gap(`${key} (GLSL) is not used`, nameOf(object));
        }
    });

  const follow = (time) => {
    lighting.update();
    lighting.setTime(time);
    view.setTime(time);
  };
  follow(0);
  function pose(asked, eye, lodHeight = height) {
    setLodViewport(camera, lodHeight);
    playback?.seek(asked);
    const time = playback?.time ?? 0;
    shaders.seek(time);
    follow(time);
    if (info.postprocess?.exposureKeys)
      renderer.toneMappingExposure = exposureAt(info.postprocess, time);
    if (eye) {
      camera.position.copy(eye.position);
      camera.quaternion.copy(eye.quaternion);
      camera.fov = eye.fov;
      camera.aspect = eye.aspect;
      camera.near = eye.near;
      camera.far = eye.far;
      camera.zoom = eye.zoom;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    sky?.();
    population?.update();
    particles?.();
    detail(camera.position);
    sift(scene);
    const posed = performance.now();
    turn?.(time * 1000);
    volumes.seek(time, camera);
    sea?.(volumes);
    return { time, posed };
  }

  return {
    // CLI visibility pass borrows the current pose. Keep readback code out of View.
    evidenceContext: () => ({ renderer, camera, model, width, height, scene }),
    // The browser View opts into timing only around selected live frames.
    // The CLI collects timings only on explicit request.
    timing:
      (canvas || profile) && device.features.has("timestamp-query")
        ? {
            track(enabled) {
              renderer.backend.trackTimestamp = enabled;
            },
            async passes() {
              const backend = renderer.backend;
              const pending = ["render", "compute"].filter(
                (type) =>
                  backend.timestampQueryPool[type]?.currentQueryIndex > 0,
              );
              const durations = await Promise.all(
                pending.map((type) => renderer.resolveTimestampsAsync(type)),
              );
              return Object.fromEntries(
                pending.map((type, i) => [type, durations[i]]),
              );
            },
            async resolve() {
              const passes = await this.passes();
              return Object.values(passes).reduce((sum, ms) => sum + ms, 0);
            },
          }
        : undefined,
    /** Of opening: three's renderer, then the lights and their maps. */
    took: { renderer: started - began, lights: staged - started },
    waterCount: sea?.count ?? 0,
    duration: playback?.duration ?? 0,
    shadows: () => {
      let lights = 0;
      scene.traverse((object) => {
        if (object.isLight && object.castShadow) lights += 1;
      });
      return { enabled: renderer.shadowMap.enabled, lights };
    },
    toneMapping: () => renderer.toneMapping,
    samples: renderer.samples,
    /** What PARTICLE_PORT=1 took over: null without it. */
    population: population?.stats,
    particles: particles
      ? {
          blocks: particles.blocks,
          particles: particles.particles,
          computeBlocks: particles.computeBlocks,
        }
      : null,
    fallbackReason: () => missing,
    gaps: () =>
      [...gaps].map(([what, where]) => {
        const names = [...where];
        const some = names.slice(0, 6).join(", ");
        const more = names.length > 6 ? `, … ${names.length - 6} more` : "";
        return names.length
          ? `${what} [${names.length}: ${some}${more}]`
          : what;
      }),
    /** The WGSL three wrote for the first ported block: null with none. */
    async particleShader() {
      const [mesh] = particles?.meshes ?? [];
      return mesh ? renderer.debug.getShaderAsync(scene, camera, mesh) : null;
    },
    // A browser owns its swap chain. Draw directly without copying pixels to JS.
    present(asked, eye, w, h, mode, previousTime, lodHeight) {
      if (!canvas) throw Error("No presentation canvas");
      if (width !== w || height !== h) {
        width = w;
        height = h;
        renderer.setSize(w, h, false);
        if (bloom) {
          bloom.dispose();
          bloom = portBloom(renderer, w, h, info.postprocess, !!updateTitles);
        }
      }
      if (lightingMode !== mode) {
        lighting.setMode(mode);
        lightingMode = mode;
      }
      const { time } = pose(asked, eye, lodHeight);
      if (bloom) bloom.render(scene, camera, time, previousTime);
      else renderer.render(scene, camera);
      // Share the host's fonts, sprite budget, anchors and playback clock.
      // Composite in screen space after all scene postprocessing.
      if (updateTitles) {
        const { titles, screen } = updateTitles();
        const auto = renderer.autoClear;
        const tone = renderer.toneMapping;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.autoClear = false;
        try {
          renderer.render(titles, screen);
        } finally {
          renderer.autoClear = auto;
          renderer.toneMapping = tone;
        }
      }
    },
    /** One frame at `asked` seconds: posed, drawn, read back. */
    async frame(asked) {
      const began = performance.now();
      const { time, posed } = pose(asked);
      // On Apple Metal the first submission can differ at edges and in derivatives.
      // Prime at the requested pose, without advancing playback or reading pixels.
      if (cold && device.adapterInfo?.vendor === "apple") {
        cold = false;
        if (bloom) bloom.render(scene, camera, time);
        else renderer.render(scene, camera);
        await device.queue.onSubmittedWorkDone();
      }
      if (bloom) bloom.render(scene, camera, time);
      else renderer.render(scene, camera);
      const drawn = performance.now();
      const pixels = await renderer.readRenderTargetPixelsAsync(
        output,
        0,
        0,
        width,
        height,
      );
      if (
        !(pixels instanceof Uint8Array) ||
        pixels.length !== width * height * 4
      )
        throw new Error(
          `WebGPU failed to read a complete ${width}x${height} RGBA frame`,
        );
      const received = profile ? performance.now() : 0;
      // Over the paper, as the page puts its canvas (premultiplied).
      if (!scene.background)
        for (let at = 0; at < pixels.length; at += 4) {
          const alpha = pixels[at + 3];
          if (alpha === 255) continue;
          const rest = 255 - alpha;
          for (let c = 0; c < 3; c += 1)
            pixels[at + c] = Math.min(
              255,
              pixels[at + c] + Math.round((PAPER[c] * rest) / 255),
            );
          pixels[at + 3] = 255;
        }
      ink?.(pixels, time);
      const read = performance.now();
      return {
        pixels,
        time,
        pose: posed - began,
        draw: drawn - posed,
        read: read - drawn,
        ...(profile
          ? { readback: received - drawn, composite: read - received }
          : {}),
      };
    },
    dispose() {
      playback?.dispose();
      // Its own material off, the engine's back, before the model is disposed.
      for (const restore of restoreSmoke) restore();
      sky?.dispose();
      population?.dispose();
      particles?.dispose();
      volumes.dispose();
      sea?.dispose();
      view.dispose();
      lighting.setSubject(null);
      scene.remove(subject);
      if (streamRoot) subject.children = [];
      display.dispose();
      disposeObject3D(model);
      lighting.dispose();
      bloom?.dispose();
      output?.dispose();
      renderer.dispose();
    },
  };
}
