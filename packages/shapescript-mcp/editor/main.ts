// The movie editor's page: a `.movie.json` and the shapes it names, both files
// its user picks, drawn frame by frame on the view's own stages (one a scene),
// and a track of the shots to reorder, trim, retime and join. The edits are
// model.ts's; the timeline compiler decides whether each stands. Beside the
// shots are two tracks of their own (tracks.ts): subtitles, shown over the
// picture, and sound cues, heard once the sound is turned on.
import {
  DEFAULT_MOVIE_LUMA_SOFTNESS,
  MOVIE_LUMA_ORDERS,
  MOVIE_TRANSITION_EASES,
  MOVIE_TRANSITIONS,
  MOVIE_WIPE_DIRECTIONS,
  animationOf,
  astToThreeJS,
  compileMovie,
  disposeObject3D,
  ensureCsgEngine,
  lumaDissolve,
  parseShapeScript,
  sampleMovieFrame,
  sceneInfoOf,
  searchCameraShots,
  type MovieFrameLayer,
  type MovieSpec,
  type MovieTimeline,
  type MovieTransitionSpec,
} from "@gui-chat-plugin/shapescript";
import { renderModelAudio } from "@gui-chat-plugin/shapescript/sound";
import { makeStage, type Stage } from "../src/view/stage";
import { applyCameraShot, changedShapes } from "./camera";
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
import {
  CUE_LAYERS,
  MOST_TRACK_BYTES,
  NO_CUES,
  addCue,
  addSubtitle,
  captionText,
  cueLevel,
  cueSpan,
  parseCues,
  parseVtt,
  removeCue,
  removeSubtitle,
  serializeCues,
  serializeVtt,
  setCue,
  setSubtitle,
  subtitlesAt,
  type AudioCue,
  type CueLayer,
  type CueSheet,
  type Subtitle,
} from "./tracks";
import { EXAMPLE_ID, exampleFiles, parseExample } from "./example";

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
const lanes = $("lanes");

/** What the page edits: the movie, the two tracks kept in files of their
 *  own, and the shapes given a camera (their whole text, by their path in the
 *  folder). One history holds them all. */
interface Doc {
  spec: MovieSpec;
  cues: CueSheet;
  subtitles: readonly Subtitle[];
  shapes: Readonly<Record<string, string>>;
}
type Part = keyof Doc;
const PARTS = ["spec", "cues", "subtitles", "shapes"] as const;
const PART_NAMES = {
  spec: "movie",
  cues: "cues",
  subtitles: "subtitles",
  shapes: "shapes",
};

let history: History<Doc> | undefined;
let timeline: MovieTimeline | undefined;
/** Each part as its file last had it. */
let saved: Doc | undefined;
let fileName = "untitled.movie.json";
const trackNames = { cues: "", subtitles: "" };
/** The subtitle or cue the lower inspector shows. */
let item: { kind: "subtitle" | "cue"; index: number } | undefined;
let frame = 0;
let selected = 0;
let playing: { from: number; at: number } | undefined;
let message = "";

/** The chosen folder's `.shape` files by path, and each scene's script. */
const shapeFiles = new Map<string, File>();
const scripts = new Map<string, string>();
/** Each scene's file in the folder, and each file's text as it was read. */
const paths = new Map<string, string>();
const fileTexts = new Map<string, string>();
/** A camera being tried on a shape: drawn, and in no history yet. */
let pending: { path: string; text: string } | undefined;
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

/** The parts edited since their files were read or written. */
const unsaved = (): Part[] =>
  PARTS.filter((part) => history && history.present[part] !== saved?.[part]);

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

/** The shapes read are forgotten, and a camera being tried with them. */
function forgetShapes(): void {
  dropStages();
  scripts.clear();
  paths.clear();
  fileTexts.clear();
  pending = undefined;
}

/** A shape's text as the page now has it: its file's, or with the camera it
 *  was given. */
const shapeText = (path: string): string | undefined =>
  history?.present.shapes[path] ?? fileTexts.get(path);

/** Each scene's script made what its shape's text now is (a camera tried,
 *  applied or undone): one that changed is built again, and measured. */
