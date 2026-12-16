// The bones whose places are kept for each motion, and the shape of the
// generated data (src/motionData.ts).
import type { AniMotion } from "./ani";

export const MOTION_BONES = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "head",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "leftToes",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
  "rightToes",
] as const;

export type MotionBone = (typeof MOTION_BONES)[number];

export type MotionData = {
  source: {
    repository: string;
    commit: string;
    sha256: Record<string, string>;
  };
  /** Frames a second; the last frame is at the motion's duration. */
  rate: number;
  bones: readonly MotionBone[];
  motions: Record<
    AniMotion,
    {
      duration: number;
      events: {
        takeoff: number | null;
        apex: number | null;
        landing: number | null;
      };
      /** Per frame: x, y, z of each of `bones`, in millimetres. */
      positions: number[][];
      /** Per frame: how far the lowest point of her shoes is above the ground,
       *  in millimetres. */
      clearance: number[];
    }
  >;
};
