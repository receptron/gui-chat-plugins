// A movie drawn by the deployment: five tools offered only where it gives
// `McpEnv.movie`, a function that renders a job somewhere else. This file
// checks what is asked and what comes back, and does nothing else: it opens
// no file, starts nothing and imports nothing of Node. A job carries the
// movie as data and its scenes as text; a path, an address or a command is
// never read from a caller, and a rendered movie is answered as an opaque id
// the host keeps it under. See ../MOVIE-MCP.md.

import {
  MovieTimelineError,
  compileMovie,
  type MovieSpec,
  type MovieTimeline,
} from "@gui-chat-plugin/shapescript";
import type { ToolResult } from "./mcp";

export const STORYBOARD_TOOL = "render_storyboard";
export const RENDER_MOVIE_TOOL = "render_movie";
export const RENDER_PREVIEW_TOOL = "render_preview";
export const RENDER_SHOT_TOOL = "render_shot";
export const REVIEW_MOVIE_TOOL = "review_movie";

/** The most scenes a movie is rendered with, and the longest one's text. */
export const MOST_MOVIE_SCENES = 16;
export const MOST_SCENE_BYTES = 200_000;
/** The longest movie as JSON text, the most shots, and the longest it runs. */
export const MOST_MOVIE_JSON = 100_000;
export const MOST_RENDER_SHOTS = 200;
export const MOST_RENDER_FPS = 60;
export const MOST_MOVIE_SECONDS = 300;
/** The picture: even sides, so any encoder takes them. */
export const LEAST_MOVIE_SIDE = 64;
export const MOST_MOVIE_WIDTH = 1920;
export const MOST_MOVIE_HEIGHT = 1080;
/** The largest picture and report a host's answer may carry. */
export const MOST_BOARD_BYTES = 8_000_000;
export const MOST_REPORT_JSON = 64_000;

/** A scene's or a shot's name here: it may become an argument of a program,
 *  so it starts with a letter or a digit and has nothing a path has. The
 *  letters and digits are any script's (`場面-1`), with their combining
 *  marks; no control character, separator or other punctuation. */
const NAME = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.-]{0,63}$/u;
/** A scene's `source` here: a plain file name. It is never opened. */
const SOURCE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}\.shape$/i;
/** What a host keeps a movie under: nothing of a path or an address. */
export const MOVIE_ARTIFACT = /^[A-Za-z0-9_-]{8,128}$/;

/** What the host is asked to do. `movie.scenes[n].source` is a name this
 *  server made (`scene-1.shape`); the text of each is in `scenes`, by the
 *  scene's name. */
export type MovieJob =
  | (MovieInput & { kind: "storyboard" })
  | (MovieInput & {
      kind: "movie";
      draft: boolean;
      /** One shot's name, where only that shot is rendered. */
      shot?: string;
      /** The music, as `.shape` text. */
      audio?: string;
    })
  | { kind: "review"; artifact: string };
type MovieInput = {
  movie: MovieSpec;
  scenes: Record<string, string>;
  width: number;
  height: number;
};

/** What the host answers. `artifact` is its own id for the movie it keeps
 *  (`MOVIE_ARTIFACT`); a `report` is plain JSON with no path in it. */
export type MovieResult =
  | { kind: "storyboard"; png: Uint8Array }
  | { kind: "movie"; artifact: string; bytes?: number; report?: unknown }
  | { kind: "review"; report: unknown; sheet?: Uint8Array };
export type MovieHost = (job: MovieJob) => Promise<MovieResult>;

