// `sound marimba "C5" 0.8`, a line of a `physics` body: each impact on it is a
// note of the model's music, at the impact's own time and as loud as it was
// fast, beside what a `jingle` writes and within the same limits. The notes
// are made once, with the model; moving a bar or changing the gravity moves
// them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseScore } from "jinglescript/browser";
import { executePresentShapeScript, samples } from "../src/core/index";
import { TOOL_DEFINITION } from "../src/core/definition";
import {
  IMPACT_GAP,
  IMPACT_HOLD,
  IMPACT_LEAST_SPEED,
  withImpacts,
  type Strike,
} from "../src/shapescript/impactMusic";
import {
  jingleDraft,
  jingleScore,
  MAX_JINGLE_HELD,
  MAX_JINGLE_NOTES,
  MAX_JINGLE_PARTS,
  type JingleScore,
} from "../src/shapescript/jingle";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { renderJingle } from "../src/sound";

const infoOf = (script: string) =>
  sceneInfoOf(astToThreeJS(parseShapeScript(script)));
const sure = <T>(value: T | undefined | null): T => {
  assert.ok(value !== undefined && value !== null);
  return value;
};
/** Every note of a score, in the order it sounds. */
const notesOf = (score: JingleScore) =>
  score.tracks
    .flatMap(({ instrument, notes }) =>
      notes.map(({ at, len, pitch, vel }) => ({
        instrument,
        time: at.seconds,
        length: len.seconds,
        pitch: pitch.join("+"),
        volume: vel,
      })),
    )
    .sort((one, other) => one.time - other.time);

/** A ball dropped on a bar whose top is at 0, `height` above it. */
const drop = ({
  height = 2,
  gravity = 9.8,
  sound = 'sound marimba "C5"',
  ball = "",
  restitution = 0,
  duration = 3,
} = {}): string => `physics {
    duration ${duration}
    gravity ${gravity}
    restitution ${restitution}
    box {
        name "bar"
        position 0 -0.1 0
        size 2 0.2 2
        ${sound}
    }
    ball {
        radius 0.25
        position 0 ${height} + 0.25 0
        ${ball}
    }
}`;
const MARBLES = (
  sure(samples.find((one) => one.name === "Physics")).args as { script: string }
).script;

