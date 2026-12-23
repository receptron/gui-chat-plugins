// The movie editor's page: a `.movie.json` and the shapes it names, both files
// its user picks, drawn frame by frame on the view's own stages (one a scene),
// and a track of the shots to reorder, trim, retime and join. The edits are
// model.ts's; the timeline compiler decides whether each stands.
import {
  DEFAULT_MOVIE_LUMA_SOFTNESS,
  MOVIE_LUMA_ORDERS,
  MOVIE_TRANSITION_EASES,
  MOVIE_TRANSITIONS,
  MOVIE_WIPE_DIRECTIONS,
  compileMovie,
  lumaDissolve,
  sampleMovieFrame,
  type MovieFrameLayer,
  type MovieSpec,
  type MovieTimeline,
  type MovieTransitionSpec,
} from "@gui-chat-plugin/shapescript";
import { makeStage, type Stage } from "../src/view/stage";
import {
  MOST_MOVIE_BYTES,
  MOST_NAME_LENGTH,
  checkRender,
  commit,
  duplicateShot,
  insertShot,
  issueText,
  moveShot,
  newlyUnrenderable,
  parseMovie,
  redo,
  removeShot,
  renameShot,
  resolveSources,
  retimeShot,
  serializeMovie,
  setTransition,
  startHistory,
  trimShot,
  undo,
  type History,
  type RenderCheck,
} from "./model";

const WIDTH = 960;
const HEIGHT = 540;
const GROUND = 0x1c2027;
/** A browser gives a page only so many WebGL contexts: the scenes drawn least
 *  lately give theirs back. */
const MOST_STAGES = 6;
const MOST_SHAPE_BYTES = 4 * 1024 * 1024;
const MOST_FOLDER_FILES = 5000;

const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const preview = $<HTMLCanvasElement>("preview");
const ctx = preview.getContext("2d") as CanvasRenderingContext2D;
const track = $("track");

let history: History | undefined;
let timeline: MovieTimeline | undefined;
let saved: MovieSpec | undefined;
let fileName = "untitled.movie.json";
let frame = 0;
let selected = 0;
let playing: { from: number; at: number } | undefined;
let message = "";

/** The chosen folder's `.shape` files by path, and each scene's script. */
const shapeFiles = new Map<string, File>();
const scripts = new Map<string, string>();
const stages = new Map<string, { stage: Stage; holder: HTMLElement }>();
/** Scenes whose script did not build, and why. */
const broken = new Map<string, string>();
/** How long each scene's motion is, as its stage found it. */
const measured = new Map<string, number>();
/** Counts the times the shapes were read: a reading that another has
 *  followed leaves the page alone. */
let linking = 0;

/** The movie against its shapes as they are: the lengths measured and the
 *  shapes that do not build. */
const renderCheck = (spec: MovieSpec): RenderCheck =>
  checkRender(spec, Object.fromEntries(measured), Object.fromEntries(broken));

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// ---- Stages --------------------------------------------------------------

function dropStages(): void {
  for (const { stage, holder } of stages.values()) {
    stage.dispose();
    holder.remove();
  }
  stages.clear();
  broken.clear();
  measured.clear();
}

/** The stage a scene is drawn on, built when first asked for; or why not. */
function stageFor(scene: string): Stage | string {
  const have = stages.get(scene);
  if (have) {
    stages.delete(scene);
    stages.set(scene, have);
    return have.stage;
  }
  const script = scripts.get(scene);
  if (script === undefined) return "no shape loaded";
  const why = broken.get(scene);
  if (why !== undefined) return why;
  for (const [name, old] of stages) {
    if (stages.size < MOST_STAGES) break;
    old.stage.dispose();
    old.holder.remove();
    stages.delete(name);
  }
  const holder = document.createElement("div");
  holder.style.cssText = `width:${WIDTH}px;height:${HEIGHT}px`;
  $("stages").append(holder);
  let stage: Stage | undefined;
  try {
    stage = makeStage(holder);
    stage.hold({ width: WIDTH, height: HEIGHT }, GROUND);
    const drawn = stage.draw(script, undefined, 0);
    const length = drawn.playback?.duration;
    if (length !== undefined && Number.isFinite(length) && length > 0)
      measured.set(scene, length);
    stages.set(scene, { stage, holder });
    return stage;
  } catch (error) {
    stage?.dispose();
    holder.remove();
    broken.set(scene, errorText(error));
    return errorText(error);
  }
}

