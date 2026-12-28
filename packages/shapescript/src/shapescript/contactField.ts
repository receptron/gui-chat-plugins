import type { CourseTracks } from "./courseTracks";
// Contact history is compiled from keyed transforms, never from frame arrival order.
import * as THREE from "three";
import { poseMatrixAt, type PoseTrack } from "./pose";
import { snowHeight } from "./snowfield";
import type { SceneField, Expression } from "./types";
import type { WaveOptions } from "./waveGpu";
import type { GroundOptions } from "./groundTracks";

type Hit = {
  time: number;
  x: number;
  z: number;
  radius: number;
  strength: number;
};
type Field = {
  events: Hit[];
  targets: string[];
  duration: number;
  radius: number;
  strength: number;
  waves?: WaveOptions;
  ground?: GroundOptions;
};
export type ContactJob = Field & {
  object: THREE.Object3D;
  width: number;
  depth: number;
  course?: CourseTracks;
};
const rate = 30;
const limit = 4096;
const options = new Set([
  "simulation",
  "style",
  "resolution",
  "damping",
  "propagation",
  "caustics",
  "spray",
  "recovery",
  "interact",
  "stamp",
  "contactradius",
  "pressure",
  "powder",
]);
export function contactField(
  fields: SceneField[],
  read: (key: string, value: Expression, n: number) => number[],
  jobs: ContactJob[],
  course = false,
) {
  const config = new Map<string, Expression>();
  const events: Hit[] = [];
  const targets: string[] = [];
  const kept: SceneField[] = [];
  for (const f of fields) {
    const { name, value } = f;
    if (name === "interact") {
      if (
        value.type !== "string" ||
        !value.value.trim() ||
        targets.includes(value.value) ||
        targets.length >= 16
      )
        throw Error("interact needs a unique quoted object name (up to 16)");
      targets.push(value.value);
    } else if (name === "stamp") {
      const hit = read(name, value, 5);
      if (hit.length !== 5 || events.length >= limit)
        throw Error("stamp needs time x z radius strength, up to 4096 events");
      const [time, x, z, radius, strength] = hit as [
        number,
        number,
        number,
        number,
        number,
      ];
      events.push({ time, x, z, radius, strength });
    } else {
      if (course && !options.has(name) && name !== "duration") {
        kept.push(f);
        continue;
      }
      if (config.has(name))
        throw Error("surface unknown or duplicate field " + name);
      config.set(name, value);
      if (!options.has(name) && name !== "duration") kept.push(f);
    }
  }
  const choice = (key: string, choices: string[]) => {
    const v = config.get(key);
    const text = !v
      ? choices[0]
      : v.type === "identifier"
        ? v.name
        : v.type === "string"
          ? v.value
          : "";
    if (!text || !choices.includes(text))
      throw Error("surface " + key + " needs " + choices.join(" or "));
    return text;
  };
  const num = (key: string, d: number, min: number, max: number) => {
    const v = config.get(key);
    if (!v) return d;
    const n = read(key, v, 1)[0];
    if (n === undefined || n < min || n > max)
      throw Error("surface " + key + " outside " + min + ".." + max);
    return n;
  };
  const duration = num("duration", 8, 0.001, 300);
  const water = choice("simulation", ["waves", "tracks"]) === "waves";
  for (const key of water
    ? ["recovery", "powder"]
    : ["resolution", "damping", "propagation", "caustics", "spray"])
    if (config.has(key))
      throw Error("surface " + key + " is incompatible with this simulation");
  if (course && (water || config.has("style") || config.has("powder")))
    throw Error(
      "grass and terrain require simulation tracks without style or powder",
    );
  const radius = num("contactradius", course ? 0.04 : 0.22, 0.001, 100);
  const strength = num("pressure", 0.6, 0, 1);
  for (const hit of events) {
    if (
      hit.time < 0 ||
      hit.time > duration ||
      Math.max(Math.abs(hit.x), Math.abs(hit.z)) > 10000 ||
      hit.radius < 0.001 ||
      hit.radius > 100 ||
      hit.strength < (water ? -1 : 0) ||
      hit.strength > 1
    )
      throw Error("surface stamp out of range");
  }
  if (jobs.length >= 16) throw Error("Use up to 16 simulated surfaces");
  const field: Field = { duration, events, targets, radius, strength };
  if (water) {
    num("speed", 1, 1, 1);
    const resolution = num("resolution", 128, 32, 512);
    if (!Number.isInteger(resolution))
      throw Error("surface resolution must be an integer");
    if (
      resolution ** 2 +
        jobs.reduce((n, j) => n + (j.waves?.resolution ?? 0) ** 2, 0) >
      524288
    )
      throw Error("Wave grid budget exceeded (524288 cells)");
    field.waves = {
      events,
      resolution,
      style: choice("style", ["realistic", "ink", "lava", "neon", "ice"]),
      damping: num("damping", 0.985, 0, 1),
      propagation: num("propagation", 2.4, 0.01, 20),
      caustics: num("caustics", 0, 0, 1),
      foam: num("foam", 0, 0, 1),
      spray: num("spray", 0, 0, 1),
    };
  } else {
    field.ground = {
      events,
      style: choice("style", ["snow", "sand", "mud", "grass", "rice"]),
      powder: num("powder", 0, 0, 1),
      recovery: num("recovery", 0, 0, 300),
    };
  }
  return { field, kept };
}

