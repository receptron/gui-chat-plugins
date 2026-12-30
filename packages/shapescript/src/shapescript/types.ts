// ShapeScript AST Type Definitions

export type Vector3 = [number, number, number];
export type Color = [number, number, number];

// Expression types
export type Expression =
  | NumberLiteral
  | StringLiteral
  | IdentifierExpr
  | BinaryExpr
  | UnaryExpr
  | FunctionCall
  | MemberAccess
  | SubscriptExpr
  | TupleExpr
  | RangeExpr
  | MaterialExpr
  | ShapeExpr
  | ForExpr
  | IfExpr;

/** A shape used as a value: `define ico icosphere { detail 0 }`. Built by the
 *  converter into a mesh value the script can read members of and place. */
export interface ShapeExpr {
  type: "shape";
  node: SceneNode;
}

/** `for v in iterable { expr }` as a value: the tuple of every iteration's result. */
export interface ForExpr {
  type: "for";
  variable: string;
  iterable: Expression;
  body: Expression;
}

/** `if cond { a } else { b }` as a value. */
export interface IfExpr {
  type: "if";
  condition: Expression;
  then: Expression;
  else?: Expression;
}

export interface NumberLiteral {
  type: "number";
  value: number;
}

export interface StringLiteral {
  type: "string";
  value: string;
}

export interface IdentifierExpr {
  type: "identifier";
  name: string;
}

export interface BinaryExpr {
  type: "binary";
  operator: string; // +, -, *, /, %, =, <>, <, <=, >, >=, and, or
  left: Expression;
  right: Expression;
}

export interface UnaryExpr {
  type: "unary";
  operator: string; // -, not
  operand: Expression;
}

export interface FunctionCall {
  type: "call";
  name: string;
  args: Expression[];
}

export interface MemberAccess {
  type: "member";
  object: Expression;
  member: string;
}

export interface SubscriptExpr {
  type: "subscript";
  object: Expression;
  index: Expression;
}

export interface TupleExpr {
  type: "tuple";
  elements: Expression[];
}

/** `from to to [step s]`, or `existing step s` when `to` is absent — a range
 *  value a `for` loop walks and the `in` operator tests, as upstream. */
export interface RangeExpr {
  type: "range";
  from: Expression;
  to?: Expression;
  step?: Expression;
}

/** `material { color … roughness … }` — a bundle of material properties that
 *  `define` can name and the `material` command re-applies. */
export interface MaterialExpr {
  type: "material";
  properties: MaterialProperties;
}

export interface MaterialProperties {
  stock?: GlslParamsSpec;
  response?: GlslParamsSpec;
  /** Bounded local vertex deformation with its own optional inputs. */
  vertex?: {
    line: number;
    column: number;
    glsl: string;
    params?: GlslParamsSpec;
    maxOffset: Expression;
    duration?: Expression;
  };
  /** Static copies placed on the supporting mesh, in its parent frame. */
  scatter?: ScatterNode;
  finish?: SceneField[];
  color?: Color | Expression;
  opacity?: number | Expression;
  metallicity?: number | Expression;
  roughness?: number | Expression;
  glow?: Color | Expression;
  texture?: Expression;
  grain?: GrainSpec;
  noise?: NoiseSpec;
  refraction?: RefractionSpec;
  toon?: ToonSpec;
  /** `glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { … }"`: one function that
   *  recolours the surface, as `validateGlsl` returned it (the parser keeps
   *  nothing else). Written `vec4 shade(…)`, it also gives in `w` a signed
   *  height in the units of `p`, which the surface is lit by (no opacity, and
   *  displacement is opt-in). Null for `glsl none`, which ends one in force. Not
   *  upstream's: an extension of this package. */
  glsl?: string | null;
  coverageMode?: "blend" | "opaque" | "cutout" | "mask";
  /** Maximum vertex offset in scene units. */
  displacement?: number;
  surfaceStrands?: boolean;
  maxWidth?: number;
  grow?: string;
  segments?: number;
  maxBend?: number;
  shells?: number;
  lod?: readonly [number, number];
  thickness?: number;
  /** `params a b c d`: the four numbers a five-argument `shade` is given. */
  params?: GlslParamsSpec;
}

/** A `params` line: its values as written (four numbers once evaluated),
 *  and where it is, for what is wrong with it. */
export interface GlslParamsSpec {
  value: Expression;
  line: number;
  column: number;
}

/** `toon shade 0.7 0.55 0.6 outline 1 ink 0.1 0.05 0.1 gloss 0.5`, any of
 *  the four and in any order, or `toon none`: cel shading and an ink line.
 *  Not upstream's: an extension of this package. */
export interface ToonSpec {
  none?: true;
  shade?: Expression;
  outline?: Expression;
  ink?: Expression;
  gloss?: Expression;
}

/** `refraction ior 1.5 thickness 0.4 transmission 1`, any of the three and in
 *  any order, or `refraction none`: glass that bends what is behind it. Not
 *  upstream's: an extension of this package. */
export interface RefractionSpec {
  /** `refraction none`: ends a refraction in force. */
  none?: true;
  ior?: Expression;
  thickness?: Expression;
  transmission?: Expression;
}

/** `noise color 0.3 0.2 0.1 scale 2 seed 3 bump 0.5`, any of the four and in
 *  any order, or `noise none`: a solid noise that blends the shape's colour
 *  towards another and shades the surface as if dented. Not upstream's: an
 *  extension of this package. */
export interface NoiseSpec {
  /** `noise none`: ends a noise in force. */
  none?: true;
  /** The colour blended towards; the shape's own (no blend) when absent. */
  color?: Expression;
  /** How large the pattern is drawn: 1 when absent. */
  scale?: Expression;
  /** Which noise: 0 when absent. Not the script's `seed`. */
  seed?: Expression;
  /** How deep the dents seem: 0 (none) when absent. */
  bump?: Expression;
  /** `pattern cells`: the edges between seeded cells in place of patches. */
  pattern?: "cells";
}

/** `grain x`, `grain y scale 0.5 seed 3` or `grain none`: wood grain drawn
 *  over the colour, running along an axis of the shape's own. Not upstream's:
 *  an extension of this package. */
export interface GrainSpec {
  /** The axis the grain runs along; `none` ends a grain in force. */
  axis: AxisName | "none";
  /** How large the pattern is drawn: 1 when absent. */
  scale?: Expression;
  /** Which piece of wood: 0 when absent. Not the script's `seed`. */
  seed?: Expression;
}

export type SceneNode =
  | ShapeNode
  | CSGNode
  | BlockNode
  | ForLoopNode
  | IfNode
  | SwitchNode
  | DefineNode
  | ExtrudeNode
  | LoftNode
  | LatheNode
  | FillNode
  | HullNode
  | MinkowskiNode
  | BevelNode
  | TubeNode
  | SmoothUnionNode
  | SubdivisionNode
  | ParametricNode
  | DeformNode
  | ModifierNode
  | ScatterNode
  | AnimateNode
  | SkeletonNode
  | BoneNode
  | AttachNode
  | IkNode
  | SwayNode
  | RigNode
  | SkinnedNode
  | SkinLineNode
  | PhysicsNode
  | PhysicsBodyNode
  | SwarmNode
  | JingleNode
  | { type: "sound"; line: number; name: string; fields: SceneField[] }
  | FormationNode
  | {
      type: "nature";
      effectInstance?: ParticlesLine[];
      effectPhase?: EffectWindow;
      kind: import("./nature").NatureKind | "volume";
      surface?: SceneNode[];
      boundary?: Expression[];
      line: number;
      fields: SceneField[];
    }
  | { type: "terrain"; line: number; fields: SceneField[] }
  | { type: "overlay"; line: number; fields: SceneField[] }
  | { type: "irradiance"; line: number; fields: SceneField[] }
  | { type: "postprocess"; line: number; fields: SceneField[] }
  | ParticlesNode
  | DialogueNode
  | TextNode
  | { type: "model"; name: string; properties: ShapeProperties; line: number }
  | VrmNode
  | GroupNode
  | LodNode
  | DetailNode
  | SeedNode
  | PathNode
  | BackgroundNode
  | MaterialNode
  | SmoothingNode
  | PrintNode
  | AssertNode
  | IgnoredNode
  | CameraNode
  | LightNode
  | MeshNode
  | BuiltNode
  | ExpressionStatementNode
  | ColorNode
  | RotateNode
  | OrientationNode
  | TranslateNode
  | ScaleNode
  | CustomShapeNode;

