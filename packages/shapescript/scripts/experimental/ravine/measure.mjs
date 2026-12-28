import { boundedDevice } from "./budget.mjs";
// Instrument the experiment only. Keep screenshots and readback out of timed frames.
export async function measure(
  device,
  format,
  create,
  width,
  height,
  timing,
  info,
) {
  const { queue } = device;
  device.pushErrorScope("validation");
  const begin = performance.now();
  const { local, stats: resources } = boundedDevice(device);
  const scene = await create(local, format);
  await queue.onSubmittedWorkDone();
  const setupMs = performance.now() - begin;
  const texture = device.createTexture({
    size: [width, height],
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const view = texture.createView();
  const pixels = device.createBuffer({
    size: width * height * 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const count = 64;
  const queries = timing
    ? device.createQuerySet({ type: "timestamp", count })
    : null;
  const resolve = timing
    ? device.createBuffer({
        size: count * 8,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      })
    : null;
  const times = timing
    ? device.createBuffer({
        size: count * 8,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      })
    : null;
  function frame(time, mode, passes) {
    const enc = device.createCommandEncoder();
    const proxy =
      passes && timing
        ? new Proxy(enc, {
            get(target, key) {
              if (key === "beginComputePass" || key === "beginRenderPass")
                return (desc = {}) => {
                  const offset = passes.length * 2;
                  if (offset >= count) throw Error("Too many passes");
                  passes.push(key === "beginComputePass" ? "compute" : "draw");
                  return target[key]({
                    ...desc,
                    timestampWrites: {
                      querySet: queries,
                      beginningOfPassWriteIndex: offset,
                      endOfPassWriteIndex: offset + 1,
                    },
                  });
                };
              const value = target[key];
              return typeof value === "function" ? value.bind(target) : value;
            },
          })
        : enc;
    scene.frame(proxy, view, time, mode, width, height);
    if (passes?.length) {
      enc.resolveQuerySet(queries, 0, passes.length * 2, resolve, 0);
      enc.copyBufferToBuffer(resolve, 0, times, 0, passes.length * 16);
    }
    queue.submit([enc.finish()]);
  }
  async function check() {
    const error = await device.popErrorScope();
    if (error) throw Error(error.message);
    device.pushErrorScope("validation");
  }
  async function read() {
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer(
      { texture },
      { buffer: pixels, bytesPerRow: width * 4 },
      [width, height],
    );
    queue.submit([enc.finish()]);
    await pixels.mapAsync(GPUMapMode.READ);
    const data = new Uint8ClampedArray(pixels.getMappedRange().slice(0));
    pixels.unmap();
    if (format.startsWith("bgra"))
      for (let i = 0; i < data.length; i += 4) {
        const tmp = data[i];
        data[i] = data[i + 2];
        data[i + 2] = tmp;
      }
    return data;
  }
  function png(data) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas
      .getContext("2d")
      .putImageData(new ImageData(data, width, height), 0, 0);
    return canvas.toDataURL();
  }
  const delta = (a, b) =>
    a.reduce((v, x, i) => v + Math.abs(x - b[i]), 0) / (width * height * 3);
  const sample = 3;
  const report = {
    adapter: [info?.vendor, info?.architecture],
    format,
    width,
    height,
    setupMs,
    previewSeconds: 1.53,
    replaySeconds: [2.5, sample],
    benchmark: {
      startSeconds: sample,
      fps: 60,
      warmupFrames: 6,
      measuredFrames: 20,
    },
    timing,
    modes: [],
  };
  const images = [];
  try {
    const start = performance.now();
    frame(sample, 1);
    await queue.onSubmittedWorkDone();
    report.firstFrameMs = performance.now() - start;
    await check();
    report.resources = { ...resources };
    const direct = await read();
    frame(2.5, 1);
    report.frameUploadBytes =
      resources.uploadBytes - report.resources.uploadBytes;
    const middle = await read();
    for (const fps of [30, 60]) {
      let error = 0;
      for (let i = 0; i <= fps; i++) {
        frame(2 + i / fps, 1);
        if (i === fps / 2) error = delta(middle, await read());
      }
      error = Math.max(error, delta(direct, await read()));
      report["replay" + fps + "Error"] = error;
      if (error > 0) throw Error("Playback mismatch: " + error);
    }
    frame(7.5, 1);
    const motion = delta(direct, await read());
    report.motion = motion;
    if (!motion) throw Error("No motion");
    frame(sample, 1);
    report.seekError = delta(direct, await read());
    if (report.seekError) throw Error("Seek mismatch");
    if (scene.probe) report.probes = await scene.probe(frame, read, delta);
    for (const mode of [0, 1, 2]) {
      frame(report.previewSeconds, mode);
      await check();
      const data = await read();

      let low = 255,
        high = 0;
      for (let i = 0; i < data.length; i += 4) {
        low = Math.min(low, data[i]);
        high = Math.max(high, data[i]);
      }
      if (high - low < 2) throw Error("Blank output");
      const preview = png(data);
      if (images.includes(preview)) throw Error("Duplicate mode");
      images.push(preview);
      const rows = [];
      for (let i = 0; i < 26; i++) {
        const passes = [],
          start = performance.now();
        frame(sample + i / 60, mode, passes);
        const cpu = performance.now() - start;
        await queue.onSubmittedWorkDone();
        const row = { cpu, wall: performance.now() - start };
        if (passes.length) {
          await times.mapAsync(GPUMapMode.READ);
          const ticks = new BigUint64Array(times.getMappedRange());
          passes.forEach((name, j) => {
            const ns = Number(ticks[2 * j + 1] - ticks[2 * j]);
            if (ns < 0) throw Error("Invalid timestamps");
            row[name] = (row[name] ?? 0) + ns / 1e6;
          });
          times.unmap();
        }
        if (i >= 6) rows.push(row);
      }
      const stats = { mode };
      for (const key of Object.keys(rows[0])) {
        const values = rows.map((r) => r[key]).sort((a, b) => a - b);
        stats[key] = { median: (values[9] + values[10]) / 2, p95: values[18] };
      }
      report.modes.push(stats);
      await check();
    }
    return { report, images };
  } finally {
    scene.destroy();
    texture.destroy();
    pixels.destroy();
    queries?.destroy();
    resolve?.destroy();
    times?.destroy();
    await device.popErrorScope();
  }
}
