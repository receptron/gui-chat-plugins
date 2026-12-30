import { Vector3 } from "three";
import { traceScene } from "./trace-scene.mjs";
import { kernel } from "./trace-kernel.mjs";

export async function traceStill(
  device,
  { camera, model, scene, width, height, renderer },
  samples,
  warn,
) {
  const size = width * height * 16;
  if (
    !Number.isInteger(samples) ||
    samples < 1 ||
    samples > 512 ||
    size >
      Math.min(64 * 1024 * 1024, device.limits.maxStorageBufferBindingSize) ||
    width * height * samples > 536870912
  )
    throw Error(
      "WebGPU --trace expects 1–512 samples, at most 4 MiPixels and 512 Mi pixel-samples",
    );
  const { nodes, triangles, lights, ambient, warnings } = traceScene(
    model,
    scene,
  );
  warn(
    `WebGPU path tracing: ${triangles.length / 32} triangles, ${lights.length / 16} lights, ${samples} spp. Solid surfaces, linear exposure, no raster effects or environment maps.\n`,
  );
  for (const message of warnings) warn(message + "\n");
  const shader = device.createShaderModule({ code: kernel });
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module: shader, entryPoint: "run" },
  });
  const buffers = [];
  const make = (bytes, usage, data) => {
    const b = device.createBuffer({
      size: bytes,
      usage,
      mappedAtCreation: !!data,
    });
    buffers.push(b);
    if (data) {
      new Float32Array(b.getMappedRange()).set(data);
      b.unmap();
    }
    return b;
  };
  try {
    const storage = GPUBufferUsage.STORAGE;
    const source = (a) => make(a.byteLength, storage, a);
    const out = make(size, storage | GPUBufferUsage.COPY_SRC);
    const input = make(112, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const read = make(size, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    const entries = [
      source(nodes),
      source(triangles),
      source(lights.length ? lights : new Float32Array(16)),
      out,
      input,
    ].map((buffer, binding) => ({ binding, resource: { buffer } }));
    const bind = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries,
    });
    const axis = (i, k) =>
      new Vector3()
        .setFromMatrixColumn(camera.matrixWorld, i)
        .multiplyScalar(k)
        .toArray();
    const p = camera.projectionMatrix.elements;
    const cfg = new Float32Array([
      ...camera.position.toArray(),
      0,
      ...axis(0, 1 / p[0]),
      0,
      ...axis(1, 1 / p[5]),
      0,
      ...axis(2, -1),
      0,
      ...(scene.background?.isColor
        ? scene.background.toArray()
        : [0.9, 0.92, 0.94]),
      0,
      ...ambient,
      0,
      0,
      0,
      0,
      0,
    ]);
    const dims = new Uint32Array(cfg.buffer, 96);
    dims.set([width, height, lights.length / 16]);
    let pending = 0;
    const tile = 256;
    const batch = triangles.length / 32 > 15000 ? 1 : 4;
    for (let s = 0; s < samples; s += batch) {
      dims[3] = s;
      cfg[11] = Math.min(samples - s, batch);
      for (let y = 0; y < height; y += tile)
        for (let x = 0; x < width; x += tile) {
          cfg[3] = x;
          cfg[7] = y;
          device.queue.writeBuffer(input, 0, cfg);
          const encoder = device.createCommandEncoder();
          const pass = encoder.beginComputePass();
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bind);
          pass.dispatchWorkgroups(
            Math.ceil(Math.min(width - x, tile) / 8),
            Math.ceil(Math.min(height - y, tile) / 8),
          );
          pass.end();
          device.queue.submit([encoder.finish()]);
          if (++pending % 8 === 0) await device.queue.onSubmittedWorkDone();
        }
    }
    const copy = device.createCommandEncoder();
    copy.copyBufferToBuffer(out, 0, read, 0, size);
    device.queue.submit([copy.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const rgb = new Float32Array(read.getMappedRange());
    const bytes = new Uint8Array(rgb.length);
    for (let i = 0; i < bytes.length; i++) {
      const x = Math.min(
        1,
        Math.max(0, (rgb[i] * renderer.toneMappingExposure) / samples),
      );
      bytes[i] =
        i % 4 === 3
          ? 255
          : Math.round(
              255 *
                (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055),
            );
    }
    read.unmap();
    return bytes;
  } finally {
    for (const b of buffers) b.destroy();
  }
}
