// Try a model that speaks (a script's `dialogue`) in the installed Google
// Chrome, in both built viewers: the plugin's View, and the MCP view under the
// policy a shared model's page is served with. For developers: nothing ships
// it. Needs Google Chrome, and both viewers built (`yarn build` here and in
// ../shapescript-mcp).
//
//   yarn tsx scripts/verify-dialogue.ts <output directory> [--gpu]
//
// What sounds is read from the page's own audio graph on its way out (the
// browser is muted after that point). In each viewer:
//
//   - a recorded line with no music: the page makes no audio context until the
//     sound button is pressed; pressed, the line's own sound begins as the
//     model stands at the line's start (from the start, a round later, after
//     a seek); paused it is silent and the model stands; hidden, silent;
//     taken down, the context is closed
//   - its caption shows while the line is said, none between lines, and the
//     right one at once after a seek in any order
//   - the device's own voice (`speech device`), with the page's synthesis
//     stood in for by one that has a voice on the device and one over the
//     network: the line is said by the device's voice as the clock passes its
//     start, not again, and a pause stops it; another app's speech is never
//     cancelled. What this Chrome itself offers is written to results.txt.
//   - the sample "A Host Says Hello" with its music: it sounds, the captions
//     follow seeks, and the download menu offers its captions (WebVTT), which
//     a model that says nothing does not
//   - nothing is requested from anywhere, and the page reports no error
//
// Into the directory: pictures of the sample at each of its lines, in both
// viewers, and results.txt. Exits 1 where something is not so.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import { SAMPLE_LINE_AUDIO } from "../src/core/sampleVoice";

const PACKAGE = join(import.meta.dirname, "..");
const MCP = join(PACKAGE, "..", "shapescript-mcp");
const { values: options, positionals } = parseArgs({
  options: { gpu: { type: "boolean", default: false } },
  allowPositionals: true,
});
const out = resolve(positionals[0] ?? "dialogue-check");
mkdirSync(out, { recursive: true });

interface Shape {
  title: string;
  script: string;
}
/** One recorded line at 1 s, no music: the face moves for it (6 s round). */
const LINE_AT = 1;
const ROUND = 6;
const RECORDED: Shape = {
  title: "A recorded line",
  script: `dialogue {\n    line "host" at ${LINE_AT} "やっほー!" audio "${SAMPLE_LINE_AUDIO}"\n    line "host" at 3 for 1 "Captions only"\n}\nrig anime {\n    name "host"\n}`,
};
/** Two lines for the device's voice. */
const SPOKEN: Shape = {
  title: "Lines the device says",
  script: `dialogue {\n    speech device\n    line "host" at 1 for 1.5 "こんにちは"\n    line "host" at 3 for 1.5 "Hello there"\n}\nrig anime {\n    name "host"\n}`,
};
const SAMPLE = samples.find((one) => one.name === "Dialogue")?.args as Shape;
const SILENT: Shape = {
  title: "No lines",
  script: "animate {\n    key 0 position 0\n    key 3 position 1\n    cube\n}",
};

const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(join(PACKAGE, "dist", "vue.js").replaceAll("\\", "/"))};
let shown = 0;
const resultOf = (shape) => ({
  uuid: "dialogue-" + ++shown,
  toolName: "presentShapeScript",
  message: "",
  title: shape.title,
  data: { script: shape.script },
});
const selectedResult = ref(resultOf(window.shape));
const app = createApp({
  render: () => h(View, {
    selectedResult: selectedResult.value,
    onUpdateResult: (next) => { selectedResult.value = next; },
  }),
}).provide(PLUGIN_RUNTIME_KEY, {
  locale: ref("en"),
  dispatch: () => Promise.reject(new Error("no host")),
});
app.mount("#app");
window.takeDown = () => app.unmount();
`;

async function vuePage(): Promise<string> {
  const name = "virtual:dialogue-host";
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: [
      {
        name: "verify-dialogue-entry",
        resolveId: (id) => (id === name ? `\0${id}` : null),
        load: (id) => (id === `\0${name}` ? VUE_HOST : null),
      },
    ],
    build: {
      write: false,
      rolldownOptions: {
        input: name,
        external: ["manifold-3d"],
        output: { codeSplitting: false },
      },
    },
  });
  const [chunk] = [made]
    .flat()
    .flatMap((one) => ("output" in one ? one.output : []))
    .filter((one) => one.type === "chunk");
  if (!chunk) throw new Error("the host page was not built");
  const style = readFileSync(join(PACKAGE, "dist", "style.css"), "utf8");
  return `<!doctype html><meta charset="utf-8"><style>${style}
