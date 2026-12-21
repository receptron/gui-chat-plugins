// A stand-in for an avatar where its file is not: a figure of boxes with the
// humanoid bones a `motion`, a `dance` or a `gesture` moves, and motions of
// the right length that hold it still. The server checks a script with it (nothing is fetched or
// decoded there), and the view asks it which files a script needs before it
// fetches any. It is not the avatar: nothing measured or drawn of it is.
import * as THREE from "three";
import type { VrmLibrary } from "@gui-chat-plugin/shapescript";
import {
  ANI_AVATAR,
  ANI_MOTION_SECONDS,
  ANI_MOTIONS,
  isAvatarRef,
  MOST_ANI,
  motionFile,
} from "./ani";

/** The engine's mark on a humanoid bone (its `VRM_BONE_KEY`). */
const BONE_KEY = "shapescriptVrmBone";

const HIPS_HEIGHT = 0.9;

type Place = [number, number, number];

/** name, parent, place from the parent, box size (facing +Z, in a T pose). */
const BONES: readonly [string, string | null, Place, Place][] = [
  ["hips", null, [0, HIPS_HEIGHT, 0], [0.26, 0.14, 0.16]],
  ["spine", "hips", [0, 0.12, 0], [0.22, 0.14, 0.14]],
  ["chest", "spine", [0, 0.15, 0], [0.28, 0.16, 0.18]],
  ["upperChest", "chest", [0, 0.13, 0], [0.3, 0.12, 0.18]],
  ["neck", "upperChest", [0, 0.1, 0], [0.08, 0.08, 0.08]],
  ["head", "neck", [0, 0.1, 0], [0.2, 0.22, 0.2]],
  ...(["left", "right"] as const).flatMap(
    (side): [string, string, Place, Place][] => {
      const x = side === "left" ? 1 : -1;
      return [
        [
          `${side}UpperArm`,
          "upperChest",
          [0.17 * x, 0.02, 0],
          [0.2, 0.07, 0.07],
        ],
        [
          `${side}LowerArm`,
          `${side}UpperArm`,
          [0.25 * x, 0, 0],
          [0.2, 0.06, 0.06],
        ],
        [`${side}Hand`, `${side}LowerArm`, [0.23 * x, 0, 0], [0.1, 0.04, 0.08]],
        [`${side}UpperLeg`, "hips", [0.09 * x, -0.04, 0], [0.12, 0.36, 0.12]],
        [`${side}LowerLeg`, `${side}UpperLeg`, [0, -0.4, 0], [0.1, 0.36, 0.1]],
        [`${side}Foot`, `${side}LowerLeg`, [0, -0.39, 0], [0.1, 0.07, 0.22]],
      ];
    },
  ),
];

/** The other humanoid bones a `gesture bone` may name, parent first. They
 *  have no box, so the stand-in's size and counts are those of `BONES`. */
const BARE_BONES: readonly [string, string][] = [
  ["jaw", "head"],
  ...(["left", "right"] as const).flatMap((side): [string, string][] => [
    [`${side}Eye`, "head"],
    [`${side}Shoulder`, "upperChest"],
    [`${side}Toes`, `${side}Foot`],
    ...["Thumb", "Index", "Middle", "Ring", "Little"].flatMap(
      (finger): [string, string][] => {
        const joints =
          finger === "Thumb"
            ? ["Metacarpal", "Proximal", "Distal"]
            : ["Proximal", "Intermediate", "Distal"];
        return joints.map((joint, index): [string, string] => [
          `${side}${finger}${joint}`,
          index ? `${side}${finger}${joints[index - 1]}` : `${side}Hand`,
        ]);
      },
    ),
  ]),
];

function figure(): THREE.Object3D {
  const root = new THREE.Group();
  const made = new Map<string, THREE.Object3D>();
  const material = new THREE.MeshStandardMaterial();
  for (const [name, parent, at, size] of BONES) {
    const bone = new THREE.Group();
    bone.position.set(...at);
    bone.userData[BONE_KEY] = name;
    bone.add(new THREE.Mesh(new THREE.BoxGeometry(...size), material));
    (parent ? (made.get(parent) as THREE.Object3D) : root).add(bone);
    made.set(name, bone);
  }
  for (const [name, parent] of BARE_BONES) {
    const bone = new THREE.Group();
    bone.userData[BONE_KEY] = name;
    (made.get(parent) as THREE.Object3D).add(bone);
    made.set(name, bone);
  }
  return root;
}

export interface StandIn {
  library: VrmLibrary;
  /** What the build asked for: the files a browser needs to draw it. Empty
   *  for a script that places no avatar. */
  used: Set<string>;
}

/** A library for one build. */
export function standIn(): StandIn {
  const used = new Set<string>();
  let placed = 0;
  // The engine asks `names.includes(name)`, and the library's references
  // cannot be listed: any well-formed one is taken. (The list itself, which
  // the engine's refusal says, is still Ani alone.)
  const names = Object.assign([ANI_AVATAR, "HatenaSensei.vrm"], {
    includes: (name: string) =>
      name === ANI_AVATAR || name === "HatenaSensei.vrm" || isAvatarRef(name),
  });
  return {
    used,
    library: {
      names,
      create(name) {
        if (++placed > MOST_ANI) {
          const error = new Error(
            `The script places a \`vrm\` more than ${MOST_ANI} times`,
          );
          error.name = "ShapeScriptLimitError";
          throw error;
        }
        used.add(name);
        return figure();
      },
      motionNames: ANI_MOTIONS.map(motionFile),
      motion(file) {
        const name = ANI_MOTIONS.find((one) => motionFile(one) === file);
        if (!name) throw new Error(`There is no motion "${file}"`);
        used.add(file);
        return {
          duration: ANI_MOTION_SECONDS[name],
          hipsHeight: HIPS_HEIGHT,
          sample: () => ({
            turns: new Map([["hips", new THREE.Quaternion()]]),
            hips: new THREE.Vector3(0, HIPS_HEIGHT, 0),
          }),
        };
      },
    },
  };
}
