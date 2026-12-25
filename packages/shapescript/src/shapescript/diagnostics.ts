// What a large script's build says, kept short enough to act on. A script of
// two hundred `animate` blocks whose formulas are each a little off says the
// same sentence two hundred times, with another line number in each: the
// warning that matters (a texture not drawn, a limb out of reach) is then
// below them, or past the cap and never said. So here:
//
// - warnings of one KIND (the same sentence but for its numbers, its line and
//   its names) are kept a few each while a script is converted (`WarningLog`),
//   and the rest are counted, so that one kind cannot use up the list;
// - what is said to the model groups a kind into one sentence with a count
//   and where it happened (`groupWarnings`, `describeWarnings`), within a
//   budget of characters, and a kind seen once is said as it always was;
// - a `motion` off its formula is also counted as data, by `animate` line
//   and property, before any of that (`MotionWarningLog`, `MotionWarning`):
//   the most serious first, however late in the script it is;
// - how much of each budget a model used is told beside its limit
//   (`ShapeScriptUsage`, `describeUsage`);
// - a failure is given the line it happened on, and the column, where the
//   converter or the source can tell (`noteFailure`, `locateFailure`).
//
// Nothing here touches three.js or the DOM. See DIAGNOSTICS.md.

/** How many warnings of one kind are kept word for word; the rest are
 *  counted (`OmittedWarnings`). */
export const MAX_WARNINGS_PER_KIND = 20;
/** How many kinds are told apart. Past it a new kind is only counted. */
export const MAX_WARNING_KINDS = 400;
/** How many warnings a kind has before it is said once with a count. Two are
 *  said in full: the second's own numbers are worth more than the room. */
export const WARNING_GROUP_FROM = 3;
/** How many lines, or names, a grouped kind says it happened at. */
export const MAX_GROUP_PLACES = 5;
/** The characters the warnings said to a model come to at most. */
export const WARNING_BUDGET = 4000;
/** The least one warning is cut to when they are over the budget. */
export const MIN_WARNING_CHARS = 160;

/** Warnings counted and not kept: `like` is the first of their kind, word
 *  for word ("" for kinds past `MAX_WARNING_KINDS`). */
export interface OmittedWarnings {
  like: string;
  count: number;
}

/** What makes two warnings one kind: the sentence without its numbers, its
 *  names and its line. */
export function warningKind(message: string): string {
  return message
    .replace(/"[^"\n]*"/g, '"…"')
    .replace(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi, "#");
}

/** The first line a warning or an error names, if it names one. */
export function lineIn(message: string): number | undefined {
  const found = /\bline (\d+)\b/.exec(message);
  return found ? Number(found[1]) : undefined;
}

/** The first name in quotes a warning gives. */
function nameIn(message: string): string | undefined {
  return /"([^"\n]*)"/.exec(message)?.[1];
}

/** The warnings of one conversion: each said once, a kind kept
 *  `MAX_WARNINGS_PER_KIND` times and counted after, `most` kept in all. */
export class WarningLog {
  /** The warnings kept, in the order first said. */
  readonly messages: string[] = [];
  private readonly seen = new Set<string>();
  private readonly kinds = new Map<
    string,
    { first: string; kept: number; omitted: number }
  >();
  private unkinded = 0;

  constructor(private readonly most: number) {}

  add(message: string): void {
    // First, and without reading the message: a `texture` in a loop of
    // 100,000 says the same thing each time.
    if (this.seen.has(message)) return;
    // (Bounded: what is past it may be counted twice, not kept twice.)
    if (this.seen.size < 16 * this.most) this.seen.add(message);
    const key = warningKind(message);
    let kind = this.kinds.get(key);
    if (!kind) {
      if (this.kinds.size >= MAX_WARNING_KINDS) {
        this.unkinded++;
        return;
      }
      kind = { first: message, kept: 0, omitted: 0 };
      this.kinds.set(key, kind);
    }
    if (kind.kept >= MAX_WARNINGS_PER_KIND || this.messages.length >= this.most)
      kind.omitted++;
    else {
      kind.kept++;
      this.messages.push(message);
    }
  }

  /** What was counted and not kept, in the order the kinds were first said. */
  omitted(): OmittedWarnings[] {
    const counted = [...this.kinds.values()]
      .filter((kind) => kind.omitted > 0)
      .map((kind) => ({ like: kind.first, count: kind.omitted }));
    return this.unkinded > 0
      ? [...counted, { like: "", count: this.unkinded }]
      : counted;
  }