function paint(layer: MovieFrameLayer): void {
  const stage = stageFor(layer.scene);
  if (typeof stage !== "string") {
    try {
      // Copied in the task it was rendered in, before the buffer is cleared.
      const { canvas } = stage.at(layer.sourceTime);
      ctx.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
      return;
    } catch (error) {
      broken.set(layer.scene, errorText(error));
    }
  }
  const why = typeof stage === "string" ? stage : broken.get(layer.scene);
  ctx.fillStyle = "#1c2027";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "#9aa4b2";
  ctx.font = "22px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`${layer.name} · ${layer.source}`, WIDTH / 2, HEIGHT / 2 - 8);
  ctx.font = "15px system-ui, sans-serif";
  ctx.fillText(`${why ?? ""}`.slice(0, 110), WIDTH / 2, HEIGHT / 2 + 22);
}

/** The frame the playhead is at, composited as its transition says. */
function draw(): void {
  if (!timeline) return;
  const sample = sampleMovieFrame(timeline, frame);
  const join = sample.transition;
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  sample.layers.forEach((layer, index) => {
    // A dissolve lays the arriving shot over the whole leaving one; a fade
    // through black lays each over black; a wipe shows the arriving shot over
    // its share of the frame.
    const alpha =
      !join || (index === 0 && join.kind !== "fadeBlack") ? 1 : layer.weight;
    if (join?.kind === "luma" && index === 1) {
      // The leaving shot as painted, the arriving one painted whole, and the
      // two mixed pixel by pixel in the order of the first's brightness.
      const mixed = ctx.getImageData(0, 0, WIDTH, HEIGHT);
      paint(layer);
      const into = ctx.getImageData(0, 0, WIDTH, HEIGHT);
      lumaDissolve(mixed, mixed, into, layer.weight, join);
      ctx.putImageData(mixed, 0, 0);
      return;
    }
    ctx.save();
    if (join?.kind === "wipe" && index === 1) {
      const direction = join.direction ?? "right";
      const across = direction === "right" || direction === "left";
      const w = across ? layer.weight * WIDTH : WIDTH;
      const h = across ? HEIGHT : layer.weight * HEIGHT;
      ctx.beginPath();
      ctx.rect(
        direction === "left" ? WIDTH - w : 0,
        direction === "up" ? HEIGHT - h : 0,
        w,
        h,
      );
      ctx.clip();
    } else ctx.globalAlpha = alpha;
    if (alpha > 0) paint(layer);
    ctx.restore();
  });
  const seek = input("seek");
  seek.value = String(frame);
  $("playhead").style.left = `${((frame + 0.5) / timeline.frames) * 100}%`;
  $("clock").textContent =
    `${sample.layers.map((layer) => layer.name).join(" → ")} · ` +
    `frame ${frame} / ${timeline.frames - 1} · ${sample.time.toFixed(2)} s`;
  document.body.dataset.frame = String(frame);
  notice();
}

/** What the last edit was refused for, the scenes with no shape, and the
 *  shots that cannot render with the shapes as they are (marked on the track
 *  too): one that reads past the end of a shape as measured, or whose shape
 *  does not build. */
let noticed = "";
let noticedOf: MovieSpec | undefined;
function notice(): void {
  const spec = history?.present;
  // (Asked every frame drawn; worked out when something it tells changed.)
  const state = `${message}\n${scripts.size}\n${[...measured]}\n${[...broken.keys()]}`;
  if (state === noticed && spec === noticedOf) return;
  [noticed, noticedOf] = [state, spec];
  const lines = message ? [message] : [];
  const why = new Map<number, string[]>();
  if (spec) {
    const missing = spec.scenes.filter((scene) => !scripts.has(scene.name));
    if (missing.length)
      lines.push(
        `No shape for ${missing.map((scene) => `${scene.name} (${scene.source})`).join(", ")}: choose the folder that holds them.`,
      );
    for (const issue of renderCheck(spec).issues) {
      lines.push(`Cannot render, ${issueText(issue)}`);
      if (issue.shot !== null)
        why.set(issue.shot, [...(why.get(issue.shot) ?? []), issue.message]);
    }
  }
  for (const block of track.querySelectorAll<HTMLElement>(".shot")) {
    const reasons = why.get(Number(block.dataset.shot));
    block.classList.toggle("unrenderable", reasons !== undefined);
    block.title = [block.dataset.join, ...(reasons ?? [])]
      .filter(Boolean)
      .join("\n");
  }
  document.body.dataset.unrenderable = String(why.size);
  $("notice").textContent = lines.join("\n");
}

