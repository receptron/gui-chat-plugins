import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { yuiGlb } from "./yui-export.mjs";
import { addHair } from "./yui-hair.mjs";
import { addBody } from "./yui-body.mjs";
const $ = (id) => document.getElementById(id);
async function start() {
  const { maps, poses, tri, uv, weld } = process.env.GNM;
  const imgs = await Promise.all(
    maps.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    }),
  );
  const tex = document.createElement("canvas");
  tex.width = tex.height = imgs[0].width;
  const ctx = tex.getContext("2d");
  const map = new T.CanvasTexture(tex);
  map.flipY = false;
  map.colorSpace = T.SRGBColorSpace;
  const scene = new T.Scene(),
    head = new T.Group(),
    hair = new T.Group(),
    body = new T.Group(),
    camera = new T.OrthographicCamera(-160, 160, 160, -160, 1, 5000);
  scene.background = new T.Color(0xbba799);
  scene.add(head, body, new T.HemisphereLight(0xfff8f3, 0xffd8cf, 1.34));
  for (const [x, y, z, c, i] of [
    [4, 3, 6, 0xfff0df, 1.88],
    [-3, 3, -4, 0xffe5ca, 2.15],
    [-4, 1, 3, 0xe0eeff, 0.67],
  ]) {
    const light = new T.DirectionalLight(c, i);
    light.position.set(x, y, z);
    scene.add(light);
  }
  addHair(hair);
  // Align the clasp with the exposed temple in the side sheet.
  const clasp = hair.children.find(
    (mesh) => mesh.geometry?.type === "CapsuleGeometry",
  );
  if (clasp) clasp.position.set(9, -3, -29);
  head.add(hair);
  addBody(body, { shortNeck: true });
  const g = new T.BufferGeometry(),
    pos = new T.Float32BufferAttribute(poses[0], 3);
  g.setIndex(tri);
  g.setAttribute("position", pos);
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  const skin = new T.MeshStandardMaterial({
    map,
    roughness: 0.95,
    emissiveMap: map,
    emissive: 0x545454,
  });
  const clay = new T.MeshStandardMaterial({ color: 0xd3ad95, roughness: 0.86 });
  const face = new T.Mesh(g, skin);
  head.add(face);
  let renderer;
  try {
    renderer = new WebGPURenderer({ antialias: true });
    await renderer.init();
  } catch {
    renderer = new T.WebGLRenderer({ antialias: true });
  }
  $("status").textContent = renderer.backend?.isWebGPUBackend
    ? "GNM · WebGPU"
    : "GNM · WebGL";
  const main = document.querySelector("main");
  main.appendChild(renderer.domElement);
  // The texture atlas splits UV seams. Sum area normals on the original GNM vertices.
  const normals = new T.Float32BufferAttribute(
    new Float32Array(pos.array.length),
    3,
  );
  g.setAttribute("normal", normals);
  const sums = new Float32Array(pos.array.length);
  function updateNormals() {
    sums.fill(0);
    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3();
    for (let k = 0; k < tri.length; k += 3) {
      a.fromBufferAttribute(pos, tri[k]);
      b.fromBufferAttribute(pos, tri[k + 1]);
      c.fromBufferAttribute(pos, tri[k + 2]);
      b.sub(a).cross(c.sub(a));
      for (let j = k; j < k + 3; j++) {
        const offset = 3 * weld[tri[j]];
        sums[offset] += b.x;
        sums[offset + 1] += b.y;
        sums[offset + 2] += b.z;
      }
    }
    weld.forEach((id, i) =>
      a
        .fromArray(sums, 3 * id)
        .normalize()
        .toArray(normals.array, 3 * i),
    );
    normals.needsUpdate = true;
  }
  let last = -1,
    tilt = 0,
    portrait = false;
  function draw() {
    const t = +$("amount").value / 100;
    if (last !== t) {
      for (let k = 0; k < pos.array.length; k++)
        pos.array[k] = T.MathUtils.lerp(poses[0][k], poses[1][k], t);
      pos.needsUpdate = true;
      updateNormals();
      g.computeBoundingSphere();
      ctx.globalAlpha = 1;
      ctx.drawImage(imgs[0], 0, 0);
      ctx.globalAlpha = t * t * (3 - 2 * t);
      ctx.drawImage(imgs[1], 0, 0);
      map.needsUpdate = true;
      last = t;
    }
    if (portrait) {
      head.rotation.set(-0.225 * t, 0.17 * t, 0.19 * t);
      head.position
        .set(0, -85, 0)
        .applyQuaternion(head.quaternion)
        .negate()
        .add(new T.Vector3(0, -85, 0));
    } else {
      head.rotation.set(0, 0, 0);
      head.position.set(0, 0, 0);
    }
    const a = T.MathUtils.degToRad(+$("yaw").value);
    camera.position.set(
      1000 * Math.sin(a) * Math.cos(tilt),
      -21 + 1000 * Math.sin(tilt),
      1000 * Math.cos(a) * Math.cos(tilt),
    );
    camera.lookAt(0, -21, 0);
    renderer.render(scene, camera);
  }
  function resize() {
    const w = main.clientWidth,
      h = main.clientHeight;
    renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1.75), 2));
    renderer.setSize(w, h, false);
    const extent = Math.max(148, (133 * h) / w);
    camera.right = (extent * w) / h;
    camera.left = -camera.right;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
    draw();
  }
  $("yaw").oninput = $("amount").oninput = draw;
  $("rest").onclick = () => {
    portrait = false;
    tilt = 0;
    $("yaw").value = 0;
    $("amount").value = 0;
    draw();
  };
  $("joy").onclick = () => {
    portrait = false;
    $("amount").value = 100;
    draw();
  };
  $("portrait").onclick = () => {
    portrait = true;
    tilt = 0;
    $("yaw").value = 0;
    $("amount").value = 100;
    draw();
  };
  $("side").onclick = () => {
    portrait = false;
    tilt = 0;
    $("yaw").value = 90;
    draw();
  };
  $("clay").onclick = () => {
    hair.visible = body.visible = !hair.visible;
    face.material = hair.visible ? skin : clay;
    draw();
  };
  $("save").onclick = async () => {
    $("save").disabled = true;
    try {
      const buf = await yuiGlb(head, body);
      const a = document.createElement("a");
      a.download = "YuiIII.glb";
      a.href = URL.createObjectURL(new Blob([buf]));
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      $("status").textContent = e.message;
      console.error(e);
    } finally {
      $("save").disabled = false;
    }
  };
  main.onpointerdown = (e) => {
    main.setPointerCapture(e.pointerId);
  };
  main.onpointermove = (e) => {
    if (main.hasPointerCapture(e.pointerId)) {
      $("yaw").value = +$("yaw").value - e.movementX * 0.45;
      tilt = T.MathUtils.clamp(tilt + e.movementY * 0.006, -1.4, 1.4);
      draw();
    }
  };
  window.onresize = resize;
  resize();
  if (location.hash === "#joy") $("portrait").click();
  if (location.hash === "#profile") $("side").click();
  if (location.hash === "#skull") {
    $("clay").click();
    $("side").click();
  }
  window.ready = true;
}
start().catch((e) => {
  $("status").textContent = e.message;
  console.error(e);
});
