// What `mulmo3d analyze-motion` says of a scene's motion, from what
// `inspect` saw at a few times: for each named subject, where on the screen
// it was and how large, and what of that looks wrong: it is seen in one
// frame and not the next (why is not guessed: the times to look at are
// given), it is cut off by the frame, it jumps across the screen or changes size at once.
//
// It is worked out from the frames alone, so it is as sure as they are: a
// subject is known by the box of the pixels it is nearest in, which shrinks
// when something stands in front of it, and nothing is known of the time
// between two frames. Nothing is said to move across a cut of the camera:
// two frames with a cut between them are two shots, not a motion. Nothing
// here draws or reads a file: it runs in Node and in the page.

import type { InspectedObject, Inspection } from "./passData";

/** Within this share of the frame's side of an edge is near it. */
const NEAR_EDGE = 0.02;
/** A subject seen in less of the frame than this is hard to see. */
const TINY = 0.0005;
/** A move of this share of the frame's diagonal or more, at this many
 *  diagonals a second or faster, is abrupt. */
const SHIFT = 0.2;
const SHIFT_SPEED = 1;
/** A change of size by this factor or more, at a doubling a second or
 *  faster, is abrupt. */
const SCALE = 1.5;
const SCALE_SPEED = 1;
/** The most subjects, findings, times a finding gives and names listed. */
export const MOST_SUBJECTS = 24;
export const MOST_FINDINGS = 64;
const MOST_EVIDENCE = 8;
const MOST_NAMES = 32;

const round = (value: number): number => Math.round(value * 1e4) / 1e4;
const said = (value: number): string => String(Number(value.toFixed(2)));
const percent = (value: number): string =>
  `${Number((value * 100).toFixed(value < 0.01 ? 2 : 0))}%`;

/** A time as it is given to `--times`: all of it, not to the hundredth (a
 *  frame just before a cut is a thirtieth of a second from the next). */
const exact = (value: number): string => String(Number(value.toFixed(6)));

/** The times a quarter, a half and three quarters of the way from one frame
 *  to the next, each strictly between the two and different from the
 *  others: as few decimals as keep them so. None where the two are too
 *  close to tell apart. */
export function between(from: number, to: number): number[] {
  if (!(to > from)) return [];
  for (let digits = 2; digits <= 6; digits++) {
    const times = [0.25, 0.5, 0.75]
      .map((share) => Number((from + (to - from) * share).toFixed(digits)))
      .filter((time) => time > from && time < to);
    if (new Set(times).size === 3) return times;
  }
  const middle = Number(((from + to) / 2).toFixed(6));
  return middle > from && middle < to ? [middle] : [];
}

export type Edge = "left" | "right" | "top" | "bottom";

/** A subject at one time. */
export interface SubjectSample {
  time: number;
  visible: boolean;
  /** The share of the frame it is the nearest surface in, 0 to 1. */
  coverage: number;
  /** The middle of its box, 0 to 1 from the frame's top left. Absent where
   *  it is not seen. */
  center?: [number, number];
  /** Its box's width and height, as shares of the frame's. */
  size?: [number, number];
  /** The edges of the frame its box reaches: it may go on past them. */
  clipped?: Edge[];
  /** The edges it is near, and does not reach. */
  near?: Edge[];
  /** Whether it is what the lens is set by at this time (`focus "name"`
   *  until a `rackFocus` starts, the name the rack goes to from where it
   *  ends; neither while it is under way). Absent for a script that names
   *  no focus. */
  focused?: boolean;
}

/** Whether a focus set by `by` is set by the subject `name`: by itself, or
 *  by a part inside it ("hero/head"). */
const focusedOn = (by: string | null, name: string): boolean =>
  by === name || by?.startsWith(`${name}/`) === true;

export type FindingKind =
  | "unknown-subject"
  | "ambiguous-subject"
  | "not-drawn"
  | "never-visible"
  | "disappears"
  | "appears"
  | "absent-in-shot"
  | "clipped"
  | "near-edge"
  | "tiny"
  | "abrupt-shift"
  | "abrupt-scale";

