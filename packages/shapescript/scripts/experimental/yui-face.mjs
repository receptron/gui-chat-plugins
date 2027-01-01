import { depthOffset, portraitSlope } from "./yui-head.mjs";
import { tones } from "./yui-tones.mjs";
import { fitDepth } from "./yui-depth.mjs";
import * as T from "three";
const { abs, sqrt, exp, sin, cos, PI, max, min } = Math;
const bell = (x, y = 0) => exp(-x * x - y * y);
const color = (c) => new T.Color(c);
// y, half width, front plane, rear depth in portrait units.
const rings = [
  [-97.9, 0.12, 62, -61.8],
  [-97, 9.602, 73, -46],
  [-94, 19.137, 81, -32],
  [-89, 28.806, 85, -14],
  [-83, 36.875, 86.8, -1],
  [-77, 43.11, 87, 10],
  [-68, 50.479, 87.4, 26],
  [-56, 56.251, 89, 43],
  [-40, 60.201, 88, 66],
  [-22, 62.203, 86, 80],
  [0, 63, 83, 94],
  [23, 64, 86, 96],
  [46, 62, 80, 88],
  [65, 57, 67, 75],
  [86, 40, 48, 55],
  [100, 18, 23, 30],
  [104, 0.1, -5, 5.2],
];
function section(y) {
  let i = 0;
  while (i < rings.length - 2 && rings[i + 1][0] < y) i++;
  const a = rings[max(0, i - 1)],
    b = rings[i],
    c = rings[i + 1],
    d = rings[min(i + 2, rings.length - 1)];
  const t = (y - b[0]) / (c[0] - b[0]);
  // Scale each tangent by its actual ring spacing to avoid shading bands at the jaw.
  return b.map(
    (v, k) =>
      v +
      (c[k] - v) * t * t * (3 - 2 * t) +
      t *
        (1 - t) *
        (((c[k] - a[k]) * (1 - t) * (c[0] - b[0])) / (c[0] - a[0]) -
          ((d[k] - v) * t * (c[0] - b[0])) / (d[0] - b[0])),
  );
}
function sculpt(x, y) {
  const a = abs(x);
  return (
    8.1 * bell(x / 7.8, (y + 22) / 22) -
    1.65 * bell(x / 9, (y + 11) / 9) +
    12.0 * bell(x / 9.8, (y + 31) / 8.8) +
    4.5 * bell((a - 8.6) / 3.75, (y + 36.4) / 5.4) -
    1.33 * bell((a - 6) / 2.8, (y + 39.8) / 1.65) +
    0.75 * bell((a - 4) / 2.7, (y + 47) / 6) -
    6.3 * bell((a - 29) / 21, (y - 1) / 11) +
    2.5 * bell((a - 32) / 24, (y - 16) / 9) +
    4.95 * bell((a - 36) / 23, (y + 22) / 24) +
    0.39 * bell((a - 46) / 15, (y + 17) / 16) +
    4.35 * bell(x / 22, (y + 57) / 14) +
    1.1 * bell(x / 13, (y + 68) / 3.2) -
    2.5 * bell(x / 10, (y + 61) / 2.65) -
    1.25 * bell(x / 15, (y + 72) / 5) -
    1.17 * bell((a - 21.5) / 5, (y + 58) / 4)
  );
}
const correction = new URLSearchParams(globalThis.location?.search).has(
  "sculptOnly",
)
  ? () => 0
  : fitDepth((x, y) => {
      const [, w, f, r] = section(y);
      const u = Math.min(0.85, abs(x) / w);
      return f + (f + r) * 0.5 * (sqrt(1 - u * u) - 1) + sculpt(x, y);
    });
function relief(x, y) {
  const blend =
    0.68 *
    (1 - 0.58 * bell(x / 5, (y + 35) / 16)) *
    T.MathUtils.smoothstep(y, -88, -64) *
    T.MathUtils.smoothstep(56 - abs(x), 0, 18) *
    T.MathUtils.smoothstep(34 - y, 0, 22);
  return sculpt(x, y) + blend * correction(x, y);
}
function front(x, y) {
  const [, w, f, r] = section(y);
  return (
    (f - r) / 2 + ((f + r) / 2) * sqrt(max(0, 1 - (x / w) ** 2)) + relief(x, y)
  );
}
// Only the rest pose sets the pigment. Sampling in deformed coordinates
// would make the complexion slide as the eyelids move.
const toneGrid = atob(tones);
// The frontal pigment fit contains lighting near the silhouette. Fade it
// over the outer cheek and jaw in rest space, clear of lids and lip corners.
function cheekWeight(x, y) {
  const edge = T.MathUtils.smoothstep(abs(x), 32, 50);
  const jaw =
    T.MathUtils.smoothstep(-y, 36, 63) * T.MathUtils.smoothstep(abs(x), 27, 37);
  return (edge + jaw * (1 - edge)) * T.MathUtils.smoothstep(-y, 9, 26);
}
function gain(x, y, z, channel) {
  const u = (52 + x * cos(0.05) + z * sin(0.05) - 0.5) / 4,
    v = (28 - y) / 4;
  if (u < 0 || v < 0 || u >= 28 || v >= 30 || z < 19) return 1;
  const a = Math.floor(u),
    b = Math.floor(v),
    s = u - a,
    t = v - b;
  const k = (29 * b + a) * 3 + channel;
  const sample = (offset) => toneGrid.charCodeAt(k + offset) - 128;
  const value =
    (1 - t) * ((1 - s) * sample(0) + s * sample(3)) +
    t * ((1 - s) * sample(87) + s * sample(90));
  const fade = T.MathUtils.smoothstep(Math.min(u, v, 28 - u, 30 - v), 0, 3);
  // The frontal calibration folds the jaw shadow into the measured pigment.
  // Suppress this ghost shadow where the surface turns away from the camera.
  const oblique =
    T.MathUtils.smoothstep(-y, 44, 74) *
    (1 - T.MathUtils.smoothstep(z, 44, 79));
  return exp(
    0.0108 *
      (1 - oblique) *
      value *
      fade *
      (1 - cheekWeight(x, y)) *
      T.MathUtils.smoothstep(z, 19, 65),
  );
}
// The reference camera has 0.05 radians of yaw. Recede along that
// viewing axis, preserving frontal registration across skin and lip patches.
// The commissures wrap farther around the dental arch than the lip centre.
function profileDepth(x, y, z) {
  if (y >= -2 || z <= -8) return 0;
  const envelope =
    T.MathUtils.smoothstep(z, -8, 52) * T.MathUtils.smoothstep(-y, 2, 4);
  const midface =
    5 * T.MathUtils.smoothstep(-y, 3, 34) +
    3 * T.MathUtils.smoothstep(-y, 26, 53);
  const chin =
    0.78 * T.MathUtils.smoothstep(-y, 59, 86) +
    1.3 * T.MathUtils.smoothstep(-y, 68, 87) +
    0.34 * bell(x / 16, (y + 74) / 5.5);
  const nose = 1.78 * bell(x / 10, (y + 32) / 11);
  const mouth =
    0.42 * bell(x / 15, (y + 55) / 6) +
    2.6 * bell((abs(x) - 22) / 20, (y + 58) / 22);
  return 1.15 * envelope * (midface + chin + nose + mouth);
}
// The eyelids have their own patches ending on the 201-column skin grid.
// Keep their shared boundary fixed for both stages of cheek deformation.
function orbitalFade(column, row, falloff) {
  const lateral = max(0, abs(column - 100) - 29);
  const below = max(0, 58 - row);
  return T.MathUtils.smoothstep(Math.hypot(lateral, below), 0, falloff);
}

// Fair the actual skin before computing normals. A separable tent filter
// follows the skin grid, so it cannot bridge the mouth or sample the ears.
// Read the entire horizontal pass before blending back to avoid pose drift.
function smoothSmile(positions, scratch, stride, strength) {
  const across = 12,
    vertical = 12;
  // Lower rings of the 201 x 146 skin, plus a halo for the second pass.
  const rows = min(93, positions.length / (3 * stride) - vertical);
  function filtered(data, k, step, radius) {
    let sum = 0;
    for (let d = -radius; d <= radius; d++)
      sum += (radius + 1 - abs(d)) * data[k + d * step];
    return sum / (radius + 1) ** 2;
  }
  for (let j = 0; j < rows + vertical; j++) {
    for (let i = across; i < stride - across; i++) {
      const k = (j * stride + i) * 3;
      for (let c = k; c < k + 3; c++)
        scratch[c] = filtered(positions, c, 3, across);
    }
  }
  // Keep the chin pole fixed and fade out before the eyelids and lip seam.
  for (let j = 1; j < rows; j++) {
    const radius = min(j, vertical);
    for (let i = across; i < stride - across; i++) {
      const k = (j * stride + i) * 3;
      const x = abs(positions[k]),
        down = -positions[k + 1],
        z = positions[k + 2];
      const cheek = T.MathUtils.smoothstep(x, 32, 52);
      const chin = T.MathUtils.smoothstep(down, 78, 94);
      const weight =
        orbitalFade(i, j, 10) *
        strength *
        T.MathUtils.smoothstep(down, 17, 39) *
        T.MathUtils.smoothstep(z, -60, -6) *
        max(cheek, chin);
      if (!weight) continue;
      for (let c = k; c < k + 3; c++)
        positions[c] +=
          weight * (filtered(scratch, c, 3 * stride, radius) - positions[c]);
    }
  }
}

function shapeJaw(pos, joy, rounded) {
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k) - 1,
      y = pos.getY(k),
      z = pos.getZ(k);

    // Round the lateral cheek toward an ellipsoid. Limit vertical and depth
    // corrections so the jaw still opens independently of the cheek pad.
    const side =
      orbitalFade(k % 201, Math.floor(k / 201), 13) *
      joy *
      0.85 *
      T.MathUtils.smoothstep(Math.abs(x), 33, 55) *
      T.MathUtils.smoothstep(z, -65, 0) *
      (1 - T.MathUtils.smoothstep(z, 33, 60)) *
      T.MathUtils.smoothstep(-y, -33, 15) *
      (1 - T.MathUtils.smoothstep(-y, 42, 89));
    const dx = pos.getX(k) - 7,
      dy = y + 22,
      dz = z - 25;
    const scale =
      side * (1 / max(0.55, Math.hypot(dx / 64, dy / 88, dz / 70)) - 1);
    pos.setXYZ(
      k,
      pos.getX(k) + scale * dx,
      y + 0.4 * scale * dy,
      z + 0.25 * scale * dz,
    );
    // Blend the lowest rings toward a rounded chin with a single smooth pole.
    const radiusSquared = (x / 40) ** 2 + ((z - 55) / 28.8) ** 2;
    const floor = -111.5 + 11.5 * radiusSquared;
    const mix =
      joy *
      (1 - T.MathUtils.smoothstep(radiusSquared, 0.13, 1.39)) *
      T.MathUtils.smoothstep(-y, 84, 104);
    pos.setY(k, pos.getY(k) + mix * (floor - y));
    if (rounded) {
      // Give the chin a wide, continuous underside and carry the cheek
      // volume toward the jaw angle as the jaw drops.
      const drop =
        joy *
        T.MathUtils.smoothstep(-y, 56, 104) *
        T.MathUtils.smoothstep(z, -24, 38);
      const lower = pos.getY(k);
      const basin = -106.8 + 0.007 * (x - 9) ** 2 + 0.012 * (z - 54) ** 2;
      const pad = drop * (1 - T.MathUtils.smoothstep(Math.abs(x - 8), 20, 51));
      pos.setY(
        k,
        lower +
          pad *
            0.37 *
            (basin - lower) *
            T.MathUtils.smoothstep(-lower, 89, 109) -
          drop * 1.8 * bell((x + 30) / 27),
      );
      pos.setX(k, pos.getX(k) + drop * (6.25 - 4.85 * bell((x - 34) / 22)));
    }
  }
}

