// Fixed-view calibration from registered maps. Each reference has its own
// light and exposure. Pool the residuals to choose a shared highlight width.
import { linear, type Picture } from "./materialImage";
import { swatch } from "./materialReferences";
type Vec = [number, number, number];
type Sample = { n: Vec; a: number; value: number };
type Capture = {
  gridSamples: number;
  clipped: number;
  darkAlbedo: number;
  invalidNormals: number;
  nearBlack: number;
};

// Compare against a single exposure of the known albedo. A textured surface
// can have high image contrast even if the light direction is unconstrained.
function diagnostics(samples: Sample[], capture: Capture, error: number) {
  let aa = 0,
    av = 0;
  for (const { a, value } of samples) {
    aa += a * a;
    av += a * value;
  }
  const gain = av / aa;
  const ambientError =
    samples.reduce((sum, s) => sum + (s.value - gain * s.a) ** 2, 0) /
    samples.length;
  const warnings: string[] = [];
  if (capture.clipped >= capture.gridSamples * 0.05)
    warnings.push(
      "Clipped channels occupy at least 5% of the grid. Reduce exposure.",
    );
  if (capture.nearBlack >= samples.length * 0.1)
    warnings.push(
      "At least 10% of usable samples are near black. Check shadows and exposure.",
    );
  if (ambientError - error <= Math.max(1e-6, 0.02 * ambientError))
    warnings.push(
      "Weak directional signal. Try a stronger side light and reduce ambient light.",
    );
  else if (error > 0.25 * ambientError)
    warnings.push(
      "Large residual relative to the lighting contrast. Check registration, shadows and tone mapping.",
    );
  return { ...capture, ambientOnlyRmse: Math.sqrt(ambientError), warnings };
}

function unit(x: number, y: number, z: number): Vec {
  const r = Math.hypot(x, y, z);
  return [x / r, y / r, z / r];
}
function luminance(rgb: Uint8Array, i: number) {
  return (
    0.2126 * linear(Number(rgb[i])) +
    0.7152 * linear(Number(rgb[i + 1])) +
    0.0722 * linear(Number(rgb[i + 2]))
  );
}
function fit(samples: Sample[], direction: Vec, power: number) {
  const [x, y, z] = direction,
    [hx, hy, hz] = unit(x, y, z + 1);
  // Normal equations for nonnegative ambient, diffuse and specular gains.
  let aa = 0,
    ab = 0,
    ac = 0,
    bb = 0,
    bc = 0,
    cc = 0,
    av = 0,
    bv = 0,
    cv = 0,
    vv = 0;
  for (const {
    n: [nx, ny, nz],
    a,
    value: v,
  } of samples) {
    const b = a * Math.max(0, nx * x + ny * y + nz * z);
    const c = power ? Math.max(0, nx * hx + ny * hy + nz * hz) ** power : 0;
    aa += a * a;
    ab += a * b;
    ac += a * c;
    bb += b * b;
    bc += b * c;
    cc += c * c;
    av += a * v;
    bv += b * v;
    cv += c * v;
    vv += v * v;
  }
  let error = vv,
    ambient = 0,
    diffuse = 0,
    specular = 0;
  function candidate(u: number, v: number, w: number) {
    if (!(u >= 0 && v >= 0 && w >= 0 && Number.isFinite(u + v + w))) return;
    const residual =
      vv -
      2 * (u * av + v * bv + w * cv) +
      u * u * aa +
      v * v * bb +
      w * w * cc +
      2 * (u * v * ab + u * w * ac + v * w * bc);
    if (residual < error) {
      error = Math.max(0, residual);
      ambient = u;
      diffuse = v;
      specular = w;
    }
  }
  // Enumerate the faces of the positive octant, including diffuse-only.
  candidate(av / aa, 0, 0);
  candidate(0, bv / bb, 0);
  candidate(0, 0, cv / cc);
  const d = aa * bb - ab * ab,
    e = aa * cc - ac * ac,
    f = bb * cc - bc * bc;
  if (d > 1e-9 * aa * bb)
    candidate((av * bb - bv * ab) / d, (bv * aa - av * ab) / d, 0);
  if (e > 1e-9 * aa * cc)
    candidate((av * cc - cv * ac) / e, 0, (cv * aa - av * ac) / e);
  if (f > 1e-9 * bb * cc)
    candidate(0, (bv * cc - cv * bc) / f, (cv * bb - bv * bc) / f);
  const g = ac * bc - ab * cc,
    h = ab * bc - ac * bb,
    j = ab * ac - aa * bc;
  const det = aa * f + ab * g + ac * h;
  if (det > 1e-9 * aa * bb * cc)
    candidate(
      (f * av + g * bv + h * cv) / det,
      (g * av + e * bv + j * cv) / det,
      (h * av + j * bv + d * cv) / det,
    );
  return {
    direction,
    ambient,
    diffuse,
    specular,
    error: error / samples.length,
  };
}
function solve(samples: Sample[], power: number) {
  let best = fit(samples, [0, 0, 1], power);
  function tryAt(n: Vec) {
    const result = fit(samples, n, power);
    if (result.error < best.error) best = result;
  }
  for (let i = 0; i < 128; i++) {
    const z = (i + 0.5) / 128,
      r = Math.sqrt(1 - z * z),
      theta = i * 2.399963229728653;
    tryAt([r * Math.cos(theta), r * Math.sin(theta), z]);
  }
  for (let step = 0.16; step > 0.0004; step *= 0.5) {
    const [x, y, z] = best.direction;
    for (const dx of [-step, 0, step])
      for (const dy of [-step, 0, step])
        for (const dz of [-step, 0, step]) {
          if (z + dz >= 0) tryAt(unit(x + dx, y + dy, z + dz));
        }
  }
  return best;
}

