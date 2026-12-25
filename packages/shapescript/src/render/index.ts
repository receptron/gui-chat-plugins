// `./render` entry — server-only rasterisation of a ShapeScript model to a PNG.
//
// Separate from `.` because of what it needs: `node:fs`, `node:module`, and a
// headless Chromium. The main entry is imported by the Vue build, so anything
// here reaching it would put a browser driver in a browser bundle.
//
// A host wires this to whatever it calls tools: MulmoClaude registers a
// `renderShapeScript` MCP tool, MulmoTerminal serves the same tool through its
// own MCP surface. Neither owns the renderer, which is the point — the two used
// to be one copy each.
export {
  renderShapeScriptSheet,
  RenderUnavailableError,
  CHROMIUM_HINT,
  RENDER_TIMEOUT_MS,
  LAUNCH_TIMEOUT_MS,
  NAVIGATION_TIMEOUT_MS,
  RENDER_BUDGET_MS,
} from "./renderer";
export type { RenderShapeScriptOptions } from "./renderer";
export { buildRenderPage, gridFor } from "./page";
export type { ViewAngle, RenderPageOptions } from "./page";
export {
  executeRenderShapeScript,
  viewAngles,
  RENDER_SHAPE_SCRIPT_TOOL_NAME,
  RENDER_SHAPE_SCRIPT_DESCRIPTION,
  RENDER_SHAPE_SCRIPT_PROMPT,
  RENDER_SHAPE_SCRIPT_SCHEMA,
  RENDER_TOOL_TIMEOUT_MS,
  MANAGE_TOOL_TIMEOUT_MS,
  renderOptionsFrom,
  savedMessage,
} from "./tool";
export type {
  RenderToolDeps,
  RenderToolResult,
  RenderToolRenderers,
} from "./tool";
// The still as the viewers draw it (`quality: "viewer"`), and what the sheet
// says it left out.
export {
  SHEET_DRAWS,
  sheetOmissions,
  stillMessage,
  stillOptionsFrom,
} from "./tool";
export {
  renderShapeScriptStill,
  StillUnavailableError,
  STILL_PAGE_FILE,
} from "./still";
export type { RenderShapeScriptStillOptions } from "./still";
export type { StillDrawn, StillRequest } from "./stillScene";
// Opt-in faces for the still's `text { font "…" }`: `loadFonts` of
// `renderShapeScriptStill`. Nothing is read unless a caller gives a loader.
export {
  fontDirectoryLoader,
  fontDirectoryReader,
  fontFilesFor,
  loadFontFaces,
  FONT_PAGE_FILE,
  MAX_FONT_PAGES,
} from "./fonts";
export type { FontFaces, FontLoader, FontPageReader } from "./fonts";
export { renderShapeThumbnail } from "./thumbnail";
// Opt-in: a render beside a reference PNG the caller supplies, as one
// labelled picture (COMPARE.md). Nothing here calls it; the module itself is
// pure, and the main entry exports it too for a caller with no Node.
export {
  compareWithReference,
  readComparisonPicture,
  isComparisonError,
  ComparisonError,
  COMPARISON_LIMITS,
  LEAST_COMPARISON_SIDE,
  MOST_COMPARISON_ASPECT,
  MOST_COMPARISON_WIDTH,
  MOST_PANEL_HEIGHT,
  MOST_COMPARISON_BYTES,
  LEAST_PANEL_HEIGHT,
} from "../export/compare";
export type {
  CompareOptions,
  Comparison,
  ComparisonInput,
  ComparisonLabel,
  ComparisonLimits,
  ComparisonOrder,
  ComparisonPanel,
  ComparisonPicture,
} from "../export/compare";
