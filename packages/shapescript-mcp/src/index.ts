export { FEATURE_TOOL, GET_FEATURE_TOOL, LIST_FEATURES_TOOL } from "./features";
export {
  LIST_SHOTS_TOOL,
  SEARCH_SHOTS_TOOL,
  GET_SHOT_TOOL,
  TIMELINE_TOOL,
  scriptTimeline,
} from "./camera";
export type { CameraTimelineKey, ScriptTimeline } from "./camera";
export {
  EXPLODED_VIEW_TOOL,
  MOST_EXPLODED_PARTS,
  MOST_EXPLODED_STEPS,
} from "./assembly";
export {
  serve,
  guide,
  SERVER_VERSION,
  VIEW_URI,
  GUIDE_TOOL,
  CHECK_TOOL,
  PRESENT_TOOL,
  SHARE_TOOL,
  SHOW_TOOL,
  MOTION_TOOL,
  FRAMES_TOOL,
  SEARCH_AVATARS_TOOL,
  AVATAR_VERSIONS_TOOL,
  MOST_SCRIPT_BYTES,
  MOST_VIEW_TEXTURE_BYTES,
  MOST_BATCH,
  MOST_REQUEST_BYTES,
} from "./mcp";
export type { McpEnv, ToolContent, ToolResult } from "./mcp";
export {
  DRAFT_SOURCE_TOOL,
  DRAFT_INFO_TOOL,
  LIST_DRAFTS_TOOL,
  EDIT_DRAFT_TOOL,
} from "./drafts";
export {
  HATENA_REF,
  HATENA_REF_010,
  ANI_BASE,
  ANI_FILES,
  ANI_COMMIT,
  isAvatarRef,
} from "./ani";
export {
  serviceAnimationHost,
  busyOf,
  RendererBusyError,
  MOST_FRAMES,
  MOST_FRAME_SIDE,
  MOST_SINGLE_FRAME_SIDE,
} from "./animation";
export type {
  AnimationHost,
  AnimationJob,
  AnimationResult,
  AnimationReview,
  FrameOverlays,
  WireResult,
} from "./animation";
export { frameAdvice, describeFrameAdvice } from "./frameAdvice";
export type {
  FrameAdvice,
  FrameWarning,
  FrameWarningKind,
} from "./frameAdvice";
export {
  renderSheet,
  renderCard,
  CARD_WIDTH,
  CARD_HEIGHT,
  sheetPixels,
  encodePng,
  LOOKS,
  SHEET_CAPTION,
  SHEET_DRAWS,
  MOST_SHEET_TRIANGLES,
  MOST_SAMPLED_SHEET_TRIANGLES,
  REDUCED_SHEET_TRIANGLES,
  MOST_REDUCED_SHEET_TRIANGLES,
  MOST_SAMPLE_GROWTH,
  MOST_SHEET_PIXEL_TESTS,
  APPROXIMATE_LABEL,
} from "./render";
export type { SheetApproximation, SheetOptions } from "./render";
export { serviceYomiHost, readerLine } from "./yomi";
export type { YomiHost, YomiLine, YomiSpoken, YomiWord } from "./yomi";
// The 3D model as one of the kinds of a site that keeps what people share
// (@gui-chat-plugin/mcp-site): given `McpEnv.site`, models are shared there.
export { SHAPE, shapeKind } from "./site/base";
export type { TextureStore } from "./upload";
export { UPLOAD_TOOL } from "./upload";
export { textureTag } from "./upload";
export { sharedViewMap, sharedViewId } from "./sharedMap";
// A pinned terrain part's archive by its ref, validated, for a deployment
// that serves it raw (`application/zip`).
export { partTerrainZip } from "./parts";
// The Mulmo3D CLI and its skill, handed out as files a deployment keeps
// (`McpEnv.cli`).
export {
  CLI_TOOL,
  CLI_FILES,
  CLI_CHUNK,
  MOST_CLI_CHUNK,
  assetsCli,
  manifestOf,
} from "./cli";
export type { CliFile, CliFileName, CliKit, CliManifest } from "./cli";
// The part catalog over plain HTTP, for a reader that is no MCP host (the
// Mulmo3D CLI): a site answers `PARTS_API` with `partsCatalog`.
export { PARTS_API, partsCatalog } from "./partsApi";

export { draftPartMaps } from "./parts";
