import type { Inspection, InspectedObject } from "./passData";

export function visibilityState(obj: InspectedObject) {
  if (obj.visible) return "visible";
  if (!obj.drawables) return "no-drawables";
  if (obj.outsideFrustum) return "outside-frustum";
  if (obj.occluded) return "occluded";
  return "inconclusive";
}

// Retain at most the last inspection plus a short hash per requested time.
// Repeated requests compare against the first occurrence, even after a rewind.
export function frameEvidence() {
  const first = new Map<number, { image: string; hash: string }>();
  let previous: { image: string; frame: Inspection } | undefined;
  return (
    frame: Inspection,
    requestedTime: number,
    image: string,
    hash: string,
  ) => {
    const same = first.get(requestedTime);
    if (!same) first.set(requestedTime, { image, hash });
    const prior = previous;
    previous = { image, frame };
    if (!prior) return;
    const changes = [];
    for (const obj of frame.objects) {
      const old = prior.frame.objects[obj.id - 1];
      if (
        !old ||
        old.id !== obj.id ||
        old.parent !== obj.parent ||
        old.name !== obj.name
      )
        continue;
      const from = visibilityState(old),
        to = visibilityState(obj);
      if (from !== to)
        changes.push({
          id: obj.id,
          name: obj.name,
          from,
          to,
          previousPixels: old.pixels,
          pixels: obj.pixels,
        });
    }
    return {
      ...(same
        ? { repeat: { image: same.image, identicalPng: same.hash === hash } }
        : {}),
      previous: {
        image: prior.image,
        time: prior.frame.time,
        ...(frame.camera && prior.frame.camera
          ? {
              cameraChanged:
                JSON.stringify(frame.camera) !==
                JSON.stringify(prior.frame.camera),
            }
          : {}),
        visibilityChanges: changes,
      },
    };
  };
}
