// Hints for re-sampling the finished image, including unnamed geometry,
// shading and post-processing. A hold or a flash may be intentional. Equal
// samples also say nothing about motion in between (a loop, for example).
import { between } from "./motionReview";
import type { SheetChange } from "./sheet";

type Difference = Omit<SheetChange, "time">;
interface Pair extends Difference {
  from: number;
  to: number;
}
interface SampleHint {
  kind: "near-duplicate" | "abrupt-change" | "flash";
  from: number;
  to: number;
  peak?: number;
  recheck: number[];
}

interface Hint extends SampleHint {
  inspectTimes: number[];
  fromFrame?: number;
  peakFrame?: number;
  toFrame?: number;
}

// Include the actual evidence when sampling more densely. Rechecking only
// the in-between times can miss the very frame that triggered a flash.
function focus(hint: SampleHint, fps?: number): Hint {
  const { from, peak, to, recheck } = hint;
  const inspectTimes = [from, ...recheck, to];
  if (peak !== undefined) inspectTimes.push(peak);
  inspectTimes.sort((a, b) => a - b);
  if (fps === undefined) return { ...hint, inspectTimes };
  return {
    ...hint,
    inspectTimes,
    fromFrame: Math.round(from * fps),
    toFrame: Math.round(to * fps),
    ...(peak === undefined ? {} : { peakFrame: Math.round(peak * fps) }),
  };
}

export interface Continuity {
  pairs: Pair[];
  findings: Hint[];
}

// A few changed pixels can still be an important detail. Require a low
// global error too. Only call a large change abrupt over a short interval.
const alike = (pair: Difference) =>
  pair.changedFraction <= 0.001 && pair.meanAbsoluteError <= 0.001;
const abrupt = (pair: Pair, threshold = 0.12) =>
  pair.to - pair.from <= 0.100001 && pair.meanAbsoluteError >= threshold;

// Suggest unsampled times and keep one note for a contiguous hold.
function addHold(
  group: SampleHint[],
  times: readonly number[],
  from: number,
  to: number,
) {
  const last = group.at(-1);
  if (last?.kind === "near-duplicate" && last.to === from) {
    last.to = to;
    last.recheck = between(last.from, to).filter((t) => !times.includes(t));
    if (!last.recheck.length) last.recheck = between(from, to);
  } else
    group.push({
      kind: "near-duplicate",
      from,
      to,
      recheck: between(from, to),
    });
}

export function continuityOf(
  times: readonly number[],
  cuts: readonly number[],
  difference: (a: number, b: number) => Difference,
  fps?: number,
): Continuity {
  const pairs: Pair[] = [];
  const findings: SampleHint[] = [];
  for (let i = 1; i < times.length; i++) {
    const from = times[i - 1] as number;
    const to = times[i] as number;
    if (cuts.some((cut) => from < cut && cut <= to)) continue;
    const pair = { from, to, ...difference(i - 1, i) };
    pairs.push(pair);
    const last = findings.at(-1);
    if (alike(pair)) {
      addHold(findings, times, from, to);
    } else {
      // A matching return frame is strong evidence even in a dark shot.
      // Keep the higher threshold for ordinary one-way changes.
      const prev = pairs.at(-2);
      if (
        prev?.to === from &&
        !(last?.kind === "flash" && last.to === from) &&
        abrupt(prev, 0.04) &&
        abrupt(pair, 0.04) &&
        alike(difference(i - 2, i))
      ) {
        if (last?.kind === "abrupt-change" && last.to === from) findings.pop();
        findings.push({
          kind: "flash",
          from: prev.from,
          peak: from,
          to,
          recheck: [...between(prev.from, from), ...between(from, to)],
        });
      } else if (abrupt(pair)) {
        findings.push({
          kind: "abrupt-change",
          from,
          to,
          recheck: between(from, to),
        });
      }
    }
  }
  return { pairs, findings: findings.map((h) => focus(h, fps)) };
}

function describeHint({
  kind,
  from,
  to,
  peak,
  inspectTimes,
  fromFrame,
  peakFrame,
  toFrame,
}: Hint) {
  const frames =
    fromFrame === undefined
      ? ""
      : ` (frames ${fromFrame}–${toFrame}${peakFrame === undefined ? "" : `, peak ${peakFrame}`})`;
  return `${kind} ${from}–${to}s${peak === undefined ? "" : ` at ${peak}s`}${frames} — recheck --times ${inspectTimes.join(",")}`;
}

export function describeContinuity({ pairs, findings }: Continuity): string {
  return [
    `continuity: ${pairs.length} within-shot sample pairs, ${findings.length} hints`,
    ...findings.map(describeHint),
  ].join("\n");
}

export interface RevisionContinuity {
  resolved: Hint[];
  persisted: Hint[];
  new: Hint[];
  skipped: { from: number; to: number; reason: "cut" | "duration" }[];
}

// Compare the same adjacent frames on both sides. A new cut or a shorter
// clip cannot by itself count as fixing a jump. Split holds at the other
// side's boundaries so shortening a hold preserves its common portion.
export function compareContinuity(
  times: readonly number[],
  cuts: readonly number[],
  duration: number,
  difference: (a: number, b: number, after: boolean) => Difference,
  fps?: number,
): RevisionContinuity {
  const skipped: RevisionContinuity["skipped"] = [];
  for (const [index, to] of times.entries()) {
    const from = times[index - 1];
    if (from === undefined) continue;
    if (to > duration) skipped.push({ from, to, reason: "duration" });
    else if (cuts.some((cut) => from < cut && cut <= to))
      skipped.push({ from, to, reason: "cut" });
  }
  const shared = times.filter((t) => t <= duration);
  const hints = (after: boolean) =>
    continuityOf(shared, cuts, (a, b) => difference(a, b, after)).findings;
  const before = hints(false),
    after = hints(true);
  const result: Record<"resolved" | "persisted" | "new", SampleHint[]> = {
    resolved: [],
    persisted: [],
    new: [],
  };
  const matches = (hint: Hint, others: Hint[]) =>
    others.some(
      (other) =>
        hint.kind === other.kind &&
        hint.from === other.from &&
        hint.to === other.to,
    );
  for (const hint of before) {
    if (hint.kind !== "near-duplicate")
      (matches(hint, after) ? result.persisted : result.resolved).push(hint);
  }
  for (const hint of after) {
    if (hint.kind !== "near-duplicate" && !matches(hint, before))
      result.new.push(hint);
  }
  for (const [index, to] of shared.entries()) {
    const from = shared[index - 1];
    if (from === undefined) continue;
    const held = (list: Hint[]) =>
      list.some(
        (h) => h.kind === "near-duplicate" && h.from <= from && h.to >= to,
      );
    const a = held(before),
      b = held(after);
    if (!a && !b) continue;
    const group = a ? (b ? result.persisted : result.resolved) : result.new;
    addHold(group, times, from, to);
  }
  const review = (group: SampleHint[]) =>
    group.sort((a, b) => a.from - b.from).map((h) => focus(h, fps));
  return {
    resolved: review(result.resolved),
    persisted: review(result.persisted),
    new: review(result.new),
    skipped,
  };
}

export function describeRevision(report: RevisionContinuity): string {
  return [
    "Continuity hints at shared samples",
    ...(["resolved", "persisted", "new"] as const).flatMap((key) => [
      key + " " + report[key].length,
      ...report[key].map(describeHint),
    ]),
    ...report.skipped.map((s) => `skipped ${s.from}–${s.to}s (${s.reason})`),
  ].join("\n");
}
