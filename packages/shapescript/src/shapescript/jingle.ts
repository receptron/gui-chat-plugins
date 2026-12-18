// A script's `jingle { … }`: the music a model that moves is played with. Read
// here into a JingleScript score, which is data alone: the synthesizer that
// plays it is the viewers' (../sound), and nothing here, in the converter or
// on a server loads it.
//
// Everything that decides how much work a score is to play is checked here,
// before any of it is: its length, its lines, its notes and how long they are
// held. Only instruments JingleScript synthesizes are named; those that play
// recordings (a grand piano, some effects) would have to be fetched. Nor are
// its piccolo and trumpet: at the most notes a jingle may have, the trumpet
// took 47 s to render where the ones below took 2 to 5.

/** The instruments a `jingle` line may name, with the lowest and the highest
 *  pitch each plays, as JingleScript's own table has them (a test compares). */
export const JINGLE_INSTRUMENTS: Readonly<
  Record<string, readonly [string, string]>
> = {
  musicbox: ["C3", "C7"],
  glockenspiel: ["C3", "C8"],
  vibraphone: ["C3", "C7"],
  marimba: ["C2", "C7"],
  xylophone: ["C3", "C7"],
  electricpiano: ["E1", "C7"],
  organ: ["C2", "C7"],
  ukulele: ["C3", "C6"],
};

/** The longest motion a jingle plays with, in seconds. */
export const MAX_JINGLE_SECONDS = 300;
/** The most instrument lines of a jingle. */
export const MAX_JINGLE_PARTS = 6;
/** The most notes of a jingle, each pitch of a chord one of them. */
export const MAX_JINGLE_NOTES = 3200;
/** The longest a note is held, in seconds. */
export const MAX_JINGLE_HOLD = 8;
/** The most seconds all the notes are held together. */
export const MAX_JINGLE_HELD = 2400;
/** The longest melody line, in characters: checked before it is read. Room
 *  for `MAX_JINGLE_NOTES` short notes ("C#5:0.5 ") in one line. */
export const MAX_JINGLE_TEXT = 32000;

export const JINGLE_REVERBS = ["none", "room", "hall"] as const;
export type JingleReverb = (typeof JINGLE_REVERBS)[number];

export interface JingleNote {
  at: { seconds: number };
  len: { seconds: number };
  pitch: string[];
  vel: number;
}

/** A whole JingleScript score (`jinglescript/1`), every default written out,
 *  so that it is played without being parsed again. */
export interface JingleScore {
  format: "jinglescript/1";
  tempo: number;
  /** The model's motion, start to end: the music goes round with it. */
  length: { seconds: number };
  seed: number;
  master: {
    reverb: JingleReverb;
    loudness: number;
    fadeOut: number;
    limiter: boolean;
  };
  cues: Record<string, never>;
  tracks: {
    instrument: string;
    gain: number;
    pan: number;
    reverb: boolean;
    notes: JingleNote[];
  }[];
}

/** One instrument's line as written: what it plays, and how loud. */
export interface JinglePart {
  instrument: string;
  melody: string;
  /** 0 to 1. */
  volume: number;
}

/** A `jingle` block's values, before the model's motion is known. */
export interface JingleDraft {
  tempo: number;
  /** Seconds into the motion the first beat is at. */
  start: number;
  reverb: JingleReverb;
  parts: JinglePart[];
}

