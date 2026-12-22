// A YomiScript speech plan: what a `dialogue` line's `yomi "…" ids "…"
// steps "…"` holds, a compact and accented description of the speech that a
// page turns into sound (`../sound/yomi`). Pure data: nothing is synthesized
// here.

/** The seconds of one step of a plan. */
export const YOMI_STEP_SECONDS = 0.025;
/** The most characters of a plan's `ys`. */
export const MAX_YOMI_SCRIPT = 12_000;
/** The most ids (and steps) of a plan. */
export const MAX_YOMI_TOKENS = 510;
/** The largest id. */
export const MAX_YOMI_ID = 65_535;
/** The fewest and most steps of a plan in all: 0.05 s and 12 s, a line's
 *  least and most sound. */
export const MIN_YOMI_STEPS = 2;
export const MAX_YOMI_STEPS = 480;

export const JAPANESE_VOICES = [
  "saya",
  "aya",
  "akane",
  "tsubaki",
  "eri",
] as const;
export type JapaneseVoice = (typeof JAPANESE_VOICES)[number];
export function isJapaneseVoice(value: unknown): value is JapaneseVoice {
  return JAPANESE_VOICES.some((name) => name === value);
}

export type YomiPlan = { preset?: "elder" | "heroine" | JapaneseVoice } & (
  | { version: 2; ys: string }
  | {
      version: 1;
      /** The YomiScript of the line: `ja /…/`. */
      ys: string;
      ids: number[];
      /** How many steps each id lasts, one for each id. */
      steps: number[];
    }
);

/** What could end a quoted string in a script, or is not text. */
const UNSAFE = /["\\\p{Cc}\p{Cs}\u2028\u2029]/u;

const integers = (
  value: unknown,
  name: string,
  least: number,
  most: number,
): number[] => {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_YOMI_TOKENS
  )
    throw new Error(`its \`${name}\` are 1 to ${MAX_YOMI_TOKENS} integers`);
  return Array.from(value, (each: unknown) => {
    if (
      !Number.isInteger(each) ||
      (each as number) < least ||
      (each as number) > most
    )
      throw new Error(
        `its \`${name}\` are each an integer from ${least} to ${most}`,
      );
    return each as number;
  });
};

/** `value` as a plan: a copy with its playback fields alone. Throws why it is not
 *  one. */
export function validateYomiPlan(value: unknown): YomiPlan {
  const plan = (value ?? {}) as Record<string, unknown>;
  if (plan.version !== 1 && plan.version !== 2)
    throw new Error("unknown speech plan version");
  const { ys } = plan;
  if (
    typeof ys !== "string" ||
    ys.length > MAX_YOMI_SCRIPT ||
    !ys.startsWith("ja /") ||
    !ys.endsWith("/") ||
    ys.length < "ja /x/".length ||
    UNSAFE.test(ys)
  )
    throw new Error(
      `its \`yomi\` is \`ja /…/\`, at most ${MAX_YOMI_SCRIPT} characters, with no quotes, backslashes or control characters`,
    );
  if (plan.version === 2) {
    if (
      "ids" in plan ||
      "steps" in plan ||
      !/^ja \/<a:(?:0|[1-9]\d*)[NHLUDhlud]?>/.test(ys)
    )
      throw new Error(
        "a version 2 plan starts with a Japanese phrase accent and has no ids or steps",
      );
    return { version: 2, ys };
  }
  const ids = integers(plan.ids, "ids", 0, MAX_YOMI_ID);
  // (The deployed engine takes no step of zero.)
  const steps = integers(plan.steps, "steps", 1, MAX_YOMI_STEPS);
  if (ids.length !== steps.length)
    throw new Error(
      `its \`ids\` (${ids.length}) and \`steps\` (${steps.length}) are not as many`,
    );
  const total = steps.reduce((sum, step) => sum + step, 0);
  if (total < MIN_YOMI_STEPS || total > MAX_YOMI_STEPS)
    throw new Error(
      `its \`steps\` come to ${total}, and a line's are ${MIN_YOMI_STEPS} to ${MAX_YOMI_STEPS} (${MAX_YOMI_STEPS * YOMI_STEP_SECONDS} s)`,
    );
  return { version: 1, ys, ids, steps };
}

/** A script's `ids "0 57 …"` or `steps "13 3 …"` as numbers. */
export function yomiNumbers(text: unknown, name: string): number[] {
  if (
    typeof text !== "string" ||
    text.length > MAX_YOMI_TOKENS * 6 ||
    !/^\s*\d{1,5}(?:\s+\d{1,5})*\s*$/.test(text)
  )
    throw new Error(
      `its \`${name}\` are integers in quotes, with spaces between`,
    );
  return text.trim().split(/\s+/).map(Number);
}

/** Duration when known. A version 2 plan is timed in the browser. */
export const yomiPlanSeconds = (plan: YomiPlan): number | undefined =>
  plan.version === 2
    ? undefined
    : plan.steps.reduce((sum, step) => sum + step, 0) * YOMI_STEP_SECONDS;

/** What a plan's sound is kept by: the same for the same plan. */
export const yomiPlanKey = (plan: YomiPlan): string =>
  plan.preset
    ? JSON.stringify(plan)
    : plan.version === 2
      ? JSON.stringify([2, plan.ys])
      : JSON.stringify([plan.ys, plan.ids, plan.steps]);
