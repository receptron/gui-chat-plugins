export interface Messages {
  untitled: string;
  resetCamera: string;
  wireframe: string;
  grid: string;
  /** Toggle: the opt-in studio lights (environment map, tone mapping, ground
   *  shadow) in place of the default ones. */
  studioLighting: string;
  /** The playback button of a model that moves, while it stands still. */
  play: string;
  /** The same button while the model is playing. */
  pause: string;
  /** The accessible name of the time control beside it, in seconds. */
  playbackTime: string;
  /** The sound button of a model with music, while it is silent. */
  soundOn: string;
  /** The same button while the music is on. */
  soundOff: string;
  /** Heading for why the music could not be played. */
  soundError: string;
  parseError: string;
  editSource: string;
  scriptEditorLabel: string;
  applyChanges: string;
  saveError: string;
  /** The Download menu's trigger; the formats are its items. */
  download: string;
  /** Hint beside "USDZ" in the Download menu: what the format is for. */
  downloadUsdz: string;
  /** Hint beside "GLB" (binary glTF) in the Download menu. */
  downloadBaked: string;
  downloadGlb: string;
  /** Hint beside "STL" in the Download menu. */
  downloadStl: string;
  /** Hint beside "USDZ (animated)" and "GLB (animated)", offered only for a
   *  model that moves: the file plays the whole motion. */
  downloadAnimated: string;
  /** Hint beside "Captions (WebVTT)", offered only for a model whose script
   *  has a `dialogue`: its lines as a subtitle file. */
  downloadCaptions: string;
  /** The accessible name of the captions shown over a model that speaks. */
  captions: string;
  /** Heading for what the sound says of the device's own voice (which one
   *  says the lines, or why none does). */
  speech: string;
  exportError: string;
  /** Copies the ShapeScript source to the clipboard. */
  copyScript: string;
  /** Transient label after a successful copy. */
  copied: string;
  /** Heading for commands the script used that this viewer does not draw. */
  sceneWarnings: string;
  /** Heading for the script's `print` lines. */
  printOutput: string;
  /** Heading for what the report of the drawn model warns about: a CSG block
   *  that removed nothing or left nothing, a script that draws nothing. */
  modelWarnings: string;
  /** One line under the notices: what is drawn. `{size}` is "2 × 1 × 1",
   *  `{meshes}` and `{triangles}` are counts. */
  modelSummary: string;
}
