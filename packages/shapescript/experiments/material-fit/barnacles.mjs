import { compositeSurface } from "./surface-layers.mjs";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import * as T from "three";
import { filteredSurface } from "./filtered-surface.mjs";

const nx = 960,
  ny = 480,
  width = 100,
  height = 50;
const { sin, cos, abs, hypot, atan2, max, min } = Math;
function smooth(a, b, x) {
  const f = max(0, min(1, (x - a) / (b - a)));
  return f * f * (3 - 2 * f);
}
function colony() {
  let seed = 42;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const shells = [];
  for (let k = 0; k < 500; k++) {
    const r = 1.1 + 7.7 * rand() ** 2,
      x = (rand() - 0.5) * (width - 2.15 * r),
      y = (rand() - 0.5) * (height - 2.15 * r);
    if (shells.some((s) => hypot(s.x - x, s.y - y) < 0.91 * (r + s.r)))
      continue;
    if (sin(0.1 * x + 0.06 * y) + 0.6 * cos(0.28 * y - 0.07 * x) < -0.55)
      continue;
    shells.push({
      x,
      y,
      r,
      turn: rand() * 6.28,
      h: r * (0.68 + rand() * 0.62),
      tint: rand(),
    });
  }
  return shells;
}
const shells = colony();
const field = new ImprovedNoise();
const mask = new Float32Array((nx + 1) * (ny + 1));
const base = new Float32Array(mask.length * 4),
  layer = new Float32Array(base.length);
for (let j = 0; j <= ny; j++)
  for (let i = 0; i <= nx; i++) {
    const x = width * (i / nx - 0.5),
      y = height * (0.5 - j / ny),
      idx = 4 * (j * (nx + 1) + i);
    const broad = field.noise(0.09 * x, 0.13 * y, 2.4);
    const grain = field.noise(0.42 * x, 0.65 * y, 5.3);
    const fine = field.noise(1.8 * x, 2.1 * y, 8.2);
    const vein =
      1 -
      smooth(
        0.015,
        0.06,
        abs(field.noise(0.05 * x, 0.12 * y, 1.3) + 0.15 * grain + 0.045 * fine),
      );
    const rock = max(0.08, 1 + 0.96 * broad + 0.36 * grain + 0.11 * fine);
    base.set(
      [
        0.001 * rock,
        0.069 * rock + 0.14 * vein,
        0.113 * rock + 0.15 * vein,
        0.118 * rock + 0.129 * vein,
      ],
      idx,
    );
    let z = 0;
    for (const s of shells) {
      const u = (x - s.x) / s.r,
        v = (y - s.y) / s.r;
      if (abs(u) > 1.15 || abs(v) > 1.15) continue;
      const a = atan2(v, u) + s.turn,
        plate = cos(6 * a + 0.21 * sin(3 * a)),
        rib = cos(36 * a + sin(6 * a));
      const d =
        hypot(u, v) * (1 + 0.065 * plate + 0.035 * sin(5 * a) + 0.014 * rib);
      const cover = smooth(1.04, 0.94, d);
      const outer = max(0, 1.7 - 1.63 * d);
      const lip = 0.99 + 0.065 * cos(6 * a) + 0.041 * sin(3 * a);
      const wall =
        min(outer, lip) *
        (0.29 + 0.71 * smooth(0.235, 0.36, d)) *
        (1 + 0.023 * rib - 0.09 * smooth(0.83, 1, plate));
      const rise = cover * wall * s.h;
      if (rise <= z) continue;
      z = rise;
      const groove =
        0.74 +
        0.12 * rib -
        0.26 * smooth(0.83, 1, plate) +
        0.04 * sin(85 * d + 3 * sin(a));
      const tint = s.tint,
        seam = abs(sin(a) * d + 0.024 * sin(12 * d));
      const aperture = 0.12 + 0.16 * smooth(0.015, 0.045, seam);
      const gain =
        groove *
        (aperture + (1 - aperture) * smooth(0.26, 0.36, d)) *
        (0.65 + 0.52 * wall);
      mask[idx / 4] = cover;
      layer.set(
        [
          0.001 * wall * s.h,
          0.87 * gain,
          (0.62 + 0.18 * tint) * gain,
          (0.47 + 0.28 * tint) * gain,
        ],
        idx,
      );
    }
  }
