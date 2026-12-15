// Try the playback of a model that moves in a real browser, in both built
// viewers: the plugin's View and the MCP view. For developers: nothing ships
// it. Needs Puppeteer's Chromium, and both viewers built (`yarn build` here
// and in ../shapescript-mcp).
//
//   yarn tsx scripts/verify-playback.ts <output directory> [--gpu]
//
// The sample "Swinging Desk Lamp" in each viewer:
//
//   - it plays as it opens: the time beside the control moves on and the
//     picture changes; Pause stops both, Play starts them again
//   - the time control puts the model at a time in seconds, by its value and
//     by a real drag of the pointer, during which no time passes
//   - at a time the picture is the same however it was reached (a seek away
//     and back), under the default lights and the studio ones (a shadow)
//   - somebody who asked their system for less motion sees it standing at
//     the start, paused, and can play it
//   - the view is the same when it is reset during the playback
//   - the MCP view's Play/Pause keeps its text node through the frames of a
//     playback (WebKit fires no click where what was pressed is replaced
//     before it is let go), and a slow press, Space and Enter each work it
//
// and besides: a model with still repeated shapes beside a moving arm (the
// still ones drawn as instances) moves and comes back the same; a model that
// stands still has no playback row; the plugin's View goes on from where it
// was when its model is built again (wireframe), and unmounts cleanly while
// playing. Any error the page reports fails the run.
//
// A time asked for, in each viewer and by the tools:
//
//   - a result that names a time opens standing there, paused, with the
//     picture a seek to that time gives, and plays on from there
//   - a download picked while the model plays is the model as it stood at
//     the click (the file `shapeScriptToStl` makes at that time), and the
//     model on screen goes on playing; picked at the start, it is the file
//     it always was
//   - `renderShapeScript` with a `time`: the sheet and the viewer still are
//     of that pose, and without one the sheet is the picture it always was
//
// The sample "Marble Run", whose `physics` each page works out for itself:
//
//   - a time has one picture, in whatever order the times are asked for
//   - after a hundred impacts and more, the marbles of a download are where
//     Node has them, so the page and the server worked out the same run
//
// The samples "Brass Robot on a Small World", a `skeleton`, "The Lighthouse
// Keeper's Stairs", whose limbs each page solves for itself (`ik`), "The
// Elephant's Bow", one mesh bent over its bones (`skinned`), "Once Round the
// Apple Tree", three `rig`s walking, "Three Brass Cats Tap-Dance", three
// rigs that `dance`, and "A Twirl in a Ponytail and a Flared Skirt", whose
// hair and skirt `sway`: the same of their pictures, and their bones (and
// every bent vertex) in a download where Node has them.
//
// A script's camera and lights with keys (`stage`), over still tiles, so
// that every change of the picture is theirs: the camera is somewhere else
// at each time, the same in any order and at the loop's end as its start; a
// drag of the view takes it, the time then moves the model and not the
// camera, and Reset gives it back where the script has it at that time; a
// spotlight with keys changes with the time, and under the studio's lights
// is out at every time. And the sample "A Duet in Four Shots" as the
// skeletons above.
//
// Confetti and stars over still tiles (`particles`), the model's only
// motion: the pieces are elsewhere at each time, the same in any order and
// at the loop's end as its start, a download is the tiles alone, and the
// tool's viewer still shows them at its time. And the sample "Three
// Dancers Trade Places" (`formation`, `follow`) as the skeletons above.
//
// Into the directory: a picture of each viewer at 0 and at 1 second, under
// each of the lights, the tool's pictures at 0 and at 1 second, and the
// marbles, the robot, the keeper, the elephant, the rigs, the dancers and
// the twirl at five times each. Exits 1 where something is not as said above.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import puppeteer, { type Page } from "puppeteer";
import { build } from "vite";
import { samples } from "../src/core/samples";
import { shapeScriptToStl } from "../src/export/stl";
import { executeRenderShapeScript } from "../src/render/tool";

const PACKAGE = join(import.meta.dirname, "..");
const VIEW = join(PACKAGE, "..", "shapescript-mcp", "dist", "view.html");
const VUE_VIEW = join(PACKAGE, "dist", "vue.js");
const VUE_STYLE = join(PACKAGE, "dist", "style.css");

const { values: options, positionals } = parseArgs({
  options: { gpu: { type: "boolean", default: false } },
  allowPositionals: true,
});
const out = resolve(positionals[0] ?? "playback-check");
mkdirSync(out, { recursive: true });
for (const built of [VIEW, VUE_VIEW, VUE_STYLE]) statSync(built);

const LAMP = samples.find((sample) => sample.name === "Keyframes")?.args as {
  title: string;
  script: string;
};
const MARBLES = samples.find((sample) => sample.name === "Physics")?.args as {
  title: string;
  script: string;
};
const ROBOT = samples.find((sample) => sample.name === "Skeleton")?.args as {
  title: string;
  script: string;
};
const KEEPER = samples.find((sample) => sample.name === "IK")?.args as {
  title: string;
  script: string;
};
const ELEPHANT = samples.find((sample) => sample.name === "Skinning")?.args as {
  title: string;
  script: string;
};
const RIGS = samples.find((sample) => sample.name === "Rigs")?.args as {
  title: string;
  script: string;
};
const DANCE = samples.find((sample) => sample.name === "Dance")?.args as {
  title: string;
  script: string;
};
const SWAY = samples.find((sample) => sample.name === "Sway")?.args as {
  title: string;
  script: string;
};
const STAGE = samples.find((sample) => sample.name === "Stage")?.args as {
  title: string;
  script: string;
};
/** A still floor of tiles, a camera that moves over it in two shots (a cut
 *  at 2 s) and looks at a tile by name, and a part that moves out of sight,
 *  so the model has a playback: every change of the picture is the
 *  camera's. */
