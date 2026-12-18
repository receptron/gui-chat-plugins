// A ShapeScript model shown inside an assistant's conversation: the view of
// the MCP server's present tool (MCP Apps). The host — ChatGPT, Claude — shows
// this page in a frame and hands it what the tool was asked and what it
// answered; the script in it is built again here, by the same engine that
// checked it on the server, and drawn.
//
// The same page is a shared model's own page (@gui-chat-plugin/mcp-site): the server
// writes the model into it, and it then speaks to no host — it shows the
// model, whose it is, and what its maker may do with it.
// (Not its `app-with-deps`: that is one file with the whole of its libraries in
// it, zod's every language too, and a bundler can leave none of it out. This
// one imports them, from the dev dependencies, and only what is used is kept.)
import { App } from "@modelcontextprotocol/ext-apps";
import {
  GLB_EXTENSION,
  GLB_MIME_TYPE,
  STL_EXTENSION,
  STL_MIME_TYPE,
  USDZ_EXTENSION,
  USDZ_MIME_TYPE,
  playbackLabel,
  shapeScriptToGlb,
  shapeScriptToStl,
  readViewpoint,
  shapeScriptToUsdz,
  summarizeShapeReport,
  captionsAt,
  shapeScriptToVtt,
  VTT_EXTENSION,
  VTT_MIME_TYPE,
  type JingleScore,
  type ModelPlayback,
  type ScriptDialogue,
  type VrmLibrary,
} from "@gui-chat-plugin/shapescript";
import {
  createModelSound,
  hasModelSound,
} from "@gui-chat-plugin/shapescript/sound";
import { loadVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";
import { ANI_AVATAR, ANI_CREDITS_URL, isAvatarRef } from "../ani";
import { texturesIn } from "../textures";
import { aniFilesOf, avatarCreditLine, createAniLoader } from "./ani";
import { sameDrawing, type Shape } from "./shape";
import { makeStage, type Stage } from "./stage";

/** A shared model, as the server writes it into its page. */
type Page = Shape & {
  id: string;
  listed: boolean;
  author: { id: string; handle: string | null; name: string };
  authorPath: string | null;
  license: { name: string; url: string };
};
const pageIn = (): Page | null => {
  try {
    const kept = JSON.parse(
      document.getElementById("shared")?.textContent ?? "",
    ) as Page;
    return typeof kept.script === "string" && typeof kept.id === "string"
      ? kept
      : null;
  } catch {
    return null;
  }
};
/** The shared model this page is of; null inside an assistant's conversation. */
const page = pageIn();

const bar = document.getElementById("bar") as HTMLElement;
const notice = document.getElementById("notice") as HTMLElement;
const holder = document.getElementById("stage") as HTMLElement;
const app = new App(
  { name: "shapescript-view", version: "0.18.0" },
  {},
  { autoResize: true },
);

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  id = "",
  words = "",
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (id) made.id = id;
  // (Always as text: a title and a script are what a model wrote.)
  if (words) made.textContent = words;
  return made;
}

let stage: Stage | undefined;
let shown: Shape | undefined;
/** True under the studio lights: opt-in, and kept from model to model. */
let studio = false;
/** The avatars' and motions' files, fetched when a script first asks. */
const ani = createAniLoader((files) => loadVrmLibrary(files));
/** Counts the models asked for: a load that finishes for an earlier one is
 *  not drawn over a later. */
let asking = 0;
/** True when the avatar's files could not be had: told again, the same model
 *  is tried again. */
let unfetched = false;
/** True for a model with an avatar, which no export can write. */
let avatar = false;

/** Words in place of a model: while waiting, and when there is none to show. */
function say(words: string): void {
  document.getElementById("message")?.remove();
  holder.append(el("div", "message", words));
}

function tell(words: string, bad = false): void {
  notice.hidden = words === "";
  notice.textContent = words;
  notice.classList.toggle("bad", bad);
}

/** How tall the view is: what the host gives it, or a height of its own where
 *  the host lets it choose. */