body { margin: 0; } #app { height: 100vh; }</style><div id="app"></div><script type="module">${chunk.code.replace(/<\/script/gi, "<\\/script")}</script>`;
}

/** Before the page's own script: what leaves its audio graph, and, where
 *  asked, a stand-in for its speech synthesis that keeps what it is told. */
const LISTEN = `
window.__contexts = [];
window.AudioContext = class extends AudioContext {
  constructor(...given) {
    super(...given);
    window.__contexts.push(this);
    this.__tap = this.createAnalyser();
    this.__tap.fftSize = 32768;
  }
};
{
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && this.context.__tap)
      connect.call(this, this.context.__tap);
    return connect.call(this, to, ...rest);
  };
}
window.__peak = () => {
  const context = window.__contexts[0];
  if (!context) return 0;
  const samples = new Float32Array(context.__tap.fftSize);
  context.__tap.getFloatTimeDomainData(samples);
  return samples.subarray(-2048).reduce((most, each) => Math.max(most, Math.abs(each)), 0);
};
window.__voices = () => (window.speechSynthesis?.getVoices() ?? []).map((v) => v.name + " " + v.lang + (v.localService ? " local" : " remote"));
window.__sync = (control, lineAt, round) => new Promise((done, failed) => {
  const context = window.__contexts[0];
  const samples = new Float32Array(context.__tap.fftSize);
  const { sampleRate } = context;
  const from = context.currentTime;
  const off = [];
  let onset = null;
  const step = () => {
    const now = context.currentTime;
    const model = Number(document.querySelector(control).value);
    if (onset === null) {
      context.__tap.getFloatTimeDomainData(samples);
      let quiet = 0;
      for (let index = 0; index < samples.length && onset === null; index++) {
        const at = now - (samples.length - index) / sampleRate;
        if (Math.abs(samples[index]) < 0.003) quiet++;
        else {
          if (quiet > sampleRate / 100 && at > from) onset = at;
          quiet = 0;
        }
      }
    } else {
      const late = (context.baseLatency || 0) + (context.outputLatency || 0);
      let gap = (model - lineAt - (now - onset - late)) % round;
      if (gap > round / 2) gap -= round;
      if (gap < -round / 2) gap += round;
      off.push(gap);
      if (now - onset > 0.4) {
        off.sort((one, other) => one - other);
        return done({ onset, middle: off[off.length >> 1], most: Math.max(...off.map(Math.abs)), frames: off.length });
      }
    }
    if (now - from > 14) return failed(new Error("no line began in 14 s"));
    requestAnimationFrame(step);
  };
  step();
});`;

const FAKE_SPEECH = `
window.__said = [];
window.__cancels = 0;
{
  const voices = [
    { name: "On Device JA", lang: "ja-JP", localService: true, default: false, voiceURI: "a" },
    { name: "On Device EN", lang: "en-US", localService: true, default: false, voiceURI: "b" },
    { name: "Over Network EN", lang: "en-US", localService: false, default: true, voiceURI: "c" },
  ];
  const synth = {
    speaking: false,
    pending: false,
    current: null,
    getVoices: () => voices,
    speak(u) {
      window.__said.push({ text: u.text, voice: u.voice && u.voice.name, at: Number(document.querySelector(window.__time).value) });
      synth.speaking = true;
      synth.current = u;
    },
    cancel() { window.__cancels++; synth.speaking = false; synth.current = null; },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.voice = null; this.lang = ""; this.rate = 1; this.volume = 1; this.onend = null; this.onerror = null; } };
  window.__otherSpeaks = (on) => { synth.speaking = on; synth.current = null; };
}`;

interface Viewer {
  name: "vue" | "mcp";
  play: string;
  time: string;
  sound: string;
  captions: string;
  speech: string;
  menu: string;
  vtt: string;
}
const VIEWERS: Viewer[] = [
  {
    name: "vue",
    play: '[data-testid="shapescript-play"]',
    time: '[data-testid="shapescript-playback-time"]',
    sound: '[data-testid="shapescript-sound"]',
    captions: '[data-testid="shapescript-captions"]',
    speech: '[data-testid="shapescript-speech"]',
    menu: '[data-testid="shapescript-download-menu"]',
    vtt: '[data-testid="shapescript-download-vtt"]',
  },
  {
    name: "mcp",
    play: "#play",
    time: "#time",
    sound: "#sound",
    captions: "#captions",
    speech: "#speech",
    menu: "#get",
    vtt: '#menu [data-format="Captions (WebVTT)"]',
  },
];

