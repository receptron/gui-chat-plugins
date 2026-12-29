import { Box, Vec3, type Body } from "cannon-es";
import { Vector3, type Object3D } from "three";
import type { RigidScene } from "../shapescript/rigid";
import { swellAt, waterLayers, type Swell } from "../shapescript/sea";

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

// Four vertical columns integrate a rectangular waterplane with two-point
// Gauss quadrature. Cannon handles motion, constraints and solid contacts.
export function floatBoxes(scene: RigidScene, water?: Swell) {
  if (!water || scene.balls.length || !scene.boxes.some((box) => box.mass > 0))
    throw Error("Buoyancy needs water and moving boxes only (no balls)");
  const [gx, gy, gz] = scene.gravity;
  if (gx || gz || gy >= 0) throw Error("Buoyancy requires downward gravity");
  const arm = new Vec3(),
    velocity = new Vec3(),
    force = new Vec3();
  const signs = [-1, 1];
  return (bodies: readonly Body[], time: number, dt: number) => {
    for (const body of bodies) {
      const shape = body.shapes[0];
      if (!body.mass || !(shape instanceof Box)) continue;
      body.allowSleep = false;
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
          body.applyForce(force, arm);
        }
    }
  };
}