  /** How many warnings were said in all, kept or not. */
  get total(): number {
    let total = this.messages.length + this.unkinded;
    for (const kind of this.kinds.values()) total += kind.omitted;
    return total;
  }
}

/** The warnings of one kind. */
export interface WarningGroup {
  /** The first of them, word for word. */
  message: string;
  /** Each of them that was kept, word for word, in the order said. */
  messages: string[];
  /** How many there were, kept or not. */
  count: number;
  /** The lines they name, each once, in the order said: the first
   *  `MAX_GROUP_PLACES`. */
  lines: number[];
  /** For a kind that names no line, the names it gives instead. */
  names: string[];
  /** How many lines or names there are besides those, among the kept. */
  morePlaces: number;
}

/** Warnings by kind, in the order each kind was first said. `omitted` are
 *  the ones a conversion counted and did not keep. */
export function groupWarnings(
  warnings: readonly string[],
  omitted: readonly OmittedWarnings[] = [],
): WarningGroup[] {
  const groups = new Map<
    string,
    WarningGroup & { places: Set<number | string> }
  >();
  const groupOf = (message: string) => {
    const key = warningKind(message);
    let group = groups.get(key);
    if (!group) {
      group = {
        message,
        messages: [],
        count: 0,
        lines: [],
        names: [],
        morePlaces: 0,
        places: new Set(),
      };
      groups.set(key, group);
    }
    return group;
  };
  for (const message of warnings) {
    const group = groupOf(message);
    group.count++;
    group.messages.push(message);
    const place = lineIn(message) ?? nameIn(message);
    if (place === undefined || group.places.has(place)) continue;
    group.places.add(place);
  }
  for (const { like, count } of omitted) {
    if (like === "" || count <= 0) continue;
    groupOf(like).count += count;
  }
  return [...groups.values()].map(({ places, ...group }) => {
    // A kind is placed by its lines where it names any, else by its names.
    const all = [...places];
    const lines = all.filter((place) => typeof place === "number");
    const kept = lines.length > 0 ? lines : all;
    const said = kept.slice(0, MAX_GROUP_PLACES);
    return {
      ...group,
      lines: lines.length > 0 ? (said as number[]) : [],
      names: lines.length > 0 ? [] : (said as string[]),
      morePlaces: kept.length - said.length,
    };
  });
}

/** What a `motion` that is off its formula between readings is called. */
export type MotionWarningSeverity = "warning" | "info";

/** The `motion`s of one `animate` line and one property that go, between two
 *  readings, somewhere their formula does not: every time the line was built
 *  (a loop, a block used again) counted once, with the numbers of the worst.
 *  `sceneInfoOf(model).motionWarnings`. */
export interface MotionWarning {
  /** The line of the `animate` (0 in a tree not parsed from source). */
  line: number;
  /** `position`, `orientation` or `size`. */
  property: string;
  /** How many times it was said of this line and property. */
  count: number;
  /** The steps the worst of them was read in. */
  steps: number;
  /** How far the worst is, halfway between two readings, from its formula. */
  maxError: number;
  /** How far that formula takes the block in all. */
  span: number;
  /** `warning` from `MOTION_WARNING_FROM` of the span, `info` under it. */
  severity: MotionWarningSeverity;
  /** What to change, without the place or the numbers. */
  suggestion: string;
  /** The line, the property, the count, the worst error (and its share of
   *  the span) and the suggestion: plain words, 150 characters at most. */
  message: string;
}

/** The share of its span a `motion` is off by, halfway between two readings,
 *  from which it is a `warning`: under it the eye seldom tells. */
export const MOTION_WARNING_FROM = 0.05;
/** How many `MotionWarning`s a build gives at most, the most serious. */
export const MAX_MOTION_WARNINGS = 32;
/** How many are held while a script is converted: past it the least serious
 *  gives its place to one more serious. */
export const MAX_MOTION_WARNING_PLACES = 256;

/** Whether a warning (`ShapeScriptSceneInfo.warnings`) is the sentence a
 *  `MotionWarning` is made from: what a reader who shows `motionWarnings`
 *  leaves out of the rest, so that it is not said twice. */