export async function lighting(
  paths: string[],
  png: (file: string) => Promise<Picture>,
) {
  let width = 0,
    height = 0;
  async function read(file: string) {
    const image = await png(file);
    if (width && (width !== image.width || height !== image.height))
      throw Error("All lighting maps need the same dimensions");
    width = image.width;
    height = image.height;
    return swatch(image, 32).rgb;
  }
  const normal = await read(String(paths[0])),
    albedo = await read(String(paths[1]));
  const refs: { file: string; samples: Sample[]; capture: Capture }[] = [];
  for (const file of paths.slice(2)) {
    const image = await read(file);
    const samples: Sample[] = [];
    const capture: Capture = {
      gridSamples: normal.length / 3,
      clipped: 0,
      darkAlbedo: 0,
      invalidNormals: 0,
      nearBlack: 0,
    };
    let xx = 0,
      yy = 0,
      xy = 0,
      xz = 0,
      yz = 0,
      zz = 0;
    for (let i = 0; i < normal.length; i += 3) {
      if (image[i] === 255 || image[i + 1] === 255 || image[i + 2] === 255) {
        capture.clipped++;
        continue;
      }
      const a = luminance(albedo, i);
      const raw = (k: number) => Number(normal[i + k]) / 127.5 - 1;
      if (a < 0.001) {
        capture.darkAlbedo++;
        continue;
      }
      if (
        raw(2) < 0 ||
        Math.abs(Math.hypot(raw(0), raw(1), raw(2)) - 1) > 0.03
      ) {
        capture.invalidNormals++;
        continue;
      }
      if (
        Number(image[i]) <= 5 &&
        Number(image[i + 1]) <= 5 &&
        Number(image[i + 2]) <= 5
      )
        capture.nearBlack++;
      const n = unit(raw(0), raw(1), raw(2)),
        [x, y, z] = n;
      xx += x * x;
      yy += y * y;
      zz += z * z;
      xy += x * y;
      xz += x * z;
      yz += y * z;
      samples.push({ n, a, value: luminance(image, i) });
    }
    const det =
      xx * (yy * zz - yz * yz) +
      xy * (xz * yz - xy * zz) +
      xz * (xy * yz - xz * yy);
    if (samples.length < 32 || det < 1e-6 * samples.length ** 3)
      throw Error(
        "Need 32 or more unclipped samples with normals varying along both axes in " +
          file +
          ` (usable ${samples.length}/${capture.gridSamples}, clipped ${capture.clipped}, dark albedo ${capture.darkAlbedo}, invalid normals ${capture.invalidNormals})`,
      );
    refs.push({ file, samples, capture });
  }
  const trials = [0, 4, 8, 16, 32, 64, 128, 256].map((power) => {
    const fits = refs.map((r) => solve(r.samples, power));
    return {
      power,
      fits,
      error: fits.reduce((a, f) => a + f.error, 0) / fits.length,
    };
  });
  const matte = trials[0];
  if (!matte) throw Error("Missing diffuse baseline");
  const best = trials.reduce((a, b) => (a.error <= b.error ? a : b));
  // Do not report a highlight for a marginal improvement near quantization noise.
  const chosen =
    matte.error - best.error > Math.max(1e-6, 0.02 * matte.error)
      ? best
      : matte;
  return {
    model: "Blinn-Phong",
    exponent: chosen.power || null,
    diffuseOnlyRmse: Math.sqrt(matte.error),
    rmse: Math.sqrt(chosen.error),
    lights: refs.map(({ file, samples, capture }, i) => {
      const result = chosen.fits[i];
      if (!result) throw Error("Missing light fit for " + file);
      const { direction, ambient, diffuse, specular, error } = result;
      return {
        file,
        samples: samples.length,
        capture: diagnostics(samples, capture, error),
        direction: diffuse + specular > 0.001 ? direction : null,
        ambient,
        diffuse,
        specular,
        rmse: Math.sqrt(error),
      };
    }),
  };
}