export interface ShapeNode {
  effectInstance?: ParticlesLine[];
  effectPhase?: EffectWindow;
  type: "shape";
  primitive: ShapePrimitive;
  properties: ShapeProperties;
  children?: SceneNode[];
  /** `polygon { point … }`: explicit vertices (3D), with `color` and loops,
   *  making a single face rather than a regular polygon. */
  points?: PathCommand[];
}

/** `vrm "name" { … }`: a VRM model the host loaded, placed as any shape is
 *  (`vrm.ts`). Its materials are its own. */
export interface VrmNode {
  seat?: Expression;
  secondary?: Expression;
  type: "vrm";
  name: string;
  properties: ShapeProperties;
  /** `dance { … }`: as a `rig`'s, danced by the model (`vrmDance.ts`). */
  dance?: RigDanceNode;
  /** `motion "walk.vrma"`: a VRM Animation the host loaded, in place of a
   *  `dance` (`vrmMotion.ts`). */
  motion?: VrmMotionNode;
  /** `layer "talk.vrma" upper …` lines, laid over the `motion`'s upper body
   *  before any `gesture` (`vrmLayer.ts`). */
  layers?: VrmLayerNode[];
  /** `gesture …` lines, laid over the `motion` or `dance` (`vrmGesture.ts`). */
  gestures?: VrmGestureNode[];
  /** `gaze …`: eyes, neck and head turned towards something (`vrmGaze.ts`). */
  gaze?: VrmGazeNode;
  /** `reach left|right …`: an arm brought to something, one line an arm
   *  (`vrmReach.ts`). */
  reach?: VrmReachNode[];
  /** `face { … }`: a `rig`'s, on the model's VRM expressions, without
   *  `hands` (`vrmFace.ts`). */
  face?: RigFaceNode;
  line?: number;
}

/** `gesture wave right start 0.3 duration 2`, or
 *  `gesture bone "head" start 0 duration 2 { key … }`. */
export interface SpeechAnchor {
  phrase: string;
  occurrence: number;
  offset?: Expression;
}
export interface VrmGestureNode {
  anchor?: SpeechAnchor;
  weight?: Expression;
  kind:
    | "wave"
    | "point"
    | "nod"
    | "shake"
    | "bone"
    | "idle"
    | "clap"
    | "present"
    | "explain"
    | "chest"
    | "open"
    | "bow"
    | "shrug"
    | "think"
    | "surprise"
    | "beckon";
  side?: "left" | "right";
  /** The humanoid bone of a `gesture bone`. */
  bone?: string;
  start: Expression;
  duration: Expression;
  blend?: Expression;
  ease?: "linear" | "smooth" | "hold";
  keys: AnimateKey[];
  line?: number;
}

export interface VrmGazeNode {
  anchor?: SpeechAnchor;
  lag?: Expression;
  /** A name of the scene, a point in its coordinates, or the script's camera. */
  target: string | [Expression, Expression, Expression] | { camera: true };
  start?: Expression;
  duration: Expression;
  blend?: Expression;
  weight?: Expression;
  line?: number;
}

export interface VrmReachNode {
  anchor?: SpeechAnchor;
  side: "left" | "right";
  /** A name of the scene, or a point in its coordinates. */
  target: string | [Expression, Expression, Expression];
  start?: Expression;
  duration: Expression;
  blend?: Expression;
  weight?: Expression;
  line?: number;
}

export interface VrmLayerNode {
  name: string;
  mask: "upper" | "arms" | "leftArm" | "rightArm" | "head";
  start: Expression;
  duration: Expression;
  blend?: Expression;
  weight?: Expression;
  speed?: Expression;
  mode?: "override" | "add";
  line?: number;
}

export interface VrmMotionNode {
  transitions?: { name: string; blend: Expression; speed?: Expression }[];
  name: string;
  speed?: Expression;
  repeat?: Expression;
  /** Playback seconds each repeat overlaps the one before (`vrmMotion.ts`). */
  loopBlend?: Expression;
  /** How firmly the standing feet are held, 0 to 1 (`vrmPlant.ts`). */
  plant?: Expression;
  line?: number;
}

/** `mesh { polygon { … } … }` — a mesh assembled from polygon values. */
export interface MeshNode {
  type: "mesh";
  indexed?: {
    vertices: number[][];
    faces: number[][];
    properties: ShapeProperties;
  };
  children: SceneNode[];
}

/** A shape the package makes itself, never written in a script: an `anime`
 *  rig's body, made when it is converted and drawn in the material in force
 *  with what is given here in its place. */
export interface BuiltNode {
  type: "built";
  name?: string;
  geometry: () => import("three").BufferGeometry;
  color?: readonly [number, number, number];
  roughness?: number;
  metallicity?: number;
  /** Cel shading, or null for none. */
  toon?: import("./toon").Toon | null;
  /** Drawn from both sides: cloth that may fold over itself as it swings,
   *  which would otherwise show a hole where its back turns to the view. */
  double?: boolean;
  /** A picture the shape is laid with by its own texture coordinates (an
   *  `animeHead`'s), made when the shape is: drawn as it is, and written to a
   *  GLB. Not drawn for `drawTextures: false`. */
  picture?: () => import("./textures").TextureAsset;
}

/** A bare expression as a statement: a call that returns a shape (`face data`
 *  inside `mesh`), or the value a function body ends with. */
export interface ExpressionStatementNode {
  type: "expression";
  value: Expression;
}

export type ShapePrimitive =
  | "cube"
  | "sphere"
  | "icosphere"
  | "cylinder"
  | "cone"
  | "torus"
  | "circle"
  | "square"
  | "roundrect"
  | "polygon";

/** An `overlay Name` line: the shader named (null for `overlay none`), and
 *  where the line is, for what is wrong with it. */
export interface OverlaySpec {
  previous?: OverlaySpec;
  name: string | null;
  line: number;
  column: number;
}

export interface ShapeProperties extends MaterialProperties {
  weathering?: SceneField[];
  imprints?: (GlslParamsSpec & { wet: boolean })[];
  /** Per-surface wind for the instances of a scattering material. */
  wind?: {
    line: number;
    column: number;
    direction?: Expression[];
    amplitude?: Expression;
    period?: Expression;
    wavelength?: Expression;
    stiffness?: Expression;
    gust?: Expression;
  };
  /** Last overlay on this shape. Follow previous for the layers below.
   *  An explicit overlay none clears the stack. */
  overlay?: OverlaySpec;
  /** surfaceMask up on the shape that wears a layered material. */
  surfaceMask?: { line: number };
  decal?: SceneField[][];
  position?: Vector3 | Expression;
  rotation?: Vector3 | Expression;
  orientation?: Vector3 | Expression; // Alias for rotation
  size?: Vector3 | Expression;
  /** `material name` inside a block: every property of the named bundle. */
  material?: Expression;
  /** Per-shape `detail` / `smoothing`, as upstream allows inside any block. */
  detail?: number | Expression;
  smoothing?: number | Expression;
  name?: Expression;
  sides?: number | Expression;
  /** `roundrect` corner radius, as a proportion of the smaller side. */
  radius?: number | Expression;
  // For cylinder/cone specific properties
  radiusTop?: number | Expression;
  radiusBottom?: number | Expression;
  height?: number | Expression;
  // For torus
  innerRadius?: number | Expression;
  outerRadius?: number | Expression;
}

