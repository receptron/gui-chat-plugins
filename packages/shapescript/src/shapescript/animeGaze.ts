// A `gaze` of a `rig anime`: a `vrm`'s (`vrmGaze.ts`), on the rig's own bones.
// The line, its numbers, its limits and its effect are that one's; what is
// here is what the rig has in place of a VRM's:
//
//  - It faces +X, where a VRM 1.0 faces +Z: each bone's rest is read turned
//    by the difference, so that the effect's "ahead" is the rig's.
//  - It has no eye bones. Its eyes are drawn on its head, so its irises are
//    moved as a VRM's painted eyes are shown (`VrmExpressionLookAt`): each
//    iris, with its pupil and glints, slides over the face's own surface.
//  - Its skins bend at joints that go half a bone's way: those of the bones
//    turned are turned half as far.
//
// Nothing is kept from one seek to the next: a time gives the same pose
// however it is reached, across a camera's cuts too.

import * as THREE from "three";
import type { AnimeGazeFace } from "./anime";
import type { VrmExpressionLookAt } from "./vrmFace";
import { VRM_GAZE_EYE_LIMIT, turnIn, type VrmGazeRig } from "./vrmGaze";

/** The turn that takes a VRM's ahead (+Z) to a rig's (+X). */
const FACING = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(0, 1, 0),
  Math.PI / 2,
);

/** How far an iris slides at the most an eye turns (`VRM_GAZE_EYE_LIMIT`),
 *  across and up, in head units: within its eye's opening, whose lashes hide
 *  what of its rim the lid would cut. */
export const ANIME_IRIS_REACH = [0.016, 0.005] as const;

const clamp = (value: number): number => Math.min(1, Math.max(-1, value));

/** A drawn face's irises as a look: undefined where it drew none (a head
 *  left `bare`, or eyes that are a picture's). */
export function animeGazeLook(
  head: THREE.Object3D,
  face: AnimeGazeFace,
): VrmExpressionLookAt | undefined {
  const irises = face.irises.flatMap(({ name, surface }) => {
    const node = head.getObjectByName(name);
    return node
      ? [
          {
            node,
            surface,
            rest: surface(0, 0),
            // (Where its own lines stand it: the turn is added to that.)
            home: {
              position: node.position.clone(),
              quaternion: node.quaternion.clone(),
            },
          },
        ]
      : [];
  });
  if (irises.length === 0) return undefined;
  const middle = new THREE.Vector3();
  for (const { centre } of face.irises)
    middle.add(new THREE.Vector3(...centre));
  middle.divideScalar(face.irises.length);
  const turn = new THREE.Quaternion();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const place = new THREE.Vector3();
  return {
    offset: middle,
    missing: [],
    set(yaw, pitch, yawShare, pitchShare) {
      // To the figure's left is toward -Z, which is "across" below 0.
      const across =
        -ANIME_IRIS_REACH[0] * clamp(yaw / VRM_GAZE_EYE_LIMIT[0]) * yawShare;
      const up =
        ANIME_IRIS_REACH[1] * clamp(pitch / VRM_GAZE_EYE_LIMIT[1]) * pitchShare;
      for (const { node, surface, rest, home } of irises) {
        node.position.copy(home.position);
        node.quaternion.copy(home.quaternion);
        if (!(Math.abs(across) > 0 || Math.abs(up) > 0)) continue;
        // The patch of the face under it, carried to where it looks: moved
        // there and tilted as the face is there, so it stays its own lift off
        // the skin, over the white and under the lashes.
        const moved = surface(across, up);
        turn.setFromUnitVectors(
          from.set(...rest.normal),
          to.set(...moved.normal),
        );
        place
          .set(...moved.at)
          .sub(from.set(...rest.at).applyQuaternion(turn))
          .applyQuaternion(home.quaternion);
        node.position.add(place);
        node.quaternion.multiply(turn);
      }
    },
  };
}

/** A rig's bones as a gaze turns them: `bone` finds one by its name, and
 *  `halfOf` the half joint beside it, where a skin bends there. */
export function animeGazeRig(
  space: THREE.Object3D,
  bone: (name: string) => THREE.Object3D | undefined,
  halfOf: (node: THREE.Object3D) => THREE.Object3D | undefined,
  look?: VrmExpressionLookAt,
): VrmGazeRig {
  const missing: string[] = [];
  const back = FACING.clone().invert();
  const read = (node: THREE.Object3D) => ({
    node,
    // (As a VRM's bone would rest, were it this one: facing +Z.)
    rest: back.clone().multiply(turnIn(space, node)),
  });
  const named = (name: string) => {
    const node = bone(name);
    if (node) return read(node);
    missing.push(name);
    return undefined;
  };
  const neck = named("neck");
  const head = named("head");
  const torso = named("chest");
  const top = (neck ?? head)?.node.parent;
  const turned = [torso, neck, head].flatMap((each) => (each ? [each] : []));
  const halves = new Map<THREE.Object3D, THREE.Object3D>();
  for (const { node } of turned) {
    const half = halfOf(node);
    if (half) halves.set(node, half);
  }
  return {
    space,
    ...(torso ? { torso } : {}),
    ...(neck ? { neck } : {}),
    ...(head ? { head } : {}),
    ...(top ? { chest: read(top) } : {}),
    eyes: [],
    ...(look ? { painted: look } : {}),
    own: new Map(
      turned.map(({ node }) => [node, node.quaternion.clone()] as const),
    ),
    missing,
    ...(halves.size > 0 ? { halves } : {}),
  };
}
