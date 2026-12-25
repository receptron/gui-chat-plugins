// Comparing what two builds say (`sceneInfoOf`): everything is the script's
// but `usage.durationMs.used`, the milliseconds the build took, which is the
// clock's and differs from one build to the next (0 and 1 ms, on Node 22).
// So two builds are compared without it, and with all the rest: every other
// budget's `used` and `limit`, and the limit of the time too.

import type { ShapeScriptSceneInfo } from "../src/shapescript/toThreeJS";

/** A build's info without the time it took. Nothing else is left out, and
 *  the info given is not changed. */
export function withoutElapsed(info: ShapeScriptSceneInfo) {
  if (!info.usage) return info;
  const { limit } = info.usage.durationMs;
  return {
    ...info,
    // (`used` is left out, not set to 0: an info that has not been through
    // here does not equal one that has.)
    usage: {
      ...info.usage,
      durationMs: { limit },
    },
  };
}