export interface CSGNode {
  type: "csg";
  operation: "union" | "difference" | "intersection" | "xor" | "stencil";
  children: SceneNode[];
  /** 1-based line of the block's keyword, for the report. Absent in a tree
   *  that was not parsed from source. */
  line?: number;
}

export interface BlockNode {
  type: "block";
  children: SceneNode[];
}

/** `for v in <iterable> { … }`. The iterable is one expression: a range
 *  (`1 to 5 step 2`, or a symbol holding one) or a tuple of values. */
export interface ForLoopNode {
  type: "for";
  variable: string;
  iterable: Expression;
  body: SceneNode[];
}

export interface IfNode {
  type: "if";
  condition: Expression;
  thenBody: SceneNode[];
  elseBody?: SceneNode[];
}

export interface SwitchNode {
  type: "switch";
  value: Expression;
  cases: Array<{
    values: Expression[];
    body: SceneNode[];
  }>;
  defaultCase?: SceneNode[];
}

export interface TransformNode {
  type: "rotate" | "translate" | "scale";
  values: Vector3;
}

export type RuleKind = "scatter" | "motion" | "behavior" | "sound";
export interface DefineNode {
  acting?: true;
  rule?: RuleKind;
  sound?: import("./soundPart").SoundScore;
  part?: "export" | "import";
  /** `define Frost shader { … }` (a part's may say `material`) or `define
   *  Borealis aurora { … }`: a value that reads nothing outside its braces.
   *  A material's is `value`; an aurora's is `fields`. */
  shader?:
    | "material"
    | "aurora"
    | "effect"
    | "particles"
    | "water"
    | "surface"
    | "clouds"
    | "volume";
  fields?: SceneField[];
  /** `define Spray particles glow { … }`, `define Surf water { … }`, `define
   *  Mist clouds { … }`: an effect block's lines (a `particles`' `kind` and
   *  `lines`, the others' `fields`), which the parser puts under those of
   *  each `particles Spray { … }` that names it. It draws nothing itself. */
  kind?: string;
  lines?: ParticlesLine[];
  emitters?: ParticlesNode[];
  fixtures?: Extract<SceneNode, { type: "shape" | "light" | "nature" }>[];
  effectCost?: number;
  /** `export define Tower generator { option … }`: a block like any other,
   *  said to be made from its options (its named inputs, at least one). It is
   *  called as a block is, and is imported as one (`part define Tower { … }`). */
  generator?: true;
  type: "define";
  name: string;
  value?: Expression; // For variable definitions, or a function's result expression
  options?: OptionNode[]; // For custom shape definitions
  body?: SceneNode[]; // For custom shape definitions, or a function's leading `define`s
  /** `define name(a b) { … }` — a function. `body` holds its statements
   *  (defines, or shapes it builds) and `value` the expression it ends with,
   *  if any; a function with no final expression returns what it built. */
  params?: string[];
}

export interface OptionNode {
  type: "option";
  name: string;
  defaultValue: Expression;
}

export interface DetailNode {
  type: "detail";
  value: number | Expression;
}

/** `seed N` — reseeds the `rnd` sequence for the rest of the enclosing block. */
export interface SeedNode {
  type: "seed";
  value: Expression;
}

export interface BackgroundNode {
  type: "background";
  value: Expression; // A colour, or a texture file name (which is not supported)
}

/** A scoped material command: `opacity 0.5`, `metallicity 1`, `roughness 0.2`,
 *  `glow red`, `texture "file.png"` (warned, not rendered) or `material name`. */
export interface MaterialNode {
  type: "material";
  property:
    | "opacity"
    | "metallicity"
    | "roughness"
    | "glow"
    | "texture"
    | "material"
    | "grain"
    | "noise"
    | "refraction"
    | "toon"
    | "glsl"
    | "params";
  value: Expression;
  /** What a `grain` line says (its `value` is unused). */
  grain?: GrainSpec;
  /** What a `noise` line says, likewise. */
  noise?: NoiseSpec;
  /** What a `refraction` line says, likewise. */
  refraction?: RefractionSpec;
  /** What a `toon` line says, likewise. */
  toon?: ToonSpec;
  /** What a `glsl` line says, likewise: the validated function, or null for
   *  `glsl none`. */
  glsl?: string | null;
  /** What a `params` line says, likewise. */
  params?: GlslParamsSpec;
}

/** `smoothing N` — 0 draws every edge sharp (flat shading); anything else smooth. */
export interface SmoothingNode {
  type: "smoothing";
  value: Expression;
}

/** `print a b …` — logged, and returned to the agent with the tool result. */
export interface PrintNode {
  type: "print";
  value: Expression;
}

/** `assert condition` — a failing assertion stops the script. */
export interface AssertNode {
  type: "assert";
  value: Expression;
}

/** `camera { position … orientation … fov … }`: where the viewers look from
 *  when neither the host nor the user says otherwise. It makes no geometry. */
export interface CameraNode {
  type: "camera";
  /** 1-based line of the `camera` keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** In the order written. Every field is kept, so the converter can name
   *  the ones it has no use for. */
  fields: SceneField[];
  /** Why the block's contents could not be read, when they could not: the
   *  block is then skipped with a warning. */
  unread?: string;
}

/** `light { color … position … orientation … spread … penumbra … }`: a light
 *  the viewers draw the model under. It makes no geometry. Read as a
 *  `camera` is, field by field. A `shadow { … }` block is flattened into
 *  fields named `shadow.`, `shadow.center`, `shadow.radius`, `shadow.size`. */
export interface LightNode {
  type: "light";
  effectInstance?: ParticlesLine[];
  effectPhase?: EffectWindow;
  line?: number;
  fields: SceneField[];
  unread?: string;
}

/** `jingle { tempo … start … reverb … musicbox "C5 E5 G5:2" … }`: the music a
 *  model that moves is played with. It makes no geometry. Unlike a `camera`,
 *  one that cannot be read stops the script: no script had one before it was
 *  read. */
export interface JingleNode {
  type: "jingle";
  line?: number;
  fields: SceneField[];
}

/** `formation { at bar 2 "lead" -1 0 0.5 … }`: where each dancer (a `rig`
 *  with a `name`) stands at a time, and how it faces as it goes from one
 *  place to the next. It makes no geometry. */
export interface FormationNode {
  type: "formation";
  line?: number;
  /** `face front|path`: how every dancer faces as it travels. */
  face?: { line: number; value: string };
  marks: FormationMark[];
}

/** `at [bar|beat] t "name" x y z [face front|path]`. */
export interface FormationMark {
  line: number;
  unit?: "beat" | "bar";
  time: Expression;
  name: Expression;
  place: Expression[];
  face?: string;
}

/** `dialogue { speech device; line "lead" at bar 2 "こんにちは" … }`: what
 *  named characters say and when, captions, and the mouth shapes of an
 *  anime rig's face. It makes no geometry. */
export interface DialogueNode {
  type: "dialogue";
  line?: number;
  /** `speech device|none`. */
  speech?: { line: number; value: string };
  /** `duck 0.35`: the music's level while a line is said. */
  duck?: { line: number; value: Expression };
  lines: DialogueLineNode[];
}

/** `line "name" at [bar|beat] t [for s] "text" [reading "かな"]
 *  [vowels "a i u"] [lang ja|en] [audio "base64"]`. */
export interface DialogueLineNode {
  line: number;
  speaker: Expression;
  unit?: "beat" | "bar";
  time: Expression;
  length?: Expression;
  text: Expression;
  reading?: Expression;
  vowels?: Expression;
  lang?: string;
  audio?: Expression;
  /** A speech plan, `yomi "ja /…/"` with `ids` and `steps` for v1 only. */
  yomi?: Expression;
  voice?: Expression;
  ids?: Expression;
  steps?: Expression;
  /** `sound at "name"`: the part of the model its `audio` is heard from. */
  sound?: Expression;
  /** `near 1`, `far 20`: the distances its level falls between. */
  near?: Expression;
  far?: Expression;
  /** `volume 0.5`, or `volume 0 1 2 0.2`: times from its start and levels. */
  volume?: Expression[];
}