// ---- The movie on the page -----------------------------------------------

function setPlaying(on: boolean): void {
  if (!timeline) return;
  if (on && frame >= timeline.frames - 1) frame = 0;
  playing = on ? { from: frame, at: performance.now() } : undefined;
  $("play").textContent = on ? "Pause" : "Play";
  if (on) requestAnimationFrame(tick);
  draw();
}

function tick(now: number): void {
  if (!playing || !timeline) return;
  const at =
    playing.from + Math.floor(((now - playing.at) / 1000) * timeline.fps);
  frame = Math.min(at, timeline.frames - 1);
  if (at >= timeline.frames - 1) setPlaying(false);
  else {
    draw();
    requestAnimationFrame(tick);
  }
}

function seekTo(to: number): void {
  if (!timeline) return;
  frame = Math.max(0, Math.min(timeline.frames - 1, Math.floor(to)));
  if (playing) playing = { from: frame, at: performance.now() };
  draw();
}

function select(index: number): void {
  selected = index;
  for (const block of track.querySelectorAll<HTMLElement>(".shot"))
    block.classList.toggle("selected", Number(block.dataset.shot) === index);
  const spec = history?.present.shots[index];
  const shot = timeline?.shots[index];
  if (!spec || !shot || !timeline) return;
  const join = shot.transitionIn;
  input("name").value = spec.name ?? "";
  input("name").placeholder = shot.name;
  $("shot-name").textContent =
    `${shot.name} · ${shot.scene} · source ${shot.sourceIn.toFixed(2)}–${shot.sourceOut.toFixed(2)} s`;
  input("in").value = String(+shot.sourceIn.toFixed(4));
  input("frames").value = String(shot.frames);
  const ramp = Array.isArray(spec.speed);
  input("speed").value = ramp ? "" : String(+(shot.speed[0]?.speed ?? 1));
  input("speed").placeholder = ramp ? "ramp" : "";
  input("kind").value = join?.kind ?? "cut";
  input("overlap").value = join ? String(join.frames) : "";
  input("direction").value = join?.direction ?? "right";
  input("ease").value = join?.ease ?? "linear";
  input("kind").disabled = index === 0;
  input("overlap").disabled = input("ease").disabled = !join;
  $("direction").hidden = join?.kind !== "wipe";
  input("order").value = join?.order ?? "bright";
  input("softness").value = String(join?.softness ?? "");
  $("order").hidden = $("softness").hidden = join?.kind !== "luma";
  $<HTMLButtonElement>("earlier").disabled = index === 0;
  $<HTMLButtonElement>("later").disabled = index >= timeline.shots.length - 1;
  $<HTMLButtonElement>("remove").disabled = timeline.shots.length < 2;
}

/** The page made again from the movie as it now is. */
function rebuild(): void {
  if (!history) return;
  // As it will render: with the shapes' lengths as measured, where they fit.
  const made = renderCheck(history.present).timeline;
  timeline = made;
  noticedOf = undefined;
  frame = Math.min(frame, made.frames - 1);
  selected = Math.min(selected, made.shots.length - 1);
  for (const block of track.querySelectorAll(".shot")) block.remove();
  const scenes = made.scenes.map((scene) => scene.name);
  for (const shot of made.shots) {
    const block = document.createElement("div");
    block.className = "shot";
    block.dataset.shot = String(shot.index);
    block.style.cssText = `left:${(shot.start / made.frames) * 100}%;width:${(shot.frames / made.frames) * 100}%;top:${8 + (shot.index % 2) * 42}px;--hue:${(scenes.indexOf(shot.scene) * 137 + 200) % 360}`;
    const detail = document.createElement("small");
    detail.textContent = `${shot.scene} · ${shot.frames} f`;
    block.append(shot.name, detail);
    const join = shot.transitionIn;
    if (join) {
      const overlap = document.createElement("b");
      overlap.style.width = `${(join.frames / shot.frames) * 100}%`;
      block.append(overlap);
      block.dataset.join = `${join.kind}, ${join.frames} frames`;
    }
    for (const edge of ["head", "tail"]) {
      const handle = document.createElement("i");
      handle.className = edge;
      block.append(handle);
    }
    track.append(block);
  }
  const scene = $<HTMLSelectElement>("scene");
  const chosen = scene.value || made.shots[selected]?.scene;
  scene.replaceChildren(...scenes.map((name) => new Option(name)));
  if (chosen !== undefined && scenes.includes(chosen)) scene.value = chosen;
  const seek = input("seek");
  seek.max = String(made.frames - 1);
  seek.disabled = false;
  for (const id of ["play", "save"]) $<HTMLButtonElement>(id).disabled = false;
  $<HTMLButtonElement>("undo").disabled = history.past.length === 0;
  $<HTMLButtonElement>("redo").disabled = history.future.length === 0;
  $<HTMLFieldSetElement>("inspector").disabled = false;
  $("title").textContent =
    `${made.name ?? fileName} · ${made.fps} fps · ${made.frames} frames (${made.seconds.toFixed(2)} s)` +
    (history.present === saved ? "" : " · unsaved");
  document.body.dataset.frames = String(made.frames);
  select(selected);
  draw();
}

