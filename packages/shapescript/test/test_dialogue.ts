// `dialogue` (phase 22): lines that named characters say at times in seconds,
// beats or bars, with captions, the mouths of an anime face baked from the
// text (kana, a `reading`, `vowels`, simple English rules) or from a line's
// recorded sound (16 kHz µ-law in base64, decoded strictly and bounded before
// anything is allocated), mixed with the music under one clock and ducked,
// and said by the device's own local voice where a script asks for it. What
// must hold: the mouth and the caption are functions of the time alone (any
// order of seeks); a recorded line's mouth is shut in its silences; nothing
// is said or sounds before the sound button; only a local voice is used and
// only this page's speech is cancelled; a dialogue works with no music; what
// is wrong is said with its line; and the existing scripts are unchanged.

import { keepSpeechTiming } from "../src/shapescript/speechTiming";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { mouthShownAt } from "../src/shapescript/anime";
import { disposeObject3D } from "../src/shapescript/dispose";
import {
  CAPTION_HOLD,
  LINE_AUDIO_RATE,
  MAX_DIALOGUE_LINES,
  MAX_LINE_AUDIO_SECONDS,
  MIN_MOUTH_SECONDS,
  MU_LAW_TABLE,
  audioKeys,
  captionsAt,
  decodeLineAudio,
  dialogueVtt,
  encodeLineAudio,
  keepLineAudio,
  lineAudioOf,
  lineYomiOf,
  lipCues,
  muLawByte,
  mouthsWithLines,
  voicedSpans,
  vowelCues,
  type ScriptDialogue,
} from "../src/shapescript/dialogue";
import { yomiPlanKey } from "../src/shapescript/yomiPlan";
import { createModelDisplay } from "../src/display/instancing";
import {
  createModelPlayback,
  type ModelPlayback,
} from "../src/display/playback";
import {
  MIX_RATE,
  createLineSpeech,
  createModelSound,
  createYomiVoices,
  type YomiWorker,
  deviceVoice,
  encodeWav,
  mixModelAudio,
  renderModelAudio,
  type SpeechUtterance,
  type SpeechVoice,
} from "../src/sound";
import { shapeScriptToStl } from "../src/export/stl";
import { executePresentShapeScript, samples } from "../src/core/index";
import { TOOL_DEFINITION } from "../src/core/definition";

const build = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));

/** A tone at 220 Hz for `on` seconds, then silence for `off`, `times`
 *  over, at 16 kHz. */
const toneAndSilence = (
  on: number,
  off: number,
  times: number,
): Float32Array => {
  const out: number[] = [];
  for (let k = 0; k < times; k++) {
    for (let i = 0; i < on * LINE_AUDIO_RATE; i++)
      out.push(0.5 * Math.sin((2 * Math.PI * 220 * i) / LINE_AUDIO_RATE));
    for (let i = 0; i < off * LINE_AUDIO_RATE; i++) out.push(0);
  }
  return Float32Array.from(out);
};

const ANIME = (
  lines: string,
  extra = "",
  rig = 'rig anime {\n name "lead"\n}',
) => `dialogue {\n${extra}${lines}\n}\n${rig}`;

const mouthAt = (group: THREE.Group, time: number): string | undefined => {
  seekPose(group, time);
  return mouthShownAt(group);
};

describe("dialogue: the words", () => {
  it("reads kana a mora a shape, small kana, the long mark and ん", () => {
    const shapes = (text: string) =>
      lipCues(text)
        .cues.map((cue) => cue.mouth)
        .join(" ");
    assert.equal(shapes("こんにちは"), "o n i i a");
    assert.equal(shapes("キャンディー"), "a n i i");
    assert.equal(shapes("あ、いう。"), "a pause i u");
    assert.equal(shapes("がっこう"), "a n o u");
    assert.equal(lipCues("今日は").unread, 2);
  });

  it("reads English by simple rules: a vowel group a syllable, the lips shut before one after m, b or p", () => {
    const shapes = (text: string) =>
      lipCues(text)
        .cues.map((cue) => cue.mouth)
        .join(" ");
    assert.equal(shapes("Hello"), "e o");
    assert.equal(shapes("make"), "n a");
    assert.equal(shapes("see you, moon!"), "i u pause n u");
  });

  it("takes `vowels` as they are, and refuses another word", () => {
    assert.deepEqual(
      vowelCues("a i - n o").map((cue) => cue.mouth),
      ["a", "i", "pause", "n", "o"],
    );
    assert.throws(() => vowelCues("a x"), /a, i, u, e, o, n/);
  });
});