export interface MotionFinding {
  kind: FindingKind;
  severity: "warning" | "info";
  subject: string;
  /** What to read, and what to do. */
  message: string;
  /** The times it is said of, earliest first: `MOST_EVIDENCE` at most. */
  times: number[];
  /** How many times it holds at, when more than `times` lists. */
  count?: number;
  /** For a change between two frames: the two, and how much. */
  from?: number;
  to?: number;
  /** A move, in the frame's diagonals; a change of size, as a factor. */
  amount?: number;
  /** Per second. */
  rate?: number;
  /** For a change of visibility: times strictly between `from` and `to` to
   *  look at next (`--times`), to see when and how it changes. */
  recheck?: number[];
  /** True where a box that reaches the frame's edge, or one much smaller
   *  than its neighbour's, makes the number a guess: what is hidden is not
   *  measured. */
  uncertain?: true;
}

export interface SubjectReview {
  name: string;
  /** The ids drawn as it: its own, and those of the named objects inside. */
  ids: number[];
  /** How many objects have this name, when more than one: they are read as
   *  one subject. */
  instances?: number;
  samples: SubjectSample[];
  stats: {
    sampled: number;
    visible: number;
    /** The frames it is the focused object in, for a script that names its
     *  focus: absent otherwise. */
    focused?: number;
    firstSeen: number | null;
    lastSeen: number | null;
    coverage: { min: number; max: number; mean: number } | null;
    clipped: number;
    /** The moves within shots, added up, in the frame's diagonals. */
    travel: number;
    /** The largest move between two frames of a shot, and its speed. */
    maxShift: number;
    maxSpeed: number;
    /** The largest change of size between two frames of a shot, as a
     *  factor of 1 or more. */
    maxScale: number;
  };
}

export interface MotionReport {
  frames: number;
  times: number[];
  /** The frame's size, in pixels; null where the frames differ or are none. */
  size: { width: number; height: number } | null;
  cuts: number[];
  /** The shots the frames are of: between cuts. A change is only ever said
   *  of two frames of one shot. */
  shots: { start: number; end: number | null; frames: number }[];
  /** The cuts with no frame on one side or the other: what happens round
   *  them was not seen. */
  unsampledCuts: number[];
  /** For a script whose focus names its subject: at each frame, the name the
   *  lens is set by (null for a typed distance, and during a rack from one
   *  to another) and the distance in focus,
   *  in front of the camera. Absent otherwise. */
  focus?: { time: number; subject: string | null; distance: number }[];
  subject: {
    requested: string | null;
    /** "all": none was asked for. "unknown": no object has the name.
     *  "ambiguous": the name fits several, only by its case. */
    status: "all" | "found" | "unknown" | "ambiguous";
    /** The names it could be (ambiguous), or those there are (unknown). */
    candidates?: string[];
  };
  subjects: SubjectReview[];
  /** The named subjects left out, when there are more than `MOST_SUBJECTS`. */
  omittedSubjects: number;
  findings: MotionFinding[];
  omittedFindings: number;
  summary: {
    warnings: number;
    info: number;
    byKind: Partial<Record<FindingKind, number>>;
    /** One line: what was looked at and what was found. */
    text: string;
  };
  /** What this cannot tell, always the same: read with the findings. */
  limits: string[];
}

const LIMITS = [
  "A subject is known by the pixels it is nearest in: hidden behind something and out of the frame look the same, and a half-hidden subject's box is smaller than it is.",
  "Only the sampled times are known: what happens between two of them is not.",
  "No motion is claimed across a camera cut: frames on either side of one are compared with nothing.",
];

interface Named {
  name: string;
  ids: number[];
  roots: number;
  drawables: number;
}

/** The named objects of a frame by name: each with the ids of every object
 *  inside it, itself included. */
function namedOf(objects: readonly InspectedObject[]): Map<string, Named> {
  const children = new Map<number, number[]>();
  for (const object of objects)
    if (object.parent !== null)
      children.set(object.parent, [
        ...(children.get(object.parent) ?? []),
        object.id,
      ]);
  const byId = new Map(objects.map((object) => [object.id, object]));
  const named = new Map<string, Named>();
  for (const object of objects) {
    if (object.name === null) continue;
    const entry = named.get(object.name) ?? {
      name: object.name,
      ids: [],
      roots: 0,
      drawables: 0,
    };
    entry.roots++;
    const seen = new Set(entry.ids);
    const queue = [object.id];
    for (let at = 0; at < queue.length; at++) {
      const id = queue[at] as number;
      if (seen.has(id)) continue;
      seen.add(id);
      entry.ids.push(id);
      entry.drawables += byId.get(id)?.drawables ?? 0;
      queue.push(...(children.get(id) ?? []));
    }
    named.set(object.name, entry);
  }
  return named;
}