/** An edit, kept where the compiler takes the movie it makes. */
function apply(
  edit: (spec: MovieSpec, timeline: MovieTimeline) => MovieSpec,
  then = selected,
): void {
  if (!history || !timeline) return;
  try {
    const before = history.present;
    const next = edit(before, timeline);
    message = "";
    if (next !== before) {
      compileMovie(next);
      history = commit(history, next);
      selected = then;
      // Kept, as the movie's own durations allow it; told, where the shapes
      // as they are do not.
      const lost = newlyUnrenderable(renderCheck(before), renderCheck(next));
      if (lost.length)
        message = `That edit was kept, but ${lost.join(", ")} cannot render now: undo takes it back.`;
    }
  } catch (error) {
    message = errorText(error);
  }
  rebuild();
}

function travel(step: (history: History) => History): void {
  if (!history) return;
  history = step(history);
  message = "";
  rebuild();
}

// ---- Files ---------------------------------------------------------------

/** Reads the scripts of the movie's scenes out of the chosen folder, and
 *  builds each once to measure how long it plays. False where another reading
 *  began meanwhile, which then has the page. */
async function linkShapes(): Promise<boolean> {
  const mine = ++linking;
  dropStages();
  scripts.clear();
  if (!history) return true;
  const { scenes } = history.present;
  const found = resolveSources(scenes, [...shapeFiles.keys()]);
  const read = new Map<string, string>();
  const unread = new Map<string, string>();
  for (const [scene, path] of found) {
    const file = shapeFiles.get(path);
    if (!file) continue;
    try {
      read.set(scene, await file.text());
    } catch (error) {
      // (A file moved or locked since it was chosen.)
      unread.set(scene, `${path} could not be read: ${errorText(error)}`);
    }
  }
  if (mine !== linking) return false;
  for (const [scene, script] of read) scripts.set(scene, script);
  for (const [scene, why] of unread) {
    scripts.set(scene, "");
    broken.set(scene, why);
  }
  // Last to first, so the scenes kept built are the ones played first; a
  // task each, for the page to answer in between.
  for (const scene of [...scenes].reverse()) {
    if (!read.has(scene.name)) continue;
    stageFor(scene.name);
    await new Promise((done) => setTimeout(done));
    if (mine !== linking) return false;
  }
  return true;
}

async function openMovie(file: File): Promise<void> {
  try {
    if (file.size > MOST_MOVIE_BYTES) throw new Error("The movie is too large");
    const spec = parseMovie(await file.text());
    setPlaying(false);
    history = startHistory(spec);
    saved = spec;
    fileName = file.name;
    frame = selected = 0;
    message = "";
  } catch (error) {
    // The movie that was open, if one was, stays as it is.
    message = `${file.name} was not opened. ${errorText(error)}`;
    notice();
    return;
  }
  // Shown at once, as slates; then with its shapes, read and measured.
  dropStages();
  scripts.clear();
  rebuild();
  if (await linkShapes()) rebuild();
}

