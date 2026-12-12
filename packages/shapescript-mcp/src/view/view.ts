// A ShapeScript model shown inside an assistant's conversation: the view of
// the MCP server's present tool (MCP Apps). The host — ChatGPT, Claude — shows
// this page in a frame and hands it what the tool was asked and what it
// answered; the script in it is built again here, by the same engine that
// checked it on the server, and drawn.
import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";
import {
  GLB_EXTENSION,
  GLB_MIME_TYPE,
  STL_EXTENSION,
  STL_MIME_TYPE,
  USDZ_EXTENSION,
  USDZ_MIME_TYPE,
  shapeScriptToGlb,
  shapeScriptToStl,
  shapeScriptToUsdz,
  summarizeShapeReport,
} from "@gui-chat-plugin/shapescript";
import { makeStage, type Stage } from "./stage";

type Shape = { title: string; script: string };

const bar = document.getElementById("bar") as HTMLElement;
const notice = document.getElementById("notice") as HTMLElement;
const holder = document.getElementById("stage") as HTMLElement;
const app = new App(
  { name: "shapescript-view", version: "0.1.0" },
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
] as const;

/** True when the model shown has surfaces: an STL holds nothing else. */
let surfaced = true;

function downloads(shape: Shape, button: HTMLButtonElement): void {
  const open = document.getElementById("menu");
  if (open) return open.remove();
  const menu = el("div", "menu");
  for (const format of FORMATS) {
    const item = el("button", "", format.label);
    item.type = "button";
    item.dataset.format = format.label;
    // Lines alone make an STL or a USDZ with nothing in it (both hold
    // surfaces only): not offered, and said why. A GLB holds lines.
    const empty = format.label !== "GLB" && !surfaced;
    item.disabled = empty;
    item.append(
      el("small", "", empty ? "this model has no surfaces" : format.note),
    );
    item.onclick = async () => {
      menu.remove();
      button.disabled = true;
      try {
        const bytes = await format.make(shape.script);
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
  again.onclick = () => stage?.reset();
  buttons.append(see, get, again);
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

function show(shape: Shape): void {
  // The same model told twice (what was asked, then what was answered) is
  // built once.
  if (shown?.script === shape.script && shown.title === shape.title) return;
  shown = shape;
  document.getElementById("message")?.remove();
  document.getElementById("source")?.remove();
  document.getElementById("menu")?.remove();
  try {
    stage ??= makeStage(holder);
    const drawn = stage.draw(shape.script);
    surfaced = drawn.report.triangles > 0;
    headline(shape, summarizeShapeReport(drawn.report));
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
    // No WebGL here, or a script the server took and this engine does not:
    // said, with the source still to be read. What was drawn before goes: it
    // is not the model the title, the source and the downloads are now of.
    stage?.dispose();
    stage = undefined;
    headline(shape, "");
    tell(
      `The model could not be drawn here: ${error instanceof Error ? error.message : String(error)}`,
      true,
    );
    delete document.body.dataset.shown;
  }
}

const shapeIn = (value: unknown): Shape | null => {
  const shape = (value ?? {}) as Partial<Shape>;
  return typeof shape.script === "string" && shape.script.trim() !== ""
    ? {
        script: shape.script,
        title:
          typeof shape.title === "string" && shape.title.trim()
            ? shape.title
            : "3D model",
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
  stage?.dispose();
  stage = undefined;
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

fit();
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