function sampleOf(
  inspection: Inspection,
  ids: ReadonlySet<number>,
  time: number,
) {
  const { width, height } = inspection;
  let pixels = 0;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const object of inspection.objects) {
    if (!ids.has(object.id) || !object.bbox || object.pixels <= 0) continue;
    pixels += object.pixels;
    left = Math.min(left, object.bbox.x);
    top = Math.min(top, object.bbox.y);
    right = Math.max(right, object.bbox.x + object.bbox.width);
    bottom = Math.max(bottom, object.bbox.y + object.bbox.height);
  }
  const area = width * height;
  if (pixels <= 0 || !(area > 0))
    return { time, visible: false, coverage: 0 } satisfies SubjectSample;
  const clipped: Edge[] = [];
  const near: Edge[] = [];
  const edge = (name: Edge, gap: number, side: number): void => {
    if (gap <= 0) clipped.push(name);
    else if (gap <= side * NEAR_EDGE) near.push(name);
  };
  edge("left", left, width);
  edge("right", width - right, width);
  edge("top", top, height);
  edge("bottom", height - bottom, height);
  const sample: SubjectSample = {
    time,
    visible: true,
    coverage: round(pixels / area),
    center: [
      round((left + right) / 2 / width),
      round((top + bottom) / 2 / height),
    ],
    size: [round((right - left) / width), round((bottom - top) / height)],
  };
  if (clipped.length > 0) sample.clipped = clipped;
  if (near.length > 0) sample.near = near;
  return sample;
}

/** `times`, at most `MOST_EVIDENCE` of them, with how many there were. */
const evidence = (times: readonly number[]) => ({
  times: times.slice(0, MOST_EVIDENCE),
  ...(times.length > MOST_EVIDENCE ? { count: times.length } : {}),
});

const at = (times: readonly number[]): string =>
  times.length > MOST_EVIDENCE
    ? `${times.slice(0, MOST_EVIDENCE).map(said).join(", ")}, … s (${times.length} frames)`
    : `${times.map(said).join(", ")} s`;