export function isMotionWarning(message: string): boolean {
  return /goes evenly between the \d+ times its `motion` of `/.test(message);
}

/** One `motion` found off its formula. */
export interface MotionReading {
  line: number;
  property: string;
  steps: number;
  /** The most `steps` a block may have. */
  mostSteps: number;
  error: number;
  span: number;
  /** Whether, where it is furthest off, nearly all of the step's change is
   *  in one half of the step: what a switch or a reset looks like. */
  abrupt: boolean;
}

interface MotionPlace extends MotionReading {
  count: number;
}

const sixDigits = (value: number): number =>
  Number.isFinite(value) ? Number(value.toPrecision(6)) : value;

const shareOf = ({ error, span }: { error: number; span: number }): number =>
  span > 0 ? error / span : Infinity;

/** Most serious first: a `warning` before an `info`, then by the share of
 *  the span, then the count, then where. */
function moreSerious(a: MotionPlace, b: MotionPlace): number {
  const [shareA, shareB] = [shareOf(a), shareOf(b)];
  if (shareA !== shareB) return shareB > shareA ? 1 : -1;
  return (
    b.count - a.count ||
    a.line - b.line ||
    (a.property < b.property ? -1 : a.property > b.property ? 1 : 0)
  );
}

function motionSuggestion(place: MotionPlace): string {
  if (place.abrupt)
    return "For a reset, hide the object across the step. For a switch, use ease hold keys.";
  const smoother = place.property === "orientation" ? "turn" : "move";
  return place.steps < place.mostSteps
    ? `Use more steps (${place.steps} now, up to ${place.mostSteps}) for a smoother ${smoother}.`
    : `Use a shorter duration or split the block for a smoother ${smoother}.`;
}

function motionWarningOf(place: MotionPlace): MotionWarning {
  const share = shareOf(place);
  const suggestion = motionSuggestion(place);
  const maxError = sixDigits(place.error);
  const span = sixDigits(place.span);
  const percent = Number.isFinite(share)
    ? ` (${Number((100 * share).toPrecision(2))}%)`
    : "";
  const where = `${place.line > 0 ? `line ${place.line} · ` : ""}${place.property}${place.count > 1 ? ` ×${place.count}` : ""}`;
  return {
    line: place.line,
    property: place.property,
    count: place.count,
    steps: place.steps,
    maxError,
    span,
    severity: share >= MOTION_WARNING_FROM ? "warning" : "info",
    suggestion,
    message: `${where} — midpoint error ${maxError}${percent}. ${suggestion}`,
  };
}

/** The `motion`s of one conversion that are off their formulas, by `animate`
 *  line and property. Counted from the numbers themselves, before a warning
 *  is a sentence: so the twenty-first of a kind (`MAX_WARNINGS_PER_KIND`) is
 *  here as the first is, and a serious one late in a script is not lost. */
export class MotionWarningLog {
  private readonly places = new Map<string, MotionPlace>();

  add(reading: MotionReading): void {
    const key = `${reading.line}:${reading.property}`;
    const place = this.places.get(key);
    if (place) {
      place.count++;
      // The worst is kept whole: its steps and its span are its own.
      if (shareOf(reading) > shareOf(place)) Object.assign(place, reading);
      return;
    }
    const added: MotionPlace = { ...reading, count: 1 };
    if (this.places.size >= MAX_MOTION_WARNING_PLACES) {
      // Full: the least serious held gives way to one more serious. (Its
      // count begins again if its line says so once more.)
      let least: [string, MotionPlace] | undefined;
      for (const entry of this.places)
        if (!least || moreSerious(entry[1], least[1]) > 0) least = entry;
      if (!least || moreSerious(added, least[1]) >= 0) return;
      this.places.delete(least[0]);
    }
    this.places.set(key, added);
  }

  /** The most serious `MAX_MOTION_WARNINGS`, the most serious first. */
  warnings(): MotionWarning[] {
    return [...this.places.values()]
      .sort(moreSerious)
      .slice(0, MAX_MOTION_WARNINGS)
      .map(motionWarningOf);
  }
}

/** A grouped kind's tail: "[×12 like this, at lines 3, 9 and 14 …]". */
function groupTail(group: WarningGroup): string {
  const more =
    group.morePlaces > 0
      ? ` and ${group.morePlaces} more`
      : // (Counted and not kept: where they were is not known.)
        group.count > group.messages.length
        ? " and more"
        : "";
  const places =
    group.lines.length > 0
      ? `, at lines ${group.lines.join(", ")}${more}`
      : group.names.length > 1
        ? `, for ${group.names.map((name) => `"${name}"`).join(", ")}${more}`
        : "";
  return ` [×${group.count} like this${places}]`;
}

function clipped(sentence: string, most: number, tail = ""): string {
  if (sentence.length + tail.length <= most) return sentence + tail;
  return `${sentence.slice(0, Math.max(1, most - tail.length - 1)).trimEnd()}…${tail}`;
}

export interface DescribeWarningsOptions {
  /** The characters the sentences come to at most (`WARNING_BUDGET`). */
  budget?: number;
  /** Warnings a conversion counted and did not keep
   *  (`ShapeScriptSceneInfo.omittedWarnings`). */
  omitted?: readonly OmittedWarnings[];
}

/**
 * Warnings as the sentences said to a model. A kind said once or twice is
 * said word for word, as before there were groups. One said
 * `WARNING_GROUP_FROM` times or more is said once, as its first, with how
 * many there were and the lines (or the names) they were at. Over the budget
 * every sentence is cut to an even share before any kind is left out, so a
 * warning of another kind is not lost below a long one; kinds that still do
 * not fit are counted in a last sentence.
 */
export function describeWarnings(
  warnings: readonly string[],
  options: DescribeWarningsOptions = {},
): string[] {
  const budget = Math.max(MIN_WARNING_CHARS, options.budget ?? WARNING_BUDGET);
  const omitted = options.omitted ?? [];
  const parts = groupWarnings(warnings, omitted).flatMap((group) =>
    // (One counted and not kept is said with its count however few.)
    group.count >= WARNING_GROUP_FROM || group.count > group.messages.length
      ? [
          {
            sentence: group.message,
            tail: groupTail(group),
            count: group.count,
          },
        ]
      : group.messages.map((sentence) => ({ sentence, tail: "", count: 1 })),
  );
  const total = parts.reduce(
    (sum, { sentence, tail }) => sum + sentence.length + tail.length,
    0,
  );
  // Within the budget nothing is cut: a sentence is as long as it is.
  const share =
    total <= budget
      ? Infinity
      : Math.max(
          MIN_WARNING_CHARS,
          Math.floor(budget / Math.max(1, parts.length)),
        );
  const lines: string[] = [];
  let used = 0;
  // What is not listed: the kinds that did not fit, and the warnings of
  // kinds past the most a conversion tells apart.
  let unlistedKinds = 0;
  let unlisted = 0;
  for (const { like, count } of omitted)
    if (like === "" && count > 0) {
      unlistedKinds = 1;
      unlisted += count;
    }
  for (const { sentence, tail, count } of parts) {
    const line = clipped(sentence, share, tail);
    // (A later, shorter one may still fit: as many kinds as can be are said.)
    if (share !== Infinity && used + line.length > budget) {
      unlistedKinds++;
      unlisted += count;
      continue;
    }
    used += line.length;
    lines.push(line);
  }
  if (unlisted > 0)
    lines.push(
      `… and ${unlisted} more ${unlisted === 1 ? "warning" : "warnings"}${unlistedKinds > 1 ? ` of ${unlistedKinds} kinds` : ""} not listed: correct the ones above and build again to see them`,
    );
  return lines;
}

/** How much of one budget was used. */
export interface BudgetUse {
  used: number;
  limit: number;
}

/** How much of each of a model's budgets its build used, beside the limit:
 *  what a refusal ("… of a model's 65536 are left") is counted in. */
export interface ShapeScriptUsage {
  /** Objects put in the scene (`maxNodes`). */
  objects: BudgetUse;
  /** Vertices built and kept (`maxVertices`): a boolean's operands are not
   *  counted once it is done. */
  vertices: BudgetUse;
  /** Vertices drawn, each repeat of a shared shape counted again
   *  (`maxDrawnVertices`). */
  drawnVertices: BudgetUse;
  /** Times `motion` formulas were read (`MAX_POSE_FORMULA_READS`). */
  poseFormulaReads: BudgetUse;
  /** Times `ik` limbs were solved (`MAX_IK_SOLVES`). */
  ikSolves: BudgetUse;
  /** Steps `sway`s took (`MAX_SWAY_WORK`). */
  swayWork: BudgetUse;
  /** Steps `skinned` shapes took, a vertex by a bone each
   *  (`MAX_SKIN_WORK`). */
  skinWork: BudgetUse;
  /** Milliseconds the build took (`maxDurationMs`). */
  durationMs: BudgetUse;
  /** Warnings kept, of those that may be: `used` above `limit` never
   *  happens, the rest are in `omittedWarnings`. */
  warnings: BudgetUse;
}

const USAGE_WORDS: Record<keyof ShapeScriptUsage, string> = {
  objects: "objects",
  vertices: "vertices",
  drawnVertices: "drawn vertices",
  poseFormulaReads: "`motion` formula reads",
  ikSolves: "`ik` solutions",
  swayWork: "`sway` steps",
  skinWork: "`skinned` steps",
  durationMs: "ms of build time",
  warnings: "warnings kept",
};

/** The share of a budget from which it is said: a model well within every
 *  limit is told nothing. */
export const USAGE_SAID_FROM = 0.5;

/** The budgets a model used `from` of or more, in a sentence: "" when none.
 *  The time a build took is left out unless asked for: it differs from one
 *  machine to the next, and an answer that changes each run is hard to
 *  compare. */
export function describeUsage(
  usage: ShapeScriptUsage,
  options: { from?: number; duration?: boolean } = {},
): string {
  const from = options.from ?? USAGE_SAID_FROM;
  const said = (Object.keys(USAGE_WORDS) as (keyof ShapeScriptUsage)[])
    .filter((key) => key !== "durationMs" || options.duration === true)
    .flatMap((key) => {
      const { used, limit } = usage[key];
      if (!(limit > 0) || used < from * limit || used <= 0) return [];
      return [
        `${Math.round(used)} of ${limit} ${USAGE_WORDS[key]} (${Math.min(100, Math.round((100 * used) / limit))}%)`,
      ];
    });
  return said.length ? `Budgets used: ${said.join("; ")}.` : "";
}

/** What is known of a failed build besides its message. */
export interface FailureNote {
  /** The line of the innermost statement being converted that has one. */
  line?: number;
  /** Which of the script's own statements was being converted, from 0:
   *  absent for a failure after the last (a model's motion, its stage). */
  statement?: number;
  /** The budgets as they stood. */
  usage?: ShapeScriptUsage;
}

const failures = new WeakMap<object, FailureNote>();

/** Note what is known of a thrown error. What was noted first is kept: the
 *  innermost statement is the one that failed. */
export function noteFailure(error: unknown, note: FailureNote): void {
  if (typeof error !== "object" || error === null) return;
  const before = failures.get(error) ?? {};
  const line = before.line ?? note.line;
  const statement = before.statement ?? note.statement;
  const usage = before.usage ?? note.usage;
  failures.set(error, {
    ...(line === undefined ? {} : { line }),
    ...(statement === undefined ? {} : { statement }),
    ...(usage === undefined ? {} : { usage }),
  });
}

/** What the converter noted of an error it threw, if anything. */
export function failureOf(error: unknown): FailureNote | undefined {
  return typeof error === "object" && error !== null
    ? failures.get(error)
    : undefined;
}

/** A name a message says is not known: looked for in the source. */
const UNKNOWN_NAME =
  /\b(?:Undefined (?:variable|symbol|function)|Unknown (?:function|command|shape|symbol|variable|option)):? `?"?([A-Za-z_][\w.]*)/;

/** The script without its comments, each character where it was. */
function uncommented(script: string): string {
  return script
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (comment) => " ".repeat(comment.length));
}

