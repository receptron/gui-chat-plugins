// The page `scripts/vrm-viewer.ts` bundles into one HTML file: it loads the
// VRM files embedded in it, runs the ShapeScript that places them, and shows
// the scene with orbit and zoom, and play, pause and a scrub for a model that
// moves. It asks the network for nothing.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { createViewerCamera } from "../src/display/camera";
import { createViewerLighting, VIEWER_FOV } from "../src/display/lighting";
import { createModelDisplay } from "../src/display/instancing";
import {
  createModelPlayback,
  motionBounds,
  playbackLabel,
  prefersReducedMotion,
} from "../src/display/playback";
import { loadVrmLibrary } from "../src/vrm/index";

interface PageData {
  script: string;
  /** Each file, in base64, by the name the script asks for it by. */
  models: Record<string, string>;
}

const bytesOf = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`The page has no #${id}`);
  return found;
}

async function show(): Promise<void> {
  const data = JSON.parse(element("data").textContent ?? "") as PageData;
  const library = await loadVrmLibrary(
    Object.fromEntries(
      Object.entries(data.models).map(([name, text]) => [name, bytesOf(text)]),
    ),
  );
  const model = astToThreeJS(parseShapeScript(data.script), { vrm: library });
  const info = sceneInfoOf(model);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  const [r, g, b] = info.background ?? [0.82, 0.84, 0.87];
  scene.background = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const display = createModelDisplay(model);
  scene.add(display.object);

  // MToon is drawn for one directional light of intensity π (as three-vrm's
  // own examples light it): the viewers' brighter rig washes it out. A script
  // with its own `light`s is lit by the viewers' rules instead.
  const lighting = info.lights
    ? createViewerLighting(scene, renderer)
    : undefined;
  if (info.lights) lighting?.setScript(info.lights);
  else {
    const key = new THREE.DirectionalLight(0xffffff, Math.PI);
    key.position.set(1, 2, 3);
    scene.add(key, new THREE.AmbientLight(0xffffff, 0.25));
  }

  const camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.01, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  const viewer = createViewerCamera(camera, controls);
  viewer.setScript(info.camera ?? null);
  // (Framed over all of a motion, so a dancer stays in sight.)
  viewer.setSubject(motionBounds(model) ?? model);
  element("reset").addEventListener("click", () => viewer.reset());

  const playback = createModelPlayback(display, {
    reducedMotion: prefersReducedMotion(),
  });
  if (playback) {
    const play = element("play");
    const time = element("time") as HTMLInputElement;
    const update = (): void => {
      play.textContent = playback.playing ? "Pause" : "Play";
      time.value = String(playback.time);
      element("clock").textContent = playbackLabel(
        playback.time,
        playback.duration,
      );
      lighting?.setTime(playback.time);
      viewer.setTime(playback.time);
    };
    time.max = String(playback.duration);
    play.addEventListener("click", () => {
      if (playback.playing) playback.pause();
      else playback.play();
    });
    time.addEventListener("input", () => playback.seek(Number(time.value)));
    time.addEventListener("pointerdown", () => playback.hold(true));
    for (const event of ["pointerup", "pointercancel", "change", "blur"])
      time.addEventListener(event, () => playback.hold(false));
    playback.listen(update);
    update();
    element("playback").hidden = false;
  }

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    viewer.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener("resize", resize);
  resize();
  renderer.setAnimationLoop((now) => {
    playback?.frame(now);
    controls.update();
    renderer.render(scene, camera);
  });

  element("status").textContent = [
    "Drag to orbit, scroll to zoom, right-drag to pan.",
    ...info.warnings,
  ].join("\n");
  document.body.dataset.state = "ready";
}

show().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : error);
  element("status").textContent =
    error instanceof Error ? error.message : String(error);
  document.body.dataset.state = "failed";
});