/** What a subject's samples say is wrong with it. */
function findingsOf(
  name: string,
  samples: readonly SubjectSample[],
  sameShot: (from: number, to: number) => boolean,
  stats: SubjectReview["stats"],
): MotionFinding[] {
  const found: MotionFinding[] = [];
  const seen = samples.filter((sample) => sample.visible);
  if (seen.length === 0) {
    if (samples.length > 0)
      found.push({
        kind: "never-visible",
        severity: "warning",
        subject: name,
        message: `"${name}" is in none of the ${samples.length} frames: it is out of the frame, behind something, switched off or too small at every sampled time. Aim the camera at it (target "${name}") or check its position.`,
        ...evidence(samples.map((sample) => sample.time)),
      });
    return found;
  }
  const middle = (sample: SubjectSample): [number, number] =>
    sample.center as [number, number];
  for (let index = 1; index < samples.length; index++) {
    const before = samples[index - 1] as SubjectSample;
    const after = samples[index] as SubjectSample;
    const pair = { from: before.time, to: after.time };
    const times = [before.time, after.time];
    if (!sameShot(before.time, after.time)) {
      // Two shots: only that it is in one and not the other is said.
      if (before.visible && !after.visible)
        found.push({
          kind: "absent-in-shot",
          severity: "info",
          subject: name,
          message: `"${name}" is in the shot before the cut and not in the frame at ${said(after.time)} s after it. Fine if the new shot is of something else; else frame it in that shot's key.`,
          times: [after.time],
          ...pair,
        });
      continue;
    }
    if (before.visible !== after.visible) {
      const gone = before.visible;
      const shown = gone ? before : after;
      // Only what the two frames show is said: that it is in one and not in
      // the other, and where its box was in the one. Why is not known (at
      // the frame's middle in one frame, it may still have left the frame
      // by the next), so the times to look at next are given instead.
      const recheck = between(before.time, after.time);
      const clipped = shown.clipped ?? [];
      const near = shown.near ?? [];
      const box =
        clipped.length > 0
          ? `its box reached the frame's ${clipped.join(" and ")} edge`
          : near.length > 0
            ? `its box was near the frame's ${near.join(" and ")} edge`
            : "its box was clear of the frame's edges";
      const again =
        recheck.length > 0
          ? ` To see when and how, look between them: --times ${[before.time, ...recheck, after.time].map(exact).join(",")}.`
          : "";
      found.push({
        kind: gone ? "disappears" : "appears",
        severity: gone ? "warning" : "info",
        subject: name,
        message: `"${name}" is ${gone ? "seen" : "not seen"} at ${exact(before.time)} s and ${gone ? "not seen" : "seen"} at ${exact(after.time)} s, with no cut between: its visibility changes somewhere between the two. At ${exact(shown.time)} s ${box} (that frame only: where it was in between is not known). It may have ${gone ? "left" : "entered"} the frame, been ${gone ? "covered" : "uncovered"} by something, been switched ${gone ? "off" : "on"} or ${gone ? "become too small to draw" : "grown large enough to draw"}: these frames do not say which.${again}`,
        times,
        ...pair,
        ...(recheck.length > 0 ? { recheck } : {}),
      });
      continue;
    }
    if (!before.visible || !after.visible) continue;
    const span = after.time - before.time;
    if (!(span > 0)) continue;
    const cut = Boolean(before.clipped || after.clipped);
    const [x0, y0] = middle(before);
    const [x1, y1] = middle(after);
    const shift = Math.hypot(x1 - x0, y1 - y0) / Math.SQRT2;
    const speed = shift / span;
    stats.travel += shift;
    if (shift > stats.maxShift) stats.maxShift = shift;
    if (speed > stats.maxSpeed) stats.maxSpeed = speed;
    const extent = (sample: SubjectSample): number =>
      Math.hypot(...(sample.size as [number, number]));
    const [small, large] = [extent(before), extent(after)].sort(
      (one, other) => one - other,
    ) as [number, number];
    const factor = small > 0 ? large / small : 1;
    if (factor > stats.maxScale) stats.maxScale = factor;
    const unsure = cut ? ({ uncertain: true } as const) : {};
    const guess = cut
      ? " Its box reaches the frame's edge in one of the two, so the number is a guess."
      : "";
    if (shift >= SHIFT && speed >= SHIFT_SPEED)
      found.push({
        kind: "abrupt-shift",
        severity: "warning",
        subject: name,
        message: `"${name}" moves ${percent(shift)} of the frame's diagonal in ${said(span)} s (${said(before.time)} to ${said(after.time)} s) with no cut.${guess} If unintended, check the camera's keys and the subject's motion there, ease it (ease smooth), or make it a cut (key T cut …).`,
        times,
        ...pair,
        amount: round(shift),
        rate: round(speed),
        ...unsure,
      });
    if (factor >= SCALE && Math.log2(factor) / span >= SCALE_SPEED)
      found.push({
        kind: "abrupt-scale",
        severity: "warning",
        subject: name,
        message: `"${name}" is ${said(factor)}× ${extent(after) > extent(before) ? "larger" : "smaller"} on screen in ${said(span)} s (${said(before.time)} to ${said(after.time)} s) with no cut.${guess} If unintended, check the camera's position and fov keys there (or what came in front of it), or make it a cut.`,
        times,
        ...pair,
        amount: round(factor),
        rate: round(Math.log2(factor) / span),
        ...unsure,
      });
  }
  const timesOf = (test: (sample: SubjectSample) => boolean): number[] =>
    seen.filter(test).map((sample) => sample.time);
  const edgesOf = (pick: (sample: SubjectSample) => Edge[] | undefined) =>
    [...new Set(seen.flatMap((sample) => pick(sample) ?? []))].join(", ");
  const clipped = timesOf((sample) => Boolean(sample.clipped));
  if (clipped.length > 0)
    found.push({
      kind: "clipped",
      severity: "warning",
      subject: name,
      message: `"${name}" reaches the frame's edge (${edgesOf((sample) => sample.clipped)}) at ${at(clipped)}: it is probably cut off there. Pull the camera back, widen its fov or aim at it${clipped.length === seen.length ? "" : " at those times"}; fine for a deliberate close-up or a ground that fills the frame.`,
      ...evidence(clipped),
    });
  const near = timesOf((sample) => !sample.clipped && Boolean(sample.near));
  if (near.length > 0)
    found.push({
      kind: "near-edge",
      severity: "info",
      subject: name,
      message: `"${name}" is within ${percent(NEAR_EDGE)} of the frame's edge (${edgesOf((sample) => sample.near)}) at ${at(near)}: a little more motion cuts it off. Leave it more room if it is the subject.`,
      ...evidence(near),
    });
  const tiny = timesOf((sample) => sample.coverage < TINY);
  if (tiny.length > 0)
    found.push({
      kind: "tiny",
      severity: "info",
      subject: name,
      message: `"${name}" covers under ${percent(TINY)} of the frame at ${at(tiny)}: too small to read, or nearly all hidden. Move the camera closer or narrow its fov if it should be seen.`,
      ...evidence(tiny),
    });
  return found;
}

