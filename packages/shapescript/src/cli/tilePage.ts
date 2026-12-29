import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  interactiveTileBudget,
  TileStream,
  type Tile,
} from "../display/tileStream";
import { tilePixels } from "./tilePixels";
import { tileLoader } from "../display/tileLoader";

import { parseShapeScript } from "../shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../shapescript/toThreeJS";
import { cameraAt } from "../shapescript/stage";
import { scriptFraming, SCRIPT_CAMERA_FOV } from "../display/camera";

declare global {
  interface Window {
    mulmoTileFilm?: boolean;
    mulmoTileFrame?: (time: number, diagnostic?: boolean) => Promise<void>;
    mulmoTileSnapshot?: () => {
      png: string;
      report: ReturnType<typeof tileReport>;
    };
  }
}

export function tileCamera(source: string, duration: number) {
  if (typeof source !== "string" || !Number.isFinite(duration) || duration <= 0)
    throw Error("A tile camera needs a positive duration in seconds");
  const nodes = parseShapeScript(source);
  if (nodes.length !== 1 || nodes[0]?.type !== "camera")
    throw Error("Expected a single camera block");
  const path = sceneInfoOf(astToThreeJS(nodes)).camera;
  if (!path) throw Error("Missing tile camera");
  return (camera: THREE.PerspectiveCamera, bounds: THREE.Box3, t: number) => {
    if (!Number.isFinite(t) || t < 0 || t > duration)
      throw Error("Tile camera time outside timeline");
    const shot = cameraAt(path, t, camera.aspect);
    camera.fov = shot.fov ?? SCRIPT_CAMERA_FOV;
    const { position, target } = scriptFraming(
      shot,
      bounds,
      camera.fov,
      camera.aspect,
    );
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return { ...target };
  };
}

