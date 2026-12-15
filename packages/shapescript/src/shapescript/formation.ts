// A `formation { at bar 2 "lead" -1 0 0.5 … }`: where each dancer stands on
// the stage at a time. Not upstream's: an extension of this package.
//
// Between two marks at different places a dancer travels: its body is
// carried along a straight line that speeds up over the first beat and slows
// over the last (`travelAt`), turned to face the way it goes where it is to
// face its path, and its feet step there, one a beat, each put down where the
// body will be over it and held there (`dance.ts`, which bakes the steps into
// the feet's `ik` locks). A foot that is down never slides.
//
// Here are the path and the facing, as functions of the time alone, in the
// rig's own space (it faces +x, its right is +z), the first mark at its
// origin: the dance reads them, and so does a camera that follows the dancer
// (`stage.ts`'s marks), which goes with the path and not the dance's bounce.

/** How a dancer faces as it travels: the audience (as the rig is turned), or
 *  the way it goes, turning to it over the first beat and back over the
 *  last. */
export type FormationFace = "front" | "path";
export const FORMATION_FACES: readonly FormationFace[] = ["front", "path"];

/** The most marks a dancer has, and the most dancers a formation places. */
export const MAX_FORMATION_MARKS = 64;
export const MAX_FORMATION_DANCERS = 32;

/** The longest stride of a travel (from where a foot was down to where it
 *  is next), in legs: a brisk walk's at a step a beat, a light run's at two.
 *  Past it the steps come twice a beat, and past that the travel is
 *  refused. */
export const MAX_TRAVEL_STEP = 1.6;

/** A mark in the rig's own space, its time in seconds. */
export interface TravelMark {
  time: number;
  x: number;
  z: number;
  /** How it faces on the way to this mark. */
  face: FormationFace;
  line?: number;
}

/** One stretch from a mark to the next at another place. */
export interface Travel {
  from: number;
  to: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** The way it goes, as a heading about +y (0 along +x). */
  way: number;
  face: FormationFace;
  /** Seconds it speeds up over, and slows over. */
  ramp: number;
  line?: number;
}

/** The stretches between marks at different places. */
export function travelsOf(
  marks: readonly TravelMark[],
  beat: number,
): Travel[] {
  const travels: Travel[] = [];
  for (let n = 1; n < marks.length; n++) {
    const a = marks[n - 1] as TravelMark;
    const b = marks[n] as TravelMark;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if (Math.hypot(dx, dz) <= 1e-9) continue;
    const span = b.time - a.time;
    travels.push({
      from: a.time,
      to: b.time,
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      way: Math.atan2(-dz, dx),
      face: b.face,
      ramp: Math.min(span / 2, beat),
      ...(b.line === undefined ? {} : { line: b.line }),
    });
  }
  return travels;
}

/** How far along a travel of `span` seconds it is `time` in, 0 to 1: speeding
 *  up evenly over `ramp`, at one speed, and slowing evenly over `ramp`. */
export function travelShare(time: number, span: number, ramp: number): number {
  if (!(time > 0)) return 0;
  if (!(time < span)) return 1;
  const top = 1 / (span - ramp);
  if (time < ramp) return (top * time * time) / (2 * ramp);
  if (time > span - ramp) return 1 - (top * (span - time) ** 2) / (2 * ramp);
  return top * (time - ramp / 2);
}

const smooth = (share: number): number => {
  const s = Math.min(1, Math.max(0, share));
  return s * s * (3 - 2 * s);
};

/** Where the dancer stands at `time`, and how far it is turned from the way
 *  the rig faces (radians about +y). Before the first mark it is at the
 *  first; after the last, at the last. */
export function travelAt(
  marks: readonly TravelMark[],
  travels: readonly Travel[],
  time: number,
): { x: number; z: number; heading: number } {
  const first = marks[0];
  if (!first) return { x: 0, z: 0, heading: 0 };
  let x = first.x;
  let z = first.z;
  for (const mark of marks) {
    if (mark.time > time) break;
    x = mark.x;
    z = mark.z;
  }
  const travel = travels.find(({ from, to }) => time > from && time < to);
  if (!travel) return { x, z, heading: 0 };
  const span = travel.to - travel.from;
  const local = time - travel.from;
  const share = travelShare(local, span, travel.ramp);
  let heading = 0;
  if (travel.face === "path") {
    const turn = Math.max(travel.ramp, 1e-9);
    heading =
      travel.way *
      smooth(local / turn) *
      (1 - smooth((local - span + turn) / turn));
  }
  return {
    x: travel.ax + (travel.bx - travel.ax) * share,
    z: travel.az + (travel.bz - travel.az) * share,
    heading,
  };
}

/** The travel a time is in: undefined between them. */
export function travelOfTime(
  travels: readonly Travel[],
  time: number,
): Travel | undefined {
  return travels.find(({ from, to }) => time >= from && time <= to);
}

/** What a formation came to, for the report and the tools. */
export interface ScriptFormation {
  line?: number;
  dancers: {
    name: string;
    marks: number;
    travels: number;
    /** How far it goes in all, in the space it is written in. */
    distance: number;
    /** Whether it ends where it began, and so loops without a jump. */
    loops: boolean;
  }[];
  /** The nearest two dancers come, between their hips, and when. */
  closest?: { names: [string, string]; distance: number; time: number };
}

const said = (value: number): string => String(Number(value.toFixed(2)));

/** A formation in a sentence, for the agent that wrote it. */
export function describeFormation(formation: ScriptFormation): string {
  const { dancers, closest } = formation;
  const travels = dancers.reduce((sum, each) => sum + each.travels, 0);
  const distance = dancers.reduce((sum, each) => sum + each.distance, 0);
  const jumping = dancers
    .filter(({ loops }) => !loops)
    .map(({ name }) => `"${name}"`);
  return `Formation: ${dancers.length} dancer${dancers.length === 1 ? "" : "s"} (${dancers.map(({ name }) => `"${name}"`).join(", ")}), ${travels} travel${travels === 1 ? "" : "s"}, ${said(distance)} in all${closest ? `; nearest, "${closest.names[0]}" and "${closest.names[1]}" ${said(closest.distance)} apart at ${said(closest.time)} s` : ""}; ${jumping.length === 0 ? "every dancer ends where it began" : `${jumping.join(", ")} end${jumping.length === 1 ? "s" : ""} away from where ${jumping.length === 1 ? "it" : "they"} began and jump back as the motion loops`}.`;
}