/** `particles confetti { … }` or `particles stars { … }`: bursts on the
 *  model's timeline, drawn beside it. It makes no geometry. */
export interface ParticlesNode {
  /** Shared by the emitters of one compound invocation. */
  instance?: ParticlesLine[];
  effectPhase?: EffectWindow;
  type: "particles";
  line?: number;
  kind: string;
  lines: ParticlesLine[];
}

/** A line of a `particles` block: its word (lower case) and the values after
 *  it; a `burst` may be counted in beats or bars. */
export interface ParticlesLine {
  line: number;
  name: string;
  unit?: "beat" | "bar";
  values: Expression[];
}

/** One line of a `camera`, a `light` or a `jingle` block: a name and the
 *  values after it. */
export interface SceneField {
  /** Lower case. */
  name: string;
  value: Expression;
  /** A `key` line of a `camera` or a `light` (`name` is "key", and `value`
   *  its time): what the block is at that time. */
  key?: SceneKey;
}

/** `key 2 position 0 1 5 fov 0.2`, `key bar 4 cut target "lead"`: a
 *  `camera`'s or a `light`'s values at a time, in seconds, or counted in the
 *  jingle's beats or bars from its first beat. */
export interface SceneKey {
  line: number;
  unit?: "beat" | "bar";
  /** Jumped to: what was in force holds until the key's time. */
  cut?: true;
  /** Each word of the key once, with its values. */
  fields: SceneField[];
}

/** Compatibility command. A font can be resolved by the host. */
export interface IgnoredNode {
  type: "ignored";
  /** `font "Name"`, or `font "Name" 700`: the name, then its weight. */
  font?: Expression;
  /** 1-based line of the command; absent in a tree not parsed from source. */
  line?: number;
  command: string;
}

export interface ColorNode {
  type: "color";
  value: Expression; // RGB tuple or single value
}

export interface RotateNode {
  type: "rotate";
  value: Expression; // `roll yaw pitch` in half-turns, or `angle x y z` — relative/cumulative
}

export interface OrientationNode {
  type: "orientation";
  value: Expression; // Absolute rotation (sets orientation directly)
}

export interface TranslateNode {
  type: "translate";
  value: Expression; // Translation vector
}

export interface ScaleNode {
  type: "scale";
  value: Expression; // Scale factor or vector
}

export interface CustomShapeNode {
  type: "customShape";
  name: string; // Name of the custom shape defined elsewhere
  properties: Record<string, unknown>; // Option overrides (e.g., { teeth: 8 })
}

export interface ExtrudeNode {
  type: "extrude";
  path?: PathNode;
  properties: ShapeProperties;
  children?: SceneNode[];
  /** `along <path>`: sweep the children (as sections) along this path. */
  along?: SceneNode;
}

export interface LoftNode {
  type: "loft";
  properties: ShapeProperties;
  children: SceneNode[];
}

export interface LatheNode {
  type: "lathe";
  properties: ShapeProperties;
  children: SceneNode[];
}

export interface FillNode {
  type: "fill";
  properties: ShapeProperties;
  children: SceneNode[];
}

export interface HullNode {
  type: "hull";
  properties: ShapeProperties;
  children: SceneNode[];
}

/** `minkowski { a b … }`: the Minkowski sum of its children, left to right. */
export interface MinkowskiNode {
  type: "minkowski";
  properties: ShapeProperties;
  children: SceneNode[];
}

/** `bevel { radius r … cube { … } }`: the one box its body builds, with its
 *  edges and corners rounded; or the one straight `extrude` of a convex
 *  outline, with the rim of its two ends rounded. Not upstream's: an
 *  extension of this package. */
export interface BevelNode {
  type: "bevel";
  /** 1-based line of the `bevel` keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** The rounding's radius, in the block's own units. */
  radius?: Expression;
  /** Steps a quarter turn is drawn in; from `detail` when absent. */
  segments?: Expression;
  /** `edges x`, `edges y` or `edges z`: of a cube, the four edges that run
   *  along that axis of the cube's own, and no others. Absent (or `edges
   *  all`) for every edge and corner. */
  edges?: AxisName;
  /** `rim +z` or `rim -z`: of an extrude, the rim of the end that faces that
   *  way along the extrusion, and not the other's. Absent (or `rim both`) for
   *  both. */
  rim?: "+z" | "-z";
  /** Everything else in the block, which builds the box or the extrusion. */
  children: SceneNode[];
}

/** `tube { point x y z radius r … }`: a round tube through points in space,
 *  with a radius at each. Not upstream's: an extension of this package. */
export interface TubeNode {
  type: "tube";
  /** 1-based line of the `tube` keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** `smooth` / `smooth n`: a curve through the points, drawn in `steps`
   *  pieces between each two (from `detail` when it names none). Absent for
   *  straight pieces from point to point. */
  smooth?: { steps?: Expression };
  /** The block's own options: placement, material, `detail`, and here
   *  `radius` (of the points that name none) and `sides` (round the tube). */
  properties: ShapeProperties;
  /** The points, and the loops and definitions that make them. */
  commands: TubeCommand[];
}

export type TubeCommand = DefineNode | TubePointCommand | TubeForCommand;

/** `point x [y [z]] [radius r]` inside a tube. */
export interface TubePointCommand {
  type: "point";
  /** 1-based line of the `point`. */
  line?: number;
  /** One to three coordinates (the missing ones are 0), or one expression
   *  that is a vector. */
  coordinates: Expression[];
  radius?: Expression;
}

export interface TubeForCommand {
  type: "for";
  variable: string;
  iterable: Expression;
  commands: TubeCommand[];
}

/** `smoothUnion { blend b; ball x y z radius r; capsule … }`: balls and
 *  capsules joined into one body with a fillet where they meet. Not
 *  upstream's: an extension of this package. */
export interface SmoothUnionNode {
  type: "smoothUnion";
  /** 1-based line of the `smoothUnion` keyword; absent in a tree not parsed
   *  from source. */
  line?: number;
  /** `blend b`: how near two surfaces come before they are filleted. */
  blend?: Expression;
  /** `resolution n`: the cells along the longest side of the parts' box. */
  resolution?: Expression;
  /** `smoothDifference` (the first part, less the rest) or
   *  `smoothIntersection` (what every part holds); a union without. */
  operation?: "difference" | "intersection";
  /** `shell t`: the body hollow, with a wall at least `t` thick. */
  shell?: Expression;
  /** The block's own options: placement, material, and here `radius` (of the
   *  parts that name none). */
  properties: ShapeProperties;
  /** The parts, and the loops and definitions that make them. */
  commands: SmoothUnionCommand[];
}

export type SmoothUnionCommand =
  DefineNode | SmoothPartCommand | SmoothUnionForCommand;

/** `ball x [y [z]] [radius r]` and `capsule x y z x y z [radius r]` inside a
 *  `smoothUnion`. */
export interface SmoothPartCommand {
  type: "ball" | "capsule";
  /** 1-based line of the part. */
  line?: number;
  /** A ball's centre (one to three coordinates, or one vector) or a
   *  capsule's two ends (six coordinates, or two vectors). */
  coordinates: Expression[];
  radius?: Expression;
  /** The part's own material, written after its radius (`… radius r color
   *  1 0 0`, `… material gold`): over the block's, on the part's surface. */
  material?: SmoothPartMaterial;
}

/** What a part's line takes after its radius, each once. */
export type SmoothPartMaterial = Pick<
  ShapeProperties,
  | "color"
  | "opacity"
  | "material"
  | "metallicity"
  | "roughness"
  | "glow"
  | "texture"
>;

export interface SmoothUnionForCommand {
  type: "for";
  variable: string;
  iterable: Expression;
  commands: SmoothUnionCommand[];
}

/** `parametric { range u a b; segments n m; wrap u; point x y z }`: a surface
 *  drawn from a formula of two parameters, `u` and `v`. Not upstream's: an
 *  extension of this package. */
