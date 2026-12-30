import { traceStill } from "./trace.mjs";
import {
  decodePhysicsBake,
  decodePhysicsWindow,
} from "../../src/shapescript/physicsBake";
import { inspectGPU } from "./webgpu-evidence.mjs";
import { bindPlume } from "../../src/display/plumeReplay";
import { attachVertexCache } from "../../src/cli/vertexReplay";
import { conversionOptions, halfSize } from "./webgpu-assets.mjs";
// Optional Node sidecar. Only loaded on explicit --backend webgpu.
import { encodeRgbaPng } from "../../src/export/png";
import { buildModel, openStage } from "./dawn-stage.mjs";

export async function withWebGPU(job, use, warn) {
  const { script, width, height, supersample } = job;
  if (
    job.trace &&
    (width * height > 4194304 || width * height * job.trace > 536870912)
  )
    throw Error("WebGPU --trace exceeds 4 MiPixels or 512 Mi pixel-samples");
  const { create, globals } = await import("webgpu").catch((error) => {
    throw Error(
      "WebGPU requires webgpu@0.6.2 installed alongside mulmo3d-webgpu.mjs. " +
        error.message,
    );
  });
  const gpu = create([]);
  const adapter =
    (await gpu.requestAdapter()) ??
    (await gpu.requestAdapter({ forceFallbackAdapter: true }));
  if (!adapter)
    throw Error(
      "No Dawn adapter. Configure a Vulkan driver (e.g. SwiftShader) or use --backend webgl.",
    );
  const { vendor, description, isFallbackAdapter } = adapter.info;
  warn(
    `WebGPU preview: ${vendor} ${description}${isFallbackAdapter ? " (software)" : ""}\n`,
  );
  const options = await conversionOptions(job);
  if (job.physicsBake !== undefined)
    options.physicsSolver = (input) =>
      (job.physicsWindow ? decodePhysicsWindow : decodePhysicsBake)(
        input,
        job.physicsBake,
      );
  options.localCrowd = process.env.MULMO3D_LOCAL_CROWD === "1";
  const built = buildModel(script, options);
  if (job.trace && (built.info.volumes?.length || built.info.overlays?.length))
    throw Error("WebGPU --trace does not support volumes or text overlays");
  if (job.volumeCache) bindPlume(built.info.volumes, job.volumeCache);
  built.animatedBounds = attachVertexCache(built.model, job.vertexCache);
  // Match Three's normal WebGPU feature negotiation. The minimal device
  // produced incomplete silhouettes on the tested software adapter.
  const device = await adapter.requestDevice({
    requiredFeatures: [...adapter.features],
  });
  const added = [];
  const reported = new Set();
  let stage;
  let failure;
  device.addEventListener("uncapturederror", (event) => {
    failure = event.error;
  });
  try {
    for (const [name, value] of Object.entries(globals)) {
      if (!(name in globalThis)) {
        globalThis[name] = value;
        added.push(name);
      }
    }
    const profile = !!job.onWebGPUProfile;
    const particleCompute = process.env.MULMO3D_PARTICLE_COMPUTE === "1";
    stage = await openStage({
      built,
      width,
      height,
      device,
      particleCompute,
      populationCompute: process.env.MULMO3D_POPULATION_COMPUTE !== "0",
      profile,
    });

    if (stage.population)
      warn(
        `WebGPU population compute: ${stage.population.vertices} vertices, ${stage.population.members} members\n`,
      );
    if (profile) stage.timing?.track(true);
    if (particleCompute && stage.particles?.blocks)
      warn(
        "WebGPU particle compute: " +
          stage.particles.computeBlocks +
          " / " +
          stage.particles.blocks +
          " blocks\n",
      );
    if (stage.waterCount && isFallbackAdapter)
      warn(
        "WebGPU preview: check water reflections against --backend webgl when running software Vulkan under CPU emulation.\n",
      );
    let last;
    await use(
      async (time) => {
        const frame = await stage.frame(time);
        if (job.trace) {
          const rgba = await traceStill(
            device,
            stage.evidenceContext(),
            job.trace,
            warn,
          );
          if (failure) throw failure;
          return encodeRgbaPng(rgba, width, height);
        }
        if (job.evidence)
          last = { asked: time, time: frame.time, pixels: frame.pixels };
        const { pixels } = frame;
        if (failure) throw failure;
        for (const gap of stage.gaps())
          if (!reported.has(gap)) {
            warn("WebGPU preview limitation: " + gap + "\n");
            reported.add(gap);
          }
        if (supersample) {
          const half = halfSize(pixels, width, height);
          return supersample === 4
            ? encodeRgbaPng(
                halfSize(half, width / 2, height / 2),
                width / 4,
                height / 4,
              )
            : encodeRgbaPng(half, width / 2, height / 2);
        }
        const start = profile ? performance.now() : 0;
        const png = encodeRgbaPng(pixels, width, height);
        if (profile) {
          const encoded = performance.now();
          const gpu = await stage.timing?.passes().catch(() => undefined);
          const measured = (ms) => (Number.isFinite(ms) && ms > 0 ? ms : null);
          job.onWebGPUProfile({
            time,
            cpuMs: {
              pose: frame.pose,
              submit: frame.draw,
              readback: frame.readback,
              composite: frame.composite,
              png: encoded - start,
              query: performance.now() - encoded,
            },
            gpuMs: {
              render: measured(gpu?.render),
              compute: measured(gpu?.compute),
            },
            computeBlocks: stage.particles?.computeBlocks ?? 0,
          });
        }
        return png;
      },
      {
        async inspect(time) {
          if (last?.asked !== time) {
            const { time: evaluated, pixels } = await stage.frame(time);
            last = { asked: time, time: evaluated, pixels };
          }
          const result = await inspectGPU(
            stage.evidenceContext(),
            last.time,
            last.pixels,
          );
          last = undefined;
          if (failure) throw failure;
          result.warnings.push(...built.warnings, ...stage.gaps());
          return result;
        },
      },
    );
  } finally {
    try {
      stage?.dispose();
    } finally {
      device.destroy();
      for (const key of added) Reflect.deleteProperty(globalThis, key);
    }
  }
}
