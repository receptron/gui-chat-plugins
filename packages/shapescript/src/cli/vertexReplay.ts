import { Box3, type Object3D } from "three";
import { appendPoseEffect } from "../shapescript/pose";
import { createVertexCache } from "./vertexCache";

export function attachVertexCache(model: Object3D, text?: string) {
  if (text === undefined) return;
  const take = createVertexCache(text);
  model.add(take.mesh);
  appendPoseEffect(model, { end: take.duration, seek: take.seek });
  return take.bounds;
}
export function replayReach(model: Object3D, room?: Box3, bounds?: Box3) {
  return bounds
    ? (room ?? new Box3().setFromObject(model)).union(bounds)
    : (room ?? null);
}