const failures: string[] = [];
const lines: string[] = [];
function check(viewer: string, what: string, ok: boolean, saw = ""): void {
  const line = `${ok ? "ok  " : "FAIL"} ${viewer}: ${what}${saw ? ` (${saw})` : ""}`;
  lines.push(line);
  console.log(line);
  if (!ok) failures.push(line);
}
const wait = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

const view = readFileSync(join(MCP, "dist", "view.html"), "utf8");
const policy = /\bcsp: "([^"]+)"/.exec(
  readFileSync(join(MCP, "src", "site", "base.ts"), "utf8"),
)?.[1];
if (!policy) throw new Error("a shared model's page has no policy to try");
const pages: Record<string, string> = { "/vue": await vuePage(), "/mcp": view };
const server = createServer((request, response) => {
  const page = pages[request.url ?? ""];
  response.writeHead(page ? 200 : 204, {
    "content-type": "text/html; charset=utf-8",
    ...(request.url === "/mcp" ? { "content-security-policy": policy } : {}),
  });
  response.end(page);
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const browser = await puppeteer.launch({
  channel: "chrome",
  headless: true,
  args: [
    "--mute-audio",
    ...(options.gpu
      ? []
      : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"]),
  ],
});
lines.push(await browser.version());
console.log(lines[0]);

async function open(viewer: Viewer, shape: Shape, fakeSpeech = false) {
  const tab = await browser.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  tab.on("pageerror", (error) => errors.push(String(error)));
  tab.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  tab.on("request", (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.endsWith("/favicon.ico"))
      requests.push(url);
  });
  await tab.setViewport({ width: 800, height: 600 });
  await tab.evaluateOnNewDocument(
    `window.shape = ${JSON.stringify(shape)};
    window.__time = ${JSON.stringify(viewer.time)};
    window.openai = { toolResponseMetadata: { shape: window.shape } };${LISTEN}${fakeSpeech ? FAKE_SPEECH : ""}`,
  );
  await tab.goto(`${origin}/${viewer.name}`, { waitUntil: "load" });
  await tab.waitForSelector(viewer.time, { timeout: 60_000 });
  return { tab, errors, requests };
}
const has = async (tab: Page, selector: string): Promise<boolean> =>
  (await tab.$(selector)) !== null;
const state = (tab: Page, viewer: Viewer): Promise<string | undefined> =>
  tab.$eval(viewer.sound, (each) => (each as HTMLElement).dataset.sound);
async function press(tab: Page, selector: string): Promise<void> {
  await tab.focus(selector);
  await tab.keyboard.press("Enter");
}
const timeOf = (tab: Page, viewer: Viewer): Promise<number> =>
  tab.$eval(viewer.time, (each) => Number((each as HTMLInputElement).value));
const seek = (tab: Page, viewer: Viewer, seconds: number): Promise<void> =>
  tab.$eval(
    viewer.time,
    (each, at) => {
      (each as HTMLInputElement).value = String(at);
      each.dispatchEvent(new Event("input", { bubbles: true }));
    },
    seconds,
  );
const peak = (tab: Page): Promise<number> =>
  tab.evaluate("window.__peak()") as Promise<number>;
const captionOf = (tab: Page, viewer: Viewer): Promise<string> =>
  tab.$eval(viewer.captions, (each) =>
    [...each.querySelectorAll("p")]
      .map((line) => {
        const [speaker, ...rest] = [...line.childNodes].map((node) =>
          (node.textContent ?? "").trim(),
        );
        return [speaker, rest.join("")].filter(Boolean).join(" ");
      })
      .join(" | "),
  );
const pausedAt = async (tab: Page, viewer: Viewer, seconds: number) => {
  const playing = await tab.$eval(viewer.play, (each) =>
    /pause/i.test(`${each.textContent} ${(each as HTMLElement).title}`),
  );
  if (playing) await press(tab, viewer.play);
  await seek(tab, viewer, seconds);
  await wait(150);
};

async function recorded(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, recorded line`;
  const { tab, errors, requests } = await open(viewer, RECORDED);
  const sync = async (when: string): Promise<number> => {
    const { onset, middle, most, frames } = (await tab.evaluate(
      `window.__sync(${JSON.stringify(viewer.time)}, ${LINE_AT}, ${ROUND})`,
    )) as { onset: number; middle: number; most: number; frames: number };
    check(
      name,
      `the model is at the line's start as its sound begins, ${when}`,
      // (A short line, and an anime model drawn without a GPU: few frames.)
      Math.abs(middle) < 0.03 && frames >= 1,
      `${(middle * 1000).toFixed(1)} ms apart, ${(most * 1000).toFixed(1)} at most, ${frames} frames`,
    );
    return onset;
  };
  const contexts = (): Promise<string> =>
    tab.evaluate(
      "window.__contexts.map((each) => each.state).join()",
    ) as Promise<string>;
  try {
    await wait(400);
    check(
      name,
      "it opens silent, with a sound button",
      (await state(tab, viewer)) === "off",
    );
    check(name, "and no audio context", (await contexts()) === "");
    // Captions, as a function of the time: in any order of seeks.
    for (const [at, words] of [
      [3.4, "host Captions only"],
      [0.5, ""],
      [1.2, "host やっほー!"],
      [2.5, ""],
      [1.3, "host やっほー!"],
    ] as const) {
      await pausedAt(tab, viewer, at);
      const shown = await captionOf(tab, viewer);
      check(
        name,
        `at ${at} s the caption is "${words}"`,
        shown === words,
        shown,
      );
    }
    await press(tab, viewer.play);
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    check(name, "pressed, its audio runs", (await contexts()) === "running");
    const first = await sync("from where it was");
    const again = await sync("a round later");
    check(
      name,
      "a round is the motion's length on the audio clock",
      Math.abs(again - first - ROUND) < 0.01,
      `${(again - first).toFixed(4)} s`,
    );
    await seek(tab, viewer, 0.3);
    await sync("after a seek");
    // Paused as the line sounds: it stops with the model.
    while ((await peak(tab)) < 0.01) await wait(5);
    await press(tab, viewer.play);
    const stood = await timeOf(tab, viewer);
    await wait(300);
    check(
      name,
      "paused as the line sounds, it is silent",
      (await peak(tab)) === 0,
      `at ${stood.toFixed(2)} s`,
    );
    check(name, "and the model stands", (await timeOf(tab, viewer)) === stood);
    // A seek while paused: the line's caption, and still no sound.
    await seek(tab, viewer, 1.2);
    await wait(300);
    check(
      name,
      "a seek into the line while paused shows its caption, silent",
      (await captionOf(tab, viewer)) === "host やっほー!" &&
        (await peak(tab)) === 0,
    );
    await seek(tab, viewer, 0.3);
    await press(tab, viewer.play);
    await sync("after a pause");
    const other = await browser.newPage();
    await other.bringToFront();
    await wait(300);
    if (await tab.evaluate("document.hidden")) {
      check(name, "hidden, it is silent", (await peak(tab)) === 0);
      await tab.bringToFront();
      await sync("shown again");
    } else
      lines.push(`     ${name}: this browser hides no page behind another`);
    await other.close();
    await tab.bringToFront();
    if (viewer.name === "vue") await tab.evaluate("window.takeDown()");
    else
      await tab.evaluate(
        'window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }))',
      );
    await wait(200);
    check(
      name,
      "taken down, its audio is closed",
      (await contexts()) === "closed",
    );
    check(
      name,
      "nothing was requested but the page",
      requests.length === 1,
      requests.slice(1).join(" "),
    );
    check(
      name,
      "the page reported no error",
      errors.length === 0,
      errors.join("; "),
    );
  } finally {
    await tab.close();
  }
}