describe("dialogue: recorded sound", () => {
  it("is µ-law in base64, and comes back as it went", () => {
    const tone = toneAndSilence(0.2, 0, 1);
    const text = encodeLineAudio(tone);
    const bytes = decodeLineAudio(text);
    assert.equal(bytes.length, tone.length);
    for (let i = 0; i < tone.length; i += 97)
      assert.ok(
        Math.abs(
          (MU_LAW_TABLE[bytes[i] as number] as number) - (tone[i] as number),
        ) < 0.02,
      );
    for (const sample of [-1, -0.5, 0, 0.001, 0.25, 1])
      assert.ok(
        Math.abs((MU_LAW_TABLE[muLawByte(sample)] as number) - sample) < 0.03,
      );
  });

  it("is refused, and why, where it is not strict base64 or is too long or short", () => {
    const good = encodeLineAudio(toneAndSilence(0.1, 0, 1));
    assert.throws(() => decodeLineAudio(""), /empty/);
    assert.throws(() => decodeLineAudio(good.slice(0, -1)), /multiple of 4/);
    assert.throws(
      () => decodeLineAudio(`${good.slice(0, 8)} ${good.slice(9)}`),
      /not base64/,
    );
    assert.throws(
      () => decodeLineAudio("data:audio" + good.slice(10)),
      /not base64/,
    );
    assert.throws(() => decodeLineAudio("AAAA"), /fewest/);
    // Past the most, by its length alone: said at once, nothing decoded.
    const most = Math.ceil((MAX_LINE_AUDIO_SECONDS * LINE_AUDIO_RATE) / 3) * 4;
    const huge = "A".repeat(most + 4);
    const begun = performance.now();
    assert.throws(() => decodeLineAudio(huge), /past the most/);
    assert.ok(performance.now() - begun < 5);
  });

  it("finds where it is voiced, and opens the mouth only there", () => {
    // 0.3 s of tone, 0.3 s of silence, three times.
    const bytes = decodeLineAudio(encodeLineAudio(toneAndSilence(0.3, 0.3, 3)));
    const spans = voicedSpans(bytes);
    assert.equal(spans.length, 3);
    for (const [index, [from, until]] of spans.entries()) {
      assert.ok(Math.abs(from - index * 0.6) < 0.02, `from ${from}`);
      assert.ok(Math.abs(until - (index * 0.6 + 0.3)) < 0.02, `until ${until}`);
    }
    const keys = audioKeys(bytes, 2, lipCues("あいう").cues);
    const at = (t: number) => {
      let name = "rest";
      for (const key of keys) if (key.time <= t) name = key.name;
      return name;
    };
    assert.deepEqual([2.15, 2.45, 2.75, 3.05, 3.35, 3.65].map(at), [
      "a",
      "n",
      "i",
      "n",
      "u",
      "n",
    ]);
    for (let i = 1; i < keys.length; i++)
      assert.ok(
        (keys[i] as { time: number }).time -
          (keys[i - 1] as { time: number }).time >=
          MIN_MOUTH_SECONDS - 1e-9,
      );
  });
});