describe("a body's sound", () => {
  it("is a note at the time its ball lands, worked out from the height and the gravity", () => {
    for (const [height, gravity] of [
      [2, 9.8],
      [3, 9.8],
      [2, 4],
    ] as const) {
      const { jingle, physics } = infoOf(drop({ height, gravity }));
      const [note, ...rest] = notesOf(sure(jingle));
      assert.equal(rest.length, 0);
      const [impact] = sure(physics).impacts;
      assert.equal(sure(note).time, sure(impact).time, "to the last bit");
      assert.ok(
        Math.abs(sure(note).time - Math.sqrt((2 * height) / gravity)) < 1e-3,
      );
    }
  });

  it("has the instrument, the pitch and the strength written", () => {
    const only = (sound: string) => sure(notesOf(heard(sound))[0]);
    const heard = (sound: string) => sure(infoOf(drop({ sound })).jingle);
    assert.deepEqual(only('sound organ "C4+E4" 0.35'), {
      instrument: "organ",
      time: only('sound organ "C4+E4" 0.35').time,
      length: IMPACT_HOLD,
      pitch: "C4+E4",
      volume: 0.35,
    });
    assert.equal(only('sound marimba "C5"').volume, 0.8);
    assert.equal(only('sound "marimba" "C5"').instrument, "marimba");
    assert.equal(heard('sound marimba "C5"').master.reverb, "room");
  });

  it("reads the script's values, and a name of the script's own as that", () => {
    const script = `define notes "C4" "E4" "G4"
define organ "xylophone"
physics {
    duration 2
    restitution 0
    for i in 0 to 2 {
        box {
            position i 0 0
            size 0.8 0.1 0.5
            sound organ notes[i] 0.2 + i * 0.1
        }
        ball {
            radius 0.1
            position i 1 + i * 0.5 0
        }
    }
}`;
    const notes = notesOf(sure(infoOf(script).jingle));
    assert.deepEqual(
      notes.map(({ pitch, instrument }) => `${instrument} ${pitch}`),
      ["xylophone C4", "xylophone E4", "xylophone G4"],
    );
  });

  it("is louder the faster the impact, the fastest as loud as written", () => {
    const { jingle, physics } = infoOf(
      drop({ restitution: 0.7, sound: 'sound marimba "C5" 0.9' }),
    );
    const notes = notesOf(sure(jingle));
    const { impacts } = sure(physics);
    assert.ok(notes.length >= 4);
    assert.equal(sure(notes[0]).volume, 0.9);
    notes.forEach(({ time, volume }, index) => {
      const impact = sure(impacts.find((each) => each.time === time));
      assert.ok(
        Math.abs(volume - (0.9 * impact.speed) / sure(impacts[0]).speed) <
          1e-12,
      );
      if (index > 0) assert.ok(volume < sure(notes[index - 1]).volume);
    });
  });

  it("is of either of the two that meet, or of both", () => {
    const one = infoOf(
      drop({ sound: "", ball: 'sound xylophone "C6"' }),
    ).jingle;
    assert.deepEqual(
      notesOf(sure(one)).map(({ instrument }) => instrument),
      ["xylophone"],
    );
    const both = notesOf(
      sure(infoOf(drop({ ball: 'sound xylophone "C6"' })).jingle),
    );
    assert.equal(both.length, 2);
    assert.equal(sure(both[0]).time, sure(both[1]).time);
  });

  it("is not heard from a ball that rolls, rests or only starts there", () => {
    const info = infoOf(drop({ height: 0, ball: "velocity 0.4 0 0" }));
    assert.equal(info.jingle, undefined, "no music, so no sound button");
    assert.deepEqual(sure(sure(info.physics).music).notes, []);
    assert.match(info.warnings.join(), /no impact sounds/);
  });

  it("is nothing to a script without one", () => {
    const info = infoOf(drop({ sound: "" }));
    assert.equal(info.jingle, undefined);
    assert.ok(!("music" in sure(info.physics)));
    assert.deepEqual(info.warnings, []);
    // Nor does it move anything: the impacts are the same with it.
    assert.deepEqual(sure(info.physics).impacts, [
      ...sure(infoOf(drop()).physics).impacts,
    ]);
    // A block of the script's own keeps the name.
    infoOf(
      "define sound { cube { size 0.1 } }\nphysics {\nduration 1\nball {\nradius 1\nsound\n}\nbox {\nposition 0 -3 0\n}\n}",
    );
  });

  it("is refused by its line, with what to write", () => {
    const refused: [string, RegExp][] = [
      [
        "sound marimba",
        /`box` \(line 5\).*`sound` \(line 9\).*sound marimba "C5" 0\.8/,
      ],
      ['sound marimba "C5" 2', /above 0 and up to 1/],
      ['sound marimba "C5" 0', /above 0 and up to 1/],
      ['sound marimba "C5" 0.5 0.5', /an instrument, a note in quotes/],
      ['sound "C5"', /an instrument, a note in quotes/],
      ['sound grandpiano "C5"', /no `grandpiano`.*marimba/],
      ['sound marimba "C9"', /does not reach C9/],
      ['sound marimba "C5:2"', /cannot read "C5:2"/],
      ['sound marimba "-"', /cannot read "-"/],
      ['sound marimba "C5"\nsound marimba "D5"', /takes one `sound`/],
    ];
    for (const [sound, why] of refused)
      assert.throws(() => infoOf(drop({ sound })), why, sound);
  });
});