// This entry is only started by the generated tile viewer. Rendering a CLI
// frame must never cause a request to a tile server.
function element(tag: string) {
  const e = document.querySelector(tag);
  if (!e) throw Error("Missing " + tag);
  return e;
}
function tileReport(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  stream: TileStream,
  camera: THREE.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  time: number | null,
) {
  const stats = stream.stats();
  const samples = tilePixels(renderer, scene, camera, stream.displayedRoots());
  return {
    version: 1,
    backend: "webgl",
    time,
    width: canvas.width,
    height: canvas.height,
    complete: !(stats.visiblePending || stats.errors || stats.omitted.length),
    camera: {
      world: camera.matrixWorld.toArray(),
      view: camera.matrixWorldInverse.toArray(),
      projection: camera.projectionMatrix.toArray(),
    },
    stats,
    tiles: stream
      .diagnostics()
      .map((tile) => ({ ...tile, ...samples.get(tile.id) })),
  };
}
export function startTiles() {
  const data = document.getElementById("mulmo-tiles");
  if (!data) return;
  const info = element("output");
  const error = element("aside");
  try {
    const {
      tiles,
      title,
      credits,
      assets,
      camera: source,
      duration = 0,
    } = JSON.parse(data.textContent ?? "") as {
      tiles: Tile[];
      title?: string;
      credits?: string;
      camera?: string;
      duration?: number;
      assets?: Record<string, string>;
    };
    const film = window.mulmoTileFilm === true;
    const path =
      source === undefined ? undefined : tileCamera(source, duration);
    if (film) {
      if (!path) throw Error("Movie mode requires a tile camera");
      const style = document.createElement("style");
      style.textContent = "header,footer,nav,aside{display:none}";
      document.head.append(style);
    }
    data.remove();
    document.title = title || "Mulmo3D";
    element("h1").textContent = document.title;
    element("footer").textContent = credits ?? "";
    const scene = new THREE.Scene();
    const box = new THREE.Box3();
    for (const t of tiles)
      box.union(
        new THREE.Box3(
          new THREE.Vector3().fromArray(t.bounds),
          new THREE.Vector3().fromArray(t.bounds, 3),
        ),
      );
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(0.1, box.getSize(new THREE.Vector3()).length() / 2);
    const camera = new THREE.PerspectiveCamera(
      38,
      1,
      radius / 5000,
      radius * 100,
    );
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: film,
    });
    renderer.setPixelRatio(film ? 1 : Math.min(2, devicePixelRatio));
    document.body.prepend(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.maxDistance = radius * 40;
    controls.minDistance = radius * 0.005;
    controls.maxPolarAngle = Math.PI * 0.51;
    scene.background = new THREE.Color(0xe9eff5);
    const sun = new THREE.DirectionalLight(0xfff6e6, 1.4);
    sun.position.set(-3, 6, 2);
    scene.add(new THREE.HemisphereLight(0xf6faff, 0xc3ccd8, 1.86), sun);
    const ahead = camera.clone();
    let time = 0,
      started: number | undefined,
      onPath = !!path,
      exact = false;
    let frame = 0;
    const play = document.createElement("button");
    const slider = document.createElement("input");
    const clock = document.createElement("span");
    function pause() {
      started = undefined;
      play.textContent = "Play";
    }
    function leavePath() {
      pause();
      onPath = false;
    }
    function pose(t: number) {
      if (!path) return;
      const target = path(camera, box, t);
      controls.target.set(target.x, target.y, target.z);
      slider.value = String(t);
      clock.textContent = t.toFixed(1) + " / " + duration + " s";
    }
    if (path && !film) {
      const nav = element("nav") as HTMLElement;
      nav.style.flexWrap = "wrap";
      const row = document.createElement("div");
      row.style.cssText =
        "display:flex;align-items:center;gap:10px;flex-basis:100%;font-variant-numeric:tabular-nums";
      slider.type = "range";
      slider.min = "0";
      slider.max = String(duration);
      slider.step = "any";
      slider.setAttribute("aria-label", "Camera time in seconds");
      slider.style.cssText =
        "pointer-events:auto;flex:1;min-width:40px;max-width:340px;accent-color:#34665f";
      play.textContent = "Play";
      play.onclick = () => {
        if (started !== undefined) {
          pause();
          return;
        }
        if (time >= duration) time = 0;
        onPath = true;
        started = performance.now() - time * 1000;
        play.textContent = "Pause";
        schedule();
      };
      slider.oninput = () => {
        pause();
        onPath = true;
        seek = true;
        time = slider.valueAsNumber;
        schedule();
      };
      row.append(play, slider, clock);
      nav.append(row);
      controls.addEventListener("start", leavePath);
    }

    let seek = false;
    function schedule() {
      if (!frame && !film && !exact) frame = requestAnimationFrame(redraw);
    }
    const url = assets
      ? new URL("https://tiles.invalid/")
      : new URL("./", location.href);
    const local: typeof fetch = async (input, init) => {
      init?.signal?.throwIfAborted();
      const path = decodeURIComponent(new URL(String(input)).pathname.slice(1));
      const encoded = assets?.[path];
      if (typeof encoded !== "string") throw Error("Missing " + path);
      const raw = atob(encoded);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return new Response(bytes, {
        headers: {
          "Content-Type": path.endsWith(".png")
            ? "image/png"
            : "application/octet-stream",
        },
      });
    };
    const stream = new TileStream(
      tiles,
      tileLoader(url, assets ? local : fetch),
      {
        ...(!film && { budget: interactiveTileBudget(navigator) }),
        hysteresis: film ? 0 : 0.1,
        mipmaps: "auto",
        retain: film ? 0 : 2,
        onChange: schedule,
        onError: (id, e) => {
          error.textContent = id + " · " + String(e);
          schedule();
        },
      },
    );
    scene.add(stream.root);
    function redraw() {
      frame = 0;
      if (started !== undefined) {
        time = Math.min(
          duration,
          Math.max(0, (performance.now() - started) / 1000),
        );
        if (time >= duration) pause();
        else schedule();
      }
      if (onPath) pose(time);
      const prefetch = path && started !== undefined;
      if (path && prefetch) {
        ahead.aspect = camera.aspect;
        path(ahead, box, Math.min(duration, time + 2.5));
      }
      camera.updateMatrixWorld();
      stream.update(camera, prefetch ? ahead : undefined, seek);
      seek = false;
      draw();
    }
    function draw() {
      renderer.render(scene, camera);
      const { loaded, pending, bytes, budget, levels, omitted } =
        stream.stats();
      const counts = new Map<number, number>();
      for (const i of Object.values(levels))
        counts.set(i, (counts.get(i) ?? 0) + 1);
      info.textContent =
        loaded +
        " / " +
        tiles.length +
        " tiles   ·   " +
        (bytes / 1048576).toFixed(1) +
        " / " +
        budget / 1048576 +
        " MiB   ·   " +
        renderer.info.render.triangles.toLocaleString() +
        " triangles" +
        (omitted.length ? " · over budget: " + omitted.length : "") +
        (pending ? "   ·   loading " + pending : "");
      document.body.dataset.pending = String(pending);
      document.body.dataset.loaded = String(loaded);
      element("small").textContent = [...counts]
        .sort(([a], [b]) => a - b)
        .map(([l, n]) => "LOD " + l + " × " + n)
        .join("   /   ");
    }
    function resize() {
      renderer.setSize(innerWidth, innerHeight);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
      schedule();
    }
    const view = (scale: number) => {
      leavePath();
      camera.fov = 38;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      camera.position
        .copy(center)
        .addScaledVector(
          new THREE.Vector3(-1, 0.49, 0.36).normalize(),
          radius * scale,
        );
      controls.update();
      schedule();
    };
    controls.addEventListener("change", schedule);
    window.mulmoTileSnapshot = () => {
      // Capture synchronously, before asynchronous loads change the scene.
      if (!film) draw();
      const canvas = renderer.domElement;
      const png = canvas.toDataURL("image/png");
      if (!png.startsWith("data:image/png;base64,"))
        throw Error("Could not capture tile image");
      return {
        png,
        report: tileReport(
          renderer,
          scene,
          stream,
          camera,
          canvas,
          onPath ? time : null,
        ),
      };
    };
    if (!film) {
      const capture = document.createElement("button");
      capture.textContent = "Snapshot";
      capture.title =
        "Save the current PNG and tile diagnostics in one JSON file";
      capture.onclick = () => {
        try {
          pause();
          if (frame) {
            cancelAnimationFrame(frame);
            redraw();
          }
          const file = new Blob(
            [JSON.stringify(window.mulmoTileSnapshot?.())],
            { type: "application/json" },
          );
          const link = document.createElement("a");
          link.download = "tile-snapshot.json";
          link.href = URL.createObjectURL(file);
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        } catch (e) {
          error.textContent = String(e);
        }
      };
      element("nav").append(capture);
    }
    if (path) {
      window.mulmoTileFrame = async (t, diagnostic) => {
        if (exact) throw Error("Previous tile frame is still loading");
        pause();
        onPath = true;
        cancelAnimationFrame(frame);
        frame = 0;
        exact = true;
        try {
          pose(t);
          time = t;
          stream.update(camera, undefined, true);
          if (diagnostic) await stream.waitForSnapshot();
          else await stream.waitForVisible();
          draw();
        } finally {
          exact = false;
        }
      };
    }
    window.addEventListener("resize", resize);
    document
      .querySelectorAll<HTMLButtonElement>("button[data-scale]")
      .forEach((b) => (b.onclick = () => view(Number(b.dataset.scale))));
    resize();
    if (path) pose(0);
    else view(3.25);
    window.addEventListener("pagehide", (e) => {
      if (!e.persisted) {
        cancelAnimationFrame(frame);
        delete window.mulmoTileFrame;
        delete window.mulmoTileSnapshot;
        stream.dispose();
        controls.dispose();
        renderer.dispose();
      }
    });
  } catch (e) {
    error.textContent = String(e);
  }
}