const movieInput = {
  movie: {
    type: "object",
    description:
      'The movie: { fps, scenes: [{ name, duration? }], shots: [{ scene, in?, out?, frames?, speed?, handles?, transition? }] }, as get_timeline takes it. A scene needs no `source`: its text is in `scenes`. One given is a plain file name ending in ".shape", never a path or an address.',
  },
  scenes: {
    type: "object",
    description:
      "The ShapeScript text of every scene, by the scene's name. Each names no file by a path or an address.",
    additionalProperties: {
      type: "string",
      minLength: 1,
      maxLength: MOST_SCENE_BYTES,
    },
    maxProperties: MOST_MOVIE_SCENES,
  },
  width: {
    type: "integer",
    minimum: LEAST_MOVIE_SIDE,
    maximum: MOST_MOVIE_WIDTH,
    default: 640,
    description: "Even.",
  },
  height: {
    type: "integer",
    minimum: LEAST_MOVIE_SIDE,
    maximum: MOST_MOVIE_HEIGHT,
    default: 360,
    description: "Even.",
  },
};
const audioInput = {
  type: "string",
  minLength: 1,
  maxLength: MOST_SCENE_BYTES,
  description: "The music, as the text of a `.shape` that makes sound.",
};
const shotInput = {
  type: "string",
  minLength: 1,
  maxLength: 64,
  description: "The shot's name (`shot-<n>`, from 1, where it was given none).",
};
const draftInput = {
  type: "boolean",
  default: false,
  description: "Render it quickly and roughly.",
};
const LIMITS = `At most ${MOST_MOVIE_SCENES} scenes, ${MOST_RENDER_SHOTS} shots, ${MOST_RENDER_FPS} fps and ${MOST_MOVIE_SECONDS} s.`;
const KEPT = `Answers JSON { artifact, kind, duration, frames, fps, width, height }: \`artifact\` is the id the host keeps the movie under (pass it to ${REVIEW_MOVIE_TOOL}), not a file or an address, and \`duration\` is in seconds.`;
const makes = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: false,
};
const reads = { ...makes, readOnlyHint: true, idempotentHint: true };
const taking = (
  more: Record<string, unknown> = {},
  required: string[] = [],
) => ({
  type: "object",
  properties: { ...movieInput, ...more },
  required: ["movie", "scenes", ...required],
  additionalProperties: false,
});

