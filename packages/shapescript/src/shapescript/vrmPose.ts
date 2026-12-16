// What a `dance` and a `motion` of a `vrm` share: the model's humanoid bones,
// and a pose of them over time written as ordinary pose tracks, so it plays
// and seeks as any motion does.
//
// A pose is given as how far each bone is turned from where the model's file
// has it, in the model's space, and where the hips are. A bone given no turn
// keeps its own turn on its parent.
//
// Everything is worked out here, once, for one instance: nothing is shared.
import * as THREE from "three";
import type { PoseTrack } from "./pose";
import { VRM_BONE_KEY } from "./vrm";

/** The humanoid bones of `model`, by their VRM names. */
export function vrmBones(model: THREE.Object3D): Map<string, THREE.Object3D> {
  const nodes = new Map<string, THREE.Object3D>();
  model.traverse((object) => {
    const bone: unknown = object.userData[VRM_BONE_KEY];
    if (typeof bone === "string") nodes.set(bone, object);
  });
  return nodes;
}

export interface VrmFrame {
  /** Each turned node's turn from rest, in the model's space. */
  turns: Map<THREE.Object3D, THREE.Quaternion>;
  /** Where the hips are, in the model's space. */
  hips: THREE.Vector3;
  /** Called for each node, parents first, with the matrix of what is above it
   *  in this pose: for turns that depend on where a node has come to. */
  at?(object: THREE.Object3D, above: THREE.Matrix4): void;
}

/** The tracks that pose `model` (an instance as the library made it, in a
 *  group not yet placed) as `frame` says at each of `times`. */
export function vrmPoseTracks(
  model: THREE.Object3D,
  nodes: ReadonlyMap<string, THREE.Object3D>,
  times: number[],
  frame: (time: number, key: number) => VrmFrame,
  line?: number,
): PoseTrack[] {
  model.updateMatrixWorld(true);
  const hips = nodes.get("hips");
  const restTurns = new Map(
    [...nodes.values()].map((object) => [
      object,
      object.getWorldQuaternion(new THREE.Quaternion()),
    ]),
  );
  // Every node from the model down to a humanoid bone, parents first: a bone
  // is turned in the space the ones above it have come to.
  const needed = new Set<THREE.Object3D>();
  for (const bone of nodes.values())
    for (let at = bone; at !== model; at = at.parent as THREE.Object3D)
      needed.add(at);
  const chain: THREE.Object3D[] = [];
  model.traverse((object) => {
    if (needed.has(object)) chain.push(object);
  });

  const turns = new Map<THREE.Object3D, number[]>();
  const hipsPlaces: number[] = [];
  times.forEach((time, key) => {
    const pose = frame(time, key);
    const worlds = new Map<THREE.Object3D, THREE.Matrix4>();
    for (const object of chain) {
      const above =
        worlds.get(object.parent as THREE.Object3D) ?? model.matrixWorld;
      const aboveTurn = new THREE.Quaternion();
      above.decompose(new THREE.Vector3(), aboveTurn, new THREE.Vector3());
      const place = object.position.clone();
      if (object === hips) {
        place.copy(pose.hips).applyMatrix4(above.clone().invert());
        hipsPlaces.push(place.x, place.y, place.z);
      }
      pose.at?.(object, above);
      const delta = pose.turns.get(object);
      const turn = delta
        ? aboveTurn
            .invert()
            .multiply(delta)
            .multiply(restTurns.get(object) as THREE.Quaternion)
            .normalize()
        : object.quaternion.clone();
      if (delta) {
        let keys = turns.get(object);
        if (!keys) turns.set(object, (keys = []));
        keys.push(turn.x, turn.y, turn.z, turn.w);
      }
      worlds.set(
        object,
        new THREE.Matrix4()
          .compose(place, turn, object.scale)
          .premultiply(above),
      );
    }
  });

  return [...turns].map(([target, values]): PoseTrack => {
    return {
      target,
      ...(line === undefined ? {} : { line }),
      ease: "linear",
      rest: {
        position: target.position.clone(),
        quaternion: target.quaternion.clone(),
        scale: target.scale.clone(),
      },
      turn: { times, values },
      ...(target === hips ? { position: { times, values: hipsPlaces } } : {}),
    };
  });
}