async function spoken(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, device voice`;
  // What this Chrome offers, for the record.
  {
    const { tab } = await open(viewer, SPOKEN);
    await wait(500);
    const voices = (await tab.evaluate("window.__voices()")) as string[];
    lines.push(
      `     ${viewer.name}: this Chrome's speech synthesis has ${voices.length} voices, ${voices.filter((v) => v.endsWith(" local")).length} on the device`,
    );
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    await wait(200);
    const note = (await has(tab, viewer.speech))
      ? await tab.$eval(viewer.speech, (each) => each.textContent ?? "")
      : "";
    check(
      name,
      "with the real synthesis, the viewer says what it does",
      note.trim() !== "",
      note.trim(),
    );
    await tab.close();
  }
  const { tab, errors, requests } = await open(viewer, SPOKEN, true);
  try {
    await pausedAt(tab, viewer, 0.2);
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    check(
      name,
      "nothing is said before it plays",
      ((await tab.evaluate("window.__said.length")) as number) === 0,
    );
    const note = await tab.$eval(
      viewer.speech,
      (each) => each.textContent ?? "",
    );
    check(
      name,
      "it names the voices on the device",
      /On Device JA \(ja\)/.test(note) &&
        /On Device EN \(en\)/.test(note) &&
        !/Over Network/.test(note),
      note,
    );
    await press(tab, viewer.play);
    while ((await timeOf(tab, viewer)) < 3.4) await wait(30);
    const said = (await tab.evaluate("window.__said")) as {
      text: string;
      voice: string;
      at: number;
    }[];
    // (`at` is the time control's value, which is the frame before's: up to
    // a frame early, and frames are slow without a GPU.)
    const near = (at: number | undefined, start: number) =>
      at !== undefined && at <= start + 0.05 && at > start - 0.35;
    check(
      name,
      "each line is said once, by a voice on the device, as its time is passed",
      said.length === 2 &&
        said[0]?.text === "こんにちは" &&
        said[0]?.voice === "On Device JA" &&
        near(said[0]?.at, 1) &&
        said[1]?.voice === "On Device EN" &&
        near(said[1]?.at, 3),
      JSON.stringify(said),
    );
    const cancels = (await tab.evaluate("window.__cancels")) as number;
    await press(tab, viewer.play);
    check(
      name,
      "a pause stops what it said",
      ((await tab.evaluate("window.__cancels")) as number) === cancels + 1,
    );
    // Another app speaks: nothing of it is cancelled, and no line is said over it.
    await tab.evaluate("window.__otherSpeaks(true)");
    const before = (await tab.evaluate("window.__cancels")) as number;
    await seek(tab, viewer, 0.6);
    await press(tab, viewer.play);
    while ((await timeOf(tab, viewer)) < 1.3) await wait(30);
    await press(tab, viewer.play);
    check(
      name,
      "another app's speech is never cancelled, nor talked over",
      ((await tab.evaluate("window.__cancels")) as number) === before &&
        ((await tab.evaluate("window.__said.length")) as number) === 2,
    );
    check(
      name,
      "nothing was requested but the page",
      requests.length === 1,
      requests.slice(1).join(" "),
    );
    check(
      name,
      "the page reported no error",
      errors.length === 0,
      errors.join("; "),
    );
  } finally {
    await tab.close();
  }
}

