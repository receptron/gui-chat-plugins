import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { loadVrmLibrary, DEFAULT_MAX_VRM_BYTES } from "../../src/vrm/index.ts";
import { parseShapeScript } from "../../src/shapescript/parser.ts";
import { astToThreeJS } from "../../src/shapescript/toThreeJS.ts";
import { VRM_BONE_KEY } from "../../src/shapescript/vrm.ts";
import { poseModel } from "../../src/shapescript/pose.ts";
import { disposeObject3D } from "../../src/shapescript/dispose.ts";
const by = (id) => document.getElementById(id);
const file = by("file"),
  backend = by("backend"),
  mood = by("mood"),
  yaw = by("yaw"),
  status = by("status");
const scene = new T.Scene();
const key = new T.DirectionalLight(0xfff2da, 1.32);
key.position.set(3, 4, 5);
scene.add(key, new T.HemisphereLight(0xffffff, 0xeddaed, 0.67));
scene.background = new T.Color(0xdbe2e7);
let library, model, renderer, bounds, head;
const rig = by("rig");
let builtin = true;

function clear() {
  if (model) {
    model.removeFromParent();
    disposeObject3D(model);
    model = null;
  }
}
function draw() {
  by("deg").textContent = yaw.value + "°";
  if (!model) return;

  const center = bounds.getCenter(new T.Vector3());
  const size = bounds.getSize(new T.Vector3());

  const a = (+yaw.value * Math.PI) / 180;
  for (const id of ["portrait", "full"]) {
    const canvas = by(id);
    const aspect = canvas.width / canvas.height;
    const near = id === "portrait";
    const target = near ? head : center;
    const h = near
      ? size.y * (builtin ? 0.4 : 0.34)
      : Math.max(
          size.y,
          (size.x * Math.abs(Math.cos(a)) + size.z * Math.abs(Math.sin(a))) /
            aspect,
        ) * 1.12;
    const camera = new T.OrthographicCamera(
      (-h * aspect) / 2,
      (h * aspect) / 2,
      h / 2,
      -h / 2,
      0.01,
      size.y * 10,
    );
    camera.position
      .copy(target)
      .addScaledVector(new T.Vector3(Math.sin(a), 0, Math.cos(a)), size.y * 3);
    camera.lookAt(target);
    renderer.setSize(canvas.width, canvas.height, false);
    renderer.render(scene, camera);
    canvas.getContext("2d").drawImage(renderer.domElement, 0, 0);
  }
}
function pose() {
  if (!builtin && !library) return;
  clear();
  const script = builtin
    ? `rig anime {
 height 1.65
 orientation 0 .5 0
 outfit "concert"
 hair .099 .046 .037
 skin .72 .43 .32
 eyes .21 .08 .025
 color .035 .22 .23
 accent .82 .28 .15
 animeHead {
  hair bob
  cheeks .65
  jaw -.45
  pupil 1.2
  skinGloss .16
  build .94
 }
 dance { hold beats 4 }
 face { key 0 expression ${mood.value || "calm"} }
}`
    : 'vrm "avatar.vrm" {\n dance { hold beats 4 }\n' +
      (mood.value ? " face { key 0 expression " + mood.value + " }\n" : "") +
      "}";
  by("source").textContent = script;
  model = astToThreeJS(parseShapeScript(script), { vrm: library });
  scene.add(model);
  poseModel(model, 0.5);
  model.updateMatrixWorld(true);
  bounds = new T.Box3().setFromObject(model, true);
  if (
    bounds.isEmpty() ||
    !Number.isFinite(bounds.getSize(new T.Vector3()).length()) ||
    bounds.max.y <= bounds.min.y
  )
    throw Error("人物の寸法を取得できません。");
  head = bounds.getCenter(new T.Vector3());
  model.traverse((node) => {
    if (builtin ? node.name === "head" : node.userData[VRM_BONE_KEY] === "head")
      node.getWorldPosition(head);
  });

  if (builtin) head.y += bounds.getSize(new T.Vector3()).y * 0.042;
  draw();
}
async function open() {
  const asset = builtin ? null : file.files[0];
  const controls = [file, backend, yaw, mood, rig];
  controls.forEach((c) => (c.disabled = true));
  status.textContent = "人物を準備しています…";
  try {
    clear();
    library?.dispose();
    library = null;
    renderer?.dispose();
    renderer = null;
    for (const id of ["full", "portrait"])
      by(id).getContext("2d").clearRect(0, 0, 1080, 1200);
    if (asset && asset.size > DEFAULT_MAX_VRM_BYTES)
      throw Error("64 MiB を超えています");
    let gpu = false;
    if (backend.value === "g" && navigator.gpu) {
      try {
        renderer = new WebGPURenderer({ antialias: true });
        await renderer.init();
        gpu = !!renderer.backend.isWebGPUBackend;
      } catch (e) {
        console.warn(e);
      }
    }
    if (!gpu) {
      renderer?.dispose();
      renderer = new T.WebGLRenderer({ antialias: true });
    }
    if (asset)
      library = await loadVrmLibrary(
        { "avatar.vrm": await asset.arrayBuffer() },
        {
          experimentalVrm0: true,
          ...(gpu ? { mtoonMaterialType: MToonNodeMaterial } : {}),
        },
      );
    pose();
    status.textContent =
      (gpu ? "WebGPU" : "WebGL") +
      "　·　" +
      (asset?.name ?? "rig anime · 8.110");
  } catch (e) {
    status.textContent = e.message;
    console.error(e);
  } finally {
    controls.forEach((c) => (c.disabled = false));
  }
}
file.onchange = () => {
  if (file.files.length) {
    builtin = false;
    open();
  }
};
rig.onclick = () => {
  builtin = true;
  file.value = "";
  open();
};
backend.onchange = open;
by("save").onclick = () => {
  if (!model) return;
  const a = document.createElement("a");
  const c = document.createElement("canvas");
  c.width = 1800;
  c.height = 1200;
  const ctx = c.getContext("2d");
  ctx.drawImage(by("portrait"), 0, 0);
  ctx.drawImage(by("full"), 1080, 0);
  a.download =
    "portrait-" + (mood.value || "neutral") + "-" + yaw.value + ".png";
  a.href = c.toDataURL();
  a.click();
};
open();
mood.onchange = () => {
  try {
    pose();
  } catch (e) {
    status.textContent = e.message;
  }
};
yaw.oninput = draw;

