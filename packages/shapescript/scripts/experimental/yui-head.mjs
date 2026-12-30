import { MathUtils } from "three";

// Move along the reference portrait's viewing axis. This leaves projected
// x and y unchanged even for the moving eye, lip and hair meshes.
export const portraitSlope = Math.tan(0.05);
export function depthOffset(y, z) {
  const { smoothstep } = MathUtils;
  // Fade out at the nape to keep the neck attachment and the chin fixed.
  // The front of the face, including both irises, stays at its original depth.
  const nape = smoothstep(y, -92, -40);
  const rear = 23 * smoothstep(-z, 7, 97);
  const ear = 6 * smoothstep(55 - z, 0, 42);
  return nape * (rear + ear);
}