export interface FailureLocation {
  line?: number;
  column?: number;
}

/**
 * Where a failure is in `script`, 1-based, as far as can be told:
 *
 * 1. the error's own `line` and `column` (a parse error has both);
 * 2. the first line its message names ("`animate` (line 12) has …");
 * 3. the line the converter was on (`failureOf`);
 * 4. for a name the message says is not known, its first use in the source,
 *    with the column of the name.
 *
 * A line found by 2 or 3 has no column of its own: it is given the column
 * the line's statement begins at (its first character that is not a space),
 * which is where the block the message names is written.
 */
export function locateFailure(
  cause: unknown,
  script?: string,
): FailureLocation {
  const thrown = (cause ?? {}) as { line?: unknown; column?: unknown };
  const own = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isInteger(value) && value > 0
      ? value
      : undefined;
  const message = cause instanceof Error ? cause.message : String(cause);
  const rows = script === undefined ? undefined : script.split("\n");
  const within = (line: number | undefined): number | undefined =>
    line !== undefined && (rows === undefined || line <= rows.length)
      ? line
      : undefined;
  const ownLine = own(thrown.line);
  if (ownLine !== undefined) {
    const column = own(thrown.column);
    return { line: ownLine, ...(column === undefined ? {} : { column }) };
  }
  const line = within(lineIn(message)) ?? within(own(failureOf(cause)?.line));
  if (line !== undefined) {
    const begins = rows?.[line - 1]?.search(/\S/) ?? -1;
    return { line, ...(begins >= 0 ? { column: begins + 1 } : {}) };
  }
  const name = UNKNOWN_NAME.exec(message)?.[1];
  if (name === undefined || script === undefined) return {};
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`(?<![\\w.])${escaped}(?![\\w])`).exec(
    uncommented(script),
  );
  if (!found) return {};
  const before = script.slice(0, found.index).split("\n");
  return {
    line: before.length,
    column: (before[before.length - 1] ?? "").length + 1,
  };
}