let data, photo;
function compose() {
  const { samples, finish } = compositeSurface(
    base,
    layer,
    el("shells").checked ? mask : null,
    el("wet").checked,
    photo,
  );
  data = samples;
  const skin = filteredSurface(
    { roughness: 1, coat: 1, coatRoughness: 0.24 },
    data,
    nx,
    ny,
    0.1,
    0.05,
  );
  // Unlike the bottom-first normal map the finish buffer has its top row first.
  const map = new T.DataTexture(finish, nx + 1, ny + 1);
  map.flipY = true;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 4;
  map.offset.copy(skin.map.offset);
  map.repeat.copy(skin.map.repeat);
  map.needsUpdate = true;
  skin.clearcoatMap = skin.roughnessMap = skin.specularIntensityMap = map;
  const old = surface.material;
  old.map?.dispose();
  old.normalMap?.dispose();
  old.roughnessMap?.dispose();
  old.dispose();
  surface.material = skin;
  rebuild();
}
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-0.055, 0.055, 0.033, -0.033, 0.01, 2);
const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1600, 960, false);
document.querySelector("main").append(renderer.domElement);
renderer.setClearColor(0xadc7ca);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const light = new T.DirectionalLight(0xffe6c5, 3.1);
light.castShadow = true;
Object.assign(light.shadow.camera, {
  left: -0.065,
  right: 0.065,
  bottom: -0.065,
  top: 0.065,
  near: 0.01,
  far: 0.5,
});
light.shadow.mapSize.set(2048, 2048);
light.shadow.normalBias = 0.00009;
scene.add(light, new T.HemisphereLight(0xe0f3ff, 0x858384, 1.35));
const block = new T.Mesh(
  new T.BoxGeometry(0.1, 0.05, 0.009),
  new T.MeshStandardMaterial({ color: 0x364445 }),
);
block.position.z = -0.00451;
scene.add(block);
const surface = new T.Mesh(new T.PlaneGeometry());
surface.castShadow = surface.receiveShadow = true;
scene.add(surface);
const el = (id) => document.getElementById(id);
const edge = new T.Mesh(new T.PlaneGeometry(), block.material);
scene.add(edge);
function rebuild() {
  const step = +el("grid").value;
  const cols = step ? nx / step : 1,
    rows = step ? ny / step : 1;
  surface.geometry.dispose();
  const g = (surface.geometry = new T.PlaneGeometry(0.1, 0.05, cols, rows));
  if (step) {
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++)
      p.setZ(
        k,
        data[
          4 * step * (Math.floor(k / (cols + 1)) * (nx + 1) + (k % (cols + 1)))
        ],
      );
  }
  g.computeVertexNormals();
  edge.geometry.dispose();
  const face = (edge.geometry = new T.PlaneGeometry(0.1, 0.01, cols, 1));
  for (let i = 0; i <= cols; i++) {
    const x = 0.1 * (i / cols - 0.5);
    face.attributes.position.setXYZ(
      i,
      x,
      -0.025,
      g.attributes.position.getZ(rows * (cols + 1) + i),
    );
    face.attributes.position.setXYZ(i + cols + 1, x, -0.025, -0.00002);
  }
  face.computeVertexNormals();
  el("stats").textContent =
    (el("shells").checked ? shells.length : 0) +
    " 個体　／　表面 " +
    (2 * cols * rows).toLocaleString() +
    " 三角形";
  draw();
}
function draw() {
  const angle = +el("angle").value,
    a = (angle * Math.PI) / 180;
  camera.position.set(0, -sin(a), cos(a));
  camera.up.set(0, cos(a), sin(a));
  camera.lookAt(0, 0, 0);
  camera.zoom = +el("zoom").value;
  camera.updateProjectionMatrix();
  light.position.set(+el("sun").value, 0.074, 0.089);
  surface.castShadow = el("shadows").checked;
  el("deg").textContent = angle + "°";
  renderer.render(scene, camera);
}
el("grid").onchange = rebuild;
for (const input of document.querySelectorAll('input[type="range"]'))
  input.oninput = draw;
for (const button of document.querySelectorAll("button"))
  button.onclick = () => {
    el("angle").value = button.value;
    draw();
  };
for (const id of ["wet", "shells"]) el(id).onchange = compose;
el("shadows").onchange = draw;
el("photo").onchange = async () => {
  const file = el("photo").files[0];
  if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const c = document.createElement("canvas");
    c.width = nx + 1;
    c.height = ny + 1;
    const ctx = c.getContext("2d");
    const scale = max(c.width / img.width, c.height / img.height);
    ctx.drawImage(
      img,
      (c.width - img.width * scale) / 2,
      (c.height - img.height * scale) / 2,
      img.width * scale,
      img.height * scale,
    );
    img.close();
    if (el("photo").files[0] !== file) return;
    photo = ctx.getImageData(0, 0, c.width, c.height).data;
    compose();
  } catch {
    el("photo").value = "";
    alert("画像を読み込めませんでした。");
  }
};
el("reset").onclick = () => {
  photo = undefined;
  el("photo").value = "";
  compose();
};
compose();
