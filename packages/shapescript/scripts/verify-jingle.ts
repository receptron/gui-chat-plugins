// Try the music of a model that moves in the installed Google Chrome, in both
// built viewers: the plugin's View, and the MCP view under the policy a shared
// model's page is served with. For developers: nothing ships it. Needs Google
// Chrome, and both viewers built (`yarn build` here and in ../shapescript-mcp).
//
//   yarn tsx scripts/verify-jingle.ts <output directory> [--gpu]
//
// What sounds is read from the page's own audio graph, on its way out: when a
// note begins on the audio clock, against the time the model stood at. (The
// browser is muted after that point, so nothing is heard.) In each viewer:
//
//   - a model with no music has no sound button, and one with music makes no
//     audio context until the button is pressed
//   - pressed (a key, as a user would), the music sounds, and the model is at
//     a note's time when the note sounds: from the start, round again, after a
//     seek and after a pause
//   - paused, muted or in a hidden page it is silent; muted, the model plays on
//   - another model starts silent; taken down, the context is closed
//   - nothing is requested from anywhere, and the page reports no error
//   - the same of notes that impacts play (a body's `sound`), against the
//     times Node has the ball land at: one ball on one bar, and the first bar
//     of the sample "Marble Run" with its written chords taken out
//   - a rig's `dance`: the model is at the beat a foot lands on (in Node) as
//     that beat's note sounds; and the sample "Three Brass Cats Tap-Dance"
//     plays its tune as its dancers dance
//
// Into the directory: pictures of the samples "Dancer in a Music Box" through
// its sixteen seconds, "Marble Run" as bars are struck and "Three Brass Cats
// Tap-Dance" through its round, and results.txt.
// Exits 1 where something is not so.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

const PACKAGE = join(import.meta.dirname, "..");
const MCP = join(PACKAGE, "..", "shapescript-mcp");
const { values: options, positionals } = parseArgs({
  options: { gpu: { type: "boolean", default: false } },
  allowPositionals: true,
});
const out = resolve(positionals[0] ?? "jingle-check");
mkdirSync(out, { recursive: true });

interface Shape {
  title: string;
  script: string;
}
const BOX = samples.find((one) => one.name === "Jingle")?.args as Shape;
const MOVES =
  "animate {\n    key 0 position 0\n    key 3 position 1\n    cube\n}";
/** One dry note, at 1 second of 3. */
const NOTE_AT = 1;
const ROUND = 3;
const NOTE: Shape = {
  title: "One note",
  script: `jingle {\n    start ${NOTE_AT}\n    reverb "none"\n    xylophone "C6:0.5"\n}\n${MOVES}`,
};
const SILENT: Shape = { title: "No music", script: MOVES };

/** A ball that lands once on a bar that sounds, dry. */
const STRUCK: Shape = {
  title: "One impact",
  script: `jingle {
    reverb "none"
}
physics {
    duration ${ROUND}
    restitution 0
    box {
        name "bar"
        position 0 -0.1 0
        size 2 0.2 2
        sound xylophone "C6"
    }
    ball {
        radius 0.25
        position 0 4 0
    }
}`,
};
const MARBLES = samples.find((one) => one.name === "Physics")?.args as Shape;
/** Its bars alone and dry, so that the first one sounds out of silence. */
const BARS: Shape = {
  title: "Marble Run, bars alone",
  script: MARBLES.script
    .replace(/^ *electricpiano .*\n/m, "")
    .replace('reverb "hall"', 'reverb "none"'),
};
/** A rig that dances to a jingle: one dry note a round, on the beat a step
 *  lands on, and the sample of three dancers. */
