import type { FrameProfile } from "./frameProfile";
import type { ExposureTrack } from "../display/exposure";

// Output-referred measurements cannot invert a filmic tone curve. Suggest a
// conservative first pass and leave the author's settings untouched.
export function exposureAdvice(
  rows: readonly FrameProfile[],
  track: ExposureTrack,
  duration: number,
  statistic: "mean" | "trimmedMean" = "mean",
) {
  if (track.autoexposure || track.exposureKeys || !duration) return;
  const samples = rows.slice(1);
  if (samples.length < 2) return;
  const keys: string[] = [];
  let last = -1,
    stops = 0;
  for (const { light, requestedTime: t } of samples) {
    const brightness = light?.[statistic];
    if (
      brightness === undefined ||
      !Number.isFinite(brightness) ||
      brightness < 0 ||
      !Number.isFinite(t) ||
      t <= last ||
      t < 0 ||
      t > duration ||
      t > 3600
    )
      return;
    const goal = Math.max(
      -2,
      Math.min(2, 0.5 * Math.log2(0.18 / Math.max(0.001, brightness))),
    );
    const step = 2 * (t - Math.max(0, last));
    stops =
      t === 0 ? goal : Math.max(stops - step, Math.min(stops + step, goal));
    const value = Math.max(0.01, Math.min(16, track.exposure * 2 ** stops));
    keys.push("exposureKey " + t + " " + value.toFixed(5));
    last = t;
  }
  return keys;
}
