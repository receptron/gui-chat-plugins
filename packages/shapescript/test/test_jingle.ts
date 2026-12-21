// `jingle { … }`: the music a model that moves is played with. It is read in
// the core as data, within its limits, and never touches the model; the sound
// is made in the page alone, once the user asks, and is then the clock the
// model follows through a pause, a seek, a held control and the turn of a
// round; and what makes it never reaches a server.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import * as THREE from "three";
import { listInstruments, parseScore } from "jinglescript/browser";
import { executePresentShapeScript, samples } from "../src/core/index";
import { TOOL_DEFINITION } from "../src/core/definition";
import { createModelDisplay } from "../src/display/instancing";
import {
  createModelPlayback,
  type ModelPlayback,
  type PlaybackClock,
} from "../src/display/playback";
import {
  JINGLE_INSTRUMENTS,
  MAX_JINGLE_HELD,
  MAX_JINGLE_NOTES,
  MAX_JINGLE_PARTS,
  MAX_JINGLE_SECONDS,
  MAX_JINGLE_TEXT,
  type JingleScore,
} from "../src/shapescript/jingle";
import { parseShapeScript } from "../src/shapescript/parser";
import { seekPose } from "../src/shapescript/pose";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { createModelSound, renderJingle, type SoundState } from "../src/sound";
import { importSpecifiersIn } from "./pluginExternals";

const build = (script: string) => astToThreeJS(parseShapeScript(script));
const MOVES = (seconds = 4) =>
  `animate {\n    key 0 position 0\n    key ${seconds} position 1\n    cube\n}`;
const jingle = (...lines: string[]) => `jingle {\n${lines.join("\n")}\n}\n`;
const scoreOf = (script: string): JingleScore => {
  const { jingle: score } = sceneInfoOf(build(script));
  assert.ok(score);
  return score;
};
const BOX = (
  samples.find((one) => one.name === "Jingle")?.args as { script: string }
).script;

