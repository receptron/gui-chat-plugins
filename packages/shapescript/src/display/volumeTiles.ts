import { plumeFields } from "./plumeReplay";
import { volumeClock } from "./volumeTime";
import * as T from "three";
import type { VolumeSpec } from "../shapescript/types";

// Three shared samplers (depth, noise and temporal history), one per packed cloud.
// Bound generated shader size even on drivers with many more texture units.
export function batchSize(units: number) {
  return Math.max(1, Math.min(12, units - 3));
}

const levels = ["low", "medium", "high", "cinematic"] as const;

export function visibleVolumes(
  volumes: readonly VolumeSpec[],
  camera: T.Camera,
  clip: T.Matrix4,
  time = 0,
) {
  const frustum = new T.Frustum().setFromProjectionMatrix(clip);
  const eye = new T.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const box = new T.Box3(),
    center = new T.Vector3(),
    size = new T.Vector3();
  const projected = new T.Box3(),
    depth = new T.Vector3();
  return volumes
    .flatMap((v, index) => {
      if (volumeClock(v, time) < 0) return [];
      center.fromArray(v.position);
      size.fromArray(v.size);
      box.setFromCenterAndSize(center, size);
      if (!frustum.intersectsBox(box)) return [];
      const distance = box.distanceToPoint(eye);
      const near = -depth.copy(center).applyMatrix4(camera.matrixWorldInverse)
        .z;
      const m = camera.matrixWorldInverse.elements;
      const radius =
        0.5 *
        (Math.abs(m[2]) * size.x +
          Math.abs(m[6]) * size.y +
          Math.abs(m[10]) * size.z);
      // A box crossing the eye plane has an unbounded perspective projection.
      if (near <= radius) {
        projected.min.set(-1, -1, -1);
        projected.max.set(1, 1, 1);
      } else projected.copy(box).applyMatrix4(clip);
      const span =
        0.5 *
        Math.max(
          projected.max.x - projected.min.x,
          projected.max.y - projected.min.y,
        );
      const lod = span < 0.06 ? 0 : span < 0.15 ? 1 : span < 0.3 ? 2 : 3;
      const spec =
        levels.indexOf(v.quality) > lod ? { ...v, quality: levels[lod] } : v;
      if (spec !== v) {
        const baked = plumeFields.get(v);
        if (baked) plumeFields.set(spec, baked);
      }
      return [
        {
          spec,
          distance,
          index,
          front: near - radius,
          x0: Math.max(0, (projected.min.x + 1) / 2),
          x1: Math.min(1, (projected.max.x + 1) / 2),
          y0: Math.max(0, (projected.min.y + 1) / 2),
          y1: Math.min(1, (projected.max.y + 1) / 2),
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance || a.index - b.index);
}

type Entry = ReturnType<typeof visibleVolumes>[number];
export function volumeTiles(entries: Entry[], width: number, height: number) {
  const tile = 192;
  const columns = Math.ceil(width / tile);
  const cells = new Map<number, Entry[]>();
  for (const item of entries) {
    for (
      let y = Math.floor((item.y0 * height) / tile);
      y < Math.ceil((item.y1 * height) / tile);
      y++
    ) {
      for (
        let x = Math.floor((item.x0 * width) / tile);
        x < Math.ceil((item.x1 * width) / tile);
        x++
      ) {
        const id = y * columns + x;
        let cell = cells.get(id);
        if (!cell) cells.set(id, (cell = []));
        cell.push(item);
      }
    }
  }
  return Array.from(cells, ([id, items]) => {
    const x = (id % columns) * tile,
      y = Math.floor(id / columns) * tile;
    return {
      x,
      y,
      w: Math.min(tile, width - x),
      h: Math.min(tile, height - y),
      items,
    };
  });
}
