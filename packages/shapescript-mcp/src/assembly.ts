// An exploded view as an MCP tool: named parts written out as `animate`
// blocks that fly apart and come back. The source is `explodedView` of
// @gui-chat-plugin/shapescript (its ASSEMBLY.md); here are the limits of what
// one call may ask for and the answer. The parts' bodies are text that is
// carried into the script: nothing here parses, builds or runs them, opens a
// file or draws a picture. See ../CAMERA-MCP.md.

import {
  AssemblyError,
  explodedView,
  type ExplodedViewOptions,
} from "@gui-chat-plugin/shapescript";
import type { CameraAnswer } from "./camera";

export const EXPLODED_VIEW_TOOL = "get_exploded_view";

/** The most parts of one call, and the most keys of one written-out move. */
export const MOST_EXPLODED_PARTS = 64;
export const MOST_EXPLODED_STEPS = 24;
/** The longest name of a part. */
const MOST_NAME = 64;

const EASES = ["linear", "smooth", "in", "out", "back"];
const MODES = ["explode", "reassemble", "both"];
const ORDERS = ["listed", "near", "far"];
/** The least and the most seconds of each time. */
const TIMES = {
  start: [0, 600],
  duration: [0.01, 60],
  stagger: [0, 60],
  hold: [0, 600],
} as const;

const point = {
  type: "array",
  items: { type: "number" },
  minItems: 3,
  maxItems: 3,
};
const time = (name: keyof typeof TIMES, fallback: number, says: string) => ({
  type: "number",
  minimum: TIMES[name][0],
  maximum: TIMES[name][1],
  default: fallback,
  description: says,
});

const partProperties = {
  name: {
    type: "string",
    minLength: 1,
    maxLength: MOST_NAME,
    description:
      'The `name` of its block, unique, without quotes: what a camera\'s `target "…"` names.',
  },
  body: {
    type: "string",
    minLength: 1,
    description:
      "Its Mulmo3DScript, in the assembled model's coordinates, with no `name` line at its top level.",
  },
  center: { ...point, description: "Where its middle is, assembled." },
  bounds: {
    type: "object",
    properties: { min: point, max: point },
    required: ["min", "max"],
    additionalProperties: false,
    description: "Its box, in place of `center`: the middle is taken.",
  },
  offset: {
    ...point,
    description:
      "How far it moves, in place of what `origin` and `spread` work out.",
  },
};

const properties = {
  parts: {
    type: "array",
    minItems: 1,
    maxItems: MOST_EXPLODED_PARTS,
    items: {
      type: "object",
      properties: partProperties,
      required: ["name", "body"],
      additionalProperties: false,
    },
    description: "The parts: each has a `center`, `bounds` or an `offset`.",
  },
  prelude: {
    type: "string",
    description: "Lines written before the parts: the `define`s they need.",
  },
  origin: {
    ...point,
    description:
      "The point the parts move away from. Default: the mean of their middles.",
  },
  spread: {
    type: "number",
    default: 1,
    description:
      "How far a part moves, as a multiple of its distance from `origin`.",
  },
  axis: {
    ...point,
    description: "Move along this line only: [0, 1, 0] stacks the parts.",
  },
  mode: {
    type: "string",
    enum: MODES,
    default: "both",
    description:
      '"both": apart, held, then back in the reverse order. "reassemble" starts apart.',
  },
  order: {
    type: "string",
    enum: ORDERS,
    default: "listed",
    description: "Who leaves first: as listed, or by distance from `origin`.",
  },
  start: time("start", 0, "When the first part moves."),
  duration: time("duration", 1.5, "How long each part's move takes."),
  stagger: time("stagger", 0.15, "Between one part's start and the next's."),
  hold: time("hold", 1, 'The time held apart, in "both".'),
  ease: {
    type: "string",
    enum: EASES,
    default: "smooth",
    description:
      '"in" starts slowly, "out" ends slowly, "back" overshoots and settles: these three are written out as keys.',
  },
  steps: {
    type: "integer",
    minimum: 2,
    maximum: MOST_EXPLODED_STEPS,
    default: 12,
    description: 'The keys of one move of "in", "out" or "back".',
  },
};

