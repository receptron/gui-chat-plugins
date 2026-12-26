// `mulmo3d analyze-motion`: what the frames say of a scene's named subjects
// (src/cli/motionReview). It does not draw: the frames here are made from
// buffers of ids, as `inspect` makes them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MOST_FINDINGS,
  MOST_SUBJECTS,
  reviewMotion,
} from "../src/cli/motionReview";
import {
  inspectionOf,
  type Inspection,
  type ObjectEntry,
} from "../src/cli/passData";

const W = 100;
const H = 50;
type Box = [x: number, y: number, width: number, height: number];

/** A frame with each id's box filled (later ids over earlier). */
function frame(
  entries: readonly ObjectEntry[],
  boxes: Record<number, Box | undefined>,
  time: number,
): { time: number; inspection: Inspection } {
  const ids = new Uint32Array(W * H);
  for (const [id, box] of Object.entries(boxes)) {
    if (!box) continue;
    const [x, y, width, height] = box;
    for (let row = Math.max(0, y); row < Math.min(H, y + height); row++)
      for (
        let column = Math.max(0, x);
        column < Math.min(W, x + width);
        column++
      )
        ids[row * W + column] = Number(id);
  }
  return { time, inspection: inspectionOf(entries, ids, W, H, time) };
}

const entry = (
  id: number,
  name: string | null,
  parent: number | null = null,
  drawables = 1,
): ObjectEntry => ({ id, name, parent, drawables });

const HERO = [entry(1, "hero")];
const kinds = (report: ReturnType<typeof reviewMotion>): string[] =>
  report.findings.map((finding) => finding.kind);

