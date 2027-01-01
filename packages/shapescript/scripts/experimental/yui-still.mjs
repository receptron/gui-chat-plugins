// Offline studio portrait. Integrate an area light by moving one shadow caster
// across a disk and supersample the orthographic image plane at the same time.
import * as T from "three";
export async function still(renderer, scene, camera, angle, samples, clay) {
  const canvas = document.createElement("canvas");
  const close = new URLSearchParams(location.search).has("eyes");
  canvas.width = 960;
  canvas.height = close ? 420 : 1056;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const linear = Float32Array.from(
    { length: 256 },
    (_, i) => new T.Color(i / 255, 0, 0).convertSRGBToLinear().r,
  );
  const sum = new Float32Array(canvas.width * canvas.height * 4);
  if (!clay) {
    // Lit paper sweep, brightest behind the lower face.
    const sweep = document.createElement("canvas");
    sweep.width = 480;
    sweep.height = 528;
    const studio = sweep.getContext("2d");
    const paper = studio.createRadialGradient(243, 339, 55, 243, 339, 412);
    paper.addColorStop(0, "#ccb6a9");
    paper.addColorStop(0.6, "#bda798");
    paper.addColorStop(1, "#a18a7d");
    studio.fillStyle = paper;
    studio.fillRect(0, 0, 480, 528);
    const map = new T.CanvasTexture(sweep);
    map.colorSpace = T.SRGBColorSpace;
    scene.background = map;
  }
  const key = scene.children.find((c) => c.isDirectionalLight);
  scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  renderer.shadowMap.enabled = true;
  key.castShadow = true;
  key.intensity = 2.49;
  const [, rim, fill] = scene.children.filter((c) => c.isDirectionalLight);
  rim.intensity = 2.3;
  fill.intensity = 0.68;
  for (const source of [rim, fill]) {
    source.castShadow = true;
    source.position.setLength(500);
    source.shadow.mapSize.set(1024, 1024);
    Object.assign(source.shadow.camera, {
      left: -195,
      right: 195,
      top: 195,
      bottom: -195,
      near: 100,
      far: 1000,
    });
    source.shadow.camera.updateProjectionMatrix();
    source.shadow.normalBias = 0.65;
    source.shadow.bias = -0.00024;
  }
  scene.children.find((c) => c.isHemisphereLight).intensity = 1.13;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, {
    left: -195,
    right: 195,
    top: 195,
    bottom: -195,
    near: 100,
    far: 1000,
  });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.00032;
  key.shadow.normalBias = 0.58;
  renderer.setSize(canvas.width, canvas.height, false);
  const a = (angle * Math.PI) / 180;
  const profileWeight = Math.sin(a) ** 2;
  const y = close ? 5 : -32 - 7 * profileWeight,
    z = close ? 58 : 16 * profileWeight;
  camera.position.set(3200 * Math.sin(a), y, z + 3200 * Math.cos(a));
  camera.lookAt(0, y, z);
  const dir = new T.Vector3(0.86, 0.48, 1).normalize(),
    side = new T.Vector3(1, 0, -0.86).normalize(),
    up = new T.Vector3().crossVectors(dir, side);
  for (let i = 0; i < samples; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    key.shadow.needsUpdate = true;
    fill.position
      .set(
        -0.72 + 0.42 * Math.sin(i * 1.8),
        -0.18 + 0.54 * Math.cos(i * 1.8),
        0.96 + 0.21 * Math.cos(i * 2.12),
      )
      .setLength(500);
    rim.position
      .set(
        -0.32 + 1.03 * Math.cos(i * 2.1),
        0.97 + 0.38 * Math.sin(i * 2.1),
        -0.69,
      )
      .setLength(500);
    const theta = i * 2.39996323,
      r = 0.62 * Math.sqrt((i + 0.5) / samples);
    key.position
      .copy(dir)
      .addScaledVector(side, r * Math.cos(theta))
      .addScaledVector(up, r * Math.sin(theta))
      .multiplyScalar(500);
    // Jitter in the 290 x 319 portrait grid to soften subpixel strand detail.
    const footprint = close ? 0.16 : clay ? 0.3 : 0.86;
    const x = (((i * 0.75487766) % 1) - 0.5) * footprint,
      y = (((i * 0.56984029) % 1) - 0.5) * footprint;
    const halfWidth = close ? 64 : 145,
      halfHeight = close ? 28 : 159.5;
    Object.assign(camera, {
      left: -halfWidth + x,
      right: halfWidth + x,
      top: halfHeight + y,
      bottom: -halfHeight + y,
    });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let k = 0; k < sum.length; k++) sum[k] += linear[pixels[k]];
  }
  if (!clay) diffusePortrait(renderer, scene, camera, ctx, sum);
  const frame = ctx.createImageData(canvas.width, canvas.height);
  for (let k = 0; k < sum.length; k++) {
    const v = sum[k] / samples;
    frame.data[k] =
      255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  }
  ctx.putImageData(frame, 0, 0);
  if (!renderer.backend?.isWebGPUBackend) {
    document.body.dataset.fallback = "true";
  }
  document.body.replaceChildren(canvas);
  document.body.dataset.ready = "true";
}

// Studio-only screen-space diffusion. Normalize both separable kernels with
// a visibility mask so neither hair nor eyes bleed into the skin.
function diffusePortrait(renderer, scene, camera, ctx, sum) {
  const materials = [0, 0xffffff].map(
    (color) => new T.MeshBasicMaterial({ color, side: T.DoubleSide }),
  );
  const original = new Map(),
    background = scene.background;
  scene.background = new T.Color(0);
  scene.traverse((o) => {
    if (o.isMesh) {
      original.set(o, o.material);
      o.material = materials[o.userData.diffuseSkin ? 1 : 0];
    }
  });
  try {
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0);
  } finally {
    scene.background = background;
    original.forEach((mat, obj) => (obj.material = mat));
    materials.forEach((m) => m.dispose());
  }
  const { width: w, height: h } = ctx.canvas;
  const mask = ctx.getImageData(0, 0, w, h).data;
  const temp = new Float32Array(sum.length);
  for (const [sigma, weights] of [
    [1.41, [0.48, 0.26, 0.18]],
    [3.6, [0.17, 0.08, 0.05]],
  ]) {
    const radius = Math.ceil(2.5 * sigma);
    const filter = Array.from({ length: radius + 1 }, (_, i) =>
      Math.exp(-0.5 * (i / sigma) ** 2),
    );
    for (const stride of [4, 4 * w]) {
      const src = stride === 4 ? sum : temp,
        dest = stride === 4 ? temp : sum;
      const margin = stride === 4 ? 0 : radius;
      for (let y = margin; y < h - margin; y++)
        for (let x = radius; x < w - radius; x++) {
          const k = 4 * (x + w * y);
          if (!mask[k]) continue;
          let r = 0,
            g = 0,
            b = 0,
            total = 0;
          for (let j = -radius; j <= radius; j++) {
            const q = k + j * stride,
              weight = filter[Math.abs(j)] * mask[q];
            r += weight * src[q];
            g += weight * src[q + 1];
            b += weight * src[q + 2];
            total += weight;
          }
          if (stride === 4) {
            dest[k] = r / total;
            dest[k + 1] = g / total;
            dest[k + 2] = b / total;
          } else {
            const strength = mask[k] / 255;
            dest[k] += (r / total - dest[k]) * weights[0] * strength;
            dest[k + 1] += (g / total - dest[k + 1]) * weights[1] * strength;
            dest[k + 2] += (b / total - dest[k + 2]) * weights[2] * strength;
          }
        }
    }
  }
}
