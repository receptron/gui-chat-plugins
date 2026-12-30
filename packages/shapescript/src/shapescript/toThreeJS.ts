import { SoundSchedule, type SoundEvent } from "./soundEvent";
import { attachEmbeddedAtlas } from "./impostorBundle";
import { ImpostorBudget } from "./impostor";
import { CourseTracks } from "./courseTracks";
import { contactField, compileContacts, type ContactJob } from "./contactField";
import {
  evaluateWeathering,
  installWeathering,
  type Weathering,
} from "./weathering";
import type { ReliefLayer } from "./adaptiveRelief";
import { applyGrid, decodeGrid, type ProbeGrid } from "./irradiance";
import { refineRelief } from "./reliefGeometry";
import { applyTranslucency } from "./translucency";
import { speechCue } from "./speechTiming";
import * as THREE from "three";
import { projectDecal, drawDecals, type Decal } from "./decal";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  boundaryLoops,
  loftGeometry,
  profileOf,
  ribbonGeometry,
  sweepRings,
} from "./builders";
import {
  interpolate,
  layoutText,
  shapesFromRings,
  MAX_TEXT_LENGTH,
  type TextLayout,
} from "./text";
import { makeOverlay, overlayEnd, type Overlay } from "./overlay";
import {
  Brush,
  Evaluator as CSGEvaluator,
  ADDITION,
  SUBTRACTION,
  INTERSECTION,
  HOLLOW_SUBTRACTION,
  HOLLOW_INTERSECTION,
} from "three-bvh-csg";
import {
  SceneNode,
  ShapeNode,
  TextNode,
  VrmNode,
  VrmGazeNode,
  CSGNode,
  ForLoopNode,
  IfNode,
  SwitchNode,
  DefineNode,
  ExtrudeNode,
  LatheNode,
  LoftNode,
  FillNode,
  HullNode,
  MinkowskiNode,
  AxisName,
  BevelNode,
  TubeNode,
  TubeCommand,
  SmoothUnionNode,
  SmoothUnionCommand,
  SubdivisionNode,
  ParametricNode,
  DeformNode,
  ModifierNode,
  ScatterNode,
  AnimateFormula,
  AnimateNode,
  AnimateLines,
  SkeletonNode,
  RigClipOption,
  RigHeadNode,
  RigNode,
  RigOptionName,
  IkNode,
  IkCommand,
  IkSpanCommand,
  SwayNode,
  SwayCommand,
  SwayCollideCommand,
  BoneNode,
  AttachNode,
  SkinnedNode,
  SkinLineNode,
  AnimateLine,
  PhysicsNode,
  PhysicsBodyNode,
  SwarmNode,
  DetailNode,
  CameraNode,
  LightNode,
  SceneField,
  JingleNode,
  FormationNode,
  ParticlesNode,
  ParticlesLine,
  DialogueNode,
  PathNode,
  PathCommand,
  PointCommand,
  CurveCommand,
  ArcCommand,
  ForLoopPathCommand,
  CustomShapeNode,
  ShapePrimitive,
  ColorNode,
  RotateNode,
  OrientationNode,
  TranslateNode,
  ScaleNode,
  MaterialNode,
  MaterialProperties,
  MeshNode,
  BuiltNode,
  ExpressionStatementNode,
  Expression,
  Vector3,
  Color,
  ShapeProperties,
  GlslParamsSpec,
  OverlaySpec,
} from "./types";
import {
  Evaluator,
  SymbolTable,
  Value,
  RGBA,
  MaterialValue,
  type VertexValue,
  FunctionValue,
  paramsError,
  type GlslParams,
  isObjectValue,
  iterationValues,
  rgbaOf,
  valuesEqual,
} from "./evaluator";
import {
  type MeshValue,
  type PolygonValue,
  type Point3,
  geometryFromPolygons,
  icosphereGeometry,
} from "./meshValues";
import { disposeObject3D, disposeScratch, disposeWith } from "./dispose";
import { buildSwarmView, seekSwarmView } from "./swarmView";
import {
  MAX_SWARMS,
  MAX_SWARM_COUNT,
  LOCAL_SWARM_COUNT,
  MAX_MEMBER_SECONDS,
  MAX_SWARM_PERCEPTION,
  MAX_SWARM_SECONDS,
  MAX_SWARM_SPAWN,
  MAX_SWARM_WEIGHT,
  SWARM_DEFAULTS,
  setSwarms,
  swarmsOf,
  type ScriptSwarm,
} from "./swarmScene";
import {
  MAX_VRM_INSTANCES,
  VRM_BONE_KEY,
  VRM_KEY,
  MAX_VRM_MOTION_SECONDS,
  type VrmLibrary,
  type VrmMotion,
} from "./vrm";
import { vrmExpressionsOf, vrmFaceEffect, type VrmFaceKey } from "./vrmFace";
import { MAX_VRM_LAYERS, vrmLayerTracks, type VrmLayer } from "./vrmLayer";
import { vrmDanceTracks } from "./vrmDance";
import {
  vrmGazeEffect,
  vrmGazeRig,
  type VrmGazeAim,
  type VrmGazeLook,
} from "./vrmGaze";
import { vrmReachEffect, vrmReachRig, type VrmReachAim } from "./vrmReach";
import { secondaryTracks } from "./secondary";
import { seatVrm } from "./vrmSeat";
import { vrmBones } from "./vrmPose";
import { vrmMotionTracks } from "./vrmMotion";
import {
  MAX_VRM_GESTURES,
  vrmGestureTracks,
  type VrmGesture,
} from "./vrmGesture";
import { minkowskiSum } from "./minkowski";
import {
  MAX_BEVEL_SEGMENTS,
  bevelRadiusFits,
  edgeBevelRadiusFits,
  edgeRoundedBoxGeometry,
  edgeRoundedBoxVertexBound,
  maxEdgeBevelRadius,
  boxPlacement,
  maxBevelRadius,
  roundedBoxGeometry,
} from "./bevel";
import {
  convexOutline,
  outlineCollapse,
  rimRadiusFitsDepth,
  rimRadiusFitsOutline,
  roundedPrismGeometry,
  type RoundedRims,
  roundedPrismVertexBound,
} from "./bevelPrism";
import {
  MAX_TUBE_POINTS,
  MAX_TUBE_SIDES,
  MAX_TUBE_STEPS,
  MAX_TUBE_TURN,
  MIN_TUBE_SIDES,
  coincidentPoint,
  smoothTube,
  tubeGeometry,
  tubeProblem,
  tubeStationCount,
  tubeVertexBound,
  type TubePoint,
  type TubeStation,
} from "./tube";
import {
  DEFAULT_SMOOTH_RESOLUTION,
  MAX_SMOOTH_INTERSECTION_PARTS,
  MAX_SMOOTH_PARTS,
  MAX_SMOOTH_RESOLUTION,
  MAX_SMOOTH_WORK,
  MIN_SMOOTH_RESOLUTION,
  SmoothUnionOverflow,
  smoothAxisGap,
  smoothResolutionWithin,
  smoothUnionGeometry,
  smoothUnionGrid,
  type SmoothHow,
  type SmoothPart,
  type SmoothVector,
} from "./smoothUnion";
import {
  DEFAULT_SUBDIVISION_LEVELS,
  MAX_ALIGNMENT_WORK,
  MAX_SUBDIVISION_LEVELS,
  MAX_SUBDIVISION_TRIANGLES,
  alignSections,
  alignmentWork,
  loftControlMesh,
  controlVolume,
  loftUv,
  subdivide,
  subdivisionGeometry,
  subdivisionSize,
  subdivisionTopology,
  turnedOver,
  type LoftCrease,
  type SubdivisionPoint,
} from "./subdivision";
import {
  DEFAULT_PARAMETRIC_SEGMENTS,
  displacedPoints,
  MAX_PARAMETRIC_SAMPLES,
  MAX_PARAMETRIC_SEGMENTS,
  parametricGeometry,
  parametricSize,
  parametricSurface,
  type ParametricDisplacement,
  type ParametricSurface,
} from "./parametric";
import {
  MAX_BEND_ANGLE,
  MAX_DEFORM_SEGMENTS,
  MAX_TWIST_ANGLE,
  bendProblem,
  deformBounds,
  deformCuts,
  deformGeometry,
  sliceGeometry,
  slicedTriangleBound,
  type DeformAxis,
  type DeformBounds,
  type DeformMove,
  type Deformation,
} from "./deform";
import {
  MAX_LATTICE_DIVISIONS,
  MAX_LATTICE_WORK,
  latticeDeformer,
  type Lattice,
  type LatticeMove,
} from "./lattice";
import { mirrorGeometry } from "./mirror";
import { createSharer } from "../export/share";
import {
  MAX_SCATTER_COUNT,
  MAX_SCATTER_WORK,
  scatterPlaces,
  scatterReservation,
  scatterRandom,
  scatterSurface,
  scatterWork,
  triangleCount as surfaceTriangleCount,
} from "./scatter";
import {
  JINGLE_INSTRUMENTS,
  JINGLE_REVERBS,
  jingleDraft,
  jingleScore,
  pitchesOf,
  type JingleDraft,
  type JingleScore,
} from "./jingle";
import { heard, withImpacts, type BodySound, type Strike } from "./impactMusic";
import {
  MotionWarningLog,
  WarningLog,
  noteFailure,
  type MotionWarning,
  type OmittedWarnings,
  type ShapeScriptUsage,
} from "./diagnostics";
import {
  MAX_POSE_FORMULA_READS,
  animationOf,
  MAX_POSE_KEYS,
  POSE_FORMULA_ACCURACY,
  frameKeepsShape,
  orientationQuaternion,
  poseFormulaSteps,
  refreshPose,
  seekPose,
  setAnimation,
  standAtStart,
  standingTime,
  type PoseEffect,
  type PoseChannel,
  type PoseChannelName,
  type PoseTrack,
} from "./pose";
import {
  MAX_PHYSICS_BALLS,
  MAX_PHYSICS_BOXES,
  MAX_PHYSICS_DISTANCE,
  MAX_PHYSICS_IMPACTS,
  MAX_PHYSICS_SECONDS,
  MAX_PHYSICS_SPEED,
  MAX_PHYSICS_WORK,
  MIN_PHYSICS_SIZE,
  PhysicsLimitError,
  bodyLabel,
  physicsWork,
  simulatePhysics,
  startOverlap,
  type PhysicsBall,
  type PhysicsBodyName,
  type PhysicsBox,
  type PhysicsRun,
  type RawImpact,
  type ScriptPhysics,
} from "./physics";
import {
  simulateRigid,
  overlappingBoxes,
  type Joint,
  type RigidScene,
} from "./rigid";
import {
  solidifiedTriangleCount,
  solidifyGeometry,
  surfaceOf,
  type Surface,
} from "./solidify";
import { at, defined, triangleOf } from "./at";
import { reverseWinding } from "./winding";
import { loadedManifold, loadManifold } from "./manifoldModule";
import {
  MAX_TEXTURE_BYTES,
  applyTexture,
  applyTriplanarTexture,
  findTextureAsset,
  markMapped,
  textureAssetProblem,
  textureAssets,
  textureFromAsset,
  wrapTextureFor,
  type TextureAsset,
  type TextureProjection,
  type TextureAssets,
} from "./textures";
import { applyGrain, grainNoiseTexture, noteGrain, type Grain } from "./grain";
import { applyNoise, NOISE_CELL, noiseSeed, type Noise } from "./noise";
import {
  applyGlsl,
  applyGlslOverlay,
  attachCutoutShadows,
  applyGlslDisplacement,
  drawShells,
  glslClock,
  glslOverlayProgram,
  noteGlslOverlay,
  noteGlsl,
  MAX_GLSL_PROGRAMS,
} from "./glslMaterial";
import { ScreenLOD } from "./screenLod";
import { createScatterWind, type ScatterWind } from "./scatterWind";
import {
  glslInfo,
  growUsesTime,
  deformUsesTime,
  normalizeDeform,
} from "./glsl";
import { PARAMS_OF_NONE, PARAMS_OF_THREE } from "./parser";
import { checkGeneratorOverride, generatorInputsOf } from "./generator";
import {
  REFRACTION_ROUGHNESS,
  applyRefraction,
  refractionOf,
  type Refraction,
} from "./refraction";
import { TOON_KEY, finishToons, type Toon } from "./toon";
import { manifoldCsgEvaluator } from "./manifoldCsg";
import {
  MAX_SKELETON_BONES,
  type ScriptSkeleton,
  type SkeletonRig,
  type SkeletonBone,
  type SkeletonIk,
  type SkeletonSkin,
  type SkeletonSway,
} from "./skeleton";
import {
  MAX_SKIN_PAINTS,
  MAX_SKIN_WORK,
  ScriptSkin,
  fitBlends,
  posedMesh,
  refineSkin,
  skinsOf,
  type SkinJoint,
} from "./skin";
import {
  IK_ACCURACY,
  MAX_IK_SOLVES,
  MAX_IK_SPANS,
  ikReads,
  solveIk,
  type IkBone,
  type IkResult,
  type IkSpan,
  type IkTask,
  type IkTrouble,
} from "./ik";
import {
  MAX_SWAY_COLLIDERS,
  MAX_SWAY_WORK,
  SWAY_DEFAULTS,
  SWAY_RANGES,
  SWAY_SETTLE,
  solveSways,
  type SwayChain,
  type SwayCollider,
} from "./sway";
import {
  MAX_CLIP_REPEATS,
  MAX_CLIP_STRIDE,
  RIG_HEIGHTS,
  RIG_PROPORTION_RANGE,
  RIG_PROPORTIONS,
  bakeClip,
  rigLayout,
  type BakedClip,
  type RigLayout,
  type RigProportions,
} from "./rig";
import { rigPalette, rigSource } from "./rigShapes";
import {
  ANIME_PALETTE,
  ANIME_WEARS,
  type AnimeWear,
  animeHands,
  animeShapes,
  type AnimeGesture,
  type AnimeExpression,
  type AnimeFacePlan,
  type AnimeGazeFace,
  type AnimeMouth,
} from "./anime";
import { animeSwings } from "./animeBones";
import { rigContacts } from "./rigContacts";
import { animeLife, lifeEyes } from "./animeLife";
import { animeGazeLook, animeGazeRig } from "./animeGaze";
import {
  MOST_PICTURE_HEADS,
  resolveAnimeHead,
  type AnimeHeadSpec,
  type HeadToken,
} from "./animeHead";
import {
  bakeDance,
  type BakedDance,
  type DanceGesture,
  type DanceMoveAsked,
  type DanceMoveName,
} from "./dance";
import { parseShapeScript } from "./parser";
import {
  MAX_STAGE_KEYS,
  STAGE_EASES,
  aimOf,
  cameraAt,
  lightAt,
  type StageCamera,
  type StageChannel,
  type StageEase,
  type StageLight,
  type StageMark,
  type StagePoint,
} from "./stage";
import {
  FORMATION_FACES,
  MAX_FORMATION_DANCERS,
  MAX_FORMATION_MARKS,
  travelAt,
  travelsOf,
  type FormationFace,
  type ScriptFormation,
  type TravelMark,
} from "./formation";
import {
  DEFAULT_DUCK,
  LINE_AUDIO_RATE,
  MAX_DIALOGUE_AUDIO_SECONDS,
  MAX_DIALOGUE_LINES,
  MAX_LINE_SECONDS,
  MAX_LINE_TEXT,
  MAX_LIP_KEYS,
  audioKeys,
  cueKeys,
  cueSeconds,
  decodeLineAudio,
  keepLineAudio,
  keepLinePlace,
  keepLineYomi,
  lipCues,
  mouthsWithLines,
  textLang,
  vowelCues,
  type DialogueLang,
  type DialogueLineInfo,
  type LipCue,
  type MouthKey,
  type ScriptDialogue,
} from "./dialogue";
import {
  DEFAULT_SOUND_NEAR,
  MAX_SOUND_DISTANCE,
  MIN_SOUND_NEAR,
  listenerOf,
  sampleLinePlace,
  volumeKeys,
  type LinePlace,
  type LineSoundInfo,
  type LineVolume,
} from "./spatial";
import {
  isJapaneseVoice,
  validateYomiPlan,
  yomiNumbers,
  yomiPlanKey,
  yomiPlanSeconds,
  type YomiPlan,
} from "./yomiPlan";
import { Atmosphere } from "./sky";
import type { VolumeSpec, EffectWindow } from "./types";
import { volumeSpec } from "./volume";
import { Survey, surveyMesh } from "./survey";
import { terrainSurface } from "./terrain";
import { turf } from "./turf";
import { nature } from "./nature";
import {
  MAX_TRAIL_CLOTHS,
  trailCloth,
  trailEffect,
  type TrailCloth,
} from "./trailCloth";
import {
  POSTPROCESS_LOOKS,
  focusSubjects,
  type Postprocess,
  type PostprocessLook,
} from "../display/postprocess";
import { MAX_GLOW, particleFormula } from "./glow";
import {
  MAX_PARTICLES,
  MAX_PARTICLE_BLOCKS,
  MAX_PARTICLE_BURSTS,
  PARTICLE_DEFAULTS,
  PARTICLE_KINDS,
  particlesOf,
  setParticles,
  type ParticleKind,
  type ParticlesDraft,
  type ScriptParticles,
} from "./particles";

/** A `camera`'s or a `light`'s value as read: numbers, or the name of what
 *  a `target` or a `follow` goes with, or the names of several, whose middle
 *  it goes with. */
type StageValue = number[] | string | string[];

/** A `dialogue`'s `line`, as read: its time as written. */
interface DialogueDraft {
  line: number;
  speaker: string;
  time: number;
  unit?: "beat" | "bar";
  /** Its `for`, in seconds. */
  length?: number;
  text: string;
  lang: DialogueLang;
  cues: LipCue[];
  lips: "reading" | "vowels" | "text";
  /** How many kanji of its text were guessed at (no `reading`). */
  unread: number;
  /** Its recording, or the sound made of its `yomi` where it was handed in. */
  audio?: Uint8Array;
  yomi?: YomiPlan;
  /** Its `sound at "name"`, with its `near` and `far`. */
  sound?: LineSoundInfo;
  /** Its `volume` keys. */
  volume?: LineVolume;
}

/** A `dialogue`'s `line` in seconds, with its mouth keys. */
interface DialogueLine extends DialogueDraft {
  start: number;
  end: number;
  keys: MouthKey[];
}

/** A `formation`'s `at` line, as read: its time as written, and the place in
 *  the space the rig is written in. */
interface FormationDraftMark {
  time: number;
  unit?: "beat" | "bar";
  place: [number, number, number];
  face: FormationFace;
  line: number;
}

/** One `key` line of a `camera` or a `light`, as read: its time as written,
 *  and the channels it sets. */
interface StageKeyDraft {
  time: number;
  unit?: "beat" | "bar";
  cut: boolean;
  line: number;
  set: Map<string, StageValue>;
}

/** A `camera`'s or a `light`'s fields, as read (`readStage`). */
interface StageRead {
  /** A light color supplies brightness even without an intensity line. */
  implicitIntensity?: boolean;
  statics: Map<string, StageValue>;
  keys: StageKeyDraft[];
  ease: StageEase;
  /** Whether a line or a key sets the channel. */
  has(channel: string): boolean;
  drop(channel: string): void;
  /** True where it moves or follows something: made once the model is. */
  readonly staged: boolean;
}

/** How many beats a `bar` of a `key` is: the 4 of a `dance`'s own bar. */
export const STAGE_BAR_BEATS = 4;

/** The word of a channel, where it is not the channel's own name. */
const STAGE_WORDS: Readonly<Record<string, string>> = {
  direction: "orientation",
  look: "target",
};

/** One to three numbers as a point: the rest 0, as every `position`. */
const pad3 = (values: readonly number[]): number[] => [
  values[0] ?? 0,
  values[1] ?? 0,
  values[2] ?? 0,
];
const tripleOf = (values: readonly number[]) => ({
  x: values[0] ?? 0,
  y: values[1] ?? 0,
  z: values[2] ?? 0,
});

/** A `vrm`'s `reach` as read. */
type VrmReachDraft = Omit<VrmReachAim, "look"> & {
  target: string | [number, number, number];
  what: string;
};

/** A `vrm`'s `gaze` as read: a point is in numbers by now. */
type VrmGazeDraft = Omit<VrmGazeAim, "look"> & {
  target: string | [number, number, number] | { camera: true };
  what: string;
};

/** What a conversion reports besides geometry: read with `sceneInfoOf`. All
 *  but `camera`, `lights`, `jingle`, `physics` and `skeletons` is stored on
 *  the root group's `userData`. */
type Caption = Overlay;
const captions = new WeakMap<THREE.Object3D, Caption[]>();

export interface ShapeScriptSceneInfo {
  overlays?: Caption[] | undefined;
  /** `background r g b a` from the script's root, when set. */
  background?: RGBA;
  postprocess?: Postprocess;
  volumes?: VolumeSpec[];
  /** The script's `camera`, when it has one that says where to look from or
   *  how wide: for a viewer, and no part of the model. */
  camera?: ScriptCamera;
  /** The script's `light` blocks the viewers can use, in the order written:
   *  for a viewer, and no part of the model. Absent for a script with none. */
  lights?: ScriptLight[];
  /** The script's music, as the score a viewer plays with the model's motion
   *  (../sound): its `jingle`, and a note for each impact on a body of its
   *  `physics` with a `sound`. No part of the model. Absent for a script with
   *  neither, and for a model that does not move. */
  jingle?: JingleScore;
  sounds?: SoundEvent[];
  /** What the script's `physics` worked out besides the motion: its bodies,
   *  and every impact with its time, its speed and what met. The same
   *  however the model is played. Absent for a script with none. */
  physics?: ScriptPhysics;
  /** The script's `swarm` blocks, in the order written: what each asked
   *  for. They are drawn in the model, and moved by its seeks. Absent for a
   *  script with none. */
  swarms?: ScriptSwarm[];
  /** The script's `skeleton` blocks, in the order finished: their bones, what
   *  holds which, and where each rests. Absent for a script with none. */
  skeletons?: ScriptSkeleton[];
  /** What the script's `formation` placed: its dancers, how far each went,
   *  and how near two came. Absent for a script with none. */
  formation?: ScriptFormation;
  /** What the script's `dialogue` says, when and how: its lines, their
   *  captions and mouths (`captionsAt`, `dialogueVtt`), and the recorded
   *  sound of each that has one (`lineAudioOf`). Absent for a script with
   *  none, or one whose model does not move. */
  dialogue?: ScriptDialogue;
  /** The script's `particles` blocks: drawn beside the model
   *  (`particlesOf`), no part of it. Absent for a script with none. */
  particles?: ScriptParticles[];
  /** The names of the textures drawn on the model's shapes (or, with
   *  `drawTextures: false`, that would be), in the order first used. Absent
   *  for a model with none. */
  textures?: string[];
  /** Commands that were accepted but not rendered (`font`, a `texture` the
   *  host supplied no asset for, …), and what of a `camera` or a `light` was
   *  not used. */
  warnings: string[];
  /** Warnings counted and not kept: past the most of one kind, or of all
   *  (./diagnostics, `groupWarnings`). Absent when every one was kept. */
  omittedWarnings?: OmittedWarnings[];
  /** The `motion`s that go, between two readings, somewhere their formula
   *  does not: one for each `animate` line and property, counted before
   *  `warnings` is capped, the most serious first (./diagnostics). Their
   *  sentences are in `warnings` too, as they were (`isMotionWarning`).
   *  Absent for a script with none. */
  motionWarnings?: MotionWarning[];
  /** How much of each budget the build used, beside its limit. Absent for a
   *  root this module did not convert. */
  usage?: ShapeScriptUsage;
  /** Every `print`, one line each. */
  logs: string[];
  /** What each CSG block did, in the order the blocks were first evaluated. */
  csg: CsgBlockRecord[];
}

/** What a script's `camera` block asks of a viewer, in the model's own
 *  coordinates. A part left out is the viewer's to choose: see
 *  `scriptFraming` (../display/camera). */
export interface ScriptCamera {
  /** `position`: where the camera stands. */
  position?: { x: number; y: number; z: number };
  /** `orientation`, as the way the camera looks: a unit vector
   *  (`orientation 0 0 0` looks down -Z). Absent for a camera with no
   *  `orientation`, which is not taken as looking down -Z: the viewer aims
   *  it at the model. */
  direction?: { x: number; y: number; z: number };
  /** `fov`, as the vertical angle of view in degrees: above 0, under 180.
   *  Absent for a camera with no `fov`, or one of 0 or less: the viewer then
   *  uses upstream's default, SCRIPT_CAMERA_FOV (../display/camera). */
  fov?: number;
  /** `target x y z`, or where what a `target` names is: the point it looks
   *  at, in place of a `direction`. */
  look?: { x: number; y: number; z: number };
  /** Its `key` lines and what its `target` follows (`stage.ts`): where it
   *  is at a time is `cameraAt(camera, time)`. The rest of this is where it
   *  is at 0 s. Absent for a camera that neither moves nor follows. */
  stage?: StageCamera;
}

/** How many of a script's lights that are not ambient are used: upstream's
 *  limit. The ones after are reported and skipped. */
export const MAX_SCRIPT_LIGHTS = 8;

/** The furthest a shadow's `center` is from the origin on an axis, and the
 *  most its `radius` and a light's `range` are, in the script's units. */
export const MAX_SHADOW_EXTENT = 1e6;
/** The least a shadow's `radius` is. */
export const MIN_SHADOW_RADIUS = 1e-3;
/** The sides a shadow map may have, in texels: a `size` is brought to the
 *  nearest power of two between them. */
export const MIN_SHADOW_SIZE = 256;
export const MAX_SHADOW_SIZE = 4096;
/** The most a light's `falloff` exponent is (2 is the inverse square). */
export const MAX_LIGHT_FALLOFF = 4;

/** What a light's `shadow { … }` block says of its shadow map. */
export interface ScriptShadowMap {
  /** A directional light's: the middle of what the map covers. The model's
   *  middle (over its whole motion) without one. */
  center?: { x: number; y: number; z: number };
  /** A directional light's: how far from the middle the map reaches. The
   *  model's own reach without one. */
  radius?: number;
  /** The side of the map in texels, a power of two from MIN_SHADOW_SIZE to
   *  MAX_SHADOW_SIZE. The viewer's own without one. */
  size?: number;
}

/** One `light` block, as a viewer is to draw it, in the model's own
 *  coordinates. What the block says decides the kind, as upstream:
 *
 *  - neither a `position` nor an `orientation`: `ambient`, from everywhere.
 *  - an `orientation` alone: `directional`, from infinitely far.
 *  - a `position` alone: `point`, in every direction from there.
 *  - both: `spot`, a cone from there.
 *
 *  Lights that are not ambient take the place of a viewer's default lights;
 *  ambient ones are added to whichever lights there are. */
export interface ScriptLight {
  window?: EffectWindow;
  kind: "ambient" | "directional" | "point" | "spot" | "area";
  area?: [number, number];
  /** `color`, as written (red, green, blue: 0 to 1). White without one. */
  color: [number, number, number];
  /** The alpha of `color`: 1 without one, and for full brightness. */
  intensity: number;
  /** `position`: where a point light or a spotlight stands. */
  position?: { x: number; y: number; z: number };
  /** `orientation`, as the way a directional light or a spotlight shines: a
   *  unit vector (`orientation 0 0 0` shines down -Z, as a camera looks). */
  direction?: { x: number; y: number; z: number };
  /** `spread`, a spotlight's alone: the whole angle of its cone, in degrees
   *  (0 to 180). Absent without one: the viewer then uses upstream's
   *  default, SCRIPT_LIGHT_SPREAD (../display/lighting). */
  spread?: number;
  /** `penumbra`, a spotlight's alone: how much of the cone, from its edge
   *  inward, the light fades over (0 to 1). Absent without one: the viewer
   *  then uses SCRIPT_LIGHT_PENUMBRA (../display/lighting). */
  penumbra?: number;
  /** Enable shadow mapping for this non-ambient light. */
  shadow?: boolean;
  /** `shadow { center … radius … size … }`: what the shadow map covers, in
   *  place of the viewer's fit to the model. Only beside `shadow: true`, and
   *  only what was written (SHADOWS.md). */
  shadowMap?: ScriptShadowMap;
  /** `falloff exponent [range]`, a point light's or a spotlight's: its light
   *  is as written at 1 unit and divided by distance^exponent (0 to
   *  MAX_LIGHT_FALLOFF). Absent without one: the same at any distance. */
  falloff?: number;
  /** The distance at which a light with a `falloff` has faded to nothing.
   *  Absent without one: no limit. */
  range?: number;
  /** Where what a spotlight's `target` names is at a time: what it aims at,
   *  in place of its `direction` (`aimOf`). Only in `lightAt`'s answer. */
  look?: { x: number; y: number; z: number };
  /** Its `key` lines and what its `target` follows (`stage.ts`): how it is
   *  at a time is `lightAt(light, time)`. The rest of this is how it is at
   *  0 s. Absent for a light that neither changes nor follows. */
  stage?: StageLight;
}

/** What one CSG block of the script did. A block inside a loop or a function
 *  is evaluated more than once and is still one record: `runs` counts the
 *  evaluations, and the other counts say how many of them went wrong. */
export interface CsgBlockRecord {
  operation: CSGNode["operation"];
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** How many times the block was evaluated with at least one operand. */
  runs: number;
  /** Operands of the latest run. */
  operands: number;
  /** Runs whose result has no triangles. */
  empty: number;
  /** Runs of a `difference` or an `intersection`, with two operands or more,
   *  whose result has the first operand's volume: the others changed nothing. */
  unchanged: number;
  /** The latest run's volume as a share of its first operand's, 0 to 1 for a
   *  `difference` or an `intersection`. Absent when the first operand encloses
   *  no volume (a flat shape). */
  kept?: number;
}

/** The script camera of each converted root. Not in its `userData` with the
 *  rest: the GLB exporter writes `userData` into the file (as `extras`), and
 *  a camera is no part of what is exported. */
const scriptCameras = new WeakMap<THREE.Object3D, ScriptCamera>();
/** The script lights of each converted root: kept out of `userData` for the
 *  same reason. */
const scriptLights = new WeakMap<THREE.Object3D, ScriptLight[]>();
/** The music of each converted root: kept out of `userData` too. */
const scriptSounds = new WeakMap<THREE.Object3D, SoundEvent[]>();
const scriptJingles = new WeakMap<THREE.Object3D, JingleScore>();
/** What each converted root's `physics` did: kept out of `userData` too. */
const scriptPhysics = new WeakMap<THREE.Object3D, ScriptPhysics>();
/** What each converted root's `skeleton`s built: kept out of `userData` too,
 *  since it holds the groups themselves. */
const scriptSkeletons = new WeakMap<THREE.Object3D, ScriptSkeleton[]>();
/** How much of its budgets each converted root's build used: kept out of
 *  `userData` too. */
const scriptUsages = new WeakMap<THREE.Object3D, ShapeScriptUsage>();
/** The texture names of each converted root: kept out of `userData` too. */
const scriptTextures = new WeakMap<THREE.Object3D, string[]>();
/** What each converted root's `formation` placed: kept out of `userData`
 *  too. */
const scriptFormations = new WeakMap<THREE.Object3D, ScriptFormation>();
/** What each converted root's `dialogue` says: kept out of `userData` too
 *  (a line's recorded sound is beside it, `lineAudioOf`). */
const scriptDialogues = new WeakMap<THREE.Object3D, ScriptDialogue>();
/** The width over the height of the picture a placed line's camera is read
 *  for: it matters to a camera that frames something (`frame`) alone. */
const LINE_PLACE_ASPECT = 16 / 9;

/** The way the gains of a line with `sound at` are read, the first time they
 *  are asked for (a mix, in a page or in Node): the model is stood at each
 *  step of the line's time, where `part` and the script's camera then are is
 *  read, and the model is stood back where it was. Undefined for a script
 *  with no camera that stands somewhere. */
function linePlaceReader(
  root: THREE.Object3D,
  part: THREE.Object3D,
  line: DialogueLineInfo,
): () => LinePlace | undefined {
  let read = false;
  let made: LinePlace | undefined;
  const at = new THREE.Vector3();
  return () => {
    if (read) return made;
    read = true;
    const camera = scriptCameras.get(root);
    const hears = (time: number) =>
      listenerOf(camera && cameraAt(camera, time, LINE_PLACE_ASPECT));
    const { sound } = line;
    if (!sound) return undefined;
    const stood = standingTime(root);
    try {
      if (!hears(line.start)) return undefined;
      made = sampleLinePlace(line, sound, (time) => {
        seekPose(root, time);
        part.updateWorldMatrix(true, false);
        at.setFromMatrixPosition(part.matrixWorld);
        return { source: [at.x, at.y, at.z], listener: hears(time) };
      });
    } finally {
      seekPose(root, stood);
    }
    return made;
  };
}
/** Direct spheres and indexed meshes have authored UVs. Derived shapes
 *  such as boolean results still use triplanar projection. */
const UV_GEOMETRIES = new WeakSet<THREE.BufferGeometry>();
/** Where a material that is to be textured holds the texture's name while
 *  the script is converted: in its `userData`, which a clone keeps. Taken
 *  out again before the conversion returns. */
const TEXTURE_KEY = "texture";
/** Where a material that is to be grained holds its grain, likewise. */
const GRAIN_KEY = "grain";
/** Where a material that is to be noisy holds its noise, likewise. */
const NOISE_KEY = "noise";
/** Where a material that is to call a function for its colour holds it,
 *  likewise. */
const GLSL_KEY = "glsl";
const CUTOUT_KEY = "glslCutout";
const GLSL_PARAMS_KEY = "glslParams";
const GLSL_OVERLAY_KEY = "glslOverlay";

/** An `overlay` in force: the named shader's function and its own numbers,
 *  and the line that named it, for what can not be drawn under it. */
interface OverlayState {
  stock?: GlslParams | undefined;
  mask: boolean;
  displacement?: number | undefined;
  blend: boolean;
  name: string;
  glsl: string;
  params?: GlslParams | undefined;
  line: number;
}

export function sceneInfoOf(group: THREE.Object3D): ShapeScriptSceneInfo {
  const info = group.userData as Partial<ShapeScriptSceneInfo>;
  const camera = scriptCameras.get(group);
  const lights = scriptLights.get(group);
  const sounds = scriptSounds.get(group);
  const jingle = scriptJingles.get(group);
  const physics = scriptPhysics.get(group);
  const skeletons = scriptSkeletons.get(group);
  const textures = scriptTextures.get(group);
  const formation = scriptFormations.get(group);
  const dialogue = scriptDialogues.get(group);
  const particles = particlesOf(group)?.info;
  const swarms = swarmsOf(group);
  const usage = scriptUsages.get(group);
  return {
    ...(formation ? { formation } : {}),
    ...(dialogue ? { dialogue } : {}),
    ...(particles ? { particles } : {}),
    ...(sounds ? { sounds } : {}),
    ...(jingle ? { jingle } : {}),
    ...(physics ? { physics } : {}),
    ...(swarms ? { swarms } : {}),
    ...(skeletons ? { skeletons } : {}),
    ...(textures ? { textures } : {}),
    ...(captions.has(group) ? { overlays: captions.get(group) } : {}),
    ...(info.volumes ? { volumes: info.volumes } : {}),
    ...(info.postprocess ? { postprocess: info.postprocess } : {}),
    ...(info.background ? { background: info.background } : {}),
    ...(camera ? { camera } : {}),
    ...(lights ? { lights } : {}),
    warnings: info.warnings ?? [],
    ...(info.omittedWarnings?.length
      ? { omittedWarnings: info.omittedWarnings }
      : {}),
    ...(info.motionWarnings?.length
      ? { motionWarnings: info.motionWarnings }
      : {}),
    ...(usage ? { usage } : {}),
    logs: info.logs ?? [],
    csg: info.csg ?? [],
  };
}

/** A path point in path space, after the path's local transform. */
interface PathPoint {
  x: number;
  y: number;
  curved: boolean;
}

const PATH_POINT_EPSILON = 1e-9;
/** The largest magnitude a Float32 position attribute can hold. */
const MAX_COORDINATE = 3.4e38;

function samePathPoint(a: PathPoint, b: PathPoint): boolean {
  return (
    Math.abs(a.x - b.x) < PATH_POINT_EPSILON &&
    Math.abs(a.y - b.y) < PATH_POINT_EPSILON
  );
}

function midPathPoint(a: PathPoint, b: PathPoint): PathPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, curved: false };
}

/** A path whose last point returns to its first encloses a face. */
function isClosedPath(points: readonly PathPoint[]): boolean {
  const first = points[0],
    last = points[points.length - 1];
  return (
    points.length > 2 &&
    first !== undefined &&
    last !== undefined &&
    samePathPoint(first, last)
  );
}

/** A stroke's points in its parent's frame, consecutive duplicates dropped. */
function linePoints(line: THREE.Line): THREE.Vector3[] {
  line.updateWorldMatrix(true, false);
  const position = line.geometry.getAttribute("position");
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    const point = new THREE.Vector3()
      .fromBufferAttribute(position, i)
      .applyMatrix4(line.matrixWorld);
    const previous = points[points.length - 1];
    if (
      previous === undefined ||
      previous.distanceToSquared(point) > PATH_POINT_EPSILON ** 2
    )
      points.push(point);
  }
  return points;
}

/** Upstream's `loft` takes `path` values only — a `fill` is a mesh there and
 *  is refused. This evaluator builds every operand into a mesh or a line first,
 *  so the ones that stand in for a path (a `path` block, the flat primitives
 *  `square` / `circle` / `roundrect` / `polygon`, `text`) are marked, and
 *  `loft` refuses anything else. */
const PATH_VALUE_KEY = "pathValue";
/** Mark `object` as standing in for a path value, and hand it back. */
function markPathValue<T extends THREE.Object3D>(object: T): T {
  object.userData[PATH_VALUE_KEY] = true;
  return object;
}
/** Whether `object` stands in for a path value (see `markPathValue`). */
function isPathValue(object: THREE.Object3D): boolean {
  return object.userData[PATH_VALUE_KEY] === true;
}
/** What each `cube` statement's mesh was built as, which is how `bevel`
 *  knows that what its block built is a box, and which box. Kept beside the
 *  mesh and not in its `userData`, which the GLB export writes out. A box
 *  that became a value, or a boolean's result, is a new mesh and is not
 *  here. */
const CUBES = new WeakMap<
  THREE.Object3D,
  {
    /** Its `size`. */
    size: Vector3;
    /** The transform it was placed with, as written. A mesh holds a
     *  position, a turn and a scale, which cannot say a skew (an uneven
     *  scale applied after a rotation): the mesh is then some other box,
     *  and only this still tells. */
    placed: THREE.Matrix4;
  }
>();

/** An outline an `extrude` extruded: the points it was drawn through, and
 *  the number of holes in it. */
interface ExtrudedOutline {
  points: [number, number][];
  holes: number;
}

type ExtrudeRecord =
  /** Swept `along` a path: not straight. */
  | { along: true }
  | {
      along: false;
      /** The closed outlines it extruded. */
      outlines: ExtrudedOutline[];
      /** The open paths it extruded to walls. */
      walls: number;
      /** Its length along Z, centred on the outlines' plane. */
      depth: number;
      /** Where the outlines' plane lies in the mesh: the path's own
       *  placement, when it has one. */
      frame: THREE.Matrix4 | undefined;
      /** The transform the mesh was placed with, as written (see `CUBES`). */
      placed: THREE.Matrix4;
    };

/** What each `extrude`'s mesh was built from, which is how `bevel` knows
 *  that what its block built is a straight extrusion, and of what. Kept
 *  beside the mesh, as `CUBES` is. */
const EXTRUDES = new WeakMap<THREE.Object3D, ExtrudeRecord>();

function outlineOf(shape: THREE.Shape, curveSegments: number): ExtrudedOutline {
  return {
    points: shape.getPoints(curveSegments).map((point) => [point.x, point.y]),
    holes: shape.holes.length,
  };
}

/** How the mesh of a closed `path` written in a builder holds the path's
 *  points: the first `count` of its vertices, from the path's first point,
 *  in the order written or (`reversed`) against it. Which is how a
 *  `subdivision` numbers a section's points as the script wrote them; the
 *  outline read back from the triangles (`profileOf`) starts anywhere. Kept
 *  beside the mesh, as `CUBES` is, so a path that became a value is not
 *  here. */
const WRITTEN_RINGS = new WeakMap<
  THREE.Object3D,
  { count: number; reversed: boolean }
>();

/** A loft's sections before they are joined and cut into triangles: its
 *  control mesh. Each is the section's points in order, in the space of the
 *  loft's geometry: as written where that is known, and otherwise as the
 *  loft read them. Kept beside the loft's mesh, as `CUBES` is. */
const LOFTS = new WeakMap<THREE.Object3D, { sections: THREE.Vector3[][] }>();

/** A `loft` operand's ring as its `path` wrote it, from the first point, or
 *  nothing where that is not known (a primitive, a value, a path with a
 *  point twice). */
function writtenSection(
  operand: THREE.Mesh | THREE.Line,
): THREE.Vector3[] | undefined {
  const written = WRITTEN_RINGS.get(operand);
  if (!written || !(operand as THREE.Mesh).isMesh) return undefined;
  const position = operand.geometry.getAttribute("position");
  if (written.count < 3 || position.count !== written.count) return undefined;
  operand.updateWorldMatrix(true, false);
  const ring = Array.from({ length: written.count }, (_, i) =>
    new THREE.Vector3()
      .fromBufferAttribute(position, i)
      .applyMatrix4(operand.matrixWorld),
  );
  return written.reversed ? [at(ring, 0), ...ring.slice(1).reverse()] : ring;
}

const FLAT_PRIMITIVES: ReadonlySet<ShapePrimitive> = new Set([
  "circle",
  "square",
  "roundrect",
  "polygon",
]);

/** A `loft` operand's ring. An open path reaches the builder as a line and is
 *  closed implicitly, as upstream lofts it (its `loft` of four unrepeated
 *  square corners is a watertight box). */
function loftSection(operand: THREE.Mesh | THREE.Line): THREE.Vector3[] {
  if (!isPathValue(operand))
    throw new Error(
      "`loft` expects `path` cross-sections, not meshes — pass the path itself rather than a `fill` of it",
    );
  if ((operand as THREE.Mesh).isMesh) return profileOf(operand as THREE.Mesh);
  const points = linePoints(operand as THREE.Line);
  if (points.length < 3)
    throw new Error("A `loft` cross-section needs at least three points");
  return points;
}

/** One operand of a CSG block, for a `ConversionOptions.csgEvaluator`. */
export interface CsgOperand {
  /** Positions, normals when the mesh has them, the index, and one group per
   *  material: a group's `materialIndex` is one of this operand's
   *  `materials` slots, 0 to `materials - 1`. In the block's own space, with
   *  the winding outward even under a mirroring transform. */
  geometry: THREE.BufferGeometry;
  /** The ShapeScript `name`, or "" for an unnamed part. */
  name: string;
  /** How many material slots this operand has. The result's groups number
   *  slots across all operands in order: operand 0's first, then operand 1's. */
  materials: number;
}

/** Evaluates one CSG block; see `ConversionOptions.csgEvaluator`. Answers the
 *  result (its groups' `materialIndex` numbering the operands' slots, or no
 *  groups for the first operand's material), null to leave the block out, or
 *  undefined to have the default engine evaluate this block instead. */
export type CsgEvaluator = (
  operation: CSGNode["operation"],
  operands: readonly CsgOperand[],
  /** The conversion's clock: throws once `maxDurationMs` has passed. Call it
   *  between booleans and before answering, as three-bvh-csg's fold does — or
   *  ignore it, as the printable export does (its time is the tool's). */
  checkBudget: () => void,
) => THREE.BufferGeometry | null | undefined;

/** The engines a CSG block can be evaluated with. */
export type CsgEngine = "three-bvh-csg" | "manifold";

/** The engine a conversion uses when its options name none. three-bvh-csg
 *  until a host opts in with `enableManifoldCsg()`. */
let defaultCsgEngine: CsgEngine = "three-bvh-csg";

/** Evaluate every conversion's CSG with manifold from now on, unless its
 *  options say otherwise: loads manifold, then makes it the default. A host
 *  calls this once — in the browser before the first View renders, on the
 *  server before the first tool call — so every conversion, synchronous ones
 *  included, finds manifold loaded. */
export async function enableManifoldCsg(): Promise<void> {
  await loadManifold();
  defaultCsgEngine = "manifold";
}

/** Set the default engine directly. "manifold" needs manifold loaded first. */
export function setDefaultCsgEngine(engine: CsgEngine): void {
  defaultCsgEngine = engine;
}

/** The engine a conversion with `engine` (or none) would use. */
export function csgEngineFor(engine?: CsgEngine): CsgEngine {
  return engine ?? defaultCsgEngine;
}

/** Load what `engine` (or the default) needs before a synchronous conversion:
 *  manifold for "manifold", nothing for three-bvh-csg. */
export async function ensureCsgEngine(engine?: CsgEngine): Promise<void> {
  if (csgEngineFor(engine) === "manifold") await loadManifold();
}

export interface ConversionOptions {
  /** Trusted local tools only. No scene syntax or server opt-in. */
  localCrowd?: boolean;
  /** Optional local pose source, supplied only for explicit physics bakes. */
  physicsSolver?: (scene: RigidScene, start?: number) => PhysicsRun;
  wireframe?: boolean;
  /** The VRM models `vrm "name"` may place, loaded beforehand
   *  (`loadVrmLibrary`, the `./vrm` entry). A script that names one without
   *  it is refused. */
  vrm?: VrmLibrary;
  /** Static scenes returned by loadGlb, keyed by the exact script filename. */
  models?: ReadonlyMap<string, THREE.Group>;
  onModelUsed?: (name: string) => void;
  /** The sound made of a `dialogue`'s `yomi` plans, as µ-law bytes by
   *  `yomiPlanKey`: a line with one is as a recorded one, its mouth timed by
   *  the sound. Without it the mouth is timed from the line's words. */
  voiceForSpeaker?: (speaker: string) => YomiPlan["preset"];
  yomiAudio?: ReadonlyMap<string, Uint8Array>;
  /** Evaluate every CSG block with this instead of three-bvh-csg: given the
   *  block's operation and its operands (in the block's own space, in the
   *  order the default engine takes them), it answers the result in that
   *  space, or null to leave the block out. Called wherever a block occurs —
   *  placed, stored with `define`, returned by a function — so the result is
   *  the same in every case. For an exporter whose engine must differ from
   *  the preview's (the printable STL, through manifold, since
   *  three-bvh-csg's output is not watertight). The preview never sets it. */
  csgEvaluator?: CsgEvaluator;
  /** Which engine evaluates CSG blocks when no `csgEvaluator` is given.
   *  `"three-bvh-csg"` (the default) as before; `"manifold"` evaluates them
   *  with manifold, keeping each operand's material and smooth normals, and
   *  falls back to three-bvh-csg for a block with an operand manifold cannot
   *  take (an open or flat one). Manifold must be loaded first
   *  (`await ensureCsgEngine("manifold")`). Defaults to the package-wide
   *  engine, which `enableManifoldCsg()` sets. */
  csgEngine?: CsgEngine;
  /** Hard ceiling on the objects one script may produce. See
   *  `DEFAULT_MAX_NODES`. */
  maxNodes?: number;
  /** Hard ceiling on the iterations one `for` may run. See
   *  `DEFAULT_MAX_LOOP_ITERATIONS`. */
  maxLoopIterations?: number;
  /** Hard ceiling on the vertices one script may allocate in total. See
   *  `DEFAULT_MAX_VERTICES`. */
  maxVertices?: number;
  /** Hard ceiling on the vertices the model DRAWS, each repeat of a shared
   *  geometry counted again. See `DEFAULT_MAX_DRAWN_VERTICES`. When a caller
   *  passes `maxVertices` and not this, it is `maxVertices`: a ceiling a
   *  caller chose holds for every copy, as it did before shapes shared. */
  maxDrawnVertices?: number;
  /** False builds every shape's geometry and material afresh, as before
   *  repeats shared them (see `DEFAULT_MAX_DRAWN_VERTICES`), and charges
   *  each copy to `maxVertices` again. Defaults to true. */
  shareRepeats?: boolean;
  /** Hard ceiling on the wall-clock time one conversion may spend. See
   *  `DEFAULT_MAX_DURATION_MS`. */
  maxDurationMs?: number;
  /** Starting seed for `rnd` / `rand()`, which a `seed` command in the script
   *  overrides. Defaults to `DEFAULT_RANDOM_SEED`, which is what keeps server
   *  validation and browser rendering on the same branch. */
  randomSeed?: number;
  /** The pictures the script's `texture "name"` may draw, by name, in place
   *  of the package-wide set (`setTextureAssets`). The generated
   *  `test-pattern` is there in either case. A script reaches no other
   *  picture: a name with no asset is reported and the shape keeps its
   *  colour. */
  fonts?: Record<string, Record<string, import("./text").Glyph>> | undefined;
  textures?: TextureAssets;
  /** `false` builds the model without its pictures: every shape in its plain
   *  colour, with the same warnings and the same `sceneInfoOf(…).textures`.
   *  For what cannot draw a picture (an export, a check that only reads the
   *  report). Defaults to true. `"mapped"` draws only the pictures a shape is
   *  laid with by its own texture coordinates (an `animeHead`'s, a sphere's):
   *  the ones that survive in a GLB and that a flat-shaded picture can read. */
  drawTextures?: boolean | "mapped";
}

// Conversion runs synchronously on the browser's main thread, and the script is
// LLM-authored — a stray `for i in 1 to 100000000` is a plausible accident, not
// only an attack. Without a ceiling that call allocates until the tab dies, and
// the user cannot even read the error because nothing yields. Both limits are
// far above any legible model (the shipped samples peak in the dozens) and far
// below what hurts: 100k meshes render, 100M do not.
//
// Raised from 20k: measured, that ceiling was the FIRST one a grid-shaped model
// hit, and it hit it early — a 150x150 array of cubes was refused at ~540k
// vertices, barely a quarter of the vertex budget, so the two ceilings
// disagreed about how big a model is allowed to be.
//
// Charged per OBJECT, not per statement (see `GEOMETRY_NODE_TYPES`). It used to
// be the latter, and a tree-shaped model showed the difference: every branch is
// a cylinder wrapped in `rotate` / `translate` / `scale` / `color` / `if` /
// `for` / `group`, about ten statements per visible object, so a 10k-cylinder
// tree at ~0.5M vertices was refused as "more than 100000 objects" — a tenth
// of the vertex budget, built in under 200ms. Counting objects lines the two
// ceilings up: 100k cylinders at `detail 8` is ~5M vertices, the vertex cap.
/** A curved primitive's depth from `size`. `cylinder` and `cone` are built
 *  round, from the diameter `size[0]`, so a different `size[2]` makes the
 *  cross-section an ellipse, as `sphere` and upstream scale the unit shape
 *  by every component (gui-chat-plugins#18). `evaluateSize` fills an omitted
 *  z with x, so `size 1 2` stays round. */
function stretchedZ(
  geometry: THREE.BufferGeometry,
  size: Vector3,
): THREE.BufferGeometry {
  const [x, , z] = size;
  return x !== 0 && z !== x ? geometry.scale(1, 1, z / x) : geometry;
}

/** A flat round primitive's height from `size`: built round at `diameter`,
 *  so a different `size[1]` makes it an ellipse. A zero falls back to the
 *  diameter, as `square` falls back to its side (#18). */
function stretchedY(
  geometry: THREE.BufferGeometry,
  diameter: number,
  height: number,
): THREE.BufferGeometry {
  const target = height || diameter;
  return target !== diameter
    ? geometry.scale(1, target / diameter, 1)
    : geometry;
}

/** One CSG operand for a `csgEvaluator`: its positions and triangles in the
 *  block's space. A mirroring transform (a negative determinant, `scale -1 1 1`)
 *  turns every triangle inside out, which the renderer hides by drawing back
 *  faces — an evaluator reading the winding as outward would not, so it is
 *  reversed here, as the STL export reverses it. */
function operandGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  const source = mesh.geometry;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", source.getAttribute("position").clone());
  const normal = source.getAttribute("normal");
  if (normal) geometry.setAttribute("normal", normal.clone());
  const colour = source.getAttribute("color");
  if (colour) geometry.setAttribute("color", colour.clone());
  if (source.index) geometry.setIndex(source.index.clone());
  const count = source.index?.count ?? source.getAttribute("position").count;
  // A geometry's own groups name material slots only when the mesh has a
  // material per slot: BoxGeometry carries one group per face, numbered 0-5,
  // whatever single material it is drawn with.
  if (Array.isArray(mesh.material) && source.groups.length > 0)
    for (const group of source.groups)
      geometry.addGroup(group.start, group.count, group.materialIndex ?? 0);
  else geometry.addGroup(0, count, 0);
  geometry.applyMatrix4(mesh.matrixWorld);
  if (mesh.matrixWorld.determinant() < 0) reverseWinding(geometry);
  return geometry;
}

const AXIS_INDEX: Record<"x" | "y" | "z", DeformAxis> = { x: 0, y: 1, z: 2 };

/** A mesh's geometry in the space of the block that built it, for a
 *  deformation: a copy, every attribute kept, with a normal at each vertex.
 *  The material groups are kept only where the mesh has a material for each
 *  (see `operandGeometry`), and a mirrored mesh's triangles are turned back
 *  to face out. */
function blockSpaceGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = mesh.geometry.clone();
  if (!Array.isArray(mesh.material)) geometry.clearGroups();
  if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
  geometry.applyMatrix4(mesh.matrixWorld);
  if (mesh.matrixWorld.determinant() < 0) reverseWinding(geometry);
  return geometry;
}

/** A shape a `mirror` or a `solidify` has made, before it is a mesh. */
interface RebuiltShape {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  name: string;
}

/** What a `mirror` or a `solidify` makes of its block's shapes: `parts` are
 *  their geometries in the block's space and `names` their names, and each
 *  answer is a geometry (one of `parts` as it was, or a new one) and which
 *  shape it is `from`, whose material and name it takes. */
type RebuildRule = (
  parts: readonly THREE.BufferGeometry[],
  names: readonly string[],
) => { geometry: THREE.BufferGeometry; from: number }[];

/** Why a `solidify` cannot make a solid of a shape, said of what was found
 *  first: the one a script is likeliest to have meant otherwise. */
function solidifyProblem(
  shape: string,
  problems: { branching: number; flipped: number; pinched: number },
): string {
  const { branching, flipped, pinched } = problems;
  const edges = (count: number) => (count === 1 ? "1 edge" : `${count} edges`);
  if (branching > 0)
    return `cannot thicken ${shape}: ${edges(branching)} of it ${branching === 1 ? "is" : "are"} shared by three or more faces, so it has no one front and back there — build the surfaces that meet there as separate shapes, or leave out the faces that overlap`;
  if (flipped > 0)
    return `cannot thicken ${shape}: its faces do not all face one way (at ${edges(flipped)} the two faces that meet run opposite ways round), so it has no one front — write every \`polygon\`'s points the same way round`;
  return `cannot thicken ${shape}: at ${pinched === 1 ? "1 point" : `${pinched} points`} parts of it meet at the point alone, and their walls would cross there — build them as separate shapes, or let them share an edge`;
}

/** Whether every vertex of `geometry` is somewhere finite. */
function finitePositions(geometry: THREE.BufferGeometry): boolean {
  const position = geometry.getAttribute("position");
  if (!position) return true;
  for (let i = 0; i < position.count; i++)
    if (
      !Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))
    )
      return false;
  return true;
}

/** A number as a key of what built a geometry: exactly, so two that differ
 *  in the last place are two geometries, and -0 is not 0 (a `size` of -0
 *  mirrors). */
function numberKey(value: number): string {
  return Object.is(value, -0) ? "-0" : String(value);
}

/** A mesh's materials as a list, one per material slot. */
function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

/** How far from its block's origin a `smoothUnion` may reach, in its own
 *  longest side. Two of its vertices can be a hundredth of a cell apart, a
 *  cell is at least 1/256 of that side, and positions are 32-bit: this far
 *  out the two are still several steps of a 32-bit number apart. */
const MAX_SMOOTH_OFFSET = 64;

type SurfaceTarget = {
  placement?: { node: ScatterNode; values: GlslParams };
  vertex?: VertexValue;
};

/** The warning of a `glsl` function that reads `time` in a scene with no
 *  length. An advisory: all of the script is drawn. A host compares it whole
 *  to say it apart from what was left undrawn. */
export const TIME_STANDS_STILL =
  "`glsl`: a function reads `time`, and the scene has no length: it is drawn at time 0 and stands still — give the scene keys after 0 (an `animate` block) for time to pass";

export const DEFAULT_MAX_NODES = 100_000;
export const DEFAULT_MAX_LOOP_ITERATIONS = 100_000;

// `detail` is a smoothing hint that becomes a SEGMENT COUNT on every curved
// primitive, and a sphere is segments², so `detail 100000` asks for 10^10
// vertices from a single valid statement — outside both budgets above, since it
// is one node in one loop-free script. Clamped rather than refused: it is a
// hint, and rounding an absurd one down still draws the model the author meant.
// 256 segments is already smoother than any viewport resolves; 3 is the least
// that closes a surface.
export const MIN_DETAIL = 3;
export const MAX_DETAIL = 256;

// The node and detail caps bound each factor but not their PRODUCT: 20k spheres
// at the maximum detail is ~10^9 vertices, and a position alone is 12 bytes
// before normals and UVs — tens of gigabytes, allocated synchronously, from a
// script that satisfies every other budget. This is the aggregate ceiling.
// 5M vertices is a heavy scene that still renders; an order more does not.
// It is also the budget that decides how SMOOTH a model may be rather than how
// large: at `detail 64` a sphere is ~2.1k vertices, so this is roughly 2,300 of
// them.
export const DEFAULT_MAX_VERTICES = 5_000_000;

// A primitive written again with the same size, `detail` and colour, where it
// is drawn as it is (not an operand of a boolean or a builder, nor a value),
// is the same geometry and the same material as the first: one allocation,
// however often a loop places it. So `maxVertices` counts what is ALLOCATED,
// and this counts what is DRAWN — every copy again, as the viewers' graphics
// card, a GLB's node list and the report see it. Four times the allocation
// ceiling: a viewer draws runs of repeats as one instanced mesh, so 20M
// drawn vertices of a few shapes is a few draw calls, while 5M allocated is
// what the page's memory holds. An STL, which writes every copy's triangles
// out, keeps the old ceiling (`shapeScriptToStl`, the printable export).
export const DEFAULT_MAX_DRAWN_VERTICES = 4 * DEFAULT_MAX_VERTICES;

// The counting budgets bound what a script ALLOCATES, not how long it takes to
// get there: CSG is superlinear in its operands, so a script well inside every
// ceiling above can still occupy the thread for minutes — the browser's, or the
// server's when `presentShapeScript` validates before returning. Checked
// between nodes, so it is coarse by construction: it cannot interrupt one long
// boolean, only refuse to start the next. Generous enough that no legible model
// reaches it (the shipped samples convert in milliseconds).
//
// In practice this is the CSG budget and nothing else: 240k vertices of plain
// geometry converts in ~95 ms, while 100 boolean subtractions take 5.3 s. 10 s
// left almost no room for the second kind, so it is 30 s — still a bounded wait
// for the agent's tool call, and still short of the plugin bridge's own
// timeout.
export const DEFAULT_MAX_DURATION_MS = 30_000;

// `ShapeGeometry`'s own default when no `curveSegments` is passed. Named here
// because the pre-flight estimate has to predict what the constructor will do.
/** Segments per glyph curve: `detail` over this, so default text is as smooth as a circle. */
const TEXT_CURVE_DETAIL_DIVISOR = 8;
const SHAPE_GEOMETRY_CURVE_SEGMENTS = 12;

// An extruded profile becomes two caps plus the wall ring between them, so it
// costs a few vertices per profile point rather than one. Deliberately a rough
// upper-ish bound: the estimate only has to be close enough to refuse the
// scripts that would otherwise commit gigabytes.
const EXTRUDE_VERTICES_PER_POINT = 4;

// Below this the polygon a path encloses is a rounding error rather than a
// shape: `ShapeGeometry` yields no triangles and `ExtrudeGeometry` no volume.
// Small enough that a legitimately tiny model (a millimetre-scale profile)
// still passes.
const DEGENERATE_AREA = 1e-9;

/** Distinguishes complexity refusals from syntax and geometry errors in the
 *  tool's diagnostic return value. */
export class ShapeScriptLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShapeScriptLimitError";
  }
}

/** The scoped material, as upstream's `context.state.material`: every field a
 *  `color` / `opacity` / `metallicity` / `roughness` / `glow` / `smoothing`
 *  command sets for the rest of its block. */
type MaterialState = {
  stock?: GlslParams | undefined;
  color: THREE.Color | undefined;
  /** Alpha of the current colour (`color 1 0 0 0.5`), separate from `opacity`. */
  alpha: number;
  /** Multiplies through nested scopes: `opacity 0.5` twice is 0.25. */
  opacity: number;
  metallicity: number | undefined;
  roughness: number | undefined;
  glow: THREE.Color | undefined;
  /** `smoothing` threshold in half-turns; 0 means flat shading. */
  smoothing: number | undefined;
  /** The name of the texture in force, when the host supplied a usable asset
   *  for it. Drawn in place of the colour, which stays what the shape falls
   *  back to; a later `color` ends it, as a later `texture ""` does. */
  texture?: string | undefined;
  /** Wood grain drawn over the colour (`grain y`, `material wood`). A colour
   *  does not end it; a texture in force is drawn in its place. */
  surface?: import("./evaluator").Surface | undefined;
  iridescence?: number | undefined;
  grain?: Grain | undefined;
  /** A noise over the colour (`noise color … bump …`). It and a grain take
   *  each other's place: the later of the two is the one drawn. */
  noise?: Noise | undefined;
  /** A function called for the colour (`glsl "vec3 shade(…) { … }"`), as the
   *  parser validated it. It, a grain and a noise take each other's place. */
  response?: GlslParams | undefined;
  weathering?: Weathering | undefined;
  imprint?: import("./imprints").Imprint | undefined;
  glsl?: string | undefined;
  blend?: boolean | undefined;
  cutout?: boolean | undefined;
  shells?:
    | readonly [
        number,
        number,
        boolean,
        number,
        number,
        number,
        string,
        number,
        number,
        boolean,
      ]
    | undefined;
  /** The four numbers a five-argument function is given (`params`): of this
   *  state alone, replaced whole and never changed. Undefined is four 0s,
   *  which is what every new function in force begins with. */
  params?: GlslParams | undefined;
  /** A second function over what the material gives (`overlay Name`): the
   *  shape's own, set by its line and by nothing else. Never changed. */
  overlay?: OverlayState[] | undefined;
  mask?: boolean | undefined;
  displacement?: number | undefined;
  /** How the shape bends what is behind it (`refraction ior 1.5 …`). It is
   *  see-through by that, so a preset's opacity is not applied with it. */
  refraction?: Refraction | undefined;
  /** Cel shading and an ink line (`toon`), drawn by the viewers' shader and
   *  their display; the colour is the shape's all the same. */
  toon?: Toon | undefined;
  /** The opacity of the preset in force (`material glass`), 1 when absent:
   *  set by a preset, not multiplied, so the next preset starts afresh. */
  presetOpacity?: number | undefined;
};

/** A `ball` or a `box` as it was written, until its `physics` is closed. */
interface PhysicsDraft {
  joint?: Joint;
  name: PhysicsBodyName;
  /** Its keyword and line, for an error. */
  where: string;
  group: THREE.Group;
  /** Where it is in the group that holds it. */
  place: THREE.Matrix4;
  velocity: THREE.Vector3;
  mass: number;
  angularVelocity: THREE.Vector3;
  radius: number;
  size: Vector3;
  friction: number;
  restitution: number;
  sound?: BodySound;
}

/** The script's `physics`: its bodies while it is open, and what it worked
 *  out once it is closed. */
interface PhysicsState {
  where: string;
  open: boolean;
  friction: number;
  restitution: number;
  bodies: PhysicsDraft[];
  result?: ScriptPhysics;
  /** The impacts on bodies with a `sound`, in the order they happened. */
  strikes: Strike[];
}

/** A `skeleton` while its block is being converted. */
interface SkeletonState {
  where: string;
  bones: SkeletonBone[];
  /** Its bones' names, and where each is in `bones`. */
  named: Map<string, number>;
  /** The bone whose block is open, and how deep in moving blocks that is: a
   *  bone written deeper is inside an `animate` of its own. */
  open: { bone?: number; depth: number; attach?: true };
  /** What is to be handed to a bone once every bone is known. */
  attached: { name: string; where: string; group: THREE.Group }[];
  /** Its `ease`, `duration` and `steps`, for the bones that name none. */
  pace: Pick<AnimateLines, "ease" | "duration" | "steps">;
  /** Whether a bone took its `duration`. */
  timed: boolean;
  /** The track of each bone that moves, by where it is in `bones`. */
  tracks: Map<number, PoseTrack>;
  /** Its `ik`s, solved once every bone is known. */
  iks: IkDraft[];
  /** Its `skinned` blocks, bound once every bone's motion is. */
  skins: SkinDraft[];
  /** Its `sway`s, read as written and solved once the model's motion is
   *  known. */
  sways: SwayDraft[];
}

/** A `sway` as its block says it, its bones still names. */
interface SwayDraft {
  name: string;
  where: string;
  line?: number;
  chain: Omit<SwayChain, "bones" | "colliders">;
  colliders: {
    name: string;
    line: number;
    radius: number;
    from: THREE.Vector3;
    to?: { name: string } | { at: THREE.Vector3 };
  }[];
}

/** The sways of one skeleton, ready to solve once the model's whole motion
 *  is known: their bones are moving bones by then, for the skins. */
interface SwayJob {
  where: string;
  /** Whether what carries the skeleton moves: a sway feels its own. */
  carried: boolean;
  root: THREE.Group;
  bones: IkBone[];
  chains: SwayChain[];
  drafts: SwayDraft[];
  /** The turned bones' tracks, a line each, whose keys are filled in. */
  tracks: PoseTrack[][];
  /** What is told of each. */
  infos: SkeletonSway[];
}

/** A `skinned` as its block says it, its bones still names. */
interface SkinDraft {
  where: string;
  line?: number;
  /** Holds its meshes, as the bones rest, until they are bound. */
  group: THREE.Group;
  /** How deep in blocks that make one shape its own lines are. */
  depth: number;
  /** The names its `bones` lines gave, and where: none for every bone. */
  only: { name: string; where: string }[];
  /** Its `blend` lines: with no name for every joint. */
  blends: { name?: string; where: string; value: number }[];
  paints: {
    name: string;
    where: string;
    place: THREE.Vector3;
    radius: number;
    amount: number;
  }[];
  /** Of a `rig`, which may stand still: nothing is said of a skin no bone
   *  bends. */
  quiet?: true;
}

/** What a `rig` gives the skeleton it is made as. */
interface RigParts {
  where: string;
  info: SkeletonRig;
  /** Its feet, beside the script's own `ik`s. */
  iks: IkDraft[];
  /** Its own shapes, read once the script's statements have run: they are in
   *  the colour and the material those leave in force. */
  shapes: () => SceneNode[];
}

/** An `ik` as its block says it, its bones still names. */
interface IkDraft {
  name: string;
  where: string;
  line?: number;
  pole: THREE.Vector3;
  lift: number;
  ease: "linear" | "smooth";
  spans: (Omit<IkSpan, "on"> & { line: number; on?: string })[];
  cycle?: IkTask["cycle"];
}

type TransformState = {
  font?: string | undefined;
  /** The weight `font "Name" 700` gave with the name: 400 where none. */
  fontWeight?: number | undefined;
  matrix: THREE.Matrix4;
  /** The frame this scope began in: what `orientation` as a command turns
   *  within. The enclosing block's turn is in it, and is kept. */
  base: THREE.Matrix4;
  material: MaterialState;
};

/** A grain, a noise and a `glsl` function take each other's place: the later
 *  one is drawn (of those among one shape's own lines or in one
 *  `material { … }`, which are read together, the function, then the noise).
 *  `grain none`, `noise none` and `glsl none` each end their own and nothing
 *  else. */
function setGrain(state: MaterialState, grain: Grain | null): void {
  state.grain = grain ?? undefined;
  if (grain) state.noise = state.glsl = state.params = undefined;
}
function setNoise(state: MaterialState, noise: Noise | null): void {
  state.noise = noise ?? undefined;
  if (noise) state.grain = state.glsl = state.params = undefined;
}
function setGlsl(state: MaterialState, glsl: string | null): void {
  state.glsl = glsl ?? undefined;
  state.stock = undefined;
  state.mask = undefined;
  state.displacement = undefined;
  state.response = state.imprint = undefined;
  state.blend = undefined;
  state.cutout = undefined;
  state.shells = undefined;
  // Another function's numbers mean nothing to this one.
  state.params = undefined;
  if (glsl) state.grain = state.noise = undefined;
}

/** The most materials one smooth body is drawn in: each is a draw of its
 *  own in a viewer and a material of its own in a file. */
export const MAX_SMOOTH_MATERIALS = 32;

/** Whether a line of a smooth body's parts has a material of its own. */
function smoothPartsHaveMaterial(commands: SmoothUnionCommand[]): boolean {
  return commands.some((command) =>
    command.type === "for"
      ? smoothPartsHaveMaterial(command.commands)
      : command.type !== "define" && command.material !== undefined,
  );
}

/** A material state as text: two states that draw the same are the same
 *  text, so the parts of a smooth body that have them share a material. */
function materialKey(state: MaterialState): string {
  return JSON.stringify([
    state.color?.toArray() ?? null,
    state.alpha,
    state.opacity,
    state.metallicity ?? null,
    state.roughness ?? null,
    state.glow?.toArray() ?? null,
    state.smoothing ?? null,
    state.texture ?? null,
    state.surface ?? null,
    state.iridescence ?? 0,
    state.grain ?? null,
    state.noise ?? null,
    state.glsl ?? null,
    !!(state.glsl && state.blend),
    !!(state.glsl && state.cutout),
    state.glsl && state.shells,
    state.params ?? null,
    state.stock ?? null,
    state.mask,
    state.displacement,
    state.imprint,
    state.weathering,
    state.overlay?.map(({ glsl, params, blend, mask, displacement, stock }) => [
      stock,
      glsl,
      params,
      blend,
      mask,
      displacement,
    ]),
    state.refraction ?? null,
    state.presetOpacity ?? null,
    state.toon ?? null,
  ]);
}

function cloneMaterialState(material: MaterialState): MaterialState {
  return {
    ...material,
    color: material.color?.clone(),
    glow: material.glow?.clone(),
  };
}

/** How many print statements are kept. A `print` inside a 100k-iteration loop
 *  should not turn the tool result into a transcript. */
const MAX_LOGS = 200;
/** Same bound for distinct warnings; they are deduplicated first. */
const MAX_WARNINGS = 200;
/** How many CSG blocks are recorded. One per block of the SOURCE, however
 *  often a loop runs it, so only a script with this many blocks written out
 *  reaches it. */
const MAX_CSG_RECORDS = 200;

/** One geometry from freshly built parts, disposing the parts it merged. */
function mergeOwnedParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return at(parts, 0);
  const geometry = mergeMeshGeometries(parts);
  parts.forEach((part) => part.dispose());
  return geometry;
}

/** Signed volume of an indexed or unindexed triangle geometry. */
function signedVolume(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const count = index?.count ?? position.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let volume = 0;
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, index ? index.getX(i) : i);
    b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1);
    c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2);
    volume += a.dot(b.cross(c));
  }
  return volume / 6;
}

/** How many triangles a geometry draws. */
function triangleCount(geometry: THREE.BufferGeometry): number {
  const count =
    geometry.getIndex()?.count ?? geometry.getAttribute("position")?.count ?? 0;
  return Math.floor(count / 3);
}

/** The volume a mesh encloses where it is placed, in its parent's units. */
function placedVolume(mesh: THREE.Mesh): number {
  if (!mesh.geometry.getAttribute("position")) return 0;
  return Math.abs(signedVolume(mesh.geometry) * mesh.matrixWorld.determinant());
}

/** The box of a geometry's vertices once `matrix` has placed them. By vertex:
 *  a turned shape's own box, turned, is larger than the shape. */
function placedBox(
  geometry: THREE.BufferGeometry,
  matrix?: THREE.Matrix4,
): THREE.Box3 {
  const box = new THREE.Box3();
  const position = geometry.getAttribute("position");
  if (!position) return box;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    box.expandByPoint(matrix ? point.applyMatrix4(matrix) : point);
  }
  return box;
}

/** What a CSG block's first operand and its result are compared by. */
interface Measured {
  triangles: number;
  /** In the block's own space, as `box` is. */
  volume: number;
  box: THREE.Box3;
}

/** Whether two boxes are the same box, to the rounding of a Float32
 *  position: an engine that returns a shape untouched returns its vertices,
 *  which one side reads as stored and the other places itself. Half a step at
 *  the largest coordinate is the most that differs; a face moved by more was
 *  cut. */
function sameBox(a: THREE.Box3, b: THREE.Box3): boolean {
  if (a.isEmpty() || b.isEmpty()) return false;
  const values = [a.min, a.max, b.min, b.max].flatMap((v) => [v.x, v.y, v.z]);
  const tolerance = 1.5 * 2 ** -24 * Math.max(...values.map(Math.abs));
  return (
    a.min.distanceTo(b.min) <= tolerance && a.max.distanceTo(b.max) <= tolerance
  );
}

/** How close a result's volume must be to the first operand's, as a share of
 *  it, to count as unchanged — together with an equal triangle count and the
 *  same box, which are what tell a boolean that did nothing from a small one.
 *  Volume alone cannot: a 0.001 notch in a cube of 2 removes 1.6e-11 of it,
 *  while manifold, handing a turned cylinder back untouched, moves its volume
 *  by 2.5e-8 (its caps are flat only to Float32). A notch adds triangles; a
 *  cut that shaves a whole face, which manifold returns with the triangles it
 *  had, moves the box; a boolean whose operands do not meet returns the first
 *  one's vertices. Where an engine returns them simplified the block is not
 *  reported: a warning missed, not a false one. */
const UNCHANGED_SHARE = 1e-6;

/** Flip a closed geometry whose faces point inward, so booleans and lighting
 *  treat it as the solid it encloses. */
function orientOutward<T extends THREE.BufferGeometry>(geometry: T): T {
  if (signedVolume(geometry) >= 0) return geometry;
  const index = geometry.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    index.needsUpdate = true;
  }
  const normal = geometry.getAttribute("normal");
  if (normal) {
    for (let i = 0; i < normal.count; i++)
      normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
    normal.needsUpdate = true;
  }
  return geometry;
}

/** Upstream's icosphere subdivision level for a detail setting. */
function icosphereSubdivisions(detail: number): number {
  return Math.max(0, Math.round(Math.log2(Math.max(4, detail))) - 2);
}

const IN_DEFINITION = ", or directly in a definition placed there";

export class Converter {
  private options: ConversionOptions;
  private evaluator: Evaluator;
  private symbols: SymbolTable;
  private pathCommandCount = 0;
  private detailLevel: number = 32; // Default detail level for curved shapes
  /** Objects produced so far, checked against `maxNodes` on every node. */
  private nodeCount = 0;
  private modelCount = 0;
  private hasSurvey = false;
  private inTerrain = false;
  /** The named models a `grass` block's `target` may name: the script's root
   *  ones, or inside a definition's body only that body's own. */
  private terrainModels = new Map<string, THREE.Group | null>();
  /** The depth at which `grass` and `terrain` may stand: the script's root,
   *  or directly in the body of a definition placed there (an imported or
   *  exported part is one). Deeper — a group, a loop, a condition, CSG, an
   *  `animate` — they are refused as before. */
  private groundDepth = 1;
  /** The `grass` and `terrain` blocks drawn so far. */
  private groundCount = 0;
  private vrmCount = 0;
  /** Each placed `vrm`'s `face`, made with the model's animation. */
  private readonly vrmFaces: {
    target: THREE.Object3D;
    what: string;
    effect: ReturnType<typeof vrmFaceEffect>;
    /** A second past its last `dialogue` line; 0 without one. */
    said: number;
  }[] = [];
  /** Each placed `vrm`'s `reach` lines, as its gazes. */
  private readonly vrmReaches: VrmReachDraft[] = [];
  /** Each placed `vrm`'s `gaze`, its target found once the scene is built. */
  private readonly secondaryModels = new Map<THREE.Object3D, number>();
  private readonly vrmGazes: VrmGazeDraft[] = [];
  /** The head bone of each `rig anime`: what another's `gaze` at its name
   *  looks at, as at a VRM's. */
  private readonly rigHeads = new WeakMap<THREE.Object3D, THREE.Object3D>();
  /** The hips of each dancing VRM: what a `target` of its name follows. */
  private readonly vrmHips = new Map<THREE.Object3D, THREE.Object3D>();
  /** Vertices allocated so far, checked against `maxVertices` on every mesh. */
  private vertexCount = 0;
  /** Vertices drawn by copies that allocated nothing (a repeat of a shared
   *  primitive, a `scatter`'s copies): with `vertexCount`, what the model
   *  draws, checked against `maxDrawnVertices`. It only grows where shapes
   *  share (`sharing`: no operand, builder or value scope open), so the
   *  scopes that refund `vertexCount` when their scratch is disposed
   *  (`buildOperands`, `buildScratch` and their callers) never have copies
   *  of their own to refund. */
  private copyVertexCount = 0;
  /** The geometry of each primitive built where it is drawn as it is, by
   *  what built it (`primitiveGeometry`), and the materials of those shapes
   *  by their state (`createMaterial`): a repeat takes the first's. */
  private readonly sharedGeometries = new Map<string, THREE.BufferGeometry>();
  private readonly sharedMaterials = new Map<string, THREE.Material>();
  /** Every geometry and material in the two maps above. */
  private readonly shared = new WeakSet<object>();
  /** The shared geometries already charged to `vertexCount`, once. */
  private readonly chargedShared = new WeakSet<THREE.BufferGeometry>();
  /** What tells one built geometry's content from another's (`shareBuilt`),
   *  and the built geometries by size: the first of a size as it is, not yet
   *  read, and null once a second has come and both were. */
  private builtSharer = createSharer();
  private readonly builtSizes = new Map<string, THREE.BufferGeometry | null>();
  private manifoldEvaluator: CsgEvaluator | undefined;
  /** When this conversion began, checked against `maxDurationMs` on every node. */
  private readonly startedAt = Date.now();

  // Transform state stack for relative transforms
  private transformStack: TransformState[] = [];
  /** > 0 while building a builder's operands, where a bare `path` must be a
   *  flat mesh for `profileOf`; at the scene level it draws as a line. */
  private operandDepth = 0;
  private readonly warningLog = new WarningLog(MAX_WARNINGS);
  private readonly motionWarningLog = new MotionWarningLog();
  /** The line of the innermost statement being converted that has one, and
   *  the script's own statement it is in: said of a failure. */
  private currentLine: number | undefined;
  private topNode: SceneNode | undefined;
  private readonly logs: string[] = [];
  /** One record per CSG block of the script, keyed by its node: a block in a
   *  loop is one node evaluated many times. */
  private readonly csgRecords = new Map<CSGNode, CsgBlockRecord>();
  private atmosphere?: Atmosphere;
  private readonly volumes: VolumeSpec[] = [];
  private readonly impostors = new ImpostorBudget();
  private inImpostor = false;
  private natureCount = 0;
  private individualKiawe = 0;
  private readonly contactJobs: ContactJob[] = [];
  private readonly naturalEffects: PoseEffect[] = [];
  /** Each `cloth` in an `attach` (`trailCloth.ts`), and its line. */
  private readonly trails: { cloth: TrailCloth; line?: number }[] = [];
  private overlays: Caption[] = [];
  private probes?: { grid: ProbeGrid; gain: number };
  private postprocess?: Postprocess;
  private postprocessWhere = "";
  private background: RGBA | undefined;
  /** The script's first `camera` block, whether or not anything in it was
   *  usable: a later one is not looked from. */
  private cameraSeen = false;
  private camera: ScriptCamera | undefined;
  /** The script's `light` blocks that are used, in the order written. */
  private readonly lights: ScriptLight[] = [];
  /** The `camera` and `light`s that move or follow something, made once
   *  the model is (`finishStage`). */
  private readonly stageDrafts: {
    where: string;
    read: StageRead;
    place: (stage: StageCamera & StageLight) => void;
  }[] = [];
  /** The script's `jingle`, with where it is for an error: its score is made
   *  once the model's motion is known. */
  private readonly soundSchedule = new SoundSchedule();
  private jingle: { draft: JingleDraft; where: string } | undefined;
  /** The rigs that danced before a `jingle` was read, at its default beat. */
  private unbeaten: string[] = [];
  /** The script's `formation`: each dancer's marks as read (in the space
   *  the rig is written in), and the rigs it placed. */
  private formation:
    | {
        where: string;
        line?: number;
        dancers: Map<string, FormationDraftMark[]>;
        placed: {
          name: string;
          skeleton: THREE.Object3D;
          marks: TravelMark[];
          beat: number;
          height: number;
          /** The marks where they were written, and how far it went. */
          distance: number;
          loops: boolean;
          travels: number;
        }[];
      }
    | undefined;
  /** The names of the rigs made so far: a `formation` below one that names
   *  it is too late for it. */
  private readonly rigNames = new Set<string>();
  /** The same of the VRMs, for a `dialogue` alone. */
  private readonly vrmNames = new Set<string>();
  /** The script's `dialogue`, as read; its times are put in seconds when a
   *  rig first asks for them (`dialogueLines`), on the jingle's beat. */
  private dialogue:
    | {
        where: string;
        line?: number;
        speech: "device" | "none";
        duck: number;
        drafts: DialogueDraft[];
        lines?: DialogueLine[];
        /** The rigs and VRMs that say its lines: whether each has a face (a
         *  VRM, a mouth expression). */
        speakers: Map<string, { face: boolean; vrm?: true }>;
      }
    | undefined;
  /** Of each rig a `formation` placed, its marks in its own space: where a
   *  camera that follows it goes (`stageGround`). */
  private readonly rigPaths = new Map<THREE.Object3D, TravelMark[]>();
  /** The script's `particles` blocks, read where they are written; their
   *  bursts are put in seconds once the jingle's beat is known. */
  private readonly particleDrafts: {
    where: string;
    delay: number;
    draft: Omit<ParticlesDraft, "bursts">;
    bursts: { time: number; unit?: "beat" | "bar"; line: number }[];
  }[] = [];
  /** Every `animate` block converted, in the order finished: the ones whose
   *  group is still in the model at the end are the model's animation. */
  private readonly tracks: PoseTrack[] = [];
  /** The tracks of the `anime` rigs that have no motion (their faces, and what
   *  swings): their length is only how long the face loops, so a VRM's lines
   *  may run past it. */
  private readonly idleFaceTracks = new WeakSet<PoseTrack>();
  private physics: PhysicsState | undefined;
  /** The script's `swarm` blocks, in the order written: what each asked for,
   *  the group drawn for it and the model each of it is. */
  private readonly swarms: {
    info: ScriptSwarm;
    object: THREE.Object3D;
    prototype: THREE.Group;
  }[] = [];
  /** The `skeleton` being converted, the innermost of them, and whether an
   *  `attach` of it is. */
  private skeleton: SkeletonState | undefined;
  private attaching = false;
  /** Every `skeleton` converted, in the order finished, and the one each
   *  bone's track is of. */
  private readonly skeletons: ScriptSkeleton[] = [];
  private readonly boneTracks = new Map<PoseTrack, string>();
  /** How many times the model's limbs were solved, against
   *  `MAX_IK_SOLVES`. */
  private ikSolves = 0;
  /** The skeletons' `sway`s, solved at the end, and the work they took,
   *  against `MAX_SWAY_WORK`. */
  private readonly swayJobs: SwayJob[] = [];
  private swayWork = 0;
  /** The `skinned` whose block is open, and the work the model's have taken,
   *  against `MAX_SKIN_WORK`. */
  private skin: SkinDraft | undefined;
  private skinWork = 0;
  /** > 0 while what is built is read as a shape and not kept as it is (a
   *  boolean's operands, a builder's, a value's): a skin there is made the
   *  plain mesh it is at time 0. */
  private shapeDepth = 0;
  /** How many `animate` blocks and bones, and how many bodies of a
   *  `physics`, the statement being converted is inside. */
  private animateDepth = 0;
  private bodyDepth = 0;
  /** How many times the model's `motion` formulas are read, counted before
   *  each block's are: checked against `MAX_POSE_FORMULA_READS`. */
  private formulaReads = 0;
  /** Each texture name the script used, and the asset it stands for: null
   *  for a name with no usable asset, which is reported once. */
  private readonly textureAssets = new Map<string, TextureAsset | null>();
  /** How many statements deep the one being converted is: 1 for a statement
   *  of the script itself, more inside any block, loop, condition or call. */
  private nodeDepth = 0;
  // A world-space volume can be repeated or selected at the scene root.
  private volumeDepth = 1;
  private sceneDepth = 0;
  /** Custom shape bodies currently being converted, checked against
   *  `MAX_CUSTOM_SHAPE_DEPTH` on every call. */
  private customShapeDepth = 0;
  /** While set, polygons and shape values produced by statements are
   *  collected here instead of entering the scene: the body of `mesh { }`,
   *  and a function body whose result is what it built. */
  private valueSink: Value[] | null = null;
  /** Geometries that live on as values (defined shapes, function results,
   *  `inset` results). Never in the scene themselves — placing one clones it —
   *  so they are released together once the conversion is over. */
  private retained: THREE.BufferGeometry[] = [];

  constructor(options: ConversionOptions = {}) {
    this.options = options;
    this.symbols = new SymbolTable();
    this.evaluator = new Evaluator(this.symbols, options.randomSeed);
    // Resolve against the baked timeline. No callbacks during playback or seeking.
    this.evaluator.impact = (query, args) => {
      if (this.options.physicsSolver)
        throw Error(
          "Physics bakes contain poses only. Remove impact queries to bake this scene.",
        );
      const result = this.physics?.result;
      if (!result) throw Error("Put impact queries after physics");
      const [a, b, n = 1] = args;
      if (
        typeof a !== "string" ||
        typeof b !== "string" ||
        a === b ||
        typeof n !== "number" ||
        !Number.isSafeInteger(n) ||
        n < 1 ||
        args.length > (query === "impactcount" ? 2 : 3)
      )
        throw Error(
          "Use two distinct body names and a positive occurrence number for impactTime, impactPosition or impactSpeed",
        );
      const bodies = [...result.balls, ...result.boxes];
      for (const id of [a, b])
        if (bodies.filter((body) => body.name === id).length !== 1)
          throw Error("Expected one physics body named " + id);
      const hits = result.impacts.filter(
        ({ ball, other }) =>
          (ball.name === a && other.name === b) ||
          (ball.name === b && other.name === a),
      );
      if (query === "impactcount") return hits.length;
      const hit = hits[n - 1];
      if (!hit)
        throw Error("No recorded impact " + n + " between " + a + " and " + b);
      if (query === "onimpact") return [hit.time, ...hit.position];
      if (query === "impactposition") return [...hit.position];
      return query === "impacttime" ? hit.time : hit.speed;
    };
    // `detail` is readable as a symbol before any `detail` command runs.
    this.symbols.set("detail", this.detailLevel);
    // Shapes as values and shape-building functions are built here.
    this.evaluator.hooks = {
      shape: (node) => this.shapeValue(node),
      call: (fn, args) => this.callShapeFunction(fn, args),
      retain: (geometry) => this.chargeRetained(geometry),
      checkBudget: () => this.checkDuration(),
    };
    this.evaluator.maxLoopIterations = this.maxLoopIterations;
    // Initialize with identity transform
    this.pushTransform();
  }

  convert(nodes: SceneNode[]): THREE.Group {
    const group = new THREE.Group();

    try {
      this.addChildren(group, nodes);
      if (this.options.physicsSolver && !this.physics?.result)
        throw Error("Physics baking needs a physics block");
      // What fails from here on is of the whole model, not of one statement.
      this.topNode = undefined;
      const textures = [
        ...new Set([...this.finishTextures(group), ...this.headTextures]),
      ];
      this.finishGrains(group);
      this.finishRefractions(group);
      finishToons(group);
      if (this.decalMaps.size)
        group.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          for (const mat of materialsOf(o)) {
            const decal = mat.userData.decal as Decal[] | undefined;
            if (!decal) continue;
            Reflect.deleteProperty(mat.userData, "decal");
            if (
              this.options.drawTextures !== false &&
              this.options.drawTextures !== "mapped"
            )
              drawDecals(mat, decal, this.decalMaps);
          }
        });
      if (textures.length > 0) scriptTextures.set(group, textures);
      this.atmosphere?.attach(group);
      if (this.volumes.length) {
        const sun = (this.atmosphere ?? new Atmosphere()).sun;
        for (const spec of this.volumes) spec.sun = sun.toArray();
        this.postprocess ??= defaultPostprocess();
      }
      if (this.overlays.length) captions.set(group, this.overlays);
      for (const { anchor } of this.overlays)
        if (anchor !== undefined && !group.getObjectByName(anchor))
          this.warn(
            `overlay anchor "${anchor}" was not drawn: no part of the model has that name`,
          );
      for (const [target, install] of this.vertexJobs) {
        let top = target;
        while (top.parent) top = top.parent;
        if (top === group) install(group);
      }
      this.finishAnimation(group);
      if (this.hasWeathering) installWeathering(group, this.drawsAllTextures);
      if (this.vertexDuration && !animationOf(group))
        setAnimation(group, [], [], this.vertexDuration);
      if (this.glslReadsTime && !(animationOf(group)?.duration ?? 0))
        this.warn(TIME_STANDS_STILL);
      this.finishDialogue(group);
      if (this.soundSchedule.events.length) {
        const duration = animationOf(group)?.duration;
        if (!duration) setAnimation(group, [], [], this.soundSchedule.end);
        else if (
          duration > 300 ||
          this.soundSchedule.events.some((e) => e.time >= duration)
        )
          throw new Error(
            "Start each sound within the motion (up to 300 seconds)",
          );
        scriptSounds.set(group, this.soundSchedule.events);
      }
      this.finishJingle(group);
      this.finishStage(group);
      this.finishFocus(group);
      // An empty sky has no geometry for the usual automatic framing.
      if (
        (this.atmosphere || this.volumes.length) &&
        !this.cameraSeen &&
        !group.children.length &&
        !particlesOf(group)
      ) {
        this.camera = {
          position: { x: 0, y: 1, z: 6 },
          look: { x: 0, y: 2.35, z: 0 },
          fov: 64,
        };
      }
      this.finishCameraGazes(group);
      // A placed line is heard from the script's camera: with none, or one
      // that stands nowhere, there is nowhere to hear it from.
      if (
        scriptDialogues.get(group)?.lines.some((line) => line.sound) &&
        !listenerOf(this.camera && cameraAt(this.camera, 0, LINE_PLACE_ASPECT))
      )
        this.warn(
          "`dialogue`: a `line` has `sound at`, and the script has no `camera` with a `position` to hear it from — it is heard in the middle, at its own level",
        );
      const omitted = this.warningLog.omitted();
      const motionWarnings = this.motionWarningLog.warnings();
      const info: ShapeScriptSceneInfo = {
        warnings: this.warningLog.messages,
        ...(omitted.length ? { omittedWarnings: omitted } : {}),
        ...(motionWarnings.length ? { motionWarnings } : {}),
        logs: this.logs,
        csg: [...this.csgRecords.values()],
        ...(this.volumes.length ? { volumes: this.volumes } : {}),
        ...(this.postprocess ? { postprocess: this.postprocess } : {}),
        ...(this.background ? { background: this.background } : {}),
      };
      group.userData = info;
      scriptUsages.set(group, this.usage());
      if (this.camera) scriptCameras.set(group, this.camera);
      if (this.lights.length > 0) scriptLights.set(group, this.lights);
      if (this.probes && this.probes.gain && this.drawsAllTextures)
        applyGrid(group, this.probes.grid, this.probes.gain);
    } catch (error) {
      // Where it failed and what was used by then, for the diagnostic
      // (./diagnostics, `locateFailure`): the message is as it was.
      const statement = this.topNode ? nodes.indexOf(this.topNode) : -1;
      noteFailure(error, {
        ...(statement >= 0 ? { statement } : {}),
        usage: this.usage(),
      });
      // The ROOT is abandoned the same way a nested group is: the callers
      // assign it only once this returns, and both Vue surfaces catch the error
      // to show it — so 19,999 meshes built before the 20,000th tripped the
      // budget would stay allocated, once per rejected render.
      disposeObject3D(group);
      throw error;
    } finally {
      // Every value has been placed (as a clone) by now; the originals go.
      this.retained.forEach((geometry) => geometry.dispose());
      this.retained = [];
      // (What told the built geometries apart holds them no longer.)
      this.builtSizes.clear();
      this.builtSharer = createSharer();
    }

    return group;
  }

  /** Whether every kind of picture is drawn: not for `drawTextures: false`,
   *  and not for `"mapped"`, which draws only what a shape's own texture
   *  coordinates lay. */
  private get drawsAllTextures(): boolean {
    return (
      this.options.drawTextures !== false &&
      this.options.drawTextures !== "mapped"
    );
  }

  /** The pictures an `animeHead` was laid from (and those an overlay's
   *  `image` names, which a viewer draws), by name: told with the
   *  textures the script drew, so a host that moves the pictures to a viewer
   *  moves these too. */
  private readonly headTextures = new Set<string>();
  /** The texture each picture a shape's own coordinates lay is, so that a
   *  picture used by several parts is one texture. */
  private readonly pictureTextures = new Map<TextureAsset, THREE.DataTexture>();
  /** How many heads with pictures this model has had (`MOST_PICTURE_HEADS`). */
  private pictureHeads = 0;

  /** How much of each budget has been used so far, beside its limit. */
  private usage(): ShapeScriptUsage {
    return {
      objects: { used: this.nodeCount, limit: this.maxNodes },
      vertices: { used: this.vertexCount, limit: this.maxVertices },
      drawnVertices: {
        used: this.vertexCount + this.copyVertexCount,
        limit: this.maxDrawnVertices,
      },
      poseFormulaReads: {
        used: this.formulaReads,
        limit: MAX_POSE_FORMULA_READS,
      },
      ikSolves: { used: this.ikSolves, limit: MAX_IK_SOLVES },
      swayWork: { used: this.swayWork, limit: MAX_SWAY_WORK },
      skinWork: { used: this.skinWork, limit: MAX_SKIN_WORK },
      durationMs: {
        used: Date.now() - this.startedAt,
        limit: this.maxDurationMs,
      },
      warnings: {
        used: this.warningLog.messages.length,
        limit: MAX_WARNINGS,
      },
    };
  }

  private get maxNodes(): number {
    return this.options.maxNodes ?? DEFAULT_MAX_NODES;
  }

  private get maxLoopIterations(): number {
    return this.options.maxLoopIterations ?? DEFAULT_MAX_LOOP_ITERATIONS;
  }

  private get maxVertices(): number {
    return this.options.maxVertices ?? DEFAULT_MAX_VERTICES;
  }

  private get maxDurationMs(): number {
    return this.options.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;
  }

  /** A caller's `maxVertices` with no `maxDrawnVertices` bounds the copies
   *  too, as it did before repeats were shared. */
  private get maxDrawnVertices(): number {
    return (
      this.options.maxDrawnVertices ??
      this.options.maxVertices ??
      DEFAULT_MAX_DRAWN_VERTICES
    );
  }

  /** Whether a primitive built now may share the geometry and the material
   *  of an earlier one built the same way: only where it is drawn as it is.
   *  Inside a boolean, a builder or a value (`shapeDepth`), its geometry is
   *  an operand that what reads it may transform, bind or dispose in place. */
  private get sharing(): boolean {
    return (
      this.options.shareRepeats !== false &&
      this.shapeDepth === 0 &&
      this.valueSink === null
    );
  }

  /** The geometry `build` makes, or, where shapes share
   *  (`sharing`), the one an earlier primitive built with the same `key`. The
   *  key is everything `build` reads, as numbers already evaluated: no
   *  expression is read twice, so `rnd` draws as before. */
  private primitiveGeometry(
    key: string,
    build: () => THREE.BufferGeometry,
  ): THREE.BufferGeometry {
    if (!this.sharing) return build();
    const shared = this.sharedGeometries.get(key);
    if (shared) return shared;
    const geometry = build();
    this.sharedGeometries.set(key, geometry);
    this.shared.add(geometry);
    return geometry;
  }

  /** What a builder made (a boolean, an `extrude`, a `lathe`, a placed
   *  value: anything that is not a primitive), where it is drawn as it is
   *  (`sharing`): a mesh whose geometry is the same in content as one built
   *  before (`export/share.ts`: every attribute, the index, the groups)
   *  draws with that one, and its own is freed. So a loop over one `define`d
   *  shape, on a grid, a ring or a path, holds its vertices once, as a loop
   *  of one primitive does. Only a geometry as long as another is read
   *  through.
   *
   *  `build` is charged as ever while it runs, so a repeat is refused where
   *  there is no room to build it. What it was charged is then a repeat's
   *  (`copyVertexCount`): all of it where nothing of the result is its own,
   *  and else the vertices freed. Never a value it retained, which is held
   *  to the end of the conversion. */
  private shareBuilt<T extends THREE.Object3D | null>(build: () => T): T {
    const charged = this.vertexCount;
    const retained = this.retained.length;
    const made = build();
    if (!made || !this.sharing) return made;
    const spare = new Set<THREE.BufferGeometry>();
    let own = false;
    made.traverse((object) => {
      const mesh = object as Partial<THREE.SkinnedMesh>;
      const { geometry } = mesh;
      if (!geometry?.isBufferGeometry || this.shared.has(geometry)) return;
      const position = geometry.getAttribute("position");
      // (A line, or a mesh that bends: the result's own, as it is.)
      if (!mesh.isMesh || mesh.isSkinnedMesh || !position)
        return void (own = true);
      const size = `${position.count}/${geometry.index?.count ?? -1}`;
      const sized = this.builtSizes.get(size);
      let first = geometry;
      if (sized !== undefined) {
        if (sized) this.builtSharer.geometry(sized);
        first = this.builtSharer.geometry(geometry);
        this.builtSizes.set(size, null);
      } else this.builtSizes.set(size, geometry);
      if (first === geometry) {
        this.shared.add(geometry);
        own = true;
      } else {
        mesh.geometry = first;
        spare.add(geometry);
      }
    });
    let freed = 0;
    for (const geometry of spare) {
      freed += geometry.getAttribute("position").count;
      geometry.dispose();
    }
    const held = this.retained
      .slice(retained)
      .reduce((sum, each) => sum + each.getAttribute("position").count, 0);
    const mine = Math.max(0, this.vertexCount - charged - held);
    const repeated = spare.size === 0 ? 0 : own ? Math.min(freed, mine) : mine;
    this.vertexCount -= repeated;
    this.copyVertexCount += repeated;
    return made;
  }

  /** What the drawn ceiling is called in a refusal: "vertices" where it is
   *  the caller's `maxVertices` as well. */
  private get drawnVertices(): string {
    return this.maxDrawnVertices === this.maxVertices
      ? "vertices"
      : "drawn vertices";
  }

  /** The refusal of a model that draws `drawn` vertices, past the ceiling. */
  private drawnRefusal(drawn: number): ShapeScriptLimitError {
    return new ShapeScriptLimitError(
      `Mulmo3DScript exceeds ${this.maxDrawnVertices} ${this.drawnVertices}: its shapes draw ${drawn}, ${this.copyVertexCount} of them repeats of shapes built once — lower \`detail\` or use fewer shapes`,
    );
  }

  /** Charge the vertices a repeat of a shared geometry draws without
   *  allocating them. */
  private chargeCopies(vertices: number): void {
    this.copyVertexCount += vertices;
    const drawn = this.vertexCount + this.copyVertexCount;
    if (drawn > this.maxDrawnVertices) throw this.drawnRefusal(drawn);
  }

  /** Charge an ESTIMATE before the allocation happens.
   *
   *  `makeMesh` charges what a geometry actually holds, which is too late for a
   *  constructor whose inputs already predict something enormous:
   *  `LatheGeometry` over a 100k-point profile at `detail 256` allocates ~25M
   *  vertices — hundreds of MB on the UI thread — before there is anything to
   *  measure. Where the count is predictable, refuse first. */
  /** Pre-flight charge for a geometry built from a path.
   *
   *  `Shape.curves` is a plain array, so reading its length allocates nothing —
   *  unlike `getPoints()`, which would build the very buffer we are trying to
   *  refuse. A path may hold up to `maxLoopIterations` points, and at high
   *  detail the constructor multiplies that again, so `ExtrudeGeometry` and
   *  `ShapeGeometry` need the same treatment `LatheGeometry` got. */
  private chargePathEstimate(
    shape: THREE.Shape,
    segmentsPerCurve: number,
    verticesPerPoint = 1,
  ): void {
    const points =
      Math.max(1, shape.curves.length) * Math.max(1, segmentsPerCurve);
    this.chargeEstimate(points * verticesPerPoint);
  }

  /** Both ceilings: what is allocated against `maxVertices`, and with the
   *  repeats already drawn, against `maxDrawnVertices` — what is allocated
   *  is drawn too, so a path or a text outline after a thousand repeated
   *  cubes is refused where the cubes have left no room. */
  private chargeEstimate(vertices: number): void {
    if (this.vertexCount + vertices > this.maxVertices) {
      throw new ShapeScriptLimitError(
        `Mulmo3DScript exceeds ${this.maxVertices} vertices — lower \`detail\` or simplify the path`,
      );
    }
    const drawn = this.vertexCount + this.copyVertexCount + vertices;
    if (drawn > this.maxDrawnVertices) throw this.drawnRefusal(drawn);
  }

  /** Charge vertices allocated outside `makeMesh` (a line, a text outline, a
   *  retained value, a boolean's intermediate): refused against both
   *  ceilings first, as `makeMesh` refuses. Every increment of
   *  `vertexCount` goes through here or `makeMesh`. */
  private chargeAllocated(vertices: number): void {
    this.chargeEstimate(vertices);
    this.vertexCount += vertices;
  }

  /** Every mesh in the scene is built here, so the AGGREGATE vertex count is
   *  bounded and not merely the node count. Charged after the geometry exists —
   *  one primitive is bounded by `MAX_DETAIL²`, so the allocation that trips the
   *  limit is small, and it is freed before the refusal propagates. */
  private makeMesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
  ): THREE.Mesh {
    const vertices = geometry.getAttribute("position")?.count ?? 0;
    // A shared primitive's geometry is allocated once; each repeat after the
    // first is drawn, not built (`primitiveGeometry`).
    if (this.chargedShared.has(geometry)) {
      // (Nothing to free on a refusal: the geometry and the material are
      // the earlier shapes'.)
      this.chargeCopies(vertices);
      return new THREE.Mesh(geometry, material);
    }
    this.vertexCount += vertices;
    const drawn = this.vertexCount + this.copyVertexCount;
    if (this.vertexCount > this.maxVertices || drawn > this.maxDrawnVertices) {
      // No mesh holds the geometry yet (a shared one is charged once it
      // does); a shared material may be another mesh's already.
      geometry.dispose();
      for (const each of Array.isArray(material) ? material : [material])
        if (!this.shared.has(each)) each.dispose();
      if (this.vertexCount <= this.maxVertices) throw this.drawnRefusal(drawn);
      throw new ShapeScriptLimitError(
        `Mulmo3DScript exceeds ${this.maxVertices} vertices: its shapes take ${this.vertexCount} — lower \`detail\` or use fewer shapes${this.options.shareRepeats === false ? "" : ". A shape repeated with the same size, `detail` and colour, outside a boolean or a builder, is built once"}`,
      );
    }
    if (this.shared.has(geometry)) this.chargedShared.add(geometry);
    return new THREE.Mesh(geometry, material);
  }

  /** A CSG block through `csgEvaluator`: the operands as geometries in the
   *  block's space, the answer as one mesh in the first operand's material,
   *  placed where the block is. Nothing when the evaluator leaves it out. */
  private evaluateCSGWith(
    evaluate: CsgEvaluator,
    operation: CSGNode["operation"],
    meshes: THREE.Mesh[],
    savedMatrix: THREE.Matrix4,
  ): THREE.Object3D | undefined {
    const operands = meshes.map((mesh) => ({
      geometry: operandGeometry(mesh),
      name: mesh.name,
      materials: materialsOf(mesh).length,
    }));
    try {
      const geometry = evaluate(operation, operands, () =>
        this.checkDuration(),
      );
      if (geometry === undefined) return undefined;
      if (!geometry) return new THREE.Group();
      // Grouped: the groups number every operand's materials in order.
      const material =
        geometry.groups.length > 0
          ? meshes.flatMap(materialsOf)
          : at(materialsOf(at(meshes, 0)), 0);
      const result = this.makeMesh(geometry, material);
      result.applyMatrix4(savedMatrix);
      result.updateMatrixWorld(true);
      return result;
    } finally {
      for (const operand of operands) operand.geometry.dispose();
    }
  }

  /** Record what one evaluation of a CSG block did: whether anything is left,
   *  and how the result compares with the first operand. Both volumes are in
   *  the block's own space. */
  private recordCsg(
    node: CSGNode,
    operands: number,
    first: Measured,
    result: Measured,
  ): void {
    const firstVolume = first.volume;
    let record = this.csgRecords.get(node);
    if (!record) {
      if (this.csgRecords.size >= MAX_CSG_RECORDS) return;
      record = {
        operation: node.operation,
        ...(node.line === undefined ? {} : { line: node.line }),
        runs: 0,
        operands,
        empty: 0,
        unchanged: 0,
      };
      this.csgRecords.set(node, record);
    }
    record.runs++;
    record.operands = operands;
    delete record.kept;
    if (result.triangles === 0) {
      record.empty++;
      if (firstVolume > 0) record.kept = 0;
      return;
    }
    if (!(firstVolume > 0) || !Number.isFinite(result.volume)) return;
    record.kept = result.volume / firstVolume;
    const compares =
      node.operation === "difference" || node.operation === "intersection";
    if (
      compares &&
      operands > 1 &&
      result.triangles === first.triangles &&
      sameBox(result.box, first.box) &&
      Math.abs(record.kept - 1) <= UNCHANGED_SHARE
    )
      record.unchanged++;
  }

  /** The evaluator for this conversion's CSG blocks: the caller's, else
   *  manifold's when `csgEngine` asks for it, else none (three-bvh-csg). */
  private csgEvaluator(): CsgEvaluator | undefined {
    if (this.options.csgEvaluator) return this.options.csgEvaluator;
    if ((this.options.csgEngine ?? defaultCsgEngine) !== "manifold")
      return undefined;
    const wasm = loadedManifold();
    if (!wasm)
      throw new Error(
        'csgEngine "manifold" needs manifold loaded first: await loadManifold() before converting',
      );
    this.manifoldEvaluator ??= manifoldCsgEvaluator(wasm);
    return this.manifoldEvaluator;
  }

  /** Refuse once the conversion has run past `maxDurationMs`. Called between
   *  nodes, and from inside long `for` expressions through the evaluator's
   *  `checkBudget` hook. */
  private checkDuration(): void {
    if (Date.now() - this.startedAt > this.maxDurationMs) {
      throw new ShapeScriptLimitError(
        `Mulmo3DScript took longer than ${this.maxDurationMs}ms to build — simplify the model or use fewer boolean operations`,
      );
    }
  }

  private convertNode(node: SceneNode): THREE.Object3D | null {
    if (
      this.inTerrain &&
      [
        "animate",
        "physics",
        "swarm",
        "vrm",
        "scatter",
        "rig",
        "skinned",
        "sway",
      ].includes(node.type)
    )
      throw Error("grass surface needs static meshes");
    this.nodeDepth++;
    const outer = this.currentLine;
    const { line } = node as { line?: unknown };
    if (typeof line === "number") this.currentLine = line;
    if (this.nodeDepth === 1) this.topNode = node;
    const volumeDepth = this.volumeDepth;
    if (
      this.nodeDepth === volumeDepth &&
      (node.type === "for" || node.type === "if" || node.type === "switch")
    )
      this.volumeDepth++;

    try {
      return BUILT_NODE_TYPES.has(node.type)
        ? this.shareBuilt(() => this.convertNodeAtDepth(node))
        : this.convertNodeAtDepth(node);
    } catch (error) {
      // The innermost statement with a line notes it first, and is kept.
      if (this.currentLine !== undefined)
        noteFailure(error, { line: this.currentLine });
      throw error;
    } finally {
      this.currentLine = outer;
      this.volumeDepth = volumeDepth;
      this.nodeDepth--;
    }
  }

  private convertNodeAtDepth(node: SceneNode): THREE.Object3D | null {
    // Counted on the way IN, so a runaway loop stops at the limit rather than
    // after building everything it asked for. Only nodes that put an object
    // in the scene are charged: a transform, a colour or a block costs nothing
    // to keep, and a loop of nothing is the iteration and duration caps' job.
    if (GEOMETRY_NODE_TYPES.has(node.type)) this.chargeNode();
    this.checkDuration();
    if (
      (node.type === "light" || node.type === "nature") &&
      node.effectInstance
    ) {
      const instance = node.effectInstance;
      node = {
        ...node,
        fields: node.fields.map((f) =>
          f.name === "position"
            ? { ...f, value: this.effectPosition(instance, f.value) }
            : f,
        ),
      };
    }
    switch (node.type) {
      case "shape": {
        const shape = node.effectInstance
          ? {
              ...node,
              properties: {
                ...node.properties,
                position: this.effectPosition(
                  node.effectInstance,
                  node.properties.position,
                ),
              },
            }
          : node;
        const object = this.onSupport(shape.properties, () =>
          this.convertShape(shape),
        );
        const window =
          node.effectInstance &&
          this.effectWindow(node.effectInstance, node.effectPhase);
        if (object && window)
          this.naturalEffects.push({
            end: window.end,
            seek(time) {
              object.visible = time >= window.start && time < window.end;
            },
          });
        return object;
      }
      case "csg":
        return this.convertCSG(node);
      case "block":
        return this.convertBlock(node);
      case "for":
        return this.convertForLoop(node);
      case "if":
        return this.convertIf(node);
      case "switch":
        return this.convertSwitch(node);
      case "define":
        this.handleDefine(node);
        return null; // Define doesn't create geometry
      case "extrude":
        return this.convertExtrude(node);
      case "loft":
        return this.convertLoft(node);
      case "lathe":
        return this.convertLathe(node);
      case "fill":
        return this.convertFill(node);
      case "hull":
        return this.convertHull(node);
      case "minkowski":
        return this.convertMinkowski(node);
      case "bevel":
        return this.convertBevel(node);
      case "tube":
        return this.convertTube(node);
      case "smoothUnion":
        return this.convertSmoothUnion(node);
      case "subdivision":
        return this.convertSubdivision(node);
      case "parametric":
        return this.onSupport(node.properties, () =>
          this.convertParametric(node),
        );
      case "deform":
        return this.convertDeform(node);
      case "modifier":
        return this.convertModifier(node);
      case "scatter":
        return this.convertScatter(node);
      case "animate":
        return this.convertAnimate(node);
      case "skeleton":
        return this.convertSkeleton(node);
      case "rig":
        return this.convertRig(node);
      case "bone":
        return this.convertBone(node);
      case "attach":
        return this.convertAttach(node);
      case "ik":
        this.readIk(node);
        return null; // It turns bones, and makes nothing of its own
      case "sway":
        this.readSway(node);
        return null; // Likewise
      case "skinned":
        return this.convertSkinned(node);
      case "skinLine":
        this.readSkinLine(node);
        return null;
      case "physics":
        return this.convertPhysics(node);
      case "body":
        return this.convertPhysicsBody(node);
      case "swarm":
        return this.convertSwarm(node);
      case "text":
        return this.convertText(node);
      case "model": {
        if (this.shapeDepth || this.valueSink || this.bodyDepth || this.skin)
          throw Error("Place a GLB directly in the scene or a group");
        const source = this.options.models?.get(node.name);
        if (!source)
          throw Error("No GLB supplied for " + node.name + lineOf(node.line));
        if (++this.modelCount > 64)
          throw new ShapeScriptLimitError("Too many GLB instances");
        source.traverse((o) => {
          if (o instanceof THREE.Mesh)
            this.chargeCopies(
              o.geometry.index?.count ?? o.geometry.attributes.position.count,
            );
        });
        const group = new THREE.Group();
        group.add(source.clone());
        this.options.onModelUsed?.(node.name);
        this.applyExplicitTransforms(group, node.properties, true);
        this.applyCurrentTransform(group);
        if (this.nodeDepth === this.groundDepth && group.name)
          this.terrainModels.set(
            group.name,
            this.terrainModels.has(group.name) ? null : group,
          );
        return group;
      }
      case "vrm":
        return this.convertVrm(node);
      case "lod": {
        if (this.inImpostor)
          throw Error(
            "impostor requires a single static model without nested LOD",
          );
        if (node.impostor) {
          const { resolution, views, pixels } = node.impostor;
          const args = {
            resolution: resolution ? this.evaluateNumber(resolution) : 96,
            views: views ? this.evaluateNumber(views) : 7,
            pixels: pixels ? this.evaluateNumber(pixels) : 48,
          };
          const trackCount = this.tracks.length,
            effectCount = this.naturalEffects.length;
          this.inImpostor = true;
          let source: THREE.Group | undefined;
          try {
            source = this.convertBlock(at(node.children, 0));
            if (
              this.tracks.length !== trackCount ||
              this.naturalEffects.length !== effectCount
            )
              throw Error("impostor needs static geometry");
            const atlas = node.impostor.atlas;
            if (atlas && atlas.type !== "string")
              throw Error("impostor atlas expects a string literal");
            const lod = this.impostors.build(source, args);
            if (atlas && args.pixels) attachEmbeddedAtlas(lod, atlas.value);
            return lod;
          } catch (e) {
            if (source) disposeObject3D(source);
            throw e;
          } finally {
            this.inImpostor = false;
          }
        }
        // Native THREE.LOD switches during projection, including camera seeks
        // and CLI renders. Keep the hierarchy intact in the display path.
        const distances = node.distances.map((d) => {
          const value = this.evaluateNumber(d);
          return node.pixels ? 1 / value : value;
        });
        if (
          distances.some(
            (d, i) => !Number.isFinite(d) || d <= (distances[i - 1] ?? 0),
          )
        )
          throw Error(
            node.pixels
              ? "lod pixels must be finite, positive and strictly decreasing"
              : "lod distances must be finite, positive and strictly increasing",
          );
        const lod = node.pixels ? new ScreenLOD() : new THREE.LOD();
        try {
          for (const [i, level] of node.children.entries()) {
            const contents = this.convertBlock(level);
            // Shapes can already be in world coordinates, e.g. CityGML.
            // Anchor at the near geometry's centre, leaving all placements
            // and any animation tracks in their original coordinate system.
            const holder = new THREE.Group();
            holder.add(contents);
            lod.addLevel(holder, distances[i - 1] ?? 0);
            if (!i && !node.pixels)
              new THREE.Box3().setFromObject(contents).getCenter(lod.position);
            holder.position.copy(lod.position).negate();
            holder.visible = i === 0;
          }
          return lod;
        } catch (error) {
          disposeObject3D(lod);
          throw error;
        }
      }
      case "group":
        return this.convertBlock(node);
      case "detail":
        this.handleDetail(node);
        return null; // Detail doesn't create geometry
      case "seed":
        this.evaluator.reseed(this.evaluateNumber(node.value));
        return null;
      case "color":
        this.handleColorCommand(node);
        return null;
      case "material":
        this.handleMaterialCommand(node);
        return null;
      case "smoothing":
        this.currentTransform().material.smoothing = this.evaluateNumber(
          node.value,
        );
        return null;
      case "background":
        this.handleBackground(node.value);
        return null;
      case "print":
        if (this.logs.length < MAX_LOGS)
          this.logs.push(printable(this.evaluator.evaluate(node.value)));
        return null;
      case "assert":
        if (!this.evaluator.evaluateToBoolean(node.value))
          throw new Error("Assertion failed");
        return null;
      case "camera":
        // (Not through `convertNode` again, so the depth here is the
        // camera's own: 1 for a statement of the script itself.)
        this.handleCamera(node);
        return null;
      case "light":
        if (node.effectInstance) {
          const before = this.lights.length;
          this.handleLight(node);
          const light = this.lights[before];
          const window = this.effectWindow(
            node.effectInstance,
            node.effectPhase,
          );
          if (light && window) light.window = window;
          if (!light?.range)
            throw Error(
              "Effect light needs a finite range and an available light slot",
            );
        } else this.handleLight(node);
        return null;
      case "sound": {
        if (this.nodeDepth > 1)
          throw new Error("Place sound events at the scene root");
        try {
          this.soundSchedule.add(
            node.name,
            new Map(
              node.fields.map(({ name, value }) => [
                name,
                this.fieldNumbers(name, value, 1)[0] ?? NaN,
              ]),
            ),
          );
        } catch (e) {
          throw new Error(
            "sound " +
              node.name +
              " (line " +
              node.line +
              "): " +
              (e instanceof Error ? e.message : String(e)),
            { cause: e },
          );
        }
        return null;
      }
      case "jingle":
        this.handleJingle(node);
        return null;
      case "formation":
        this.handleFormation(node);
        return null;
      case "dialogue":
        this.handleDialogue(node);
        return null;
      case "nature": {
        if (
          this.inImpostor &&
          (node.kind !== "tree" || node.fields.some((f) => f.name === "wind"))
        )
          throw Error("impostor only accepts static trees and geometry");
        // In an `attach`, a `cloth` is a strip its bone trails behind it.
        if (node.kind === "cloth" && this.attaching) {
          if (this.trails.length >= MAX_TRAIL_CLOTHS)
            throw Error(
              `cloth${lineOf(node.line)} use up to ${MAX_TRAIL_CLOTHS} in the \`attach\` blocks of a model`,
            );
          const cloth = trailCloth(node.fields, (...args) =>
            this.fieldNumbers(...args),
          );
          this.chargeAllocated(
            cloth.object.geometry.getAttribute("position").count,
          );
          this.applyCurrentTransform(cloth.object);
          this.trails.push({
            cloth,
            ...(node.line === undefined ? {} : { line: node.line }),
          });
          return cloth.object;
        }
        // Volumes are lightweight descriptors. The renderer budgets visible fields.
        if (
          node.kind === "volume" ||
          (node.kind === "clouds" &&
            node.fields.some((f) => f.name === "method"))
        ) {
          if (this.nodeDepth !== this.volumeDepth)
            throw Error(node.kind + lineOf(node.line) + " must be at the root");
          this.chargeNode();
          try {
            const spec = volumeSpec(node.kind, node.fields, (...args) =>
              this.fieldNumbers(...args),
            );
            if (node.kind === "clouds") this.atmosphere ??= new Atmosphere();
            const window =
              node.effectInstance &&
              this.effectWindow(node.effectInstance, node.effectPhase);
            if (window) spec.window = window;
            this.volumes.push(spec);
          } catch (error) {
            throw Error(
              node.kind +
                lineOf(node.line) +
                ": " +
                (error instanceof Error ? error.message : String(error)),
              { cause: error },
            );
          }
          return null;
        }
        // A single compact kiawe has 1452 triangles. Allow individually
        // positioned trees without relaxing the limit for forests or effects.
        const compact =
          node.kind === "tree" &&
          !node.fields.some((f) => f.name === "count") &&
          node.fields.some(
            ({ name, value }) =>
              name === "type" &&
              ((value.type === "identifier" && value.name === "kiawe") ||
                (value.type === "string" && value.value === "kiawe")),
          );
        // Only grass follows a definition placed at the root into its body.
        const rooted =
          this.inImpostor ||
          (node.kind === "grass"
            ? this.nodeDepth === this.groundDepth
            : this.nodeDepth === 1);
        if (
          !rooted ||
          (compact ? ++this.individualKiawe > 320 : ++this.natureCount > 16)
        )
          throw Error(
            node.kind +
              lineOf(node.line) +
              (compact
                ? " use up to 320 individual kiawe trees at the root"
                : " use up to 16 natural effects at the root" +
                  (node.kind === "grass" ? IN_DEFINITION : "")),
          );
        if (node.kind === "grass") this.groundCount++;
        if (
          node.kind === "sky" ||
          node.kind === "clouds" ||
          node.kind === "rainbow"
        ) {
          const air = (this.atmosphere ??= new Atmosphere());
          // `aurora Borealis`, a defined aurora: its fields, as a block's.
          const fields = node.fields.flatMap((field) => {
            const value =
              field.name === "aurora" && field.value.type === "identifier"
                ? this.symbols.get(field.value.name)
                : undefined;
            return isObjectValue(value) && value.kind === "aurora"
              ? value.fields
              : [field];
          });
          const effect = air.add(node.kind, fields, (...args) =>
            this.fieldNumbers(...args),
          );
          if (effect) this.naturalEffects.push(effect);
          return null;
        }
        const mapped =
          node.kind === "grass" &&
          (node.surface ||
            node.boundary ||
            node.fields.some((f) => f.name === "target" || f.name === "node"));
        const paint =
          node.kind === "grass" ? this.turfPaint(node.fields) : undefined;
        const marks = paint ? this.courseTracks(paint.fields, true) : undefined;
        const grassFields = marks?.kept ?? paint?.fields ?? node.fields;
        const { object, effect } = mapped
          ? this.mappedTurf(
              { ...node, fields: grassFields },
              marks?.course,
              paint?.material,
            )
          : marks || paint?.material
            ? turf(
                grassFields,
                (...args) => this.fieldNumbers(...args),
                undefined,
                marks?.course,
                paint?.material,
              )
            : nature(
                node.kind,
                node.fields,
                (...args) => this.fieldNumbers(...args),
                this.contactJobs,
              );
        object.traverse((part) => {
          if (part instanceof THREE.Mesh)
            this.chargeAllocated(part.geometry.getAttribute("position").count);
        });
        if (effect) this.naturalEffects.push(effect);
        // A named model already includes the root transform.
        marks?.register(object);
        if (!mapped || node.surface) this.applyCurrentTransform(object);
        return object;
      }
      case "terrain": {
        if (this.nodeDepth !== this.groundDepth || this.hasSurvey)
          throw Error("Use one terrain at the root" + IN_DEFINITION);
        this.groundCount++;
        const data = this.options.models?.get("terrain.zip");
        if (!(data instanceof Survey))
          throw Error("Supply the terrain ZIP with upload_model and model_id");
        this.hasSurvey = true;
        this.options.onModelUsed?.("terrain.zip");
        const paint = this.turfPaint(node.fields);
        const marks = this.courseTracks(paint.fields, false);
        const object = surveyMesh(
          data,
          marks?.kept ?? paint.fields,
          marks?.course,
          paint.material,
          (msg) => this.warn(msg),
        );
        marks?.register(object);
        object.traverse((o) => {
          if (o instanceof THREE.Mesh)
            this.chargeAllocated(o.geometry.getAttribute("position").count);
        });
        this.applyCurrentTransform(object);
        return object;
      }
      case "overlay": {
        if (this.nodeDepth > 1 || this.overlays.length >= 16)
          throw Error("Use up to 16 overlays at the root");
        const scope = this.currentTransform();
        let font = scope.font,
          // Its own `weight` line, then its `font` line's (`font "Name"
          // 700`), then the scope's where the scope's font is the one used.
          weight: number | undefined,
          faceWeight = scope.fontWeight,
          pinned = false,
          color = new THREE.Color(1, 1, 1);
        const raw: Record<string, unknown> = {};
        for (const { name, value } of node.fields) {
          // (Words, not values: `align center`, `by word`, `safe auto`.)
          const read =
            value.type === "identifier" &&
            /^(align|by|order|shape|chart|\w*safe)$/.test(name)
              ? value.name
              : this.evaluator.evaluate(value);
          if (name === "font") {
            const written = this.fontOf(read, node.line);
            font = written.name;
            faceWeight = written.weight;
            pinned = written.weight !== undefined;
          } else if (name === "weight") weight = this.evaluateNumber(value);
          else if (name === "color") color = this.glowColor(read);
          else raw[name] = read;
        }
        // `image "name"`: a host's picture, looked up as a `texture` is;
        // the viewer draws it, so none is held here.
        const picture =
          typeof raw.image === "string"
            ? findTextureAsset(
                raw.image,
                this.options.textures ?? textureAssets(),
              )
            : undefined;
        const drawn = picture && textureAssetProblem(picture) === null;
        const made = makeOverlay(
          raw,
          color,
          raw.text !== undefined || raw.counter !== undefined
            ? this.textFace(
                font,
                weight ?? faceWeight ?? 400,
                pinned && weight === undefined,
                node.line,
              )
            : undefined,
          drawn ? picture.width / picture.height : undefined,
        );
        if (made.overlay.image !== undefined) {
          if (drawn) this.headTextures.add(made.overlay.image);
          else
            this.warn(
              `overlay image "${made.overlay.image}" was not drawn: the host supplied no such picture`,
            );
        }
        this.chargeEstimate(made.points);
        if (made.missing.length)
          this.warn("Missing overlay glyphs: " + made.missing.join(""));
        this.overlays.push(made.overlay);
        return null;
      }
      case "irradiance": {
        if (this.nodeDepth > 1 || this.probes)
          throw Error("Use one irradiance block at the root");
        let gain = 1;
        let data = "";
        const seen = new Set<string>();
        for (const { name, value } of node.fields) {
          if (seen.has(name)) throw Error("Duplicate irradiance field " + name);
          seen.add(name);
          if (name === "data" && value.type === "string") data = value.value;
          else if (name === "strength")
            gain = at(this.fieldNumbers(name, value, 1), 0);
          else throw Error("irradiance expects data and optional strength");
        }
        if (!Number.isFinite(gain) || gain < 0 || gain > 8)
          throw Error("irradiance strength must be 0 to 8");
        this.probes = { grid: decodeGrid(data), gain };
        return null;
      }
      case "postprocess": {
        const where = "postprocess" + lineOf(node.line);
        if (this.nodeDepth > 1 || this.postprocess)
          throw Error(where + ": use one block at the root");
        const fx = defaultPostprocess();
        const seen = new Set<string>();
        let preset: PostprocessLook = {};
        for (const { name, value } of node.fields) {
          if (name === "exposurekey") {
            const keys = (fx.exposureKeys ??= []);
            const [t, e] = this.fieldNumbers(name, value, 2);
            if (
              t === undefined ||
              e === undefined ||
              !(
                t >= 0 &&
                t <= 3600 &&
                t > (keys.at(-1)?.[0] ?? -1) &&
                e >= 0.01 &&
                e <= 16
              ) ||
              keys.length >= 256
            )
              throw Error(
                where +
                  ": exposureKey needs increasing seconds (0..3600) and exposure (0.01..16), maximum 256 keys",
              );
            keys.push([t, e]);
            continue;
          }
          if (seen.has(name)) throw Error(where + ": duplicate " + name);
          seen.add(name);
          if (name === "tone") {
            const mode =
              value.type === "identifier"
                ? value.name
                : value.type === "string"
                  ? value.value
                  : "";
            if (mode !== "aces" && mode !== "reinhard" && mode !== "linear")
              throw Error(where + ": tone needs aces, reinhard or linear");
            fx.tone = mode;
          } else if (name === "look") {
            const look =
              value.type === "identifier"
                ? value.name
                : value.type === "string"
                  ? value.value
                  : "";
            const found = Object.hasOwn(POSTPROCESS_LOOKS, look)
              ? POSTPROCESS_LOOKS[look]
              : undefined;
            if (!found)
              throw Error(
                where +
                  ": look needs " +
                  Object.keys(POSTPROCESS_LOOKS).join(", "),
              );
            preset = found;
          } else if (
            name === "painterly" ||
            name === "vignette" ||
            name === "grain" ||
            name === "contrast" ||
            name === "saturation"
          ) {
            const [n] = this.fieldNumbers(name, value, 1);
            const hi =
              name === "painterly" || name === "vignette" || name === "grain"
                ? 1
                : 2;
            if (n === undefined || !(n >= 0 && n <= hi))
              throw Error(where + ": " + name + " needs 0 to " + hi);
            fx[name] = n;
          } else if (name === "motionblur") {
            const [n] = this.fieldNumbers(name, value, 1);
            if (n === undefined || !(n >= 0 && n <= 1))
              throw Error(where + ": motionBlur needs 0 to 1");
            fx.motionBlur = n;
          } else if (name === "focus" && value.type === "string") {
            // `focus "hero"`: what it follows is found once the model is.
            // One or the other says where the lens is set, never both.
            fx.focusOn = value.value;
            delete fx.focus;
          } else if (name === "rackfocus") {
            // `rackFocus 1 3 "rival"`: to a name, in place of a distance.
            const to =
              value.type === "tuple" && value.elements.length === 3
                ? value.elements[2]
                : undefined;
            let v: number[];
            delete fx.rackOn;
            if (value.type === "tuple" && to?.type === "string") {
              fx.rackOn = to.value;
              const span = { ...value, elements: value.elements.slice(0, 2) };
              v = [...this.fieldNumbers(name, span, 2), 1];
              if (v.length < 3) v = [];
            } else v = this.fieldNumbers(name, value, 3);
            const [start = -1, end = -1, distance = 0] = v;
            if (
              start < 0 ||
              end <= start ||
              end > 300 ||
              distance <= 0 ||
              distance > 1e6
            )
              throw Error(
                where + " rackFocus needs start, end and final distance",
              );
            fx.rackFocus = [start, end, distance];
          } else if (name === "waterfog") {
            const pair = this.fieldNumbers(name, value, 2);
            const [density, level] = pair;
            if (
              pair.length !== 2 ||
              density === undefined ||
              level === undefined ||
              !(density >= 0 && density <= 100 && Math.abs(level) <= 1e6)
            )
              throw Error(
                where +
                  " waterFog needs density 0..100 and surface Y within ±1000000",
              );
            fx.waterFog = [density, level];
          } else if (name === "fogcolor" || name === "rayorigin") {
            const count = name === "fogcolor" ? 3 : 2;
            const values = this.fieldNumbers(name, value, count);
            if (values.length !== count || values.some((v) => v < 0 || v > 1))
              throw Error(
                where + " " + name + " needs " + count + " values from 0 to 1",
              );
            if (name === "fogcolor")
              fx.fogColor = values as [number, number, number];
            else fx.rayOrigin = values as [number, number];
          } else if (
            name === "temporal" ||
            name === "samples" ||
            name === "ao" ||
            name === "autoexposure" ||
            name === "bounces" ||
            name === "bounce" ||
            name === "reach" ||
            name === "focus" ||
            name === "aperture" ||
            name === "fog" ||
            name === "rays"
          ) {
            const n = at(this.fieldNumbers(name, value, 1), 0);
            const hi = {
              temporal: 0.9,
              samples: 4,
              ao: 4,
              bounce: 3,
              autoexposure: 1,
              bounces: 3,
              reach: 10000,
              focus: 1e6,
              aperture: 32,
              fog: 100,
              rays: 5,
            }[name];
            if (n < 0 || n > hi || (name === "focus" && n === 0))
              throw Error(where + " invalid " + name);
            if (name === "bounces" && (!Number.isInteger(n) || n < 1))
              throw Error(where + " bounces must be 1, 2 or 3");
            if (name === "samples" && n !== 1 && n !== 4)
              throw Error(where + " samples must be 1 or 4");
            fx[name] = n;
            if (name === "focus") delete fx.focusOn;
          } else if (
            name === "bloom" ||
            name === "threshold" ||
            name === "radius" ||
            name === "exposure"
          ) {
            const [n] = this.fieldNumbers(name, value, 1);
            const hi = { bloom: 5, radius: 1, threshold: 64, exposure: 16 }[
                name
              ],
              lo = name === "exposure" ? 0.01 : 0;
            if (n === undefined || n < lo || n > hi)
              throw Error(where + ": " + name + " needs " + lo + " to " + hi);
            fx[name] = n;
          } else throw Error(where + ": unknown field " + name);
        }
        // A look fills in only what the block did not write, in any order.
        for (const key of Object.keys(preset) as (keyof PostprocessLook)[]) {
          const n = preset[key];
          if (n !== undefined && !seen.has(key)) fx[key] = n;
        }
        if (fx.bounces && !fx.bounce)
          throw Error(where + " bounces requires positive bounce");
        if (fx.reach === 0) throw Error(where + " reach must be positive");
        if (fx.rackFocus && !fx.aperture)
          throw Error(where + " rackFocus requires aperture");
        if (fx.aperture && !fx.focus && !fx.focusOn)
          throw Error(where + " aperture requires focus distance");
        const lastKey = fx.exposureKeys?.at(-1);
        if (lastKey && lastKey[0] > 0)
          this.naturalEffects.push({ end: lastKey[0], seek() {} });
        this.postprocess = fx;
        this.postprocessWhere = where;
        return null;
      }
      case "particles":
        if (this.nodeDepth > 1)
          throw new Error(
            `\`particles\`${lineOf(node.line)}: it goes at the root of the script, in no block, loop or condition`,
          );
        if (this.particleDrafts.length >= MAX_PARTICLE_BLOCKS)
          throw new Error(
            `\`particles\`${lineOf(node.line)}: a script has ${MAX_PARTICLE_BLOCKS} at most`,
          );
        this.particleDrafts.push(this.readParticles(node));
        return null;
      case "ignored":
        if (node.font) {
          const { name, weight } = this.fontOf(
            this.evaluator.evaluate(node.font),
            node.line,
          );
          const { fonts } = this.options;
          if (fonts && Object.hasOwn(fonts, faceKey(name, weight ?? 400))) {
            this.currentTransform().font = name;
            this.currentTransform().fontWeight = weight;
            return null;
          }
          if (fonts && weight !== undefined)
            throw this.noFace(name, weight, node.line);
        }
        this.warn(
          `\`${node.command}\` is not rendered by this viewer and was skipped`,
        );
        return null;
      case "expression":
        return this.convertExpressionStatement(node);
      case "mesh":
        return node.indexed
          ? this.onSupport(node.indexed.properties, () =>
              this.convertMesh(node),
            )
          : this.convertMesh(node);
      case "built":
        return this.convertBuilt(node);
      case "rotate":
        this.handleRotateCommand(node);
        return null;
      case "orientation":
        this.handleOrientationCommand(node);
        return null;
      case "translate":
        this.handleTranslateCommand(node);
        return null;
      case "scale":
        this.handleScaleCommand(node);
        return null;
      case "customShape":
        return this.convertCustomShape(node);
      case "path":
        return this.operandDepth > 0
          ? this.convertPathProfile(node)
          : this.convertPathLine(node);
      default:
        throw new Error(
          `Unsupported command: ${(node as { type: string }).type}`,
        );
    }
  }

  /** `vrm "name"`: an instance of a model the host loaded, in a group that
   *  carries the node's placement. The colour and material in force are not
   *  applied: the model keeps its own. It is a finished model and not a
   *  shape, so nothing that reads geometry may take it. */
  private convertVrm(node: VrmNode): THREE.Group {
    const what = `\`vrm "${node.name}"\`${lineOf(node.line)}`;
    if (
      this.shapeDepth > 0 ||
      this.valueSink !== null ||
      this.bodyDepth > 0 ||
      this.skin
    )
      throw new Error(
        `${what}: a VRM model can only be placed in the scene, not used in a boolean, builder, value, \`skinned\` or \`physics\` body`,
      );
    const library = this.options.vrm;
    if (!library?.names.includes(node.name))
      throw new Error(
        `${what}: no VRM model of that name was supplied${library ? ` (supplied: ${library.names.join(", ") || "none"})` : ""}. A host must load the file first (\`loadVrmLibrary\`); exports, rendered stills and the chat View do not support VRM`,
      );
    if (++this.vrmCount > MAX_VRM_INSTANCES)
      throw new ShapeScriptLimitError(
        `Mulmo3DScript places more than ${MAX_VRM_INSTANCES} VRM models`,
      );
    const group = new THREE.Group();
    group.add(library.create(node.name));
    try {
      // Drawn, not built: the geometry is the library's, one copy.
      const positions = new Map<object, number>();
      group.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const position = mesh.geometry.getAttribute("position");
        positions.set(position, position.count);
        if (this.options.wireframe)
          for (const material of materialsOf(mesh))
            (material as THREE.MeshBasicMaterial).wireframe = true;
      });
      this.chargeCopies([...positions.values()].reduce((a, b) => a + b, 0));
      // (Before it is placed: a dance or a motion is worked out in the
      // model's space.)
      const before = this.tracks.length;
      // (Read before anything poses the bones.)
      if (node.secondary) {
        const w = this.evaluator.evaluateToNumber(node.secondary);
        if (!(w >= 0 && w <= 1))
          throw new Error("secondary must be between 0 and 1");
        if (w && group.children[0])
          this.secondaryModels.set(group.children[0], w);
      }
      if (node.seat) {
        if (node.motion || node.dance)
          throw new Error(
            "seat cannot be combined with a full body motion or dance",
          );
        seatVrm(group, this.evaluator.evaluateToNumber(node.seat));
      }
      if (node.gaze) this.gazeVrm(node, group, what);
      if (node.reach) this.reachVrm(node, group, what);
      if (node.dance) this.danceVrm(node, group, what);
      if (node.motion) this.moveVrm(node, group, what);
      if (node.layers) this.layerVrm(node, group, before, what);
      if (node.gestures || node.seat)
        this.gestureVrm(node, group, before, what);
      this.followVrm(group);
      this.applyExplicitTransforms(group, node.properties, true);
      // (Just after: it takes the `name` those evaluated.)
      this.faceVrm(node, group, what);
      this.applyCurrentTransform(group);
    } catch (error) {
      disposeObject3D(group);
      throw error;
    }
    group.userData[VRM_KEY] = node.name;
    return group;
  }

  /** A `vrm`'s `dance`: a `rig humanoid`'s, put onto the model's bones. */
  private danceVrm(node: VrmNode, group: THREE.Group, what: string): void {
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    const layout = rigLayout(
      "humanoid",
      {
        head: 1,
        neck: 1,
        body: 1,
        legs: 1,
        arms: 1,
        width: 1,
        ears: 1,
        tail: 1,
        wings: 1,
        hairLength: 1,
      },
      RIG_HEIGHTS.humanoid,
    );
    const baked = this.rigDance(node, layout, refuse, undefined, what);
    this.tracks.push(
      ...vrmDanceTracks(group, layout, baked, refuse, node.line),
    );
  }

  /** A `vrm`'s `motion`: a clip the host loaded, put onto the model's bones. */
  private moveVrm(node: VrmNode, group: THREE.Group, what: string): void {
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    const asked = node.motion as NonNullable<VrmNode["motion"]>;
    const motion = this.vrmClip("motion", asked.name, refuse);
    const speed = asked.speed
      ? this.evaluator.evaluateToNumber(asked.speed)
      : 1;
    if (!(speed >= 0.1 && speed <= 10))
      throw refuse(
        `needs its \`motion\` \`speed\` from 0.1 to 10, not ${speed}`,
      );
    const repeat = asked.repeat
      ? this.evaluator.evaluateToNumber(asked.repeat)
      : 1;
    if (!(Number.isInteger(repeat) && repeat >= 1 && repeat <= 100))
      throw refuse(
        `needs its \`motion\` \`repeat\` to be a whole number from 1 to 100, not ${repeat}`,
      );
    const loopBlend = asked.loopBlend
      ? this.evaluator.evaluateToNumber(asked.loopBlend)
      : 0;
    const half = motion.duration / speed / 2;
    if (!(loopBlend >= 0 && loopBlend <= half))
      throw refuse(
        `needs its \`motion\` \`loopBlend\` from 0 to half the cycle (${Number(half.toFixed(3))} seconds), not ${loopBlend}`,
      );
    if (loopBlend > 0 && repeat === 1)
      throw refuse("needs its `motion` `repeat` above 1 for a `loopBlend`");
    const plant = asked.plant
      ? this.evaluator.evaluateToNumber(asked.plant)
      : 0;
    if (!(plant >= 0 && plant <= 1))
      throw refuse(`needs its \`motion\` \`plant\` from 0 to 1, not ${plant}`);
    const next = asked.transitions ?? [];
    if (next.length > 15) throw refuse("at most 16 motion clips");
    const transitions = next.map((clip) => ({
      motion: this.vrmClip("motion", clip.name, refuse),
      blend: this.evaluator.evaluateToNumber(clip.blend),
      speed: clip.speed ? this.evaluator.evaluateToNumber(clip.speed) : 1,
    }));
    this.tracks.push(
      ...vrmMotionTracks(
        group,
        { motion, speed, repeat, loopBlend, plant, transitions },
        refuse,
        asked.line ?? node.line,
      ),
    );
  }

  /** The VRM Animation a `motion` or a `layer` names. */
  private vrmClip(
    command: "motion" | "layer",
    name: string,
    refuse: (why: string) => Error,
  ): VrmMotion {
    const library = this.options.vrm;
    const names = library?.motionNames ?? [];
    const motion = names.includes(name) ? library?.motion?.(name) : undefined;
    if (!motion)
      throw refuse(
        `asks for \`${command} "${name}"\`, and no VRM Animation of that name was supplied (supplied: ${names.join(", ") || "none"})`,
      );
    return motion;
  }

  /** A `vrm`'s `layer` lines, over its `motion`'s tracks (from `first` on). */
  private layerVrm(
    node: VrmNode,
    group: THREE.Group,
    first: number,
    what: string,
  ): void {
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    const lines = node.layers ?? [];
    if (!node.motion) throw refuse("needs a `motion` for its `layer` to go on");
    if (lines.length > MAX_VRM_LAYERS)
      throw refuse(
        `has ${lines.length} layers, and the most is ${MAX_VRM_LAYERS}`,
      );
    const layers = lines.map((line): VrmLayer => {
      const at = `its \`layer\` on line ${line.line}`;
      const number = (value: Expression | undefined, otherwise: number) =>
        value ? this.evaluator.evaluateToNumber(value) : otherwise;
      const within = (
        option: string,
        value: number,
        low: number,
        high: number,
      ): number => {
        if (!(value >= low && value <= high))
          throw refuse(
            `needs ${at} to have a \`${option}\` from ${low} to ${high}, not ${value}`,
          );
        return value;
      };
      const start = number(line.start, 0);
      const duration = number(line.duration, 0);
      if (!(start >= 0))
        throw refuse(`needs ${at} to \`start\` at 0 or more, not ${start}`);
      if (!(duration > 0))
        throw refuse(
          `needs ${at} to have a \`duration\` above 0, not ${duration}`,
        );
      return {
        motion: this.vrmClip("layer", line.name, refuse),
        mask: line.mask,
        start,
        duration,
        blend: within(
          "blend",
          number(line.blend, Math.min(0.25, duration / 4)),
          0,
          duration / 2,
        ),
        weight: within("weight", number(line.weight, 1), 0, 1),
        speed: within("speed", number(line.speed, 1), 0.1, 10),
        mode: line.mode ?? "override",
        line: line.line,
      };
    });
    this.tracks.push(
      ...vrmLayerTracks(
        group,
        this.tracks.splice(first),
        layers,
        refuse,
        node.line,
      ),
    );
  }

  private cueTime(
    node: Pick<VrmNode, "properties">,
    anchor: NonNullable<VrmGazeNode["anchor"]>,
    refuse: (why: string) => Error,
  ): number {
    const name =
      node.properties.name === undefined
        ? undefined
        : String(this.evaluator.evaluate(node.properties.name));
    const lines = this.dialogue
      ? this.dialogueLines().filter((line) => line.speaker === name)
      : [];
    const at = speechCue(lines, anchor.phrase, anchor.occurrence);
    if (at === undefined)
      throw refuse(
        "cannot find speech cue " +
          JSON.stringify(anchor.phrase) +
          " in preceding dialogue for " +
          (name ?? "an unnamed speaker"),
      );
    return Math.max(
      0,
      at + (anchor.offset ? this.evaluator.evaluateToNumber(anchor.offset) : 0),
    );
  }

  /** A `vrm`'s `gesture` lines, over its own tracks (from `first` on). */
  private gestureVrm(
    node: VrmNode,
    group: THREE.Group,
    first: number,
    what: string,
  ): void {
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    const lines = node.gestures ?? [];
    if (lines.length > MAX_VRM_GESTURES)
      throw refuse(
        `has ${lines.length} gestures, and the most is ${MAX_VRM_GESTURES}`,
      );
    const gestures = lines.map((line): VrmGesture => {
      const at = `its \`gesture\` on line ${line.line}`;
      const number = (value: Expression): number =>
        this.evaluator.evaluateToNumber(value);
      const start = line.anchor
        ? this.cueTime(node, line.anchor, refuse)
        : number(line.start);
      const duration = number(line.duration);
      if (!(start >= 0))
        throw refuse(`needs ${at} to \`start\` at 0 or more, not ${start}`);
      if (!(duration >= 0.1))
        throw refuse(
          `needs ${at} to have a \`duration\` of 0.1 or more, not ${duration}`,
        );
      if (!(start + duration <= MAX_VRM_MOTION_SECONDS))
        throw refuse(`needs ${at} to end by ${MAX_VRM_MOTION_SECONDS} seconds`);
      const blend = line.blend
        ? number(line.blend)
        : Math.min(0.25, duration / 4);
      if (!(blend >= 0 && blend <= duration / 2))
        throw refuse(
          `needs ${at} to have a \`blend\` from 0 to half its \`duration\`, not ${blend}`,
        );
      const weight = line.weight
        ? number(line.weight)
        : line.kind === "idle"
          ? 0.4
          : 1;
      if (!(weight >= 0 && weight <= 1))
        throw refuse("gesture weight must be from 0 to 1");
      const gesture: VrmGesture = {
        weight,
        relax:
          line.kind === "idle" && !node.motion && !node.dance && !node.seat,
        kind: line.kind,
        start,
        duration,
        blend,
        ...(line.side ? { side: line.side } : {}),
        ...(line.bone === undefined ? {} : { bone: line.bone }),
        ...(line.ease ? { ease: line.ease } : {}),
      };
      if (line.kind !== "bone") return gesture;
      if (line.keys.length === 0 || line.keys.length > MAX_POSE_KEYS)
        throw refuse(`needs ${at} to have 1 to ${MAX_POSE_KEYS} \`key\` lines`);
      let last = -1;
      gesture.keys = line.keys.map((key) => {
        const on = `its \`key\` on line ${key.line}`;
        const time = number(key.time);
        if (!(time >= 0 && time <= duration && time > last))
          throw refuse(
            `needs ${on} at a time from 0 to the gesture's \`duration\`, later than the key before, not ${time}`,
          );
        last = time;
        if (!key.orientation || key.position || key.size)
          throw refuse(
            `needs ${on} to give an \`orientation\` and nothing else`,
          );
        const turn = this.animateValues(
          key.orientation,
          "orientation",
          refuse,
          on,
        );
        if (turn.some((each) => Math.abs(each) > 1))
          throw refuse(
            `needs the \`orientation\` of ${on} within -1 to 1 half-turns`,
          );
        return { time, turn };
      });
      return gesture;
    });
    this.tracks.push(
      ...vrmGestureTracks(
        group,
        this.tracks.splice(first),
        gestures,
        refuse,
        node.line,
        !!node.seat,
      ),
    );
  }

  /** A `vrm`'s `face` (its keys in seconds) and the `dialogue` lines of its
   *  `name`, on this instance's own expressions. */
  private faceVrm(node: VrmNode, group: THREE.Group, what: string): void {
    const named = node.properties.name === undefined ? undefined : group.name;
    if (named !== undefined) this.vrmNames.add(named);
    // (Only where a line is this VRM's: asking works out every line's time.)
    const spoken = this.dialogue?.drafts.some((d) => d.speaker === named)
      ? this.dialogueLines().filter((line) => line.speaker === named)
      : [];
    if (!node.face && spoken.length === 0) return;
    const face: NonNullable<VrmNode["face"]> = node.face ?? {
      line: node.line ?? 0,
      keys: [],
    };
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    if (face.keys.length > MAX_POSE_KEYS)
      throw new ShapeScriptLimitError(
        `${what}: its \`face\` has more than ${MAX_POSE_KEYS} \`key\` lines`,
      );
    const keys = face.keys.map((key): VrmFaceKey => {
      const time = this.evaluator.evaluateToNumber(key.time);
      const seconds = this.stageSeconds(time, key.unit);
      if (!(time >= 0 && seconds <= MAX_VRM_MOTION_SECONDS))
        throw refuse(
          `needs its \`face\`'s \`key\` (line ${key.line}) at a time from 0 to ${MAX_VRM_MOTION_SECONDS} seconds, not ${readable(seconds)}`,
        );
      const share = (
        value: typeof key.expressionWeight,
      ): number | undefined => {
        if (!value) return undefined;
        const found = this.evaluator.evaluateToNumber(value);
        if (!(found >= 0 && found <= 1))
          throw refuse(
            `needs its \`face\`'s \`weight\` (line ${key.line}) from 0 to 1, not ${readable(found)}`,
          );
        return found;
      };
      const expressionWeight = share(key.expressionWeight);
      const mouthWeight = share(key.mouthWeight);
      return {
        seconds,
        ...(key.expression ? { expression: key.expression } : {}),
        ...(expressionWeight === undefined ? {} : { expressionWeight }),
        ...(key.mouth ? { mouth: key.mouth } : {}),
        ...(mouthWeight === undefined ? {} : { mouthWeight }),
        ...(key.wink ? { wink: key.wink } : {}),
        ...(key.blink ? { blink: key.blink } : {}),
      };
    });
    let every = node.face ? 4 : 0;
    if (face.blink?.none) every = 0;
    else if (face.blink?.every) {
      every = this.evaluator.evaluateToNumber(face.blink.every);
      if (!(every >= 0.5 && every <= 60))
        throw refuse(
          `needs its \`face\`'s \`blink every\` (line ${face.blink.line}) from 0.5 to 60 seconds, not ${readable(every)}`,
        );
    }
    const expressions = vrmExpressionsOf(group.children[0] as THREE.Object3D);
    if (named !== undefined && spoken.length > 0) {
      this.checkLipKeys(spoken, named);
      const mouthed = ["aa", "ih", "ou", "ee", "oh"].some((name) =>
        expressions?.has(name),
      );
      this.dialogue?.speakers.set(named, {
        face: mouthed || !!this.dialogue.speakers.get(named)?.face,
        vrm: true,
      });
    }
    const effect = vrmFaceEffect(
      expressions,
      {
        keys,
        every,
        seed: this.vrmCount,
        lines: spoken,
        linesOnly: !node.face,
      },
      (why) => this.warn(`${what} ${why}`),
    );
    this.vrmFaces.push({
      target: group,
      what,
      said:
        spoken.length > 0
          ? Math.min(
              Math.max(...spoken.map((line) => line.end)) + 1,
              MAX_VRM_MOTION_SECONDS,
            )
          : 0,
      // (Lines at any time do not make a timeline past a VRM's longest.)
      effect: {
        ...effect,
        end: Math.min(effect.end, MAX_VRM_MOTION_SECONDS),
      },
    });
  }

  /** The numbers of a `gaze` or a `reach` line. */
  private vrmAim(
    command: "gaze" | "reach",
    asked: Pick<
      VrmGazeNode,
      "start" | "duration" | "blend" | "weight" | "anchor"
    >,
    refuse: (why: string) => Error,
    node: Pick<VrmNode, "properties">,
  ): VrmGazeAim["timing"] {
    const number = (value: Expression | undefined, otherwise: number) =>
      value ? this.evaluator.evaluateToNumber(value) : otherwise;
    const start = asked.anchor
      ? this.cueTime(node, asked.anchor, refuse)
      : number(asked.start, 0);
    const duration = number(asked.duration, 0);
    if (!(start >= 0))
      throw refuse(
        `needs its \`${command}\` to \`start\` at 0 or more, not ${start}`,
      );
    if (!(duration >= 0.1))
      throw refuse(
        `needs its \`${command}\` to have a \`duration\` of 0.1 or more, not ${duration}`,
      );
    if (!(start + duration <= MAX_VRM_MOTION_SECONDS))
      throw refuse(
        `needs its \`${command}\` to end by ${MAX_VRM_MOTION_SECONDS} seconds`,
      );
    const blend = number(asked.blend, Math.min(0.25, duration / 4));
    if (!(blend >= 0 && blend <= duration / 2))
      throw refuse(
        `needs its \`${command}\` to have a \`blend\` from 0 to half its \`duration\`, not ${blend}`,
      );
    const weight = number(asked.weight, 1);
    if (!(weight >= 0 && weight <= 1))
      throw refuse(
        `needs its \`${command}\` to have a \`weight\` from 0 to 1, not ${weight}`,
      );
    return { start, duration, blend, weight };
  }

  /** A fixed `target` of a `gaze` or a `reach`, in numbers. */
  private vrmAimPoint(
    command: "gaze" | "reach",
    target: [Expression, Expression, Expression],
    refuse: (why: string) => Error,
  ): [number, number, number] {
    const point = target.map((each) =>
      this.evaluator.evaluateToNumber(each),
    ) as [number, number, number];
    if (!point.every(Number.isFinite))
      throw refuse(
        `needs its \`${command}\` \`target\` to be three finite numbers`,
      );
    return point;
  }

  /** A `gaze` line's numbers, a `vrm`'s or a `rig anime`'s. */
  private gazeNumbers(
    gaze: VrmGazeNode,
    refuse: (why: string) => Error,
    node: Pick<VrmNode, "properties">,
  ): Pick<VrmGazeDraft, "timing" | "target"> {
    const timing = this.vrmAim("gaze", gaze, refuse, node);
    if (gaze.lag) {
      timing.lag = this.evaluator.evaluateToNumber(gaze.lag);
      if (!(timing.lag >= 0 && timing.lag < timing.duration))
        throw refuse("gaze lag must be nonnegative and shorter than duration");
    }
    const target = Array.isArray(gaze.target)
      ? this.vrmAimPoint("gaze", gaze.target, refuse)
      : gaze.target;
    return { timing, target };
  }

  /** A `rig anime`'s `gaze`: the bones it turns and the irises it moves, as a
   *  `vrm`'s from here on (`animeGaze.ts`). */
  private gazeRig(
    group: THREE.Group,
    { timing, target }: Pick<VrmGazeDraft, "timing" | "target">,
    face: AnimeGazeFace,
    what: string,
  ): void {
    const made = this.skeletons.at(-1);
    const bone = (name: string): THREE.Object3D | undefined =>
      made?.object === group
        ? made.bones.find((each) => each.name === name)?.object
        : undefined;
    const head = bone("head");
    if (!head) return;
    const rig = animeGazeRig(
      group,
      bone,
      // (`halfJoint`: beside its bone, by its name.)
      (node) =>
        node.parent?.children.find(
          (each) => each.name === `${node.name} (half)`,
        ),
      animeGazeLook(head, face),
    );
    this.vrmGazes.push({ rig, timing, target, what });
  }

  /** A `vrm`'s `gaze`: its numbers, and the bones it turns. */
  private gazeVrm(node: VrmNode, group: THREE.Group, what: string): void {
    const gaze = node.gaze as NonNullable<VrmNode["gaze"]>;
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    const { timing, target } = this.gazeNumbers(gaze, refuse, node);
    const painted = vrmExpressionsOf(
      group.children[0] as THREE.Object3D,
    )?.lookAt;
    const rig = vrmGazeRig(group, painted);
    if (!rig.head) {
      this.warn(
        `${what}: its \`gaze\` is not used — the model has no \`head\` bone`,
      );
      return;
    }
    if (rig.missing.length > 0)
      this.warn(
        `${what}: its \`gaze\` goes without the bones the model does not have: ${rig.missing.join(", ")}`,
      );
    if (painted && painted.missing.length > 0)
      this.warn(
        `${what}: its \`gaze\` goes without the expressions the model does not have: ${painted.missing.join(", ")}`,
      );
    this.vrmGazes.push({ rig, timing, target, what });
  }

  /** A `vrm`'s `reach` lines: their numbers, and the arms they turn. */
  private reachVrm(node: VrmNode, group: THREE.Group, what: string): void {
    const refuse = (why: string): Error => new Error(`${what} ${why}`);
    for (const reach of node.reach ?? []) {
      const timing = this.vrmAim("reach", reach, refuse, node);
      const target = Array.isArray(reach.target)
        ? this.vrmAimPoint("reach", reach.target, refuse)
        : reach.target;
      const rig = vrmReachRig(group, reach.side);
      if (rig) this.vrmReaches.push({ rig, timing, target, what });
      else
        this.warn(
          `${what}: its \`reach ${reach.side}\` is not used — the model lacks a ${reach.side} upper arm, lower arm and hand apart from each other`,
        );
    }
  }

  /** Where a `gaze` or a `reach` goes: undefined, with a warning, where it
   *  cannot. */
  private vrmAimLook(
    command: "gaze" | "reach",
    root: THREE.Group,
    space: THREE.Object3D,
    target: VrmGazeDraft["target"],
    what: string,
  ): VrmGazeLook | undefined {
    if (Array.isArray(target)) {
      const point = new THREE.Vector3(...target);
      return (_time, into) => {
        into.copy(point).applyMatrix4(root.matrixWorld);
        return true;
      };
    }
    // (Read at each seek: the camera is made after the model.)
    if (typeof target !== "string")
      return (time, into) => {
        const at = this.camera && cameraAt(this.camera, time).position;
        if (!at) return false;
        into.set(at.x, at.y, at.z).applyMatrix4(root.matrixWorld);
        return true;
      };
    const unused = (why: string): undefined => {
      this.warn(
        `${what}: its \`${command}\` is not used — \`target "${target}"\` ${why}`,
      );
    };
    let part = this.stagePart(root, target);
    if (!part) return unused("is not in the model");
    // Another VRM is looked in the face, not at its hips or its feet.
    const named = root.getObjectByName(target);
    if (command === "gaze" && named?.userData[VRM_KEY] !== undefined)
      part = vrmBones(named).get("head") ?? part;
    // (And so is a `rig anime`, by another: a `vrm` looks at it as it did.)
    else if (command === "gaze" && named && this.rigHeads.has(space))
      part = this.rigHeads.get(named) ?? part;
    for (let at: THREE.Object3D | null = part; at; at = at.parent)
      if (at === space)
        return unused(
          `is part of the model that ${command === "gaze" ? "looks" : "reaches"}`,
        );
    const object = part;
    return (_time, into) => {
      object.getWorldPosition(into);
      return true;
    };
  }

  /** The gazes or reaches of the models that are in the scene, their targets
   *  found. */
  private vrmAims<Draft extends VrmGazeDraft | VrmReachDraft>(
    command: "gaze" | "reach",
    drafts: readonly Draft[],
    root: THREE.Group,
    motion: number,
  ): (Draft & { look: VrmGazeLook })[] {
    return drafts.flatMap((draft) => {
      const { rig, timing, target, what } = draft;
      let top = rig.space;
      while (top.parent) top = top.parent;
      if (top !== root) return [];
      const look = this.vrmAimLook(command, root, rig.space, target, what);
      if (!look) return [];
      if (motion > 0 && timing.start + timing.duration > motion + 1e-6)
        this.warn(
          `${what}: its \`${command}\` ends after the model's motion ends at ${readable(motion)} s: the rest is not shown`,
        );
      return [{ ...draft, look }];
    });
  }

  /** The reaches and the gazes, each kind as one effect. The reaches go first,
   *  so that a gaze may follow a reached hand; a reach reads the bones a gaze
   *  turns as they are before it. */
  private finishAims(
    root: THREE.Group,
    motion: number,
    tracks: readonly PoseTrack[],
  ): PoseEffect[] {
    const reaches = this.vrmAims("reach", this.vrmReaches, root, motion);
    const gazes = this.vrmAims("gaze", this.vrmGazes, root, motion);
    return [
      ...(reaches.length > 0
        ? [
            vrmReachEffect(
              root,
              reaches,
              tracks,
              gazes.map(({ rig }) => rig),
            ),
          ]
        : []),
      ...(gazes.length > 0 ? [vrmGazeEffect(root, gazes, tracks)] : []),
    ];
  }

  /** The gazes that look at the camera, once it is made: the model is stood
   *  again where there is one, and they are warned of where there is none. */
  private finishCameraGazes(root: THREE.Group): void {
    const asking = this.vrmGazes.filter(
      ({ target }) => typeof target === "object" && !Array.isArray(target),
    );
    if (asking.length === 0) return;
    if (this.camera?.position) refreshPose(root);
    else
      for (const { what } of asking)
        this.warn(
          `${what}: its \`gaze camera\` is not used — the script has no \`camera\` with a \`position\``,
        );
  }

  /** Where all that moves is the faces of `rig`s standing still, lengthen
   *  the motion to a second past the VRMs' last line: one of those faces'
   *  tracks in `tracks` holds its last size until then. */
  private holdForVrmLines(
    root: THREE.Group,
    tracks: PoseTrack[],
    motion: number,
  ): number {
    const said = Math.max(
      0,
      ...this.vrmFaces.map(({ target, said }) => {
        let top = target;
        while (top.parent) top = top.parent;
        return top === root ? said : 0;
      }),
    );
    const idle = tracks.every(
      (track) =>
        this.idleFaceTracks.has(track) ||
        [track.position, track.orientation, track.size, track.turn].every(
          (channel) => !channel?.times.at(-1),
        ),
    );
    if (!(motion > 0 && said > motion && idle)) return motion;
    const index = tracks.findIndex((track) => track.size?.times.at(-1));
    const track = tracks[index];
    if (!track?.size) return motion;
    const { times, values } = track.size;
    tracks[index] = {
      ...track,
      size: {
        times: [...times, said],
        values: [...values, ...values.slice(-3)],
      },
    };
    return said;
  }

  /** The faces of the models that are in the scene. */
  private finishFaces(root: THREE.Group, motion: number): PoseEffect[] {
    return this.vrmFaces.flatMap(({ target, what, effect }) => {
      let top = target;
      while (top.parent) top = top.parent;
      if (top !== root) return [];
      if (motion > 0 && effect.last > motion + 1e-6)
        this.warn(
          `${what}: its \`face\` has a key at ${readable(effect.last)} s, after the model's motion ends at ${readable(motion)} s: it is not shown`,
        );
      return [effect];
    });
  }

  /** What a moving model needs of its draw and of a camera. */
  private followVrm(group: THREE.Group): void {
    group.traverse((object) => {
      // three.js keeps a skin's ball from the first pose it draws, and would
      // leave a dancer who moved out of it undrawn.
      if ((object as THREE.SkinnedMesh).isSkinnedMesh)
        object.frustumCulled = false;
      if (object.userData[VRM_BONE_KEY] === "hips")
        this.vrmHips.set(group, object);
    });
  }

  /** A `path` handed to a builder: the flat face it encloses, which `profileOf`
   *  reads the perimeter back from. */
  private convertPathProfile(node: PathNode): THREE.Mesh | THREE.Line {
    return this.withPathDetail(() => {
      const points = this.collectPathPoints(node);
      const shape = this.shapeFromPathPoints(points);
      // An open path has no face: it reaches the builder as a stroke, which
      // `extrude` walls and `extrude … along` follows.
      if (!isClosedPath(points))
        return markPathValue(this.lineFromPath(node, shape));
      this.chargePathEstimate(shape, SHAPE_GEOMETRY_CURVE_SEGMENTS);
      this.requireEnclosedArea(shape, "path");
      const mesh = this.makeMesh(
        this.placePath(new THREE.ShapeGeometry(shape), node),
        this.createMaterial({ properties: {} }),
      );
      this.applyCurrentTransform(mesh);
      // `ShapeGeometry` writes the outline's points first and in order,
      // from the first, turned over when they run anticlockwise.
      const outline = shape.extractPoints(SHAPE_GEOMETRY_CURVE_SEGMENTS).shape;
      const first = outline[0];
      const last = outline[outline.length - 1];
      WRITTEN_RINGS.set(mesh, {
        count: outline.length - (first && last && first.equals(last) ? 1 : 0),
        reversed: !THREE.ShapeUtils.isClockWise(outline),
      });
      return markPathValue(mesh);
    });
  }

  /** A `detail` inside a path applies to that path alone, as inside any
   *  block: restore the enclosing level once its points are read. */
  private withPathDetail<T>(build: () => T): T {
    return this.withShapeOptions({}, build);
  }

  /** A `path` in the scene draws as a stroke, as upstream: `fill` makes a
   *  face of it, and a builder consumes it. Open paths are allowed here. */
  private convertPathLine(node: PathNode): THREE.Line {
    return this.withPathDetail(() =>
      this.lineFromPath(node, this.buildPath(node)),
    );
  }

  private lineFromPath(node: PathNode, shape: THREE.Shape): THREE.Line {
    const points = this.finitePoints(
      shape.getPoints(Math.max(1, Math.floor(this.detailLevel / 4))),
    );
    if (points.length < 2) throw new Error("`path` needs at least two points");
    this.chargeAllocated(points.length);
    const geometry = this.placePath(
      new THREE.BufferGeometry().setFromPoints(points),
      node,
    );
    const material = this.currentTransform().material;
    const opacity = Math.min(1, Math.max(0, material.alpha * material.opacity));
    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({
        color: material.color?.clone() ?? new THREE.Color(0.8, 0.8, 0.8),
        opacity,
        transparent: opacity < 1,
      }),
    );
    this.applyCurrentTransform(line);
    return line;
  }

  /** Deduplicated and capped: a `texture` inside a 100k-iteration loop must
   *  not turn the warning list into a transcript, nor the check into a scan. */
  private warn(message: string): void {
    // Each kind a few times and counted after (./diagnostics): two hundred
    // `animate` blocks a little off their formulas must not use up the list
    // before a texture that was not drawn is said.
    this.warningLog.add(message);
  }

  /** `camera { … }`: kept for the viewers (`ShapeScriptSceneInfo.camera`),
   *  and no part of the model. What is used of upstream's camera:
   *
   *  - `position x y z`, in the script's units.
   *  - `orientation roll yaw pitch`, in half-turns as every orientation is.
   *    The camera looks down -Z before it is turned. Only the way it looks is
   *    kept: the viewers hold the horizon level, so a roll is reported.
   *  - `fov`, the vertical angle of view in half-turns, above 0 and under 1.
   *    Without one the viewers use upstream's default of 60°. Upstream draws
   *    a `fov` of 0 or less orthographically; the viewers have only a
   *    perspective camera, so that is reported and the rest of the camera
   *    (its position, its orientation) is kept, at the angle of a camera
   *    that names no `fov`.
   *  - `name`, which is read and has nothing to choose between here.
   *
   *  And this package's own (`stage.ts`): `target` (a point, or the name of
   *  a part of the model to follow), `key` lines of any of these at a time,
   *  and `ease`.
   *
   *  Anything else (`width`, `height`, `background`, …) is named in a
   *  warning, as are a camera that is not the script's first, one inside a
   *  block, a loop or a condition, or after a `translate`, `rotate` or
   *  `scale` (its place would be that block's, which is not worked out
   *  here), and one whose values are not what the field takes. A camera never stops the script: before
   *  cameras were read every one of them was skipped, so nothing a camera
   *  holds may refuse a model that rendered then. Nor may it change the
   *  model: its values are read in a scope and a random sequence of their
   *  own. */
  private handleCamera(node: CameraNode): void {
    const where =
      node.line === undefined ? "`camera`" : `\`camera\` (line ${node.line})`;
    const skip = (why: string): void =>
      this.warn(`${where} was skipped: ${why}`);
    if (node.unread !== undefined) return skip(node.unread);
    if (!this.atUntransformedRoot())
      return skip(
        "only a camera at the root of the script (in no block, loop or condition), before any `translate`, `rotate` or `scale`, is looked from",
      );
    if (this.cameraSeen)
      return skip("only the script's first camera is looked from");
    this.cameraSeen = true;

    const unused: string[] = [];
    const notes: string[] = [];
    const note = (said: string): void => {
      if (!notes.includes(said)) notes.push(said);
    };
    /** A camera's word as the channels it sets; undefined for a word it
     *  does not use. */
    const word = (
      name: string,
      value: Expression,
      keyed: boolean,
    ): [string, StageValue][] | undefined => {
      if (name === "position")
        return [["position", pad3(this.fieldNumbers(name, value, 3))]];
      if (name === "orientation") {
        const turn = this.rotationOf(value);
        const { x, y, z } = new THREE.Vector3(0, 0, -1)
          .applyQuaternion(turn)
          .normalize();
        // Level means the camera's right-hand side has no height.
        if (Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(turn).y) > 1e-6)
          note("its roll is not kept — the viewer holds the horizon level");
        return [["direction", [x, y, z]]];
      }
      if (name === "fov") {
        const [fov = 0] = this.fieldNumbers(name, value, 1);
        if (fov >= 1 || (keyed && fov <= 0))
          throw new Error(
            `\`fov\` is in half-turns, above 0 and under 1 (0.3 is 54°)${keyed ? " in a `key`" : ""}`,
          );
        if (fov > 0) return [["fov", [fov * 180]]];
        note(
          "a `fov` of 0 or less (an orthographic view) is not supported — the view is in perspective, as if the camera named no `fov`",
        );
        return [["fov", []]];
      }
      if (name === "target") return [["look", this.stageTarget(value)]];
      if (name === "frame") {
        const names = this.stageTarget(value);
        if (typeof names !== "string" && typeof names[0] !== "string")
          throw new Error("frame needs one or more names");
        return [["frame", names]];
      }
      if (name === "from") {
        const dir = this.fieldNumbers(name, value, 3);
        if (Math.hypot(...dir) < 1e-6)
          throw new Error("from needs a viewing direction");
        return [["from", dir]];
      }
      if (name === "fill") {
        const [size = 0] = this.fieldNumbers(name, value, 1);
        if (!(size > 0 && size <= 1))
          throw new Error("fill must be above zero and at most one");
        return [["fill", [size]]];
      }
      if (name === "follow") {
        const names = this.stageTarget(value);
        if (typeof names !== "string" && typeof names[0] !== "string")
          throw new Error(
            '`follow` names what the camera goes with, in quotes: `follow "lead"`, or `follow "lead" "partner"` for the middle of two',
          );
        return [["follow", names]];
      }
      return undefined;
    };
    let read: StageRead;
    this.symbols.pushScope();
    this.symbols.reseed(0);
    try {
      read = this.readStage(node.fields, word, (name) => {
        if (name !== "name" && !unused.includes(name)) unused.push(name);
      });
    } catch (error) {
      return skip(error instanceof Error ? error.message : String(error));
    } finally {
      this.symbols.popScope();
    }
    if (read.has("look") && read.has("direction")) {
      note("its `orientation` is not used — it looks at its `target`");
      read.drop("direction");
    }
    if (
      read.has("frame") &&
      ["look", "direction", "follow", "position"].some((c) => read.has(c))
    )
      return skip(
        "frame uses from and fill instead of position, target, orientation or follow",
      );
    if (!read.has("frame") && (read.has("from") || read.has("fill")))
      return skip("from and fill require frame");
    if (read.has("follow") && !read.has("position")) {
      note(
        "its `follow` is not used — it needs a `position`, where the camera stands from what it goes with",
      );
      read.drop("follow");
    }
    if (unused.length > 0)
      notes.push(
        `${unused.map((name) => `\`${name}\``).join(", ")} ${unused.length > 1 ? "are" : "is"} not used by this viewer`,
      );
    if (notes.length > 0) this.warn(`${where}: ${notes.join("; ")}`);
    if (read.staged) {
      this.stageDrafts.push({
        where,
        read,
        place: (stage) => {
          this.camera = cameraAt({ stage }, 0);
        },
      });
      return;
    }
    // (Not staged: nothing in it is a name.)
    const statics = read.statics as ReadonlyMap<string, number[]>;
    const camera: ScriptCamera = {};
    const position = statics.get("position");
    const direction = statics.get("direction");
    const look = statics.get("look");
    const fov = statics.get("fov");
    if (Array.isArray(position)) camera.position = tripleOf(position);
    if (Array.isArray(direction)) camera.direction = tripleOf(direction);
    if (Array.isArray(look)) camera.look = tripleOf(look);
    if (Array.isArray(fov) && fov[0] !== undefined) camera.fov = fov[0];
    if (Object.keys(camera).length > 0) this.camera = camera;
  }

  /** A `target` or a `follow`: the name of what to go with, the names of
   *  several (their middle), or a point. */
  private stageTarget(value: Expression): StageValue {
    const raw = this.evaluator.evaluate(value);
    if (typeof raw === "string") {
      if (raw.trim() === "") throw new Error("`target` names nothing");
      return raw;
    }
    if (
      Array.isArray(raw) &&
      raw.length > 0 &&
      raw.every((each) => typeof each === "string")
    ) {
      if (raw.length > 8)
        throw new Error("`target` and `follow` name 8 things at most");
      if (raw.some((each) => (each as string).trim() === ""))
        throw new Error("`target` names nothing");
      return raw as string[];
    }
    return pad3(this.fieldNumbers("target", value, 3));
  }

  /** The fields of a `camera` or a `light`: each word as the channels it
   *  sets, the block's own lines (`statics`) apart from its `key` lines, and
   *  its `ease`. An `intensity` is read after a `color`, whose alpha it
   *  takes the place of. Throws what is wrong, with the line of its key. */
  private readStage(
    fields: readonly SceneField[],
    word: (
      name: string,
      value: Expression,
      keyed: boolean,
    ) => [string, StageValue][] | undefined,
    unused: (name: string) => void,
  ): StageRead {
    const statics = new Map<string, StageValue>();
    const keys: StageKeyDraft[] = [];
    let ease: StageEase | undefined;
    const lastly = (all: readonly SceneField[]): SceneField[] => [
      ...all.filter(({ name }) => name !== "intensity"),
      ...all.filter(({ name }) => name === "intensity"),
    ];
    for (const field of lastly(fields)) {
      const { name, value, key } = field;
      if (key) {
        try {
          const [time = 0] = this.fieldNumbers("key", value, 1);
          if (time < 0) throw new Error(`its time is 0 or more, not ${time}`);
          const set = new Map<string, StageValue>();
          for (const one of lastly(key.fields))
            for (const [channel, values] of word(one.name, one.value, true) ??
              [])
              set.set(channel, values);
          keys.push({
            time,
            ...(key.unit ? { unit: key.unit } : {}),
            cut: key.cut === true,
            line: key.line,
            set,
          });
        } catch (error) {
          throw new Error(
            `the \`key\` on line ${key.line}: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          );
        }
        if (keys.length > MAX_STAGE_KEYS)
          throw new Error(`it has more than ${MAX_STAGE_KEYS} \`key\` lines`);
      } else if (name === "ease") {
        const said =
          value.type === "string"
            ? value.value
            : String(this.evaluator.evaluate(value));
        ease = STAGE_EASES.find((one) => one === said);
        if (!ease)
          throw new Error(
            `\`ease\` is ${STAGE_EASES.join(", ")}, not \`${said}\``,
          );
      } else {
        const set = word(name, value, false);
        if (!set) unused(name);
        else for (const [channel, values] of set) statics.set(channel, values);
      }
    }
    const has = (channel: string): boolean =>
      statics.has(channel) || keys.some(({ set }) => set.has(channel));
    return {
      statics,
      keys,
      ease: ease ?? "linear",
      has,
      drop: (channel) => {
        statics.delete(channel);
        for (const { set } of keys) set.delete(channel);
      },
      get staged() {
        return (
          keys.length > 0 ||
          [...statics.values()].some(
            (value) =>
              typeof value === "string" || typeof value[0] === "string",
          )
        );
      },
    };
  }

  /** The `camera` and `light`s that move or follow something, made once the
   *  model is: their beats are the jingle's, and what they follow is in the
   *  model. One that cannot be made is skipped, as any camera or light is,
   *  with a warning that says why. */
  private finishStage(root: THREE.Group): void {
    const tempo = this.jingle?.draft.tempo ?? jingleDraft().tempo;
    const start = this.jingle?.draft.start ?? jingleDraft().start;
    const beat = 60 / tempo;
    const duration = animationOf(root)?.duration ?? 0;
    const found = new Map<string, THREE.Object3D | null>();
    const follow = (name: string): THREE.Object3D | null => {
      if (!found.has(name)) found.set(name, this.stagePart(root, name));
      return found.get(name) ?? null;
    };
    for (const { where, read, place } of this.stageDrafts) {
      const notes: string[] = [];
      const { statics, keys, ease } = read;
      // Seconds, in the order written.
      const times = keys.map(({ time, unit }) =>
        unit === "bar"
          ? start + time * STAGE_BAR_BEATS * beat
          : unit === "beat"
            ? start + time * beat
            : time,
      );
      const wrong = keys.findIndex(
        (key, index) =>
          index > 0 &&
          ((times[index] ?? 0) < (times[index - 1] ?? 0) ||
            ((times[index] ?? 0) === (times[index - 1] ?? 0) && !key.cut)),
      );
      if (wrong >= 0) {
        this.warn(
          `${where} was skipped: the \`key\` on line ${keys[wrong]?.line} is at ${readable(times[wrong] ?? 0)} s, not after the key before it (a key at the same time is a \`cut\`)`,
        );
        continue;
      }
      // What it follows: a part of the model, found by name; a `follow`
      // goes with where a dancer stands on the stage.
      const follows: string[] = [];
      const one = (name: string, ground: boolean): StagePoint | null => {
        const object = ground ? this.stageGround(root, name) : follow(name);
        if (!object) {
          const said = `\`${ground ? "follow" : "target"} "${name}"\` is not in the model — it is not followed (name a shape, an \`animate\`, a \`rig\` or a bone with \`name\`, and a bone in it as "lead/head")`;
          if (!notes.includes(said)) notes.push(said);
          return null;
        }
        if (!follows.includes(name)) follows.push(name);
        return object;
      };
      const part = (
        value: StageValue,
        ground: boolean,
      ): number[] | StagePoint | StagePoint[] | null => {
        if (typeof value === "string") return one(value, ground);
        if (typeof value[0] !== "string") return value as number[];
        const found = (value as string[])
          .map((name) => one(name, ground))
          .filter((each): each is StagePoint => each !== null);
        return found.length > 0 ? found : null;
      };
      const channels: Record<string, StageChannel> = {};
      const opens: string[] = [];
      const named = new Set([
        ...statics.keys(),
        ...keys.flatMap(({ set }) => [...set.keys()]),
      ]);
      for (const channel of named) {
        const keyed = keys.flatMap((key, index) => {
          const value = key.set.get(channel);
          return value === undefined
            ? []
            : [{ key, time: times[index] ?? 0, value }];
        });
        // The block's own line is where the channel is at 0 s: before its
        // first key, unless that key is at 0 s itself.
        const own = statics.get(channel);
        const first = keyed[0]?.time ?? Infinity;
        const initial = keyed[0]?.value;
        const sameValue =
          own === initial ||
          (Array.isArray(own) &&
            Array.isArray(initial) &&
            own.length === initial.length &&
            own.every((v, i) => v === initial[i]));
        if (
          own !== undefined &&
          first <= 0 &&
          !sameValue &&
          !(channel === "intensity" && read.implicitIntensity)
        )
          notes.push(
            `its own \`${STAGE_WORDS[channel] ?? channel}\` line is not used — it has a key of it at 0 s`,
          );
        const listed = [
          ...(own !== undefined && first > 0
            ? [{ time: 0, cut: false, value: own }]
            : []),
          ...keyed.map(({ key, time, value }) => ({
            time,
            cut: key.cut,
            value,
          })),
        ];
        const made: StageChannel = { times: [], cuts: [], values: [] };
        for (const [index, { time, cut, value }] of listed.entries()) {
          const resolved = part(value, channel === "follow");
          // (An empty value is a `fov` of 0 or less: the viewer's own.)
          if (
            resolved === null ||
            (Array.isArray(resolved) && resolved.length === 0)
          )
            continue;
          if (index === 0 && own !== undefined && first > 0)
            opens.push(channel);
          made.times.push(time);
          made.cuts.push(cut);
          made.values.push(resolved);
        }
        if (made.times.length > 0) channels[channel] = made;
      }
      const end = Math.max(0, ...times);
      if (keys.length > 0 && end > 0) {
        if (!(duration > 0))
          notes.push(
            "nothing in the model moves, so it stands as at 0 s — its keys play on the model's motion (an `animate`, a `rig`'s `clip` or `dance`)",
          );
        else if (end > duration + 1e-9)
          notes.push(
            `its last key, at ${readable(end)} s, is after the motion ends at ${readable(duration)} s, and the view goes round at ${readable(duration)} s`,
          );
      }
      if (notes.length > 0) this.warn(`${where}: ${notes.join("; ")}`);
      place({
        ease,
        ...channels,
        follows,
        opens,
        keys: keys.length,
        cutCount: keys.filter(({ cut }) => cut).length,
        end,
      });
    }
  }

  /** What a named `focus` and `rackFocus` follow, as a camera's `target`
   *  finds it. A name nothing has is an error: the lens would be set to
   *  nothing. */
  private finishFocus(root: THREE.Group): void {
    const fx = this.postprocess;
    if (!fx || (fx.focusOn === undefined && fx.rackOn === undefined)) return;
    const part = (field: string, name?: string): THREE.Object3D | undefined => {
      if (name === undefined) return undefined;
      const found = this.stagePart(root, name);
      if (!found)
        throw Error(
          `${this.postprocessWhere}: ${field} "${name}" is not in the model (name a shape, a group or an \`animate\` with \`name\`)`,
        );
      return found;
    };
    focusSubjects.set(fx, [
      part("focus", fx.focusOn),
      part("rackFocus", fx.rackOn),
    ]);
  }

  /** The part of the model a `target` names: an object of that name, or
   *  one inside another ("lead/head"). A skeleton or a rig is followed by its
   *  first bone (a rig's hips), which carries the body where it goes. */
  private stagePart(root: THREE.Object3D, name: string): THREE.Object3D | null {
    let found = root.getObjectByName(name);
    if (!found && name.includes("/")) {
      let inside: THREE.Object3D | undefined = root;
      for (const part of name.split("/")) {
        if (!inside) break;
        inside =
          (inside.userData[VRM_KEY]
            ? vrmBones(inside).get(part.trim())
            : undefined) ?? inside.getObjectByName(part.trim());
      }
      found = inside;
    }
    if (!found) return null;
    const skeleton = this.skeletons.find(({ object }) => object === found);
    return skeleton?.bones[0]?.object ?? this.vrmHips.get(found) ?? found;
  }

  /** What a camera's `follow` goes with: for a skeleton or a rig, where it
   *  stands on its ground, without the bounce of its dance (its `formation`
   *  path, or its hips at the height of its feet); for anything else, as a
   *  `target`. */
  private stageGround(root: THREE.Object3D, name: string): StagePoint | null {
    const part = this.stagePart(root, name);
    if (!part) return null;
    const skeleton = this.skeletons.find(
      ({ bones, object }) => bones[0]?.object === part && object !== part,
    )?.object;
    if (!skeleton) return part;
    const path = this.rigPaths.get(skeleton);
    if (path) {
      // (Its travels speed up and slow over a beat of its dance, as its
      // body does.)
      const beat =
        this.formation?.placed.find((dancer) => dancer.skeleton === skeleton)
          ?.beat ?? 0.5;
      const travels = travelsOf(path, beat);
      const mark: StageMark = {
        isStageMark: true,
        at(time, into) {
          const { x, z } = travelAt(path, travels, time);
          skeleton.updateWorldMatrix(true, false);
          return into.set(x, 0, z).applyMatrix4(skeleton.matrixWorld);
        },
      };
      return mark;
    }
    const ground = new THREE.Vector3();
    return {
      isStageMark: true,
      at(_time, into) {
        part.updateWorldMatrix(true, false);
        skeleton.updateWorldMatrix(true, false);
        into.setFromMatrixPosition(part.matrixWorld);
        ground.setFromMatrixPosition(skeleton.matrixWorld);
        into.y = ground.y;
        return into;
      },
    };
  }

  /** `name "lead"` of an `animate`, a `skeleton` or a `rig`, as a shape's
   *  is: read in the scope the block is written in. */
  private nameOf(group: THREE.Object3D, properties: ShapeProperties): void {
    if (properties.name !== undefined)
      group.name = String(this.evaluator.evaluate(properties.name));
  }

  /** True for a statement of the script itself (in no block, loop, condition
   *  or call) that no root-level `translate`, `rotate` or `scale` came
   *  before: where a `camera` and a `light` are read. Elsewhere their place
   *  would be the block's, which is not worked out here. */
  private atUntransformedRoot(): boolean {
    return (
      this.nodeDepth <= 1 &&
      this.currentTransform().matrix.equals(new THREE.Matrix4())
    );
  }

  /** `light { … }`: kept for the viewers (`ShapeScriptSceneInfo.lights`), and
   *  no part of the model. What is used of upstream's light:
   *
   *  - `color`, as any colour is written (numbers, a hex colour, a name, any
   *    of them with an alpha). White without one. Its alpha is how bright
   *    the light is: 1 without one.
   *  - `position x y z`, in the script's units.
   *  - `orientation roll yaw pitch`, in half-turns as every orientation is.
   *    The light shines down -Z before it is turned, as a camera looks.
   *  - `spread`, the whole angle of a spotlight's cone in half-turns, 0 to 1.
   *  - `penumbra`, how much of that cone the light fades over, 0 to 1.
   *
   *  And this package's own (`stage.ts`): `intensity` (the brightness, in
   *  place of the colour's alpha), `target` (a point, or the name of a part
   *  of the model to follow: a spotlight aimed at it), `key` lines of any of
   *  these at a time, and `ease`. Also `shadow true`, or a block of what the
   *  shadow map covers (`shadow { center … radius … size … }`, SHADOWS.md),
   *  and `falloff exponent [range]` of a point light or a spotlight.
   *
   *  Which of `position` and `orientation` (or `target`) it has says what
   *  kind it is (`ScriptLight`). Anything else is named in a
   *  warning, as
   *  are a `spread` or a `penumbra` on a light that is no spotlight, a light
   *  inside a block, a loop or a condition, or after a `translate`, `rotate`
   *  or `scale`, one whose values are not what the field takes, and a light
   *  that is not ambient after MAX_SCRIPT_LIGHTS of them. Like a camera, a
   *  light never stops the script (every one of them was skipped before
   *  lights were read) and never changes the model: its values are read in a
   *  scope and a random sequence of their own. */
  private handleLight(node: LightNode): void {
    const where =
      node.line === undefined ? "`light`" : `\`light\` (line ${node.line})`;
    const skip = (why: string): void =>
      this.warn(`${where} was skipped: ${why}`);
    if (node.unread !== undefined) return skip(node.unread);
    if (!this.atUntransformedRoot())
      return skip(
        "only a light at the root of the script (in no block, loop or condition), before any `translate`, `rotate` or `scale`, is used",
      );

    let area: [number, number] | undefined;
    let shadow = false;
    // (Set in `word`, which the compiler does not follow: hence the casts.)
    let frame = undefined as ScriptShadowMap | undefined;
    let resized = undefined as [number, number] | undefined;
    let falloff = undefined as { exponent: number; range?: number } | undefined;
    const unused: string[] = [];
    /** A light's word as the channels it sets. */
    const word = (
      name: string,
      value: Expression,
      keyed: boolean,
    ): [string, StageValue][] | undefined => {
      if (name === "area" && !keyed) {
        const [w = 0, h = 0] = this.fieldNumbers(name, value, 2);
        if (area || w <= 0 || h <= 0 || w > 10000 || h > 10000)
          throw Error("area requires positive width and height up to 10000");
        area = [w, h];
        return [];
      }
      if (
        name === "shadow" &&
        !keyed &&
        value.type === "identifier" &&
        (value.name === "true" || value.name === "false")
      ) {
        shadow = value.name === "true";
        return [];
      }
      if (name.startsWith("shadow.") && !keyed) {
        // (`shadow.` alone opens a block: the last one written is the one.)
        if (name === "shadow.") {
          shadow = true;
          frame = {};
          resized = undefined;
          return [];
        }
        frame ??= {};
        if (name === "shadow.center") {
          const center = tripleOf(this.fieldNumbers("center", value, 3));
          if (
            Object.values(center).some(
              (each) => Math.abs(each) > MAX_SHADOW_EXTENT,
            )
          )
            throw new Error(
              `a shadow's \`center\` is within ${MAX_SHADOW_EXTENT} of the origin`,
            );
          frame.center = center;
        } else if (name === "shadow.radius") {
          const [radius = 0] = this.fieldNumbers("radius", value, 1);
          if (radius < MIN_SHADOW_RADIUS || radius > MAX_SHADOW_EXTENT)
            throw new Error(
              `a shadow's \`radius\` is from ${MIN_SHADOW_RADIUS} to ${MAX_SHADOW_EXTENT}`,
            );
          frame.radius = radius;
        } else if (name === "shadow.size") {
          const [asked = 0] = this.fieldNumbers("size", value, 1);
          if (asked < 1)
            throw new Error("a shadow's `size` is its map's side in texels");
          const size = Math.min(
            Math.max(2 ** Math.round(Math.log2(asked)), MIN_SHADOW_SIZE),
            MAX_SHADOW_SIZE,
          );
          if (size !== asked) resized = [asked, size];
          frame.size = size;
        } else return undefined;
        return [];
      }
      if (name === "falloff" && !keyed) {
        const [exponent = 0, reach] = this.fieldNumbers(name, value, 2);
        if (exponent < 0 || exponent > MAX_LIGHT_FALLOFF)
          throw new Error(
            `\`falloff\` is an exponent from 0 to ${MAX_LIGHT_FALLOFF} (2 is the inverse square)`,
          );
        if (reach !== undefined && (reach <= 0 || reach > MAX_SHADOW_EXTENT))
          throw new Error(
            `a \`falloff\`'s range is above 0, up to ${MAX_SHADOW_EXTENT}`,
          );
        falloff = {
          exponent,
          ...(reach === undefined ? {} : { range: reach }),
        };
        return [];
      }
      if (name === "color" || name === "colour") {
        const [red, green, blue, alpha] = this.requireFiniteColor(
          rgbaOf(this.evaluator.evaluate(value)),
        );
        if ([red, green, blue, alpha].some((channel) => channel < 0))
          throw new Error(
            "`color` takes no negative value (its alpha is the light's brightness)",
          );
        return [
          ["color", [red, green, blue]],
          ["intensity", [alpha]],
        ];
      }
      if (name === "intensity") {
        const [intensity = 0] = this.fieldNumbers(name, value, 1);
        if (intensity < 0)
          throw new Error("`intensity` is 0 or more (1 is a light's own)");
        return [["intensity", [intensity]]];
      }
      if (name === "position")
        return [["position", pad3(this.fieldNumbers(name, value, 3))]];
      if (name === "orientation") {
        const { x, y, z } = new THREE.Vector3(0, 0, -1)
          .applyQuaternion(this.rotationOf(value))
          .normalize();
        return [["direction", [x, y, z]]];
      }
      if (name === "spread")
        return [["spread", [this.unitNumber(name, value) * 180]]];
      if (name === "penumbra")
        return [["penumbra", [this.unitNumber(name, value)]]];
      if (name === "target") return [["look", this.stageTarget(value)]];
      return undefined;
    };
    let read: StageRead;
    this.symbols.pushScope();
    this.symbols.reseed(0);
    try {
      read = this.readStage(node.fields, word, (name) => {
        if (!unused.includes(name)) unused.push(name);
      });
    } catch (error) {
      return skip(error instanceof Error ? error.message : String(error));
    } finally {
      this.symbols.popScope();
    }

    const notes: string[] = [];
    // RGB and hex colors both supply a default alpha of 1. Only report
    // overriding an intensity line or a non-default color alpha.
    read.implicitIntensity =
      read.statics.get("intensity")?.[0] === 1 &&
      !node.fields.some((field) => field.name === "intensity");
    const positioned = read.has("position");
    if (read.has("look") && !positioned) {
      notes.push(
        "its `target` is not used — a light aims at one from its `position`",
      );
      read.drop("look");
    }
    if (read.has("look") && read.has("direction")) {
      notes.push("its `orientation` is not used — it aims at its `target`");
      read.drop("direction");
    }
    const aimed = read.has("direction") || read.has("look");
    if (area && (!positioned || !aimed))
      return skip("area needs position and target or orientation");
    const kind: ScriptLight["kind"] = area
      ? "area"
      : positioned
        ? aimed
          ? "spot"
          : "point"
        : aimed
          ? "directional"
          : "ambient";
    if (
      kind !== "ambient" &&
      this.lights.filter((light) => light.kind !== "ambient").length >=
        MAX_SCRIPT_LIGHTS
    )
      return skip(
        `only the script's first ${MAX_SCRIPT_LIGHTS} lights that are not ambient are used`,
      );
    if (area && shadow) {
      notes.push(
        "area does not cast shadow maps, use a separate spotlight for cast shadows",
      );
      shadow = false;
    }
    if (shadow && kind === "ambient") {
      notes.push("an ambient light has no direction and cannot cast a shadow");
      shadow = false;
    }
    if (!shadow) frame = undefined;
    if (frame && kind !== "directional") {
      const framed = (["center", "radius"] as const).filter(
        (one) => frame?.[one] !== undefined,
      );
      if (framed.length > 0)
        notes.push(
          `its shadow's ${framed.map((one) => `\`${one}\``).join(" and ")} ${framed.length > 1 ? "are" : "is"} a directional light's (an \`orientation\` and no \`position\`) and ${framed.length > 1 ? "are" : "is"} not used`,
        );
      frame = frame.size === undefined ? {} : { size: frame.size };
    }
    if (frame?.size !== undefined && resized)
      notes.push(
        `its shadow's \`size\` ${resized[0]} was brought to ${resized[1]} (a power of two from ${MIN_SHADOW_SIZE} to ${MAX_SHADOW_SIZE})`,
      );
    if (falloff && kind !== "point" && kind !== "spot") {
      notes.push(
        "`falloff` is a point light's or a spotlight's (a light with a `position`) and is not used",
      );
      falloff = undefined;
    }
    const cone = (["spread", "penumbra"] as const).filter((one) =>
      read.has(one),
    );
    if (kind !== "spot" && cone.length > 0) {
      notes.push(
        `${cone.map((one) => `\`${one}\``).join(" and ")} ${cone.length > 1 ? "are" : "is"} a spotlight's (a light with both a \`position\` and an \`orientation\`) and ${cone.length > 1 ? "are" : "is"} not used`,
      );
      for (const one of cone) read.drop(one);
    }
    if (unused.length > 0)
      notes.push(
        `${unused.map((name) => `\`${name}\``).join(", ")} ${unused.length > 1 ? "are" : "is"} not used by this viewer`,
      );
    if (notes.length > 0) this.warn(`${where}: ${notes.join("; ")}`);

    const index = this.lights.length;
    const plain: ScriptLight = {
      ...(area ? { area } : {}),
      kind,
      color: [1, 1, 1],
      intensity: 1,
      ...(shadow ? { shadow } : {}),
      ...(frame && Object.keys(frame).length > 0 ? { shadowMap: frame } : {}),
      ...(falloff ? { falloff: falloff.exponent } : {}),
      ...(falloff?.range !== undefined ? { range: falloff.range } : {}),
    };
    if (read.staged) {
      this.lights.push(plain);
      this.stageDrafts.push({
        where,
        read,
        place: (stage) => {
          this.lights[index] = lightAt({ ...plain, stage }, 0);
        },
      });
      return;
    }
    // (Not staged: nothing in it is a name.)
    const statics = read.statics as ReadonlyMap<string, number[]>;
    const number = (channel: string): number | undefined => {
      const value = statics.get(channel);
      return Array.isArray(value) ? value[0] : undefined;
    };
    const color = statics.get("color");
    const position = statics.get("position");
    const direction = statics.get("direction");
    const look = statics.get("look");
    const spread = number("spread");
    const penumbra = number("penumbra");
    const at = Array.isArray(position) ? tripleOf(position) : undefined;
    const aim =
      at && Array.isArray(look)
        ? aimOf({ position: at, look: tripleOf(look) })
        : Array.isArray(direction)
          ? tripleOf(direction)
          : undefined;
    this.lights.push({
      ...plain,
      color: Array.isArray(color)
        ? [color[0] ?? 1, color[1] ?? 1, color[2] ?? 1]
        : [1, 1, 1],
      intensity: number("intensity") ?? 1,
      ...(at ? { position: at } : {}),
      ...(aim ? { direction: aim } : {}),
      ...(kind === "spot" && spread !== undefined ? { spread } : {}),
      ...(kind === "spot" && penumbra !== undefined ? { penumbra } : {}),
    });
  }

  /** `jingle { … }`: kept for the viewers (`ShapeScriptSceneInfo.jingle`), and
   *  no part of the model: its values are read in a scope and a random
   *  sequence of their own, as a camera's are. A mistake in one stops the
   *  script, so that it is corrected rather than heard. */
  private handleJingle(node: JingleNode): void {
    const where =
      node.line === undefined ? "`jingle`" : `\`jingle\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where}: ${why}`);
    if (this.nodeDepth > 1)
      throw refuse(
        "it goes at the root of the script, in no block, loop or condition",
      );
    if (this.jingle) throw refuse("a script has one");
    const draft = jingleDraft();
    this.symbols.pushScope();
    this.symbols.reseed(0);
    try {
      for (const { name, value } of node.fields) {
        if (name === "tempo") {
          const [tempo = 0] = this.fieldNumbers(name, value, 1);
          if (tempo < 20 || tempo > 400)
            throw new Error("`tempo` is beats a minute, from 20 to 400");
          draft.tempo = tempo;
        } else if (name === "start") {
          const [start = 0] = this.fieldNumbers(name, value, 1);
          if (start < 0)
            throw new Error("`start` is seconds into the motion, 0 or more");
          draft.start = start;
        } else if (name === "reverb") {
          const said: unknown = this.evaluator.evaluate(value);
          const reverb = JINGLE_REVERBS.find((each) => each === said);
          if (!reverb)
            throw new Error(
              `\`reverb\` is ${JINGLE_REVERBS.map((each) => `"${each}"`).join(", ")}`,
            );
          draft.reverb = reverb;
        } else if (Object.hasOwn(JINGLE_INSTRUMENTS, name)) {
          const said: unknown = this.evaluator.evaluate(value);
          const [melody, volume = 0.8, ...rest] = Array.isArray(said)
            ? (said as unknown[])
            : [said];
          if (
            typeof melody !== "string" ||
            typeof volume !== "number" ||
            !(volume > 0 && volume <= 1) ||
            rest.length > 0
          )
            throw new Error(
              `\`${name}\` takes its melody in quotes, then how loud it is, above 0 and up to 1: ${name} "C5 E5 G5:2" 0.6`,
            );
          draft.parts.push({ instrument: name, melody, volume });
        } else
          throw new Error(
            `it has no \`${name}\`: it takes tempo, start, reverb and lines of notes for ${Object.keys(JINGLE_INSTRUMENTS).join(", ")}`,
          );
      }
    } catch (error) {
      throw refuse(error instanceof Error ? error.message : String(error));
    } finally {
      this.symbols.popScope();
    }
    const [early] = this.unbeaten;
    if (early !== undefined && (draft.tempo !== 120 || draft.start !== 0))
      throw refuse(
        `it comes after ${early}, which dances to its beat: write the \`jingle\` above the rigs that dance to it`,
      );
    this.jingle = { draft, where };
  }

  /** `formation { … }`: where each named dancer stands at a time, read here
   *  and used by each `rig` it names (`convertRig`), so it goes above them.
   *  A mistake in one stops the script, as a jingle's does. */
  private handleFormation(node: FormationNode): void {
    const where = `\`formation\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where}: ${why}`);
    if (this.nodeDepth > 1)
      throw refuse(
        "it goes at the root of the script, in no block, loop or condition",
      );
    if (this.formation) throw refuse("a script has one");
    const faceOf = (said: string, line: number): FormationFace => {
      const face = FORMATION_FACES.find((each) => each === said);
      if (!face)
        throw refuse(
          `\`face\` is ${FORMATION_FACES.join(" or ")}, not \`${said}\` (line ${line})`,
        );
      return face;
    };
    const face = node.face ? faceOf(node.face.value, node.face.line) : "front";
    const dancers = new Map<string, FormationDraftMark[]>();
    this.symbols.pushScope();
    try {
      for (const mark of node.marks) {
        const said = (why: string): Error =>
          refuse(`the \`at\` on line ${mark.line} ${why}`);
        const time = this.evaluator.evaluateToNumber(mark.time);
        if (!(time >= 0) || !Number.isFinite(time))
          throw said(`is at ${readable(time)}, and a time is 0 or more`);
        const name = this.evaluator.evaluate(mark.name);
        if (typeof name !== "string" || name.trim() === "")
          throw said("needs the dancer's name in quotes, as its `rig` has it");
        const numbers = mark.place.flatMap((value) => {
          const raw: unknown = this.evaluator.evaluate(value);
          return Array.isArray(raw) ? raw : [raw];
        });
        if (
          numbers.length !== 3 ||
          numbers.some(
            (each) => typeof each !== "number" || !Number.isFinite(each),
          )
        )
          throw said("needs where the dancer stands as three numbers, `x y z`");
        if (this.rigNames.has(name))
          throw said(
            `places "${name}", a \`rig\` written above it: write the \`formation\` above the rigs it places`,
          );
        const list = dancers.get(name) ?? [];
        if (list.length >= MAX_FORMATION_MARKS)
          throw said(
            `is "${name}"'s mark past the most, ${MAX_FORMATION_MARKS}`,
          );
        list.push({
          time,
          ...(mark.unit ? { unit: mark.unit } : {}),
          place: numbers as [number, number, number],
          face: mark.face ? faceOf(mark.face, mark.line) : face,
          line: mark.line,
        });
        dancers.set(name, list);
        if (dancers.size > MAX_FORMATION_DANCERS)
          throw said(`places a dancer past the most, ${MAX_FORMATION_DANCERS}`);
      }
    } finally {
      this.symbols.popScope();
    }
    if (dancers.size === 0)
      throw refuse(
        'it has no marks: write an `at` line a mark, as `at bar 2 "lead" -1 0 0.5`',
      );
    this.formation = {
      where,
      ...(node.line === undefined ? {} : { line: node.line }),
      dancers,
      placed: [],
    };
  }

  /** `dialogue { … }`: what each named character says and when, read here
   *  and used by each `rig` it names (`animeFace`), so it goes above them.
   *  A line's `audio` is decoded here, its size checked first. A mistake in
   *  one stops the script, as a formation's does. */
  private handleDialogue(node: DialogueNode): void {
    const where = `\`dialogue\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where}: ${why}`);
    if (this.nodeDepth > 1)
      throw refuse(
        "it goes at the root of the script, in no block, loop or condition",
      );
    if (this.dialogue) throw refuse("a script has one");
    const speech = node.speech?.value ?? "none";
    if (speech !== "device" && speech !== "none")
      throw refuse(
        `\`speech\` is \`device\` (the device's own voice, where it has one) or \`none\`, not \`${speech}\` (line ${node.speech?.line})`,
      );
    if (node.lines.length === 0)
      throw refuse(
        'it has no lines: write a `line` line each thing said, as `line "lead" at bar 2 "Hello!"`',
      );
    if (node.lines.length > MAX_DIALOGUE_LINES)
      throw new ShapeScriptLimitError(
        `${where} has more than ${MAX_DIALOGUE_LINES} lines`,
      );
    const drafts: DialogueDraft[] = [];
    let duck = DEFAULT_DUCK;
    let heard = 0;
    this.symbols.pushScope();
    try {
      if (node.duck) {
        duck = this.evaluator.evaluateToNumber(node.duck.value);
        if (!(duck >= 0 && duck <= 1))
          throw refuse(
            `\`duck\` (line ${node.duck.line}) is the music's level while a line is said, from 0 to 1, not ${readable(duck)}`,
          );
      }
      for (const entry of node.lines) {
        const said = (why: string): Error =>
          refuse(`the \`line\` on line ${entry.line} ${why}`);
        const text = (value: unknown, what: string): string => {
          if (typeof value !== "string" || value.trim() === "")
            throw said(`needs its ${what} in quotes`);
          if (value.length > MAX_LINE_TEXT)
            throw said(
              `has a ${what} of ${value.length} characters, past the most, ${MAX_LINE_TEXT}`,
            );
          return value.trim();
        };
        const speaker = this.evaluator.evaluate(entry.speaker);
        if (typeof speaker !== "string" || speaker.trim() === "")
          throw said("needs who says it in quotes, as its `rig`'s `name`");
        if (this.vrmNames.has(speaker))
          throw said(
            `is said by "${speaker}", a \`vrm\` written above it: write the \`dialogue\` above the VRMs that say its lines`,
          );
        if (this.rigNames.has(speaker))
          throw said(
            `is said by "${speaker}", a \`rig\` written above it: write the \`dialogue\` above the rigs that say its lines`,
          );
        const time = this.evaluator.evaluateToNumber(entry.time);
        if (!(time >= 0) || !Number.isFinite(time))
          throw said(`is at ${readable(time)}, and a time is 0 or more`);
        const words = text(this.evaluator.evaluate(entry.text), "words");
        const reading =
          entry.reading === undefined
            ? undefined
            : text(this.evaluator.evaluate(entry.reading), "`reading`");
        const vowels =
          entry.vowels === undefined
            ? undefined
            : text(this.evaluator.evaluate(entry.vowels), "`vowels`");
        if (reading !== undefined && vowels !== undefined)
          throw said(
            "has a `reading` and `vowels`: one of them says its mouth",
          );
        let cues: LipCue[];
        let unread = 0;
        try {
          if (vowels !== undefined) cues = vowelCues(vowels);
          else ({ cues, unread } = lipCues(reading ?? words));
        } catch (error) {
          throw said(error instanceof Error ? error.message : String(error));
        }
        let yomi: YomiPlan | undefined;
        if (
          entry.yomi !== undefined ||
          entry.ids !== undefined ||
          entry.steps !== undefined
        ) {
          if (
            entry.yomi === undefined ||
            (entry.ids === undefined) !== (entry.steps === undefined)
          )
            throw said(
              "needs `yomi` and either both or neither of `ids` and `steps`",
            );
          if (entry.audio !== undefined)
            throw said("has `audio` and `yomi`: one of them is its sound");
          if (speech === "device")
            throw said(
              "has `yomi` in a `speech device` dialogue: take `speech device` out",
            );
          if (entry.length !== undefined)
            throw said(
              "has `for` and `yomi`: a planned line lasts as long as its sound",
            );
          try {
            const ys = this.evaluator.evaluate(entry.yomi);
            yomi = validateYomiPlan(
              entry.ids === undefined || entry.steps === undefined
                ? { version: 2, ys }
                : {
                    version: 1,
                    ys,
                    ids: yomiNumbers(this.evaluator.evaluate(entry.ids), "ids"),
                    steps: yomiNumbers(
                      this.evaluator.evaluate(entry.steps),
                      "steps",
                    ),
                  },
            );
          } catch (error) {
            throw said(error instanceof Error ? error.message : String(error));
          }
        }
        if (cues.length === 0 && entry.audio === undefined)
          throw said(
            "has nothing to say aloud: give it words, a `reading` in kana, or `vowels`",
          );
        let lang: DialogueLang = textLang(reading ?? words);
        if (entry.lang !== undefined) {
          if (entry.lang !== "ja" && entry.lang !== "en")
            throw said(`has \`lang ${entry.lang}\`: it is \`ja\` or \`en\``);
          lang = entry.lang;
        }
        let audio: Uint8Array | undefined;
        if (entry.audio !== undefined) {
          const raw = this.evaluator.evaluate(entry.audio);
          if (typeof raw !== "string")
            throw said(
              `needs its \`audio\` in quotes: ${LINE_AUDIO_RATE} Hz mono µ-law, in base64`,
            );
          try {
            audio = decodeLineAudio(raw);
          } catch (error) {
            throw said(error instanceof Error ? error.message : String(error));
          }
        }
        if (entry.voice !== undefined) {
          const preset = this.evaluator.evaluate(entry.voice);
          if (yomi?.version !== 2 || !isJapaneseVoice(preset))
            throw said(
              'voice requires untimed yomi and "saya", "aya", "akane", "tsubaki" or "eri"',
            );
          yomi.preset = preset;
        }
        if (yomi) {
          const preset = yomi.preset ?? this.options.voiceForSpeaker?.(speaker);
          if (preset) yomi = { ...yomi, preset };
          audio = this.options.yomiAudio?.get(yomiPlanKey(yomi));
        }
        // Reader plans acquire their duration when the viewer rebuilds with audio.
        heard +=
          (yomi && yomiPlanSeconds(yomi)) ??
          (audio?.length ?? 0) / LINE_AUDIO_RATE;
        if (heard > MAX_DIALOGUE_AUDIO_SECONDS)
          throw new ShapeScriptLimitError(
            `${where}: its lines' sound comes to more than ${MAX_DIALOGUE_AUDIO_SECONDS} s (line ${entry.line})`,
          );
        let length: number | undefined;
        if (entry.length !== undefined) {
          if (audio)
            throw said(
              "has `for` and `audio`: a recorded line lasts as long as its sound",
            );
          length = this.evaluator.evaluateToNumber(entry.length);
          if (!(length >= 0.2 && length <= MAX_LINE_SECONDS))
            throw said(
              `has \`for ${readable(length)}\`: a line lasts from 0.2 to ${MAX_LINE_SECONDS} seconds`,
            );
        }
        // Where its recording is heard from, and how loud over its time:
        // of a line's own `audio` only, which is the one sound placed here.
        let sound: LineSoundInfo | undefined;
        let volume: LineVolume | undefined;
        if (
          entry.sound !== undefined ||
          entry.near !== undefined ||
          entry.far !== undefined ||
          entry.volume !== undefined
        ) {
          if (entry.audio === undefined)
            throw said(
              "has `sound at`, `near`, `far` or `volume` and no `audio`: they place and level a line's own recording",
            );
          if (entry.sound === undefined) {
            if (entry.near !== undefined || entry.far !== undefined)
              throw said(
                'has `near` or `far` and no `sound at "name"`: they are the distances of a placed line',
              );
          } else {
            const at = this.evaluator.evaluate(entry.sound);
            if (typeof at !== "string" || at.trim() === "")
              throw said(
                'needs the name of a part of the model after `sound at`, in quotes: `sound at "lead/head"`',
              );
            const near =
              entry.near === undefined
                ? DEFAULT_SOUND_NEAR
                : this.evaluator.evaluateToNumber(entry.near);
            if (!(near >= MIN_SOUND_NEAR && near <= MAX_SOUND_DISTANCE))
              throw said(
                `has \`near ${readable(near)}\`: the distance it is at its own level within is from ${MIN_SOUND_NEAR} to ${MAX_SOUND_DISTANCE}`,
              );
            const far =
              entry.far === undefined
                ? undefined
                : this.evaluator.evaluateToNumber(entry.far);
            if (far !== undefined && !(far > near && far <= MAX_SOUND_DISTANCE))
              throw said(
                `has \`far ${readable(far)}\`: the distance it gets no quieter past is more than its \`near\` (${readable(near)}), up to ${MAX_SOUND_DISTANCE}`,
              );
            sound = {
              at: at.trim(),
              near,
              ...(far === undefined ? {} : { far }),
            };
          }
          if (entry.volume !== undefined) {
            try {
              volume = volumeKeys(
                entry.volume.map((each) =>
                  this.evaluator.evaluateToNumber(each),
                ),
              );
            } catch (error) {
              throw said(
                error instanceof Error ? error.message : String(error),
              );
            }
          }
        }
        drafts.push({
          line: entry.line,
          speaker,
          time,
          ...(entry.unit ? { unit: entry.unit } : {}),
          ...(length === undefined ? {} : { length }),
          text: words,
          lang,
          cues,
          lips:
            vowels !== undefined
              ? "vowels"
              : reading !== undefined
                ? "reading"
                : "text",
          unread: reading === undefined && vowels === undefined ? unread : 0,
          ...(audio ? { audio } : {}),
          ...(yomi ? { yomi } : {}),
          ...(sound ? { sound } : {}),
          ...(volume ? { volume } : {}),
        });
      }
    } finally {
      this.symbols.popScope();
    }
    this.dialogue = {
      where,
      ...(node.line === undefined ? {} : { line: node.line }),
      speech,
      duck,
      drafts,
      speakers: new Map(),
    };
  }

  /** The dialogue's lines in seconds, each with its mouth keys, worked out
   *  the first time they are asked for (on the jingle's beat, as a face's
   *  keys are). A speaker's line that runs into its next is cut there. */
  private dialogueLines(): DialogueLine[] {
    const dialogue = this.dialogue;
    if (!dialogue) return [];
    if (dialogue.lines) return dialogue.lines;
    const lines = dialogue.drafts
      .map((draft): DialogueLine => {
        const start = this.stageSeconds(draft.time, draft.unit);
        // Use the reading until the browser has timed a reader plan.
        const said =
          (draft.yomi && yomiPlanSeconds(draft.yomi)) ??
          (draft.audio
            ? draft.audio.length / LINE_AUDIO_RATE
            : (draft.length ??
              Math.min(
                MAX_LINE_SECONDS,
                Math.max(0.4, cueSeconds(draft.cues)),
              )));
        return { ...draft, start, end: start + said, keys: [] };
      })
      .sort((a, b) => a.start - b.start || a.line - b.line);
    for (const line of lines) {
      const next = lines.find(
        (other) =>
          other !== line &&
          other.speaker === line.speaker &&
          other.start >= line.start &&
          other.line !== line.line &&
          other.start < line.end,
      );
      if (next) {
        this.warn(
          `${dialogue.where}: "${line.speaker}"'s line on line ${line.line} lasts until ${readable(line.end)} s, after their next begins (line ${next.line}, at ${readable(next.start)} s): it is cut there`,
        );
        line.end = Math.max(line.start + 0.05, next.start);
      }
      line.keys = line.audio
        ? audioKeys(line.audio, line.start, line.cues).filter(
            (key) => key.time < line.end - 1e-9,
          )
        : cueKeys(line.cues, line.start, line.end);
    }
    dialogue.lines = lines;
    return lines;
  }

  /** What the dialogue came to, once the model's motion is known: lines past
   *  its end are said to be so, a speaker that is no rig or has no face is
   *  told of, and the lines are kept for the viewers. */
  private finishDialogue(root: THREE.Group): void {
    const dialogue = this.dialogue;
    if (!dialogue) return;
    const { where, speakers } = dialogue;
    const lines = this.dialogueLines();
    const duration = animationOf(root)?.duration ?? 0;
    if (!(duration > 0))
      return this.warn(
        `${where} is not played: its lines go with the model's motion, and nothing in this model moves — give a speaker a \`rig anime\`, whose face moves by itself`,
      );
    const told = new Set<string>();
    const kept: DialogueLineInfo[] = [];
    for (const line of lines) {
      const speaker = speakers.get(line.speaker);
      if (!speaker && !told.has(line.speaker)) {
        told.add(line.speaker);
        this.warn(
          `${where}: "${line.speaker}" (line ${line.line}) is the name of no \`rig\` below it: its lines are captions${line.audio || line.yomi || dialogue.speech === "device" ? " and sound" : ""}, with no mouth to move`,
        );
      } else if (
        speaker &&
        !speaker.face &&
        !speaker.vrm && // (its own warnings say what it has not)
        !told.has(line.speaker)
      ) {
        told.add(line.speaker);
        this.warn(
          `${where}: "${line.speaker}" (line ${line.line}) is a \`rig\` with no face (only \`rig anime\` has one): its lines move no mouth`,
        );
      }
      if (line.unread > 0)
        this.warn(
          `${where}: the \`line\` on line ${line.line} has ${line.unread} kanji, whose reading is not known here, and its mouth is guessed: give it a \`reading\` in kana`,
        );
      if (line.start >= duration - 1e-9) {
        this.warn(
          `${where}: the \`line\` on line ${line.line} is at ${readable(line.start)} s, after the motion ends at ${readable(duration)} s, and is never said`,
        );
        continue;
      }
      let end = line.end;
      if (end > duration + 1e-9) {
        this.warn(
          `${where}: the \`line\` on line ${line.line} lasts until ${readable(end)} s, past the motion's end at ${readable(duration)} s: it is cut there`,
        );
        end = duration;
      }
      const info: DialogueLineInfo = {
        speaker: line.speaker,
        line: line.line,
        start: line.start,
        end,
        text: line.text,
        lang: line.lang,
        voice: line.yomi
          ? "yomi"
          : line.audio
            ? "recorded"
            : dialogue.speech === "device"
              ? "device"
              : "captions",
        lips: speaker?.face ? (line.audio ? "audio" : line.lips) : "none",
        mouths: speaker?.face
          ? line.keys.filter((key) => key.time < end - 1e-9).length
          : 0,
      };
      if (line.audio) keepLineAudio(info, line.audio);
      if (line.yomi) keepLineYomi(info, line.yomi);
      if (line.volume) info.volume = line.volume;
      if (line.sound) {
        // The part it is heard from, found by name as a camera's `target`
        // is, and followed as the model moves.
        const part = this.stagePart(root, line.sound.at);
        if (part) {
          info.sound = line.sound;
          keepLinePlace(info, linePlaceReader(root, part, info));
        } else
          this.warn(
            `${where}: the \`line\` on line ${line.line} has \`sound at "${line.sound.at}"\`, which is not in the model — it is heard in the middle (name a shape, an \`animate\`, a \`rig\` or a bone with \`name\`, and a bone in it as "lead/head")`,
          );
      }
      kept.push(info);
    }
    if (kept.length === 0) return;
    scriptDialogues.set(root, {
      ...(dialogue.line === undefined ? {} : { line: dialogue.line }),
      lines: kept,
      duck: dialogue.duck,
      speech: dialogue.speech,
    });
  }

  private compoundEnd = 0;
  private readonly compoundSettings = new WeakMap<
    NonNullable<ParticlesNode["instance"]>,
    { offset: number[]; delay: number; window?: EffectWindow }
  >();

  private effectSettings(instance: ParticlesLine[]) {
    let settings = this.compoundSettings.get(instance);
    if (!settings) {
      settings = { offset: [0, 0, 0], delay: 0 };
      let start = 0,
        duration: number | undefined;
      for (const line of instance) {
        if (line.name === "onimpact") {
          const hit = this.evaluator.impact?.(
            "onimpact",
            line.values.map((v) => this.evaluator.evaluate(v)),
          );
          if (
            !Array.isArray(hit) ||
            hit.length !== 4 ||
            !hit.every(Number.isFinite) ||
            hit.slice(1).some((v) => Math.abs(v) > 10000)
          )
            throw Error("Invalid effect onImpact at line " + line.line);
          start = hit[0] ?? 0;
          settings.offset = hit.slice(1);
          continue;
        }
        const values = line.values.flatMap((v) =>
          this.evaluator.evaluate(v),
        ) as number[];
        const shift = line.name === "position";
        if (
          values.length !== (shift ? 3 : 1) ||
          values.some(
            (v) =>
              !Number.isFinite(v) ||
              (shift ? Math.abs(v) > 10000 : v < 0 || v > 100000),
          )
        )
          throw Error("invalid effect " + line.name + " at line " + line.line);
        if (shift) settings.offset = values;
        else if (line.name === "start") start = values[0] ?? 0;
        else if (line.name === "duration") duration = values[0];
        else settings.delay = values[0] ?? 0;
      }
      if (duration !== undefined) {
        if (duration <= 0 || start + duration > 100000)
          throw Error(
            "Effect duration must be positive and end by 100000 seconds",
          );
        settings.window = { start, end: start + duration };
        this.compoundEnd = Math.max(this.compoundEnd, settings.window.end);
      }
      this.compoundSettings.set(instance, settings);
    }
    const offset = settings.offset;
    const translate = (v: number, i: number) => {
      const result = v + (offset[i] ?? 0);
      if (Math.abs(result) > 10000)
        throw Error("translated position exceeds 10000");
      return result;
    };
    return { delay: settings.delay, translate, window: settings.window };
  }

  // All components share one evaluated invocation (including random offsets).
  // Only the local clock varies between phases.
  private effectWindow(instance: ParticlesLine[], phase?: EffectWindow) {
    const outer = this.effectSettings(instance).window;
    if (!phase) return outer;
    const origin = outer?.start ?? 0;
    const start = origin + phase.start;
    const end = origin + phase.end;
    if (
      end > 100000 ||
      (outer && (end > outer.end + 1e-9 || start >= outer.end)) ||
      !(end > start)
    )
      throw Error("Effect phase exceeds the instance duration or timeline");
    return { start, end: Math.min(end, outer?.end ?? end) };
  }

  private effectPosition(
    instance: ParticlesLine[],
    position?: Expression | [number, number, number],
  ): Expression {
    const { translate } = this.effectSettings(instance);
    const xyz = Array.isArray(position)
      ? position
      : position
        ? this.fieldNumbers("position", position, 3)
        : [0, 0, 0];
    if (xyz.length !== 3)
      throw Error("An effect component needs position X Y Z");
    return {
      type: "tuple",
      elements: xyz.map((v, i) => ({ type: "number", value: translate(v, i) })),
    };
  }

  /** A `particles` block, its numbers read where it is written: what it
   *  does not say is its kind's (`PARTICLE_DEFAULTS`). Its bursts are put in
   *  seconds at the end (`finishParticles`). */
  private readParticles(
    node: ParticlesNode,
  ): (typeof this.particleDrafts)[number] {
    const where = `\`particles\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where}: ${why}`);
    const kind = PARTICLE_KINDS.find((each) => each === node.kind) as
      ParticleKind | undefined;
    if (!kind)
      throw refuse(
        `its kind is ${PARTICLE_KINDS.join(" or ")}, not \`${node.kind}\` — \`particles confetti {\``,
      );
    const draft: Omit<ParticlesDraft, "bursts"> = {
      ...PARTICLE_DEFAULTS[kind],
      kind,
      ...(node.line === undefined ? {} : { line: node.line }),
    };
    const glow = kind === "glow" || kind === "trail";
    if (kind === "stars") delete draft.floor;
    const bursts: (typeof this.particleDrafts)[number]["bursts"] = [];
    const colors: [number, number, number][] = [];
    const seen = new Set<string>();
    this.symbols.pushScope();
    try {
      for (const line of node.lines) {
        const { name, values } = line;
        const said = (why: string): Error =>
          refuse(`its \`${name}\` (line ${line.line}) ${why}`);
        if (name !== "burst" && name !== "color") {
          if (seen.has(name)) throw said("is a second one: it takes one");
          seen.add(name);
        }
        const numbers = (): number[] =>
          values.flatMap((value) => {
            const raw: unknown = this.evaluator.evaluate(value);
            const all = Array.isArray(raw) ? raw : [raw];
            for (const each of all)
              if (typeof each !== "number" || !Number.isFinite(each))
                throw said("needs numbers");
            return all as number[];
          });
        const one = (least: number, most: number, whole = false): number => {
          const [value, ...rest] = numbers();
          if (
            value === undefined ||
            rest.length > 0 ||
            !(value >= least && value <= most) ||
            (whole && !Number.isInteger(value))
          )
            throw said(
              `needs ${whole ? "a whole number" : "a number"} from ${least} to ${most}`,
            );
          return value;
        };
        const three = (most: number): [number, number, number] => {
          const all = numbers();
          if (all.length !== 3 || all.some((each) => Math.abs(each) > most))
            throw said(`needs three numbers, \`x y z\`, each within ${most}`);
          return all as [number, number, number];
        };
        if (glow && (name === "scale" || name === "brightness")) {
          const [min, max, ...extra] = numbers();
          const low = name === "scale" ? 0.001 : 0;
          const high = name === "scale" ? 100 : 64;
          if (
            min === undefined ||
            min < low ||
            min > high ||
            extra.length ||
            (max !== undefined && (max < min || max > high))
          )
            throw said(
              "needs a value or an increasing range within " +
                low +
                " to " +
                high,
            );
          if (name === "scale") {
            draft.scale = min;
            if (max !== undefined) draft.maxScale = max;
          } else draft.brightness = [min, max ?? min];
        } else if (
          kind === "glow" &&
          (name === "bakedshadow" || name === "morphshadow")
        ) {
          const [x, y, z, strength, ...rest] = numbers();
          if (name === "morphshadow") {
            const samples = rest.shift() ?? 4;
            if (
              rest.length ||
              !Number.isInteger(samples) ||
              samples < 2 ||
              samples > 8
            )
              throw said(
                "takes an optional integer sample count from 2 to 8 after strength",
              );
            draft.morphShadowSamples = samples;
          }
          if (
            x === undefined ||
            y === undefined ||
            z === undefined ||
            strength === undefined ||
            rest.length ||
            !(strength >= 0 && strength <= 64) ||
            !(Math.hypot(x, y, z) >= 1e-6 && Math.hypot(x, y, z) <= 10000)
          )
            throw said(
              "needs a nonzero direction toward the light (length 0.000001..10000) and strength 0..64",
            );
          draft[name === "morphshadow" ? "morphShadow" : "bakedShadow"] = [
            x,
            y,
            z,
            strength,
          ];
        } else if (glow && name === "curlflow") {
          const [strength, frequency, speed, ...extra] = numbers();
          if (
            strength === undefined ||
            strength < 0 ||
            strength > 100 ||
            frequency === undefined ||
            frequency <= 0 ||
            frequency > 1000 ||
            speed === undefined ||
            Math.abs(speed) > 100 ||
            extra.length
          )
            throw said(
              "needs strength 0..100, frequency (0..1000] and drift -100..100",
            );
          draft.curlFlow = [strength, frequency, speed];
        } else if (glow && name === "noise") {
          const [amount, frequency = 1, speed = 0, ...extra] = numbers();
          if (
            amount === undefined ||
            amount < 0 ||
            amount > 100 ||
            frequency <= 0 ||
            frequency > 1000 ||
            Math.abs(speed) > 100 ||
            extra.length
          )
            throw said(
              "needs amplitude 0..100, optional frequency (0..1000] and drift -100..100",
            );
          draft.noise = [amount, frequency, speed];
        } else if (kind === "glow" && name === "morphsurface") {
          const [target, weight, ...extra] = values;
          if (
            target?.type !== "string" ||
            !target.value.trim() ||
            !weight ||
            extra.length
          )
            throw said("needs a quoted target name and a blend weight");
          particleFormula([weight], 1);
          draft.morphSurface = { target: target.value, weight };
        } else if (glow && name === "morph") {
          particleFormula(values, 4);
          draft.morph = values;
        } else if (glow && name === "motion") {
          particleFormula(values);
          draft.formula = values;
        } else if (glow && (name === "follow" || name === "surface")) {
          const text = values[0];
          if (
            values.length !== 1 ||
            text?.type !== "string" ||
            !text.value.trim()
          )
            throw said("needs a quoted object name");
          draft[name] = text.value;
        } else if (glow && (name === "emitter" || name === "blend")) {
          const arg = values[0];
          const value =
            values.length === 1 && arg?.type === "identifier" ? arg.name : "";
          if (name === "blend") {
            if (value !== "normal" && value !== "additive")
              throw said("needs normal or additive");
            draft.blend = value;
          } else {
            if (value !== "box" && value !== "disk" && value !== "sphere")
              throw said("needs box, disk or sphere");
            draft.emitter = value;
          }
        } else if (glow && name === "radius") draft.radius = one(0, 10000);
        else if (glow && name === "vortex") draft.vortex = one(-1000, 1000);
        else if (glow && name === "attraction")
          draft.attraction = one(-100, 100);
        else if (glow && name === "fade") draft.fade = one(0, 1);
        else if (glow && name === "rate") draft.rate = one(1, MAX_GLOW);
        else if (glow && (name === "spin" || name === "floor"))
          throw said("is only for solid particles");
        else if (name === "burst") {
          if (bursts.length >= MAX_PARTICLE_BURSTS)
            throw said(`is past the most, ${MAX_PARTICLE_BURSTS} a block`);
          bursts.push({
            time: one(0, 100_000),
            ...(line.unit ? { unit: line.unit } : {}),
            line: line.line,
          });
        } else if (name === "color") {
          const [r = 0, g = 0, b = 0] = this.evaluateRGBA(
            values.length === 1
              ? (values[0] as Expression)
              : { type: "tuple", elements: values },
          );
          if (colors.length >= 16) throw said("is past the most, 16 colours");
          colors.push([r, g, b]);
        } else if (name === "seed") draft.seed = one(0, 2 ** 31, true);
        else if (name === "count")
          draft.count = one(1, glow ? MAX_GLOW : MAX_PARTICLES, true);
        else if (name === "position") draft.position = three(10_000);
        else if (name === "forcefield" || name === "forcefield3d") {
          if (seen.has("forcefield") && seen.has("forcefield3d"))
            throw said("use either forceField or forceField3D");
          const [x, y, z, radius, pull, spin, ...rest] = numbers();
          if (
            x === undefined ||
            y === undefined ||
            z === undefined ||
            Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 10000 ||
            radius === undefined ||
            radius < 0.001 ||
            radius > 10000 ||
            pull === undefined ||
            Math.abs(pull) > 100 ||
            spin === undefined ||
            Math.abs(spin) > 1000 ||
            rest.length
          )
            throw said(
              "needs x y z (±10000), radius .001..10000, pull ±100 and spin ±1000",
            );
          if (pull || spin)
            draft.forceField = {
              x,
              y,
              z,
              radius,
              pull,
              spin,
              spatial: name === "forcefield3d",
            };
        } else if (name === "area") draft.area = three(10_000);
        else if (name === "velocity") draft.velocity = three(1_000);
        else if (name === "wind") draft.wind = three(1_000);
        else if (name === "speed") draft.speed = one(0, 1_000);
        else if (name === "gravity") draft.gravity = one(-1_000, 1_000);
        else if (name === "drag") draft.drag = one(0.1, 20);
        else if (name === "spin") draft.spin = one(0, 20);
        else if (name === "life") draft.life = one(0.05, 60);
        else if (name === "scale") draft.scale = one(0.001, 100);
        else if (name === "floor") draft.floor = one(-10_000, 10_000);
        else
          throw said(
            glow
              ? "is not a glow or trail option. Use rate or burst and count, seed, position, emitter, radius, area, surface, follow, motion position, morph, morphSurface (glow), velocity, speed, gravity, wind, drag, vortex, attraction, bakedShadow or morphShadow (glow bursts), curlFlow, forceField, forceField3D, life, scale, brightness, noise, fade, blend or color"
              : "is not a line of it: it takes burst, count, seed, position, area, velocity, speed, gravity, wind, drag, spin, forceField, forceField3D, life, scale, floor and color",
          );
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith(where))
        throw error;
      throw refuse(error instanceof Error ? error.message : String(error));
    } finally {
      this.symbols.popScope();
    }
    if (glow) {
      if (
        ![
          "motion",
          "morph",
          "follow",
          "surface",
          "area",
          "emitter",
          "speed",
          "velocity",
        ].some((key) => seen.has(key))
      )
        draft.speed = 1.2;
      if (draft.morphSurface && (!draft.surface || draft.morph))
        throw refuse(
          "morphSurface requires surface and cannot combine with morph",
        );
      if (
        draft.morphShadow &&
        (!draft.morphSurface || draft.bakedShadow || draft.rate)
      )
        throw refuse(
          "morphShadow needs morphSurface with bursts and cannot combine with bakedShadow or rate",
        );
      if (draft.bakedShadow && draft.rate)
        throw refuse("bakedShadow needs bursts, remove rate");
      if (kind === "trail" && !draft.follow)
        throw refuse('trail needs follow "name"');
      if (draft.surface && (draft.follow || draft.emitter || seen.has("area")))
        throw refuse("surface replaces follow, emitter and area");
      if (seen.has("radius") && (!draft.emitter || draft.emitter === "box"))
        throw refuse("radius needs emitter disk or sphere");
      if (seen.has("area") && draft.emitter && draft.emitter !== "box")
        throw refuse("area needs a box emitter");
      if (draft.rate) {
        if (bursts.length || seen.has("count"))
          throw refuse("rate replaces count and burst");
        draft.count = Math.ceil(draft.rate * draft.life);
        draft.fade ??= 1;
      }
    }
    if (colors.length > 0) draft.colors = colors;
    if (bursts.length === 0) bursts.push({ time: 0, line: node.line ?? 0 });
    let delay = 0;
    if (node.instance) {
      const settings = this.effectSettings(node.instance);
      const window = this.effectWindow(node.instance, node.effectPhase);
      if (window) draft.window = window;
      delay = settings.delay;
      const translate = settings.translate;
      draft.position = draft.position.map(
        translate,
      ) as ParticlesDraft["position"];
      const field = draft.forceField;
      if (field)
        draft.forceField = {
          ...field,
          x: translate(field.x, 0),
          y: translate(field.y, 1),
          z: translate(field.z, 2),
        };
    }
    return { where, draft, bursts, delay };
  }

  /** The seconds of a time written in seconds, or in the jingle's beats or
   *  bars from its first beat (a bar is `STAGE_BAR_BEATS`). */
  private stageSeconds(time: number, unit?: "beat" | "bar"): number {
    const tempo = this.jingle?.draft.tempo ?? jingleDraft().tempo;
    const start = this.jingle?.draft.start ?? jingleDraft().start;
    const beat = 60 / tempo;
    return unit === "bar"
      ? start + time * STAGE_BAR_BEATS * beat
      : unit === "beat"
        ? start + time * beat
        : time;
  }

  /** The particles, made once the model's motion is known: each burst in
   *  seconds, separate limits for solid and luminous particles. Answers what
   *  moves on the model's timeline with them. */
  private finishParticles(
    root: THREE.Group,
    duration: number,
    tracks: readonly PoseTrack[],
  ): PoseEffect[] {
    if (this.particleDrafts.length === 0) return [];
    let total = 0,
      glowing = 0;
    const drafts = this.particleDrafts.map(
      ({ where, draft, bursts, delay }) => {
        const seconds = bursts
          .map(({ time, unit }) => this.stageSeconds(time, unit) + delay)
          .sort((a, b) => a - b);
        if (draft.kind === "glow" || draft.kind === "trail") {
          if (draft.follow && draft.count * seconds.length > 32768)
            throw new Error(
              where + ": follow supports up to 32768 particles per block",
            );
          glowing += draft.count * seconds.length;
          if (glowing > MAX_GLOW)
            throw new Error(
              where +
                ": at most " +
                MAX_GLOW +
                " glow and trail particles together; reduce count, bursts, rate or life",
            );
        } else total += draft.count * seconds.length;
        if (total > MAX_PARTICLES)
          throw new Error(
            `${where}: the model's particles come to ${total} (\`count\` a \`burst\`), and the most is ${MAX_PARTICLES} — fewer, or fewer bursts`,
          );
        const late = seconds.filter((time) =>
          draft.window
            ? time >= draft.window.end - draft.window.start
            : duration > 0 && time > duration + 1e-9,
        );
        if (late.length && draft.window)
          this.warn(where + ": a burst is outside the effect duration");
        else if (late.length > 0)
          this.warn(
            `${where}: its burst at ${readable(late[0] ?? 0)} s is after the motion ends at ${readable(duration)} s, and is never seen`,
          );
        return { ...draft, bursts: seconds };
      },
    );
    return [setParticles(root, drafts, tracks)];
  }

  private finishJingle(root: THREE.Group): void {
    const physics = scriptPhysics.get(root);
    const { strikes = [], where: from = "`physics`" } = this.physics ?? {};
    const struck =
      physics !== undefined &&
      this.physics?.bodies.some(({ sound }) => sound && !sound.part) === true;
    if (!this.jingle && !struck) return;
    const { draft, where } = this.jingle ?? {
      draft: jingleDraft(),
      where: `${from}, for its \`sound\`s`,
    };
    const duration = animationOf(root)?.duration ?? 0;
    if (!(duration > 0))
      return this.warn(
        `${where} is not played: it plays with the model's motion, and nothing in this model moves (\`animate\`)`,
      );
    try {
      const written = jingleScore(draft, duration, { struck });
      if (!struck) {
        scriptJingles.set(root, written);
        return;
      }
      const { score, music, warnings } = withImpacts(written, strikes);
      scriptPhysics.set(root, { ...physics, music });
      for (const warning of warnings) this.warn(`${from}: ${warning}`);
      if (music.notes.length + music.omitted === 0)
        this.warn(
          `${from}: no impact sounds, though a body has a \`sound\` — nothing strikes one hard enough before the end`,
        );
      if (score.tracks.length > 0) scriptJingles.set(root, score);
    } catch (error) {
      throw new Error(
        `${where}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  /** One number from 0 to 1, of a light's field. */
  private unitNumber(name: string, value: Expression): number {
    const [number = 0] = this.fieldNumbers(name, value, 1);
    if (number < 0 || number > 1) throw new Error(`\`${name}\` is from 0 to 1`);
    return number;
  }

  private courseTracks(fields: SceneField[], grass: boolean) {
    if (!fields.some((f) => f.name === "simulation")) return;
    const { field, kept } = contactField(
      fields,
      (...args) => this.fieldNumbers(...args),
      this.contactJobs,
      true,
    );
    if (!field.ground) throw Error("Expected tracks");
    if (grass)
      kept.push({
        name: "duration",
        value: { type: "number", value: field.duration },
      });
    const course = new CourseTracks(field.ground);
    return {
      course,
      kept,
      register: (object: THREE.Object3D) => {
        this.contactJobs.push({
          ...field,
          course,
          object,
          width: course.width,
          depth: course.depth,
        });
        this.naturalEffects.push({
          end: field.duration,
          seek(t) {
            course.seek(Math.min(t, field.duration));
          },
        });
      },
    };
  }
  private turfPaint(fields: SceneField[]) {
    const shaders = fields.filter((f) => f.name === "turfshader");
    const shader = shaders[0];
    if (!shader) return { fields };
    if (shaders.length !== 1) throw Error("Duplicate turfShader");
    if (shader.value.type !== "identifier")
      throw Error("turfShader expects a shader name");
    const value = this.evaluator.evaluate(shader.value);
    if (
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.kind !== "material" ||
      !value.glsl ||
      value.displacement ||
      value.scatter ||
      value.vertex ||
      value.texture
    )
      throw Error(
        "turfShader needs a GLSL shader without displacement, scattering or texture",
      );
    if (value.maxWidth && !value.surfaceStrands)
      throw Error("turfShader requires strands surface instead of gridXZ");
    const material = this.createMaterial({
      properties: { material: shader.value },
    });
    return { fields: fields.filter((f) => f !== shader), material };
  }

  private mappedTurf(
    node: Extract<SceneNode, { type: "nature" }>,
    course?: CourseTracks,
    paint?: THREE.Material,
  ) {
    const selector = (name: string) => {
      const fields = node.fields.filter((f) => f.name === name);
      if (!fields[0]) return;
      const value = this.evaluator.evaluate(fields[0].value);
      if (fields.length !== 1 || typeof value !== "string" || !value)
        throw Error("grass needs a single nonempty string for " + name);
      return value;
    };
    const target = selector("target"),
      part = selector("node");
    if (!!target === !!node.surface)
      throw Error("grass needs exactly one surface or target");
    let source: THREE.Object3D;
    if (target) {
      const model = this.terrainModels.get(target);
      if (!model)
        throw Error(
          "grass target needs a unique earlier root model named " +
            target +
            (this.groundDepth > 1
              ? ": inside a definition, a model of that definition's own body"
              : ""),
        );
      source = model;
    } else {
      const temporary = new THREE.Group();
      this.inScope(temporary, () => {
        this.resetFrame();
        this.inTerrain = true;
        try {
          this.addChildren(temporary, node.surface ?? []);
        } finally {
          this.inTerrain = false;
        }
      });
      source = temporary;
    }
    if (part) {
      const matches: THREE.Object3D[] = [];
      source.traverse((o) => {
        if (o !== source && (o.userData.name === part || o.name === part))
          matches.push(o);
      });
      if (!matches[0] || matches.length !== 1)
        throw Error("grass node needs a unique mesh or group named " + part);
      source = matches[0];
    }
    const boundary = node.boundary?.map((value) => {
      const pair = this.fieldNumbers("point", value, 2);
      if (pair.length !== 2) throw Error("grass boundary needs point X Z");
      return new THREE.Vector2(pair[0], pair[1]);
    });
    const fields = node.fields.filter(
      (f) => !["target", "node"].includes(f.name),
    );
    const terrain = terrainSurface(source, boundary, (n) =>
      this.chargeEstimate(n),
    );
    return turf(
      fields,
      (...args) => this.fieldNumbers(...args),
      terrain,
      course,
      paint,
    );
  }

  /** One to `most` finite numbers of a camera's or a light's field. Stricter
   *  than a shape's `position`, which reads a string as 0: a camera that
   *  means nothing is skipped, not placed at the origin. */
  private fieldNumbers(
    name: string,
    value: Expression,
    most: number,
  ): number[] {
    const raw = this.evaluator.evaluate(value);
    const numbers = Array.isArray(raw) ? raw : [raw];
    if (
      numbers.length === 0 ||
      numbers.length > most ||
      !numbers.every(
        (number): number is number =>
          typeof number === "number" && Number.isFinite(number),
      )
    )
      throw new Error(
        most === 1
          ? `\`${name}\` takes one number`
          : `\`${name}\` takes up to ${most} numbers`,
      );
    return numbers;
  }

  /** `background` at the root: a colour is kept for the viewer, a texture
   *  file cannot be loaded here. */
  private handleBackground(value: Expression): void {
    if (this.sceneDepth > 0)
      throw new Error(
        "`background` can only be used at the root of the script",
      );
    const raw = this.evaluator.evaluate(value);
    if (typeof raw === "string") {
      this.warn(
        `background image "${raw}" is not supported — the scene keeps its default background`,
      );
      return;
    }
    this.background = this.requireFiniteColor(rgbaOf(raw));
  }

  /** Build `group` inside a fresh symbol + transform scope.
   *
   *  The `catch` is not tidiness: nothing downstream can reach a group that was
   *  never returned. The CSG caller records a child only once conversion
   *  returns, and the Vue callers assign the root only once `astToThreeJS`
   *  returns — so a body that throws midway (a budget refusal, a bad
   *  expression) strands whatever it had already built, with no owner to
   *  dispose it. The `finally` is the other half: a throw must not leave the
   *  scope frames behind for whatever runs next. */
  private inScope(group: THREE.Group, build: () => void): THREE.Group {
    return this.inFrame(() => {
      try {
        build();
      } catch (error) {
        disposeObject3D(group);
        throw error;
      }
      return group;
    });
  }

  /** The frame half on its own, for builders that return a single mesh rather
   *  than a group: there is nothing to dispose (a geometry that trips the
   *  budget is freed by `makeMesh`), but a throw must still not leave the
   *  symbol and transform frames behind for whatever runs next. */
  private inFrame<T>(build: () => T): T {
    this.symbols.pushScope();
    this.pushTransform();
    this.sceneDepth++;
    try {
      return build();
    } finally {
      this.sceneDepth--;
      this.popTransform();
      this.symbols.popScope();
    }
  }

  private chargeNode(): void {
    this.nodeCount += 1;
    if (this.nodeCount > this.maxNodes) {
      throw new ShapeScriptLimitError(
        `Mulmo3DScript produced more than ${this.maxNodes} objects — reduce the loop counts or the nesting`,
      );
    }
  }

  /** Convert each child and add whatever it produced to `group`. Every block
   *  form ends up doing exactly this, and jscpd was right that six copies of
   *  the loop is five too many. */
  private addChildren(
    group: THREE.Group,
    children: readonly SceneNode[],
  ): void {
    for (const child of children) {
      const object = this.convertNode(child);
      if (object) {
        group.add(object);
      }
    }
  }

  private convertBlock(node: { children: SceneNode[] }): THREE.Group {
    const group = new THREE.Group();
    return this.inScope(group, () => this.addChildren(group, node.children));
  }

  /** A control-flow body: `for`, `if` and `switch` scope SYMBOLS only. Their
   *  `translate` / `rotate` / `color` carry on past the closing brace, as
   *  upstream (scope.md, "Conditional Scope") — a loop that rotates each
   *  iteration leaves the frame where the last one ended. */
  private inSymbolScope(group: THREE.Group, build: () => void): THREE.Group {
    this.symbols.pushScope();
    try {
      build();
      return group;
    } catch (error) {
      disposeObject3D(group);
      throw error;
    } finally {
      this.symbols.popScope();
    }
  }

  private stamp(
    object: THREE.Object3D,
    frame: THREE.Matrix4,
    layers: SceneField[][],
  ) {
    for (const fields of layers) {
      const field = (key: string) =>
        (fields.find((f) => f.name === key) as SceneField).value;
      const name = this.evaluator.evaluate(field("texture"));
      const position = new THREE.Vector3(
        ...this.evaluateVector3(field("position")),
      );
      const [width, height] = this.evaluateSize(field("size"));
      if (
        typeof name !== "string" ||
        !name ||
        !position.lengthSq() ||
        width <= 0 ||
        height <= 0
      )
        throw Error(
          "decal needs a texture, nonzero position and positive size",
        );
      const cropField = fields.find((f) => f.name === "crop");
      const crop = cropField
        ? this.evaluator.evaluate(cropField.value)
        : [0, 0, 1, 1];
      if (
        !Array.isArray(crop) ||
        crop.length !== 4 ||
        !crop.every((v) => typeof v === "number" && Number.isFinite(v))
      )
        throw Error("decal crop needs four numbers");
      const [x, y, w, h] = crop as [number, number, number, number];
      if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 || y + h > 1)
        throw Error("decal crop must fit inside the image");
      projectDecal(object, frame, name, position, width, height, [
        x,
        1 - y - h,
        w,
        h,
      ]);
    }
  }

  /** Wrap a finished geometry in a mesh with the node's material and
   *  placement. `scaleBySize` is for builders and groups, whose `size` scales
   *  the result; a primitive's `size` is already in its geometry. */
  private finishMesh(
    geometry: THREE.BufferGeometry,
    node: { properties: ShapeProperties },
    scaleBySize = true,
    material?: MaterialState,
    /** Where shapes share (`sharing`): what besides its state tells this
     *  shape's material from another's. */
    share?: string,
  ): THREE.Mesh {
    let mesh: THREE.Mesh | undefined;
    try {
      mesh = this.makeMesh(
        geometry,
        this.createMaterial(
          node,
          material,
          geometry.hasAttribute("color"),
          share,
        ),
      );
      this.applyExplicitTransforms(mesh, node.properties, scaleBySize);
      this.applyCurrentTransform(mesh);
      if (node.properties.decal) {
        mesh.updateMatrix();
        this.stamp(mesh, mesh.matrix, node.properties.decal);
      }
      return mesh;
    } catch (error) {
      // What other shapes draw with stays theirs.
      if (!this.shared.has(geometry)) geometry.dispose();
      if (mesh)
        for (const each of materialsOf(mesh))
          if (!this.shared.has(each)) each.dispose();
      throw error;
    }
  }

  /** Run `build` with the shape's own `detail` / `smoothing` in force, then
   *  restore the enclosing values. */
  private withShapeOptions<T>(properties: ShapeProperties, build: () => T): T {
    const detail = this.detailLevel;
    const smoothing = this.currentTransform().material.smoothing;
    try {
      if (properties.detail !== undefined)
        this.handleDetail({ type: "detail", value: properties.detail });
      if (properties.smoothing !== undefined)
        this.currentTransform().material.smoothing = this.evaluateNumber(
          properties.smoothing,
        );
      return build();
    } finally {
      this.detailLevel = detail;
      this.symbols.set("detail", detail);
      this.currentTransform().material.smoothing = smoothing;
    }
  }

  private convertShape(node: ShapeNode): THREE.Mesh | null {
    // Charged already, as a `shape` node in `convertNode`.
    if (node.points !== undefined)
      // (One polygon is placed as one mesh, or collected and not placed.)
      return this.placeValue(this.polygonValue(node), {
        charged: true,
      }) as THREE.Mesh | null;
    return this.withShapeOptions(node.properties, () => {
      // Shared, where shapes share: a sphere's own, as a picture is laid on
      // a material by the shapes it is on (`finishTextures`).
      const share = this.sharing
        ? node.primitive === "sphere"
          ? "sphere"
          : "other"
        : undefined;
      const mesh = this.finishMesh(
        this.createGeometry(node),
        node,
        false,
        undefined,
        share,
      );
      if (node.primitive === "sphere") UV_GEOMETRIES.add(mesh.geometry);
      if (node.primitive === "cube") {
        const { width, height, depth } = (mesh.geometry as THREE.BoxGeometry)
          .parameters;
        // `applyMatrix4` left the mesh's `matrix` as the product it then
        // took apart: the transform as written, skew and all.
        CUBES.set(mesh, {
          size: [width, height, depth],
          placed: mesh.matrix.clone(),
        });
      }
      return FLAT_PRIMITIVES.has(node.primitive) ? markPathValue(mesh) : mesh;
    });
  }

  /** Run `build` with produced values going to `sink` rather than the scene. */
  private captureValues<T>(sink: Value[] | null, build: () => T): T {
    const previous = this.valueSink;
    this.valueSink = sink;
    try {
      return build();
    } finally {
      this.valueSink = previous;
    }
  }

  /** A value a statement produced: collected when a sink is open, otherwise
   *  a shape is placed in the scene and anything else is an error, as
   *  upstream's "unused value" is.
   *
   *  A value placed here is usually an object the statement list did not
   *  charge for — a defined shape used by name (`define ico icosphere { … }`
   *  then `ico`), a function's result, a bare symbol — so it costs the same
   *  as a primitive statement. `charged` is for the one caller that is a
   *  `shape` node itself, which `convertNode` charged on the way in. */
  private placeValue(
    value: Value,
    options: { charged?: boolean } = {},
  ): THREE.Object3D | null {
    return this.shareBuilt(() => this.placeOwnValue(value, options));
  }

  private placeOwnValue(
    value: Value,
    { charged = false }: { charged?: boolean },
  ): THREE.Object3D | null {
    if (this.valueSink) {
      // Captured in the current frame, as a placed shape would be: a
      // `translate` before a polygon inside `mesh { }` moves that polygon.
      // A copy, so a symbol's value is not moved by using it.
      this.valueSink.push(this.transformedForCapture(value));
      return null;
    }
    if (!charged && isShapeLikeValue(value)) this.chargeNode();
    if (isObjectValue(value) && value.kind === "mesh")
      return this.placeMesh(value);
    if (isObjectValue(value) && value.kind === "polygon")
      return this.placePolygons([value]);
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every(
        (item) =>
          isObjectValue(item) &&
          (item.kind === "mesh" || item.kind === "polygon"),
      )
    ) {
      const meshes = value.filter(
        (item): item is MeshValue =>
          isObjectValue(item) && item.kind === "mesh",
      );
      const polygons = value.filter(
        (item): item is PolygonValue =>
          isObjectValue(item) && item.kind === "polygon",
      );
      // One mesh, as ever, where the meshes glow alike (or not at all). A
      // `glow` is a material's, so those that differ are a mesh for each
      // glow, the polygons with the ones that have none: a function that
      // builds a post and its lit lamp keeps the lamp lit.
      const lit = new Map<string, MeshValue[]>();
      for (const mesh of meshes) {
        const key = glowKey(mesh.glow);
        lit.set(key, [...(lit.get(key) ?? []), mesh]);
      }
      if (lit.size <= 1) return this.placeMerged(meshes, polygons);
      if (polygons.length > 0 && !lit.has("")) lit.set("", []);
      const group = new THREE.Group();
      try {
        for (const [key, part] of lit) {
          // (The first was charged above, as the one mesh was.)
          if (group.children.length > 0) this.chargeNode();
          group.add(this.placeMerged(part, key === "" ? polygons : []));
        }
      } catch (error) {
        disposeObject3D(group);
        throw error;
      }
      return group;
    }
    throw new Error(
      "Unused value — a statement that is not a shape does nothing here; use `define` or `print`",
    );
  }

  /** Mesh values and polygons merged and placed as one mesh, in the glow the
   *  meshes share. */
  private placeMerged(
    meshes: readonly MeshValue[],
    polygons: readonly PolygonValue[],
  ): THREE.Mesh {
    const faces = polygons.length
      ? geometryFromPolygons(
          polygons,
          polygons.some((p) => p.colors),
        )
      : undefined;
    const geometry = mergeMeshGeometries([
      ...meshes.map((mesh) => mesh.geometry),
      ...(faces ? [faces] : []),
    ]);
    faces?.dispose();
    // `placeMesh` clones, so the merged geometry is an intermediate too. A
    // tuple of paths alone is still a path (a builder then judges its outline).
    const path = polygons.length === 0 && meshes.every((mesh) => mesh.path);
    const glow = meshes[0]?.glow;
    const placed = this.placeMesh({
      kind: "mesh",
      geometry,
      ...(path ? { path } : {}),
      ...(glow === undefined ? {} : { glow }),
      ...(meshes.some((mesh) => mesh.mixedGlow)
        ? { mixedGlow: true as const }
        : {}),
    });
    geometry.dispose();
    return placed;
  }

  private transformedForCapture(value: Value): Value {
    const matrix = this.currentTransform().matrix;
    const identity = matrix.equals(new THREE.Matrix4());
    if (Array.isArray(value))
      return identity
        ? value
        : value.map((item) => this.transformedForCapture(item));
    if (!isShapeValue(value) || identity) return value;
    if (value.kind === "polygon") {
      return {
        ...value,
        points: value.points.map(
          (point) =>
            new THREE.Vector3(...point)
              .applyMatrix4(matrix)
              .toArray() as Point3,
        ),
      };
    }
    const geometry = value.geometry.clone().applyMatrix4(matrix);
    try {
      this.chargeRetained(geometry);
    } catch (error) {
      geometry.dispose();
      throw error;
    }
    return {
      ...value,
      geometry,
      ...(value.polygons
        ? {
            polygons: value.polygons.map(
              (polygon) => this.transformedForCapture(polygon) as PolygonValue,
            ),
          }
        : {}),
    };
  }

  private convertExpressionStatement(
    node: ExpressionStatementNode,
  ): THREE.Object3D | null {
    return this.placeValue(this.evaluator.evaluate(node.value));
  }

  /** Place a mesh value in the scene with the current material and frame.
   *  Its own vertex colours win over the material colour, as upstream. */
  private placeMesh(value: MeshValue): THREE.Mesh {
    const geometry = value.geometry.clone();
    if (value.mixedGlow)
      this.warn(
        "A shape kept as a value has one `glow`, and this one's shapes glow differently, so it is placed with none — give them the same `glow`, or build them in a `define name { … }` block or a function, which keep each shape's own",
      );
    // Its own glow wins over the one in force, as its own colour does.
    const lit = value.glow
      ? {
          ...cloneMaterialState(this.currentTransform().material),
          glow: new THREE.Color(...value.glow),
        }
      : undefined;
    const mesh = this.makeMesh(
      geometry,
      this.createMaterial(
        { properties: {} },
        lit,
        geometry.hasAttribute("color"),
      ),
    );
    if (value.name !== undefined) mesh.name = value.name;
    if (value.path) markPathValue(mesh);
    this.applyCurrentTransform(mesh);
    return mesh;
  }

  private placePolygons(polygons: readonly PolygonValue[]): THREE.Mesh {
    const colored = polygons.some((polygon) => polygon.colors !== undefined);
    const geometry = geometryFromPolygons(polygons, colored);
    this.chargeEstimate(geometry.getAttribute("position").count);
    const mesh = this.makeMesh(
      geometry,
      this.createMaterial({ properties: {} }, undefined, colored),
    );
    this.applyCurrentTransform(mesh);
    return mesh;
  }

  /** A geometry that stays alive as a value (a `define`d shape, a function's
   *  result) counts against the vertex budget for good, since a script can
   *  keep making them: refuse when it would overflow, then count it. */
  private chargeRetained(geometry: THREE.BufferGeometry): void {
    const count = geometry.getAttribute("position").count;
    this.chargeAllocated(count);
    this.retained.push(geometry);
  }

  /** Build `nodes` at the origin in a throwaway group, collecting the values
   *  their statements produced and the geometry of every mesh they built (in
   *  the group's frame). The group is disposed and its vertex charge refunded;
   *  what is returned is the caller's to charge. */
  private buildScratch(
    nodes: readonly SceneNode[],
    after?: (captured: Value[]) => void,
  ): {
    captured: Value[];
    geometries: THREE.BufferGeometry[];
    /** Each geometry's `glow`, in their order: none where it has none. */
    glows: (Point3 | undefined)[];
    name: string | undefined;
    polygons: PolygonValue[] | undefined;
    path: boolean;
  } {
    const temporary = new THREE.Group();
    const captured: Value[] = [];
    const charged = this.vertexCount;
    const retainedBefore = this.retained.length;
    this.shapeDepth++;
    try {
      this.captureValues(captured, () =>
        this.inScope(temporary, () => {
          this.resetFrame();
          this.addChildren(temporary, nodes);
          after?.(captured);
        }),
      );
      const meshes = this.meshesIn(temporary);
      const geometries = meshes.map((mesh) =>
        coloredClone(mesh).applyMatrix4(mesh.matrixWorld),
      );
      const single = meshes.length === 1 ? meshes[0] : undefined;
      const faces = single?.geometry.userData.polygons as
        PolygonValue[] | undefined;
      const polygons =
        single && faces
          ? faces.map((face) => ({
              ...face,
              points: face.points.map(
                (point) =>
                  new THREE.Vector3(...point)
                    .applyMatrix4(single.matrixWorld)
                    .toArray() as Point3,
              ),
            }))
          : undefined;
      const path = meshes.length > 0 && meshes.every(isPathValue);
      return {
        captured,
        geometries,
        glows: meshes.map(glowOf),
        name: single?.name || undefined,
        polygons,
        path,
      };
    } finally {
      this.shapeDepth--;
      disposeObject3D(temporary);
      this.vertexCount = charged;
      // The refund covers the scratch meshes only. A value retained meanwhile
      // — a transformed capture, an `inset` result, a nested shape value —
      // outlives the scratch and stays charged.
      this.vertexCount += this.retained
        .slice(retainedBefore)
        .reduce(
          (sum, geometry) => sum + geometry.getAttribute("position").count,
          0,
        );
    }
  }

  /** `mesh { … }`: every polygon its body produces, and every mesh it builds,
   *  merged into one mesh in the current frame. */
  private convertMesh(node: MeshNode): THREE.Mesh {
    if (node.indexed) {
      const { vertices, faces } = node.indexed;
      // An index stream can reference the same three vertices indefinitely.
      // Charge the larger count before allocation. makeMesh charges positions.
      this.chargeEstimate(Math.max(vertices.length, faces.length * 3));
      this.chargeAllocated(Math.max(0, faces.length * 3 - vertices.length));
      const geometry = new THREE.BufferGeometry();
      const position = new THREE.BufferAttribute(
        new Float32Array(vertices.length * 3),
        3,
      );
      const uv = new THREE.BufferAttribute(
        new Float32Array(vertices.length * 2),
        2,
      );
      for (const [i, row] of vertices.entries()) {
        position.setXYZ(i, row[0] ?? 0, row[1] ?? 0, row[2] ?? 0);
        uv.setXY(i, row[3] ?? 0, row[4] ?? 0);
      }
      geometry.setAttribute("position", position);
      geometry.setAttribute("uv", uv);
      geometry.setIndex(faces.flat());
      geometry.computeVertexNormals();
      UV_GEOMETRIES.add(geometry);
      return this.finishMesh(geometry, node.indexed);
    }

    const { captured, geometries } = this.buildScratch(node.children);
    const polygons = flattenShapeValues(captured).filter(
      (value): value is PolygonValue => value.kind === "polygon",
    );
    const meshes = flattenShapeValues(captured).filter(
      (value): value is MeshValue => value.kind === "mesh",
    );
    const colored = polygons.some((polygon) => polygon.colors !== undefined);
    // Owned here: the face geometry and the scratch clones. Not owned: a mesh
    // value's geometry, which its symbol keeps.
    const owned = [
      ...(polygons.length ? [geometryFromPolygons(polygons, colored)] : []),
      ...geometries,
    ];
    const parts = [...owned, ...meshes.map((mesh) => mesh.geometry)];
    if (parts.length === 0)
      throw new Error("`mesh` needs at least one polygon");
    const geometry = mergeMeshGeometries(parts);
    owned.forEach((part) => part.dispose());
    // The faces as written, so `.polygons` on this mesh as a value returns
    // them rather than their triangles.
    if (meshes.length === 0 && geometries.length === 0)
      geometry.userData = { polygons };
    const mesh = this.makeMesh(
      geometry,
      this.createMaterial(
        { properties: {} },
        undefined,
        geometry.hasAttribute("color"),
      ),
    );
    this.applyCurrentTransform(mesh);
    return mesh;
  }

  /** A shape the package made (`BuiltNode`), in the material in force with
   *  the node's own in its place, placed as any shape is. */
  private convertBuilt(node: BuiltNode): THREE.Mesh {
    const state = cloneMaterialState(this.currentTransform().material);
    if (node.color) {
      state.color = new THREE.Color(...node.color);
      state.texture = undefined;
    }
    if (node.roughness !== undefined) state.roughness = node.roughness;
    if (node.metallicity !== undefined) state.metallicity = node.metallicity;
    if (node.toon !== undefined) state.toon = node.toon ?? undefined;
    const geometry = node.geometry();
    // Its vertices' colours are shares of its own.
    const shares = geometry.getAttribute("color");
    if (shares && state.color)
      for (let i = 0; i < shares.count; i++)
        shares.setXYZ(
          i,
          shares.getX(i) * state.color.r,
          shares.getY(i) * state.color.g,
          shares.getZ(i) * state.color.b,
        );
    let material = this.createMaterial(
      { properties: {} },
      state,
      geometry.hasAttribute("color"),
    );
    if (node.double && !Array.isArray(material)) {
      // (Its own copy: the one made may be shared with other shapes.)
      material = material.clone();
      material.side = THREE.DoubleSide;
    }
    if (node.picture && this.options.drawTextures !== false) {
      // Laid by the geometry's own coordinates, so it is the same in every
      // viewer, and kept by a GLB (`markMapped`).
      const picture = node.picture();
      const standard = material as THREE.MeshStandardMaterial;
      // One texture for one picture: a head and the patches of it that move
      // are drawn from the same pixels, held (and written) once.
      let texture = this.pictureTextures.get(picture);
      if (!texture) {
        texture = textureFromAsset(picture, node.name ?? "picture");
        this.pictureTextures.set(picture, texture);
      }
      applyTexture(standard, texture);
      markMapped(standard);
    }
    const mesh = this.makeMesh(geometry, material);
    if (node.name) mesh.name = node.name;
    this.applyCurrentTransform(mesh);
    return mesh;
  }

  /** `polygon { point … }`: one face from explicit 3D vertices, with `color`
   *  per vertex, loops and defines, as in a path block. */
  private polygonValue(node: ShapeNode): PolygonValue {
    const points: Point3[] = [];
    const colors: RGBA[] = [];
    let color: RGBA | undefined =
      node.properties.color === undefined
        ? undefined
        : this.evaluateRGBA(node.properties.color);
    let colored = color !== undefined;
    const run = (command: PathCommand) => {
      if (++this.pathCommandCount > this.maxLoopIterations)
        throw new ShapeScriptLimitError(
          `Mulmo3DScript polygon exceeds ${this.maxLoopIterations} commands`,
        );
      switch (command.type) {
        case "define":
          this.handleDefine(command);
          break;
        case "color":
          color = this.evaluateRGBA(command.value);
          colored = true;
          break;
        case "point":
        case "curve": {
          points.push(this.pointCoordinates(command));
          colors.push(color ?? [0.8, 0.8, 0.8, 1]);
          break;
        }
        case "for":
          this.runPathLoop(command, run);
          break;
        case "detail":
          break;
        default:
          throw new Error(
            `\`${command.type}\` is not supported inside a polygon — list its points`,
          );
      }
    };
    this.symbols.pushScope();
    try {
      for (const command of node.points ?? []) run(command);
    } finally {
      this.symbols.popScope();
    }
    if (points.length < 3)
      throw new Error("`polygon` needs at least three points");
    // The block's own position / orientation / size place its points.
    const { position, orientation, rotation, size } = node.properties;
    if (position || orientation || rotation || size) {
      const frame = new THREE.Matrix4();
      this.applyPlacement(frame, node.properties);
      for (const point of points)
        new THREE.Vector3(...point).applyMatrix4(frame).toArray(point);
    }
    return { kind: "polygon", points, ...(colored ? { colors } : {}) };
  }

  /** `point 1 2 3`, or `point v` where `v` is a tuple. */
  private pointCoordinates(command: PointCommand | CurveCommand): Point3 {
    // Evaluated once: `point rnd 0 0` must draw a single random number.
    const first =
      typeof command.x === "number"
        ? command.x
        : this.evaluator.evaluate(command.x);
    const numbers = Array.isArray(first)
      ? first.map((component) =>
          typeof component === "number" ? component : Number.NaN,
        )
      : [
          typeof first === "number" ? first : Number.NaN,
          this.evaluateNumber(command.y),
          command.z === undefined ? 0 : this.evaluateNumber(command.z),
        ];
    const [x = 0, y = 0, z = 0] = numbers;
    if (![x, y, z].every(Number.isFinite))
      throw new Error("Expected finite point coordinates");
    return [x, y, z];
  }

  private meshesIn(root: THREE.Object3D): THREE.Mesh[] {
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    return meshes;
  }

  /** A shape as a value: built at the origin in a scratch group, its meshes
   *  merged into one geometry the script can read members of and place. A
   *  polygon block or a function that returned one is that value itself. */
  private shapeValue(node: SceneNode): Value {
    const { captured, geometries, glows, name, polygons, path } =
      this.buildScratch([node]);
    if (geometries.length === 0) {
      if (captured.length === 1) return at(captured, 0);
      if (captured.length > 1) return captured;
      throw new Error("The shape used as a value produced nothing");
    }
    const geometry = mergeMeshGeometries(geometries);
    geometries.forEach((part) => part.dispose());
    this.chargeRetained(geometry);
    // One geometry, so one material: the glow all its meshes share.
    const glow = glows[0];
    const mixed = glows.some((each) => glowKey(each) !== glowKey(glow));
    return {
      kind: "mesh",
      geometry,
      ...(name === undefined ? {} : { name }),
      ...(polygons === undefined ? {} : { polygons }),
      ...(path ? { path } : {}),
      ...(glow === undefined || mixed ? {} : { glow }),
      ...(mixed ? { mixedGlow: true as const } : {}),
    };
  }

  /** A function whose body builds shapes: run it at the origin with its
   *  parameters bound, and return what it built — one value, or a tuple. */
  private callShapeFunction(fn: FunctionValue, args: Value[]): Value {
    const { params = [], body = [], value, name } = fn.definition;
    return this.evaluator.withArguments(params, args, () => {
      const { captured, geometries, glows, path } = this.buildScratch(
        body,
        (values) => {
          // A shape the body ends with is placed where the body's transforms
          // left the frame, as a statement there would be.
          if (value !== undefined)
            values.push(
              this.transformedForCapture(this.evaluator.evaluate(value)),
            );
        },
      );
      geometries.forEach((geometry, index) => {
        this.chargeRetained(geometry);
        const glow = glows[index];
        captured.push({
          kind: "mesh",
          geometry,
          ...(path ? { path } : {}),
          ...(glow === undefined ? {} : { glow }),
        });
      });
      if (captured.length === 0)
        throw new Error(`Function \`${name}\` produced no value`);
      return captured.length === 1 ? at(captured, 0) : captured;
    });
  }

  /** A solid whose extent is zero in any dimension draws nothing.
   *
   *  `sphere { size 0 }` built a mesh with an empty bounding box, and
   *  validation reported success over a viewport with no visible model —
   *  the same blank result the diagnostics exist to replace. Planar
   *  primitives (`square`, `circle`, `polygon`) are exempt: they are flat by
   *  definition and fall back to a unit size of their own. */
  private requireExtent(
    primitive: string,
    dimensions: readonly (number | undefined)[],
  ): void {
    if (dimensions.some((value) => !value)) {
      throw new Error(
        `\`${primitive}\` needs a nonzero size in every dimension — this one encloses nothing`,
      );
    }
  }

  private createGeometry(node: ShapeNode): THREE.BufferGeometry {
    const size = this.evaluateSize(node.properties.size);

    const detail = this.detailLevel;
    /** Through `primitiveGeometry`, keyed by the primitive and the numbers
     *  `build` reads. */
    const built = (
      numbers: readonly number[],
      build: () => THREE.BufferGeometry,
    ): THREE.BufferGeometry =>
      this.primitiveGeometry(
        `${node.primitive}/${numbers.map(numberKey).join("/")}`,
        build,
      );

    switch (node.primitive) {
      case "cube":
        this.requireExtent("cube", size);
        return built(
          size,
          () => new THREE.BoxGeometry(size[0], size[1], size[2]),
        );

      // `size` is the DIAMETER of every curved primitive, as upstream: a
      // `sphere` with no size fits the unit cube, not a 2-unit one.
      case "sphere":
        this.requireExtent("sphere", size);
        return built([...size, detail], () =>
          new THREE.SphereGeometry(0.5, detail, detail).scale(...size),
        );

      case "icosphere":
        this.requireExtent("icosphere", size);
        // Euclid's construction, face for face, so `.polygons` indexes as upstream.
        return built([...size, detail], () =>
          icosphereGeometry(0.5, icosphereSubdivisions(detail)).geometry.scale(
            ...size,
          ),
        );

      case "cylinder": {
        const radiusTop = node.properties.radiusTop
          ? this.evaluateNumber(node.properties.radiusTop)
          : size[0] / 2;
        const radiusBottom = node.properties.radiusBottom
          ? this.evaluateNumber(node.properties.radiusBottom)
          : size[0] / 2;
        const height = node.properties.height
          ? this.evaluateNumber(node.properties.height)
          : size[1];
        // One radius may be zero — that is a cone, not a degenerate cylinder.
        this.requireExtent("cylinder", [radiusTop || radiusBottom, height]);
        // Explicit radii say the cross-section is round.
        const round = Boolean(
          node.properties.radiusTop || node.properties.radiusBottom,
        );
        return built(
          [radiusTop, radiusBottom, height, detail, Number(round), ...size],
          () => {
            const cylinder = new THREE.CylinderGeometry(
              radiusTop,
              radiusBottom,
              height,
              detail,
            );
            return round ? cylinder : stretchedZ(cylinder, size);
          },
        );
      }

      case "cone": {
        const radius = size[0] / 2;
        const height = node.properties.height
          ? this.evaluateNumber(node.properties.height)
          : size[1];
        this.requireExtent("cone", [radius, height]);
        return built([height, detail, ...size], () =>
          stretchedZ(new THREE.ConeGeometry(radius, height, detail), size),
        );
      }

      case "torus":
        return this.createTorus(node, size);

      case "circle": {
        const radius = (size[0] || 1) / 2;
        return built([detail, ...size], () =>
          stretchedY(
            new THREE.CircleGeometry(radius, detail),
            radius * 2,
            size[1],
          ),
        );
      }

      case "square": {
        const sideLength = size[0] || 1;
        return built(
          size,
          () => new THREE.PlaneGeometry(sideLength, size[1] || sideLength),
        );
      }

      case "roundrect":
        return this.createRoundrect(node, size);

      case "polygon": {
        const radius = (size[0] || 1) / 2;
        const sides =
          node.properties.sides === undefined
            ? 6
            : this.evaluateNumber(node.properties.sides);
        if (!Number.isInteger(sides) || sides < 3 || sides > MAX_DETAIL)
          throw new Error(
            `Polygon sides must be an integer from 3 to ${MAX_DETAIL}`,
          );
        return built([sides, ...size], () =>
          stretchedY(
            new THREE.CircleGeometry(radius, sides),
            radius * 2,
            size[1],
          ),
        );
      }

      default:
        throw new Error(`Unknown primitive: ${node.primitive}`);
    }
  }

  /** `roundrect { size w h radius r }`: the corner radius is `r` times the
   *  smaller side (default 0.25), as upstream. */
  private createRoundrect(
    node: ShapeNode,
    size: Vector3,
  ): THREE.BufferGeometry {
    const width = size[0] || 1;
    const height = size[1] || width;
    const proportion =
      node.properties.radius === undefined
        ? 0.25
        : this.evaluateNumber(node.properties.radius);
    const radius = Math.min(
      Math.max(0, proportion) * Math.min(width, height),
      width / 2,
      height / 2,
    );
    const shape = new THREE.Shape();
    const w = width / 2;
    const h = height / 2;
    shape.moveTo(-w + radius, -h);
    shape.lineTo(w - radius, -h);
    shape.absarc(w - radius, -h + radius, radius, -Math.PI / 2, 0, false);
    shape.lineTo(w, h - radius);
    shape.absarc(w - radius, h - radius, radius, 0, Math.PI / 2, false);
    shape.lineTo(-w + radius, h);
    shape.absarc(-w + radius, h - radius, radius, Math.PI / 2, Math.PI, false);
    shape.lineTo(-w, -h + radius);
    shape.absarc(
      -w + radius,
      -h + radius,
      radius,
      Math.PI,
      Math.PI * 1.5,
      false,
    );
    shape.closePath();
    const segments = Math.max(1, Math.floor(this.detailLevel / 4));
    return this.primitiveGeometry(
      `roundrect/${[width, height, radius, segments].map(numberKey).join("/")}`,
      () => {
        this.chargePathEstimate(shape, segments);
        return new THREE.ShapeGeometry(shape, segments);
      },
    );
  }

  /** A plugin extension (upstream has no torus). `size` is the OVERALL
   *  diameter, tube included, so it follows the same rule as the other curved
   *  primitives: the ring radius is what is left once the tube is subtracted.
   *  `outerRadius` (ring) and `innerRadius` (tube) override the derivation. */
  private createTorus(node: ShapeNode, size: Vector3): THREE.BufferGeometry {
    const TUBE_TO_RING = 0.4;
    const explicitTube = node.properties.innerRadius
      ? this.evaluateNumber(node.properties.innerRadius)
      : undefined;
    const explicitRing = node.properties.outerRadius
      ? this.evaluateNumber(node.properties.outerRadius)
      : undefined;
    // `D t D`, `D D t` and `t D D` (0 < t < D/2) say outer diameter D and tube
    // diameter t, ring in XZ, XY or YZ. Anything else keeps the legacy reading
    // (size[0] is the overall diameter, ring in XY), as do explicit radii.
    let plane: "XY" | "XZ" | "YZ" = "XY";
    let tubeDiameter: number | undefined;
    let outerDiameter = size[0];
    if (explicitTube === undefined && explicitRing === undefined) {
      const same = (a: number, b: number) =>
        Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));
      const thin = (d: number, t: number) => t > 0 && t < d / 2 && d > 0;
      const [x, y, z] = size;
      if (same(x, z) && thin(x, y)) {
        plane = "XZ";
        outerDiameter = x;
        tubeDiameter = y;
      } else if (same(x, y) && thin(x, z)) {
        outerDiameter = x;
        tubeDiameter = z;
      } else if (same(y, z) && thin(y, x)) {
        plane = "YZ";
        outerDiameter = y;
        tubeDiameter = x;
      }
    }
    const overall = outerDiameter / 2;
    const ringRadius =
      explicitRing ??
      (tubeDiameter !== undefined
        ? overall - tubeDiameter / 2
        : explicitTube === undefined
          ? overall / (1 + TUBE_TO_RING)
          : overall - explicitTube);
    const tubeRadius =
      explicitTube ??
      (tubeDiameter !== undefined
        ? tubeDiameter / 2
        : ringRadius * TUBE_TO_RING);
    if (ringRadius <= 0)
      throw new Error(
        "`torus` tube is as wide as the whole shape — its ring has no radius left",
      );
    this.requireExtent("torus", [ringRadius, tubeRadius]);
    const detail = this.detailLevel;
    return this.primitiveGeometry(
      `torus/${[ringRadius, tubeRadius, detail].map(numberKey).join("/")}${plane === "XY" ? "" : `/${plane}`}`,
      () => {
        const geometry = new THREE.TorusGeometry(
          ringRadius,
          tubeRadius,
          Math.max(3, Math.floor(detail / 2)),
          detail,
        );
        if (plane === "XZ") geometry.rotateX(Math.PI / 2);
        else if (plane === "YZ") geometry.rotateY(Math.PI / 2);
        return geometry;
      },
    );
  }

  /** The material state a shape's own properties produce on top of `base`:
   *  a `material` bundle first, then the individual properties, the way the
   *  same commands would apply in order inside its block. */
  private materialFor(
    properties: MaterialProperties & {
      material?: Expression | undefined;
      overlay?: OverlaySpec | undefined;
      surfaceMask?: ShapeProperties["surfaceMask"];
      weathering?: ShapeProperties["weathering"];
      imprints?: ShapeProperties["imprints"];
    },
    base: MaterialState,
  ): MaterialState {
    const state = cloneMaterialState(base);
    let planting: MaterialValue | undefined;
    if (properties.material !== undefined) {
      const value = this.evaluator.evaluate(properties.material);
      if (
        typeof value === "object" &&
        !Array.isArray(value) &&
        value.kind === "material" &&
        (value.scatter || value.vertex)
      ) {
        planting = value;
        const { scatter: _scatter, vertex, ...surface } = value;
        if (vertex) {
          const target = this.supports.get(properties);
          if (!target)
            throw Error(
              "Use vertex directly on a primitive, indexed mesh or parametric surface",
            );
          target.vertex = vertex;
        }
        this.applyMaterialValue(state, surface);
      } else this.applyMaterialValue(state, value);
    }
    if (properties.color !== undefined)
      this.applyColor(state, this.evaluateRGBA(properties.color));
    if (properties.opacity !== undefined)
      state.opacity *= this.evaluateNumber(properties.opacity);
    if (properties.metallicity !== undefined)
      state.metallicity = this.evaluateNumber(properties.metallicity);
    if (properties.finish)
      state.surface = {
        ...state.surface,
        ...this.evaluator.evaluateSurface(properties.finish),
      };
    if (properties.roughness !== undefined)
      state.roughness = this.evaluateNumber(properties.roughness);
    if (properties.glow !== undefined)
      state.glow = this.glowColor(this.evaluator.evaluate(properties.glow));
    if (properties.texture !== undefined)
      this.applyTextureName(state, this.evaluator.evaluate(properties.texture));
    if (properties.grain !== undefined)
      setGrain(state, this.evaluator.evaluateGrain(properties.grain));
    if (properties.noise !== undefined)
      setNoise(state, this.evaluator.evaluateNoise(properties.noise));
    // Null is `glsl none`; undefined, no line of it.
    if (properties.glsl !== undefined) setGlsl(state, properties.glsl);
    if (properties.weathering) {
      state.weathering = evaluateWeathering(
        properties.weathering,
        this.evaluator,
      );
      this.hasWeathering = true;
    }
    if (properties.imprints) {
      if (!state.response || !state.glsl)
        throw Error("imprints needs a material with response");
      const events = properties.imprints.map((spec) => {
        const [start, x, z, radius, strength] =
          this.evaluator.evaluateImprintNumbers(spec, 5) as [
            number,
            number,
            number,
            number,
            number,
          ];
        if (
          start < 0 ||
          start > 3600 ||
          radius < Math.fround(0.00001) ||
          strength < 0 ||
          strength > 1
        )
          throw paramsError(
            "stamp or wet takes time (0–3600), x, z, radius (>=.00001), strength (0–1)",
            spec,
          );
        return { start, x, z, radius, strength, wet: spec.wet };
      });
      state.imprint = { response: state.response, events };
    }
    // (A call of a block has its options here too: one it calls `params`
    // is an expression, and the block's own.)
    const params =
      properties.params && !("type" in properties.params)
        ? properties.params
        : undefined;
    if (planting?.scatter) {
      const support = this.supports.get(properties);
      if (!support || this.inTerrain)
        throw Error(
          "Use a scattering material directly on a primitive, indexed mesh or parametric surface",
        );
      const values = (params
        ? this.evaluator.evaluateParams(params, true)
        : planting.params) ?? [0, 0, 0, 0];
      if (planting.glsl)
        state.params = values.map(Math.fround) as unknown as GlslParams;
      support.placement = { node: planting.scatter, values };
    } else if (params) this.applyParams(state, params);
    if (properties.stock && !("type" in properties.stock)) {
      if (!state.glsl || !glslInfo(state.glsl).stock)
        throw paramsError(
          "stock needs a Surface shader ending in vec4 stock",
          properties.stock,
        );
      state.stock = this.evaluator.evaluateParams(
        properties.stock,
        false,
        "stock",
      );
    }
    if (properties.surfaceMask && !("type" in properties.surfaceMask)) {
      if (!state.glsl || !state.shells)
        throw paramsError(
          "surfaceMask up needs a material with shells",
          properties.surfaceMask,
        );
      state.shells = [
        state.shells[0],
        state.shells[1],
        true,
        state.shells[3],
        state.shells[4],
        state.shells[5],
        state.shells[6],
        state.shells[7],
        state.shells[8],
        state.shells[9],
      ];
    }
    // (Likewise: a block's own option of the name is an expression.)
    if (properties.overlay && !("type" in properties.overlay))
      this.applyOverlay(state, properties.overlay);
    if (properties.refraction !== undefined)
      state.refraction =
        this.evaluator.evaluateRefraction(properties.refraction) ?? undefined;
    if (properties.toon !== undefined)
      state.toon = this.evaluator.evaluateToon(properties.toon) ?? undefined;
    return state;
  }

  /** A colour takes the place of a texture in force, as a texture is drawn
   *  in place of the colour. */
  private applyColor(state: MaterialState, [r, g, b, a]: RGBA): void {
    state.color = new THREE.Color(r, g, b);
    state.alpha = a;
    state.texture = undefined;
  }

  /** `glow` takes a colour or a brightness; the alpha is ignored upstream. */
  private glowColor(value: Value): THREE.Color {
    const [r, g, b] = this.requireFiniteColor(rgbaOf(value));
    return new THREE.Color(r, g, b);
  }

  /** `texture "name"`: the name is looked up among the assets the host
   *  supplied, as written — never read as a path. One with no usable asset is
   *  reported, once, and changes nothing: the shapes keep their colour.
   *  `texture ""` ends the texture in force. */
  private applyTextureName(state: MaterialState, value: Value): void {
    const name = String(value);
    if (name === "") {
      state.texture = undefined;
      return;
    }
    let asset = this.textureAssets.get(name);
    if (asset === undefined) {
      const found = findTextureAsset(
        name,
        this.options.textures ?? textureAssets(),
      );
      const problem = found === undefined ? null : textureAssetProblem(found);
      if (found === undefined)
        this.warn(
          `texture "${name}" was not supplied by the host (a texture is a named asset, not a file or an address a script can load) — the shape is drawn with its colour instead`,
        );
      else if (problem !== null)
        this.warn(
          `texture "${name}" cannot be drawn: ${problem} — the shape is drawn with its colour instead`,
        );
      asset = found !== undefined && problem === null ? found : null;
      this.textureAssets.set(name, asset);
    }
    if (asset) state.texture = name;
  }

  /** Once the model is built: put each texture on the materials that asked
   *  for it, and answer the names used. A `sphere` as the script wrote it is
   *  drawn by its own texture coordinates; every other shape has the picture
   *  projected along the three axes of its own frame, in the shader, so no
   *  geometry is read past its attribute names and none is changed. A shape
   *  with no normals cannot be projected onto: it is reported and keeps its
   *  colour, as does everything past the byte budget. One copy of the
   *  pixels a name, and one texture object for each way it is laid, which
   *  the model's disposal releases (`disposeObject3D`). */
  private finishTextures(group: THREE.Group): string[] {
    // How each material's picture is to be laid, from every mesh the
    // material is on (a clone of a mesh shares its material): null where
    // one of them cannot take it, and projected where they differ.
    const decals = new Map<string, THREE.Texture | null>();
    const dataMaps = new Map<string, THREE.Texture>();
    const used: string[] = [];
    let bytes = 0;
    const asked = new Map<
      THREE.MeshStandardMaterial,
      TextureProjection | null
    >();
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of materialsOf(mesh)) {
        for (const decal of (material.userData.decal ?? []) as Decal[]) {
          if (decals.has(decal.name)) continue;
          const asset = findTextureAsset(
            decal.name,
            this.options.textures ?? textureAssets(),
          );
          if (!asset || textureAssetProblem(asset) !== null)
            throw Error("Missing or invalid decal texture " + decal.name);
          bytes += asset.data.length;
          if (bytes > MAX_TEXTURE_BYTES)
            throw Error("Decals exceed texture budget");
          used.push(decal.name);
          if (
            this.options.drawTextures === false ||
            this.options.drawTextures === "mapped"
          )
            decals.set(decal.name, null);
          else {
            const map = textureFromAsset(asset, decal.name);
            map.wrapS = THREE.ClampToEdgeWrapping;
            decals.set(decal.name, map);
            Object.assign(material, { decalMap: map });
          }
        }
        const maps = material.userData.surfaceMaps;
        if (maps) {
          for (const key of [
            "normalMap",
            "roughnessMap",
            "metalnessMap",
            "displacementMap",
          ] as const) {
            const name = maps[key];
            if (!name) continue;
            if (!mesh.geometry.hasAttribute("uv"))
              throw Error(key + " needs UV coordinates");
            if (!dataMaps.has(name) && !used.includes(name)) {
              const asset = findTextureAsset(
                name,
                this.options.textures ?? textureAssets(),
              );
              if (!asset || textureAssetProblem(asset) !== null)
                throw Error("Missing or invalid " + key + " " + name);
              bytes += asset.data.length;
              if (bytes > MAX_TEXTURE_BYTES)
                throw Error("Surface maps exceed texture budget");
              used.push(name);
              if (this.options.drawTextures !== false) {
                const map = textureFromAsset(asset, name);
                map.colorSpace = THREE.NoColorSpace;
                dataMaps.set(name, map);
              }
            }
            const map = dataMaps.get(name);
            if (map) (material as THREE.MeshStandardMaterial)[key] = map;
          }
          Reflect.deleteProperty(material.userData, "surfaceMaps");
        }
        if (typeof material.userData[TEXTURE_KEY] !== "string") continue;
        const standard = material as THREE.MeshStandardMaterial;
        const before = asked.get(standard);
        const here = !mesh.geometry.hasAttribute("normal")
          ? null
          : !Array.isArray(mesh.material) && UV_GEOMETRIES.has(mesh.geometry)
            ? "uv"
            : "triplanar";
        asked.set(
          standard,
          before === undefined || before === here
            ? here
            : before === null || here === null
              ? null
              : "triplanar",
        );
      }
    });
    const made = new Map<
      string,
      Partial<Record<TextureProjection, THREE.Texture>>
    >();
    for (const [material, projection] of asked) {
      const name = String(material.userData[TEXTURE_KEY]);
      Reflect.deleteProperty(material.userData, TEXTURE_KEY);
      const asset = this.textureAssets.get(name);
      if (!asset) continue;
      if (projection === null) {
        this.warn(
          `texture "${name}" cannot be projected onto a shape that has no normals — the shape is drawn with its colour instead`,
        );
        continue;
      }
      let laid = made.get(name);
      if (!laid) {
        if (bytes + asset.data.length > MAX_TEXTURE_BYTES) {
          this.warn(
            `texture "${name}" was not drawn: the script's textures hold more than ${MAX_TEXTURE_BYTES} bytes of pixels together — the shape is drawn with its colour instead`,
          );
          this.textureAssets.set(name, null);
          continue;
        }
        bytes += asset.data.length;
        used.push(name);
        made.set(name, (laid = {}));
      }
      if (this.options.drawTextures === false) continue;
      if (this.options.drawTextures === "mapped" && projection !== "uv")
        continue;
      const other = laid.uv ?? laid.triplanar;
      const texture = (laid[projection] ??= wrapTextureFor(
        other ? other.clone() : textureFromAsset(asset, name),
        projection,
      ));
      if (projection === "uv") applyTexture(material, texture);
      else applyTriplanarTexture(material, texture);
    }
    this.decalMaps = decals;
    return used;
  }
  private decalMaps = new Map<string, THREE.Texture | null>();

  /** Once the model is built, and after its textures: draw each grain on the
   *  materials that asked for it, unless a picture was put there. One noise
   *  texture a model, whatever its seeds, released with the model
   *  (`disposeObject3D`); none with `drawTextures: false`, where the wood
   *  keeps its colour alone. A `glsl` function likewise, each a program of
   *  its own: `MAX_GLSL_PROGRAMS` different ones a model at most, whether or
   *  not they are drawn here. */
  private finishGrains(group: THREE.Group): void {
    const refine = refineRelief((message) => this.warn(message));
    const reliefLayers = new WeakMap<THREE.Material, ReliefLayer[]>();
    const shells: THREE.Mesh[] = [];
    let noise: THREE.Texture | undefined;
    const programs = new Set<string>();
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const limits = materialsOf(mesh).some((m) => m.userData.reliefLimit);
      if (this.drawsAllTextures && limits) {
        const m = mesh.material;
        if (Array.isArray(m)) refine(mesh);
        else {
          let layers = reliefLayers.get(m);
          if (!layers) {
            layers = [];
            const glsl = m.userData[GLSL_KEY];
            if (glsl)
              layers.push({
                glsl,
                params: m.userData[GLSL_PARAMS_KEY],
                stock: m.userData.glslStock,
              });
            for (const { glsl, params, mask, stock } of m.userData[
              GLSL_OVERLAY_KEY
            ] ?? [])
              layers.push({ glsl, params, mask, stock });
            reliefLayers.set(m, layers);
          }
          refine(mesh, layers);
        }
      }
      for (const material of materialsOf(mesh)) {
        const cutout = material.userData[CUTOUT_KEY] === true;
        if (cutout) Reflect.deleteProperty(material.userData, CUTOUT_KEY);
        const glsl = material.userData[GLSL_KEY] as string | undefined;
        const overlay = material.userData[GLSL_OVERLAY_KEY] as
          OverlayState[] | undefined;
        // Install the underlying procedural material first. Its texture (for
        // grain) and shader hooks must be in place before attaching overlays.
        const shaded = material as THREE.MeshStandardMaterial;
        const surface = material.userData[NOISE_KEY] as Noise | undefined;
        if (surface !== undefined) {
          Reflect.deleteProperty(material.userData, NOISE_KEY);
          if (!shaded.map) applyNoise(shaded, surface, this.drawsAllTextures);
        }
        const grain = material.userData[GRAIN_KEY] as Grain | undefined;
        if (grain !== undefined) {
          Reflect.deleteProperty(material.userData, GRAIN_KEY);
          if (!shaded.map) {
            if (this.drawsAllTextures)
              applyGrain(shaded, (noise ??= grainNoiseTexture()), grain);
            else noteGrain(shaded, grain);
          }
        }
        if (glsl !== undefined || overlay) {
          const params = material.userData[GLSL_PARAMS_KEY] as
            GlslParams | undefined;
          Reflect.deleteProperty(material.userData, GLSL_KEY);
          Reflect.deleteProperty(material.userData, GLSL_PARAMS_KEY);
          Reflect.deleteProperty(material.userData, GLSL_OVERLAY_KEY);
          if (!shaded.map || overlay) {
            // A function with an overlay is another program than the
            // function alone, and one for each overlay.
            const up = material.userData.glslShells?.[2] === true;
            const program = overlay
              ? glslOverlayProgram(
                  glsl,
                  overlay.map((o) => o.glsl),
                  overlay.map((o) => o.mask),
                  !!material.userData.surfaceMaskBase,
                )
              : cutout
                ? (up ? "up:" : "cutout:") + glsl
                : (glsl ?? "");
            if (material.userData.glslShells?.[5]) {
              const grow: string = material.userData.glslShells[6];
              programs.add("strands:" + grow + ":" + program);
              if (grow) this.glslReadsTime ||= growUsesTime(grow);
            }
            if (material.userData.glslShells) programs.add("shells:" + program);
            const backing = surface ? "noise:" : grain ? "grain:" : "";
            if (
              programs.add(
                backing +
                  (material.userData.imprint ? "imprints:" : "") +
                  (material.userData.reliefLimit ? "displaced:" : "") +
                  program,
              ).size > MAX_GLSL_PROGRAMS
            )
              throw new ShapeScriptLimitError(
                `\`glsl\`: a model has ${MAX_GLSL_PROGRAMS} different functions at most, each a shader of its own (and each with an \`overlay\` one more) — give shapes that are drawn alike the same one`,
              );
            // Validated again there, before a GPU is given it.
            // The time is the model's own: one for all of its materials.
            if (overlay) {
              const base =
                glsl === undefined
                  ? undefined
                  : {
                      source: glsl,
                      params,
                      stock: material.userData.glslStock,
                      mask: !!material.userData.surfaceMaskBase,
                    };
              const over = overlay.map((o) => ({
                source: o.glsl,
                params: o.params,
                stock: o.stock,
                mask: o.mask,
              }));
              if (this.drawsAllTextures)
                applyGlslOverlay(shaded, base, over, glslClock(group));
              else noteGlslOverlay(shaded, base, over);
              this.glslReadsTime ||= overlay.some((o) => glslInfo(o.glsl).time);
            } else if (glsl !== undefined) {
              if (this.drawsAllTextures)
                applyGlsl(
                  shaded,
                  glsl,
                  params,
                  glslClock(group),
                  cutout,
                  undefined,
                  up,
                  !!material.userData.surfaceMaskBase,
                  material.userData.imprint,
                );
              else noteGlsl(shaded, glsl, params);
            }
            if (this.drawsAllTextures && material.userData.reliefLimit)
              applyGlslDisplacement(
                shaded,
                material.userData.reliefLimit,
                glslClock(group),
              );
            if (glsl !== undefined) this.glslReadsTime ||= glslInfo(glsl).time;
          }
        }
        attachCutoutShadows(mesh, material);
        if (material.userData.glslShells) shells.push(mesh);
      }
    });
    drawShells(shells, group, this.drawsAllTextures, (message) =>
      this.warn(message),
    );
  }

  /** After the pictures, the grains and the noises, whose shaders it adds to:
   *  each refracting material once, however many meshes it is on. */
  private finishRefractions(group: THREE.Group): void {
    const refracting = new Set<THREE.Material>();
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of materialsOf(mesh)) {
        if (material.userData.thinLight) {
          applyTranslucency(material, material.userData.thinLight);
          Reflect.deleteProperty(material.userData, "thinLight");
        }
        if (this.drawsAllTextures && refractionOf(material))
          refracting.add(material);
      }
    });
    refracting.forEach(applyRefraction);
  }

  private applyMaterialValue(state: MaterialState, value: Value): void {
    if (
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.kind !== "material"
    )
      throw new Error("`material` needs a value made with `material { … }`");
    const material: MaterialValue = value;
    if (material.vertex)
      throw Error(
        "Use vertex directly on a primitive, indexed mesh or parametric surface",
      );
    if (material.scatter)
      throw Error(
        "Use a scattering material directly on a primitive, indexed mesh or parametric surface",
      );
    if (material.color)
      this.applyColor(state, this.requireFiniteColor(material.color));
    if (material.opacity !== undefined) state.opacity *= material.opacity;
    if (material.metallicity !== undefined)
      state.metallicity = material.metallicity;
    if (material.roughness !== undefined) state.roughness = material.roughness;
    if (material.glow) state.glow = this.glowColor(material.glow);
    if (material.texture !== undefined)
      this.applyTextureName(state, material.texture);
    if (material.grain !== undefined) setGrain(state, material.grain);
    if (material.noise !== undefined) setNoise(state, material.noise);
    // The material's own numbers, afresh each time it is named: what a
    // shape before set of them is not this shape's.
    if (material.glsl !== undefined) {
      setGlsl(state, material.glsl);
      state.displacement = material.displacement;
      state.response = material.response;
      state.mask = material.coverageMode === "mask";
      state.blend = material.coverageMode === "blend";
      state.cutout = material.coverageMode === "cutout";
      if (material.shells)
        state.shells = [
          material.shells,
          material.thickness ?? 0,
          false,
          material.lod?.[1] ?? 0,
          material.lod?.[0] ?? 0,
          material.maxWidth ?? 0,
          material.grow ?? "",
          material.segments ?? 1,
          material.maxBend ?? 0,
          !!material.surfaceStrands,
        ];
      state.params = material.params;
      state.stock = material.stock;
    }
    if (material.refraction !== undefined)
      state.refraction = material.refraction ?? undefined;
    if (material.toon !== undefined) state.toon = material.toon ?? undefined;
    if (material.surface)
      state.surface = { ...state.surface, ...material.surface };
    if (material.presetOpacity !== undefined) {
      state.iridescence = material.iridescence;
      state.presetOpacity = material.presetOpacity;
      // A preset is whole: it ends a function in force as it ends a grain
      // and a noise, whether or not it has a pattern of its own to take
      // the function's place (`material gold` has none).
      if (material.glsl === undefined) state.glsl = state.params = undefined;
    }
  }

  /** `params a b c d` for the function in force: all four at once. */
  private applyParams(state: MaterialState, spec: GlslParamsSpec): void {
    const { glsl } = state;
    let arity = glsl === undefined ? 0 : this.glslArities.get(glsl);
    if (glsl !== undefined && arity === undefined)
      this.glslArities.set(glsl, (arity = glslInfo(glsl).arity));
    if ((arity ?? 0) < 5)
      throw paramsError(arity ? PARAMS_OF_THREE : PARAMS_OF_NONE, spec);
    state.params = this.evaluator.evaluateParams(spec);
  }
  private readonly glslArities = new Map<string, number>();

  /** `overlay Name` (or `overlay none`): the named shader's function and
   *  its own numbers, whatever else the shader says: the surface under it
   *  stays the shape's. */
  private applyOverlay(state: MaterialState, spec: OverlaySpec): void {
    if (spec.previous) this.applyOverlay(state, spec.previous);
    const { name, line } = spec;
    if (name === null) {
      state.overlay = undefined;
      return;
    }
    let value: Value;
    try {
      value = this.evaluator.evaluate({ type: "identifier", name });
    } catch {
      throw paramsError(
        `\`overlay ${name}\`: no shader is called \`${name}\` here — define it above (\`define ${name} shader { glsl "…" }\`) or import it (\`import "author/part@1.0" as ${name}\`)`,
        spec,
      );
    }
    if (
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.kind !== "material"
    )
      throw paramsError(
        `\`overlay ${name}\`: \`${name}\` is not a shader — an overlay is a \`define ${name} shader { glsl "…" }\`, or an imported one`,
        spec,
      );
    if ((value as MaterialValue).scatter)
      throw paramsError(
        "A scattering material must be applied with material, not overlay",
        spec,
      );
    const { glsl, params, coverageMode } = value as MaterialValue;
    if (typeof glsl !== "string")
      throw paramsError(
        `\`overlay ${name}\`: \`${name}\` has no \`glsl\` function, and an overlay is one — its colour, roughness and the rest are not laid over a shape`,
        spec,
      );
    if (coverageMode === "cutout")
      throw paramsError(
        "A cutout shader must be the base material, not an overlay",
        spec,
      );
    state.overlay = [
      ...(state.overlay ?? []),
      {
        mask: coverageMode === "mask",
        displacement: value.displacement,
        stock: value.stock,
        name,
        glsl,
        params,
        line,
        blend: coverageMode === "blend",
      },
    ];
  }

  /** Vertex-painted geometry owns its colour independently of the material. */
  private refuseOverlayOver(state: MaterialState, vertexColors: boolean): void {
    const overlay = state.overlay?.[0];
    if (overlay && vertexColors)
      throw paramsError(
        `\`overlay ${overlay.name}\` can not be laid over a shape with colours of its own at each point — remove the vertex colours or end with \`overlay none\``,
        overlay,
      );
  }
  /** Whether a function that is drawn reads `time`. */
  private glslReadsTime = false;
  private hasWeathering = false;
  private imprintEnd = 0;

  private createMaterial(
    node: { properties: ShapeProperties },
    base?: MaterialState,
    vertexColors = false,
    /** Given, the material is shared with every earlier shape whose state
     *  and `share` are the same (`sharedMaterials`): the caller's promise
     *  that nothing changes it for this one shape. */
    share?: string,
  ): THREE.Material {
    // A per-shape property wins; otherwise the enclosing scope's commands
    // apply. Opacity is the colour's alpha times every `opacity` in scope.
    const state = this.materialFor(
      node.properties,
      base ?? this.currentTransform().material,
    );
    // (Read before the key: it warns, as it did for every shape.)
    const refraction = this.refractionFor(state);
    if (share === undefined)
      return this.newMaterial(state, refraction, vertexColors);
    const key = `${materialKey(state)}/${vertexColors}/${share}`;
    const shared = this.sharedMaterials.get(key);
    if (shared) return shared;
    const material = this.newMaterial(state, refraction, vertexColors);
    this.sharedMaterials.set(key, material);
    this.shared.add(material);
    return material;
  }

  private newMaterial(
    state: MaterialState,
    refraction: Refraction | undefined,
    vertexColors: boolean,
  ): THREE.Material {
    this.refuseOverlayOver(state, vertexColors);
    if (state.imprint) {
      if (
        !state.glsl ||
        state.overlay ||
        state.texture ||
        vertexColors ||
        state.shells ||
        state.cutout
      )
        throw Error(
          "imprints requires a single Surface material without overlay, texture, vertex colours, shells or cutout",
        );
      for (const event of state.imprint.events)
        this.imprintEnd = Math.max(
          this.imprintEnd,
          this.compoundEnd,
          event.start + state.imprint.response[3],
        );
    }
    const limit =
      (state.glsl && !state.texture ? (state.displacement ?? 0) : 0) +
      (state.overlay ?? []).reduce((n, o) => n + (o.displacement ?? 0), 0);
    if (
      limit &&
      (refraction ||
        vertexColors ||
        state.toon ||
        state.surface?.displacementmap ||
        !Number.isFinite(Math.fround(limit)))
    )
      throw Error(
        "displacement requires a finite combined limit and a lit surface without vertex colours, refraction, toon or displacementMap",
      );
    const cutout = !!(state.glsl && state.cutout);
    if (
      cutout &&
      (state.overlay ||
        state.texture !== undefined ||
        vertexColors ||
        refraction ||
        state.toon ||
        state.surface?.displacementmap)
    )
      throw new Error(
        "coverageMode cutout needs a single shader without overlay, texture, vertex colours, refraction, toon or displacement",
      );
    const opacity = Math.max(
      0,
      state.alpha *
        state.opacity *
        (refraction ? 1 : (state.presetOpacity ?? 1)),
    );
    const blend =
      this.drawsAllTextures &&
      (state.overlay?.some((o) => o.blend) ||
        (state.glsl && state.blend && !state.texture && !vertexColors));
    const parameters: THREE.MeshStandardMaterialParameters = {
      // Vertex colours multiply the material colour, so a coloured mesh keeps its own.
      color: vertexColors
        ? new THREE.Color(1, 1, 1)
        : (state.color?.clone() ?? new THREE.Color(0.8, 0.8, 0.8)),
      vertexColors,
      opacity: Math.min(1, opacity),
      transparent: opacity < 1,
      ...(blend ? { transparent: true, depthWrite: false } : {}),
      ...(state.metallicity === undefined
        ? {}
        : { metalness: Math.min(1, Math.max(0, state.metallicity)) }),
      ...(state.roughness === undefined
        ? {}
        : { roughness: Math.min(1, Math.max(0, state.roughness)) }),
      ...(state.glow === undefined ? {} : { emissive: state.glow.clone() }),
      flatShading: state.smoothing !== undefined && state.smoothing <= 0,
      wireframe: this.options.wireframe ?? false,
      // Remembered so a shape kept as a value can carry the colour it was given.
      userData: {
        colored: vertexColors || state.color !== undefined,
        ...(cutout ? { [CUTOUT_KEY]: true } : {}),
        ...(cutout && state.shells ? { glslShells: state.shells } : {}),
        // Until `finishTextures`, which draws it or reports it.
        ...(state.texture === undefined || vertexColors
          ? {}
          : { [TEXTURE_KEY]: state.texture }),
        // Likewise; a texture in force is drawn in the grain's place.
        ...(state.grain === undefined ||
        state.texture !== undefined ||
        vertexColors
          ? {}
          : { [GRAIN_KEY]: state.grain }),
        ...(state.noise === undefined ||
        state.texture !== undefined ||
        vertexColors
          ? {}
          : { [NOISE_KEY]: state.noise }),
        ...(state.glsl === undefined ||
        state.texture !== undefined ||
        vertexColors
          ? {}
          : {
              [GLSL_KEY]: state.glsl,
              [GLSL_PARAMS_KEY]: state.params,
              ...(state.stock ? { glslStock: state.stock } : {}),
            }),
        ...(state.weathering ? { weathering: state.weathering } : {}),
        ...(state.imprint ? { imprint: state.imprint } : {}),
        ...(limit ? { reliefLimit: limit } : {}),
        ...(state.mask && state.glsl ? { surfaceMaskBase: true } : {}),
        ...(state.overlay ? { [GLSL_OVERLAY_KEY]: state.overlay } : {}),
        ...(state.toon === undefined || refraction
          ? {}
          : { [TOON_KEY]: state.toon }),
      },
    };
    const f = state.surface;
    if (state.iridescence || f) {
      const material = new THREE.MeshPhysicalMaterial({
        ...parameters,
        ...refraction,
        // A film on its own opts in. Leave the legacy presets' coat and
        // the renderer's default film parameters unchanged unless specified.
        iridescence:
          f?.iridescence ??
          (f?.filmthickness !== undefined || f?.filmior !== undefined
            ? 1
            : (state.iridescence ?? 0)),
        ...(f?.filmthickness === undefined
          ? {}
          : {
              iridescenceThicknessMinimum: f.filmthickness,
              iridescenceThicknessMaximum: f.filmthickness,
            }),
        ...(f?.filmior === undefined ? {} : { iridescenceIOR: f.filmior }),
        clearcoat: f?.clearcoat ?? (state.iridescence ? 0.5 : 0),
        clearcoatRoughness: f?.coatroughness ?? 0.12,
        anisotropy: f?.anisotropy ?? 0,
        anisotropyRotation: (f?.angle ?? 0) * Math.PI,
      });
      if (f) {
        if (f.reflections !== undefined)
          material.userData.localReflection = f.reflections;
        if (f.translucency) material.userData.thinLight = f.translucency;
        material.displacementScale = f.relief ?? 0.05;
        if (f.metalnessmap && state.metallicity === undefined)
          material.metalness = 1;
        if (f.roughnessmap && state.roughness === undefined)
          material.roughness = 1;
        material.userData.surfaceMaps = {
          normalMap: f.normalmap,
          roughnessMap: f.roughnessmap,
          metalnessMap: f.metalnessmap,
          displacementMap: f.displacementmap,
        };
      }
      return material;
    }
    if (!refraction) return new THREE.MeshStandardMaterial(parameters);
    return new THREE.MeshPhysicalMaterial({
      roughness: REFRACTION_ROUGHNESS,
      ...parameters,
      ...refraction,
    });
  }

  /** The refraction a material state is drawn with. A metal lets no light
   *  through, whatever is asked of it. */
  private refractionFor(state: MaterialState): Refraction | undefined {
    const { refraction } = state;
    if (!refraction || refraction.transmission === 0) return undefined;
    if ((state.metallicity ?? 0) <= 0) return refraction;
    this.warn(
      "`refraction` is not drawn on a shape with a `metallicity` above 0: a metal lets no light through",
    );
    return undefined;
  }

  private convertCSG(node: CSGNode): THREE.Object3D {
    if (node.children.length === 0) {
      return new THREE.Group();
    }

    // Save the transform state BEFORE entering block - CSG result will be positioned here
    const savedMatrix = this.currentTransform().matrix.clone();

    // Declared outside the try so the error path can free whatever had
    // been built before the failure. Everything in here exists only to feed the
    // CSG evaluator — the children, their clones, the Brushes, and every
    // intermediate `evaluate()` result — and none of it ever enters the scene,
    // so scene teardown never reclaims it.
    const scratch: THREE.Object3D[] = [];

    try {
      const csgEvaluator = new CSGEvaluator();

      // CSG blocks create both symbol and transform scopes
      // Blocks start at identity - shapes are relative to block origin
      this.symbols.pushScope();
      this.pushTransform();
      // The matching pops live in the `finally` below, so a throw mid-collection
      // unwinds the frames before the error propagates to the caller.

      // Reset to identity for block's local coordinate space. The MATRIX only:
      // an enclosing `color` is not a coordinate, and clearing it made
      // `color 1 0 0` apply to a plain `cube` but not to a `difference` beside
      // it. `pushTransform` already cloned the inherited colour.
      this.resetFrame();

      const meshes: THREE.Mesh[] = [];
      this.shapeDepth++;
      try {
        for (const child of node.children) {
          // A path is a 2D outline with no volume. Feeding a degenerate operand
          // to the CSG evaluator yields garbage geometry or an internal throw,
          // and the fallback that used to absorb that is gone — so refuse it
          // with a message that names the fix.
          if (child.type === "path") {
            throw new Error(
              "A `path` has no volume and cannot be a CSG operand — wrap it in `extrude`, `lathe` or `fill`",
            );
          }
          // Operands go to the operation, not to a function's result sink.
          const object = this.captureValues(null, () =>
            this.convertNode(child),
          );
          // `convertNode` returns null for the commands that only change state
          // (`translate`, `color`, `define`, `detail`, …), so nothing may be
          // read off it before this guard.
          if (!object) continue;
          scratch.push(object);
          // Duck-typed rather than `instanceof`: a plugin bundle can load its
          // own copy of three, and then the host's Mesh/Group fail every
          // `instanceof` here while behaving exactly like one.
          if ((object as THREE.Mesh).isMesh) {
            // Clone the mesh to avoid modifying the original
            const clonedMesh = (object as THREE.Mesh).clone();
            clonedMesh.updateMatrixWorld(true);
            meshes.push(clonedMesh);
          } else if ((object as THREE.Group).isGroup) {
            // Preserve parent transforms when flattening nested builder groups.
            object.updateMatrixWorld(true);
            object.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const clonedMesh = (obj as THREE.Mesh).clone();
                obj.matrixWorld.decompose(
                  clonedMesh.position,
                  clonedMesh.quaternion,
                  clonedMesh.scale,
                );
                clonedMesh.updateMatrixWorld(true);
                meshes.push(clonedMesh);
              }
            });
          }
        }
      } finally {
        // Pop scopes - transforms and symbols. In a `finally` so a child that
        // throws (a budget refusal, a bad expression) cannot leave the frame
        // behind for whatever runs next.
        this.shapeDepth--;
        this.popTransform();
        this.symbols.popScope();
      }

      if (meshes.length === 0) {
        return new THREE.Group();
      }

      scratch.push(...meshes);

      const firstMesh = at(meshes, 0);
      const first = {
        triangles: triangleCount(firstMesh.geometry),
        volume: placedVolume(firstMesh),
        box: placedBox(firstMesh.geometry, firstMesh.matrixWorld),
      };

      const custom = this.csgEvaluator();
      const evaluated =
        custom &&
        this.evaluateCSGWith(custom, node.operation, meshes, savedMatrix);
      if (evaluated) {
        // The geometry is still in the block's space: the placement is the
        // mesh's matrix. A block the evaluator left out is an empty group.
        const geometry = (evaluated as THREE.Mesh).isMesh
          ? (evaluated as THREE.Mesh).geometry
          : undefined;
        this.recordCsg(node, meshes.length, first, {
          triangles: geometry ? triangleCount(geometry) : 0,
          volume: geometry ? Math.abs(signedVolume(geometry)) : 0,
          box: geometry ? placedBox(geometry) : new THREE.Box3(),
        });
        disposeScratch(scratch, evaluated);
        return evaluated;
      }

      // Convert meshes to Brushes with materials
      const brushes = meshes.map((mesh) => {
        const brush = new Brush(mesh.geometry, mesh.material);
        brush.position.copy(mesh.position);
        brush.rotation.copy(mesh.rotation);
        brush.scale.copy(mesh.scale);
        brush.updateMatrixWorld(true);
        return brush;
      });
      scratch.push(...brushes);

      // Perform CSG operation
      const firstBrush = brushes[0];
      if (firstBrush === undefined)
        throw new Error("CSG operation needs at least one child shape");
      let result = firstBrush;
      // The results this block's booleans produced and are still holding,
      // with the vertices each was charged. Only the latest survives a step:
      // charging and keeping every intermediate made a union of n parts cost
      // ~n^2 vertices rather than its own size, which is how a lattice
      // `union` hit the vertex ceiling. Operands are not in here — they are
      // charged where they were built and freed with the scratch at the end.
      const intermediates = new Map<Brush, number>();
      const produce = (brush: Brush): Brush => {
        const count = brush.geometry.getAttribute("position")?.count ?? 0;
        this.chargeAllocated(count);
        intermediates.set(brush, count);
        return brush;
      };
      // Free every intermediate but `keep` and give back its charge. By
      // geometry only: materials are the operands', still in use.
      const releaseIntermediates = (keep: Brush): void => {
        for (const [brush, count] of intermediates) {
          if (brush === keep) continue;
          brush.geometry.dispose();
          this.vertexCount -= count;
          intermediates.delete(brush);
          // Dropped from `scratch` too: dispose() frees GPU buffers only, and
          // a reference there would keep its vertex arrays and BVH alive until
          // the block ends — the memory the charge was just refunded for.
          for (let k = scratch.length - 1; k >= 0; k--)
            if (scratch[k] === brush) scratch.splice(k, 1);
        }
      };

      for (let i = 1; i < brushes.length; i++) {
        const brush = brushes[i];
        if (brush === undefined) continue;
        // The clock is otherwise checked only between scene nodes, and a whole
        // fold is one node. Once intermediates stopped piling up against the
        // vertex ceiling, that ceiling no longer cut a big union short: a
        // 200-part lattice ran for minutes. One boolean cannot be interrupted,
        // but the next is not started.
        this.checkDuration();

        // Every `evaluate()` allocates a fresh geometry; the operands are
        // recorded for the final cleanup, the result is an intermediate.
        const evaluate = (
          a: Brush,
          b: Brush,
          operation: typeof ADDITION | typeof SUBTRACTION | typeof INTERSECTION,
        ): Brush => {
          scratch.push(a, b);
          const produced = csgEvaluator.evaluate(a, b, operation);
          scratch.push(produced);
          return produce(produced);
        };

        switch (node.operation) {
          case "union":
            result = evaluate(result, brush, ADDITION);
            break;
          case "difference":
            result = evaluate(result, brush, SUBTRACTION);
            break;
          case "intersection":
            result = evaluate(result, brush, INTERSECTION);
            break;
          case "xor": {
            // XOR = (A - B) + (B - A)
            const aMinusB = evaluate(
              result.clone(),
              brush.clone(),
              SUBTRACTION,
            );
            const bMinusA = evaluate(
              brush.clone(),
              result.clone(),
              SUBTRACTION,
            );
            result = evaluate(aMinusB, bMinusA, ADDITION);
            break;
          }
          case "stencil": {
            // Split only A's surface. Solid subtraction would add unwanted
            // cut faces inside A; hollow operations preserve its volume.
            const outside = evaluate(result, brush, HOLLOW_SUBTRACTION);
            const inside = evaluate(result, brush, HOLLOW_INTERSECTION);
            inside.material = Array.isArray(brush.material)
              ? at(brush.material, 0)
              : brush.material;
            inside.geometry.clearGroups();
            inside.geometry.addGroup(
              0,
              inside.geometry.index?.count ??
                inside.geometry.getAttribute("position").count,
              0,
            );
            const parts = [outside, inside];
            const geometries = parts.map((part) =>
              part.geometry.clone().applyMatrix4(part.matrixWorld),
            );
            try {
              const geometry = mergeGeometries(geometries);
              if (!geometry)
                throw new Error("Could not combine stencil surfaces");
              const materials: THREE.Material[] = [];
              let offset = 0;
              for (const part of parts) {
                for (const group of part.geometry.groups)
                  geometry.addGroup(
                    offset + group.start,
                    group.count,
                    materials.length + (group.materialIndex ?? 0),
                  );
                materials.push(
                  ...(Array.isArray(part.material)
                    ? part.material
                    : [part.material]),
                );
                offset +=
                  part.geometry.index?.count ??
                  part.geometry.getAttribute("position").count;
              }
              result = produce(new Brush(geometry, materials));
              scratch.push(result);
            } finally {
              geometries.forEach((geometry) => geometry.dispose());
            }
            break;
          }
        }
        releaseIntermediates(result);
      }

      // Ensure the result has a proper material
      if (!result.material) {
        result.material = firstBrush.material;
      }

      // Measured before the block is placed, so in the operands' space.
      result.updateMatrixWorld(true);
      this.recordCsg(node, meshes.length, first, {
        triangles: triangleCount(result.geometry),
        volume: placedVolume(result),
        box: placedBox(result.geometry, result.matrixWorld),
      });

      // Apply saved transform to position the CSG result in world space
      result.applyMatrix4(savedMatrix);
      result.updateMatrixWorld(true);

      // Free the operands. By RESOURCE, not by identity: with a single child
      // the result IS the operand, and `mesh.clone()` shares geometry and
      // material with its source, so an identity check would free buffers the
      // returned object still draws with.
      disposeScratch(scratch, result);

      return result;
    } catch (error) {
      disposeScratch(scratch, new THREE.Group());
      // A failed boolean must not silently display its uncombined operands.
      throw error;
    }
  }

  private convertForLoop(node: ForLoopNode): THREE.Group {
    const group = new THREE.Group();

    // Symbols are scoped to the loop; transforms and materials are not.
    return this.inSymbolScope(group, () => {
      // A range or a tuple; both go through the same bounded expansion, so
      // neither form can run the body more times than the budget allows.
      for (const value of this.iterations(node.iterable)) {
        this.symbols.set(node.variable, value);
        // Convert body nodes directly - no iteration sub-groups.
        // Transforms accumulate across iterations within the loop scope.
        this.addChildren(group, node.body);
      }
    });
  }

  /** Expand a loop's iterable without materialising an absurd range first:
   *  the walk stops at the budget rather than after allocating past it. */
  private iterations(iterable: Expression): Value[] {
    return iterationValues(
      this.evaluator.evaluate(iterable),
      this.maxLoopIterations,
      () =>
        new ShapeScriptLimitError(
          `Mulmo3DScript loop exceeds ${this.maxLoopIterations} iterations — narrow the range or increase the step`,
        ),
    );
  }

  private convertIf(node: IfNode): THREE.Group {
    const group = new THREE.Group();

    // Evaluated BEFORE the scope is pushed, as it always was.
    const condition = this.evaluator.evaluateToBoolean(node.condition);

    return this.inSymbolScope(group, () =>
      this.addChildren(
        group,
        condition ? node.thenBody : (node.elseBody ?? []),
      ),
    );
  }

  private convertSwitch(node: SwitchNode): THREE.Group {
    const group = new THREE.Group();

    // Evaluate switch value
    const switchValue = this.evaluator.evaluate(node.value);

    return this.inSymbolScope(group, () => {
      const matched = node.cases.find((caseNode) =>
        caseNode.values.some((caseValue) =>
          valuesEqual(switchValue, this.evaluator.evaluate(caseValue)),
        ),
      );
      this.addChildren(
        group,
        matched ? matched.body : (node.defaultCase ?? []),
      );
    });
  }

  private handleDefine(node: DefineNode): void {
    if (node.sound) {
      if (this.nodeDepth > 1)
        throw new Error("Define sounds at the scene root");
      this.soundSchedule.define(node.name, node.sound);
    }
    if (node.rule) return;
    // A value or a function is the evaluator's; a custom shape block is kept
    // here, since its body is scene nodes.
    // An effect definition is already in the blocks that named it (the parser).
    if (node.shader && !/^(material|aurora)$/.test(node.shader)) return;
    if (node.shader) {
      // Evaluated where only the built-ins are, so it means the same anywhere.
      this.symbols.set(
        node.name,
        this.symbols.isolated(() => this.shaderValue(node)),
      );
      return;
    }
    if (this.evaluator.define(node)) return;
    if (node.body !== undefined || node.options !== undefined) {
      // A generator is refused here for what a catalog would refuse it for,
      // called or not.
      if (node.generator) generatorInputsOf(node);
      // Custom shape definition: define shape { ... }
      // Store the entire node for later instantiation
      // Note: We cast to Value since SymbolTable expects Value, but we know it's a DefineNode
      this.symbols.set(node.name, node as unknown as Value);
    }
  }

  /** A `define … shader { … }` as a material, or a `define … aurora { … }`
   *  as the fields a `sky` reads, each a number a sky of its own accepts. */
  private shaderValue(node: DefineNode): Value {
    if (!node.fields) return this.evaluator.evaluate(node.value as Expression);
    const read = (...args: [string, Expression, number]) =>
      this.fieldNumbers(...args);
    const fields: SceneField[] = [
      { name: "aurora.", value: { type: "number", value: 1 } },
      ...node.fields.map(({ name, value }) => ({
        name: "aurora." + name,
        value: {
          type: "number" as const,
          value: Number(read(name, value, 1)[0]),
        },
      })),
    ];
    new Atmosphere().add("sky", fields, read);
    return { kind: "aurora", fields };
  }

  private convertCustomShape(node: CustomShapeNode): THREE.Object3D | null {
    // Look up the custom shape definition
    const definition = this.symbols.get(node.name);

    // A symbol holding a shape value (`define ico icosphere { … }` then `ico`)
    // is placed, with the call's options as its placement.
    if (definition !== undefined && isShapeValue(definition)) {
      const group = new THREE.Group();
      return this.inScope(group, () => {
        this.applyPlacement(
          this.currentTransform().matrix,
          node.properties as ShapeProperties,
        );
        const placed = this.placeValue(definition);
        if (placed) group.add(placed);
        const decal = (node.properties as ShapeProperties).decal;
        if (decal) this.stamp(group, this.currentTransform().matrix, decal);
      });
    }

    if (definition === undefined)
      throw new Error(`Unknown shape: ${node.name}`);
    // A plain value named as a statement: the result a function body ends
    // with, collected there; anywhere else an unused value.
    if (
      typeof definition !== "object" ||
      Array.isArray(definition) ||
      !("type" in definition)
    )
      return this.placeValue(definition);

    const defineNode = definition as unknown as DefineNode;

    if (!defineNode.body) {
      throw new Error(`Custom shape '${node.name}' has no body`);
    }

    // Same scope handling as every other group builder: a body node that throws
    // must not strand the group (a custom shape can be a CSG operand, where
    // nothing downstream ever sees it) or leave the frames behind.
    if (this.customShapeDepth >= MAX_CUSTOM_SHAPE_DEPTH) {
      throw new Error(
        `Custom shape \`${node.name}\` recursed more than ${MAX_CUSTOM_SHAPE_DEPTH} levels deep`,
      );
    }
    const group = new THREE.Group();
    const body = defineNode.body;
    const { position, orientation, rotation, size, name, decal, ...rest } =
      node.properties as ShapeProperties & Record<string, unknown>;
    // The call's option values are the CALLER's expressions, evaluated in the
    // caller's scope before the body's own options exist. Evaluated inside, a
    // recursive `branch { depth depth - 1 }` read the body's default `depth`,
    // never counted down, and overflowed the stack.
    const overrides = this.evaluateOptionOverrides(rest);
    // A generator's inputs are typed: a call gives each a value of its type.
    const inputs = defineNode.generator
      ? generatorInputsOf(defineNode)
      : undefined;
    if (inputs)
      for (const [key, value] of overrides)
        checkGeneratorOverride(node.name, inputs, key, value);
    // A definition placed where grass and terrain may stand passes that on to
    // its body's own lines, with models of its own for a `target` to name:
    // a part does not reach the scene's.
    // (Its body's lines only: not what an option's default builds.)
    const { groundDepth, terrainModels, groundCount } = this;
    const grounded = this.nodeDepth === groundDepth;
    this.customShapeDepth++;
    try {
      return this.inScope(group, () => {
        // The standard options place the block's output, as on any shape; the
        // material ones set the scope its body runs in.
        this.applyPlacement(this.currentTransform().matrix, {
          position,
          orientation,
          rotation,
          size,
        } as ShapeProperties);
        // The placement is the frame the body runs in: an `orientation` in
        // the body turns within it, and does not undo where the call put it.
        this.currentTransform().base.copy(this.currentTransform().matrix);
        this.currentTransform().material = this.materialFor(
          rest as MaterialProperties,
          this.currentTransform().material,
        );
        if (name !== undefined)
          group.name = String(this.evaluator.evaluate(name as Expression));
        const drawBody = () => {
          // (A generator's defaults are the ones a catalog reads: constants.)
          if (inputs)
            for (const input of inputs)
              this.symbols.set(
                input.name,
                input.type === "vector" ? [...input.default] : input.default,
              );
          else
            for (const option of defineNode.options ?? []) {
              this.symbols.set(
                option.name,
                this.evaluator.evaluate(option.defaultValue),
              );
            }
          for (const [key, value] of overrides) this.symbols.set(key, value);
          // Convert the body, under the call's own `detail` / `smoothing`.
          this.withShapeOptions(rest as ShapeProperties, () => {
            if (grounded) {
              this.groundDepth = this.nodeDepth + 1;
              this.terrainModels = new Map();
            }
            try {
              this.addChildren(group, body);
            } finally {
              this.groundDepth = groundDepth;
              this.terrainModels = terrainModels;
            }
          });
        };
        if (defineNode.part) {
          for (const [key] of overrides)
            if (!defineNode.options?.some((o) => o.name === key))
              throw Error("Unknown part option " + key);
          this.symbols.isolated(drawBody);
        } else drawBody();
        // (A decal redraws each surface with a material of its own: not the
        // turf's or the survey's.)
        if (decal && this.groundCount > groundCount)
          throw Error(
            `\`${node.name}\` draws grass or terrain, which take no decal`,
          );
        if (decal) this.stamp(group, this.currentTransform().base, decal);
      });
    } finally {
      this.customShapeDepth--;
    }
  }

  /** The non-standard options of a custom shape call, evaluated where the
   *  call is written. */
  private evaluateOptionOverrides(
    rest: Record<string, unknown>,
  ): [string, Value][] {
    return Object.entries(rest)
      .filter(([key]) => !(key in STANDARD_KEYS))
      .map(([key, value]) => [
        key,
        this.evaluator.evaluate(value as Expression),
      ]);
  }

  /** Post-multiply a shape's `position` / `orientation` / `size` into a frame. */
  private applyPlacement(
    matrix: THREE.Matrix4,
    properties: ShapeProperties,
  ): void {
    const position = properties.position
      ? new THREE.Vector3(...this.evaluateVector3(properties.position))
      : new THREE.Vector3();
    const rotation = properties.orientation ?? properties.rotation;
    const quaternion = rotation
      ? this.rotationOf(rotation)
      : new THREE.Quaternion();
    const scale = properties.size
      ? new THREE.Vector3(...this.evaluateSize(properties.size))
      : new THREE.Vector3(1, 1, 1);
    matrix.multiply(new THREE.Matrix4().compose(position, quaternion, scale));
  }

  private pushTransform(): void {
    const current = this.currentTransform();
    this.transformStack.push({
      font: current.font,
      fontWeight: current.fontWeight,
      matrix: current.matrix.clone(),
      base: current.matrix.clone(),
      material: cloneMaterialState(current.material),
    });
  }

  /** The scope's frame back at the origin, for a block whose children are
   *  placed relative to the block itself. */
  private resetFrame(): void {
    const transform = this.currentTransform();
    transform.matrix.identity();
    transform.base.identity();
  }

  private popTransform(): void {
    if (this.transformStack.length > 1) {
      this.transformStack.pop();
    }
  }

  private currentTransform(): TransformState {
    const top = this.transformStack[this.transformStack.length - 1];
    // Empty stack — hand back a fresh identity transform.
    return (
      top ?? {
        matrix: new THREE.Matrix4(),
        base: new THREE.Matrix4(),
        material: {
          color: undefined,
          alpha: 1,
          opacity: 1,
          metallicity: undefined,
          roughness: undefined,
          glow: undefined,
          smoothing: undefined,
        },
      }
    );
  }

  private applyCurrentTransform(object: THREE.Object3D): void {
    const transform = this.currentTransform();
    object.applyMatrix4(transform.matrix);
  }

  private applyExplicitTransforms(
    object: THREE.Object3D,
    properties: ShapeProperties,
    scaleBySize = false,
  ): void {
    if (properties.position) {
      const pos = this.evaluateVector3(properties.position);
      object.position.set(...pos);
    }

    // `orientation` is upstream's name; `rotation` is kept as an alias.
    const orientation = properties.orientation ?? properties.rotation;
    if (orientation) {
      object.quaternion.copy(this.rotationOf(orientation));
    }
    if (scaleBySize && properties.size)
      object.scale.set(...this.evaluateSize(properties.size));
    if (properties.name !== undefined)
      object.name = String(this.evaluator.evaluate(properties.name));
  }

  /** An upstream rotation value as a quaternion.
   *
   *  `roll yaw pitch` are HALF-TURNS (0.5 = 90°) about Z, Y and X, applied in
   *  that order, and positive is clockwise looking down each axis toward the
   *  origin — Euclid stores the negated angle, so the sign is flipped here to
   *  match. A lone number is a roll (`orientation 0.25` = 45° about Z, not a
   *  uniform tuple like `size`), and four numbers are `angle x y z`. */
  private rotationOf(value: Expression | Vector3): THREE.Quaternion {
    const components = this.rotationComponents(value);
    if (components.length === 4) {
      const [angle = 0, x = 0, y = 0, z = 0] = components;
      // Scale by the largest component first: `lengthSq` of `1e200` overflows
      // to infinity and `normalize` would collapse a valid axis to zero.
      const largest = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
      if (largest === 0) throw new Error("Rotation axis must not be zero");
      const axis = new THREE.Vector3(
        x / largest,
        y / largest,
        z / largest,
      ).normalize();
      return new THREE.Quaternion().setFromAxisAngle(axis, -angle * Math.PI);
    }
    const [roll = 0, yaw = 0, pitch = 0] = components;
    return orientationQuaternion(roll, yaw, pitch);
  }

  private rotationComponents(value: Expression | Vector3): number[] {
    const raw: Value =
      Array.isArray(value) && typeof value[0] === "number"
        ? (value as number[])
        : this.evaluator.evaluate(value as Expression);
    const components = (Array.isArray(raw) ? raw : [raw]).map((component) =>
      typeof component === "number" ? component : Number.NaN,
    );
    if (
      components.length === 0 ||
      components.length > 4 ||
      !components.every(Number.isFinite)
    ) {
      throw new Error(
        "Expected a rotation of 1 to 3 half-turn components (roll yaw pitch) or an angle and an axis (angle x y z)",
      );
    }
    return components;
  }

  private handleDetail(node: DetailNode): void {
    const requested = this.evaluateNumber(node.value);
    // NaN survives both comparisons of a naive clamp, and a fractional segment
    // count silently truncates inside three.js — normalise here so every
    // geometry below gets an integer in range.
    this.detailLevel = Number.isFinite(requested)
      ? Math.min(MAX_DETAIL, Math.max(MIN_DETAIL, Math.floor(requested)))
      : MIN_DETAIL;
    // Also add 'detail' as a variable so it can be referenced in expressions.
    // The CLAMPED value, so an expression reading `detail` agrees with what was
    // actually drawn.
    this.symbols.set("detail", this.detailLevel);
  }

  private handleColorCommand(node: ColorNode): void {
    this.applyColor(
      this.currentTransform().material,
      this.evaluateRGBA(node.value),
    );
  }

  private handleMaterialCommand(node: MaterialNode): void {
    const state = this.currentTransform().material;
    switch (node.property) {
      case "opacity":
        state.opacity *= this.evaluateNumber(node.value);
        break;
      case "metallicity":
        state.metallicity = this.evaluateNumber(node.value);
        break;
      case "roughness":
        state.roughness = this.evaluateNumber(node.value);
        break;
      case "glow":
        state.glow = this.glowColor(this.evaluator.evaluate(node.value));
        break;
      case "texture":
        this.applyTextureName(state, this.evaluator.evaluate(node.value));
        break;
      case "material":
        this.applyMaterialValue(state, this.evaluator.evaluate(node.value));
        break;
      case "grain":
        if (node.grain)
          setGrain(state, this.evaluator.evaluateGrain(node.grain));
        break;
      case "noise":
        if (node.noise)
          setNoise(state, this.evaluator.evaluateNoise(node.noise));
        break;
      case "refraction":
        if (node.refraction)
          state.refraction =
            this.evaluator.evaluateRefraction(node.refraction) ?? undefined;
        break;
      case "toon":
        if (node.toon)
          state.toon = this.evaluator.evaluateToon(node.toon) ?? undefined;
        break;
      case "glsl":
        // Null is `glsl none`; a line always says one or the other.
        if (node.glsl !== undefined) setGlsl(state, node.glsl);
        break;
      case "params":
        if (node.params) this.applyParams(state, node.params);
        break;
    }
  }

  private handleRotateCommand(node: RotateNode): void {
    const transform = this.currentTransform();
    // Post-multiplied, so the rotation is in the current local frame — the
    // same composition as upstream's `Transform.rotated(by:)`.
    transform.matrix.multiply(
      new THREE.Matrix4().makeRotationFromQuaternion(
        this.rotationOf(node.value),
      ),
    );
  }

  private handleOrientationCommand(node: OrientationNode): void {
    const transform = this.currentTransform();

    // Orientation sets the scope's rotation, not cumulative like rotate: a
    // second one replaces the first. It is the rotation WITHIN the frame the
    // scope began in, as upstream's is a block's own orientation in its
    // parent. Replacing the whole accumulated rotation dropped the turn of
    // every enclosing block, so a `group { orientation … }` inside a turned
    // group came out square to the world and askew to its siblings.
    const base = transform.base;
    // A frame scaled to nothing has no inverse; there the turn is the whole of
    // it, as before. Not a threshold: the determinant is the product of the
    // three scales, and a model scaled to a millionth is still a frame.
    const determinant = base.determinant();
    const local =
      determinant !== 0 && Number.isFinite(determinant)
        ? base.clone().invert().multiply(transform.matrix)
        : undefined;
    // Decompose to preserve position and scale
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    (local ?? transform.matrix).decompose(
      position,
      new THREE.Quaternion(),
      scale,
    );
    const turned = new THREE.Matrix4().compose(
      position,
      this.rotationOf(node.value),
      scale,
    );
    transform.matrix.copy(local ? base.clone().multiply(turned) : turned);
  }

  private handleTranslateCommand(node: TranslateNode): void {
    const transform = this.currentTransform();
    const [x, y, z] = this.evaluateTranslateVector(node.value);
    if (![x, y, z].every(Number.isFinite))
      throw new Error("Expected finite translation components");
    const translationMatrix = new THREE.Matrix4().makeTranslation(x, y, z);
    transform.matrix.multiply(translationMatrix);
  }

  private handleScaleCommand(node: ScaleNode): void {
    const scale = this.evaluateSize(node.value);
    const transform = this.currentTransform();
    const scaleMatrix = new THREE.Matrix4().makeScale(
      scale[0],
      scale[1],
      scale[2],
    );
    transform.matrix.multiply(scaleMatrix);
  }

  /** Refuse a contour that encloses nothing.
   *
   *  `ShapeGeometry` over a single `point` triangulates to zero triangles, and
   *  `ExtrudeGeometry` over collinear points sweeps a ribbon with no volume —
   *  both used to pass validation as a successful visualization and then
   *  present an empty viewport, which is worse than a diagnostic naming the
   *  path. Sampled at the same resolution the geometry will use, so a curve
   *  that only looks flat at low detail is not rejected. */
  private requireEnclosedArea(
    shape: THREE.Shape,
    command: string,
  ): THREE.Shape {
    const points = shape.getPoints(SHAPE_GEOMETRY_CURVE_SEGMENTS);
    const area = THREE.ShapeUtils.area(points);
    // `NaN` fails EVERY comparison, so a path whose coordinates overflowed to
    // infinity while accumulating would sail past a bare `< DEGENERATE_AREA`.
    if (!Number.isFinite(area))
      throw new Error(
        `\`${command}\` needs finite path coordinates — these overflow`,
      );
    if (points.length < 3 || Math.abs(area) < DEGENERATE_AREA) {
      throw new Error(
        `\`${command}\` needs a path that encloses an area — this one has fewer than three distinct points, or they are collinear`,
      );
    }
    return shape;
  }

  /** `size` on an extrude: X and Y scale the profile, Z is the depth. The
   *  depth goes into the geometry (centred on the profile plane, as
   *  upstream), so the mesh keeps a unit Z scale. */
  private extrudeProperties(node: ExtrudeNode): {
    depth: number;
    properties: ShapeProperties;
  } {
    const size = node.properties.size
      ? this.evaluateSize(node.properties.size)
      : [1, 1, 1];
    const depth = size[2] || 1;
    return {
      depth,
      properties: { ...node.properties, size: [size[0] ?? 1, size[1] ?? 1, 1] },
    };
  }

  private convertExtrude(node: ExtrudeNode): THREE.Mesh {
    return this.withShapeOptions(node.properties, () => {
      if (node.along) {
        const swept = this.convertExtrudeAlong(node, node.along);
        EXTRUDES.set(swept, { along: true });
        return swept;
      }
      const { depth, properties } = this.extrudeProperties(node);
      if (!node.path) {
        const outlines: ExtrudedOutline[] = [];
        let openPaths = 0;
        const built = this.buildFromChildren(
          { children: node.children ?? [], properties },
          (meshes, lines) => {
            const shapes = meshes.flatMap((mesh) => this.planarShapes(mesh));
            if (!shapes.length && !lines.length)
              throw new Error("Extrude requires a path or planar shape");
            outlines.push(...shapes.map((shape) => outlineOf(shape, 1)));
            openPaths = lines.length;
            for (const shape of shapes) this.chargePathEstimate(shape, 1, 12);
            const solids = shapes.length
              ? [
                  new THREE.ExtrudeGeometry(shapes, {
                    depth,
                    bevelEnabled: false,
                    curveSegments: 1,
                  }).translate(0, 0, -depth / 2),
                ]
              : [];
            // An open path extrudes to a wall along it, with no caps.
            const walls = lines.map((line) =>
              ribbonGeometry(linePoints(line), depth),
            );
            const parts = [...solids, ...walls];
            for (const part of parts)
              this.chargeEstimate(part.getAttribute("position").count);
            return mergeOwnedParts(parts);
          },
        );
        EXTRUDES.set(built, {
          along: false,
          outlines,
          walls: openPaths,
          depth,
          frame: undefined,
          placed: built.matrix.clone(),
        });
        return built;
      }
      return this.withPathDetail(() => {
        const path = defined(node.path, "the fill's path");
        const points = this.collectPathPoints(path);
        const shape = this.shapeFromPathPoints(points);
        const curveSegments = Math.max(1, Math.floor(this.detailLevel / 4));
        this.chargePathEstimate(
          shape,
          curveSegments,
          EXTRUDE_VERTICES_PER_POINT,
        );
        // An open path extrudes to a wall along it; a closed one to a solid
        // centred on the profile plane (±depth / 2), as upstream extrudes.
        const closed = isClosedPath(points);
        const geometry = closed
          ? new THREE.ExtrudeGeometry(
              this.requireEnclosedArea(shape, "extrude"),
              { depth, bevelEnabled: false, curveSegments },
            ).translate(0, 0, -depth / 2)
          : ribbonGeometry(
              this.finitePoints(shape.getPoints(curveSegments)),
              depth,
            );
        const frame = this.pathFrame(path);
        const built = this.finishMesh(
          frame ? geometry.applyMatrix4(frame) : geometry,
          { properties },
        );
        EXTRUDES.set(built, {
          along: false,
          outlines: closed ? [outlineOf(shape, curveSegments)] : [],
          walls: closed ? 0 : 1,
          depth,
          frame,
          placed: built.matrix.clone(),
        });
        return built;
      });
    });
  }

  /** Path samples as 3D points, refused when they would not survive the trip
   *  into a Float32 position attribute. */
  private finitePoints(points: readonly THREE.Vector2[]): THREE.Vector3[] {
    const drawable = (value: number) =>
      Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;
    if (!points.every((point) => drawable(point.x) && drawable(point.y)))
      throw new Error("`path` needs finite path coordinates — these overflow");
    return points.map((point) => new THREE.Vector3(point.x, point.y, 0));
  }

  /** `extrude { section … along path }`: every planar child is a section swept
   *  along the path — its +Z turned to the path's tangent — and the sections
   *  are joined into one solid, capped at the ends of an open path. `size`
   *  scales the result as a whole, as on any shape. */
  private convertExtrudeAlong(node: ExtrudeNode, along: SceneNode): THREE.Mesh {
    return this.buildFromChildren(
      { children: node.children ?? [], properties: node.properties },
      (meshes) => {
        const sections = meshes.map((mesh) => this.sectionOf(mesh));
        if (!sections.length)
          throw new Error("`extrude … along` needs a planar section to sweep");
        const { points, closed } = this.sweepPathOf(along);
        this.chargeEstimate(
          sections.reduce(
            (sum, section) => sum + section.length * points.length,
            0,
          ),
        );
        const parts = sections.map((section) =>
          loftGeometry(sweepRings(section, points, closed), closed),
        );
        return mergeOwnedParts(parts);
      },
    );
  }

  /** A planar child's perimeter as a section in the XY plane, wound
   *  counter-clockwise so the swept walls face outward. */
  private sectionOf(mesh: THREE.Mesh): THREE.Vector3[] {
    const ring = profileOf(mesh);
    if (ring.some((p) => Math.abs(p.z) > 1e-5))
      throw new Error("`extrude … along` sections must lie in the XY plane");
    return THREE.ShapeUtils.isClockWise(
      ring.map((p) => new THREE.Vector2(p.x, p.y)),
    )
      ? ring.reverse()
      : ring;
  }

  /** The points of the `along` path — a stroke for an open path, a planar
   *  shape's perimeter for a closed one — built in a scratch group. */
  private sweepPathOf(along: SceneNode): {
    points: THREE.Vector3[];
    closed: boolean;
  } {
    const temporary = new THREE.Group();
    const charged = this.vertexCount;
    try {
      const { meshes, lines } = this.buildOperands(temporary, [along]);
      if (meshes.length + lines.length !== 1)
        throw new Error("`along` needs exactly one path");
      const line = lines[0];
      const points = line ? linePoints(line) : profileOf(at(meshes, 0));
      if (points.length < 2)
        throw new Error("`along` needs a path with at least two points");
      return { points, closed: line === undefined };
    } finally {
      disposeObject3D(temporary);
      this.vertexCount = charged;
    }
  }

  private buildPath(pathNode: PathNode): THREE.Shape {
    return this.shapeFromPathPoints(this.collectPathPoints(pathNode));
  }

  /** Bake the path's own `position` / `orientation` / `size` into geometry
   *  built from it. Baked rather than set on the mesh so the consuming
   *  builder's own options (an `extrude { position … }`) still apply on top,
   *  the way they do upstream where the path is a placed shape. */
  private placePath<T extends THREE.BufferGeometry>(
    geometry: T,
    pathNode: PathNode,
  ): T {
    const frame = this.pathFrame(pathNode);
    return frame ? geometry.applyMatrix4(frame) : geometry;
  }

  /** The path's own `position` / `orientation` / `size` as one matrix, read
   *  once (its expressions may draw random numbers). Nothing for a path with
   *  no properties. */
  private pathFrame(pathNode: PathNode): THREE.Matrix4 | undefined {
    const properties = pathNode.properties;
    if (!properties) return undefined;
    const frame = new THREE.Matrix4();
    this.applyPlacement(frame, properties);
    return frame;
  }

  /** Run the path's commands and return its points in path space.
   *
   *  Coordinates are ABSOLUTE, as upstream: `point 1 0` is at x=1 however many
   *  points came before it. What `translate`, `rotate` and `scale` move is the
   *  path's local frame, which every later point is placed through — so
   *  `for 0 to 8 { curve 0 1 rotate 1 / 8 }` walks a semicircle. The frame is
   *  post-multiplied like the shape transform, and checked after every command
   *  because individually finite operands can still overflow it. */
  private collectPathPoints(pathNode: PathNode): PathPoint[] {
    const frame = new THREE.Matrix4();
    const points: PathPoint[] = [];
    let corners = false;

    const place = (command: PointCommand | CurveCommand) => {
      if (
        command.z !== undefined &&
        Math.abs(this.evaluateNumber(command.z)) > PATH_POINT_EPSILON
      ) {
        throw new Error(
          "Paths here are planar — a `point` / `curve` may not have a nonzero third coordinate",
        );
      }
      this.placePathPoint(
        frame,
        points,
        this.evaluateNumber(command.x),
        this.evaluateNumber(command.y),
        command.type === "curve" && !corners,
      );
    };
    const move = (step: THREE.Matrix4) => {
      frame.multiply(step);
      if (!frame.elements.every(Number.isFinite)) {
        throw new Error(
          "Path transform overflowed to a non-finite value — `translate`, `rotate` and `scale` accumulate inside a path",
        );
      }
    };

    const processCommand = (command: PathCommand) => {
      if (++this.pathCommandCount > this.maxLoopIterations)
        throw new ShapeScriptLimitError(
          `Mulmo3DScript path exceeds ${this.maxLoopIterations} commands`,
        );
      switch (command.type) {
        case "define":
          this.handleDefine(command);
          break;
        case "detail": {
          // `detail 0` draws the curve points as corners, as upstream's
          // unsubdivided path does; the level itself is clamped as elsewhere.
          const requested = this.evaluateNumber(command.value);
          corners = requested < 1;
          this.handleDetail({
            type: "detail",
            value: { type: "number", value: requested },
          });
          break;
        }
        case "point":
        case "curve":
          place(command);
          break;
        case "arc":
          this.placeArc(frame, points, command);
          break;
        case "rotate":
          // Half-turns, clockwise positive — the same convention as `rotate` on a shape.
          move(
            new THREE.Matrix4().makeRotationZ(
              -this.evaluateNumber(command.angle) * Math.PI,
            ),
          );
          break;
        case "translate":
          move(
            new THREE.Matrix4().makeTranslation(
              this.evaluateNumber(command.x),
              this.evaluateNumber(command.y),
              0,
            ),
          );
          break;
        case "scale": {
          const x = this.evaluateNumber(command.x);
          move(
            new THREE.Matrix4().makeScale(
              x,
              command.y === undefined ? x : this.evaluateNumber(command.y),
              1,
            ),
          );
          break;
        }
        case "for":
          this.runPathLoop(command, processCommand);
          break;
        case "color":
          // Path point colours are not drawn here; the value is checked so a
          // bad one is still an error.
          this.evaluateRGBA(command.value);
          break;
      }
    };

    for (const command of pathNode.commands) {
      processCommand(command);
    }
    return points;
  }

  private placePathPoint(
    frame: THREE.Matrix4,
    points: PathPoint[],
    x: number,
    y: number,
    curved: boolean,
  ): void {
    const position = new THREE.Vector3(x, y, 0).applyMatrix4(frame);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y))
      throw new Error("Path coordinates overflowed to a non-finite value");
    points.push({ x: position.x, y: position.y, curved });
  }

  /** `arc { angle a }`: `a` half-turns clockwise from +Y at radius `size / 2`,
   *  placed by its own position/orientation, sampled as corners at the current
   *  detail (upstream's own segment count for the span). */
  private placeArc(
    frame: THREE.Matrix4,
    points: PathPoint[],
    command: ArcCommand,
  ): void {
    const angle =
      command.angle === undefined ? 1 : this.evaluateNumber(command.angle);
    const span = Math.min(2, Math.abs(angle));
    if (span === 0) throw new Error("`arc` needs a nonzero angle");
    const segments = Math.max(
      span < 0.5 ? 1 : span < 1 ? 2 : 3,
      Math.ceil((span / 2) * this.detailLevel),
    );
    const radius =
      (command.size === undefined ? 1 : this.evaluateSize(command.size)[0]) / 2;
    const local = new THREE.Matrix4();
    this.applyPlacement(local, {
      ...(command.position ? { position: command.position } : {}),
      ...(command.orientation ? { orientation: command.orientation } : {}),
    });
    const placed = frame.clone().multiply(local);
    const sign = Math.sign(angle);
    for (let i = 0; i <= segments; i++) {
      const theta = ((sign * span * i) / segments) * Math.PI;
      this.placePathPoint(
        placed,
        points,
        Math.sin(theta) * radius,
        Math.cos(theta) * radius,
        false,
      );
    }
  }

  private runPathLoop(
    command: ForLoopPathCommand,
    processCommand: (command: PathCommand) => void,
  ): void {
    this.symbols.pushScope();
    try {
      // Path commands never reach `convertNode`, so `maxNodes` cannot stop
      // this one — the shared bounded iterator is the only ceiling here.
      for (const value of this.iterations(command.iterable)) {
        this.symbols.set(command.variable, value);
        for (const bodyCmd of command.commands) {
          processCommand(bodyCmd);
        }
      }
    } finally {
      this.symbols.popScope();
    }
  }

  /** Join path points into an outline, treating `curve` points as upstream does.
   *
   *  A `curve` is the CONTROL point of a quadratic Bézier; the outline passes
   *  through the `point`s on either side of it, not through the control point
   *  itself. Two `curve`s in a row get an implicit on-curve point halfway
   *  between them, which is how eight controls in an octagon draw a circle.
   *  A closed path (first and last point equal) may start on a control point.
   *  An OPEN path's first and last points are taken as corners even when they
   *  are `curve`s — upstream extrapolates a tangent there; this does not. */
  private shapeFromPathPoints(points: readonly PathPoint[]): THREE.Shape {
    const shape = new THREE.Shape();
    const first = points[0];
    if (first === undefined) return shape;

    const closed = isClosedPath(points);
    const ring = closed ? points.slice(0, -1) : points;
    const at = (index: number): PathPoint =>
      ring[(index + ring.length) % ring.length] as PathPoint;

    // Where a curve through `control` begins: the previous corner, or halfway
    // from the previous control point.
    const curveStart = (previous: PathPoint, control: PathPoint): PathPoint =>
      previous.curved ? midPathPoint(previous, control) : previous;
    const start = closed && first.curved ? curveStart(at(-1), first) : first;
    shape.moveTo(start.x, start.y);
    // A curve ends ON the next corner, so that corner must not be drawn again
    // as a zero-length line; a corner the script repeats deliberately still is.
    let cornerDrawn = false;

    for (let index = closed ? 0 : 1; index < ring.length; index++) {
      const point = at(index);
      const next =
        closed || index < ring.length - 1 ? at(index + 1) : undefined;
      if (!point.curved || next === undefined) {
        if (!cornerDrawn) shape.lineTo(point.x, point.y);
        cornerDrawn = false;
        continue;
      }
      const end = next.curved ? midPathPoint(point, next) : next;
      shape.quadraticCurveTo(point.x, point.y, end.x, end.y);
      cornerDrawn = !next.curved;
    }
    if (closed && !cornerDrawn && !samePathPoint(at(-1), start))
      shape.lineTo(start.x, start.y);
    return shape;
  }

  private convertLathe(node: LatheNode): THREE.Object3D {
    // The frames are pushed here so a throw anywhere in `buildLathe` — a budget
    // refusal, a bad expression in the profile — cannot leave them behind.
    return this.inFrame(() => this.buildLathe(node));
  }

  /** A lathe profile is only a solid once it is SAMPLED.
   *
   *  `getPoints` interpolates the curves, so a control point that overflowed
   *  reaches `LatheGeometry` as `NaN` however finite the commands looked, and a
   *  profile lying entirely on the axis of rotation (every `x` at 0) sweeps
   *  nothing at all — both validated clean and drew an empty viewport. */
  private requireLatheProfile(points: readonly THREE.Vector2[]): void {
    if (
      !points.every(
        (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
      )
    ) {
      throw new Error(
        "`lathe` profile has non-finite coordinates — a curve control point or a path command overflowed",
      );
    }
    const radius = Math.max(...points.map((point) => Math.abs(point.x)));
    const height =
      Math.max(...points.map((point) => point.y)) -
      Math.min(...points.map((point) => point.y));
    if (radius < DEGENERATE_AREA || height < DEGENERATE_AREA) {
      throw new Error(
        "`lathe` needs a profile with both radius and height — one on the axis of rotation sweeps nothing",
      );
    }
  }

  private buildLathe(node: LatheNode): THREE.Object3D {
    // Lathe rotates a 2D profile around an axis to create a 3D shape.
    // In ShapeScript, the path defines the profile. The other children are
    // state commands (`material steel`, `detail 64`) that apply to the result.
    let pathNode: PathNode | null = null;
    for (const child of node.children) {
      if (child.type === "path") {
        if (pathNode) throw new Error("`lathe` takes one profile path");
        pathNode = child;
      } else {
        const object = this.convertNode(child);
        if (object) {
          // Never reaches the scene, so nothing downstream would free it.
          disposeObject3D(object);
          throw new Error(
            "`lathe` takes a path, not a shape — give it `path { … }`",
          );
        }
      }
    }

    if (!pathNode) {
      throw new Error("Lathe requires a path child");
    }
    // Upstream transforms the profile before revolving it; a 3D orientation
    // on a profile has no 2D equivalent here, so refuse rather than guess.
    if (pathNode.properties)
      throw new Error(
        "`lathe` does not support position/orientation/size on its profile path — place the lathe itself instead",
      );

    return this.withShapeOptions(node.properties, () => {
      const shape = this.buildPath(pathNode);
      this.chargePathEstimate(shape, this.detailLevel, this.detailLevel + 1);
      const points = shape.getPoints(this.detailLevel);

      if (points.length < 2) {
        throw new Error("Lathe path must have at least 2 points");
      }
      this.requireLatheProfile(points);
      // A profile drawn on the -X side (upstream's examples do this) revolves
      // to the same solid; LatheGeometry needs it on +X to face outward.
      if (points.every((point) => point.x <= PATH_POINT_EPSILON))
        for (const point of points) point.x = -point.x;

      // What `LatheGeometry` is about to allocate: one ring of `detail + 1`
      // vertices per profile point. Checked BEFORE the constructor runs, since by
      // the time `makeMesh` could measure it the memory is already committed.
      this.chargeEstimate(points.length * (this.detailLevel + 1));

      // LatheGeometry winds its faces from the profile's direction, so a
      // profile drawn top-down (upstream's chess pieces all are) comes out
      // inside out — which three-bvh-csg then drops from a union. Orient it
      // outward by the signed volume, as Euclid does from the profile plane.
      const geometry = orientOutward(
        new THREE.LatheGeometry(points, this.detailLevel),
      );
      return this.finishMesh(
        geometry,
        node,
        true,
        this.currentTransform().material,
      );
    });
  }

  /** Build `children` into a throwaway group at the block's own origin and hand
   *  back every mesh in it, world matrices already resolved. The group stays
   *  owned by the caller, which disposes it. */
  private buildOperands(
    temporary: THREE.Group,
    children: SceneNode[],
  ): {
    meshes: THREE.Mesh[];
    lines: THREE.Line[];
    operands: (THREE.Mesh | THREE.Line)[];
    material: MaterialState;
  } {
    let material = this.currentTransform().material;
    this.operandDepth++;
    this.shapeDepth++;
    try {
      // A value the operands produce (`inset(source r)` inside `minkowski`) is
      // an operand here, not part of an enclosing function's result.
      this.captureValues(null, () =>
        this.inScope(temporary, () => {
          this.resetFrame();
          this.addChildren(temporary, children);
          // The material the block ends with is the builder's own — upstream a
          // `material steel` inside `lathe { … }` colours the lathe.
          material = cloneMaterialState(this.currentTransform().material);
        }),
      );
    } finally {
      this.operandDepth--;
      this.shapeDepth--;
    }
    temporary.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    const lines: THREE.Line[] = [];
    // `operands` keeps the source order across both kinds — a loft's sections
    // must stay in the order they were written.
    const operands: (THREE.Mesh | THREE.Line)[] = [];
    temporary.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
      else if ((object as THREE.Line).isLine) lines.push(object as THREE.Line);
      else return;
      operands.push(object as THREE.Mesh | THREE.Line);
    });
    return { meshes, lines, operands, material };
  }

  private buildFromChildren(
    node: { children: SceneNode[]; properties: ShapeProperties },
    build: (
      meshes: THREE.Mesh[],
      lines: THREE.Line[],
      operands: (THREE.Mesh | THREE.Line)[],
    ) => THREE.BufferGeometry,
  ): THREE.Mesh {
    const temporary = new THREE.Group();
    // The operand meshes are charged as they are built — the budget has to hold
    // while they exist — but they are disposed below and never enter the scene,
    // so the charge is REFUNDED and only what `finishMesh` returns stays
    // counted. Without this a script of a few `hull`s over detailed spheres
    // trips the ceiling while the scene it draws is far beneath it.
    const chargedBeforeOperands = this.vertexCount;
    let geometry: THREE.BufferGeometry;
    let material: MaterialState;
    try {
      const operands = this.buildOperands(temporary, node.children);
      material = operands.material;
      geometry = build(operands.meshes, operands.lines, operands.operands);
    } finally {
      disposeObject3D(temporary);
      this.vertexCount = chargedBeforeOperands;
    }
    return this.finishMesh(geometry, node, true, material);
  }

  private convertLoft(node: LoftNode): THREE.Object3D {
    return this.withShapeOptions(node.properties, () => this.buildLoft(node));
  }

  private buildLoft(node: LoftNode): THREE.Object3D {
    let sections: THREE.Vector3[][] = [];
    const loft = this.buildFromChildren(node, (_meshes, _lines, operands) => {
      const profiles = operands.map(loftSection);
      const vertices =
        profiles.length * Math.max(0, ...profiles.map((ring) => ring.length));
      this.chargeEstimate(vertices);
      const geometry = loftGeometry(profiles);
      // The control mesh, for a `subdivision`: the loft itself is drawn from
      // `profiles`, as it always was.
      sections = operands.map(
        (operand, i) => writtenSection(operand) ?? at(profiles, i),
      );
      return geometry;
    });
    LOFTS.set(loft, { sections });
    return loft;
  }

  /** A flat child's faces as shapes, holes included, so a filled letter
   *  extrudes with its counter. */
  private planarShapes(mesh: THREE.Mesh): THREE.Shape[] {
    const loops = boundaryLoops(mesh);
    if (loops.some((ring) => ring.some((p) => Math.abs(p.z) > 1e-5)))
      throw new Error("Fill/extrude profiles must lie in the XY plane");
    return shapesFromRings(
      loops.map((ring) => ring.map((p) => new THREE.Vector2(p.x, p.y))),
    );
  }

  /** `strict`: the face was asked for by name and weight together (`font
   *  "Noto Serif JP" 700`), so a viewer with fonts and not that one says so
   *  with the line, and does not draw the text in the built-in font's "?". */
  private textFace(
    name: string | undefined,
    weight: number,
    strict = false,
    line?: number,
  ) {
    if (weight !== 400 && weight !== 700) throw Error("Use weight 400 or 700");
    if (!name) return undefined;
    const key = faceKey(name, weight);
    const face =
      this.options.fonts && Object.hasOwn(this.options.fonts, key)
        ? this.options.fonts[key]
        : undefined;
    if (!face && strict && this.options.fonts)
      throw this.noFace(name, weight, line);
    if (!face)
      this.warn("`font` is not rendered by this viewer and was skipped");
    return face;
  }

  /** A `font`'s value: a name, or a name and its weight (`font "Noto Serif
   *  JP" 700`). The two were once joined into the name of no font
   *  ("Noto Serif JP,700"), and the text drawn in the built-in one. */
  private fontOf(
    value: Value,
    line: number | undefined,
  ): { name: string; weight?: number } {
    if (!Array.isArray(value)) return { name: String(value) };
    const [name, weight] = value;
    if (value.length !== 2 || typeof name !== "string")
      throw Error(
        `\`font\`${lineOf(line)} takes a name in quotes and, after it, a weight of 400 or 700 — \`font "Noto Serif JP" 700\``,
      );
    if (typeof weight !== "number" || (weight !== 400 && weight !== 700))
      throw Error(
        `\`font "${name}"\`${lineOf(line)} takes a weight of 400 or 700, not ${printable(weight as Value)}`,
      );
    return { name, weight };
  }

  private noFace(name: string, weight: number, line: number | undefined) {
    const known = Object.keys(this.options.fonts ?? {});
    return Error(
      `\`font "${name}" ${weight}\`${lineOf(line)}: this viewer has no such face, and its text would be drawn as "?" — ${known.length ? `it has ${known.map((each) => `"${each}"`).join(", ")} (a name ending in 700 is that font's bold)` : "it has no fonts"}`,
    );
  }

  /** `text`: laid out from the origin (see `layoutText`). Inside a builder or
   *  as a value it is the filled glyphs, which `fill` and `extrude` read back
   *  as shapes with holes; in the scene it draws as outlines, as upstream
   *  draws paths. `size` scales it — upstream's line height is one unit. */
  private convertText(node: TextNode): THREE.Object3D | null {
    return this.withShapeOptions(node.properties, () => {
      // The block's own `font` line, with the weight written after the name
      // (`font "Noto Serif JP" 700`); else the scope's, as its command gave
      // it. A `weight` line of the block's own is over either.
      const scope = this.currentTransform();
      const written = node.font
        ? this.fontOf(this.evaluator.evaluate(node.font), node.fontLine)
        : undefined;
      const faceWeight = written ? written.weight : scope.fontWeight;
      const face = this.textFace(
        written ? written.name : scope.font,
        node.weight ? this.evaluateNumber(node.weight) : (faceWeight ?? 400),
        written?.weight !== undefined && !node.weight,
        node.fontLine,
      );
      const layout = layoutText(this.textOf(node), {
        face,
        ...(node.wrapWidth === undefined
          ? {}
          : { wrapWidth: this.textWrapWidth(node.wrapWidth) }),
        lineSpacing:
          node.lineSpacing === undefined
            ? 0
            : this.evaluateNumber(node.lineSpacing),
        curveSegments: Math.max(
          face || node.depth ? 8 : 1,
          Math.floor(this.detailLevel / TEXT_CURVE_DETAIL_DIVISOR),
        ),
      });
      if (layout.missing.length)
        this.warn(
          `The built-in font has no glyph for ${[...new Set(layout.missing)].map((c) => `"${c}"`).join(" ")} — drawn as "?"`,
        );
      const points = layout.rings.reduce((sum, ring) => sum + ring.length, 0);
      if (layout.shapes.length === 0) return null;
      if (this.operandDepth > 0 || this.valueSink !== null) {
        this.chargeEstimate(points);
        return markPathValue(
          this.finishMesh(
            new THREE.ShapeGeometry(layout.shapes, 1),
            node,
            true,
          ),
        );
      }
      if (face || node.depth || node.bevel) {
        const depth = node.depth ? this.evaluateNumber(node.depth) : 0;
        const b = node.bevel ? this.evaluateNumber(node.bevel) : 0;
        if (!(depth >= 0 && b >= 0 && (b === 0 || b * 2 < depth)))
          throw Error("Text bevel must be smaller than half the depth");
        this.chargeEstimate(points * (depth ? (b ? 54 : 18) : 6));
        const geometry = depth
          ? new THREE.ExtrudeGeometry(layout.shapes, {
              depth: depth - 2 * b,
              bevelEnabled: b > 0,
              bevelThickness: b,
              bevelSize: b,
              bevelSegments: 3,
            }).translate(0, 0, -depth / 2 + b)
          : new THREE.ShapeGeometry(layout.shapes);
        return this.finishMesh(geometry, node);
      }
      return this.textOutline(node, layout, points);
    });
  }

  private textWrapWidth(value: Expression): number {
    const width = this.evaluateNumber(value);
    if (!(width > 0)) throw new Error("`wrapwidth` must be a positive number");
    return width;
  }

  /** The lines of a `text` block joined, each line's values interpolated. */
  private textOf(node: TextNode): string {
    const lines = node.lines.map((line) => {
      const value = this.evaluator.evaluate(line);
      return interpolate(Array.isArray(value) ? value : [value], (item) =>
        printable(item as Value),
      );
    });
    const text = lines.join("\n");
    if (text.length > MAX_TEXT_LENGTH)
      throw new Error(`\`text\` is limited to ${MAX_TEXT_LENGTH} characters`);
    return text;
  }

  /** The glyph outlines as one set of line segments — two vertices per ring
   *  point — in the text's own material (its `color`, `opacity`, `material`),
   *  falling back to the enclosing one as a mesh would. */
  private textOutline(
    node: TextNode,
    layout: TextLayout,
    points: number,
  ): THREE.LineSegments {
    this.chargeAllocated(points * 2);
    const positions = new Float32Array(points * 6);
    let offset = 0;
    for (const ring of layout.rings) {
      ring.forEach((point, i) => {
        const following = at(ring, (i + 1) % ring.length);
        positions.set(
          [point.x, point.y, 0, following.x, following.y, 0],
          offset,
        );
        offset += 6;
      });
    }
    const geometry = new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    const state = this.materialFor(
      node.properties,
      this.currentTransform().material,
    );
    const opacity = Math.min(1, Math.max(0, state.alpha * state.opacity));
    const color = state.color?.clone() ?? new THREE.Color(0.8, 0.8, 0.8);
    const line = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color, opacity, transparent: opacity < 1 }),
    );
    this.applyExplicitTransforms(line, node.properties, true);
    this.applyCurrentTransform(line);
    return line;
  }

  private convertFill(node: FillNode): THREE.Object3D {
    // Fill creates a solid 2D shape from a path
    // Similar to extrude but with zero depth
    return this.inFrame(() => {
      const pathNode =
        node.children.length === 1
          ? node.children.find(
              (child): child is PathNode => child.type === "path",
            )
          : undefined;
      if (!pathNode) {
        return this.buildFromChildren(node, (meshes) => {
          const shapes = meshes.flatMap((mesh) => this.planarShapes(mesh));
          if (!shapes.length)
            throw new Error("Fill requires a path or planar shape");
          for (const shape of shapes) this.chargePathEstimate(shape, 1, 3);
          return new THREE.ShapeGeometry(shapes, 1);
        });
      }

      // Build the 2D shape, then a ShapeGeometry (flat 2D shape) from it
      const shape = this.buildPath(pathNode);
      this.chargePathEstimate(shape, SHAPE_GEOMETRY_CURVE_SEGMENTS);
      this.requireEnclosedArea(shape, "fill");
      const geometry = this.placePath(new THREE.ShapeGeometry(shape), pathNode);
      return this.finishMesh(geometry, node);
    });
  }

  /** `minkowski { a b … }`: the children summed left to right, each solid
   *  swept over every point of the next. The result keeps the first child's
   *  colour, as upstream keeps its material. */
  private convertMinkowski(node: MinkowskiNode): THREE.Object3D {
    return this.buildFromChildren(node, (meshes) => {
      if (meshes.length < 2)
        throw new Error("`minkowski` needs at least two shapes");
      const [head, ...rest] = meshes;
      const first = defined(head, "minkowski's first shape");
      let geometry = first.geometry.clone().applyMatrix4(first.matrixWorld);
      const identity = new THREE.Matrix4();
      try {
        for (const mesh of rest) {
          this.chargeEstimate(
            geometry.getAttribute("position").count *
              mesh.geometry.getAttribute("position").count,
          );
          const sum = minkowskiSum(
            { geometry, matrix: identity },
            { geometry: mesh.geometry, matrix: mesh.matrixWorld },
          );
          geometry.dispose();
          geometry = sum;
        }
      } catch (error) {
        geometry.dispose();
        throw error;
      }
      this.chargeEstimate(geometry.getAttribute("position").count);
      const color = uniformColorOf(first);
      if (color)
        geometry.setAttribute(
          "color",
          new THREE.Float32BufferAttribute(
            new Float32Array(geometry.getAttribute("position").count * 3).map(
              (_, i) => at(color, i % 3),
            ),
            3,
          ),
        );
      return geometry;
    });
  }

  /** `bevel { radius r; segments n; cube { … } }`: the box its block builds,
   *  with every edge and corner rounded to `radius` inside the box's own
   *  sides, so the result is as wide, tall and deep as the box was. Or
   *  `bevel { radius r; segments n; extrude { … } }`: the straight extrusion
   *  of a convex outline its block builds, with the rim of its two ends
   *  rounded, as large as the extrusion was (`bevelledExtrusion`). What
   *  follows is said of the cube and holds for the extrude, but for the
   *  radius's limit.
   *
   *  - The block builds one `cube`, by whatever statements: its own `size`,
   *    `position` and `orientation`, a `translate`, `rotate` or `scale`
   *    before it, a custom block or a loop that makes it. Anything else it
   *    could build (another primitive, a builder, a boolean's result, two
   *    shapes, a cube skewed by an uneven scale applied after a rotation) is
   *    refused, naming the line.
   *  - `radius` is in the block's own units: a `scale` inside the block
   *    resizes the box and not the rounding, while one outside it scales
   *    both, as it would any shape. More than 0, and at most half the box's
   *    shortest side.
   *  - `segments` is how many steps a quarter turn is drawn in, a whole
   *    number from 1 (a chamfer). Without it, a quarter of `detail`, as a
   *    `roundrect`'s corner is drawn. Above `MAX_BEVEL_SEGMENTS` it is drawn
   *    at that and the result says so.
   *  - Both are read before the block's other lines, in the scope the
   *    `bevel` is written in.
   *
   *  The result takes the cube's material and name, and is one closed mesh
   *  like the cube, so a boolean and every export read it as a solid. */
  private convertBevel(node: BevelNode): THREE.Mesh {
    const where =
      node.line === undefined ? "`bevel`" : `\`bevel\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);

    if (node.radius === undefined)
      throw refuse("needs a `radius` (a line such as `radius 0.1`)");
    const radius = this.evaluator.evaluateToNumber(node.radius);
    if (!Number.isFinite(radius) || radius <= 0)
      throw refuse(`needs a \`radius\` above 0, not ${radius}`);
    const segments = this.bevelSegments(node, where, refuse);

    const temporary = new THREE.Group();
    // As in `buildFromChildren`: the cube is charged while it exists, and
    // refunded when it is disposed.
    const chargedBeforeOperands = this.vertexCount;
    let geometry: THREE.BufferGeometry;
    let material: THREE.Material;
    let name: string;
    try {
      const { operands } = this.buildOperands(temporary, node.children);
      const only = operands.length === 1 ? operands[0] : undefined;
      if (!only)
        throw refuse(
          `rounds one \`cube\` or \`extrude\`, and its block built ${operands.length === 0 ? "nothing" : `${operands.length} shapes`}`,
        );
      const cube = CUBES.get(only);
      const extruded = EXTRUDES.get(only);
      if (!(only as THREE.Mesh).isMesh || (!cube && !extruded))
        throw refuse(
          "rounds a `cube` or a straight `extrude` only, for now — its block built another shape (another primitive, another builder, a boolean's result or a shape used by name)",
        );
      // Each shape has its own way of saying which edges: the other's is
      // refused, with the one that serves.
      if (cube && node.rim !== undefined)
        throw refuse(
          "has a `rim` line, which chooses an end of an `extrude` — of a `cube`, `edges x`, `edges y` or `edges z` chooses the four edges along that axis",
        );
      if (!cube && node.edges !== undefined)
        throw refuse(
          "has an `edges` line, which chooses the edges of a `cube` along one axis — of an `extrude`, `rim +z` or `rim -z` chooses the end whose rim is rounded, and the edges along it are the outline's own (round them in the outline, with a `roundrect` or curved points)",
        );
      geometry = cube
        ? this.bevelledBox(cube, only, radius, segments, node.edges, refuse)
        : this.bevelledExtrusion(
            defined(extruded, "the extrusion"),
            only,
            radius,
            segments,
            node.rim ?? "both",
            refuse,
          );
      const [own] = materialsOf(only as THREE.Mesh);
      material = defined(own, "the cube's material").clone();
      ({ name } = only);
    } finally {
      disposeObject3D(temporary);
      this.vertexCount = chargedBeforeOperands;
    }
    const mesh = this.makeMesh(geometry, material);
    mesh.name = name;
    this.applyCurrentTransform(mesh);
    return mesh;
  }

  /** The `cube` a `bevel`'s block built, every edge and corner rounded, in
   *  the block's space. With `edges`, only the four edges that run along
   *  that axis of the cube's own (the axis its `size` is given along,
   *  wherever the cube was turned to): the other eight stay sharp, and the
   *  radius is then at most half the shorter side across the rounded
   *  edges, however short the cube is along them. */
  private bevelledBox(
    cube: { size: Vector3; placed: THREE.Matrix4 },
    built: THREE.Object3D,
    radius: number,
    segments: number,
    edges: AxisName | undefined,
    refuse: (why: string) => Error,
  ): THREE.BufferGeometry {
    const placement =
      boxPlacement(cube.placed) && boxPlacement(built.matrixWorld);
    if (!placement)
      throw refuse(
        "cannot round a cube that is skewed or flattened — an uneven `scale` has to come after every `rotate` and `orientation` (the cube's own `size` always does)",
      );
    const size = cube.size.map(
      (side, axis) => Math.abs(side) * at(placement.scale, axis),
    ) as Vector3;
    if (edges !== undefined) {
      const axis = ["x", "y", "z"].indexOf(edges);
      if (!edgeBevelRadiusFits(radius, size, axis))
        throw refuse(
          `has a \`radius\` of ${radius}, more than half the cube's shorter side across its ${edges} edges — with \`edges ${edges}\` the most a cube of ${size.map(readable).join(" x ")} takes is ${readable(maxEdgeBevelRadius(size, axis))}`,
        );
      this.chargeEstimate(edgeRoundedBoxVertexBound(segments));
      return edgeRoundedBoxGeometry(size, radius, segments, axis).applyMatrix4(
        placement.rigid,
      );
    }
    if (!bevelRadiusFits(radius, size))
      throw refuse(
        `has a \`radius\` of ${radius}, more than half the cube's shortest side — the most a cube of ${size.map(readable).join(" x ")} takes is ${readable(maxBevelRadius(size))}`,
      );
    this.chargeEstimate(4 * (segments + 1) * (segments + 2));
    return roundedBoxGeometry(size, radius, segments).applyMatrix4(
      placement.rigid,
    );
  }

  /** The `extrude` a `bevel`'s block built, the rim of its two ends rounded,
   *  in the block's space.
   *
   *  The rims are the edges where the flat ends meet the side walls, both
   *  ends and all the way round. The edges along the extrusion are the
   *  outline's own corners and stay as the outline has them.
   *
   *  What can be rounded is a straight extrusion of one closed, convex
   *  outline with no hole: not one swept `along` a path, not an open path's
   *  wall, not several outlines, not a dent. The radius is at most half the
   *  extrusion's depth, and less than the inset at which a side of the
   *  outline closes up, so that each end keeps a flat part with every side
   *  of the outline. Each of these is refused with its reason.
   *
   *  With `rim +z` or `rim -z` only the end that faces that way along the
   *  extrusion's own Z is rounded (the outline's plane's, wherever the
   *  extrude was turned to), the other keeps its sharp rim, and the radius
   *  may be the whole depth. */
  private bevelledExtrusion(
    extruded: ExtrudeRecord,
    built: THREE.Object3D,
    radius: number,
    segments: number,
    rim: RoundedRims,
    refuse: (why: string) => Error,
  ): THREE.BufferGeometry {
    if (extruded.along)
      throw refuse(
        "rounds a straight `extrude` only, for now — this one is swept `along` a path",
      );
    const [outline] = extruded.outlines;
    if (extruded.walls > 0 || !outline)
      throw refuse(
        "cannot round an `extrude` of an open path, which is a wall with no ends to round — close the path (end it on its first point)",
      );
    if (extruded.outlines.length > 1)
      throw refuse(
        `rounds an \`extrude\` of one outline, and this one has ${extruded.outlines.length} — round each in a \`bevel\` of its own`,
      );
    if (outline.holes > 0)
      throw refuse(
        "cannot round an `extrude` whose outline has a hole, for now — round the outline without it and cut the hole from the result with `difference`",
      );

    const { frame } = extruded;
    const world = frame
      ? built.matrixWorld.clone().multiply(frame)
      : built.matrixWorld;
    const placement =
      boxPlacement(
        frame ? extruded.placed.clone().multiply(frame) : extruded.placed,
      ) && boxPlacement(world);
    if (!placement)
      throw refuse(
        "cannot round an `extrude` that is skewed or flattened — an uneven `scale` has to come after every `rotate` and `orientation` (the extrude's own `size` always does)",
      );
    const [scaleX, scaleY, scaleZ] = placement.scale;
    const convex = convexOutline(
      outline.points.map(([x, y]) => [x * scaleX, y * scaleY]),
    );
    if (convex === "concave")
      throw refuse(
        "cannot round an `extrude` whose outline is concave (it turns inward somewhere), for now — only a convex outline, such as a `square`, `circle`, `polygon`, `roundrect` or a path that always turns the same way",
      );
    if (convex === "crossing")
      throw refuse("cannot round an `extrude` whose outline crosses itself");
    if (convex === "degenerate")
      throw refuse("cannot round an `extrude` whose outline encloses no area");

    const depth = Math.abs(extruded.depth) * scaleZ;
    if (!rimRadiusFitsDepth(radius, depth, rim))
      throw refuse(
        rim === "both"
          ? `has a \`radius\` of ${radius}, more than half the extrusion's depth — the most an \`extrude\` ${readable(depth)} deep takes is ${readable(depth / 2)}`
          : `has a \`radius\` of ${radius}, more than the extrusion's depth — with \`rim ${rim}\` the most an \`extrude\` ${readable(depth)} deep takes is ${readable(depth)}`,
      );
    if (!rimRadiusFitsOutline(radius, convex))
      throw refuse(
        `has a \`radius\` of ${radius}, which leaves the ends no flat part — a side of the outline closes up at ${readable(outlineCollapse(convex))}, and the radius has to be less than that`,
      );
    this.chargeEstimate(
      roundedPrismVertexBound(convex.points.length, segments),
    );
    // A mirrored extrusion is placed turned round, not mirrored
    // (`boxPlacement`), which swaps its two ends: the rim asked for is then
    // the other one of the mesh as it is built here.
    const swapped = rim === "+z" ? "-z" : "+z";
    const rims: RoundedRims =
      rim === "both" || world.determinant() > 0 ? rim : swapped;
    return roundedPrismGeometry(
      convex,
      depth,
      radius,
      segments,
      rims,
    ).applyMatrix4(placement.rigid);
  }

  /** A `bevel`'s `segments`: what it names, or a quarter of `detail`. */
  private bevelSegments(
    node: BevelNode,
    where: string,
    refuse: (why: string) => Error,
  ): number {
    if (node.segments === undefined)
      return Math.min(
        MAX_BEVEL_SEGMENTS,
        Math.max(1, Math.floor(this.detailLevel / 4)),
      );
    const segments = this.evaluator.evaluateToNumber(node.segments);
    if (!Number.isInteger(segments) || segments < 1)
      throw refuse(
        `needs \`segments\` to be a whole number from 1 to ${MAX_BEVEL_SEGMENTS}, not ${segments}`,
      );
    if (segments > MAX_BEVEL_SEGMENTS) {
      this.warn(
        `${where} was drawn with ${MAX_BEVEL_SEGMENTS} segments, the most a quarter turn is drawn in, not the ${segments} it asked for`,
      );
      return MAX_BEVEL_SEGMENTS;
    }
    return segments;
  }

  /** `bend { … }`, `twist { … }` and `taper { … }`: the shapes the block
   *  builds, deformed along one of the block's axes (`deform.ts`, which says
   *  what each does).
   *
   *  - The block is a space of its own, as a `group`'s: its lines build
   *    shapes there, by whatever statements, and the axis is the block's own,
   *    through its origin. A shape that stands off the axis is swung round it
   *    by a `twist` and moved in or out by a `taper`.
   *  - The span runs from the lowest place the shapes reach on the axis to
   *    the highest, all of them together: several shapes deform as one.
   *  - `angle` (`bend`, `twist`) is the whole turn over the span, in
   *    half-turns as a `rotate`'s and turning the way a `rotate` about the
   *    axis does. `factor` (`taper`) is what the far end is scaled by.
   *  - `segments` is the parts the shapes are cut in along the axis first,
   *    so that a cube has somewhere to bend (a `twist` cuts across the axis
   *    as finely too: `deformCuts`). Without it, a `bend` or a `twist` is
   *    cut as a circle of the same turn would be drawn at the `detail` in
   *    force, and a `taper` is not cut: its straight sides stay straight.
   *  - `position`, `orientation` and `size` place the result. The options
   *    are read before the block's other lines, in the scope the block is
   *    written in.
   *
   *  Each shape stays a mesh of its own, with its material and name, so a
   *  block of two colours is two colours bent. One shape is that mesh, and
   *  more are a group. A closed shape stays closed, so a boolean and every
   *  export read the result as the solid it was. Blocks nest, and the inner
   *  is done first: what the outer deforms is the inner's result.
   *
   *  `lattice { … }` goes the same way with another rule (`lattice.ts`): no
   *  axis and no amount, but a box of control points round the shapes
   *  (`latticeOf`), and `segments` cuts along all three axes. */
  private convertDeform(node: DeformNode): THREE.Object3D {
    const { kind } = node;
    const where =
      node.line === undefined
        ? `\`${kind}\``
        : `\`${kind}\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const axisName = node.axis ?? "y";
    const axis = AXIS_INDEX[axisName];
    const amount = kind === "lattice" ? 0 : this.deformAmount(node, refuse);
    const toward = node.toward ?? {
      axis: axisName === "x" ? ("y" as const) : ("x" as const),
      negative: false,
    };
    if (kind === "bend" && toward.axis === axisName)
      throw refuse(
        `runs along ${axisName}, so it cannot curl \`toward ${axisName}\` — name one of the other two axes`,
      );
    const segments = this.deformSegments(node, amount, where, refuse);

    const temporary = new THREE.Group();
    // As in `buildFromChildren`: the block's shapes are charged while they
    // exist, and refunded when they are disposed.
    const chargedBeforeOperands = this.vertexCount;
    const made: {
      geometry: THREE.BufferGeometry;
      material: THREE.Material | THREE.Material[];
      name: string;
    }[] = [];
    const parts: THREE.BufferGeometry[] = [];
    /** Free what was made and never became a mesh. */
    const discard = (unused: typeof made): void => {
      for (const { geometry, material } of unused) {
        geometry.dispose();
        for (const each of Array.isArray(material) ? material : [material])
          each.dispose();
      }
    };
    try {
      const { meshes, lines } = this.buildOperands(temporary, node.children);
      if (lines.length > 0)
        throw refuse(
          "deforms shapes with faces, and its block drew a line (a bare `path`) — `fill` or `extrude` it first",
        );
      if (meshes.length === 0)
        throw refuse("has nothing to deform — put the shapes inside its block");
      for (const mesh of meshes) parts.push(blockSpaceGeometry(mesh));
      const bounds = defined(deformBounds(parts), "the shapes' bounds");
      const low = bounds.min[axis];
      const high = bounds.max[axis];
      let rule: Deformation | DeformMove;
      // A lattice's: the control points it moved, and the vertices it has
      // folded through so far.
      let moved = 0;
      let folds = (): number => 0;
      if (kind === "lattice") {
        const lattice = this.latticeOf(node, bounds, refuse);
        moved = lattice.moves.length;
        ({ move: rule, folds } = latticeDeformer(lattice));
      } else {
        if (!(high - low > 0) || !Number.isFinite(high - low))
          throw refuse(
            `needs shapes with some length along ${axisName}, and these have none — give it another \`axis\`, or turn the shapes`,
          );
        rule = {
          kind,
          axis,
          toward: AXIS_INDEX[toward.axis],
          towardSign: toward.negative ? -1 : 1,
          amount,
          low,
          high,
        };
        const tight = kind === "bend" && bendProblem(rule, bounds);
        if (tight)
          throw refuse(
            `curls tighter than its shapes are wide: ${readable(Math.abs(amount) / Math.PI)} half-turns over a length of ${readable(high - low)} is an arc of radius ${readable(tight.radius)}, and the shapes reach ${readable(tight.reach)} from the block's ${axisName} axis toward its middle — lower the \`angle\`, make the shapes longer or thinner, or move them so the axis runs along their inside`,
          );
      }

      const cuts = deformCuts(kind, axis, bounds, segments);
      // Vertices made so far, which the budget has not been charged yet.
      let held = 0;
      meshes.forEach((mesh, i) => {
        this.checkDuration();
        // Cut by one set of planes after another, each counted before it is
        // made.
        let geometry = at(parts, i);
        for (const each of cuts) {
          const vertices =
            3 * slicedTriangleBound(geometry, each.axis, each.cuts);
          const before = geometry;
          try {
            if (this.vertexCount + held + vertices > this.maxVertices)
              throw new ShapeScriptLimitError(
                `${where} exceeds ${this.maxVertices} vertices: its shapes cut in ${segments} segments take ${held + vertices} or more — lower \`segments\`, or the \`detail\` of the shapes`,
              );
            geometry = sliceGeometry(before, each.axis, each.cuts, each.snap);
          } finally {
            if (before !== at(parts, i)) before.dispose();
          }
        }
        held += geometry.getAttribute("position").count;
        made.push({
          geometry,
          material: Array.isArray(mesh.material)
            ? mesh.material.map((each) => each.clone())
            : mesh.material.clone(),
          name: mesh.name,
        });
        // A lattice's work, counted before it is done: a weight a vertex for
        // each control point that moved.
        if (held * moved > MAX_LATTICE_WORK)
          throw new ShapeScriptLimitError(
            `${where} is more than is moved: ${held} vertices by ${moved} moved control points are ${held * moved} weights, and the most is ${MAX_LATTICE_WORK} — move fewer control points, or lower the \`detail\`, \`resolution\` or \`segments\` of its shapes`,
          );
        if (!deformGeometry(geometry, rule))
          throw refuse(
            kind === "lattice"
              ? "moved its shapes out of reach of numbers — make the shapes or the `move`s smaller"
              : "moved its shapes out of reach of numbers — make the shapes or the `factor` smaller",
          );
        if (folds() > 0)
          throw refuse(
            `folds its shapes through themselves at ${folds()} of ${mesh.name ? `\`${mesh.name}\`'s` : "a shape's"} vertices: a control point was moved past its neighbours — make the \`move\`s smaller, or move the neighbouring control points with it`,
          );
      });
    } catch (error) {
      discard(made);
      throw error;
    } finally {
      parts.forEach((part) => part.dispose());
      disposeObject3D(temporary);
      this.vertexCount = chargedBeforeOperands;
    }

    const result = new THREE.Group();
    try {
      made.forEach(({ geometry, material, name }, i) => {
        let mesh: THREE.Mesh;
        try {
          mesh = this.makeMesh(geometry, material);
        } catch (error) {
          // `makeMesh` freed this one; the ones after it are still held.
          discard(made.slice(i + 1));
          throw error;
        }
        mesh.name = name;
        result.add(mesh);
      });
      // One shape is that shape: no group round it.
      const only =
        result.children.length === 1 ? result.children[0] : undefined;
      const placed = only ?? result;
      if (only) result.remove(only);
      this.applyExplicitTransforms(placed, node.properties, true);
      this.applyCurrentTransform(placed);
      return placed;
    } catch (error) {
      disposeObject3D(result);
      throw error;
    }
  }

  /** `mirror { … }` and `solidify { … }`: the shapes the block builds,
   *  reflected in one of the block's planes (`mirror.ts`), or given thickness
   *  where they are open surfaces (`solidify.ts`).
   *
   *  As a deformation's, the block is a space of its own: its lines build
   *  shapes there by whatever statements, each stays a mesh of its own with
   *  its material and name, `position`, `orientation` and `size` place the
   *  result, and the options are read before the block's other lines, in the
   *  scope the block is written in. Blocks nest with one another and with
   *  the deformations, the inner done first. */
  private convertModifier(node: ModifierNode): THREE.Object3D {
    const { kind } = node;
    const where =
      node.line === undefined
        ? `\`${kind}\``
        : `\`${kind}\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const rebuild =
      kind === "mirror"
        ? this.mirrorRule(node, where)
        : this.solidifyRule(node, where, refuse);

    const temporary = new THREE.Group();
    // As in `convertDeform`: the block's shapes are charged while they
    // exist, and refunded when they are disposed.
    const chargedBeforeOperands = this.vertexCount;
    const made: RebuiltShape[] = [];
    const parts: THREE.BufferGeometry[] = [];
    /** Free what was made and never became a mesh. */
    const discard = (unused: RebuiltShape[]): void => {
      for (const { geometry, material } of unused) {
        geometry.dispose();
        for (const each of Array.isArray(material) ? material : [material])
          each.dispose();
      }
    };
    try {
      const { meshes, lines } = this.buildOperands(temporary, node.children);
      if (lines.length > 0)
        throw refuse(
          kind === "mirror"
            ? "mirrors shapes with faces, and its block drew a line (a bare `path`) — `fill` or `extrude` it first"
            : "thickens surfaces, and its block drew a line (a bare `path`), which has none — `fill` it, or `extrude` it into a wall, first",
        );
      if (meshes.length === 0)
        throw refuse(
          kind === "mirror"
            ? "has nothing to mirror — put the shapes inside its block"
            : "has nothing to thicken — put the surfaces inside its block",
        );
      for (const mesh of meshes) parts.push(blockSpaceGeometry(mesh));
      const names = meshes.map((mesh) => mesh.name);
      for (const { geometry, from } of rebuild(parts, names)) {
        const { material, name } = at(meshes, from);
        made.push({
          geometry,
          material: Array.isArray(material)
            ? material.map((each) => each.clone())
            : material.clone(),
          name,
        });
      }
    } catch (error) {
      discard(made);
      throw error;
    } finally {
      // A part handed back as it was is the result's now.
      const kept = new Set(made.map(({ geometry }) => geometry));
      parts.forEach((part) => kept.has(part) || part.dispose());
      disposeObject3D(temporary);
      this.vertexCount = chargedBeforeOperands;
    }

    const result = new THREE.Group();
    try {
      made.forEach(({ geometry, material, name }, i) => {
        let mesh: THREE.Mesh;
        try {
          mesh = this.makeMesh(geometry, material);
        } catch (error) {
          // `makeMesh` freed this one; the ones after it are still held.
          discard(made.slice(i + 1));
          throw error;
        }
        mesh.name = name;
        result.add(mesh);
      });
      // One shape is that shape: no group round it.
      const only =
        result.children.length === 1 ? result.children[0] : undefined;
      const placed = only ?? result;
      if (only) result.remove(only);
      this.applyExplicitTransforms(placed, node.properties, true);
      this.applyCurrentTransform(placed);
      return placed;
    } catch (error) {
      disposeObject3D(result);
      throw error;
    }
  }

  /** What a `mirror` makes of its block's shapes: each as it was, and its
   *  reflection in the plane through the block's origin across `axis` (`x`
   *  without the line); the reflection alone with `replace`. The two are
   *  meshes of their own, so a closed shape and its reflection are two
   *  closed shapes, whether or not they overlap. */
  private mirrorRule(node: ModifierNode, where: string): RebuildRule {
    const axisName = node.axis ?? "x";
    const axis = AXIS_INDEX[axisName];
    const keep = !node.replace;
    return (parts) => {
      const vertices = parts.reduce(
        (sum, part) => sum + part.getAttribute("position").count,
        0,
      );
      const needed = keep ? vertices * 2 : vertices;
      if (this.vertexCount + needed > this.maxVertices)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxVertices} vertices: its shapes ${keep ? "and their reflections " : ""}take ${needed} — lower the \`detail\` of the shapes${keep ? ", or mirror fewer of them" : ""}`,
        );
      return parts.flatMap((part, from) => {
        const reflection = keep ? part.clone() : part;
        mirrorGeometry(reflection, axis);
        return keep
          ? [
              { geometry: part, from },
              { geometry: reflection, from },
            ]
          : [{ geometry: reflection, from }];
      });
    };
  }

  /** What a `solidify` makes of its block's shapes: each open surface as a
   *  solid `thickness` thick (`solidify.ts`, which says how), and each closed
   *  shape as it was, with a warning that it was.
   *
   *  `offset` is where the thickness goes about the surface: 0, without the
   *  line, half each way; 1 all in front of the faces, the way they face; -1
   *  all behind them. What cannot be made a solid is refused, saying what
   *  was found and how many: an edge three or more faces share, faces that
   *  run opposite ways round, parts that meet at a point. */
  private solidifyRule(
    node: ModifierNode,
    where: string,
    refuse: (why: string) => Error,
  ): RebuildRule {
    if (node.thickness === undefined)
      throw refuse(
        "needs a `thickness` (a line such as `thickness 0.1`: how thick the surfaces are made)",
      );
    const thickness = this.evaluator.evaluateToNumber(node.thickness);
    if (!Number.isFinite(thickness) || thickness <= 0)
      throw refuse(`needs a \`thickness\` above 0, not ${thickness}`);
    const offset =
      node.offset === undefined
        ? 0
        : this.evaluator.evaluateToNumber(node.offset);
    if (!Number.isFinite(offset) || offset < -1 || offset > 1)
      throw refuse(
        `needs an \`offset\` from -1 (all behind the faces) to 1 (all in front of them), not ${offset}`,
      );
    const front = (thickness * (1 + offset)) / 2;
    const back = thickness - front;

    return (parts, names) => {
      /** A shape in a message: by its name, or by its place in the block. */
      const called = (from: number): string =>
        at(names, from)
          ? `\`${at(names, from)}\``
          : parts.length === 1
            ? "its shape"
            : `shape ${from + 1} of its ${parts.length}`;
      const surfaces: Surface[] = [];
      // Every shape is read, and counted, before any is made.
      let needed = 0;
      let open = 0;
      const closed: number[] = [];
      parts.forEach((part, from) => {
        this.checkDuration();
        const surface = surfaceOf(part);
        const { problems } = surface;
        if (problems) throw refuse(solidifyProblem(called(from), problems));
        if (surface.sources.length === 0)
          throw refuse(`cannot thicken ${called(from)}, which has no faces`);
        surfaces.push(surface);
        if (surface.openParts === 0) {
          closed.push(from);
          needed += part.getAttribute("position").count;
        } else {
          open++;
          needed += 3 * solidifiedTriangleCount(surface);
        }
      });
      if (open === 0)
        throw refuse(
          "has no open surface to thicken: every shape in its block is a closed solid already — give it a `fill`, an `extrude` of an open path or an open `mesh`, or, for a hollow shell, take a smaller copy out of the solid with `difference`",
        );
      if (closed.length > 0)
        this.warn(
          `${where} left ${closed.length === 1 ? called(at(closed, 0)) : `${closed.length} of its ${parts.length} shapes`} as ${closed.length === 1 ? "it was: it is a closed solid" : "they were: they are closed solids"} already, with no open edge to thicken from`,
        );
      if (this.vertexCount + needed > this.maxVertices)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxVertices} vertices: its surfaces with a back and walls take ${needed} — lower the \`detail\` of the shapes`,
        );
      const built: THREE.BufferGeometry[] = [];
      try {
        return parts.map((part, from) => {
          const surface = at(surfaces, from);
          if (surface.openParts === 0) return { geometry: part, from };
          this.checkDuration();
          const geometry = solidifyGeometry(part, surface, front, back);
          built.push(geometry);
          if (!finitePositions(geometry))
            throw refuse(
              `moved ${called(from)} out of reach of numbers — make the \`thickness\` smaller`,
            );
          return { geometry, from };
        });
      } catch (error) {
        built.forEach((each) => each.dispose());
        throw error;
      }
    };
  }

  private vertexDuration = 0;
  private readonly vertexJobs = new Map<
    THREE.Object3D,
    (root: THREE.Group) => void
  >();
  private readonly vertexPrograms = new Set<string>();

  private windSettings(
    spec: NonNullable<ShapeProperties["wind"]>,
  ): ScatterWind {
    const direction = (spec.direction?.map((e) => this.evaluateNumber(e)) ?? [
      1, 0, 0,
    ]) as [number, number, number];
    const amplitude = this.evaluateNumber(spec.amplitude ?? 0.6);
    const period = this.evaluateNumber(spec.period ?? 12);
    const wavelength = this.evaluateNumber(spec.wavelength ?? 15);
    const stiffness = this.evaluateNumber(spec.stiffness ?? 2.5);
    if (
      ![...direction, amplitude, period, wavelength, stiffness].every((x) =>
        Number.isFinite(Math.fround(x)),
      ) ||
      !(Math.hypot(...direction) > 0)
    )
      throw paramsError(
        "wind needs finite values and a nonzero direction",
        spec,
      );
    if (
      amplitude < 0 ||
      !(Math.fround(period) > 0 && period <= 3600) ||
      !(Math.fround(wavelength) > 0 && Math.fround(stiffness) > 0)
    )
      throw paramsError(
        "wind needs nonnegative amplitude, positive wavelength and stiffness, and period in (0,3600] seconds",
        spec,
      );
    const gust = this.evaluateNumber(spec.gust ?? 0);
    if (!(gust >= 0 && gust <= 1))
      throw paramsError("wind gust needs 0..1", spec);
    return { direction, amplitude, period, wavelength, stiffness, gust };
  }

  private vertexSettings(vertex: VertexValue): ScatterWind {
    const deform = normalizeDeform(vertex.glsl);
    if (this.vertexPrograms.add(deform).size > MAX_GLSL_PROGRAMS)
      throw Error("Too many distinct vertex functions");
    return {
      direction: [1, 0, 0],
      amplitude: vertex.maxOffset,
      period: vertex.duration,
      wavelength: 1,
      stiffness: 1,
      deform,
      params: [...vertex.params],
    };
  }

  private registerVertex(
    target: THREE.Object3D,
    source: THREE.Group,
    copies: THREE.Object3D[],
    settings: ScatterWind,
  ) {
    const projected = source.children.some((c) => c instanceof ScreenLOD);
    if ((!settings.amplitude && !projected) || !copies.length) return;
    this.vertexJobs.set(target, (root) => {
      if (
        settings.amplitude &&
        (!settings.deform || deformUsesTime(settings.deform))
      )
        this.vertexDuration = Math.max(this.vertexDuration, settings.period);
      if (!this.drawsAllTextures) return;
      const install = createScatterWind(
        source,
        settings,
        glslClock(root),
        projected,
      );
      for (const copy of copies) install(copy);
    });
  }

  private readonly supports = new WeakMap<object, SurfaceTarget>();
  private onSupport(
    properties: ShapeProperties,
    build: () => THREE.Mesh | null,
  ): THREE.Object3D | null {
    if (!properties.material && !properties.wind && !properties.vertex)
      return build();
    const target: SurfaceTarget = {};
    this.supports.set(properties, target);
    try {
      const mesh = build();
      if (!mesh) return mesh;
      try {
        const vertex = properties.vertex
          ? this.evaluator.evaluateVertex(properties.vertex)
          : target.vertex;
        if (properties.wind && !target.placement)
          throw paramsError(
            "wind needs a scattering material",
            properties.wind,
          );
        const settings = properties.wind
          ? this.windSettings(properties.wind)
          : vertex
            ? this.vertexSettings(vertex)
            : undefined;
        if (!target.placement) {
          if (settings) {
            const source = new THREE.Group();
            source.add(new THREE.Mesh(mesh.geometry, mesh.material));
            this.registerVertex(mesh, source, [mesh], settings);
          }
          return mesh;
        }
        const { node, values } = target.placement;
        this.chargeNode();
        mesh.updateMatrixWorld(true);
        const grove = this.symbols.isolated(() => {
          this.symbols.set("params", [...values]);
          return this.convertScatter(node, mesh, settings);
        });
        grove.add(mesh);
        return grove;
      } catch (error) {
        disposeObject3D(mesh);
        throw error;
      }
    } finally {
      this.supports.delete(properties);
    }
  }

  /** `scatter { … }`: copies of the shapes the block builds, over the
   *  triangles of the shapes its `surface { … }` builds (`scatter.ts`, which
   *  says where each goes and why the same script gives the same places).
   *
   *  The surface is where the copies go and is not drawn: a script that
   *  wants it drawn places it as well. Both it and what is copied are built
   *  in the block's own space, by whatever statements; the options are read
   *  first, in the scope the block is written in.
   *
   *  A copy is no new shape. It is the block's objects again, with the very
   *  geometry and materials of the first, at a place, a turn and one scale:
   *  a thousand petals are one petal's vertices, and an export writes the
   *  petal once (`export/share.ts`). A block of one shape is that mesh a
   *  copy, and of more a group of them a copy.
   *
   *  Everything is counted before a copy is made: the surface's triangles
   *  and the copies' objects against `MAX_SCATTER_WORK`, the objects against
   *  the conversion's own count, and the vertices the copies draw (each
   *  copy's, though they are stored once: a boolean, a print and an STL read
   *  every copy) against the vertex budget. A `scatter` in the block is
   *  copied whole, so its copies are counted again in each of these. */
  private convertScatter(
    node: ScatterNode,
    support?: THREE.Mesh,
    wind?: ScatterWind,
  ): THREE.Object3D {
    const where =
      node.line === undefined ? "`scatter`" : `\`scatter\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const options = this.scatterOptions(node, refuse);
    const minSpacing =
      node.minSpacing === undefined
        ? 0
        : this.evaluator.evaluate(node.minSpacing);
    if (
      typeof minSpacing !== "number" ||
      !Number.isFinite(minSpacing) ||
      minSpacing < 0
    )
      throw refuse("needs finite nonnegative minSpacing");
    const reserve = minSpacing > 0 ? scatterReservation(minSpacing) : undefined;
    if (!node.surface && !support)
      throw refuse(
        "needs a `surface { … }` block inside it: the shapes its copies are scattered over (they are not drawn — place them as well to see them)",
      );

    const ground = new THREE.Group();
    const source = new THREE.Group();
    const result = new THREE.Group();
    // As in `convertDeform`: what the block builds is charged while it
    // exists, and what is left is the copies.
    const chargedBeforeOperands = this.vertexCount;
    let drawn: number;
    let copies: number;
    try {
      const over = support
        ? { meshes: [support], lines: [] }
        : this.buildOperands(ground, node.surface?.children ?? []);
      if (over.lines.length > 0)
        throw refuse(
          "scatters over shapes with faces, and its `surface` drew a line (a bare `path`) — `fill` or `extrude` it first",
        );
      if (over.meshes.length === 0)
        throw refuse(
          "has nothing to scatter over — put shapes inside its `surface { … }`",
        );
      const copied = this.buildOperands(source, node.children);
      if (copied.lines.length > 0)
        throw refuse(
          "copies shapes with faces, and its block drew a line (a bare `path`) — `fill` or `extrude` it first",
        );
      if (copied.meshes.length === 0)
        throw refuse(
          "has nothing to scatter — put the shapes to copy inside its block, beside the `surface { … }`",
        );

      // One shape is that shape a copy: no group round it. (Not one whose
      // matrix is not its position, rotation and scale: an `animate`'s
      // frame, which is copied in the group as it stands.)
      const lone =
        source.children.length === 1 ? at(source.children, 0) : undefined;
      const only = lone?.matrixAutoUpdate ? lone : undefined;
      let objects = 0;
      (only ?? source).traverse(() => objects++);
      const vertices = copied.meshes.reduce(
        (sum, mesh) => sum + mesh.geometry.getAttribute("position").count,
        0,
      );
      const triangles = over.meshes.reduce(
        (sum, mesh) => sum + surfaceTriangleCount(mesh.geometry),
        0,
      );
      // Density needs the area before the copy budgets can be checked.
      // Bound the cumulative triangle table itself before allocating it.
      if (triangles > MAX_SCATTER_WORK)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${MAX_SCATTER_WORK} surface triangles`,
        );
      const surface = scatterSurface(over.meshes, !!support);
      if (!surface)
        throw refuse(
          "has a `surface` with no area to scatter over, or one out of reach of numbers — give it shapes with faces of some size",
        );
      const count =
        options.density === undefined
          ? options.count
          : Math.floor(surface.area * options.density);
      if (count > MAX_SCATTER_COUNT)
        throw new ShapeScriptLimitError(
          `${where} density ${options.density} over area ${surface.area} requests ${count} copies, exceeding ${MAX_SCATTER_COUNT} — lower density`,
        );
      const amount = options.density === undefined ? "`count`" : "`density`";
      // Each surviving candidate checks at most 27 neighbouring buckets.
      const work =
        scatterWork(triangles, count, objects) + (reserve ? count * 27 : 0);
      if (work > MAX_SCATTER_WORK)
        throw new ShapeScriptLimitError(
          `${where} is more than is scattered: ${triangles} triangles of its surface and ${count} copies of ${objects} objects${reserve ? " plus " + count * 27 + " minSpacing cell checks" : ""} are ${work} steps, and the most is ${MAX_SCATTER_WORK} — lower ${amount}, or the \`detail\` of its surface`,
        );
      if (this.nodeCount + count * objects > this.maxNodes)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxNodes} objects: ${count} copies of ${objects === 1 ? "its shape" : `its ${objects} objects`} are ${count * objects}, and ${Math.max(0, this.maxNodes - this.nodeCount)} are left — lower ${amount}, copy fewer shapes${objects > copied.meshes.length || copied.meshes.length > 1 ? " (a `scatter` inside it is copied whole)" : ""}, or join them with \`union\``,
        );
      drawn = count * vertices;
      // The copies draw with the first's geometries: kept as they are, that
      // is one allocation drawn `count` times. An operand's copies are each
      // charged, as what reads them may make each its own.
      copies = this.sharing && count > 0 ? drawn - vertices : 0;
      if (chargedBeforeOperands + drawn - copies > this.maxVertices)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxVertices} vertices: ${count} copies of ${vertices} vertices are ${drawn}, and ${Math.max(0, this.maxVertices - chargedBeforeOperands)} are left — lower ${amount}, or the \`detail\` of the shapes it copies`,
        );
      const drawnBefore = chargedBeforeOperands + this.copyVertexCount;
      if (drawnBefore + drawn > this.maxDrawnVertices)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxDrawnVertices} ${this.drawnVertices}: ${count} copies of ${vertices} vertices are ${drawn}, and ${Math.max(0, this.maxDrawnVertices - drawnBefore)} are left — lower ${amount}, or the \`detail\` of the shapes it copies`,
        );

      this.checkDuration();
      const moved = new THREE.Vector3();
      const places = scatterPlaces(surface, { ...options, count });
      if (places.length < count)
        throw refuse(
          "placed " +
            places.length +
            " of " +
            count +
            ` candidates within the sampling budget. Reduce ${amount} or spacing, or widen slope and altitude.`,
        );
      // Mask the finished set, including spacing. Never refill rejected sites:
      // changing one patch must leave all the other candidates where they were.
      if (
        node.accept !== undefined ||
        node.scaleBy !== undefined ||
        node.exclude !== undefined ||
        reserve
      ) {
        const fieldSeed = noiseSeed(options.seed);
        const roll = scatterRandom(fieldSeed ^ 0x713ad497);
        let kept = 0;
        for (const [id, place] of places.entries()) {
          this.checkDuration();
          const threshold = roll();
          const degrees =
            (Math.acos(THREE.MathUtils.clamp(place.normal.y, -1, 1)) * 180) /
            Math.PI;
          const keep = this.evaluator.withArguments(
            ["site", "elevation", "slopeDegrees", "siteNormal", "siteId"],
            [
              place.position.toArray(),
              place.position.y,
              degrees,
              place.normal.toArray(),
              id,
            ],
            () => {
              const read = (key: "accept" | "scaleBy"): number => {
                const expr = node[key];
                if (expr === undefined) return 1;
                this.symbols.reseed(
                  fieldSeed ^
                    Math.imul(id + 1, 0x9e3779b1) ^
                    (key === "accept" ? 1 : 2),
                );
                const value = this.evaluator.evaluate(expr);
                if (key === "accept" && typeof value === "boolean")
                  return Number(value);
                if (
                  typeof value !== "number" ||
                  !Number.isFinite(value) ||
                  (key === "accept"
                    ? value < 0 || value > 1
                    : value <= 0 ||
                      !Number.isFinite(Math.fround(place.scale * value)))
                )
                  throw refuse(
                    key +
                      " at site " +
                      id +
                      " needs " +
                      (key === "accept"
                        ? "a probability from 0 to 1 or a boolean"
                        : "a positive finite scale"),
                  );
                return value;
              };
              if (node.exclude !== undefined) {
                this.symbols.reseed(
                  fieldSeed ^ Math.imul(id + 1, 0x9e3779b1) ^ 3,
                );
                const excluded = this.evaluator.evaluate(node.exclude);
                if (typeof excluded !== "boolean")
                  throw refuse("exclude at site " + id + " needs a boolean");
                if (excluded) return false;
              }
              if (threshold >= read("accept")) return false;
              if (reserve && !reserve(place.position)) return false;
              place.scale *= read("scaleBy");
              return true;
            },
          );
          if (keep) places[kept++] = place;
        }
        places.length = kept;
        drawn = kept * vertices;
        copies = this.sharing && kept > 0 ? drawn - vertices : 0;
      }
      for (const place of places) {
        const copy = (only ?? source).clone();
        if (only) {
          // Its own placement, then the copy's: a turn and one scale after a
          // placement is a placement still, so nothing is skewed.
          copy.position
            .copy(place.position)
            .add(
              moved
                .copy(only.position)
                .multiplyScalar(place.scale)
                .applyQuaternion(place.quaternion),
            );
          copy.quaternion.copy(place.quaternion).multiply(only.quaternion);
          copy.scale.copy(only.scale).multiplyScalar(place.scale);
        } else {
          copy.position.copy(place.position);
          copy.quaternion.copy(place.quaternion);
          copy.scale.setScalar(place.scale);
        }
        // (`toJSON`, which the render page is sent, writes the matrix.)
        copy.updateMatrix();
        result.add(copy);
      }
      if (wind || source.children.some((c) => c instanceof ScreenLOD))
        this.registerVertex(
          result,
          source,
          result.children.slice(),
          wind ?? {
            direction: [1, 0, 0],
            amplitude: 0,
            period: 1,
            stiffness: 1,
            wavelength: 1,
          },
        );
      this.nodeCount += places.length * objects;
    } catch (error) {
      disposeObject3D(source);
      throw error;
    } finally {
      disposeObject3D(ground);
      this.vertexCount = chargedBeforeOperands;
    }
    // What the copies draw with is the first's, and the result's now.
    disposeScratch([source], result);
    this.vertexCount += drawn - copies;
    this.copyVertexCount += copies;
    if (!support) {
      this.applyExplicitTransforms(result, node.properties);
      this.applyCurrentTransform(result);
    }
    return result;
  }

  /** `animate { … }`: a group that carries what its block builds, placed by
   *  its `key` lines at their times (`pose.ts`, which moves it afterwards).
   *  The keys are read first, in the scope the block is written in. The
   *  block's shapes are built about its own origin, as a boolean's are, so
   *  the group is the joint they turn about; where the block was written (the
   *  `translate`, `rotate` and `scale` in force) is its frame, which no key
   *  changes. An `animate` inside is in this one's space, and is carried.
   *
   *  A frame that is a move, a turn and one scale goes into the group's own
   *  placement with the pose. Any other (`scale 2 1 1`, a skew) would make a
   *  shear of a turn inside it, which a position, a rotation and a scale
   *  cannot hold, so it stands on a group of its own around the keyed one:
   *  its matrix is the frame, exactly, and is never recomputed (its position,
   *  rotation and scale are not read). That group is one more object of the
   *  model's, and is charged as one.
   *
   *  The model is built standing at time 0, and so is anything that reads
   *  the block's shapes while the script runs. */
  private convertAnimate(node: AnimateNode): THREE.Group {
    const where =
      node.line === undefined ? "`animate`" : `\`animate\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const channels = this.animateChannels(node, refuse);
    const { properties } = node;
    const turned = properties.orientation ?? properties.rotation;
    const rest: PoseTrack["rest"] = {
      position: new THREE.Vector3(
        ...this.animateNumbers(
          this.evaluateVector3(properties.position),
          "position",
          refuse,
        ),
      ),
      quaternion: turned ? this.rotationOf(turned) : new THREE.Quaternion(),
      scale: new THREE.Vector3(...this.animateSize(properties.size, refuse)),
    };
    const frame = this.currentTransform().matrix.clone();
    const placed = frame.equals(new THREE.Matrix4());
    const apart = !placed && !frameKeepsShape(frame);
    // Before anything is built, so a model over its budget leaves nothing.
    if (apart) this.chargeNode();
    const group = new THREE.Group();
    this.nameOf(group, properties);
    this.animateDepth++;
    try {
      this.inScope(group, () => {
        this.resetFrame();
        this.addChildren(group, node.children);
      });
    } finally {
      this.animateDepth--;
    }
    const track: PoseTrack = {
      target: group,
      ...(node.line === undefined ? {} : { line: node.line }),
      ...(placed || apart ? {} : { frame }),
      ease: node.ease ?? "linear",
      rest,
      ...channels,
    };
    standAtStart(track);
    this.tracks.push(track);
    if (!apart) return group;
    const stand = new THREE.Group();
    stand.matrixAutoUpdate = false;
    stand.matrix.copy(frame);
    return stand.add(group);
  }

  /** `skeleton { … }`: a group its bones stand in, about its own origin, and
   *  the bones read back from it once all are built. What an `attach` made is
   *  handed to its bone then, so it may be written before the bone or after. */
  private convertSkeleton(node: SkeletonNode, rig?: RigParts): THREE.Group {
    const where = rig?.where ?? `\`skeleton\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const { properties, ease } = node;
    // (Its size is held to what an `animate`'s is: above 0 each way.)
    this.animateSize(properties.size, refuse);
    const frame = this.currentTransform().matrix.clone();
    this.applyPlacement(frame, properties);
    // Read here, in the scope the skeleton is written in, and handed on as
    // numbers: a bone's own scope may have other values of the same names.
    const shared = (line: AnimateLine): AnimateLine => ({
      line: line.line,
      value: {
        type: "number",
        value: this.evaluator.evaluateToNumber(line.value),
      },
    });
    const state: SkeletonState = {
      where,
      bones: [],
      named: new Map(),
      open: { depth: this.animateDepth },
      attached: [],
      pace: {
        ...(ease ? { ease } : {}),
        ...(node.duration ? { duration: shared(node.duration) } : {}),
        ...(node.steps ? { steps: shared(node.steps) } : {}),
      },
      timed: false,
      tracks: new Map(),
      iks: [],
      skins: [],
      sways: [],
    };
    let iks: SkeletonIk[] = [];
    let skins: SkeletonSkin[] = [];
    let sways: SkeletonSway[] = [];
    const outer = { skeleton: this.skeleton, attaching: this.attaching };
    const group = new THREE.Group();
    this.nameOf(group, properties);
    this.skeleton = state;
    this.attaching = false;
    try {
      this.inScope(group, () => {
        this.resetFrame();
        this.addChildren(group, node.children);
        if (rig) {
          // (Where the bones are, whatever the script's lines moved.)
          this.resetFrame();
          this.addChildren(group, rig.shapes());
          for (const skin of state.skins)
            if (skin.line === node.line) skin.quiet = true;
          state.iks.push(...rig.iks);
        }
        this.finishSkeleton(state, group, refuse);
        iks = this.solveIks(state, group);
        sways = this.prepareSways(state, group);
        skins = this.bindSkins(state, group);
      });
    } finally {
      this.skeleton = outer.skeleton;
      this.attaching = outer.attaching;
    }
    this.skeletons.push({
      ...(node.line === undefined ? {} : { line: node.line }),
      object: group,
      bones: state.bones,
      ...(iks.length > 0 ? { iks } : {}),
      ...(skins.length > 0 ? { skins } : {}),
      ...(sways.length > 0 ? { sways } : {}),
      ...(rig ? { rig: rig.info } : {}),
    });
    // As an `animate`'s: a frame that a position, a rotation and a scale
    // cannot hold stays the matrix it is.
    if (frameKeepsShape(frame)) group.applyMatrix4(frame);
    else {
      group.matrixAutoUpdate = false;
      group.matrix.copy(frame);
    }
    return group;
  }

  /** `rig humanoid { … }`: a `skeleton` whose bones, keys and feet are worked
   *  out here (`rig.ts`) and whose shapes are written here (`rigShapes.ts`),
   *  and which is then made as any other. Its lines are read in the scope it
   *  is written in, and every limit is held before anything is built. */
  private convertRig(node: RigNode): THREE.Group {
    const where = `\`rig\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const { kind, options, line } = node;
    if (this.skeleton)
      throw refuse(
        "is inside a `skeleton` or another `rig`, and is a skeleton of its own — write it beside that one",
      );
    const read = (value: Expression, what: string): number => {
      const number = this.evaluator.evaluateToNumber(value);
      if (!Number.isFinite(number))
        throw refuse(`needs its \`${what}\` to be a number, not ${number}`);
      return number;
    };
    const between = (
      value: Expression,
      what: string,
      least: number,
      most: number,
    ): number => {
      const number = read(value, what);
      if (!(number >= least && number <= most))
        throw refuse(
          `needs its \`${what}\` from ${least} to ${most}, not ${readable(number)}`,
        );
      return number;
    };

    // ── What it is ──
    const anime = kind === "anime";
    const person = kind === "humanoid" || kind === "chibi" || anime;
    const takes: RigOptionName[] = [
      "height",
      ...RIG_PROPORTIONS[kind],
      ...(kind === "bird" ? (["spread"] as const) : []),
      "accent",
      ...(person ? (["skin"] as const) : []),
      ...(anime ? (["hair", "eyes", "outfit"] as const) : []),
    ];
    if (node.face && !anime)
      throw refuse(
        `has a \`face\` (line ${node.face.line}), which only a \`rig anime\` has`,
      );
    if (node.gaze && !anime)
      throw refuse(
        `has a \`gaze\`${lineOf(node.gaze.line)}, which only a \`rig anime\` has (and a \`vrm\`)`,
      );
    for (const name of Object.keys(options) as RigOptionName[])
      if (!takes.includes(name))
        throw refuse(
          `is a ${kind}, which has no \`${name}\`: it takes ${takes.join(", ")}`,
        );
    const proportions = Object.fromEntries(
      (
        [
          "head",
          "neck",
          "body",
          "legs",
          "arms",
          "width",
          "ears",
          "tail",
          "wings",
          "hairLength",
        ] as const
      ).map((name) => {
        const asked = options[name];
        return [
          name,
          asked ? between(asked.value, name, ...RIG_PROPORTION_RANGE) : 1,
        ];
      }),
    ) as RigProportions;
    const height = options.height
      ? between(options.height.value, "height", 0.01, 1000)
      : RIG_HEIGHTS[kind];
    const layout = rigLayout(
      kind,
      proportions,
      height,
      options.spread ? between(options.spread.value, "spread", 0, 1) : 0,
    );
    const colour = (
      name: "accent" | "skin" | "hair" | "eyes",
      own: readonly [number, number, number],
    ): readonly [number, number, number] => {
      const asked = options[name];
      if (!asked) return own;
      const [r, g, b] = this.evaluateRGBA(asked.value);
      return [r, g, b];
    };
    const palette = anime
      ? {
          main: ANIME_PALETTE.outfit,
          accent: ANIME_PALETTE.accent,
          skin: ANIME_PALETTE.skin,
        }
      : rigPalette(kind);
    const accent = colour("accent", palette.accent);
    const skin = colour("skin", palette.skin);
    let wear: AnimeWear = "concert";
    if (options.outfit) {
      const said = options.outfit.value as { type?: string; value?: unknown };
      const found = ANIME_WEARS.find(
        (each) => said.type === "string" && said.value === each,
      );
      if (!found)
        throw refuse(
          `needs its \`outfit\` (line ${options.outfit.line}) to be one of ${ANIME_WEARS.map((each) => `"${each}"`).join(", ")}`,
        );
      wear = found;
    }
    const bare = new Set<string>();
    if (node.bare) {
      const names = layout.bones.map(({ name }) => name);
      for (const value of node.bare.names) {
        const name = this.joined([value]);
        if (!names.includes(name))
          throw refuse(
            `has no bone "${name}" to leave \`bare\` (line ${node.bare.line}): it has ${names.join(", ")}`,
          );
        bare.add(name);
      }
      if (bare.size === 0) for (const name of names) bare.add(name);
    }

    // ── What it does ──
    const { clip } = node;
    const asked = clip?.options ?? {};
    const number = (
      name: RigClipOption,
      least: number,
      most: number,
    ): Record<string, number> => {
      const value = asked[name];
      return value === undefined
        ? {}
        : { [name]: between(value, `clip\`'s \`${name}`, least, most) };
    };
    let baked: BakedClip | undefined;
    if (clip) {
      if (asked.speed !== undefined && asked.duration !== undefined)
        throw refuse(
          "gives its `clip` a `speed` and a `duration`, and either says the other",
        );
      const repeat = number("repeat", 1, MAX_CLIP_REPEATS);
      if (repeat["repeat"] !== undefined && !Number.isInteger(repeat["repeat"]))
        throw refuse(
          `needs its \`clip\`'s \`repeat\` to be a whole number, not ${readable(repeat["repeat"])}`,
        );
      baked = bakeClip(
        layout,
        {
          name: clip.name,
          ...repeat,
          ...number("speed", 0.05, 20),
          ...number("duration", 0.1, 1000),
          ...number("stride", 0, MAX_CLIP_STRIDE),
          ...number("around", 0, 10_000),
        },
        refuse,
      );
    }
    // ── Where a `formation` has it stand ──
    const named =
      node.properties.name === undefined
        ? undefined
        : String(this.evaluator.evaluate(node.properties.name));
    if (named !== undefined) this.rigNames.add(named);
    // ── What a `dialogue` has it say ──
    const spoken =
      named === undefined
        ? []
        : this.dialogueLines().filter((line) => line.speaker === named);
    if (
      named !== undefined &&
      this.dialogue?.drafts.some((d) => d.speaker === named)
    )
      this.dialogue.speakers.set(named, {
        face: kind === "anime" || !!this.dialogue.speakers.get(named)?.face,
      });
    const marks =
      named === undefined ? undefined : this.formation?.dancers.get(named);
    let properties = node.properties;
    let placing:
      { marks: FormationDraftMark[]; local: THREE.Vector3[] } | undefined;
    if (marks && this.formation) {
      const by = this.formation.where;
      if (!node.dance)
        throw refuse(
          `is placed by the ${by}, which moves rigs that \`dance\`: give it a \`dance\` in place of its \`clip\``,
        );
      if (node.properties.position)
        throw refuse(
          `is placed by the ${by}, which says where it stands: leave out its \`position\``,
        );
      const [first] = marks as [FormationDraftMark];
      // Its marks in its own space: the rig's turn and size undone.
      const linear = new THREE.Matrix4();
      this.applyPlacement(linear, node.properties);
      const undo = linear.clone().invert();
      const local = marks.map((mark) => {
        const away = new THREE.Vector3(
          mark.place[0] - first.place[0],
          mark.place[1] - first.place[1],
          mark.place[2] - first.place[2],
        );
        const own = away.clone().applyMatrix4(undo);
        if (Math.abs(own.y) > 1e-6 * (1 + away.length()))
          throw refuse(
            `is placed by the ${by} at another height on line ${mark.line} than at its first mark: a formation moves dancers over level ground`,
          );
        return own;
      });
      placing = { marks, local };
      properties = {
        ...node.properties,
        position: {
          type: "tuple",
          elements: first.place.map((value) => ({
            type: "number" as const,
            value,
          })),
        },
      };
    }
    const danced = node.dance
      ? this.rigDance(node, layout, refuse, placing)
      : undefined;
    const moved = baked ?? danced;
    // What it looks at, and when: a rig that stands still moves for as long.
    const gazing = node.gaze
      ? this.gazeNumbers(node.gaze, refuse, node)
      : undefined;
    // An anime rig's face, and the hands its keys say, which turn its
    // fingers on top of what the rig's motion does.
    const facePlan =
      kind === "anime"
        ? this.animeFace(
            node,
            moved?.times.at(-1) ?? 0,
            spoken,
            gazing ? gazing.timing.start + gazing.timing.duration : 0,
          )
        : undefined;
    // Its tails and skirt swing for a motion that ends where it began.
    const hipsMoved = moved?.motions.get("hips")?.position ?? [];
    const swing =
      hipsMoved.length < 6 ||
      Math.hypot(
        ...[0, 1, 2].map(
          (axis) =>
            (hipsMoved[axis] as number) -
            (hipsMoved[hipsMoved.length - 3 + axis] as number),
        ),
      ) < 0.02;
    // Its own head, where the script shapes one.
    if (node.head && kind !== "anime")
      throw refuse(
        `has an \`animeHead\` (line ${node.head.line}), which only a \`rig anime\` has`,
      );
    const headSpec = node.head ? this.animeHeadSpec(node.head) : undefined;
    const contacts = rigContacts(node, layout);
    const life =
      node.life && facePlan
        ? animeLife(
            node.life,
            (e) => this.evaluator.evaluateToNumber(e),
            facePlan,
            !!node.face?.blink,
            moved,
          )
        : undefined;
    const acting = life?.motion ?? moved;
    const keyed =
      facePlan && facePlan.hands.length > 0
        ? animeHands(layout, facePlan, acting)
        : acting;

    // The bones a `gaze` turns are bones that move, so the skins bend at them
    // (the neck's, and the chest's where the torso follows with a `lag`).
    const posed = gazing
      ? bonesAtRest(keyed, [
          "neck",
          "head",
          ...(gazing.timing.lag ? ["chest"] : []),
        ])
      : keyed;
    const gazeFace: AnimeGazeFace = { irises: [] };

    const before = this.tracks.length;
    const group = this.convertSkeleton(
      {
        type: "skeleton",
        ...(line === undefined ? {} : { line }),
        properties,
        children: [...this.rigBones(layout, posed, line), ...contacts.children],
      },
      {
        where,
        info: {
          kind,
          height,
          ...(baked ? { clip: baked.clip } : {}),
          ...(danced ? { dance: danced.dance } : {}),
        },
        iks: layout.legs.flatMap(({ foot, pole }): IkDraft[] => {
          if (contacts.planted.has(foot)) return [];
          const spans = keyed?.spans.get(foot);
          return keyed && spans
            ? [
                {
                  name: foot,
                  where: `${where}: its "${foot}"`,
                  ...(line === undefined ? {} : { line }),
                  pole: new THREE.Vector3(...pole),
                  lift: 0,
                  ease: "linear",
                  // (A clip's cycles are each the first; a dance is worked
                  // out from its beginning to its end.)
                  ...(baked
                    ? {
                        cycle: {
                          period: baked.clip.duration / baked.clip.repeat,
                          repeat: baked.clip.repeat,
                        },
                      }
                    : {}),
                  spans: spans.map(({ from, to, position, turn }) => ({
                    kind: to === undefined ? "key" : "lock",
                    line: line ?? 0,
                    from,
                    to: to ?? from,
                    position: new THREE.Vector3(...position),
                    orientation: turn,
                  })),
                },
              ]
            : [];
        }),
        shapes: () => {
          if (anime) {
            const own = this.currentTransform().material.color;
            return withLine(
              animeShapes(
                layout,
                {
                  hair: colour("hair", ANIME_PALETTE.hair),
                  eyes: colour("eyes", ANIME_PALETTE.eyes),
                  skin,
                  outfit: own ? [own.r, own.g, own.b] : ANIME_PALETTE.outfit,
                  accent,
                  wear,
                },
                bare,
                facePlan ?? this.animeFace(node, 0),
                swing,
                headSpec,
                gazing || life ? gazeFace : undefined,
              ),
              line,
            );
          }
          const source = rigSource(
            layout,
            {
              // The colour in force, where the script gave one.
              ...(this.currentTransform().material.color
                ? {}
                : { main: palette.main }),
              accent,
              skin,
            },
            bare,
          );
          const nodes = (text: string): SceneNode[] =>
            withLine(parseShapeScript(text), line);
          const lined = line === undefined ? {} : { line };
          // Where the script hung bones of its own on the rig's (a ponytail,
          // a skirt), the rig's body follows its own bones alone.
          const own: SceneNode[] =
            (this.skeleton?.bones.length ?? 0) > layout.bones.length
              ? [
                  {
                    type: "skinLine",
                    kind: "bones",
                    line: line ?? 0,
                    name: layout.bones.map(({ name }): Expression => ({
                      type: "string",
                      value: name,
                    })),
                  },
                ]
              : [];
          return [
            ...(source.skin
              ? [
                  {
                    type: "skinned" as const,
                    ...lined,
                    children: [...own, ...nodes(source.skin)],
                  },
                ]
              : []),
            ...source.attached.map(({ bone, source: text }): AttachNode => ({
              type: "attach",
              ...lined,
              name: [{ type: "string", value: bone }],
              children: nodes(text),
            })),
          ];
        },
      },
    );
    // Standing still with nothing of the script's in it, all that moves is its
    // face and what swings with that.
    if (kind === "anime" && !life && !moved && node.children.length === 0)
      for (const track of this.tracks.slice(before))
        this.idleFaceTracks.add(track);
    if (anime) {
      const head = this.skeletons
        .at(-1)
        ?.bones.find((each) => each.name === "head")?.object;
      if (head) this.rigHeads.set(group, head);
      if (head && life && !gazing)
        this.naturalEffects.push(lifeEyes(head, gazeFace, life));
    }
    if (gazing) this.gazeRig(group, gazing, gazeFace, where);
    if (placing && danced && named !== undefined && this.formation) {
      const { marks: written } = placing;
      const travel = danced.travel ?? [];
      this.rigPaths.set(group, travel);
      const ends = [written[0], written.at(-1)] as const;
      this.formation.placed.push({
        name: named,
        skeleton: group,
        marks: travel,
        beat: 60 / danced.dance.tempo,
        height,
        distance: written.reduce((sum, mark, index) => {
          const before = written[index - 1];
          return before
            ? sum +
                Math.hypot(
                  mark.place[0] - before.place[0],
                  mark.place[2] - before.place[2],
                )
            : sum;
        }, 0),
        loops:
          !!ends[0] &&
          !!ends[1] &&
          Math.hypot(
            ends[1].place[0] - ends[0].place[0],
            ends[1].place[2] - ends[0].place[2],
          ) < 1e-6,
        travels: danced.dance.travels?.length ?? 0,
      });
    }
    return group;
  }

  /** An `anime` rig's `animeHead`: its values evaluated and the block read
   *  (`resolveAnimeHead`). The pictures it names are looked up as `texture`
   *  looks them up, by the name as written, and told as used. */
  private animeHeadSpec(head: RigHeadNode): AnimeHeadSpec {
    const lines = head.lines.map((entry) => ({
      line: entry.line,
      name: entry.name,
      tokens: entry.args.map((arg): HeadToken => {
        if ("word" in arg) return arg;
        const value = this.evaluator.evaluate(arg.value);
        if (typeof value === "number" || typeof value === "string")
          return { value };
        throw new Error(
          `\`animeHead\` (line ${entry.line}): \`${entry.name}\` takes numbers, words and quoted names`,
        );
      }),
    }));
    const spec = resolveAnimeHead(
      lines,
      (name) => {
        const found = findTextureAsset(
          name,
          this.options.textures ?? textureAssets(),
        );
        if (found !== undefined) this.headTextures.add(name);
        return found;
      },
      (words) => this.warn(words),
    );
    // Each head with pictures bakes two 1024 × 1024 pictures (8 MiB): a scene
    // has room for a few, and the rest are drawn from their features, said
    // (whether or not pictures are drawn here, so the warnings are the same).
    if (spec.front && ++this.pictureHeads > MOST_PICTURE_HEADS) {
      this.warn(
        `an \`animeHead\` with pictures is the ${this.pictureHeads}th in this model, and ${MOST_PICTURE_HEADS} is the most: it is drawn without its pictures (its features drawn on)`,
      );
      delete spec.front;
      delete spec.side;
      spec.paint = new Set();
    }
    // Where no picture is drawn (an export that carries none), the features
    // its pictures would have are drawn in their place: no face without eyes.
    if (this.options.drawTextures === false) {
      spec.paint = new Set();
      delete spec.front;
      delete spec.side;
    }
    return spec;
  }

  /** An `anime` rig's `face` in seconds: its keys at the jingle's beats
   *  and bars, and the length its keys loop over — the rig's motion's, or,
   *  for a rig that stands still, a while past its last key. */
  private animeFace(
    node: RigNode,
    moving: number,
    spoken: readonly DialogueLine[] = [],
    /** When its `gaze` ends: a rig that stands still moves until then. */
    looking = 0,
  ): AnimeFacePlan {
    const face = node.face;
    const where = `\`face\`${lineOf(face?.line)}`;
    const keys = (face?.keys ?? []).map((key) => {
      const time = this.evaluator.evaluateToNumber(key.time);
      if (!Number.isFinite(time) || time < 0)
        throw new Error(
          `${where}: its \`key\` (line ${key.line}) needs a time of 0 or more, not ${time}`,
        );
      const weight = key.expressionWeight
        ? this.evaluator.evaluateToNumber(key.expressionWeight)
        : undefined;
      if (weight !== undefined && !(weight >= 0 && weight <= 1))
        throw Error(
          where +
            " key line " +
            key.line +
            ": expected expression weight from 0 to 1",
        );
      return { ...key, seconds: this.stageSeconds(time, key.unit), weight };
    });
    if (keys.length > MAX_POSE_KEYS)
      throw new ShapeScriptLimitError(
        `${where} has more than ${MAX_POSE_KEYS} \`key\` lines`,
      );
    let every = 4;
    if (face?.blink?.none) every = 0;
    else if (face?.blink?.every) {
      every = this.evaluator.evaluateToNumber(face.blink.every);
      if (!(every >= 0.5 && every <= 60))
        throw new Error(
          `${where}: \`blink every\` (line ${face.blink.line}) needs from 0.5 to 60 seconds, not ${readable(every)}`,
        );
    }
    const last = Math.max(0, ...keys.map((key) => key.seconds));
    // (A face that moves for its lines alone stays a moment after the last.)
    const said = Math.max(0, ...spoken.map((line) => line.end));
    const duration =
      moving > 0
        ? moving
        : Math.max(6, last + 2, spoken.length ? said + 1 : 0, looking);
    if (moving > 0 && last > moving + 1e-6)
      this.warn(
        `${where} has a key at ${readable(last)} s, after the rig's motion ends at ${readable(moving)} s: it is not shown`,
      );
    const sorted = [...keys].sort((a, b) => a.seconds - b.seconds);
    return {
      duration,
      every,
      blinks: sorted.filter((key) => key.blink).map((key) => key.seconds),
      winks: sorted.flatMap((key) =>
        key.wink ? [{ time: key.seconds, side: key.wink }] : [],
      ),
      expressions: sorted.flatMap((key) =>
        key.expression
          ? [
              {
                time: key.seconds,
                name: key.expression as AnimeExpression,
                ...(key.weight === undefined ? {} : { weight: key.weight }),
              },
            ]
          : [],
      ),
      mouths: this.spokenMouths(
        sorted.flatMap((key) =>
          key.mouth
            ? [{ time: key.seconds, name: key.mouth as AnimeMouth }]
            : [],
        ),
        spoken,
        duration,
      ),
      hands: sorted.flatMap((key) =>
        key.hands
          ? [
              {
                time: key.seconds,
                gesture: key.hands.gesture as AnimeGesture,
                side: key.hands.side ?? "both",
              },
            ]
          : [],
      ),
    };
  }

  /** A face's own mouth keys with its speaker's lines in their place
   *  (`mouthsWithLines`): within the face's loop, and no more than
   *  `MAX_LIP_KEYS` of the lines'. */
  private spokenMouths(
    own: { time: number; name: AnimeMouth }[],
    spoken: readonly DialogueLine[],
    duration: number,
  ): { time: number; name: AnimeMouth }[] {
    if (spoken.length === 0) return own;
    const lines = spoken
      .filter((line) => line.start < duration - 1e-9)
      .map((line) => {
        const end = Math.min(line.end, duration);
        return {
          start: line.start,
          end,
          keys: line.keys.filter((key) => key.time < end - 1e-9),
        };
      });
    this.checkLipKeys(lines, spoken[0]?.speaker);
    return mouthsWithLines(own, lines).filter(
      (key) => key.time < duration - 1e-9,
    ) as { time: number; name: AnimeMouth }[];
  }

  /** No more than `MAX_LIP_KEYS` mouth keys for one speaker's lines. */
  private checkLipKeys(
    lines: readonly { keys: readonly unknown[] }[],
    speaker: string | undefined,
  ): void {
    const count = lines.reduce((sum, line) => sum + line.keys.length, 0);
    if (count > MAX_LIP_KEYS)
      throw new ShapeScriptLimitError(
        `${this.dialogue?.where ?? "`dialogue`"}: "${speaker}"'s lines make ${count} mouth shapes, past the most, ${MAX_LIP_KEYS} — fewer or shorter lines`,
      );
  }

  private rigDance(
    node: Pick<RigNode, "clip" | "dance" | "line">,
    layout: RigLayout,
    refuse: (why: string) => Error,
    placing?: { marks: FormationDraftMark[]; local: THREE.Vector3[] },
    /** What dances, as a warning names it. */
    said = `\`rig\`${lineOf(node.line)}`,
  ): BakedDance & { travel?: TravelMark[] } {
    const dance = node.dance as NonNullable<RigNode["dance"]>;
    if (node.clip)
      throw refuse(
        `has a \`clip\` (line ${node.clip.line}) and a \`dance\`, and plays one of them — a dance may \`walk\`, \`run\` and \`jump\` among its moves`,
      );
    const between = (
      value: Expression,
      what: string,
      least: number,
      most: number,
      whole = false,
    ): number => {
      const number = this.evaluator.evaluateToNumber(value);
      if (!(number >= least && number <= most))
        throw refuse(
          `needs its \`dance\`'s \`${what}\` from ${least} to ${most}, not ${readable(number)}`,
        );
      if (whole && !Number.isInteger(number))
        throw refuse(
          `needs its \`dance\`'s \`${what}\` to be a whole number, not ${readable(number)}`,
        );
      return number;
    };
    const { options } = dance;
    const jingle = this.jingle?.draft;
    const tempo = options.tempo
      ? between(options.tempo.value, "tempo", 20, 400)
      : (jingle?.tempo ?? 120);
    if (!options.tempo && !jingle) this.unbeaten.push(said);
    if (options.tempo && jingle && Math.abs(jingle.tempo - tempo) > 1e-9)
      this.warn(
        `${said} dances at ${readable(tempo)} beats a minute and its \`jingle\` plays at ${readable(jingle.tempo)}: leave out the dance's \`tempo\` to dance to the music`,
      );
    const meter = options.meter
      ? between(options.meter.value, "meter", 1, 16, true)
      : 4;
    const blend = options.blend
      ? between(options.blend.value, "blend", 0, 8)
      : 0.5;
    const moves = dance.moves.map((move): DanceMoveAsked => {
      const name = move.name as DanceMoveName;
      const what = (option: string): string => `${name}\`'s \`${option}`;
      const said = move.options;
      if (said.beats !== undefined && said.bars !== undefined)
        throw refuse(
          `gives its \`${name}\` (line ${move.line}) \`beats\` and \`bars\`, and either says the other`,
        );
      const beats =
        said.bars !== undefined
          ? between(said.bars, what("bars"), 1, 64, true) * meter
          : said.beats !== undefined
            ? between(said.beats, what("beats"), 1, 256, true)
            : meter;
      const only = (
        option: string,
        given: unknown,
        allowed: readonly DanceMoveName[],
      ): void => {
        if (given !== undefined && !allowed.includes(name))
          throw refuse(
            `gives its \`${name}\` (line ${move.line}) a \`${option}\`, which only ${allowed.join(", ")} take`,
          );
      };
      only("turns", said.turns, ["spin"]);
      only("stride", said.stride, ["sidestep", "walk", "run", "jump"]);
      only("left` or `right", move.side, [
        "step",
        "tap",
        "heel",
        "kick",
        "sidestep",
        "spin",
      ]);
      return {
        name,
        line: move.line,
        beats,
        ...(move.side ? { side: move.side } : {}),
        ...(said.turns === undefined
          ? {}
          : { turns: between(said.turns, what("turns"), 0.25, 16) }),
        ...(said.stride === undefined
          ? {}
          : {
              stride: between(said.stride, what("stride"), 0, MAX_CLIP_STRIDE),
            }),
        ...(said.blend === undefined
          ? {}
          : { blend: between(said.blend, what("blend"), 0, 8) }),
        ...(move.gesture
          ? {
              gesture: {
                name: move.gesture.name as DanceGesture,
                ...(move.gesture.side ? { side: move.gesture.side } : {}),
              },
            }
          : {}),
      };
    });
    const start = jingle?.start ?? 0;
    const beat = 60 / tempo;
    const travel = placing?.marks.map((mark, index): TravelMark => ({
      time:
        mark.unit === "bar"
          ? start + mark.time * STAGE_BAR_BEATS * beat
          : mark.unit === "beat"
            ? start + mark.time * beat
            : mark.time,
      x: placing.local[index]?.x ?? 0,
      z: placing.local[index]?.z ?? 0,
      face: mark.face,
      line: mark.line,
    }));
    const baked = bakeDance(
      layout,
      {
        tempo,
        start,
        meter,
        blend,
        moves,
        ...(travel ? { travel } : {}),
      },
      refuse,
    );
    return travel ? { ...baked, travel } : baked;
  }

  /** A rig's bones as `bone` blocks, each in the one that holds it. */
  private rigBones(
    { bones }: RigLayout,
    baked: Pick<BakedClip, "times" | "motions"> | undefined,
    line: number | undefined,
  ): BoneNode[] {
    /** How each stands at rest in the skeleton's space. */
    const stands = new Map<string, THREE.Matrix4>();
    const made = new Map<string, BoneNode>();
    const roots: BoneNode[] = [];
    for (const { name, parent, at: place, turn } of bones) {
      const holder = parent === undefined ? undefined : stands.get(parent);
      const inverse = (holder ?? new THREE.Matrix4()).clone().invert();
      const local = new THREE.Vector3(...place).applyMatrix4(inverse);
      stands.set(
        name,
        (holder ?? new THREE.Matrix4())
          .clone()
          .multiply(
            new THREE.Matrix4().compose(
              local,
              turn ?? new THREE.Quaternion(),
              new THREE.Vector3(1, 1, 1),
            ),
          ),
      );
      // A bone its rig swings (an anime rig's twin tails and skirt) is moved
      // by its `sway` alone, so it takes none of the baked motion.
      const motion = animeSwings(name) ? undefined : baked?.motions.get(name);
      const bone: BoneNode = {
        type: "bone",
        ...(line === undefined ? {} : { line }),
        name: [{ type: "string", value: name }],
        keys: [],
        properties: { position: local.toArray() },
        children: [],
        ...(baked && motion
          ? { baked: { times: baked.times, ...motion } }
          : {}),
        ...(turn ? { restTurn: turn.toArray() } : {}),
      };
      made.set(name, bone);
      (made.get(parent ?? "")?.children ?? roots).push(bone);
    }
    return roots;
  }

  /** Check a built skeleton, and hand its attached shapes to their bones. */
  private finishSkeleton(
    state: SkeletonState,
    root: THREE.Group,
    refuse: (why: string) => Error,
  ): void {
    const { bones, attached, named } = state;
    const inside = (object: THREE.Object3D, where: string): void => {
      let top: THREE.Object3D | null = object;
      while (top && top !== root) top = top.parent;
      if (!top)
        throw new Error(
          `${where} is inside something that makes one shape of what it holds, or copies it (a boolean, a builder, a modifier, a \`scatter\`, a value, a function) — put it in the \`skeleton\` itself, and such blocks inside it; a \`define\` with \`option\`s may hold bones`,
        );
    };
    for (const { object, name, line } of bones)
      inside(object, boneLabel("bone", name, line));
    for (const { group, where } of state.skins) inside(group, where);
    if (bones.length === 0)
      throw refuse(
        'has no `bone` — add one (`bone "hips" { … }`), or use a `group`',
      );
    for (const { name, where, group } of attached) {
      inside(group, where);
      const bone = named.get(name);
      if (bone === undefined)
        throw new Error(
          `${where} names no bone of its \`skeleton\`, which has ${bones
            .slice(0, 24)
            .map((each) => `"${each.name}"`)
            .join(", ")}${bones.length > 24 ? ", …" : ""}`,
        );
      at(bones, bone).object.add(group);
    }
    if (state.pace.duration && !state.timed)
      this.warn(
        refuse(
          "has a `duration` that no bone takes: it is for bones with `motion` lines and no `duration` of their own, and one with `key` lines ends at its last key",
        ).message,
      );
  }

  /** A `bone`'s or an `attach`'s name: its values as one string, as a body's
   *  `name` is, so `bone "leg " i` names one for each turn of a loop. */
  private boneName(node: BoneNode | AttachNode | IkNode | SwayNode): string {
    const name = this.joined(node.name);
    if (name.trim() === "")
      throw new Error(
        `${boneLabel(node.type, undefined, node.line)} has an empty name`,
      );
    return name;
  }

  private joined(values: readonly Expression[]): string {
    return values
      .flatMap((value) => [this.evaluator.evaluate(value)].flat())
      .map(printable)
      .join("");
  }

  /** `bone "name" { … }`: a group about its joint, in the group of the bone
   *  around it. Its `position` and `orientation`, after the `translate` and
   *  `rotate` in force, are its rest, and the frame of its track: so its
   *  `key` and `motion` lines, an `animate`'s in everything else, move and
   *  turn it from there. A bone has no scale, its own or one around it inside
   *  the skeleton: every joint stays a move and a turn, and every length is
   *  in the units it is written in. */
  private convertBone(node: BoneNode): THREE.Group {
    const state = this.skeleton;
    const name = this.boneName(node);
    const where = boneLabel("bone", name, node.line);
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    if (!state)
      throw refuse("is of a `skeleton { … }` block, and goes inside one");
    if (this.attaching && !state.open.attach)
      throw refuse(
        "is inside an `attach` of a bone not yet written, or of a block in one — write the `attach` after the bone it names, and the bone directly in it",
      );
    if (this.skin)
      throw refuse(
        "is inside a `skinned`, which holds the shapes that bend — write it in the `skeleton`, beside the `skinned`",
      );
    const { open } = state;
    if (this.animateDepth !== open.depth)
      throw refuse(
        "is inside an `animate` of its `skeleton` — make that a `bone`, which takes the same lines",
      );
    const before = state.named.get(name);
    if (before !== undefined)
      throw refuse(
        `has the name of another${lineOf(at(state.bones, before).line)}, and each bone of a \`skeleton\` has its own`,
      );
    if (state.bones.length >= MAX_SKELETON_BONES)
      throw new ShapeScriptLimitError(
        `${where} is one too many: a \`skeleton\` has ${MAX_SKELETON_BONES} bones at most`,
      );
    const { properties, keys, motion, line, children } = node;
    if (
      properties.size !== undefined ||
      motion?.size !== undefined ||
      keys.some(({ size }) => size !== undefined)
    )
      throw refuse(
        "has a `size`, and a bone is moved and turned only — size the shapes in it, or the whole `skeleton`",
      );
    if (node.ease !== undefined && keys.length === 0 && !motion)
      throw refuse("has an `ease` and no `key` lines for it");

    const frame = this.currentTransform().matrix.clone();
    const scale = new THREE.Vector3().setFromMatrixColumn(frame, 0).length();
    if (!frameKeepsShape(frame) || Math.abs(scale - 1) > 1e-9)
      throw refuse(
        "is scaled or mirrored by what is around it inside its `skeleton`, and a bone is moved and turned only — write its lengths as they are, or size the whole `skeleton`",
      );
    const turned = properties.orientation ?? properties.rotation;
    const position = this.animateNumbers(
      this.evaluateVector3(properties.position),
      "position",
      refuse,
    );
    const rest = frame.multiply(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...position),
        turned
          ? this.rotationOf(turned)
          : new THREE.Quaternion(...(node.restTurn ?? [])),
        new THREE.Vector3(1, 1, 1),
      ),
    );

    // The lines that move it, with what its skeleton gives them. Its rest is
    // not among them: a bone may say both.
    const timed = motion !== undefined && node.duration === undefined;
    state.timed ||= timed;
    const ease = node.ease ?? (keys.length > 0 ? state.pace.ease : undefined);
    const steps = node.steps ?? (motion ? state.pace.steps : undefined);
    const duration = timed ? state.pace.duration : node.duration;
    const { baked } = node;
    const moves = keys.length > 0 || motion !== undefined || !!baked;
    const channels: Pick<
      PoseTrack,
      "position" | "orientation" | "size" | "turn"
    > = baked
      ? {
          ...(baked.position
            ? { position: { times: baked.times, values: baked.position } }
            : {}),
          turn: { times: baked.times, values: baked.turn },
        }
      : moves || duration || steps
        ? this.animateChannels(
            {
              ...(ease ? { ease } : {}),
              ...(steps ? { steps } : {}),
              ...(duration ? { duration } : {}),
              ...(motion ? { motion } : {}),
              keys,
              properties: {},
              // (Its own functions, which its formulas may call.)
              children: children.filter(isFunctionDefine),
            },
            refuse,
          )
        : {};

    const group = new THREE.Group();
    group.name = name;
    const index = state.bones.length;
    state.named.set(name, index);
    state.bones.push({
      name,
      ...(line === undefined ? {} : { line }),
      ...(open.bone === undefined ? {} : { parent: open.bone }),
      object: group,
      rest,
      moves,
    });
    this.animateDepth++;
    state.open = { bone: index, depth: this.animateDepth };
    // (In a bone that an `attach` holds, it is a bone's block like any.)
    const attaching = this.attaching;
    this.attaching = false;
    try {
      this.inScope(group, () => {
        this.resetFrame();
        this.addChildren(group, children);
      });
    } finally {
      this.animateDepth--;
      state.open = open;
      this.attaching = attaching;
    }
    if (!moves) {
      group.applyMatrix4(rest);
      return group;
    }
    const track: PoseTrack = {
      target: group,
      ...(line === undefined ? {} : { line }),
      frame: rest,
      ease: ease ?? "linear",
      rest: {
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        scale: new THREE.Vector3(1, 1, 1),
      },
      ...channels,
    };
    standAtStart(track);
    this.tracks.push(track);
    this.boneTracks.set(track, state.where);
    state.tracks.set(index, track);
    return group;
  }

  /** `ik "name" { … }`: read in the scope it is written in, and kept until
   *  every bone is known, so it may stand before its bones or after. */
  private readIk(node: IkNode): void {
    const state = this.skeleton;
    const name = this.boneName(node);
    const where = boneLabel("ik", name, node.line);
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    if (!state)
      throw refuse("is of a `skeleton { … }` block, and goes inside one");
    if (!node.pole)
      throw refuse(
        "needs a `pole`: the way its middle joint bends, in the axes of the bone the limb hangs from (`pole 1 0 0` for the knee of a figure that faces +x)",
      );
    const pole = new THREE.Vector3(
      ...this.animateValues(
        node.pole.values,
        "position",
        refuse,
        `its \`pole\` on line ${node.pole.line}`,
      ),
    );
    if (!(pole.length() > 0) || !Number.isFinite(pole.length()))
      throw refuse("needs a `pole` that points some way, not 0 0 0");
    pole.normalize();
    const number = (value: Expression, what: string): number => {
      const read = this.evaluator.evaluateToNumber(value);
      if (!Number.isFinite(Math.fround(read)) || read < 0)
        throw refuse(`needs ${what} to be a number of 0 or more, not ${read}`);
      return read;
    };
    const lift = node.lift ? number(node.lift.value, "its `lift`") : 0;

    const spans: IkDraft["spans"] = [];
    const span = (command: IkSpanCommand): void => {
      const { type: kind, line, on, position, orientation } = command;
      const at = `its \`${kind}\` on line ${line}`;
      if (spans.length >= MAX_IK_SPANS)
        throw new ShapeScriptLimitError(
          `${where} has more than ${MAX_IK_SPANS} \`lock\`, \`key\` and \`fk\` lines`,
        );
      const [from = 0, to = from] = command.times.map((time) =>
        number(time, `the times of ${at}`),
      );
      if (kind !== "key" && !(to > from))
        throw refuse(
          `needs ${at} to end after it begins, not from ${from} to ${to}`,
        );
      const before = spans[spans.length - 1];
      if (before && !(from > before.to))
        throw refuse(
          `needs its lines in order of time, with time between them to go from one to the next: ${at} begins at ${from}, and the \`${before.kind}\` on line ${before.line} ends at ${before.to}`,
        );
      const placed =
        position && this.animateValues(position, "position", refuse, at);
      const turned =
        orientation &&
        this.animateValues(orientation, "orientation", refuse, at);
      spans.push({
        kind,
        line,
        from,
        to,
        ...(on ? { on: this.joined(on) } : {}),
        ...(placed ? { position: new THREE.Vector3(...placed) } : {}),
        ...(turned ? { orientation: orientationQuaternion(...turned) } : {}),
      });
    };
    const run = (commands: readonly IkCommand[]): void => {
      for (const command of commands) {
        this.checkDuration();
        if (command.type === "define") this.handleDefine(command);
        else if (command.type === "for") {
          this.symbols.pushScope();
          try {
            for (const value of this.iterations(command.iterable)) {
              this.symbols.set(command.variable, value);
              run(command.commands);
            }
          } finally {
            this.symbols.popScope();
          }
        } else span(command);
      }
    };
    this.symbols.pushScope();
    try {
      run(node.commands);
    } finally {
      this.symbols.popScope();
    }
    if (!spans.some(({ kind }) => kind !== "fk"))
      throw refuse(
        "places nothing — say where the bone is: `lock 0 1 position 0 0.1 0` for a while, or `key 1 position 0.3 0.4 0` at a time",
      );
    state.iks.push({
      name,
      where,
      ...(node.line === undefined ? {} : { line: node.line }),
      pole,
      lift,
      ease: node.ease ?? "smooth",
      spans,
    });
  }

  /** Solve a built skeleton's `ik`s (`ik.ts`) and give each one's three bones
   *  their turns. One that reads a bone another turns is solved after it. */
  private solveIks(state: SkeletonState, root: THREE.Group): SkeletonIk[] {
    const { iks, bones, named, tracks } = state;
    if (iks.length === 0) return [];
    const called = (index: number): string => `"${at(bones, index).name}"`;
    const read = bones.map(({ object, parent, rest }, index): IkBone => {
      const top = parent === undefined ? root : at(bones, parent).object;
      const lead = placeWithin(object.parent, top);
      const track = tracks.get(index);
      return {
        ...(parent === undefined ? {} : { parent }),
        lead,
        rest,
        ...(track ? { track } : {}),
      };
    });

    const turnedBy = new Map<number, IkDraft>();
    const plans = iks.map((ik) => {
      const refuse = (why: string): Error => new Error(`${ik.where} ${why}`);
      const find = (name: string, what: string): number => {
        const index = named.get(name);
        if (index !== undefined) return index;
        const listed = bones.slice(0, 24).map((each) => `"${each.name}"`);
        throw refuse(
          `${what} no bone of its \`skeleton\`, which has ${listed.join(", ")}${bones.length > 24 ? ", …" : ""}`,
        );
      };
      const end = find(ik.name, "names");
      const lower = at(bones, end).parent;
      const upper = lower === undefined ? undefined : at(bones, lower).parent;
      if (lower === undefined || upper === undefined)
        throw refuse(
          "needs two bones above the one it names, to turn for it: a foot is in a shin, in a thigh",
        );
      for (const index of [upper, lower, end]) {
        const other = turnedBy.get(index);
        if (other)
          throw refuse(
            `turns ${called(index)}, and so does ${other.where} — a bone is turned by one \`ik\``,
          );
        turnedBy.set(index, ik);
        if (tracks.get(index)?.position)
          throw refuse(
            `turns ${called(index)}, whose own lines move its \`position\` — a limb's joints keep their places: move the bone it hangs from`,
          );
      }
      for (const [from, to] of [
        [upper, lower],
        [lower, end],
      ] as const) {
        const { lead, rest } = at(read, to);
        const length = new THREE.Vector3()
          .setFromMatrixPosition(lead.clone().multiply(rest))
          .length();
        if (!(length > 1e-6) || !Number.isFinite(length))
          throw refuse(
            `needs the joint of ${called(to)} away from the joint of ${called(from)}: between them is the length of a bone, and it is ${readable(length)}`,
          );
      }
      const task: IkTask = {
        upper,
        lower,
        end,
        pole: ik.pole,
        lift: ik.lift,
        ease: ik.ease,
        spans: ik.spans.map(({ on, line, ...span }): IkSpan => {
          if (on === undefined) return span;
          const what = `puts its \`${span.kind}\` on line ${line} on "${on}",`;
          return { ...span, on: find(on, what) };
        }),
        ...(ik.cycle ? { cycle: ik.cycle } : {}),
      };
      const reads = ikReads(read, task);
      const own = [end, lower, upper].find((index) => reads.has(index));
      if (own !== undefined)
        throw refuse(
          `has a place on a bone that ${called(own)} carries, which goes where the place does — put it on a bone outside the limb`,
        );
      return { ik, task, reads, refuse };
    });

    const ground = plans.find(({ task }) =>
      task.spans.some(({ kind, on }) => kind === "lock" && on === undefined),
    );
    if (this.animateDepth > 0 && ground)
      this.warn(
        `${ground.ik.where} locks to the ground of its \`skeleton\`, and an \`animate\` or a \`bone\` around the \`skeleton\` carries that ground along — to walk over ground that stands still, move the figure by its first bone (\`bone "hips" { motion position … }\`)`,
      );

    const results = new Map<IkDraft, SkeletonIk>();
    const waiting = [...plans];
    while (waiting.length > 0) {
      const ready = waiting.findIndex(({ reads }) =>
        waiting.every(
          ({ task }) =>
            ![task.upper, task.lower, task.end].some((bone) => reads.has(bone)),
        ),
      );
      const plan = waiting.splice(Math.max(0, ready), 1);
      const { ik, task, refuse } = at(plan, 0);
      if (ready < 0)
        throw refuse(
          "waits for another `ik` that waits for it: each has a place on a bone the other turns or carries — put one of them on a bone neither turns",
        );
      const left = Math.max(0, MAX_IK_SOLVES - this.ikSolves);
      const result = solveIk(
        read,
        task,
        left,
        (needed) =>
          new ShapeScriptLimitError(
            `${refuse("is more than is solved").message}: its motion takes ${needed} solutions, and ${left} of a model's ${MAX_IK_SOLVES} are left — make the motion shorter, or use fewer \`ik\`s`,
          ),
        () => this.checkDuration(),
      );
      this.ikSolves += result.solves;
      for (const part of ["upper", "lower", "end"] as const) {
        const index = task[part];
        const bone = at(bones, index);
        const before = tracks.get(index);
        const track: PoseTrack = {
          target: bone.object,
          ...(bone.line === undefined ? {} : { line: bone.line }),
          frame: bone.rest,
          ease: "linear",
          rest: {
            position: new THREE.Vector3(),
            quaternion: new THREE.Quaternion(),
            scale: new THREE.Vector3(1, 1, 1),
          },
          turn: { times: result.times, values: result[part] },
        };
        // In the place of the track its own lines made.
        if (before) {
          this.tracks[this.tracks.indexOf(before)] = track;
          this.boneTracks.delete(before);
        } else this.tracks.push(track);
        this.boneTracks.set(track, state.where);
        tracks.set(index, track);
        at(read, index).track = track;
        bone.moves = true;
        standAtStart(track);
      }
      this.warnIk(task, result, called, refuse);
      results.set(ik, {
        ...(ik.line === undefined ? {} : { line: ik.line }),
        end: task.end,
        lower: task.lower,
        upper: task.upper,
        // (Of a clip, the first cycle's: every other has the same.)
        locks: task.spans
          .filter(({ kind }) => kind === "lock")
          .map(({ from, to, on }) => ({
            from,
            to,
            ...(on === undefined ? {} : { on }),
          })),
        slip: result.slip,
        keys: result.times.length,
      });
    }
    return iks.flatMap((ik) => results.get(ik) ?? []);
  }

  /** Say what an `ik` could not do, once for each kind, and when. */
  private warnIk(
    task: IkTask,
    { far, near, along, length, slip }: IkResult,
    called: (index: number) => string,
    refuse: (why: string) => Error,
  ): void {
    const when = ({ from, to }: IkTrouble): string =>
      from === to
        ? `at ${readable(from)} s`
        : `between ${readable(from)} s and ${readable(to)} s`;
    const limb = `${called(task.upper)} and ${called(task.lower)}`;
    const say = (why: string): void => this.warn(refuse(why).message);
    if (far)
      say(
        `is out of reach ${when(far)}: at ${readable(far.at)} s its place is ${readable(length + far.worst)} from the joint of ${called(task.upper)}, and ${limb} are ${readable(length)} long together, so they are held out straight, ${readable(far.worst)} short of it — bring the place or the bone the limb hangs from nearer, or end a lock sooner`,
      );
    if (near)
      say(
        `is nearer than it can fold ${when(near)}: at ${readable(near.at)} s its place is ${readable(near.worst)} too near the joint of ${called(task.upper)}, since ${limb} are not of one length — move the place away, or make the two nearer in length`,
      );
    if (along)
      say(
        `has its limb in line with its \`pole\` ${when(along)}, which then says nothing of the way ${called(task.lower)} bends: it keeps the side it had, and may swing round after — use a \`pole\` across the limb`,
      );
    if (!far && !near && slip > length * IK_ACCURACY * 10)
      say(
        `strays ${readable(slip)} from its place while a \`lock\` holds it: what carries the limb or the place moves too fast between its keys, or jumps`,
      );
  }

  /** `sway "name" { … }`: read in the scope it is written in, and kept until
   *  every bone is known, so it may stand before its bones or after. */
  private readSway(node: SwayNode): void {
    const state = this.skeleton;
    const name = this.boneName(node);
    const where = boneLabel("sway", name, node.line);
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    if (!state)
      throw refuse(
        "is of a `skeleton { … }` or a `rig { … }` block, and goes inside one",
      );
    const { options } = node;
    const number = (value: Expression, what: string): number => {
      const read = this.evaluator.evaluateToNumber(value);
      if (!Number.isFinite(Math.fround(read)))
        throw refuse(`needs ${what} to be a number, not ${read}`);
      return read;
    };
    const option = (own: keyof typeof SWAY_RANGES, unit = 1): number => {
      const said = options[own];
      if (!said) return SWAY_DEFAULTS[own] * unit;
      const value = number(
        said.values[0] as Expression,
        `its \`${own}\` (line ${said.line})`,
      );
      const [least, most] = SWAY_RANGES[own];
      if (!(value >= least && value <= most))
        throw refuse(
          `needs its \`${own}\` (line ${said.line}) from ${least} to ${most}, not ${readable(value)}`,
        );
      return value * unit;
    };
    let gravity = new THREE.Vector3(0, -SWAY_DEFAULTS.gravity, 0);
    if (options.gravity) {
      const said = options.gravity;
      const numbers = said.values.map((value) =>
        number(value, `its \`gravity\` (line ${said.line})`),
      );
      const [x = 0, y, z = 0] = numbers;
      gravity =
        y === undefined
          ? new THREE.Vector3(0, -x, 0)
          : new THREE.Vector3(x, y, z);
      if (!(gravity.length() <= 1000))
        throw refuse(
          `needs its \`gravity\` (line ${said.line}) at most 1000, not ${readable(gravity.length())}`,
        );
    }
    const colliders: SwayDraft["colliders"] = [];
    const collide = (command: SwayCollideCommand): void => {
      const at = `its \`collide\` on line ${command.line}`;
      if (colliders.length >= MAX_SWAY_COLLIDERS)
        throw new ShapeScriptLimitError(
          `${where} has more than ${MAX_SWAY_COLLIDERS} \`collide\` lines`,
        );
      const bone = this.joined(command.name);
      if (bone.trim() === "") throw refuse(`has an empty name in ${at}`);
      const radius = number(command.radius, `the \`radius\` of ${at}`);
      if (!(radius > 0) || radius > 1000)
        throw refuse(
          `needs the \`radius\` of ${at} above 0 and at most 1000, not ${readable(radius)}`,
        );
      const from = command.position
        ? new THREE.Vector3(
            ...this.animateValues(command.position, "position", refuse, at),
          )
        : new THREE.Vector3();
      let to: NonNullable<SwayDraft["colliders"][number]["to"]> | undefined;
      if (command.to) {
        const values = command.to.flatMap((value) => [
          this.evaluator.evaluate(value),
        ]);
        to =
          values.length === 3 &&
          values.every((each) => typeof each === "number")
            ? {
                at: new THREE.Vector3(
                  ...this.animateValues(command.to, "position", refuse, at),
                ),
              }
            : { name: values.flat().map(printable).join("") };
      }
      colliders.push({
        name: bone,
        line: command.line,
        radius,
        from,
        ...(to ? { to } : {}),
      });
    };
    const run = (commands: readonly SwayCommand[]): void => {
      for (const command of commands) {
        this.checkDuration();
        if (command.type === "define") this.handleDefine(command);
        else if (command.type === "for") {
          this.symbols.pushScope();
          try {
            for (const value of this.iterations(command.iterable)) {
              this.symbols.set(command.variable, value);
              run(command.commands);
            }
          } finally {
            this.symbols.popScope();
          }
        } else collide(command);
      }
    };
    this.symbols.pushScope();
    try {
      run(node.commands);
    } finally {
      this.symbols.popScope();
    }
    state.sways.push({
      name,
      where,
      ...(node.line === undefined ? {} : { line: node.line }),
      chain: {
        stiffness: option("stiffness"),
        damping: option("damping"),
        mass: option("mass"),
        gravity,
        radius: option("radius"),
        limit: option("limit", Math.PI),
      },
      colliders,
    });
  }

  /** A built skeleton's `sway`s: each one's line of bones found and checked,
   *  and given a track whose keys are written once the model's motion is
   *  known (`finishSways`), so a skin binds to them as to bones that move. */
  private prepareSways(
    state: SkeletonState,
    root: THREE.Group,
  ): SkeletonSway[] {
    const { sways, bones, named, tracks } = state;
    if (sways.length === 0) return [];
    const listed = (): string =>
      `${bones
        .slice(0, 24)
        .map((each) => `"${each.name}"`)
        .join(", ")}${bones.length > 24 ? ", …" : ""}`;
    const children = new Map<number, number[]>();
    bones.forEach(({ parent }, index) => {
      if (parent !== undefined)
        children.set(parent, [...(children.get(parent) ?? []), index]);
    });
    const swung = new Map<number, SwayDraft>();
    const called = (index: number): string => `"${at(bones, index).name}"`;
    const chains = sways.map((draft): SwayChain => {
      const refuse = (why: string): Error => new Error(`${draft.where} ${why}`);
      const find = (name: string, what: string): number => {
        const index = named.get(name);
        if (index !== undefined) return index;
        throw refuse(
          `${what} no bone of its \`skeleton\`, which has ${listed()}`,
        );
      };
      const line: number[] = [find(draft.name, "names")];
      for (;;) {
        const below = children.get(line[line.length - 1] as number) ?? [];
        if (below.length === 0) break;
        if (below.length > 1)
          throw refuse(
            `follows the bones below ${called(line[0] as number)}, and ${called(line[line.length - 1] as number)} holds ${below.map(called).join(" and ")} — a \`sway\` is one line of bones: give each line a \`sway\` of its own`,
          );
        line.push(below[0] as number);
      }
      if (line.length < 2)
        throw refuse(
          `needs a bone below ${called(line[0] as number)}, at the tip of what swings: the line is the bone it names and those below it, and the last one is where it ends`,
        );
      for (const index of line) {
        const other = swung.get(index);
        if (other)
          throw refuse(
            `swings ${called(index)}, and so does ${other.where} — a bone is in one \`sway\``,
          );
        swung.set(index, draft);
        if (tracks.has(index))
          throw refuse(
            `swings ${called(index)}, which its own \`key\` or \`motion\` lines, a rig or an \`ik\` move already — a swinging bone is moved by its \`sway\` alone`,
          );
      }
      const colliders = draft.colliders.map(
        ({ name, line: at_, radius, from, to }): SwayCollider => {
          const what = `puts its \`collide\` on line ${at_} on "${name}",`;
          const bone = find(name, `${what} which is`);
          const other =
            to === undefined
              ? undefined
              : "name" in to
                ? {
                    bone: find(to.name, `${what} to "${to.name}", which is`),
                    at: new THREE.Vector3(),
                  }
                : { bone, at: to.at };
          return {
            bone,
            radius,
            from,
            ...(other ? { to: other } : {}),
          };
        },
      );
      return { bones: line, ...draft.chain, colliders };
    });
    // What a sway hangs from and collides with is read, so it may not swing.
    chains.forEach((chain, which) => {
      const draft = at(sways, which);
      const refuse = (why: string): Error => new Error(`${draft.where} ${why}`);
      const above = (index: number | undefined): number[] => {
        const found: number[] = [];
        for (
          let each = index;
          each !== undefined;
          each = at(bones, each).parent
        )
          found.push(each);
        return found;
      };
      const reads = [
        ...above(at(bones, chain.bones[0] as number).parent),
        ...chain.colliders.flatMap(({ bone, to }) => [
          ...above(bone),
          ...above(to?.bone),
        ]),
      ];
      for (const index of reads) {
        const other = swung.get(index);
        if (other)
          throw refuse(
            other === draft
              ? `collides with ${called(index)}, which it swings itself`
              : `hangs from or collides with ${called(index)}, or a bone that carries it, which ${other.where} swings — a sway reads the bones that hold and touch it, and those do not swing`,
          );
      }
      for (let j = 1; j < chain.bones.length; j++) {
        const index = chain.bones[j] as number;
        const { object, rest } = at(bones, index);
        const holder = at(bones, chain.bones[j - 1] as number).object;
        const length = new THREE.Vector3()
          .setFromMatrixPosition(
            placeWithin(object.parent, holder).multiply(rest),
          )
          .length();
        if (!(length > 1e-6) || !Number.isFinite(length))
          throw refuse(
            `needs the joint of ${called(index)} away from the joint of ${called(chain.bones[j - 1] as number)}: between them is the length of what swings, and it is ${readable(length)}`,
          );
      }
    });

    // The bones as `solveSways` reads them, with their motion.
    const read = bones.map(({ object, parent, rest }, index): IkBone => {
      const top = parent === undefined ? root : at(bones, parent).object;
      const track = tracks.get(index);
      return {
        ...(parent === undefined ? {} : { parent }),
        lead: placeWithin(object.parent, top),
        rest,
        ...(track ? { track } : {}),
      };
    });
    // A track for each bone that turns, its keys written later: a skin made
    // now follows it.
    const made = chains.map((chain) =>
      chain.bones.slice(0, -1).map((index): PoseTrack => {
        const bone = at(bones, index);
        const track: PoseTrack = {
          target: bone.object,
          ...(bone.line === undefined ? {} : { line: bone.line }),
          frame: bone.rest,
          ease: "linear",
          rest: {
            position: new THREE.Vector3(),
            quaternion: new THREE.Quaternion(),
            scale: new THREE.Vector3(1, 1, 1),
          },
          turn: { times: [0], values: [0, 0, 0, 1] },
        };
        // (At its rest until then.)
        standAtStart(track);
        this.tracks.push(track);
        this.boneTracks.set(track, state.where);
        tracks.set(index, track);
        bone.moves = true;
        return track;
      }),
    );
    const infos = chains.map((chain, which): SkeletonSway => ({
      ...(at(sways, which).line === undefined
        ? {}
        : { line: at(sways, which).line as number }),
      bones: chain.bones,
      colliders: chain.colliders.length,
      keys: 0,
      warmup: 0,
      settled: true,
      seam: 0,
      swing: 0,
    }));
    this.swayJobs.push({
      where: state.where,
      carried: this.animateDepth > 0,
      root,
      bones: read,
      chains,
      drafts: sways,
      tracks: made,
      infos,
    });
    return infos;
  }

  /** Solve the skeletons' sways over the model's motion, `period` seconds
   *  long, and write their keys. A skeleton no longer in the model is passed
   *  over: it stands as at time 0. */
  private finishSways(model: THREE.Group, period: number): void {
    for (const job of this.swayJobs) {
      let top: THREE.Object3D = job.root;
      while (top.parent) top = top.parent;
      if (top !== model) continue;
      const left = Math.max(0, MAX_SWAY_WORK - this.swayWork);
      const first = at(job.drafts, 0);
      const { results, work } = solveSways(
        job.bones,
        job.chains,
        period,
        left,
        (needed) =>
          new ShapeScriptLimitError(
            `${first.where} is more than is worked out: the sways of its \`skeleton\` take ${needed} steps over the model's motion of ${readable(period)} s, and ${left} of a model's ${MAX_SWAY_WORK} are left — make the motion shorter, or use fewer \`sway\`s, bones or \`collide\` lines`,
          ),
        () => this.checkDuration(),
      );
      this.swayWork += work;
      results.forEach((result, which) => {
        const draft = at(job.drafts, which);
        const chain = at(job.chains, which);
        at(job.tracks, which).forEach((track, j) => {
          const turn = track.turn as { times: number[]; values: number[] };
          turn.times = result.times;
          turn.values = at(result.turns, j);
        });
        Object.assign(at(job.infos, which), {
          keys: result.times.length,
          warmup: result.warmup,
          settled: result.settled,
          seam: result.seam,
          swing: result.swing,
        });
        const length = chain.bones.reduce((sum, _, j) => {
          const next = chain.bones[j + 1];
          if (next === undefined) return sum;
          return (
            sum +
            new THREE.Vector3()
              .setFromMatrixPosition(
                at(job.bones, next)
                  .lead.clone()
                  .multiply(at(job.bones, next).rest),
              )
              .length()
          );
        }, 0);
        const say = (why: string): void => this.warn(`${draft.where} ${why}`);
        if (!result.settled && result.seam > length * SWAY_SETTLE * 10)
          say(
            `still swings differently from one loop of the motion to the next after ${result.warmup} warm-up loop${result.warmup === 1 ? "" : "s"}: its tip was ${readable(result.seam)} from where it began, and that is spread over the loop so it does not jump — more \`damping\` settles it`,
          );
        // (Its own `radius` is room kept; what is told is the line itself in
        // what it collides with.)
        const into = result.inside - chain.radius;
        if (into > length * 0.05)
          say(
            `goes ${readable(into)} into what it collides with at ${readable(result.insideAt)} s: it is pushed out at each step, and pulled back in by its length or its \`limit\` — give it a lower \`stiffness\` or a wider \`limit\`, or move the \`collide\``,
          );
        if (job.carried && which === 0)
          say(
            "swings with how its `skeleton` moves inside it: an `animate` or a `bone` around the `skeleton` carries it along without swinging it — move the figure by its first bone",
          );
      });
    }
  }

  /** `attach "name" { … }`: shapes about the named bone's joint, wherever in
   *  the skeleton the block is written. `finishSkeleton` puts them there. */
  private convertAttach(node: AttachNode): THREE.Group {
    const state = this.skeleton;
    const name = this.boneName(node);
    const where = boneLabel("attach", name, node.line);
    if (!state)
      throw new Error(
        `${where} is of a \`skeleton { … }\` block, and goes inside one`,
      );
    const group = new THREE.Group();
    const outer = this.attaching;
    const open = state.open;
    this.attaching = true;
    // (A bone carries it, so what may not be carried may not be in it.)
    this.animateDepth++;
    // A bone in it hangs from the bone it names, if that is written already
    // (a rig's are): a ponytail on a rig's head.
    const holder = state.named.get(name);
    state.open = {
      ...(holder === undefined ? {} : { bone: holder, attach: true as const }),
      depth: this.animateDepth,
    };
    try {
      this.inScope(group, () => {
        this.resetFrame();
        this.addChildren(group, node.children);
      });
    } finally {
      this.animateDepth--;
      this.attaching = outer;
      state.open = open;
    }
    state.attached.push({ name, where, group });
    return group;
  }

  /** `skinned { … }`: the shapes its block builds, each a mesh of its own, as
   *  they are while the bones rest. They are kept in a group until every bone
   *  and its motion is known (`bindSkins`), so the block may stand before its
   *  bones or after. */
  private convertSkinned(node: SkinnedNode): THREE.Group {
    const where = `\`skinned\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const state = this.skeleton;
    if (!state)
      throw refuse("is of a `skeleton { … }` block, and goes inside one");
    if (
      this.attaching ||
      this.skin ||
      state.open.bone !== undefined ||
      this.animateDepth !== state.open.depth
    )
      throw refuse(
        "is inside a `bone`, an `attach`, an `animate` or another `skinned`, which would carry it — write it in the `skeleton` itself: it follows the bones by where they rest",
      );
    const group = new THREE.Group();
    const draft: SkinDraft = {
      where,
      ...(node.line === undefined ? {} : { line: node.line }),
      group,
      depth: this.shapeDepth + 1,
      only: [],
      blends: [],
      paints: [],
    };
    const temporary = new THREE.Group();
    // As in `convertDeform`: the block's shapes are charged while they exist,
    // and refunded when they are disposed.
    const chargedBeforeOperands = this.vertexCount;
    const made: {
      geometry: THREE.BufferGeometry;
      material: THREE.Material | THREE.Material[];
      name: string;
    }[] = [];
    this.skin = draft;
    try {
      const { meshes, lines } = this.buildOperands(temporary, node.children);
      if (lines.length > 0)
        throw refuse(
          "bends shapes with faces, and its block drew a line (a bare `path`) — `fill` or `extrude` it first",
        );
      if (meshes.length === 0)
        throw refuse("has nothing to bend — put the shapes inside its block");
      for (const mesh of meshes)
        made.push({
          geometry: blockSpaceGeometry(mesh),
          material: Array.isArray(mesh.material)
            ? mesh.material.map((each) => each.clone())
            : mesh.material.clone(),
          name: mesh.name,
        });
    } finally {
      this.skin = undefined;
      disposeObject3D(temporary);
      this.vertexCount = chargedBeforeOperands;
    }
    try {
      while (made.length > 0) {
        const { geometry, material, name } = at(made.splice(0, 1), 0);
        const mesh = this.makeMesh(geometry, material);
        mesh.name = name;
        group.add(mesh);
      }
      this.applyCurrentTransform(group);
      // (Its lines are placed in the block; the block, in the skeleton.)
      state.skins.push(draft);
      return group;
    } catch (error) {
      for (const { geometry, material } of made) {
        geometry.dispose();
        for (const each of [material].flat()) each.dispose();
      }
      disposeObject3D(group);
      throw error;
    }
  }

  /** A `bones`, `blend` or `weight` line of the `skinned` that is open. */
  private readSkinLine(node: SkinLineNode): void {
    const { kind, line } = node;
    const draft = this.skin;
    const said = `\`${kind}\` (line ${line})`;
    if (!draft || this.shapeDepth !== draft.depth)
      throw new Error(
        `${said} is inside a block that makes a shape — write it in the \`skinned\` itself, or in a loop or a \`group\` there`,
      );
    const where = `${draft.where}: its ${said}`;
    const number = (value: Expression, what: string): number => {
      const read = this.evaluator.evaluateToNumber(value);
      if (!Number.isFinite(Math.fround(read)) || read < 0)
        throw new Error(
          `${where} needs ${what} to be a number of 0 or more, not ${read}`,
        );
      return read;
    };
    if (kind === "bones") {
      for (const value of node.name)
        draft.only.push({ name: this.joined([value]), where });
      return;
    }
    const name = node.name.length > 0 ? this.joined(node.name) : undefined;
    if (kind === "blend") {
      if (!node.value) return;
      const value = number(node.value, "its length");
      draft.blends.push({
        ...(name === undefined ? {} : { name }),
        where,
        value,
      });
      return;
    }
    if (name === undefined || !node.position || !node.radius) return;
    if (draft.paints.length >= MAX_SKIN_PAINTS)
      throw new ShapeScriptLimitError(
        `${draft.where} has more than ${MAX_SKIN_PAINTS} \`weight\` lines`,
      );
    const radius = number(node.radius, "its `radius`");
    const amount = node.amount ? number(node.amount, "its `amount`") : 1;
    if (!(radius > 0) || amount > 1)
      throw new Error(
        `${where} needs a \`radius\` above 0 and an \`amount\` from 0 to 1, not ${radius} and ${amount}`,
      );
    const { matrix } = this.currentTransform();
    const place = this.animateValues(
      node.position,
      "position",
      (why) => new Error(`${draft.where} ${why}`),
      `its ${said}`,
    );
    draft.paints.push({
      name,
      where,
      place: new THREE.Vector3(...place).applyMatrix4(matrix),
      radius: radius * Math.cbrt(Math.abs(matrix.determinant())),
      amount,
    });
  }

  /** Bind a built skeleton's `skinned` meshes to its bones (`skin.ts`), each
   *  block's to joints of its own list: no other skeleton's bones, and no
   *  other block's weights, are ever read. A mesh none of whose bones moves
   *  stays the plain mesh it is. */
  private bindSkins(state: SkeletonState, root: THREE.Group): SkeletonSkin[] {
    const { skins, bones, named, tracks } = state;
    if (skins.length === 0) return [];
    // Where each bone rests, in the skeleton's space.
    const rests: THREE.Matrix4[] = [];
    for (const { object, parent, rest } of bones) {
      const top = parent === undefined ? root : at(bones, parent).object;
      const place = placeWithin(object.parent, top).multiply(rest);
      if (parent !== undefined) place.premultiply(at(rests, parent));
      rests.push(place);
    }
    const places = rests.map((rest) =>
      new THREE.Vector3().setFromMatrixPosition(rest),
    );
    const moving: boolean[] = [];
    for (const { parent, moves } of bones)
      moving.push(moves || (parent !== undefined && at(moving, parent)));
    /** The half joint of each bone that has one, for every skin of it. */
    const halves = new Map<number, THREE.Group>();

    const bound = skins.map((draft): SkeletonSkin => {
      const { where, group, line } = draft;
      const find = (name: string, at_: string): number => {
        const index = named.get(name);
        if (index !== undefined) return index;
        const listed = bones.slice(0, 24).map((each) => `"${each.name}"`);
        throw new Error(
          `${at_} names no bone of its \`skeleton\` "${name}", which has ${listed.join(", ")}${bones.length > 24 ? ", …" : ""}`,
        );
      };
      // The bones it follows: the ones named and those between them.
      const follows = new Set<number>();
      const asked = draft.only.map(({ name, where: said }) => find(name, said));
      if (asked.length === 0) bones.forEach((_, index) => follows.add(index));
      for (const index of asked) follows.add(index);
      for (const index of asked) {
        const between: number[] = [];
        let up = at(bones, index).parent;
        while (up !== undefined && !asked.includes(up)) {
          between.push(up);
          up = at(bones, up).parent;
        }
        if (up !== undefined) for (const each of between) follows.add(each);
      }
      const used = [...follows].sort((a, b) => a - b);

      // A bone that never moves from the one that holds it is no joint: what
      // is on it is on the other.
      const jointOf = new Map<number, number>();
      const held: number[] = [];
      const segments: [THREE.Vector3, THREE.Vector3][][] = [];
      const reach = new Map<number, number>();
      for (const index of used) {
        const { parent, moves } = at(bones, index);
        const holder = parent === undefined ? undefined : jointOf.get(parent);
        if (holder === undefined || moves) {
          jointOf.set(index, held.length);
          held.push(index);
          segments.push([]);
        } else jointOf.set(index, holder);
        const from = at(places, index);
        const ends = bones.flatMap((bone, child) =>
          bone.parent === index ? [at(places, child)] : [],
        );
        const own = at(segments, defined(jointOf.get(index), "a joint"));
        for (const to of ends) own.push([from, to]);
        const longest = Math.max(0, ...ends.map((to) => from.distanceTo(to)));
        reach.set(index, longest > 0 ? longest : Infinity);
        // The last bone of a limb goes on the way the limb came.
        if (ends.length === 0)
          own.push([
            from,
            parent === undefined
              ? from
              : from
                  .clone()
                  .addScaledVector(from.clone().sub(at(places, parent)), 0.5),
          ]);
      }

      const meshes = [...group.children] as THREE.Mesh[];
      const own = placeWithin(group, root);
      const flipped = own.determinant() < 0;
      for (const { geometry } of meshes) {
        geometry.applyMatrix4(own);
        if (flipped) reverseWinding(geometry);
      }
      const box = defined(
        deformBounds(meshes.map(({ geometry }) => geometry)),
        "a skin's bounds",
      );
      const across = new THREE.Vector3(...box.max).distanceTo(
        new THREE.Vector3(...box.min),
      );
      if (!Number.isFinite(across) || !Number.isFinite(Math.fround(across)))
        throw new Error(`${where} has shapes out of reach of numbers`);
      const joints = held.map((index, joint): SkinJoint => {
        const { parent } = at(bones, index);
        const holder = parent === undefined ? undefined : jointOf.get(parent);
        const most = Math.min(
          defined(reach.get(index), "a bone's length"),
          holder === undefined || parent === undefined
            ? Infinity
            : defined(reach.get(parent), "a bone's length"),
        );
        return {
          ...(holder === undefined ? {} : { parent: holder }),
          place: at(places, index),
          segments: at(segments, joint),
          most: (Number.isFinite(most) ? most : across / 2) / 2,
        };
      });
      const bendsAt = (name: string, said: string): number | undefined => {
        const index = find(name, said);
        const joint = held.indexOf(index);
        if (joint >= 0 && at(joints, joint).parent !== undefined) return joint;
        this.warn(
          `${said} says nothing here: "${name}" ${follows.has(index) ? "does not move from the bone that holds it, or no other bone of the `skinned` holds it" : "is not among the `skinned`'s `bones`"}`,
        );
        return undefined;
      };
      // (The one for every joint first, wherever it is written.)
      for (const { name, value } of draft.blends)
        if (name === undefined) for (const joint of joints) joint.blend = value;
      for (const { name, where: said, value } of draft.blends) {
        const joint = name === undefined ? undefined : bendsAt(name, said);
        if (joint !== undefined) at(joints, joint).blend = value;
      }
      const paints = draft.paints.map(
        ({ name, where: said, place, radius, amount }) => {
          const joint = jointOf.get(find(name, said));
          if (joint === undefined)
            throw new Error(
              `${said} names "${name}", which is not among the \`skinned\`'s \`bones\` — add it there`,
            );
          return {
            joint,
            place: place.applyMatrix4(own),
            radius: radius * Math.cbrt(Math.abs(own.determinant())),
            amount,
          };
        },
      );

      const count = (): number =>
        meshes.reduce(
          (sum, { geometry }) => sum + geometry.getAttribute("position").count,
          0,
        );
      const before = count();
      const report = (bends: SkeletonSkin["bends"]): SkeletonSkin => ({
        ...(line === undefined ? {} : { line }),
        meshes,
        bones: used,
        bends,
        vertices: count(),
        added: count() - before,
      });
      const place = (): void => {
        group.removeFromParent();
        for (const mesh of meshes) root.add(mesh);
      };
      if (!held.some((index) => at(moving, index))) {
        if (!draft.quiet)
          this.warn(
            `${where} does not bend: none of the bones it follows moves — give one \`key\` or \`motion\` lines`,
          );
        place();
        return report([]);
      }

      const spend = (work: number): void => {
        this.skinWork += work;
        if (this.skinWork > MAX_SKIN_WORK)
          throw new ShapeScriptLimitError(
            `${where} is more than is bound to bones: the \`skinned\` shapes of a model take ${MAX_SKIN_WORK} steps at most, a vertex by a bone each — lower the \`detail\` or \`resolution\` of its shapes, or name fewer \`bones\``,
          );
        this.checkDuration();
      };
      const passed = fitBlends(
        joints,
        meshes.map(({ geometry }) => geometry),
        spend,
      );
      const bends = joints.flatMap(({ parent, blend = 0 }, joint) =>
        parent === undefined || !at(passed, joint)
          ? []
          : [{ bone: at(held, joint), blend }],
      );
      if (joints.length > 1 && bends.length === 0)
        this.warn(
          `${where} bends at no joint: its shapes are all on one side of every joint of the bones it follows — its shapes are placed in the \`skeleton\`'s space, where the bones rest`,
        );
      for (const { bone } of bends) {
        const track = tracks.get(bone);
        if (track && turnsPastHalf(track))
          this.warn(
            `${where} is twisted more than a half-turn at "${at(bones, bone).name}": past one a skin folds through itself — share the turn among more bones`,
          );
      }

      // What its vertices' numbers stand for: the joints, then the half
      // joints of those that bend.
      const objects = held.map((index) => at(bones, index).object);
      const inverses = held.map((index) => at(rests, index).clone().invert());
      const halfSlot = joints.map((joint, slot) => {
        if (joint.parent === undefined || !((joint.blend ?? 0) > 0)) return 0;
        const index = at(held, slot);
        objects.push(this.halfJoint(state, index, halves));
        inverses.push(at(inverses, slot));
        return objects.length - 1;
      });
      const skeleton = new THREE.Skeleton(objects as THREE.Bone[], inverses);
      meshes.forEach((mesh, index) => {
        const charged = mesh.geometry.getAttribute("position").count;
        const geometry = refineSkin(
          mesh.geometry,
          joints,
          paints,
          spend,
          (vertices) => {
            if (this.vertexCount - charged + vertices > this.maxVertices)
              throw new ShapeScriptLimitError(
                `${where} exceeds ${this.maxVertices} vertices: its shapes take ${vertices} or more cut where they bend — lower their \`detail\`, or make its \`blend\` longer`,
              );
          },
        );
        const slots = geometry.getAttribute("skinIndex");
        for (let v = 0; v < slots.count; v++)
          for (let k = 0; k < slots.itemSize; k++) {
            const slot = slots.getComponent(v, k);
            if (slot >= joints.length)
              slots.setComponent(v, k, at(halfSlot, slot - joints.length));
          }
        this.vertexCount -= charged;
        mesh.geometry.dispose();
        mesh.geometry = geometry;
        const plain = this.makeMesh(geometry, mesh.material);
        const skin = new ScriptSkin(geometry, plain.material);
        skin.name = mesh.name;
        skin.bind(skeleton, new THREE.Matrix4());
        meshes[index] = skin;
      });
      place();
      return report(bends);
    });

    if (this.shapeDepth > 0) {
      // What reads or copies it reads triangles: as at time 0.
      root.updateMatrixWorld(true);
      for (const skin of skinsOf(root)) {
        const posed = posedMesh(skin);
        skin.parent?.add(posed);
        skin.removeFromParent();
        skin.geometry.dispose();
        for (const each of bound) {
          const index = each.meshes.indexOf(skin);
          if (index >= 0) each.meshes[index] = posed;
        }
      }
    }
    return bound;
  }

  /** The joint halfway between a bone that moves and the one that holds it,
   *  made once: beside the bone, and moved by a copy of its track. */
  private halfJoint(
    state: SkeletonState,
    index: number,
    made: Map<number, THREE.Group>,
  ): THREE.Group {
    const before = made.get(index);
    if (before) return before;
    this.chargeNode();
    const { object, name } = at(state.bones, index);
    const half = new THREE.Group();
    half.name = `${name} (half)`;
    made.set(index, half);
    object.parent?.add(half);
    const track: PoseTrack = {
      ...defined(state.tracks.get(index), "a moving bone's track"),
      target: half,
      half: true,
    };
    standAtStart(track);
    this.tracks.push(track);
    this.boneTracks.set(track, state.where);
    return half;
  }

  /** A position, an orientation or a size of an `animate`, checked against
   *  what a model's numbers hold: a renderer and every file keep them as
   *  32-bit floats, where a number past about 3.4e38 is Infinity, and a
   *  group placed there takes the whole model's bounds with it. */
  private animateNumbers(
    numbers: Vector3,
    name: PoseChannelName,
    refuse: (why: string) => Error,
    at = `its \`${name}\` line`,
  ): Vector3 {
    if (!numbers.every((each) => Number.isFinite(Math.fround(each))))
      throw refuse(
        `needs the \`${name}\` of ${at} within what a model's numbers hold (about 3.4e38 either way), not ${numbers.join(" ")}`,
      );
    return numbers;
  }

  /** An `animate`'s keys as channels, each checked: a time is a number from
   *  0 and later than the key before; a `position` and an `orientation` are
   *  one to three numbers (the rest 0), a `size` one to three as a shape's
   *  `size` and above 0. A channel the block also places with a line of its
   *  own is refused: one of the two says where it is. */
  private animateChannels(
    node: AnimateLines,
    refuse: (why: string) => Error,
  ): Partial<Record<PoseChannelName | "visibility", PoseChannel>> {
    // The lines are read before the block's statements run, so the functions
    // the block itself defines (`define sway(t) { … }` beside its `motion`)
    // are declared for the reading, in a scope that ends with it. Functions
    // only: declaring one runs nothing, where a value's `define` may draw a
    // `rnd` or build a shape, and is the statements' to run, once.
    const own = node.children.filter(isFunctionDefine);
    if (own.length === 0) return this.readAnimateChannels(node, refuse);
    this.symbols.pushScope();
    try {
      for (const define of own) this.evaluator.define(define);
      return this.readAnimateChannels(node, refuse);
    } finally {
      this.symbols.popScope();
    }
  }

  private readAnimateChannels(
    node: AnimateLines,
    refuse: (why: string) => Error,
  ): Partial<Record<PoseChannelName | "visibility", PoseChannel>> {
    if (node.motionDelay) {
      // Evaluate once in the caller's scope. Sample formulas on their local
      // clock, then shift this instance's keys without changing the rule.
      const { motionDelay, ...local } = node;
      const delay = this.evaluator.evaluateToNumber(motionDelay);
      if (!Number.isFinite(delay) || delay < 0)
        throw refuse("needs a finite motion delay of zero seconds or more");
      const channels = this.readAnimateChannels(local, refuse);
      if (delay > 0)
        for (const channel of Object.values(channels)) {
          const times = channel.times.map((t) => t + delay);
          if (
            times.some(
              (t, i) =>
                !Number.isFinite(Math.fround(t)) ||
                (i > 0 && t <= at(times, i - 1)),
            )
          )
            throw refuse("has a motion delay too large to preserve its keys");
          channel.times = times;
        }
      return channels;
    }
    if (node.motion && Object.keys(node.motion).length > 0)
      return this.animateFormulas(node, node.motion, refuse);
    for (const name of ["duration", "steps"] as const)
      if (node[name] !== undefined)
        throw refuse(
          `has a \`${name}\` and no \`motion\` line for it — \`${name}\` is of a block's formulas (\`motion orientation time / 2\`); a block of keys ends at its last key`,
        );
    if (node.keys.length === 0)
      throw refuse(
        "has no `key` line — say what it is at a time (`key 0 orientation 0`, `key 2 orientation 0.25`), or use a `group`",
      );
    if (node.keys.length > MAX_POSE_KEYS)
      throw refuse(
        `has ${node.keys.length} keys, and the most is ${MAX_POSE_KEYS}`,
      );
    const built: Partial<
      Record<
        PoseChannelName | "visibility",
        { times: number[]; values: number[] }
      >
    > = {};
    let before = -1;
    for (const key of node.keys) {
      const at = `its \`key\` on line ${key.line}`;
      const time = this.evaluator.evaluateToNumber(key.time);
      if (!Number.isFinite(time) || time < 0)
        throw refuse(`needs ${at} at a time of 0 or more, not ${time}`);
      if (time <= before)
        throw refuse(
          `needs its keys in order of time, each later than the one before: ${at} is at ${time}, after one at ${before}`,
        );
      before = time;
      if (key.visible !== undefined) {
        const visible = this.evaluator.evaluate(key.visible);
        if (visible !== 0 && visible !== 1)
          throw refuse(`needs visible 0 or visible 1 at ${at}`);
        const channel = (built.visibility ??= { times: [], values: [] });
        channel.times.push(time);
        channel.values.push(visible);
      }
      for (const name of ["position", "orientation", "size"] as const) {
        const written = key[name];
        if (written === undefined) continue;
        const channel = (built[name] ??= { times: [], values: [] });
        channel.times.push(time);
        channel.values.push(...this.animateValues(written, name, refuse, at));
      }
    }
    this.animateOnce(node, built, "keys", refuse);
    return built;
  }

  /** The three numbers a `key` or a `motion` gives one of a block's three:
   *  one to three written (the rest 0, or the first for a `size`), each
   *  finite and within what a model's numbers hold. */
  private animateValues(
    written: readonly Expression[],
    name: PoseChannelName,
    refuse: (why: string) => Error,
    at: string,
  ): Vector3 {
    const numbers = written.flatMap((value) => {
      const result = this.evaluator.evaluate(value);
      return Array.isArray(result) ? result : [result];
    });
    if (
      numbers.length > 3 ||
      !numbers.every(
        (each): each is number =>
          typeof each === "number" && Number.isFinite(each),
      )
    )
      throw refuse(
        name === "orientation"
          ? `needs the \`orientation\` of ${at} as one to three numbers (roll yaw pitch, in half-turns)`
          : `needs the \`${name}\` of ${at} as one to three numbers`,
      );
    const [x = name === "size" ? 1 : 0, y, z] = numbers;
    return name === "size"
      ? this.animateSize([x, y ?? x, z ?? x], refuse, at)
      : this.animateNumbers([x, y ?? 0, z ?? 0], name, refuse, at);
  }

  /** Refuse a channel the block also places with a line of its own: one of
   *  the two says where it is. */
  private animateOnce(
    node: AnimateLines,
    built: Partial<Record<PoseChannelName, unknown>>,
    by: "keys" | "a `motion`",
    refuse: (why: string) => Error,
  ): void {
    const { properties } = node;
    for (const name of ["position", "orientation", "size"] as const)
      if (
        built[name] !== undefined &&
        (properties[name] !== undefined ||
          (name === "orientation" && properties.rotation !== undefined))
      )
        throw refuse(
          `has a \`${name}\` line and ${by} of \`${name}\` — the ${by === "keys" ? "keys say" : "`motion` says"} where it is; drop the line, or put the fixed part in a \`group\` around it`,
        );
  }

  /** An `animate`'s `motion` formulas as channels of keys: each is read at
   *  even steps from 0 to the block's `duration` (`steps`, or
   *  `POSE_FORMULA_RATE` a second), and the block then moves evenly from
   *  each to the next, as one of `ease linear` keys does. So a seek, a
   *  playback, a still and an export read it as they read any block, and
   *  never the formula.
   *
   *  - A formula is the language's own expressions and functions, evaluated
   *    by the script's evaluator in a scope of its own where `time` is the
   *    seconds it is read at. Nothing it sets is there at the next time, and
   *    its `rnd` is a sequence of its own, begun again at each: a formula is
   *    a function of `time` alone, and draws nothing from the script's.
   *  - The work is known from `duration` and `steps` before a formula is
   *    read, and counted over the model: each is read `2 × steps + 1` times
   *    (a step's start and its middle, and the end), and a model's are read
   *    `MAX_POSE_FORMULA_READS` times at most. A block is `MAX_POSE_KEYS`
   *    keys at most, so 1023 steps.
   *  - The middles are not kept: they say how far the formula is, halfway,
   *    from the even move between two steps. Past `POSE_FORMULA_ACCURACY` of
   *    how far the formula takes the block, a warning says how far.
   *  - Every number read is checked as a key's is. */
  private animateFormulas(
    node: AnimateLines,
    motion: NonNullable<AnimateLines["motion"]>,
    refuse: (why: string) => Error,
  ): Partial<Record<PoseChannelName, PoseChannel>> {
    if (node.keys.length > 0)
      throw refuse(
        "has `motion` lines and `key` lines — one or the other moves a block; put the keys in an `animate` of their own, inside this one or around it",
      );
    if (node.ease !== undefined)
      throw refuse(
        "has an `ease` and `motion` lines — `ease` is how a block goes between keys; a `motion`'s formula says how it goes",
      );
    this.animateOnce(node, motion, "a `motion`", refuse);
    if (node.duration === undefined)
      throw refuse(
        "has `motion` lines and no `duration` — say how many seconds its formulas run (`duration 4`)",
      );
    const duration = this.evaluator.evaluateToNumber(node.duration.value);
    if (!(duration > 0) || !Number.isFinite(Math.fround(duration)))
      throw refuse(
        `needs its \`duration\` to be a number of seconds above 0, not ${duration}`,
      );
    const most = MAX_POSE_KEYS - 1;
    const steps =
      node.steps === undefined
        ? poseFormulaSteps(duration)
        : this.evaluator.evaluateToNumber(node.steps.value);
    if (!Number.isInteger(steps) || steps < 1 || steps > most)
      throw refuse(
        `needs \`steps\` to be a whole number from 1 to ${most}, the even parts of its \`duration\` its formulas are read in, not ${steps}`,
      );
    const names = (["position", "orientation", "size"] as const).filter(
      (name) => motion[name] !== undefined,
    );
    // The work, from `steps` alone, before a formula is read.
    const reads = names.length * (2 * steps + 1);
    const left = Math.max(0, MAX_POSE_FORMULA_READS - this.formulaReads);
    if (reads > left)
      throw new ShapeScriptLimitError(
        `${refuse("is more than is read").message}: its \`motion\` formulas at ${steps} steps are read ${reads} times, and ${left} of a model's ${MAX_POSE_FORMULA_READS} are left — lower \`steps\``,
      );
    this.formulaReads += reads;

    const times = Array.from({ length: steps + 1 }, (_, step) =>
      step === steps ? duration : (duration * step) / steps,
    );
    if (times.some((time, step) => step > 0 && !(time > at(times, step - 1))))
      throw refuse(
        `has a \`duration\` of ${duration} seconds, too short to read in ${steps} steps`,
      );
    const built: Partial<Record<PoseChannelName, PoseChannel>> = {};
    for (const name of names) {
      const formula = motion[name] as AnimateFormula;
      const read = (time: number): Vector3 => {
        this.checkDuration();
        this.symbols.pushScope();
        try {
          this.symbols.reseed(0);
          this.symbols.set("time", time);
          return this.animateValues(
            formula.values,
            name,
            refuse,
            `its \`motion\` on line ${formula.line} at time = ${readable(time)}`,
          );
        } finally {
          this.symbols.popScope();
        }
      };
      const values: number[] = [];
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      const reach = (numbers: Vector3): Vector3 => {
        numbers.forEach((each, axis) => {
          low[axis] = Math.min(at(low, axis), each);
          high[axis] = Math.max(at(high, axis), each);
        });
        return numbers;
      };
      let before = reach(read(0));
      values.push(...before);
      let off = 0;
      // Where it is furthest off: whether one half of the step has nearly
      // all of its change, as a switch or a reset does.
      let abrupt = false;
      for (let step = 1; step <= steps; step++) {
        const middle = reach(read((duration * (step - 0.5)) / steps));
        const here = reach(read(at(times, step)));
        middle.forEach((each, axis) => {
          const start = at(before, axis);
          const end = at(here, axis);
          const error = Math.abs(each - (start + end) / 2);
          // A nearly constant formula can have a span made entirely of
          // roundoff. Compare each axis separately so a large fixed offset
          // cannot mask real motion on a different axis.
          const roundoff =
            8 * Number.EPSILON * Math.max(1, Math.abs(start), Math.abs(end));
          if (error > roundoff && error > off) {
            off = error;
            const first = Math.abs(each - start);
            const second = Math.abs(end - each);
            abrupt = Math.min(first, second) < 0.25 * Math.max(first, second);
          }
        });
        values.push(...here);
        before = here;
      }
      const span = Math.max(...high.map((each, axis) => each - at(low, axis)));
      if (off > span * POSE_FORMULA_ACCURACY) {
        // By its numbers, before the sentence is one of a kind kept twenty
        // times (./diagnostics, `MotionWarningLog`).
        this.motionWarningLog.add({
          line: node.line ?? 0,
          property: name,
          steps,
          mostSteps: most,
          error: off,
          span,
          abrupt,
        });
        this.warn(
          `${refuse("goes evenly between").message} the ${steps + 1} times its \`motion\` of \`${name}\` was read at, and halfway between two of them that is ${readable(off)} from its formula, which takes it ${readable(span)} in all — ${steps < most ? `more \`steps\` (${steps} now, ${most} at most) bring it nearer` : "a shorter `duration` brings it nearer"}; a jump in a formula is drawn as a move over one step`,
        );
      }
      built[name] = { times, values };
    }
    return built;
  }

  /** A size an `animate` is scaled to: each of the three above 0, since a
   *  block scaled to nothing or turned inside out has no pose to read back. */
  private animateSize(
    value: Vector3 | Expression | undefined,
    refuse: (why: string) => Error,
    at = "its `size` line",
  ): Vector3 {
    const size = this.evaluateSize(value);
    if (!size.every((each) => each > 0))
      throw refuse(
        `needs the \`size\` of ${at} above 0, not ${size.join(" ")}`,
      );
    return this.animateNumbers(size, "size", refuse, at);
  }

  /** The model's animation: the `animate` blocks and the bones whose groups
   *  are in it. One that is not was read by what made a shape of it or copied
   *  it, and stands there as at time 0: said once for each, and once for all
   *  the bones of a `skeleton`. */
  private finishAnimation(root: THREE.Group): void {
    const kept = this.tracks.filter((track) => {
      let top: THREE.Object3D = track.target;
      while (top.parent) top = top.parent;
      if (top === root) return true;
      const where =
        this.boneTracks.get(track) ??
        `\`${track.turn ? "ball" : "animate"}\`${lineOf(track.line)}`;
      this.warn(
        `${where} does not move: it is inside a block that makes one shape of what it holds, or copies it (a boolean, a builder, a modifier, a \`scatter\`, a value), and stands there as at time 0`,
      );
      return false;
    });
    if (this.swayJobs.length > 0) {
      // The motion they swing through is the model's, which repeats: as long
      // as its latest key (a sway's own keys are none yet).
      let period = 0;
      for (const track of kept)
        for (const channel of [
          track.position,
          track.orientation,
          track.size,
          track.turn,
        ])
          if (channel)
            period = Math.max(
              period,
              channel.times[channel.times.length - 1] ?? 0,
            );
      this.finishSways(root, period);
    }
    let motion = 0;
    for (const track of kept)
      for (const channel of [
        track.position,
        track.orientation,
        track.size,
        track.turn,
      ])
        if (channel)
          motion = Math.max(
            motion,
            channel.times[channel.times.length - 1] ?? 0,
          );
    motion = this.holdForVrmLines(root, kept, motion);
    // (Filled below, once every track is known; read at each seek.)
    const trailTracks = new Map<THREE.Object3D, PoseTrack>();
    const effects = [
      // (First: what follows the bones reads them where these have them.)
      ...this.finishAims(root, motion, kept),
      ...this.finishParticles(root, motion, kept),
      ...this.finishFaces(root, motion),
      ...this.naturalEffects,
      ...this.finishTrails(root, trailTracks),
      ...this.finishSwarms(root),
    ];
    // A timed title may outlast all 3D motion. Hold the last pose until then.
    // Volumes read the timeline directly and need no per-volume seek handlers.
    const titlesEnd = Math.max(
      this.imprintEnd,
      this.compoundEnd,
      ...this.lights.map((light) => light.window?.end ?? 0),
      ...this.contactJobs.map((job) => job.duration),
      this.volumes.reduce(
        (end, v) => Math.max(end, v.window?.end ?? v.duration),
        0,
      ),
      this.particleDrafts.reduce(
        (end, p) => Math.max(end, p.draft.window?.end ?? 0),
        0,
      ),
      ...this.overlays.map(overlayEnd),
      ...this.swarms.map(({ info }) => info.duration),
    );
    if (kept.length > 0 || effects.length > 0 || titlesEnd > 0) {
      const secondary = [...this.secondaryModels].flatMap(([model, weight]) =>
        secondaryTracks(model, kept, motion, weight),
      );
      for (const track of [...kept, ...secondary])
        trailTracks.set(track.target, track);
      compileContacts(root, this.contactJobs, trailTracks);
      setAnimation(root, [...kept, ...secondary], effects, titlesEnd);
    }
    this.finishFormation(root);
    const skeletons = this.skeletons.filter(({ object }) => {
      let top = object;
      while (top.parent) top = top.parent;
      return top === root;
    });
    if (skeletons.length > 0) scriptSkeletons.set(root, skeletons);
    // (A bone's track may have a `turn` too: an `ik`'s.)
    if (
      this.physics?.result &&
      kept.some((track) => track.turn && !this.boneTracks.has(track))
    )
      scriptPhysics.set(root, this.physics.result);
  }

  /** The `cloth`s of `attach` blocks whose strips are in the model: each an
   *  effect that stands it behind its bone. One that is not stays as it
   *  rests, and is said. */
  private finishTrails(
    root: THREE.Group,
    tracks: ReadonlyMap<THREE.Object3D, PoseTrack>,
  ): PoseEffect[] {
    return this.trails.flatMap(({ cloth, line }) => {
      let top: THREE.Object3D = cloth.object;
      while (top.parent) top = top.parent;
      if (top === root) return [trailEffect(cloth, root, tracks)];
      this.warn(
        `\`cloth\`${lineOf(line)} does not trail: it is inside a block that makes one shape of what it holds, or copies it, and stays as it rests`,
      );
      return [];
    });
  }

  /** What the `formation` came to: the names it placed no rig of, how near
   *  two dancers come (their hips, every 30th of a second: a warning where
   *  their bodies would meet), and the report. */
  private finishFormation(root: THREE.Group): void {
    const formation = this.formation;
    if (!formation) return;
    const { where, placed } = formation;
    const missing = [...formation.dancers.keys()].filter(
      (name) => !placed.some((dancer) => dancer.name === name),
    );
    if (missing.length > 0)
      this.warn(
        `${where}: ${missing.map((name) => `"${name}"`).join(", ")} ${missing.length === 1 ? "is" : "are"} no \`rig\` with that \`name\` and a \`dance\` below it — not placed`,
      );
    const info: ScriptFormation = {
      ...(formation.line === undefined ? {} : { line: formation.line }),
      dancers: placed.map(({ name, marks, travels, distance, loops }) => ({
        name,
        marks: marks.length,
        travels,
        distance,
        loops,
      })),
    };
    const duration = animationOf(root)?.duration ?? 0;
    if (placed.length >= 2 && duration > 0) {
      const hips = placed.map(
        ({ skeleton }) =>
          this.skeletons.find(({ object }) => object === skeleton)?.bones[0]
            ?.object ?? skeleton,
      );
      const steps = Math.min(1800, Math.ceil(duration * 30));
      const at = hips.map(() => new THREE.Vector3());
      let closest: ScriptFormation["closest"];
      const near: string[] = [];
      for (let step = 0; step <= steps; step++) {
        const time = (duration * step) / steps;
        seekPose(root, time);
        hips.forEach((bone, index) => {
          bone.updateWorldMatrix(true, false);
          (at[index] as THREE.Vector3).setFromMatrixPosition(bone.matrixWorld);
        });
        for (let a = 0; a < placed.length; a++)
          for (let b = a + 1; b < placed.length; b++) {
            const [one, other] = [placed[a], placed[b]] as const;
            if (!one || !other) continue;
            const p = at[a] as THREE.Vector3;
            const q = at[b] as THREE.Vector3;
            const distance = Math.hypot(p.x - q.x, p.z - q.z);
            if (!closest || distance < closest.distance)
              closest = { names: [one.name, other.name], distance, time };
            const room = 0.11 * (one.height + other.height);
            const pair = `"${one.name}" and "${other.name}"`;
            if (distance < room && !near.some((said) => said.startsWith(pair)))
              near.push(
                `${pair} come within ${readable(Number(distance.toFixed(3)))} of each other at ${readable(Number(time.toFixed(2)))} s (their bodies are about ${readable(Number(room.toFixed(2)))} across together)`,
              );
          }
      }
      seekPose(root, 0);
      if (closest) info.closest = closest;
      if (near.length > 0)
        this.warn(
          `${where}: ${near.join("; ")} — spread their marks, or time their crossing apart`,
        );
    }
    for (const dancer of placed)
      if (!dancer.loops)
        this.warn(
          `${where}: "${dancer.name}" ends at another place than its first mark, and jumps back as the motion loops — end where it began`,
        );
    scriptFormations.set(root, info);
  }

  /** The script's swarms, kept with the model, and the effect that stands
   *  them at a time: the renderer's seek, of the model itself, which finds
   *  the groups it made there. */
  private finishSwarms(root: THREE.Group): PoseEffect[] {
    if (this.swarms.length === 0) return [];
    setSwarms(
      root,
      this.swarms.map(({ info }) => info),
      this.swarms.map(({ object }) => object),
    );
    // (What they are drawn with, where the renderer drew with its own.)
    for (const { prototype } of this.swarms) disposeWith(root, prototype);
    return [
      {
        end: Math.max(...this.swarms.map(({ info }) => info.duration)),
        seek: (time) => seekSwarmView(root, time),
      },
    ];
  }

  /** `swarm Name { model …; count …; … }`: the model built once, as it
   *  stands still and about its own origin, and handed with what the block
   *  says to the renderer (`swarmView.ts`), whose group is the swarm's in the
   *  model. Everything it may cost is refused here, before the renderer is
   *  asked for anything. */
  private convertSwarm(node: SwarmNode): THREE.Object3D {
    const where = `\`swarm ${node.name}\`${lineOf(node.line)}`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const limit = (why: string): Error =>
      new ShapeScriptLimitError(`${where} ${why}`);
    if (this.nodeDepth !== 1)
      throw refuse(
        "is a statement of the script itself: take it out of the block, loop or condition it is in",
      );
    if (this.swarms.length >= MAX_SWARMS)
      throw limit(
        `is one more than a script has: ${MAX_SWARMS} at most — give one a larger \`count\` instead`,
      );
    if (this.swarms.some(({ info }) => info.name === node.name))
      throw refuse("has the name of a swarm above it: give each its own");
    const number = (
      name: keyof typeof SWARM_DEFAULTS,
      line: AnimateLine | undefined,
    ): number => {
      if (!line) return SWARM_DEFAULTS[name] as number;
      const value = this.evaluator.evaluate(line.value);
      if (typeof value !== "number" || !Number.isFinite(value))
        throw refuse(`needs its \`${name}\` (line ${line.line}) as one number`);
      return value;
    };
    const within = (
      name: keyof typeof SWARM_DEFAULTS,
      line: AnimateLine | undefined,
      least: number,
      most: number,
    ): number => {
      const value = number(name, line);
      if (!(value >= least && value <= most))
        throw limit(
          `needs its \`${name}\` from ${least} to ${most}, not ${readable(value)}`,
        );
      return value;
    };
    if (node.behavior && node.behavior.name !== "Boids")
      throw refuse(
        `has a \`behavior\` of \`${node.behavior.name}\`, and the one there is is \`Boids\``,
      );
    const others = this.swarms.reduce((sum, { info }) => sum + info.count, 0);
    const count = number("count", node.count);
    if (!Number.isInteger(count) || count < 1)
      throw refuse(
        `needs its \`count\` as a whole number, 1 or more, not ${readable(count)}`,
      );
    const maxMembers = this.options.localCrowd
      ? LOCAL_SWARM_COUNT
      : MAX_SWARM_COUNT;
    if (others + count > maxMembers)
      throw limit(
        `has a \`count\` of ${count}, and ${others > 0 ? `the script's swarms have ${maxMembers} between them (${others} above this one)` : `a script's swarms have ${maxMembers} at most`} — lower it`,
      );
    const seed = number("seed", node.seed);
    if (!Number.isInteger(seed) || Math.abs(seed) > 0x7fffffff)
      throw refuse(
        `needs its \`seed\` as a whole number within ${0x7fffffff} either way, not ${readable(seed)}`,
      );
    const spawn = (node.spawn?.size ?? []).map((each) =>
      this.evaluator.evaluate(each),
    );
    if (
      node.spawn &&
      !(
        spawn.length === 3 &&
        spawn.every(
          (each) =>
            typeof each === "number" && each > 0 && each <= MAX_SWARM_SPAWN,
        )
      )
    )
      throw limit(
        `needs its \`spawn\` (line ${node.spawn.line}) as a box of three widths, each above 0 and ${MAX_SWARM_SPAWN} at most (\`spawn box(4 4 4)\`)`,
      );
    const duration = within("duration", node.duration, 0.1, MAX_SWARM_SECONDS);
    if (this.options.localCrowd) {
      const seconds = this.swarms.reduce(
        (sum, { info }) => sum + info.count * info.duration,
        count * duration,
      );
      if (seconds > MAX_MEMBER_SECONDS)
        throw limit(
          "local crowd exceeds 10,000 member-seconds — reduce count or duration",
        );
    }
    const perception = within(
      "perception",
      node.perception,
      0.001,
      MAX_SWARM_PERCEPTION,
    );
    const spacing = within("spacing", node.spacing, 0, perception);
    const weights = (["separation", "alignment", "cohesion"] as const).map(
      (name) => within(name, node[name], 0, MAX_SWARM_WEIGHT),
    ) as [number, number, number];
    let tail: string | undefined;
    if (node.tail) {
      const said = this.evaluator.evaluate(node.tail.value);
      if (typeof said !== "string" || said === "" || said.length > 64)
        throw refuse(
          `needs its \`tail\` (line ${node.tail.line}) as the name, in quotes, of a part of its model (\`tail "tail"\`)`,
        );
      tail = said;
    }
    if (!node.model)
      throw refuse(
        "needs a `model`: the name of a block the script defines or imports (`model Sardine`)",
      );
    const { name: modelName, line: modelLine } = node.model;
    const definition = this.symbols.get(modelName) as unknown as
      Partial<DefineNode> | undefined;
    if (
      typeof definition !== "object" ||
      Array.isArray(definition) ||
      definition.type !== "define" ||
      definition.body === undefined ||
      definition.shader !== undefined
    )
      throw refuse(
        `has a \`model\` of \`${modelName}\` (line ${modelLine}), and that is no block the script defines or imports above it — \`define ${modelName} { … }\` with the shapes of one`,
      );
    // Built once: about its own origin, whatever is in force where the swarm
    // is written, and as it stands still.
    const tracks = this.tracks.length;
    const { physics } = this;
    const prototype = new THREE.Group();
    prototype.name = modelName;
    this.inScope(prototype, () => {
      this.resetFrame();
      const built = this.convertNode({
        type: "customShape",
        name: modelName,
        properties: {},
      });
      if (built) prototype.add(built);
      if (this.tracks.length > tracks || this.physics !== physics)
        throw refuse(
          `has a \`model\` that moves by itself (an \`animate\`, a bone or a \`physics\` in \`${modelName}\`), and each of a swarm is moved by the swarm alone — take that out of the block`,
        );
      let vertices = 0;
      let objects = 0;
      let skinned = false;
      prototype.traverse((object) => {
        const mesh = object as Partial<THREE.SkinnedMesh>;
        const drawn = mesh.geometry?.getAttribute("position")?.count ?? 0;
        if (drawn > 0) objects++;
        vertices += drawn;
        if (mesh.isSkinnedMesh) skinned = true;
      });
      if (vertices === 0)
        throw refuse(
          `has a \`model\` that draws nothing: \`${modelName}\` builds no shape`,
        );
      if (skinned)
        throw refuse(
          `has a \`model\` with a \`skinned\` mesh in it, and each of a swarm is a shape that stands still — build \`${modelName}\` of plain shapes`,
        );
      if (tail !== undefined && !prototype.getObjectByName(tail))
        throw refuse(
          `has a \`tail\` of "${tail}", and no part of \`${modelName}\` has that \`name\` — give the tail's shape or group \`name "${tail}"\``,
        );
      // Every one after the first draws with the first's geometries.
      if (this.nodeCount + (count - 1) * objects > this.maxNodes)
        throw limit(
          `exceeds ${this.maxNodes} objects: ${count} of the ${objects} of \`${modelName}\` are ${count * objects} — lower \`count\`, or build the model of fewer shapes`,
        );
      const drawn = (count - 1) * vertices;
      const before = this.vertexCount + this.copyVertexCount;
      if (before + drawn > this.maxDrawnVertices)
        throw limit(
          `exceeds ${this.maxDrawnVertices} ${this.drawnVertices}: ${count} of the ${vertices} vertices of \`${modelName}\` are ${count * vertices}, and ${Math.max(0, this.maxDrawnVertices - before)} are left — lower \`count\`, or the \`detail\` of the model`,
        );
      this.nodeCount += (count - 1) * objects;
      this.chargeCopies(drawn);
    });
    const [separation, alignment, cohesion] = weights;
    const steer = node.steer?.map(({ line, mode, args, source }) => {
      const values = args.map((expr) => {
        const v = this.evaluator.evaluate(expr);
        if (typeof v !== "number" || !Number.isFinite(v))
          throw refuse("steer needs finite numbers on line " + line);
        return v;
      });
      return { mode, values, ...(source ? { source } : {}) };
    });
    const colliders = node.colliders?.map(({ args, line }) =>
      args.map((expr) => {
        const v = this.evaluator.evaluate(expr);
        if (typeof v !== "number" || !Number.isFinite(v))
          throw refuse("collider needs finite numbers on line " + line);
        return v;
      }),
    );
    const info: ScriptSwarm = {
      ...(colliders ? { colliders } : {}),
      ...(steer ? { steer } : {}),
      name: node.name,
      count,
      seed,
      spawn: (node.spawn ? spawn : [...SWARM_DEFAULTS.spawn]) as Vector3,
      duration,
      perception,
      spacing,
      separation,
      alignment,
      cohesion,
      ...(tail === undefined ? {} : { tail }),
      line: node.line,
      model: modelName,
      behavior: "Boids",
    };
    const { line: _line, model: _model, behavior: _behavior, ...spec } = info;
    let view: THREE.Object3D;
    try {
      view = buildSwarmView(
        prototype,
        spec,
        this.swarms.map((s) => s.object),
        this.options.localCrowd,
      );
    } catch (error) {
      disposeObject3D(prototype);
      throw refuse(
        `could not be made: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.swarms.push({ info, object: view, prototype });
    // Where it was written: the renderer's group is left as it made it.
    const frame = this.currentTransform().matrix;
    if (frame.equals(new THREE.Matrix4())) return view;
    const placed = new THREE.Group();
    placed.add(view);
    if (frameKeepsShape(frame)) placed.applyMatrix4(frame);
    else {
      placed.matrixAutoUpdate = false;
      placed.matrix.copy(frame);
    }
    return placed;
  }

  /** `physics { … }`: a group whose moving bodies are simulated,
   *  once, here. Its shapes and bodies are built first, about its own origin;
   *  the bodies are then read in its space (a `group`, a loop or a block of
   *  the script's may hold them), the moving groups are put directly in this
   *  one, and each gets a track of keys, as an `animate` block's. So a seek
   *  never works anything out, and where the block was written moves, turns
   *  and scales the whole of it. */
  private convertPhysics(node: PhysicsNode): THREE.Group {
    const where =
      node.line === undefined ? "`physics`" : `\`physics\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    if (this.animateDepth > 0)
      throw refuse(
        "is inside an `animate` or a `bone`, and what it works out is for a place that stands still — put it outside, beside them",
      );
    if (this.physics)
      throw refuse(
        `is a second one, and a script has one: ${this.physics.where} is the first — put all the bodies in it`,
      );
    if (node.duration === undefined)
      throw refuse("needs a `duration` in seconds (`duration 6`)");
    const duration = this.physicsNumber(node.duration, "duration", refuse);
    if (!(duration >= 0.01 && duration <= MAX_PHYSICS_SECONDS))
      throw refuse(
        `needs its \`duration\` from 0.01 to ${MAX_PHYSICS_SECONDS} seconds, not ${duration}`,
      );
    const start = node.start
      ? this.physicsNumber(node.start, "start", refuse)
      : 0;
    if (start < 0 || start + duration > MAX_PHYSICS_SECONDS)
      throw refuse(
        `needs a nonnegative \`start\` and must end by ${MAX_PHYSICS_SECONDS} seconds`,
      );
    let gravity: Vector3 = [0, -9.8, 0];
    if (node.gravity) {
      const said = this.physicsNumbers(node.gravity, "gravity", refuse);
      if (said.length === 2)
        throw refuse(
          "needs its `gravity` as one number, how much downward, or three, `x y z`",
        );
      const [x = 0, y, z = 0] = said;
      gravity = y === undefined ? [0, -x, 0] : [x, y, z];
      this.physicsWithin(gravity, MAX_PHYSICS_SPEED, "gravity", refuse);
    }
    const physics: PhysicsState = {
      where,
      open: true,
      ...this.physicsSurface(node, { friction: 0.5, restitution: 0.5 }, refuse),
      bodies: [],
      strikes: [],
    };
    this.physics = physics;
    const frame = this.currentTransform().matrix.clone();
    const group = new THREE.Group();
    this.inScope(group, () => {
      this.resetFrame();
      this.addChildren(group, node.children);
      physics.open = false;
      physics.result = this.runPhysics(
        group,
        physics.bodies,
        start,
        duration,
        gravity,
        refuse,
      );
      const sounds = new Map(
        physics.bodies.map(({ name, sound }) => [name, sound]),
      );
      // Either of the two that met may sound, or both.
      physics.strikes = physics.result.impacts.flatMap(
        ({ time, speed, ball, other }) =>
          [ball, other].flatMap((body) => {
            const sound = sounds.get(body);
            return sound ? [{ time, speed, body, sound }] : [];
          }),
      );
      const custom = heard(
        physics.strikes.filter((s) => s.sound.part),
        start + duration,
      );
      const fastest = custom[0]?.speed ?? 0;
      for (const { time, speed, sound } of custom) {
        if (fastest > 0)
          this.soundSchedule.add(
            sound.instrument,
            new Map([
              ["time", time],
              ["gain", (sound.strength * speed) / fastest],
            ]),
          );
      }
      physics.strikes = physics.strikes.filter((s) => !s.sound.part);
    });
    // As an `animate`'s: a frame that a position, a rotation and a scale
    // cannot hold stays the matrix it is.
    if (frameKeepsShape(frame)) group.applyMatrix4(frame);
    else {
      group.matrixAutoUpdate = false;
      group.matrix.copy(frame);
    }
    return group;
  }

  /** `ball { … }` or `box { … }`: a group about the body's own centre, and
   *  what the simulation needs of it. Drawn as what its block builds, or as
   *  the ball or the box it is where the block builds nothing. */
  private convertPhysicsBody(node: PhysicsBodyNode): THREE.Group {
    const { kind, properties } = node;
    const where =
      node.line === undefined
        ? `\`${kind}\``
        : `\`${kind}\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    const { physics } = this;
    if (!physics?.open)
      throw refuse("is a body of a `physics { … }` block, and goes inside one");
    if (this.bodyDepth > 0)
      throw refuse("is inside another body — put them side by side");
    if (this.animateDepth > 0)
      throw refuse(
        `is inside an \`animate\` or a \`bone\`, and ${kind === "ball" ? "a `ball` is moved by the `physics` alone" : "a `box` belongs to the physics simulation"} — take it out of there`,
      );
    const balls = kind === "ball";
    const most = balls ? MAX_PHYSICS_BALLS : MAX_PHYSICS_BOXES;
    const before = physics.bodies.filter((body) => body.name.kind === kind);
    if (before.length >= most)
      throw new ShapeScriptLimitError(
        `${where} is one too many: a \`physics\` has ${most} ${balls ? "balls" : "boxes"} at most`,
      );

    const numbers = (
      value: Expression | Vector3 | undefined,
      name: string,
      read: () => Vector3,
      limit = MAX_PHYSICS_DISTANCE,
    ): Vector3 =>
      value === undefined
        ? [0, 0, 0]
        : this.physicsWithin(read(), limit, name, refuse);
    const position = numbers(properties.position, "position", () =>
      this.evaluateVector3(properties.position),
    );
    const velocity = node.velocity
      ? this.physicsNumbers(node.velocity, "velocity", refuse)
      : [];
    const [vx = 0, vy = 0, vz = 0] = this.physicsWithin(
      velocity,
      MAX_PHYSICS_SPEED,
      "velocity",
      refuse,
    );
    const mass = node.mass ? this.physicsNumber(node.mass, "mass", refuse) : 0;
    if (node.mass && !(mass >= 0.001 && mass <= 10000))
      throw refuse("needs `mass` from 0.001 to 10000");
    let joint: Joint | undefined;
    const triple = (
      field: "hinge" | "pivot" | "spring" | "anchor",
    ): Vector3 => {
      const line = node[field];
      if (!line) throw refuse("requires " + field);
      const v = this.physicsNumbers(line, field, refuse);
      if (v.length !== 3) throw refuse(field + " requires three numbers");
      return this.physicsWithin(
        v,
        MAX_PHYSICS_DISTANCE,
        field,
        refuse,
      ) as Vector3;
    };
    if (node.hinge || node.pivot || node.motor) {
      if (!mass || !node.hinge || node.spring || node.anchor)
        throw refuse("a hinge requires mass and a hinge axis, without spring");
      const axis = new THREE.Vector3(...triple("hinge"));
      if (axis.length() < 1e-8) throw refuse("hinge needs a nonzero axis");
      joint = {
        kind: "hinge",
        axis: axis.normalize().toArray(),
        pivot: node.pivot ? triple("pivot") : [0, 0, 0],
      };
      if (node.motor) {
        joint.motor = this.physicsNumber(node.motor, "motor", refuse);
        if (Math.abs(joint.motor) > 60)
          throw refuse("motor speed must be within ±60 radians per second");
      }
    } else if (node.spring || node.anchor) {
      const [stiffness, damping, restLength] = triple("spring");
      if (
        !mass ||
        stiffness <= 0 ||
        damping < 0 ||
        restLength < 0 ||
        stiffness / mass > 14400 ||
        damping / mass > 120
      )
        throw refuse(
          "spring needs mass, positive stiffness <= 14400 × mass, damping from 0 to 120 × mass and nonnegative rest length",
        );
      const anchor = triple("anchor");
      if (!Math.hypot(...anchor))
        throw refuse("spring anchor needs a nonzero offset");
      joint = { kind: "spring", anchor, stiffness, damping, restLength };
    }
    const [ax = 0, ay = 0, az = 0] = node.angularvelocity
      ? this.physicsWithin(
          this.physicsNumbers(node.angularvelocity, "angularvelocity", refuse),
          MAX_PHYSICS_SPEED,
          "angularvelocity",
          refuse,
        )
      : [];
    const radius = node.radius
      ? this.physicsNumber(node.radius, "radius", refuse)
      : 0.5;
    const size = this.evaluateSize(properties.size);
    for (const [name, value] of balls
      ? ([["radius", radius]] as const)
      : size.map((each) => ["size", each] as const))
      if (!(value >= MIN_PHYSICS_SIZE && value <= MAX_PHYSICS_DISTANCE))
        throw refuse(
          `needs its \`${name}\` from ${MIN_PHYSICS_SIZE} to ${MAX_PHYSICS_DISTANCE}, not ${value}`,
        );
    const surface = this.physicsSurface(node, physics, refuse);
    const sound = node.sound && this.bodySound(node.sound, refuse);
    const said = node.name && this.evaluator.evaluate(node.name.value);
    const name: PhysicsBodyName = {
      kind,
      index: before.length + 1,
      // (`name "bar " i`: a loop's bodies each have one of their own.)
      ...(said === undefined
        ? {}
        : { name: [said].flat().map(printable).join("") }),
      ...(node.line === undefined ? {} : { line: node.line }),
    };

    const frame = this.currentTransform().matrix.clone();
    const scale = new THREE.Vector3().setFromMatrixColumn(frame, 0).length();
    if (!frameKeepsShape(frame) || Math.abs(scale - 1) > 1e-9)
      throw refuse(
        "is scaled or mirrored by what is around it inside the `physics`, and a body is moved and turned only — give it the size it has, or scale the whole `physics`",
      );
    const turned = properties.orientation ?? properties.rotation;
    const place = frame
      .clone()
      .multiply(
        new THREE.Matrix4().compose(
          new THREE.Vector3(...position),
          turned ? this.rotationOf(turned) : new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1),
        ),
      );

    const group = new THREE.Group();
    this.bodyDepth++;
    try {
      this.inScope(group, () => {
        this.resetFrame();
        this.addChildren(group, node.children);
        let drawn = false;
        group.traverse((object) => {
          drawn ||=
            object instanceof THREE.Mesh || object instanceof THREE.Line;
        });
        if (drawn) return;
        this.resetFrame();
        const own: Vector3 = balls
          ? [radius * 2, radius * 2, radius * 2]
          : size;
        this.addChildren(group, [
          {
            type: "shape",
            primitive: balls ? "sphere" : "cube",
            properties: { size: own },
          },
        ]);
      });
    } finally {
      this.bodyDepth--;
    }
    if (name.name !== undefined) group.name = name.name;
    group.applyMatrix4(place);
    physics.bodies.push({
      ...(joint ? { joint } : {}),
      name,
      where,
      group,
      place,
      // A direction of where the ball is written, as its `position` is: its
      // own `orientation` does not turn it.
      mass,
      angularVelocity: new THREE.Vector3(ax, ay, az)
        .transformDirection(frame)
        .multiplyScalar(Math.hypot(ax, ay, az)),
      velocity: new THREE.Vector3(vx, vy, vz)
        .transformDirection(frame)
        .multiplyScalar(Math.hypot(vx, vy, vz)),
      radius,
      size,
      ...surface,
      ...(sound ? { sound } : {}),
    });
    return group;
  }

  /** A body's `sound`: an instrument of a `jingle`'s, a note it plays, and how
   *  loud the fastest impact is. */
  private bodySound(
    line: AnimateLine,
    refuse: (why: string) => Error,
  ): BodySound {
    const said: unknown = this.evaluator.evaluate(line.value);
    const [instrument, notes, strength = 0.8, ...rest]: unknown[] =
      Array.isArray(said) ? said : [said];
    if (
      typeof instrument === "string" &&
      this.soundSchedule.has(instrument) &&
      typeof notes !== "string"
    ) {
      const values = Array.isArray(said) ? said : [said];
      const volume = values[1] ?? 1;
      if (
        values.length > 2 ||
        typeof volume !== "number" ||
        !(volume > 0 && volume <= 1)
      )
        throw refuse(
          "Use sound PartName with optional gain above 0 and up to 1",
        );
      return { instrument, pitches: [], strength: volume, part: true };
    }
    if (
      typeof instrument !== "string" ||
      typeof notes !== "string" ||
      typeof strength !== "number" ||
      !(strength > 0 && strength <= 1) ||
      rest.length > 0
    )
      throw refuse(
        `needs its \`sound\` (line ${line.line}) as an instrument, a note in quotes, then how loud, above 0 and up to 1: sound marimba "C5" 0.8`,
      );
    if (!Object.hasOwn(JINGLE_INSTRUMENTS, instrument))
      throw refuse(
        `has no \`${instrument}\` for its \`sound\` (line ${line.line}): the instruments are ${Object.keys(JINGLE_INSTRUMENTS).join(", ")}`,
      );
    try {
      return { instrument, pitches: pitchesOf(notes, instrument), strength };
    } catch (error) {
      throw refuse(
        `cannot play its \`sound\` (line ${line.line}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** The numbers of a line of a `physics` or a body: one to three, finite. */
  private physicsNumbers(
    line: AnimateLine,
    name: string,
    refuse: (why: string) => Error,
    most = 3,
  ): number[] {
    const raw = this.evaluator.evaluate(line.value);
    const numbers = Array.isArray(raw) ? raw : [raw];
    if (
      numbers.length === 0 ||
      numbers.length > most ||
      !numbers.every(
        (each): each is number =>
          typeof each === "number" && Number.isFinite(each),
      )
    )
      throw refuse(
        `needs its \`${name}\` (line ${line.line}) as ${most === 1 ? "one number" : "one to three numbers"}`,
      );
    return numbers;
  }

  private physicsNumber(
    line: AnimateLine,
    name: string,
    refuse: (why: string) => Error,
  ): number {
    return at(this.physicsNumbers(line, name, refuse, 1), 0);
  }

  private physicsWithin<T extends readonly number[]>(
    numbers: T,
    most: number,
    name: string,
    refuse: (why: string) => Error,
  ): T {
    if (!numbers.every((each) => Math.abs(each) <= most))
      throw refuse(
        `needs each number of its \`${name}\` within ${most} either way, not ${numbers.join(" ")}`,
      );
    return numbers;
  }

  /** The `friction` and `restitution` of a `physics` or a body, or the ones
   *  around it. */
  private physicsSurface(
    node: PhysicsNode | PhysicsBodyNode,
    otherwise: { friction: number; restitution: number },
    refuse: (why: string) => Error,
  ): { friction: number; restitution: number } {
    const read = (name: "friction" | "restitution", most: number): number => {
      const line = node[name];
      if (!line) return otherwise[name];
      const value = this.physicsNumber(line, name, refuse);
      if (!(value >= 0 && value <= most))
        throw refuse(
          `needs its \`${name}\` from 0 to ${most}, not ${value}${name === "restitution" ? " (0 does not bounce, 1 bounces back as fast as it came)" : ""}`,
        );
      return value;
    };
    return {
      friction: read("friction", 10),
      restitution: read("restitution", 1),
    };
  }

  /** Work the bodies of a closed `physics` out: moving bodies get their tracks,
   *  and the rest is what a script's `physics` is asked for afterwards. The
   *  cost is known, and refused, before the first step. */
  private runPhysics(
    root: THREE.Group,
    drafts: readonly PhysicsDraft[],
    start: number,
    duration: number,
    gravity: Vector3,
    refuse: (why: string) => Error,
  ): ScriptPhysics {
    const ballDrafts = drafts.filter(({ name }) => name.kind === "ball");
    const boxDrafts = drafts.filter(({ name }) => name.kind === "box");
    const dynamic = boxDrafts.filter((d) => d.mass > 0);
    const moving = [...ballDrafts, ...dynamic];
    if (moving.length === 0)
      throw refuse(
        "has no `ball` or box with `mass` — add one (`ball { radius 0.25 position 0 2 0 }`, a line each)",
      );
    const work = physicsWork(
      duration,
      moving.length,
      boxDrafts.length - dynamic.length,
    );
    if (work > MAX_PHYSICS_WORK)
      throw new ShapeScriptLimitError(
        `${refuse("is more than is worked out").message}: ${ballDrafts.length} balls and ${boxDrafts.length} boxes over ${readable(duration)} seconds are ${Math.round(work)} pairs to look at, and the most is ${MAX_PHYSICS_WORK} — fewer balls, fewer boxes or a shorter \`duration\``,
      );

    const standing = (draft: PhysicsDraft) => {
      const into = this.frameWithin(draft, root);
      const place = into.clone().multiply(draft.place);
      const position = new THREE.Vector3();
      const quaternion = new THREE.Quaternion();
      place.decompose(position, quaternion, new THREE.Vector3());
      this.physicsWithin(
        position.toArray(),
        MAX_PHYSICS_DISTANCE,
        "position",
        (why) => new Error(`${draft.where} ${why}`),
      );
      const rotation = new THREE.Quaternion().setFromRotationMatrix(into);
      return {
        position: position.toArray(),
        quaternion: quaternion.toArray(),
        friction: draft.friction,
        restitution: draft.restitution,
        angularVelocity: draft.angularVelocity
          .clone()
          .applyQuaternion(rotation)
          .toArray(),
        velocity: draft.velocity.clone().applyQuaternion(rotation).toArray(),
      };
    };
    const scene = {
      duration,
      gravity,
      balls: ballDrafts.map((draft): PhysicsBall => ({
        ...standing(draft),
        radius: draft.radius,
      })),
      boxes: boxDrafts.map((draft) => ({
        mass: draft.mass,
        ...(draft.joint ? { joint: draft.joint } : {}),
        ...standing(draft),
        size: draft.size,
      })),
    };
    const draftOf = ({ kind, index }: RawImpact["other"]): PhysicsDraft =>
      at(kind === "ball" ? ballDrafts : boxDrafts, index);
    const overlap = startOverlap(scene);
    if (overlap) {
      const ball = at(ballDrafts, overlap.ball);
      const other = draftOf(overlap.other);
      throw new Error(
        `${ball.where} starts ${readable(overlap.depth)} inside ${other.where}: ${bodyLabel(ball.name)} and ${bodyLabel(other.name)} — move one so that they only touch, or are apart`,
      );
    }

    const pair = dynamic.length && overlappingBoxes(scene);
    if (pair)
      throw refuse(
        at(boxDrafts, pair[0]).where +
          " starts inside " +
          at(boxDrafts, pair[1]).where +
          " — separate the boxes",
      );
    let run: PhysicsRun;
    try {
      if (this.options.physicsSolver && drafts.some((d) => d.sound))
        throw refuse(
          "uses impact sounds, which are unavailable with baked poses",
        );
      run = this.options.physicsSolver
        ? this.options.physicsSolver(scene, start)
        : dynamic.length
          ? simulateRigid(scene, () => this.checkDuration())
          : simulatePhysics(scene, {
              checkBudget: () => this.checkDuration(),
            });
    } catch (error) {
      if (error instanceof PhysicsLimitError)
        throw new ShapeScriptLimitError(
          `${refuse("is stopped").message}: ${error.message}`,
        );
      throw error;
    }
    // Keep both solvers on local time. Pose channels hold their first sample
    // before the first key, so waiting costs no simulation steps.
    run.paths.forEach(
      ({ times: localTimes, positions, quaternions }, index) => {
        const times = start
          ? localTimes.map((time) => start + time)
          : localTimes;
        const { group, name } = at(moving, index);
        // Out of whatever block of the script's held it: the physics moves it.
        root.add(group);
        const track: PoseTrack = {
          target: group,
          ...(name.line === undefined ? {} : { line: name.line }),
          ease: "linear",
          rest: {
            position: group.position.clone(),
            quaternion: group.quaternion.clone(),
            scale: new THREE.Vector3(1, 1, 1),
          },
          position: { times, values: positions },
          turn: { times, values: quaternions },
        };
        standAtStart(track);
        this.tracks.push(track);
      },
    );
    this.warnOfEscape(scene, run, moving);
    if (run.dropped > 0)
      this.warn(
        `${refuse("has more impacts than are kept").message}: the first ${MAX_PHYSICS_IMPACTS}, and ${run.dropped} later ones are drawn and not listed`,
      );
    return {
      ...(start ? { start } : {}),
      duration,
      balls: ballDrafts.map(({ name }) => name),
      boxes: boxDrafts.map(({ name }) => name),
      impacts: run.impacts.map(({ time, speed, ball, other, position }) => ({
        position,
        time: start + time,
        speed,
        ball: at(moving, ball).name,
        other: draftOf(other).name,
      })),
      dropped: run.dropped,
    };
  }

  /** The frame a body was placed in, in its `physics`' space: the matrices
   *  of every group between them. Refused where there is no way up: inside a
   *  block that makes one shape of what it holds, or copies it. */
  private frameWithin(draft: PhysicsDraft, root: THREE.Group): THREE.Matrix4 {
    const frame = new THREE.Matrix4();
    let top = draft.group.parent;
    for (; top && top !== root; top = top.parent) {
      if (top.matrixAutoUpdate) top.updateMatrix();
      frame.premultiply(top.matrix);
    }
    if (!top)
      throw new Error(
        `${draft.where} is inside a block that makes one shape of what it holds, or copies it (a boolean, a builder, a modifier, a \`scatter\`, a value) — put it in the \`physics\` itself, and such blocks inside it`,
      );
    return frame;
  }

  /** Say which balls leave the rest behind: a viewer frames the whole
   *  motion, so one that falls for seconds makes everything else a speck. */
  private warnOfEscape(
    scene: { balls: PhysicsBall[]; boxes: PhysicsBox[]; duration: number },
    run: PhysicsRun,
    drafts: readonly PhysicsDraft[],
  ): void {
    const room = new THREE.Box3();
    const grow = ({ position }: { position: readonly number[] }, by: number) =>
      room.union(
        new THREE.Box3().setFromCenterAndSize(
          new THREE.Vector3(...position),
          new THREE.Vector3(by, by, by),
        ),
      );
    for (const ball of scene.balls) grow(ball, ball.radius * 2);
    for (const box of scene.boxes) grow(box, Math.hypot(...box.size));
    const center = room.getCenter(new THREE.Vector3());
    const far = room.getSize(new THREE.Vector3()).length() * 1.5;
    const gone: string[] = [];
    run.paths.forEach(({ positions }, index) => {
      const end = new THREE.Vector3().fromArray(
        positions,
        positions.length - 3,
      );
      if (end.distanceTo(center) > far)
        gone.push(
          `${bodyLabel(at(drafts, index).name)} ends at ${end.toArray().map(readable).join(" ")}`,
        );
    });
    if (gone.length > 0)
      this.warn(
        `\`physics\` lets ${drafts.length > scene.balls.length ? (gone.length === 1 ? "a body" : `${gone.length} bodies`) : gone.length === 1 ? "a ball" : `${gone.length} balls`} go far from everything else (${gone.slice(0, 4).join("; ")}${gone.length > 4 ? "; …" : ""}), and the view is fitted to the whole motion, so the model is drawn small — add a floor or walls (\`box\`) to stop ${gone.length === 1 ? "it" : "them"}, or shorten the \`duration\``,
      );
  }

  /** A `scatter`'s numbers, each checked before anything is built: `count`,
   *  a whole number of copies; `seed`, where its own generator starts (0
   *  without the line); `size`, what a copy is scaled by (one number, or the
   *  least and the most; 1 without the line); `turn`, the most a copy is
   *  turned about its own up, either way, in half-turns (0 without). */
  private scatterOptions(
    node: ScatterNode,
    refuse: (why: string) => Error,
  ): {
    count: number;
    density: number | undefined;
    seed: number;
    align: boolean;
    size: [number, number];
    turn: number;
    spacing: number;
    slope: number;
    altitude?: [number, number];
  } {
    let count = 0;
    let density: number | undefined;
    if (node.density !== undefined) {
      if (node.count !== undefined)
        throw refuse("takes either `count` or `density`, not both");
      const value = this.evaluator.evaluate(node.density);
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
        throw refuse("needs finite nonnegative `density` per unit area");
      density = value;
    } else {
      if (node.count === undefined)
        throw refuse(
          "needs a `count` (number of copies) or `density` (candidates per unit area)",
        );
      count = this.evaluator.evaluateToNumber(node.count);
      if (!Number.isInteger(count) || count < 1 || count > MAX_SCATTER_COUNT)
        throw refuse(
          `needs \`count\` to be a whole number from 1 to ${MAX_SCATTER_COUNT}, not ${count}`,
        );
    }
    const seed =
      node.seed === undefined ? 0 : this.evaluator.evaluateToNumber(node.seed);
    if (!Number.isFinite(seed))
      throw refuse(`needs \`seed\` to be a number, not ${seed}`);
    const sizes = (node.size ?? []).flatMap((expression) => {
      const value: unknown = this.evaluator.evaluate(expression);
      return Array.isArray(value) ? (value as unknown[]) : [value];
    });
    const [least = 1, most = least] = sizes as number[];
    if (
      sizes.length > 2 ||
      ![least, most].every(
        (each) => typeof each === "number" && Number.isFinite(each) && each > 0,
      ) ||
      least > most
    )
      throw refuse(
        `needs \`size\` to be one number above 0, or the least and the most (\`size 0.7 1.3\`), not ${sizes.map(String).join(" ")}`,
      );
    const turn =
      node.turn === undefined ? 0 : this.evaluator.evaluateToNumber(node.turn);
    if (!Number.isFinite(turn) || turn < 0 || turn > 1)
      throw refuse(
        `needs \`turn\` from 0 (every copy as it was built) to 1 (turned any way round), in half-turns, not ${turn}`,
      );
    const spacing =
      node.spacing === undefined
        ? 0
        : this.evaluator.evaluateToNumber(node.spacing);
    const slope =
      node.slope === undefined
        ? 1
        : this.evaluator.evaluateToNumber(node.slope);
    const altitude = node.altitude?.map((v) =>
      this.evaluator.evaluateToNumber(v),
    ) as [number, number] | undefined;
    if (!Number.isFinite(spacing) || spacing < 0)
      throw refuse("needs nonnegative spacing");
    if (!Number.isFinite(slope) || slope < 0 || slope > 1)
      throw refuse("needs slope from 0 to 1");
    if (
      altitude &&
      (!altitude.every(Number.isFinite) || altitude[0] > altitude[1])
    )
      throw refuse("needs altitude low high");
    return {
      count,
      density,
      seed,
      spacing,
      slope: slope * Math.PI,
      ...(altitude ? { altitude } : {}),
      align: node.align === true,
      size: [least, most],
      turn: turn * Math.PI,
    };
  }

  /** A `lattice`'s box and what its lines say of it: `divisions`, the parts
   *  the box round the shapes is divided in (one number, or one for each of
   *  x, y and z; 2 without the line), and a `move i j k dx dy dz` for each
   *  control point that moves, numbered from 1 at the low end of each axis
   *  to its divisions and one, by `dx dy dz` in the block's units. Every
   *  number is checked before a vertex moves: whole numbers in range, finite
   *  offsets, a control point moved once. */
  private latticeOf(
    node: DeformNode,
    bounds: DeformBounds,
    refuse: (why: string) => Error,
  ): Lattice {
    const flat = (["x", "y", "z"] as const).find(
      (_, k) => !(at(bounds.max, k) - at(bounds.min, k) > 0),
    );
    if (flat)
      throw refuse(
        `needs shapes with some size along x, y and z, and these have none along ${flat} — its box of control points is the shapes' own`,
      );
    const numbers = (expressions: readonly Expression[]): unknown[] =>
      expressions.flatMap((expression) => {
        const value: unknown = this.evaluator.evaluate(expression);
        return Array.isArray(value) ? (value as unknown[]) : [value];
      });
    const whole = (value: unknown, most: number): value is number =>
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= most;

    const given = numbers(node.divisions ?? []);
    const parts = given.length === 1 ? [given[0], given[0], given[0]] : given;
    if (
      node.divisions !== undefined &&
      (parts.length !== 3 ||
        !parts.every((each) => whole(each, MAX_LATTICE_DIVISIONS)))
    )
      throw refuse(
        `needs \`divisions\` to be one whole number from 1 to ${MAX_LATTICE_DIVISIONS}, or three (along x, y and z), not ${given.map(String).join(" ")}`,
      );
    const divisions = (
      node.divisions === undefined ? [2, 2, 2] : parts
    ) as Lattice["divisions"];

    const moves: LatticeMove[] = [];
    const seen = new Set<string>();
    for (const command of node.moves ?? []) {
      const called = `\`move\`${command.line === undefined ? "" : ` (line ${command.line})`}`;
      const values = numbers(command.values);
      if (
        values.length !== 6 ||
        !values.every((each) => typeof each === "number")
      )
        throw refuse(
          `has a ${called} of ${values.length} values — it takes six numbers: a control point's place along x, y and z, from 1, and how far it moves along each (\`move 1 2 3 0.1 0 0\`)`,
        );
      const [i, j, k, ...offset] = values as number[];
      if (
        ![i, j, k].every((each, axis) => whole(each, at(divisions, axis) + 1))
      )
        throw refuse(
          `has a ${called} that names control point ${[i, j, k].join(" ")}, and its box has ${divisions.map((each) => each + 1).join(" by ")}: they are numbered 1 to ${divisions.map((each) => each + 1).join(", ")} along x, y and z`,
        );
      if (!offset.every(Number.isFinite))
        throw refuse(
          `has a ${called} that moves its control point by ${offset.join(" ")} — the three are numbers, in the block's units`,
        );
      const key = [i, j, k].join(" ");
      if (seen.has(key))
        throw refuse(
          `has a second ${called} for control point ${key} — a control point takes one \`move\`: add the two together`,
        );
      seen.add(key);
      // A control point moved by nothing moves nothing: no work for it.
      if (offset.some((each) => each !== 0))
        moves.push({
          index: triangleOf([i, j, k].map((each) => (each ?? 1) - 1)),
          offset: triangleOf(offset),
        });
    }
    return { bounds, divisions, moves };
  }

  /** A deformation's amount: a `bend`'s or a `twist`'s `angle` in radians,
   *  or a `taper`'s `factor`. */
  private deformAmount(
    node: DeformNode,
    refuse: (why: string) => Error,
  ): number {
    if (node.kind === "taper") {
      if (node.factor === undefined)
        throw refuse(
          "needs a `factor` (a line such as `factor 0.5`: what the far end is scaled by)",
        );
      const factor = this.evaluator.evaluateToNumber(node.factor);
      if (!Number.isFinite(factor) || factor <= 0)
        throw refuse(
          `needs a \`factor\` above 0, not ${factor} — for a point, a small one such as 0.01`,
        );
      return factor;
    }
    if (node.angle === undefined)
      throw refuse(
        "needs an `angle` (a line such as `angle 0.5`: the whole turn, in half-turns)",
      );
    const angle = this.evaluator.evaluateToNumber(node.angle);
    const most = node.kind === "bend" ? MAX_BEND_ANGLE : MAX_TWIST_ANGLE;
    if (!Number.isFinite(angle) || Math.abs(angle) > most)
      throw refuse(
        node.kind === "bend"
          ? `needs an \`angle\` from -${most} to ${most} half-turns, not ${angle} — at ${most} it is a whole circle`
          : `needs an \`angle\` from -${most} to ${most} half-turns, not ${angle}`,
      );
    return angle * Math.PI;
  }

  /** The parts a deformation's shapes are cut in along its axis: what
   *  `segments` names; or, for a turn, what a circle's arc of that turn is
   *  drawn in at the `detail` in force; or 1, for a `taper`. */
  private deformSegments(
    node: DeformNode,
    amount: number,
    where: string,
    refuse: (why: string) => Error,
  ): number {
    if (node.segments === undefined)
      return node.kind === "taper" || node.kind === "lattice"
        ? 1
        : Math.min(
            MAX_DEFORM_SEGMENTS,
            Math.max(
              1,
              Math.ceil((this.detailLevel * Math.abs(amount)) / (2 * Math.PI)),
            ),
          );
    const segments = this.evaluator.evaluateToNumber(node.segments);
    if (!Number.isInteger(segments) || segments < 1)
      throw refuse(
        `needs \`segments\` to be a whole number from 1 to ${MAX_DEFORM_SEGMENTS}, not ${segments}`,
      );
    if (segments > MAX_DEFORM_SEGMENTS) {
      this.warn(
        `${where} was cut in ${MAX_DEFORM_SEGMENTS} segments, the most its shapes are cut in, not the ${segments} it asked for`,
      );
      return MAX_DEFORM_SEGMENTS;
    }
    return segments;
  }

  /** `tube { point x y z radius r … }`: a round tube through the block's
   *  points, as thick at each as its `radius` says, closed at both ends.
   *
   *  - Each `point` is a place in the tube's own space and the radius there
   *    (a radius, not a diameter as a `size` is). A point that names none
   *    takes the block's `radius`. The first and the last may have a radius
   *    of 0, which ends the tube in a point; any other end is a flat cap.
   *  - `smooth` draws a curve through the points in place of straight
   *    pieces, in `smooth n` pieces between each two (a quarter of `detail`
   *    without a number), with the radius eased from point to point.
   *  - `sides` is how many sides the tube has round: `detail` without one.
   *  - `position`, `orientation`, `size`, the material and `name` are the
   *    shape's own, as any builder's.
   *
   *  The options are read first, then the points in order. What cannot be
   *  drawn is refused, naming the line and the point: see `tubeProblem`. */
  private convertTube(node: TubeNode): THREE.Mesh {
    const where =
      node.line === undefined ? "`tube`" : `\`tube\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    return this.withShapeOptions(node.properties, () => {
      const sides = this.tubeCount(
        node.properties.sides,
        "sides",
        [MIN_TUBE_SIDES, MAX_TUBE_SIDES],
        this.detailLevel,
        where,
        refuse,
      );
      const steps = node.smooth
        ? this.tubeCount(
            node.smooth.steps,
            "smooth",
            [1, MAX_TUBE_STEPS],
            Math.floor(this.detailLevel / 4),
            where,
            refuse,
          )
        : 1;
      const points = this.tubePoints(node, refuse);
      const named = (i: number): string => {
        const line = at(points, i).line;
        return `point ${i + 1}${line === undefined ? "" : ` (line ${line})`}`;
      };

      if (points.length < 2)
        throw refuse(
          `needs at least two \`point\` lines, and its block has ${points.length === 0 ? "none" : "one"}`,
        );
      points.forEach((point, i) => {
        if (!Number.isFinite(point.radius) || point.radius < 0)
          throw refuse(
            `has a \`radius\` of ${point.radius} at ${named(i)} — a radius is 0 or more`,
          );
        if (point.radius === 0 && i !== 0 && i !== points.length - 1)
          throw refuse(
            `has a \`radius\` of 0 at ${named(i)} — only the first and the last point may have none, which ends the tube in a point`,
          );
      });
      if (points.length === 2 && points.every((point) => point.radius === 0))
        throw refuse(
          "has a `radius` of 0 at both of its two points, which leaves nothing to draw",
        );
      const twice = coincidentPoint(points);
      if (twice !== undefined)
        throw refuse(
          `has ${named(twice)} at the same place as ${named(twice - 1)} — leave one of them out`,
        );

      const bound = tubeVertexBound(
        tubeStationCount(points.length, steps),
        sides,
      );
      if (this.vertexCount + bound > this.maxVertices)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxVertices} vertices: ${points.length} points${steps > 1 ? ` in ${steps} pieces each` : ""} at ${sides} sides may take ${bound} — lower \`sides\`${steps > 1 ? ", `smooth`" : ""} or \`detail\`, or use fewer points`,
        );
      const stations: TubeStation[] =
        steps > 1
          ? smoothTube(points, steps)
          : points.map((point, i) => ({ ...point, source: i, exact: true }));

      const problem = tubeProblem(stations);
      if (problem) {
        /** Where a station is, in the script's points. */
        const placed = (i: number): string => {
          const { source, exact } = at(stations, i);
          return exact
            ? `at ${named(source)}`
            : `between ${named(source)} and ${named(source + 1)}`;
        };
        if (problem.kind === "reversal")
          throw refuse(
            `turns back on itself ${placed(problem.at)}: a turn of ${readable(problem.turn)} half-turns${steps > 1 ? " in the curve `smooth` draws" : ""}, and the most a tube takes at one place is ${MAX_TUBE_TURN} — put points round the bend, or end the tube there and start another`,
          );
        if (problem.kind === "tight") {
          const from = at(stations, problem.from);
          const to = at(stations, problem.from + 1);
          const span =
            from.exact && to.exact
              ? `between ${named(from.source)} and ${named(to.source)}`
              : `between ${named(from.source)} and ${named(from.source + 1)}`;
          throw refuse(
            `is too thick for its bend ${span}: at a radius of ${readable(problem.radius)} the ${steps > 1 ? "curve's turns" : "turns at the two ends"} take up ${readable(problem.needed)} of the ${readable(problem.length)} between ${steps > 1 ? "two of its steps" : "them"} — lower the \`radius\` there, move the points apart or make the bend gentler`,
          );
        }
        // Two samples of a curve through distinct points at one place.
        throw refuse(
          `has two points too close together ${placed(problem.at)} — move them apart`,
        );
      }
      return this.finishMesh(tubeGeometry(stations, sides), node);
    });
  }

  /** A whole number a `tube` counts with (`sides`, `smooth`'s steps): what
   *  the script names, or `fallback`, within `[least, most]`. Over the most
   *  it is drawn at the most and the result says so; anything else that is
   *  not a whole number in range is refused. */
  private tubeCount(
    expression: number | Expression | undefined,
    option: "sides" | "smooth",
    [least, most]: [number, number],
    fallback: number,
    where: string,
    refuse: (why: string) => Error,
  ): number {
    if (expression === undefined)
      return Math.min(most, Math.max(least, fallback));
    const count = this.evaluateNumber(expression);
    if (!Number.isInteger(count) || count < least)
      throw refuse(
        `needs \`${option}\` to be a whole number from ${least} to ${most}, not ${count}`,
      );
    if (count > most) {
      this.warn(
        option === "sides"
          ? `${where} was drawn with ${most} sides, the most a tube has, not the ${count} it asked for`
          : `${where} was drawn in ${most} pieces between points, the most \`smooth\` takes, not the ${count} it asked for`,
      );
      return most;
    }
    return count;
  }

  /** A `tube`'s points as written, in order, with the line of each. */
  private tubePoints(
    node: TubeNode,
    refuse: (why: string) => Error,
  ): (TubePoint & { line: number | undefined })[] {
    const own =
      node.properties.radius === undefined
        ? undefined
        : this.evaluateNumber(node.properties.radius);
    const points: (TubePoint & { line: number | undefined })[] = [];
    const run = (command: TubeCommand): void => {
      if (++this.pathCommandCount > this.maxLoopIterations)
        throw new ShapeScriptLimitError(
          `Mulmo3DScript tube exceeds ${this.maxLoopIterations} commands`,
        );
      switch (command.type) {
        case "define":
          this.handleDefine(command);
          break;
        case "for":
          this.symbols.pushScope();
          try {
            for (const value of this.iterations(command.iterable)) {
              this.symbols.set(command.variable, value);
              for (const each of command.commands) run(each);
            }
          } finally {
            this.symbols.popScope();
          }
          break;
        case "point": {
          const ordinal = points.length + 1;
          const called = `point ${ordinal}${command.line === undefined ? "" : ` (line ${command.line})`}`;
          if (ordinal > MAX_TUBE_POINTS)
            throw refuse(
              `has more than ${MAX_TUBE_POINTS} points, the most a tube takes — draw it as several tubes, or with fewer points and \`smooth\``,
            );
          // Each expression once, in order: `point rnd 0 0` draws one number.
          const values = command.coordinates.map((coordinate) =>
            this.evaluator.evaluate(coordinate),
          );
          const first = values[0];
          const numbers: unknown[] =
            values.length === 1 && Array.isArray(first) ? first : values;
          if (
            numbers.length > 3 ||
            !numbers.every(
              (number) => typeof number === "number" && Number.isFinite(number),
            )
          )
            throw refuse(
              `needs up to three finite numbers for the place of ${called}`,
            );
          const [x = 0, y = 0, z = 0] = numbers as number[];
          const radius =
            command.radius === undefined
              ? own
              : this.evaluateNumber(command.radius);
          if (radius === undefined)
            throw refuse(
              `has no radius for ${called} — write \`point x y z radius r\`, or give the tube a \`radius\` line for the points that name none`,
            );
          points.push({ position: [x, y, z], radius, line: command.line });
          break;
        }
      }
    };
    this.symbols.pushScope();
    try {
      for (const command of node.commands) run(command);
    } finally {
      this.symbols.popScope();
    }
    return points;
  }

  /** `parametric { range u a b; segments n m; wrap u; point x y z }`: the
   *  surface a formula of two parameters draws.
   *
   *  - `point` is the place of the surface at `u` and `v`: three expressions
   *    (or one that is a vector), in the language's own expressions and
   *    functions, evaluated by the script's evaluator as any other line's.
   *    `u` and `v` are the block's own values, set at each point, and the
   *    block's `define`s are read again at each, before `point`, in a scope
   *    of that point's own: nothing a point defined is there at the next.
   *  - `range u a b` is where `u` starts and ends (0 to 1 without the line),
   *    `segments n [m]` the parts along `u` and `v`, and `wrap u` says `u`
   *    comes back to where it started: the seam is checked and closed.
   *  - `displace h [scale s] [seed n]` then moves every point along the
   *    surface's normal there by a seeded noise, 0 to `h`: a terrain.
   *  - The options are read first, in the scope the block is written in,
   *    where `u` and `v` are not the block's.
   *
   *  Every number is checked to be finite, as it is and as the 32-bit number
   *  a geometry keeps, and the points and vertices are
   *  counted from `segments` and refused before a point is asked for or an
   *  array made. The surface is in `parametric.ts`. */
  private convertParametric(node: ParametricNode): THREE.Mesh {
    const where =
      node.line === undefined
        ? "`parametric`"
        : `\`parametric\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    return this.withShapeOptions(node.properties, () => {
      const { point } = node;
      if (!point)
        throw refuse(
          "needs a `point` line: the place of its surface at `u` and `v` — `point cos(u) sin(u) v`",
        );
      const shape = node.defines.find(
        (define) => define.params === undefined && define.value === undefined,
      );
      if (shape)
        throw refuse(
          `has a \`define ${shape.name}\` that is a shape — a \`define\` in its block is a number, a vector or a function, read at every point of the surface`,
        );

      const counts = (node.segments ?? []).map((each) =>
        this.evaluator.evaluateToNumber(each),
      );
      const [su = DEFAULT_PARAMETRIC_SEGMENTS, sv = su] = counts;
      const segments = [su, sv] as const;
      if (
        !segments.every(
          (each) =>
            Number.isInteger(each) &&
            each >= 1 &&
            each <= MAX_PARAMETRIC_SEGMENTS,
        )
      )
        throw refuse(
          `needs \`segments\` to be one whole number from 1 to ${MAX_PARAMETRIC_SEGMENTS}, or two (along u and v), not ${counts.map(String).join(" ")}`,
        );
      const wrap = [node.wrap?.u === true, node.wrap?.v === true] as const;
      (["u", "v"] as const).forEach((name, axis) => {
        if (wrap[axis] && at(segments, axis) < 3)
          throw refuse(
            `needs 3 or more \`segments\` along ${name} to \`wrap ${name}\`, not ${at(segments, axis)}`,
          );
      });
      const range = (
        name: "u" | "v",
        written: [Expression, Expression] | undefined,
      ): [number, number] => {
        if (!written) return [0, 1];
        const from = this.evaluator.evaluateToNumber(written[0]);
        const to = this.evaluator.evaluateToNumber(written[1]);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from === to)
          throw refuse(
            `needs \`range ${name}\` to be two different finite numbers, where ${name} starts and where it ends, not ${from} ${to}`,
          );
        return [from, to];
      };
      const [u0, u1] = range("u", node.rangeU);
      const [v0, v1] = range("v", node.rangeV);
      const displacement = this.parametricDisplacement(node, refuse);

      // The work, from `segments` alone, before a point is asked for.
      const size = parametricSize(segments);
      if (size.samples > MAX_PARAMETRIC_SAMPLES)
        throw new ShapeScriptLimitError(
          `${where} is more than is drawn: \`segments\` ${su} ${sv} are ${size.samples} points of its formula, and the most is ${MAX_PARAMETRIC_SAMPLES} — lower \`segments\``,
        );
      if (this.vertexCount + size.vertices > this.maxVertices)
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxVertices} vertices: \`segments\` ${su} ${sv} take ${size.vertices}, and ${Math.max(0, this.maxVertices - this.vertexCount)} are left — lower \`segments\``,
        );

      const points = new Float64Array(size.samples * 3);
      const called = `\`point\`${point.line === undefined ? "" : ` (line ${point.line})`}`;
      // A scope a point: a `define` reads the script's values and this
      // point's `u` and `v`, never what it was at the point before.
      const sample = (u: number, v: number): unknown[] => {
        this.symbols.pushScope();
        try {
          this.symbols.set("u", u);
          this.symbols.set("v", v);
          for (const define of node.defines) this.evaluator.define(define);
          const values = point.coordinates.map((coordinate) =>
            this.evaluator.evaluate(coordinate),
          );
          const first = values[0];
          return values.length === 1 && Array.isArray(first) ? first : values;
        } finally {
          this.symbols.popScope();
        }
      };
      for (let j = 0; j <= sv; j++) {
        const v = j === sv ? v1 : v0 + ((v1 - v0) * j) / sv;
        for (let i = 0; i <= su; i++) {
          const u = i === su ? u1 : u0 + ((u1 - u0) * i) / su;
          const numbers = sample(u, v);
          const place = () =>
            `at u = ${readable(u)}, v = ${readable(v)}: it is ${numbers.map(String).join(" ") || "nothing"}`;
          if (
            numbers.length !== 3 ||
            !numbers.every(
              (number) => typeof number === "number" && Number.isFinite(number),
            )
          )
            throw refuse(
              `has a ${called} that is not three finite numbers ${place()} — a division by 0, a root or a logarithm of a negative number, or a value that is not a number`,
            );
          // A geometry's numbers are 32-bit: one past their range would be
          // written there as Infinity.
          if (
            !(numbers as number[]).every((number) =>
              Number.isFinite(Math.fround(number)),
            )
          )
            throw refuse(
              `has a ${called} too far away to draw ${place()} — a coordinate of a surface is at most about 3.4e38`,
            );
          points.set(numbers as number[], (j * (su + 1) + i) * 3);
        }
      }

      const surfaceOf = (grid: Float64Array): ParametricSurface => {
        const surface = parametricSurface(grid, { segments, wrap });
        if (!("problem" in surface)) return surface;
        const { problem } = surface;
        if (problem.kind === "flat")
          throw refuse(
            `draws no surface: its ${called} is at one place, or along one line, for every u and v — use both \`u\` and \`v\` in it`,
          );
        const other = problem.along === "u" ? "v" : "u";
        const [from, to] = problem.along === "u" ? [u0, u1] : [v0, v1];
        throw refuse(
          `cannot \`wrap ${problem.along}\`: its surface does not come back to where it started — at ${problem.along} = ${readable(to)} it is ${readable(problem.gap)} from where it is at ${problem.along} = ${readable(from)} (at ${other} step ${problem.index + 1}). Give \`range ${problem.along}\` one whole period of the formula, or leave \`wrap ${problem.along}\` out`,
        );
      };
      let surface = surfaceOf(points);
      if (displacement) {
        // The formula's surface says which way is out at each point; the
        // hills are then a surface of their own, with their own normals.
        const raised = displacedPoints(surface, displacement);
        if (!raised.every((number) => Number.isFinite(Math.fround(number))))
          throw refuse(
            `has a \`displace\` of ${displacement.height} that takes its surface too far away to draw — a coordinate of a surface is at most about 3.4e38`,
          );
        surface = surfaceOf(raised);
      }
      return this.finishMesh(parametricGeometry(surface), node);
    });
  }

  /** A `parametric`'s `displace h [scale s] [seed n]` as numbers, read in the
   *  scope the block is written in; nothing for a block without the line, or
   *  with a height of 0. `scale` and `seed` are a `noise` line's, with its
   *  defaults: the seed is the noise's own, and neither reads nor moves the
   *  script's `seed` and `rnd`. */
  private parametricDisplacement(
    node: ParametricNode,
    refuse: (why: string) => Error,
  ): ParametricDisplacement | undefined {
    const { displace } = node;
    if (!displace) return undefined;
    const number = (expression: Expression | undefined, otherwise: number) =>
      expression === undefined
        ? otherwise
        : this.evaluator.evaluateToNumber(expression);
    const height = number(displace.height, 0);
    const scale = number(displace.scale, 1);
    const seed = number(displace.seed, 0);
    if (!Number.isFinite(height))
      throw refuse(
        `needs \`displace\` to be a finite number, how far its surface is raised where the noise is highest, not ${height}`,
      );
    if (!Number.isFinite(scale) || scale <= 0)
      throw refuse(
        `needs its \`displace\` to have a \`scale\` greater than 0 (1 makes hills about ${NOISE_CELL} wide), not ${scale}`,
      );
    if (!Number.isFinite(seed))
      throw refuse("needs a finite number for its `displace`'s `seed`");
    return height === 0 ? undefined : { height, scale, seed };
  }

  /** `subdivision { levels n; ends round; crease …; loft { … } }`: the one
   *  `loft` its block builds, as the Catmull–Clark surface of the loft's
   *  control mesh (its sections' points, a quad between each two on
   *  neighbouring sections, a polygon at each end) and not of its triangles.
   *
   *  - The sections are aligned first (`alignSections`): wound one way, and
   *    each started at the point that goes with the one before's first, so
   *    where a section's outline happens to start does not twist the body.
   *    Every section has the same number of points; a `loft` on its own
   *    still takes any, and is drawn as it always was.
   *  - `levels` is how many times the surface is divided, a whole number
   *    from 0 (the loft itself, aligned) to `MAX_SUBDIVISION_LEVELS`, 2
   *    without the line. Above the most it is drawn at the most and the
   *    result says so.
   *  - `ends flat` (as without the line) keeps the two ends flat, with a
   *    sharp rim; `ends round` rounds them over.
   *  - `crease rail i` is a sharp line along the loft through point `i` of
   *    every section, and `crease section k` one round section `k`, both
   *    from 1, in the first section's order and the order written.
   *    `sharpness s` after the numbers is how many levels it stays sharp;
   *    without it, at every level.
   *
   *  The comparisons aligning takes are counted before it starts
   *  (`MAX_ALIGNMENT_WORK`), and the triangles and the vertices from the
   *  control mesh before any is made, and refused with the `levels` that fit. The result takes
   *  the loft's material and name, and is one closed mesh, so a boolean and
   *  every export read it as a solid. */
  private convertSubdivision(node: SubdivisionNode): THREE.Mesh {
    const where =
      node.line === undefined
        ? "`subdivision`"
        : `\`subdivision\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);

    let levels = DEFAULT_SUBDIVISION_LEVELS;
    if (node.levels !== undefined) {
      levels = this.evaluator.evaluateToNumber(node.levels);
      if (!Number.isInteger(levels) || levels < 0)
        throw refuse(
          `needs \`levels\` to be a whole number from 0 to ${MAX_SUBDIVISION_LEVELS}, not ${levels}`,
        );
      if (levels > MAX_SUBDIVISION_LEVELS) {
        this.warn(
          `${where} was drawn at ${MAX_SUBDIVISION_LEVELS} levels, the most a subdivision has, not the ${levels} it asked for`,
        );
        levels = MAX_SUBDIVISION_LEVELS;
      }
    }

    const temporary = new THREE.Group();
    // As in `buildFromChildren`: the loft is charged while it exists, and
    // refunded when it is disposed.
    const chargedBeforeOperands = this.vertexCount;
    let geometry: THREE.BufferGeometry;
    let material: THREE.Material;
    let name: string;
    try {
      const { operands } = this.buildOperands(temporary, node.children);
      const only = operands.length === 1 ? operands[0] : undefined;
      if (!only)
        throw refuse(
          `smooths one \`loft\`, and its block built ${operands.length === 0 ? "nothing" : `${operands.length} shapes`}`,
        );
      const loft = LOFTS.get(only);
      if (!(only as THREE.Mesh).isMesh || !loft)
        throw refuse(
          "smooths a `loft` only, for now — its block built another shape (a primitive, another builder, a boolean's result or a shape used by name)",
        );
      // In the block's own space, whatever the loft was placed with.
      const written = loft.sections.map((ring) =>
        ring.map(
          (point) =>
            point
              .clone()
              .applyMatrix4(only.matrixWorld)
              .toArray() as SubdivisionPoint,
        ),
      );
      const points = at(written, 0).length;
      const odd = written.findIndex((ring) => ring.length !== points);
      if (odd !== -1)
        throw refuse(
          `needs every section of its loft to have the same number of points, and section 1 has ${points} where section ${odd + 1} has ${at(written, odd).length} — they are the surface's control points, joined one to one from section to section: write each section as a \`path\` of as many points`,
        );
      const creases = this.subdivisionCreases(
        node,
        written.length,
        points,
        refuse,
      );

      // Every start of every section is tried, so the work is counted first.
      const work = alignmentWork(written.length, points);
      if (work > MAX_ALIGNMENT_WORK)
        throw new ShapeScriptLimitError(
          `${where} has more points than are aligned: ${written.length} sections of ${points} points are ${work} comparisons, and the most is ${MAX_ALIGNMENT_WORK} — write sections of ${Math.floor(Math.sqrt(MAX_ALIGNMENT_WORK / (written.length - 1)))} points or fewer`,
        );
      const aligned = alignSections(written).sections;
      let control = loftControlMesh(aligned, creases);
      const topology = subdivisionTopology(control);
      const hardEdges =
        creases.reduce(
          (sum, crease) =>
            sum +
            (crease.sharpness < levels + 1
              ? 0
              : crease.along === "rail"
                ? written.length - 1
                : points),
          0,
        ) + topology.boundaryEdges;
      const fits = (n: number): boolean => {
        const size = subdivisionSize(topology, n, hardEdges);
        return (
          size.triangles <= MAX_SUBDIVISION_TRIANGLES &&
          this.vertexCount + size.vertices <= this.maxVertices
        );
      };
      if (!fits(levels)) {
        const size = subdivisionSize(topology, levels, hardEdges);
        let most = levels - 1;
        while (most >= 0 && !fits(most)) most--;
        throw new ShapeScriptLimitError(
          `${where} is more than is drawn: ${written.length} sections of ${points} points at \`levels\` ${levels} are ${size.triangles} triangles and up to ${size.vertices} vertices, and the most is ${size.triangles > MAX_SUBDIVISION_TRIANGLES ? `${MAX_SUBDIVISION_TRIANGLES} triangles` : `${this.maxVertices} vertices in all, of which ${Math.max(0, this.maxVertices - this.vertexCount)} are left`} — ${
            most >= 0
              ? `\`levels\` ${most} fits`
              : "use fewer sections, or sections of fewer points"
          }`,
        );
      }

      const volume = controlVolume(control);
      const extent = written
        .flat()
        .reduce((most, point) => Math.max(most, ...point.map(Math.abs)), 0);
      if (!(Math.abs(volume) > 1e-9 * Math.max(extent, 1e-12) ** 3))
        throw refuse(
          "has a loft whose sections enclose no volume — set them apart along the loft",
        );
      // Faces out, whichever way the sections run and under a mirror.
      if (volume < 0) control = turnedOver(control);
      geometry =
        levels === 0
          ? loftGeometry(
              aligned.map((ring) =>
                ring.map((point) => new THREE.Vector3(...point)),
              ),
            )
          : subdivisionGeometry(subdivide(control, levels), loftUv);
      const [own] = materialsOf(only as THREE.Mesh);
      material = defined(own, "the loft's material").clone();
      ({ name } = only);
    } finally {
      disposeObject3D(temporary);
      this.vertexCount = chargedBeforeOperands;
    }
    const mesh = this.makeMesh(geometry, material);
    mesh.name = name;
    this.applyCurrentTransform(mesh);
    return mesh;
  }

  /** A `subdivision`'s `crease` lines as creases of its loft's control
   *  mesh, numbered from 0. `ends flat` is a crease round the first section
   *  and the last. */
  private subdivisionCreases(
    node: SubdivisionNode,
    sections: number,
    points: number,
    refuse: (why: string) => Error,
  ): LoftCrease[] {
    const creases: LoftCrease[] = [];
    if (node.ends !== "round")
      creases.push(
        { along: "section", index: 0, sharpness: Infinity },
        { along: "section", index: sections - 1, sharpness: Infinity },
      );
    for (const command of node.creases) {
      const called = `\`crease ${command.along}\`${command.line === undefined ? "" : ` (line ${command.line})`}`;
      const most = command.along === "rail" ? points : sections;
      const sharpness =
        command.sharpness === undefined
          ? Infinity
          : this.evaluator.evaluateToNumber(command.sharpness);
      if (!(sharpness > 0))
        throw refuse(
          `has a ${called} with a \`sharpness\` of ${sharpness} — it is above 0: the levels the crease stays sharp for (leave it out for a crease that is sharp at every level)`,
        );
      for (const index of command.indices.flatMap((expression) => {
        const value: unknown = this.evaluator.evaluate(expression);
        return Array.isArray(value) ? (value as unknown[]) : [value];
      })) {
        if (
          typeof index !== "number" ||
          !Number.isInteger(index) ||
          index < 1 ||
          index > most
        )
          throw refuse(
            command.along === "rail"
              ? `has a ${called} that names rail ${String(index)}, and its loft's sections have ${points} points: rails are numbered 1 to ${points}, by the points of the first section in order`
              : `has a ${called} that names section ${String(index)}, and its loft has ${sections}: sections are numbered 1 to ${sections}, in the order written`,
          );
        creases.push({ along: command.along, index: index - 1, sharpness });
      }
    }
    return creases;
  }

  /** `smoothUnion { blend b; ball x y z radius r; capsule … }`: the block's
   *  balls and capsules as one body, filleted where they meet.
   *
   *  - `ball x y z radius r` is every place within `r` of a point, and
   *    `capsule x y z x y z radius r` every place within `r` of the straight
   *    line between two. A part that names no radius takes the block's.
   *  - `blend` is how near two parts' surfaces come before a fillet joins
   *    them; `resolution` is the cells of the grid the surface is drawn on,
   *    along the longest side of the parts' box. Neither changes the other.
   *  - `position`, `orientation`, `size`, the material and `name` are the
   *    shape's own, as any builder's.
   *
   *  - `smoothDifference` is the first part less the rest, and
   *    `smoothIntersection` what every part holds, with the same fillet in
   *    their creases. `shell t` hollows any of the three, leaving a wall at
   *    least `t` thick.
   *
   *  The work is counted from the parts' boxes before anything is measured,
   *  and what is too much is refused with the resolution that is not. */
  private convertSmoothUnion(node: SmoothUnionNode): THREE.Mesh {
    const operation = node.operation ?? "union";
    const block = `smooth${operation[0]?.toUpperCase()}${operation.slice(1)}`;
    const where =
      node.line === undefined
        ? `\`${block}\``
        : `\`${block}\` (line ${node.line})`;
    const refuse = (why: string): Error => new Error(`${where} ${why}`);
    return this.withShapeOptions(node.properties, () => {
      if (node.blend === undefined)
        throw refuse(
          `needs a \`blend\` line: how near two of its parts' surfaces come before a fillet joins them — \`blend 0.2\`, or \`blend 0\` for a plain ${operation}`,
        );
      const blend = this.evaluateNumber(node.blend);
      if (blend < 0)
        throw refuse(`needs \`blend\` to be 0 or more, not ${blend}`);
      const shell =
        node.shell === undefined ? 0 : this.evaluateNumber(node.shell);
      if (!(shell >= 0 && Number.isFinite(shell)))
        throw refuse(
          `needs \`shell\` to be 0 or more, not ${shell} — it is how thick the wall of the hollow body is, and 0 is solid`,
        );
      const how: SmoothHow = { operation, shell };
      let resolution = DEFAULT_SMOOTH_RESOLUTION;
      if (node.resolution !== undefined) {
        resolution = this.evaluateNumber(node.resolution);
        if (!Number.isInteger(resolution) || resolution < MIN_SMOOTH_RESOLUTION)
          throw refuse(
            `needs \`resolution\` to be a whole number from ${MIN_SMOOTH_RESOLUTION} to ${MAX_SMOOTH_RESOLUTION}, not ${resolution}`,
          );
        if (resolution > MAX_SMOOTH_RESOLUTION) {
          this.warn(
            `${where} was drawn at a resolution of ${MAX_SMOOTH_RESOLUTION}, the finest a smooth ${operation} has, not the ${resolution} it asked for`,
          );
          resolution = MAX_SMOOTH_RESOLUTION;
        }
      }
      // The block's own material, read before its parts' when a part line
      // has one, and each material a slot: the block's is slot 0.
      const own = smoothPartsHaveMaterial(node.commands)
        ? this.materialFor(node.properties, this.currentTransform().material)
        : undefined;
      const parts = this.smoothParts(node, refuse, own);
      const states = own ? [own] : [];
      const keys = states.map(materialKey);
      const slots = parts.map((part) => {
        if (!part.material) return 0;
        const key = materialKey(part.material);
        const slot = keys.indexOf(key);
        if (slot >= 0) return slot;
        if (keys.length === MAX_SMOOTH_MATERIALS)
          throw refuse(
            `has more than ${MAX_SMOOTH_MATERIALS} materials, the most a smooth ${operation} is drawn in: ${part.called} is one more — give parts the same material, or draw it as several blocks`,
          );
        states.push(part.material);
        return keys.push(key) - 1;
      });
      if (parts.length === 0)
        throw refuse(
          "needs at least one `ball` or `capsule` line, and its block has none",
        );

      // The thinnest wall the parts leave, from their radii and how far
      // apart their axes are: a shell's, what two parts of an intersection
      // share, and what a cut leaves of a difference's first part (between
      // the cut and the surface where it is inside, behind it otherwise).
      let wall =
        shell > 0 ? { called: "its `shell`", thick: shell } : undefined;
      const thinner = (called: string, thick: number): void => {
        if (thick > 0 && !(wall && wall.thick <= thick))
          wall = { called, thick };
      };
      parts.forEach((part, i) => {
        if (operation === "difference" && i > 0) {
          const body = at(parts, 0);
          const gap = smoothAxisGap(body, part);
          const skin = body.radius - part.radius - gap;
          thinner(
            `what ${part.called} leaves of ${body.called}`,
            skin > 0 ? skin : skin + 2 * gap,
          );
        }
        if (operation !== "intersection") return;
        for (const other of parts.slice(0, i)) {
          const shared =
            other.radius + part.radius - smoothAxisGap(other, part);
          if (shared <= 0)
            throw refuse(
              `has nothing to draw: ${other.called} and ${part.called} are ${readable(-shared)} apart, and an intersection is what every part holds — move them together, or join them with \`smoothUnion\``,
            );
          thinner(`what ${other.called} and ${part.called} share`, shared);
        }
      });

      const grid = smoothUnionGrid(parts, blend, resolution, how);
      const longest = grid.cell * resolution;
      const away = Math.max(...grid.box.min.map(Math.abs), ...grid.box.max);
      if (away > MAX_SMOOTH_OFFSET * longest)
        throw refuse(
          `is ${readable(longest)} across and reaches ${readable(away)} from its block's origin, too far for its vertices to be told apart — write its parts about the origin and place the block with \`position\``,
        );
      if (grid.work > MAX_SMOOTH_WORK) {
        const fits = smoothResolutionWithin(
          parts,
          blend,
          resolution,
          MAX_SMOOTH_WORK,
          how,
        );
        const [x, y, z] = grid.cells;
        throw new ShapeScriptLimitError(
          `${where} is more than a smooth ${operation} measures: ${parts.length === 1 ? "1 part" : `${parts.length} parts`} at \`resolution\` ${resolution} ${parts.length === 1 ? "is" : "are"} a grid of ${x + 1} × ${y + 1} × ${z + 1} points and ${grid.work} steps of work, and the most is ${MAX_SMOOTH_WORK} — ${
            fits === undefined
              ? `lower \`blend\` (${readable(blend)}), which the grid makes room for on every side`
              : `lower \`resolution\` to ${fits} or less`
          }`,
        );
      }
      const thin = parts.filter((part) => part.radius < grid.cell);
      const thinnest = thin.reduce<(typeof thin)[number] | undefined>(
        (least, part) =>
          least === undefined || part.radius < least.radius ? part : least,
        undefined,
      );
      /** What to change for the grid to draw something `size` thick. */
      const finerFor = (size: number): string => {
        const needed = Math.ceil(longest / size);
        return needed <= MAX_SMOOTH_RESOLUTION
          ? `raise \`resolution\` to ${needed} or more, or make it thicker`
          : `make it thicker (a \`resolution\` of ${needed} would draw it, and the finest is ${MAX_SMOOTH_RESOLUTION})`;
      };
      const finer = finerFor(thinnest?.radius ?? Infinity);
      if (thinnest !== undefined)
        this.warn(
          `${where} has ${thin.length === 1 ? "a part" : `${thin.length} parts`} thinner than its grid draws: ${thinnest.called} has a radius of ${readable(thinnest.radius)}, less than a cell (${readable(grid.cell)}), and may be missing or in pieces — ${finer}`,
        );
      if (wall && wall.thick < grid.cell)
        this.warn(
          `${where} has a wall thinner than its grid draws: ${wall.called} is ${readable(wall.thick)} thick, less than a cell (${readable(grid.cell)}), and may be holed or missing — ${finerFor(wall.thick)}`,
        );

      const left = this.maxVertices - this.vertexCount;
      let geometry: THREE.BufferGeometry;
      try {
        geometry = smoothUnionGeometry(
          parts,
          blend,
          grid,
          left,
          keys.length > 1 ? slots : undefined,
        );
      } catch (error) {
        if (!(error instanceof SmoothUnionOverflow)) throw error;
        // Vertices go as the square of the resolution, and as many again are
        // taken to lie in each layer not reached: an estimate, rounded down.
        const fits = Math.floor(
          resolution * Math.sqrt((error.layer + 1) / error.layers) * 0.9,
        );
        throw new ShapeScriptLimitError(
          `${where} exceeds ${this.maxVertices} vertices: at \`resolution\` ${resolution} its surface took the ${Math.max(0, left)} that were left in ${error.layer + 1} of its grid's ${error.layers} layers — ${
            fits >= MIN_SMOOTH_RESOLUTION && left > 0
              ? `lower \`resolution\` to about ${fits}`
              : "draw fewer shapes before it, or lower their `detail`"
          }`,
        );
      }
      if (geometry.getAttribute("position").count === 0) {
        geometry.dispose();
        throw refuse(
          operation === "union"
            ? `has no part its grid can draw: every one is thinner than a cell (${readable(grid.cell)}) and none holds a point of the grid — ${finer}`
            : `has nothing its grid can draw: ${
                operation === "difference"
                  ? `the parts after ${at(parts, 0).called} cut all of it away`
                  : "its parts share no place"
              }, or what is left is thinner than a cell (${readable(grid.cell)})${
                blend > 0
                  ? `, and a \`blend\` (${readable(blend)}) takes more — lower it, raise \`resolution\`,`
                  : " — raise `resolution`"
              } or move the parts`,
        );
      }
      if (shell > 0 && geometry.userData.hollow === 0)
        this.warn(
          `${where} is solid: its \`shell\` (${readable(shell)}) leaves no hollow its grid can draw (a cell is ${readable(grid.cell)}) — lower \`shell\`, or take the line out`,
        );
      if (!own) return this.finishMesh(geometry, node);
      // The block's material was read once, before its parts: the mesh is
      // made of the states, and of the slots that have a triangle (a part
      // inside another has none). One slot is one material and no group.
      const drawn = (geometry.userData.slots as number[] | undefined) ?? [0];
      Reflect.deleteProperty(geometry.userData, "slots");
      const materials = drawn.map((slot) =>
        this.createMaterial({ properties: {} }, at(states, slot)),
      );
      let mesh: THREE.Mesh | undefined;
      try {
        mesh = this.makeMesh(
          geometry,
          materials.length === 1 ? at(materials, 0) : materials,
        );
        this.applyExplicitTransforms(mesh, node.properties, true);
        this.applyCurrentTransform(mesh);
        return mesh;
      } catch (error) {
        if (mesh) disposeObject3D(mesh);
        throw error;
      }
    });
  }

  /** A `smoothUnion`'s parts as written, in order, each with what an error
   *  calls it, and its own material where its line has one: `base` (the
   *  block's) with the line's options over it. */
  private smoothParts(
    node: SmoothUnionNode,
    refuse: (why: string) => Error,
    base?: MaterialState,
  ): (SmoothPart & { called: string; material?: MaterialState })[] {
    const own =
      node.properties.radius === undefined
        ? undefined
        : this.evaluateNumber(node.properties.radius);
    const parts: (SmoothPart & {
      called: string;
      material?: MaterialState;
    })[] = [];
    const operation = node.operation ?? "union";
    const most =
      operation === "intersection"
        ? MAX_SMOOTH_INTERSECTION_PARTS
        : MAX_SMOOTH_PARTS;
    const run = (command: SmoothUnionCommand): void => {
      if (++this.pathCommandCount > this.maxLoopIterations)
        throw new ShapeScriptLimitError(
          `Mulmo3DScript smoothUnion exceeds ${this.maxLoopIterations} commands`,
        );
      switch (command.type) {
        case "define":
          this.handleDefine(command);
          break;
        case "for":
          this.symbols.pushScope();
          try {
            for (const value of this.iterations(command.iterable)) {
              this.symbols.set(command.variable, value);
              for (const each of command.commands) run(each);
            }
          } finally {
            this.symbols.popScope();
          }
          break;
        case "ball":
        case "capsule": {
          const ordinal = parts.length + 1;
          const called = `part ${ordinal} (${command.line === undefined ? "" : `line ${command.line}, `}a \`${command.type}\`)`;
          if (ordinal > most)
            throw refuse(
              operation === "intersection"
                ? `has more than ${most} parts, the most a smooth intersection takes (it measures every two of them against each other) — draw it as several, joined by an \`intersection\``
                : operation === "difference"
                  ? // Not "joined by a union": a union of the pieces would
                    // fill one piece's cuts back in with another.
                    `has more than ${most} parts, the most a smooth difference takes — use fewer cuts, or cut in batches: this block with at most ${most - 1} cuts first in a \`difference\`, then the other cuts after it as a \`smoothUnion\` (their rims are not rounded by this block's \`blend\`)`
                  : `has more than ${most} parts, the most a smooth union takes — draw it as several, joined by a \`union\``,
            );
          // Each expression once, in order: `ball rnd 0 0` draws one number.
          const numbers: unknown[] = command.coordinates
            .map((coordinate) => this.evaluator.evaluate(coordinate))
            .flatMap((value) => (Array.isArray(value) ? value : [value]));
          const finite = numbers.every(
            (number) => typeof number === "number" && Number.isFinite(number),
          );
          if (command.type === "ball" && (!finite || numbers.length > 3))
            throw refuse(
              `needs up to three finite numbers for the centre of ${called} — \`ball x y z radius r\``,
            );
          if (command.type === "capsule" && (!finite || numbers.length !== 6))
            throw refuse(
              `needs six finite numbers (or two vectors) for the two ends of ${called}, and has ${numbers.length} — \`capsule x y z x y z radius r\``,
            );
          const radius =
            command.radius === undefined
              ? own
              : this.evaluateNumber(command.radius);
          if (radius === undefined)
            throw refuse(
              `has no radius for ${called} — write \`radius r\` at the end of its line, or give the block a \`radius\` line for the parts that name none`,
            );
          if (!Number.isFinite(radius) || radius <= 0)
            throw refuse(
              `has a \`radius\` of ${radius} at ${called} — a radius is more than 0`,
            );
          const [x = 0, y = 0, z = 0, ...end] = numbers as number[];
          const material =
            command.material && base
              ? { material: this.materialFor(command.material, base) }
              : {};
          parts.push(
            command.type === "ball"
              ? { kind: "ball", centre: [x, y, z], radius, called, ...material }
              : {
                  kind: "capsule",
                  from: [x, y, z],
                  to: end as SmoothVector,
                  radius,
                  called,
                  ...material,
                },
          );
          break;
        }
      }
    };
    this.symbols.pushScope();
    try {
      for (const command of node.commands) run(command);
    } finally {
      this.symbols.popScope();
    }
    return parts;
  }

  private convertHull(node: HullNode): THREE.Object3D {
    return this.buildFromChildren(node, (meshes) => {
      const points: THREE.Vector3[] = [];
      for (const mesh of meshes) {
        const position = mesh.geometry.getAttribute("position");
        for (let i = 0; i < position.count; i++)
          points.push(
            new THREE.Vector3()
              .fromBufferAttribute(position, i)
              .applyMatrix4(mesh.matrixWorld),
          );
      }
      if (points.length < 4)
        throw new Error("Hull requires at least four non-coplanar points");
      this.chargeEstimate(points.length * 6);
      const geometry = new ConvexGeometry(points);
      if (!geometry.getAttribute("position").count) {
        geometry.dispose();
        throw new Error("Hull points must enclose a volume");
      }
      // CSG consumes UVs even on an untextured hull.
      geometry.setAttribute(
        "uv",
        new THREE.Float32BufferAttribute(
          new Float32Array(geometry.getAttribute("position").count * 2),
          2,
        ),
      );
      return geometry;
    });
  }

  // Helper methods

  private evaluateNumber(value: number | Expression | undefined): number {
    if (value === undefined) return 0;
    if (typeof value === "number") return value;
    const result = this.evaluator.evaluateToNumber(value);
    if (!Number.isFinite(result)) throw new Error("Expected a finite number");
    return result;
  }

  /** A `position`: one value is X alone (`position 1` is `1 0 0`, as
   *  upstream and as `translate` here), the rest are padded with zeros. */
  private evaluateVector3(value: Vector3 | Expression | undefined): Vector3 {
    if (value === undefined) return [0, 0, 0];
    if (Array.isArray(value) && typeof value[0] === "number") {
      return value as Vector3;
    }
    const result = this.evaluateTranslateVector(value as Expression);
    if (!result.every(Number.isFinite))
      throw new Error("Expected finite vector components");
    return result;
  }

  /** A `size`: one value is uniform, two are `x y x` (a cylinder's diameter
   *  and height), three are as given — Euclid's `Vector(size:)`. */
  private evaluateSize(value: Vector3 | Expression | undefined): Vector3 {
    if (value === undefined) return [1, 1, 1];
    const raw: Value =
      Array.isArray(value) && typeof value[0] === "number"
        ? (value as number[])
        : this.evaluator.evaluate(value as Expression);
    const components = (Array.isArray(raw) ? raw : [raw]).map((component) => {
      if (typeof component !== "number" || !Number.isFinite(component))
        throw new Error("Expected finite size components");
      return component;
    });
    const [x = 1, y = x, z = x] = components;
    return [x, y, z];
  }

  private evaluateRGBA(value: Color | Expression): RGBA {
    return this.requireFiniteColor(this.evaluator.evaluateToRGBA(value));
  }

  private evaluateTranslateVector(value: Expression): Vector3 {
    const result = this.evaluator.evaluate(value);

    if (typeof result === "number") {
      return [result, 0, 0];
    }

    if (Array.isArray(result)) {
      const x =
        result.length > 0 && typeof result[0] === "number" ? result[0] : 0;
      const y =
        result.length > 1 && typeof result[1] === "number" ? result[1] : 0;
      const z =
        result.length > 2 && typeof result[2] === "number" ? result[2] : 0;
      return [x, y, z];
    }

    return [0, 0, 0];
  }

  /** Colour channels get the same treatment as sizes and translations.
   *  `new THREE.Color(Infinity, …)` throws nothing — it serialises as
   *  `[null, null, null]`, so validation reported success and the browser was
   *  handed a material it cannot draw. */
  private requireFiniteColor<T extends readonly number[]>(channels: T): T {
    if (!channels.every(Number.isFinite))
      throw new Error("Expected finite color channels");
    return channels;
  }
}

/** The keys a custom block call places or colours with, rather than passing
 *  to the block as option values. */
/** The statements that put an object in the scene, and so count against
 *  `maxNodes`. A builder is one object however many operands it merges; each
 *  operand is charged on its own as it is visited, as is each node collected
 *  by `mesh { }` — the geometry exists until the merge, so the work is real.
 *  `customShape` and `group` are containers whose contents are charged, a
 *  shape VALUE placed by name is charged in `placeValue`, and everything else
 *  is state. */
const GEOMETRY_NODE_TYPES: ReadonlySet<SceneNode["type"]> = new Set<
  SceneNode["type"]
>([
  "shape",
  "csg",
  "extrude",
  "loft",
  "lathe",
  "fill",
  "hull",
  "minkowski",
  "bevel",
  "tube",
  "smoothUnion",
  "subdivision",
  "parametric",
  "deform",
  "modifier",
  "scatter",
  "animate",
  "skeleton",
  "rig",
  "bone",
  "attach",
  "skinned",
  "physics",
  "body",
  "text",
  "vrm",
  "mesh",
  "built",
  "path",
]);

/** The statements whose result is geometry built there and never written
 *  again (`shareBuilt`): not a container, whose contents were each seen, nor
 *  what a pose moves the vertices of (a `cloth`, grass, a skin). A value is
 *  seen where it is placed (`placeValue`). */
const BUILT_NODE_TYPES: ReadonlySet<SceneNode["type"]> = new Set<
  SceneNode["type"]
>([
  "shape",
  "csg",
  "extrude",
  "loft",
  "lathe",
  "fill",
  "hull",
  "minkowski",
  "bevel",
  "tube",
  "smoothUnion",
  "subdivision",
  "parametric",
  "deform",
  "modifier",
  "scatter",
  "text",
  "mesh",
  "built",
]);

/** " (line 12)" in an error, or nothing for a tree not parsed from source. */
const lineOf = (line: number | undefined): string =>
  line === undefined ? "" : ` (line ${line})`;

/** A rig's motion with the bones named moving too: each at rest at every time
 *  of it, where the motion says nothing of it (and at time 0 alone for a rig
 *  with no motion, which is no motion still). */
function bonesAtRest(
  moved: Pick<BakedClip, "times" | "motions"> | undefined,
  names: readonly string[],
): Pick<BakedClip, "times" | "motions"> {
  const times = moved?.times ?? [0];
  const motions = new Map(moved?.motions ?? []);
  for (const name of names)
    if (!motions.has(name))
      motions.set(name, { turn: times.flatMap(() => [0, 0, 0, 1]) });
  return { times, motions };
}

/** `nodes`, read from source the script did not write, as of one of the
 *  script's lines: what is said of them then names a line it has. */
function withLine(nodes: SceneNode[], line: number | undefined): SceneNode[] {
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return;
    if ("line" in value) {
      if (line === undefined) delete value.line;
      else value.line = line;
    }
    Object.values(value).forEach(visit);
  };
  visit(nodes);
  return nodes;
}

/** Where `object` stands in `top`, which holds it: by the matrices between,
 *  its own the last of them. */
function placeWithin(
  object: THREE.Object3D | null,
  top: THREE.Object3D,
): THREE.Matrix4 {
  const place = new THREE.Matrix4();
  for (let each = object; each && each !== top; each = each.parent) {
    if (each.matrixAutoUpdate) each.updateMatrix();
    place.premultiply(each.matrix);
  }
  return place;
}

/** Whether the keys of a bone turn it past a half-turn from its rest: the
 *  quaternion of `roll yaw pitch` goes through no turn at all there. */
function turnsPastHalf({ orientation }: PoseTrack): boolean {
  if (!orientation) return false;
  const { times, values } = orientation;
  return times.some(
    (_, key) =>
      orientationQuaternion(
        at(values, key * 3),
        at(values, key * 3 + 1),
        at(values, key * 3 + 2),
      ).w < -1e-9,
  );
}

/** A `bone`, an `attach` or an `ik` in an error:its word, its name and its
 *  line. */
const boneLabel = (
  word: "bone" | "attach" | "ik" | "sway",
  name: string | undefined,
  line: number | undefined,
): string =>
  `\`${word}${name === undefined ? "" : ` "${name}"`}\`${lineOf(line)}`;

/** A custom shape whose body invokes itself with no way out would otherwise
 *  overflow the JavaScript stack, which surfaces as a RangeError with no script
 *  context. Same ceiling as the evaluator's for functions. */
const MAX_CUSTOM_SHAPE_DEPTH = 256;

const STANDARD_KEYS: Record<string, true> = {
  position: true,
  orientation: true,
  rotation: true,
  size: true,
  color: true,
  opacity: true,
  material: true,
  metallicity: true,
  finish: true,
  roughness: true,
  glow: true,
  texture: true,
  detail: true,
  smoothing: true,
};

/** Mesh and polygon values, at any depth of tuple. */
function flattenShapeValues(
  values: readonly Value[],
): (MeshValue | PolygonValue)[] {
  const shapes: (MeshValue | PolygonValue)[] = [];
  for (const value of values) {
    if (Array.isArray(value)) shapes.push(...flattenShapeValues(value));
    else if (isShapeValue(value)) shapes.push(value);
  }
  return shapes;
}

/** A shape value, or a tuple of them: what `placeValue` puts in the scene. */
function isShapeLikeValue(value: Value): boolean {
  return (
    isShapeValue(value) ||
    (Array.isArray(value) && value.length > 0 && value.every(isShapeValue))
  );
}

function isShapeValue(value: Value): value is MeshValue | PolygonValue {
  return (
    isObjectValue(value) && (value.kind === "mesh" || value.kind === "polygon")
  );
}

/** Merge geometries into one non-indexed geometry carrying position, normal,
 *  uv and — when any part has it — colour, so parts from different sources
 *  (a lathe, a polygon list, a CSG result) combine. The inputs are not
 *  touched (each is cloned first), so the caller disposes the ones it owns;
 *  the result is always a new geometry. */
/** A host's face of a font: its name, and ` 700` after it for the bold. */
function faceKey(name: string, weight: number): string {
  return name + (weight === 700 ? " 700" : "");
}

/** `define name(a b) { … }`, among a block's statements. */
function isFunctionDefine(node: SceneNode): node is DefineNode {
  return node.type === "define" && node.params !== undefined;
}

/** The `glow` a mesh is drawn with, for a shape kept as a value: none where
 *  it has none (black is none) or where its materials differ. */
function glowOf(mesh: THREE.Mesh): Point3 | undefined {
  const glows = materialsOf(mesh).map(
    (material) => (material as Partial<THREE.MeshStandardMaterial>).emissive,
  );
  const first = glows[0];
  if (!first?.isColor || (first.r === 0 && first.g === 0 && first.b === 0))
    return undefined;
  return glows.every((each) => each?.isColor === true && each.equals(first))
    ? [first.r, first.g, first.b]
    : undefined;
}

/** Tells one `glow` from another, and from none. */
function glowKey(glow: Point3 | undefined): string {
  return glow?.join(" ") ?? "";
}

/** A mesh's geometry with the colour its material was given baked in as
 *  vertex colours, so the shape keeps it once it is only a value. A mesh
 *  drawn in the default colour stays uncoloured and takes the colour in force
 *  wherever it is placed. */
function coloredClone(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = mesh.geometry.clone();
  const color = uniformColorOf(mesh);
  if (color && !geometry.hasAttribute("color")) {
    const count = geometry.getAttribute("position").count;
    geometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        new Float32Array(count * 3).map((_, i) => at(color, i % 3)),
        3,
      ),
    );
  }
  return geometry;
}

/** The colour a mesh was explicitly given, or the one colour all its vertices
 *  share; nothing for a mesh whose vertices differ, since a result built from
 *  new vertices could not carry those. */
function uniformColorOf(
  mesh: THREE.Mesh,
): [number, number, number] | undefined {
  const material = (
    Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  ) as THREE.MeshStandardMaterial | undefined;
  const color = mesh.geometry.getAttribute("color");
  if (color && color.count > 0) {
    const first: [number, number, number] = [
      color.getX(0),
      color.getY(0),
      color.getZ(0),
    ];
    for (let i = 1; i < color.count; i++) {
      if (
        Math.abs(color.getX(i) - first[0]) > 1e-6 ||
        Math.abs(color.getY(i) - first[1]) > 1e-6 ||
        Math.abs(color.getZ(i) - first[2]) > 1e-6
      )
        return undefined;
    }
    return first;
  }
  if (material?.userData?.colored && material.color)
    return [material.color.r, material.color.g, material.color.b];
  return undefined;
}

function mergeMeshGeometries(
  parts: readonly THREE.BufferGeometry[],
): THREE.BufferGeometry {
  const colored = parts.some((part) => part.hasAttribute("color"));
  const prepared = parts.map((part) => {
    const flat = part.index ? part.toNonIndexed() : part.clone();
    if (!flat.hasAttribute("normal")) flat.computeVertexNormals();
    const count = flat.getAttribute("position").count;
    if (!flat.hasAttribute("uv"))
      flat.setAttribute(
        "uv",
        new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2),
      );
    if (colored && !flat.hasAttribute("color"))
      flat.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(
          new Float32Array(count * 3).fill(0.8),
          3,
        ),
      );
    for (const name of Object.keys(flat.attributes)) {
      if (!["position", "normal", "uv", "color"].includes(name))
        flat.deleteAttribute(name);
    }
    flat.clearGroups();
    return flat;
  });
  const merged =
    prepared.length === 1 ? at(prepared, 0) : mergeGeometries(prepared);
  if (!merged) throw new Error("Could not combine the shapes into one mesh");
  if (prepared.length > 1) prepared.forEach((part) => part.dispose());
  return merged;
}

/** A length in a message: to six significant digits, without the noise a
 *  size that came through a matrix carries. */
function readable(length: number): string {
  return String(Number(length.toPrecision(6)));
}

/** `print` output, one value per space, tuples in parentheses. */
function printable(value: Value): string {
  if (Array.isArray(value))
    return value
      .map((item) =>
        Array.isArray(item) ? `(${printable(item)})` : printable(item),
      )
      .join(" ");
  if (typeof value === "object")
    return value.kind === "range"
      ? `${value.from} to ${value.to} step ${value.step}`
      : `<${value.kind}>`;
  return String(value);
}

// Main export function
export function astToThreeJS(
  nodes: SceneNode[],
  options: ConversionOptions = {},
): THREE.Group {
  const converter = new Converter(options);
  return converter.convert(nodes);
}

function defaultPostprocess(): Postprocess {
  return {
    tone: "aces",
    exposure: 1,
    bloom: 0,
    threshold: 0.8,
    radius: 0.5,
  };
}