export interface ParametricNode {
  type: "parametric";
  /** 1-based line of the `parametric` keyword; absent in a tree not parsed
   *  from source. */
  line?: number;
  /** `range u a b` and `range v a b`: where each parameter starts and ends.
   *  0 to 1 when absent. */
  rangeU?: [Expression, Expression];
  rangeV?: [Expression, Expression];
  /** `segments n` or `segments n m`: the parts along u and along v. */
  segments?: Expression[];
  /** `wrap u`, `wrap v`, `wrap u v`: the parameters that come back to where
   *  they started. */
  wrap?: { u?: true; v?: true };
  /** The block's `define`s, in order: read at every point, where `u` and
   *  `v` have their values, before `point`. */
  defines: DefineNode[];
  /** `point x y z`: the place of the surface at `u`, `v`. Three expressions,
   *  or one that is a vector. Absent in a block that wrote none. */
  point?: { line?: number; coordinates: Expression[] };
  /** `displace h [scale s] [seed n]`: the surface moved along its own
   *  normals by a seeded noise, from 0 to `h` (a terrain's hills). `scale`
   *  and `seed` are a `noise` line's: 1 and 0 when absent. */
  displace?: {
    line?: number;
    height: Expression;
    scale?: Expression;
    seed?: Expression;
  };
  /** The block's own options: placement, material and `name`. */
  properties: ShapeProperties;
}

/** `subdivision { levels n … loft { … } }`: the one `loft` its body builds,
 *  as a Catmull–Clark surface of the loft's sections. Not upstream's: an
 *  extension of this package. */
export interface SubdivisionNode {
  type: "subdivision";
  /** 1-based line of the `subdivision` keyword; absent in a tree not parsed
   *  from source. */
  line?: number;
  /** `levels n`: how many times the surface is divided. */
  levels?: Expression;
  /** `ends round`: the two ends rounded over. Absent (or `ends flat`) for
   *  flat ends with a sharp rim, as a loft's are. */
  ends?: "round";
  /** The `crease` lines, in order. */
  creases: SubdivisionCreaseCommand[];
  /** Everything else in the block, which builds the loft. */
  children: SceneNode[];
}

/** `crease rail i [j …] [sharpness s]` and `crease section k [l …]
 *  [sharpness s]` inside a `subdivision`. */
export interface SubdivisionCreaseCommand {
  along: "rail" | "section";
  /** 1-based line of the `crease`. */
  line?: number;
  /** Which rails or sections, from 1: numbers, or tuples of them. */
  indices: Expression[];
  /** How many levels it stays sharp; at every level when absent. */
  sharpness?: Expression;
}

/** `bend { angle a … }`, `twist { angle a … }`, `taper { factor f … }`: the
 *  shapes the block builds, deformed along one of its axes; and `lattice {
 *  divisions l m n; move i j k dx dy dz … }`: deformed by the moved control
 *  points of the box round them. Not upstream's: an extension of this
 *  package. */
export interface DeformNode {
  type: "deform";
  kind: "bend" | "twist" | "taper" | "lattice";
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** The axis the shapes are deformed along: `y` when absent. */
  axis?: AxisName;
  /** `bend`: the side the far end curls to. */
  toward?: { axis: AxisName; negative: boolean };
  /** `bend` and `twist`: the whole turn, in half-turns. */
  angle?: Expression;
  /** `taper`: what the far end is scaled by. */
  factor?: Expression;
  /** Parts the shapes are cut in along the axis before they are deformed. */
  segments?: Expression;
  /** `lattice`: the parts its box is divided in, one number or one an axis. */
  divisions?: Expression[];
  /** `lattice`: its `move` lines, in order. */
  moves?: LatticeMoveCommand[];
  /** `position`, `orientation` and `size`, which place the result. */
  properties: ShapeProperties;
  /** Everything else in the block, which builds what is deformed. */
  children: SceneNode[];
}

/** One `move i j k dx dy dz` line of a `lattice`: a control point, numbered
 *  from 1 along each axis, and how far it moves. */
export interface LatticeMoveCommand {
  /** 1-based line of the `move`. */
  line?: number;
  /** The six numbers, or tuples that hold them. */
  values: Expression[];
}

export type AxisName = "x" | "y" | "z";

/** `mirror { axis x … }` and `solidify { thickness t … }`: the shapes the
 *  block builds, reflected in a plane of the block's, or given thickness
 *  where they are open surfaces. Not upstream's: an extension of this
 *  package. */
export interface ModifierNode {
  type: "modifier";
  kind: "mirror" | "solidify";
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** `mirror`: the axis the plane stands across, through the block's
   *  origin: `x` when absent. */
  axis?: AxisName;
  /** `mirror`: the reflection alone, without the shapes it was made of. */
  replace?: true;
  /** `solidify`: how thick the surfaces are made. */
  thickness?: Expression;
  /** `solidify`: where the thickness goes, from -1 (all behind the faces)
   *  to 1 (all in front): 0, half each way, when absent. */
  offset?: Expression;
  /** `position`, `orientation` and `size`, which place the result. */
  properties: ShapeProperties;
  /** Everything else in the block, which builds what is modified. */
  children: SceneNode[];
}

/** One `key t …` line of an `animate`: the time, and what the block's
 *  `position`, `orientation` and `size` are then. Each is the numbers written
 *  after its word. */
export interface AnimateKey {
  visible?: Expression;
  line: number;
  time: Expression;
  position?: Expression[];
  orientation?: Expression[];
  size?: Expression[];
}

/** One number of an `animate`, and the line it was written on. */
export interface AnimateLine {
  line: number;
  value: Expression;
}

/** What follows `position`, `orientation` or `size` on a `motion` line: the
 *  numbers of one, as expressions in which `time` is the block's. */
export interface AnimateFormula {
  line: number;
  values: Expression[];
}

/** `animate { ease smooth; key 0 orientation 0; key 2 orientation 0.25; … }`:
 *  a group whose own placement the keys give at their times, and which
 *  carries whatever it holds, another `animate` included. Not upstream's: an
 *  extension of this package. */
export interface AnimateNode extends AnimateLines {
  type: "animate";
}

/** What an `animate` and a `bone` both take: how the block moves, where it
 *  stands, and what it carries. */
export interface AnimateLines {
  /** Seconds to hold the first pose before playing a referenced motion. */
  motionDelay?: Expression;
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** How it moves between keys: `linear` when absent. */
  ease?: "linear" | "smooth" | "hold";
  keys: AnimateKey[];
  /** `duration d`: how long the block's `motion` formulas run, in seconds. */
  duration?: AnimateLine;
  /** `steps n`: the even parts the formulas are read in. */
  steps?: AnimateLine;
  /** `motion position … orientation … size …`: each as expressions of
   *  `time`, in seconds, read at even steps from 0 to `duration`. Absent in
   *  a block with none, which is every block made before there were any. */
  motion?: Partial<Record<"position" | "orientation" | "size", AnimateFormula>>;
  /** `position`, `orientation` and `size`: where the block stands in what it
   *  has no keys of. */
  properties: ShapeProperties;
  /** Everything else in the block, which builds what it carries. */
  children: SceneNode[];
}

/** `skeleton { duration 4; bone "hips" { … }; attach "hips" { … } }`: bones,
 *  one inside another, and what they carry. Not upstream's: an extension of
 *  this package. */
export interface SkeletonNode {
  type: "skeleton";
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** What its bones have that say none of their own: `ease` of one with
   *  `key` lines, `duration` and `steps` of one with `motion` lines. */
  ease?: AnimateLines["ease"];
  duration?: AnimateLine;
  steps?: AnimateLine;
  /** `position`, `orientation` and `size`, which place the whole of it. */
  properties: ShapeProperties;
  children: SceneNode[];
}

/** `bone "knee" { position 0 -0.5 0; key 0 orientation 0.1; … }`: a joint of
 *  a `skeleton`, and what it carries. Its `position` and `orientation` are
 *  where it rests in the bone around it; its `key` and `motion` lines move
 *  and turn it from there. */
