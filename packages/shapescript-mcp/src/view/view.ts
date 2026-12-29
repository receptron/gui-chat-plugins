import { expandViewImports, type ImportPlan } from "./imports";
import { loadFonts } from "../fonts";
import { browserUrl, browserModel } from "./browser";
import { dismissPublish, publishDialog } from "./publish";
import { sharedMap } from "../sharedMap";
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
  type MotionWarning,
  type ScriptDialogue,
  type VrmLibrary,
} from "@gui-chat-plugin/shapescript";
import {
  createModelSound,
  hasModelSound,
} from "@gui-chat-plugin/shapescript/sound";
import { loadVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";
import {
  HATENA_REF,
  HATENA_REF_010,
  ANI_AVATAR,
  ANI_CREDITS_URL,
  isAvatarRef,
} from "../ani";
import {
  loadMapAsset,
  loadPartMaps,
  loadMapsBundle,
  MAP_BUDGET,
  pixelBytes,
  type MapAsset,
  loadMapInput,
  mapData,
  type MapInput,
  loadMapFile,
  type MapFile,
  type FileBridge,
} from "./mapFile";
import { loadModelAsset, physicsOptions } from "../modelAsset";
import { VIEW_REVISION, texturesIn } from "../textures";
import { aniFilesOf, avatarCreditLine, createAniLoader } from "./ani";
import {
  GIF_FPS,
  GIF_MAX_SECONDS,
  encodeGif,
  gifFrames,
  gifSize,
  gifTimes,
} from "./gif";
import {
  DEFAULT_MOVIE_HEIGHT,
  MOVIE_FPS,
  MOVIE_HEIGHTS,
  MovieCancelled,
  movieBitrate,
  movieSize,
  movieType,
  recordPlaythrough,
  waitForSound,
  type MovieHeight,
} from "./movie";
import { sameDrawing, type Shape } from "./shape";
import { makeStage, type Stage } from "./stage";

/** A shared model, as the server writes it into its page. */
type Page = Shape & {
  id: string;
  mapAsset?: MapAsset;
  listed: boolean;
  author: { id: string; handle: string | null; name: string };
  authorPath: string | null;
  license: { name: string; url: string };
};
const pageIn = (): Page | null => {
  try {
    const kept = JSON.parse(
      document.getElementById("shared")?.textContent ?? "",
    ) as Page & { asset?: unknown };
    const key = (kept.asset as { textureKey?: string } | undefined)?.textureKey;
    if (key && /\.(glb|zip|physics)$/.test(key))
      kept.modelUrl = location.origin + "/api/textures/" + kept.id + "/" + key;
    else if (key?.endsWith(".maps"))
      kept.mapsUrl = location.origin + "/api/textures/" + kept.id + "/" + key;
    else if (key) kept.mapAsset = sharedMap(location.origin, kept.id, key);
    const textures = key ? undefined : texturesIn(kept.asset);
    if (textures) kept.textures = textures;
    delete kept.asset;
    return typeof kept.script === "string" && typeof kept.id === "string"
      ? kept
      : null;
  } catch {
    return null;
  }
};
/** The shared model this page is of; null inside an assistant's conversation. */
const page = pageIn();
const standalone = document.body.hasAttribute("data-movie");

const bar = document.getElementById("bar") as HTMLElement;
const notice = document.getElementById("notice") as HTMLElement;
const holder = document.getElementById("stage") as HTMLElement;
const app = new App(
  { name: "shapescript-view", version: "0.46.0" },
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
  // (And what was listed under the last words goes with them.)
  notice.textContent = words;
  notice.classList.toggle("bad", bad);
  notice.classList.remove("note");
}

/** The most `motion` formulas listed: the count says the rest. */
const MOTION_LISTED = 12;

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** How far a formula is from what is drawn, of how far it goes. */
const motionError = ({ maxError, span }: MotionWarning): number =>
  span > 0 ? maxError / span : maxError;

/** Under what `tell` said: how far the model's `motion` formulas are from
 *  what is drawn, closed until somebody opens it, the furthest first. Gone
 *  at the next `tell`. */
function tellMotion(motion: readonly MotionWarning[]): void {
  if (!motion.length) return;
  const serious = motion.filter(({ severity }) => severity === "warning");
  const sorted = [...motion].sort(
    (a, b) =>
      Number(b.severity === "warning") - Number(a.severity === "warning") ||
      motionError(b) - motionError(a) ||
      a.line - b.line,
  );
  const notes = motion.length - serious.length;
  const details = el("details", "motion");
  details.append(
    el(
      "summary",
      "",
      `Motion precision: ${[
        ...(serious.length ? [counted(serious.length, "warning")] : []),
        ...(notes ? [counted(notes, "note")] : []),
      ].join(", ")}`,
    ),
  );
  const list = el("ul");
  for (const each of sorted.slice(0, MOTION_LISTED)) {
    const item = el("li", "", each.message);
    item.dataset.severity = each.severity;
    list.append(item);
  }
  if (sorted.length > MOTION_LISTED)
    list.append(el("li", "", `and ${sorted.length - MOTION_LISTED} more`));
  details.append(list);
  // Notes alone are no warning: said quietly.
  if (notice.hidden && !serious.length) notice.classList.add("note");
  notice.hidden = false;
  notice.append(details);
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

async function hostDownload(
  bytes: Uint8Array<ArrayBuffer>,
  name: string,
  mimeType: string,
): Promise<boolean> {
  if (!app.getHostCapabilities()?.downloadFile) return false;
  const answered = await app.downloadFile({
    contents: [
      {
        type: "resource",
        resource: { uri: `file:///${name}`, mimeType, blob: base64(bytes) },
      },
    ],
  });
  if (answered.isError) throw answered;
  return true;
}

async function give(
  bytes: Uint8Array<ArrayBuffer>,
  name: string,
  mimeType: string,
): Promise<void> {
  if (await hostDownload(bytes, name, mimeType).catch(() => false)) return;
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
  const bake = shape.models?.get("scene.physics")?.userData.physicsBake;
  if (typeof bake === "string") {
    const save = el("button", "", "Motion (.physics)");
    save.type = "button";
    save.onclick = () => {
      menu.remove();
      void give(
        new TextEncoder().encode(bake),
        "scene.physics",
        "application/json",
      ).catch(() => tell("Motion download failed.", true));
    };
    menu.append(save);
  }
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
      const models = shape.models ?? new Map();
      try {
        const options = { models, textures, ...physicsOptions(models) };
        // (A model that stands still is asked for as it always was.)
        // An "(animated)" item's file stands the same way, and plays the
        // whole motion as well.
        const bytes = await (time === undefined
          ? format.make(shape.script, options)
          : "animated" in format
            ? format.make(shape.script, {
                ...options,
                time,
                animation: true,
              })
            : format.make(shape.script, { ...options, time }));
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

/** Display and copy the authored source. Rendering uses the linked snapshot. */
function source(shape: Shape, button: HTMLButtonElement): void {
  const open = document.getElementById("source");
  if (open) {
    open.remove();
    button.textContent = "Source";
    return;
  }
  const original = shape.source ?? shape.script;
  const panel = el("div", "source");
  const top = el("div");
  const copy = el("button", "copy", "Copy");
  copy.type = "button";
  copy.onclick = () =>
    void navigator.clipboard
      .writeText(original)
      .then(() => "Copied")
      // (A frame may not be let to write there: the text can still be selected.)
      .catch(() => "Select the text to copy it")
      .then((words) => {
        copy.textContent = words;
      });
  top.append(copy);
  const code = el("pre", "", original);
  panel.append(top, code);
  const map = shape.textures?.["texture.png"];
  if (map?.width) {
    const { width, height } = map;
    const toggle = el("button", "texture", "Texture");
    const info = el("span", "", `texture.png · ${width} × ${height}`);
    const zoom = el("button", "", "1:1");
    const preview = el("figure");
    info.hidden = zoom.hidden = preview.hidden = true;
    top.prepend(toggle);
    top.append(info, zoom);
    panel.append(preview);
    toggle.onclick = () => {
      // Keep the full atlas, including alpha, independent of each decal's crop.
      if (!preview.firstChild) {
        const canvas = el("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.setAttribute("aria-label", info.textContent ?? "");
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.putImageData(
            new ImageData(new Uint8ClampedArray(map.data), width, height),
            0,
            0,
          );
          preview.append(canvas);
        } else preview.textContent = "Texture preview unavailable";
      }
      const show = preview.hidden;
      code.hidden = copy.hidden = show;
      info.hidden = zoom.hidden = preview.hidden = !show;
      toggle.textContent = show ? "Code" : "Texture";
    };
    zoom.onclick = () => {
      zoom.textContent = preview.classList.toggle("actual") ? "Fit" : "1:1";
    };
  }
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
  buttons.append(see, ...(avatar || shape.stream ? [] : [get]));
  const info = shape.publish;
  if (!page && !shape.url && info && summary) {
    const publish = el("button", "publish", "Publish");
    publish.type = "button";
    publish.onclick = () =>
      publishDialog(app, bridge(), shape, info, (url, title) => {
        if (shown !== shape) return;
        published = { original: shape, result: { ...shape, url, title } };
        shown = published.result;
        headline(shown, summaryShown);
      });
    buttons.append(publish);
  }
  buttons.append(again, light);
  // A model that is shared has a page of its own: the way there, from a
  // conversation.
  const address = page || standalone ? undefined : shape.url;
  if (address || (!page && !standalone && playing && summary)) {
    const to = el("button", "open", "Open in Browser");
    to.type = "button";
    to.title = "Open the model in a browser to save a movie";
    to.onclick = async () => {
      try {
        const url = address ?? (await browserUrl(shape));
        if (shown !== shape) return;
        const host = bridge();
        if (!app.getHostCapabilities()?.openLinks) {
          if (host?.openExternal) return host.openExternal({ href: url });
          if (!app.getHostContext()) {
            window.open(url, "_blank", "noopener,noreferrer");
            return;
          }
        }
        const result = await app.openLink({ url });
        if (result.isError)
          throw Error("The host declined to open the browser.");
      } catch (error) {
        tell(
          error instanceof Error
            ? error.message
            : "Could not open the browser.",
          true,
        );
      }
    };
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
  const map = shape.textures?.["texture.png"];
  const resolution =
    shape.partMaps || shape.mapsUrl
      ? Object.keys(shape.textures ?? {}).length + " maps · "
      : map?.width
        ? `Map ${map.width} × ${map.height} · `
        : "";
  const credits = partCredits(shape);
  bar.replaceChildren(
    el("span", "title", shape.title),
    el(
      "span",
      "summary",
      resolution +
        summary +
        (credits.length ? " · CC BY 4.0 " + credits.join(", ") : ""),
    ),
    buttons,
  );
}

/** Stops the row under the model being told of a playback that is gone. */
let unheard: (() => void) | undefined;

/** The music of a model with a `jingle`: silent until its button is pressed,
 *  and again for the next model. */
const soundWatchers = new Set<() => void>();
const sound = createModelSound({
  onChange() {
    for (const watcher of [...soundWatchers]) watcher();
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
  stopCapture("The page was left.");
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
  soundful = playback ? hasModelSound(jingle, dialogue) : false;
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
  if (stage) row.append(stage.liveResolution);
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
  // Saved as a file: one playthrough with its sound, or a short silent loop.
  const save = el("span", "save");
  if ((page || standalone) && typeof MediaRecorder !== "undefined") {
    const movie = el("button", "movie", "Save Movie");
    movie.type = "button";
    movie.title = "Record one playthrough, with its sound, as a video file";
    // (In the press itself: the sound is turned on from it.)
    movie.onclick = () => {
      if (sound.state === "preparing")
        return tell("Wait for the sound to be ready, then save the movie.");
      void capture("movie", makeMovie);
    };
    const size = el("select", "movie-size");
    size.setAttribute("aria-label", "Movie size");
    for (const height of MOVIE_HEIGHTS) {
      const option = el("option", "", `${height}p`);
      option.value = String(height);
      size.append(option);
    }
    size.value = String(movieHeight);
    size.onchange = () => {
      movieHeight = Number(size.value) === 1080 ? 1080 : 720;
    };
    save.append(movie, size);
  }
  const gif = el("button", "gif", "GIF");
  gif.type = "button";
  gif.title = `A silent looping GIF of the first ${GIF_MAX_SECONDS} seconds`;
  gif.onclick = () => void capture("GIF", makeGif);
  save.append(gif);
  if (!shown?.stream) row.append(save);
  if (capturing) row.inert = true;
  holder.after(row);
  if (dialogue?.speech === "device") {
    const note = el("div", "speech");
    note.hidden = true;
    row.after(note);
  }
  const button = document.getElementById("sound");
  if (button) soundSaid(button);
}

/** What is being saved as a movie or a GIF, while it is. */
interface Capture {
  controller: AbortController;
  /** The stage it holds. */
  stage: Stage;
  /** The frame's size on screen as the capture was pressed, before its own
   *  bar changed anything: what the picture's shape is taken from. */
  frame: { width: number; height: number };
  /** True where the model was replaced or taken down: nothing is put back. */
  replaced: boolean;
  closed: boolean;
  /** Undone however it ends, last first (a tap on the sound, a key). */
  always: (() => void)[];
}
let capturing: Capture | undefined;
/** The height of a movie, kept from model to model. */
let movieHeight: MovieHeight = DEFAULT_MOVIE_HEIGHT;
/** True where the model shown has sound a movie would carry. */
let soundful = false;

/** The controls a recording must not be disturbed by: none can be used while
 *  one is made (`inert` also keeps the keyboard out), and the stage is held. */
function lockControls(on: boolean): void {
  bar.inert = on;
  const row = document.getElementById("playback");
  if (row) row.inert = on;
  if (on) document.body.dataset.capturing = "";
  else delete document.body.dataset.capturing;
}

/** Undoes what a capture hung on, last first. */
function undoAll(session: Capture): void {
  for (const undo of session.always.splice(0).reverse()) {
    try {
      undo();
    } catch {
      // (Whatever it held is gone with the page.)
    }
  }
}

/** Takes down what a capture put up. Safe to call again. */
function closeCapture(session: Capture): void {
  if (session.closed) return;
  session.closed = true;
  undoAll(session);
  document.getElementById("capture")?.remove();
  lockControls(false);
  if (capturing === session) capturing = undefined;
}

/** The model is being replaced or taken down: a capture of it stops, and
 *  puts nothing back (what it would put back is gone). */
function stopCapture(reason: string): void {
  const session = capturing;
  if (!session) return;
  session.replaced = true;
  session.controller.abort(new MovieCancelled(reason));
  // A stage that stays (the model drawn again on it) is given back; one taken
  // down goes with its hold.
  session.stage.release();
  closeCapture(session);
}

/** Settles with `promise`, or rejects when `signal` is aborted. */
function until<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = (): void => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", stop);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", stop);
        reject(error);
      },
    );
  });
}

/** Resolves after `count` frames of the display (and never later than a
 *  quarter of a second each, where the page makes none). */
async function frames(count: number): Promise<void> {
  for (let each = 0; each < count; each++)
    await new Promise<void>((done) => {
      const timer = window.setTimeout(done, 250);
      requestAnimationFrame(() => {
        window.clearTimeout(timer);
        done();
      });
    });
}

/** The page's own ground, as a number to clear the stage with where the
 *  model has no background: a recording has no see-through. */
function groundOf(): number {
  const ground = getComputedStyle(document.documentElement)
    .getPropertyValue("--ground-b")
    .trim();
  const paint = document.createElement("canvas").getContext("2d");
  if (paint) {
    paint.fillStyle = "#010203";
    paint.fillStyle = ground;
    const parsed = /^#([0-9a-f]{6})$/i.exec(paint.fillStyle);
    if (parsed?.[1] && paint.fillStyle !== "#010203")
      return Number.parseInt(parsed[1], 16);
  }
  return document.documentElement.dataset.theme === "dark"
    ? 0x14161a
    : 0xdfe3ea;
}

/** What a capture hands over. */
interface Made {
  bytes: Uint8Array<ArrayBuffer>;
  name: string;
  mimeType: string;
  /** What was made, for the notice. */
  summary: string;
}

function partCredits(shape: Shape) {
  return [
    ...new Set(
      Array.from(
        shape.script.matchAll(/\/\/ @part ([\w/-]+@[\d.]+) /g),
        (m) => m[1],
      ),
    ),
  ];
}

/** Saves what the model does as a file: the page's part of a recording. Takes
 *  the controls and the stage, runs `work`, puts the model back as it stood
 *  (its time, whether it played, whether its sound was on) however that ended,
 *  and gives the file to the user. One at a time. Call it from a press: the
 *  sound may be turned on in it. */
async function capture(
  label: string,
  work: (
    session: Capture,
    mine: Stage,
    say: (words: string, fraction?: number) => void,
  ) => Promise<Made>,
): Promise<void> {
  const mine = stage;
  const before = playing;
  if (capturing || !mine || !before || !shown) return;
  // Measured before anything of the capture's own is put up.
  const session: Capture = {
    controller: new AbortController(),
    stage: mine,
    frame: { width: holder.clientWidth, height: holder.clientHeight },
    replaced: false,
    closed: false,
    always: [],
  };
  capturing = session;
  const was = {
    time: before.time,
    playing: before.playing,
    sound: sound.state === "on",
  };
  document.getElementById("menu")?.remove();
  tell("");
  lockControls(true);
  const box = el("div", "capture");
  box.setAttribute("role", "status");
  const words = el("span", "capture-words");
  const meter = el("progress");
  meter.max = 1;
  const stop = el("button", "capture-cancel", "Cancel");
  stop.type = "button";
  stop.onclick = () => session.controller.abort(new MovieCancelled());
  box.append(words, meter, stop);
  // Over the top of the stage, not beside it: the stage keeps its size.
  holder.append(box);
  const say = (said: string, fraction?: number): void => {
    words.textContent = said;
    if (fraction === undefined) meter.removeAttribute("value");
    else meter.value = Math.min(1, Math.max(0, fraction));
  };
  say(`Preparing the ${label}…`);
  const keys = (event: KeyboardEvent): void => {
    if (event.key === "Escape") session.controller.abort(new MovieCancelled());
  };
  document.addEventListener("keydown", keys);
  session.always.push(() => document.removeEventListener("keydown", keys));
  let made: Made | undefined;
  let problem: unknown;
  try {
    made = await work(session, mine, say);
    if (session.controller.signal.aborted)
      throw session.controller.signal.reason;
  } catch (error) {
    problem = error;
  }
  // Put back first, then given: the model is the user's again while the file
  // goes.
  if (!session.replaced && stage === mine) {
    undoAll(session);
    mine.release();
    // Off before the time is put back: a sound that was not on is not left on.
    if (!was.sound && sound.state !== "off") sound.turnOff();
    const now = playing;
    if (now) {
      now.pause();
      now.seek(was.time);
      if (was.playing) now.play();
    }
  }
  closeCapture(session);
  if (session.replaced) return;
  if (problem !== undefined) {
    if (problem instanceof MovieCancelled) tell(`The ${label} was cancelled.`);
    else
      tell(
        `The ${label} could not be made: ${problem instanceof Error ? problem.message : String(problem)}`,
        true,
      );
    return;
  }
  if (!made) return;
  try {
    await give(made.bytes, made.name, made.mimeType);
    tell(`Download requested for ${made.name}: ${made.summary}.`);
  } catch (error) {
    tell(
      `The ${label} was made but could not be saved: ${error instanceof Error ? error.message : String(error)}`,
      true,
    );
  }
}

/** One full playthrough of the motion, from 0 to its end and not round again,
 *  with the sound that is heard: recorded from the canvas at the size the
 *  stage is drawn at and from a tap on the sound's own audio graph. */
async function makeMovie(
  session: Capture,
  mine: Stage,
  say: (words: string, fraction?: number) => void,
): Promise<Made> {
  const { signal } = session.controller;
  if (typeof MediaRecorder === "undefined")
    throw new Error("this browser cannot record a movie");
  if (document.hidden)
    throw new Error("the page is hidden: keep it in view to record");
  const heard = soundful;
  const type = movieType((each) => MediaRecorder.isTypeSupported(each), heard);
  if (!type) throw new Error("this browser has no video format to record in");
  if (heard) {
    // Turned on in the press (turnOn is the first thing called), and left as
    // it was when done. It may return before the sound is ready: speech made
    // builds the model again, whose new playback prepares on its own. So the
    // state is waited for, and the playback read after.
    if (sound.state !== "on") {
      const turning = sound.turnOn();
      turning.catch(() => undefined);
      await waitForSound(
        sound,
        (listener) => {
          soundWatchers.add(listener);
          return () => soundWatchers.delete(listener);
        },
        signal,
      );
    }
  }
  const playback = playing;
  if (!playback || stage !== mine)
    throw new MovieCancelled("The model changed.");
  const tap = heard ? sound.tap() : undefined;
  if (heard && !tap) throw new Error("the sound cannot be recorded here");
  if (tap) session.always.push(() => tap.release());
  const asked = movieSize(
    session.frame.width,
    session.frame.height,
    movieHeight,
  );
  const got = mine.hold(asked, groundOf());
  if (typeof got.canvas.captureStream !== "function")
    throw new Error("this browser cannot record the model's picture");
  // The first picture drawn at the size, at the start.
  playback.pause();
  playback.seek(0);
  await until(frames(2), signal);
  const video = got.canvas.captureStream(MOVIE_FPS);
  const track = video.getVideoTracks()[0];
  let stream: MediaStream;
  try {
    stream = new MediaStream([
      ...video.getVideoTracks(),
      ...(tap?.stream.getAudioTracks() ?? []),
    ]);
  } catch (error) {
    for (const each of video.getTracks()) each.stop();
    throw error;
  }
  const blob = await recordPlaythrough({
    playback,
    stream,
    mimeType: type.mimeType,
    bitsPerSecond: movieBitrate(got.height),
    makeRecorder: (from, options) =>
      new MediaRecorder(from as MediaStream, options),
    signal,
    current: () => playing === playback,
    progress: (time) =>
      say(
        `Recording ${playbackLabel(time, playback.duration)}`,
        time / playback.duration,
      ),
    hidden: () => document.hidden,
    flush: () =>
      (
        track as Partial<CanvasCaptureMediaStreamTrack> | undefined
      )?.requestFrame?.(),
  });
  say("Finishing…");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    bytes,
    name: `${slug(shown?.title ?? "model")}${type.extension}`,
    mimeType: type.mimeType.split(";")[0] ?? "video/mp4",
    summary: `${got.width}×${got.height}, target ${MOVIE_FPS} fps, ${
      heard ? "with sound" : "no sound"
    }${
      heard && speaking?.speech === "device"
        ? " (lines said by the device's own voice are not in it)"
        : ""
    }`,
  };
}

