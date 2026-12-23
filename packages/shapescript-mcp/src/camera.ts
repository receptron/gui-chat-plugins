// The camera shot library and the movie timeline as MCP tools: a named camera
// move listed, searched and written out as a `camera` block, and a movie
// (JSON `MovieSpec`) compiled to whole frames with a storyboard. Everything
// is computed by @gui-chat-plugin/shapescript; nothing here builds a model,
// opens a file or draws a picture. See ../CAMERA-MCP.md.

import {
  CameraShotError,
  MovieTimelineError,
  cameraShot,
  compileMovie,
  getCameraShot,
  listCameraShots,
  sampleMovieStoryboard,
  searchCameraShots,
  validateCameraShot,
  type CameraShotPreset,
  type MovieSpec,
} from "@gui-chat-plugin/shapescript";

export const LIST_SHOTS_TOOL = "list_shots";
export const SEARCH_SHOTS_TOOL = "search_shots";
export const GET_SHOT_TOOL = "get_shot";
export const TIMELINE_TOOL = "get_timeline";

/** The longest name or query read. */
const MOST_WORDS = 100;
/** The most shots a movie is compiled with here: the answer carries each of
 *  them twice (as text and as structured content). */
export const MOST_TIMELINE_SHOTS = 500;
/** The most storyboard panels asked of each shot. */
export const MOST_PANELS_PER_SHOT = 8;

export const cameraTools = [
  {
    name: LIST_SHOTS_TOOL,
    title: "List camera shots",
    description: `Lists the named camera moves (orbit, dolly in and out, crane, truck, dolly zoom, path) as JSON { shots: [{ name, title, description, aliases, tags, ease }] }. Pass a name to ${GET_SHOT_TOOL} for its options and the \`camera\` block to paste into a script.`,
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: SEARCH_SHOTS_TOOL,
    title: "Search camera shots",
    description: `Finds camera moves by English words in their name, aliases, tags or description (e.g. "vertigo", "turntable", "push in"), best match first, as JSON { shots: [...] } like ${LIST_SHOTS_TOOL}. Every word must match; no match is an empty list.`,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: MOST_WORDS },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: GET_SHOT_TOOL,
    title: "Get a camera shot",
    description: `Returns one camera move by name or alias as JSON { shot, generated }: \`shot.params\` are its options (kind, default, limits), and \`generated.script\` is the ShapeScript \`camera { … }\` block for the \`options\` given (the defaults without them), ready to paste at the root of a script, with its keys, \`ease\`, \`unit\`, \`start\` and \`end\`. Lengths are in the script's units, angles in half-turns, times in seconds unless \`unit\` says beats or bars. The keys play on the model's own timeline: the model needs something that moves (an \`animate\`, a motion) for as long as the shot. Options that are wrong are all named at once and nothing is generated.`,
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", minLength: 1, maxLength: MOST_WORDS },
        options: {
          type: "object",
          description:
            'The shot\'s options by name, as its `params` list them, e.g. { "radius": 6, "duration": 4, "target": [0, 1, 0] }.',
        },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: TIMELINE_TOOL,
    title: "Compile a movie timeline",
    description: `Compiles a movie given as JSON ({ fps, scenes: [{ name, source, duration? }], shots: [{ scene, in?, out?, frames?, speed?, handles?, transition? }] }) to whole frames, and returns JSON { timeline, storyboard }: every shot's first and one-past-last frame and source times, the transitions (dissolve, wipe, fadeBlack, luma) that overlap them, and for each shot the frames that stand for it with the source time to draw each at. A movie with mistakes is not compiled: every one is returned with its path (\`shots[2].transition.frames\`). Scene sources are names only: nothing is opened, built or drawn. At most ${MOST_TIMELINE_SHOTS} shots.`,
    inputSchema: {
      type: "object",
      properties: {
        movie: {
          type: "object",
          description:
            "The movie: `fps` (whole frames per second), `scenes` and `shots`.",
        },
        durations: {
          type: "object",
          additionalProperties: { type: "number", exclusiveMinimum: 0 },
          description:
            "How long each scene's source plays, in seconds by scene name. One here replaces the scene's own `duration`; shots are checked against it.",
        },
        perShot: {
          type: "integer",
          minimum: 1,
          maximum: MOST_PANELS_PER_SHOT,
          default: 1,
          description: "Storyboard panels per shot, spread evenly over it.",
        },
      },
      required: ["movie"],
      additionalProperties: false,
    },
  },
];

/** What one of these tools answers: the JSON it gives, or why it gave none
 *  (with what is wrong as data, where there is a list of it). */