export interface BoneNode extends AnimateLines {
  type: "bone";
  /** The values of its name, written together as one string. */
  name: Expression[];
  /** Of a bone a `rig` makes: its keys, worked out (`rig.ts`), in place of
   *  `key` and `motion` lines. `position` holds `x y z` a time, `turn`
   *  `x y z w`; the times may be shared between bones. */
  baked?: {
    times: readonly number[];
    position?: readonly number[];
    turn: readonly number[];
  };
  /** Likewise how it rests, where it is turned: `x y z w`. */
  restTurn?: readonly [number, number, number, number];
}

/** `attach "hand" { … }`: shapes a bone of the `skeleton` carries, written
 *  outside its block. */
export interface AttachNode {
  type: "attach";
  line?: number;
  name: Expression[];
  children: SceneNode[];
}

/** `ik "foot" { pole 1 0 0; lock 0 1 position 0 0.1 0; … }`: the two bones
 *  above the named one of a `skeleton`, turned so that it is where its lines
 *  say. Worked out once, while the model is built (`ik.ts`). Not upstream's:
 *  an extension of this package. */
export interface IkNode {
  /** Direct biped shorthand with an anatomical pole and optional sole reference. */
  contact?: "reach" | "plant";
  type: "ik";
  line?: number;
  /** The values of the bone's name, written together as one string. */
  name: Expression[];
  /** `pole x y z`: the way the middle joint bends, in the axes of the bone
   *  the limb hangs from. */
  pole?: AnimateFormula;
  /** `lift h`: how high the bone rises on its way from one lock to the
   *  next. */
  lift?: AnimateLine;
  /** How it goes from one place to the next: `smooth` when absent. */
  ease?: "linear" | "smooth";
  /** Its lines in order of time, and the loops and definitions that make
   *  them. */
  commands: IkCommand[];
}

export type IkCommand = DefineNode | IkSpanCommand | IkForCommand;

/** `lock from to [on "bone"] [position x y z] [orientation roll yaw pitch]`,
 *  `key time [on "bone"] position … [orientation …]` or `fk from to`. */
export interface IkSpanCommand {
  type: "lock" | "key" | "fk";
  line: number;
  /** One time for a `key`, two for the others. */
  times: Expression[];
  /** The values of the name of the bone the place is on. */
  on?: Expression[];
  position?: Expression[];
  orientation?: Expression[];
}

export interface IkForCommand {
  type: "for";
  variable: string;
  iterable: Expression;
  commands: IkCommand[];
}

/** `sway "hair 1" { stiffness 30; damping 3; collide "head" radius 0.1 }`:
 *  the named bone and the line of bones below it, each held to the one
 *  above by a spring, swung by how the skeleton moves and by gravity. Worked
 *  out once, while the model is built (`sway.ts`). Not upstream's: an
 *  extension of this package. */
export interface SwayNode {
  type: "sway";
  line?: number;
  /** The values of the first bone's name, written together as one string. */
  name: Expression[];
  /** Its one-value lines, each once. `gravity` may have three. */
  options: Partial<Record<SwayOption, AnimateFormula>>;
  /** Its `collide` lines, and the loops and definitions that make them. */
  commands: SwayCommand[];
}

/** The lines of a `sway` that take values. */
export type SwayOption =
  "stiffness" | "damping" | "mass" | "gravity" | "radius" | "limit";

export type SwayCommand = DefineNode | SwayCollideCommand | SwayForCommand;

/** `collide "head" radius 0.1 [position x y z] [to x y z | to "bone"]`: a
 *  ball about a point of a bone, or (with `to`) a capsule from it to another
 *  point of the bone or to another bone's joint. */
export interface SwayCollideCommand {
  type: "collide";
  line: number;
  /** The values of the bone's name. */
  name: Expression[];
  radius: Expression;
  position?: Expression[];
  /** Three numbers in the bone's axes, or the values of a bone's name. */
  to?: Expression[];
}

export interface SwayForCommand {
  type: "for";
  variable: string;
  iterable: Expression;
  commands: SwayCommand[];
}

/** What a `rig` may be of. */
export type RigKind =
  "humanoid" | "chibi" | "robot" | "quadruped" | "bird" | "anime";

/** The kinds that walk on two legs and have arms. */
export type BipedKind = "humanoid" | "chibi" | "robot" | "anime";

/** The lines of a `rig` that take one value, each once. */
export type RigOptionName =
  | "height"
  | "head"
  | "neck"
  | "body"
  | "legs"
  | "arms"
  | "width"
  | "ears"
  | "tail"
  | "wings"
  | "spread"
  | "accent"
  | "skin"
  | "hair"
  | "eyes"
  /** A `rig anime`'s clothes: `"concert"` (the default) or `"casual"`. */
  | "outfit"
  /** A `rig anime`'s hair length, a factor of its own like a proportion. */
  | "hairLength";

/** The colour lines of a `rig`. */
export const RIG_COLOR_OPTIONS = ["accent", "skin", "hair", "eyes"] as const;

export type RigClipName = "walk" | "run" | "jump";

/** What follows a clip's name on its line. */
export type RigClipOption =
  "repeat" | "speed" | "duration" | "stride" | "around";

/** The lines of a `dance` that take one value. */
export type RigDanceOption = "tempo" | "meter" | "blend";
/** What follows a move's name on its line, besides `left`, `right` and
 *  `with`. */
export type RigDanceMoveOption =
  "beats" | "bars" | "turns" | "stride" | "blend";

/** `dance { tempo 132; tap bars 2; spin beats 4 left with wave right }` in a
 *  `rig`: its own lines, and a move a line. */
export interface RigDanceNode {
  line: number;
  options: Partial<Record<RigDanceOption, AnimateLine>>;
  moves: {
    line: number;
    /** One of `DANCE_MOVES` (`dance.ts`). */
    name: string;
    options: Partial<Record<RigDanceMoveOption, Expression>>;
    side?: "left" | "right";
    /** `with wave right`: one of `DANCE_GESTURES`, and a side or `both`. */
    gesture?: { name: string; side?: "left" | "right" | "both" };
  }[];
}

/** `rig quadruped { height 1; legs 0.8; clip walk repeat 6; attach "head" { … }
 *  }`: a `skeleton` ready made, with its shapes and a motion (`rig.ts`). Its
 *  own statements are a skeleton's. Not upstream's: an extension of this
 *  package. */
export interface RigNode {
  life?: Partial<
    Record<
      | "seed"
      | "breathing"
      | "blink"
      | "eyeMotion"
      | "weightShift"
      | "secondaryMotion",
      AnimateLine
    >
  >;
  type: "rig";
  line?: number;
  kind: RigKind;
  options: Partial<Record<RigOptionName, AnimateLine>>;
  /** `clip walk repeat 6 speed 1.2`. */
  clip?: {
    line: number;
    name: RigClipName;
    options: Partial<Record<RigClipOption, Expression>>;
  };
  /** `dance { … }`: moves one after another on the beat, in place of a
   *  `clip` (`dance.ts`). */
  dance?: RigDanceNode;
  /** `face { … }`: an `anime` rig's blinks, expressions, mouth and hands
   *  over time (`anime.ts`). */
  face?: RigFaceNode;
  /** `gaze camera duration 5`: an `anime` rig's head, neck and drawn irises
   *  turned towards something, as a `vrm`'s are (`animeGaze.ts`). */
  gaze?: VrmGazeNode;
  /** `animeHead { … }`: an `anime` rig's own head, features and pictures
   *  (`animeHead.ts`). */
  head?: RigHeadNode;
  /** `bare`: without the rig's own shapes, all of them or (`bare "head"`)
   *  those of the bones named. */
  bare?: { line: number; names: Expression[] };
  /** `position`, `orientation` and `size`, which place the whole of it. */
  properties: ShapeProperties;
  children: SceneNode[];
}