/** A short silent loop: the first seconds of the motion, in pictures drawn at
 *  even times and made into a GIF in the page. */
async function makeGif(
  session: Capture,
  mine: Stage,
  say: (words: string, fraction?: number) => void,
): Promise<Made> {
  const { signal } = session.controller;
  const playback = playing;
  if (!playback) throw new MovieCancelled("The model changed.");
  const flat = document.createElement("canvas");
  const paint = flat.getContext("2d", { willReadFrequently: true });
  if (!paint) throw new Error("this browser cannot draw the pictures");
  const small = gifSize(session.frame.width, session.frame.height);
  const got = mine.hold(small, groundOf());
  flat.width = got.width;
  flat.height = got.height;
  playback.pause();
  const count = gifFrames(playback.duration);
  const times = gifTimes(playback.duration, count);
  const pictures: Uint8ClampedArray[] = [];
  for (const [at, time] of times.entries()) {
    say(`Picture ${at + 1} of ${count}`, at / count);
    // Drawn into the 2D canvas in the task it is rendered in: a drawing
    // buffer is not kept past it.
    const { canvas } = mine.at(time);
    paint.drawImage(canvas, 0, 0, got.width, got.height);
    pictures.push(paint.getImageData(0, 0, got.width, got.height).data);
    await until(new Promise((done) => setTimeout(done)), signal);
  }
  say("Making the GIF…");
  await until(new Promise((done) => setTimeout(done)), signal);
  const bytes = encodeGif({
    width: got.width,
    height: got.height,
    frames: pictures,
  });
  const whole = playback.duration <= GIF_MAX_SECONDS;
  return {
    bytes,
    name: `${slug(shown?.title ?? "model")}.gif`,
    mimeType: "image/gif",
    summary: `${got.width}×${got.height}, ${GIF_FPS} fps, ${
      whole ? "the whole motion" : `the first ${GIF_MAX_SECONDS} s`
    }, no sound`,
  };
}

