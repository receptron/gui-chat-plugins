import { previewPose } from "./previewPose";
import { at } from "./at";
import * as THREE from "three";
import { LeafLOD } from "./screenLod";
import { scatterRandom } from "./scatter";
import type { PoseEffect } from "./pose";
import type { SceneField, Expression } from "./types";

// An optional renderer-side field for the CPU root samples. Keep this off
// userData so cloning the display never serializes a closure or scene graph.
type Exposure = (point: THREE.Vector3) => number;
const exposures = new WeakMap<THREE.Object3D, Exposure | undefined>();
export function setGustExposure(node: THREE.Object3D, exposure: Exposure) {
  if (exposures.has(node)) exposures.set(node, exposure);
}

// Only the preview renderer opts in. The scene, exporters and CPU tools
// keep their original attributes and have no GPU dependencies.
interface WindDraft {
  levels: THREE.BufferGeometry[];
  terms: Float32Array;
  roots: { start: number; point: THREE.Vector3 }[];
  peak: number;
  period: number;
  wavelength: number;
  gustMix: number;
  stride: number;
  time?: number;
}
const drafts = new WeakMap<THREE.Object3D, WindDraft>();
export function windDraftOf(node: THREE.Object3D) {
  return exposures.get(node) ? undefined : drafts.get(node);
}

const V = THREE.Vector3;
const tau = 2 * Math.PI;
function radial(a: number, r: number, y: number) {
  return new V(Math.cos(a) * r, y, Math.sin(a) * r);
}

