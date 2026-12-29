import { linkPreviewPose } from "../../src/shapescript/previewPose.ts";
import { conversionOptions } from "./webgpu-assets.mjs";
import { buildModel, openStage } from "./dawn-stage.mjs";

// Loaded only by the experimental MCP View. The host owns playback and input.
export async function preview(script, options, canvas, width, height, fail) {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error("No WebGPU adapter");
  // A rejected optional timestamp request must not disable WebGPU playback.
  let device;
  if (adapter.features.has("timestamp-query")) {
    try {
      device = await adapter.requestDevice({
        requiredFeatures: ["timestamp-query"],
      });
    } catch {
      const fallback = await navigator.gpu.requestAdapter();
      if (!fallback) throw Error("No WebGPU adapter");
      device = await fallback.requestDevice();
    }
  } else device = await adapter.requestDevice();
  let live = true;
  let failure;
  const report = (message) => {
    if (!live || failure) return;
    failure = new Error(message);
    fail(message);
  };
  device.lost.then((info) => {
    report(info.message || "GPU device lost");
  });
  device.addEventListener("uncapturederror", (e) => {
    report(e.error.message || "Uncaptured GPU error");
  });
  try {
    const {
      hostModel,
      streamRoot,
      updateTitles,
      terrain,
      windShelter,
      particleCompute,
      ...assets
    } = options;
    // The lazy module has a separate Survey constructor. Reuse the decoded
    // arrays and registration from the host, without a second ZIP download.
    if (terrain) Object.assign(assets, await conversionOptions({ terrain }));
    const built = buildModel(script, assets);
    if (hostModel) linkPreviewPose(built.model, hostModel);
    const stage = await openStage({
      built,
      width,
      height,
      device,
      canvas,
      windShelter: windShelter === true,
      particleCompute: particleCompute === true,
      streamRoot,
      updateTitles,
    });
    return {
      present: stage.present,
      // Cold pipelines can still be compiling seconds after present()
      // submitted the first frame. Keep WebGL visible until it finishes.
      async ready() {
        await device.queue.onSubmittedWorkDone();
        if (failure) throw failure;
      },
      timing: stage.timing,
      gaps: stage.gaps,
      fallbackReason: stage.fallbackReason,
      dispose() {
        live = false;
        try {
          stage.dispose();
        } finally {
          device.destroy();
        }
      },
    };
  } catch (e) {
    live = false;
    device.destroy();
    throw e;
  }
}
