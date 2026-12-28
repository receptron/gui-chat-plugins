import * as THREE from "three";
import { groundPowder } from "./groundPowder";
import type { PoseEffect } from "./pose";
import { scatterRandom } from "./scatter";
import type { SnowSpec } from "./snowfield";

export interface GroundOptions {
  style: string;
  /** Fraction of loose grains thrown up by a contact. */
  powder?: number;
  /** Seconds to return to rest. Zero keeps tracks until the loop restarts. */
  recovery: number;
  events: Array<{
    time: number;
    x: number;
    z: number;
    radius: number;
    strength: number;
  }>;
}

const surfaces = {
  snow: { tint: 0xffffff, sink: 0.22, rim: 0.22 },
  sand: { tint: 0xeac186, sink: 0.42, rim: 0.38 },
  mud: { tint: 0x72523d, sink: 0.7, rim: 0.28 },
  grass: { tint: 0x527833, sink: 0.18, rim: 0 },
  rice: { tint: 0x777043, sink: 0.24, rim: 0 },
};

/** A uniform grid keeps the same resolution wherever a contact lands. The
 * ordinary snowfield can spend its detail on the fixed path instead. */
export function groundTracks(
  object: THREE.Group,
  spec: SnowSpec,
  detail: number,
  options: GroundOptions,
  height: (x: number, z: number, cell: number) => number,
  snow: THREE.Material | undefined,
  limit: number,
): PoseEffect {
  const { style, recovery, events } = options;
  if (!Object.hasOwn(surfaces, style))
    throw Error("unknown ground style " + style);
  const { tint, sink, rim } = surfaces[style as keyof typeof surfaces];
  const [w, d] = spec.size;
  let cell = Math.max(0.025 / detail, Math.sqrt((w * d) / limit));
  while ((Math.ceil(w / cell) + 1) * (Math.ceil(d / cell) + 1) > limit)
    cell *= 1.01;
  const nx = Math.ceil(w / cell),
    nz = Math.ceil(d / cell);
  const geometry = new THREE.PlaneGeometry(w, d, nx, nz).rotateX(-Math.PI / 2);
  const pos = geometry.getAttribute("position");
  const colors = new THREE.BufferAttribute(new Float32Array(3 * pos.count), 3);
  geometry.setAttribute("color", colors);
  const random = scatterRandom(spec.seed);
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, height(pos.getX(i), pos.getZ(i), cell));
    const light = 0.91 + random() * 0.09;
    colors.setXYZ(i, light, light, light);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    snow ??
      new THREE.MeshStandardMaterial({
        color: tint,
        vertexColors: true,
        roughness: style === "mud" ? 0.32 : 0.92,
      }),
  );
  mesh.name = "snowfield";
  mesh.receiveShadow = true;
  object.add(mesh);
  const bend =
    style === "rice" || style === "grass"
      ? blades(object, geometry, style === "rice", random, cell)
      : undefined;
  const scatter = groundPowder(object, spec, options, (x, z) =>
    height(x, z, cell),
  );
  const pressure = new Float32Array(pos.count);
  const bank = new Float32Array(pos.count);
  const rest = pos.clone(),
    light = colors.clone();
  const smooth = THREE.MathUtils.smoothstep;
  const effect: PoseEffect = {
    end: 0,
    seek(time) {
      // Replay from the rest surface. Max pressure keeps a stationary
      // weight from drilling into the field as samples accumulate.
      pressure.fill(0);
      bank.fill(0);
      // A moving object can supply its contacts after the mesh is built.
      // Clip footprints to the field and bound total work per seek.
      let samples = 0;
      for (const { time: impact, x, z, radius, strength } of events) {
        const r = Math.max(radius, cell),
          reach = 1.45 * r;
        const left = Math.max(0, Math.ceil(((x - reach + w / 2) * nx) / w));
        const right = Math.min(nx, Math.floor(((x + reach + w / 2) * nx) / w));
        const top = Math.max(0, Math.ceil(((z - reach + d / 2) * nz) / d));
        const bottom = Math.min(nz, Math.floor(((z + reach + d / 2) * nz) / d));
        if (left > right || top > bottom) continue;
        samples += (right - left + 1) * (bottom - top + 1);
        if (samples > 4_000_000)
          throw Error(
            "ground contact budget exceeded; reduce radius or detail",
          );
        const age = time - impact;
        if (age < 0 || (recovery && age >= recovery)) continue;
        const amount = strength * (recovery ? 1 - smooth(age, 0, recovery) : 1);
        for (let row = top; row <= bottom; row++) {
          for (let col = left; col <= right; col++) {
            const i = row * (nx + 1) + col;
            const dx = pos.getX(i) - x,
              dz = pos.getZ(i) - z;
            const u = Math.sqrt(dx * dx + dz * dz) / r;
            pressure[i] = Math.max(
              pressure[i] ?? 0,
              amount * (1 - smooth(u, 0.35, 1)),
            );
            bank[i] = Math.max(
              bank[i] ?? 0,
              amount * (1 - smooth(Math.abs(u - 1.15), 0, 0.3)),
            );
          }
        }
      }
      for (let i = 0; i < pos.count; i++) {
        const p = Math.min(1, pressure[i] ?? 0);
        const ridge = rim * Math.min(1, bank[i] ?? 0) * (1 - p);
        pos.setY(i, rest.getY(i) + spec.depth * sink * (ridge - p));
        const value = light.getX(i) * (1 - p * 0.42);
        colors.setXYZ(i, value * (snow ? 1 - p * 0.25 : 1), value, value);
      }
      pos.needsUpdate = colors.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.boundingSphere = geometry.boundingBox = null;
      bend?.(pressure);
      scatter?.(time);
    },
  };
  effect.seek(0, 0);
  return effect;
}