/** A link out of the view: through the host, inside a conversation. */
function outward(words: string, address: string): HTMLAnchorElement {
  const link = el("a", "", words);
  link.href = address;
  link.target = "_blank";
  link.rel = "noopener";
  if (!page && !standalone)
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
    if (ref === HATENA_REF || ref === HATENA_REF_010) {
      line.append(at ? "; " : "", `はてな先生 · v${ref.split("/")[2]}`);
      return;
    }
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
  dismissPublish();
  stopCapture("The model was taken down.");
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
    if (shape.textures?.["texture.png"]?.width === 0)
      throw new Error("texture.png failed transfer validation");
    stage.fonts(faces);
    stage.supply(shape.textures, shape.models);
    stage.voice(sound.voiced);
    const drawn = stage.draw(
      shape.script,
      shape.camera,
      shape.time,
      vrm,
      false,
      shape.stream
        ? {
            plan: shape.stream,
            status(summary) {
              if (shown?.stream !== shape.stream) return;
              summaryShown = summary;
              const label = bar.querySelector("#summary");
              if (label)
                label.textContent =
                  summary + " · CC BY 4.0 " + partCredits(shape).join(", ");
            },
            error(message) {
              if (shown?.stream === shape.stream) tell(message, true);
            },
          }
        : undefined,
    );
    surfaced = drawn.report.triangles > 0;
    transport(drawn.playback, drawn.jingle, drawn.dialogue);
    headline(
      shape,
      shape.stream ? "Loading parts…" : summarizeShapeReport(drawn.report),
    );
    credit(files);
    const skipped = drawn.skipped.map((message) =>
      message.replace(
        "its width and height are not whole numbers of pixels",
        "the view received incomplete or invalid texture data",
      ),
    );
    tell(
      [
        ...drawn.report.warnings,
        ...(skipped.length ? [`Warnings: ${skipped.join("; ")}`] : []),
      ].join("\n"),
    );
    tellMotion(drawn.motion);
    document.body.dataset.shown = shape.title;
  } catch (error) {
    // No WebGL here, or a script the server took and this engine does not.
    failed(shape, error);
  }
}