describe("a jingle block", () => {
  it("is read into a score as long as the motion", () => {
    const score = scoreOf(
      `define beat 0.5\n${jingle(
        "tempo 60 / beat",
        "start beat * 2",
        'reverb "hall"',
        'musicbox "C5 - E5:2 | F#4+Bb4:.5"',
        'organ "C4" 0.25',
      )}${MOVES()}`,
    );
    assert.equal(score.tempo, 120);
    assert.equal(score.length.seconds, 4);
    assert.equal(score.master.reverb, "hall");
    assert.deepEqual(score.tracks[0]?.notes, [
      { at: { seconds: 1 }, len: { seconds: 0.5 }, pitch: ["C5"], vel: 0.8 },
      { at: { seconds: 2 }, len: { seconds: 1 }, pitch: ["E5"], vel: 0.8 },
      {
        at: { seconds: 3 },
        len: { seconds: 0.25 },
        pitch: ["F#4", "Bb4"],
        vel: 0.8,
      },
    ]);
    assert.equal(score.tracks[1]?.notes[0]?.vel, 0.25);
  });

  it("is a whole JingleScript score, with nothing left to fill in", () => {
    const score = scoreOf(BOX);
    assert.deepEqual(parseScore(structuredClone(score)), score);
  });

  it("names only instruments that are synthesized, with their own ranges", () => {
    const known = new Map<string, unknown>(
      listInstruments().map((one) => [one.name, one]),
    );
    for (const [name, [low, high]] of Object.entries(JINGLE_INSTRUMENTS)) {
      const told = JSON.parse(JSON.stringify(known.get(name))) as Record<
        string,
        unknown
      >;
      assert.deepEqual(told.range, { low, high }, name);
      assert.ok(!told.sampled, name);
    }
  });

  it("leaves the model, and what the script draws at random, alone", () => {
    const at = (script: string) => {
      const model = build(script);
      model.updateMatrixWorld(true);
      const places: number[] = [];
      model.traverse((each) => places.push(...each.matrixWorld.elements));
      return places;
    };
    const rest = `cube { position rnd rnd rnd }\n${MOVES()}`;
    const music = jingle("start rnd", 'musicbox "C5"');
    assert.deepEqual(at(music + rest), at(rest));
    const model = build(music + rest);
    assert.ok(!JSON.stringify(model.userData).includes("musicbox"));
  });

  it("is absent from a script without one, and the name stays the script's own", () => {
    assert.ok(!("jingle" in sceneInfoOf(build(MOVES()))));
    const own = build(
      `define jingle {\n    option size 1\n    cube\n}\njingle { size 2 }\n${MOVES()}`,
    );
    assert.ok(!("jingle" in sceneInfoOf(own)));
    build("define jingle 2\ncube { size jingle }");
  });

  it("is not played, and said so, where nothing moves", () => {
    const info = sceneInfoOf(build(`${jingle('musicbox "C5"')}cube`));
    assert.equal(info.jingle, undefined);
    assert.match(info.warnings.join(), /line 1.*nothing in this model moves/);
  });

  it("refuses what it cannot play, by its line and what to write", () => {
    const refused: [string, RegExp][] = [
      [
        jingle('grandpiano "C5"'),
        /`jingle` \(line 1\): it has no `grandpiano`.*musicbox/,
      ],
      [jingle('musicbox "H5"'), /cannot read "H5": a note is a letter/],
      [jingle('musicbox "C5:x"'), /a length is beats after a colon/],
      [jingle('musicbox "C5:0"'), /a length is beats/],
      [jingle('musicbox "C9"'), /does not reach C9: it plays C3 to C7/],
      [jingle('musicbox "- -"'), /no notes/],
      [jingle("tempo 120"), /needs a line of notes/],
      [jingle("musicbox 5"), /takes its melody in quotes/],
      [jingle('musicbox "C5" 2'), /above 0 and up to 1/],
      [jingle("tempo 1", 'musicbox "C5"'), /from 20 to 400/],
      [jingle("start -1", 'musicbox "C5"'), /0 or more/],
      [jingle('reverb "cave"', 'musicbox "C5"'), /"none", "room", "hall"/],
      [jingle('musicbox "C5:9"'), /runs past the end: "C5:9" ends at 4.5 s/],
      [jingle('musicbox "C5"') + jingle('musicbox "C5"'), /a script has one/],
      [`if true {\n${jingle('musicbox "C5"')}}\n`, /at the root/],
    ];
    for (const [script, why] of refused)
      assert.throws(() => build(script + MOVES()), why, script);
    assert.throws(() => build("jingle {\n    tempo 120\n"), /Unterminated/);
  });

  it("holds its limits before anything is rendered", () => {
    const over = (music: string, seconds: number, why: RegExp) =>
      assert.throws(() => build(music + MOVES(seconds)), why);
    assert.deepEqual(
      [MAX_JINGLE_SECONDS, MAX_JINGLE_NOTES, MAX_JINGLE_HELD, MAX_JINGLE_TEXT],
      [300, 3200, 2400, 32000],
    );
    // Seconds: the last that is played, and a moment past it.
    assert.equal(
      scoreOf(jingle('musicbox "C5"') + MOVES(MAX_JINGLE_SECONDS)).length
        .seconds,
      MAX_JINGLE_SECONDS,
    );
    over(jingle('musicbox "C5"'), MAX_JINGLE_SECONDS + 1, /300 s at most/);
    over(
      jingle(
        ...Array.from({ length: MAX_JINGLE_PARTS + 1 }, () => 'musicbox "C5"'),
      ),
      4,
      /6 lines of notes at most/,
    );
    // Notes: the most, in one line, and one more.
    const tiny = (count: number) =>
      jingle(`musicbox "${"C5:0.01 ".repeat(count)}"`);
    assert.equal(
      scoreOf(tiny(MAX_JINGLE_NOTES) + MOVES(30)).tracks[0]?.notes.length,
      MAX_JINGLE_NOTES,
    );
    over(tiny(MAX_JINGLE_NOTES + 1), 30, /3200 notes at most/);
    // Text: the most characters (a line of that length reads), and one more.
    const padded = (length: number) =>
      jingle(`musicbox "${"C5".padEnd(length)}"`);
    assert.equal(
      scoreOf(padded(MAX_JINGLE_TEXT) + MOVES()).tracks[0]?.notes.length,
      1,
    );
    over(padded(MAX_JINGLE_TEXT + 1), 4, /32000 characters at most/);
    over(jingle('organ "C4:17"'), 30, /holds "C4:17" for 8.5 s/);
    // Held: 100 chords of 3 notes held 8 s are exactly the most; a note more
    // is past it.
    const chords = (parts: number, words: number) =>
      Array.from(
        { length: parts },
        () => `organ "${"C4+E4+G4:16 ".repeat(words)}"`,
      );
    assert.equal(
      scoreOf(jingle(...chords(4, 25)) + MOVES(MAX_JINGLE_SECONDS)).tracks
        .length,
      4,
    );
    over(
      jingle(...chords(4, 25), 'organ "C4:4"'),
      MAX_JINGLE_SECONDS,
      new RegExp(`more than ${MAX_JINGLE_HELD} s together`),
    );
    over(
      jingle(...chords(6, 37)),
      MAX_JINGLE_SECONDS,
      new RegExp(`more than ${MAX_JINGLE_HELD} s together`),
    );
    over(
      jingle(`musicbox "-:${"9".repeat(400)} C5"`),
      4,
      /cannot read|runs past the end/,
    );
  });

  it("is told to the agent, and written about in the tool", async () => {
    const told = await executePresentShapeScript({} as never, {
      title: "Box",
      script: BOX,
    });
    assert.match(told.message ?? "", /Music: 57 notes \(musicbox\)/);
    assert.match(told.message ?? "", /silent until the user presses/);
    const described = TOOL_DEFINITION.parameters.properties.script.description;
    const [, example] =
      /\n {2}(define beat 0\.5\n {2}jingle \{[\s\S]*?\n {2}\}\n {2}animate \{[\s\S]*?\n {2}\})\n/.exec(
        described,
      ) ?? [];
    assert.ok(example);
    assert.equal(scoreOf(example).tracks.length, 2);
  });
});