describe("the notes of the impacts", () => {
  const body = (index: number) => ({ kind: "box" as const, index });
  const BARS = Array.from({ length: 400 }, (_, index) => body(index + 1));
  const strike = (
    time: number,
    speed: number,
    bar = 0,
    instrument = "marimba",
    pitches = ["C5"],
  ): Strike => ({
    time,
    speed,
    body: sure(BARS[bar]),
    sound: { instrument, pitches, strength: 1 },
  });
  const empty = (seconds = 30, ...parts: [string, string][]) =>
    jingleScore(
      {
        ...jingleDraft(),
        parts: parts.map(([instrument, melody]) => ({
          instrument,
          melody,
          volume: 0.5,
        })),
      },
      seconds,
      { struck: true },
    );
  const timesOf = (strikes: Strike[], score = empty()) =>
    withImpacts(score, strikes).music.notes.map(({ time }) => time);

  it("leave out the slowest, the crowded and the last", () => {
    assert.deepEqual(
      timesOf([
        strike(1, 10),
        strike(2, 10 * IMPACT_LEAST_SPEED * 0.99),
        strike(3, 10 * IMPACT_LEAST_SPEED),
        // One bar struck again at once: the faster of the two.
        strike(4, 5),
        strike(4 + IMPACT_GAP / 2, 6),
        // Another bar at the same moment is another note.
        strike(4, 5, 1),
        strike(30 - IMPACT_GAP / 2, 10),
      ]),
      [1, 3, 4, 4 + IMPACT_GAP / 2],
    );
    const { music } = withImpacts(empty(), [strike(1, 10), strike(2, 0.1)]);
    assert.equal(music.quiet, 1);
    assert.equal(music.omitted, 0);
  });

  it("end with the motion", () => {
    const { score } = withImpacts(empty(4), [strike(3.8, 1)]);
    const [note] = notesOf(score);
    assert.ok(sure(note).time + sure(note).length <= 4);
    parseScore(structuredClone(score));
  });

  it("keep the fastest at the limit, the earlier of two alike, and say how many are silent", () => {
    const strikes = Array.from({ length: MAX_JINGLE_NOTES + 40 }, (_, index) =>
      strike(1 + index * 0.09, index % 2 ? 2 : 1, index % 400),
    );
    const { score, music, warnings } = withImpacts(empty(300), strikes);
    assert.equal(music.notes.length, MAX_JINGLE_NOTES);
    assert.equal(music.omitted, 40);
    const fast = strikes.filter(({ speed }) => speed === 2);
    const slow = strikes.filter(({ speed }) => speed === 1);
    assert.deepEqual(
      music.notes.map(({ time }) => time),
      [...fast, ...slow.slice(0, MAX_JINGLE_NOTES - fast.length)]
        .map(({ time }) => time)
        .sort((one, other) => one - other),
    );
    assert.equal(warnings.length, 1);
    assert.match(
      sure(warnings[0]),
      /0 of the notes written.*of 3240 impacts that would sound, the 3200 fastest do and 40 are silent/,
    );
    assert.deepEqual(withImpacts(empty(300), strikes), {
      score,
      music,
      warnings,
    });
  });

  it("share the notes, the holding and the lines with what is written, which comes first", () => {
    const strikes = Array.from({ length: 200 }, (_, index) =>
      strike(1 + index * 0.2, 1 + index / 200, index),
    );
    // 3100 notes written in two lines (a note of C5:0.25 is 0.125 s): 100 left.
    const written = MAX_JINGLE_NOTES - 100;
    const half = "C5:0.25 ".repeat(written / 2);
    const many = empty(300, ["musicbox", half], ["musicbox", half]);
    const mixed = withImpacts(many, strikes);
    assert.equal(mixed.music.notes.length, 100);
    assert.deepEqual(mixed.score.tracks.slice(0, 2), many.tracks, "as written");
    assert.match(mixed.warnings.join(), /3100 of the notes written/);

    // 2386 s held already (120 beats a minute): 14 s are left, 28 notes.
    const word = "C4+E4+G4+B4:16 ".repeat(37);
    const held = empty(
      300,
      ["organ", word],
      ["organ", word],
      ["organ", "C4+E4+G4:12"],
    );
    const left = withImpacts(held, strikes.slice(0, 100)).music;
    const holding = MAX_JINGLE_HELD - (2 * 37 * 32 + 18);
    assert.equal(holding, 14);
    assert.equal(left.notes.length, holding / IMPACT_HOLD);

    const full = empty(
      30,
      ...Array.from({ length: MAX_JINGLE_PARTS - 1 }, (): [string, string] => [
        "musicbox",
        "C5",
      ]),
    );
    const lines = withImpacts(full, [
      strike(1, 1, 0, "organ"),
      strike(2, 9, 1, "marimba"),
    ]);
    assert.equal(lines.score.tracks.length, MAX_JINGLE_PARTS);
    assert.deepEqual(
      lines.music.notes.map(({ instrument }) => instrument),
      ["organ"],
      "the first struck has the line left",
    );
    assert.match(
      lines.warnings.join(),
      /5 are written: the `sound` of marimba/,
    );
  });

  it("are few enough from a script that has very many, and it says so", () => {
    // (The impacts a physics block lists are limited too, to 1024: so the
    // notes written take all but 20 of the limit, for the impacts to pass.)
    const line = `musicbox "${"C5:0.25 ".repeat((MAX_JINGLE_NOTES - 20) / 2)}"`;
    const script = `jingle {
${line}
${line}
}
animate {
    key 0 position 0 0 0
    key 200 position 1 0 0
    cube
}
physics {
    duration 12
    gravity 20
    restitution 1
    friction 0
    for x in 0 to 15 {
        box {
            position x 0 0
            size 0.9 0.1 0.9
            sound glockenspiel "C6" 0.5
        }
        ball {
            radius 0.1
            position x 0.5 + x * 0.05 0
        }
    }
}`;
    const first = infoOf(script);
    assert.equal(notesOf(sure(first.jingle)).length, MAX_JINGLE_NOTES);
    assert.match(
      first.warnings.join(),
      /`physics` \(line \d+\): music has 3200 notes.*3180 of the notes written.*the 20 fastest do and \d+ are silent/,
    );
    const again = infoOf(script);
    assert.deepEqual(again.jingle, first.jingle);
    assert.deepEqual(again.warnings, first.warnings);
  });
});

