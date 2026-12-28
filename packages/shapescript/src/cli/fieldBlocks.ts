import { readGenerator, verifyLots } from "./fieldVerify";
import { fieldNumber } from "../shapescript/fields";
import { rank, options, identifier, decimal } from "./fieldScatter";

function number(
  v: unknown,
  name: string,
  min = -1e6,
  max = 1e6,
  integer = false,
) {
  const n = fieldNumber(v, name);
  if (n < min || n > max || (integer && !Number.isInteger(n)))
    throw Error("Invalid " + name);
  return n;
}
function rect(raw: unknown) {
  const v = options(raw, ["x", "z", "width", "depth"]);
  return {
    x: number(v.x, "x"),
    z: number(v.z, "z"),
    width: number(v.width, "width", 0.001),
    depth: number(v.depth, "depth", 0.001),
  };
}
function item(raw: unknown) {
  const v = options(raw, [
    "generator",
    "weight",
    "floors",
    "storey",
    "color",
    "options",
  ]);
  const weight = number(v.weight, "weight", 0);
  if (!Array.isArray(v.floors) || v.floors.length !== 2)
    throw Error("Expected floors [min,max]");
  const lo = number(v.floors[0], "min floors", 1, 512, true),
    hi = number(v.floors[1], "max floors", lo, 512, true);
  const storey = number(v.storey, "storey", 0.01, 100);
  if (!Array.isArray(v.color) || v.color.length !== 3)
    throw Error("Expected color [r,g,b]");
  const color = v.color.map((c) => number(c, "color", 0, 1));
  const generator =
    v.generator === undefined ? undefined : identifier(v.generator);
  const extra = v.options;
  const supplied: Record<string, number> = {};
  if (extra !== undefined) {
    if (
      !generator ||
      !extra ||
      typeof extra !== "object" ||
      Array.isArray(extra) ||
      Object.keys(extra).length > 12
    )
      throw Error("Expected up to 12 generator options");
    for (const [name, value] of Object.entries(extra)) {
      if (
        [
          "unit",
          "width",
          "depth",
          "floors",
          "storey",
          "paint",
          "position",
          "orientation",
          "size",
          "name",
          "color",
          "material",
        ].includes(name)
      )
        throw Error("Reserved generator option " + name);
      supplied[identifier(name)] = number(value, name);
    }
  }
  return { weight, lo, hi, storey, color, generator, supplied };
}

// Rectangles use their minimum X,Z. A half-road at the block perimeter
// leaves one complete road between neighbours. Only full cells participate.
export function scatterBlocks(
  raw: unknown,
  json: boolean,
  source: string | readonly string[] = [],
) {
  const v = options(raw, [
    "unit",
    "region",
    "blockWidth",
    "blockDepth",
    "road",
    "setback",
    "seed",
    "items",
    "exclude",
  ]);
  if (v.unit !== undefined && v.unit !== "m")
    throw Error('Blocks require unit "m"');
  const region = rect(v.region);
  const seed = number(v.seed, "seed", 0, 4294967295, true);
  const road = number(v.road, "road", 0.001),
    setback = number(v.setback, "setback", 0);
  const blockWidth = number(v.blockWidth, "blockWidth", 0.001),
    blockDepth = number(v.blockDepth, "blockDepth", 0.001);
  const pitchX = blockWidth + road,
    pitchZ = blockDepth + road;
  const width = blockWidth / 2 - 2 * setback,
    depth = blockDepth / 2 - 2 * setback;
  if (width < 0.001 || depth < 0.001)
    throw Error("Setback leaves no buildable lot");
  const nx = Math.floor(region.width / pitchX),
    nz = Math.floor(region.depth / pitchZ);
  if (!nx || !nz || nx * nz > 1024) throw Error("Expected 1..1024 full blocks");
  if (!Array.isArray(v.items) || !v.items.length || v.items.length > 32)
    throw Error("Expected 1..32 weighted items");
  const items = v.items.map(item);
  const sources = typeof source === "string" ? [source] : source;
  const templates = sources.map(readGenerator);
  const byName = new Map(templates.map((t) => [t.name, t]));
  if (byName.size !== templates.length) throw Error("Duplicate generator name");
  if (templates.length) {
    for (const item of items) {
      if (!item.generator && templates.length > 1)
        throw Error(
          "Specify a generator for every item when verifying multiple generators",
        );
      const template = item.generator
        ? byName.get(item.generator)
        : templates[0];
      if (!template)
        throw Error(
          "Cannot verify " + item.generator + " without its generator",
        );
      item.generator = template.name;
      template.check(item.supplied);
    }
  }
  const total = items.reduce((sum, t) => sum + t.weight, 0);
  if (!total) throw Error("Positive total weight required");
  const excluded = v.exclude === undefined ? [] : v.exclude;
  if (!Array.isArray(excluded) || excluded.length > 256)
    throw Error("Expected up to 256 exclusion rectangles");
  const masks = excluded.map(rect);
  const placements = [];
  const skipped: string[] = [];
  const lines: string[] = [];
  for (let j = 0; j < nz * 2; j++)
    for (let i = 0; i < nx * 2; i++) {
      const x =
        region.x +
        Math.floor(i / 2) * pitchX +
        road / 2 +
        (((i % 2) + 0.5) * blockWidth) / 2;
      const z =
        region.z +
        Math.floor(j / 2) * pitchZ +
        road / 2 +
        (((j % 2) + 0.5) * blockDepth) / 2;
      const id = "lot:" + decimal(x) + ":" + decimal(z);
      if (
        masks.some(
          (m) =>
            x + width / 2 > m.x &&
            x - width / 2 < m.x + m.width &&
            z + depth / 2 > m.z &&
            z - depth / 2 < m.z + m.depth,
        )
      ) {
        skipped.push(id);
        continue;
      }
      let threshold = rank(seed, id + "/type") * total;
      const chosen = items.find((t) => (threshold -= t.weight) < 0);
      if (!chosen) throw Error("Invalid item weights");
      const { generator, lo, hi, storey, color, supplied } = chosen;
      const floors =
          lo + Math.floor(rank(seed, id + "/floors") * (hi - lo + 1)),
        height = floors * storey;
      const paint = color.map(decimal).join(" ");
      placements.push({
        id,
        x,
        z,
        width,
        depth,
        floors,
        height,
        storey,
        color,
        generator,
        options: supplied,
      });
      if (!json || templates.length) {
        lines.push(
          "// " + id,
          (generator ?? "cube") + " {",
          " position " +
            [x, generator ? 0 : height / 2, z].map(decimal).join(" "),
        );
        if (generator) {
          lines.push(
            " width " + decimal(width),
            " depth " + decimal(depth),
            " floors " + floors,
            " storey " + decimal(storey),
            " paint " + paint,
          );
          for (const [name, value] of Object.entries(supplied))
            lines.push(" " + name + " " + decimal(value));
        } else
          lines.push(
            " size " + [width, height, depth].map(decimal).join(" "),
            " color " + paint,
          );
        lines.push("}");
      }
    }
  if (templates.length) {
    const script = sources.join("\n") + "\n" + lines.join("\n") + "\n";
    const bounds = verifyLots(script, placements);
    return json
      ? JSON.stringify({
          columns: nx,
          rows: nz,
          skipped,
          placements: placements.map((p, i) => ({ ...p, bounds: bounds[i] })),
          verified: bounds.length,
        }) + "\n"
      : script;
  }
  return (
    (json
      ? JSON.stringify({ columns: nx, rows: nz, skipped, placements })
      : lines.join("\n")) + "\n"
  );
}