export type CameraAnswer =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; message: string; value?: Record<string, unknown> };

const refused = (
  message: string,
  value?: Record<string, unknown>,
): CameraAnswer => ({ ok: false, message, ...(value ? { value } : {}) });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isWords = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim() !== "" &&
  value.length <= MOST_WORDS;

/** A preset as a list has it: its options are `get_shot`'s to say. */
const summaryOf = ({ params: _params, ...summary }: CameraShotPreset) =>
  summary;

const listed = (issues: readonly string[]): string =>
  issues.map((issue) => `- ${issue}`).join("\n");

function getShot(args: Record<string, unknown>): CameraAnswer {
  const { name, options } = args;
  if (!isWords(name))
    return refused(
      `No shot was read: \`name\` is a shot's name from ${LIST_SHOTS_TOOL}, of at most ${MOST_WORDS} characters.`,
    );
  const shot = getCameraShot(name);
  if (!shot) {
    // (The library's own sentence names the shots there are, and the near ones.)
    const issues = validateCameraShot(name);
    return refused(`No shot was read: ${issues.join(" ")}.`, { issues });
  }
  if (options !== undefined && !isRecord(options))
    return refused(
      `No camera was written: \`options\` is an object of the options of "${shot.name}" (${shot.params.map((param) => param.name).join(", ")}).`,
    );
  try {
    const { script, ease, unit, start, end, keys } = cameraShot(name, options);
    return {
      ok: true,
      value: { shot, generated: { script, ease, unit, start, end, keys } },
    };
  } catch (error) {
    if (!(error instanceof CameraShotError)) throw error;
    const issues = [...error.issues];
    // A shot that cannot be written from its defaults alone (a `path` has no
    // points until they are given) is still answered: its options are what
    // was asked for.
    if (options === undefined)
      return { ok: true, value: { shot, generated: null, issues } };
    return refused(
      `No camera was written: the options of "${shot.name}" have ${issues.length === 1 ? "1 problem" : `${issues.length} problems`}.\n${listed(issues)}`,
      { shot, issues },
    );
  }
}

function getTimeline(args: Record<string, unknown>): CameraAnswer {
  const { movie, durations, perShot = 1 } = args;
  if (!isRecord(movie))
    return refused(
      "No timeline was compiled: `movie` is a JSON object { fps, scenes, shots }.",
    );
  if (Array.isArray(movie.shots) && movie.shots.length > MOST_TIMELINE_SHOTS)
    return refused(
      `No timeline was compiled: the movie has ${movie.shots.length} shots, and at most ${MOST_TIMELINE_SHOTS} are compiled here. Compile it in parts.`,
    );
  if (durations !== undefined && !isRecord(durations))
    return refused(
      "No timeline was compiled: `durations` is an object of seconds by scene name.",
    );
  if (
    typeof perShot !== "number" ||
    !Number.isInteger(perShot) ||
    perShot < 1 ||
    perShot > MOST_PANELS_PER_SHOT
  )
    return refused(
      `No timeline was compiled: \`perShot\` is a whole number from 1 to ${MOST_PANELS_PER_SHOT}.`,
    );
  try {
    // (The compiler checks the movie as it reads it: it is not trusted to be
    // the type it is given as.)
    const timeline = compileMovie(
      movie as unknown as MovieSpec,
      durations === undefined
        ? {}
        : { durations: durations as Record<string, number> },
    );
    return {
      ok: true,
      value: {
        timeline,
        storyboard: sampleMovieStoryboard(timeline, { perShot }),
      },
    };
  } catch (error) {
    if (!(error instanceof MovieTimelineError)) throw error;
    return refused(`No timeline was compiled. ${error.message}`, {
      issues: [...error.issues],
    });
  }
}

/** The answer of one of the tools above; undefined for any other name. */
export function cameraCall(
  name: string,
  args: Record<string, unknown>,
): CameraAnswer | undefined {
  switch (name) {
    case LIST_SHOTS_TOOL:
      return { ok: true, value: { shots: listCameraShots().map(summaryOf) } };
    case SEARCH_SHOTS_TOOL:
      return isWords(args.query)
        ? {
            ok: true,
            value: { shots: searchCameraShots(args.query).map(summaryOf) },
          }
        : refused(
            `No search was made: \`query\` is words to look for, of at most ${MOST_WORDS} characters. ${LIST_SHOTS_TOOL} lists every shot.`,
          );
    case GET_SHOT_TOOL:
      return getShot(args);
    case TIMELINE_TOOL:
      return getTimeline(args);
    default:
      return undefined;
  }
}
