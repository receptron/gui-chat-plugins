// A line's `audio` made from nothing: a voice-like sound synthesised here (a
// glottal pulse train through three formant resonators a vowel), so a sample
// or a test can have a recorded line without any recording. For developers:
// nothing ships it. Prints the base64 (16 kHz mono µ-law) of the vowels given,
// each `vowel:seconds[:pitch]`, `_:seconds` a silence; with `--ts FILE`, as a
// module a sample imports (how `src/core/sampleVoice.ts` was made).
//
//   yarn tsx scripts/make-line-audio.ts a:0.16:300 _:0.07 o:0.34:280
//   yarn tsx scripts/make-line-audio.ts --wav out.wav a:0.2 o:0.3
//
// What it says is no word in particular, and no one's voice.

import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { LINE_AUDIO_RATE, encodeLineAudio } from "../src/shapescript/dialogue";
import { encodeWav } from "../src/sound/mix";

const FORMANTS: Record<string, [number, number, number]> = {
  a: [800, 1200, 2500],
  i: [300, 2300, 3000],
  u: [350, 1250, 2400],
  e: [450, 1950, 2600],
  o: [480, 820, 2550],
  n: [250, 1100, 2400],
};

const { values, positionals } = parseArgs({
  options: { wav: { type: "string" }, ts: { type: "string" } },
  allowPositionals: true,
});

const samples: number[] = [];
let phase = 0;
for (const part of positionals.length
  ? positionals
  : ["a:0.16:300", "_:0.07", "o:0.34:280"]) {
  const [vowel = "a", secondsText = "0.2", pitchText = "260"] = part.split(":");
  const seconds = Number(secondsText);
  const count = Math.round(seconds * LINE_AUDIO_RATE);
  if (vowel === "_") {
    for (let i = 0; i < count; i++) samples.push(0);
    continue;
  }
  const formants = FORMANTS[vowel] ?? FORMANTS.a;
  // Two-pole resonators, one a formant, each 80 Hz wide.
  const filters = formants.map((frequency) => {
    const r = Math.exp((-Math.PI * 80) / LINE_AUDIO_RATE);
    const c = 2 * r * Math.cos((2 * Math.PI * frequency) / LINE_AUDIO_RATE);
    return { a1: c, a2: -r * r, gain: 1 - r, y1: 0, y2: 0 };
  });
  const pitch = Number(pitchText);
  for (let i = 0; i < count; i++) {
    const t = i / count;
    // The pitch falls a little over the vowel, and wavers.
    const f0 = pitch * (1 - 0.12 * t) * (1 + 0.01 * Math.sin(i * 0.004));
    phase += f0 / LINE_AUDIO_RATE;
    const pulse = phase % 1 < 0.08 ? 1 - (phase % 1) / 0.08 : 0;
    let sum = 0;
    for (const [k, f] of filters.entries()) {
      const y = f.gain * pulse + f.a1 * f.y1 + f.a2 * f.y2;
      f.y2 = f.y1;
      f.y1 = y;
      sum += y * ([1, 0.6, 0.3][k] ?? 0);
    }
    // In and out over 20 ms.
    const edge = Math.min(1, i / 320, (count - i) / 320);
    samples.push(sum * edge);
  }
}
let peak = 0;
for (const s of samples) peak = Math.max(peak, Math.abs(s));
const scaled = Float32Array.from(samples, (s) => (s / (peak || 1)) * 0.7);
if (values.wav) {
  writeFileSync(
    values.wav,
    encodeWav({ audio: [scaled, scaled], sampleRate: LINE_AUDIO_RATE }),
  );
}
const text = encodeLineAudio(scaled);
if (values.ts) {
  // A module a sample takes its line's sound from (`src/core/sampleVoice.ts`).
  const said = positionals.join(" ");
  writeFileSync(
    values.ts,
    `// A voice-like sound made by scripts/make-line-audio.ts (${said || "the default"}):\n// synthesised, no recording and no one's voice. 16 kHz mono µ-law, base64.\nexport const SAMPLE_LINE_AUDIO =\n  "${text}";\n`,
  );
} else process.stdout.write(`${text}\n`);
