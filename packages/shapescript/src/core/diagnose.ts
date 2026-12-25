// A failed build as the diagnostic a tool answers: its code, where it is in
// the source, what of the budgets was used by then, and, where it can be
// told safely, the other statements that fail too. See DIAGNOSTICS.md.

import type { ShapeScriptDiagnostic } from "./types";
import { parseShapeScript } from "../shapescript/parser";
import { astToThreeJS } from "../shapescript/toThreeJS";
import { disposeObject3D } from "../shapescript/dispose";
import type { SceneNode } from "../shapescript/types";
import {
  describeUsage,
  failureOf,
  locateFailure,
} from "../shapescript/diagnostics";

/** Told by the errors' names, which the engine sets itself: a bundle may
 *  carry its own copy of a class, and `instanceof` would then miss it. */
const nameOf = (cause: unknown): unknown =>
  (cause as { name?: unknown } | null | undefined)?.name;

/**
 * What the engine threw, as a diagnostic. `otherwise` is the code of an
 * error that is neither a parse error nor a refusal by a limit. Given the
 * `script`, a failure that names no place is given one where it can be
 * (`locateFailure`); the message is never changed.
 */
export function diagnosticOf(
  cause: unknown,
  otherwise: ShapeScriptDiagnostic["code"],
  script?: string,
): ShapeScriptDiagnostic {
  const name = nameOf(cause);
  const code =
    name === "ParseError"
      ? "PARSE_ERROR"
      : name === "ShapeScriptLimitError"
        ? "LIMIT_EXCEEDED"
        : otherwise;
  // An argument that was refused is not in the script.
  const located =
    code === "INVALID_ARGUMENT" ? {} : locateFailure(cause, script);
  const usage = code === "LIMIT_EXCEEDED" ? failureOf(cause)?.usage : undefined;
  return {
    code,
    message: cause instanceof Error ? cause.message : String(cause),
    ...(located.line === undefined ? {} : { line: located.line }),
    ...(located.column === undefined ? {} : { column: located.column }),
    ...(usage ? { usage } : {}),
  };
}

/** How many failures are looked for after the first. */
export const MAX_FURTHER_FAILURES = 3;
/** The milliseconds looking for them may take in all, and the most the
 *  first failure may have taken for them to be looked for at all: a script
 *  that failed slowly is not built again. */
export const FURTHER_FAILURES_MS = 1500;

/** Builds `nodes` within `maxDurationMs` and releases what it built. */
export type Rebuild = (nodes: SceneNode[], maxDurationMs: number) => void;

const rebuildPlain: Rebuild = (nodes, maxDurationMs) =>
  disposeObject3D(astToThreeJS(nodes, { drawTextures: false, maxDurationMs }));

/** The names in quotes a message gives. */
const quotedIn = (message: string): string[] =>
  [...message.matchAll(/"([^"\n]+)"/g)].flatMap((found) => found[1] ?? []);

/**
 * The other statements of `script` that fail, after the one that threw
 * `cause`: each found by building the script again without the statements
 * that failed before it, so a script with three mistakes is told of all
 * three in one answer. None for a script that fails for another reason than
 * one statement of its own, and it stops, saying nothing more, wherever what
 * it would say could be the first failure's doing:
 *
 * - the failure is a parse error (the parser stops at the first), a limit
 *   (the budgets are of the whole model) or of no one statement (a model's
 *   motion, its stage);
 * - the statement left out is a `define` or a `physics`, which later
 *   statements read;
 * - a later failure quotes a name that a statement left out gives.
 *
 * Bounded by `MAX_FURTHER_FAILURES` and `FURTHER_FAILURES_MS`. What a later
 * statement draws at random (`rnd`) differs with a statement left out, so a
 * failure that depends on it may be missed or be another.
 */
export function furtherFailures(
  script: string,
  cause: unknown,
  rebuild: Rebuild = rebuildPlain,
): ShapeScriptDiagnostic[] {
  const startedAt = Date.now();
  const first = failureOf(cause);
  if (
    first?.statement === undefined ||
    nameOf(cause) === "ShapeScriptLimitError" ||
    nameOf(cause) === "ParseError" ||
    (first.usage?.durationMs.used ?? 0) > FURTHER_FAILURES_MS
  )
    return [];
  let nodes: SceneNode[];
  try {
    nodes = parseShapeScript(script);
  } catch {
    return [];
  }
  const found: ShapeScriptDiagnostic[] = [];
  /** Which of `nodes` are left out, and what they say, to look names up in. */
  const out = new Set<number>();
  let given = "";
  let failed = first.statement;
  while (found.length < MAX_FURTHER_FAILURES) {
    const node = nodes[failed];
    if (!node || node.type === "define" || node.type === "physics") break;
    out.add(failed);
    given += JSON.stringify(node);
    const kept = nodes.flatMap((_, index) => (out.has(index) ? [] : [index]));
    const left = FURTHER_FAILURES_MS - (Date.now() - startedAt);
    if (left <= 0) break;
    let next: unknown;
    try {
      rebuild(
        kept.flatMap((index) => nodes[index] ?? []),
        left,
      );
      break;
    } catch (thrown) {
      next = thrown;
    }
    const note = failureOf(next);
    const statement =
      note?.statement === undefined ? undefined : kept[note.statement];
    const name = nameOf(next);
    if (
      statement === undefined ||
      name === "ShapeScriptLimitError" ||
      name === "ParseError"
    )
      break;
    const diagnostic = diagnosticOf(next, "EVALUATION_ERROR", script);
    if (
      quotedIn(diagnostic.message).some((quoted) =>
        given.includes(JSON.stringify(quoted)),
      )
    )
      break;
    found.push(diagnostic);
    failed = statement;
  }
  return found;
}

const placed = (error: ShapeScriptDiagnostic): string =>
  error.line === undefined
    ? ""
    : `line ${error.line}${error.column === undefined ? "" : `, column ${error.column}`}: `;

/** What follows a diagnostic's own message in a tool's answer: the budgets
 *  used when a limit refused it, and the other failures found. "" when there
 *  is neither. Each begins on a line of its own. */
export function describeDiagnosticTail(error: ShapeScriptDiagnostic): string {
  const lines: string[] = [];
  const budgets = error.usage ? describeUsage(error.usage) : "";
  if (budgets) lines.push(budgets);
  if (error.related?.length) {
    lines.push(
      `${error.related.length === 1 ? "Another statement fails" : `${error.related.length} other statements fail`} too (found by building without the one above):`,
    );
    for (const other of error.related)
      lines.push(`  ${placed(other)}${other.message}`);
  }
  return lines.length ? `\n${lines.join("\n")}` : "";
}
