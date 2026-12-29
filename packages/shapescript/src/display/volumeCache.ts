import { volumeClock } from "./volumeTime";
import * as T from "three";
import type { VolumeSpec } from "../shapescript/types";
import { createCloudField, cloudNoise, fieldSize } from "./cloudField";
import {
  bakeDensity,
  densitySignature,
  bakeLight,
  isCloud,
  screenVertex,
} from "./volumeShaders";

type Quality = VolumeSpec["quality"];
const lightSize = { low: 32, medium: 48, high: 72, cinematic: 96 };
const levels = ["cinematic", "high", "medium", "low"] as const;

// Built-in density is R8. Custom density and lighting are RGBA8 at lightSize. The shared noise,
// temporary bake geometry and screen-sized render targets are separate.
function bytes(q: Quality, lights: number, custom = false) {
  const d = fieldSize[q],
    n = lightSize[q];
  const grid = n * n * Math.ceil(n * 0.75) * 4;
  return (custom ? grid : d * d * Math.round(d * 0.7)) + lights * grid;
}

interface Field {
  custom: boolean;
  key: string;
  quality: Quality;
  lights: Map<string, Light>;
}
interface Light {
  key: string;
  field: Field;
  dir: T.Vector3;
  source: VolumeSpec;
}

// Input is in priority order. Reserve low quality for all unique bakes
// before upgrading any. One density grid can serve several sun directions.
export function planCloudCache(
  visible: readonly VolumeSpec[],
  limit: number,
  compact = false,
) {
  const fields = new Map<string, Field>();
  const selected = new Map<VolumeSpec, Light>();
  const families = new Map<string, Light>();
  let used = 0,
    reused = 0,
    reduced = 0;
  const clouds = visible.filter(isCloud);
  const first = new Map<string, VolumeSpec>();
  // Guarantee a representative of each visible family even at saturation.
  for (const v of clouds)
    if (!v.glsl && !first.has(v.type)) first.set(v.type, v);
  function reserve(v: VolumeSpec) {
    const key = v.glsl
      ? JSON.stringify([
          v.glsl,
          v.seed,
          v.params,
          v.size,
          v.wind,
          v.duration,
          v.window?.start,
          v.window?.end,
        ])
      : [v.type, v.seed, v.coverage, v.erosion].join("/");
    const field = fields.get(key) ?? {
      key,
      custom: !!v.glsl,
      quality: v.quality,
      lights: new Map<string, Light>(),
    };
    const dir = new T.Vector3(...v.sun)
      .divide(new T.Vector3(...v.size))
      .multiplyScalar(v.size[1]);
    const lighting = [
      compact && !v.glsl ? "compact" : "full",
      v.density,
      ...dir.toArray(),
    ].join("/");
    let light = field.lights.get(lighting);
    if (!light) {
      const extra =
        bytes("low", 1, field.custom) -
        (field.lights.size ? bytes("low", 0, field.custom) : 0);
      if (used + extra > limit) {
        // Never substitute a different author's function at saturation.
        if (v.glsl) {
          reduced++;
          return;
        }
        const fallback =
          field.lights.values().next().value ?? families.get(v.type);
        if (!fallback)
          throw Error("Cloud cache cannot fit one grid per family");
        selected.set(v, fallback);
        reused++;
        return;
      }
      used += extra;
      light = { key: lighting, field, dir, source: v };
      field.lights.set(lighting, light);
      fields.set(key, field);
      if (!v.glsl && !families.has(v.type)) families.set(v.type, light);
    }
    if (fieldSize[v.quality] > fieldSize[field.quality])
      field.quality = v.quality;
    selected.set(v, light);
  }
  for (const v of first.values()) reserve(v);
  for (const v of clouds) if (!selected.has(v)) reserve(v);
  const keys = new Set<string>();
  // Upgrade in input order, independent of the family reservation pass.
  const priority = new Set<Field>();
  for (const v of clouds) {
    const light = selected.get(v);
    if (light) priority.add(light.field);
  }
  for (const f of priority) {
    const base = bytes("low", f.lights.size, f.custom);
    const q =
      levels.find(
        (q) =>
          fieldSize[q] <= fieldSize[f.quality] &&
          used + bytes(q, f.lights.size, f.custom) - base <= limit,
      ) ?? "low";
    used += bytes(q, f.lights.size, f.custom) - base;
    if (q !== f.quality) reduced++;
    f.quality = q;
    f.key += "/" + q;
    keys.add(f.key);
    for (const light of f.lights.values()) {
      light.key = f.key + "/" + light.key;
      keys.add(light.key);
    }
  }
  return { selected, keys, used, reduced, reused };
}

