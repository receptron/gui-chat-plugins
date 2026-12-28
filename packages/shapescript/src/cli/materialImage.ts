// A bounded reader for the lossless RGB/RGBA reference images used by
// material fitting. No native image library is required in the downloaded CLI.
import { spectrum, spectrumDistances } from "./materialSpectrum";
import { inflateSync } from "node:zlib";
import { crc32 } from "../export/png";

export interface Picture {
  width: number;
  height: number;
  rgb: Uint8Array;
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c,
    x = Math.abs(p - a),
    y = Math.abs(p - b),
    z = Math.abs(p - c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}

export function picture(data: Buffer): Picture {
  if (data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
    throw Error("Expected a PNG reference");
  let w = 0,
    h = 0,
    n = 0,
    end = false;
  const compressed: Buffer[] = [];
  for (let offset = 8; offset + 12 <= data.length;) {
    const len = data.readUInt32BE(offset),
      start = offset + 8,
      next = start + len;
    if (
      next + 4 > data.length ||
      crc32(data.subarray(offset + 4, next)) !== data.readUInt32BE(next)
    )
      throw Error("Invalid PNG chunk");
    const name = data.toString("latin1", offset + 4, start);
    if (name === "IHDR") {
      if (offset !== 8 || len !== 13) throw Error("Bad PNG header");
      w = data.readUInt32BE(start);
      h = data.readUInt32BE(start + 4);
      n = data[start + 9] === 2 ? 3 : data[start + 9] === 6 ? 4 : 0;
      if (
        !n ||
        !w ||
        !h ||
        w * h > 16777216 ||
        data[start + 8] !== 8 ||
        data[start + 10] ||
        data[start + 11] ||
        data[start + 12]
      )
        throw Error(
          "Use non-interlaced 8-bit RGB or RGBA PNG, up to 16 megapixels",
        );
    } else if (name === "IDAT") compressed.push(data.subarray(start, next));
    else if (name === "IEND") {
      end = true;
      break;
    }
    offset = next + 4;
  }
  if (!end || !n) throw Error("Incomplete PNG");
  const stride = w * n + 1,
    size = h * stride,
    rows = inflateSync(Buffer.concat(compressed), { maxOutputLength: size });
  if (rows.length !== size) throw Error("Wrong PNG data size");
  const rgb = new Uint8Array(w * h * 3);
  let out = 0;
  for (let y = 0; y < h; y++) {
    const mode = rows[y * stride] as number;
    if (mode > 4) throw Error("Invalid PNG row filter");
    for (let x = 0; x < stride - 1; x++) {
      const i = y * stride + 1 + x;
      const a = x >= n ? Number(rows[i - n]) : 0,
        b = y ? Number(rows[i - stride]) : 0,
        c = x >= n && y ? Number(rows[i - stride - n]) : 0;
      rows[i] =
        Number(rows[i]) +
        (mode === 0
          ? 0
          : mode === 1
            ? a
            : mode === 2
              ? b
              : mode === 3
                ? (a + b) >> 1
                : paeth(a, b, c));
      if (x % n < 3) rgb[out++] = Number(rows[i]);
    }
  }
  return { width: w, height: h, rgb };
}

export function linear(v: number) {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
export function srgb(v: number) {
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
}

function stats({ width: w, height: h, rgb }: Picture) {
  const mean = [0, 0, 0],
    luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++)
      mean[c] = Number(mean[c]) + Number(rgb[3 * i + c]);
    luma[i] =
      0.2126 * Number(rgb[3 * i]) +
      0.7152 * Number(rgb[3 * i + 1]) +
      0.0722 * Number(rgb[3 * i + 2]);
  }
  const contrast = [1, 4, 16, 64]
    .filter((s) => s < w && s < h)
    .map((lag) => {
      let x = 0,
        y = 0;
      for (let i = 0; i < w * h; i++) {
        if (i % w >= lag) x += (Number(luma[i]) - Number(luma[i - lag])) ** 2;
        if (i >= lag * w)
          y += (Number(luma[i]) - Number(luma[i - w * lag])) ** 2;
      }
      return {
        lag,
        x: Math.sqrt(x / ((w - lag) * h)),
        y: Math.sqrt(y / ((h - lag) * w)),
      };
    });
  return {
    mean: mean.map((v) => v / (w * h)),
    contrast,
    spectrum: spectrum(luma, w, h),
  };
}

export function compare(a: Picture, b: Picture) {
  if (a.width !== b.width || a.height !== b.height)
    throw Error("Compare PNGs with the same dimensions");
  const reference = stats(a),
    candidate = stats(b);
  let error = 0;
  for (let i = 0; i < a.rgb.length; i++)
    error += (Number(a.rgb[i]) - Number(b.rgb[i])) ** 2;
  return {
    rmse: Math.sqrt(error / a.rgb.length),
    meanRgbDistance:
      Math.hypot(
        ...reference.mean.map((v, i) => v - Number(candidate.mean[i])),
      ) /
      (255 * Math.sqrt(3)),
    ...spectrumDistances(reference.spectrum, candidate.spectrum),
    reference,
    candidate,
  };
}

// Fit the strongest real Fourier modes by least squares on a small grid.
// Integer frequencies make one unit square tile periodically. Fit in linear
// light, sharing each mode's phase across the three channels.
export function fit(image: Picture, name: string) {
  const N = 64;
  const cos = new Float64Array(N * N),
    sin = new Float64Array(N * N);
  for (let k = 0; k < N; k++)
    for (let j = 0; j < N; j++) {
      const phase =
        2 * Math.PI * (k < N / 2 ? k : k - N) * ((j + 0.5) / N - 0.5);
      cos[k * N + j] = Math.cos(phase);
      sin[k * N + j] = Math.sin(phase);
    }
  const modes = Array.from({ length: (N * N) / 2 }, (_, i) => ({
    x: i % N < N / 2 ? i % N : (i % N) - N,
    y: Math.floor(i / N),
    re: [] as number[],
    im: [] as number[],
    energy: 0,
  }));
  const mean: number[] = [];
  const { rgb, width, height } = image;
  const lut = Float64Array.from({ length: 256 }, (_, i) => linear(i));
  for (let channel = 0; channel < 3; channel++) {
    const rows = new Float64Array(N * N),
      sines = new Float64Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x0 = Math.floor((i * width) / N),
          y0 = Math.floor(((N - j - 1) * height) / N);
        const x1 = Math.max(x0 + 1, Math.floor(((i + 1) * width) / N)),
          y1 = Math.max(y0 + 1, Math.floor(((N - j) * height) / N));
        let sum = 0;
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++)
            sum += Number(lut[Number(rgb[(y * width + x) * 3 + channel])]);
        const value = sum / ((x1 - x0) * (y1 - y0) * N * N);
        for (let k = 0; k < N; k++) {
          const idx = k * N + j;
          rows[idx] = Number(rows[idx]) + Number(cos[k * N + i]) * value;
          sines[idx] = Number(sines[idx]) + Number(sin[k * N + i]) * value;
        }
      }
    for (const mode of modes) {
      let a = 0,
        b = 0;
      for (let j = 0; j < N; j++) {
        const idx = ((mode.x + N) % N) * N + j,
          ky = mode.y * N + j;
        const r = Number(rows[idx]),
          s = Number(sines[idx]),
          c = Number(cos[ky]),
          t = Number(sin[ky]);
        a += r * c - s * t;
        b += r * t + s * c;
      }
      if (!mode.x && !mode.y) mean.push(a);
      mode.re.push(2 * a);
      mode.im.push(2 * b);
      mode.energy += a * a + b * b;
    }
  }
  const best = modes
    .filter((m) => m.x !== -N / 2 && (m.y || m.x > 0) && m.energy > 1e-9)
    .sort((a, b) => b.energy - a.energy)
    .slice(0, 5);
  const num = (v: number) => v.toFixed(6);
  const vec = (v: number[]) => "vec3(" + v.map(num).join(",") + ")";
  const terms = best
    .map(
      (m, i) =>
        "float f" +
        i +
        " = dot(p.xy,vec2(" +
        num(2 * Math.PI * m.x) +
        "," +
        num(2 * Math.PI * m.y) +
        ")) * params.x;",
    )
    .join("\n  ");
  const wave =
    best
      .map(
        (m, i) =>
          vec(m.re) + "*cos(f" + i + ") + " + vec(m.im) + "*sin(f" + i + ")",
      )
      .join(" +\n    ") || "vec3(0.0)";
  return `// Repeat, contrast, optional brightness relief, roughness
export define ${name} shader {
 color ${mean.map(num).join(" ")}
 params 1 1 0 .6
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  ${terms}
  vec3 variation = params.y * (${wave});
  float h = params.z * dot(variation,vec3(.2126,.7152,.0722));
  return Surface(base + variation,h,vec3(0.0),params.w,0.0,1.0);
 }"
}
cube {
 size 1 1 .01
 material ${name}
}
`;
}
