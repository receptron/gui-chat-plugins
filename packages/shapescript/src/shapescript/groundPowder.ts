import * as THREE from "three";
import type { GroundOptions } from "./groundTracks";
import type { SnowSpec } from "./snowfield";
import { scatterRandom } from "./scatter";

/** Short ballistic flights in field space. Draw only the grains still aloft,
 * newest contacts first. Spin the facets so ice crystals catch the light. */
export function groundPowder(
  parent: THREE.Group,
  spec: SnowSpec,
  { style, events, powder = 0 }: GroundOptions,
  height: (x: number, z: number) => number,
) {
  if (!powder || style === "grass" || style === "rice") return;
  const snow = style === "snow",
    sand = style === "sand";
  const capacity = 1024;
  const grains = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(),
    new THREE.MeshStandardMaterial({
      color: snow ? 0xd3e7ff : sand ? 0xffc96f : 0x67391f,
      roughness: snow ? 0.13 : sand ? 0.82 : 0.29,
      flatShading: true,
    }),
    capacity,
  );
  grains.name = "powder";
  grains.castShadow = true;
  grains.frustumCulled = false;
  grains.userData.skipProbe = true;
  grains.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.add(grains);
  const grain = new THREE.Object3D();
  const [w, d] = spec.size;
  return (time: number) => {
    let count = 0;
    for (let i = events.length - 1; i >= 0 && count < capacity; i--) {
      const hit = events[i];
      if (!hit) continue;
      const age = time - hit.time;
      if (
        age < 0 ||
        age > 1 ||
        !hit.strength ||
        Math.abs(hit.x) > w / 2 + hit.radius ||
        Math.abs(hit.z) > d / 2 + hit.radius
      )
        continue;
      // Seed by impact, so adding a tap earlier doesn't change later arcs.
      const random = scatterRandom(
        spec.seed ^
          Math.round(hit.time * 1000) ^
          Math.imul(Math.round(hit.x * 1000), 7919) ^
          Math.round(hit.z * 1000),
      );
      const amount = Math.round(
        (snow ? 38 : sand ? 18 : 9) * powder * hit.strength,
      );
      const speed = Math.sqrt(hit.strength * Math.min(1, hit.radius / 0.25));
      for (let j = 0; j < amount && count < capacity; j++) {
        const angle = 2 * Math.PI * random();
        const start = hit.radius * (0.7 + 0.3 * random());
        const distance = start + age * speed * (0.28 + 1.45 * random());
        const vy = speed * (1.25 + 2.55 * random()) * (snow ? 1 : 0.75);
        const radius =
          (snow ? 0.028 : sand ? 0.023 : 0.047) * (0.35 + random()) * speed;
        const rise = age * (vy - 4.905 * age);
        if (rise <= 0) continue;
        const dx = Math.cos(angle),
          dz = Math.sin(angle);
        const x = hit.x + start * dx,
          z = hit.z + start * dz;
        if (Math.abs(x) > w / 2 || Math.abs(z) > d / 2) continue;
        const size = radius * Math.min(1, rise / radius);
        grain.scale.set(size, size * 0.72, size * 1.2);
        grain.rotation.set(angle + age * 8, vy * age * 4, angle);
        grain.position.set(
          hit.x + distance * dx,
          height(x, z) + rise,
          hit.z + distance * dz,
        );
        grain.updateMatrix();
        grains.setMatrixAt(count++, grain.matrix);
      }
    }
    grains.count = count;
    grains.instanceMatrix.needsUpdate = true;
    grains.boundingBox = grains.boundingSphere = null;
  };
}