export const movieTools = [
  {
    name: STORYBOARD_TOOL,
    title: "Draw a movie's storyboard",
    description: `Draws a movie's shots as ONE picture (a PNG of panels, in order) without rendering it, with JSON { duration, frames, fps, shots }. Use it to see the cut before ${RENDER_PREVIEW_TOOL} or ${RENDER_MOVIE_TOOL}. ${LIMITS}`,
    inputSchema: taking(),
    annotations: reads,
  },
  {
    name: RENDER_MOVIE_TOOL,
    title: "Render a movie",
    description: `Renders a whole movie at full quality; the host keeps it. ${KEPT} It takes a while: look at ${STORYBOARD_TOOL} and ${RENDER_PREVIEW_TOOL} first. ${LIMITS}`,
    inputSchema: taking({ audio: audioInput }),
    annotations: makes,
  },
  {
    name: RENDER_PREVIEW_TOOL,
    title: "Render a draft of a movie",
    description: `Renders a whole movie as a quick draft; the host keeps it. ${KEPT} ${LIMITS}`,
    inputSchema: taking({ audio: audioInput }),
    annotations: makes,
  },
  {
    name: RENDER_SHOT_TOOL,
    title: "Render one shot of a movie",
    description: `Renders one shot of a movie by its name; the host keeps it. ${KEPT} ${LIMITS}`,
    inputSchema: taking(
      { shot: shotInput, draft: draftInput, audio: audioInput },
      ["shot"],
    ),
    annotations: makes,
  },
  {
    name: REVIEW_MOVIE_TOOL,
    title: "Review a rendered movie",
    description: `Looks at a movie the host keeps, by the \`artifact\` a render answered, and answers JSON { artifact, report } with, where there is one, ONE picture of frames from it.`,
    inputSchema: {
      type: "object",
      properties: {
        artifact: {
          type: "string",
          pattern: MOVIE_ARTIFACT.source,
          description: "The id a render answered.",
        },
      },
      required: ["artifact"],
      additionalProperties: false,
    },
    annotations: reads,
  },
];

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const no = (message: string): { ok: false; message: string } => ({
  ok: false,
  message,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Why a string a script quotes is not read: it could name a file outside
 *  the scenes sent, or something on a network. */
const reaches = (quoted: string): boolean =>
  /^[/\\~]/.test(quoted) ||
  /^[a-z][a-z0-9+.-]*:[/\\]/i.test(quoted) ||
  /^(data|file|blob|javascript):/i.test(quoted) ||
  /(^|[/\\])\.\.([/\\]|$)/.test(quoted) ||
  quoted.includes("\\");

/** A `.shape` text that is taken: bounded, and quoting no path or address.
 *  (Every quoted string is held to it, a caption too: a host resolves the
 *  names a script quotes, and which are files is the engine's to know.) */
function shapeText(value: unknown, what: string): Checked<string> {
  if (typeof value !== "string" || value.trim() === "")
    return no(`${what} is the text of a ShapeScript scene`);
  if (value.length > MOST_SCENE_BYTES)
    return no(
      `${what} is ${value.length} characters, and at most ${MOST_SCENE_BYTES} are read`,
    );
  if (value.includes("\0")) return no(`${what} has a NUL character in it`);
  for (const [, quoted] of value.matchAll(/"((?:[^"\\\n]|\\.)*)"/g))
    if (reaches(quoted as string))
      return no(
        `${what} quotes ${JSON.stringify((quoted as string).slice(0, 80))}: a script here names no file by a path or an address (no leading "/" or "~", no "..", no backslash, no "scheme://")`,
      );
  return { ok: true, value };
}

function side(
  value: unknown,
  name: string,
  most: number,
  otherwise: number,
): Checked<number> {
  if (value === undefined) return { ok: true, value: otherwise };
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= LEAST_MOVIE_SIDE &&
    value <= most &&
    value % 2 === 0
    ? { ok: true, value }
    : no(
        `\`${name}\` is an even whole number from ${LEAST_MOVIE_SIDE} to ${most}`,
      );
}

type Asked = MovieInput & { timeline: MovieTimeline };

/** The movie, its scenes and its size as a job has them, or why not. Only
 *  the `allowed` arguments are taken. */
function asked(
  args: Record<string, unknown>,
  allowed: readonly string[],
): Checked<Asked> {
  const extra = Object.keys(args).find((key) => !allowed.includes(key));
  if (extra !== undefined)
    return no(`\`${extra.slice(0, 40)}\` is not an argument of this tool`);
  const { movie, scenes } = args;
  if (!isRecord(movie))
    return no("`movie` is an object { fps, scenes, shots }");
  if (!isRecord(scenes))
    return no("`scenes` is an object of ShapeScript text by scene name");
  let size: number;
  try {
    size = JSON.stringify(movie).length;
  } catch {
    return no("`movie` is not JSON");
  }
  if (size > MOST_MOVIE_JSON)
    return no(
      `\`movie\` is ${size} characters of JSON, and at most ${MOST_MOVIE_JSON} are read`,
    );
  const listed = movie.scenes;
  if (!Array.isArray(listed) || listed.length === 0)
    return no("`movie.scenes` is a list of at least one scene");
  if (listed.length > MOST_MOVIE_SCENES)
    return no(
      `the movie has ${listed.length} scenes, and at most ${MOST_MOVIE_SCENES} are rendered`,
    );
  if (Array.isArray(movie.shots) && movie.shots.length > MOST_RENDER_SHOTS)
    return no(
      `the movie has ${movie.shots.length} shots, and at most ${MOST_RENDER_SHOTS} are rendered`,
    );
  const texts: Record<string, string> = {};
  const named: unknown[] = [];
  for (const [index, scene] of listed.entries()) {
    const at = `movie.scenes[${index}]`;
    if (!isRecord(scene)) return no(`\`${at}\` is an object with a name`);
    const { name, source } = scene;
    if (typeof name !== "string" || !NAME.test(name))
      return no(
        `\`${at}.name\` is 1 to 64 letters or digits of any script, spaces, "_", "." or "-", starting with a letter or a digit`,
      );
    if (
      source !== undefined &&
      (typeof source !== "string" || !SOURCE.test(source))
    )
      return no(
        `\`${at}.source\` is left out, or a plain file name ending in ".shape": a path or an address is not read, and the scene's text is \`scenes[${JSON.stringify(name)}]\``,
      );
    if (Object.hasOwn(texts, name))
      return no(`\`${at}.name\` is the name of an earlier scene`);
    if (!Object.hasOwn(scenes, name))
      return no(`\`scenes\` has no text for the scene ${JSON.stringify(name)}`);
    const text = shapeText(scenes[name], `\`scenes[${JSON.stringify(name)}]\``);
    if (!text.ok) return text;
    texts[name] = text.value;
    // (The name a host may write the text under is this server's own.)
    named.push({ ...scene, source: `scene-${index + 1}.shape` });
  }
  const unused = Object.keys(scenes).find(
    (name) => !Object.hasOwn(texts, name),
  );
  if (unused !== undefined)
    return no(
      `\`scenes\` has text for ${JSON.stringify(unused.slice(0, 64))}, which is not a scene of the movie`,
    );
  const width = side(args.width, "width", MOST_MOVIE_WIDTH, 640);
  if (!width.ok) return width;
  const height = side(args.height, "height", MOST_MOVIE_HEIGHT, 360);
  if (!height.ok) return height;
  const spec = { ...movie, scenes: named } as unknown as MovieSpec;
  let timeline: MovieTimeline;
  try {
    timeline = compileMovie(spec);
  } catch (error) {
    if (!(error instanceof MovieTimelineError)) throw error;
    return no(`the movie has mistakes. ${error.message}`.replace(/\.$/, ""));
  }
  if (timeline.fps > MOST_RENDER_FPS)
    return no(
      `the movie is at ${timeline.fps} fps, and at most ${MOST_RENDER_FPS} are rendered`,
    );
  if (timeline.seconds > MOST_MOVIE_SECONDS)
    return no(
      `the movie lasts ${timeline.seconds.toFixed(1)} s, and at most ${MOST_MOVIE_SECONDS} s are rendered`,
    );
  const odd = timeline.shots.find((shot) => !NAME.test(shot.name));
  if (odd)
    return no(
      `\`movie.shots[${odd.index}].name\` is 1 to 64 letters or digits of any script, spaces, "_", "." or "-", starting with a letter or a digit`,
    );
  return {
    ok: true,
    value: {
      // (Plain JSON: nothing of the caller's object is kept but its data.)
      movie: JSON.parse(JSON.stringify(spec)) as MovieSpec,
      scenes: texts,
      width: width.value,
      height: height.value,
      timeline,
    },
  };
}

const whyNot = (cause: unknown): string =>
  (cause instanceof Error ? cause.message : String(cause)).slice(0, 200);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (bytes: unknown): bytes is Uint8Array =>
  bytes instanceof Uint8Array &&
  bytes.length <= MOST_BOARD_BYTES &&
  PNG.every((byte, index) => bytes[index] === byte);

function pictured(bytes: Uint8Array): ToolResult["content"][number] {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return { type: "image", data: btoa(binary), mimeType: "image/png" };
}

/** A host's report as it is answered: plain JSON, an object, not too long. */
function reportOf(report: unknown): Record<string, unknown> | undefined {
  try {
    const written = JSON.stringify(report);
    if (written === undefined || written.length > MOST_REPORT_JSON)
      return undefined;
    const read: unknown = JSON.parse(written);
    return isRecord(read) ? read : undefined;
  } catch {
    return undefined;
  }
}

const answered = (
  value: Record<string, unknown>,
  picture?: Uint8Array,
): ToolResult => ({
  content: [
    { type: "text", text: JSON.stringify(value) },
    ...(picture ? [pictured(picture)] : []),
  ],
  structuredContent: value,
});
const failed = (words: string): ToolResult => ({
  content: [{ type: "text", text: words }],
  isError: true,
});

const INPUT = ["movie", "scenes", "width", "height"];

async function storyboard(
  args: Record<string, unknown>,
  host: MovieHost,
): Promise<ToolResult> {
  const read = asked(args, INPUT);
  if (!read.ok) return failed(`No storyboard was drawn: ${read.message}.`);
  const { timeline, ...input } = read.value;
  try {
    const drawn = await host({ kind: "storyboard", ...input });
    if (drawn.kind !== "storyboard" || !isPng(drawn.png))
      throw new Error("no picture came back");
    return answered(
      {
        duration: timeline.seconds,
        frames: timeline.frames,
        fps: timeline.fps,
        shots: timeline.shots.map(({ name, scene, start, end }) => ({
          name,
          scene,
          start,
          end,
        })),
      },
      drawn.png,
    );
  } catch (cause) {
    return failed(
      `No storyboard was drawn: the renderer failed (${whyNot(cause)}).`,
    );
  }
}

async function render(
  kind: "movie" | "preview" | "shot",
  args: Record<string, unknown>,
  host: MovieHost,
): Promise<ToolResult> {
  const refused = (why: string) => failed(`No movie was rendered: ${why}.`);
  const read = asked(args, [
    ...INPUT,
    "audio",
    ...(kind === "shot" ? ["shot", "draft"] : []),
  ]);
  if (!read.ok) return refused(read.message);
  const { timeline, ...input } = read.value;
  let frames = timeline.frames;
  let shot: string | undefined;
  if (kind === "shot") {
    const one = timeline.shots.find(({ name }) => name === args.shot);
    if (!one)
      return refused(
        `\`shot\` is the name of one of the movie's shots (${timeline.shots
          .slice(0, 20)
          .map(({ name }) => name)
          .join(", ")}${timeline.shots.length > 20 ? ", …" : ""})`,
      );
    shot = one.name;
    frames = one.frames;
  }
  if (args.draft !== undefined && typeof args.draft !== "boolean")
    return refused("`draft` is true or false");
  const draft = kind === "preview" || args.draft === true;
  let audio: string | undefined;
  if (args.audio !== undefined) {
    const music = shapeText(args.audio, "`audio`");
    if (!music.ok) return refused(music.message);
    audio = music.value;
  }
  try {
    const made = await host({
      kind: "movie",
      ...input,
      draft,
      ...(shot === undefined ? {} : { shot }),
      ...(audio === undefined ? {} : { audio }),
    });
    if (
      made.kind !== "movie" ||
      typeof made.artifact !== "string" ||
      !MOVIE_ARTIFACT.test(made.artifact)
    )
      throw new Error("no movie came back");
    const report = reportOf(made.report);
    return answered({
      artifact: made.artifact,
      kind,
      duration: frames / timeline.fps,
      frames,
      fps: timeline.fps,
      width: input.width,
      height: input.height,
      draft,
      ...(shot === undefined ? {} : { shot }),
      ...(Number.isSafeInteger(made.bytes) && (made.bytes as number) >= 0
        ? { bytes: made.bytes }
        : {}),
      ...(report ? { report } : {}),
    });
  } catch (cause) {
    return refused(`the renderer failed (${whyNot(cause)})`);
  }
}

async function review(
  args: Record<string, unknown>,
  host: MovieHost,
): Promise<ToolResult> {
  const { artifact, ...more } = args;
  if (
    typeof artifact !== "string" ||
    !MOVIE_ARTIFACT.test(artifact) ||
    Object.keys(more).length > 0
  )
    return failed(
      'No review was made: `artifact` is the id a render answered (8 to 128 letters, digits, "_" or "-"), and the only argument. A file, a path or an address is not read.',
    );
  try {
    const seen = await host({ kind: "review", artifact });
    const report = seen.kind === "review" ? reportOf(seen.report) : undefined;
    if (seen.kind !== "review" || !report)
      throw new Error("no report came back");
    if (seen.sheet !== undefined && !isPng(seen.sheet))
      throw new Error("the picture that came back is not a PNG");
    return answered({ artifact, report }, seen.sheet);
  } catch (cause) {
    return failed(
      `No review was made: the renderer failed (${whyNot(cause)}).`,
    );
  }
}

/** The answer of one of the tools above; undefined for any other name. */
export function movieCall(
  name: string,
  args: Record<string, unknown>,
  host: MovieHost,
): Promise<ToolResult> | undefined {
  switch (name) {
    case STORYBOARD_TOOL:
      return storyboard(args, host);
    case RENDER_MOVIE_TOOL:
      return render("movie", args, host);
    case RENDER_PREVIEW_TOOL:
      return render("preview", args, host);
    case RENDER_SHOT_TOOL:
      return render("shot", args, host);
    case REVIEW_MOVIE_TOOL:
      return review(args, host);
    default:
      return undefined;
  }
}
