import type { ToolResult } from "gui-chat-protocol";
import type { ShapeReport } from "../shapescript/report";
import type { PoseAt } from "../shapescript/pose";
import type { ShapeScriptUsage } from "../shapescript/diagnostics";

export interface PresentShapeScriptData {
  script: string;
  /** The `.shape` file this result renders, when it is backed by one. Set for
   *  every result a host with the `files.artifacts` capability produces; absent
   *  for a host that has no file layer, where `script` is the only copy. The
   *  View saves edits back to THIS path — without it, "Apply Changes" only
   *  updates the conversation's copy. */
  filePath?: string | undefined;
  /** The time, in seconds, the call asked to show a model that moves at: the
   *  View opens standing there, paused, in place of playing from the start.
   *  Absent for a call that gave none, and for a model that does not move. */
  time?: number | undefined;
}

/** Args the LLM passes when invoking the tool. Two shapes share this type: the
 *  create path (`script`, saved to a fresh `artifacts/shapes/**` path) and the
 *  present-existing path (`path`, rendered in place). Only `title` is
 *  `required` in TOOL_DEFINITION.parameters because JSON Schema can't express
 *  that either-or; the executor enforces the mutual exclusion. */
export interface PresentShapeScriptArgs {
  title: string;
  script?: string;
  path?: string;
  /** Seconds into the model's motion to report and show it at. Optional: a
   *  call without it is what it always was. */
  time?: number;
}

export type PresentShapeScriptResult = ToolResult<PresentShapeScriptData>;

/** The success shape of `presentShapeScript`.
 *
 *  `data` is REQUIRED here, not optional as on `ToolResult`, because it is the
 *  host's render-eligibility signal: MulmoClaude's MCP bridge only pushes a
 *  tool result into the session — the event the canvas renders the View from —
 *  when the handler set `data`. A result without it is a narrate-only call, so
 *  the LLM would report success while the user saw no 3D view at all. Typing it
 *  as required means dropping it cannot compile.
 *
 *  `error` is never set on it, and is declared so: a caller holding either
 *  result reads `result.error` to tell which it has.
 */
export type PresentShapeScriptRenderedResult = ToolResult<
  PresentShapeScriptData,
  PresentShapeScriptJsonData
> & {
  data: PresentShapeScriptData;
  error?: never;
};

/** What a successful call hands the calling agent beside the message: the
 *  report of the model as built. Not in `data`: the View builds the script
 *  itself, again after every edit, and reports what it built. */
export interface PresentShapeScriptJsonData {
  report: ShapeReport;
  /** Where the model was stood for that report, when the call gave a `time`. */
  pose?: PoseAt;
  /** How much of each budget the build used, beside its limit. */
  usage?: ShapeScriptUsage;
}

export interface ShapeScriptDiagnostic {
  code:
    "INVALID_ARGUMENT" | "PARSE_ERROR" | "EVALUATION_ERROR" | "LIMIT_EXCEEDED";
  message: string;
  /** Where it is in the source, 1-based, when that can be told
   *  (`locateFailure`): a parse error's own place, the line the message
   *  names or the statement that failed is on, or the first use of a name
   *  that is not known. */
  line?: number;
  /** A parse error's own column, or that of the name; for a line told
   *  another way, the column its statement begins at. */
  column?: number;
  /** For `LIMIT_EXCEEDED`: the model's budgets as they stood when one of
   *  them refused it. */
  usage?: ShapeScriptUsage;
  /** Other statements that fail too, found by building without the ones
   *  that failed before (`furtherFailures`). Absent when none was found. */
  related?: ShapeScriptDiagnostic[];
}

/** Errors carry no renderable data; jsonData is returned to the calling agent. */
export type PresentShapeScriptErrorResult = ToolResult<
  never,
  { error: ShapeScriptDiagnostic }
> & {
  data?: never;
  error: ShapeScriptDiagnostic;
};

export type PresentShapeScriptExecutionResult =
  PresentShapeScriptRenderedResult | PresentShapeScriptErrorResult;