/** Root each blade at a grid vertex. The tip folds down while the root
 * follows the displaced soil. Rice grows taller and in regular rows. */
function blades(
  object: THREE.Group,
  ground: THREE.PlaneGeometry,
  rice: boolean,
  random: () => number,
  cell: number,
) {
  const soil = ground.getAttribute("position");
  const { widthSegments: nx, heightSegments: nz } = ground.parameters;
  const roots: number[] = [],
    points: number[] = [],
    colors: number[] = [];
  const stride = Math.max(1, Math.ceil(Math.sqrt(soil.count / 24000)));
  const spacing = rice ? Math.max(stride, Math.round(0.15 / cell)) : stride;
  for (let z = 0; z < nz; z += stride) {
    for (let x = 0; x < nx; x += spacing) {
      const i = z * (nx + 1) + x;
      roots.push(i);
      const a = random() * Math.PI * 2;
      const width = rice ? 0.024 : 0.014;
      const dx = width * Math.cos(a),
        dz = width * Math.sin(a);
      const h = (rice ? 0.62 : 0.17) * (0.6 + random() * 0.4);
      const px = soil.getX(i),
        py = soil.getY(i),
        pz = soil.getZ(i);
      points.push(
        px - dx,
        py,
        pz - dz,
        px + dx,
        py,
        pz + dz,
        px + 3 * dz,
        py + h,
        pz - 3 * dx,
      );
      colors.push(
        0.04,
        0.1,
        0.01,
        0.04,
        0.1,
        0.01,
        rice ? 0.75 : 0.27,
        0.55 + random() * 0.25,
        0.06,
      );
    }
  }
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.Float32BufferAttribute(points, 3);
  geometry.setAttribute("position", pos);
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    }),
  );
  mesh.name = rice ? "rice" : "grass";
  mesh.receiveShadow = true;
  object.add(mesh);
  const rest = pos.clone();
  return (pressure: Float32Array) => {
    roots.forEach((root, n) => {
      const i = n * 3,
        y = soil.getY(root);
      const angle = 1.38 * Math.min(1, pressure[root] ?? 0);
      const h = rest.getY(i + 2) - rest.getY(i);
      pos.setY(i, y);
      pos.setY(i + 1, y);
      pos.setXYZ(
        i + 2,
        rest.getX(i + 2),
        y + h * Math.cos(angle),
        rest.getZ(i + 2) + h * Math.sin(angle),
      );
    });
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.boundingSphere = geometry.boundingBox = null;
  };
}
