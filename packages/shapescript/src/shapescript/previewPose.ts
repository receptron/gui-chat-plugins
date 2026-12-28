import type { BufferGeometry, Object3D } from "three";

// The optional View preview loads a second bundle (and Three instance).
// Only link corresponding CPU effects on two builds of the same script.
const key = Symbol.for("mulmo3d.previewPose.v1");
type Pose = {
  kind: "wind" | "water";
  geometry: BufferGeometry;
  time?: number;
  source?: Pose;
};
type AnimatedGeometry = BufferGeometry & { [key]?: Pose };

export function previewPose(geometry: AnimatedGeometry, kind: Pose["kind"]) {
  const pose: Pose = { kind, geometry };
  geometry[key] = pose;
  return (time: number) => {
    pose.time = time;
    const source = pose.source;
    if (!source || time !== source.time) return false;
    // Copy into renderer-owned buffers. A seek during initialization or
    // WebGL fallback must never write through to the other renderer.
    for (const name of kind === "water"
      ? ["position", "normal"]
      : ["position"]) {
      const target = geometry.getAttribute(name);
      target.array.set(source.geometry.getAttribute(name).array);
      target.needsUpdate = true;
    }
    geometry.boundingBox = source.geometry.boundingBox?.clone() ?? null;
    geometry.boundingSphere = source.geometry.boundingSphere?.clone() ?? null;
    return true;
  };
}

function effects(root: Object3D) {
  const result: Pose[] = [];
  root.traverse((node) => {
    const pose = (node as Object3D & { geometry?: AnimatedGeometry })
      .geometry?.[key];
    if (pose) result.push(pose);
  });
  return result;
}

export function linkPreviewPose(model: Object3D, host: Object3D) {
  const sources = effects(host);
  const targets = effects(model);
  if (sources.length !== targets.length) return;
  for (const [i, target] of targets.entries()) {
    const source = sources[i];
    if (
      !source ||
      source.kind !== target.kind ||
      source.geometry.getAttribute("position").count !==
        target.geometry.getAttribute("position").count
    )
      return;
  }
  targets.forEach((target, i) => {
    const source = sources[i];
    if (source) target.source = source;
  });
}