describe("the music box", () => {
  it("has each pin at its tooth when its note sounds, and is shut at both ends", () => {
    const model = build(BOX);
    const score = scoreOf(BOX);
    const named = (name: string) => {
      const found: THREE.Object3D[] = [];
      model.traverse((each) => {
        if (each.name === name) found.push(each);
      });
      return found;
    };
    const place = (each: THREE.Object3D) =>
      each.getWorldPosition(new THREE.Vector3());
    const pins = named("pin");
    const teeth = named("tooth").map(place);
    const notes = score.tracks[0]?.notes ?? [];
    assert.equal(pins.length, notes.length);
    const order = ["B4", "D5", "E5", "F#5", "G5", "A5", "B5", "C6"];
    notes.forEach((note, index) => {
      seekPose(model, note.at.seconds);
      model.updateMatrixWorld(true);
      const pin = place(pins[index] as THREE.Object3D);
      const tooth = teeth[order.indexOf(note.pitch[0] ?? "")] as THREE.Vector3;
      assert.ok(Math.abs(pin.x - tooth.x) < 1e-6);
      assert.ok(Math.abs(pin.y - tooth.y) < 1e-3);
      // The tooth's tip, 0.11 before its middle.
      assert.ok(Math.abs(pin.z - (tooth.z - 0.11)) < 0.03);
    });
    const [lid] = named("lid") as [THREE.Object3D];
    const height = (time: number) => {
      seekPose(model, time);
      model.updateMatrixWorld(true);
      return place(lid).y;
    };
    assert.ok(Math.abs(height(0) - 1.05) < 1e-6);
    assert.ok(Math.abs(height(16) - 1.05) < 1e-6);
    for (const { at, len } of notes) {
      assert.ok(height(at.seconds) > 1.8, "open as a note begins");
      assert.ok(height(at.seconds + len.seconds) > 1.8, "and as it ends");
    }
  });

  it("is rendered in the page's own thread soon enough, with nothing fetched", async () => {
    const before = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error("fetched");
    };
    try {
      const box = scoreOf(BOX);
      await renderJingle(scoreOf(jingle('musicbox "C5"') + MOVES(1)));
      const began = performance.now();
      const { audio, sampleRate } = await renderJingle(box);
      console.log(
        `# the music box: ${Math.round(performance.now() - began)} ms`,
      );
      assert.equal(audio[0].length, 16 * sampleRate);
      const loudest = (from: number, to: number) =>
        audio[0]
          .subarray(from * sampleRate, to * sampleRate)
          .reduce((most, each) => Math.max(most, Math.abs(each)), 0);
      assert.ok(loudest(0, 1.49) < 1e-6);
      assert.ok(loudest(1.5, 1.7) > 0.05);
      // The heaviest a script may ask for.
      for (const name of Object.keys(JINGLE_INSTRUMENTS)) {
        const most = scoreOf(
          jingle(
            'reverb "hall"',
            ...Array.from(
              { length: 4 },
              () => `${name} "${"C5+E5+G5+B5:3 ".repeat(10)}"`,
            ),
          ) + MOVES(30),
        );
        const from = performance.now();
        await renderJingle(most);
        const took = performance.now() - from;
        console.log(`# 160 notes of ${name} in 30 s: ${Math.round(took)} ms`);
        // (Far above what it takes: a machine that runs every test at once.)
        assert.ok(took < 30_000, `${name}: ${took} ms`);
      }
    } finally {
      globalThis.fetch = before;
    }
  });
});

