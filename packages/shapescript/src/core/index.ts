export type {
  PresentShapeScriptData,
  PresentShapeScriptJsonData,
  PresentShapeScriptArgs,
  PresentShapeScriptResult,
  PresentShapeScriptRenderedResult,
  PresentShapeScriptErrorResult,
  PresentShapeScriptExecutionResult,
  ShapeScriptDiagnostic,
} from "./types";
export { TOOL_NAME, TOOL_DEFINITION } from "./definition";
export {
  pluginCore,
  presentShapeScript,
  executePresentShapeScript,
} from "./plugin";
export type { ShapeScriptExecuteContext } from "./plugin";
export { executeShapeScriptDispatch, locateShape } from "./dispatch";
export type { ShapeScriptDispatchContext, ShapeFileOps } from "./dispatch";
export {
  isShapeScriptDispatchArgs,
  readLoadShapeResult,
  readSaveShapeResult,
} from "./contract";
export type {
  LoadShapeArgs,
  SaveShapeArgs,
  ShapeScriptDispatchArgs,
  ShapeScriptDispatchResult,
} from "./contract";
export {
  isPresentableShapePath,
  isShapeArtifactPath,
  shapeArtifactPath,
  usdzArtifactPath,
  stlArtifactPath,
  toArtifactsRelative,
  SHAPE_EXTENSIONS,
} from "./paths";
// USDZ export: the pure serialiser (shared with the View's download button) and
// the `exportShapeScriptUsdz` tool, which needs only the generic `files`
// capability — so it lives on `.` rather than a server-only entry.
export {
  sceneToUsdz,
  shapeScriptToUsdz,
  USDZ_MIME_TYPE,
  USDZ_EXTENSION,
} from "../export/usdz";
// GLB and STL: the same pure shape, browser-side only so far (the View's
// download buttons); no tool wraps them yet.
export {
  sceneToGlb,
  shapeScriptToGlb,
  GLB_MIME_TYPE,
  GLB_EXTENSION,
} from "../export/glb";
export {
  sceneToStl,
  shapeScriptToStl,
  STL_MIME_TYPE,
  STL_EXTENSION,
} from "../export/stl";
export { shapeScriptToVtt } from "../export/vtt";
export { exportShapeScript } from "../export/model";
export type { ExportOptions, ClipExportOptions } from "../export/model";
export { USDZ_TIME_CODES_PER_SECOND, CLIP_NAME } from "../export/clip";
export type { SerialiseOptions } from "../export/clip";
export {
  resolveShapeSource,
  executeExportShapeScriptUsdz,
  EXPORT_USDZ_TOOL_NAME,
  EXPORT_USDZ_DESCRIPTION,
  EXPORT_USDZ_PROMPT,
  EXPORT_USDZ_SCHEMA,
  EXPORT_USDZ_TOOL_TIMEOUT_MS,
} from "../export/tool";
export type { ExportUsdzResult } from "../export/tool";
// Printable STL through manifold: one watertight solid in print coordinates,
// with a report, and the `exportShapeScriptStl` tool. manifold's WebAssembly
// is loaded only when one of these runs.
export {
  shapeScriptToPrintableStl,
  loadManifold,
  binaryStl,
} from "../export/printable";
export type { PrintReport, PrintableOptions } from "../export/printable";
export {
  executeExportShapeScriptStl,
  describePrintReport,
  EXPORT_STL_TOOL_NAME,
  EXPORT_STL_DESCRIPTION,
  EXPORT_STL_PROMPT,
  EXPORT_STL_SCHEMA,
  EXPORT_STL_TOOL_TIMEOUT_MS,
} from "../export/stlTool";
export type { ExportStlResult } from "../export/stlTool";
export {
  executeManageShapeScript,
  existingShapePost,
  shapePostFrom,
  shapePostPatch,
  shapePostSummary,
  shapePostUrl,
  stampOf,
  listLimitOf,
  normalizeKeywords as normalizeShapeKeywords,
  MANAGE_TOOL_NAME,
  MANAGE_ACTIONS,
  MANAGE_DESCRIPTION,
  MANAGE_PROMPT,
  MANAGE_SCHEMA,
  GET_LIST_DEFAULT_LIMIT,
  GET_LIST_MAX_LIMIT,
  SHAPE_GALLERY_URL,
  SHAPE_POST_KEYS,
  SHAPE_POST_LIMITS,
  SHAPE_SCRIPT_CONTENT_TYPE,
  SHAPE_OBJECT_CACHE_CONTROL,
  requireScriptBytes,
  licenseFor,
  expectOf,
  NOT_CONNECTED_MESSAGE,
  POST_CHANGED_MESSAGE,
  LICENSE_REQUIRED_MESSAGE,
  SHAPE_LICENSE,
  SHAPE_LICENSE_LABEL,
  SHAPE_LICENSE_URL,
} from "./manage";
export type {
  ShapeLicense,
  ManageShapeAction,
  ManageShapeScriptContext,
  ManageShapeResult,
  ShapeGalleryWriter,
  ShapePostDoc,
  ShapePostExpect,
  ShapePostPatch,
  ShapePostSummary,
} from "./manage";
export { samples } from "./samples";