/** `animeHead { width 1.1 / profile 0 0.2 0.5 0.34 1 0 / eyes x 0.16 size 1.1 /
 *  front "front.png" crop 0.1 0 0.9 1 }` (one line each) in an `anime` rig: a line each, its
 *  words and values as they were written. What they mean is `animeHead.ts`'s
 *  to say. */
export interface RigHeadNode {
  line: number;
  lines: {
    line: number;
    name: string;
    /** A bare word, or a value (a number, or a quoted name). */
    args: ({ word: string } | { value: Expression })[];
  }[];
}

/** `face { blink every 3; key bar 2 expression happy mouth a; key beat 9 wink
 *  left; key bar 3 hands peace right }` in an `anime` rig. Its words are read
 *  here alone, as a `dance`'s are. */
export interface RigFaceNode {
  line: number;
  /** `blink none`, or `blink every S` (seconds between blinks, about). */
  blink?: { line: number; none?: true; every?: Expression };
  keys: RigFaceKey[];
}

/** `key T [expression NAME] [mouth VOWEL] [wink left|right] [blink] [hands
 *  GESTURE [left|right|both]]`, its time in seconds or `bar`s or `beat`s. */
export interface RigFaceKey {
  line: number;
  unit?: "beat" | "bar";
  time: Expression;
  expression?: string;
  /** How much of the expression, 0 to 1 (1 if not said). */
  expressionWeight?: Expression;
  mouth?: string;
  /** A `vrm`'s alone: how far the mouth opens, 0 to 1 (1 if not said). */
  mouthWeight?: Expression;
  wink?: "left" | "right";
  blink?: true;
  hands?: { gesture: string; side?: "left" | "right" | "both" };
}

/** `skinned { blend 0.2; tube { … } }` in a `skeleton`: the shapes its block
 *  builds, as they are while the bones rest, bent over the bones. Its
 *  `bones`, `blend` and `weight` lines are among its statements, so loops and
 *  conditions may make them. Not upstream's: an extension of this package. */
export interface SkinnedNode {
  type: "skinned";
  line?: number;
  children: SceneNode[];
}

/** One line of a `skinned` that says how it follows the bones:
 *  `bones "a" "b"` (only these), `blend 0.2` or `blend "knee" 0.2` (half the
 *  length of the band a joint bends over), and `weight "hand" position x y z
 *  radius r [amount a]` (what is there follows that bone). */
export interface SkinLineNode {
  type: "skinLine";
  kind: "bones" | "blend" | "weight";
  line: number;
  /** The names after `bones`, one a value; or the values of the one name of a
   *  `blend` or a `weight`, written together: none for every joint's `blend`. */
  name: Expression[];
  value?: Expression;
  position?: Expression[];
  radius?: Expression;
  amount?: Expression;
}

/** `physics { duration 6; gravity 0 -9.8 0; ball { … }; box { … }; … }`: a
 *  group in which every `ball` falls, rolls and bounces among the boxes that
 *  stand still. Worked out once, while the model is built. Not upstream's:
 *  an extension of this package. */
export interface PhysicsNode {
  /** Seconds on the model clock before the bodies start moving. */
  start?: AnimateLine;
  type: "physics";
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** How long it runs, in seconds. */
  duration?: AnimateLine;
  /** `x y z`, or one number for how much downward. */
  gravity?: AnimateLine;
  /** What a body has that says none of its own. */
  friction?: AnimateLine;
  restitution?: AnimateLine;
  /** Everything else in the block: its bodies, and shapes that only stand
   *  there. */
  children: SceneNode[];
}

/** `swarm Shoal { model Sardine; count 500; seed 42; spawn box(4 4 4);
 *  duration 8; behavior Boids; perception 1.2; spacing .35; separation 4;
 *  alignment 1.2; cohesion .8; tail "tail" }`, each line on its own: many of
 *  one model, each steered by what it sees near it (`swarm.ts`). A statement
 *  of the script itself only. Not upstream's: an extension of this package. */
export interface SwarmNode {
  type: "swarm";
  line: number;
  /** What it is called. */
  name: string;
  /** The block of the script each one is drawn as, built once. */
  model?: { line: number; name: string };
  /** `Boids`, the one there is. */
  behavior?: { line: number; name: string };
  /** `box(x y z)`: the widths of the box they start in. */
  spawn?: { line: number; size: Expression[] };
  count?: AnimateLine;
  seed?: AnimateLine;
  /** Seconds it runs, on the scene's clock. */
  duration?: AnimateLine;
  perception?: AnimateLine;
  spacing?: AnimateLine;
  separation?: AnimateLine;
  alignment?: AnimateLine;
  cohesion?: AnimateLine;
  colliders?: { line: number; args: Expression[] }[];
  steer?: {
    line: number;
    mode: "guide" | "flee" | "avoid";
    source?: string;
    args: Expression[];
  }[];
  /** The name of the part of the model that beats. */
  tail?: AnimateLine;
}

/** `ball { radius 0.2; position …; velocity …; … }` or
 *  `box { size …; position …; … }`, of a `physics` block. */
export interface PhysicsBodyNode {
  type: "body";
  kind: "ball" | "box";
  line?: number;
  name?: AnimateLine;
  radius?: AnimateLine;
  velocity?: AnimateLine;
  mass?: AnimateLine;
  angularvelocity?: AnimateLine;
  hinge?: AnimateLine;
  pivot?: AnimateLine;
  motor?: AnimateLine;
  spring?: AnimateLine;
  anchor?: AnimateLine;
  friction?: AnimateLine;
  restitution?: AnimateLine;
  /** `sound marimba "C5" 0.8`: what it plays each time it is struck. The
   *  instrument is the first of the values, a string. */
  sound?: AnimateLine;
  /** `position` and `orientation`, and a box's `size`. */
  properties: ShapeProperties;
  /** What it is drawn as, about its own centre. With no shape in it, it is
   *  drawn as what it is. */
  children: SceneNode[];
}

/** `scatter { count n; seed s; align; size a b; turn t; surface { … }; … }`:
 *  copies of the shapes the block builds, placed over the triangles of the
 *  shapes its `surface` builds, each triangle by its share of the area. Not
 *  upstream's: an extension of this package. */
export interface ScatterNode {
  type: "scatter";
  /** 1-based line of the block's keyword; absent in a tree not parsed from
   *  source. */
  line?: number;
  /** How many copies. */
  count?: Expression;
  /** Candidates per unit of surface area before masks and thinning. */
  density?: Expression;
  accept?: Expression;
  /** Boolean, evaluated at each candidate before thinning. */
  exclude?: Expression;
  /** Greedy 3D thinning after field masks, without resampling. */
  minSpacing?: Expression;
  scaleBy?: Expression;
  spacing?: Expression;
  slope?: Expression;
  altitude?: [Expression, Expression];
  /** Where the scatter's own generator starts: 0 when absent. Not the
   *  script's `seed`. */
  seed?: Expression;
  /** A copy's up (+Y) turned to the surface's normal where it stands. */
  align?: true;
  /** What a copy is scaled by: one number, or the least and the most. */
  size?: Expression[];
  /** The most a copy is turned about its own up, either way, in half-turns. */
  turn?: Expression;
  /** `surface { … }`: the shapes scattered over, which are not drawn. */
  surface?: { line?: number; children: SceneNode[] };
  /** `position` and `orientation`, which place the result. */
  properties: ShapeProperties;
  /** Everything else in the block, which builds what is copied. */
  children: SceneNode[];
}

/** `text "Hello"` / `text { size 0.5 … "Hello" }`: glyph outlines laid out
 *  from the origin — the left margin at x = 0, the first baseline at y = 0. */
export interface TextNode {
  type: "text";
  /** One expression per line of text; a tuple's values are interpolated. */
  lines: Expression[];
  properties: ShapeProperties;
  /** `wrapwidth`: wrap lines to this width in world units. */
  wrapWidth?: Expression;
  /** `linespacing`: extra distance between lines, in world units. */
  lineSpacing?: Expression;
  weight?: Expression;
  depth?: Expression;
  bevel?: Expression;
  /** `font "Name"`, or `font "Name" 700`: the name, then its weight. */
  font?: Expression;
  /** 1-based line of the block's `font` line. */
  fontLine?: number;
}

