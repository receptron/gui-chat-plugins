// A `dance { … }` of a `vrm "name"`: the dance a `rig humanoid` would dance
// (`bakeDance`, on that rig's own layout), put onto the model's humanoid bones
// as ordinary pose tracks, so it plays and seeks as any motion does.
//
//   - A rig faces +x and a VRM 1.0 +z: every turn and place is turned from the
//     one to the other.
//   - A bone's turn is the rig's turn of it, put on the model's bone as its
//     file has it (`rest`). An arm is first brought from where the file has it
//     (a T pose) to where the rig's rests, so it is not turned twice.
//   - The legs are solved on the model's own lengths, to the rig's feet scaled
//     to them, so a foot the dance has down stays down on a model of other
//     proportions.
//
// Everything is worked out here, once, for one instance: nothing is shared.
import * as THREE from "three";
import type { BakedDance } from "./dance";
import { limbOf, solveLimb, type Limb } from "./ik";
import type { PoseTrack } from "./pose";
import type { RigLayout, RigSpan } from "./rig";
import { VRM_BONE_KEY } from "./vrm";

const SIDES = ["left", "right"] as const;
type Side = (typeof SIDES)[number];

const UP = new THREE.Vector3(0, 1, 0);
const AHEAD = new THREE.Vector3(1, 0, 0);
/** From a rig's facing (+x) to a VRM's (+z). */
const FACING = new THREE.Quaternion().setFromAxisAngle(UP, -Math.PI / 2);
const BACK = FACING.clone().invert();

const sided = (side: Side, name: string): string =>
  side + name.charAt(0).toUpperCase() + name.slice(1);

/** A VRM humanoid bone, and the rig's bone that turns it. */
const BONES: readonly [string, string][] = [
  ["hips", "hips"],
  ["spine", "spine"],
  ["chest", "chest"],
  ["upperChest", "chest"],
  ["neck", "neck"],
  ["head", "head"],
  ...SIDES.flatMap((side): [string, string][] => [
    [sided(side, "upperArm"), `upper arm ${side}`],
    [sided(side, "lowerArm"), `forearm ${side}`],
    [sided(side, "hand"), `hand ${side}`],
  ]),
];

/** A foot's place and turn at a time: down through a span that has an end, and
 *  evenly from one span to the next. */
function footAt(
  spans: readonly RigSpan[],
  time: number,
): { place: THREE.Vector3; turn: THREE.Quaternion } {
  let before = spans[0] as RigSpan;
  let after: RigSpan | undefined;
  for (const span of spans) {
    if (span.from > time) {
      after = span;
      break;
    }
    before = span;
  }
  const place = new THREE.Vector3(...before.position);
  const turn = before.turn.clone();
  const left = before.to ?? before.from;
  if (after && time > left) {
    const share = (time - left) / (after.from - left);
    place.lerp(new THREE.Vector3(...after.position), share);
    turn.slerp(after.turn, share);
  }
  return { place, turn };
}

interface Leg {
  side: Side;
  limb: Limb;
  /** The model's ankle at rest, from under its hips, less the rig's scaled. */
  offset: THREE.Vector3;
  spans: readonly RigSpan[];
}

/** The pose tracks that dance `model` (an instance as the library made it,
 *  in a group not yet placed) through `baked`. */
