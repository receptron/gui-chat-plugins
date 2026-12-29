// The notes a `physics` plays: a body with a `sound` line sounds each time it
// is struck. The impacts are known once the model is built (`physics.ts`), so
// the notes are made here, then, as notes of the one score a `jingle` is, each
// at its impact's own time: a viewer plays them as it plays written music, by
// the same clock, and detects nothing while it plays.
//
// Which impacts sound is decided in a fixed order, by their speed and then by
// when they happened, so the same script always has the same notes.
import {
  MAX_JINGLE_HELD,
  MAX_JINGLE_NOTES,
  MAX_JINGLE_PARTS,
  type JingleNote,
  type JingleScore,
} from "./jingle";
import type { ImpactMusic, PhysicsBodyName } from "./physics";

/** How long a struck note is held, in seconds. Bars and plucked strings ring
 *  on as they do; an organ stops. */
export const IMPACT_HOLD = 0.5;
/** An impact slower than this share of the fastest that could sound makes no
 *  note: the last small bounces of a ball that comes to rest. */
export const IMPACT_LEAST_SPEED = 0.05;
/** One body sounds once in this many seconds, for the faster of two impacts:
 *  closer than this they are a buzz, not two notes. */
export const IMPACT_GAP = 0.05;

/** A body's `sound` line. */
export interface BodySound {
  part?: true;
  instrument: string;
  /** One, or a chord. */
  pitches: readonly string[];
  /** How loud the fastest impact is, above 0 and up to 1. */
  strength: number;
}

/** A body with a `sound`, struck. */
export interface Strike {
  time: number;
  speed: number;
  body: PhysicsBodyName;
  sound: BodySound;
}

/** The strikes that are notes: not too slow, not at the very end, and no two
 *  of a body within `IMPACT_GAP`. The fastest first. */
export function heard(strikes: readonly Strike[], duration: number): Strike[] {
  const inTime = strikes.filter(({ time }) => time <= duration - IMPACT_GAP);
  const fastest = inTime.reduce((most, { speed }) => Math.max(most, speed), 0);
  const times = new Map<PhysicsBodyName, number[]>();
  return inTime
    .filter(({ speed }) => speed >= fastest * IMPACT_LEAST_SPEED)
    .map((strike, order) => ({ strike, order }))
    .sort(
      (one, other) =>
        other.strike.speed - one.strike.speed ||
        one.strike.time - other.strike.time ||
        one.order - other.order,
    )
    .flatMap(({ strike }) => {
      const before = times.get(strike.body) ?? [];
      if (before.some((time) => Math.abs(time - strike.time) < IMPACT_GAP))
        return [];
      times.set(strike.body, [...before, strike.time]);
      return [strike];
    });
}

/**
 * `score` with a note for each strike that is heard, at the strike's time and
 * as loud as it was fast, in a line for each instrument after the written
 * ones. What is written comes first: the strikes have the lines, the notes and
 * the seconds of holding it left, and where they are too many the fastest are
 * kept. `warnings` says what was left out.
 */
export function withImpacts(
  score: JingleScore,
  strikes: readonly Strike[],
): { score: JingleScore; music: ImpactMusic; warnings: string[] } {
  const duration = score.length.seconds;
  const warnings: string[] = [];
  const audible = heard(strikes, duration);
  const fastest = audible[0]?.speed ?? 0;

  // In the order they are first struck, as the impacts are listed.
  const wanted = [
    ...new Set(
      strikes
        .filter((strike) => audible.includes(strike))
        .map(({ sound }) => sound.instrument),
    ),
  ];
  const instruments = wanted.slice(
    0,
    Math.max(0, MAX_JINGLE_PARTS - score.tracks.length),
  );
  const silenced = wanted.slice(instruments.length);
  if (silenced.length > 0)
    warnings.push(
      `music has ${MAX_JINGLE_PARTS} lines at most, the \`jingle\`'s and one for each instrument the impacts play, and ${score.tracks.length} are written: the \`sound\` of ${silenced.join(", ")} is not played — use fewer instruments`,
    );

  let count = 0;
  let held = 0;
  for (const { notes } of score.tracks)
    for (const { pitch, len } of notes) {
      count += pitch.length;
      held += len.seconds * pitch.length;
    }
  const written = count;
  const playable = audible.filter(({ sound }) =>
    instruments.includes(sound.instrument),
  );
  const kept: Strike[] = [];
  for (const strike of playable) {
    const { length } = strike.sound.pitches;
    const longer = length * Math.min(IMPACT_HOLD, duration - strike.time);
    // Stop at the first that does not fit, so that none slower is kept.
    if (count + length > MAX_JINGLE_NOTES || held + longer > MAX_JINGLE_HELD)
      break;
    count += length;
    held += longer;
    kept.push(strike);
  }
  const over = playable.length - kept.length;
  if (over > 0)
    warnings.push(
      `music has ${MAX_JINGLE_NOTES} notes and ${MAX_JINGLE_HELD} s of holding them at most, ${written} of the notes written in the \`jingle\`: of ${playable.length} impacts that would sound, the ${kept.length} fastest do and ${over} are silent — fewer balls, a lower \`restitution\` or a \`sound\` on fewer bodies`,
    );

  kept.sort(
    (one, other) =>
      one.time - other.time || strikes.indexOf(one) - strikes.indexOf(other),
  );
  const volume = ({ speed, sound }: Strike): number =>
    sound.strength * (speed / fastest);
  const tracks = instruments
    .map((instrument) => ({
      instrument,
      gain: 0,
      pan: 0.5,
      reverb: true,
      notes: kept
        .filter(({ sound }) => sound.instrument === instrument)
        .map((strike): JingleNote => ({
          at: { seconds: strike.time },
          len: { seconds: Math.min(IMPACT_HOLD, duration - strike.time) },
          pitch: [...strike.sound.pitches],
          vel: volume(strike),
        })),
    }))
    .filter(({ notes }) => notes.length > 0);
  return {
    score: { ...score, tracks: [...score.tracks, ...tracks] },
    music: {
      notes: kept.map((strike) => ({
        time: strike.time,
        body: strike.body,
        instrument: strike.sound.instrument,
        pitch: strike.sound.pitches.join("+"),
        volume: volume(strike),
      })),
      quiet: strikes.length - audible.length,
      omitted: audible.length - kept.length,
    },
    warnings,
  };
}
