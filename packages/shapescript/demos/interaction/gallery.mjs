// Run with node demos/interaction/gallery.mjs [output.html] in this package.
import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

function gallery(
  T,
  OrbitControls,
  RoomEnvironment,
  sea,
  snowfield,
  snowHeight,
) {
  const el = (id) => document.getElementById(id);
  const canvas = el("view");
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  if (
    !renderer.extensions.has("EXT_color_buffer_float") &&
    !renderer.extensions.has("EXT_color_buffer_half_float")
  )
    throw Error("この端末では浮動小数点の描画に対応していません。");
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const pmrem = new T.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.44;
  room.dispose();
  pmrem.dispose();
  const camera = new T.PerspectiveCamera(35, 1, 0.1, 80);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.maxPolarAngle = 1.25;
  orbit.minDistance = 3;
  orbit.maxDistance = 26;
  function resetView() {
    camera.position
      .set(2.25, 5.9, 7.6)
      .multiplyScalar(Math.max(1.08, 1.52 / camera.aspect));
    orbit.maxDistance = Math.max(26, camera.position.length() * 1.6);
    orbit.target.set(0, -0.18, 0);
    orbit.update();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(1.65, window.devicePixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    resetView();
  }
  resize();
  window.addEventListener("resize", resize);
  const sun = new T.DirectionalLight(0xffeed2, 2.8);
  sun.position.set(-4, 5, -3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -5,
    right: 5,
    bottom: -5,
    top: 5,
    near: 0.1,
    far: 18,
  });
  sun.shadow.normalBias = 0.012;
  scene.add(sun, new T.HemisphereLight(0xd3ebff, 0xc7b4a1, 0.83));
  const box = (parent, x, y, z, w, h, d, color, metalness = 0.08) => {
    const mesh = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color, metalness, roughness: 0.37 }),
    );
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  box(scene, 0, -0.57, 0, 7.23, 0.16, 5.23, 0x1c3546);
  const pool = new T.Group();
  scene.add(pool);
  box(pool, 0, -0.475, 0, 7, 0.04, 5, 0x356971);
  const tiles = new T.InstancedMesh(
    new T.BoxGeometry(0.489, 0.04, 0.489),
    new T.MeshStandardMaterial({ roughness: 0.45 }),
    140,
  );
  for (let i = 0; i < 140; i++) {
    const x = i % 14,
      z = Math.floor(i / 14);
    tiles.setMatrixAt(
      i,
      new T.Matrix4().makeTranslation((x - 6.5) * 0.5, -0.45, (z - 4.5) * 0.5),
    );
    tiles.setColorAt(i, new T.Color((x + z) % 2 ? 0x5eb8b9 : 0x8ad2cd));
  }
  tiles.receiveShadow = true;
  pool.add(tiles);
  const rails = new T.Group();
  scene.add(rails);
  for (const s of [-1, 1]) {
    box(rails, 3.57 * s, -0.25, 0, 0.15, 0.66, 5.28, 0x304859, 0.45);
    box(rails, 0, -0.25, 2.57 * s, 7, 0.66, 0.15, 0x304859, 0.45);
    box(rails, 3.57 * s, 0.08, 0, 0.15, 0.025, 5.28, 0xc2a379, 0.54);
    box(rails, 0, 0.08, 2.57 * s, 7, 0.025, 0.15, 0xc2a379, 0.54);
  }
  const ball = new T.Group();
  scene.add(ball);
  for (const [from, to, color] of [
    [0, 1.37, 0xef481e],
    [1.37, 1.77, 0xffedbd],
    [1.77, Math.PI, 0xef481e],
  ]) {
    const piece = new T.Mesh(
      new T.SphereGeometry(0.33, 56, 28, 0, 2 * Math.PI, from, to - from),
      new T.MeshPhysicalMaterial({ color, roughness: 0.18, clearcoat: 1 }),
    );
    piece.castShadow = true;
    ball.add(piece);
  }
  const styles = [
    ["realistic", "プール", "#50dbd3"],
    ["ink", "墨絵", "#97a5c8"],
    ["lava", "溶岩", "#ff7c42"],
    ["neon", "ネオン", "#e684fa"],
    ["ice", "氷", "#c8eeff"],
    ["snow", "雪", "#eff6ff"],
    ["sand", "砂", "#ebbf76"],
    ["mud", "泥", "#ac8062"],
    ["grass", "草原", "#7cc975"],
    ["rice", "稲田", "#c6cf55"],
  ];
  const period = 8;
  let index,
    water,
    events,
    active,
    waveOptions,
    time = 2.45,
    playing = true,
    dirty = true;
  const path = (t) => [
    2.55 * Math.sin((t * Math.PI) / 4 - 0.88),
    1.12 * Math.sin((t * Math.PI) / 2 + 0.52),
  ];
  function select(i) {
    index = i;
    const style = styles[i][0];
    water = i < 5;
    pool.visible = water;
    rails.position.y = water ? 0 : -0.055;
    if (active) {
      scene.remove(active.object);
      active.object.traverse((m) => {
        if (m.isInstancedMesh) m.dispose();
        m.geometry?.dispose();
        m.material?.dispose();
      });
    }
    events = [];
    for (let k = 0; k <= period * 30; k += water ? 3 : 1) {
      const t = k / 30,
        [x, z] = path(t);
      events.push({
        time: t,
        x,
        z,
        strength: water ? 0.45 : 0.96,
        radius: water ? 0.28 : 0.315,
      });
    }
    if (water) {
      const optics = {
        wetness: 1,
        roughness: 0.12,
        refraction: 0.83,
        reflection: 0.08,
        reflectionBlur: 0,
        depth: 1,
        absorption: [0.62, 0.18, 0.09],
        ior: 1.33,
      };
      waveOptions = {
        resolution: 144,
        damping: 0.98,
        propagation: 1.75,
        caustics: 0.92,
        foam: i === 0 ? 0.55 : 0.14,
        spray: i < 2 ? 0.66 : 0.18,
        style,
        events,
      };
      active = sea(
        7,
        5,
        new T.Color(0.018, 0.18, 0.2),
        1,
        0,
        37,
        0,
        0,
        optics,
        waveOptions,
      );
    } else {
      const fields = [
        ["size", 7, 5],
        ["depth", i === 5 ? 0.48 : 0.275],
        ["detail", 0.89],
        ["seed", 13],
      ].map(([name, ...value]) => ({ name, value }));
      const { object, effect } = snowfield(fields, (_, v) => v, {
        style,
        recovery: i >= 8 ? 2.6 : 0,
        powder: i < 8 ? 0.9 : 0,
        events,
      });
      active = { object, update: (t) => effect.seek(t, period) };
    }
    scene.add(active.object);
    buttons.forEach((b, n) => b.setAttribute("aria-pressed", String(i === n)));
    el("hint").textContent = water
      ? "タップで波紋を作る"
      : "タップで跡をつける";
    dirty = true;
  }
  const buttons = styles.map(([, name, color], i) => {
    const button = document.createElement("button");
    button.textContent = name;
    button.style.setProperty("--dot", color);
    button.onclick = () => select(i);
    el(i < 5 ? "water" : "ground").append(button);
    return button;
  });
  const seek = el("seek");
  function play(on) {
    playing = on;
    el("play").textContent = on ? "一時停止" : "再生";
    dirty = true;
  }
  el("play").onclick = () => play(!playing);
  el("clear").onclick = () => {
    time = 0;
    select(index);
  };
  el("reset").onclick = () => {
    resetView();
    dirty = true;
  };
  seek.oninput = () => {
    play(false);
    time = +seek.value;
  };
  orbit.addEventListener("change", () => {
    dirty = true;
  });
  const ray = new T.Raycaster(),
    plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  let pointer;
  canvas.addEventListener("pointerdown", (e) => {
    pointer = e.isPrimary ? [e.clientX, e.clientY] : undefined;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (
      !pointer ||
      Math.hypot(e.clientX - pointer[0], e.clientY - pointer[1]) > 5
    )
      return;
    const b = canvas.getBoundingClientRect(),
      point = new T.Vector3();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - b.left) / b.width) * 2 - 1,
        1 - ((e.clientY - b.top) / b.height) * 2,
      ),
      camera,
    );
    if (
      !ray.ray.intersectPlane(plane, point) ||
      Math.abs(point.x) > 3.5 ||
      Math.abs(point.z) > 2.5
    )
      return;
    // Replace the history even at the tap limit so cached GPU snapshots
    // reflect edits made after scrubbing backward.
    if (time > period - 0.24) time = 0;
    if (water) {
      events = events.slice();
      waveOptions.events = events;
    }
    if (events.length >= 400)
      events.splice(
        events.findIndex((hit) => hit.tap),
        1,
      );
    events.push({
      time,
      x: point.x,
      z: point.z,
      radius: 0.36,
      strength: 1,
      tap: true,
    });
    events.sort((a, b) => a.time - b.time);
    // Show the impact even while paused.
    time += water ? 0.09 : 0.12;
    dirty = true;
  });
  select(0);
  let last = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min(0.085, (now - last) / 1000));
    last = now;
    if (playing || dirty) {
      if (playing) time = (time + dt) % period;
      const [x, z] = path(time);
      ball.position.set(
        x,
        water
          ? 0.105 + 0.035 * Math.sin(6 * time)
          : snowHeight(x, z, active.object.userData.snow) + 0.25,
        z,
      );
      ball.rotation.set(z / 0.33, 0.22, -x / 0.33);
      active.update(time);
      renderer.render(scene, camera);
      seek.value = time;
      el("clock").textContent = time.toFixed(2) + " / 8 s";
      el("status").hidden = true;
      dirty = false;
    }
    requestAnimationFrame(frame);
  }
  frame(last);
}