function syncShapes(): void {
  for (const [scene, path] of paths) {
    const text = pending?.path === path ? pending.text : shapeText(path);
    if (text === undefined || scripts.get(scene) === text) continue;
    scripts.set(scene, text);
    const old = stages.get(scene);
    old?.stage.dispose();
    old?.holder.remove();
    stages.delete(scene);
    broken.delete(scene);
    measured.delete(scene);
    stageFor(scene);
  }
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
  const head = `${((frame + 0.5) / timeline.frames) * 100}%`;
  $("playhead").style.left = $("lanehead").style.left = head;
  $("caption").textContent = subtitlesAt(
    history?.present.subtitles ?? [],
    sample.time,
  )
    .map((one) => captionText(one.text))
    .join("\n");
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
let noticedOf: Doc | undefined;
function notice(): void {
  const spec = history?.present.spec;
  // (Asked every frame drawn; worked out when something it tells changed.)
  const state = `${message}\n${scripts.size}\n${[...measured]}\n${[...broken.keys()]}\n${soundOn}${sounds.size}`;
  if (state === noticed && history?.present === noticedOf) return;
  [noticed, noticedOf] = [state, history?.present];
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
    lines.push(...silent());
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
  sound();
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
  sound();
  draw();
}

function select(index: number): void {
  selected = index;
  for (const block of track.querySelectorAll<HTMLElement>(".shot"))
    block.classList.toggle("selected", Number(block.dataset.shot) === index);
  const spec = history?.present.spec.shots[index];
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
  syncShapes();
  // As it will render: with the shapes' lengths as measured, where they fit.
  const made = renderCheck(history.present.spec).timeline;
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
  for (const id of ["play", "save", ...TRACK_BUTTONS])
    $<HTMLButtonElement>(id).disabled = false;
  $<HTMLButtonElement>("undo").disabled = history.past.length === 0;
  $<HTMLButtonElement>("redo").disabled = history.future.length === 0;
  $<HTMLFieldSetElement>("inspector").disabled = false;
  $<HTMLButtonElement>("shot-cancel").disabled = !pending;
  $<HTMLButtonElement>("save-shapes").disabled = !unsaved().includes("shapes");
  const edited = unsaved().map((part) => PART_NAMES[part]);
  $("title").textContent =
    `${made.name ?? fileName} · ${made.fps} fps · ${made.frames} frames (${made.seconds.toFixed(2)} s)` +
    (edited.length ? ` · unsaved ${edited.join(", ")}` : "");
  document.body.dataset.frames = String(made.frames);
  select(selected);
  lay();
  sound();
  draw();
}

/** An edit, kept where the compiler takes the movie it makes. */
function apply(
  edit: (spec: MovieSpec, timeline: MovieTimeline) => MovieSpec,
  then = selected,
): void {
  if (!history || !timeline) return;
  pending = undefined;
  try {
    const before = history.present.spec;
    const next = edit(before, timeline);
    message = "";
    if (next !== before) {
      compileMovie(next);
      history = commit(history, { ...history.present, spec: next });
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

function travel(step: (history: History<Doc>) => History<Doc>): void {
  if (!history) return;
  pending = undefined;
  history = step(history);
  message = "";
  rebuild();
}

// ---- Camera --------------------------------------------------------------

/** The presets the search finds, best first: those that need no more than a
 *  name (a `path` needs its points, which are an edit to the file). */
function listShots(): void {
  const found = searchCameraShots(input("shot-search").value).filter(
    (preset) => !preset.params.some((param) => param.required),
  );
  $("shot-preset").replaceChildren(
    ...found.map((preset) => {
      const option = new Option(preset.title, preset.name);
      option.title = preset.description;
      return option;
    }),
  );
  for (const id of ["shot-preview", "shot-apply"])
    $<HTMLButtonElement>(id).disabled = found.length === 0;
}

/** The chosen preset as the camera of the selected shot's shape, over the
 *  span of the source the shot plays: tried on the stage (`keep` false), where
 *  **Cancel** puts the shape back, or applied, as an edit undo takes back. The
 *  file is not written until its shapes are saved. */
function shoot(keep: boolean): void {
  const shot = timeline?.shots[selected];
  if (!history || !shot) return;
  pending = undefined;
  try {
    const path = paths.get(shot.scene);
    const source = path === undefined ? undefined : shapeText(path);
    if (path === undefined || source === undefined)
      throw new Error(
        `No shape for scene "${shot.scene}": choose the folder that holds it.`,
      );
    const span = shot.sourceOut - shot.sourceIn;
    const made = applyCameraShot(source, input("shot-preset").value, {
      start: Math.max(0, shot.sourceIn),
      duration: span > 0 ? span : 4,
    });
    const what = `${made.shot.shots.join(", ")} on ${path} (${made.replaced === null ? "a camera block added" : "its camera block replaced"})`;
    if (keep) {
      const { spec } = history.present;
      const before = renderCheck(spec);
      const shapes = { ...history.present.shapes, [path]: made.text };
      history = commit(history, { ...history.present, shapes });
      syncShapes();
      const lost = newlyUnrenderable(before, renderCheck(spec));
      message =
        `Applied ${what}: Save shapes… writes it, undo takes it back.` +
        (lost.length ? ` ${lost.join(", ")} cannot render now.` : "");
    } else {
      pending = { path, text: made.text };
      message = `Trying ${what}: Apply keeps it, Cancel puts the shape back.`;
    }
  } catch (error) {
    message = errorText(error);
  }
  rebuild();
}

// ---- Tracks --------------------------------------------------------------

const TRACK_BUTTONS = [
  "add-subtitle",
  "open-vtt",
  "save-vtt",
  "add-cue",
  "open-cues",
  "save-cues",
  "sound",
];
const CUE_NUMBERS = [
  "at",
  "gain",
  "trim",
  "duration",
  "fadeIn",
  "fadeOut",
] as const;

/** Made at the first press of the sound button, and not before: a page that
 *  was only opened makes no sound. */
let audio: AudioContext | undefined;
let soundOn = false;
/** Each shape's sound by its path in the folder, or why it has none. */
const sounds = new Map<string, AudioBuffer | string>();
const voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];

/** The file in the folder each cue's `source` is, by the cue's place. */
function cuePaths(): (string | undefined)[] {
  const cues = history?.present.cues.cues ?? [];
  const found = resolveSources(
    cues.map((cue, index) => ({ name: String(index), source: cue.source })),
    [...shapeFiles.keys()],
  );
  return cues.map((_, index) => found.get(String(index)));
}

/** Each cue's sound; why it has none; or nothing, where none was asked for. */
const cueSounds = (): (AudioBuffer | string | undefined)[] =>
  cuePaths().map((path) =>
    path === undefined ? "it is not in the shapes folder" : sounds.get(path),
  );

/** The cues that cannot be heard, once the sound is on. */
function silent(): string[] {
  if (!soundOn || !history) return [];
  const made = cueSounds();
  const lines = history.present.cues.cues.flatMap((cue, index) =>
    typeof made[index] === "string"
      ? [`No sound for ${cue.source}: ${made[index]}`]
      : [],
  );
  return [...new Set(lines)];
}

/** A shape's sound, as the viewers play it: its `jingle` and recorded lines. */
async function soundOf(
  file: File,
  context: AudioContext,
): Promise<AudioBuffer | string> {
  try {
    await ensureCsgEngine();
    const model = astToThreeJS(parseShapeScript(await file.text()));
    try {
      const mixed = await renderModelAudio(
        sceneInfoOf(model),
        animationOf(model)?.duration ?? 0,
      );
      if (!mixed) return "it has no jingle and no recorded line";
      const { audio: channels, sampleRate } = mixed;
      const buffer = context.createBuffer(2, channels[0].length, sampleRate);
      channels.forEach((channel, index) =>
        buffer.copyToChannel(channel, index),
      );
      return buffer;
    } finally {
      disposeObject3D(model);
    }
  } catch (error) {
    return errorText(error);
  }
}

/** Renders the sounds the cues name and the page has not yet, with the sound
 *  on: then the cues are as long on their lanes as they sound. */
async function hear(): Promise<void> {
  if (!audio || !soundOn) return;
  let made = false;
  for (const path of new Set(cuePaths())) {
    const file = path === undefined ? undefined : shapeFiles.get(path);
    if (path === undefined || !file || sounds.has(path)) continue;
    const rendered = await soundOf(file, audio);
    // (Another folder chosen meanwhile.)
    if (shapeFiles.get(path) !== file) return;
    sounds.set(path, rendered);
    made = true;
  }
  if (made && history) rebuild();
}

/** What is heard from the playhead on: every cue still to sound, started at
 *  its time with its gain and fades. Nothing unless the movie is playing with
 *  the sound on; whatever sounded before is stopped. */
function sound(): void {
  for (const { source, gain } of voices.splice(0)) {
    source.stop();
    gain.disconnect();
  }
  const context = audio;
  if (!context || !soundOn || !playing || !timeline || !history) return;
  const now = context.currentTime + 0.02;
  const time =
    playing.from / timeline.fps + (performance.now() - playing.at) / 1000;
  const made = cueSounds();
  history.present.cues.cues.forEach((cue, index) => {
    const buffer = made[index];
    if (!(buffer instanceof AudioBuffer)) return;
    const { from, until, fadeIn, fadeOut } = cueSpan(cue, buffer.duration);
    const start = Math.max(time, from);
    if (until - start < 0.005) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    const level = (at: number) => cueLevel(cue, at, buffer.duration);
    gain.gain.setValueAtTime(level(start), now + start - time);
    for (const knot of [from + fadeIn, until - fadeOut, until])
      if (knot > start)
        gain.gain.linearRampToValueAtTime(level(knot), now + knot - time);
    source.connect(gain).connect(context.destination);
    source.start(
      now + start - time,
      (cue.trim ?? 0) + start - from,
      until - start,
    );
    voices.push({ source, gain });
  });
}

/** The lower inspector, for the subtitle or cue selected. */
function showItem(): void {
  const doc = history?.present;
  const at = item?.index ?? 0;
  const subtitle = item?.kind === "subtitle" ? doc?.subtitles[at] : undefined;
  const cue = item?.kind === "cue" ? doc?.cues.cues[at] : undefined;
  $<HTMLFieldSetElement>("item").disabled = !subtitle && !cue;
  $("subtitle-fields").hidden = !subtitle;
  $("cue-fields").hidden = !cue;
  $("item-name").textContent = subtitle
    ? `Subtitle ${at + 1}`
    : cue
      ? `Cue ${at + 1} · ${cue.layer}`
      : "No subtitle or cue selected";
  if (subtitle) {
    input("sub-start").value = String(+subtitle.start.toFixed(3));
    input("sub-end").value = String(+subtitle.end.toFixed(3));
    input("sub-text").value = subtitle.text;
  }
  if (cue) {
    const shown = { gain: 1, trim: 0, fadeIn: 0, fadeOut: 0, ...cue };
    input("cue-source").value = cue.source;
    input("cue-layer").value = cue.layer;
    for (const key of CUE_NUMBERS)
      input(`cue-${key}`).value = String(shown[key] ?? "");
  }
}

/** The lanes made again: the subtitles on the first, and the cues on their
 *  layer's. A cue with no `duration` ends where its sound does, once that
 *  was rendered, and is open to the movie's end until then. */
function lay(): void {
  for (const old of lanes.querySelectorAll(".item")) old.remove();
  if (!history || !timeline) return;
  const { cues, subtitles } = history.present;
  const length = timeline.seconds;
  const there = item?.kind === "cue" ? cues.cues : subtitles;
  if (item && !there[item.index]) item = undefined;
  const put = (
    kind: "subtitle" | "cue",
    index: number,
    row: number,
    from: number,
    until: number,
    label: string,
  ): void => {
    const block = document.createElement("div");
    const picked = item?.kind === kind && item.index === index;
    block.className = `item${picked ? " selected" : ""}${until === Infinity ? " open" : ""}`;
    block.dataset.kind = kind;
    block.dataset.index = String(index);
    const width = Math.max(0, Math.min(until, length) - from) / length;
    block.style.cssText = `left:${(from / length) * 100}%;width:${width * 100}%;top:${row * 22 + 1}px;--hue:${row * 70 + 30}`;
    block.textContent = block.title = label;
    lanes.append(block);
  };
  subtitles.forEach((one, index) =>
    put("subtitle", index, 0, one.start, one.end, captionText(one.text)),
  );
  const made = cueSounds();
  cues.cues.forEach((cue, index) => {
    const heard = made[index];
    const sourceSeconds =
      heard instanceof AudioBuffer ? heard.duration : Infinity;
    const { until } = cueSpan(cue, sourceSeconds);
    const row = 1 + CUE_LAYERS.indexOf(cue.layer);
    put("cue", index, row, cue.at, until, cue.source);
  });
  showItem();
}

/** An edit to a track, kept where the track allows it; `index` is the place
 *  of the subtitle or cue then selected, where one is. */
function change(
  edit: (doc: Doc) => Partial<Doc> & { index?: number },
  kind = item?.kind,
): void {
  if (!history) return;
  pending = undefined;
  try {
    const { index, ...parts } = edit(history.present);
    history = commit(history, { ...history.present, ...parts });
    item = index === undefined || !kind ? undefined : { kind, index };
    message = "";
  } catch (error) {
    message = errorText(error);
  }
  rebuild();
  void hear();
}

// ---- Files ---------------------------------------------------------------

/** Reads the scripts of the movie's scenes out of the chosen folder, and
 *  builds each once to measure how long it plays. False where another reading
 *  began meanwhile, which then has the page. */
async function linkShapes(): Promise<boolean> {
  const mine = ++linking;
  forgetShapes();
  if (!history) return true;
  const { scenes } = history.present.spec;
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
  for (const [scene, script] of read) {
    const path = found.get(scene) ?? "";
    paths.set(scene, path);
    fileTexts.set(path, script);
    scripts.set(scene, shapeText(path) ?? script);
  }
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
    history = startHistory<Doc>({
      spec,
      cues: NO_CUES,
      subtitles: [],
      shapes: {},
    });
    saved = history.present;
    fileName = file.name;
    const stem = file.name.replace(/(\.movie)?\.json$/i, "");
    trackNames.cues = `${stem}.cues.json`;
    trackNames.subtitles = `${stem}.vtt`;
    item = undefined;
    frame = selected = 0;
    message = "";
  } catch (error) {
    // The movie that was open, if one was, stays as it is.
    message = `${file.name} was not opened. ${errorText(error)}`;
    notice();
    return;
  }
  // Shown at once, as slates; then with its shapes, read and measured.
  forgetShapes();
  rebuild();
  if (await linkShapes()) rebuild();
}

async function openShapes(files: readonly File[]): Promise<void> {
  shapeFiles.clear();
  for (const file of files.slice(0, MOST_FOLDER_FILES)) {
    if (!/\.shape$/i.test(file.name) || file.size > MOST_SHAPE_BYTES) continue;
    shapeFiles.set(file.webkitRelativePath || file.name, file);
  }
  sounds.clear();
  $("shape-names").replaceChildren(
    ...[...shapeFiles.keys()].map((path) => new Option(path)),
  );
  if (!(await linkShapes())) return;
  void hear();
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

/** Text written to a file of its user's choosing, through the browser's save
 *  dialog (a download where the browser has none): the name it was given. */
async function write(
  text: string,
  name: string,
  type: string,
  ending: string,
): Promise<string> {
  const picker = (
    window as { showSaveFilePicker?: (options: object) => Promise<SaveHandle> }
  ).showSaveFilePicker;
  if (picker) {
    const handle = await picker({
      suggestedName: name,
      types: [{ accept: { [type]: [ending] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return handle.name;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return name;
}

/** The movie, one of its tracks, or the shapes given a camera, each written
 *  to a file of its own: a shape under its own name, wherever its user says
 *  (over the file it was read from only where they choose that file). */
async function save(part: Part = "spec"): Promise<void> {
  if (!history || !saved) return;
  const doc = history.present;
  const json = ["application/json", ".json"] as const;
  try {
    if (part === "spec")
      fileName = await write(serializeMovie(doc.spec), fileName, ...json);
    else if (part === "shapes")
      for (const [path, text] of changedShapes(doc.shapes, saved.shapes, (at) =>
        fileTexts.get(at),
      ))
        await write(
          text,
          path.split("/").pop() ?? path,
          "text/plain",
          ".shape",
        );
    else if (part === "cues")
      trackNames.cues = await write(
        serializeCues(doc.cues),
        trackNames.cues,
        ...json,
      );
    else
      trackNames.subtitles = await write(
        serializeVtt(doc.subtitles),
        trackNames.subtitles,
        "text/vtt",
        ".vtt",
      );
    saved = { ...saved, [part]: doc[part] };
    // (A movie's file has none of its shapes in it.)
    message =
      part === "spec" && unsaved().includes("shapes")
        ? "The movie was saved, but not the shapes given a camera: Save shapes… writes them."
        : "";
  } catch (error) {
    if ((error as Error).name === "AbortError") return;
    message = `Not saved. ${errorText(error)}`;
  }
  rebuild();
}

/** A track read from a file, in place of the one there was: an edit like any
 *  other (undo brings the old one back), and as saved as its file. */
async function openTrack(
  part: "cues" | "subtitles",
  file: File,
): Promise<void> {
  if (!history || !saved) return;
  try {
    if (file.size > MOST_TRACK_BYTES) throw new Error("The file is too large");
    pending = undefined;
    const text = await file.text();
    const read = part === "cues" ? parseCues(text) : parseVtt(text);
    history = commit(history, { ...history.present, [part]: read });
    saved = { ...saved, [part]: read };
    trackNames[part] = file.name;
    item = undefined;
    message = "";
  } catch (error) {
    message = `${file.name} was not opened. ${errorText(error)}`;
  }
  rebuild();
  void hear();
}

// ---- Controls ------------------------------------------------------------

const options = (id: string, values: readonly string[]): void =>
  $(id).replaceChildren(...values.map((value) => new Option(value)));
options("kind", MOVIE_TRANSITIONS);
options("direction", MOVIE_WIPE_DIRECTIONS);
options("order", MOVIE_LUMA_ORDERS);
options("ease", MOVIE_TRANSITION_EASES);

$("open").onclick = () => {
  if (unsaved().length)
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
// An exported page's example (example.ts), where it carries one: a button
// that opens it as the two dialogs would have, and nothing until it is pressed.
const example = parseExample(document.getElementById(EXAMPLE_ID)?.textContent);
if (example) {
  const button = document.createElement("button");
  button.id = "open-example";
  button.textContent = `Open example: ${example.label}`;
  button.onclick = async () => {
    if (unsaved().length)
      if (!confirm("Open the example and lose the unsaved edits?")) return;
    const { movie, shapes } = exampleFiles(example);
    await openShapes(shapes);
    await openMovie(movie);
  };
  $("folder").after(button);
}
$("save").onclick = () => void save();
$("save-shapes").onclick = () => void save("shapes");
input("shot-search").oninput = listShots;
listShots();
$("shot-preview").onclick = () => shoot(false);
$("shot-apply").onclick = () => shoot(true);
$("shot-cancel").onclick = () => {
  pending = undefined;
  message = "";
  rebuild();
};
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

// The tracks: a subtitle or a cue is added at the playhead, and changed in the
// lower inspector.
options("cue-layer", CUE_LAYERS);
const playheadTime = (): number => (timeline ? frame / timeline.fps : 0);
$("add-subtitle").onclick = () =>
  change((doc) => {
    const start = playheadTime();
    return addSubtitle(doc.subtitles, {
      start,
      end: start + 2,
      text: "Subtitle",
    });
  }, "subtitle");
$("add-cue").onclick = () =>
  change((doc) => {
    const first = [...shapeFiles.keys()][0]?.split("/").pop();
    const cues = addCue(doc.cues, {
      source: first ?? "sound.shape",
      at: playheadTime(),
      layer: "effect",
    });
    return { cues, index: cues.cues.length - 1 };
  }, "cue");

function editSubtitle(edit: Partial<Subtitle>): void {
  const at = item;
  if (at?.kind !== "subtitle") return;
  change((doc) => setSubtitle(doc.subtitles, at.index, edit));
}
for (const [id, key] of [
  ["sub-start", "start"],
  ["sub-end", "end"],
] as const)
  input(id).onchange = () => {
    const value = number(id);
    if (value === undefined) return showItem();
    editSubtitle({ [key]: value });
  };
input("sub-text").onchange = () =>
  editSubtitle({ text: input("sub-text").value });

function editCue(edit: { [Key in keyof AudioCue]?: AudioCue[Key] | null }) {
  const at = item;
  if (at?.kind !== "cue") return;
  change((doc) => ({
    cues: setCue(doc.cues, at.index, edit),
    index: at.index,
  }));
}
// (A number taken out is the cue's default again.)
for (const key of CUE_NUMBERS)
  input(`cue-${key}`).onchange = () =>
    editCue({ [key]: number(`cue-${key}`) ?? null });
input("cue-source").onchange = () =>
  editCue({ source: input("cue-source").value.trim() });
input("cue-layer").onchange = () =>
  editCue({ layer: input("cue-layer").value as CueLayer });
$("item-remove").onclick = () => {
  const at = item;
  if (!at) return;
  change((doc) =>
    at.kind === "cue"
      ? { cues: removeCue(doc.cues, at.index) }
      : { subtitles: removeSubtitle(doc.subtitles, at.index) },
  );
};

$("open-vtt").onclick = () => input("vtt-file").click();
$("open-cues").onclick = () => input("cues-file").click();
for (const [id, part] of [
  ["vtt-file", "subtitles"],
  ["cues-file", "cues"],
] as const)
  input(id).onchange = (event) => {
    const picked = event.target as HTMLInputElement;
    const file = picked.files?.[0];
    picked.value = "";
    if (file) void openTrack(part, file);
  };
$("save-vtt").onclick = () => void save("subtitles");
$("save-cues").onclick = () => void save("cues");
$("sound").onclick = () => {
  soundOn = !soundOn;
  if (soundOn) {
    audio ??= new AudioContext();
    void audio.resume();
  }
  $("sound").textContent = `Sound: ${soundOn ? "on" : "off"}`;
  $("sound").setAttribute("aria-pressed", String(soundOn));
  sound();
  notice();
  void hear();
};

// The lanes: a press on a subtitle or a cue selects it and a drag moves it in
// time; anywhere else moves the playhead.
let slide: { block: HTMLElement; x: number } | "scrub" | undefined;
lanes.onpointerdown = (event) => {
  if (!timeline || event.button !== 0) return;
  const block = (event.target as HTMLElement).closest<HTMLElement>(".item");
  lanes.setPointerCapture(event.pointerId);
  if (!block) {
    slide = "scrub";
    seekTo(framesAcross(event.clientX - lanes.getBoundingClientRect().left));
    return;
  }
  item = {
    kind: block.dataset.kind as "subtitle" | "cue",
    index: Number(block.dataset.index),
  };
  for (const one of lanes.querySelectorAll(".item"))
    one.classList.toggle("selected", one === block);
  showItem();
  slide = { block, x: event.clientX };
};
lanes.onpointermove = (event) => {
  if (slide === "scrub")
    seekTo(framesAcross(event.clientX - lanes.getBoundingClientRect().left));
  else if (slide) slide.block.style.translate = `${event.clientX - slide.x}px`;
};
lanes.onpointerup = lanes.onpointercancel = (event) => {
  const done = slide;
  const at = item;
  slide = undefined;
  if (!done || done === "scrub" || !at || !timeline) return;
  const pixels = event.clientX - done.x;
  if (event.type === "pointercancel" || Math.abs(pixels) < 4)
    return void (done.block.style.translate = "");
  // To the hundredth of a second, and no earlier than the movie's start.
  const by = framesAcross(pixels) / timeline.fps;
  const moved = (time: number) =>
    Math.max(0, Math.round((time + by) * 100) / 100);
  change((doc) => {
    const cue = doc.cues.cues[at.index];
    const one = doc.subtitles[at.index];
    if (at.kind === "cue" && cue)
      return {
        cues: setCue(doc.cues, at.index, { at: moved(cue.at) }),
        index: at.index,
      };
    if (at.kind !== "subtitle" || !one) return {};
    const start = moved(one.start);
    return setSubtitle(doc.subtitles, at.index, {
      start,
      end: start + one.end - one.start,
    });
  });
};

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
  const typing = (event.target as HTMLElement).matches(
    "input, select, textarea",
  );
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
  if (unsaved().length) event.preventDefault();
});
