import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { bakePlume } from "../../scripts/experimental/fluid/bakePlume.mjs";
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

async function simulate(file: string) {
  const {
    frames = 90,
    grid = 48,
    ...params
  } = await settings(file, ["frames", "grid", "sphere", "wind"]);
  if (
    typeof frames !== "number" ||
    !Number.isInteger(frames) ||
    frames < 2 ||
    frames > 300 ||
    typeof grid !== "number" ||
    ![32, 48, 64].includes(grid)
  )
    throw new UsageError("Expected frames 2..300 and grid 32, 48 or 64");
  const options = plumeOptions(params);
  // Resolve the native module only for simulation. Recolouring and replay need no Dawn.
  const moduleName = "webgpu";
  const { create, globals } = await import(moduleName).catch((e) => {
    throw Error(
      "Install webgpu@0.6.2 alongside mulmo3d.mjs to simulate a plume. " +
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
  try {
    const data = await bakePlume(device, frames, grid, options, globals);
    return {
      data,
      info: {
        grid,
        frames,
        ...options,
        adapter: adapter.info.description || adapter.info.vendor,
      },
    };
  } finally {
    device.destroy();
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
  const { data, info } = cache
    ? {
        data: await readBounded(input, 16 + 300 * 64 ** 3, "PLM1"),
        info: { source: src },
      }
    : await simulate(input);
  let bytes = data;
  let details = {};
  if (!raw) {
    const { mesh, active, retained } = cellsWithStats(data, stride, look);
    const text = JSON.stringify(mesh);
    if (Buffer.byteLength(text) > MAX_VERTEX_CACHE_BYTES)
      throw Error("Cache exceeds 20 MiB. Increase stride.");
    const checked = createVertexCache(text);
    details = {
      duration: checked.duration,
      samples: mesh.frames.length,
      active,
      retained,
      omitted: active - retained,
    };
    checked.dispose();
    bytes = gzipSync(text);
  }
  await writeFile(resolve(cwd, out), bytes, { flag: "wx" });
  return { file: out, bytes: bytes.length, ...info, ...details };
}