export function compileContacts(
  root: THREE.Object3D,
  jobs: ContactJob[],
  tracks: ReadonlyMap<THREE.Object3D, PoseTrack>,
) {
  if (!jobs.length) return;
  const named = new Map<string, THREE.Object3D | null>();
  root.traverse((o) => {
    if (o.name) named.set(o.name, named.has(o.name) ? null : o);
  });
  let work = 0,
    count = 0;
  for (const {
    object,
    targets,
    radius,
    strength,
    duration,
    events,
    ground,
    course,
    width,
    depth,
  } of jobs) {
    const outside = (x: number, z: number, r: number) =>
      Math.abs(x) > width / 2 + r || Math.abs(z) > depth / 2 + r;
    // Keep the same array referenced by the ground and wave effects.
    let used = 0;
    for (const hit of events)
      if (!outside(hit.x, hit.z, hit.radius)) events[used++] = hit;
    events.length = used;
    const origin = object.matrixAutoUpdate
      ? new THREE.Matrix4().compose(
          object.position,
          object.quaternion,
          object.scale,
        )
      : object.matrix.clone();
    if (course)
      for (let p = object.parent; p && p !== root; p = p.parent) {
        if (tracks.has(p)) throw Error("Course tracks need a static surface");
        origin.premultiply(
          p.matrixAutoUpdate
            ? new THREE.Matrix4().compose(p.position, p.quaternion, p.scale)
            : p.matrix,
        );
      }
    if ((!course && object.parent !== root) || !origin.determinant())
      throw Error("Simulated surface needs a nondegenerate root transform");
    const inverse = origin.invert();
    for (const name of targets) {
      const putt = name === "putt" ? course?.putt : undefined;
      const target = putt ? object : named.get(name);
      if (!target || (!putt && target === object))
        throw Error("interact needs one distinct named object: " + name);
      const path: THREE.Object3D[] = [];
      for (let p: THREE.Object3D | null = target; p && p !== root; p = p.parent)
        path.unshift(p);
      const steps = putt ? putt.points.length - 1 : Math.ceil(duration * rate);
      work += path.length * (steps + 1);
      if (work > 500000) throw Error("Too many contact transform samples");
      const matrix = new THREE.Matrix4(),
        local = new THREE.Matrix4(),
        point = new THREE.Vector3();
      let last: THREE.Vector3 | undefined;
      let previousTime = 0;
      for (let i = 0; i <= steps; i++) {
        const time = putt
          ? putt.start + i / putt.hz
          : Math.min(i / rate, duration);
        if (time > duration) break;
        const sample = putt?.points[i];
        if (sample) point.copy(sample);
        else {
          matrix.copy(inverse);
          for (const p of path) {
            const track = tracks.get(p);
            matrix.multiply(
              track
                ? poseMatrixAt(track, time)
                : p.matrixAutoUpdate
                  ? local.compose(p.position, p.quaternion, p.scale)
                  : p.matrix,
            );
          }
          point.setFromMatrixPosition(matrix);
        }
        const { x, y, z } = point;
        if (outside(x, z, radius)) {
          last = undefined;
          continue;
        }
        const h = course
          ? course.elevation(x, z)
          : ground
            ? snowHeight(x, z, object.userData.snow)
            : 0;
        if (!Number.isFinite(h) || Math.abs(y - h) > radius) {
          last = undefined;
          continue;
        }
        if (
          last &&
          last.distanceToSquared(point) < (radius * 0.15) ** 2 &&
          (!ground?.recovery || time - previousTime < ground.recovery / 8)
        )
          continue;
        previousTime = time;
        events.push({ time, x, z, radius, strength });
        if (events.length + count > limit)
          throw Error("Simulated surfaces exceed 4096 contacts");
        last = point.clone();
      }
    }
    count += events.length;
    if (count > limit) throw Error("Simulated surfaces exceed 4096 contacts");
    events.sort((a, b) => a.time - b.time);
  }
}