const SEMITONES: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};
const PITCH = /^([A-G])([#b]?)(\d)$/;
const semitoneOf = (pitch: string): number | undefined => {
  const [, letter = "", accidental, octave] = PITCH.exec(pitch) ?? [];
  const base = SEMITONES[letter];
  if (base === undefined) return undefined;
  return (
    Number(octave) * 12 +
    base +
    (accidental === "#" ? 1 : accidental === "b" ? -1 : 0)
  );
};

/** A time as an error says it. */
const said = (seconds: number): string => `${Number(seconds.toFixed(2))} s`;
/** Slack for times that add up to the end in floating point. */
const EPSILON = 1e-6;

/** The pitches of a note or a chord (C4+E4) that `instrument` plays. An error
 *  quotes `word`. */
export function pitchesOf(
  notes: string,
  instrument: string,
  word = notes,
): string[] {
  const [low, high] = JINGLE_INSTRUMENTS[instrument] as readonly [
    string,
    string,
  ];
  const pitches = notes.split("+");
  for (const pitch of pitches) {
    const semitone = semitoneOf(pitch);
    if (semitone === undefined)
      throw new Error(
        `\`${instrument}\` cannot read "${word}": a note is a letter and an octave (C5, F#4, Bb3), a chord is notes joined by + (C4+E4+G4), a rest is -`,
      );
    if (
      semitone < (semitoneOf(low) as number) ||
      semitone > (semitoneOf(high) as number)
    )
      throw new Error(
        `\`${instrument}\` does not reach ${pitch}: it plays ${low} to ${high}`,
      );
  }
  return pitches;
}

/** What one word of a melody plays, and for how many beats. */
function wordOf(
  word: string,
  instrument: string,
): { pitches: string[]; beats: number } {
  const [notes = "", length, ...rest] = word.split(":");
  const beats = length === undefined ? 1 : Number(length);
  if (
    rest.length > 0 ||
    (length !== undefined && !/^(\d+\.?\d*|\.\d+)$/.test(length)) ||
    !(beats > 0)
  )
    throw new Error(
      `\`${instrument}\` cannot read "${word}": a length is beats after a colon, as in C5:2 or C5:0.5`,
    );
  if (notes === "-") return { pitches: [], beats };
  return { pitches: pitchesOf(notes, instrument, word), beats };
}

/** What a `jingle` is that says nothing. */
export const jingleDraft = (): JingleDraft => ({
  tempo: 120,
  start: 0,
  reverb: "room",
  parts: [],
});

/** The score of `draft` over a motion of `duration` seconds. Throws, with what
 *  to change, for one past a limit or a melody that cannot be read. With
 *  `struck`, impacts play too (`impactMusic.ts`), and it may have no line. */
export function jingleScore(
  draft: JingleDraft,
  duration: number,
  { struck = false }: { struck?: boolean } = {},
): JingleScore {
  const { tempo, start, reverb, parts } = draft;
  if (duration > MAX_JINGLE_SECONDS)
    throw new Error(
      `it plays with a motion of ${MAX_JINGLE_SECONDS} s at most, and the model's is ${said(duration)}`,
    );
  if (parts.length === 0 && !struck)
    throw new Error(
      'it needs a line of notes, an instrument and its melody: musicbox "C5 E5 G5:2"',
    );
  if (parts.length > MAX_JINGLE_PARTS)
    throw new Error(`it takes ${MAX_JINGLE_PARTS} lines of notes at most`);
  let count = 0;
  let held = 0;
  const tracks = parts.map(({ instrument, melody, volume }) => {
    if (melody.length > MAX_JINGLE_TEXT)
      throw new Error(
        `\`${instrument}\` takes a melody of ${MAX_JINGLE_TEXT} characters at most`,
      );
    const notes: JingleNote[] = [];
    let beat = 0;
    for (const word of melody.split(/[\s|]+/)) {
      if (word === "") continue;
      const { pitches, beats } = wordOf(word, instrument);
      const at = start + (beat * 60) / tempo;
      const len = (beats * 60) / tempo;
      beat += beats;
      if (pitches.length === 0) continue;
      count += pitches.length;
      held += len * pitches.length;
      if (count > MAX_JINGLE_NOTES)
        throw new Error(
          `it takes ${MAX_JINGLE_NOTES} notes at most, each note of a chord counted`,
        );
      if (len > MAX_JINGLE_HOLD + EPSILON)
        throw new Error(
          `\`${instrument}\` holds "${word}" for ${said(len)}: ${MAX_JINGLE_HOLD} s at most`,
        );
      if (held > MAX_JINGLE_HELD + EPSILON)
        throw new Error(
          `its notes are held for more than ${MAX_JINGLE_HELD} s together: write fewer or shorter ones`,
        );
      if (at + len > duration + EPSILON)
        throw new Error(
          `\`${instrument}\` runs past the end: "${word}" ends at ${said(at + len)} and the model's motion at ${said(duration)}. Play it faster (tempo), start it sooner (start) or shorten it`,
        );
      notes.push({
        at: { seconds: at },
        len: { seconds: len },
        pitch: pitches,
        vel: volume,
      });
    }
    if (notes.length === 0)
      throw new Error(`\`${instrument}\` has no notes in its melody`);
    return { instrument, gain: 0, pan: 0.5, reverb: true, notes };
  });
  return {
    format: "jinglescript/1",
    tempo,
    length: { seconds: duration },
    seed: 1,
    // Quieter than a video's jingle: it plays beside a conversation. The short
    // fade keeps the cut from the end to the start from clicking.
    master: { reverb, loudness: -18, fadeOut: 0.05, limiter: true },
    cues: {},
    tracks,
  };
}

/** A model's music in a sentence, for the agent that wrote it. */
export function describeJingle(score: JingleScore): string {
  const notes = score.tracks.reduce(
    (sum, track) =>
      sum + track.notes.reduce((all, note) => all + note.pitch.length, 0),
    0,
  );
  const names = [...new Set(score.tracks.map((track) => track.instrument))];
  return `Music: ${notes} ${notes === 1 ? "note" : "notes"} (${names.join(", ")}) over the motion's ${said(score.length.seconds)}. The view is silent until the user presses its sound button: tell them it is there.`;
}