describe("a playback that follows a clock", () => {
  const follow = (options = {}) => {
    const playback = createModelPlayback(
      createModelDisplay(build(MOVES())),
      options,
    ) as ModelPlayback;
    const calls: string[] = [];
    let now: number | undefined;
    const clock: PlaybackClock = {
      start: (time) => calls.push(`start ${time}`),
      stop: () => calls.push("stop"),
      time: () => now,
    };
    return {
      playback,
      clock,
      calls,
      is: (time: number | undefined) => (now = time),
    };
  };

  it("takes its time, whatever the frames say", () => {
    const { playback, clock, calls, is } = follow();
    playback.follow(clock);
    assert.deepEqual(calls, ["start 0"]);
    is(1.25);
    assert.equal(playback.frame(0), true);
    assert.equal(playback.time, 1.25);
    is(0.5);
    playback.frame(99_000);
    assert.equal(playback.time, 0.5, "round again, by the clock alone");
    assert.equal(playback.frame(99_500), false, "a clock that stands still");
    assert.equal(calls.length, 1);
  });

  it("starts and stops it with the model", () => {
    const { playback, clock, calls, is } = follow({ playing: false });
    playback.follow(clock);
    playback.seek(1);
    assert.deepEqual(calls.splice(0), []);
    playback.play();
    playback.play();
    playback.seek(2);
    playback.hold(true);
    playback.seek(3);
    playback.hold(false);
    playback.hold(false);
    playback.pause();
    playback.pause();
    assert.deepEqual(calls.splice(0), [
      "start 1",
      "start 2",
      "stop",
      "start 3",
      "stop",
    ]);
    playback.play();
    is(3.5);
    playback.frame(0);
    playback.dispose();
    assert.deepEqual(calls.splice(0), ["start 3", "stop"]);
    assert.equal(playback.time, 3.5);
    playback.follow(clock);
    assert.deepEqual(calls, []);
  });

  it("goes on by the frames while the clock does not run, and asks it again", () => {
    const { playback, clock, calls, is } = follow();
    playback.follow(clock);
    playback.frame(0);
    playback.frame(500);
    assert.equal(playback.time, 0.5);
    assert.deepEqual(calls, ["start 0", "start 0", "start 0.5"]);
    is(0.6);
    playback.frame(1000);
    assert.equal(playback.time, 0.6);
    playback.follow(null);
    assert.equal(calls.at(-1), "stop");
    playback.frame(2000);
    playback.frame(2500);
    assert.equal(playback.time, 1.1);
  });
});

/** A page's audio, as far as the sound uses it, with a clock set by hand. */
function fakePage() {
  const log: string[] = [];
  const listeners = new Set<() => void>();
  const page = {
    hidden: false,
    addEventListener: (_: string, heard: () => void) => listeners.add(heard),
    removeEventListener: (_: string, heard: () => void) =>
      listeners.delete(heard),
  };
  const param = {
    cancelScheduledValues() {},
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
  };
  const context = {
    state: "suspended",
    currentTime: 0,
    baseLatency: 0,
    outputLatency: 0,
    destination: {},
    resume: async () => void (context.state = "running"),
    suspend: async () => void (context.state = "suspended"),
    close: async () => void log.push("close"),
    createBuffer: (_: number, length: number) => ({
      length,
      copyToChannel() {},
    }),
    createGain: () => ({ gain: param, connect() {}, disconnect() {} }),
    createBufferSource: () => ({
      loop: false,
      loopEnd: 0,
      connect: (to: unknown) => to,
      disconnect() {},
      start(_when: number, from: number, duration?: number) {
        if (!this.loop) {
          log.push(`once ${from} for ${duration}`);
          return;
        }
        log.push(`start ${from} of ${this.loopEnd}`);
      },
      stop: () => void log.push("stop"),
    }),
  };
  return {
    log,
    page,
    context,
    listeners,
    hide(hidden: boolean) {
      page.hidden = hidden;
      for (const heard of listeners) heard();
    },
  };
}

