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
interface Hint {
  kind: "near-duplicate" | "abrupt-change" | "flash";
  from: number;
  to: number;
  peak?: number;
  recheck: number[];
}

export interface Continuity {
  pairs: Pair[];
  findings: Hint[];
}

// A few changed pixels can still be an important detail. Require a low
// global error too. Only call a large change abrupt over a short interval.
const alike = (pair: Difference) =>
  pair.changedFraction <= 0.001 && pair.meanAbsoluteError <= 0.001;
const abrupt = (pair: Pair) =>
  pair.to - pair.from <= 0.100001 && pair.meanAbsoluteError >= 0.12;

export function continuityOf(
  times: readonly number[],
  cuts: readonly number[],
  difference: (a: number, b: number) => Difference,
): Continuity {
  const pairs: Pair[] = [];
  const findings: Hint[] = [];
  for (let i = 1; i < times.length; i++) {
    const from = times[i - 1] as number;
    const to = times[i] as number;
    if (cuts.some((cut) => from < cut && cut <= to)) continue;
    const pair = { from, to, ...difference(i - 1, i) };
    pairs.push(pair);
    const last = findings.at(-1);
    if (alike(pair)) {
      if (last?.kind === "near-duplicate" && last.to === from) {
        // Keep a single note for a run and suggest unsampled times.
        last.to = to;
        last.recheck = between(last.from, to).filter((t) => !times.includes(t));
        if (!last.recheck.length) last.recheck = between(from, to);
      } else {
        findings.push({
          kind: "near-duplicate",
          from,
          to,
          recheck: between(from, to),
        });
      }
    } else if (abrupt(pair)) {
      if (
        last?.kind === "abrupt-change" &&
        last.to === from &&
        alike(difference(i - 2, i))
      ) {
        // The two neighbours match. Review the intervening image once.
        findings.pop();
        findings.push({
          kind: "flash",
          from: last.from,
          peak: from,
          to,
          recheck: [...last.recheck, ...between(from, to)],
        });
      } else {
        findings.push({
          kind: "abrupt-change",
          from,
          to,
          recheck: between(from, to),
        });
      }
    }
  }
  return { pairs, findings };
}

export function describeContinuity({ pairs, findings }: Continuity): string {
  return [
    `continuity: ${pairs.length} within-shot sample pairs, ${findings.length} hints`,
    ...findings.map(
      ({ kind, from, to, peak, recheck }) =>
        `${kind} ${from}–${to}s${peak === undefined ? "" : ` at ${peak}s`}${recheck.length ? ` — recheck --times ${recheck.join(",")}` : ""}`,
    ),
  ].join("\n");
}
