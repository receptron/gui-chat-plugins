// Optional Node sidecar. Only loaded on explicit --backend webgpu.
import { encodeRgbaPng } from "../../src/export/png";
import { buildModel, openStage } from "./dawn-stage.mjs";

export async function withWebGPU(
  { script, width, height, texture, terrain, fonts, impostors },
  use,
  warn,
) {
  if (texture || terrain || fonts || impostors)
    throw Error(
      "WebGPU preview cannot load textures, terrain, fonts or impostors. Use --backend webgl.",
    );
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
  const built = buildModel(script);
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
    stage = await openStage({ built, width, height, device });
    if (stage.waterCount && isFallbackAdapter)
      warn(
        "WebGPU preview: software rendering can lose water detail and reflections. Check water with --backend webgl.\n",
      );
    await use(async (time) => {
      const { pixels } = await stage.frame(time);
      if (failure) throw failure;
      for (const gap of stage.gaps())
        if (!reported.has(gap)) {
          warn("WebGPU preview limitation: " + gap + "\n");
          reported.add(gap);
        }
      return encodeRgbaPng(pixels, width, height);
    });
  } finally {
    try {
      stage?.dispose();
    } finally {
      device.destroy();
      for (const key of added) Reflect.deleteProperty(globalThis, key);
    }
  }
}
