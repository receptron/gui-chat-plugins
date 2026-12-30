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

// Suggest checks, never rewrite the scene. Names can repeat, so preserve IDs.
// Container groups don't own their named children's pixels.
export function suggestChecks(
  frame: Inspection,
  repeat?: { identicalPng: boolean },
) {
  const checks: {
    code: string;
    objectId?: number;
    frontId?: number;
    advice: string;
  }[] = [];
  if (repeat?.identicalPng === false)
    checks.push({
      code: "repeat-mismatch",
      advice:
        "Render this time in a fresh process and compare with the first PNG. Check seek history and seeds.",
    });
  const parents = new Set(frame.objects.map((o) => o.parent));
  for (const obj of frame.objects) {
    if (!obj.name || parents.has(obj.id)) continue;
    const objectId = obj.id;
    if (obj.outsideFrustum && !obj.visible)
      checks.push({
        objectId,
        code: "outside-frustum",
        advice:
          "Check camera aim, field of view and clipping distances at this time.",
      });
    else if (obj.occluded && !obj.visible) {
      const frontId = obj.occlusionSample?.frontId;
      const blocker =
        frontId === undefined ? undefined : frame.objects[frontId - 1];
      checks.push({
        objectId,
        code: "occluded",
        ...(frontId ? { frontId } : {}),
        advice:
          "Check the sightline past " +
          (blocker?.name ?? "the foreground") +
          " at the sampled pixel. Try a lateral camera move.",
      });
    } else if (obj.visible && obj.pixels < 9)
      checks.push({
        objectId,
        code: "small-projection",
        advice:
          "Fewer than nine pixels. Try a closer camera or a higher output resolution.",
      });
    else if (
      obj.visible &&
      obj.pixels >= 64 &&
      obj.meanLuminance !== undefined &&
      obj.meanLuminance < 0.005
    )
      checks.push({
        objectId,
        code: "dark-subject",
        advice:
          "Check whether this silhouette is intentional. Compare a fill light with the same framing.",
      });
  }
  return checks;
}