let published: { original: Shape; result: Shape } | undefined;
function show(shape: Shape): void {
  // Hosts may replay the original presentation on every globals change.
  if (
    published &&
    !shape.url &&
    shape.publish &&
    published.original.publish?.draft === shape.publish.draft &&
    published.original.publish?.textureId === shape.publish.textureId &&
    sameDrawing(published.original, shape)
  )
    shape = published.result;
  else published = undefined;
  // The same model told twice (what was asked, then what was answered) is
  // built once. The same by what is drawn: a model sent again with other
  // pictures under the same names, or to be seen from another place, is not.
  if (!unfetched && shown && sameDrawing(shown, shape)) {
    // (The same model, now shared: only its bar changes.)
    if (
      shown.url !== shape.url ||
      shown.draft !== shape.draft ||
      shown.publish?.draft !== shape.publish?.draft ||
      shown.publish?.textureId !== shape.publish?.textureId ||
      !!shown.publish !== !!shape.publish
    ) {
      dismissPublish();
      shown = shape;
      headline(shape, summaryShown);
    }
    return;
  }
  dismissPublish();
  // What was being recorded is not this model.
  stopCapture("A new model replaced the one being recorded.");
  shown = shape;
  asking++;
  unfetched = false;
  document.getElementById("message")?.remove();
  document.getElementById("source")?.remove();
  document.getElementById("menu")?.remove();
  document.getElementById("credit")?.remove();
  faces = undefined;
  if (/\bfont\b/.test(shape.script)) {
    const mine = asking;
    takeDown();
    say("Loading fonts…");
    loadFonts(shape.script).then(
      (result) => {
        if (mine !== asking) return;
        faces = result;
        readyShape(shape);
      },
      (error) => {
        if (mine === asking) {
          unfetched = true;
          failed(shape, error);
        }
      },
    );
    return;
  }
  readyShape(shape);
}
let faces: import("../fonts").Faces | undefined;
function readyShape(shape: Shape) {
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

const shapeIn = (
  value: unknown,
  onMapError?: (reason: string) => void,
): Shape | null => {
  const shape = (value ?? {}) as Partial<Shape>;
  const camera = readViewpoint(shape.camera);
  const textures = texturesIn(shape.textures, onMapError);
  return typeof shape.script === "string" && shape.script.trim() !== ""
    ? {
        script: shape.script,
        ...(shape.stream ? { stream: shape.stream } : {}),
        ...(typeof shape.draft === "string" &&
        /^[a-zA-Z0-9]{12}$/.test(shape.draft)
          ? { draft: shape.draft }
          : {}),
        ...(typeof shape.source === "string" ? { source: shape.source } : {}),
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
type Bridge = FileBridge & {
  openExternal?: (options: { href: string }) => void;
  toolInput?: unknown;
  toolResponseMetadata?: { shape?: unknown } | null;
};
const bridge = (): Bridge | undefined =>
  (window as unknown as { openai?: Bridge }).openai;

/** What was asked for and not yet answered. Not drawn until the answer says
 *  the script builds: a refused script is not shown as if it had been. */
let asked: Shape | null = null;
let askedWithMap = false;
let askedWithModel = false;
let askedData: unknown;

let delivery = 0;
let loading:
  | { id: string; data: unknown; promise: ReturnType<typeof loadMapsBundle> }
  | undefined;

let modelLoad:
  { url: string; promise: ReturnType<typeof loadModelAsset> } | undefined;
async function fetchModel(url: string) {
  if (
    !/^https:\/\/[a-z0-9.-]+\/api\/textures\/(?:[a-f0-9]{32}\?token=[a-f0-9]{32}|[a-zA-Z0-9]{10}\/permanent\/[a-f0-9]{32}\.(glb|zip|physics))$/.test(
      url,
    )
  )
    throw Error("Invalid model link");
  const r = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) throw Error("Model unavailable or expired.");
  const model = await loadModelAsset(new Uint8Array(await r.arrayBuffer()));
  if (url.endsWith(".physics") && !model.has("scene.physics"))
    throw Error("Invalid physics attachment");
  return model;
}

// The bridge and the MCP notification can deliver the same result together.
let linking: { key: string; promise: Promise<string> } | undefined;
function displayResult(value: unknown, source = "toolresult"): boolean {
  let reason = "invalid-format";
  const shape = shapeIn(value, (code) => {
    reason = code;
  });
  if (!shape) return false;
  const mine = ++delivery;
  const { importPlan, ...payload } = value as Shape & {
    importPlan?: ImportPlan;
  };
  if (importPlan) {
    const key = JSON.stringify([shape.script, importPlan]);
    if (linking?.key !== key)
      linking = { key, promise: expandViewImports(shape.script, importPlan) };
    const pending = linking;
    if (!shown) say("Loading imported parts…");
    void pending.promise.then(
      (script) => {
        if (mine === delivery)
          displayResult({ ...payload, script, source: shape.script }, source);
      },
      (error) => {
        if (linking === pending) linking = undefined;
        if (mine !== delivery) return;
        shown = undefined;
        asking++;
        failed(shape, error);
      },
    );
    return true;
  }
  const url = (value as Shape).modelUrl;
  function ready(next: Shape) {
    if (!url) {
      modelLoad = undefined;
      if (
        next.publish?.modelId ||
        (source === "toolresult" && askedWithModel)
      ) {
        shown = undefined;
        asking++;
        failed(next, Error("Missing uploaded model metadata."));
        return;
      }
      show(next);
      return;
    }
    if (modelLoad?.url !== url) modelLoad = { url, promise: fetchModel(url) };
    if (!shown) say("Loading model…");
    void modelLoad.promise.then(
      (model) => {
        if (mine === delivery)
          show({
            ...next,
            modelUrl: url,
            models: model,
          });
      },
      (error) => {
        if (mine === delivery) {
          modelLoad = undefined;
          shown = undefined;
          asking++;
          failed(next, error);
        }
      },
    );
  }
  const {
    mapsUrl,
    partMaps,
    mapFile: ref,
    mapInput,
    mapAsset,
    mapTrace,
  } = value as {
    mapsUrl?: string;
    partMaps?: Shape["partMaps"];
    mapAsset?: MapAsset;
    mapInput?: MapInput;
    mapFile?: MapFile;
    mapTrace?: unknown;
  };
  const trace =
    typeof mapTrace === "string" && /^[a-f0-9]{8}-[a-f0-9]{3}$/.test(mapTrace)
      ? mapTrace
      : "untracked";
  const map = shape.textures?.["texture.png"];
  const route =
    mapsUrl || partMaps
      ? "parts"
      : mapAsset
        ? "upload"
        : mapInput
          ? "base64"
          : ref
            ? "mapFile"
            : map
              ? "inline"
              : "missing";
  const label = "r" + VIEW_REVISION + " " + trace + " " + source + " " + route;
  const log = (stage: string, bytes?: number) =>
    console.info("[ShapeScript texture]", {
      label,
      delivery: mine,
      stage,
      bytes,
    });
  if (
    mapAsset ||
    mapInput ||
    ref ||
    map ||
    mapTrace ||
    shape.script.includes('"texture.png"')
  )
    log("received");
  const info = (value as Shape).publish;
  if (info && !page && !shape.url) shape.publish = { ...info };
  if (!mapsUrl && !partMaps && !mapAsset && !ref && !mapInput) {
    loading = undefined;
    if (map?.width === 0 || (!map && mapTrace)) {
      const problem = map ? reason : "no-map-metadata";
      log(problem);
      shown = undefined;
      asking++;
      failed(
        shape,
        Error(
          "texture.png failed transfer validation [" +
            label +
            " " +
            problem +
            "]",
        ),
      );
      return true;
    }
    if (map) log("validated", map.data.byteLength);
    ready(shape);
    return true;
  }
  const data =
    !partMaps?.["texture.png"] && mapInput
      ? source === "bridge"
        ? (mapData(bridge()?.toolInput) ?? askedData)
        : (askedData ?? mapData(bridge()?.toolInput))
      : undefined;
  if (shape.publish) {
    if (ref) shape.publish.fileId = ref.fileId;
    if (mapInput && typeof data === "string") shape.publish.base64 = data;
  }
  const budget = MAP_BUDGET - pixelBytes(shape.textures);
  const id = JSON.stringify([
    mapsUrl,
    partMaps,
    budget,
    mapAsset,
    mapInput,
    ref,
  ]);
  async function load() {
    if (mapsUrl) {
      return loadMapsBundle(mapsUrl, fetch, budget);
    }
    const single = partMaps?.["texture.png"]
      ? undefined
      : mapAsset
        ? await loadMapAsset(mapAsset)
        : mapInput
          ? await loadMapInput(mapInput, data)
          : ref
            ? await loadMapFile(ref, bridge(), fetch, log)
            : undefined;
    const remaining = budget - (single?.data.byteLength ?? 0);
    if (remaining < 0) throw Error("Texture budget exceeded");
    const maps = partMaps ? await loadPartMaps(partMaps, remaining) : {};
    return single ? { ...maps, "texture.png": single } : maps;
  }
  if (loading?.id !== id || loading.data !== data) {
    dismissPublish();
    if (!shown) say("Loading original texture…");
    if (mapInput)
      log("input-base64-chars", typeof data === "string" ? data.length : 0);
    loading = {
      id,
      data,
      promise: load(),
    };
  }
  void loading.promise.then(
    (maps) => {
      if (mine !== delivery) return log("superseded");
      log("validated", pixelBytes(maps));
      ready({
        ...shape,
        ...(mapsUrl ? { mapsUrl } : {}),
        ...(partMaps ? { partMaps } : {}),
        ...(mapAsset && !partMaps?.["texture.png"] ? { mapAsset } : {}),
        textures: { ...shape.textures, ...maps },
      });
    },
    (error) => {
      if (mine !== delivery) return;
      loading = undefined;
      shown = undefined;
      asking++;
      log(
        mapAsset ? "upload-failed" : mapInput ? "input-failed" : "file-failed",
      );
      failed(
        shape,
        Error(
          (error instanceof Error ? error.message : "File error") +
            " [" +
            label +
            "]",
        ),
      );
    },
  );
  return true;
}

// A preloaded bridge can take several seconds to build a scene. Give the
// host its initialized notification first, even if globals arrive early.
let startup: number | undefined;
function stopStartup() {
  window.clearTimeout(startup);
  startup = undefined;
}

app.addEventListener("toolinput", (params) => {
  delivery++;
  asked = shapeIn(params.arguments);
  askedData = mapData(params.arguments);
  askedWithModel = params.arguments?.model_id != null;
  askedWithMap =
    params.arguments?.texture_id != null ||
    askedData != null ||
    params.arguments?.textureImage != null;
  if (!shown) say("Building the model…");
});
app.addEventListener("toolresult", (result) => {
  stopStartup();
  if (result.isError) {
    delivery++;
    asked = null;
    askedData = undefined;
    if (!shown) say("The model was not shown: its script does not build.");
    return;
  }
  const meta = (result._meta ?? {}) as { shape?: unknown };
  if (!displayResult(meta.shape) && !fromBridge() && asked) {
    if (askedWithModel) {
      shown = undefined;
      asking++;
      failed(asked, Error("Missing uploaded model metadata."));
      return;
    }
    if (
      askedWithMap ||
      /(?:^|[{}\n])\s*(?:texture|normalMap|metalnessMap|roughnessMap|displacementMap)\s+"texture\.png"/i.test(
        asked.script,
      )
    ) {
      console.info("[ShapeScript texture]", {
        revision: VIEW_REVISION,
        stage: "missing-result-metadata",
      });
      shown = undefined;
      asking++;
      failed(
        asked,
        Error(
          "texture.png missing result metadata [r" +
            VIEW_REVISION +
            " toolinput]",
        ),
      );
      return;
    }
    show(asked);
  }
});
app.addEventListener("toolcancelled", () => {
  stopStartup();
  delivery++;
  asked = null;
  askedData = undefined;
  if (!shown) say("The model was not shown.");
});
// (Only what was answered for the view: what was asked is not yet known to
// build.)
window.addEventListener("openai:set_globals", () => {
  if (startup === undefined) fromBridge();
});
// The host is taking the view away: what it held on the graphics card goes.
app.onteardown = () => {
  stopStartup();
  dismissPublish();
  delivery++;
  loading = undefined;
  // (Nothing on its way is drawn now.)
  asking++;
  stopCapture("The host closed the view.");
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
  return displayResult(bridge()?.toolResponseMetadata?.shape, "bridge");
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
    link("Mulmo3D", "/"),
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
if (standalone) {
  document.body.dataset.page = "";
  say("Opening the model…");
  void browserModel()
    .then((model) => {
      if (!model) {
        say("Sign in to open your private draft.");
        tell("Use the same account you connected to Mulmo3D.");
        const login = el("a", "", "Sign in with X");
        login.href =
          "/api/auth/x/start?next=" +
          encodeURIComponent(
            location.pathname + (location.search === "?data" ? "?data" : ""),
          );
        document.getElementById("message")?.append(" ", login);
        return;
      }
      document.title = model.title + " — Mulmo3D";
      if (!displayResult(model, "browser")) throw Error("Invalid model.");
    })
    .catch((error) => say(error.message));
} else if (page) {
  // A page of its own: no host to wait for.
  document.body.dataset.page = "";
  if (page.mapsUrl || page.partMaps || page.mapAsset || page.modelUrl)
    displayResult(page, "shared");
  else show(page);
  foot(page);
} else {
  say(
    bridge()?.toolResponseMetadata?.shape
      ? "Building the model…"
      : "Waiting for the model…",
  );
  // Some hosts only provide window.openai and never answer ui/initialize.
  const begin = () => {
    stopStartup();
    fromBridge();
  };
  startup = window.setTimeout(begin, 750);
  app.connect().then(
    () => {
      fit();
      if (startup !== undefined) {
        stopStartup();
        startup = window.setTimeout(begin, 0);
      }
    },
    () => {
      if (startup === undefined) return;
      stopStartup();
      if (!fromBridge() && !shown) say("The model could not be shown here.");
    },
  );
}