describe("dialogue: on a face", () => {
  it("bakes the mouths of a line into an anime face that does not dance, and the face moves for it", () => {
    const group = build(ANIME('line "lead" at 1 for 1 "あいうえお"'));
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings, []);
    assert.equal(animationOf(group)?.duration, 6);
    const [line] = info.dialogue?.lines ?? [];
    assert.ok(line);
    assert.equal(line.voice, "captions");
    assert.equal(line.lips, "text");
    assert.equal(line.lang, "ja");
    assert.equal(line.mouths, 5);
    assert.deepEqual(
      [0.5, 1.1, 1.3, 1.5, 1.7, 1.9, 2.5].map((t) => mouthAt(group, t)),
      ["smile", "a", "i", "u", "e", "o", "smile"],
    );
    // A pose is of its time alone: the same in any order.
    for (const t of [1.9, 0.5, 1.3, 2.5, 1.1])
      assert.equal(mouthAt(group, t), mouthAt(group, t));
    assert.equal(mouthAt(group, 1.3), "i");
    disposeObject3D(group);
  });

  it("makes a long line's face loop past it, and keeps the face's own keys outside its lines", () => {
    const group = build(
      ANIME(
        'line "lead" at 7 for 2 "Hello there"',
        "",
        'rig anime {\n name "lead"\n face {\n key 0 mouth o\n key 8 mouth a\n }\n}',
      ),
    );
    assert.equal(animationOf(group)?.duration, 10);
    assert.equal(mouthAt(group, 3), "o");
    assert.equal(mouthAt(group, 9.5), "a");
    disposeObject3D(group);
  });

  it("puts a recorded line's mouth where its sound is, shut in its silences", () => {
    const audio = encodeLineAudio(toneAndSilence(0.3, 0.3, 3));
    const group = build(ANIME(`line "lead" at 2 "あいう" audio "${audio}"`));
    const info = sceneInfoOf(group);
    const [line] = info.dialogue?.lines ?? [];
    assert.ok(line);
    assert.equal(line.voice, "recorded");
    assert.equal(line.lips, "audio");
    assert.ok(Math.abs(line.end - 3.8) < 1e-9);
    assert.equal(lineAudioOf(line)?.length, Math.round(1.8 * LINE_AUDIO_RATE));
    assert.deepEqual(
      [2.15, 2.45, 2.75, 3.05, 3.35, 3.65, 4.5].map((t) => mouthAt(group, t)),
      ["a", "line", "i", "line", "u", "line", "smile"],
    );
    // The info is JSON: the sound is beside it, not in it.
    assert.ok(!JSON.stringify(info.dialogue).includes(audio.slice(0, 40)));
    disposeObject3D(group);
  });

  it("times lines in beats and bars of the jingle, or of the default beat with none", () => {
    const at = (script: string) =>
      sceneInfoOf(build(script)).dialogue?.lines[0]?.start;
    assert.equal(at(ANIME('line "lead" at bar 2 "Hi"')), 4);
    assert.equal(at(ANIME('line "lead" at beat 3 "Hi"')), 1.5);
    assert.equal(
      at(
        `jingle {\n tempo 60\n start 0.5\n musicbox "C5"\n}\n${ANIME('line "lead" at beat 2 "Hi"')}`,
      ),
      2.5,
    );
  });

  it("is said by a dancing rig as it dances, the line inside its motion", () => {
    const group = build(
      ANIME(
        'line "lead" at beat 2 for 1 "あお"',
        "",
        'rig anime {\n name "lead"\n dance {\n tempo 120\n step beats 8\n }\n}',
      ),
    );
    const info = sceneInfoOf(group);
    assert.equal(animationOf(group)?.duration, 4);
    assert.equal(mouthAt(group, 1.2), "a");
    assert.equal(mouthAt(group, 1.7), "o");
    assert.equal(info.dialogue?.lines.length, 1);
    disposeObject3D(group);
  });
});

describe("dialogue: what is wrong", () => {
  const warned = (script: string): string =>
    sceneInfoOf(build(script)).warnings.join("\n");

  it("refuses a line that is not written whole, with its line", () => {
    assert.throws(
      () => build('dialogue {\n line "lead" at 1\n}'),
      /needs what is said/,
    );
    assert.throws(
      () => build('dialogue {\n line "lead" 1 "Hi"\n}'),
      /needs `at`/,
    );
    assert.throws(
      () => build('dialogue {\n line "lead" at 1 "Hi" loud\n}'),
      /not `loud`/,
    );
    assert.throws(
      () => build('dialogue {\n speech cloud\n line "a" at 0 "Hi"\n}'),
      /`speech` is `device`/,
    );
    assert.throws(
      () => build('dialogue {\n duck 2\n line "a" at 0 "Hi"\n}'),
      /from 0 to 1/,
    );
    assert.throws(
      () => build('dialogue {\n line "a" at 0 "Hi" lang fr\n}'),
      /`ja` or `en`/,
    );
    assert.throws(
      () => build('dialogue {\n line "a" at 0 for 30 "Hi"\n}'),
      /from 0.2 to 20/,
    );
    assert.throws(
      () => build('dialogue {\n line "a" at 0 "Hi" reading "あ" vowels "a"\n}'),
      /one of them/,
    );
    assert.throws(
      () =>
        build(
          'rig anime {\n name "lead"\n}\ndialogue {\n line "lead" at 0 "Hi"\n}',
        ),
      /write the `dialogue` above the rigs/,
    );
    assert.throws(
      () => build('dialogue {\n line "a" at 0 "Hi" audio "AB"\n}'),
      /line 2[^]*multiple of 4/,
    );
    assert.throws(
      () =>
        build(
          `dialogue {\n${Array.from({ length: MAX_DIALOGUE_LINES + 1 }, (_, i) => `line "a" at ${i} "Hi"`).join("\n")}\n}`,
        ),
      /more than 64 lines/,
    );
    assert.throws(
      () => build('group {\n dialogue {\n line "a" at 0 "Hi"\n }\n}'),
      /root of the script/,
    );
  });

  it("warns of a speaker that is no rig, one with no face, kanji with no reading, a line past the end, and a model that does not move", () => {
    assert.match(
      warned(ANIME('line "nobody" at 1 "Hi"')),
      /"nobody" \(line 2\) is the name of no `rig`/,
    );
    assert.match(
      warned(
        ANIME(
          'line "lead" at 1 "Hi"',
          "",
          'rig humanoid {\n name "lead"\n dance {\n step beats 8\n }\n}',
        ),
      ),
      /no face/,
    );
    assert.match(
      warned(ANIME('line "lead" at 1 "今日は"')),
      /2 kanji[^]*`reading`/,
    );
    assert.match(
      warned(
        ANIME(
          'line "lead" at 3.5 for 2 "Hi"',
          "",
          'rig anime {\n name "lead"\n dance {\n tempo 120\n step beats 8\n }\n}',
        ),
      ),
      /past the motion's end at 4 s: it is cut there/,
    );
    assert.match(
      warned('dialogue {\n line "a" at 0 "Hi"\n}\ncube'),
      /nothing in this model moves/,
    );
    assert.match(
      warned(ANIME('line "lead" at 1 for 2 "Hi"\nline "lead" at 2 "Yo"')),
      /after their next begins \(line 3, at 2 s\): it is cut there/,
    );
  });

  it("leaves a model that says nothing as it was, and a speaker's size as it was", async () => {
    const script = 'rig anime {\n name "lead"\n}';
    const plain = await shapeScriptToStl(script);
    assert.deepEqual(await shapeScriptToStl(script), plain);
    const size = (text: string) =>
      new THREE.Box3()
        .setFromObject(build(text))
        .getSize(new THREE.Vector3())
        .toArray()
        .map((v) => v.toFixed(3));
    assert.deepEqual(size(ANIME('line "lead" at 1 "Hi"')), size(script));
  });
});

