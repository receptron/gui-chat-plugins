import { Box, Sphere, Vec3, type Body } from "cannon-es";
import { Vector3, type Object3D } from "three";
import type { RigidScene } from "../shapescript/rigid";
import { swellAt, waterLayers, type Swell } from "../shapescript/sea";

export const DEFAULT_BALL_DENSITY = 500;

export function waterProbe(model: Object3D, start: number): Swell {
  model.updateMatrixWorld(true);
  const sheets: Object3D[] = [];
  model.traverse((node) => {
    if (waterLayers.has(node)) sheets.push(node);
  });
  const sheet = sheets[0];
  const probe = sheet && swellAt.get(sheet);
  if (sheets.length !== 1 || !sheet || !probe)
    throw Error(
      "Buoyancy requires one continuous water surface without GPU waves",
    );
  const m = sheet.matrixWorld.clone();
  const up = new Vector3(0, 1, 0).transformDirection(m);
  if (up.y < 0.999999 || !m.determinant())
    throw Error("Buoyancy needs horizontal water");
  const inv = m.clone().invert();
  const origin = new Vector3().setFromMatrixPosition(m);
  const scale = new Vector3().setFromMatrixColumn(m, 1).length();
  const point = new Vector3();
  return (x, z, t) => {
    point.set(x, origin.y, z).applyMatrix4(inv);
    const y = probe(point.x, point.z, t + start);
    return y === undefined ? undefined : origin.y + y * scale;
  };
}

export interface WaterFlow {
  current?: { vx: number; vz: number };
  vortex?: { x: number; z: number; radius: number; speed: number };
}

// Apply horizontal drag at the same submerged samples as lift. With no
// flow flags preserve the original frictionless horizontal motion.
function drift(
  flow: WaterFlow,
  force: Vec3,
  x: number,
  z: number,
  vx: number,
  vz: number,
  drag: number,
) {
  let u = flow.current?.vx ?? 0,
    w = flow.current?.vz ?? 0;
  const spin = flow.vortex;
  if (spin) {
    const dx = x - spin.x,
      dz = z - spin.z;
    // Smooth finite core. Tangential speed peaks at the requested radius.
    const rate =
      (2 * spin.speed * spin.radius) / (spin.radius ** 2 + dx ** 2 + dz ** 2);
    u -= rate * dz;
    w += rate * dx;
  }
  force.x = drag * (u - vx);
  force.z = drag * (w - vz);
}

// Four vertical columns integrate a rectangular waterplane with two-point
// Gauss quadrature. Cannon handles motion, constraints and solid contacts.
export function floatBodies(
  scene: RigidScene,
  water?: Swell,
  flow?: WaterFlow,
) {
  if (!water) throw Error("Buoyancy needs water");
  const [gx, gy, gz] = scene.gravity;
  if (gx || gz || gy >= 0) throw Error("Buoyancy requires downward gravity");
  const arm = new Vec3(),
    velocity = new Vec3(),
    force = new Vec3();
  const signs = [-1, 1];
  return (bodies: readonly Body[], time: number, dt: number) => {
    for (const body of bodies) {
      const shape = body.shapes[0];
      if (!body.mass) continue;
      body.allowSleep = false;
      if (shape instanceof Sphere) {
        // Water is locally horizontal at the centre. The submerged spherical
        // cap displaces pi*h²*(r-h/3), with no moment around the centre.
        const { x, y, z } = body.position;
        const r = shape.radius;
        const level = water(x, z, time);
        if (level === undefined) continue;
        const h = Math.min(2 * r, level - y + r);
        if (h <= 0) continue;
        const displaced = 1000 * Math.PI * h * h * (r - h / 3);
        const rise = ((water(x, z, time + dt) ?? level) - level) / dt;
        const drag = Math.min(7 * displaced, body.mass / (4 * dt));
        force.set(0, -gy * displaced - drag * (body.velocity.y - rise), 0);
        if (flow)
          drift(flow, force, x, z, body.velocity.x, body.velocity.z, drag);
        body.applyForce(force);
        continue;
      }
      if (!(shape instanceof Box)) continue;
      const { x: hx, y: hy, z: hz } = shape.halfExtents;
      for (const i of signs)
        for (const j of signs) {
          arm.set((i * hx) / Math.sqrt(3), 0, (j * hz) / Math.sqrt(3));
          body.quaternion.vmult(arm, arm);
          const x = body.position.x + arm.x,
            z = body.position.z + arm.z;
          const level = water(x, z, time);
          if (level === undefined) continue;
          const draft = Math.min(2 * hy, level - body.position.y - arm.y + hy);
          if (draft <= 0) continue;
          const rise = ((water(x, z, time + dt) ?? level) - level) / dt;
          body.angularVelocity.cross(arm, velocity);
          const relative = velocity.y + body.velocity.y - rise;
          const displaced = 1000 * hx * hz * draft;
          const drag = Math.min(7 * displaced, body.mass / (16 * dt));
          force.set(0, -gy * displaced - drag * relative, 0);
          if (flow)
            drift(
              flow,
              force,
              x,
              z,
              body.velocity.x + velocity.x,
              body.velocity.z + velocity.z,
              drag,
            );
          body.applyForce(force, arm);
        }
    }
  };
}
