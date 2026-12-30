import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { bakePlume } from "../../scripts/experimental/fluid/bakePlume.mjs";
import {
  bakeWater,
  waterOptions,
} from "../../scripts/experimental/fluid/water.mjs";
import { plumeOptions } from "../../scripts/experimental/fluid/fluid.mjs";
import {
  cellsWithStats,
  validateStyle,
} from "../../scripts/experimental/fluid/cells.mjs";
import { readBounded } from "./readBounded";
import { UsageError } from "./args";
import { createVertexCache, MAX_VERTEX_CACHE_BYTES } from "./vertexCache";

async function settings(file: string, keys: string[]) {
  const data: unknown = JSON.parse(
    (await readBounded(file, 16384, "fluid settings")).toString("utf8"),
  );
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).some((key) => !keys.includes(key))
  )
    throw new UsageError(
      "Expected JSON object with optional " + keys.join(", "),
    );
  return data as Record<string, unknown>;
}

// Dawn may tear its instance down during readback if V8 collects the owner.
const liveInstances = new Set<unknown>();
async function simulate(file: string, raw: boolean, styled: boolean) {
  const {
    frames = 90,
    grid = 48,
    medium = "smoke",
    ...params
  } = await settings(file, [
    "frames",
    "grid",
    "sphere",
    "wind",
    "medium",
    "iterations",
    "obstacles",
    "movers",
    "drops",
  ]);
  if (
    typeof frames !== "number" ||
    !Number.isInteger(frames) ||
    frames < 2 ||
    frames > 300 ||
    typeof grid !== "number" ||
    ![32, 48, 64].includes(grid)
  )
    throw new UsageError("Expected frames 2..300 and grid 32, 48 or 64");
  const water = medium === "water";
  if (water && (raw || styled))
    throw new UsageError("Water requires .json.gz output without --style");
  if (water && frames * grid * grid > 800000)
    throw new UsageError("Water exceeds 800000 vertex samples");
  const options = water
    ? waterOptions(params)
    : plumeOptions({ ...params, medium });
  // Resolve the native module only for simulation. Recolouring and replay need no Dawn.
  const moduleName = "webgpu";
  const { create, globals } = await import(moduleName).catch((e) => {
    throw Error(
      "Install webgpu@0.6.2 alongside mulmo3d.mjs to simulate fluids. " +
        e.message,
    );
  });
  const gpu = create([]);
  const adapter =
    (await gpu.requestAdapter()) ??
    (await gpu.requestAdapter({ forceFallbackAdapter: true }));
  if (!adapter)
    throw Error(
      "No WebGPU adapter for fluid-bake. Configure a Vulkan driver or supply an existing .plm.",
    );
  const device = await adapter.requestDevice();
  liveInstances.add(gpu);
  try {
    const info = {
      grid,
      frames,
      medium,
      ...options,
      adapter: adapter.info.description || adapter.info.vendor,
    };
    if (water) {
      const mesh = await bakeWater(device, frames, grid, options, globals);
      return { mesh, info };
    }
    const data = await bakePlume(device, frames, grid, options, globals);
    return { data, info };
  } finally {
    device.destroy();
    liveInstances.delete(gpu);
  }
}

export async function fluidBake(argv: readonly string[], cwd: string) {
  const usage =
    "fluid-bake settings.json -o plume.plm | fluid-bake settings.json|plume.plm [--style colors.json] -o cells.json.gz";
  let args;
  try {
    args = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        output: { type: "string", short: "o", multiple: true },
        style: { type: "string", multiple: true },
      },
    });
  } catch {
    throw new UsageError(usage);
  }
  const { values, positionals } = args;
  const [src] = positionals,
    out = values.output?.[0],
    style = values.style?.[0];
  if (
    !src ||
    positionals.length !== 1 ||
    !out ||
    values.output?.length !== 1 ||
    (values.style && (!style || values.style.length !== 1))
  )
    throw new UsageError(usage);
  const cache = /\.plm$/i.test(src),
    raw = /\.plm$/i.test(out);
  if (
    (!cache && !/\.json$/i.test(src)) ||
    (raw ? cache || style : !/\.json\.gz$/i.test(out))
  )
    throw new UsageError(usage);
  const { stride = 3, ...look } = style
    ? await settings(resolve(cwd, style), ["stride", "palette", "size"])
    : {};
  if (typeof stride !== "number")
    throw new UsageError("Expected integer stride 1..30");
  validateStyle(stride, look);
  const input = resolve(cwd, src);
  const result = cache
    ? {
        data: await readBounded(input, 16 + 300 * 64 ** 3, "PLM1"),
        info: { source: src },
        mesh: undefined,
      }
    : await simulate(input, raw, !!style);
  let bytes: Buffer;
  let details = {};
  if (raw && result.data) bytes = result.data;
  else {
    let mesh = result.mesh;
    if (!mesh) {
      if (!result.data) throw Error("Missing simulation data");
      const cells = cellsWithStats(result.data, stride, look);
      mesh = cells.mesh;
      details = {
        active: cells.active,
        retained: cells.retained,
        omitted: cells.active - cells.retained,
      };
    }
    const text = JSON.stringify(mesh);
    if (Buffer.byteLength(text) > MAX_VERTEX_CACHE_BYTES)
      throw Error("Cache exceeds 20 MiB. Reduce grid or frames.");
    const checked = createVertexCache(text);
    details = {
      duration: checked.duration,
      samples: mesh.frames.length,
      ...details,
    };
    checked.dispose();
    bytes = gzipSync(text);
  }
  await writeFile(resolve(cwd, out), bytes, { flag: "wx" });
  return { file: out, bytes: bytes.length, ...result.info, ...details };
}