const DANCE = samples.find((one) => one.name === "Dance")?.args as Shape;
const STEP: Shape = {
  title: "One step on the note",
  script: `jingle {
    tempo 120
    start 0.5
    reverb "none"
    xylophone "-:2 C6:0.25 -:1.75"
}
rig robot {
    dance {
        step beats 4
    }
}`,
};
/** Where the step's note is, when Node has a foot land then, and the round. */
function landingAt({ script }: Shape): {
  note: number;
  round: number;
  lands: boolean;
} {
  const root = astToThreeJS(parseShapeScript(script));
  const { jingle, skeletons } = sceneInfoOf(root);
  const note = jingle?.tracks[0]?.notes[0]?.at.seconds;
  const round = jingle?.length.seconds;
  if (note === undefined || round === undefined)
    throw new Error("the step has no note");
  const lands = (skeletons?.[0]?.iks ?? []).some(({ locks }) =>
    locks.some(({ from }) => Math.abs(from - note) < 1e-9),
  );
  return { note, round, lands };
}

/** When Node has the first impact that sounds, and how long the motion is. */
function struckAt({ script }: Shape): { first: number; round: number } {
  const { physics } = sceneInfoOf(astToThreeJS(parseShapeScript(script)));
  const first = physics?.music?.notes[0]?.time;
  if (!physics || first === undefined) throw new Error("nothing is struck");
  return { first, round: physics.duration };
}

