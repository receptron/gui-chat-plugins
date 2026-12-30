// Offline studio portrait. Integrate an area light by moving one shadow caster
// across a disk and supersample the orthographic image plane at the same time.
import * as T from "three";
export async function still(renderer, scene, camera, angle, samples) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 1056;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const linear = Float32Array.from(
    { length: 256 },
    (_, i) => new T.Color(i / 255, 0, 0).convertSRGBToLinear().r,
  );
  const sum = new Float32Array(canvas.width * canvas.height * 4);
  const key = scene.children.find((c) => c.isDirectionalLight);
  scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  renderer.shadowMap.enabled = true;
  key.castShadow = true;
  key.intensity = 2.5;
  scene.children.find((c) => c.isHemisphereLight).intensity = 1.05;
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
  camera.position.set(3200 * Math.sin(a), -32, 3200 * Math.cos(a));
  camera.lookAt(0, -32, 0);
  const dir = new T.Vector3(0.55, 0.56, 1).normalize(),
    side = new T.Vector3(1, 0, -0.55).normalize(),
    up = new T.Vector3().crossVectors(dir, side);
  for (let i = 0; i < samples; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    key.shadow.needsUpdate = true;
    const theta = i * 2.39996323,
      r = 0.65 * Math.sqrt((i + 0.5) / samples);
    key.position
      .copy(dir)
      .addScaledVector(side, r * Math.cos(theta))
      .addScaledVector(up, r * Math.sin(theta))
      .multiplyScalar(500);
    const x = (((i * 0.75487766) % 1) - 0.5) * 0.3,
      y = (((i * 0.56984029) % 1) - 0.5) * 0.3;
    Object.assign(camera, {
      left: -145 + x,
      right: 145 + x,
      top: 159.5 + y,
      bottom: -159.5 + y,
    });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let k = 0; k < sum.length; k++) sum[k] += linear[pixels[k]];
  }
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
