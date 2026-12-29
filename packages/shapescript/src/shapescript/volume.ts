import { normalizeDensity } from "./glsl";
import type { Expression, SceneField, VolumeSpec, Vector3 } from "./types";

const forms = [
  "cumulus",
  "cumulonimbus",
  "cirrus",
  "lenticular",
  "mammatus",
  "stratocumulus",
  "supercell",
  "sea",
] as const;
const qualities = ["low", "medium", "high", "cinematic"] as const;

export function volumeSpec(
  kind: "clouds" | "volume",
  fields: SceneField[],
  read: (name: string, value: Expression, count: number) => number[],
): VolumeSpec {
  const values = new Map<string, Expression>();
  for (const { name, value } of fields) {
    if (values.has(name)) throw Error("duplicate " + name);
    values.set(name, value);
  }
  function take(name: string) {
    const v = values.get(name);
    values.delete(name);
    return v;
  }
  function word<T extends string>(
    name: string,
    options: readonly T[],
    fallback: T,
  ): T {
    const value = take(name);
    if (!value) return fallback;
    const str =
      value.type === "identifier"
        ? value.name
        : value.type === "string"
          ? value.value
          : "";
    const found = options.find((o) => o === str);
    if (!found) throw Error(name + " must be " + options.join(", "));
    return found;
  }
  function numbers(
    name: string,
    defaults: number[],
    min = -10000,
    max = 10000,
  ) {
    const expr = take(name);
    if (!expr) return defaults;
    // Hex literals include an opaque fourth channel. Volume opacity comes from density.
    const raw = read(name, expr, name === "color" ? 4 : defaults.length);
    const v = name === "color" && raw[3] === 1 ? raw.slice(0, 3) : raw;
    if (
      v.length !== defaults.length ||
      v.some((n) => !Number.isFinite(Math.fround(n)) || n < min || n > max)
    )
      throw Error(
        "invalid " +
          name +
          " (expected " +
          defaults.length +
          " from " +
          min +
          " to " +
          max +
          ")",
      );
    return v;
  }
  const scalar = (name: string, d: number, min = 0, max = 1) =>
    Number(numbers(name, [d], min, max)[0]);
  const vector = (name: string, d: Vector3, min?: number, max?: number) =>
    numbers(name, d, min, max) as Vector3;
  if (kind === "clouds") word("method", ["volumetric"], "volumetric");
  const type =
    kind === "clouds"
      ? word("type", forms, "cumulus")
      : word("type", [...forms, "fog", "smoke", "steam"] as const, "fog");
  const plume = type === "steam" || type === "smoke";
  const cloud = !plume && type !== "fog";
  const seed = scalar("seed", 42, -10000, 10000);
  if (!Number.isInteger(seed)) throw Error("seed must be an integer");
  const localLights = scalar("locallights", 0, 0, 8);
  if (localLights && cloud)
    throw Error("localLights requires fog, smoke or steam");
  const glsl = take("glsl");
  if (glsl && glsl.type !== "string")
    throw Error("glsl requires a literal densityAt function");
  const advection = scalar("advection", 0);
  if (advection && (!plume || glsl))
    throw Error("advection requires built-in smoke or steam without glsl");
  const result: VolumeSpec = {
    type,
    seed,
    quality: word("quality", qualities, "medium"),
    size: vector(
      "size",
      cloud ? [40, 12, 22] : plume ? [3, 6, 3] : [40, 4, 40],
      0.0001,
    ),
    position: vector(
      "position",
      cloud ? [0, 6, -14] : plume ? [0, 3, 0] : [0, 2, 0],
    ),
    wind: vector("wind", cloud ? [0.28, 0, 0.04] : [0.1, 0, 0]),
    color: vector(
      "color",
      type === "smoke" ? [0.25, 0.24, 0.23] : [1, 1, 1],
      0,
      4,
    ),
    sun: [0, 1, 0], // Resolved after the whole script, including any later sky.
    density: scalar("density", cloud ? 1 : plume ? 0.8 : 0.15, 0, 100),
    coverage: scalar("coverage", 0.54),
    erosion: scalar("erosion", 0.8),
    scattering: scalar("scattering", 1, 0, 8),
    anisotropy: scalar("anisotropy", cloud ? 0.65 : 0.5, -0.99, 0.99),
    shear: scalar("shear", 0, -10, 10),
    lift: scalar("lift", plume ? 0.5 : 0, -10, 10),
    swirl: scalar("swirl", plume ? 0.15 : 0, -10, 10),
    falloff: scalar("falloff", 0.8, 0, 100),
    noiseScale: scalar("noisescale", plume ? 1 : 4, 0.0001, 10000),
    duration: scalar("duration", 12, 0.001, 300),
    params: numbers(
      "params",
      [0, 0, 0, 0],
      -Number.MAX_VALUE,
      Number.MAX_VALUE,
    ) as VolumeSpec["params"],
    ...(advection ? { advection } : {}),
    ...(localLights ? { localLights } : {}),
    ...(glsl ? { glsl: normalizeDensity(glsl.value) } : {}),
  };
  if (advection && result.lift + result.wind[1] <= 0)
    throw Error("advection needs positive lift plus vertical wind");
  if (values.size) throw Error("unknown field " + values.keys().next().value);
  return result;
}