// Filter cheek and jaw normals across adjacent meridians. Uneven
// cross-section spacing can cause bands under grazing illumination.
// Never feed smoothed values into later rows or change the silhouette.
function softenJaw(geo, columns) {
  const normal = geo.getAttribute("normal");
  const position = geo.getAttribute("position");
  const direction = new T.Vector3(),
    sample = new T.Vector3();
  // Include the five rows sampled above the cheek.
  const last = Math.min(normal.count, 64 * columns);
  const source = normal.array.slice(0, last * 3);
  for (let k = columns; k < last - 5 * columns; k++) {
    const y = position.getY(k),
      z = position.getZ(k);
    const strength =
      T.MathUtils.smoothstep(-y, 27, 58) *
      T.MathUtils.smoothstep(y, -99, -90) *
      T.MathUtils.smoothstep(z, -22, 14) *
      (1 - T.MathUtils.smoothstep(z, 62, 81));
    if (!strength) continue;
    // Exclude both the sculpted expression lines around the mouth
    // and the seam at the back of the head.
    const side = T.MathUtils.smoothstep(abs(position.getX(k)), 22, 40);
    if (k % columns < 3 || k % columns >= columns - 3) continue;
    direction.set(0, 0, 0);
    for (let j = -Math.min(5, Math.floor(k / columns)); j <= 5; j++) {
      for (let i = -3; i <= 3; i++) {
        sample.fromArray(source, (k + j * columns + i) * 3);
        direction.addScaledVector(sample, (6 - abs(j)) * (4 - abs(i)));
      }
    }
    sample
      .fromArray(source, 3 * k)
      .lerp(
        direction.normalize(),
        strength *
          T.MathUtils.lerp(T.MathUtils.smoothstep(-y, 51, 72), 1, side),
      )
      .normalize();
    normal.setXYZ(k, sample.x, sample.y, sample.z);
  }
}
// Adjust the orbital rim and lower profile in the same reference frame
// for skin, lids, cornea, lashes and lips. Fade out before the ear.
function facialDepth(x, y, z) {
  const { smoothstep } = T.MathUtils;
  // Ease the temporal rim back from the lateral edge of the cornea.
  const orbital =
    smoothstep(abs(x), 30, 49) *
    smoothstep(z, 12, 50) *
    smoothstep(y, -43, -10) *
    smoothstep(41 - y, 0, 30);
  const lower =
    smoothstep(z, 45, 78) *
    (1.35 * bell(x / 21, (y + 83) / 9) - 0.55 * bell(x / 22, (y + 60) / 10));
  // Roll the chin pad back under the lower lip, keeping the lip seal in place.
  const pad = smoothstep(z, 29, 65) * bell(x / 30, (y + 87) / 10);
  const noseTip =
    smoothstep(z, 53, 78) *
    (1.78 * bell(x / 10, (y + 32) / 11) - 2.65 * bell(x / 8, (y + 31) / 6));
  return (
    smoothstep(z, 28, 62) *
      (-0.28 * bell(x / 13, (y + 31) / 9) -
        0.62 * bell(x / 12, (y + 56) / 5.5) -
        0.42 * bell(x / 15, (y + 65) / 4.5) +
        2.45 * bell(x / 24, (y + 86) / 14) -
        4.12 * bell((abs(x) - 23) / 12, (y + 59) / 10) -
        6.2 * bell(x / 20, (y + 4) / 26) -
        2.28 * bell(x / 31, (y - 17) / 19) +
        0.58 * bell(x / 20, (y + 25) / 8) +
        1.57 * bell(x / 14, (y + 36) / 5.5)) +
    // Round the nasal base, then separate the two lip peaks from the chin pad.
    smoothstep(z, 30, 63) *
      (0.52 *
        (0.77 * bell(x / 10, (y + 28) / 4.7) -
          0.12 * bell(x / 10, (y + 34) / 3.6) +
          2.7 * bell(x / 10, (y + 39) / 4.6) +
          6.5 * bell((abs(x) - 10) / 4.8, (y + 37) / 6) -
          3.6 * bell((abs(x) - 14) / 3, (y + 38) / 6)) +
        0.8 * bell(x / 12, (y + 55) / 5) -
        0.42 * bell(x / 14, (y + 64) / 4) +
        1.34 * bell(x / 24, (y + 87) / 8) -
        0.48 * bell(x / 18, (y + 80) / 7) +
        2.95 * bell(x / 21, (y + 97) / 5.7) -
        1.4 * bell((abs(x) - 21) / 10, (y + 58) / 10)) +
    0.92 * noseTip +
    0.95 * orbital +
    lower -
    1.55 * pad +
    1.6 * smoothstep(z, 30, 73) * bell(x / 35, (y - 30) / 18) +
    smoothstep(-y, 5, 16) *
      (1.65 * smoothstep(z, 22, 53) * bell((abs(x) - 37) / 17, (y + 37) / 16) -
        4.8 * smoothstep(z, 18, 49) * bell((abs(x) - 44) / 17, (y + 17) / 14))
  );
}
// Both the exposed cap and the surrounding socket use the same sphere.
// These dimensions are in portrait units, fitted to the stylized aperture.
const eyeRadius = 26,
  eyePeak = 77,
  // Moving the center inward while rotating the resting iris outward
  // exposes more of its rim in profile at the same frontal registration.
  irisShift = 8.4;
