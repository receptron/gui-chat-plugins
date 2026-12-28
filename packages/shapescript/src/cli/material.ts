import { lighting } from "./materialLighting";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { encodeRgbaPng, encodeGray16Png } from "../export/png";
import { Evaluator, type MaterialValue } from "../shapescript/evaluator";
import { parseShapeScript } from "../shapescript/parser";
import { evaluateShade } from "../shapescript/shadeCpu";
import { UsageError, MATERIAL_HELP } from "./args";
import {
  sampleGrid,
  matchReference,
  references,
  type References,
} from "./materialReferences";
import { compare, fit, picture, srgb, type Picture } from "./materialImage";

const hash = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
async function input(file: string, limit: number) {
  const info = await stat(file);
  if (!info.isFile() || info.size > limit)
    throw Error("Expected a file of at most " + limit + " bytes: " + file);
  return readFile(file);
}

function preset(script: string, name?: string) {
  const shaders = parseShapeScript(script).filter(
    (a) =>
      a.type === "define" &&
      a.shader === "material" &&
      (!name || a.name === name),
  );
  const node = shaders[0];
  if (
    shaders.length !== 1 ||
    node?.type !== "define" ||
    node.value?.type !== "material"
  )
    throw Error("Expected one shader definition. Use --name to select one.");
  const m = new Evaluator().evaluate(node.value) as MaterialValue;
  if (!m.glsl || m.texture || m.scatter || m.vertex || m.shells || m.maxWidth)
    throw Error(
      "Bake needs a standalone GLSL shader without textures, geometry or strands",
    );
  return { ...m, glsl: m.glsl, location: node.value.properties.params };
}
async function maps(
  m: ReturnType<typeof preset>,
  size: number,
  span: number,
  time: number,
) {
  const total = size * size;
  const albedo = new Uint8ClampedArray(total * 4),
    packed = new Uint8ClampedArray(total * 4),
    normal = new Uint8ClampedArray(total * 4),
    heights = new Float64Array(total);
  let min = Infinity,
    max = -Infinity;
  const params = m.params ?? [0, 0, 0, 0],
    base = m.color ?? [1, 1, 1, 1];
  for (let i = 0; i < total; i++) {
    const x = span * (((i % size) + 0.5) / size - 0.5),
      y = span * (0.5 - (Math.floor(i / size) + 0.5) / size);
    const result = evaluateShade(
      m.glsl,
      [x, y, 0],
      [0, 0, 1],
      base,
      params,
      time,
      m.stock,
    );
    const b = i * 4;
    for (let c = 0; c < 3; c++) albedo[b + c] = srgb(Number(result.color[c]));
    albedo[b + 3] =
      255 * (result.coverage ?? 1) * (m.opacity ?? 1) * Number(base[3]);
    packed[b + 1] = 255 * (result.roughness ?? m.roughness ?? 0.5);
    packed[b + 2] = 255 * (result.metallicity ?? m.metallicity ?? 0);
    packed[b + 3] = 255;
    heights[i] = result.height;
    min = Math.min(min, result.height);
    max = Math.max(max, result.height);
  }
  const grey = new Uint16Array(total);
  const gradient = (i: number, lo: boolean, hi: boolean, d: number) =>
    ((Number(heights[hi ? i : i + d]) - Number(heights[lo ? i : i - d])) *
      size) /
    ((lo || hi ? 1 : 2) * span);
  for (let i = 0; i < total; i++) {
    const x = -gradient(i, i % size === 0, i % size === size - 1, 1);
    const y = gradient(i, i < size, i >= total - size, size);
    const scale = 127.5 / Math.hypot(x, y, 1);
    normal.set(
      [127.5 + x * scale, 127.5 + y * scale, 127.5 + scale, 255],
      4 * i,
    );
    const h = max === min ? 0 : (Number(heights[i]) - min) / (max - min);
    packed[4 * i] = 255 * h;
    grey[i] = Math.round(65535 * h);
  }
  return {
    min,
    max,
    files: {
      "albedo.png": await encodeRgbaPng(albedo, size, size),
      "normal.png": await encodeRgbaPng(normal, size, size),
      "height.png": await encodeGray16Png(grey, size, size),
      "packed.png": await encodeRgbaPng(packed, size, size),
    },
  };
}