describe("dialogue: captions", () => {
  const dialogue = sceneInfoOf(
    build(
      ANIME(
        'line "lead" at 1 for 1 "Hello & <welcome>"\nline "lead" at 2.2 for 1 "二行目" reading "にぎょうめ"\nline "nobody" at 1.5 for 1 "Me too"',
      ),
    ),
  ).dialogue as ScriptDialogue;

  it("pages long Japanese subtitles at spoken pauses on forward and backward seeks", () => {
    const first = "真ん中で輝いているのが、太陽です、";
    const last = "そして、この青い星が地球です。";
    const base = dialogue.lines[0];
    assert.ok(base);
    const line = {
      ...base,
      start: 1,
      end: 10,
      text: first + last,
    };
    const audio = new Uint8Array(1);
    keepLineAudio(line, audio);
    keepSpeechTiming(audio, [
      { text: first, start: 0, end: 2 },
      { text: last, start: 3, end: 8 },
    ]);
    const at = (t: number) => captionsAt({ lines: [line] }, t)[0]?.text;
    assert.equal(at(4), last);
    assert.equal(at(3.9), first);
    assert.equal(at(9), last);
  });

  it("shows each line from its start until a while after it, or the speaker's next", () => {
    const at = (t: number) =>
      captionsAt(dialogue, t).map((c) => `${c.speaker}: ${c.text}`);
    assert.deepEqual(at(0.5), []);
    assert.deepEqual(at(1.2), ["lead: Hello & <welcome>"]);
    assert.deepEqual(at(1.6), ["lead: Hello & <welcome>", "nobody: Me too"]);
    assert.deepEqual(at(2.1), ["lead: Hello & <welcome>", "nobody: Me too"]);
    assert.deepEqual(at(2.3), ["nobody: Me too", "lead: 二行目"]);
    assert.deepEqual(at(3.2 + CAPTION_HOLD / 2), ["lead: 二行目"]);
    assert.deepEqual(at(3.2 + CAPTION_HOLD + 0.01), []);
  });

  it("is written as WebVTT, a voice a cue and its text escaped", () => {
    assert.equal(
      dialogueVtt(dialogue),
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.200\n<v lead>Hello &amp; &lt;welcome&gt;\n\n2\n00:00:01.500 --> 00:00:03.000\n<v nobody>Me too\n\n3\n00:00:02.200 --> 00:00:03.700\n<v lead>二行目\n",
    );
  });
});

describe("dialogue: the mouths of a face with its lines", () => {
  it("keeps the face's own keys outside its lines and its shape after each", () => {
    assert.deepEqual(
      mouthsWithLines(
        [
          { time: 0, name: "o" },
          { time: 1.5, name: "e" },
        ],
        [{ start: 1, end: 2, keys: [{ time: 1, name: "a" }] }],
      ),
      [
        { time: 0, name: "o" },
        { time: 1, name: "a" },
        { time: 2, name: "e" },
      ],
    );
  });
});

/** A page's audio, with a clock set by hand, keeping what it was given. */
function fakeAudio() {
  const buffers: Float32Array[][] = [];
  const log: string[] = [];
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
    createBuffer: (channels: number, length: number, rate: number) => {
      const data: Float32Array[] = Array.from(
        { length: channels },
        () => new Float32Array(length),
      );
      buffers.push(data);
      log.push(`buffer ${length} at ${rate}`);
      return {
        length,
        copyToChannel: (from: Float32Array, index: number) =>
          data[index]?.set(from),
      };
    },
    createGain: () => ({ gain: param, connect() {}, disconnect() {} }),
    createBufferSource: () => ({
      loop: false,
      loopEnd: 0,
      connect: (to: unknown) => to,
      disconnect() {},
      start: (_when: number, from: number) => void log.push(`start ${from}`),
      stop: () => void log.push("stop"),
    }),
  };
  return { context, buffers, log };
}