async function sample(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, sample`;
  const silent = await open(viewer, SILENT);
  await silent.tab.click(viewer.menu);
  await wait(200);
  check(
    name,
    "a model that says nothing offers no captions",
    !(await has(silent.tab, viewer.vtt)),
  );
  check(
    name,
    "and has no captions over it",
    !(await has(silent.tab, viewer.captions)),
  );
  await silent.tab.close();
  const { tab, errors, requests } = await open(viewer, SAMPLE);
  try {
    await wait(500);
    await tab.click(viewer.menu);
    await wait(200);
    check(
      name,
      "the download menu offers its captions",
      await has(tab, viewer.vtt),
    );
    await tab.click(viewer.menu);
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`, {
      timeout: 60_000,
    });
    await wait(1500);
    check(name, "its music and lines sound", (await peak(tab)) > 0.001);
    for (const [at, words] of [
      [0.6, "こんにちは!"],
      [6.2, "やっほー!"],
      [10.4, "Thank you, see you soon!"],
      [1.7, "Welcome to our little stage."],
    ] as const) {
      await pausedAt(tab, viewer, at);
      await wait(400);
      const shown = await captionOf(tab, viewer);
      check(
        name,
        `at ${at} s it shows "${words}"`,
        shown.endsWith(words),
        shown,
      );
      await tab.screenshot({
        path: join(
          out,
          `${viewer.name}-${String(at).replace(".", "_")}.png`,
        ) as `${string}.png`,
      });
    }
    check(
      name,
      "nothing was requested but the page",
      requests.length === 1,
      requests.slice(1).join(" "),
    );
    check(
      name,
      "the page reported no error",
      errors.length === 0,
      errors.join("; "),
    );
  } finally {
    await tab.close();
  }
}

try {
  for (const viewer of VIEWERS) {
    await recorded(viewer);
    await spoken(viewer);
    await sample(viewer);
  }
} finally {
  await browser.close();
  server.close();
  writeFileSync(join(out, "results.txt"), `${lines.join("\n")}\n`);
}
console.log(`${failures.length} failed; results in ${out}`);
process.exit(failures.length ? 1 : 0);
