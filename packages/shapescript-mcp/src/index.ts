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
  MOST_SCRIPT_BYTES,
  MOST_VIEW_TEXTURE_BYTES,
  MOST_BATCH,
  MOST_REQUEST_BYTES,
} from "./mcp";
export type { McpEnv, ToolContent, ToolResult } from "./mcp";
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
  MOST_SHEET_PIXEL_TESTS,
} from "./render";
export type { SheetOptions } from "./render";
// The bundled avatar: the names a script may ask for, and where its files are
// served (a deployment puts them there).
export {
  ANI_AVATAR,
  ANI_FILES,
  ANI_MOTIONS,
  ANI_ORIGIN,
  motionFile,
} from "./ani";
// The 3D model as one of the kinds of a site that keeps what people share
// (@gui-chat-plugin/mcp-site): given `McpEnv.site`, models are shared there.
export { SHAPE, shapeKind } from "./site/base";