/** A page's speech synthesis: a voice on the device for Japanese and one over
 *  the network for English, and what it was asked to say. */
function fakeSpeech(
  voices: SpeechVoice[] = [
    { name: "Local JA", lang: "ja-JP", localService: true, default: false },
    { name: "Cloud EN", lang: "en-US", localService: false, default: true },
  ],
) {
  const said: string[] = [];
  const log: string[] = [];
  let current: SpeechUtterance | undefined;
  const synth = {
    speaking: false,
    pending: false,
    getVoices: () => voices,
    speak(utterance: SpeechUtterance) {
      said.push(`${utterance.text} by ${utterance.voice?.name}`);
      current = utterance;
      synth.speaking = true;
    },
    cancel() {
      log.push("cancel");
      synth.speaking = false;
      current = undefined;
    },
    end() {
      synth.speaking = false;
      current?.onend?.();
      current = undefined;
    },
  };
  const utterance = (text: string): SpeechUtterance => ({
    text,
    lang: "",
    voice: null,
    rate: 1,
    volume: 1,
    onend: null,
    onerror: null,
  });
  return { synth, said, log, utterance };
}

describe("dialogue: the sound", () => {
  const recorded = encodeLineAudio(toneAndSilence(0.3, 0, 1));
  const page = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };

  it("mixes the music down under each line, and a recorded line in at its time", () => {
    const group = build(
      ANIME(
        `line "lead" at 2 "あ" audio "${recorded}"\nline "lead" at 4 for 1 "Hi"`,
        "duck 0.25\nspeech device\n",
      ),
    );
    const dialogue = sceneInfoOf(group).dialogue as ScriptDialogue;
    const rate = 8000;
    const music = new Float32Array(6 * rate).fill(0.5);
    const { audio, sampleRate } = mixModelAudio({
      duration: 6,
      music: { audio: [music, music], sampleRate: rate },
      dialogue,
    });
    assert.equal(sampleRate, rate);
    assert.equal(audio[0].length, 6 * rate);
    const at = (t: number) => audio[0][Math.round(t * rate)] as number;
    assert.ok(Math.abs(at(1) - 0.5) < 1e-6, "full before a line");
    // In the device's line (no sound here, but the music still goes down).
    assert.ok(Math.abs(at(4.5) - 0.125) < 1e-6, `ducked ${at(4.5)}`);
    // The recorded line: its tone on top of the lowered music.
    let most = 0;
    for (let t = 2; t < 2.3; t += 1 / rate)
      most = Math.max(most, Math.abs(at(t) - 0.125));
    assert.ok(most > 0.3, `voice ${most}`);
    // No music: the line's own sound at the mix's own rate.
    const alone = mixModelAudio({ duration: 6, dialogue });
    assert.equal(alone.sampleRate, MIX_RATE);
    assert.ok(
      Math.abs(alone.audio[0][Math.round(1 * MIX_RATE)] as number) < 1e-9,
    );
    assert.ok(alone.audio[0].some((s) => Math.abs(s) > 0.3));
    disposeObject3D(group);
  });

  it("renders in Node, music and lines, into a WAV", async () => {
    const group = build(
      `jingle {\n reverb "none"\n musicbox "C5:1"\n}\n${ANIME(`line "lead" at 1 "あ" audio "${recorded}"`)}`,
    );
    const info = sceneInfoOf(group);
    const duration = animationOf(group)?.duration ?? 0;
    const sound = await renderModelAudio(info, duration);
    assert.ok(sound);
    assert.ok(sound.audio[0].length >= duration * sound.sampleRate);
    const wav = encodeWav(sound, 2);
    assert.equal(new TextDecoder().decode(wav.subarray(0, 4)), "RIFF");
    assert.equal(wav.length, 44 + Math.round(2 * sound.sampleRate) * 4);
    assert.equal(await renderModelAudio({}, 3), null);
    disposeObject3D(group);
  });

  it("plays a dialogue with no music: silent until turned on, its recorded line in the buffer", async () => {
    const audio = fakeAudio();
    const speech = fakeSpeech();
    const sound = createModelSound({
      page,
      context: () => audio.context as unknown as AudioContext,
      speech: speech.synth,
      utterance: speech.utterance,
    });
    const group = build(ANIME(`line "lead" at 1 "あ" audio "${recorded}"`));
    const playback = createModelPlayback(
      createModelDisplay(group),
    ) as ModelPlayback;
    sound.attach(playback, undefined, sceneInfoOf(group).dialogue);
    assert.equal(sound.state, "off");
    assert.deepEqual(audio.log, []);
    await sound.turnOn();
    assert.equal(sound.state, "on");
    assert.equal(audio.log[0], `buffer ${6 * MIX_RATE} at ${MIX_RATE}`);
    const [left] = audio.buffers[0] ?? [];
    assert.ok(left);
    assert.ok(
      left
        .slice(MIX_RATE, Math.round(1.3 * MIX_RATE))
        .some((s) => Math.abs(s) > 0.3),
    );
    assert.ok(left.slice(0, MIX_RATE).every((s) => s === 0));
    sound.dispose();
    playback.dispose();
    // A model with captions only has no sound.
    const quiet = createModelSound({
      page,
      context: () => audio.context as unknown as AudioContext,
    });
    const silent = build(ANIME('line "lead" at 1 "Hi"'));
    const still = createModelPlayback(
      createModelDisplay(silent),
    ) as ModelPlayback;
    quiet.attach(still, undefined, sceneInfoOf(silent).dialogue);
    await quiet.turnOn();
    assert.equal(quiet.state, "off");
    quiet.dispose();
    disposeObject3D(group);
    disposeObject3D(silent);
  });

  it("says a device line with a local voice as the clock passes it, and stops only what it said", async () => {
    const audio = fakeAudio();
    const speech = fakeSpeech();
    const sound = createModelSound({
      page,
      context: () => audio.context as unknown as AudioContext,
      speech: speech.synth,
      utterance: speech.utterance,
    });
    const group = build(
      ANIME(
        'line "lead" at 1 for 1 "こんにちは"\nline "lead" at 3 for 1 "Hello"',
        "speech device\n",
      ),
    );
    const playback = createModelPlayback(createModelDisplay(group), {
      playing: false,
    }) as ModelPlayback;
    sound.attach(playback, undefined, sceneInfoOf(group).dialogue);
    assert.match(sound.speech, /Local JA \(ja\)/);
    assert.match(
      sound.speech,
      /No voice on this device speaks en \(none over the network is used\)/,
    );
    await sound.turnOn();
    assert.deepEqual(speech.said, []);
    playback.play();
    const frame = (t: number) => {
      audio.context.currentTime = t;
      playback.frame(t * 1000);
    };
    frame(0.5);
    frame(0.9);
    assert.deepEqual(speech.said, []);
    frame(1.05);
    assert.deepEqual(speech.said, ["こんにちは by Local JA"]);
    frame(1.5);
    assert.equal(speech.said.length, 1, "said once");
    // The English line has no voice on the device: its caption only.
    frame(3.2);
    assert.equal(speech.said.length, 1);
    // A pause stops what it said (still speaking here: the fake never ends).
    speech.log.length = 0;
    playback.pause();
    assert.deepEqual(speech.log, ["cancel"]);
    // Another app's speech is never cancelled: not by a play, a seek or a
    // pause.
    speech.synth.speaking = true;
    speech.log.length = 0;
    playback.play();
    frame(3.5);
    playback.seek(0.2);
    playback.pause();
    assert.deepEqual(speech.log, [], "nothing of its own was speaking");
    assert.equal(speech.said.length, 1);
    playback.dispose();
    sound.dispose();
    disposeObject3D(group);
  });

  it("does not cut into other speech, and does not start a line halfway after a seek", () => {
    const speech = fakeSpeech();
    const lines = createLineSpeech({
      synth: speech.synth,
      utterance: speech.utterance,
    });
    const dialogue = sceneInfoOf(
      build(
        ANIME(
          'line "lead" at 1 for 1 "あ"\nline "lead" at 2 for 1 "い"',
          "speech device\n",
        ),
      ),
    ).dialogue;
    lines.attach(dialogue, 6);
    // Something else speaks: the line is not said, and it is not cancelled.
    speech.synth.speaking = true;
    lines.from(0.5);
    lines.at(1.1);
    assert.deepEqual(speech.said, []);
    assert.deepEqual(speech.log, []);
    assert.match(lines.note, /Something else was speaking/);
    speech.synth.speaking = false;
    // A seek into the middle of the second line: not said.
    lines.from(2.4);
    lines.at(2.6);
    assert.deepEqual(speech.said, []);
    // Round again past the end and to the first line: said.
    lines.from(5.8);
    lines.at(5.95);
    lines.at(1.05);
    assert.deepEqual(speech.said, ["あ by Local JA"]);
    // Stopped, it cancels what it said.
    lines.stop();
    assert.deepEqual(speech.log, ["cancel"]);
    lines.dispose();
  });

  it("uses no voice that is not on the device, and says why", () => {
    assert.equal(
      deviceVoice(
        [{ name: "Cloud", lang: "ja-JP", localService: false, default: true }],
        "ja",
      ),
      undefined,
    );
    const none = createLineSpeech({ synth: null });
    none.attach(
      sceneInfoOf(build(ANIME('line "lead" at 1 "Hi"', "speech device\n")))
        .dialogue,
      6,
    );
    assert.match(none.note, /no speech synthesis/);
  });
});

