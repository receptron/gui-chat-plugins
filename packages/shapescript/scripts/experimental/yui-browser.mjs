import { optics } from "./yui-optics.mjs";
import { still } from "./yui-still.mjs";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { loadGlb } from "../../src/shapescript/glb.ts";
import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { secondGeneration } from "./yui-retopo.mjs";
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

  // Rotate about the upper neck, keeping its attachment fixed in world space.
  const hinge = new T.Vector3(0, -45, 0);
  function placeHead() {
    head.position
      .copy(hinge)
      .applyQuaternion(head.quaternion)
      .negate()
      .add(hinge);
  }

  const query = new URLSearchParams(location.search);
  const eyes = query.has("classic")
    ? null
    : await optics(process.env.YUI_PLATES);
  const pose = addFace(
    head,
    eyes,
    process.env.YUI_GEN2 ? secondGeneration : null,
  );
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
  // Angles are in radians, in the same local head frame as the rig.
  const studies = {
    curious: {
      rotation: [-0.095, 0.122, 0.072],
      expression: { open: 0.9, gaze: 0.48, elevation: 0.16 },
    },
    sly: {
      rotation: [-0.018, -0.159, 0.086],
      expression: { smile: 0.82, gaze: -0.74 },
    },
    joy: {
      rotation: [-0.204, 0.211, 0.2],
      expression: { smile: 1, blink: 1, open: 0.94 },
    },
    wink: {
      rotation: [0.062, -0.105, 0.125],
      expression: { smile: 0.76, wink: 1, gaze: 0.16 },
    },
    warm: {
      rotation: [-0.022, 0.055, 0.035],
      expression: { smile: 0.24, gaze: -0.06, elevation: 0.1 },
    },
  };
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
    const study = Object.hasOwn(studies, query.get("study"))
      ? studies[query.get("study")]
      : null;
    if (study && !query.has("locked")) head.rotation.set(...study.rotation);
    else head.rotation.set(T.MathUtils.degToRad(pitch), 0.05, 0);
    placeHead();
    pose({
      view: T.MathUtils.degToRad(Number(query.get("still")) || 0),
      elevation: T.MathUtils.clamp(Number(query.get("elevation")) || 0, -1, 1),
      gaze: T.MathUtils.clamp(Number(query.get("gaze")) || 0, -1, 1),
      ...(query.has("closed")
        ? { blink: 1 }
        : query.has("smiling")
          ? { blink: 1, smile: 1, open: 0.85 }
          : {}),
      ...study?.expression,
    });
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
  const lens = new T.PerspectiveCamera(24, 1, 1, 20000);
  let portrait = false,
    locked = query.has("locked");
  let selected = {};
  function selectPose() {
    if (!locked && selected.rotation) head.rotation.set(...selected.rotation);
    else head.rotation.set(0, 0.05, 0);
  }
  let full = false,
    playing = false,
    frame = 0;
  let close = false,
    expression = {},
    lastPose;
  let settle;
  function draw(refine = false) {
    clearTimeout(settle);
    placeHead();
    const w = main.clientWidth,
      h = main.clientHeight,
      a = (yaw.value * Math.PI) / 180,
      r = close
        ? Math.max(30, (68 * h) / w)
        : full
          ? Math.max(930, (345 * h) / w)
          : Math.max(158, (137 * h) / w),
      y = close ? 3 : full ? -738 : -19;
    // Refine fine hair after interaction ends, within a bounded pixel budget.
    const native = Math.min(devicePixelRatio, 2);
    const target = Math.min(2, Math.sqrt(4000000 / Math.max(1, w * h)));
    const ratio = refine === true ? Math.max(native, target) : native;
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (!playing && ratio < target) settle = setTimeout(() => draw(true), 220);
    if (eyes || expression !== lastPose)
      pose({
        ...expression,
        view: a,
      });
    lastPose = expression;
    Object.assign(camera, {
      left: (-r * w) / h,
      right: (r * w) / h,
      top: r,
      bottom: -r,
    });
    const targetZ = close ? 58 : 0;
    camera.position.set(3200 * Math.sin(a), y, targetZ + 3200 * Math.cos(a));
    camera.lookAt(0, y, targetZ);
    camera.updateProjectionMatrix();
    if (portrait) {
      // Keep the face plane framed at a consistent scale when changing lens.
      lens.aspect = w / h;
      const distance = Math.max(620, r / Math.tan(T.MathUtils.degToRad(12)));
      lens.fov = T.MathUtils.radToDeg(2 * Math.atan(r / distance));
      const axis = new T.Vector3(Math.sin(a), 0, Math.cos(a));
      const center = new T.Vector3(0, y, targetZ);
      const depth = full ? 0 : axis.z * (83 - targetZ);
      lens.position.copy(center).addScaledVector(axis, distance + depth);
      lens.lookAt(center);
      lens.updateProjectionMatrix();
      renderer.render(scene, lens);
    } else renderer.render(scene, camera);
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
  let joyButton;
  const intensity = document.createElement("input");
  if (process.env.YUI_GEN2) {
    const label = document.createElement("label");
    intensity.type = "range";
    intensity.max = "100";
    intensity.value = "0";
    label.append("笑顔の強さ ", intensity);
    $("angles").prepend(label);
    intensity.oninput = () => {
      const amount = intensity.valueAsNumber / 100;
      playing = false;
      for (const el of $("moods").children)
        el.classList.toggle("active", el === joyButton);
      selected = {
        rotation: studies.joy.rotation.map((a, i) =>
          T.MathUtils.lerp(i === 1 ? 0.05 : 0, a, amount),
        ),
      };
      selectPose();
      expression = {
        smile: amount,
        blink: amount,
        open: studies.joy.expression.open * amount,
      };
      draw();
    };
  }
  for (const [label, values] of Object.entries({
    自然: {},
    左を見る: { gaze: -1 },
    右を見る: { gaze: 1 },
    ...(eyes
      ? { 上を見る: { elevation: 1 }, 下を見る: { elevation: -1 } }
      : {}),
    半目: { blink: 0.5 },
    柔らかな笑み: studies.warm,
    微笑み: studies.sly,
    驚き: studies.curious,
    笑顔: studies.joy,
    ウインク: studies.wink,
    閉眼: { blink: 1 },
  })) {
    const b = button("moods", label, () => {
      playing = false;
      intensity.value = values === studies.joy ? "100" : "0";
      selected = values;
      selectPose();
      for (const el of $("moods").children) el.classList.remove("active");
      b.classList.add("active");
      expression = values.expression ?? values;
      draw();
    });
    if (values === studies.joy) joyButton = b;
  }
  for (const [label, a] of [
    ["正面", 0],
    ["斜め", -42],
    ["横顔", -90],
    ["反対側", 90],
    ["後ろ", 180],
  ])
    button("angles", label, () => {
      yaw.value = a;
      draw();
    });
  const lockButton = button("angles", "頭の向きを固定", () => {
    locked = !locked;
    lockButton.classList.toggle("active", locked);
    if (!playing) selectPose();
    draw();
  });
  lockButton.classList.toggle("active", locked);
  const projection = button("angles", "透視投影", () => {
    portrait = !portrait;
    projection.classList.toggle("active", portrait);
    draw();
  });
  button("angles", "目元", () => {
    close = !close;
    full = false;
    view.textContent = "全身";
    yaw.value = 0;
    draw();
  });
  const view = button("angles", "全身", () => {
    close = false;
    full = !full;
    view.textContent = full ? "顔" : "全身";
    draw();
  });

  const follow =
    eyes &&
    button("moods", "目で追う", () => {
      const enabled = follow.classList.contains("active");
      $("moods").firstChild.click();
      if (!enabled) {
        $("moods").firstChild.classList.remove("active");
        follow.classList.add("active");
      }
    });
  const tracking = () => follow && follow.classList.contains("active");
  let pending = false;
  function track(e) {
    const rect = main.getBoundingClientRect();
    expression = {
      gaze: T.MathUtils.clamp(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        -1,
        1,
      ),
      elevation: T.MathUtils.clamp(
        1 - (2 * (e.clientY - rect.top)) / rect.height,
        -1,
        1,
      ),
    };
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (tracking()) draw();
    });
  }
  main.addEventListener("pointermove", (e) => {
    if (tracking()) track(e);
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
      if (locked) head.rotation.set(0, 0.05, 0);
      else
        head.rotation.set(
          0.11 * beat(1.5, 0.48) - 0.08 * smile,
          0.32 * beat(1.3, 0.66) - 0.17 * smile,
          0.12 * smile,
        );
      expression = {
        elevation: 0.72 * beat(1.2, 0.45) - 0.84 * beat(2.52, 0.41),
        gaze: beat(0.9, 0.42) - 0.5 * smile,
        smile,
        open: 0.94 * beat(3.31, 0.47),
        blink: Math.max(
          beat(1.6, 0.085),
          beat(4.7, 0.09),
          Math.min(1, 1.07 * beat(3.26, 0.46)),
        ),
      };
      draw();
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  });
  const save = button("angles", "GLB 保存", async () => {
    playing = false;
    play.classList.remove("active");
    if (tracking()) {
      follow.classList.remove("active");
      draw();
    }
    save.disabled = true;
    try {
      const root = new T.Group();
      root.add(head.clone(), body.clone());
      // Untextured primitives often come with unused UVs. Omit those
      // streams on export only. Object3D.clone shares live geometry.
      const compact = new Map();
      root.traverse((mesh) => {
        if (!mesh.isMesh || !mesh.geometry.hasAttribute("uv")) return;
        const materials = [].concat(mesh.material);
        if (materials.some((m) => Object.values(m).some((v) => v?.isTexture)))
          return;
        const source = mesh.geometry;
        if (!compact.has(source)) {
          const copy = source.clone();
          copy.deleteAttribute("uv");
          compact.set(source, copy);
        }
        mesh.geometry = compact.get(source);
      });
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
    if (tracking()) return track(e);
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
  if (process.env.YUI_GEN2 && location.hash === "#joy") joyButton.click();
  else $("moods").firstChild.click();
  if (query.has("eyes")) {
    close = true;
    yaw.value = 0;
    draw();
  }
}
start().catch((e) => {
  $("status").textContent = e.message;
  console.error(e);
});
