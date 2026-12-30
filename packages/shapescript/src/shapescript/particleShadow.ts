import { at } from "./at";
import { Vector3, type BufferAttribute } from "three";

/** Bake a directional transmittance into the original tint, separately per
 * burst. Positions are emitter samples before any time-dependent motion.
 * One projected column grid is reused for all bursts. */
export function bakeParticleShadow(
  position: BufferAttribute,
  diameter: BufferAttribute,
  tint: BufferAttribute,
  count: number,
  [x, y, z, strength]: readonly [number, number, number, number],
) {
  if (!strength || count < 2) return;
  const light = new Vector3(x, y, z).normalize();
  const u = (
    Math.abs(light.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)
  )
    .cross(light)
    .normalize();
  const v = new Vector3().crossVectors(light, u);
  const p = new Vector3();
  const side = Math.min(128, Math.ceil(Math.sqrt(count / 4)) + 2);
  const depth = new Float64Array(count);
  const px = new Float64Array(count),
    py = new Float64Array(count);
  const order = new Uint32Array(count);
  const columns = new Float32Array(side * side);
  for (let base = 0; base < position.count; base += count) {
    let span = 0;
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(position, base + i);
      px[i] = p.dot(u);
      py[i] = p.dot(v);
      depth[i] = p.dot(light);
      order[i] = i;
    }
    const minX = px.reduce((a, b) => Math.min(a, b)),
      minY = py.reduce((a, b) => Math.min(a, b));
    for (let i = 0; i < count; i++)
      span = Math.max(span, at(px, i) - minX, at(py, i) - minY);
    if (!Number.isFinite(span)) continue;
    order.sort((a, b) => at(depth, b) - at(depth, a));
    const cell = Math.max(0.001, span / (side - 2));
    columns.fill(0);
    // Gather before splatting a depth group so coplanar points never shade
    // one another. Weight optical depth by projected particle area.
    for (let first = 0; first < count;) {
      let end = first + 1;
      while (end < count && depth[at(order, end)] === depth[at(order, first)])
        end++;
      for (const write of [false, true]) {
        for (let k = first; k < end; k++) {
          const i = at(order, k),
            n = base + i;
          const a = (at(px, i) - minX) / cell,
            b = (at(py, i) - minY) / cell;
          const ix = Math.floor(a),
            iy = Math.floor(b),
            index = iy * side + ix;
          const dx = a - ix,
            dy = b - iy;
          const w0 = (1 - dx) * (1 - dy),
            w1 = dx * (1 - dy),
            w2 = (1 - dx) * dy,
            w3 = dx * dy;
          if (write) {
            const tau =
              strength *
              Math.min(1, Math.PI * 0.25 * (diameter.getX(n) / cell) ** 2);
            columns[index] = at(columns, index) + w0 * tau;
            columns[index + 1] = at(columns, index + 1) + w1 * tau;
            columns[index + side] = at(columns, index + side) + w2 * tau;
            columns[index + side + 1] =
              at(columns, index + side + 1) + w3 * tau;
          } else {
            const tau =
              w0 * at(columns, index) +
              w1 * at(columns, index + 1) +
              w2 * at(columns, index + side) +
              w3 * at(columns, index + side + 1);
            const gain = Math.exp(-tau);
            tint.setXYZ(
              n,
              tint.getX(n) * gain,
              tint.getY(n) * gain,
              tint.getZ(n) * gain,
            );
          }
        }
      }
      first = end;
    }
  }
}
