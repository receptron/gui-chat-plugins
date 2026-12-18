import * as THREE from "three";
import { poseMatrixAt, type PoseTrack } from "./pose";
import { secondaryRigs } from "./vrm";

// Integrate forward once. Scrubbing, playback and recording then interpolate
// the same rotations even when a browser drops frames.
export function secondaryTracks(
  model: THREE.Object3D,
  tracks: readonly PoseTrack[],
  seconds: number,
  weight: number,
): PoseTrack[] {
  const make = secondaryRigs.get(model);
  if (!make || !seconds || !weight) return [];
  const rig = make();
  const count = Math.ceil(seconds * 30);
  const times = Array.from(
    { length: count + 1 },
    (_, i) => (i * seconds) / count,
  );
  const snapshot = (o: THREE.Object3D) => ({
    position: o.position.clone(),
    quaternion: o.quaternion.clone(),
    scale: o.scale.clone(),
  });
  const motion = tracks.filter(
    (t) => t.target === model.parent || model.getObjectById(t.target.id),
  );
  const saved = motion.map((t) => snapshot(t.target));
  const baked = rig.bones.map((target) => ({
    target,
    rest: snapshot(target),
    ease: "linear" as const,
    turn: { times, values: [] as number[] },
  }));
  try {
    if (baked.length * count > 1500000)
      throw new Error("Too many secondary motion keys");
    for (const time of times) {
      motion.forEach((t) =>
        poseMatrixAt(t, time).decompose(
          t.target.position,
          t.target.quaternion,
          t.target.scale,
        ),
      );
      model.updateWorldMatrix(true, true);
      if (time === 0) rig.start();
      else rig.step(seconds / count);
      for (const { target, rest, turn } of baked) {
        const q = rest.quaternion.clone().slerp(target.quaternion, weight);
        if (!Number.isFinite(q.lengthSq()))
          throw new Error("Invalid spring rotation");
        turn.values.push(q.x, q.y, q.z, q.w);
      }
    }
    return baked;
  } finally {
    rig.dispose();
    const reset = (o: THREE.Object3D, r: ReturnType<typeof snapshot>) => {
      o.position.copy(r.position);
      o.quaternion.copy(r.quaternion);
      o.scale.copy(r.scale);
    };
    motion.forEach((t, i) =>
      reset(t.target, saved[i] as ReturnType<typeof snapshot>),
    );
    baked.forEach((t) => reset(t.target, t.rest));
    model.updateWorldMatrix(true, true);
  }
}