// The reference stays separate from the scene, including when saving a PNG.
const guide = by("guide");
const overlay = by("overlay");
const placement = () => {
  overlay.style.opacity = by("opacity").value;
  overlay.style.transform =
    "translate(" +
    by("dx").value +
    "%," +
    by("dy").value +
    "%) scale(" +
    by("zoom").value +
    ")";
};
for (const id of ["opacity", "dx", "dy", "zoom"]) by(id).oninput = placement;
guide.onchange = () => {
  const ref = guide.files[0];
  if (!ref) return;
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(ref.type) ||
    ref.size > 32 * 1024 * 1024
  ) {
    status.textContent =
      "比較画像には32 MiB以下のPNG、JPEG、WebPを選択してください。";
    return;
  }
  const url = URL.createObjectURL(ref);
  const image = new Image();
  image.onload = () => {
    if (overlay.src) URL.revokeObjectURL(overlay.src);
    overlay.src = url;
    overlay.hidden = false;
    by("alignment").hidden = false;
    placement();
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    status.textContent = "参考画を読み込めません。";
  };
  image.src = url;
  guide.value = "";
};
by("remove").onclick = () => {
  URL.revokeObjectURL(overlay.src);
  overlay.removeAttribute("src");
  overlay.hidden = true;
  by("alignment").hidden = true;
};