const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(join(PACKAGE, "dist", "vue.js").replaceAll("\\", "/"))};
let shown = 0;
const resultOf = (shape) => ({
  uuid: "jingle-" + ++shown,
  toolName: "presentShapeScript",
  message: "",
  title: shape.title,
  data: { script: shape.script },
});
const selectedResult = ref(resultOf(window.shape));
window.showShape = (shape) => { selectedResult.value = resultOf(shape); };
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
  const name = "virtual:jingle-host";
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: [
      {
        name: "verify-jingle-entry",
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

/** Before the page's own script: what leaves its audio graph, frame by frame. */
const LISTEN = `
window.__contexts = [];
window.__heard = [];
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
/** The loudest of the last 2048 samples to leave. */
window.__peak = () => {
  const context = window.__contexts[0];
  if (!context) return 0;
  // (Filled from the oldest sample on: a shorter array would miss the latest.)
  const samples = new Float32Array(context.__tap.fftSize);
  context.__tap.getFloatTimeDomainData(samples);
  return samples.subarray(-2048).reduce((most, each) => Math.max(most, Math.abs(each)), 0);
};
/** The next time a note begins, and where the model is against it: for every
 *  frame of half a second after it, how far the model's time is from what the
 *  sound leaving then says, less the time sound takes to be heard. */
window.__sync = (control, noteAt, round) => new Promise((done, failed) => {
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
      // The first sample to sound after 10 ms of quiet: a note already sounding
      // as this began is not one that begins.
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
      let gap = (model - noteAt - (now - onset - late)) % round;
      if (gap > round / 2) gap -= round;
      if (gap < -round / 2) gap += round;
      off.push(gap);
      if (now - onset > 0.6) {
        off.sort((one, other) => one - other);
        return done({ onset, middle: off[off.length >> 1], most: Math.max(...off.map(Math.abs)), frames: off.length });
      }
    }
    if (now - from > 12) return failed(new Error("no note began in 12 s"));
    requestAnimationFrame(step);
  };
  step();
});`;

interface Viewer {
  name: "vue" | "mcp";
  play: string;
  time: string;
  sound: string;
  stage: string;
}
const VIEWERS: Viewer[] = [
  {
    name: "vue",
    play: '[data-testid="shapescript-play"]',
    time: '[data-testid="shapescript-playback-time"]',
    sound: '[data-testid="shapescript-sound"]',
    stage: '[data-testid="shapescript-viewport"] canvas',
  },
  {
    name: "mcp",
    play: "#play",
    time: "#time",
    sound: "#sound",
    stage: "#stage canvas",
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
console.log(await browser.version());

async function open(viewer: Viewer, shape: Shape) {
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
  await tab.setViewport({ width: 800, height: 560 });
  await tab.evaluateOnNewDocument(
    `window.shape = ${JSON.stringify(shape)};
    window.openai = { toolResponseMetadata: { shape: window.shape } };${LISTEN}`,
  );
  await tab.goto(`${origin}/${viewer.name}`, { waitUntil: "load" });
  await tab.waitForSelector(viewer.time);
  return { tab, errors, requests };
}
const has = async (tab: Page, selector: string): Promise<boolean> =>
  (await tab.$(selector)) !== null;
const state = (tab: Page, viewer: Viewer): Promise<string | undefined> =>
  tab.$eval(viewer.sound, (each) => (each as HTMLElement).dataset.sound);
/** Pressed from the keyboard: the page sees a user's own press. */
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

async function sounds(viewer: Viewer): Promise<void> {
  const { name } = viewer;
  const silent = await open(viewer, SILENT);
  check(
    name,
    "no sound button without music",
    !(await has(silent.tab, viewer.sound)),
  );
  await silent.tab.close();

  const { tab, errors, requests } = await open(viewer, NOTE);
  const sync = async (when: string): Promise<number> => {
    const { onset, middle, most, frames } = (await tab.evaluate(
      `window.__sync(${JSON.stringify(viewer.time)}, ${NOTE_AT}, ${ROUND})`,
    )) as { onset: number; middle: number; most: number; frames: number };
    check(
      name,
      `the model is at the note's time as it sounds, ${when}`,
      Math.abs(middle) < 0.03 && frames > 3,
      `${(middle * 1000).toFixed(1)} ms apart, ${(most * 1000).toFixed(1)} at most, ${frames} frames`,
    );
    return onset;
  };
  const contexts = (): Promise<string> =>
    tab.evaluate(
      "window.__contexts.map((each) => each.state).join()",
    ) as Promise<string>;
  try {
    await wait(300);
    check(name, "it opens silent", (await state(tab, viewer)) === "off");
    check(name, "with no audio context", (await contexts()) === "");
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    check(name, "pressed, its audio runs", (await contexts()) === "running");
    const first = await sync("from the start");
    const again = await sync("a round later");
    check(
      name,
      "a round is the motion's length on the audio clock",
      Math.abs(again - first - ROUND) < 0.01,
      `${(again - first).toFixed(4)} s`,
    );

    await seek(tab, viewer, 0.3);
    await sync("after a seek");

    // Paused just after a note began: it must stop with the model.
    await press(tab, viewer.play);
    const stood = await timeOf(tab, viewer);
    await wait(250);
    check(name, "paused, it is silent", (await peak(tab)) === 0);
    check(name, "and the model stands", (await timeOf(tab, viewer)) === stood);
    await press(tab, viewer.play);
    // (The rest of that note comes out of silence too: the next is measured.)
    await wait(800);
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

    await press(tab, viewer.sound);
    await wait(250);
    const muted = await timeOf(tab, viewer);
    await wait(300);
    check(
      name,
      "muted, it is silent",
      (await state(tab, viewer)) === "off" && (await peak(tab)) === 0,
    );
    check(
      name,
      "and the model plays on",
      (await timeOf(tab, viewer)) !== muted,
    );
    check(name, "its audio rests", (await contexts()) === "suspended");
    await press(tab, viewer.sound);
    await sync("turned on again");

    if (viewer.name === "vue") {
      await tab.evaluate(`window.showShape(${JSON.stringify(BOX)})`);
      await wait(500);
      check(
        name,
        "another model starts silent",
        (await state(tab, viewer)) === "off",
      );
      await press(tab, viewer.sound);
      await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
      await tab.evaluate("window.takeDown()");
    } else {
      await tab.evaluate(
        `window.openai.toolResponseMetadata = { shape: ${JSON.stringify(BOX)} };
        window.dispatchEvent(new Event("openai:set_globals"));`,
      );
      await wait(500);
      check(
        name,
        "another model starts silent",
        (await state(tab, viewer)) === "off",
      );
      await press(tab, viewer.sound);
      await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
      // (Its listeners run as a page that goes for good runs them.)
      await tab.evaluate(
        'window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }))',
      );
    }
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

/** Notes that impacts play: the model stands at the moment the ball lands as
 *  the note sounds, whatever was done to the playback before. */
async function impacts(viewer: Viewer): Promise<void> {
  for (const [what, shape, from] of [
    ["one impact", STRUCK, 0.3],
    ["the marble run", BARS, 7],
  ] as const) {
    const name = `${viewer.name}, ${what}`;
    const { first, round } = struckAt(shape);
    const { tab, errors, requests } = await open(viewer, shape);
    const sync = async (when: string): Promise<number> => {
      const { onset, middle, most, frames } = (await tab.evaluate(
        `window.__sync(${JSON.stringify(viewer.time)}, ${first}, ${round})`,
      )) as { onset: number; middle: number; most: number; frames: number };
      check(
        name,
        `the ball lands as its note sounds, ${when}`,
        Math.abs(middle) < 0.03 && frames > 3,
        `at ${first.toFixed(3)} s, ${(middle * 1000).toFixed(1)} ms apart, ${(most * 1000).toFixed(1)} at most, ${frames} frames`,
      );
      return onset;
    };
    try {
      await wait(300);
      check(
        name,
        "it opens silent, with no audio context",
        (await state(tab, viewer)) === "off" &&
          (await tab.evaluate("window.__contexts.length")) === 0,
      );
      await press(tab, viewer.sound);
      await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
      if (shape === STRUCK) {
        const one = await sync("from the start");
        const two = await sync("a round later");
        check(
          name,
          "a round is the motion's length on the audio clock",
          Math.abs(two - one - round) < 0.01,
          `${(two - one).toFixed(4)} s`,
        );
      }
      await seek(tab, viewer, from);
      await sync("after a seek");

      await press(tab, viewer.play);
      const stood = await timeOf(tab, viewer);
      await wait(250);
      check(
        name,
        "paused, it is silent and the model stands",
        (await peak(tab)) === 0 && (await timeOf(tab, viewer)) === stood,
      );
      await seek(tab, viewer, from);
      await wait(250);
      check(
        name,
        "a seek while paused sounds nothing",
        (await peak(tab)) === 0,
      );
      await press(tab, viewer.play);
      await sync("after a pause");

      if (shape === BARS) {
        // Past the last bar, and round to the first again.
        await seek(tab, viewer, round - 0.1);
        await sync("a round later");
      }
      check(
        name,
        "nothing was requested but the page, which reported no error",
        requests.length === 1 && errors.length === 0,
        [...requests.slice(1), ...errors].join("; "),
      );
    } finally {
      await tab.close();
    }
  }

  // The whole instrument, chords and all, as its bars are struck.
  const { tab } = await open(viewer, MARBLES);
  try {
    await press(tab, viewer.play);
    for (const time of [0, 7.38, 9.2, 10.4]) {
      await seek(tab, viewer, time);
      await wait(200);
      writeFileSync(
        join(out, `${viewer.name}-marbles-${time}s.png`),
        await tab.screenshot({ type: "png" }),
      );
    }
    await seek(tab, viewer, 9);
    const began = Date.now();
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    lines.push(
      `     ${viewer.name}: the marble run was ready ${Date.now() - began} ms after the press`,
    );
    console.log(lines.at(-1));
    await press(tab, viewer.play);
    await wait(500);
    check(
      `${viewer.name}, the marble run`,
      "its chords and bars sound together",
      (await peak(tab)) > 0.01,
    );
  } finally {
    await tab.close();
  }
}

/** A `dance`: the model stands at the beat a foot lands on as that beat's
 *  note sounds, from the start, round again and after a seek and a pause;
 *  and the sample, its three dancers through its round, with its music. */
async function dances(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, a dance`;
  const { note, round, lands } = landingAt(STEP);
  check(name, "in Node a foot lands on the note's beat", lands, `${note} s`);
  const { tab, errors, requests } = await open(viewer, STEP);
  const sync = async (when: string): Promise<number> => {
    const { onset, middle, most, frames } = (await tab.evaluate(
      `window.__sync(${JSON.stringify(viewer.time)}, ${note}, ${round})`,
    )) as { onset: number; middle: number; most: number; frames: number };
    check(
      name,
      `the foot lands as the note sounds, ${when}`,
      Math.abs(middle) < 0.03 && frames > 3,
      `at ${note} s, ${(middle * 1000).toFixed(1)} ms apart, ${(most * 1000).toFixed(1)} at most, ${frames} frames`,
    );
    return onset;
  };
  try {
    await wait(300);
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    const one = await sync("from the start");
    const two = await sync("a round later");
    check(
      name,
      "a round is the dance's length on the audio clock",
      Math.abs(two - one - round) < 0.01,
      `${(two - one).toFixed(4)} s`,
    );
    await seek(tab, viewer, 0.2);
    await sync("after a seek");
    await press(tab, viewer.play);
    await wait(250);
    await press(tab, viewer.play);
    // (The rest of a note paused in comes out of silence: the next is measured.)
    await wait(800);
    await sync("after a pause");
    check(
      name,
      "nothing was requested but the page, which reported no error",
      requests.length === 1 && errors.length === 0,
      [...requests.slice(1), ...errors].join("; "),
    );
  } finally {
    await tab.close();
  }

  const sample = await open(viewer, DANCE);
  try {
    await press(sample.tab, viewer.play);
    for (const time of [0, 1.1, 4.3, 7.5, 10.2, 12.9]) {
      await seek(sample.tab, viewer, time);
      await wait(250);
      writeFileSync(
        join(out, `${viewer.name}-dance-${time}s.png`),
        await sample.tab.screenshot({ type: "png" }),
      );
    }
    await seek(sample.tab, viewer, 0);
    const began = Date.now();
    await press(sample.tab, viewer.sound);
    await sample.tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    lines.push(
      `     ${viewer.name}: the three dancers' music was ready ${Date.now() - began} ms after the press`,
    );
    console.log(lines.at(-1));
    await press(sample.tab, viewer.play);
    await wait(600);
    check(
      `${viewer.name}, the three dancers`,
      "their tune sounds as they dance",
      (await peak(sample.tab)) > 0.01 &&
        (await timeOf(sample.tab, viewer)) > 0.3,
    );
    check(
      `${viewer.name}, the three dancers`,
      "nothing was requested but the page, which reported no error",
      sample.requests.length === 1 && sample.errors.length === 0,
      [...sample.requests.slice(1), ...sample.errors].join("; "),
    );
  } finally {
    await sample.tab.close();
  }
}

/** The sample, through its sixteen seconds. */
async function pictures(viewer: Viewer): Promise<void> {
  const { tab } = await open(viewer, BOX);
  try {
    await press(tab, viewer.play);
    for (const time of [0, 0.8, 1.5, 4.6, 9.2, 14.4]) {
      await seek(tab, viewer, time);
      await wait(200);
      writeFileSync(
        join(out, `${viewer.name}-box-${time}s.png`),
        await tab.screenshot({ type: "png" }),
      );
    }
    const began = Date.now();
    await press(tab, viewer.sound);
    await tab.waitForSelector(`${viewer.sound}[data-sound="on"]`);
    lines.push(
      `     ${viewer.name}: the music box was ready ${Date.now() - began} ms after the press`,
    );
    console.log(lines.at(-1));
  } finally {
    await tab.close();
  }
}

try {
  console.log(
    `resources/read would carry ${Buffer.byteLength(JSON.stringify(view))} bytes of view`,
  );
  for (const viewer of VIEWERS) {
    await sounds(viewer);
    await impacts(viewer);
    await dances(viewer);
    await pictures(viewer);
  }
} finally {
  await browser.close();
  server.close();
}
writeFileSync(join(out, "results.txt"), `${lines.join("\n")}\n`);
console.log(
  failures.length
    ? `\n${failures.length} checks failed`
    : `\nall checks passed; pictures and results.txt in ${out}`,
);
if (failures.length > 0) process.exit(1);