type Grid = {
  update?(time: number, input?: T.Texture): void;
  texture: T.Texture;
  dispose(): void;
};
export function createVolumeCache(
  renderer: T.WebGLRenderer,
  draw: (
    shader: T.ShaderMaterial,
    to: T.WebGLRenderTarget,
    slice: number,
  ) => void,
) {
  // WebGL exposes no free-VRAM counter. Use conservative device tiers.
  const limit =
    (renderer.capabilities.maxTextureSize >= 16384 ? 64 : 32) * 1024 ** 2;
  const entries = new Map<string, { grid: Grid; bytes: number }>();
  let noise: T.Data3DTexture | undefined;
  let selected = new Map<VolumeSpec, Light>();
  let warned = false;
  let compact = false,
    time = 0;
  let white: T.Data3DTexture | undefined;
  function begin(visible: readonly VolumeSpec[], seconds = 0, pack = false) {
    time = seconds;
    compact = pack;
    const plan = planCloudCache(visible, limit, compact);
    selected = plan.selected;
    if (!warned && (plan.reused || plan.reduced)) {
      console.warn(
        `Volume cache budget ${limit / 1024 ** 2} MiB: reduced ${plan.reduced} cloud grids, reused ${plan.reused} family bakes`,
      );
      warned = true;
    }
    // Reserve storage before baking. Map order tracks least recent use.
    let free = limit - plan.used;
    for (const [key, entry] of entries)
      if (!plan.keys.has(key)) free -= entry.bytes;
    for (const [key, entry] of entries) {
      if (free >= 0) break;
      if (plan.keys.has(key)) continue;
      entry.grid.dispose();
      entries.delete(key);
      free += entry.bytes;
    }
  }
  function cached(
    key: string,
    size: number,
    make: () => Grid,
    input?: T.Texture,
  ) {
    const item = entries.get(key) ?? { grid: make(), bytes: size };
    entries.delete(key);
    entries.set(key, item);
    item.grid.update?.(time, input);
    return item.grid.texture;
  }
  function slices(
    source: VolumeSpec,
    n: number,
    shader: T.ShaderMaterial,
  ): Grid {
    const target = new T.WebGL3DRenderTarget(n, Math.ceil(0.75 * n), n, {
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
    });
    const moving =
      source.glsl &&
      (densitySignature(source)?.dynamic || source.wind.some((x) => x !== 0));
    const slice = shader.uniforms.slice;
    if (!slice) throw Error("Missing volume slice uniform");
    let last: number | undefined;
    return {
      texture: target.texture,
      update(seconds, input) {
        if (input && shader.uniforms.field) shader.uniforms.field.value = input;
        const t = moving ? volumeClock(source, seconds) : 0;
        if (t === last) return;
        if (shader.uniforms.clock0) shader.uniforms.clock0.value = t;
        for (let z = 0; z < n; z++) {
          slice.value = (z + 0.5) / n;
          draw(shader, target, z);
        }
        last = t;
      },
      dispose() {
        target.dispose();
        shader.dispose();
      },
    };
  }
  function get(v: VolumeSpec) {
    const light = selected.get(v);
    const flowNoise = (noise ??= cloudNoise());
    if (!light) {
      if (!v.glsl) throw Error("Cloud not included in visible cache plan");
      if (!white) {
        white = new T.Data3DTexture(
          new Uint8Array([255, 255, 255, 255]),
          1,
          1,
          1,
        );
        white.needsUpdate = true;
      }
      return { field: white, lightMap: white, flowNoise };
    }
    const {
      field: { quality: q, key },
      source,
    } = light;
    const n = lightSize[q];
    const field = cached(key, bytes(q, 0, !!source.glsl), () =>
      source.glsl
        ? slices(
            source,
            n,
            new T.ShaderMaterial({
              vertexShader: screenVertex,
              fragmentShader: bakeDensity(source.glsl),
              depthTest: false,
              depthWrite: false,
              toneMapped: false,
              uniforms: {
                slice: { value: 0 },
                clock0: { value: 0 },
                extent0: { value: source.size },
                speed0: { value: source.wind },
                seed0: { value: source.seed },
                controls0: { value: source.params },
              },
            }),
          )
        : createCloudField(
            renderer,
            source.type,
            source.seed,
            source.erosion,
            q,
            source.coverage,
            flowNoise,
          ),
    );
    const lightMap = cached(
      light.key,
      bytes(q, 1) - bytes(q, 0),
      () => {
        return slices(
          source,
          n,
          new T.ShaderMaterial({
            defines: source.glsl
              ? { CUSTOM_FIELD: 1 }
              : compact
                ? { PACK_DENSITY: 1 }
                : {},
            vertexShader: screenVertex,
            fragmentShader: bakeLight,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            uniforms: {
              slice: { value: 0 },
              field: { value: field },
              opacityScale: {
                value: source.density * (source.glsl ? source.size[1] : 24),
              },
              dir: { value: light.dir },
            },
          }),
        );
      },
      field,
    );
    return { field, lightMap, flowNoise };
  }
  function dispose() {
    for (const entry of entries.values()) entry.grid.dispose();
    entries.clear();
    selected.clear();
    white?.dispose();
    white = undefined;
    noise?.dispose();
    noise = undefined;
  }
  return { begin, get, dispose };
}