const DIRECTED = {
  title: "A camera that moves over still tiles",
  script: `animate {
    key 0 position 0 -60 0
    key 4 position 0.001 -60 0
    cube { size 0.01 }
}
for x in -2 to 2 {
    for z in -2 to 2 {
        cube {
            position x 0 z
            size 0.9 0.1 0.9
            color (x + 2) / 4 0.5 (z + 2) / 4
        }
    }
}
cube {
    name "post"
    position 0 0.6 0
    size 0.3 1.2 0.3
    color 1 0.8 0.2
}
camera {
    fov 0.3
    key 0 position 0 3 6 target "post"
    key 2 position 5 3 2
    key 2 cut position -4 2 3
    key 4 position 0 3 6
}`,
};
/** The same tiles under a still camera, lit by a spotlight whose colour and
 *  aim have keys. */
const SPOTLIT = {
  title: "A spotlight that changes over still tiles",
  script: `${DIRECTED.script.slice(0, DIRECTED.script.indexOf("camera {"))}camera {
    position 0 4 6
    target 0 0 0
}
light { color 0.15 }
light {
    position 0 4 2
    spread 0.15
    key 0 color 1 0.2 0.2 2 target -1.5 0 -1.5
    key 2 color 0.2 0.4 1 2 target 1.5 0 1.5
    key 3 cut color 0.2 1 0.3 1 target 1.5 0 -1.5
}`,
};
const FORMATION = samples.find((sample) => sample.name === "Formation")
  ?.args as { title: string; script: string };
/** Confetti and stars over the still tiles under a still camera, and
 *  nothing else that moves: the particles are the model's whole motion
 *  (a burst near the end, so the loop's start has pieces in the air), and
 *  every change of the picture is theirs. */
const CONFETTI = {
  title: "Confetti and stars over still tiles",
  script: `${DIRECTED.script.slice(DIRECTED.script.indexOf("for x in"), DIRECTED.script.indexOf("camera {"))}camera {
    position 0 3 6
    target 0 0.8 0
}
particles confetti {
    seed 4
    count 300
    burst 0.5
    burst 3.5
    position 0 3 0
    area 4 0.4 4
    life 3
}
particles stars {
    seed 9
    count 80
    burst 2
    position 0 1 0
    life 2
}`,
};
/** Six still boxes (one run of instances) beside an arm that swings and
 *  carries two more of the same box. */
const MIXED = {
  title: "Still boxes and a swinging arm",
  script: `for i in 1 to 6 {
    cube {
        position i - 3.5 0 0
        size 0.5
    }
}
animate {
    key 0 orientation -0.2
    key 2 orientation 0.2
    cube {
        position 0 1.5 0
        size 0.5
    }
    cube {
        position 0 2.5 0
        size 0.5
    }
}`,
};
const STILL = { title: "A cube", script: "cube { size 2 }" };

const VUE_HOST = `
import { createApp, h, ref } from "vue";
import { PLUGIN_RUNTIME_KEY } from "gui-chat-protocol/vue";
import { View } from ${JSON.stringify(VUE_VIEW.replaceAll("\\", "/"))};
const resultOf = (shape, uuid) => ({
  uuid,
  toolName: "presentShapeScript",
  message: "",
  title: shape.title,
  data: {
    script: shape.script,
    ...(shape.time === undefined ? {} : { time: shape.time }),
  },
});
const selectedResult = ref(resultOf(window.shape, "playback-1"));
let shown = 1;
window.showShape = (shape) => {
  selectedResult.value = resultOf(shape, "playback-" + ++shown);
};
const app = createApp({
  render: () =>
    h(View, {
      selectedResult: selectedResult.value,
      onUpdateResult: (next) => {
        selectedResult.value = next;
      },
    }),
}).provide(PLUGIN_RUNTIME_KEY, {
  locale: ref("en"),
  dispatch: () => Promise.reject(new Error("no host")),
});
app.mount("#app");
window.unmountView = () => app.unmount();
`;

async function bundle(code: string): Promise<string> {
  const name = "virtual:playback-host";
  const made = await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    plugins: [
      {
        name: "verify-playback-entry",
        resolveId: (id) => (id === name ? `\0${id}` : null),
        load: (id) => (id === `\0${name}` ? code : null),
      },
    ],
    build: {
      write: false,
      rolldownOptions: {
        input: name,
        external: ["manifold-3d"],
        // (The synthesizer of `./sound` is imported dynamically.)
        output: { codeSplitting: false },
      },
    },
  });
  const chunks = [made]
    .flat()
    .flatMap((one) => ("output" in one ? one.output : []))
    .filter((one) => one.type === "chunk");
  if (chunks.length !== 1)
    throw new Error(`the bundle is ${chunks.length} modules, not one`);
  return (chunks[0] as { code: string }).code;
}

/** Where each viewer keeps what the checks read and press. */
interface Viewer {
  name: "vue" | "mcp";
  canvas: string;
  row: string;
  play: string;
  time: string;
  label: string;
  studio: string;
  reset: string;
  /** True while the row says the model is playing. */
  playing: string;
  /** The Download menu's button, and its STL item once it is open. */
  menu: string;
  stl: string;
}

/** Keeps what a page hands the browser to save, in place of saving it. */
const KEEP_FILES = `
window.__files = [];
{
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    window.__files.push(blob);
    return make(blob);
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) click.call(this);
  };
}`;
const VIEWERS: Record<Viewer["name"], Viewer> = {
  vue: {
    name: "vue",
    canvas: '[data-testid="shapescript-viewport"] canvas',
    row: '[data-testid="shapescript-playback"]',
    play: '[data-testid="shapescript-play"]',
    time: '[data-testid="shapescript-playback-time"]',
    label: '[data-testid="shapescript-playback-label"]',
    studio: '[data-testid="shapescript-studio-lighting"]',
    reset: '[data-testid="shapescript-reset-camera"]',
    playing: `document.querySelector('[data-testid="shapescript-play"]').title === "Pause"`,
    menu: '[data-testid="shapescript-download-menu"]',
    stl: '[data-testid="shapescript-download-stl"]',
  },
  mcp: {
    name: "mcp",
    canvas: "#stage canvas",
    row: "#playback",
    play: "#play",
    time: "#time",
    label: "#clock",
    studio: "#light",
    reset: "#reset",
    playing: `document.querySelector("#playback").dataset.playing === "true"`,
    menu: "#get",
    stl: '#menu button[data-format="STL"]',
  },
};