describe("the sound of a model", () => {
  const SCRIPT = jingle('musicbox "C5"') + MOVES();
  const setUp = (render?: () => Promise<never>) => {
    const fake = fakePage();
    const states: SoundState[] = [];
    let rendered = 0;
    let contexts = 0;
    const sound = createModelSound({
      page: fake.page as never,
      context: () => {
        contexts++;
        return fake.context as unknown as AudioContext;
      },
      render:
        render ??
        (async () => {
          rendered++;
          const channel = new Float32Array(4 * 48_000);
          return { audio: [channel, channel], sampleRate: 48_000 };
        }),
      onChange: () => states.push(sound.state),
    });
    const draw = (script = SCRIPT) => {
      const model = build(script);
      const playback = createModelPlayback(createModelDisplay(model));
      sound.attach(playback, sceneInfoOf(model).jingle);
      return playback as ModelPlayback;
    };
    return {
      ...fake,
      sound,
      states,
      draw,
      rendered: () => rendered,
      contexts: () => contexts,
    };
  };

  it("makes nothing until it is turned on, and nothing for a silent model", async () => {
    const { sound, draw, rendered, contexts, log } = setUp();
    draw(MOVES());
    await sound.turnOn();
    draw().frame(0);
    assert.equal(sound.state, "off");
    assert.equal(rendered() + contexts(), 0);
    assert.deepEqual(log, []);
  });

  it("is the model's clock, through a round, a pause, a seek and a mute", async () => {
    const { sound, draw, context, log, states } = setUp();
    const playback = draw();
    await sound.turnOn();
    assert.deepEqual(states, ["preparing", "on"]);
    assert.deepEqual(log.splice(0), ["start 0 of 4"]);
    context.currentTime = 1.005;
    playback.frame(0);
    assert.ok(Math.abs(playback.time - 1) < 1e-9);
    context.currentTime = 9.505;
    playback.frame(1);
    assert.ok(Math.abs(playback.time - 1.5) < 1e-9, "two rounds on");
    // Its estimate of what is heard falls back: the model does not.
    context.outputLatency = 0.2;
    assert.equal(playback.frame(2), false);
    context.outputLatency = 0;
    playback.pause();
    playback.seek(3);
    playback.play();
    assert.deepEqual(log.splice(0), ["stop", "start 3 of 4"]);
    sound.turnOff();
    assert.equal(sound.state, "off");
    assert.deepEqual(log.splice(0), ["stop"]);
    playback.frame(10_000);
    playback.frame(10_500);
    assert.equal(playback.time, 3.5, "on by the frames, muted");
  });

  it("ends movie sound and picture together even when the audio clock passes the end", async () => {
    const { sound, draw, context, log } = setUp();
    const playback = draw();
    await sound.turnOn();
    playback.pause();
    playback.play({ loop: false });
    context.currentTime = 3.99;
    playback.frame(0);
    context.currentTime = 4.085;
    playback.frame(1);
    assert.equal(playback.time, 4);
    assert.equal(playback.playing, false);
    assert.deepEqual(log, ["start 0 of 4", "stop", "once 0 for 4", "stop"]);
  });

  it("renders a score once, and goes on with a model built again", async () => {
    const { sound, draw, rendered, log } = setUp();
    draw().dispose();
    await sound.turnOn();
    sound.turnOff();
    await sound.turnOn();
    log.length = 0;
    sound.attach(null, undefined);
    draw();
    await new Promise((done) => setTimeout(done));
    assert.equal(sound.state, "on");
    assert.equal(rendered(), 1);
    assert.deepEqual(log, ["start 0 of 4"]);
    draw(jingle('musicbox "D5"') + MOVES());
    await new Promise((done) => setTimeout(done, 60));
    assert.equal(rendered(), 2);
    sound.dispose();
  });

  it("is silent in a hidden page, and joins the model where it is when shown", async () => {
    const { sound, draw, hide, log } = setUp();
    const playback = draw();
    await sound.turnOn();
    playback.frame(0);
    log.length = 0;
    hide(true);
    assert.deepEqual(log.splice(0), ["stop"]);
    hide(false);
    playback.frame(1000);
    playback.frame(2500);
    assert.match(log[0] ?? "", /^start /);
  });

  it("is tapped on its own audio graph for a recorder, and the tap comes off", async () => {
    const { sound, draw, context, log } = setUp();
    const connected: unknown[] = [];
    const tapped = {
      stream: { id: "stream" },
      disconnect: () => void log.push("tap disconnected"),
    };
    const made = context.createGain;
    Object.assign(context, {
      createMediaStreamDestination: () => tapped,
      createGain: () => {
        const gain = made();
        const to = gain.disconnect;
        return Object.assign(gain, {
          connect: (node: unknown) => void connected.push(node),
          disconnect: (node?: unknown) => {
            if (node !== undefined) log.push("gain off the tap");
            to();
          },
        });
      },
    });
    const playback = draw();
    assert.equal(sound.tap(), undefined, "no graph before the sound is on");
    await sound.turnOn();
    connected.length = 0;
    // What already sounds joins the tap at once; one tap at a time.
    const tap = sound.tap();
    assert.ok(tap);
    assert.equal(tap.stream as unknown, tapped.stream);
    assert.deepEqual(connected, [tapped]);
    assert.equal(sound.tap(), undefined);
    // What starts later does too, from a new beginning.
    connected.length = 0;
    playback.pause();
    playback.seek(1);
    playback.play();
    assert.ok(connected.includes(tapped), "a new voice is tapped");
    // Taken off: the sound goes on to the speakers, and a second release is
    // nothing.
    log.length = 0;
    tap.release();
    tap.release();
    assert.deepEqual(log, ["gain off the tap", "tap disconnected"]);
    connected.length = 0;
    playback.pause();
    playback.play();
    assert.ok(!connected.includes(tapped), "no longer tapped");
    assert.ok(sound.tap(), "a tap can be taken again");
    sound.dispose();
    assert.equal(sound.tap(), undefined, "none after dispose");
  });

  it("drops a render nobody waits for, and says why one failed", async () => {
    const { sound, draw, log } = setUp();
    const playback = draw();
    const turning = sound.turnOn();
    sound.turnOff();
    await turning;
    assert.equal(sound.state, "off");
    assert.deepEqual(log, []);

    const broken = setUp(() => Promise.reject(new Error("no synthesizer")));
    const plays = broken.draw();
    await broken.sound.turnOn();
    assert.equal(broken.sound.state, "failed");
    assert.equal(broken.sound.problem, "no synthesizer");
    plays.frame(0);
    plays.frame(500);
    assert.equal(plays.time, 0.5);
    playback.dispose();
  });

  it("gives everything back when it goes", async () => {
    const { sound, draw, log, listeners } = setUp();
    const playback = draw();
    await sound.turnOn();
    assert.equal(listeners.size, 1);
    log.length = 0;
    sound.dispose();
    sound.dispose();
    assert.deepEqual(log, ["stop", "close"]);
    assert.equal(listeners.size, 0);
    await sound.turnOn();
    playback.frame(0);
    assert.deepEqual(log, ["stop", "close"]);
  });
});