/** What the frames say of the motion of each named subject (or of `subject`
 *  alone), and what looks wrong. `cuts` are the times the camera cuts
 *  (`reviewTimes`): a frame at a cut's time is of the shot it begins. */
export function reviewMotion(
  frames: readonly { time: number; inspection: Inspection }[],
  cuts: readonly number[],
  subject?: string,
): MotionReport {
  // Earliest first, each time once (the first given of it).
  const ordered = [...frames]
    .filter((frame) => Number.isFinite(frame.time))
    .sort((one, other) => one.time - other.time)
    .filter((frame, index, all) => frame.time !== all[index - 1]?.time);
  const times = ordered.map((frame) => frame.time);
  const cutTimes = [
    ...new Set(cuts.filter((cut) => Number.isFinite(cut) && cut > 0)),
  ].sort((one, other) => one - other);
  const sameShot = (from: number, to: number): boolean =>
    !cutTimes.some((cut) => cut > from && cut <= to);
  const starts = [0, ...cutTimes];
  const shots = starts.map((start, index) => {
    const end = starts[index + 1] ?? null;
    return {
      start,
      end,
      frames: times.filter(
        (time) => time >= start && (end === null || time < end),
      ).length,
    };
  });
  const unsampledCuts = cutTimes.filter((_, index) => {
    const before = shots[index]?.frames ?? 0;
    const after = shots[index + 1]?.frames ?? 0;
    return before === 0 || after === 0;
  });
  const [first] = ordered;
  const size =
    first &&
    ordered.every(
      ({ inspection }) =>
        inspection.width === first.inspection.width &&
        inspection.height === first.inspection.height,
    )
      ? { width: first.inspection.width, height: first.inspection.height }
      : null;

  const focus = ordered.flatMap(({ time, inspection }) =>
    inspection.focus
      ? [
          {
            time,
            subject: inspection.focus.subject,
            distance: round(inspection.focus.distance),
          },
        ]
      : [],
  );

  // Every name of any frame: a model's objects are the same in each, and a
  // frame that says otherwise is still read.
  const named = new Map<string, Named>();
  for (const { inspection } of ordered)
    for (const [name, entry] of namedOf(inspection.objects)) {
      const known = named.get(name);
      if (!known) named.set(name, entry);
      else {
        known.ids = [...new Set([...known.ids, ...entry.ids])];
        known.roots = Math.max(known.roots, entry.roots);
        known.drawables = Math.max(known.drawables, entry.drawables);
      }
    }
  const names = [...named.keys()].sort();
  const findings: MotionFinding[] = [];
  const requested = subject === undefined || subject === "" ? null : subject;
  let status: MotionReport["subject"]["status"] = "all";
  let candidates: string[] | undefined;
  let chosen = names;
  if (requested !== null) {
    const loose = names.filter(
      (name) => name.toLowerCase() === requested.toLowerCase(),
    );
    if (named.has(requested)) {
      status = "found";
      chosen = [requested];
    } else if (loose.length === 1) {
      status = "found";
      chosen = loose;
    } else if (loose.length > 1) {
      status = "ambiguous";
      chosen = [];
      candidates = loose.slice(0, MOST_NAMES);
      findings.push({
        kind: "ambiguous-subject",
        severity: "warning",
        subject: requested,
        message: `--subject "${requested}" fits ${loose.length} names that differ only by case: ${candidates.map((name) => `"${name}"`).join(", ")}. Give one of them exactly.`,
        times: [],
      });
    } else {
      status = "unknown";
      chosen = [];
      candidates = names.slice(0, MOST_NAMES);
      findings.push({
        kind: "unknown-subject",
        severity: "warning",
        subject: requested,
        message:
          names.length > 0
            ? `No object is named "${requested}". The scene's names: ${candidates.map((name) => `"${name}"`).join(", ")}${names.length > candidates.length ? `, … (${names.length})` : ""}.`
            : `No object is named "${requested}": the scene names none. Give the subject a name (name "${requested}" in its block).`,
        times: [],
      });
    }
  }

  const reviews = chosen.map((name) => {
    const entry = named.get(name) as Named;
    const ids = new Set(entry.ids);
    const samples = ordered.map(({ time, inspection }) => {
      const sample: SubjectSample = sampleOf(inspection, ids, time);
      if (inspection.focus)
        sample.focused = focusedOn(inspection.focus.subject, name);
      return sample;
    });
    const seen = samples.filter((sample) => sample.visible);
    const coverages = seen.map((sample) => sample.coverage);
    const stats: SubjectReview["stats"] = {
      sampled: samples.length,
      visible: seen.length,
      firstSeen: seen[0]?.time ?? null,
      lastSeen: seen[seen.length - 1]?.time ?? null,
      coverage:
        coverages.length > 0
          ? {
              min: Math.min(...coverages),
              max: Math.max(...coverages),
              mean: round(
                coverages.reduce((sum, one) => sum + one, 0) / coverages.length,
              ),
            }
          : null,
      clipped: seen.filter((sample) => sample.clipped).length,
      travel: 0,
      maxShift: 0,
      maxSpeed: 0,
      maxScale: 1,
    };
    if (samples.some((sample) => sample.focused !== undefined))
      stats.focused = samples.filter((sample) => sample.focused).length;
    const own: MotionFinding[] =
      entry.drawables === 0
        ? [
            {
              kind: "not-drawn",
              severity: requested === null ? "info" : "warning",
              subject: name,
              message: `"${name}" has nothing drawn as it (it is switched off, or empty), so nothing can be said of where it is.`,
              times: [],
            },
          ]
        : findingsOf(name, samples, sameShot, stats);
    stats.travel = round(stats.travel);
    stats.maxShift = round(stats.maxShift);
    stats.maxSpeed = round(stats.maxSpeed);
    stats.maxScale = round(stats.maxScale);
    const review: SubjectReview = {
      name,
      ids: [...entry.ids].sort((one, other) => one - other),
      ...(entry.roots > 1 ? { instances: entry.roots } : {}),
      samples,
      stats,
    };
    return { review, own };
  });
  // The largest on screen first: with too many, the small ones are left out.
  reviews.sort(
    (one, other) =>
      (other.review.stats.coverage?.max ?? -1) -
        (one.review.stats.coverage?.max ?? -1) ||
      (one.review.name < other.review.name ? -1 : 1),
  );
  const kept = reviews.slice(0, MOST_SUBJECTS);
  for (const { own } of kept) findings.push(...own);
  const rank = (finding: MotionFinding): number =>
    finding.severity === "warning" ? 0 : 1;
  const sorted = findings
    .map((finding, index) => ({ finding, index }))
    .sort(
      (one, other) =>
        rank(one.finding) - rank(other.finding) ||
        (one.finding.times[0] ?? -1) - (other.finding.times[0] ?? -1) ||
        one.index - other.index,
    )
    .map(({ finding }) => finding);
  const shown = sorted.slice(0, MOST_FINDINGS);
  const byKind: Partial<Record<FindingKind, number>> = {};
  for (const finding of sorted)
    byKind[finding.kind] = (byKind[finding.kind] ?? 0) + 1;
  const warnings = sorted.filter(
    (finding) => finding.severity === "warning",
  ).length;
  const plural = (count: number, word: string): string =>
    `${count} ${word}${count === 1 ? "" : "s"}`;
  const what =
    status === "unknown" || status === "ambiguous"
      ? `subject "${requested}" ${status}`
      : `${plural(kept.length, "named subject")}`;
  const text =
    ordered.length === 0
      ? "No frames: nothing is known."
      : `${plural(ordered.length, "frame")} over ${plural(shots.length, "shot")}, ${what}: ${
          sorted.length === 0
            ? kept.length === 0
              ? 'nothing to follow — name the subjects (name "…") to have them reviewed'
              : "nothing wrong seen at the sampled times"
            : `${plural(warnings, "warning")}, ${sorted.length - warnings} info`
        }${unsampledCuts.length > 0 ? `; ${plural(unsampledCuts.length, "cut")} not sampled on both sides (more --frames)` : ""}.`;
  return {
    frames: ordered.length,
    times,
    size,
    cuts: cutTimes,
    shots,
    unsampledCuts,
    ...(focus.length > 0 ? { focus } : {}),
    subject: {
      requested,
      status,
      ...(candidates ? { candidates } : {}),
    },
    subjects: kept.map(({ review }) => review),
    omittedSubjects: reviews.length - kept.length,
    findings: shown,
    omittedFindings: sorted.length - shown.length,
    summary: { warnings, info: sorted.length - warnings, byKind, text },
    limits: LIMITS,
  };
}