function fit(): void {
  const context = app.getHostContext();
  const room = context?.containerDimensions as
    { height?: number; maxHeight?: number } | undefined;
  const full = context?.displayMode === "fullscreen";
  const height =
    room?.height ??
    (full ? window.innerHeight : Math.min(480, room?.maxHeight ?? 480));
  document.documentElement.style.setProperty(
    "--view-height",
    `${Math.max(280, height)}px`,
  );
  const theme =
    context?.theme ??
    (window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light");
  document.documentElement.dataset.theme = theme;
  // A model shown before the host said what it offers (from ChatGPT's bridge,
  // ahead of the handshake) has no full-screen button yet: the bar is made
  // again, the model is not.
  const offered = Boolean(
    context?.availableDisplayModes?.includes("fullscreen"),
  );
  if (shown && offered !== Boolean(document.getElementById("full")))
    headline(shown, summaryShown);
}

const slug = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "model";

function base64(bytes: Uint8Array): string {
  let binary = "";
  // In pieces: one call with every byte as an argument overflows the stack.
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

/** Hands a file to the user: through the host where it offers that (a frame
 *  may not be let to download by itself), and as a link pressed otherwise. */
async function give(
  bytes: Uint8Array<ArrayBuffer>,
  name: string,
  mimeType: string,
): Promise<void> {
  if (app.getHostCapabilities()?.downloadFile) {
    const answered = await app
      .downloadFile({
        contents: [
          {
            type: "resource",
            resource: {
              uri: `file:///${name}`,
              mimeType,
              blob: base64(bytes),
            },
          },
        ],
      })
      .catch(() => ({ isError: true }));
    if (!answered.isError) return;
  }
  const address = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = el("a");
  link.href = address;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(address), 10_000);
}

const FORMATS = [
  {
    label: "USDZ",
    note: "AR on iPhone and iPad",
    extension: USDZ_EXTENSION,
    mimeType: USDZ_MIME_TYPE,
    make: shapeScriptToUsdz,
  },
  {
    label: "GLB",
    note: "the web and game engines",
    extension: GLB_EXTENSION,
    mimeType: GLB_MIME_TYPE,
    make: shapeScriptToGlb,
  },
  {
    label: "STL",
    note: "geometry only, as displayed",
    extension: STL_EXTENSION,
    mimeType: STL_MIME_TYPE,
    make: shapeScriptToStl,
  },
  // Offered only for a model that moves: the file plays its whole motion.
  {
    label: "USDZ (animated)",
    note: "with the whole motion, to play",
    extension: USDZ_EXTENSION,
    mimeType: USDZ_MIME_TYPE,
    make: shapeScriptToUsdz,
    animated: true,
  },
  {
    label: "GLB (animated)",
    note: "with the whole motion, to play",
    extension: GLB_EXTENSION,
    mimeType: GLB_MIME_TYPE,
    make: shapeScriptToGlb,
    animated: true,
  },
  // Offered only for a model that speaks (a `dialogue`): its lines' captions.
  {
    label: "Captions (WebVTT)",
    note: "the lines, for a video player",
    extension: VTT_EXTENSION,
    mimeType: VTT_MIME_TYPE,
    make: shapeScriptToVtt,
    captions: true,
  },
] as const;

/** True when the model shown has surfaces: an STL holds nothing else. */
let surfaced = true;
/** The playback of the model shown, where it moves: what a download reads
 *  the time of. */
let playing: ModelPlayback | null = null;
/** What the model shown says, where it speaks (a `dialogue`). */
let speaking: ScriptDialogue | undefined;

function downloads(shape: Shape, button: HTMLButtonElement): void {
  const open = document.getElementById("menu");
  if (open) return open.remove();
  const menu = el("div", "menu");
  for (const format of FORMATS) {
    // A model that stands still is offered what it always was.
    if ("animated" in format && !playing) continue;
    if ("captions" in format && !speaking) continue;
    const item = el("button", "", format.label);
    item.type = "button";
    item.dataset.format = format.label;
    // Lines alone make an STL or a USDZ with nothing in it (both hold
    // surfaces only): not offered, and said why. A GLB holds lines.
    const empty =
      !("captions" in format) &&
      format.extension !== GLB_EXTENSION &&
      !surfaced;
    item.disabled = empty;
    item.append(
      el("small", "", empty ? "this model has no surfaces" : format.note),
    );
    item.onclick = async () => {
      // First, and never after an await: the time of the click. A model
      // that moves is downloaded as it stood then, from a model of its own
      // built from the script; the one on screen goes on playing.
      const time = playing?.time;
      menu.remove();
      button.disabled = true;
      // The file is made from the script, as the model on screen was: with
      // the pictures the server sent for it, so a character's head is
      // written with the picture it is drawn with (a GLB keeps it).
      // They go in this conversion's own options: nothing global is set, so
      // one model's pictures never reach the next one's file.
      // (shape.textures is already decoded, by shapeIn: decoding it again
      // finds no encoded pictures in it and writes a file with no images.)
      const textures = shape.textures ?? {};
      try {
        // (A model that stands still is asked for as it always was.)
        // An "(animated)" item's file stands the same way, and plays the
        // whole motion as well.
        const bytes = await (time === undefined
          ? format.make(shape.script, { textures })
          : "animated" in format
            ? format.make(shape.script, { time, animation: true, textures })
            : format.make(shape.script, { time, textures }));
        await give(
          bytes,
          `${slug(shape.title)}${format.extension}`,
          format.mimeType,
        );
      } catch (error) {
        tell(
          `The ${format.label} could not be made: ${error instanceof Error ? error.message : String(error)}`,
          true,
        );
      } finally {
        button.disabled = false;
      }
    };
    menu.append(item);
  }
  button.after(menu);
}

/** The model's own source over the model, as text: what was drawn is this and
 *  nothing else, and it is a way to take the model elsewhere. */
function source(shape: Shape, button: HTMLButtonElement): void {
  const open = document.getElementById("source");
  if (open) {
    open.remove();
    button.textContent = "Source";
    return;
  }
  const panel = el("div", "source");
  const top = el("div");
  const copy = el("button", "copy", "Copy");
  copy.type = "button";
  copy.onclick = () =>
    void navigator.clipboard
      .writeText(shape.script)
      .then(() => "Copied")
      // (A frame may not be let to write there: the text can still be selected.)
      .catch(() => "Select the text to copy it")
      .then((words) => {
        copy.textContent = words;
      });
  top.append(copy);
  panel.append(top, el("pre", "", shape.script));
  holder.append(panel);
  button.textContent = "Hide source";
}

/** The summary beside the title of the model shown. */
let summaryShown = "";

function headline(shape: Shape, summary: string): void {
  summaryShown = summary;
  const buttons = el("div", "buttons");
  const see = el("button", "see", "Source");
  see.type = "button";
  see.onclick = () => source(shape, see);
  const get = el("button", "get", "Download");
  get.type = "button";
  get.onclick = () => downloads(shape, get);
  const again = el("button", "reset", "Reset view");
  again.type = "button";
  // Where the model was first seen from: where its host said, or fitted.
  again.onclick = () => stage?.reset();
  // The studio lights, to compare with the default ones: display only, the
  // model and the downloads are the same under either.
  const light = el("button", "light", "Studio light");
  light.type = "button";
  light.setAttribute("aria-pressed", String(studio));
  light.onclick = () => {
    if (!stage) return;
    try {
      stage.light(studio ? "default" : "studio");
      studio = !studio;
    } catch (error) {
      studio = false;
      tell(
        `The studio lights could not be made here: ${error instanceof Error ? error.message : String(error)}`,
        true,
      );
    }
    light.setAttribute("aria-pressed", String(studio));
  };
  buttons.append(see, ...(avatar ? [] : [get]), again, light);
  // A model that is shared has a page of its own: the way there, from a
  // conversation.
  const address = page ? undefined : shape.url;
  if (address) {
    const to = el("button", "open", "Open its page");
    to.type = "button";
    to.onclick = () =>
      void app
        .openLink({ url: address })
        .then((answered) => {
          if (answered.isError) throw new Error("refused");
        })
        .catch(() => window.open(address, "_blank", "noopener"));
    buttons.append(to);
  }
  const modes = app.getHostContext()?.availableDisplayModes;
  if (modes?.includes("fullscreen")) {
    const full = el("button", "full", "Full screen");
    full.type = "button";
    full.onclick = () =>
      void app
        .requestDisplayMode({
          mode:
            app.getHostContext()?.displayMode === "fullscreen"
              ? "inline"
              : "fullscreen",
        })
        .catch(() => undefined);
    buttons.append(full);
  }
  bar.replaceChildren(
    el("span", "title", shape.title),
    el("span", "summary", summary),
    buttons,
  );
}

/** Stops the row under the model being told of a playback that is gone. */
let unheard: (() => void) | undefined;

/** The music of a model with a `jingle`: silent until its button is pressed,
 *  and again for the next model. */
const sound = createModelSound({
  onChange() {
    const button = document.getElementById("sound");
    if (button) soundSaid(button);
    if (sound.state === "failed")
      tell(`The sound could not be played here: ${sound.problem}`, true);
  },
  onVoiced: () => revoice(),
});

/** Builds the model again with the speech made for it, so its mouth follows,
 *  with the sound left on. */
function revoice(): void {
  if (!stage || !shown) return;
  try {
    const files = aniFilesOf(shown.script);
    stage.voice(sound.voiced);
    const drawn = stage.draw(
      shown.script,
      shown.camera,
      shown.time,
      files.size ? (ani.held(files) ?? undefined) : undefined,
      true,
    );
    transport(drawn.playback, drawn.jingle, drawn.dialogue, true);
  } catch (error) {
    failed(shown, error);
  }
}
const soundSaid = (button: HTMLElement): void => {
  const { state } = sound;
  const on = state === "on" || state === "preparing";
  const made = sound.progress;
  button.textContent = made
    ? `Speech ${made.done + 1}/${made.total}…`
    : state === "preparing"
      ? "Sound…"
      : "Sound";
  button.title = on ? "Turn the sound off" : "Turn the sound on";
  button.setAttribute("aria-pressed", String(on));
  button.dataset.sound = state;
  // What the device's own voice does for a `speech device` dialogue, while
  // the sound is on: which voice says the lines, or why none does.
  const note = document.getElementById("speech");
  if (note) {
    const words = on ? sound.speech : "";
    note.hidden = words === "";
    if (note.textContent !== words) note.textContent = words;
  }
};

/** The captions over the model at the time it stands at: a function of the
 *  time alone, so a seek shows the right ones at once. */
function captionsSaid(
  box: HTMLElement,
  dialogue: ScriptDialogue,
  time: number,
): void {
  const words = captionsAt(dialogue, time)
    .map(({ speaker, text }) => `${speaker}\u0000${text}`)
    .join("\u0001");
  if (box.dataset.said === words) return;
  box.dataset.said = words;
  box.replaceChildren(
    ...captionsAt(dialogue, time).map(({ speaker, text }) => {
      const line = el("p", "");
      line.append(el("span", "", speaker), text);
      return line;
    }),
  );
}
window.addEventListener("pagehide", (event) => {
  // (A page kept to come back to is only silent: it can be turned on again.)
  if (event.persisted) sound.turnOff();
  else sound.dispose();
});

/** Under a model that moves: play or pause, and the time in seconds, to
 *  drag, and its music's button where it has music. No row for a model that
 *  stands still (`playback` null). */
function transport(
  playback: ModelPlayback | null,
  jingle?: JingleScore,
  dialogue?: ScriptDialogue,
  keepSound = false,
): void {
  if (!keepSound) sound.turnOff();
  sound.attach(playback, jingle, dialogue);
  playing = playback;
  speaking = playback ? dialogue : undefined;
  unheard?.();
  unheard = undefined;
  document.getElementById("playback")?.remove();
  document.getElementById("captions")?.remove();
  document.getElementById("speech")?.remove();
  if (!playback) return;
  const row = el("div", "playback");
  const play = el("button", "play");
  play.type = "button";
  play.onclick = () => (playback.playing ? playback.pause() : playback.play());
  const time = el("input", "time");
  time.type = "range";
  time.min = "0";
  time.max = String(playback.duration);
  time.step = "any";
  time.setAttribute("aria-label", "Time (seconds)");
  time.oninput = () => playback.seek(Number(time.value));
  // While the time is dragged it does not pass, so the model stays under the
  // pointer; let go, a model that was playing goes on from there.
  time.onpointerdown = () => playback.hold(true);
  time.onpointerup =
    time.onpointercancel =
    time.onchange =
    time.onblur =
      () => playback.hold(false);
  const clock = el("span", "clock");
  let saidPlaying: boolean | undefined;
  const told = (): void => {
    const words = playbackLabel(playback.time, playback.duration);
    // Only when it stops or starts, not every frame: WebKit fires no click
    // where the text pressed was replaced before the press was let go.
    if (saidPlaying !== playback.playing) {
      saidPlaying = playback.playing;
      play.textContent = saidPlaying ? "Pause" : "Play";
      row.dataset.playing = String(saidPlaying);
    }
    time.value = String(playback.time);
    time.setAttribute("aria-valuetext", words);
    clock.textContent = words;
  };
  // Over the bottom of the model, what it says at its time.
  const lines = dialogue ? el("div", "captions") : undefined;
  if (lines && dialogue) {
    lines.setAttribute("role", "status");
    lines.setAttribute("aria-live", "polite");
    lines.setAttribute("aria-label", "Captions");
    holder.append(lines);
  }
  const both = (): void => {
    told();
    if (lines && dialogue) captionsSaid(lines, dialogue, playback.time);
  };
  both();
  unheard = playback.listen(both);
  row.append(play, time, clock);
  if (hasModelSound(jingle, dialogue)) {
    const button = el("button", "sound");
    button.type = "button";
    soundSaid(button);
    // (In the press itself: a browser lets a page sound only from one.)
    button.onclick = () => {
      if (button.getAttribute("aria-pressed") === "true") sound.turnOff();
      else void sound.turnOn();
    };
    row.append(button);
  }
  holder.after(row);
  if (dialogue?.speech === "device") {
    const note = el("div", "speech");
    note.hidden = true;
    row.after(note);
  }
  const button = document.getElementById("sound");
  if (button) soundSaid(button);
}

/** A link out of the view: through the host, inside a conversation. */
function outward(words: string, address: string): HTMLAnchorElement {
  const link = el("a", "", words);
  link.href = address;
  link.target = "_blank";
  link.rel = "noopener";
  if (!page)
    link.onclick = (event) => {
      event.preventDefault();
      void app
        .openLink({ url: address })
        .then((answered) => {
          if (answered.isError) throw new Error("refused");
        })
        .catch(() => window.open(address, "_blank", "noopener"));
    };
  return link;
}

/** Under a model with an avatar or a motion: whose each library avatar is, and
 *  Ani's and the motions' credits. */
function credit(files: ReadonlySet<string>): void {
  document.getElementById("credit")?.remove();
  const avatars = [...files].filter(isAvatarRef);
  const hers = files.has(ANI_AVATAR);
  const moved = [...files].some((file) => file.endsWith(".vrma"));
  if (!avatars.length && !hers && !moved) return;
  const line = el("div", "credit");
  avatars.forEach((ref, at) => {
    const { words, rest, url } = avatarCreditLine(ref, ani.creditOf(ref));
    line.append(at ? "; " : "", outward(words, url), rest);
  });
  if (hers || moved) {
    const whose = [
      ...(hers ? ["Ani"] : []),
      ...(moved
        ? ["motion data from mocap.cs.cmu.edu (CMU Graphics Lab)"]
        : []),
    ];
    line.append(
      `${avatars.length ? "; " : ""}${whose.join(" · ")} · `,
      outward("Credits", ANI_CREDITS_URL),
    );
  }
  holder.after(line);
}

/** Takes down what is shown: it is not the model now asked for. */
function takeDown(): void {
  transport(null);
  stage?.dispose();
  stage = undefined;
  delete document.body.dataset.shown;
}

/** No model to show: said, with the source still to be read. What was drawn
 *  before goes: it is not the model the title, the source and the downloads
 *  are now of. */
function failed(shape: Shape, error: unknown): void {
  document.getElementById("message")?.remove();
  document.getElementById("credit")?.remove();
  takeDown();
  headline(shape, "");
  tell(
    `The model could not be drawn here: ${error instanceof Error ? error.message : String(error)}`,
    true,
  );
}

/** A model that needs the avatar's files: drawn when they are here. */
function fetchAndPut(shape: Shape, files: ReadonlySet<string>): void {
  const mine = asking;
  takeDown();
  headline(shape, "");
  tell("");
  say(files.has(ANI_AVATAR) ? "Loading Ani…" : "Loading the avatar…");
  void ani.load(files).then(
    (library) => {
      if (mine === asking && shown) put(shown, files, library);
    },
    (error: unknown) => {
      if (mine !== asking || !shown) return;
      unfetched = true;
      failed(shown, error);
      const again = el("button", "retry", "Try again");
      again.type = "button";
      again.onclick = () => {
        if (shown) show(shown);
      };
      notice.append(" ", again);
    },
  );
}

/** Draws `shape` with what it needs in hand. */
function put(
  shape: Shape,
  files: ReadonlySet<string>,
  vrm: VrmLibrary | undefined,
): void {
  document.getElementById("message")?.remove();
  try {
    if (!stage) {
      stage = makeStage(holder);
      // A stage made again (the last one could not draw) is lit as the last.
      try {
        if (studio) stage.light("studio");
      } catch {
        studio = false;
      }
    }
    stage.supply(shape.textures);
    stage.voice(sound.voiced);
    const drawn = stage.draw(shape.script, shape.camera, shape.time, vrm);
    surfaced = drawn.report.triangles > 0;
    headline(shape, summarizeShapeReport(drawn.report));
    credit(files);
    transport(drawn.playback, drawn.jingle, drawn.dialogue);
    tell(
      [
        ...drawn.report.warnings,
        ...(drawn.skipped.length
          ? [`Not drawn: ${drawn.skipped.join("; ")}`]
          : []),
      ].join("\n"),
    );
    document.body.dataset.shown = shape.title;
  } catch (error) {
    // No WebGL here, or a script the server took and this engine does not.
    failed(shape, error);
  }
}

function show(shape: Shape): void {
  // The same model told twice (what was asked, then what was answered) is
  // built once. The same by what is drawn: a model sent again with other
  // pictures under the same names, or to be seen from another place, is not.
  if (!unfetched && shown && sameDrawing(shown, shape)) {
    // (The same model, now shared: only its bar changes.)
    if (shown.url !== shape.url) {
      shown = shape;
      headline(shape, summaryShown);
    }
    return;
  }
  shown = shape;
  asking++;
  unfetched = false;
  document.getElementById("message")?.remove();
  document.getElementById("source")?.remove();
  document.getElementById("menu")?.remove();
  document.getElementById("credit")?.remove();
  let files: ReadonlySet<string>;
  try {
    files = aniFilesOf(shape.script);
  } catch (error) {
    failed(shape, error);
    return;
  }
  avatar = files.size > 0;
  if (files.size === 0) return put(shape, files, undefined);
  const library = ani.held(files);
  if (library) put(shape, files, library);
  else fetchAndPut(shape, files);
}

const shapeIn = (value: unknown): Shape | null => {
  const shape = (value ?? {}) as Partial<Shape>;
  const camera = readViewpoint(shape.camera);
  const textures = texturesIn(shape.textures);
  return typeof shape.script === "string" && shape.script.trim() !== ""
    ? {
        script: shape.script,
        title:
          typeof shape.title === "string" && shape.title.trim()
            ? shape.title
            : "3D model",
        ...(typeof shape.url === "string" && /^https?:\/\//.test(shape.url)
          ? { url: shape.url }
          : {}),
        ...(camera ? { camera } : {}),
        ...(textures ? { textures } : {}),
        ...(typeof shape.time === "number" &&
        Number.isFinite(shape.time) &&
        shape.time >= 0
          ? { time: shape.time }
          : {}),
      }
    : null;
};

// ChatGPT also keeps what the tool was asked, and what it answered for the
// view alone, on a bridge of its own, which may fill after the standard
// messages came or in place of them.
type Bridge = {
  toolInput?: unknown;
  toolResponseMetadata?: { shape?: unknown } | null;
};
const bridge = (): Bridge | undefined =>
  (window as unknown as { openai?: Bridge }).openai;

/** What was asked for and not yet answered. Not drawn until the answer says
 *  the script builds: a refused script is not shown as if it had been. */
let asked: Shape | null = null;

app.addEventListener("toolinput", (params) => {
  asked = shapeIn(params.arguments);
  if (!shown) say("Building the model…");
});
app.addEventListener("toolresult", (result) => {
  if (result.isError) {
    asked = null;
    if (!shown) say("The model was not shown: its script does not build.");
    return;
  }
  const meta = (result._meta ?? {}) as { shape?: unknown };
  const shape =
    shapeIn(meta.shape) ??
    shapeIn(bridge()?.toolResponseMetadata?.shape) ??
    asked;
  if (shape) show(shape);
});
app.addEventListener("toolcancelled", () => {
  asked = null;
  if (!shown) say("The model was not shown.");
});
// (Only what was answered for the view: what was asked is not yet known to
// build.)
window.addEventListener("openai:set_globals", () => void fromBridge());
// The host is taking the view away: what it held on the graphics card goes.
app.onteardown = () => {
  // (Nothing on its way is drawn now.)
  asking++;
  transport(null);
  sound.dispose();
  stage?.dispose();
  stage = undefined;
  // After the models drawn from it.
  ani.dispose();
  return {};
};
app.addEventListener("hostcontextchanged", fit);
window.addEventListener("resize", fit);

/** Shows what ChatGPT's bridge already holds of the answer, if anything. */
const fromBridge = (): boolean => {
  const shape = shapeIn(bridge()?.toolResponseMetadata?.shape);
  if (shape) show(shape);
  return shape !== null;
};

/** Asks this site something as its own page does, and reads the answer. */
async function asks(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ ok: boolean; said: Record<string, unknown> }> {
  const answered = await fetch(path, {
    method,
    credentials: "same-origin",
    ...(body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  const said = ((await answered.json().catch(() => null)) ?? {}) as Record<
    string,
    unknown
  >;
  return { ok: answered.ok, said };
}

/** Under a shared model: whose it is and under what, a way to say it should
 *  not be here, and — for its maker, signed in — what they may do with it. */
function foot(of: Page): void {
  const line = el("div", "foot");
  const link = (words: string, to: string, outside = false) => {
    const made = el("a", "", words);
    made.href = to;
    if (outside) made.rel = "noopener";
    return made;
  };
  const by = of.author.handle
    ? `${of.author.name} (@${of.author.handle})`
    : of.author.name;
  const whose = el("span", "whose");
  whose.append(
    "by ",
    of.authorPath ? link(by, of.authorPath) : by,
    " · ",
    link(of.license.name, of.license.url, true),
    " · ",
    link("ShapeScript", "/"),
  );
  const doing = el("span", "doing");
  const report = el("button", "report", "Report");
  report.type = "button";
  report.onclick = async () => {
    const reason = window.prompt("What is wrong with this model?");
    if (!reason?.trim()) return;
    const { ok, said } = await asks(`/api/works/${of.id}/report`, "POST", {
      reason,
    }).catch(() => ({ ok: false, said: {} as Record<string, unknown> }));
    tell(
      ok
        ? "Reported: thank you. Whoever runs this site will look at it."
        : `It could not be reported: ${String(said.error ?? "try again")}`,
      !ok,
    );
  };
  doing.append(report);
  line.append(whose, doing);
  document.body.append(line);

  // Who is here, if anybody: a maker is offered what is theirs to do.
  void asks("/api/auth/me")
    .then(({ said }) => {
      const user = said.user as { id?: string } | null;
      if (!user) {
        if (said.signIn === true)
          doing.append(
            link(
              "Sign in",
              `/api/auth/x/start?next=${encodeURIComponent(location.pathname)}`,
            ),
          );
        return;
      }
      if (user.id === of.author.id) {
        let listed = of.listed;
        const list = el("button", "list");
        list.type = "button";
        const named = () => {
          list.textContent = listed ? "Take off my page" : "Put on my page";
        };
        named();
        list.onclick = async () => {
          // One at a time, and what the site answered is what is so.
          list.disabled = true;
          const { ok, said } = await asks(`/api/works/${of.id}`, "POST", {
            listed: !listed,
          }).catch(() => ({ ok: false, said: {} as Record<string, unknown> }));
          list.disabled = false;
          if (!ok || typeof said.listed !== "boolean")
            return tell("That could not be done: try again.", true);
          listed = said.listed;
          named();
          tell(
            listed
              ? "It is on your page of models."
              : "It is off your page of models. Its address still opens.",
          );
        };
        const remove = el("button", "delete", "Delete");
        remove.type = "button";
        remove.onclick = async () => {
          if (!window.confirm(`Delete "${of.title}" for good?`)) return;
          const { ok } = await asks(`/api/works/${of.id}`, "DELETE");
          if (!ok) return tell("It could not be deleted: try again.", true);
          location.href = of.authorPath ?? "/";
        };
        doing.append(list, remove);
      }
      const out = el("button", "out", "Sign out");
      out.type = "button";
      out.onclick = async () => {
        await asks("/api/auth/logout", "POST").catch(() => undefined);
        location.reload();
      };
      doing.append(out);
    })
    .catch(() => undefined);
}

fit();
if (page) {
  // A page of its own: no host to wait for.
  document.body.dataset.page = "";
  show(page);
  foot(page);
} else {
  say("Waiting for the model…");
  // Before the handshake and whatever comes of it: a host may have filled its
  // bridge before this script ran, and may speak nothing else.
  fromBridge();
  app
    .connect()
    .then(() => {
      fit();
      fromBridge();
    })
    .catch(() => {
      if (!fromBridge() && !shown) say("The model could not be shown here.");
    });
}