export function vegetation(
  kind: "tree" | "grass",
  fields: SceneField[],
  read: (name: string, value: Expression, most: number) => number[],
) {
  const lawn = kind === "grass";
  let species = "oak",
    season = "summer";
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    if (values.has(name)) throw Error(kind + " duplicate " + name);
    if (!lawn && (name === "type" || name === "season")) {
      const choice =
        value.type === "identifier"
          ? value.name
          : value.type === "string"
            ? value.value
            : "";
      if (name === "season") {
        if (!["spring", "summer", "autumn", "winter"].includes(choice))
          throw Error("tree season needs spring, summer, autumn or winter");
        season = choice;
      } else {
        if (!["oak", "birch", "pine", "kiawe"].includes(choice))
          throw Error("tree type needs oak, birch, pine or kiawe");
        species = choice;
      }
      values.set(name, []);
      continue;
    }
    const n = ["position", "color"].includes(name)
      ? 3
      : name === "size"
        ? 2
        : (!lawn &&
              (name === "age" ||
                name === "pruning" ||
                name === "leaffade" ||
                name === "leafpixels")) ||
            [
              "count",
              "seed",
              "height",
              "wind",
              "duration",
              "gust",
              "period",
              "wavelength",
            ].includes(name)
          ? 1
          : 0;
    if (!n) throw Error(kind + " unknown field " + name);
    const v = read(name, value, n);
    if (
      v.length !== n ||
      v.some(
        (x) =>
          !Number.isFinite(x) ||
          Math.abs(x) > (name === "count" ? 40000 : 10000),
      )
    )
      throw Error(kind + " invalid " + name);
    values.set(name, v);
  }
  const scalar = (name: string, d: number) => values.get(name)?.[0] ?? d;
  const pine = species === "pine",
    birch = species === "birch";
  const kiawe = species === "kiawe";
  const age = scalar("age", 1),
    pruning = scalar("pruning", 0);
  if (age < 0 || age > 1 || pruning < 0 || pruning > 1)
    throw Error("tree age and pruning range from 0 to 1");
  const leafPixels = scalar("leafpixels", 0);
  if (leafPixels < 0 || leafPixels > 64)
    throw Error("tree leafPixels needs 0..64");
  const bare = season === "winter" && !pine && !kiawe;
  const fade = scalar("leaffade", 0);
  if ((fade !== 0 && fade !== 1) || (fade && !leafPixels))
    throw Error(
      "tree leafFade needs 0 or 1 and a positive leafPixels when enabled",
    );
  const count = scalar("count", lawn ? 8000 : 1),
    height = scalar("height", lawn ? 0.24 : 4) * (0.35 + 0.65 * age),
    seed = scalar("seed", 37),
    wind = scalar("wind", 0),
    gustMix = scalar("gust", 0),
    period = scalar("period", 12),
    wavelength = scalar("wavelength", 15),
    end = scalar("duration", 12);
  if (gustMix < 0 || gustMix > 1 || (gustMix && !wind))
    throw Error(kind + " gust needs 0..1 and positive wind");
  if ((values.has("period") || values.has("wavelength")) && !gustMix)
    throw Error(kind + " period and wavelength need gust");
  if (!(
    Math.fround(period) > 0 &&
    period <= 3600 &&
    Math.fround(wavelength) > 0
  ))
    throw Error(
      kind + " gust needs positive wavelength and period in (0,3600]",
    );
  const [w = 6, d = 6] = values.get("size") ?? [];
  const tint = new THREE.Color().fromArray(
    values.get("color") ??
      (lawn
        ? [0.21, 0.41, 0.044]
        : pine
          ? [0.044, 0.17, 0.082]
          : kiawe
            ? [0.18, 0.235, 0.044]
            : birch
              ? [0.29, 0.5, 0.055]
              : [0.11, 0.32, 0.033]),
  );
  if (!values.has("color")) {
    if (season === "spring") tint.lerp(new THREE.Color(0.41, 0.7, 0.095), 0.39);
    if (season === "autumn") {
      if (pine || kiawe) tint.lerp(new THREE.Color(0.35, 0.29, 0.045), 0.22);
      else if (birch) tint.setRGB(0.82, 0.48, 0.035);
      else tint.setRGB(0.69, 0.16, 0.028);
    }
    if (season === "winter")
      tint.lerp(new THREE.Color(0.038, 0.11, 0.115), 0.55);
  }
  if (
    !Number.isInteger(seed) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > (lawn ? 40000 : 40) ||
    Math.min(w, d, height, end) <= 0 ||
    end > 300 ||
    wind < 0 ||
    wind > 1 ||
    tint.toArray().some((x) => x < 0 || x > 1)
  )
    throw Error(kind + " values out of range");
  const rand = scatterRandom(seed);
  const points: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    weights: number[] = [];
  // Record contiguous vertex runs once per plant, never per blade/branch.
  const roots: { start: number; point: THREE.Vector3 }[] = [];
  let base = new V(),
    h = height;
  // Suppress geometry only after drawing the random parameters. A lifted
  // crown or winter silhouette keeps the same branches and grove positions.
  // Index offsets identify whole sprays, independent of the wood between
  // them. No random numbers are consumed from the original tree stream.
  const leaves: number[] = [];
  let leafWidth = 0;
  let pruned = false;
  function vertex(p: THREE.Vector3, c: THREE.Color, b = 1) {
    if (age < 1) {
      const spread = 0.56 + 0.44 * age;
      points.push(
        base.x + (p.x - base.x) * spread,
        p.y,
        base.z + (p.z - base.z) * spread,
      );
    } else points.push(p.x, p.y, p.z);
    colors.push(c.r * b, c.g * b, c.b * b);
    if (wind)
      weights.push(((wind * (p.y - base.y) ** 2) / h) * (lawn ? 0.58 : 0.047));
    return points.length / 3 - 1;
  }
  // A curved blade, also used for small sprays of foliage.
  function blade(
    p: THREE.Vector3,
    a: number,
    length: number,
    rise: number,
    width: number,
    c: THREE.Color,
    b: number,
  ) {
    if (pruned || bare) return;
    if (leafPixels) {
      leaves.push(indices.length);
      leafWidth += 2 * width * (0.56 + 0.44 * age);
    }
    const side = radial(a + Math.PI / 2, width, 0);
    const mid = p
      .clone()
      .add(radial(a, length * 0.34, rise * 0.65 + length * 0.18));
    const i = vertex(p.clone().sub(side), c, b * 0.48);
    vertex(p.clone().add(side), c, b * 0.48);
    side.multiplyScalar(0.74);
    vertex(mid.clone().sub(side), c, b);
    vertex(mid.add(side), c, b);
    vertex(p.clone().add(radial(a, length, rise)), c, b * 1.3);
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2, i + 2, i + 3, i + 4);
  }
  const wood = new THREE.Color(birch ? 0xe1dacf : 0x70472c);
  function stem(p: THREE.Vector3, q: THREE.Vector3, r: number, s: number) {
    if (pruned) {
      for (let j = 0; j < 6; j++) rand();
      return;
    }
    const axis = q.clone().sub(p).normalize();
    const u = axis
        .clone()
        .cross(new V(0, 0, 1))
        .normalize(),
      v = axis.clone().cross(u);
    const start = points.length / 3;
    for (let j = 0; j < 6; j++) {
      const a = (tau * j) / 6;
      const dir = u
        .clone()
        .multiplyScalar(Math.cos(a))
        .addScaledVector(v, Math.sin(a));
      const b = 0.64 + rand() * 0.45;
      vertex(p.clone().addScaledVector(dir, r), wood, b);
      vertex(q.clone().addScaledVector(dir, s), wood, b);
      const i = start + j * 2,
        k = start + ((j + 1) % 6) * 2;
      indices.push(i, k, i + 1, k, k + 1, i + 1);
    }
  }
  const detail = Math.min(1, 4 / count);
  function crown(p: THREE.Vector3, r: number) {
    const c = tint.clone().multiplyScalar(((0.55 + rand() * 0.7) * p.y) / h);
    c.r *= 0.75 + rand() * 0.9;
    for (let j = 0; j < 12 + detail * 65; j++) {
      const a = rand() * tau;
      const center = p
        .clone()
        .add(
          radial(
            a,
            r * Math.sqrt(rand()),
            r * (rand() - 0.5) + r * 0.18 * Math.cos(3 * a),
          ),
        );
      blade(
        center,
        a + rand() - 0.5,
        r * (0.37 + rand() * 0.6),
        r * (rand() - (birch ? 1.1 : 0.44)),
        r * (0.13 + rand() * 0.23) * (2 - detail),
        c,
        (0.63 + rand() * 0.65) * (1 + (0.38 * (center.y - p.y)) / r),
      );
    }
  }
  function branch(
    p: THREE.Vector3,
    a: number,
    len: number,
    r: number,
    level: number,
  ) {
    const q = p
      .clone()
      .add(radial(a, len * (0.56 + rand() * 0.4), len * (0.22 + rand() * 0.8)));
    stem(p, q, r, r * 0.55);
    if (level === 0) {
      crown(q, h * (birch ? 0.056 : 0.088));
      return;
    }
    for (const sign of [-1, 1])
      branch(
        q,
        a + sign * (0.29 + rand() * 0.89),
        len * (0.56 + rand() * 0.27),
        r * 0.59,
        level - 1,
      );
  }
  for (let i = 0; i < count;) {
    const a = rand() * tau;
    if (lawn) {
      base = new V((rand() - 0.5) * w, 0, (rand() - 0.5) * d);
      if (gustMix) roots.push({ start: weights.length, point: base });
      const patch =
        Math.sin(base.x * 2 + Math.sin(base.z * 3)) +
        Math.cos(base.z * 4 + base.x);
      h = height * (0.72 + rand() * 0.45 + 0.16 * patch);
      const c = tint.clone().multiplyScalar(0.78 + rand() * 0.4);
      c.r *= 1 + 0.22 * patch;
      for (let j = 0; j < 7 && i < count; j++, i++)
        blade(
          base.clone().add(radial(a + j, h * 0.13, 0)),
          a + j * 2.4,
          h * (0.1 + rand() * 0.68),
          h * (0.47 + rand() * 0.62),
          height * (0.013 + 0.018 * rand()),
          c,
          0.55 + rand() * 0.58,
        );
      continue;
    }
    const cols = Math.min(
        count,
        Math.max(1, Math.round(Math.sqrt((count * w) / d))),
      ),
      rows = Math.ceil(count / cols);
    base =
      count === 1
        ? new V()
        : new V(
            (((i % cols) + 0.15 + 0.7 * rand()) / cols - 0.5) * w,
            0,
            ((Math.floor(i / cols) + 0.15 + 0.7 * rand()) / rows - 0.5) * d,
          );
    if (gustMix) roots.push({ start: weights.length, point: base });
    i++;
    h = height * (count === 1 ? 1 : 0.73 + rand() * 0.44);
    // Sparse, spreading dryland canopy. Keep a single mesh and a fixed
    // triangle budget per tree for large plantings at surveyed positions.
    if (kiawe) {
      // All kiawe boughs share a fork. Raise it while compressing the
      // remaining vertical span to keep the canopy near its former height.
      const lift = 0.32 * pruning,
        reachY = 1 - lift / 0.69;
      const fork = base.clone().add(radial(a, h * 0.07, h * (0.31 + lift)));
      stem(base, fork, h * 0.042, h * 0.024);
      for (let j = 0; j < 10; j++) {
        const yaw = a + j * 2.4 + rand() * 0.4;
        const reach = h * (0.17 + rand() * 0.35);
        const elbow = fork
          .clone()
          .add(radial(yaw, reach * 0.52, h * (0.1 + 0.16 * rand()) * reachY));
        stem(fork, elbow, h * 0.019, h * 0.01);
        for (const side of [-1, 1]) {
          const tip = elbow
            .clone()
            .add(
              radial(
                yaw + side * 0.59,
                reach * 0.56,
                (h * (0.21 + rand() * 0.25) - reach * 0.35) * reachY,
              ),
            );
          stem(elbow, tip, h * 0.011, h * 0.003);
          const c = tint.clone().multiplyScalar(0.55 + rand() * 0.52);
          c.r *= 0.82 + 0.4 * rand();
          for (let k = 0; k < 18; k++) {
            const phi = k * 2.4 + yaw,
              r = Math.sqrt(rand());
            const start = tip
              .clone()
              .add(
                radial(
                  phi,
                  h * 0.16 * r,
                  h * (0.075 * (1 - r) + 0.09 * (rand() - 0.5)),
                ),
              );
            blade(
              start,
              phi,
              h * (0.075 + 0.12 * rand()),
              h * (0.07 - r * 0.12),
              h * (0.049 + rand() * 0.056),
              c,
              1.3 - 0.57 * r,
            );
          }
        }
      }
      continue;
    }
    const levels = pine ? 16 + Math.floor(rand() * 6) : 10;
    let p = base;
    const radius = h * (pine ? 0.022 : birch ? 0.016 : 0.036);
    for (let j = 0; j < levels; j++) {
      const t = (j + 1) / levels;
      const q = p
        .clone()
        .add(
          radial(
            rand() * tau,
            h * (pine ? 0.002 : 0.018),
            (h * (pine ? 0.98 : birch ? 0.86 : 0.73)) / levels,
          ),
        );
      stem(p, q, radius * (1 - j / levels), radius * (1 - t + 0.015));
      const firstTier = pine ? 3 : 2;
      pruned = j < firstTier + Math.round(0.6 * pruning * (levels - firstTier));
      if (pine && j >= 3) {
        for (let k = 0; k < 6; k++) {
          const angle = a + j * 2.4 + (k * tau) / 6 + rand() * 0.36;
          const len = h * (1.07 - t) * (0.21 + 0.14 * rand());
          const origin = q.clone().lerp(p, rand() * 0.87);
          const tip = origin
            .clone()
            .add(
              radial(
                angle,
                len,
                len * ((t - 0.65) * 0.46 + rand() * 0.38 - 0.16),
              ),
            );
          stem(origin, tip, h * 0.005, h * 0.001);
          for (let l = 0; l < 6 + detail * 22; l++) {
            const f = rand(),
              scale = h * 0.036 + (1 - f) * len * 0.66;
            blade(
              origin.clone().lerp(tip, f),
              angle + (rand() - 0.5) * 2.9,
              scale,
              scale * (rand() - 0.65),
              scale * (0.15 + 0.22 * (1 - detail)),
              tint,
              (0.4 + t * 0.78) * (0.65 + rand() * 0.8),
            );
          }
        }
      } else if (!pine && j >= 2) {
        for (let k = 0; k < 2; k++)
          branch(
            q,
            a + j * 2.4 + k * 2.95,
            h * (birch ? 0.085 : 0.165) * (1.18 - t * 0.36),
            radius * (1.16 - t) * 0.54,
            2,
          );
      }
      pruned = false;
      p = q;
    }
  }
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.Float32BufferAttribute(points, 3);
  geometry.setAttribute("position", pos);
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const object = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.87,
    }),
  );
  const levels = [geometry];
  const display = () => {
    if (!leaves.length) return object;
    const lod = new LeafLOD();
    lod.addLevel(object, 0);
    // Reuse all vertex attributes across levels. Only the index lists
    // differ. Change the retained phase in each four-spray group so the
    // same sides of successive boughs are not repeatedly stripped.
    const random = scatterRandom(seed);
    // Pair groups of four and stagger matching ranks by one step. This
    // preserves the original quarter steps and their random sequence.
    const order = [0, 2, 1, 3];
    let phase = 0;
    let stagger = 0;
    const ranks = leaves.map((_, i) => {
      if (i % 4 === 0) {
        const draw = random() * 4;
        phase = Math.floor(draw);
        stagger = i % 8 === 0 ? Math.round(draw - phase) : 1 - stagger;
      }
      return 2 * at(order, (i + phase) % 4) + stagger;
    });
    const threshold = leafWidth / leaves.length / leafPixels;
    for (let keep = 7; keep >= 2; keep--) {
      // Shrink just the next rank to its centreline. All other vertices
      // (including the wood) have zero relative displacement. Each placement
      // owns its influence, even when scatter shares the geometry.
      if (fade) {
        const active = at(levels, levels.length - 1);
        const target = new THREE.BufferAttribute(
          new Float32Array(pos.count * 3),
          3,
        );
        for (const [i, offset] of leaves.entries()) {
          if (at(ranks, i) !== keep) continue;
          const base = at(indices, offset);
          for (const left of [base, base + 2]) {
            const dx = (pos.getX(left + 1) - pos.getX(left)) / 2;
            const dz = (pos.getZ(left + 1) - pos.getZ(left)) / 2;
            target.setXYZ(left, dx, 0, dz);
            target.setXYZ(left + 1, -dx, 0, -dz);
          }
        }
        active.morphTargetsRelative = true;
        active.morphAttributes.position = [target];
        (
          at(lod.children, lod.children.length - 1) as THREE.Mesh
        ).updateMorphTargets();
      }
      const subset: number[] = [];
      let start = 0;
      for (const [i, offset] of leaves.entries()) {
        for (; start < offset; start++) subset.push(at(indices, start));
        if (at(ranks, i) >= keep) start += 9;
      }
      for (; start < indices.length; start++) subset.push(at(indices, start));
      const g = new THREE.BufferGeometry();
      g.setIndex(subset);
      for (const [key, attr] of Object.entries(geometry.attributes))
        g.setAttribute(key, attr);
      levels.push(g);
      const mesh = new THREE.Mesh(g, object.material);
      mesh.visible = false;
      // Switch every eighth of the requested width, down to a quarter crown.
      lod.addLevel(mesh, (threshold * 8) / (keep + 1));
    }
    return lod;
  };
  const result = display();
  result.position.fromArray(values.get("position") ?? [0, 0, 0]);
  if (!wind) return { object: result, effect: undefined };
  // Expand sin(time + phase) once per vertex. Only the two temporal
  // frequencies need trigonometry when the playback position changes.
  const stride = gustMix === 1 ? 3 : gustMix ? 8 : 7;
  const terms = new Float32Array(pos.count * stride);
  let peak = 0;
  for (let i = 0, j = 0; i < pos.count; i++, j += stride) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      w = at(weights, i);
    const a = z - x * 1.7,
      b = -x * 3.4 - z * 2;
    terms[j] = x;
    terms[j + 1] = z;
    peak = Math.max(peak, Math.abs(w));
    if (gustMix) terms[j + stride - 1] = w * gustMix;
    if (gustMix === 1) continue;
    terms[j + 2] = 0.32 * w;
    terms[j + 3] = 0.48 * w * Math.cos(a);
    terms[j + 4] = 0.48 * w * Math.sin(a);
    terms[j + 5] = 0.32 * w * Math.cos(b);
    terms[j + 6] = 0.32 * w * Math.sin(b);
  }
  // Keep each opposing pair on the same wind phase. Otherwise a blade
  // could still have width at the instant its triangles leave the index.
  if (fade)
    for (const offset of leaves) {
      const first = at(indices, offset);
      for (const left of [first, first + 2]) {
        const j = left * stride;
        terms.copyWithin(j + stride + 2, j + 2, j + stride);
      }
    }
  weights.length = 0;
  if (gustMix) exposures.set(result, undefined);
  const draft: WindDraft = {
    levels,
    terms,
    roots,
    peak,
    period,
    wavelength,
    gustMix,
    stride,
  };
  drafts.set(result, draft);
  const mirror = previewPose(geometry, "wind");
  let bounds: THREE.Sphere | undefined;
  const effect: PoseEffect = {
    end,
    seek(time) {
      if (draft.time !== undefined) {
        draft.time = time;
        return;
      }
      const exposure = gustMix ? exposures.get(result) : undefined;
      if (!exposure && mirror(time)) {
        if (!bounds) {
          geometry.computeBoundingSphere();
          bounds = geometry.boundingSphere?.clone() ?? new THREE.Sphere();
          // Gust range is 1.6 weights, with a 0.31 lateral component.
          bounds.radius += 1.68 * peak;
        }
        for (const level of levels) {
          level.boundingSphere = bounds;
          level.boundingBox = null;
        }
        return;
      }
      const s1 = Math.sin(time * 2.8),
        c1 = Math.cos(time * 2.8),
        s2 = Math.sin(time * 4),
        c2 = Math.cos(time * 4);
      if (gustMix) result.updateWorldMatrix(true, false);
      const point = new V();
      let next = 0,
        dx = 0,
        dz = 0;
      for (let i = 0, j = 0; i < pos.count; i++, j += stride) {
        // Match scatterWind.ts default +X flow. One sample per root means
        // branches and leaf LODs stay together, even when seeking backwards.
        if (gustMix && roots[next]?.start === i) {
          const { x, z } = point
            .copy(at(roots, next++).point)
            .applyMatrix4(result.matrixWorld);
          const phase =
            tau * ((time % period) / period - x / wavelength) +
            0.52 * Math.sin(0.91 * z) +
            0.28 * Math.sin(1.7 * z + 0.55 * x);
          const front = (0.5 + 0.5 * Math.cos(phase)) ** 5;
          const speed =
            0.88 * (0.14 + 0.92 * front + 0.07 * Math.sin(4 * phase + 2 * z));
          const cross = 0.35 * Math.sin(2 * phase + z);
          dx =
            (speed * (exposure?.(point) ?? 1)) / Math.sqrt(1 + cross * cross);
          dz = cross * dx;
        }
        const weight = gustMix ? at(terms, j + stride - 1) : 0;
        const gust =
          gustMix === 1
            ? 0
            : (1 - gustMix) *
              (at(terms, j + 2) +
                s1 * at(terms, j + 3) +
                c1 * at(terms, j + 4) +
                s2 * at(terms, j + 5) +
                c2 * at(terms, j + 6));
        pos.setX(i, at(terms, j) + gust + weight * dx);
        pos.setZ(i, at(terms, j + 1) + 0.31 * gust + weight * dz);
      }
      pos.needsUpdate = true;
      for (const level of levels) {
        level.boundingSphere = null;
        level.boundingBox = null;
      }
    },
  };
  effect.seek(0, end);
  return { object: result, effect };
}