export interface LodNode {
  impostor?: Partial<
    Record<"pixels" | "resolution" | "views" | "atlas", Expression>
  >;
  pixels?: boolean;
  type: "lod";
  line: number;
  children: GroupNode[];
  distances: Expression[];
}

export interface GroupNode {
  type: "group";
  children: SceneNode[];
}

export interface PathNode {
  type: "path";
  commands: PathCommand[];
  /** `position` / `orientation` / `size` given inside the path block — the
   *  standard transform options upstream allows on a path, which is how a
   *  `loft` section is placed in 3D without a wrapping `fill`. */
  properties?: ShapeProperties;
}

export type PathCommand =
  | DefineNode
  | PointCommand
  | CurveCommand
  | ArcCommand
  | RotateCommand
  | TranslateCommand
  | ScaleCommand
  | DetailPathCommand
  | ColorPathCommand
  | ForLoopPathCommand;

/** `color …` inside a path or polygon block: the colour of the points that follow. */
export interface ColorPathCommand {
  type: "color";
  value: Expression;
}

export interface PointCommand {
  type: "point";
  x: number | Expression;
  y: number | Expression;
  /** A third coordinate is accepted for upstream compatibility; paths here are
   *  planar, so it must be zero. */
  z?: Expression;
}

/** `arc { angle A [position] [orientation] [size] }` inside a path: a circular
 *  arc of `angle` half-turns, clockwise from +Y, radius `size / 2` (default
 *  0.5), sampled at the current detail. */
export interface ArcCommand {
  type: "arc";
  angle?: Expression;
  position?: Expression;
  orientation?: Expression;
  size?: Expression;
}

/** A quadratic Bézier CONTROL point. The curve passes through the neighbouring
 *  `point`s, not through this one; two `curve`s in a row get an implicit
 *  on-curve midpoint between them, as upstream does. */
export interface CurveCommand {
  type: "curve";
  x: number | Expression;
  y: number | Expression;
  z?: Expression;
}

export interface RotateCommand {
  type: "rotate";
  angle: number | Expression; // half-turns: 0.5 = 90°, positive = clockwise
}

export interface TranslateCommand {
  type: "translate";
  x: number | Expression;
  y: number | Expression;
}

/** `scale x [y]` inside a path. `y` absent means uniform: the one expression
 *  is evaluated once and reused, so `scale rnd` cannot draw two values. */
export interface ScaleCommand {
  type: "scale";
  x: number | Expression;
  y?: number | Expression;
}

export interface DetailPathCommand {
  type: "detail";
  value: number | Expression;
}

export interface ForLoopPathCommand {
  type: "for";
  variable: string;
  iterable: Expression;
  commands: PathCommand[];
}

// Token types for the lexer
export enum TokenType {
  // Primitives
  CUBE = "CUBE",
  SPHERE = "SPHERE",
  ICOSPHERE = "ICOSPHERE",
  ROUNDRECT = "ROUNDRECT",
  CYLINDER = "CYLINDER",
  CONE = "CONE",
  TORUS = "TORUS",
  CIRCLE = "CIRCLE",
  SQUARE = "SQUARE",
  POLYGON = "POLYGON",

  // Builders
  EXTRUDE = "EXTRUDE",
  LOFT = "LOFT",
  LATHE = "LATHE",
  FILL = "FILL",
  HULL = "HULL",
  MINKOWSKI = "MINKOWSKI",
  TEXT = "TEXT",
  GROUP = "GROUP",
  MESH = "MESH",
  PATH = "PATH",
  POINT = "POINT",
  CURVE = "CURVE",
  ARC = "ARC",
  DETAIL = "DETAIL",
  SMOOTHING = "SMOOTHING",
  SEED = "SEED",
  BACKGROUND = "BACKGROUND",
  TEXTURE = "TEXTURE",
  MATERIAL = "MATERIAL",
  METALLICITY = "METALLICITY",
  ROUGHNESS = "ROUGHNESS",
  GLOW = "GLOW",
  PRINT = "PRINT",
  ASSERT = "ASSERT",

  // CSG Operations
  UNION = "UNION",
  DIFFERENCE = "DIFFERENCE",
  INTERSECTION = "INTERSECTION",
  XOR = "XOR",
  STENCIL = "STENCIL",

  // Control Flow
  FOR = "FOR",
  IN = "IN",
  TO = "TO",
  STEP = "STEP",
  IF = "IF",
  ELSE = "ELSE",
  SWITCH = "SWITCH",
  CASE = "CASE",
  DEFINE = "DEFINE",
  OPTION = "OPTION",

  // Properties
  POSITION = "POSITION",
  ROTATION = "ROTATION",
  ORIENTATION = "ORIENTATION",
  SIZE = "SIZE",
  COLOR = "COLOR",
  OPACITY = "OPACITY",
  ROTATE = "ROTATE",
  TRANSLATE = "TRANSLATE",
  SCALE = "SCALE",

  // Literals
  NUMBER = "NUMBER",
  IDENTIFIER = "IDENTIFIER",
  STRING = "STRING",
  /** `#RGB`, `#RGBA`, `#RRGGBB` or `#RRGGBBAA`; the value is the digits. */
  HEXCOLOR = "HEXCOLOR",

  // Operators
  PLUS = "PLUS",
  MINUS = "MINUS",
  STAR = "STAR",
  DIVIDE = "DIVIDE",
  PERCENT = "PERCENT",
  LPAREN = "LPAREN",
  RPAREN = "RPAREN",
  LBRACKET = "LBRACKET",
  RBRACKET = "RBRACKET",
  DOT = "DOT",
  EQUALS = "EQUALS",
  NOT_EQUALS = "NOT_EQUALS",
  LESS = "LESS",
  LESS_EQUAL = "LESS_EQUAL",
  GREATER = "GREATER",
  GREATER_EQUAL = "GREATER_EQUAL",
  AND = "AND",
  OR = "OR",
  NOT = "NOT",

  // Symbols
  LBRACE = "LBRACE",
  RBRACE = "RBRACE",
  COMMA = "COMMA",
  SLASH = "SLASH",

  // Special
  NEWLINE = "NEWLINE",
  EOF = "EOF",
  COMMENT = "COMMENT",
}

export interface Token {
  type: TokenType;
  value: string | number;
  line: number;
  column: number;
  precedingWhitespace?: boolean; // True if whitespace came before this token
}

export class ParseError extends Error {
  constructor(
    message: string,
    public line?: number,
    public column?: number,
  ) {
    super(
      line !== undefined && column !== undefined
        ? `Parse error at line ${line}, column ${column}: ${message}`
        : `Parse error: ${message}`,
    );
    this.name = "ParseError";
  }
}

/** Cheap declarative settings only. Density and lighting are built by the viewer. */
export type CloudForm =
  | "cumulus"
  | "cumulonimbus"
  | "cirrus"
  | "lenticular"
  | "mammatus"
  | "stratocumulus"
  | "supercell"
  | "sea";
/** Scene seconds, start inclusive and end exclusive. */
export interface EffectWindow {
  start: number;
  end: number;
}
export interface VolumeSpec {
  window?: EffectWindow;
  type: CloudForm | "fog" | "smoke" | "steam";
  quality: "low" | "medium" | "high" | "cinematic";
  position: Vector3;
  size: Vector3;
  wind: Vector3;
  color: Vector3;
  sun: Vector3;
  params: [number, number, number, number];
  seed: number;
  density: number;
  coverage: number;
  erosion: number;
  scattering: number;
  anisotropy: number;
  localLights?: number;
  advection?: number;
  shear: number;
  lift: number;
  swirl: number;
  falloff: number;
  noiseScale: number;
  duration: number;
  glsl?: string;
}
