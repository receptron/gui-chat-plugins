// The script's `swarm` blocks, as the converter left them with the model:
// what each asked for (a report's, a tool's) and the group the renderer made
// of it (`swarmView.ts`), which stands in the model itself and is moved by
// the model's seeks (`pose.ts`). Kept out of `userData`, which an export
// writes into its file.
import type * as THREE from "three";
import type { SwarmViewSpec } from "./swarmView";

/** The most `swarm` blocks a script has, the most they have between them,
 *  and the longest one runs, in seconds. */
export const MAX_SWARMS = 4;
export const MAX_SWARM_COUNT = 500;
export const MAX_SWARM_SECONDS = 20;
export const LOCAL_SWARM_COUNT = 10_000;
export const MAX_MEMBER_SECONDS = MAX_SWARM_COUNT * MAX_SWARM_SECONDS;
/** The widest a side of a `spawn` box is, the farthest one sees (m), and the
 *  most a `separation`, an `alignment` or a `cohesion` weighs. */
export const MAX_SWARM_SPAWN = 1000;
export const MAX_SWARM_PERCEPTION = 100;
export const MAX_SWARM_WEIGHT = 100;

/** What a `swarm` says of itself that says nothing: the lines of
 *  `swarm Shoal { … }` in the plan's example. */
export const SWARM_DEFAULTS = {
  count: 100,
  seed: 42,
  spawn: [4, 4, 4],
  duration: 8,
  perception: 1.2,
  spacing: 0.35,
  separation: 4,
  alignment: 1.2,
  cohesion: 0.8,
} as const;

/** One `swarm` of a script: what the renderer was given, the block each one
 *  is drawn as, and the line it was written on. */
export interface ScriptSwarm extends SwarmViewSpec {
  line: number;
  model: string;
  behavior: "Boids";
}

interface SceneSwarms {
  info: ScriptSwarm[];
  objects: THREE.Object3D[];
}

const SWARMS = new WeakMap<THREE.Object3D, SceneSwarms>();

/** The converter's: the swarms of `model`, and the group drawn for each. */
export function setSwarms(
  model: THREE.Object3D,
  info: ScriptSwarm[],
  objects: THREE.Object3D[],
): void {
  SWARMS.set(model, { info, objects });
}

/** The `swarm` blocks of a converted model: absent for one with none. */
export function swarmsOf(model: THREE.Object3D): ScriptSwarm[] | undefined {
  return SWARMS.get(model)?.info;
}

/** The groups a seek moves the swarms of `model` in, each in the model's
 *  own tree: none for a model with no `swarm`. */
export function swarmObjectsOf(model: THREE.Object3D): THREE.Object3D[] {
  return SWARMS.get(model)?.objects ?? [];
}

/** The swarms in a sentence, for the agent that wrote them. */
export function describeSwarms(info: readonly ScriptSwarm[]): string {
  if (info.length === 0) return "";
  const each = info.map(
    ({ name, model, count, seed, duration }) =>
      `${name} (${count} of ${model}, seed ${seed}, ${duration} s)`,
  );
  return `${info.length === 1 ? "Swarm" : "Swarms"}: ${each.join("; ")}.`;
}
