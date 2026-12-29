import type { FrameProfile } from "./frameProfile";

// Compare the output grid only. Motion, lighting changes and edits can all
// produce jumps. A stable tail cannot prove convergence of a reflection pass.
const limits = {
  jumpStops: 1,
  spanStops: 0.05,
  pixelDeltaY: 0.005,
  minSamples: 4,
};
type Sample = Pick<FrameProfile, "requestedTime" | "light">;
export function meterTrend(rows: readonly Sample[]) {
  const samples = rows.slice(1); // first draw is warmup
  if (!samples.some((s) => s.light)) return undefined;
  const jumps: {
    fromSeconds: number;
    toSeconds: number;
    changeStops: number;
  }[] = [];
  let ordered = true;
  for (const [i, sample] of samples.entries()) {
    const prev = samples[i - 1];
    if (!prev) continue;
    if (sample.requestedTime <= prev.requestedTime) ordered = false;
    const delta = sample.light?.changeStops;
    if (prev.light && delta != null && Math.abs(delta) >= limits.jumpStops) {
      jumps.push({
        fromSeconds: prev.requestedTime,
        toSeconds: sample.requestedTime,
        changeStops: delta,
      });
    }
  }
  const summary = { limits, jumps };
  if (!ordered) return { ...summary, status: "non-increasing-times" as const };
  if (
    samples.length < limits.minSamples ||
    samples.some(
      (s, i) => !s.light || (i > 0 && s.light.pixelDeltaY === undefined),
    )
  )
    return { ...summary, status: "insufficient-data" as const };
  let min = Infinity,
    max = -Infinity,
    tail = 0;
  for (let i = samples.length - 1; i >= 0; i--) {
    const light = samples[i]?.light;
    if (!light) break;
    const stops = Math.log2(Math.max(0.0001, light.mean));
    min = Math.min(stops, min);
    max = Math.max(stops, max);
    if (max - min > limits.spanStops) break;
    tail++;
    if ((light.pixelDeltaY ?? Infinity) > limits.pixelDeltaY) break;
  }
  const first = samples[samples.length - tail],
    last = samples.at(-1);
  if (tail < limits.minSamples || !first || !last)
    return { ...summary, status: "changing" as const };
  return {
    ...summary,
    status: "stable" as const,
    stableFromSeconds: first.requestedTime,
    stableSpanSeconds: last.requestedTime - first.requestedTime,
    stableSamples: tail,
  };
}
export type MeterTrend = NonNullable<ReturnType<typeof meterTrend>>;
export function describeTrend(t: MeterTrend) {
  const state =
    t.status === "stable"
      ? "steady from " +
        t.stableFromSeconds +
        " s over " +
        t.stableSpanSeconds.toFixed(3) +
        " s"
      : t.status === "changing"
        ? "changing at the end of the sequence"
        : t.status === "non-increasing-times"
          ? "stability needs strictly increasing times"
          : "stability needs at least four measured frames";
  return (
    "Output brightness · " +
    t.jumps.length +
    " jumps ≥ " +
    t.limits.jumpStops +
    " stop · " +
    state +
    "."
  );
}