export function vrmDanceTracks(
  model: THREE.Object3D,
  layout: RigLayout,
  baked: BakedDance,
  refuse: (why: string) => Error,
  line?: number,
): PoseTrack[] {
  model.updateMatrixWorld(true);
  const nodes = new Map<string, THREE.Object3D>();
  model.traverse((object) => {
    const bone: unknown = object.userData[VRM_BONE_KEY];
    if (typeof bone === "string") nodes.set(bone, object);
  });
  const node = (name: string): THREE.Object3D => {
    const found = nodes.get(name);
    if (!found)
      throw refuse(
        `cannot \`dance\`: the model has no humanoid bone \`${name}\``,
      );
    return found;
  };
  const restPlace = (name: string): THREE.Vector3 =>
    node(name).getWorldPosition(new THREE.Vector3());
  const restTurns = new Map(
    [...nodes.values()].map((object) => [
      object,
      object.getWorldQuaternion(new THREE.Quaternion()),
    ]),
  );
  const joints = new Map(
    layout.bones.map(({ name, at }) => [name, new THREE.Vector3(...at)]),
  );
  const joint = (name: string): THREE.Vector3 =>
    (joints.get(name) as THREE.Vector3).clone();

  const hips = node("hips");
  const hipsRest = restPlace("hips");
  /** Under the hips, on the ground: what the dance's places are measured from. */
  const middle = new THREE.Vector3(hipsRest.x, 0, hipsRest.z);
  let own = 0;
  let rigs = 0;
  for (const side of SIDES) {
    const knee = restPlace(sided(side, "lowerLeg"));
    own +=
      knee.distanceTo(restPlace(sided(side, "upperLeg"))) +
      knee.distanceTo(restPlace(sided(side, "foot")));
    rigs +=
      joint(`shin ${side}`).distanceTo(joint(`thigh ${side}`)) +
      joint(`shin ${side}`).distanceTo(joint(`foot ${side}`));
  }
  const scale = own / rigs;
  if (!(scale > 0 && Number.isFinite(scale)))
    throw refuse("cannot `dance`: the model's legs have no length");
  /** A rig's place or offset, as the model's. */
  const scaled = (place: THREE.Vector3): THREE.Vector3 =>
    place.applyQuaternion(FACING).multiplyScalar(scale);

  // What brings each arm bone from the file's pose to the rig's rest.
  const straighten = new Map<string, THREE.Quaternion>();
  for (const side of SIDES) {
    const chain = [
      ["upperArm", "upper arm"],
      ["lowerArm", "forearm"],
      ["hand", "hand"],
    ] as const;
    for (const index of [0, 1] as const) {
      const [from, rig] = chain[index];
      const [to, rigTo] = chain[index + 1] as (typeof chain)[number];
      const has = restPlace(sided(side, to))
        .sub(restPlace(sided(side, from)))
        .applyQuaternion(BACK)
        .normalize();
      const wants = joint(`${rigTo} ${side}`)
        .sub(joint(`${rig} ${side}`))
        .normalize();
      straighten.set(
        `${rig} ${side}`,
        new THREE.Quaternion().setFromUnitVectors(has, wants),
      );
    }
    // (A hand goes with its forearm: its own direction is not given.)
    straighten.set(
      `hand ${side}`,
      straighten.get(`forearm ${side}`) as THREE.Quaternion,
    );
  }

  const legs: Leg[] = SIDES.map((side) => {
    const [upper, lower, foot] = ["upperLeg", "lowerLeg", "foot"].map((name) =>
      restPlace(sided(side, name)),
    ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    return {
      side,
      limb: limbOf(
        lower.clone().sub(upper),
        foot.clone().sub(lower),
        new THREE.Vector3(0, 0, 1),
      ),
      offset: foot
        .clone()
        .sub(middle)
        .sub(scaled(joint(`foot ${side}`))),
      spans: baked.spans.get(`foot ${side}`) as RigSpan[],
    };
  });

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
  const hipsMotion = baked.motions.get("hips");
  baked.times.forEach((time, key) => {
    // The rig's bones, each turned in the skeleton's space.
    const rig = new Map<string, THREE.Quaternion>();
    for (const { name, parent } of layout.bones) {
      const turn = new THREE.Quaternion();
      const keys = baked.motions.get(name)?.turn;
      if (keys) turn.fromArray(keys, key * 4);
      const above = parent === undefined ? undefined : rig.get(parent);
      rig.set(name, above ? above.clone().multiply(turn) : turn);
    }
    /** How far each of the model's nodes is turned from rest, in its space. */
    const wanted = new Map<THREE.Object3D, THREE.Quaternion>();
    const want = (object: THREE.Object3D, turn: THREE.Quaternion): void => {
      wanted.set(object, turn);
    };
    const facing = (turn: THREE.Quaternion): THREE.Quaternion =>
      FACING.clone().multiply(turn).multiply(BACK);
    for (const [bone, from] of BONES) {
      const object = nodes.get(bone);
      if (!object) continue;
      const turn = (rig.get(from) as THREE.Quaternion).clone();
      const straight = straighten.get(from);
      if (straight) turn.multiply(straight);
      want(object, facing(turn));
    }

    const hipsPlace = scaled(
      new THREE.Vector3().fromArray(hipsMotion?.position ?? [], key * 3),
    ).add(hipsRest);
    const worlds = new Map<THREE.Object3D, THREE.Matrix4>();
    for (const object of chain) {
      const above =
        worlds.get(object.parent as THREE.Object3D) ?? model.matrixWorld;
      const aboveTurn = new THREE.Quaternion();
      above.decompose(new THREE.Vector3(), aboveTurn, new THREE.Vector3());
      const place = object.position.clone();
      if (object === hips) {
        place.copy(hipsPlace).applyMatrix4(above.clone().invert());
        hipsPlaces.push(place.x, place.y, place.z);
      }
      for (const { side, limb, offset, spans } of legs) {
        if (object !== nodes.get(sided(side, "upperLeg"))) continue;
        const foot = footAt(spans, time);
        const ahead = AHEAD.clone().applyQuaternion(foot.turn);
        const yaw = new THREE.Quaternion().setFromAxisAngle(
          UP,
          Math.atan2(-ahead.z, ahead.x),
        );
        const target = scaled(foot.place)
          .add(middle)
          .add(offset.clone().applyQuaternion(yaw));
        const solved = solveLimb(
          { ...limb, pole: new THREE.Vector3(0, 0, 1).applyQuaternion(yaw) },
          target.sub(place.clone().applyMatrix4(above)),
        );
        want(object, solved.first);
        want(node(sided(side, "lowerLeg")), solved.second);
        want(node(sided(side, "foot")), facing(foot.turn));
      }
      const delta = wanted.get(object);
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
      turn: { times: baked.times, values },
      ...(target === hips
        ? { position: { times: baked.times, values: hipsPlaces } }
        : {}),
    };
  });
}