const failures: string[] = [];
const lines: string[] = [];
let checks = 0;
function check(viewer: string, what: string, ok: boolean, saw = ""): void {
  checks++;
  const line = `${ok ? "ok  " : "FAIL"} ${viewer}: ${what}${saw ? ` (${saw})` : ""}`;
  lines.push(line);
  console.log(line);
  if (!ok) failures.push(line);
}

const browser = await puppeteer.launch({
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
const vueHost = await bundle(VUE_HOST);
const vueStyle = readFileSync(VUE_STYLE, "utf8");

interface Shape {
  title: string;
  script: string;
  /** The time the tool was asked for: where the viewer opens. */
  time?: number;
}

async function open(
  viewer: Viewer,
  shape: Shape,
  reducedMotion = false,
): Promise<{ tab: Page; errors: string[] }> {
  const tab = await browser.newPage();
  const errors: string[] = [];
  tab.on("pageerror", (error) => errors.push(String(error)));
  tab.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await tab.setViewport({ width: 800, height: 520 });
  await tab.emulateMediaFeatures([
    {
      name: "prefers-reduced-motion",
      value: reducedMotion ? "reduce" : "no-preference",
    },
  ]);
  if (viewer.name === "mcp") {
    // As ChatGPT's bridge hands the view what the tool answered.
    await tab.evaluateOnNewDocument(
      `window.openai = { toolResponseMetadata: { shape: ${JSON.stringify(shape)} } };${KEEP_FILES}`,
    );
    await tab.goto(pathToFileURL(VIEW).href, { waitUntil: "load" });
    await tab.waitForFunction("document.body.dataset.shown !== undefined");
  } else {
    await tab.setContent('<!doctype html><div id="app"></div>');
    await tab.addStyleTag({
      content: `${vueStyle}\nbody { margin: 0; }\n#app { height: 100vh; }`,
    });
    await tab.evaluate(`window.shape = ${JSON.stringify(shape)};${KEEP_FILES}`);
    await tab.addScriptTag({ content: vueHost, type: "module" });
    await tab.waitForFunction(
      `document.querySelector(${JSON.stringify(viewer.canvas)}) !== null`,
    );
  }
  return { tab, errors };
}

const nextFrames = (tab: Page, frames = 3): Promise<unknown> =>
  tab.evaluate(
    `new Promise((done) => {
      let left = ${frames};
      const step = () => (--left > 0 ? requestAnimationFrame(step) : done(null));
      requestAnimationFrame(step);
    })`,
  );

const timeOf = async (tab: Page, viewer: Viewer): Promise<number> =>
  Number(
    await tab.evaluate(
      `document.querySelector(${JSON.stringify(viewer.time)}).value`,
    ),
  );
const labelOf = (tab: Page, viewer: Viewer): Promise<string> =>
  tab.evaluate(
    `document.querySelector(${JSON.stringify(viewer.label)}).textContent.trim()`,
  ) as Promise<string>;
const isPlaying = (tab: Page, viewer: Viewer): Promise<boolean> =>
  tab.evaluate(viewer.playing) as Promise<boolean>;
const hasRow = (tab: Page, viewer: Viewer): Promise<boolean> =>
  tab.evaluate(
    `document.querySelector(${JSON.stringify(viewer.row)}) !== null`,
  ) as Promise<boolean>;

/** The canvas as it is on the screen, once the frames asked for are drawn. */
async function picture(tab: Page, viewer: Viewer): Promise<Buffer> {
  await nextFrames(tab);
  const canvas = await tab.$(viewer.canvas);
  if (!canvas) throw new Error("no canvas");
  return Buffer.from(await canvas.screenshot({ type: "png" }));
}

/** Puts the time control at `seconds`, as a keyboard or a script would. */
const seek = (tab: Page, viewer: Viewer, seconds: number): Promise<unknown> =>
  tab.evaluate(
    `(() => {
      const control = document.querySelector(${JSON.stringify(viewer.time)});
      control.value = String(${seconds});
      control.dispatchEvent(new Event("input", { bubbles: true }));
    })()`,
  );

/** Presses a button as the page's own click does. Not by where it is on the
 *  screen: this page has no icon font, so an icon's name is drawn as words
 *  that lie over the button beside it. */
const press = (tab: Page, selector: string): Promise<unknown> =>
  tab.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

const wait = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

async function lamp(viewer: Viewer): Promise<void> {
  const { tab, errors } = await open(viewer, LAMP);
  const name = viewer.name;
  try {
    check(
      name,
      "a model that moves has a playback row",
      await hasRow(tab, viewer),
    );
    check(name, "it plays as it opens", await isPlaying(tab, viewer));
    check(
      name,
      "its control runs from 0 to its 4 seconds",
      (await tab.evaluate(
        `(() => { const c = document.querySelector(${JSON.stringify(viewer.time)}); return c.min + " " + c.max; })()`,
      )) === "0 4",
    );
    const early = await timeOf(tab, viewer);
    const first = await picture(tab, viewer);
    await wait(400);
    const later = await timeOf(tab, viewer);
    const second = await picture(tab, viewer);
    check(
      name,
      "time passes while it plays",
      later > early && later - early < 2,
      `${early.toFixed(2)} s then ${later.toFixed(2)} s`,
    );
    check(name, "the picture changes while it plays", !first.equals(second));

    await press(tab, viewer.play);
    check(name, "Pause pauses", !(await isPlaying(tab, viewer)));
    const paused = await timeOf(tab, viewer);
    const still = await picture(tab, viewer);
    await wait(300);
    check(
      name,
      "no time passes while paused",
      (await timeOf(tab, viewer)) === paused,
    );
    check(
      name,
      "the picture stays while paused",
      still.equals(await picture(tab, viewer)),
    );

    // A time by its value, and the same picture however it is reached.
    await seek(tab, viewer, 0);
    check(
      name,
      "the control seeks to 0",
      (await labelOf(tab, viewer)) === "0.0 / 4.0 s",
    );
    const start = await picture(tab, viewer);
    writeFileSync(join(out, `${name}-default-0s.png`), start);
    await seek(tab, viewer, 1);
    check(
      name,
      "the control seeks to 1 second",
      (await labelOf(tab, viewer)) === "1.0 / 4.0 s",
    );
    const one = await picture(tab, viewer);
    writeFileSync(join(out, `${name}-default-1s.png`), one);
    check(name, "the lamp stands elsewhere at 1 second", !one.equals(start));
    await seek(tab, viewer, 3.2);
    await seek(tab, viewer, 1);
    check(
      name,
      "the same time is the same picture, reached from elsewhere",
      one.equals(await picture(tab, viewer)),
    );
    await seek(tab, viewer, 4);
    check(
      name,
      "the end of the swing is its start",
      start.equals(await picture(tab, viewer)),
    );

    // The camera: where it was fitted is where a reset puts it, at any time.
    await seek(tab, viewer, 2);
    const two = await picture(tab, viewer);
    await press(tab, viewer.reset);
    check(
      name,
      "resetting the view during the playback leaves it where it was fitted",
      two.equals(await picture(tab, viewer)),
    );

    // The studio lights: the shadow follows the pose.
    await seek(tab, viewer, 0);
    await press(tab, viewer.studio);
    const studioStart = await picture(tab, viewer);
    writeFileSync(join(out, `${name}-studio-0s.png`), studioStart);
    check(
      name,
      "the studio lights are another picture",
      !studioStart.equals(start),
    );
    await seek(tab, viewer, 1);
    const studioOne = await picture(tab, viewer);
    writeFileSync(join(out, `${name}-studio-1s.png`), studioOne);
    check(
      name,
      "under the studio lights the lamp moves too",
      !studioOne.equals(studioStart),
    );
    await seek(tab, viewer, 0);
    check(
      name,
      "and comes back the same, shadow and all",
      studioStart.equals(await picture(tab, viewer)),
    );
    await press(tab, viewer.studio);
    check(
      name,
      "the default lights again are as they were",
      start.equals(await picture(tab, viewer)),
    );

    // A real drag: the model goes where the pointer is, and no time passes
    // while it is held, though the model is playing.
    await press(tab, viewer.play);
    check(name, "Play plays", await isPlaying(tab, viewer));
    const control = await tab.$(viewer.time);
    const box = await control?.boundingBox();
    if (!box) throw new Error("no time control");
    const y = box.y + box.height / 2;
    await tab.mouse.move(box.x + box.width * 0.25, y);
    await tab.mouse.down();
    await tab.mouse.move(box.x + box.width * 0.5, y, { steps: 4 });
    const held = await timeOf(tab, viewer);
    await wait(300);
    const heldLater = await timeOf(tab, viewer);
    check(
      name,
      "a drag puts the time under the pointer",
      Math.abs(held - 2) < 0.25,
      `${held.toFixed(2)} s at the middle`,
    );
    check(name, "no time passes while the control is held", heldLater === held);
    check(name, "it is still playing while held", await isPlaying(tab, viewer));
    await tab.mouse.up();
    await wait(300);
    const released = await timeOf(tab, viewer);
    check(
      name,
      "let go, it plays on from there",
      released > held && released - held < 2,
      `${released.toFixed(2)} s`,
    );

    if (viewer.name === "vue") {
      // The model built again (a wireframe) goes on from where it was.
      await press(tab, viewer.play);
      await seek(tab, viewer, 1.5);
      await press(tab, '[data-testid="shapescript-wireframe"]');
      await nextFrames(tab);
      check(
        name,
        "a model built again stays at its time, paused",
        (await timeOf(tab, viewer)) === 1.5 && !(await isPlaying(tab, viewer)),
      );
      await press(tab, '[data-testid="shapescript-wireframe"]');
      // Another result starts from its own start; a still one has no row.
      await tab.evaluate(`window.showShape(${JSON.stringify(STILL)})`);
      await nextFrames(tab);
      check(
        name,
        "a model that stands still has no playback row",
        !(await hasRow(tab, viewer)),
      );
      await tab.evaluate(`window.showShape(${JSON.stringify(LAMP)})`);
      await nextFrames(tab);
      check(
        name,
        "another result starts from its own start, playing",
        (await hasRow(tab, viewer)) &&
          (await isPlaying(tab, viewer)) &&
          (await timeOf(tab, viewer)) < 1,
      );
      // Unmounted while playing: nothing goes on drawing, and nothing throws.
      await tab.evaluate("window.unmountView()");
      await wait(200);
      check(
        name,
        "unmounted while playing, the view is gone",
        (await tab.evaluate(`document.querySelector("canvas") === null`)) ===
          true,
      );
    }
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

/** The MCP view's Play/Pause under a press that frames pass during. WebKit
 *  fires no click where the text pressed was replaced, and Chromium does, so
 *  what is held to here is the cause: nothing in the button changes until
 *  the model stops or starts. */
async function pressed(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, Play/Pause`;
  const { tab, errors } = await open(viewer, LAMP);
  const button = `document.querySelector(${JSON.stringify(viewer.play)})`;
  /** Watches what is in the button from now on. */
  const watch = (): Promise<unknown> =>
    tab.evaluate(`(() => {
      window.__watched?.observer.disconnect();
      const watched = { button: ${button}, text: ${button}.firstChild, changes: 0 };
      watched.observer = new MutationObserver((all) => {
        watched.changes += all.length;
      });
      watched.observer.observe(watched.button, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      window.__watched = watched;
    })()`);
  const steady = (): Promise<boolean> =>
    tab.evaluate(`(() => {
      const { button, text, changes } = window.__watched;
      return changes === 0 && text !== null &&
        ${button} === button && button.firstChild === text;
    })()`) as Promise<boolean>;
  /** Whether ten frames take the model on. */
  const playsOn = async (): Promise<boolean> => {
    const before = await timeOf(tab, viewer);
    await nextFrames(tab, 10);
    return (await timeOf(tab, viewer)) !== before;
  };
  const stands = async (playing: boolean): Promise<boolean> =>
    (await isPlaying(tab, viewer)) === playing &&
    (await tab.evaluate(`${button}.textContent`)) ===
      (playing ? "Pause" : "Play");
  try {
    await watch();
    check(
      name,
      "the button and its text are the same nodes through playing frames",
      (await playsOn()) && (await steady()),
    );
    const box = await (await tab.$(viewer.play))?.boundingBox();
    if (!box) throw new Error("no play button");
    await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tab.mouse.down();
    await wait(150);
    check(name, "and while it is held down", await steady());
    await tab.mouse.up();
    check(name, "a press of 150 ms pauses", await stands(false));
    check(name, "and no time passes then", !(await playsOn()));
    await tab.mouse.down();
    await wait(150);
    await tab.mouse.up();
    check(name, "another plays on", (await stands(true)) && (await playsOn()));
    await watch();
    check(
      name,
      "its nodes are steady after playing again",
      (await playsOn()) && (await steady()),
    );
    await tab.focus(viewer.play);
    await tab.keyboard.press("Space");
    check(name, "Space pauses", await stands(false));
    await tab.keyboard.press("Enter");
    check(name, "Enter plays", (await stands(true)) && (await playsOn()));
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

async function reduced(viewer: Viewer): Promise<void> {
  const { tab, errors } = await open(viewer, LAMP, true);
  const name = `${viewer.name}, less motion`;
  try {
    check(name, "the playback row is there", await hasRow(tab, viewer));
    check(name, "it opens paused", !(await isPlaying(tab, viewer)));
    const first = await picture(tab, viewer);
    await wait(300);
    check(name, "it stands at the start", (await timeOf(tab, viewer)) === 0);
    check(name, "the picture stays", first.equals(await picture(tab, viewer)));
    await press(tab, viewer.play);
    await wait(300);
    check(
      name,
      "it plays when asked",
      (await isPlaying(tab, viewer)) && (await timeOf(tab, viewer)) > 0,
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

async function others(viewer: Viewer): Promise<void> {
  const name = viewer.name;
  const still = await open(viewer, STILL);
  try {
    check(
      name,
      "a model that stands still opens with no playback row",
      !(await hasRow(still.tab, viewer)),
    );
    const first = await picture(still.tab, viewer);
    await wait(200);
    check(
      name,
      "and its picture stays",
      first.equals(await picture(still.tab, viewer)),
    );
    check(
      name,
      "the page reported no error (still model)",
      still.errors.length === 0,
      still.errors.join("; "),
    );
  } finally {
    await still.tab.close();
  }
  const mixed = await open(viewer, MIXED, true);
  try {
    const { tab } = mixed;
    for (const lights of ["default", "studio"]) {
      if (lights === "studio") await press(tab, viewer.studio);
      const start = await picture(tab, viewer);
      await seek(tab, viewer, 2);
      const end = await picture(tab, viewer);
      writeFileSync(join(out, `${name}-mixed-${lights}-2s.png`), end);
      check(
        name,
        `still instances and a moving arm: the arm moves (${lights} lights)`,
        !end.equals(start),
      );
      await seek(tab, viewer, 0);
      check(
        name,
        `and the whole comes back the same (${lights} lights)`,
        start.equals(await picture(tab, viewer)),
      );
    }
    check(
      name,
      "the page reported no error (mixed model)",
      mixed.errors.length === 0,
      mixed.errors.join("; "),
    );
  } finally {
    await mixed.tab.close();
  }
}

/** A result that names a time: the viewer opens standing there, paused. */
async function opened(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, a time asked for`;
  // The picture a seek to 1 second gives, in a view opened standing still.
  const sought = await open(viewer, LAMP, true);
  let wanted: Buffer;
  try {
    await seek(sought.tab, viewer, 1);
    wanted = await picture(sought.tab, viewer);
  } finally {
    await sought.tab.close();
  }
  const { tab, errors } = await open(viewer, { ...LAMP, time: 1 });
  try {
    check(name, "it opens paused", !(await isPlaying(tab, viewer)));
    check(
      name,
      "at the time asked for",
      (await timeOf(tab, viewer)) === 1 &&
        (await labelOf(tab, viewer)) === "1.0 / 4.0 s",
      await labelOf(tab, viewer),
    );
    check(
      name,
      "with the picture a seek to that time gives",
      wanted.equals(await picture(tab, viewer)),
    );
    await press(tab, viewer.play);
    await wait(300);
    const later = await timeOf(tab, viewer);
    check(
      name,
      "and plays on from there",
      (await isPlaying(tab, viewer)) && later > 1 && later < 3,
      `${later.toFixed(2)} s`,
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

/** True when two binary STLs are the same triangles, to a float's rounding. */
function sameStl(one: Uint8Array, other: Uint8Array): boolean {
  if (one.byteLength !== other.byteLength) return false;
  const a = new DataView(one.buffer, one.byteOffset, one.byteLength);
  const b = new DataView(other.buffer, other.byteOffset, other.byteLength);
  const count = a.getUint32(80, true);
  if (count !== b.getUint32(80, true)) return false;
  for (let triangle = 0; triangle < count; triangle++)
    for (let number = 0; number < 12; number++) {
      const at = 84 + triangle * 50 + number * 4;
      if (Math.abs(a.getFloat32(at, true) - b.getFloat32(at, true)) > 1e-4)
        return false;
    }
  return true;
}

/** Picks STL, and answers the time the control showed at that click and the
 *  file the page made. */
async function pickStl(
  tab: Page,
  viewer: Viewer,
): Promise<{ clicked: number; file: Uint8Array }> {
  await tab.evaluate("window.__files.length = 0");
  await press(tab, viewer.menu);
  await tab.waitForFunction(
    `document.querySelector(${JSON.stringify(viewer.stl)}) !== null`,
  );
  // In one task of the page: the time it shows, and the click.
  const clicked = Number(
    await tab.evaluate(
      `(() => {
        const at = document.querySelector(${JSON.stringify(viewer.time)}).value;
        document.querySelector(${JSON.stringify(viewer.stl)}).click();
        return at;
      })()`,
    ),
  );
  await tab.waitForFunction("window.__files.length > 0");
  // (As base64: an array of a large model's bytes is more than the protocol
  // carries.)
  const file = new Uint8Array(
    Buffer.from(
      (await tab.evaluate(
        `window.__files[0].arrayBuffer().then((buffer) => {
          const bytes = new Uint8Array(buffer);
          let text = "";
          for (let at = 0; at < bytes.length; at += 0x8000)
            text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
          return btoa(text);
        })`,
      )) as string,
      "base64",
    ),
  );
  return { clicked, file };
}

/** The sample "Marble Run", which the page works out for itself: the same
 *  marbles in the same places as here in Node, however a time is reached. */
async function marbles(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, physics`;
  const { tab, errors } = await open(viewer, MARBLES);
  try {
    await wait(400);
    check(
      name,
      "it plays as it opens",
      (await isPlaying(tab, viewer)) && (await timeOf(tab, viewer)) > 0,
    );
    await press(tab, viewer.play);
    const seen = new Map<number, Buffer>();
    for (const time of [0, 2.5, 5, 8.6, 14]) {
      await seek(tab, viewer, time);
      seen.set(time, await picture(tab, viewer));
      writeFileSync(
        join(out, `${viewer.name}-physics-${time}s.png`),
        seen.get(time) as Buffer,
      );
    }
    check(
      name,
      "each time has a picture of its own",
      new Set([...seen.values()].map((png) => png.toString("base64"))).size ===
        seen.size,
    );
    let same = true;
    for (const time of [5, 0, 14, 2.5, 8.6]) {
      await seek(tab, viewer, time);
      same &&= seen.get(time)?.equals(await picture(tab, viewer)) === true;
    }
    check(name, "and the same one in another order", same);
    for (const time of [5, 12.5]) {
      await seek(tab, viewer, time);
      const { clicked, file } = await pickStl(tab, viewer);
      check(
        name,
        `its marbles at ${time} s are where Node has them`,
        sameStl(
          file,
          await shapeScriptToStl(MARBLES.script, { time: clicked }),
        ),
        `at ${clicked} s`,
      );
    }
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

/** A sample with a `skeleton`, at five times with the last of them in a
 *  download: one picture a time in any order, and Node's pose. */
async function bones(
  viewer: Viewer,
  called: string,
  sample: typeof ROBOT,
  times: readonly [number, number, number, number, number],
): Promise<void> {
  const name = `${viewer.name}, ${called}`;
  const [first, second, third, fourth, last] = times;
  const { tab, errors } = await open(viewer, sample);
  try {
    await wait(400);
    check(
      name,
      "it plays as it opens",
      (await isPlaying(tab, viewer)) && (await timeOf(tab, viewer)) > 0,
    );
    await press(tab, viewer.play);
    const seen = new Map<number, Buffer>();
    for (const time of times) {
      await seek(tab, viewer, time);
      seen.set(time, await picture(tab, viewer));
      writeFileSync(
        join(out, `${viewer.name}-${called}-${time}s.png`),
        seen.get(time) as Buffer,
      );
    }
    check(
      name,
      "each time has a picture of its own",
      new Set([...seen.values()].map((png) => png.toString("base64"))).size ===
        seen.size,
    );
    let same = true;
    for (const time of [fourth, first, last, second, third]) {
      await seek(tab, viewer, time);
      same &&= seen.get(time)?.equals(await picture(tab, viewer)) === true;
    }
    check(name, "and the same one in another order", same);
    await seek(tab, viewer, last);
    const { clicked, file } = await pickStl(tab, viewer);
    check(
      name,
      `its bones at ${last} s are where Node has them`,
      sameStl(file, await shapeScriptToStl(sample.script, { time: clicked })),
      `at ${clicked} s`,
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

/** A script's camera and lights with keys (`stage`): the camera goes where
 *  the time says, a drag of the view takes it and Reset gives it back at the
 *  time; the lights change with the time and are out under the studio's. */
async function stage(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, directed camera`;
  const seen = new Map<number, Buffer>();
  {
    const { tab, errors } = await open(viewer, DIRECTED);
    try {
      await wait(300);
      check(name, "it plays as it opens", await isPlaying(tab, viewer));
      await press(tab, viewer.play);
      const times = [0, 1, 1.99, 2, 3] as const;
      for (const time of times) {
        await seek(tab, viewer, time);
        seen.set(time, await picture(tab, viewer));
        writeFileSync(
          join(out, `${viewer.name}-directed-${time}s.png`),
          seen.get(time) as Buffer,
        );
      }
      check(
        name,
        "the still tiles are seen from another place at each time",
        new Set([...seen.values()].map((png) => png.toString("base64")))
          .size === seen.size,
      );
      let same = true;
      for (const time of [3, 0, 2, 1.99, 1]) {
        await seek(tab, viewer, time);
        same &&= seen.get(time)?.equals(await picture(tab, viewer)) === true;
      }
      check(name, "and from the same place in another order", same);
      await seek(tab, viewer, 4);
      check(
        name,
        "the end of the loop is its start",
        seen.get(0)?.equals(await picture(tab, viewer)) === true,
      );

      // The user drags the view: it is theirs through the playback.
      await seek(tab, viewer, 1);
      const canvas = await tab.$(viewer.canvas);
      const box = await canvas?.boundingBox();
      if (!box) throw new Error("no canvas");
      await tab.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await tab.mouse.down();
      await tab.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.45, {
        steps: 6,
      });
      await tab.mouse.up();
      // (The orbit is damped: it glides on after the drag until it stops,
      // the last of it below what asks for a frame, so frames are asked for
      // by moving the time and back until the picture is still.)
      let turned = await picture(tab, viewer);
      for (let tries = 0, still = 0; tries < 80 && still < 3; tries += 1) {
        await seek(tab, viewer, 3);
        await picture(tab, viewer);
        await seek(tab, viewer, 1);
        const now = await picture(tab, viewer);
        still = now.equals(turned) ? still + 1 : 0;
        turned = now;
      }
      check(
        name,
        "a drag turns the view from the script's",
        !turned.equals(seen.get(1) as Buffer),
      );
      // (Not the script's view at 3 s, and the user's own at 1 s again.)
      await seek(tab, viewer, 3);
      const later = await picture(tab, viewer);
      await seek(tab, viewer, 1);
      check(
        name,
        "and the camera stays where the user left it as the time moves",
        !later.equals(seen.get(3) as Buffer) &&
          turned.equals(await picture(tab, viewer)),
      );
      await seek(tab, viewer, 3);
      await press(tab, viewer.reset);
      check(
        name,
        "Reset gives the camera back to the script, where it is at the time",
        seen.get(3)?.equals(await picture(tab, viewer)) === true,
      );
      await seek(tab, viewer, 2);
      check(
        name,
        "and it follows the script again",
        seen.get(2)?.equals(await picture(tab, viewer)) === true,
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
  {
    const called = `${viewer.name}, stage lights`;
    const { tab, errors } = await open(viewer, SPOTLIT);
    try {
      await wait(300);
      await press(tab, viewer.play);
      const lit = new Map<number, Buffer>();
      for (const time of [0, 1, 2.9, 3]) {
        await seek(tab, viewer, time);
        lit.set(time, await picture(tab, viewer));
        writeFileSync(
          join(out, `${viewer.name}-spotlit-${time}s.png`),
          lit.get(time) as Buffer,
        );
      }
      check(
        called,
        "the light changes with the time, and cuts",
        new Set([...lit.values()].map((png) => png.toString("base64"))).size ===
          lit.size,
      );
      let same = true;
      for (const time of [3, 0, 2.9, 1]) {
        await seek(tab, viewer, time);
        same &&= lit.get(time)?.equals(await picture(tab, viewer)) === true;
      }
      check(called, "and is the same at a time in another order", same);
      await press(tab, viewer.studio);
      await wait(300);
      await seek(tab, viewer, 0);
      const studioStart = await picture(tab, viewer);
      await seek(tab, viewer, 3);
      check(
        called,
        "under the studio lights the script's are out, at any time",
        studioStart.equals(await picture(tab, viewer)),
      );
      await press(tab, viewer.studio);
      await wait(300);
      check(
        called,
        "and back under the default lights they are as at the time",
        lit.get(3)?.equals(await picture(tab, viewer)) === true,
      );
      check(
        called,
        "the page reported no error",
        errors.length === 0,
        errors.join("; "),
      );
    } finally {
      await tab.close();
    }
  }
}

/** Particles over still tiles (`particles`): another picture at each time,
 *  the same in any order, the loop's end its start, the model's own STL in
 *  a download, and the tool's viewer still of the time. */
async function particles(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, particles`;
  const { tab, errors } = await open(viewer, CONFETTI);
  try {
    await wait(300);
    check(name, "they play as the model opens", await isPlaying(tab, viewer));
    await press(tab, viewer.play);
    const seen = new Map<number, Buffer>();
    const times = [0, 1, 2.3, 3.6, 5] as const;
    for (const time of times) {
      await seek(tab, viewer, time);
      seen.set(time, await picture(tab, viewer));
      writeFileSync(
        join(out, `${viewer.name}-particles-${time}s.png`),
        seen.get(time) as Buffer,
      );
    }
    check(
      name,
      "the pieces are elsewhere at each time over the still tiles",
      new Set([...seen.values()].map((png) => png.toString("base64"))).size ===
        seen.size,
    );
    let same = true;
    for (const time of [3.6, 0, 5, 1, 2.3]) {
      await seek(tab, viewer, time);
      same &&= seen.get(time)?.equals(await picture(tab, viewer)) === true;
    }
    check(name, "and the same at a time in another order", same);
    await seek(tab, viewer, 6.5);
    check(
      name,
      "the end of the loop is its start",
      seen.get(0)?.equals(await picture(tab, viewer)) === true,
    );
    await seek(tab, viewer, 2.3);
    const { clicked, file } = await pickStl(tab, viewer);
    check(
      name,
      "a download is the tiles alone, as Node makes it",
      sameStl(file, await shapeScriptToStl(CONFETTI.script, { time: clicked })),
      `at ${clicked} s`,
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

/** A download picked while the model plays: the model as it stood then. */
async function downloads(viewer: Viewer): Promise<void> {
  const name = `${viewer.name}, download`;
  const { tab, errors } = await open(viewer, LAMP);
  const pick = () => pickStl(tab, viewer);
  try {
    const first = await shapeScriptToStl(LAMP.script);
    await wait(500);
    const { clicked, file } = await pick();
    check(
      name,
      "it was playing when the format was picked",
      clicked > 0 && clicked < 4,
      `${clicked.toFixed(3)} s`,
    );
    check(
      name,
      "the file is the model as it stood at the click",
      sameStl(file, await shapeScriptToStl(LAMP.script, { time: clicked })),
    );
    check(name, "which is not its first pose", !sameStl(file, first));
    await wait(200);
    check(
      name,
      "and the model on screen went on playing",
      (await isPlaying(tab, viewer)) && (await timeOf(tab, viewer)) !== clicked,
    );
    // Standing at the start: the file every download was before.
    await press(tab, viewer.play);
    await seek(tab, viewer, 0);
    const atStart = await pick();
    check(
      name,
      "picked at the start, it is the file it always was",
      atStart.clicked === 0 && sameStl(atStart.file, first),
    );
    check(
      name,
      "the model on screen stays where it stood",
      (await timeOf(tab, viewer)) === 0 && !(await isPlaying(tab, viewer)),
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

/** `renderShapeScript` as a host calls it, with a `time` and without. */
async function tools(): Promise<void> {
  const name = "renderShapeScript";
  const saved: string[] = [];
  const render = async (
    args: Record<string, unknown>,
  ): Promise<{ png: string; message: string; quality?: string }> => {
    const result = await executeRenderShapeScript(
      {
        readShape: () => Promise.reject(new Error("no files")),
        saveImage: (base64) => {
          saved.push(base64);
          return Promise.resolve(`picture ${saved.length}`);
        },
      },
      { script: LAMP.script, ...args },
    );
    return {
      png: saved[saved.length - 1] ?? "",
      message: result.message,
      ...(result.quality ? { quality: result.quality } : {}),
    };
  };
  const keep = (file: string, png: string): void =>
    writeFileSync(join(out, file), Buffer.from(png, "base64"));

  const plain = await render({});
  const sheetStart = await render({ time: 0 });
  const sheetOne = await render({ time: 1 });
  keep("tool-sheet-0s.png", sheetStart.png);
  keep("tool-sheet-1s.png", sheetOne.png);
  check(
    name,
    "the sheet without a time is the sheet at time 0",
    plain.png !== "" && plain.png === sheetStart.png,
  );
  check(name, "and says nothing of a pose", !/Posed/.test(plain.message));
  check(name, "the sheet at 1 second is another", sheetOne.png !== plain.png);
  check(
    name,
    "and says its pose",
    sheetOne.message.includes("Posed at 1 s of 4 s."),
  );

  const stillStart = await render({ quality: "viewer", time: 0 });
  const stillOne = await render({ quality: "viewer", time: 1 });
  const stillEnd = await render({ quality: "viewer", time: 4 });
  keep("tool-still-0s.png", stillStart.png);
  keep("tool-still-1s.png", stillOne.png);
  check(
    name,
    "the viewer still is drawn (no fallback to the sheet)",
    stillOne.quality === "viewer",
    stillOne.message.split("\n")[0],
  );
  check(
    name,
    "the still at 1 second is another than at 0",
    stillOne.png !== stillStart.png,
  );
  check(
    name,
    "the still at the end of the swing is the still at its start",
    stillEnd.png === stillStart.png,
  );
  check(
    name,
    "the still says its pose, with the report",
    /\nPosed at 1 s of 4 s\.\nSize /.test(stillOne.message),
  );

  const confetti = async (time: number) => {
    const still = await render({
      script: CONFETTI.script,
      quality: "viewer",
      time,
    });
    keep(`tool-particles-${time}s.png`, still.png);
    return still;
  };
  const [early, late, end] = [
    await confetti(1),
    await confetti(2.3),
    await confetti(6.5),
  ];
  check(
    name,
    "a viewer still of particles is drawn, and is another at another time",
    early.quality === "viewer" && early.png !== late.png,
  );
  check(
    name,
    "and at the loop's end is the one at its start",
    end.png === (await confetti(0)).png,
  );
}

try {
  for (const viewer of [VIEWERS.vue, VIEWERS.mcp]) {
    await lamp(viewer);
    if (viewer.name === "mcp") await pressed(viewer);
    await reduced(viewer);
    await others(viewer);
    await opened(viewer);
    await downloads(viewer);
    await marbles(viewer);
    await bones(viewer, "skeleton", ROBOT, [0, 0.3, 0.8, 3.3, 5.75]);
    await bones(viewer, "ik", KEEPER, [0, 1.1, 3.8, 6.2, 8.25]);
    await bones(viewer, "skinning", ELEPHANT, [0, 1.1, 2.1, 5.9, 4]);
    await bones(viewer, "rigs", RIGS, [0, 2.3, 7, 11.6, 5.15]);
    await bones(viewer, "dance", DANCE, [0, 3.4, 7.6, 12.9, 4.45]);
    await bones(viewer, "sway", SWAY, [0, 6.75, 13.5, 8.6, 15.2]);
    await stage(viewer);
    await bones(viewer, "stage", STAGE, [0, 3, 5.7, 7.6, 11.3]);
    await particles(viewer);
    await bones(viewer, "formation", FORMATION, [0, 3, 8.4, 12.9, 10.3]);
  }
  await tools();
} finally {
  await browser.close();
}
writeFileSync(join(out, "results.txt"), `${lines.join("\n")}\n`);
console.log(
  `\n${checks - failures.length} of ${checks} checks passed; pictures and results.txt in ${out}`,
);
if (failures.length > 0) process.exit(1);
