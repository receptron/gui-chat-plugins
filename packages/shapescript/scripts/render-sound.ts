// A model's sound, rendered in Node into a WAV file: its music (`jingle`)
// ducked under its lines, and each line's recorded `audio`, mixed exactly as
// the viewers play them (`renderModelAudio`), one round of its motion long.
// For checking: put it beside frames rendered at the same times (`./render`)
// to make a movie. The device's own voice (`speech device`) is not in it: only
// a page has one. Its captions are written beside it as WebVTT.
//
//   yarn tsx scripts/render-sound.ts <sample name | file.shape> <out.wav>

import { readFileSync, writeFileSync } from "node:fs";
import { samples } from "../src/core/samples";
import { dialogueVtt } from "../src/shapescript/dialogue";
import { parseShapeScript } from "../src/shapescript/parser";
import { animationOf } from "../src/shapescript/pose";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { encodeWav, renderModelAudio } from "../src/sound/mix";

const [source, out] = process.argv.slice(2);
if (!source || !out) {
  console.error(
    "yarn tsx scripts/render-sound.ts <sample | file.shape> <out.wav>",
  );
  process.exit(2);
}
const sample = samples.find((one) => one.name === source);
const script = sample
  ? (sample.args as { script: string }).script
  : readFileSync(source, "utf8");
const model = astToThreeJS(parseShapeScript(script));
const info = sceneInfoOf(model);
const duration = animationOf(model)?.duration ?? 0;
const begun = performance.now();
const sound = await renderModelAudio(info, duration);
if (!sound) {
  console.error(
    "this model has no sound to render (no jingle, timed effect or recorded line)",
  );
  process.exit(1);
}
writeFileSync(out, encodeWav(sound, duration));
if (info.dialogue)
  writeFileSync(
    out.replace(/\.wav$/i, "") + ".vtt",
    dialogueVtt(info.dialogue),
  );
console.log(
  `${out}: ${duration.toFixed(2)} s at ${sound.sampleRate} Hz, rendered in ${((performance.now() - begun) / 1000).toFixed(2)} s`,
);
