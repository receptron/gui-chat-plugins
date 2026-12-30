// Idle acting is additive in bone space; do not move the root or foot targets.
// Build the same tracks for the browser and the local CLI at construction.
import * as THREE from "three";
import type { AnimeFacePlan, AnimeGazeFace } from "./anime";
import { animeGazeLook } from "./animeGaze";
import { MAX_POSE_KEYS, type PoseEffect } from "./pose";
import type { BakedClip, RigSpan } from "./rig";
import type { Expression, RigNode } from "./types";

type Life = NonNullable<RigNode["life"]>;
export function readLife(input: Life, evaluate: (e: Expression) => number) {
  const values = {
    seed: 1,
    breathing: 0.6,
    blink: 0.65,
    eyeMotion: 0.4,
    weightShift: 0.35,
    secondaryMotion: 0.4,
  };
  for (const key of Object.keys(values) as (keyof Life)[]) {
    const line = input[key];
    if (!line) continue;
    const n = evaluate(line.value);
    if (
      key === "seed"
        ? !Number.isSafeInteger(n) || n < 0 || n > 4294967295
        : !(n >= 0 && n <= 1)
    )
      throw Error(
        "life " +
          key +
          " (line " +
          line.line +
          ") needs " +
          (key === "seed" ? "an integer 0..4294967295" : "a number 0..1"),
      );
    values[key] = n;
  }
  return values;
}
// Independent random lanes avoid shifting the body when blink rate changes.
function sample(seed: number, i: number) {
  let x = seed ^ Math.imul(i + 1, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export function animeLife(
  input: Life,
  evaluate: (e: Expression) => number,
  plan: AnimeFacePlan,
  explicitBlink: boolean,
  moved?: Pick<BakedClip, "times" | "motions" | "spans">,
) {
  const settings = readLife(input, evaluate);
  const { seed, breathing, weightShift, secondaryMotion, blink } = settings;
  const { duration } = plan;
  if (!(duration > 0 && duration <= 120))
    throw Error("life needs a rig duration of up to 120 seconds");
  if (!explicitBlink) {
    plan.every = 0;
    if (blink > 0) {
      const gap = 2.4 / blink;
      let i = 0;
      for (
        let t = gap * (0.32 + 0.42 * sample(seed, 10));
        t < duration - 0.22;
        t += gap * (0.66 + 0.68 * sample(seed, 11 + i++))
      ) {
        if (
          !plan.blinks.some((b) => Math.abs(b - t) < 0.35) &&
          !plan.winks.some((w) => Math.abs(w.time - t) < 0.68)
        )
          plan.blinks.push(t);
      }
      plan.blinks.sort((a, b) => a - b);
    }
  }
  const n = Math.min(MAX_POSE_KEYS - 1, Math.ceil(duration * 14));
  const times =
    moved?.times ?? Array.from({ length: n + 1 }, (_, i) => (duration * i) / n);
  const motions = new Map(moved?.motions);
  const cycle = (seconds: number, channel: number, t: number) =>
    Math.sin(
      2 *
        Math.PI *
        ((Math.max(1, Math.round(duration / seconds)) * t) / duration +
          sample(seed, channel)),
    );
  const q = new THREE.Quaternion();
  const delta = new THREE.Quaternion();
  const angle = new THREE.Euler();
  for (const name of ["spine", "chest", "neck", "head"]) {
    const source = motions.get(name);
    const turn: number[] = [];
    times.forEach((t, i) => {
      const delay =
        (name === "head" ? 0.22 : name === "neck" ? 0.12 : 0) * secondaryMotion;
      const u = t - delay;
      const breath =
        breathing * (0.022 * cycle(3.8, 0, u) + 0.004 * cycle(1.9, 1, u));
      const lean =
        weightShift * (0.04 * cycle(6.8, 2, u) + 0.01 * cycle(3.1, 3, u));
      const nod = secondaryMotion * 0.025 * cycle(2.9, 4, u);
      if (name === "spine") angle.set(lean, 0, breath * 0.4);
      else if (name === "chest") angle.set(-0.35 * lean, lean * 0.3, breath);
      else if (name === "neck") angle.set(-0.4 * lean, 0, -breath * 0.7);
      else angle.set(-0.2 * lean, nod, -breath * 0.45 + nod * 0.4);
      if (source) q.fromArray(source.turn, 4 * i);
      else q.identity();
      q.multiply(delta.setFromEuler(angle)).toArray(turn, i * 4);
    });
    motions.set(name, { ...source, turn });
  }
  return {
    settings,
    duration,
    motion: {
      motions,
      times,
      spans: moved?.spans ?? new Map<string, RigSpan[]>(),
    },
  };
}

export function lifeEyes(
  head: THREE.Object3D,
  face: AnimeGazeFace,
  { duration, settings: { seed, eyeMotion } }: ReturnType<typeof animeLife>,
): PoseEffect {
  const eyes = animeGazeLook(head, face);
  const stops = Math.max(1, Math.round(duration / 1.27));
  return {
    end: duration,
    seek(time) {
      if (!eyes || !eyeMotion) return;
      const phase = ((time % duration) / duration) * stops;
      const i = Math.floor(phase);
      const f = THREE.MathUtils.smoothstep(phase - i, 0.85, 0.95);
      const value = (k: number) =>
        THREE.MathUtils.lerp(
          sample(seed, 400 + 2 * i + k),
          sample(seed, 400 + 2 * ((i + 1) % stops) + k),
          f,
        ) *
          2 -
        1;
      eyes.set(value(0) * 0.135, value(1) * 0.088, eyeMotion, eyeMotion);
    },
  };
}