describe("the synthesizer", () => {
  const SRC = join(import.meta.dirname, "../src");
  /** Every file an entry reaches, and every package any of them names. */
  const reached = (entry: string): { files: string[]; named: Set<string> } => {
    const files = new Set<string>();
    const named = new Set<string>();
    const visit = (file: string): void => {
      if (files.has(file)) return;
      files.add(file);
      for (const each of importSpecifiersIn(readFileSync(file, "utf8"))) {
        if (!each.startsWith(".")) {
          named.add(each);
          continue;
        }
        const path = resolve(dirname(file), each);
        const found = [`${path}.ts`, join(path, "index.ts")].find(existsSync);
        if (found) visit(found);
      }
    };
    visit(join(SRC, entry));
    return { files: [...files], named };
  };

  it("is reached from the page's sound alone, never from the core or ./render", () => {
    for (const entry of ["core/index.ts", "render/index.ts"]) {
      const { files, named } = reached(entry);
      assert.ok(files.length > 20, "the walk must see the engine");
      assert.ok(!files.some((file) => file.startsWith(join(SRC, "sound"))));
      assert.ok(![...named].some((name) => name.startsWith("jinglescript")));
    }
    assert.ok(reached("sound/index.ts").named.has("jinglescript/browser"));
  });

  it("is loaded only when a score is rendered", () => {
    const text = readFileSync(join(SRC, "sound/index.ts"), "utf8");
    assert.doesNotMatch(text, /^import .*jinglescript/m);
    assert.doesNotMatch(text, /^import .*synth/m);
    assert.match(text, /await import\("\.\/synth"\)/);
  });
});
