import { Box3, Vector3, MathUtils } from "three";
import { setGustExposure } from "../../src/shapescript/vegetation.ts";

// Freeze a few world-space obstacle bounds at scene load. A short ridge can
// be several adjacent boxes. Don't treat the whole landscape as one wall.
export function installWindShelter(model) {
  const obstacles = [];
  model.updateWorldMatrix(true, true);
  model.traverse((node) => {
    if (node.name !== "windbreak") return;
    if (obstacles.length >= 8) throw Error("Use up to 8 windbreaks");
    const bounds = new Box3().setFromObject(node);
    const size = bounds.getSize(new Vector3());
    if (
      !size.toArray().every((n) => Number.isFinite(Math.fround(n)) && n >= 1e-5)
    )
      throw Error("A windbreak needs finite, positive width, height and depth");
    obstacles.push({ center: bounds.getCenter(new Vector3()), size });
  });
  if (!obstacles.length) return;
  const project = ({ x, z }) => {
    const length = Math.hypot(x, z);
    if (!length) return [];
    x /= length;
    z /= length;
    return obstacles.map(({ center, size }) => ({
      center,
      // Along-wind and crosswind half extents, then full obstacle height.
      extent: new Vector3(
        (Math.abs(x) * size.x + Math.abs(z) * size.z) / 2,
        (Math.abs(z) * size.x + Math.abs(x) * size.z) / 2,
        size.y,
      ),
    }));
  };
  const east = project({ x: 1, z: 0 });
  const exposure = (point) => eastExposure(east, point);
  model.traverse((node) => setGustExposure(node, exposure));
  return { project, exposure };
}

// Ravine's smooth wake, scaled to each obstacle. The strongest wake wins
// in overlaps. Tree and grass always sample +X, scatter can turn the field.
function eastExposure(wakes, point) {
  let exposure = 1;
  for (const { center, extent } of wakes) {
    const x = point.x - center.x;
    const h = extent.z;
    const wake =
      MathUtils.smoothstep(x, 0, extent.x) *
      (1 - MathUtils.smoothstep(x, extent.x, extent.x + 2.5 * h)) *
      (1 -
        MathUtils.smoothstep(
          Math.abs(point.z - center.z),
          0.65 * extent.y,
          1.2 * extent.y,
        )) *
      (1 - MathUtils.smoothstep(point.y - center.y, 0.1 * h, 0.65 * h));
    exposure = Math.min(exposure, 1 - 0.94 * wake);
  }
  return exposure;
}