async function openShapes(files: readonly File[]): Promise<void> {
  shapeFiles.clear();
  for (const file of files.slice(0, MOST_FOLDER_FILES)) {
    if (!/\.shape$/i.test(file.name) || file.size > MOST_SHAPE_BYTES) continue;
    shapeFiles.set(file.webkitRelativePath || file.name, file);
  }
  if (!(await linkShapes())) return;
  message = shapeFiles.size ? "" : "No .shape files were found there.";
  if (history) rebuild();
  else notice();
}

interface SaveHandle {
  name: string;
  createWritable(): Promise<{
    write(text: string): Promise<void>;
    close(): Promise<void>;
  }>;
}

async function save(): Promise<void> {
  if (!history) return;
  const spec = history.present;
  const text = serializeMovie(spec);
  const picker = (
    window as { showSaveFilePicker?: (options: object) => Promise<SaveHandle> }
  ).showSaveFilePicker;
  try {
    if (picker) {
      const handle = await picker({
        suggestedName: fileName,
        types: [{ accept: { "application/json": [".json"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      fileName = handle.name;
    } else {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([text], { type: "application/json" }),
      );
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    saved = spec;
    message = "";
  } catch (error) {
    if ((error as Error).name === "AbortError") return;
    message = `Not saved. ${errorText(error)}`;
  }
  rebuild();
}

// ---- Controls ------------------------------------------------------------

const options = (id: string, values: readonly string[]): void =>
  $(id).replaceChildren(...values.map((value) => new Option(value)));
options("kind", MOVIE_TRANSITIONS);
options("direction", MOVIE_WIPE_DIRECTIONS);
options("order", MOVIE_LUMA_ORDERS);
options("ease", MOVIE_TRANSITION_EASES);

$("open").onclick = () => {
  if (history && history.present !== saved)
    if (!confirm("Open another movie and lose the unsaved edits?")) return;
  input("movie-file").click();
};
$("folder").onclick = () => input("shape-files").click();
input("movie-file").onchange = (event) => {
  const picked = event.target as HTMLInputElement;
  const file = picked.files?.[0];
  picked.value = "";
  if (file) void openMovie(file);
};
input("shape-files").onchange = (event) => {
  const picked = event.target as HTMLInputElement;
  const files = [...(picked.files ?? [])];
  picked.value = "";
  void openShapes(files);
};
$("save").onclick = () => void save();
$("undo").onclick = () => travel(undo);
$("redo").onclick = () => travel(redo);
$("play").onclick = () => setPlaying(!playing);
input("seek").oninput = () => seekTo(Number(input("seek").value));

const number = (id: string): number | undefined => {
  const value = input(id).value.trim();
  return value === "" || !Number.isFinite(Number(value))
    ? undefined
    : Number(value);
};
for (const key of ["in", "frames", "speed"] as const)
  input(key).onchange = () => {
    const value = number(key);
    if (value === undefined) return select(selected);
    apply((spec, made) => retimeShot(spec, made, selected, { [key]: value }));
  };

function changeTransition(): void {
  if (!timeline) return;
  const shot = timeline.shots[selected];
  const before = timeline.shots[selected - 1];
  if (!shot || !before) return;
  const kind = input("kind").value as MovieTransitionSpec["kind"];
  // A new transition is as long as the two shots have to spare, 12 at most.
  const room = Math.min(
    12,
    shot.frames - (shot.transitionOut?.frames ?? 0),
    before.frames - (before.transitionIn?.frames ?? 0),
  );
  const ease = input("ease").value as "linear" | "smooth";
  const direction = input("direction").value as "right";
  const softness =
    kind === "luma" && shot.transitionIn?.kind === "luma"
      ? number("softness")
      : undefined;
  apply((spec) =>
    setTransition(spec, selected, {
      kind,
      frames: (shot.transitionIn && number("overlap")) || Math.max(1, room),
      ...(kind === "wipe" && direction !== "right" ? { direction } : {}),
      // (A luma's own two, kept only where they are not what it would be
      // without them; a softness the compiler refuses is refused there.)
      ...(kind === "luma" && input("order").value === "dark"
        ? { order: "dark" as const }
        : {}),
      ...(softness !== undefined && softness !== DEFAULT_MOVIE_LUMA_SOFTNESS
        ? { softness }
        : {}),
      ...(ease === "smooth" ? { ease } : {}),
    }),
  );
}
for (const id of ["kind", "overlap", "direction", "order", "softness", "ease"])
  $(id).onchange = changeTransition;

$("earlier").onclick = () =>
  apply((spec) => moveShot(spec, selected, selected - 1), selected - 1);
$("later").onclick = () =>
  apply((spec) => moveShot(spec, selected, selected + 1), selected + 1);
$("remove").onclick = () => apply((spec) => removeShot(spec, selected));
$("duplicate").onclick = () =>
  apply((spec) => duplicateShot(spec, selected), selected + 1);
// A new shot goes after the selected one, and is then the one selected.
$("insert").onclick = () =>
  apply(
    (spec, made) => insertShot(spec, made, selected + 1, input("scene").value),
    selected + 1,
  );
input("name").maxLength = MOST_NAME_LENGTH;
input("name").onchange = () =>
  apply((spec) => renameShot(spec, selected, input("name").value));

// The track: a press on a shot selects it, a drag of its body moves it among
// the others and a drag of an end trims it; anywhere else moves the playhead.
let drag:
  | { mode: "scrub" }
  | {
      mode: "move" | "head" | "tail";
      block: HTMLElement;
      index: number;
      x: number;
    }
  | undefined;
const framesAcross = (pixels: number): number =>
  timeline
    ? (pixels / track.getBoundingClientRect().width) * timeline.frames
    : 0;

track.onpointerdown = (event) => {
  if (!timeline || event.button !== 0) return;
  const target = event.target as HTMLElement;
  const block = target.closest<HTMLElement>(".shot");
  track.setPointerCapture(event.pointerId);
  if (!block) {
    drag = { mode: "scrub" };
    seekTo(framesAcross(event.clientX - track.getBoundingClientRect().left));
    return;
  }
  const index = Number(block.dataset.shot);
  const mode = target.matches("i.head")
    ? "head"
    : target.matches("i.tail")
      ? "tail"
      : "move";
  drag = { mode, block, index, x: event.clientX };
  select(index);
};
track.onpointermove = (event) => {
  const made = timeline;
  if (!drag || !made) return;
  if (drag.mode === "scrub")
    return seekTo(
      framesAcross(event.clientX - track.getBoundingClientRect().left),
    );
  const shot = made.shots[drag.index];
  if (!shot) return;
  const pixels = event.clientX - drag.x;
  const by = Math.round(framesAcross(pixels));
  // Shown where it is dragged; the edit is made when it is let go.
  if (drag.mode !== "tail") drag.block.style.translate = `${pixels}px`;
  if (drag.mode !== "move") {
    const frames = shot.frames + (drag.mode === "tail" ? by : -by);
    drag.block.style.width = `${(Math.max(1, frames) / made.frames) * 100}%`;
  }
};
track.onpointerup = track.onpointercancel = (event) => {
  const done = drag;
  drag = undefined;
  if (!done || done.mode === "scrub" || !timeline) return;
  const pixels = event.clientX - done.x;
  const by = Math.round(framesAcross(pixels));
  if (event.type === "pointercancel" || Math.abs(pixels) < 4) return rebuild();
  const { index, mode } = done;
  if (mode !== "move")
    return apply((spec, made) => trimShot(spec, made, index, mode, by));
  // Dropped among the others: after every one whose middle it has passed.
  const at = framesAcross(event.clientX - track.getBoundingClientRect().left);
  const to = timeline.shots.filter(
    (shot) => shot.index !== index && (shot.start + shot.end) / 2 < at,
  ).length;
  apply((spec) => moveShot(spec, index, to), to);
};

window.addEventListener("keydown", (event) => {
  const typing = (event.target as HTMLElement).matches("input, select");
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && (key === "z" || key === "y")) {
    event.preventDefault();
    travel(key === "y" || event.shiftKey ? redo : undo);
  } else if (typing || event.metaKey || event.ctrlKey) return;
  else if (key === " ") {
    // (A button in focus is pressed by the space bar itself.)
    if ((event.target as HTMLElement).matches("button")) return;
    event.preventDefault();
    setPlaying(!playing);
  } else if (key === "arrowleft" || key === "arrowright") {
    event.preventDefault();
    setPlaying(false);
    seekTo(frame + (key === "arrowleft" ? -1 : 1));
  }
});
window.addEventListener("beforeunload", (event) => {
  if (history && history.present !== saved) event.preventDefault();
});