const PLANNED =
  'line "lead" at 0.5 "やあ" reading "やあ" yomi "ja /ヤ\'ー/" ids "0 57" steps "20 20"';

describe("dialogue: speech plans", () => {
  const linesOf = (group: THREE.Group) =>
    sceneInfoOf(group).dialogue?.lines ?? [];

  const planOf = () => {
    const group = build(ANIME(PLANNED));
    const [line] = linesOf(group);
    assert.ok(line);
    const plan = lineYomiOf(line);
    assert.ok(plan);
    disposeObject3D(group);
    return plan;
  };
  it("lasts its steps, with the mouth timed from the reading", () => {
    const group = build(ANIME(PLANNED));
    const [line] = linesOf(group);
    assert.ok(line);
    assert.equal(line?.voice, "yomi");
    assert.equal(line?.lips, "reading");
    assert.ok(Math.abs((line?.end ?? 0) - 1.5) < 1e-9);
    assert.ok((line?.mouths ?? 0) > 0);
    assert.deepEqual(lineYomiOf(line), {
      version: 1,
      ys: "ja /ヤ'ー/",
      ids: [0, 57],
      steps: [20, 20],
    });
    disposeObject3D(group);
  });

  it("takes the sound made of it as a recording", () => {
    const plan = planOf();
    const bytes = decodeLineAudio(encodeLineAudio(toneAndSilence(0.5, 0.5, 1)));
    const group = astToThreeJS(parseShapeScript(ANIME(PLANNED)), {
      yomiAudio: new Map([[yomiPlanKey(plan), bytes]]),
    });
    const [line] = linesOf(group);
    assert.ok(line);
    assert.equal(line?.lips, "audio");
    assert.deepEqual(lineAudioOf(line), bytes);
    assert.equal(mouthAt(group, 0.75), "a");
    assert.equal(mouthAt(group, 1.3), "line");
    disposeObject3D(group);
  });

  it("keeps an explicit Chibi voice across a rebuild and separates cached takes", () => {
    const keys = new Set<string>();
    for (const preset of ["saya", "aya", "akane", "tsubaki", "eri"]) {
      const group = astToThreeJS(
        parseShapeScript(
          ANIME(
            `line "lead" at 0 "雨" reading "あめ" yomi "ja /<a:1>ame<t:雨> ↘/" voice "${preset}"`,
          ),
        ),
        { voiceForSpeaker: () => "elder" },
      );
      const [line] = linesOf(group);
      assert.ok(line);
      const plan = lineYomiOf(line);
      assert.ok(plan);
      assert.equal(plan.preset, preset);
      keys.add(yomiPlanKey(plan));
      disposeObject3D(group);
    }
    assert.equal(keys.size, 5);
    assert.throws(
      () => build(ANIME('line "lead" at 0 "あ" voice "eri"')),
      /voice/,
    );
    assert.throws(
      () =>
        build(ANIME('line "lead" at 0 "あ" yomi "ja /<a:0>a ↘/" voice "bad"')),
      /voice/,
    );
  });

  it("times accented v2 speech from the synthesized samples", () => {
    const plan = { version: 2 as const, ys: "ja /<a:1H>jaa<t:やあ> ↘/" };
    const script = ANIME(
      `line "lead" at 0.5 "やあ" reading "やあ" yomi "${plan.ys}"`,
    );
    const draft = build(script);
    const [line] = linesOf(draft);
    assert.ok(line);
    assert.deepEqual(lineYomiOf(line), plan);
    disposeObject3D(draft);
    const bytes = decodeLineAudio(encodeLineAudio(toneAndSilence(0.5, 0.5, 1)));
    const group = astToThreeJS(parseShapeScript(script), {
      yomiAudio: new Map([[yomiPlanKey(plan), bytes]]),
    });
    assert.equal(linesOf(group)[0]?.end, 1.5);
    assert.equal(mouthAt(group, 0.75), "a");
    assert.equal(mouthAt(group, 1.3), "line");
    disposeObject3D(group);
  });

  it("refuses a plan that is not whole, safe and alone", () => {
    for (const [lines, extra] of [
      [PLANNED.replace(' steps "20 20"', ""), ""],
      [PLANNED.replace('"0 57"', '"0"'), ""],
      [PLANNED.replace('"0 57"', '"0 -1"'), ""],
      [PLANNED.replace('"20 20"', '"400 400"'), ""],
      [PLANNED.replace('"20 20"', '"0 20"'), ""],
      [`${PLANNED} audio "AAAA"`, ""],
      [`${PLANNED} for 2`, ""],
      [PLANNED, "speech device\n"],
    ] as const)
      assert.throws(() => build(ANIME(lines, extra)), /`line` on line/, lines);
  });

  /** A worker that answers, or says nothing where `answers` is false. */
  function fakeWorker() {
    const state = { answers: true, posted: 0, terminated: 0 };
    const worker = (): YomiWorker => {
      const made: YomiWorker = {
        onmessage: null,
        onerror: null,
        postMessage() {
          state.posted++;
          if (state.answers)
            queueMicrotask(() =>
              made.onmessage?.({ data: { wav: new Blob(["x"]) } }),
            );
        },
        terminate() {
          state.terminated++;
        },
      };
      return made;
    };
    const decode = async () => toneAndSilence(0.2, 0, 1);
    return { state, options: { worker, decode, milliseconds: 20 } };
  }

  it("rejects overlong v2 speech before caching it", async () => {
    const { options } = fakeWorker();
    const voices = createYomiVoices({
      ...options,
      decode: async () => new Float32Array(192001),
    });
    await assert.rejects(
      voices.say(
        [{ version: 2, ys: "ja /<a:0>a<t:あ>/" }],
        new AbortController().signal,
        () => {},
      ),
      /12 second/,
    );
    assert.equal(voices.audio.size, 0);
  });

  it("makes each plan's sound once, and can be tried again", async () => {
    const { state, options } = fakeWorker();
    const voices = createYomiVoices(options);
    const signal = new AbortController().signal;
    state.answers = false;
    await assert.rejects(
      voices.say([planOf()], signal, () => {}),
      /too long/,
    );
    state.answers = true;
    await voices.say([planOf(), planOf()], signal, () => {});
    await voices.say([planOf()], signal, () => {});
    assert.equal(state.posted, 2);
    assert.equal(state.terminated, 2);
    assert.equal(voices.audio.size, 1);
  });

  it("is made on a press, then plays from the start", async () => {
    const audio = fakeAudio();
    const { state, options } = fakeWorker();
    let voiced = 0;
    const sound = createModelSound({
      page: null,
      context: () => audio.context as unknown as AudioContext,
      speech: null,
      yomi: options,
      onVoiced: () => voiced++,
    });
    const group = build(ANIME(PLANNED));
    const playback = createModelPlayback(createModelDisplay(group), {
      time: 2,
      playing: false,
    }) as ModelPlayback;
    sound.attach(playback, undefined, sceneInfoOf(group).dialogue);
    assert.equal(state.posted, 0);
    await sound.turnOn();
    assert.equal(sound.state, "on");
    assert.equal(sound.progress, null);
    assert.equal(voiced, 1);
    assert.equal(sound.voiced.size, 1);
    assert.equal(playback.playing, true);
    assert.equal(playback.time, 0);
    sound.dispose();
    playback.dispose();
    disposeObject3D(group);
  });

  it("stops when cancelled, keeping nothing", async () => {
    const { state, options } = fakeWorker();
    state.answers = false;
    const voices = createYomiVoices(options);
    const abort = new AbortController();
    const said = voices.say([planOf()], abort.signal, () => {});
    abort.abort();
    await assert.rejects(said, /cancelled/);
    assert.equal(state.terminated, 1);
    assert.equal(voices.audio.size, 0);
  });
});

describe("dialogue: the tool and the sample", () => {
  it("is told of in the answer", async () => {
    const result = await executePresentShapeScript(
      {} as never,
      { title: "Lines", script: ANIME('line "lead" at 1 "Hello"') } as never,
    );
    assert.match(
      JSON.stringify(result),
      /Dialogue: 1 line by \\"lead\\" \(1 captions only\), [\d.]+ s said, \d+ mouth keys/,
    );
  });

  it("is in the language guide", () => {
    const text = JSON.stringify(TOOL_DEFINITION);
    assert.match(text, /dialogue \{/);
    assert.match(text, /speech device/);
  });

  it("has a sample that speaks, sings and dances without a warning", () => {
    const sample = samples.find((one) => one.name === "Dialogue");
    assert.ok(sample, "a sample named Dialogue");
    const group = build((sample.args as { script: string }).script);
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings, []);
    assert.ok(info.jingle);
    const lines = info.dialogue?.lines ?? [];
    assert.ok(lines.length >= 3);
    assert.ok(lines.some((line) => line.voice === "recorded"));
    assert.ok(lines.some((line) => line.lang === "ja"));
    assert.ok(lines.some((line) => line.lang === "en"));
    disposeObject3D(group);
  });
});