describe("reviewMotion: what the frames say of a subject", () => {
  it("says nothing of a subject that stays put, and gives its numbers", () => {
    const report = reviewMotion(
      [0, 1, 2].map((time) => frame(HERO, { 1: [40, 15, 20, 20] }, time)),
      [],
    );
    assert.deepEqual(report.findings, []);
    assert.equal(report.summary.warnings, 0);
    assert.deepEqual(report.size, { width: W, height: H });
    const [hero] = report.subjects;
    assert.equal(hero?.name, "hero");
    assert.deepEqual(hero?.samples[0], {
      time: 0,
      visible: true,
      coverage: 0.08,
      center: [0.5, 0.5],
      size: [0.2, 0.4],
    });
    assert.deepEqual(hero?.stats, {
      sampled: 3,
      visible: 3,
      firstSeen: 0,
      lastSeen: 2,
      coverage: { min: 0.08, max: 0.08, mean: 0.08 },
      clipped: 0,
      travel: 0,
      maxShift: 0,
      maxSpeed: 0,
      maxScale: 1,
    });
    // The report is plain data.
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  });

  it("flags a jump across the screen within a shot, with the two times", () => {
    const report = reviewMotion(
      [
        frame(HERO, { 1: [10, 15, 20, 20] }, 0),
        frame(HERO, { 1: [12, 15, 20, 20] }, 1),
        frame(HERO, { 1: [70, 15, 20, 20] }, 1.2),
      ],
      [],
    );
    assert.deepEqual(kinds(report), ["abrupt-shift"]);
    const [finding] = report.findings;
    assert.equal(finding?.from, 1);
    assert.equal(finding?.to, 1.2);
    assert.deepEqual(finding?.times, [1, 1.2]);
    assert.ok((finding?.amount ?? 0) > 0.4);
    assert.equal(finding?.uncertain, undefined);
    assert.match(finding?.message ?? "", /"hero" moves 41% .* with no cut/);
  });

  it("claims no motion across a cut, even an unsampled one", () => {
    const jump = [
      frame(HERO, { 1: [10, 15, 10, 10] }, 0),
      frame(HERO, { 1: [50, 5, 40, 40] }, 0.25),
    ];
    assert.deepEqual(kinds(reviewMotion(jump, [])).sort(), [
      "abrupt-scale",
      "abrupt-shift",
    ]);
    // A frame at the cut is of the new shot; so is one after a cut between.
    for (const cut of [0.25, 0.1]) {
      const report = reviewMotion(jump, [cut]);
      assert.deepEqual(report.findings, [], `cut at ${cut}`);
      assert.equal(report.subjects[0]?.stats.maxShift, 0);
      assert.equal(report.subjects[0]?.stats.travel, 0);
      assert.deepEqual(
        report.shots.map((shot) => shot.frames),
        [1, 1],
      );
    }
    // A cut before both frames changes nothing: they are of one shot.
    assert.equal(reviewMotion(jump, [0]).findings.length, 2);
    assert.deepEqual(reviewMotion(jump, [3]).unsampledCuts, [3]);
    assert.match(reviewMotion(jump, [3]).summary.text, /1 cut not sampled/);
  });

  it("across a cut, says only that the subject is not in the new shot", () => {
    const report = reviewMotion(
      [
        frame(HERO, { 1: [40, 15, 20, 20] }, 0),
        frame(HERO, {}, 2),
        frame(HERO, {}, 3),
      ],
      [2],
    );
    assert.deepEqual(kinds(report), ["absent-in-shot"]);
    assert.equal(report.findings[0]?.severity, "info");
  });

  it("flags a subject that grows at once, and not one that grows slowly", () => {
    const grow = (later: number) =>
      reviewMotion(
        [
          frame(HERO, { 1: [45, 20, 10, 10] }, 0),
          frame(HERO, { 1: [40, 15, 20, 20] }, later),
        ],
        [],
      );
    assert.deepEqual(kinds(grow(0.5)), ["abrupt-scale"]);
    assert.equal(grow(0.5).findings[0]?.amount, 2);
    assert.match(grow(0.5).findings[0]?.message ?? "", /2× larger/);
    assert.deepEqual(kinds(grow(3)), []);
    assert.equal(grow(3).subjects[0]?.stats.maxScale, 2);
  });

  it("says that a subject's visibility changes, and guesses no cause", () => {
    const gone = (last: Box) =>
      reviewMotion(
        [
          frame(HERO, { 1: [40, 15, 20, 20] }, 0),
          frame(HERO, { 1: last }, 1),
          frame(HERO, {}, 2),
          frame(HERO, { 1: [40, 15, 20, 20] }, 3),
        ],
        [],
      );
    const CAUSES =
      /It may have left the frame, been covered by something, been switched off or become too small to draw: these frames do not say which\./;
    const guess = /most likely|probably|so it |hidden behind/;
    const left = gone([0, 15, 5, 20]);
    assert.deepEqual(kinds(left), ["disappears", "clipped", "appears"]);
    const [atEdge] = left.findings;
    assert.match(
      atEdge?.message ?? "",
      /"hero" is seen at 1 s and not seen at 2 s, with no cut between: its visibility changes/,
    );
    // The edge is what that frame showed, not where it went.
    assert.match(
      atEdge?.message ?? "",
      /At 1 s its box reached the frame's left edge \(that frame only: where it was in between is not known\)/,
    );
    assert.match(atEdge?.message ?? "", CAUSES);
    assert.doesNotMatch(atEdge?.message ?? "", guess);
    assert.deepEqual(atEdge?.times, [1, 2]);
    assert.deepEqual(atEdge?.recheck, [1.25, 1.5, 1.75]);
    assert.match(atEdge?.message ?? "", /--times 1,1\.25,1\.5,1\.75,2\./);

    // Buoy: mid-frame in the last frame it is in, then gone. It left the
    // frame between the two; "occluded" was a guess, and a wrong one. The
    // same causes are named, in the same words, as at the edge.
    const inside = gone([40, 15, 20, 20]);
    assert.deepEqual(kinds(inside), ["disappears", "appears"]);
    const [midFrame, back] = inside.findings;
    assert.match(
      midFrame?.message ?? "",
      /At 1 s its box was clear of the frame's edges \(that frame only/,
    );
    assert.match(midFrame?.message ?? "", CAUSES);
    assert.doesNotMatch(midFrame?.message ?? "", guess);
    assert.equal(midFrame?.severity, "warning");
    assert.deepEqual(midFrame?.recheck, [1.25, 1.5, 1.75]);
    assert.equal(inside.subjects[0]?.stats.visible, 3);

    // Appearing: the frame it is seen in is the later one.
    assert.equal(back?.severity, "info");
    assert.match(
      back?.message ?? "",
      /"hero" is not seen at 2 s and seen at 3 s, with no cut between/,
    );
    assert.match(back?.message ?? "", /At 3 s its box was clear of/);
    assert.match(
      back?.message ?? "",
      /It may have entered the frame, been uncovered by something, been switched on or grown large enough to draw: these frames do not say which\./,
    );
    assert.doesNotMatch(back?.message ?? "", guess);
    assert.deepEqual(back?.recheck, [2.25, 2.5, 2.75]);

    const near = gone([1, 15, 5, 20]).findings[0];
    assert.match(near?.message ?? "", /its box was near the frame's left edge/);
  });

  it("gives times to re-check that lie between the two frames, to the fraction of a second", () => {
    const recheck = (from: number, to: number) => {
      const [finding] = reviewMotion(
        [frame(HERO, { 1: [40, 15, 20, 20] }, from), frame(HERO, {}, to)],
        [],
      ).findings;
      assert.equal(finding?.kind, "disappears");
      for (const time of finding?.recheck ?? [])
        assert.ok(time > from && time < to, `${time} in ${from}…${to}`);
      assert.equal(
        new Set(finding?.recheck).size,
        finding?.recheck?.length ?? 0,
      );
      return finding;
    };
    // A frame just before a cut's time and the next: a thirtieth apart.
    const close = recheck(3.9667, 4);
    assert.deepEqual(close?.recheck, [3.975, 3.983, 3.992]);
    // The two frames are named as given, not to the hundredth (3.97).
    assert.match(close?.message ?? "", /seen at 3\.9667 s and not seen at 4 s/);
    assert.match(
      close?.message ?? "",
      /--times 3\.9667,3\.975,3\.983,3\.992,4\./,
    );
    assert.deepEqual(recheck(0.1, 0.3)?.recheck, [0.15, 0.2, 0.25]);
    assert.deepEqual(recheck(0, 10)?.recheck, [2.5, 5, 7.5]);
    assert.deepEqual(recheck(1, 1.004)?.recheck, [1.001, 1.002, 1.003]);
    // Too close to tell apart: no time is made up, and none is offered.
    const same = recheck(1, 1.000001);
    assert.equal(same?.recheck, undefined);
    assert.doesNotMatch(same?.message ?? "", /--times/);
  });

  it("flags a subject never seen", () => {
    const report = reviewMotion([frame(HERO, {}, 0), frame(HERO, {}, 1)], []);
    assert.deepEqual(kinds(report), ["never-visible"]);
    assert.equal(report.subjects[0]?.stats.coverage, null);
    assert.deepEqual(report.subjects[0]?.samples[0], {
      time: 0,
      visible: false,
      coverage: 0,
    });
  });

  it("flags a box at the frame's edge, one near it, and a speck", () => {
    const report = reviewMotion(
      [
        frame(HERO, { 1: [80, 15, 20, 20] }, 0),
        frame(HERO, { 1: [79, 15, 20, 20] }, 1),
        frame(HERO, { 1: [50, 25, 1, 1] }, 9),
      ],
      [],
    );
    assert.deepEqual(kinds(report), ["clipped", "near-edge", "tiny"]);
    const [clipped, near, tiny] = report.findings;
    assert.deepEqual(clipped?.times, [0]);
    assert.match(clipped?.message ?? "", /edge \(right\) at 0 s/);
    assert.deepEqual(near?.times, [1]);
    assert.deepEqual(tiny?.times, [9]);
    assert.deepEqual(report.subjects[0]?.samples[0]?.clipped, ["right"]);
    assert.deepEqual(report.subjects[0]?.samples[1]?.near, ["right"]);
    assert.equal(report.subjects[0]?.stats.clipped, 1);
  });

  it("marks a change measured from a box cut off by the frame as a guess", () => {
    const report = reviewMotion(
      [
        frame(HERO, { 1: [0, 15, 10, 20] }, 0),
        frame(HERO, { 1: [60, 15, 20, 20] }, 0.2),
      ],
      [],
    );
    const shift = report.findings.find((one) => one.kind === "abrupt-shift");
    assert.equal(shift?.uncertain, true);
    assert.match(shift?.message ?? "", /the number is a guess/);
  });

  it("reads a group with what is inside it, and one name's objects as one", () => {
    const entries = [
      entry(1, "car", null, 0),
      entry(2, "wheel", 1),
      entry(3, "wheel", 1),
      entry(4, null),
    ];
    const report = reviewMotion(
      [
        frame(
          entries,
          { 2: [10, 30, 10, 10], 3: [40, 30, 10, 10], 4: [90, 0, 5, 5] },
          0,
        ),
      ],
      [],
    );
    const car = report.subjects.find((one) => one.name === "car");
    const wheel = report.subjects.find((one) => one.name === "wheel");
    assert.deepEqual(car?.ids, [1, 2, 3]);
    assert.deepEqual(car?.samples[0]?.size, [0.4, 0.2]);
    assert.equal(wheel?.instances, 2);
    assert.deepEqual(wheel?.samples[0]?.center, [0.3, 0.7]);
    // (What has no name is nobody's subject.)
    assert.equal(report.subjects.length, 2);
  });

  it("follows the subject asked for, and says so when it cannot", () => {
    const entries = [entry(1, "Hero"), entry(2, "hero"), entry(3, "tree")];
    const frames = [
      frame(entries, { 1: [0, 0, 10, 10], 3: [40, 15, 20, 20] }, 0),
    ];
    const tree = reviewMotion(frames, [], "Tree");
    assert.equal(tree.subject.status, "found");
    assert.deepEqual(
      tree.subjects.map((one) => one.name),
      ["tree"],
    );
    assert.deepEqual(tree.findings, []);
    const exact = reviewMotion(frames, [], "hero");
    assert.equal(exact.subject.status, "found");
    assert.deepEqual(kinds(exact), ["never-visible"]);
    const ambiguous = reviewMotion(frames, [], "HERO");
    assert.equal(ambiguous.subject.status, "ambiguous");
    assert.deepEqual(ambiguous.subject.candidates, ["Hero", "hero"]);
    assert.deepEqual(kinds(ambiguous), ["ambiguous-subject"]);
    assert.deepEqual(ambiguous.subjects, []);
    const unknown = reviewMotion(frames, [], "villain");
    assert.equal(unknown.subject.status, "unknown");
    assert.deepEqual(unknown.subject.candidates, ["Hero", "hero", "tree"]);
    assert.match(
      unknown.findings[0]?.message ?? "",
      /No object is named "villain"/,
    );
    assert.match(unknown.summary.text, /subject "villain" unknown/);
    assert.equal(reviewMotion(frames, []).subject.status, "all");
  });

  it("says a subject with nothing drawn cannot be followed", () => {
    const report = reviewMotion(
      [frame([entry(1, "ghost", null, 0)], {}, 0)],
      [],
      "ghost",
    );
    assert.deepEqual(kinds(report), ["not-drawn"]);
    assert.equal(report.findings[0]?.severity, "warning");
  });

  it("says a scene with no names has nothing to follow, and reads no frames", () => {
    const none = reviewMotion(
      [frame([entry(1, null)], { 1: [0, 0, 5, 5] }, 0)],
      [],
    );
    assert.deepEqual(none.subjects, []);
    assert.match(none.summary.text, /name the subjects/);
    const empty = reviewMotion([], [1]);
    assert.equal(empty.frames, 0);
    assert.equal(empty.size, null);
    assert.equal(empty.summary.text, "No frames: nothing is known.");
  });

  it("takes frames in any order, each time once", () => {
    const frames = [
      frame(HERO, { 1: [70, 15, 20, 20] }, 1.2),
      frame(HERO, { 1: [10, 15, 20, 20] }, 0),
      frame(HERO, { 1: [12, 15, 20, 20] }, 1),
      frame(HERO, {}, 1),
    ];
    const report = reviewMotion(frames, []);
    assert.deepEqual(report.times, [0, 1, 1.2]);
    assert.deepEqual(kinds(report), ["abrupt-shift"]);
    assert.deepEqual(report, reviewMotion(frames, []));
  });

  it("stays a bounded size", () => {
    const entries = Array.from({ length: 40 }, (_, index) =>
      entry(index + 1, `part${index}`),
    );
    const frames = Array.from({ length: 32 }, (_, time) =>
      frame(
        entries,
        // Every other frame, every part jumps across and back.
        Object.fromEntries(
          entries.map(({ id }) => [id, [time % 2 ? 60 : 0, id, 2, 1] as Box]),
        ),
        time / 10,
      ),
    );
    const report = reviewMotion(frames, []);
    assert.equal(report.subjects.length, MOST_SUBJECTS);
    assert.equal(report.omittedSubjects, 40 - MOST_SUBJECTS);
    assert.equal(report.findings.length, MOST_FINDINGS);
    assert.ok(report.omittedFindings > 0);
    assert.equal(
      report.summary.warnings + report.summary.info,
      MOST_FINDINGS + report.omittedFindings,
    );
    const clipped = report.findings.find((one) => one.kind === "clipped");
    assert.equal(clipped?.times.length, 8);
    assert.equal(clipped?.count, 16);
  });
});