const eyeX = (side) => side * (29.81 - irisShift) - (side < 0 ? 1.82 : 1.69);
const eyeY = (side) => 1.74 + side * 0.86;
function sphereDepth(dx, dy) {
  return eyePeak - eyeRadius + sqrt(max(0, eyeRadius ** 2 - dx ** 2 - dy ** 2));
}
function socketDepth(x, y, z) {
  const side = Math.sign(x);
  const dz = facialDepth(x, y, z);
  if (z <= 48 || abs(y) > 20 || abs(x) <= 11 || abs(x) >= 49) return dz;
  const dx = x - eyeX(side),
    dy = y - eyeY(side);
  const { smoothstep } = T.MathUtils;
  const w =
    smoothstep(abs(x), 11, 21) *
    smoothstep(z, 48, 64) *
    (1 - smoothstep(abs(dx), 11, 19)) *
    (1 - smoothstep(abs(dy), 7, 17));
  // Preserve the raised lash line and fade into the brow and cheek.
  return w > 0
    ? T.MathUtils.lerp(dz, sphereDepth(dx, dy) - 1 - front(x, y), 0.88 * w)
    : dz;
}
function grid(
  parent,
  nu,
  nv,
  material,
  fn,
  dynamic = false,
  omit,
  deform,
  smoothJaw = false,
  { globe = false, margin } = {},
) {
  const geo = new T.BufferGeometry(),
    idx = [];
  const pos = new T.Float32BufferAttribute(
    new Float32Array((nu + 1) * (nv + 1) * 3),
    3,
  );
  const tint = pos.clone();
  geo.setAttribute("position", pos);
  geo.setAttribute("color", tint);
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      if (omit?.(i, j)) continue;
      const a = i + j * (nu + 1),
        b = a + nu + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  geo.setIndex(idx);
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      roughness: 0.67,
      ...material,
    }),
  );
  if (globe) mesh.name = "YuiGlobe";
  if (margin) mesh.name = "YuiLidMargin";
  mesh.userData.diffuseSkin = !material.userData?.eye;
  parent.add(mesh);
  const uv = material.map
    ? new T.Float32BufferAttribute(new Float32Array(pos.count * 2), 2)
    : null;
  if (uv) geo.setAttribute("uv", uv);
  const gains =
    material.map &&
    !new URLSearchParams(globalThis.location?.search).has("untinted")
      ? new Float32Array(pos.count * 3)
      : null;
  const restNormals = smoothJaw ? new Float32Array(pos.count * 3) : null;
  const cheekBuffer = smoothJaw ? new Float32Array(pos.array.length) : null;
  let calibrated = false;
  function update(squint = 0, joy = 0) {
    for (let j = 0, k = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++, k++) {
        const [x, y, z, c] = fn(i / nu, j / nv);
        if (globe) {
          pos.setXYZ(k, x, y, z);
          tint.setXYZ(k, c.r, c.g, c.b);
          continue;
        }
        // The jaw sits slightly to the right below the cheekbones.
        const jaw =
          T.MathUtils.smoothstep(-y, 22, 73) *
          T.MathUtils.smoothstep(abs(x), 14, 42);
        // Taper the chin below the lip without changing the depth of the mouth.
        const taper = T.MathUtils.smoothstep(-y, 70, 99);
        const lateral =
          x * (1 - 0.073 * taper) + jaw * (2.05 - 0.2 * Math.sign(x));
        const shift = profileDepth(x, y, z);
        const px = lateral + shift * portraitSlope;
        if (deform) deform(pos, k, px, y, z - shift);
        else pos.setXYZ(k, px, y, z - shift);
        uv?.setXY(k, 0.5 + x / 160, 0.5 + y / 210);
        if (gains) {
          const i = k * 3;
          if (!calibrated)
            for (let n = 0; n < 3; n++)
              gains[i + n] = gain(pos.getX(k), y, z, n);
          // The calibrated pigment contains the open eye shadow.
          // Fade that imprint on closure and the baked shadow on the moving chin.
          const release = squint
            ? squint *
              max(
                T.MathUtils.smoothstep(abs(x), 21, 43) *
                  T.MathUtils.smoothstep(-y, 0, 18),
                0.88 * bell((abs(x) - 27) / 24, (y - 8) / 15),
                T.MathUtils.smoothstep(-y, 77, 90),
              )
            : 0;
          tint.setXYZ(
            k,
            c.r * T.MathUtils.lerp(gains[i], 1, release),
            c.g * T.MathUtils.lerp(gains[i + 1], 1, release),
            c.b * T.MathUtils.lerp(gains[i + 2], 1, release),
          );
        } else tint.setXYZ(k, c.r, c.g, c.b);
        const dz = depthOffset(pos.getY(k), pos.getZ(k));
        pos.setX(k, pos.getX(k) - dz * portraitSlope);
        pos.setZ(k, pos.getZ(k) + dz);
      }

    if (cheekBuffer && joy) {
      smoothSmile(pos.array, cheekBuffer, nu + 1, joy);
      shapeJaw(pos, joy, material.userData?.rounded);
    }
    calibrated = true;
    pos.needsUpdate = tint.needsUpdate = true;
    if (uv) uv.needsUpdate = true;
    if (!margin) geo.computeVertexNormals();
    if (smoothJaw) softenJaw(geo, nu + 1);
    if (!globe) {
      // Retain the portrait's sculpted shading normals. Moving the orbital
      // rim before computing normals introduces a bright band at the temples.
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k),
          z = pos.getZ(k);
        const dz = socketDepth(x, pos.getY(k), z);
        pos.setX(k, x - dz * portraitSlope);
        pos.setZ(k, z + dz);
      }
    }
    // Bridge the final lid rim to exactly the same samples as the cap.
    if (margin) {
      for (let i = 0; i <= nu; i++) {
        const [x, y, z] = margin(i / nu);
        for (let j = 1; j <= nv; j++) {
          const k = j * (nu + 1) + i;
          const mix = (a, b) => T.MathUtils.lerp(a, b, j / nv);
          pos.setXYZ(
            k,
            mix(pos.getX(i), x),
            mix(pos.getY(i), y),
            mix(pos.getZ(i), z),
          );
        }
      }
      geo.computeVertexNormals();
    }
    // A closed eyelid drapes over the globe. Blend its lighting normal
    // into the brow pad across both sides of the socket seam.
    if (uv && squint) {
      const normals = geo.attributes.normal;
      const n = new T.Vector3(),
        dome = new T.Vector3();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i);
        if (y < -17 || y > 34 || pos.getZ(i) < 40) continue;
        const blend =
          0.74 *
          squint *
          bell((abs(x) - 24) / 23, (y - 8) / 13) *
          T.MathUtils.smoothstep(pos.getZ(i), 40, 57);
        n.fromBufferAttribute(normals, i);
        dome.set(x / 79, (y - 5) / 96, 1).normalize();
        if (n.dot(dome) < 0) dome.negate();
        n.lerp(dome, blend).normalize();
        normals.setXYZ(i, n.x, n.y, n.z);
      }
      normals.needsUpdate = true;
    }
    // Preserve the portrait projection while recessing the eyes relative to
    // the bridge. Translate the spherical cap and its shared rim rigidly.
    const setback = 3;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const { smoothstep } = T.MathUtils;
      if (globe || (margin && i > nu)) {
        pos.setXYZ(i, x + setback * portraitSlope, y, z - setback);
        continue;
      }
      const brow = smoothstep(y, 13, 26);
      const orbital =
        smoothstep(z, 6, 40) *
        smoothstep(abs(x), 2, 13) *
        smoothstep(y, -41, -10) *
        (1 - brow);
      const bridge =
        (1 - smoothstep(abs(x), 4, 13)) *
        smoothstep(z, 25, 60) *
        (3.1 * bell((y - 7) / 16) + 3.8 * bell((y + 16) / 14));
      const arch =
        brow * bell((y - 22) / 24) * smoothstep(z, 31, 62) * bell(x / 37);
      const side = 1 - smoothstep(abs(x), 30, 54);
      const nose =
        bell((abs(x) - 8) / 3.8, (y + 37) / 4) * smoothstep(z, 50, 79);
      const dz =
        -setback * orbital +
        bridge +
        0.42 * arch +
        (3 + 1.3 * bell((y + 52) / 6) - 0.8 * bell((y + 37) / 5)) *
          side *
          smoothstep(z, 35, 82) *
          smoothstep(-y, 11, 31) *
          (1 - smoothstep(-y, 87, 116)) +
        0.7 * nose +
        smoothstep(z, 48, 79) *
          (1.876 * bell(x / 9, (y + 29) / 6) +
            1.039 * bell(x / 10, (y + 19) / 10) -
            0.884 * bell(x / 24, (y - 23) / 14) +
            1.742 * bell((abs(x) - 36) / 18, (y + 37) / 21));
      pos.setXYZ(i, x - dz * portraitSlope, y, z + dz);
    }
    if (restNormals) {
      const n = geo.attributes.normal;
      restNormals.set(n.array);
      geo.computeVertexNormals();
      const m = new T.Vector3(),
        direct = new T.Vector3();
      for (let i = 0; i < n.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const weight =
          T.MathUtils.smoothstep(z, 24, 60) *
          T.MathUtils.smoothstep(-y, 16, 29) *
          (0.198 * bell((abs(x) - 10) / 9, (y + 37) / 8) +
            0.321 * bell((abs(x) - 31) / 23, (y + 68) / 28));
        m.fromArray(restNormals, 3 * i)
          .lerp(direct.fromBufferAttribute(n, i), weight)
          .normalize();
        // Ease shading normals toward the broad cheek and chin forms while
        // preserving the relief of the eyelids, lips and nose.
        if (joy) {
          const { smoothstep } = T.MathUtils;
          const cheek =
            joy *
            0.85 *
            smoothstep(abs(x), 26, 51) *
            smoothstep(-y, -24, 20) *
            smoothstep(z, -48, 1) *
            (1 - smoothstep(z, 38, 75)) *
            (1 - smoothstep(-y, 65, 100));
          direct
            .set((x - 7) / 4096, (y + 20) / 8100, (z - 23) / 4900)
            .normalize();
          m.lerp(direct, cheek).normalize();
          const chin =
            joy * 0.76 * smoothstep(-y, 77, 102) * smoothstep(z, 10, 39);
          direct
            .set((x - 1) / 1764, (y + 86) / 625, (z - 52) / 729)
            .normalize();
          m.lerp(direct, chin).normalize();
        }
        n.setXYZ(i, m.x, m.y, m.z);
      }
    }
    geo.computeBoundingSphere();
  }
  if (!dynamic) update();
  update.mesh = mesh;
  return update;
}
// Pigment on the skin rather than tiny protruding spheres. Keep the same
// mottling between views, expressions and GLB export.
function pigment(contrast = 1) {
  const n = 384,
    data = new Uint8ClampedArray(n * n * 4);
  let seed = 7347;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < n * n; i++) {
    const y = (Math.floor(i / n) / n - 0.5) * 210;
    const grain = (random() + random() - 1) * (9.9 + 15 * bell((y + 16) / 30));
    data.set([247 + grain, 245 + grain, 244 + grain, 255], 4 * i);
  }
  for (let i = 0; i < 410; i++) {
    const x = (i % 2 ? 1 : -1) * (random() * 53),
      y = -8 - random() * 23 - abs(x) * 0.18;
    const cx = n * (0.5 + x / 160),
      cy = n * (0.5 + y / 210);
    const r = 0.56 + random() ** 2 * 1.65,
      f = (0.06 + 0.29 * random() ** 3) * bell((y + 21) / 17);
    for (let a = Math.floor(cx) - 5; a <= cx + 5; a++)
      for (let b = Math.floor(cy) - 5; b <= cy + 5; b++) {
        const depth = contrast * f * bell((a - cx) / r, (b - cy) / r);
        for (let k = 0; k < 3; k++)
          data[(a + n * b) * 4 + k] *= 1 - depth * (k === 0 ? 0.71 : 1.36);
      }
  }
  const t = new T.DataTexture(new Uint8Array(data.buffer), n, n);
  t.generateMipmaps = true;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