async function bake(
  script: string,
  out: string,
  name: string | undefined,
  size: number,
  span: number,
  time: number,
) {
  const key = hash(
    JSON.stringify(["plane-v2", script, name, size, span, time]),
  );
  const metadata = join(out, "manifest.json");
  const names = ["albedo.png", "normal.png", "height.png", "packed.png"];
  const exists = await stat(out).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return false;
      throw e;
    },
  );
  if (exists) {
    const manifest = JSON.parse((await input(metadata, 32768)).toString());
    if (manifest.key !== key)
      throw Error(
        "Output directory holds a different bake. Choose a new directory.",
      );
    for (const file of names)
      if (
        hash(await input(join(out, file), 16 * 1024 * 1024)) !==
        manifest.files[file]
      )
        throw Error("Cached map changed: " + file);
    return { cached: true, metadata };
  }
  const { min, max, files } = await maps(
    preset(script, name),
    size,
    span,
    time,
  );
  await mkdir(out);
  const digests: Record<string, string> = {};
  for (const [file, data] of Object.entries(files)) {
    await writeFile(join(out, file), data, { flag: "wx" });
    digests[file] = hash(data);
  }
  await writeFile(
    metadata,
    JSON.stringify(
      { key, size, span, time, min, max, files: digests },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  return { cached: false, metadata };
}

// Coordinate search uses the same linear-to-sRGB path as bake. Hold back
// a denser grid to avoid rewarding aliasing on the small search grid.
function tune(
  image: Picture,
  script: string,
  name: string | undefined,
  range: string,
  refs?: References,
) {
  const m = preset(script, name);
  if (!m.location || !m.params)
    throw new UsageError("Template needs an explicit params line");
  const lines = script.split("\n"),
    index = m.location.line - 1;
  const line = lines[index] ?? "";
  const match =
    /^(\s*params\s+)((?:[+\-\d.eE]+\s+){3}[+\-\d.eE]+)(\s*(?:\/\/.*)?)$/i.exec(
      line,
    );
  if (!match)
    throw new UsageError(
      "Template params must be four numeric literals on their own line",
    );
  const bounds = new Map<number, [number, number]>();
  for (const token of range.split(",")) {
    const [axis, lo, hi, ...extra] = token.split(":");
    const i = "xyzw".indexOf(axis ?? "");
    const a = Math.fround(Number(lo)),
      b = Math.fround(Number(hi));
    if (
      axis?.length !== 1 ||
      i < 0 ||
      !lo ||
      !hi ||
      extra.length ||
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      a >= b ||
      bounds.has(i)
    )
      throw new UsageError(
        "Use --range x:0:2,y:-1:1 with unique components and finite increasing limits",
      );
    if (Number(m.params[i]) < a || Number(m.params[i]) > b)
      throw new UsageError("Each range must contain its current default");
    bounds.set(i, [a, b]);
  }
  const grid = (params: readonly number[], n: number) => {
    const { width, height } = image;
    const pixels = new Uint8Array(3 * Math.min(width, n) * Math.min(height, n));
    sampleGrid(width, height, n, (u, v, k) => {
      const { color } = evaluateShade(
        m.glsl,
        [(u + 0.5) / width - 0.5, 0.5 - (v + 0.5) / height, 0],
        [0, 0, 1],
        m.color ?? [1, 1, 1],
        params,
        0,
        m.stock,
      );
      for (let c = 0; c < 3; c++)
        pixels[k + c] = Math.round(srgb(Number(color[c])));
    });
    return pixels;
  };
  const score = (params: readonly number[], n: number) => {
    const rgb = grid(params, n);
    if (refs)
      return (
        refs.train.reduce(
          (sum, ref, i) =>
            sum +
            matchReference(n === 24 ? ref.coarse : ref.dense, rgb, i > 0).score,
          0,
        ) / refs.train.length
      );
    let error = 0;
    sampleGrid(image.width, image.height, n, (u, v, k) => {
      for (let c = 0; c < 3; c++)
        error +=
          (Number(rgb[k + c]) -
            Number(image.rgb[(v * image.width + u) * 3 + c])) **
          2;
    });
    return Math.sqrt(error / rgb.length);
  };
  const params = Array.from(m.params);
  const before = score(params, 64);
  let best = score(params, 24);
  for (let pass = 0; pass < 3 && best > 0; pass++)
    for (const [axis, [lo, hi]] of bounds) {
      const radius = (hi - lo) / 4 ** pass;
      const start = pass ? Math.max(lo, Number(params[axis]) - radius) : lo;
      const end = pass ? Math.min(hi, Number(params[axis]) + radius) : hi;
      if (end <= start) continue;
      let winner = Number(params[axis]);
      for (let j = 0; j <= 8; j++) {
        const v = Math.fround(start + ((end - start) * j) / 8);
        params[axis] = v;
        const error = score(params, 24);
        if (error < best) {
          winner = v;
          best = error;
        }
      }
      params[axis] = winner;
    }
  const after = score(params, 64);
  const report = () => {
    if (!refs || !m.params) return {};
    const original = grid(m.params, 64);
    const final = after < before ? grid(params, 64) : original;
    const pair = (
      { file, dense }: { file: string; dense: Picture },
      i: number,
    ) => ({
      file,
      before: matchReference(dense, original, i > 0),
      after: matchReference(dense, final, i > 0),
    });
    return {
      metric: "rmse+12.75*(spectralDistance+directionalDistance)",
      training: refs.train.map(pair),
      validation: refs.validation && pair(refs.validation, 1),
    };
  };
  if (after >= before)
    return {
      src: script,
      before,
      after: before,
      params: m.params,
      ...report(),
    };
  const words = String(match[2]).split(/\s+/);
  params.forEach((value, i) => {
    if (value !== m.params?.[i]) words[i] = String(value);
  });
  lines[index] = match[1] + words.join(" ") + match[3];
  const src = lines.join("\n");
  const check = preset(src, name);
  if (!params.every((value, i) => value === check.params?.[i]))
    throw Error("Could not preserve fitted params in template");
  return { src, before, after, params, ...report() };
}

export async function material(argv: readonly string[], cwd: string) {
  const [op, ...args] = argv.slice(1);
  if (argv.includes("--help") || argv.includes("-h")) return MATERIAL_HELP;
  const extras: string[] = [],
    positional: string[] = [],
    flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const word = String(args[i]);
    if (!word.startsWith("-")) {
      positional.push(resolve(cwd, word));
      continue;
    }
    const flag = word === "-o" ? "--output" : word;
    const value = args[++i];
    if (
      op === "fit" &&
      flag === "--reference" &&
      value &&
      !value.startsWith("-")
    ) {
      if (extras.length === 5)
        throw new UsageError("Use at most five additional references");
      extras.push(resolve(cwd, value));
      continue;
    }
    if (
      !value ||
      value.startsWith("-") ||
      flags.has(flag) ||
      op === "compare" ||
      (op === "probe" && flag !== "--name") ||
      !(
        op === "bake"
          ? ["--size", "--span", "--time", "--name", "--output"]
          : ["--name", "--output", "--template", "--range", "--validate"]
      ).includes(flag)
    )
      throw new UsageError(MATERIAL_HELP);
    flags.set(flag, value);
  }
  const [first, second] = positional;
  const png = async (file: string) =>
    picture(await input(file, 64 * 1024 * 1024));
  if (op === "lighting") {
    if (flags.size || positional.length < 3 || positional.length > 8)
      throw new UsageError(
        "material lighting expects normals.png albedo.png and 1–6 lit PNGs",
      );
    return JSON.stringify(await lighting(positional, png), null, 2);
  }
  if (op === "probe") {
    if (!first || !second || positional.length !== 2)
      throw new UsageError(MATERIAL_HELP);
    const m = preset(
      (await input(first, 2 * 1024 * 1024)).toString("utf8"),
      flags.get("--name"),
    );
    const samples: unknown = JSON.parse(
      (await input(second, 65536)).toString("utf8"),
    );
    if (!Array.isArray(samples) || !samples.length || samples.length > 256)
      throw Error("Expected 1..256 samples");
    const rows = samples.map((s: unknown, index) => {
      const fail = () => {
        throw Error(
          "Invalid shader sample " +
            index +
            " (expected p, optional n, time, params, layer)",
        );
      };
      if (
        !s ||
        typeof s !== "object" ||
        Array.isArray(s) ||
        Object.keys(s).some(
          (k) => !["p", "n", "time", "params", "layer"].includes(k),
        )
      )
        return fail();
      const {
        p,
        n = [0, 0, 1],
        time = 0,
        params = m.params ?? [0, 0, 0, 0],
        layer = 0,
      } = s as Record<string, unknown>;
      const finite = (v: unknown): v is number =>
        typeof v === "number" && Number.isFinite(Math.fround(v));
      const vector = (v: unknown, len: number): v is number[] =>
        Array.isArray(v) && v.length === len && v.every(finite);
      if (
        !vector(p, 3) ||
        !vector(n, 3) ||
        !Math.hypot(...n) ||
        !vector(params, 4) ||
        !finite(time) ||
        !finite(layer) ||
        layer < 0 ||
        layer > 1
      )
        return fail();
      const trace: Record<string, readonly number[]> = {};
      const normal = n.map((x) => x / Math.hypot(...n));
      const output = evaluateShade(
        m.glsl,
        p,
        normal,
        m.color ?? [1, 1, 1],
        params,
        time,
        m.stock,
        trace,
        layer,
      );
      const nonFinite = Object.keys(trace).filter((k) =>
        trace[k]?.some((x) => !Number.isFinite(x)),
      );
      return { p, normal, time, params, layer, trace, nonFinite, output };
    });
    return JSON.stringify(
      { evaluator: "cpu", shader: m.glsl, samples: rows },
      null,
      2,
    );
  }
  if (!first || positional.length !== (op === "compare" ? 2 : 1))
    throw new UsageError(MATERIAL_HELP);
  if (op === "compare" && second)
    return JSON.stringify(
      compare(await png(first), await png(second)),
      null,
      2,
    );
  const output = flags.get("--output"),
    name = flags.get("--name");
  if (!output || (name && !/^[A-Za-z][A-Za-z0-9_]*$/.test(name)))
    throw new UsageError(MATERIAL_HELP);
  const out = resolve(cwd, output);
  if (op === "fit") {
    const template = flags.get("--template"),
      range = flags.get("--range");
    const validation = flags.get("--validate");
    if (template && range) {
      const primary = await png(first);
      const refs =
        extras.length || validation
          ? await references(
              first,
              primary,
              extras,
              validation ? resolve(cwd, validation) : undefined,
              png,
              hash,
            )
          : undefined;
      const { src, ...report } = tune(
        primary,
        (await input(resolve(cwd, template), 2 * 1024 * 1024)).toString(),
        name,
        range,
        refs,
      );
      await writeFile(out, src, { flag: "wx" });
      return JSON.stringify({ out, ...report });
    }
    if (template || range || validation || extras.length)
      throw new UsageError("Provide both --template and --range");
    const src = fit(await png(first), name ?? "Fitted");
    preset(src, name);
    await writeFile(out, src, { flag: "wx" });
    return out;
  }
  if (op === "bake") {
    const size = Number(flags.get("--size") ?? 256),
      span = Number(flags.get("--span") ?? 1),
      time = Number(flags.get("--time") ?? 0);
    if (
      !Number.isInteger(size) ||
      size < 2 ||
      size > 1024 ||
      !Number.isFinite(span) ||
      span <= 0 ||
      !Number.isFinite(time) ||
      time < 0
    )
      throw new UsageError(
        "Expected size 2–1024, positive span, nonnegative time",
      );
    return JSON.stringify(
      await bake(
        (await input(first, 2 * 1024 * 1024)).toString(),
        out,
        name,
        size,
        span,
        time,
      ),
    );
  }
  throw new UsageError(MATERIAL_HELP);
}
