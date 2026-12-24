// The camera shot library and a script's camera timeline as MCP tools: a named
// camera move listed, searched and written out as a `camera` block, and what
// the `camera` of ONE script does when (its key times, its cuts and how long
// the model plays). The shots are computed by @gui-chat-plugin/shapescript;
// the timeline is read off the script as mcp.ts builds it. Nothing here
// opens a file or draws a picture. See ../CAMERA-MCP.md.

import {
  CameraShotError,
  cameraShot,
  getCameraShot,
  listCameraShots,
  searchCameraShots,
  validateCameraShot,
  type CameraShotPreset,
  type ScriptCamera,
} from "@gui-chat-plugin/shapescript";

export const LIST_SHOTS_TOOL = "list_shots";
export const SEARCH_SHOTS_TOOL = "search_shots";
export const GET_SHOT_TOOL = "get_shot";
export const TIMELINE_TOOL = "get_timeline";

/** The longest name or query read. */
const MOST_WORDS = 100;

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
    description: `Returns one camera move by name or alias as JSON { shot, generated }: \`shot.params\` are its options (kind, default, limits), and \`generated.script\` is the Mulmo3DScript \`camera { … }\` block for the \`options\` given (the defaults without them), ready to paste at the root of a script, with its keys, \`ease\`, \`unit\`, \`start\` and \`end\`. Lengths are in the script's units, angles in half-turns, times in seconds unless \`unit\` says beats or bars. The keys play on the model's own timeline: the model needs something that moves (an \`animate\`, a motion) for as long as the shot. Options that are wrong are all named at once and nothing is generated.`,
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
    title: "Read a script's camera timeline",
    description: `Builds ONE Mulmo3DScript \`script\` (the parser and limits of the other tools; nothing is shown, drawn or saved) and returns JSON { duration, camera, warnings }. \`duration\` is how long the model's own motion plays, in seconds (0 for a model that does not move). \`camera\` is what its \`camera\` block does when: \`keys\` [{ time, cut, sets }] in seconds, earliest first (\`sets\` names what the key gives: position, orientation, target, fov, follow, frame, from, fill), \`cuts\` (the times it cuts at), \`ease\`, \`end\` (its last key) and \`follows\` (the names its targets follow); null for a script with no camera, or a still one. \`warnings\` are what the engine says of the camera (a key after the motion ends, a target not in the model). A script that does not build is an error with its line.`,
    inputSchema: {
      type: "object",
      properties: {
        script: {
          type: "string",
          minLength: 1,
          description: "The Mulmo3DScript source: one script, whole.",
        },
      },
      required: ["script"],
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

/** One key of a script's camera, as it plays. */
export interface CameraTimelineKey {
  /** Seconds on the model's timeline. */
  time: number;
  /** Cut to: what was in force holds until `time`, then this at once. */
  cut: boolean;
  /** What it gives, by the words a script writes (`target`, `orientation`). */
  sets: string[];
}

/** What one script's camera does when (`get_timeline`). */
export interface ScriptTimeline extends Record<string, unknown> {
  /** How long the model's motion plays, in seconds: 0 for one that is still. */
  duration: number;
  /** Null for a script with no `camera`, or one that neither moves nor
   *  follows. */
  camera: {
    ease: string;
    keys: CameraTimelineKey[];
    cuts: number[];
    end: number;
    follows: string[];
  } | null;
  /** What the engine said of the camera as it built. */
  warnings: string[];
}

/** The channels of a built camera, by the words a script writes them. */
const CHANNELS = [
  ["position", "position"],
  ["direction", "orientation"],
  ["look", "target"],
  ["fov", "fov"],
  ["follow", "follow"],
  ["frame", "frame"],
  ["from", "from"],
  ["fill", "fill"],
] as const;

const seconds = (value: number): number => Number(value.toFixed(6)) || 0;

/**
 * The timeline of one built script: its camera's keys, gathered from the
 * channels the engine made of them (so in seconds, whatever unit a key was
 * written in), and the model's duration.
 *
 * A key is listed by what it gave: one whose every value named something not
 * in the model gave nothing and is not listed (a warning says which). A
 * block's own line (`position 0 2 8` beside its `key`s) is where the camera
 * opens, not a key, and is not listed: the engine says which channels open
 * with one (`stage.opens`), so a key that gave nothing is not mistaken for it.
 */
export function scriptTimeline(
  camera: ScriptCamera | undefined,
  duration: number,
  warnings: readonly string[],
): ScriptTimeline {
  const stage = camera?.stage;
  const said = warnings.filter((warning) => /^`?camera\b/.test(warning));
  if (!stage)
    return { duration: seconds(duration), camera: null, warnings: said };
  const keys: CameraTimelineKey[] = [];
  for (const [channel, word] of CHANNELS) {
    const made = stage[channel];
    if (!made) continue;
    const opened = stage.opens?.includes(channel) ? 1 : 0;
    made.times.forEach((at, index) => {
      if (index < opened) return;
      const [time, cut] = [seconds(at), made.cuts[index] === true];
      const same = keys.find((key) => key.time === time && key.cut === cut);
      if (same) same.sets.push(word);
      else keys.push({ time, cut, sets: [word] });
    });
  }
  // Earliest first; at one time, the key that is cut to is the later one.
  keys.sort((a, b) => a.time - b.time || Number(a.cut) - Number(b.cut));
  return {
    duration: seconds(duration),
    camera: {
      ease: stage.ease,
      keys,
      cuts: keys.filter((key) => key.cut).map((key) => key.time),
      end: seconds(stage.end),
      follows: [...stage.follows],
    },
    warnings: said,
  };
}

/** The answer of one of the shot tools; undefined for any other name
 *  (`get_timeline` builds a script, which is mcp.ts's to do). */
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
    default:
      return undefined;
  }
}