// Cubic interpolation of artist landmarks in head space. Each row holds
// horizontal position followed by the heights of the corresponding curves.
function contour(rows, u) {
  const a = u * (rows.length - 1),
    i = Math.min(rows.length - 2, Math.floor(a)),
    t = a - i;
  const b = rows[i],
    c = rows[i + 1],
    prev = rows[max(0, i - 1)],
    next = rows[min(rows.length - 1, i + 2)];
  return b.map(
    (v, k) =>
      v +
      (c[k] - v) * t * t * (3 - 2 * t) +
      0.5 * t * (1 - t) * ((c[k] - prev[k]) * (1 - t) - (next[k] - v) * t),
  );
}
// Inner to outer canthus, lower rim, upper rim, lash thickness.
const lids = [
  [
    [17.45, -4.94, -4.94, 0.23],
    [20, -4.57, -1.89, 1.15],
    [22, -4.67, 1.6, 1.82],
    [25, -4.83, 4.07, 2.65],
    [28, -5.35, 5.4, 2.5],
    [32, -6.15, 6.68, 3.57],
    [36, -5.85, 6.6, 3.96],
    [40, -5.15, 5.21, 4.38],
    [43, -3.83, 4.34, 4.61],
    [45, -3.65, 1.8, 4.5],
    [47.79, -2.15, -2.15, 5.1],
  ],
  [
    [13.86, -4.34, -4.34, 0.2],
    [16.7, -3.25, 0.84, 1.53],
    [19, -3.14, 4.22, 1.96],
    [22, -3.62, 6.47, 2.51],
    [25, -3.81, 7.23, 3.85],
    [29, -3.93, 7.59, 4.08],
    [33, -3.81, 7.6, 3.95],
    [37, -3.18, 6.8, 4],
    [40, -1.26, 6.5, 3.46],
    [42.4, -0.15, 4.87, 3.1],
    [45, 2.39, 2.39, 3.1],
  ],
];
// Upper vermilion border, lip seal and lower vermilion border.
const lips = [
  [-21.5, -59.67, -59.67, -59.67],
  [-18, -59.16, -60.34, -62.94],
  [-14, -57.55, -61, -65.21],
  [-10, -56.2, -61.23, -68.0],
  [-5, -53.89, -61.28, -70.15],
  [0, -54.7, -61, -71.35],
  [5, -54.2, -60.97, -69.9],
  [10, -54.9, -59.75, -68.02],
  [15, -56.52, -59.0, -63.71],
  [19, -56.58, -57.8, -59.54],
  [23.7, -55.59, -55.59, -55.59],
];
export function addFace(head, eyes = null, topology = null) {
  const lidsForSkin = [],
    lipsForSkin = [];
  const skin = color(0xf1bb96),
    blush = color(0xe68673),
    shadow = color(0x944439),
    ink = color(0x251107);
  let balance = 0;
  function complexion(x, y) {
    const sgn = Math.sign(x);
    const a = abs(x);
    const [cx, cy] = sgn > 0 ? rightCorner : leftCorner;
    const squeeze = smile * max(blink, sgn > 0 ? wink : 0);
    // Short crease wrapping the lifted cheek, anchored to the moving corner.
    const crease = bell(
      (a - abs(cx) - 3.4 + 0.056 * (y - cy - 2) ** 2) / 2.1,
      (y - cy - 2) / 5.5,
    );
    const corner = bell((x - cx) / 3.3, (y - cy) / 3.1);
    const c = skin
      .clone()
      .lerp(
        blush,
        0.2 * bell((a - 13) / 6, (y + 57) / 3.8) +
          (0.39 + (topology ? 0.12 : 0.35) * squeeze) *
            bell((a - 36) / 22, (y + 24 - 4.1 * squeeze) / 18) +
          0.44 * bell(x / 13, (y + 34) / 9),
      )
      .lerp(
        shadow,
        (0.43 - 0.155 * squeeze) * bell((a - 28) / 21, (y - 8) / 9) +
          (0.41 + sgn * 0.08) *
            (1 - 0.77 * max(blink, sgn > 0 ? wink : 0)) *
            bell((a - 27) / 15, (y + 8.22) / 2.68) +
          (0.56 - 0.42 * squeeze) * corner +
          (topology ? 0.41 : 0.47) * squeeze * crease +
          (topology ? 0.42 : 0.23) *
            smile *
            open *
            bell((a - 26 + 0.7 * (y + 49)) / 4.6, (y + 49) / 10) +
          0.08 * squeeze * bell((a - 28) / 14, (y + 6) / 4) +
          0.13 * bell(x / 15, (y + 67) / 5) +
          0.29 * bell(x / 11, (y + 40) / 3.4),
      );
    const shade =
      1 -
      (0.67 - 0.36 * squeeze) * bell((x + 47) / 14, (y - 12) / 16) -
      (0.17 - 0.1 * squeeze) * bell((x + 30) / 17, (y - 13) / 5.7) -
      0.057 * bell((x - 30) / 16, (y - 13) / 5) -
      (0.22 - 0.13 * squeeze) * bell((x + 3) / 10, (y - 21) / 12) -
      0.02 * bell((x - 44) / 7, (y - 4) / 7) -
      (0.3 - 0.23 * smile) * corner -
      0.1 * squeeze * crease -
      0.045 * bell((a - 58) / 10, (y - 1) / 56) -
      0.05 * bell(x / 18, (y + 43) / 5) -
      0.025 * bell(x / 18, (y + 73) / 5) -
      (0.13 - 0.12 * squeeze) * bell(x / 19, (y + 93) / 7) -
      0.4 * bell((a - 12.4 + 0.076 * (y + 37) ** 2) / 1.65, (y + 37) / 5) +
      (0.24 + 0.45 * squeeze) * bell((x - 1) / 3, (y + 33) / 2.2) -
      0.16 * bell((x + 9) / 9, (y + 22) / 28) +
      0.18 * bell(x / 5, (y + 25) / 16) +
      0.26 * bell((x + 6) / 6, (y + 34) / 5) +
      0.16 * bell((x - 14) / 4, (y + 32) / 9) +
      0.16 * bell((x + 33) / 14, (y + 27) / 13) +
      (0.25 - 0.21 * squeeze) * bell((x - 48) / 14, (y + 23) / 28) -
      0.36 * bell((x + 54) / 7, (y + 6) / 22) -
      0.16 * bell((x - 4) / 8, (y + 43) / 4);
    c.multiplyScalar(
      (1 + squeeze * 0.02 * bell((x + 25) / 18, (y - 11) / 11)) *
        max(0.14, shade) *
        (1 + 0.012 * sin(x * 772 + y * 849)),
    );
    // Retain a continuous blush around the cheekbone as frontal lighting falls away.
    const cheekTone = skin
      .clone()
      .lerp(blush, 0.31 * bell((a - 38) / 27, (y + 26 - 4.1 * squeeze) / 23));
    // Shade the alar openings directly on the skin so the shadow follows
    // the cheek without a raised edge at grazing angles.
    if (y < -33 && y > -48 && a < 16) {
      const t = (a - 6.6) / 3.25;
      const rim =
        (topology ? 0.15 * squeeze : 0) +
        (sgn < 0 ? -40.1 : -39.84) +
        0.58 * t -
        1.08 * t * t;
      c.lerp(
        color(0x602213),
        min(
          1,
          2.3 * bell(t, (y - rim) / (topology ? 1.35 - 0.15 * squeeze : 1.35)),
        ),
      );
    }
    return c.lerp(cheekTone, 0.6 * cheekWeight(x, y));
  }
  // Cut both sockets from the head grid. The outer row of each orbital
  // patch lands exactly on the perimeter of the removed quads.
  const inner = 5,
    outer = 29,
    mid = 70,
    half = 12;
  const omitSocket = (i, j) => {
    const col = abs(i + 0.5 - 100);
    return col > inner && col < outer && abs(j + 0.5 - mid) < half;
  };
  let blink = 0,
    smile = 0,
    open = 0,
    wink = 0,
    gaze = 0,
    elevation = 0;
  // Use the same continuous displacement on the cheek grid, orbital
  // patches and lips so their shared boundaries stay welded.
  function deform(pos, k, x, y, z) {
    // Fill the hollow beneath the brow as the upper lid drapes over the eye.
    if (smile && blink && z > 32 && y > -7 && y < 35) {
      const lift =
        0.42 *
        smile *
        blink *
        T.MathUtils.smoothstep(z, 32, 60) *
        bell((abs(x) - 27) / 18, (y - 9) / 9) *
        T.MathUtils.smoothstep(y, -7, 2) *
        T.MathUtils.smoothstep(35 - y, 0, 9);
      z += lift;
    }
    if (z < 22 || y > 2 || !(smile || open || wink))
      return pos.setXYZ(k, x, y, z);
    const a = abs(x),
      frontWeight = T.MathUtils.smoothstep(z, 22, 58);
    const cheek =
      (smile + 0.25 * (x > 0 ? wink : 0)) *
      frontWeight *
      bell((a - 34) / 24, (y + 24) / 26) *
      T.MathUtils.smoothstep(-y, -2, 15);
    // Let the outer lower lid compress into the cheek on a closed smile.
    const squint = smile * max(blink, x > 0 ? wink : 0);
    const roll =
      squint *
      frontWeight *
      T.MathUtils.smoothstep(-y, -2, 9) *
      bell((a - 39) / 13, (y + 11) / 9);
    // Hinge the chin about the line between the jaw joints. Fade the
    // rotation through the cheek and leave the maxilla at rest.
    const angle =
      0.065 *
      open *
      T.MathUtils.smoothstep(z, 22, 60) *
      T.MathUtils.smoothstep(-y, 56, 97);
    const dy = (y + 24) * (cos(angle) - 1) - z * sin(angle);
    const dz = (y + 24) * sin(angle) + z * (cos(angle) - 1);
    const corners = smile * frontWeight * bell((a - 24) / 14, (y + 53) / 13);
    const fold = smile * frontWeight * bell((a - 29) / 5.5, (y + 53) / 6);
    // Preserve the fitted lip rim while spreading the cheek laterally.
    const padWeight = T.MathUtils.smoothstep(a, 28, 44);
    // Carry the moving muzzle as one volume, including the oral lining.
    // Ease into the nose and cheek pads without shifting the eye sockets.
    if (topology && smile && open) {
      const joy = smile * open * frontWeight;
      const muzzle =
        T.MathUtils.smoothstep(-y, 9, 48) *
        (1 - T.MathUtils.smoothstep(a, 27, 59));
      x += joy * muzzle * (6.6 + 0.52 * T.MathUtils.smoothstep(-y, 39, 56));
      y += joy * muzzle * (-1.45 + 0.019 * x) * bell((y + 61) / 19);
      z +=
        joy *
        (5.1 * bell((a - 39) / 16, (y + 41) / 21) -
          2.95 * bell((a - 28) / 9.2, (y + 54) / 12));
    }
    pos.setXYZ(
      k,
      x +
        Math.sign(x) *
          (1.21 * cheek +
            (4.1 - 2.8 * padWeight) *
              smile *
              open *
              frontWeight *
              bell((a - 33) / 15, (y + 72) / 24) +
            1.41 * smile * frontWeight * bell((a - 11) / 6, (y + 37) / 6)),
      y +
        (9.5 - 3.8 * padWeight) * cheek +
        0.76 * roll +
        dy +
        2.1 * corners +
        (topology ? 7.62 : 5.25) *
          smile *
          open *
          frontWeight *
          bell(x / 17, (y + 34) / 9),
      z +
        (6.4 - 3.65 * padWeight) * cheek +
        2.26 * smile * frontWeight * bell((a - 28) / 19, (y + 39) / 16) +
        0.44 * roll +
        dz -
        1.19 * fold -
        2.15 * corners,
    );
  }
  function patch(parent, nu, nv, material, fn, dynamic, omit) {
    return grid(parent, nu, nv, material, fn, dynamic, omit, deform);
  }
  let lastShape = "";
  let leftCorner = mouth(0),
    rightCorner = mouth(1);
  const earDepth = topology ? -8 : -11;
  const skinMaterial = {
    roughness: 0.52,
    map: pigment(topology ? 1.15 : 1),
    ...(topology ? { userData: { rounded: true } } : {}),
  };
  // Store the neutral grid once. Reuse it across poses and only recompute
  // complexion in regions affected by the lids or moving mouth corners.
  const rest = [];
  // Sink the skin beneath the oral opening. Keep the mouth and teeth
  // behind the rim even when viewed along the cheek.
  const rim = [];
  // Recess the skin and oral lining together behind the central incisors
  // during onset and around the premolars as the smile widens.
  function dentalClearance(u) {
    return (
      10 * smile * open ** 3 * bell((abs(u - 0.5) - 0.323) / 0.08) +
      13 * smile * (1 - open) * sin(PI * u) ** 3
    );
  }
  function deformSkin(pos, k, x, y, z) {
    if (!topology && open && z > 55 && y < -43 && y > -80) {
      if (x > leftCorner[0] && x < rightCorner[0]) {
        // Invert the curved lip parameter using the same knots as the cavity.
        let lo = 0,
          hi = rim.length - 1;
        while (hi - lo > 1) {
          const mid = (hi + lo) >> 1;
          if (rim[mid][0] < x) lo = mid;
          else hi = mid;
        }
        const a = rim[lo],
          b = rim[hi],
          t = (x - a[0]) / (b[0] - a[0]);
        const cy = T.MathUtils.lerp(a[1], b[1], t),
          h = T.MathUtils.lerp(a[2], b[2], t),
          u = (lo + t) / (rim.length - 1);
        z -=
          open *
          (9 * T.MathUtils.smoothstep(h + 3 - abs(y - cy), 0, 6) +
            (16 +
              dentalClearance(u) -
              10 * (1 - smile) * T.MathUtils.smoothstep(y - cy, -2, 2)) *
              T.MathUtils.smoothstep(h + 2 - abs(y - cy), 0, 4)) *
          sin(PI * u) ** (0.95 - 0.28 * smile * open) *
          T.MathUtils.smoothstep(sin(PI * u), 0, 0.38);
      }
    }

    // Tuck the ramus behind the cheek, preserving its frontal projection.
    // Round the chin separately so the throat can join a shallow jawline.
    const jaw =
      T.MathUtils.smoothstep(-y, 41, 84) *
      T.MathUtils.smoothstep(z, -32, 10) *
      (1 - T.MathUtils.smoothstep(z, 22, 72));
    z -= 4 * jaw;
    z += 1.35 * bell((y + 91) / 7) * T.MathUtils.smoothstep(z, 62, 81);
    x += 4 * jaw * portraitSlope;
    y +=
      T.MathUtils.smoothstep(-y, 78, 100) *
        (3.9 * bell((z - 40) / 18) + 1.5 * bell((z - 64) / 17)) -
      0.6 *
        bell((z - 17) / 27, (y + 74) / 21) *
        T.MathUtils.smoothstep(abs(x), 14, 33);
    // The lower cheek follows the opening jaw before the central chin.
    // Keep the lateral spread clear of the lid seam and the oral cavity.
    const laugh =
      smile *
      open *
      max(
        T.MathUtils.smoothstep(-y, 71, 82),
        T.MathUtils.smoothstep(abs(x), 23, 38),
      );
    if (laugh) {
      const side =
        T.MathUtils.smoothstep(abs(x), 23, 54) *
        T.MathUtils.smoothstep(-y, 18, 42);
      const back = T.MathUtils.smoothstep(55 - z, 0, 58);
      const jawDrop = T.MathUtils.smoothstep(-y, 76 - 29 * side, 96 - 3 * side);
      y -= laugh * jawDrop * (9 + 4 * (1 - bell(x / 36)) - 5 * back);
      x += laugh * side * Math.sign(x) * (4 - 8 * back) * bell((y + 52) / 41);
      z += laugh * side * 3 * bell((y + 52) / 41, (z - 28) / 32);
      x +=
        laugh *
        3 *
        Math.sign(x) *
        T.MathUtils.smoothstep(abs(x), 0, 26) *
        T.MathUtils.smoothstep(-y, 81, 99) *
        T.MathUtils.smoothstep(z, 8, 40);
    }

    // Shape the side planes separately from the cheek pads. Keep the
    // orbital and oral patches fixed while the jaw opens.
    const edge = T.MathUtils.smoothstep(abs(x), 27, 56);
    const sidewall = 1 - T.MathUtils.smoothstep(z, 13, 46);
    const low = T.MathUtils.smoothstep(-y, 22, 69);
    const grin = smile * open;
    const lower = T.MathUtils.smoothstep(-y, 15, 61);
    const taper = T.MathUtils.smoothstep(-y, 60, 88);
    const cheek = T.MathUtils.lerp(sidewall, 1, lower);
    const restOffset = x < 0 ? 6.5 - 2.5 * low : 2 - 6 * low;
    const laughOffset =
      x < 0 ? 13 - 16 * T.MathUtils.smoothstep(-y, 10, 56) : 15.5 - 5.5 * low;
    x +=
      edge *
      cheek *
      T.MathUtils.lerp(
        1,
        T.MathUtils.smoothstep(z, -37, 2),
        x < 0 ? 0 : grin * 0.2,
      ) *
      T.MathUtils.smoothstep(-y, -42, -6) *
      T.MathUtils.lerp(restOffset, laughOffset, grin);
    x +=
      taper *
      T.MathUtils.smoothstep(abs(x), 0, 36) *
      T.MathUtils.lerp(x < 0 ? 5.5 : -3.5, x < 0 ? -3 : 8, grin);
    y -= grin * 5 * bell((y + 97) / 23) * (1 - bell(x / 30));
    const chinBand = T.MathUtils.smoothstep(-y, 77, 97);
    y -= (1 - grin) * 2 * chinBand * (1 - bell(x / 15));
    x += chinBand * (1.8 - 1.1 * grin);
    y -= grin * (topology ? 0.5 : 2.5) * chinBand * bell((x - 14) / 21);
    x += (1 - grin) * 1.1 * chinBand * bell((x + 16) / 10);
    y -= grin * 0.6 * bell((x - 32) / 16, (y + 90) / 16);

    z -=
      grin *
      T.MathUtils.smoothstep(-y, 79, 98) *
      T.MathUtils.smoothstep(z, 23, 68);

    if (topology) {
      const jaw = grin * T.MathUtils.smoothstep(-y, 48, 90);
      x +=
        grin * T.MathUtils.smoothstep(-x, 27, 51) * bell((y + 63) / 29) * 4.8;
      x -= grin * T.MathUtils.smoothstep(x, 32, 55) * bell((y + 45) / 36) * 5.6;
      x += jaw * (4.45 - 4.2 * T.MathUtils.smoothstep(x, 15, 52));
      y +=
        jaw *
        (2.8 * bell((x + 1) / 18) -
          7.7 * bell((x + 31) / 23) -
          1.48 * bell((x - 21) / 16));
    }
    deform(pos, k, x, y, z);
  }
  const updateSkin = grid(
    head,
    200,
    145,
    skinMaterial,
    (u, v) => {
      const id = Math.round(v * 145) * 201 + Math.round(u * 200);
      const cached = rest[id];
      if (cached) {
        const x = cached[4],
          y = 201.9 * v - 97.9;
        if (y < 35 && y > -78 && abs(u - 0.5) < 0.25)
          cached[3] = complexion(x, y).lerp(
            skin,
            1 - T.MathUtils.smoothstep(cos((u - 0.5) * 2 * PI), 0, 0.55),
          );
        return cached;
      }
      const t = (u - 0.5) * PI * 2,
        y = 201.9 * v - 97.9,
        [, w, f, r] = section(y),
        x = w * sin(t),
        z = (f - r) / 2 + ((f + r) / 2) * cos(t);
      // Lift the mandibular angle behind the chin while retaining the frontal outline.
      const lift =
        (0.092 + 0.023 * (1 - T.MathUtils.smoothstep(z, 14, 56))) *
          (79 - z) *
          T.MathUtils.smoothstep(79 - z, 0, 20) *
          T.MathUtils.smoothstep(-y, 36, 98) -
        0.64 * T.MathUtils.smoothstep(-y, 77, 98);
      // Round the rear jaw into the neck below the ear. The falloff ends
      // behind the chin and before the mouth and orbital patches.
      const angleWeight =
        T.MathUtils.smoothstep(-y, 32, 78) *
        (1 - T.MathUtils.smoothstep(z, -6, 52)) *
        T.MathUtils.smoothstep(z, -62, -10);
      // Recess the skin under the concha so the cheek does not show through.
      const socket =
        1.4 *
        T.MathUtils.smoothstep(abs(x), 35, 51) *
        bell((z - earDepth - 4) / 19, (y + 31) / 22);
      const jawX = (x - Math.sign(x) * socket) * (1 - 0.02 * angleWeight);
      const jawY =
        y + lift + 1.0 * angleWeight - 2.72 * bell((y + 98) / 7, (z - 69) / 19);
      const jawZ = z + 8.0 * angleWeight;
      rest[id] =
        cos(t) <= 0
          ? [jawX, jawY, jawZ, skin]
          : [
              jawX,
              jawY,
              jawZ + relief(x, y) * T.MathUtils.smoothstep(cos(t), 0, 0.49),
              complexion(x, y).lerp(
                skin,
                1 - T.MathUtils.smoothstep(cos(t), 0, 0.55),
              ),
            ];
      // Keep the original pigment coordinate for expression updates.
      rest[id].push(x);
      return rest[id];
    },
    true,
    omitSocket,
    deformSkin,
    true,
  );
  function oval(x, y, z, w, h, d, c) {
    const m = new T.Mesh(
      new T.SphereGeometry(1, 20, 14),
      new T.MeshStandardMaterial({ color: c, roughness: 0.45 }),
    );
    const dz = depthOffset(y, z);
    m.position.set(x - dz * portraitSlope, y, z + dz);
    m.scale.set(w, h, d);
    head.add(m);
    return m;
  }

  const updates = [];

  const rotation = new T.Matrix4();
  const halfVector = new T.Vector3();

  const moving = (nu, nv, fn, mat = {}, rig) =>
    updates.push(
      grid(head, nu, nv, mat, fn, true, undefined, deform, false, rig),
    );
  for (const s of [-1, 1]) {
    // Cartilage winds around the concha, blending into one soft attached lobe.
    const earY = (topology ? -24 : -22.5) + 2.15 * s;
    const earX = (s < 0 ? 56.3 : 67.5) + (topology ? 0.6 : 0);
    patch(head, 52, 30, {}, (u, v) => {
      const angle = 2 * PI * u;
      const back = T.MathUtils.smoothstep(v, 0.81, 1);
      const radius = v / 0.863 - 0.46 * T.MathUtils.smoothstep(v, 0.84, 1);
      const h = cos(angle) * radius,
        w = sin(angle) * radius;
      const y = earY + 26.5 * h + 5 * T.MathUtils.smoothstep(h, 0.15, 0.95);
      const z = earDepth - 4.2 + 21.9 * w * (1 + 0.09 * h) - 5.4 * h;
      const lobe = T.MathUtils.smoothstep(-h, 0.28, 0.72);
      const rim = bell((radius - 0.805) / 0.17);
      // The antihelix descends behind the concha, forked at the top.
      // Define the recess in the ear plane, compensating for the helix tilt.
      const a = w - 0.27 * h;
      const line = (d, width) => T.MathUtils.smoothstep(width - d, 0, 0.125);
      const bowl = Math.hypot((a + 0.018) / 0.39, (h - 0.12) / 0.285);
      const notch = Math.hypot(
        (a - 0.142 + 0.56 * h) / 0.155,
        (h + 0.18) / 0.157,
      );
      const tragus = bell((a - 0.36) / 0.128, (h + 0.055) / 0.16);
      const wall = bowl + 0.34 * tragus;
      const cavity =
        Math.min(wall, notch) -
        0.17 * max(0, 1 - abs(wall - notch) / 0.68) ** 2;
      const mask = line(cavity * 0.33, 0.394);
      const curl = bell(
        (a + 0.086 - 0.125 * cos(9 * h + 1.2)) / 0.075,
        (h - 0.47) / 0.258,
      );
      const inner =
        bell((bowl - 1.3) / 0.34) * T.MathUtils.smoothstep(0.2 - a, 0, 0.24);
      const crus = bell((h - 0.34 + 0.45 * a) / 0.085, (a + 0.17) / 0.25);
      const canal = mask * (1 - T.MathUtils.smoothstep(a, -0.01, 0.31));
      const cartilage =
        -2.15 * mask +
        3.2 * tragus +
        4.7 * rim * (1 - T.MathUtils.smoothstep(w, 0.23, 0.84)) +
        3.5 * inner +
        1.8 * crus -
        2.9 * curl;
      const cartilageX =
        earX -
        (8.25 - 2.55 * lobe) * w +
        (3.2 - 1.7 * lobe) * h +
        T.MathUtils.lerp(
          cartilage,
          6.5 - 1.1 * w * w - 1.55 * T.MathUtils.smoothstep(-h, 0.78, 1.03),
          lobe,
        );
      // Turn the rim back into the skull along its elliptical cross-section.
      const [, width, frontZ, rear] = section(y);
      const depth = (2 * z - frontZ + rear) / (frontZ + rear);
      const joint = width * sqrt(max(0, 1 - depth * depth));
      const x = T.MathUtils.lerp(cartilageX, joint - 2, back);
      const ridge =
        bell((radius - 0.65) / 0.11) *
        T.MathUtils.smoothstep(0.01 - w, 0, 0.43);
      const c = skin.clone().lerp(shadow, 0.46 * ridge * (1 - lobe));
      const edge = mask * bell((cavity - 1) / 0.24);
      c.lerp(color(0x8c482a), 0.68 * mask);
      c.lerp(
        color(0x3d1509),
        min(1, 0.97 * curl + 0.74 * edge + 0.38 * mask * tragus),
      );
      c.lerp(color(0xac5e39), 0.22 * canal);
      c.multiplyScalar(
        1 -
          0.04 * inner +
          0.17 * crus -
          0.4 * bell((h - 0.59) / 0.24, (w + 0.05) / 0.44),
      );
      // Contact shadow of the stud and shade under the heavier fringe.
      c.multiplyScalar(
        (s < 0 ? 0.95 : 0.91) *
          (1 - 0.55 * T.MathUtils.smoothstep(h, -0.21, 0.79)) *
          (1 - 0.62 * bell((w - 0.3) / 0.25, (h + 0.72) / 0.17)),
      );
      return [s * x, y, z, c];
    });
    // Set the stud on the front slope of the lobe, facing both
    // forward and outwards so the same gold bead reads in profile.
    const studX = earX + 3.4;
    const studY = earY - 18.7;
    oval(s * studX, studY, earDepth + 9.2, 3.36, 3.36, 3.36, 0xd99135);
    oval(
      s * (studX + 2.15),
      studY + 1.3,
      earDepth + 11.2,
      1.35,
      1.35,
      1.35,
      0xfff7cb,
    );
    function edge(u, v) {
      const [width, low, high, lash] = contour(lids[s < 0 ? 0 : 1], u);
      const arc = sin(u * PI),
        shaping = smile * blink,
        x =
          s * width +
          (topology ? shaping * (s < 0 ? 4.6 - 1.62 * u : 4.84 + 1.8 * u) : 0) +
          shaping * (s < 0 ? 1.65 * (1 - u) : 4.65 * u),
        shut = max(blink, s === 1 ? wink : 0);
      // Both lids converge on one continuous curve. Preserve the measured
      // open contour while letting the lashes roll forward as the eye shuts.
      const leftLine = -4.94 + 2.79 * u,
        rightLine = -4.34 + (6.73 - 4.5 * smile) * u;
      // Match the two asymmetric cheek lifts only as the lids meet.
      const closed =
        (topology
          ? smile *
            (s < 0
              ? -3.3 * u + 0.12 * arc + 1.22 * (1 - u)
              : 1.45 * u - 0.38 * arc - 0.82 * (1 - u))
          : 0) +
        shut *
          smile *
          (s < 0
            ? 4.51 * u + 0.32 * arc - 2.27 + 1.41 * bell((u - 0.82) / 0.21)
            : 2.2 +
              3.52 * u -
              1.02 * arc +
              0.98 * bell((u - 0.8) / 0.17) -
              0.1 * bell((u - 0.43) / 0.17)) +
        (s < 0 ? leftLine : rightLine) +
        arc *
          (smile * (4.59 - 0.8 * (u - 0.5)) - 1.49 + (s > 0 ? 0.69 * wink : 0));
      // Independent nasal and temporal lid shoulders keep a half-blink
      // broad. The actual corner vertices stay welded at both ends.
      const nasal = bell((u - 0.13) / 0.255);
      const temporal = bell((u - 0.87) / 0.27);
      const upper = 1.24 * nasal + 1.32 * temporal;
      const lower = -0.34 * nasal - 0.43 * temporal;
      const transition = 4 * shut * (1 - shut) * arc;
      const y =
        (1 - shut) *
          arc *
          (0.16 * v * bell((u - 0.47) / 0.36) +
            0.18 * (1 - v) * bell((u - 0.31) / 0.28)) +
        0.25 * (1 - shut) * arc * (v - 0.56) * bell((u - 0.64) / 0.24) +
        transition * T.MathUtils.lerp(lower, upper, v) +
        low -
        arc * (1 - shut) * open * (0.38 - 0.29 * v) +
        elevation * arc * (0.65 + 1.28 * v * (1 - shut)) +
        smile *
          (1.19 -
            0.44 * blink +
            (1.53 - 1.26 * wink) * arc * (1 - v) * (1 - shut)) +
        (high -
          low +
          ((s < 0 ? 0.44 : 0.5) + open * (6.7 - 4.43 * smile)) * arc) *
          v *
          (1 - shut) +
        shut * (eyes ? closed - low : arc * (smile * 7 + 1));
      const z =
        front(x, y) +
        0.24 +
        (topology ? shaping * 1.16 * T.MathUtils.smoothstep(u, 0.6, 0.94) : 0) +
        arc * (1.36 + 1.25 * u + 0.8 * shut) -
        0.18 * T.MathUtils.smoothstep(u, 0.6, 1);
      return [
        x,
        y,
        z,
        eyes
          ? T.MathUtils.lerp(
              lash,
              0.32 +
                (1.9 + 3.55 * smile) *
                  arc ** (1 - 0.36 * smile) *
                  (1 + smile * (u - 0.5) * 0.38),
              shut,
            )
          : lash,
      ];
    }
    const centerX = eyeX(s),
      centerY = eyeY(s);
    const axisSin = (s * irisShift - (s < 0 ? 0.29 : 0.02)) / eyeRadius,
      axisCos = sqrt(1 - axisSin ** 2);
    // Sample only the visible spherical cap. The aperture clips the sphere
    // without changing its radius or moving the center during a blink.
    function globe(u, v) {
      const [rimX, y] = edge(u, v);
      // A laughing lid can sweep beyond the outer tangent of the globe.
      // Only the lid and lashes extend across the temple.
      const span = sqrt(max(0, eyeRadius ** 2 - (y - centerY) ** 2));
      const x = T.MathUtils.clamp(rimX, centerX - span, centerX + span);
      const z = sphereDepth(x - centerX, y - centerY);
      return [x, y, z];
    }
    moving(
      116,
      42,
      (u, v) => {
        const [x, y, z] = globe(u, v),
          // Rotate the actual surface vector into the resting iris frame
          // before applying the inverse gaze. Circular rings stay circular.
          rx = x - centerX,
          rz = z - eyePeak + eyeRadius,
          localX = axisCos * rx - axisSin * rz,
          localY = y - centerY,
          localZ = axisSin * rx + axisCos * rz,
          e = rotation.elements,
          dx = s * (localX * e[0] + localY * e[4] + localZ * e[8]),
          dy = localX * e[1] + localY * e[5] + localZ * e[9];
        const r = Math.hypot(dx, dy);
        const c = color(s < 0 ? 0xffdecd : 0xf4dee0).lerp(
          color(0x64392e),
          min(0.99, v ** 1.75 * 0.88 + 0.96 * (2 * u - 1) ** 4),
        );
        // Pigment, warm lower crescent and the dark limbal ring follow
        // the pupil. Keep corneal reflections independent of those bands.
        const lateral = dx * s;
        const radial = Math.atan2(dy, lateral);
        const fiber =
          1 +
          0.25 * cos(radial * 23 + sin(r * 2)) +
          0.19 * sin(radial * 41 + r * 0.75) +
          0.09 * cos(radial * 13);
        const lower = T.MathUtils.smoothstep(3.6 - dy, 0, 8.1);
        const crescent = bell((r - 5.04) / 1.22) * lower;
        const iris = color(0x20120b).lerp(
          color(0x8f512c),
          ((s < 0 ? 0.034 : 0.076) +
            0.199 * lower +
            0.089 * crescent +
            (s < 0 ? 0.22 : 0.064) * bell((lateral + 4.8) / 2.4, dy / 3.25)) *
            fiber,
        );
        // Amber collarette just outside the pupil and narrow dark limbus.
        const pupil = Math.hypot(lateral - 0.19, dy - 0.26);
        iris.add(
          color(0xffbf77).multiplyScalar(
            0.101 * bell((pupil - 4.09) / 0.54) * lower * fiber +
              0.029 * bell((lateral + 1.1) / 3.1, (dy + 4.9) / 0.85),
          ),
        );
        iris.lerp(color(0x150703), T.MathUtils.smoothstep(r, 5.484, 6.667));
        iris.lerp(
          color(0x040100),
          T.MathUtils.smoothstep(4.281 - pupil, 0, 0.89),
        );
        if (eyes && r < 7.81) {
          const pigment = eyes.iris(dx * s, dy).multiplyScalar(0.72);
          iris.lerp(pigment, 0.53 * (1 - T.MathUtils.smoothstep(r, 5.8, 7.16)));
        }
        if (s > 0) iris.multiplyScalar(1 - 0.2 * bell(r / 5.4));
        // Shade the lower and lateral iris in pupil space so the rim follows the gaze.
        iris.multiplyScalar(
          1 -
            0.388 * bell((lateral - 4.1) / 2.3, (dy + 1.8) / 4.3) -
            0.287 * bell((dy + 6.2) / 1.0, lateral / 3.2),
        );
        c.lerp(iris, T.MathUtils.smoothstep(8.115 - r, 0, 1.12));
        c.multiplyScalar(
          (1 - (s < 0 ? 0.12 : 0.19) * v ** 3) *
            (s < 0 ? 1.09 : 0.81) *
            (1 - (s < 0 ? 0.876 : 0.43) * bell(u / 0.238)) *
            (1 - (s < 0 ? 0.88 : 0.42) * bell((1 - u) / (s < 0 ? 0.24 : 0.18))),
        );
        // Vary lid shadow across the sclera without tinting the iris.
        if (s > 0)
          c.multiplyScalar(
            1 +
              T.MathUtils.smoothstep(r, 6.6, 8.1) *
                (0.31 * bell((u - 0.72) / 0.115, (v - 0.65) / 0.46) +
                  0.459 * bell((u - 0.69) / 0.128, (v - 0.86) / 0.27) -
                  0.19 * bell((u - 0.22) / 0.12, v / 0.8)),
          );
        else
          c.multiplyScalar(
            1 +
              T.MathUtils.smoothstep(r, 6.9, 8.1) *
                (0.24 * bell((u - 0.27) / 0.05, v - 0.57) +
                  0.342 * bell((u - 0.69) / 0.1, (v - 0.79) / 0.34) -
                  0.32 * bell((u - 0.115) / 0.072)),
          );
        // The lid occludes the sclera. Keep the two studio reflections
        // on the corneal surface, independent of the iris pigment.
        const lid = bell((v - 1) / 0.26) + 0.55 * bell(v / 0.15);
        c.multiplyScalar(1 - (s < 0 ? 0.55 : 0.38) * lid);
        // The studio reflection lies on a convex cap. The reflected ray
        // points at the source when its normal bisects light and view.
        // Evaluate it in head coordinates, independently of iris rotation.
        const shineX = eyes ? localX : lateral,
          shineY = eyes ? localY : dy;
        const shift = eyes ? 8.2 * halfVector.x + gaze * 1.4 : 0;
        const keyX = eyes
          ? shift + (s < 0 ? 0.88 : -0.37)
          : s < 0
            ? 3.25
            : 1.81;
        const keyY = eyes
          ? 8.2 * halfVector.y + elevation * 1.64 + (s > 0 ? 0.52 : -0.05)
          : s < 0
            ? 1.89
            : 1.87;
        const glint = bell((shineX - keyX) / 0.65, (shineY - keyY) / 0.62);
        const reflectedStrip = bell(
          (shineX - keyX + 1.18) / 1.85,
          (shineY - keyY - 0.1) / 0.29,
        );
        const windowEdge = bell(
          (shineX - keyX - (s < 0 ? 1.35 : 2.79)) / 0.36,
          (shineY -
            keyY +
            0.19 +
            0.44 * (shineX - keyX - (s < 0 ? 1.35 : 2.79))) /
            1.29,
        );
        const rim = bell((r - 6.38) / 0.38, (dy + 5) / 2.65);
        const visibility = eyes
          ? T.MathUtils.smoothstep(1 - v, 0, 0.18) *
            T.MathUtils.smoothstep(v, 0, 0.12) *
            T.MathUtils.smoothstep(halfVector.z, 0, 0.5)
          : 1;
        c.add(
          color(0xfff9ec).multiplyScalar(
            visibility *
              ((eyes ? 2.87 : 2.4) * glint +
                (s < 0 ? 0.29 : 0.2) * reflectedStrip +
                (s < 0 ? 0.14 : 0.69) * windowEdge +
                0.095 * rim +
                0.11 *
                  bell(
                    (shineX - keyX - 1.35) / 0.44,
                    (shineY - keyY - 0.16) / 0.48,
                  )),
          ),
        );
        // Soften the lower corneal edge into the reflected tear line.
        c.lerp(color(0xc38669), 0.07 * sin(PI * u) * bell(v / 0.075));
        // Soften the transition into the tear duct.
        c.lerp(color(0xb16453), 0.57 * bell(u / 0.132, (v - 0.39) / 0.48));
        return [x, y, z, c];
      },
      { roughness: 0.92, userData: { eye: true } },
      { globe: true },
    );
    for (const top of [0, 1]) {
      moving(
        116,
        1,
        (u, v) => {
          const [x, y, z] = edge(u, top);

          return [
            x,
            y,
            z,
            top
              ? ink.clone().lerp(color(0xf2a693), 0.82 * bell(u / 0.29))
              : color(0xb9775e).lerp(shadow, v),
          ];
        },
        {},
        { margin: (u) => globe(u, top) },
      );
      // Fan from both moving lids into the static brow and cheek.
      moving(
        48,
        14,
        (u, v) => {
          const [x, y, z] = edge(u, top);
          const k = u * 48;
          const col = inner + max(0, min(outer - inner, k - half));
          const row = mid + (top ? 1 : -1) * min(half, k, 48 - k);
          const by = (201.9 * row) / 145 - 97.9;
          const bx = s * section(by)[1] * sin((col * PI) / 100);
          const a = x + (bx - x) * v,
            b = y + (by - y) * v;
          const arc = sin(PI * u) ** 0.55,
            t = abs(b - y) / (top ? 10 : 8);
          const fade = 1 - T.MathUtils.smoothstep(v, 0.38, 1);
          const bulge = top
            ? arc * (1.48 - 0.89 * blink * smile) * sin(min(PI, t * PI * 1.33))
            : (0.69 + (topology ? 2.25 - 1.74 * blink : 2.25) * smile) *
              arc *
              bell(
                (t - 0.54 + 0.09 * smile) /
                  (0.39 + (topology ? 0.07 + 0.2 * blink : 0.07) * smile),
              );
          const dz =
            ((z - front(x, y)) * max(0, 1 - t) ** (top ? 1 : 3) + bulge) * fade;
          const tint = top
            ? 0.025 + 0.052 * arc * bell((t - 0.61) / 0.115) + 0.045 * (1 - v)
            : 0.09 +
              (0.48 + 0.5 * u ** 4) *
                (1 - 0.32 * smile * max(blink, s > 0 ? wink : 0)) *
                bell(t / 0.26) +
              (s > 0 ? 0.23 * bell((u - 0.7) / 0.16, t / 0.36) : 0);
          return [
            a,
            b,
            front(a, b) + dz,
            (eyes
              ? complexion(a, b).lerp(eyes.lid(u, v, top), 0.11 * fade * arc)
              : complexion(a, b)
            )
              .lerp(shadow, tint * fade)
              .multiplyScalar(
                1 -
                  (s < 0 ? 0.48 : 0.21) *
                    bell((u - 0.91) / 0.22, v / 0.51) *
                    fade,
              ),
          ];
        },
        skinMaterial,
      );
      if (topology) lidsForSkin.push(updates.at(-1).mesh);
      moving(
        48,
        3,
        (u, v) => {
          const [x, y, z, lash] = edge(u, top);
          const thickness = topology ? 0.792 - 0.095 * blink * smile : 0.792;
          const height = y + (v - 0.04) * (top ? thickness * lash : -0.44);
          return [
            x,
            height,
            front(x, height) +
              z -
              front(x, y) +
              (top ? 0.94 : 0.12) +
              sin(v * PI) * (top ? 0.21 : 0.038),
            top ? ink.clone().lerp(shadow, 0.23 * v ** 3) : color(0xb9735c),
          ];
        },
        { userData: { eye: true } },
      );
    }
    // Tear meniscus between the lower lid and the sclera.
    moving(
      48,
      4,
      (u, v) => {
        const [x, y, z] = edge(u, 0);
        const span = sin(PI * u) * (1 - max(blink, s > 0 ? wink : 0));
        return [
          x,
          y - 1.08 * v * span,
          z + 0.38 + 0.49 * sin(PI * v) * span,
          color(0xbd765b).lerp(
            color(0xffe8c8),
            0.59 * bell((u - 0.55) / 0.21, (v - 0.5) / 0.22),
          ),
        ];
      },
      { roughness: 0.23, userData: { eye: true } },
    );
    // Fold of the upper lid, tapering before both canthi.
    moving(
      52,
      3,
      (u, v) => {
        const t = 0.035 + 0.934 * u;
        const [x, y, , lash] = edge(t, 1);
        const arc = sin(t * PI) ** 0.55;
        const width =
          sin(u * PI) ** 0.55 *
          (1 - (1 - 0.86 * smile) * max(blink, s > 0 ? wink : 0));
        const h =
          1.29 +
          (topology ? 2.5 : 1.02) * blink * smile +
          lash * 0.36 +
          arc * (1.33 + 1.06 * t) +
          (v - 0.5) * width * 1.379;
        // Smooth the crease independently of local changes in lash thickness.
        const outer = Math.min(0.99, t + 0.12);
        const inner = Math.max(0.01, t - 0.12);
        const mid = 0.5 * (edge(inner, 1)[1] + edge(outer, 1)[1]);
        const b = y + h + (s < 0 ? width * (0.23 * (mid - y) + 0.04) : 0);
        const k = (b - y) / (10 * (0.12 + 0.88 * arc));
        const z =
          front(x, b) +
          (0.4 + 1.8 * sin(t * PI)) * (1 - k) +
          arc *
            (topology ? 1.61 + 2.05 * blink * smile : 1.61) *
            sin(k * PI * 1.33) -
          0.29 * k ** 3 +
          1.56 +
          0.56 * T.MathUtils.smoothstep(t, 0.44, 0.68);
        return [
          x,
          b,
          z,
          complexion(x, b).lerp(
            color(0x6e3a24),
            width *
              (0.87 - 0.18 * abs(2 * v - 1)) *
              T.MathUtils.smoothstep(1 - u, 0, 0.35),
          ),
        ];
      },
      { userData: { eye: true } },
    );
    // Clustered root pairs, then a low, curved sweep at the outer corner.
    // Keep the tips pointed as the moving lid closes over the cornea.
    for (let i = 0; i < 9; i++)
      moving(
        9,
        2,
        (u, v) => {
          const t = [0.57, 0.64, 0.68, 0.735, 0.79, 0.82, 0.881, 0.95, 0.985][
            i
          ];
          const [x, y, z, lash] = edge(t, 1);
          const length = [1.5, 2.04, 2.25, 2.9, 3.5, 3.2, 4.07, 4.58, 4.93][i];
          const rise = [3.55, 3.5, 3.05, 2.86, 2.65, 2.02, 1.8, 1.05, 1.03][i];
          const shut = eyes ? max(blink, s === 1 ? wink : 0) : 0;
          const width =
            (i < 6 ? 0.84 : 1.65) *
            (1 - u ** 1.4) *
            (eyes ? 1.1 + 0.92 * shut : 1);
          const curl = (i < 6 ? 0.37 : 0.72) * sin(u * PI);
          return [
            x + s * u * length * (1 - (topology ? -0.51 : 0.2) * shut * smile),
            y +
              lash * 0.42 +
              u * (rise - shut * (rise + 1.55 - (2.2 + 0.66 * rise) * smile)) -
              curl +
              (v - 0.5) * width,
            z + 1.42 + sin(u * PI) * 1.2 + u * (2.6 + (1 - shut) * 10.65),
            ink.clone().lerp(color(0x743621), 0.43 * u),
          ];
        },
        { userData: { eye: true } },
      );
    if (eyes)
      for (const { u: root, length, thickness } of eyes.fringe) {
        moving(
          6,
          1,
          (u, v) => {
            const [x, y, z, lash] = edge(root, 1);
            const shut = max(blink, s === 1 ? wink : 0);
            const sweep = root ** 2;
            const bend =
              length *
              u *
              (1.25 + 0.33 * sweep + (topology ? 1.32 * shut * smile : 0));
            return [
              x +
                s *
                  (bend * (0.12 + (1.42 + 0.42 * shut) * sweep) +
                    (v - 0.5) *
                      thickness *
                      (1 - u) *
                      (topology ? 1 + shut * smile * 2.25 : 1)),
              y +
                lash * 0.47 +
                bend *
                  (0.73 +
                    0.76 * u -
                    0.62 * sweep -
                    (1.87 - 2.07 * smile) * shut) +
                (v - 0.5) * thickness * sweep * (1 - u),
              z + 1.16 + bend * (1.28 - 0.56 * u + 2.485 * (1 - shut)),
              ink.clone().lerp(color(0x85432a), 0.48 * u),
            ];
          },
          { userData: { eye: true } },
        );
      }
    // A few fine strokes below the outer corner interrupt the waterline.
    for (let i = 0; i < 3; i++)
      moving(
        6,
        2,
        (u, v) => {
          const [x, y, z] = edge(0.764 + 0.063 * i, 0);
          return [
            x + s * u * (1.56 + i * 0.69),
            y - 0.16 - u * (2.5 - 0.21 * i) + (v - 0.5) * 0.96 * (1 - u),
            z + 1.6 + sin(u * PI) * 0.4,
            color(0x633020).lerp(shadow, u),
          ];
        },
        { userData: { eye: true } },
      );
    moving(44, 6, (u, v) => {
      const x = s * (9.86 + 42.76 * u),
        y =
          21.98 +
          3.65 * sin(PI * u) +
          1.3 * u -
          5.23 * u ** 6 +
          (4.3 + 1.35 * sin(PI * u) + 1.6 * (1 - u)) * open * (1 - smile) -
          (s > 0 ? 2.94 * wink : 0) +
          (1.1 - 2.2 * u) * smile +
          (s < 0 ? 1 : -1) * smile * (1 - open) * (1 - wink) * 2.6 * (1 - u) +
          s * 0.55 +
          (1.4 * (1 - u) - 1.488 * sin(PI * u)) * blink * smile +
          (1 - 2 * u) * 3.6 * smile * (1 - open) * (1 - wink) +
          (topology ? -0.5 : 0.94) * (blink * smile) * sin(PI * u) +
          2.75 * wink * (s < 0 ? 1 : -0.5) +
          (v - 0.5) *
            (8.22 - 1.7 * smile * blink) *
            (1 - u ** 2.75) *
            (0.78 + 0.22 * min(1, u * 11));
      const c = color(0x462619).lerp(
        skin,
        0.061 +
          0.41 * (2 * v - 1) ** 4 +
          0.036 * cos(u * 184 - v * 7 + sin(u * 51)) +
          0.024 * sin(130 * u - 8 * v + 5 * cos(u * 13)) +
          0.17 * bell(u / 0.144),
      );
      return [x, y, front(x, y) + 0.54, c];
    });
  }
  function mouth(u) {
    const [x, upper, seal, lower] = contour(lips, u);
    const a = 2 * u - 1;
    const [, top, mid, bottom] = contour(lips, 1 - u);
    // Soften the one-sided smile vertically. Keep x registered to the nose.
    const pose = balance;
    const center = (seal + mid) / 2;

    // Blend a relaxed opening into two independent lip arcs. Both meet
    // at the same corners. Scale the gap with jaw travel during onset.
    const aperture =
      (1 - a * a) ** (0.43 + 0.07 * smile) * open * (6.85 + 1.9 * smile);
    const rise = smile * (4.67 - 1.1 * open);
    // Lift the lip centre at onset so the incisors emerge before the
    // molars. Fade to the measured contours at full aperture.
    const onset = topology
      ? 4.8 *
        Math.min(smile, open) *
        (1 - T.MathUtils.smoothstep(open, 0.05, 0.94)) *
        (1 - a * a) ** 2
      : 0;
    const level =
      onset +
      T.MathUtils.lerp(seal, center, pose * 0.48) +
      rise * a * a -
      open * (4.35 - 2.37 * smile);
    const edge = 1 - a * a;
    const arc = edge ** 0.77;
    const corner = -58.85 + 1.17 * a;
    const pull = topology ? (1.08 - 1.03 * a) * a ** 4 : 0;
    const topEdge =
      pull +
      (topology
        ? (0.17 + 1.35 * bell(a / 0.24)) * edge +
          0.62 * bell((a - 0.64) / 0.26) * edge
        : 0) +
      corner +
      (-53.7 - corner) * arc +
      0.6 * a * edge +
      0.52 * edge * bell((a + 0.48) / 0.32) -
      0.7 * edge * bell((a - 0.12) / 0.3);
    const bottomEdge =
      pull +
      (topology ? (0.1 - 0.19 * a) * edge : 0) +
      corner +
      (-73.25 - corner) * edge ** ((topology ? 0.73 : 0.82) - 0.095 * a) -
      0.45 * edge;
    const joy = smile * T.MathUtils.smoothstep(open, 0.05, 0.94);
    return [
      x -
        joy * (0.3 + 0.3 * a) * a ** 7 +
        a *
          ((6.5 - 2.1 * wink - 1.09 * open) * smile - 8.4 * open * (1 - smile)),
      T.MathUtils.lerp(level, (topEdge + bottomEdge) * 0.5, joy) +
        wink * 1.66 * Math.max(0, a) ** 2,
      T.MathUtils.lerp(
        edge * 0.4 + aperture + 0.56 * sin(PI * u) ** 0.34,
        (topEdge - bottomEdge) * 0.5 * min(1, open / 0.94),
        joy,
      ),
      T.MathUtils.lerp(upper - seal, top - mid, pose * 0.47) *
        (1 - joy * (0.07 - 0.11 * bell((abs(a) - 0.46) / 0.26))) *
        (1 - (0.16 - 0.24 * smile) * open),
      T.MathUtils.lerp(seal - lower, mid - bottom, pose * 0.47) *
        (1 - (0.42 - 0.06 * smile) * open) *
        (1 - joy * 0.07 * a * a),
    ];
  }
  // Share the same column count and inner edge depth on the lips and
  // cavity to keep the mouth sealed when viewed from above or below.
  const lipColumns = topology?.lipColumns ?? 52;
  const rimDepth = (u, vertical) =>
    1.4 + (0.83 - 0.12 * vertical) * open * sin(PI * u);
  moving(lipColumns, 24, (u, v) => {
    const [x, y, h] = mouth(u),
      b = y + (2 * v - 1) * h;
    const cavity = color(0x290804).lerp(
      color(0xb95646),
      (topology ? 1.27 : 0.8) *
        bell(
          (v -
            0.177 +
            (topology ? -0.053 : 0.012) * smile +
            3.42 * (u - 0.55) ** 2) /
            0.147,
          (u - 0.5) / 0.34,
        ),
    );
    return [
      x,
      b,
      front(x, b) +
        rimDepth(u, v) -
        open *
          (18 +
            (topology
              ? 19 *
                (1 - T.MathUtils.smoothstep(open, 0.19, 0.44)) *
                sin(PI * u) ** 2
              : 0) +
            dentalClearance(u) -
            5 * (1 - smile) * T.MathUtils.smoothstep(v, 0.36, 0.68)) *
          sin(PI * u) **
            (1.31 -
              0.45 * smile * open * bell((u - 0.82) / 0.092) +
              1.45 * smile * open * T.MathUtils.smoothstep(u, 0.86, 1)) *
          sin(PI * v) **
            (topology
              ? 0.59 -
                0.28 * smile * open * T.MathUtils.smoothstep(v, 0.45, 0.94)
              : 0.59),
      color(0x602f22)
        .multiplyScalar(
          0.52 +
            0.48 * sin(u * PI) -
            0.18 * bell((u - 0.24) / 0.19) +
            0.08 * bell((u - 0.68) / 0.13),
        )
        .lerp(color(0x8d4229), 0.86 * bell((u - 0.91) / 0.102))
        .lerp(
          cavity.lerp(color(0x984431), 0.21 * abs(2 * u - 1) ** 4),
          T.MathUtils.smoothstep(open, 0, 0.48),
        ),
    ];
  });
  // Fixed maxilla, narrower mandibular arch behind the upper incisors.
  // Sample in head space so lip stretch never stretches the crowns.
  for (const upper of [true, false]) {
    const edges = upper
      ? [0, 7.6, 13.5, 18.2, 21.5, 23.7]
      : [0, 5.4, 10.6, 15.1, 18.7, 21.2];
    const direction = upper ? 1 : -1;
    const arch = (x) =>
      (upper ? 79.75 : 74.95) -
      (upper ? 0.02 : 0.026) * x * x -
      0.000015 * x ** 4 -
      (upper ? 1.7 * T.MathUtils.smoothstep(x, 19, 23) : 0);
    for (const gum of [false, true]) {
      // Gum strips interpolate linearly from the shared neck to the lip.
      const rows = gum ? 1 : 8;
      const geometry = new T.PlaneGeometry(1, 1, 120, rows);
      geometry.deleteAttribute("uv");
      const pos = geometry.attributes.position;
      const colors = pos.clone();
      for (let k = 0; k < pos.count; k++) {
        const col = k % 121;
        const side = col < 60 ? -1 : 1;
        const i = min(4, Math.floor(abs(col - 60) / 12));
        const u = abs(col - 60) / 12 - i;
        const v = Math.floor(k / 121) / rows;
        const x = T.MathUtils.lerp(edges[i], edges[i + 1], u);
        const seam = (2 * u - 1) ** 6;
        // Round the incisal edges into the corners instead of a flat row.
        const cusp =
          topology && upper
            ? (i === 2 ? 1.6 : 0.93) * (2 * u - 1) ** 2 + 0.53 * seam
            : i === 2
              ? 1.4 * (2 * u - 1) ** 2
              : 1.26 * seam;
        const tip =
          (upper ? (topology ? -61.2 : -61.72) : -61.8) +
          (upper ? 0.005 : 0.009) * x * x +
          direction * (cusp + (i === 1 ? 0.8 : 0)) +
          (topology && upper ? 0.076 * x * side - 0.0019 * x * x - 1.33 : 0);
        const neck =
          (upper ? -51.5 : -69.7) +
          (upper ? -0.001 : 0.004) * x * x -
          direction * (2.45 * seam + (i === 1 ? 0.85 : 0));
        const y = gum
          ? neck + direction * 3.8 * v
          : T.MathUtils.lerp(tip, neck, v);
        const z =
          arch(x) -
          (topology && side < 0 ? 3.6 * T.MathUtils.smoothstep(x, 12, 19) : 0) -
          (upper
            ? 2 * (side > 0 ? 1 : 0.65) * T.MathUtils.smoothstep(x, 8, 18)
            : 0) -
          (upper ? 1.42 * T.MathUtils.smoothstep(x, 10, 23) : 0) -
          (gum
            ? 0.75 * v + 0.78 * seam * (1 - v)
            : 0.72 * (1 - v) ** 4 + 0.78 * seam - 0.65 * sin(PI * v));
        const shade =
          (upper ? 1 : 0.26) * (1 - (topology ? 0.84 : 0.63) * (x / 24) ** 1.8);
        const c = gum
          ? color(0xc75f59).multiplyScalar(0.55 * shade)
          : color(0xffebd7).multiplyScalar(
              shade * (1 - (topology ? 0.39 : 0.28) * seam - 0.68 * v ** 3),
            );
        pos.setXYZ(
          k,
          side * x * (upper ? (topology ? 1.213 : 1.14) : 1) + 0.89,
          y + 24,
          z,
        );
        colors.setXYZ(k, c.r, c.g, c.b);
      }
      geometry.setAttribute("color", colors);
      geometry.computeVertexNormals();
      const mesh = new T.Mesh(
        geometry,
        new T.MeshStandardMaterial({
          vertexColors: true,
          roughness: gum ? 0.67 : 0.41,
          side: T.DoubleSide,
        }),
      );
      mesh.name = (upper ? "Upper" : "Lower") + (gum ? "Gums" : "Teeth");
      mesh.position.y = -24;
      head.add(mesh);
      updates.push(() => {
        mesh.visible = open > 0.05;
        // The portrait rig includes a lateral smile displacement. Carry
        // both rigid arches with that same offset, without scaling crowns.
        if (topology) mesh.position.x = 7.56 * smile * open;
      });
      if (!upper)
        updates.push(() => {
          mesh.rotation.x = (0.122 + 0.057 * smile) * open;
        });
    }
  }
  for (const s of [-1, 1]) {
    moving(lipColumns, 9, (u, v) => {
      const [x, y, h, upper, lower] = mouth(u),
        b =
          y +
          s *
            (h +
              v *
                T.MathUtils.lerp(
                  s < 0 ? lower : upper,
                  (s < 0 ? 7.1 : 5.6) * sin(PI * u) ** 0.72,
                  topology ? 0.81 * smile * open : 0,
                ) *
                (1 + 0.05 * smile * open));
      return [
        x,
        b,
        front(x, b) +
          1.4 -
          (0.96 + 0.63 * smile * open) * v ** 1.6 -
          0.09 * (2 * u - 1) ** 4 * sin(PI * v) +
          (rimDepth(u, s > 0 ? 1 : 0) - 1.4) * (1 - v) +
          (s < 0 ? 1.04 : 0.81 + 0.12 * bell(x / 4.5)) *
            sin(PI * u) *
            sin(v * PI) *
            (1 + 0.1 * smile * open),
        color(s < 0 ? 0xdd816c : 0xc56548)
          .lerp(
            color(0xb05337),
            s < 0 ? 0.47 * bell((x + 4) / 9.6, (v - 0.28) / 0.32) : 0,
          )
          .lerp(
            skin,
            v **
              ((s < 0 ? 5.6 : 4.8) - (topology ? 1.44 : 3.0) * smile * open) *
              0.87,
          )
          .lerp(color(0xb45340), topology ? smile * open * 0.41 * (1 - v) : 0)
          .lerp(
            color(0x9f6a59),
            s < 0
              ? (topology ? 0.28 : 0.934) * bell((x + 18) / 3.85, v / 0.75)
              : 0.26 * bell((x + 14) / 4, v / 0.9),
          )
          .lerp(
            color(0xffe5ca),
            s < 0
              ? (topology ? 0.85 : 0.64) *
                  bell(
                    (x - 6.3) / (topology ? 2.08 : 1.02),
                    (v - 0.31) / 0.11,
                  ) +
                  0.21 * bell((x - 3.5) / 0.95, (v - 0.3) / 0.12) +
                  0.22 * bell((x - 1.5) / 0.61, (v - 0.34) / 0.105)
              : 0,
          ),
      ];
    });
    if (topology) lipsForSkin.push(updates.at(-1).mesh);
  }
  const pose = (state) => {
    ({
      blink = 0,
      smile = 0,
      open = 0,
      wink = 0,
      gaze = 0,
      elevation = 0,
    } = state);
    if (!eyes) elevation = 0;
    rotation
      .makeRotationFromEuler(
        new T.Euler(
          -Math.asin((elevation * 3.7) / eyeRadius),
          Math.asin((gaze * 5.85) / eyeRadius),
          0,
          "YXZ",
        ),
      )
      .transpose();
    if (eyes) {
      const yaw = state.view ?? 0;
      halfVector
        .set(sin(yaw), 0, cos(yaw))
        .add(new T.Vector3(0.83, 0.62, 1).normalize())
        .normalize()
        .applyQuaternion(head.quaternion.clone().invert());
    }
    const shape = [smile, open, wink, blink].join("/");
    if (lastShape !== shape) {
      balance = T.MathUtils.smoothstep(max(open, smile), 0, 0.78);
      leftCorner = mouth(0);
      rightCorner = mouth(1);
      if (open) for (let i = 0; i <= 48; i++) rim[i] = mouth(i / 48);
      updateSkin(smile * blink, smile * open);
      lastShape = shape;
    }
    for (const update of updates) update(smile * blink);
  };
  pose({});
  if (!topology) return pose;
  const sculpt = topology.bind(head, updateSkin.mesh, lidsForSkin, lipsForSkin);
  sculpt({});
  return (state) => {
    const before = lastShape;
    pose(state);
    if (lastShape !== before) sculpt(state);
  };
}