export const explodedViewTool = {
  name: EXPLODED_VIEW_TOOL,
  title: "Write an exploded view",
  description: `Writes named parts as Mulmo3DScript that fly apart from a point and come back, one after another, and returns JSON { script, parts, origin, apartAt, end }. \`script\` is plain source, one \`animate { name "…" … }\` block a part with \`position\` keys round the part's own \`body\`, which is not changed: pass it whole to check_shapescript or present_shapescript, with a \`camera\` after it if you like (a \`target\` may name a part). \`parts\` are each part's \`offset\` and when it leaves and is back (\`explodeAt\`, \`reassembleAt\`), \`apartAt\` when every part is apart and \`end\` the last key, in seconds. Lengths are in the script's units. Nothing is parsed, built, drawn or saved here: a body is checked only as far as its braces, strings and comments. Options that are wrong are all named at once and nothing is written. At most ${MOST_EXPLODED_PARTS} parts.`,
  inputSchema: {
    type: "object",
    properties,
    required: ["parts"],
    additionalProperties: false,
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The keys of `given` that `known` does not have, each as an issue. */
const strangers = (
  given: Record<string, unknown>,
  known: object,
  where: string,
): string[] =>
  Object.keys(given)
    .filter((key) => !Object.hasOwn(known, key))
    .map(
      (key) =>
        `${where}\`${key}\` is not an option — there are ${Object.keys(known).join(", ")}`,
    );

/** What this tool does not take, before the library reads the rest: the
 *  shape of the arguments and the limits that are this tool's own. */
function issuesOf(args: Record<string, unknown>, mostBytes: number): string[] {
  const { parts, prelude, ease, mode, order, steps } = args;
  const issues = strangers(args, properties, "");
  if (
    !Array.isArray(parts) ||
    parts.length < 1 ||
    parts.length > MOST_EXPLODED_PARTS
  )
    return [
      ...issues,
      `parts is a list of 1 to ${MOST_EXPLODED_PARTS} parts { name, body, center }`,
    ];
  let length = typeof prelude === "string" ? prelude.length : 0;
  parts.forEach((part: unknown, index) => {
    if (!isRecord(part)) {
      issues.push(`parts[${index}] is an object { name, body, center }`);
      return;
    }
    issues.push(...strangers(part, partProperties, `parts[${index}]: `));
    const { name, body, bounds } = part;
    if (typeof name === "string" && name.length > MOST_NAME)
      issues.push(
        `parts[${index}]: name is at most ${MOST_NAME} characters long`,
      );
    if (bounds !== undefined && !isRecord(bounds))
      issues.push(`parts[${index}]: bounds is an object { min, max }`);
    if (typeof body === "string") length += body.length;
  });
  if (length > mostBytes)
    issues.push(
      `the bodies and the prelude are ${length} characters, and at most ${mostBytes} are written`,
    );
  const among = (name: string, value: unknown, words: readonly string[]) => {
    if (value !== undefined && !words.includes(value as string))
      issues.push(
        `${name} is ${words.map((word) => `"${word}"`).join(", ")}, not ${JSON.stringify(value)}`,
      );
  };
  among("ease", ease, EASES);
  among("mode", mode, MODES);
  among("order", order, ORDERS);
  if (
    steps !== undefined &&
    !(
      Number.isInteger(steps) &&
      Number(steps) >= 2 &&
      Number(steps) <= MOST_EXPLODED_STEPS
    )
  )
    issues.push(`steps is a whole number from 2 to ${MOST_EXPLODED_STEPS}`);
  for (const [name, [least, most]] of Object.entries(TIMES)) {
    const value = args[name];
    if (
      value !== undefined &&
      !(typeof value === "number" && value >= least && value <= most)
    )
      issues.push(`${name} is from ${least} to ${most} seconds`);
  }
  return issues;
}

/** The answer of `get_exploded_view`: the source and when each part moves,
 *  or everything that is wrong with what was asked. A script longer than
 *  `mostBytes` (what the tools that build one take) is not answered. */
export function explodedViewCall(
  args: Record<string, unknown>,
  mostBytes: number,
): CameraAnswer {
  const refused = (issues: readonly string[]): CameraAnswer => ({
    ok: false,
    message: `No exploded view was written: ${issues.length === 1 ? "1 problem" : `${issues.length} problems`}.\n${issues.map((issue) => `- ${issue}`).join("\n")}`,
    value: { issues: [...issues] },
  });
  const issues = issuesOf(args, mostBytes);
  if (issues.length > 0) return refused(issues);
  try {
    // (The library checks every option as it reads it: the arguments are not
    // trusted to be the type they are given as.)
    const made = explodedView(args as unknown as ExplodedViewOptions);
    const bytes = new TextEncoder().encode(made.script).length;
    if (bytes > mostBytes)
      return refused([
        `the script would be ${bytes} bytes, and at most ${mostBytes} are written: fewer parts, fewer steps, or ease "smooth"`,
      ]);
    return { ok: true, value: { ...made } };
  } catch (error) {
    if (!(error instanceof AssemblyError)) throw error;
    return refused(error.issues);
  }
}