describe("impacts beside a jingle", () => {
  const WRITTEN = 'jingle {\n reverb "none"\n musicbox "C5 E5"\n}\n';

  it("play in one score, each where it was", () => {
    const written = sure(infoOf(`${WRITTEN}${drop({ sound: "" })}`).jingle);
    const struck = sure(infoOf(drop()).jingle);
    const both = sure(infoOf(`${WRITTEN}${drop()}`).jingle);
    assert.deepEqual(both.tracks, [...written.tracks, ...struck.tracks]);
    assert.equal(both.master.reverb, "none");
    assert.deepEqual(parseScore(structuredClone(both)), both);
  });

  it("need no written line, and a jingle alone still does", () => {
    const reverb = 'jingle {\n reverb "hall"\n}\n';
    const score = sure(infoOf(reverb + drop()).jingle);
    assert.equal(score.master.reverb, "hall");
    assert.throws(
      () => infoOf(reverb + drop({ sound: "" })),
      /needs a line of notes/,
    );
  });

  it("go round with a motion longer than the physics, up to the limit", () => {
    const longer = (seconds: number) =>
      `animate {\n key 0 position 5 0 0\n key ${seconds} position 6 0 0\n cube\n}\n${drop()}`;
    const score = sure(infoOf(longer(8)).jingle);
    assert.equal(score.length.seconds, 8);
    assert.deepEqual(
      notesOf(score).map(({ time }) => time),
      notesOf(sure(infoOf(drop()).jingle)).map(({ time }) => time),
    );
    assert.equal(sure(infoOf(longer(300)).jingle).length.seconds, 300);
    assert.throws(() => infoOf(longer(301)), /`sound`s: .*300 s at most/);
  });

  it("are heard when they happen", async () => {
    const { jingle } = infoOf(
      `jingle {\n reverb "none"\n}\n${drop({ height: 3 })}`,
    );
    const score = sure(jingle);
    const { audio, sampleRate } = await renderJingle(score);
    const first = audio[0].findIndex((each) => Math.abs(each) > 1e-3);
    const { time } = sure(notesOf(score)[0]);
    assert.ok(Math.abs(first / sampleRate - time) < 1e-3);
  });
});

