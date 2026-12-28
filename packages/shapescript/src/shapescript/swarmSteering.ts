import type { SwarmBehavior } from "./swarm";

export interface Steering {
  mode: "guide" | "flee" | "avoid";
  values: readonly number[];
  source?: string;
}

export type Track = (time: number) => {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
};

/** Pure point controls in the swarm frame, sampled at the beginning of a
 * fixed step. Summed with flocking before the engine's acceleration limit. */
export function withSteering(
  base: SwarmBehavior,
  lines?: readonly Steering[],
  targets?: { key: string; tracks: Map<string, Track> },
): SwarmBehavior {
  if (!lines?.length) return base;
  if (lines.length > 8) throw Error("At most 8 steer lines per swarm");
  const rules = lines.map(({ mode, values, source }) => {
    const track =
      source === undefined ? undefined : targets?.tracks.get(source);
    if (source !== undefined && (!track || values.length !== 2))
      throw Error(
        "steer needs an earlier swarm named " +
          source +
          " and radius and strength",
      );
    const [x = 0, y = 0, z = 0, r = 0, k = 0, vx = 0, vy = 0, vz = 0] = track
      ? [0, 0, 0, ...values]
      : values;
    if (
      !["guide", "avoid", "flee"].includes(mode) ||
      (!track && ![5, 8].includes(values.length)) ||
      !values.every(Number.isFinite) ||
      Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1e6 ||
      Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vz)) > 1000 ||
      r < 0.001 ||
      r > 1000 ||
      k < 0 ||
      k > 100
    )
      throw Error(
        "steer requires coordinates within ±1000000, radius .001–1000, strength 0–100 and optional velocity components within ±1000",
      );
    return { mode, x, y, z, r, k, vx, vy, vz, source, track };
  });
  return {
    key: base.key + "/steer@1/" + JSON.stringify(rules) + (targets?.key ?? ""),
    radius: base.radius,
    accelerate(self, neighbors, time = 0) {
      let [ax, ay, az] = base.accelerate(self, neighbors, time);
      for (const rule of rules) {
        const { mode, r, k } = rule;
        const { x, y, z, vx, vy, vz } = rule.track ? rule.track(time) : rule;
        const elapsed = rule.track ? 0 : time;
        const ux = self.vx - vx,
          uy = self.vy - vy,
          uz = self.vz - vz;
        let dx = self.x - x - vx * elapsed,
          dy = self.y - y - vy * elapsed,
          dz = self.z - z - vz * elapsed;
        if (mode === "guide") {
          // Match the moving waypoint's velocity as the offset tends to zero.
          const gain =
            1.5 / Math.max(r, Math.sqrt(dx * dx + dy * dy + dz * dz));
          ax -= k * (ux + dx * gain);
          ay -= k * (uy + dy * gain);
          az -= k * (uz + dz * gain);
          continue;
        }
        if (mode === "avoid") {
          const speed2 = ux * ux + uy * uy + uz * uz;
          const ahead =
            speed2 === 0
              ? 0
              : Math.max(
                  0,
                  Math.min(0.75, -(dx * ux + dy * uy + dz * uz) / speed2),
                );
          dx += ux * ahead;
          dy += uy * ahead;
          dz += uz * ahead;
        }
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        const distance = Math.sqrt(d2);
        if (distance < 1e-9) {
          // Exact head-on approach. Pick a stable perpendicular escape.
          dx = uz;
          dy = 0;
          dz = -ux;
          if (dx * dx + dz * dz < 1e-12) {
            dx = 1;
            dz = 0;
          }
        }
        const gain =
          (k * (1 - distance / r)) /
          (distance < 1e-9 ? Math.sqrt(dx * dx + dz * dz) : distance);
        ax += gain * dx;
        ay += gain * dy;
        az += gain * dz;
      }
      return [ax, ay, az];
    },
  };
}
