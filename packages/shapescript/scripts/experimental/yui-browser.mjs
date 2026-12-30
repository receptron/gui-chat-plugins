import { still } from "./yui-still.mjs";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { loadGlb } from "../../src/shapescript/glb.ts";
import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { addFace } from "./yui-face.mjs";
import { addHair } from "./yui-hair.mjs";
import { addBody } from "./yui-body.mjs";
const $ = (id) => document.getElementById(id);
async function start() {
  const scene = new T.Scene(),
    head = new T.Group(),
    camera = new T.OrthographicCamera(-160, 160, 160, -160, 1, 8000);
  scene.background = new T.Color(0xbba799);
  scene.add(head, new T.HemisphereLight(0xfff8f3, 0xffd8cf, 1.34));
  for (const [x, y, z, c, i] of [
    [4, 3, 6, 0xfff0df, 1.88],
    [-3, 3, -4, 0xffe5ca, 2.15],
    [-4, 1, 3, 0xe0eeff, 0.67],
  ]) {
    const l = new T.DirectionalLight(c, i);
    l.position.set(x, y, z);
    scene.add(l);
  }
  const pose = addFace(head);
  const query = new URLSearchParams(location.search);
  const clay = query.has("clay") && query.has("still");
  if (!clay) addHair(head);
  const body = new T.Group();
  scene.add(body);
  addBody(body);
  let renderer;
  try {
    renderer = new WebGPURenderer({ antialias: true });
    await renderer.init();
  } catch {
    renderer = new T.WebGLRenderer({ antialias: true });
  }
  $("status").textContent = renderer.backend?.isWebGPUBackend
    ? "WebGPU"
    : "WebGL";
  if (query.has("still")) {
    if (clay) {
      const neutral = new T.MeshStandardMaterial({
        color: 0xbcbcbc,
        roughness: 0.85,
        side: T.DoubleSide,
      });
      scene.traverse((o) => {
        if (o.isMesh) o.material = neutral;
      });
      scene.background = new T.Color(0x777777);
    }
    const pitch = T.MathUtils.clamp(Number(query.get("pitch")) || 0, -45, 45);
    head.rotation.set(T.MathUtils.degToRad(pitch), 0.05, 0);
    pose(
      query.has("closed")
        ? { blink: 1 }
        : query.has("smiling")
          ? { blink: 1, smile: 1, open: 0.85 }
          : {},
    );
    return still(
      renderer,
      scene,
      camera,
      Number(query.get("still")) || 0,
      Math.min(96, Math.max(1, Number(query.get("samples")) || 48)),
      clay,
    );
  }
  const main = document.querySelector("main"),
    yaw = $("yaw");
  main.append(renderer.domElement);
  let full = false,
    playing = false,
    frame = 0;
  function draw() {
    const w = main.clientWidth,
      h = main.clientHeight,
      a = (yaw.value * Math.PI) / 180,
      r = full ? Math.max(930, (345 * h) / w) : Math.max(158, (137 * h) / w),
      y = full ? -738 : -19;
    Object.assign(camera, {
      left: (-r * w) / h,
      right: (r * w) / h,
      top: r,
      bottom: -r,
    });
    camera.position.set(3200 * Math.sin(a), y, 3200 * Math.cos(a));
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(main.clientWidth, main.clientHeight, false);
    draw();
  }
  function button(id, label, fn) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = fn;
    $(id).append(b);
    return b;
  }
  for (const [label, values] of Object.entries({
    自然: {},
    微笑み: { smile: 0.8, gaze: -0.6 },
    驚き: { open: 1 },
    笑顔: { blink: 1, smile: 1, open: 0.85 },
    ウインク: { wink: 1, smile: 0.75 },
    閉眼: { blink: 1 },
  })) {
    const b = button("moods", label, () => {
      playing = false;
      head.rotation.set(0, 0, 0);
      for (const el of $("moods").children) el.classList.remove("active");
      b.classList.add("active");
      pose(values);
      draw();
    });
  }
  for (const [label, a] of [
    ["正面", 0],
    ["斜め", -42],
    ["横顔", -90],
    ["後ろ", 180],
  ])
    button("angles", label, () => {
      yaw.value = a;
      draw();
    });
  const view = button("angles", "全身", () => {
    full = !full;
    view.textContent = full ? "顔" : "全身";
    draw();
  });

  const play = button("moods", "演技 ▶", () => {
    if (playing) {
      playing = false;
      play.classList.remove("active");
      return;
    }
    for (const el of $("moods").children) el.classList.remove("active");
    play.classList.add("active");
    playing = true;
    cancelAnimationFrame(frame);
    const start = performance.now();
    function step(now) {
      if (!playing) return;
      const t = (Math.max(0, now - start) / 1000) % 6;
      const beat = (center, width) => Math.exp(-(((t - center) / width) ** 2));
      const smile = beat(3.3, 1);
      head.rotation.set(
        0.11 * beat(1.5, 0.48) - 0.08 * smile,
        0.32 * beat(1.3, 0.66) - 0.17 * smile,
        0.12 * smile,
      );
      pose({
        gaze: beat(0.9, 0.42) - 0.5 * smile,
        smile,
        open: 0.65 * beat(3.25, 0.37),
        blink: Math.max(
          beat(1.6, 0.085),
          beat(4.7, 0.09),
          0.88 * beat(3.3, 0.36),
        ),
      });
      draw();
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  });
  const save = button("angles", "GLB 保存", async () => {
    playing = false;
    play.classList.remove("active");
    save.disabled = true;
    try {
      const root = new T.Group();
      root.add(head.clone(), body.clone());
      root.scale.setScalar(0.001);
      root.position.y = 1.587;
      const data = await new GLTFExporter().parseAsync(root, { binary: true });
      await loadGlb(new Uint8Array(data), false);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([data]));
      a.download = "Yui.glb";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      $("status").textContent = e.message;
      console.error(e);
    } finally {
      save.disabled = false;
    }
  });
  yaw.oninput = draw;
  main.onpointerdown = (e) => {
    main.setPointerCapture(e.pointerId);
    const x = e.clientX,
      angle = +yaw.value;
    main.onpointermove = (m) => {
      yaw.value = angle + (x - m.clientX) * 0.55;
      draw();
    };
  };
  main.onlostpointercapture = () => (main.onpointermove = null);
  window.onresize = resize;
  resize();
  $("moods").firstChild.click();
}
start().catch((e) => {
  $("status").textContent = e.message;
  console.error(e);
});