// Re-export ShapeScript utilities
export {
  partDirectives,
  linkParts,
  namespacePartTexture,
  namespacePartTextures,
  parseShapeScript,
  MAX_EFFECT_LINES,
  MAX_EFFECT_EXPANSION,
} from "../shapescript/parser";
export type { EffectKind } from "../shapescript/parser";
export {
  generatorInputs,
  readGeneratorInputs,
  generatorCall,
  MAX_GENERATOR_INPUTS,
} from "../shapescript/generator";
export type { GeneratorInput } from "../shapescript/generator";
export {
  astToThreeJS,
  sceneInfoOf,
  enableManifoldCsg,
  ensureCsgEngine,
  setDefaultCsgEngine,
  csgEngineFor,
  MAX_SCRIPT_LIGHTS,
  STAGE_BAR_BEATS,
} from "../shapescript/toThreeJS";
// A `camera` and `light`s that move on the model's timeline (`key`, `target`,
// cuts): where each is at a time, read where the model then stands.
export {
  cameraAt,
  lightAt,
  aimOf,
  channelAt,
  describeStage,
  stageCutTimes,
  shotStartAt,
  MAX_STAGE_KEYS,
  STAGE_EASES,
} from "../shapescript/stage";
export type {
  StageCamera,
  StageChannel,
  StageEase,
  StageLight,
  StageMark,
  StagePoint,
} from "../shapescript/stage";
// Dancers that travel between marks (`formation`), and confetti and stars
// on the model's timeline (`particles`), drawn beside the model.
export {
  describeFormation,
  travelAt,
  travelsOf,
  travelShare,
  FORMATION_FACES,
  MAX_FORMATION_DANCERS,
  MAX_FORMATION_MARKS,
  MAX_TRAVEL_STEP,
} from "../shapescript/formation";
export type {
  FormationFace,
  ScriptFormation,
  Travel,
  TravelMark,
} from "../shapescript/formation";
export {
  describeParticles,
  particlesOf,
  MAX_PARTICLES,
  MAX_PARTICLE_BLOCKS,
  MAX_PARTICLE_BURSTS,
  PARTICLE_DEFAULTS,
  PARTICLE_KINDS,
} from "../shapescript/particles";
export type {
  ParticleField,
  ParticleKind,
  ParticlesDraft,
  ScriptParticles,
} from "../shapescript/particles";
// What characters say (`dialogue`): captions, WebVTT, the mouths of an anime
// face, and each line's recorded sound, as data. What plays it is `./sound`.
export {
  captionsAt,
  captionSpan,
  decodeLineAudio,
  describeDialogue,
  dialogueVtt,
  encodeLineAudio,
  lineAudioOf,
  lineYomiOf,
  lipCues,
  voicedSpans,
  CAPTION_HOLD,
  DEFAULT_DUCK,
  LINE_AUDIO_RATE,
  MAX_DIALOGUE_AUDIO_SECONDS,
  MAX_DIALOGUE_LINES,
  MAX_LINE_AUDIO_SECONDS,
  MAX_LINE_AUDIO_TEXT,
  MAX_LINE_SECONDS,
  MAX_LINE_TEXT,
  MAX_LIP_KEYS,
  VTT_EXTENSION,
  VTT_MIME_TYPE,
} from "../shapescript/dialogue";
// Where a recorded line is heard from (`sound at "name"`) and how loud over
// its time (`volume`), as numbers: the gains `./sound` mixes it with.
export {
  distanceGain,
  listenerOf,
  listenerRight,
  panOf,
  placeAt,
  placedGains,
  sampleLinePlace,
  stereoGains,
  volumeAt,
  volumeKeys,
  DEFAULT_SOUND_NEAR,
  LINE_PLACE_RATE,
  MAX_SOUND_DISTANCE,
  MAX_VOLUME_KEYS,
  MAX_VOLUME_LEVEL,
  MIN_SOUND_NEAR,
} from "../shapescript/spatial";
export type {
  LinePlace,
  LineSoundInfo,
  LineVolume,
  SoundListener,
} from "../shapescript/spatial";
export { linePlaceOf } from "../shapescript/dialogue";
// A line's compact speech plan (`yomi`, plus `ids` and `steps` for v1), which `./sound` voices.
export {
  JAPANESE_VOICES,
  isJapaneseVoice,
  type JapaneseVoice,
  validateYomiPlan,
  yomiPlanKey,
  yomiPlanSeconds,
  MAX_YOMI_ID,
  MAX_YOMI_SCRIPT,
  MAX_YOMI_STEPS,
  MAX_YOMI_TOKENS,
  MIN_YOMI_STEPS,
  YOMI_STEP_SECONDS,
} from "../shapescript/yomiPlan";
export type { YomiPlan } from "../shapescript/yomiPlan";
export type {
  Caption,
  DialogueLang,
  DialogueLineInfo,
  DialogueVoice,
  LipCue,
  MouthKey,
  ScriptDialogue,
} from "../shapescript/dialogue";
export type {
  ShapeScriptSceneInfo,
  ScriptCamera,
  ScriptLight,
  ScriptShadowMap,
  CsgBlockRecord,
  CsgEngine,
  CsgEvaluator,
  CsgOperand,
} from "../shapescript/toThreeJS";
// Read-only: where an evaluated scene's aurora stands (for aiming a camera).
export { auroraAzimuthOf } from "../shapescript/sky";
export { prepareImpostorCache } from "../shapescript/impostorCache";
export type { SceneNode } from "../shapescript/types";
export {
  bakeImpostorBundle,
  applyImpostorBundle,
} from "../shapescript/impostorBundle";
export { loadGlb, MAX_GLB_BYTES } from "../shapescript/glb";
export type { ConversionOptions } from "../shapescript/toThreeJS";
export { TIME_STANDS_STILL } from "../shapescript/toThreeJS";
// Texture assets: the pictures a host supplies in memory for a script's
// `texture "name"`, and the generated one to check a mapping with.
export {
  setTextureAssets,
  textureAssets,
  testPatternTexture,
  textureAssetProblem,
  textureAssetToJson,
  textureAssetFromJson,
  textureAssetJsonBytes,
  // For a viewer that draws an overlay's `image "name"` itself.
  findTextureAsset,
  textureFromAsset,
  TEST_PATTERN_TEXTURE,
  MAX_TEXTURE_SIZE,
  MAX_TEXTURE_BYTES,
} from "../shapescript/textures";
export type {
  TextureAsset,
  TextureAssets,
  TextureAssetJson,
} from "../shapescript/textures";
// Screen overlays (`sceneInfoOf(model).overlays`): where a viewer draws each
// sprite of one at a time in a frame, where an anchored one's part is on
// screen, and which text collides or leaves the frame. See OVERLAYS.md.
export {
  OVERLAY_HEIGHT,
  counterText,
  makeOverlay,
  overlayAnchorPoint,
  overlayAspect,
  overlayBounds,
  overlayEnd,
  overlayFrame,
  overlayPlacement,
  reviewOverlays,
  segmentText,
} from "../shapescript/overlay";
export type {
  Overlay,
  OverlayAspect,
  OverlayDraw,
  OverlayKind,
  OverlayPoint,
  OverlayReview,
  OverlaySprite,
} from "../shapescript/overlay";
// The material presets (`material wood`) and wood grain (`grain y`).
export { MATERIAL_PRESETS } from "../shapescript/evaluator";
export { GRAIN_RING, grainOf, grainUniforms } from "../shapescript/grain";
export type { Grain } from "../shapescript/grain";
// Surface noise (`noise color … bump …`): what a material was given, and the
// noise itself as numbers, for anything that has to know it without a GPU.
export {
  NOISE_CELL,
  NOISE_OCTAVES,
  NOISE_BLEND,
  noiseOf,
  noiseDrawnOn,
  noiseUniforms,
  noiseValueAt,
  noiseBlendAt,
  noiseColorAt,
  noiseHeightAt,
  noiseFrameScale,
} from "../shapescript/noise";
export type { Noise, NoisePoint } from "../shapescript/noise";
// Glass that bends what is behind it (`refraction ior … thickness …`).
export {
  MAX_IOR,
  REFRACTION_DEFAULTS,
  REFRACTION_ROUGHNESS,
  refractionOf,
} from "../shapescript/refraction";
export type { Refraction } from "../shapescript/refraction";
// `vrm "name"`: what a host passes as `ConversionOptions.vrm`. The loader is
// the `./vrm` entry.
export { MAX_VRM_INSTANCES, MAX_VRM_MOTION_SECONDS } from "../shapescript/vrm";
export type { VrmLibrary, VrmMotion } from "../shapescript/vrm";
// Releases a built model: its geometries, its materials and its textures.
export { disposeObject3D } from "../shapescript/dispose";
// The report of a built model: what the tool returns to the agent, and what
// the View shows of the script it drew.
export {
  shapeReportOf,
  describeShapeReport,
  summarizeShapeReport,
} from "../shapescript/report";
export type { ShapeReport } from "../shapescript/report";
// Diagnostics for large scripts (DIAGNOSTICS.md): warnings grouped by kind
// within a budget, the budgets a build used beside their limits, and a
// failure's place in the source and the other statements that fail too.
export {
  describeWarnings,
  groupWarnings,
  isMotionWarning,
  warningKind,
  describeUsage,
  locateFailure,
  failureOf,
  MAX_WARNINGS_PER_KIND,
  MAX_GROUP_PLACES,
  MAX_MOTION_WARNINGS,
  MOTION_WARNING_FROM,
  WARNING_GROUP_FROM,
  WARNING_BUDGET,
  USAGE_SAID_FROM,
} from "../shapescript/diagnostics";
export type {
  BudgetUse,
  DescribeWarningsOptions,
  FailureLocation,
  FailureNote,
  MotionWarning,
  MotionWarningSeverity,
  OmittedWarnings,
  ShapeScriptUsage,
  WarningGroup,
} from "../shapescript/diagnostics";
export {
  diagnosticOf,
  furtherFailures,
  describeDiagnosticTail,
  MAX_FURTHER_FAILURES,
  FURTHER_FAILURES_MS,
} from "./diagnose";
export type { Rebuild } from "./diagnose";
// What a viewer draws a model under and from where: the lights the View and
// the MCP view share, the opt-in studio ones, and a scene and a viewpoint to
// compare them with. Display only; nothing here touches the DOM.
export {
  MAX_MOTION_BLUR_SAMPLES,
  MOTION_BLUR_FPS,
  POSTPROCESS_LOOKS,
  createPostprocess,
  motionBlurTimes,
  type MotionShutter,
  type Postprocess,
  type PostprocessLook,
} from "../display/postprocess";
export {
  createViewerLighting,
  roomEnvironment,
  DEFAULT_LIGHTING,
  METAL_REFLECTION,
  STUDIO_LIGHTING,
  VIEWER_FOV,
  SCRIPT_LIGHT_INTENSITY,
  SCRIPT_LIGHT_NAME,
  SCRIPT_LIGHT_PENUMBRA,
  SCRIPT_LIGHT_SPREAD,
} from "../display/lighting";
export type {
  EnvironmentMap,
  LightingMode,
  StudioSettings,
  ViewerLighting,
  ViewerLightingOptions,
} from "../display/lighting";
export {
  HOME_VIEWPOINT,
  STUDIO_COMPARISON,
  readViewpoint,
} from "../display/comparison";
export type { Viewpoint } from "../display/comparison";
export {
  createViewerCamera,
  fitFraming,
  framingOf,
  scriptFraming,
  narrowestHalfAngle,
  FIT_DIRECTION,
  FIT_MARGIN,
  SCRIPT_CAMERA_FOV,
} from "../display/camera";
export type {
  Framing,
  ViewerCamera,
  ViewerCameraOptions,
} from "../display/camera";
// What a model asks of a renderer beyond its triangles, and what a picture
// that draws only some of it left out, in words.
export {
  sceneEffectsOf,
  omittedEffects,
  describeOmissions,
} from "../display/effects";
export type { SceneEffects, DrawnEffects } from "../display/effects";
// A model's pose at a time: what `animate { key … }` blocks ask of it. One
// evaluator for a seek, a frame of a playback, and a still or an export.
export {
  animationOf,
  seekPose,
  poseModel,
  clampPoseTime,
  MAX_POSE_KEYS,
  // What a block's `motion` formulas are read within, into keys.
  POSE_FORMULA_RATE,
  POSE_FORMULA_ACCURACY,
  MAX_POSE_FORMULA_READS,
  poseFormulaSteps,
  // A tool's or a download's optional `time`: one way in for all of them.
  poseTimeOf,
  poseModelAt,
  poseMatrixAt,
  describePoseAt,
  // A model's whole motion as samples a file plays: what a GLB's animation
  // and a USDZ's time samples are both written from.
  samplePoseClip,
  describePoseClip,
  CLIP_TICK_RATES,
  CLIP_SAMPLE_RATE,
  MAX_CLIP_TICKS,
  MAX_CLIP_SAMPLES,
} from "../shapescript/pose";
export type {
  PoseClip,
  PoseClipTrack,
  PoseAt,
  ModelAnimation,
  PoseTrack,
  PoseChannel,
  PoseChannelName,
  PoseTurn,
  PoseEase,
} from "../shapescript/pose";
// Playing a model that moves, as both viewers do: display only.
export {
  createModelPlayback,
  motionBounds,
  motionReach,
  playbackLabel,
  prefersReducedMotion,
} from "../display/playback";
export type {
  ModelPlayback,
  ModelPlaybackOptions,
  MotionReach,
  PlaybackClock,
} from "../display/playback";
// A script's `jingle`, as data: the score and its limits. What plays it, with
// the synthesizer, is the `./sound` entry, for a page alone.
export {
  describeJingle,
  JINGLE_INSTRUMENTS,
  MAX_JINGLE_HELD,
  MAX_JINGLE_HOLD,
  MAX_JINGLE_NOTES,
  MAX_JINGLE_PARTS,
  MAX_JINGLE_SECONDS,
  MAX_JINGLE_TEXT,
} from "../shapescript/jingle";
export type { JingleScore } from "../shapescript/jingle";
// What a script's `physics` worked out besides the motion
// (`sceneInfoOf(model).physics`), and its limits.
export {
  describePhysics,
  MAX_PHYSICS_BALLS,
  MAX_PHYSICS_BOXES,
  MAX_PHYSICS_IMPACTS,
  MAX_PHYSICS_SECONDS,
  MAX_PHYSICS_WORK,
} from "../shapescript/physics";
export type {
  ImpactMusic,
  ImpactNote,
  PhysicsBodyName,
  PhysicsImpact,
  ScriptPhysics,
} from "../shapescript/physics";
// What a script's `skeleton`s built (`sceneInfoOf(model).skeletons`): the
// bones, what holds which, the rest each pose is turned from, its `ik`s, its
// `skinned` meshes, and of a `rig` its kind and clip.
export { describeSkeletons, MAX_SKELETON_BONES } from "../shapescript/skeleton";
export type {
  ScriptSkeleton,
  SkeletonBone,
  SkeletonIk,
  SkeletonRig,
  SkeletonSkin,
  SkeletonSway,
} from "../shapescript/skeleton";
// A skeleton's `sway`s (`sceneInfoOf(model).skeletons[…].sways`): what limits
// them and what each option may be.
export {
  MAX_SWAY_COLLIDERS,
  MAX_SWAY_KEYS,
  MAX_SWAY_WARMUP,
  MAX_SWAY_WORK,
  SWAY_DEFAULTS,
  SWAY_RANGES,
} from "../shapescript/sway";
export { MAX_SKIN_PAINTS, MAX_SKIN_WORK } from "../shapescript/skin";
export {
  MAX_CLIP_REPEATS,
  MAX_CLIP_SECONDS,
  RIG_CLIPS,
  RIG_KINDS,
} from "../shapescript/rig";
export type { RigClip } from "../shapescript/rig";
// A `rig`'s `dance` (`sceneInfoOf(model).skeletons[…].rig.dance`): its moves,
// their overlays, and what limits one.
export {
  DANCE_GESTURES,
  DANCE_MOVES,
  MAX_DANCE_MOVES,
  MAX_DANCE_SECONDS,
} from "../shapescript/dance";
export type {
  DanceGesture,
  DanceMoveName,
  RigDance,
} from "../shapescript/dance";
// The height of a `snowfield`'s surface, for anything that stands on it.
export { snowHeight } from "../shapescript/snowfield";
export type { RigClipName, RigKind } from "../shapescript/types";
export { MAX_IK_SOLVES, MAX_IK_SPANS } from "../shapescript/ik";
export type { Framed } from "../display/camera";
export {
  createModelDisplay,
  setLodViewport,
  instanceable,
  DISPLAY_NAME,
  INSTANCES_NAME,
  MIN_INSTANCES,
} from "../display/instancing";
export type {
  ModelDisplay,
  ModelDisplayOptions,
  ModelDisplayStats,
} from "../display/instancing";

