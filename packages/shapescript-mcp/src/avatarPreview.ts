// The script of /avatar-preview: a page shown in an iframe sandboxed with
// `allow-scripts` alone (an opaque origin), which draws one VRM 1.0 file its
// parent posts to it. Nothing is fetched: the bytes are the message's, and the
// loader reads textures only from blob URLs it makes of them. None of the
// file's metadata is shown. `scripts/build-preview.mjs` makes the page.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  loadVrmLibrary,
  type LoadedVrmLibrary,
} from "@gui-chat-plugin/shapescript/vrm";

const MAX_BYTES = 48 * 1024 * 1024;
const NAME = "avatar";
/** `VRM_BONE_KEY`: the library marks each bone's node with its humanoid name. */
const BONE_KEY = "shapescriptVrmBone";
const FOV = 30;
/** Room around what is framed, enough to clear the buttons along the bottom. */
const MARGIN = 1.25;

type Framing = "full" | "head";

interface Shown {
  library: LoadedVrmLibrary;
  model: THREE.Object3D;
}

const element = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;
const status = element<HTMLDivElement>("status");
const buttons: Record<Framing, HTMLButtonElement> = {
  full: element<HTMLButtonElement>("full"),
  head: element<HTMLButtonElement>("head"),
};

function say(text: string, failed = false): void {
  status.textContent = text;
  status.hidden = text === "";
  status.classList.toggle("error", failed);
  status.setAttribute("role", failed ? "alert" : "status");
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function createViewer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-label", "3D avatar preview");
  document.body.prepend(canvas);

  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(1, 2, 3);
  const fill = new THREE.DirectionalLight(0xdde6ff, 0.5);
  fill.position.set(-2, 1, 1);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8290, 1.2), key, fill);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  const controls = new OrbitControls(camera, canvas);

  let shown: Shown | undefined;
  let framing: Framing = "full";

  const render = (): void => renderer.render(scene, camera);
  controls.addEventListener("change", render);

  /** What a framing shows, in the world. */
  function boxOf(model: THREE.Object3D, which: Framing): THREE.Box3 {
    model.updateMatrixWorld(true);
    const whole = new THREE.Box3().setFromObject(model);
    if (which === "full") return whole;
    let head: THREE.Object3D | undefined;
    model.traverse((object) => {
      if (object.userData[BONE_KEY] === "head") head = object;
    });
    if (!head) return whole;
    // The head bone is at the top of the neck: the face and hair are above it.
    const at = head.getWorldPosition(new THREE.Vector3());
    const height = whole.max.y - whole.min.y;
    const size = Math.min(
      Math.max(whole.max.y - at.y, height * 0.1),
      height * 0.4,
    );
    return new THREE.Box3(
      new THREE.Vector3(at.x - size * 0.7, at.y - size * 0.25, at.z - size / 2),
      new THREE.Vector3(at.x + size * 0.7, at.y + size * 1.05, at.z + size / 2),
    );
  }

  /** Looks at the model from the front (VRM 1.0 faces +Z), filling the view. */
  function frame(which: Framing): void {
    framing = which;
    for (const [name, button] of Object.entries(buttons))
      button.setAttribute("aria-pressed", String(name === which));
    if (!shown) return;
    const box = boxOf(shown.model, which);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const distance =
      (Math.max(size.y, size.x / camera.aspect, 0.01) / (2 * tan)) * MARGIN +
      size.z / 2;
    camera.position.set(center.x, center.y, center.z + distance);
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.minDistance = distance / 8;
    controls.maxDistance = distance * 4;
    controls.update();
    render();
  }

  function resize(): void {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  }

  function clear(): void {
    if (!shown) return;
    const { library, model } = shown;
    shown = undefined;
    scene.remove(model);
    // The instance's own materials and skeletons; the library frees the
    // geometry and textures it shares with them.
    model.traverse((object) => {
      const mesh = object as Partial<THREE.SkinnedMesh>;
      mesh.skeleton?.dispose();
      for (const material of [mesh.material ?? []].flat()) material.dispose();
    });
    library.dispose();
    renderer.renderLists.dispose();
    render();
  }

  function show(next: Shown): void {
    clear();
    shown = next;
    scene.add(next.model);
    frame("full");
  }

  window.addEventListener("resize", () => {
    resize();
    frame(framing);
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    say("The 3D view was lost. Reload the preview.", true);
  });
  canvas.addEventListener("webglcontextrestored", () => {
    say("");
    render();
  });
  for (const [name, button] of Object.entries(buttons))
    button.addEventListener("click", () => frame(name as Framing));
  resize();

  return { show, clear };
}

function start(): void {
  let viewer: ReturnType<typeof createViewer>;
  try {
    viewer = createViewer();
  } catch (error) {
    say(`This browser cannot draw 3D (WebGL): ${messageOf(error)}`, true);
    return;
  }
  const setEnabled = (enabled: boolean): void => {
    for (const button of Object.values(buttons)) button.disabled = !enabled;
  };

  let latest = 0;
  // One load at a time, and only the latest asked for: two files being decoded
  // at once would hold twice the memory.
  let queue: Promise<void> = Promise.resolve();

  async function load(bytes: ArrayBuffer, request: number): Promise<void> {
    if (request !== latest) return;
    let library: LoadedVrmLibrary | undefined;
    try {
      library = await loadVrmLibrary(
        { [NAME]: bytes },
        { maxFileBytes: MAX_BYTES },
      );
      if (request !== latest) return library.dispose();
      viewer.show({ library, model: library.create(NAME) });
      setEnabled(true);
      say("");
    } catch (error) {
      library?.dispose();
      if (request === latest) say(messageOf(error), true);
    }
  }

  window.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent) return;
    const data = event.data as { type?: unknown; bytes?: unknown } | null;
    if (data?.type !== "avatar") return;
    const request = ++latest;
    const { bytes } = data;
    viewer.clear();
    setEnabled(false);
    if (!(bytes instanceof ArrayBuffer))
      return say("The avatar could not be read: no file was received.", true);
    if (bytes.byteLength > MAX_BYTES)
      return say("The avatar is too large to preview (at most 48 MiB).", true);
    say("Loading avatar…");
    queue = queue.then(() => load(bytes, request));
  });

  say("Waiting for an avatar…");
  const ready = (): void => window.parent.postMessage({ type: "ready" }, "*");
  if (document.readyState === "complete") ready();
  else window.addEventListener("load", ready, { once: true });
}

start();