describe("the marble run, an instrument", () => {
  const barNotes = (script: string) =>
    notesOf(sure(infoOf(script).jingle)).filter(
      ({ instrument }) => instrument === "vibraphone",
    );
  const SCALE = ["C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5"];

  it("has eight bars of eight pitches, and every one is played", () => {
    const { jingle, physics, warnings } = infoOf(MARBLES);
    assert.deepEqual(warnings, []);
    const { notes, omitted } = sure(sure(physics).music);
    assert.equal(omitted, 0);
    const pitches = new Map<string, Set<string>>();
    for (const { body, pitch } of notes)
      pitches.set(
        sure(body.name),
        (pitches.get(sure(body.name)) ?? new Set()).add(pitch),
      );
    assert.deepEqual(
      SCALE.map((_, index) => [...sure(pitches.get(`bar ${index + 1}`))]),
      SCALE.map((pitch) => [pitch]),
    );
    assert.equal(pitches.size, 8, "and nothing else sounds");
    // The chords are written; the rest is struck.
    assert.deepEqual(
      sure(jingle).tracks.map(({ instrument }) => instrument),
      ["electricpiano", "vibraphone"],
    );
  });

  it("plays up the scale with each marble, at its impacts' own times", () => {
    const { physics } = infoOf(MARBLES);
    const { impacts } = sure(physics);
    const struck = impacts.filter(({ other }) =>
      other.name?.startsWith("bar "),
    );
    assert.deepEqual(
      barNotes(MARBLES).map(({ time }) => time),
      struck.map(({ time }) => time),
    );
    for (let marble = 1; marble <= 5; marble++)
      assert.deepEqual(
        struck
          .filter(({ ball }) => ball.name === `marble ${marble}`)
          .map(({ other }) => other.name),
        SCALE.map((_, index) => `bar ${index + 1}`),
      );
  });

  it("plays at other times when the gravity or a bar's height is another", () => {
    const changed = (from: string, to: string) => {
      assert.equal(MARBLES.split(from).length, 2, from);
      return barNotes(MARBLES.replace(from, to));
    };
    const as = barNotes(MARBLES);
    const heavier = changed(
      "    duration 14\n",
      "    duration 14\n    gravity 12\n",
    );
    // What falls and rolls from rest takes the square root of the gravity
    // less time, the whole way down.
    const ratio = sure(heavier[0]).time / sure(as[0]).time;
    assert.ok(Math.abs(ratio - Math.sqrt(9.8 / 12)) < 0.01, String(ratio));
    const lower = changed(
      "define height(i) { 2.2 - i",
      "define height(i) { 2.1 - i",
    );
    assert.ok(sure(lower[0]).time > sure(as[0]).time + 0.01);
    assert.notDeepEqual(
      lower.map(({ time }) => time),
      as.map(({ time }) => time),
    );
  });
});

describe("what an agent is told", () => {
  it("is which impacts sound, when, what and how loud", async () => {
    const told = await executePresentShapeScript({} as never, {
      title: "Drop",
      script: drop({ height: 2, restitution: 0.5 }),
    });
    assert.match(
      told.message ?? "",
      /Impacts that sound: \d+ \(0\.64 s box "bar" marimba C5 at 0\.8; /,
    );
    assert.match(told.message ?? "", /Music: \d+ notes \(marimba\)/);
    assert.match(told.message ?? "", /silent until the user presses/);
  });

  it("is how to write one, with an example that plays three notes and a chord", () => {
    const described = TOOL_DEFINITION.parameters.properties.script.description;
    const [, example] =
      /\n- sound \([\s\S]*?\):\n( {2}define notes[\s\S]*?)\n- /.exec(
        described,
      ) ?? [];
    const { jingle, warnings } = infoOf(sure(example));
    assert.deepEqual(warnings, []);
    const notes = notesOf(sure(jingle));
    assert.deepEqual(
      [...new Set(notes.map(({ pitch }) => pitch))],
      ["C3+G3", "C5", "E5", "G5"],
    );
  });
});