export { Survey, surveyLOD } from "../shapescript/survey";
export { loadTerrainZip } from "../shapescript/terrainZip";

// Opt-in: a rendered PNG beside a reference PNG the caller supplies, as one
// labelled picture (COMPARE.md). Pure (no DOM, no Node), so it is here for a
// caller that cannot load `./render`, which exports it too.
export {
  compareWithReference,
  readComparisonPicture,
  isComparisonError,
  ComparisonError,
  COMPARISON_LIMITS,
  MOST_COMPARISON_BYTES,
} from "../export/compare";
export type {
  CompareOptions,
  Comparison,
  ComparisonInput,
  ComparisonLimits,
  ComparisonOrder,
  ComparisonPanel,
  ComparisonPicture,
} from "../export/compare";

// Named camera moves written out as the `key` lines of a `camera` block: an
// orbit, a dolly, a crane, a truck, a dolly zoom, a smooth path, and
// sequences of them (CAMERA-SHOTS.md).
export {
  cameraShot,
  cameraSequence,
  cameraShotKeyLine,
  validateCameraShot,
  validateCameraSequence,
  listCameraShots,
  searchCameraShots,
  getCameraShot,
  CameraShotError,
  CAMERA_SHOT_NAMES,
  MAX_CAMERA_SHOT_KEYS,
  DEFAULT_CAMERA_SHOT_FOV,
} from "../movie/cameraShots";
export type {
  CameraShotName,
  CameraShotPreset,
  CameraShotParam,
  CameraShotParamKind,
  CameraShotScript,
  CameraShotKey,
  CameraShotPoint,
  CameraShotTarget,
  CameraShotEase,
  CameraShotUnit,
  CameraShotCommonOptions,
  CameraShotOptionsMap,
  OrbitShotOptions,
  DollyShotOptions,
  CraneShotOptions,
  TruckShotOptions,
  DollyZoomShotOptions,
  PathShotOptions,
  CameraSequenceShot,
  CameraSequenceOptions,
} from "../movie/cameraShots";
export {
  encodeGeometry,
  decodeGeometry,
  geometryLiteral,
} from "../shapescript/binaryGeometry";
export { bindGeometry } from "../shapescript/parser";
export {
  TileStream,
  interactiveTileBudget,
  type Tile,
  type TileLevel,
} from "../display/tileStream";
export { tileLoader } from "../display/tileLoader";
export type { VolumeSpec } from "../shapescript/types";
export {
  decodePhysicsBake,
  validatePhysicsUpload,
} from "../shapescript/physicsBake";