const bundle = await build({
  stdin: {
    contents: `
 import * as T from 'three';
 import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
 import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
 import {sea} from './src/shapescript/sea.ts';
 import {snowfield,snowHeight} from './src/shapescript/snowfield.ts';
 (${gallery.toString()})(T,OrbitControls,RoomEnvironment,sea,snowfield,snowHeight);
 `,
    resolveDir: fileURLToPath(new URL("../../", import.meta.url)),
  },
  bundle: true,
  minify: true,
  format: "iife",
  write: false,
});
const html = `<!doctype html><html lang="ja"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mulmo3D  •  水面と地面</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#f3f9fe;font:14px system-ui,"Hiragino Sans",sans-serif;background:radial-gradient(ellipse at 50% 44%,#223e53,#0c1925 64%,#09121b);height:100dvh;display:flex;flex-direction:column;overflow:hidden}
header,footer,nav,section,.row{display:flex;align-items:center;justify-content:center;gap:10px}
header{justify-content:space-between;margin:20px 4% 0}
h1{font-size:18px;margin:0;font-weight:600;letter-spacing:.06em}
strong{color:#71e3cf;letter-spacing:.07em;margin-right:18px}
nav{gap:28px;margin:14px 0 0;flex-wrap:wrap}
section{gap:4px;background:#07131e80;padding:5px;border-radius:15px;border:1px solid #ffffff12}
button{cursor:pointer;border:none;border-radius:10px;background:transparent;color:#cad7e1;font:inherit;padding:9px 13px}
button:hover,#reset:hover{background:#ffffff19}
button[aria-pressed=true]{background:#324c61;color:white;box-shadow:inset 0 0 0 1px #ffffff20}
section button:before{display:inline-block;content:'';background:var(--dot);width:9px;height:9px;border-radius:50%;margin-right:8px}
#reset,#clear{border:1px solid #ffffff24}
main{flex:1;min-height:0;position:relative}canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
canvas:active{cursor:grabbing}
footer{flex-direction:column;padding:0 16px 24px;color:#a7bbc9;font-size:13px}
.row{width:min(650px,100%);background:#07121cb0;border:1px solid #ffffff21;padding:9px;border-radius:18px;gap:14px}
#play{background:#80ebd7;color:#103534;width:87px;font-weight:600}
#clock{font:13px ui-monospace,monospace;white-space:nowrap}
input{flex:1;min-width:40px;accent-color:#80ebd7;cursor:pointer}
#hint{color:#e4f2ff}
#status{position:absolute;top:44%;left:50%;transform:translateX(-50%);border-radius:16px;background:#0c1621;padding:18px}
@media(max-width:910px){nav{gap:5px}button{padding:8px 9px}body{font-size:13px}}
@media(max-width:785px){header{margin-top:10px}nav{flex-direction:column;margin-top:10px}section{width:min(410px,98%);justify-content:space-around;gap:0}section button{padding:8px 4px}section button:before{margin-right:4px;width:7px;height:7px}footer{padding-bottom:12px;font-size:11px}h1{font-size:14px}strong{margin-right:8px}.row{gap:7px}#play{width:64px}#clock{font-size:11px}}
@media(max-height:530px){header{display:none}nav{flex-direction:row;margin-top:4px}section{width:auto}section button{font-size:11px;padding:5px}footer{padding-bottom:3px;gap:3px}.row{padding:3px}}
</style>
<header><h1><strong>Mulmo3D</strong>水面と地面</h1><button id="reset">視点を戻す</button></header>
<nav><section id="water" aria-label="波の表現"></section><section id="ground" aria-label="地面の素材"></section></nav>
<main><canvas id="view"></canvas><div id="status" role="status">描画を準備中…</div></main>
<footer><div><span id="hint"></span>&ensp;·&ensp;ドラッグで回転&ensp;·&ensp;ピンチ・ホイールで拡大</div>
<div class="row"><button id="play">一時停止</button><input id="seek" type="range" min="0" max="8" step="0.01" aria-label="再生位置"><output id="clock"></output><button id="clear">最初から</button></div></footer>
<script>
window.addEventListener('error',()=>{const box=document.getElementById('status');box.hidden=false;box.textContent='描画できませんでした。WebGL 2 対応のブラウザで開いてください。'});
</script>
<script>${bundle.outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script")}</script></html>`;
await writeFile(process.argv[2] ?? "Mulmo3D-Interaction.html", html);
