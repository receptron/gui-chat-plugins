import { parseSoundScore } from "./soundPart";
import { validateRule } from "./rule";
import { decodeGeometry } from "./binaryGeometry";
import {
  Token,
  TokenType,
  SceneNode,
  ShapeNode,
  CSGNode,
  ForLoopNode,
  IfNode,
  SwitchNode,
  DefineNode,
  RuleKind,
  OptionNode,
  ExtrudeNode,
  DetailNode,
  BackgroundNode,
  CameraNode,
  LightNode,
  SceneField,
  MaterialNode,
  MaterialProperties,
  PathNode,
  PathCommand,
  PointCommand,
  CurveCommand,
  ArcCommand,
  TranslateCommand,
  ScaleCommand,
  ForLoopPathCommand,
  SeedNode,
  Expression,
  ParseError,
  GroupNode,
  LodNode,
  LoftNode,
  LatheNode,
  FillNode,
  HullNode,
  MinkowskiNode,
  BevelNode,
  GlslParamsSpec,
  OverlaySpec,
  GrainSpec,
  NoiseSpec,
  RefractionSpec,
  ToonSpec,
  TubeNode,
  TubeCommand,
  TubePointCommand,
  SmoothUnionNode,
  SmoothUnionCommand,
  SubdivisionNode,
  SubdivisionCreaseCommand,
  ParametricNode,
  SmoothPartCommand,
  SmoothPartMaterial,
  DeformNode,
  ModifierNode,
  ScatterNode,
  AnimateNode,
  AnimateLines,
  SkeletonNode,
  RigNode,
  RigClipOption,
  RigDanceMoveOption,
  RigDanceNode,
  RigDanceOption,
  RigOptionName,
  BoneNode,
  AttachNode,
  SkinnedNode,
  SkinLineNode,
  IkNode,
  IkCommand,
  IkSpanCommand,
  SwayNode,
  SwayCommand,
  SwayCollideCommand,
  SwayOption,
  AnimateKey,
  AnimateLine,
  PhysicsNode,
  PhysicsBodyNode,
  SwarmNode,
  JingleNode,
  FormationNode,
  ParticlesNode,
  ParticlesLine,
  DialogueNode,
  AxisName,
  TextNode,
  VrmNode,
  VrmMotionNode,
  VrmGestureNode,
  VrmLayerNode,
  VrmGazeNode,
  VrmReachNode,
  ShapeProperties,
  MeshNode,
  ShapePrimitive,
} from "./types";
import {
  RIG_COLOR_OPTIONS,
  type RigFaceKey,
  type RigFaceNode,
  type RigHeadNode,
} from "./types";
import { HEAD_LINES, HEAD_WORDS } from "./animeHead";
import { ANIME_EXPRESSIONS, ANIME_GESTURES, ANIME_MOUTHS } from "./animeBones";
import { BUILT_IN_FUNCTION_NAMES } from "./evaluator";
import { RIG_CLIPS, RIG_KINDS } from "./rig";
import { DANCE_GESTURES, DANCE_MOVES } from "./dance";
import { VRM_LAYER_MASKS } from "./vrmLayer";
import { VRM_FACE_EXPRESSIONS } from "./vrmFace";
import { at } from "./at";
import { glslInfo, normalizeDeform, validateGlsl, validateGrow } from "./glsl";

/** The lines of a `sway` that take values, and what each might say. */
const SWAY_EXAMPLES: Record<SwayOption, string> = {
  stiffness: "40",
  damping: "4",
  mass: "1",
  gravity: "9.8",
  radius: "0.03",
  limit: "0.5",
};
const SWAY_OPTIONS = Object.keys(SWAY_EXAMPLES) as SwayOption[];

/** The lines of a `rig` that take one value. */
const RIG_OPTIONS: readonly RigOptionName[] = [
  "height",
  "head",
  "neck",
  "body",
  "legs",
  "arms",
  "width",
  "ears",
  "tail",
  "wings",
  "spread",
  "accent",
  "skin",
  "hair",
  "eyes",
  "outfit",
  "hairLength",
];
const DANCE_OPTIONS: readonly RigDanceOption[] = ["tempo", "meter", "blend"];
const DANCE_MOVE_OPTIONS: readonly RigDanceMoveOption[] = [
  "beats",
  "bars",
  "turns",
  "stride",
  "blend",
];
/** A word of a `dance`, whatever the lexer made of it (`step` and `point` are
 *  keywords). */
const danceWord = (token: Token): string | undefined =>
  token.type !== TokenType.STRING &&
  typeof token.value === "string" &&
  /^[a-z]+$/i.test(token.value)
    ? token.value
    : undefined;
const RIG_CLIP_OPTIONS: readonly RigClipOption[] = [
  "repeat",
  "speed",
  "duration",
  "stride",
  "around",
];

/** Blocks that make no geometry: upstream's viewer reads them, not its
 *  mesher. Both are read for the viewers here (`parseSceneBlock`), and
 *  neither stops a script that carries one from rendering. */
type SceneBlock = "camera" | "light";
/** The words a `key` line of a `camera` or a `light` takes. */
const STAGE_KEY_WORDS: Record<SceneBlock, readonly string[]> = {
  camera: [
    "position",
    "orientation",
    "target",
    "fov",
    "follow",
    "frame",
    "from",
    "fill",
    "shot",
  ],
  light: [
    "color",
    "colour",
    "intensity",
    "position",
    "orientation",
    "target",
    "spread",
    "penumbra",
  ],
};
/** What a `light`'s `shadow { … }` takes, each once. */
const LIGHT_SHADOW_WORDS = ["center", "radius", "size"] as const;
const isSceneBlock = (name: string): name is SceneBlock =>
  name === "camera" || name === "light";

/** Upstream commands this renderer has no equivalent for. Named individually
 *  so the diagnostic says what was meant rather than "Unknown shape". */
const UNSUPPORTED_COMMANDS: Record<string, string> = {
  import:
    "`import` is not supported by this renderer — inline the shapes instead",
  svgpath:
    "`svgpath` is not supported by this renderer — write the outline as a `path`",
  object: "`object` values are not supported by this renderer — use tuples",
  normals: "`normals` (normal maps) are not supported by this renderer",
  focus: "`focus` is not supported by this renderer",
  debug: "`debug` is not supported by this renderer",
};

/** Own-property lookup: `toString` must not resolve off Object.prototype. */
const unsupportedMessage = (name: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(UNSUPPORTED_COMMANDS, name)
    ? UNSUPPORTED_COMMANDS[name]
    : undefined;

/** This package's deformation and modifier blocks, which upstream has none
 *  of. */
/** What a `ball` or `capsule` line of a smooth body takes after its radius:
 *  the material options that are keywords, so each ends the one before it. */
const SMOOTH_PART_MATERIAL: Partial<
  Record<TokenType, keyof SmoothPartMaterial>
> = {
  [TokenType.COLOR]: "color",
  [TokenType.OPACITY]: "opacity",
  [TokenType.MATERIAL]: "material",
  [TokenType.METALLICITY]: "metallicity",
  [TokenType.ROUGHNESS]: "roughness",
  [TokenType.GLOW]: "glow",
  [TokenType.TEXTURE]: "texture",
};

const DEFORM_KINDS = ["bend", "twist", "taper", "lattice"] as const;
const MODIFIER_KINDS = ["mirror", "solidify"] as const;
type OwnBlockKind = DeformNode["kind"] | ModifierNode["kind"];
const OWN_BLOCK_OPTION_NAMES = [
  "angle",
  "factor",
  "axis",
  "toward",
  "segments",
  "replace",
  "thickness",
  "offset",
  "divisions",
  "move",
] as const;
type OwnBlockOption = (typeof OWN_BLOCK_OPTION_NAMES)[number];
/** The options each takes. */
const OWN_BLOCK_OPTIONS: Record<OwnBlockKind, readonly OwnBlockOption[]> = {
  bend: ["angle", "axis", "toward", "segments"],
  twist: ["angle", "axis", "segments"],
  taper: ["factor", "axis", "segments"],
  lattice: ["divisions", "move", "segments"],
  mirror: ["axis", "replace"],
  solidify: ["thickness", "offset"],
};
/** What each is said to do to its shapes, in an error. */
const OWN_BLOCK_VERB: Record<OwnBlockKind, string> = {
  bend: "deforms",
  twist: "deforms",
  taper: "deforms",
  lattice: "deforms",
  mirror: "mirrors",
  solidify: "thickens",
};

// Lexer/Tokenizer
class Lexer {
  private input: string;
  private pos = 0;
  private line = 1;
  private column = 1;

  constructor(input: string) {
    this.input = input;
  }

  private peek(offset = 0): string {
    return this.input[this.pos + offset] || "";
  }

  private advance(): string {
    const char = this.input[this.pos++] ?? "";
    if (char === "\n") {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }
    return char;
  }

  private skipWhitespace(): void {
    while (this.pos < this.input.length) {
      const char = this.peek();
      if (char === " " || char === "\t" || char === "\r") {
        this.advance();
      } else if (char === "/" && this.peek(1) === "/") {
        // Skip single-line comment
        while (this.peek() && this.peek() !== "\n") {
          this.advance();
        }
      } else if (char === "/" && this.peek(1) === "*") {
        // Skip multi-line comment (with nesting support)
        this.advance(); // /
        this.advance(); // *
        let depth = 1;
        while (this.pos < this.input.length && depth > 0) {
          if (this.peek() === "/" && this.peek(1) === "*") {
            depth++;
            this.advance();
            this.advance();
          } else if (this.peek() === "*" && this.peek(1) === "/") {
            depth--;
            this.advance();
            this.advance();
          } else {
            this.advance();
          }
        }
        if (depth > 0)
          throw new ParseError(
            "Unterminated block comment",
            this.line,
            this.column,
          );
      } else {
        break;
      }
    }
  }

  private readNumber(): Token {
    const line = this.line;
    const column = this.column;
    const match =
      /^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(
        this.input.slice(this.pos),
      );
    if (!match) throw new ParseError("Invalid number", line, column);
    const numStr = match[0];
    for (let i = 0; i < numStr.length; i++) this.advance();
    if (
      (this.peek() === "." && /[0-9]/.test(this.peek(1))) ||
      !Number.isFinite(Number(numStr))
    )
      throw new ParseError("Invalid number", line, column);

    return {
      type: TokenType.NUMBER,
      value: parseFloat(numStr),
      line,
      column,
    };
  }

  private readIdentifier(): Token {
    const line = this.line;
    const column = this.column;
    let id = "";

    while (this.pos < this.input.length) {
      const char = this.peek();
      if (
        (char >= "a" && char <= "z") ||
        (char >= "A" && char <= "Z") ||
        (char >= "0" && char <= "9") ||
        char === "_"
      ) {
        id += this.advance();
      } else {
        break;
      }
    }

    // Map keywords to token types
    const keywords: Record<string, TokenType> = {
      cube: TokenType.CUBE,
      sphere: TokenType.SPHERE,
      icosphere: TokenType.ICOSPHERE,
      roundrect: TokenType.ROUNDRECT,
      cylinder: TokenType.CYLINDER,
      cone: TokenType.CONE,
      torus: TokenType.TORUS,
      circle: TokenType.CIRCLE,
      square: TokenType.SQUARE,
      polygon: TokenType.POLYGON,
      extrude: TokenType.EXTRUDE,
      loft: TokenType.LOFT,
      lathe: TokenType.LATHE,
      fill: TokenType.FILL,
      hull: TokenType.HULL,
      minkowski: TokenType.MINKOWSKI,
      text: TokenType.TEXT,
      group: TokenType.GROUP,
      mesh: TokenType.MESH,
      path: TokenType.PATH,
      point: TokenType.POINT,
      curve: TokenType.CURVE,
      arc: TokenType.ARC,
      detail: TokenType.DETAIL,
      smoothing: TokenType.SMOOTHING,
      seed: TokenType.SEED,
      background: TokenType.BACKGROUND,
      texture: TokenType.TEXTURE,
      material: TokenType.MATERIAL,
      metallicity: TokenType.METALLICITY,
      roughness: TokenType.ROUGHNESS,
      glow: TokenType.GLOW,
      print: TokenType.PRINT,
      assert: TokenType.ASSERT,
      union: TokenType.UNION,
      difference: TokenType.DIFFERENCE,
      intersection: TokenType.INTERSECTION,
      xor: TokenType.XOR,
      stencil: TokenType.STENCIL,
      for: TokenType.FOR,
      in: TokenType.IN,
      to: TokenType.TO,
      step: TokenType.STEP,
      if: TokenType.IF,
      else: TokenType.ELSE,
      switch: TokenType.SWITCH,
      case: TokenType.CASE,
      define: TokenType.DEFINE,
      option: TokenType.OPTION,
      position: TokenType.POSITION,
      rotation: TokenType.ROTATION,
      orientation: TokenType.ORIENTATION,
      size: TokenType.SIZE,
      color: TokenType.COLOR,
      colour: TokenType.COLOR,
      opacity: TokenType.OPACITY,
      rotate: TokenType.ROTATE,
      translate: TokenType.TRANSLATE,
      scale: TokenType.SCALE,
      and: TokenType.AND,
      or: TokenType.OR,
      not: TokenType.NOT,
    };

    const type = keywords[id.toLowerCase()] || TokenType.IDENTIFIER;

    return {
      type,
      value: id,
      line,
      column,
    };
  }

  private readString(): Token {
    const line = this.line;
    const column = this.column;
    let str = "";
    let terminated = false;

    this.advance(); // consume opening quote

    while (this.pos < this.input.length) {
      const char = this.peek();

      if (char === '"') {
        this.advance(); // consume closing quote
        terminated = true;
        break;
      } else if (char === "\\") {
        // Handle escape sequences
        this.advance();
        const nextChar = this.peek();
        if (nextChar === '"' || nextChar === "\\") {
          str += this.advance();
        } else if (nextChar === "n") {
          str += "\n";
          this.advance();
        } else if (nextChar === "t") {
          str += "\t";
          this.advance();
        } else {
          str += nextChar;
          this.advance();
        }
      } else {
        str += this.advance();
      }
    }

    // Without this the loop just runs out of input and the token swallows the
    // rest of the file, so a missing quote renders wrong geometry instead of
    // reporting the typo. Scripts are model-authored; the typo is likely.
    if (!terminated) {
      throw new ParseError(`Unterminated string literal`, line, column);
    }

    return {
      type: TokenType.STRING,
      value: str,
      line,
      column,
    };
  }

  /** `#RGB`, `#RGBA`, `#RRGGBB` or `#RRGGBBAA`, as in web colours. */
  private readHexColor(): Token {
    const line = this.line;
    const column = this.column;
    this.advance(); // #
    let digits = "";
    while (/[0-9a-fA-F]/.test(this.peek())) digits += this.advance();
    if (
      ![3, 4, 6, 8].includes(digits.length) ||
      /[0-9a-zA-Z_]/.test(this.peek())
    ) {
      throw new ParseError(
        "Invalid hex color — use #RGB, #RGBA, #RRGGBB or #RRGGBBAA",
        line,
        column,
      );
    }
    return { type: TokenType.HEXCOLOR, value: digits, line, column };
  }

  tokenize(): Token[] {
    const tokens: Token[] = [];

    while (this.pos < this.input.length) {
      // Track if we skipped whitespace before this token
      const startPos = this.pos;
      this.skipWhitespace();
      const hadWhitespace = this.pos > startPos;

      if (this.pos >= this.input.length) break;

      const char = this.peek();
      const line = this.line;
      const column = this.column;
      const previous = tokens[tokens.length - 1];

      // Numbers
      if (
        (char >= "0" && char <= "9") ||
        (char === "." && this.peek(1) >= "0" && this.peek(1) <= "9") ||
        (char === "-" &&
          this.peek(1) >= "0" &&
          this.peek(1) <= "9" &&
          (previous === undefined ||
            previous.type === TokenType.LPAREN ||
            previous.type === TokenType.COMMA ||
            previous.type === TokenType.LBRACE ||
            previous.type === TokenType.LBRACKET ||
            this.isOperator(previous.type)))
      ) {
        const token = this.readNumber();
        token.precedingWhitespace = hadWhitespace;
        tokens.push(token);
      }
      // Identifiers and keywords
      else if ((char >= "a" && char <= "z") || (char >= "A" && char <= "Z")) {
        const token = this.readIdentifier();
        token.precedingWhitespace = hadWhitespace;
        tokens.push(token);
      }
      // String literals
      else if (char === '"') {
        const token = this.readString();
        token.precedingWhitespace = hadWhitespace;
        tokens.push(token);
      }
      // `#RRGGBB` colour literals
      else if (char === "#") {
        const token = this.readHexColor();
        token.precedingWhitespace = hadWhitespace;
        tokens.push(token);
      }
      // Two-character operators
      else if (char === "<" && this.peek(1) === ">") {
        this.advance();
        this.advance();
        tokens.push({
          type: TokenType.NOT_EQUALS,
          value: "<>",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "<" && this.peek(1) === "=") {
        this.advance();
        this.advance();
        tokens.push({
          type: TokenType.LESS_EQUAL,
          value: "<=",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === ">" && this.peek(1) === "=") {
        this.advance();
        this.advance();
        tokens.push({
          type: TokenType.GREATER_EQUAL,
          value: ">=",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      }
      // Single-character operators and symbols
      else if (char === "+") {
        this.advance();
        tokens.push({
          type: TokenType.PLUS,
          value: "+",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "-") {
        this.advance();
        tokens.push({
          type: TokenType.MINUS,
          value: "-",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "*") {
        this.advance();
        tokens.push({
          type: TokenType.STAR,
          value: "*",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "/") {
        this.advance();
        tokens.push({
          type: TokenType.DIVIDE,
          value: "/",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "%") {
        this.advance();
        tokens.push({
          type: TokenType.PERCENT,
          value: "%",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "(") {
        this.advance();
        tokens.push({
          type: TokenType.LPAREN,
          value: "(",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === ")") {
        this.advance();
        tokens.push({
          type: TokenType.RPAREN,
          value: ")",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "[") {
        this.advance();
        tokens.push({
          type: TokenType.LBRACKET,
          value: "[",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "]") {
        this.advance();
        tokens.push({
          type: TokenType.RBRACKET,
          value: "]",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "{") {
        this.advance();
        tokens.push({
          type: TokenType.LBRACE,
          value: "{",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "}") {
        this.advance();
        tokens.push({
          type: TokenType.RBRACE,
          value: "}",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === ",") {
        this.advance();
        tokens.push({
          type: TokenType.COMMA,
          value: ",",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === ".") {
        this.advance();
        tokens.push({
          type: TokenType.DOT,
          value: ".",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "=") {
        this.advance();
        tokens.push({
          type: TokenType.EQUALS,
          value: "=",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "<") {
        this.advance();
        tokens.push({
          type: TokenType.LESS,
          value: "<",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === ">") {
        this.advance();
        tokens.push({
          type: TokenType.GREATER,
          value: ">",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else if (char === "\n") {
        this.advance();
        tokens.push({
          type: TokenType.NEWLINE,
          value: "\n",
          line,
          column,
          precedingWhitespace: hadWhitespace,
        });
      } else {
        throw new ParseError(`Unexpected character: '${char}'`, line, column);
      }
    }

    tokens.push({
      type: TokenType.EOF,
      value: "",
      line: this.line,
      column: this.column,
      precedingWhitespace: false,
    });

    return tokens;
  }

  private isOperator(type: TokenType): boolean {
    return (
      type === TokenType.PLUS ||
      type === TokenType.MINUS ||
      type === TokenType.STAR ||
      type === TokenType.DIVIDE ||
      type === TokenType.PERCENT ||
      type === TokenType.EQUALS ||
      type === TokenType.NOT_EQUALS ||
      type === TokenType.LESS ||
      type === TokenType.LESS_EQUAL ||
      type === TokenType.GREATER ||
      type === TokenType.GREATER_EQUAL ||
      type === TokenType.AND ||
      type === TokenType.OR
    );
  }
}

/** Tokens that begin a shape or builder — a value upstream can hold and this
 *  renderer cannot. */
const SHAPE_VALUE_TOKENS = new Set([
  TokenType.CUBE,
  TokenType.SPHERE,
  TokenType.ICOSPHERE,
  TokenType.CYLINDER,
  TokenType.CONE,
  TokenType.TORUS,
  TokenType.CIRCLE,
  TokenType.SQUARE,
  TokenType.ROUNDRECT,
  TokenType.POLYGON,
  TokenType.EXTRUDE,
  TokenType.LOFT,
  TokenType.LATHE,
  TokenType.FILL,
  TokenType.HULL,
  TokenType.MINKOWSKI,
  TokenType.TEXT,
  TokenType.GROUP,
  TokenType.MESH,
  TokenType.PATH,
  TokenType.UNION,
  TokenType.DIFFERENCE,
  TokenType.INTERSECTION,
  TokenType.XOR,
  TokenType.STENCIL,
]);

/** Tokens that open a statement. Everything a `parseNode` switch or map
 *  handles, so a function body can tell a shape it builds from the value it
 *  returns. */
const STATEMENT_TOKENS = new Set([
  ...SHAPE_VALUE_TOKENS,
  TokenType.FOR,
  TokenType.IF,
  TokenType.SWITCH,
  TokenType.DEFINE,
  TokenType.DETAIL,
  TokenType.SEED,
  TokenType.BACKGROUND,
  TokenType.TEXTURE,
  TokenType.MATERIAL,
  TokenType.OPACITY,
  TokenType.METALLICITY,
  TokenType.ROUGHNESS,
  TokenType.GLOW,
  TokenType.SMOOTHING,
  TokenType.PRINT,
  TokenType.ASSERT,
  TokenType.COLOR,
  TokenType.ROTATE,
  TokenType.TRANSLATE,
  TokenType.SCALE,
  TokenType.POSITION,
  TokenType.ORIENTATION,
  TokenType.SIZE,
]);

/** Keyword tokens a binding may claim as a value (see `isBoundKeyword`). */
const BINDABLE_KEYWORD_TOKENS = new Set([
  ...SHAPE_VALUE_TOKENS,
  TokenType.FOR,
  TokenType.IF,
  TokenType.SWITCH,
  TokenType.CASE,
  TokenType.ELSE,
  TokenType.OPTION,
  TokenType.POINT,
  TokenType.CURVE,
  TokenType.ARC,
  TokenType.PRINT,
  TokenType.ASSERT,
]);

/** Tokens that can only begin a value, never a statement. */
const VALUE_START_TOKENS = new Set([
  TokenType.NUMBER,
  TokenType.STRING,
  TokenType.HEXCOLOR,
  TokenType.LPAREN,
  TokenType.MINUS,
  TokenType.PLUS,
]);

/** After a bare symbol, these mean an expression rather than a block call. */
const EXPRESSION_CONTINUATION_TOKENS = new Set([
  TokenType.DOT,
  TokenType.LBRACKET,
  TokenType.PLUS,
  TokenType.MINUS,
  TokenType.STAR,
  TokenType.DIVIDE,
  TokenType.PERCENT,
  TokenType.EQUALS,
  TokenType.NOT_EQUALS,
  TokenType.LESS,
  TokenType.LESS_EQUAL,
  TokenType.GREATER,
  TokenType.GREATER_EQUAL,
  TokenType.AND,
  TokenType.OR,
  TokenType.IN,
  TokenType.TO,
]);

/** Tokens that open a standard shape property inside a custom block call. */
const STANDARD_PROPERTY_TOKENS = new Set([
  TokenType.POSITION,
  TokenType.ROTATION,
  TokenType.ORIENTATION,
  TokenType.SIZE,
  TokenType.COLOR,
  TokenType.OPACITY,
  TokenType.MATERIAL,
  TokenType.METALLICITY,
  TokenType.ROUGHNESS,
  TokenType.GLOW,
  TokenType.TEXTURE,
  TokenType.DETAIL,
  TokenType.SMOOTHING,
]);

/** `#RGB[A]` / `#RRGGBB[AA]` as a literal RGBA tuple in 0–1. */
function hexColorExpression(digits: string): Expression {
  const wide = digits.length >= 6;
  const channels: number[] = [];
  for (let i = 0; i < digits.length; i += wide ? 2 : 1) {
    const pair = wide ? digits.slice(i, i + 2) : at(digits, i) + at(digits, i);
    channels.push(parseInt(pair, 16) / 255);
  }
  if (channels.length === 3) channels.push(1);
  return {
    type: "tuple",
    elements: channels.map((value) => ({ type: "number", value })),
  };
}

/** What a `define … aurora { … }` may hold, each once. */
const AURORA_FIELDS =
  /^(intensity|curtains|altitude|spread|turbulence|rays|speed|azimuth|seed)$/;

/** The effect blocks a `define` may hold for later: `define Spray particles
 *  glow { … }`, `define Surf water { … }`, `define Mist clouds { … }`. */
export type EffectKind =
  "particles" | "water" | "surface" | "clouds" | "volume" | "effect";
/** The most lines one effect definition holds, and the most that all the
 *  uses of definitions in one script may come to. */
export const MAX_EFFECT_LINES = 64;
export const MAX_EFFECT_EXPANSION = 4096;
/** What a `particles` line a caller writes takes the place of, besides the
 *  definition's lines of its own name. */
const EFFECT_REPLACES = new Map<string, string[]>([
  ["rate", ["count", "burst"]],
  ["count", ["rate"]],
  ["burst", ["rate"]],
  ["surface", ["follow", "emitter", "area", "radius"]],
  ["follow", ["surface", "morphsurface"]],
  ["emitter", ["surface", "morphsurface"]],
  ["area", ["surface", "morphsurface"]],
  ["morph", ["morphsurface"]],
  ["morphsurface", ["morph"]],
]);

/** A definition's lines under a caller's: every line the caller names (a
 *  repeated `burst` or `color` as a set) replaces the definition's of that
 *  name, and the rest of the definition comes first. */
function overrideLines<T extends { name: string }>(
  base: T[],
  own: T[],
  also: string[] = [],
): T[] {
  const gone = new Set(
    // (A map, not an object: a line named `constructor` finds nothing.)
    own.flatMap(({ name }) => [name, ...(EFFECT_REPLACES.get(name) ?? [])]),
  );
  for (const name of also) gone.add(name);
  return [...base.filter(({ name }) => !gone.has(name)), ...own];
}

/** What a caller's `emitter` leaves no use for in the definition: its `area`
 *  under a disk or a sphere, its `radius` under a box. Only the definition's
 *  line goes: one the caller writes beside its emitter is still refused. */
function emitterReplaces(own: ParticlesLine[]): string[] {
  return own.flatMap(({ name, values }) => {
    if (name === "forcefield3d") return ["forcefield"];
    if (name === "forcefield") return ["forcefield3d"];
    const shape = values[0];
    if (name !== "emitter" || values.length !== 1) return [];
    if (shape?.type !== "identifier") return [];
    if (shape.name === "box") return ["radius"];
    return shape.name === "disk" || shape.name === "sphere" ? ["area"] : [];
  });
}

function materialSubset(properties: ShapeProperties): MaterialProperties {
  const material: MaterialProperties = {};
  for (const key of [
    "color",
    "opacity",
    "metallicity",
    "roughness",
    "glow",
    "texture",
  ] as const) {
    const value = properties[key];
    if (value !== undefined) material[key] = value as Expression;
  }
  if (properties.response) material.response = properties.response;
  if (properties.scatter) material.scatter = properties.scatter;
  if (properties.vertex) material.vertex = properties.vertex;
  if (properties.finish) material.finish = properties.finish;
  if (properties.grain) material.grain = properties.grain;
  if (properties.noise) material.noise = properties.noise;
  if (properties.refraction) material.refraction = properties.refraction;
  if (properties.toon) material.toon = properties.toon;
  if (properties.stock) material.stock = properties.stock;
  if (properties.glsl !== undefined) material.glsl = properties.glsl;
  if (properties.coverageMode) material.coverageMode = properties.coverageMode;
  if (properties.displacement !== undefined)
    material.displacement = properties.displacement;
  if (properties.shells !== undefined) material.shells = properties.shells;
  if (properties.surfaceStrands) material.surfaceStrands = true;
  if (properties.maxWidth) material.maxWidth = properties.maxWidth;
  if (properties.grow) material.grow = properties.grow;
  if (properties.segments) material.segments = properties.segments;
  if (properties.maxBend !== undefined) material.maxBend = properties.maxBend;
  if (properties.lod) material.lod = properties.lod;
  if (properties.thickness !== undefined)
    material.thickness = properties.thickness;
  if (properties.params) material.params = properties.params;
  return material;
}

/** What is wrong with a `params` line that no function takes. */
export const PARAMS_OF_NONE =
  "`params` has no `glsl` function to be given to: it follows a `glsl` line, or a `material` that has one, whose `shade` takes five arguments (…, vec4 params, float time)";
export const PARAMS_OF_THREE =
  "`params` is for a `shade` of five arguments, and this one takes three: write `shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)`";

/** The lines of a `swarm`. */
const SWARM_LINES = [
  "model",
  "count",
  "seed",
  "spawn",
  "duration",
  "behavior",
  "perception",
  "spacing",
  "separation",
  "alignment",
  "cohesion",
  "steer",
  "collider",
  "tail",
] as const;

// Parser
// Defaults are copied into partial overrides. Keep them independent of the
// caller's scope and RNG, including when publishing a chain of variants.
function constantParam(expr: Expression): boolean {
  switch (expr.type) {
    case "number":
      return true;
    case "unary":
      return expr.operator === "-" && constantParam(expr.operand);
    case "binary":
      return (
        ["+", "-", "*", "/", "%"].includes(expr.operator) &&
        constantParam(expr.left) &&
        constantParam(expr.right)
      );
    default:
      return false;
  }
}
type ParamSlots = Map<string, { value: Expression; start: Token; end: Token }>;
interface ShaderTemplate {
  properties: MaterialProperties;
  // Keep token boundaries for publication, without serializing expressions or
  // interpreting anything in comments and GLSL strings as ShapeScript.
  start: Token;
  end: Token;
  omit: [Token, Token][];
  importedAt?: Token;
}

export class Parser {
  // Resolve names at parse time. The renderer still gets the same vec4.
  private paramSlots = new WeakMap<GlslParamsSpec, ParamSlots>();
  private shaders = new Map<string, ShaderTemplate>();
  /** Only the selected export is expanded, after pinned imports have been linked. */
  variant?: (
    name: string,
    parent: ShaderTemplate,
    start: Token,
    end: Token,
    slots?: ParamSlots,
  ) => void;
  private static readonly VRM_AIM_OPTIONS = [
    "start",
    "duration",
    "blend",
    "weight",
  ] as const;

  /** Whether the expression being parsed is one value of a whitespace-separated
   *  list. See `withValueList`. */
  private valueList = false;
  /** Names a bare call may use (`max 0 1`, `sqrt 9`): the built-ins plus every
   *  `define name(…)` seen so far, minus names a plain `define` shadows. Lexical
   *  and unscoped — a shadow inside a block outlives the block, which only
   *  matters to a script that reuses a function's name for a number. */
  private callable = new Set<string>(BUILT_IN_FUNCTION_NAMES);
  /** Custom block names, so a user-defined `light` is still invoked rather
   *  than skipped as the upstream light source. */
  private rules = new Map<
    string,
    ScatterNode | SwarmNode | AnimateNode | RigNode
  >();
  private partNames = new Set<string>();
  /** `define Name particles glow { … }`, `… water { … }`, `… clouds { … }`
   *  in scope, each expanded where `particles Name { … }` (or `water`,
   *  `clouds`) uses it. */
  private effects = new Map<string, DefineNode>();
  /** Lines the uses of effect definitions have come to. */
  private expanded = 0;
  private blocks = new Set<string>();
  /** The options each block of the script declares, by its name: what a call
   *  of it may be given. Scoped as `blocks` is, and read only for a name
   *  that is in `blocks`. */
  private blockOptions = new Map<string, Set<string>>();
  /** Names a plain `define` gave a value, so a keyword reused as a symbol
   *  (`define hull (0.2 0.2 0.2)` then `color hull`) reads as that symbol
   *  rather than as the shape or builder it spells. */
  private values = new Set<string>();

  private tokens: Token[];
  private pos = 0;

  constructor(
    tokens: Token[],
    private readonly authoring = false,
  ) {
    this.tokens = tokens;
  }

  // The token stream always ends with an EOF token, so `at()` past the end
  // returns that instead of `undefined` — the invariant the callers below
  // already relied on before `noUncheckedIndexedAccess` made it explicit.
  private at(index: number): Token {
    const token = this.tokens[index] ?? this.tokens[this.tokens.length - 1];
    if (token === undefined)
      throw new Error("Mulmo3DScript token stream is empty");
    return token;
  }

  private current(): Token {
    return this.at(this.pos);
  }

  private peek(offset = 1): Token {
    return this.at(this.pos + offset);
  }

  private advance(): Token {
    return this.at(this.pos++);
  }

  private expect(type: TokenType): Token {
    const token = this.current();
    if (token.type !== type) {
      throw new ParseError(
        `Expected ${type} but got ${token.type}`,
        token.line,
        token.column,
      );
    }
    return this.advance();
  }

  // Expect an identifier, but allow keywords to be used as identifiers
  private expectIdentifier(): Token {
    const token = this.current();
    if (token.type === TokenType.IDENTIFIER) {
      return this.advance();
    }
    // Allow certain keywords to be used as identifiers
    if (typeof token.value === "string") {
      return this.advance();
    }
    throw new ParseError(
      `Expected identifier but got ${token.type}`,
      token.line,
      token.column,
    );
  }

  /** A statement in a block or at the top level, which must end its line:
   *  the upstream app reads a property's arguments to the end of the line,
   *  so `sphere { position 0 1 0 size 2 }` is a `position` with five
   *  arguments there. Refused here for the same reason, so a script that
   *  renders in this viewer also renders upstream. */
  private parseStatementLine(): SceneNode | null {
    const node = this.parseNode();
    if (node) this.expectEndOfStatement();
    return node;
  }

  private expectEndOfStatement(): void {
    const token = this.current();
    const previous = this.tokens[this.pos - 1];
    // A block's parser may already have stepped past the line break (an `if`
    // looking for its `else`), so the test is the line, not the token.
    if (
      !previous ||
      token.type === TokenType.NEWLINE ||
      token.type === TokenType.RBRACE ||
      token.type === TokenType.EOF ||
      token.line !== previous.line
    )
      return;
    throw new ParseError(
      `Unexpected \`${String(token.value)}\` after a statement — Mulmo3DScript takes one statement per line; start a new line here`,
      token.line,
      token.column,
    );
  }

  private skipNewlines(): void {
    while (this.current().type === TokenType.NEWLINE) {
      this.advance();
    }
  }

  // Expression parsing with precedence climbing
  private parseExpression(minPrec = 0): Expression {
    let left = this.parsePrimary();

    while (true) {
      const token = this.current();
      // A separated sign attached to its operand begins the next tuple value:
      // `1 +2` means (1, 2), while `1+2` and `1 + 2` mean addition. Only where a
      // whitespace-separated list is actually being read — inside call
      // arguments, subscripts and loop bounds, ` -1` is arithmetic.
      if (this.valueList && this.isStartOfNewValue()) break;
      const prec = this.getPrecedence(token.type);

      if (prec < minPrec) break;

      const operator = this.tokenTypeToOperator(token.type);
      if (!operator) break;

      this.advance(); // consume operator

      const right = this.parseExpression(prec + 1);

      left = {
        type: "binary",
        operator,
        left,
        right,
      };
    }

    return minPrec === 0 ? this.parseRangeTail(left) : left;
  }

  /** `a to b [step s]` after a full expression, or `range step s` to re-step a
   *  range held in a symbol. Lowest precedence of all, so `1 to n - 1` runs to
   *  `n - 1`; only a whole expression (minPrec 0) can become a range. */
  private parseRangeTail(from: Expression): Expression {
    if (this.current().type === TokenType.TO) {
      this.advance();
      const to = this.parseExpression(1);
      if (this.current().type === TokenType.STEP) {
        this.advance();
        return { type: "range", from, to, step: this.parseExpression(1) };
      }
      return { type: "range", from, to };
    }
    if (this.current().type === TokenType.STEP) {
      this.advance();
      return { type: "range", from, step: this.parseExpression(1) };
    }
    return from;
  }

  private parsePrimary(): Expression {
    let expression = this.parseAtom();
    while (
      this.current().type === TokenType.DOT ||
      this.current().type === TokenType.LBRACKET
    ) {
      if (this.current().type === TokenType.DOT) {
        this.advance();
        const token = this.current();
        if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(String(token.value))) {
          throw new ParseError(
            "Expected a member name after '.'",
            token.line,
            token.column,
          );
        }
        this.advance();
        expression = {
          type: "member",
          object: expression,
          member: String(token.value),
        };
      } else {
        this.advance();
        const index = this.withValueList(false, () => this.parseExpression());
        this.expect(TokenType.RBRACKET);
        expression = { type: "subscript", object: expression, index };
      }
    }
    return expression;
  }

  /** The body of a `( … )`, with the opening paren already consumed.
   *
   *  Both a grouped expression and a space- or comma-separated tuple live here,
   *  so its elements are read as a VALUE LIST: `(1 +2 +3)` is three components,
   *  the same as `1 +2 +3` written without the parens. */
  /** Line breaks inside parentheses carry no meaning (literals.md): a tuple of
   *  tuples may be laid out one row per line, and an expression may continue
   *  on the next line. Dropping the NEWLINE tokens up to the matching `)` lets
   *  the one-line rules decide, with the break counted as whitespace. */
  private stripNewlinesInParens(): void {
    let depth = 1;
    for (let i = this.pos; i < this.tokens.length && depth > 0;) {
      const token = at(this.tokens, i);
      if (token.type === TokenType.EOF) break;
      if (token.type === TokenType.LPAREN) depth++;
      else if (token.type === TokenType.RPAREN) depth--;
      if (token.type === TokenType.NEWLINE) {
        this.tokens.splice(i, 1);
        const next = this.tokens[i];
        if (next) next.precedingWhitespace = true;
        continue;
      }
      i++;
    }
  }

  private parseParenthesized(): Expression {
    this.skipNewlines();
    if (this.current().type === TokenType.RPAREN) {
      this.advance();
      return { type: "tuple", elements: [] };
    }
    const elements: Expression[] = [this.parseExpression()];

    if (this.current().type === TokenType.COMMA) {
      this.parseCommaSeparated(elements);
    } else {
      this.parseSpaceSeparated(elements);
    }

    this.skipNewlines();
    this.expect(TokenType.RPAREN);

    if (elements.length === 1 && elements[0] !== undefined) {
      return elements[0]; // Single parenthesized expression
    }
    return { type: "tuple", elements }; // Tuple
  }

  /** `(1, 2, 3)` — a trailing comma before the `)` ends the list. */
  private parseCommaSeparated(elements: Expression[]): void {
    while (this.current().type === TokenType.COMMA) {
      this.advance();
      this.skipNewlines();
      if (this.current().type === TokenType.RPAREN) break;
      elements.push(this.parseExpression());
      this.skipNewlines();
    }
  }

  /** `(1 2 3)` — components held apart by whitespace, line breaks included. */
  private parseSpaceSeparated(elements: Expression[]): void {
    this.skipNewlines();
    while (this.startsValue()) {
      elements.push(this.parseExpression());
      this.skipNewlines();
    }
  }

  private parseAtom(): Expression {
    const token = this.current();

    // Unary operators
    if (
      token.type === TokenType.MINUS ||
      token.type === TokenType.PLUS ||
      token.type === TokenType.NOT
    ) {
      this.advance();
      return {
        type: "unary",
        operator:
          token.type === TokenType.MINUS
            ? "-"
            : token.type === TokenType.PLUS
              ? "+"
              : "not",
        operand: this.parsePrimary(),
      };
    }

    // Parenthesized expression or tuple
    if (token.type === TokenType.LPAREN) {
      this.advance();
      this.stripNewlinesInParens();
      return this.withValueList(true, () => this.parseParenthesized());
    }

    // Number literal
    if (token.type === TokenType.NUMBER) {
      this.advance();
      return {
        type: "number",
        value: token.value as number,
      };
    }

    // String literal
    if (token.type === TokenType.STRING) {
      this.advance();
      return {
        type: "string",
        value: token.value as string,
      };
    }

    if (token.type === TokenType.HEXCOLOR) {
      this.advance();
      return hexColorExpression(String(token.value));
    }

    // `detail` read as a value: the detail level in force.
    if (token.type === TokenType.DETAIL) {
      this.advance();
      return { type: "identifier", name: "detail" };
    }

    // A keyword a binding in scope has claimed is that symbol.
    if (this.isBoundKeyword(token)) {
      this.advance();
      return { type: "identifier", name: token.value as string };
    }

    // `for v in … { expr }` and `if c { a } else { b }` as values
    if (token.type === TokenType.FOR) return this.parseForExpression();
    if (token.type === TokenType.IF) return this.parseIfExpression();

    // A shape as a value: `define ico icosphere { detail 0 }` — unless the
    // script gave that keyword a value or a block of its own.
    const spelled = typeof token.value === "string" ? token.value : "";
    if (
      SHAPE_VALUE_TOKENS.has(token.type) &&
      !this.blocks.has(spelled) &&
      !this.values.has(spelled)
    ) {
      if (token.type === TokenType.PATH)
        throw new ParseError(
          "A `path` cannot be used as a value here — use it inside a builder",
          token.line,
          token.column,
        );
      const node = this.parseNode();
      if (!node)
        throw new ParseError("Expected a shape", token.line, token.column);
      return { type: "shape", node };
    }
    // `define lid bevel { … }`: as a value like any other shape.
    if (this.isBevelBlock(token))
      return { type: "shape", node: this.parseBevel() };
    if (this.isTubeBlock(token))
      return { type: "shape", node: this.parseTube() };
    if (this.isSmoothUnionBlock(token))
      return { type: "shape", node: this.parseSmoothUnion() };
    if (this.isSubdivisionBlock(token))
      return { type: "shape", node: this.parseSubdivision() };
    if (this.isParametricBlock(token))
      return { type: "shape", node: this.parseParametric() };
    const deformValue = this.deformBlock(token);
    if (deformValue)
      return { type: "shape", node: this.parseDeform(deformValue) };
    const modifierValue = this.modifierBlock(token);
    if (modifierValue)
      return { type: "shape", node: this.parseModifier(modifierValue) };
    if (this.isScatterBlock(token))
      return { type: "shape", node: this.parseScatter() };
    if (this.isAnimateBlock(token))
      return { type: "shape", node: this.parseAnimate() };
    if (this.isSkeletonBlock(token))
      return { type: "shape", node: this.parseSkeleton() };
    if (this.isRigBlock(token)) return { type: "shape", node: this.parseRig() };
    if (this.isSkinnedBlock(token))
      return { type: "shape", node: this.parseSkinned() };

    // `material { … }` — a bundle of material properties as a value
    if (
      token.type === TokenType.MATERIAL &&
      this.peek().type === TokenType.LBRACE
    ) {
      this.advance();
      this.expect(TokenType.LBRACE);
      const properties = this.parseProperties(true, null);
      this.expect(TokenType.RBRACE);
      if (properties.weathering)
        throw new ParseError(
          "Place weathering on the receiving shape",
          token.line,
          token.column,
        );
      return { type: "material", properties: materialSubset(properties) };
    }

    // Identifier or function call
    if (token.type === TokenType.IDENTIFIER) {
      const name = token.value as string;
      this.advance();

      // Function call: only if '(' immediately follows with NO space
      // e.g., "sin(x)" is a function call, but "sin (x)" is not
      if (
        this.current().type === TokenType.LPAREN &&
        !this.current().precedingWhitespace
      ) {
        this.advance();
        const args: Expression[] = [];

        // The arguments are a VALUE LIST, exactly as the body of `( … )` is:
        // `max(0 (j - 1))` is upstream's C-like spelling and `max(0, j - 1)`
        // the one this plugin always took. Reading both through the tuple
        // rules means a script can be written once for either parser.
        this.stripNewlinesInParens();
        this.withValueList(true, () => {
          if (this.current().type === TokenType.RPAREN) return;
          args.push(this.parseExpression());
          if (this.current().type === TokenType.COMMA) {
            this.parseCommaSeparated(args);
          } else {
            this.parseSpaceSeparated(args);
          }
        });

        this.expect(TokenType.RPAREN);

        return {
          type: "call",
          name,
          args,
        };
      }

      // Bare call, upstream's Lisp-like spelling: `max 0 1`, `sqrt 9`, `sin pi / 2`.
      // The function takes every value that follows it, each a full expression,
      // so `sin pi / 2` is sin(pi / 2) and `size max 1 2` is one number.
      if (this.callable.has(name) && this.startsValue()) {
        const args: Expression[] = [];
        this.withValueList(true, () => {
          while (this.startsValue()) args.push(this.parseExpression());
        });
        return { type: "call", name, args };
      }

      // Simple identifier
      return {
        type: "identifier",
        name,
      };
    }

    // Allow keywords to be used as identifiers in expressions
    // (e.g., "define step 5" then "rotate step")
    if (
      typeof token.value === "string" &&
      /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token.value)
    ) {
      const name = token.value;
      this.advance();
      return {
        type: "identifier",
        name,
      };
    }

    throw new ParseError(
      `Unexpected token in expression: ${token.type}`,
      token.line,
      token.column,
    );
  }

  /** `for [name in] iterable { expression }` — the tuple of every result. */
  private parseForExpression(): Expression {
    this.advance();
    const { variable, iterable } = this.parseLoopHeader();
    const body = this.scoped(() => {
      this.bindName(variable);
      return this.parseBracedExpression();
    });
    return { type: "for", variable, iterable, body };
  }

  /** `if condition { expression } else { expression }`. */
  private parseIfExpression(): Expression {
    this.advance();
    const condition = this.withValueList(false, () => this.parseExpression());
    const then = this.parseBracedExpression();
    this.skipNewlines();
    if (this.current().type !== TokenType.ELSE)
      return { type: "if", condition, then };
    this.advance();
    this.skipNewlines();
    const otherwise =
      this.current().type === TokenType.IF
        ? this.parseIfExpression()
        : this.parseBracedExpression();
    return { type: "if", condition, then, else: otherwise };
  }

  private parseBracedExpression(): Expression {
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const value = this.parseVectorOrExpression();
    this.skipNewlines();
    this.expect(TokenType.RBRACE);
    return value;
  }

  private getPrecedence(type: TokenType): number {
    switch (type) {
      case TokenType.OR:
        return 1;
      case TokenType.AND:
        return 2;
      case TokenType.EQUALS:
      case TokenType.NOT_EQUALS:
      case TokenType.IN:
        return 3;
      case TokenType.LESS:
      case TokenType.LESS_EQUAL:
      case TokenType.GREATER:
      case TokenType.GREATER_EQUAL:
        return 4;
      case TokenType.PLUS:
      case TokenType.MINUS:
        return 5;
      case TokenType.STAR:
      case TokenType.DIVIDE:
      case TokenType.PERCENT:
        return 6;
      default:
        return 0;
    }
  }

  private tokenTypeToOperator(type: TokenType): string | null {
    switch (type) {
      case TokenType.PLUS:
        return "+";
      case TokenType.MINUS:
        return "-";
      case TokenType.STAR:
        return "*";
      case TokenType.DIVIDE:
        return "/";
      case TokenType.PERCENT:
        return "%";
      case TokenType.EQUALS:
        return "=";
      case TokenType.NOT_EQUALS:
        return "<>";
      case TokenType.IN:
        return "in";
      case TokenType.LESS:
        return "<";
      case TokenType.LESS_EQUAL:
        return "<=";
      case TokenType.GREATER:
        return ">";
      case TokenType.GREATER_EQUAL:
        return ">=";
      case TokenType.AND:
        return "and";
      case TokenType.OR:
        return "or";
      default:
        return null;
    }
  }

  // Parse vector or expression
  // Handles both: "x y z" (space-separated) and "(x, y, z)" (tuple)
  private parseVectorOrExpression(): Expression {
    return this.withValueList(true, () => this.parseValueList());
  }

  /** One property value: `1 -2 3` is a vector, `max(1 2)` a single expression,
   *  and `wheel { … }` a custom shape invocation that belongs to no list. */
  private parseValueList(): Expression {
    const first = this.parseExpression();
    if (!this.startsComponent()) return first;

    const elements: Expression[] = [first];
    while (this.startsComponent()) {
      elements.push(this.parseExpression());
    }
    return elements.length > 1 ? { type: "tuple", elements } : first;
  }

  /** Property lines up to the first that is not one. `glsl` false where a
   *  word at the start of a line may be an option of the script's own block
   *  (a call of it): `glsl "…"` is that option's there, as it was. */
  private parseProperties(
    glsl = true,
    // Material values use null. Named shaders additionally collect params
    // source ranges when flattening variants for publication.
    omit?: [Token, Token][] | null,
  ): ShapeProperties {
    const properties: ShapeProperties = {};
    let strands: Token | undefined;
    let strandOption: Token | undefined;
    let layers: Token | undefined;
    let displacement: Token | undefined;
    let lod: Token | undefined;
    let mode: Token | undefined;
    let fn: Token | undefined;
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      this.skipNewlines();
      const first = this.current();
      const previous = properties.params;
      if (omit && this.isNamedParams(first)) {
        if (properties.params)
          throw new ParseError("Duplicate params", first.line, first.column);
        properties.params = this.parseNamedParams();
      } else if (omit !== undefined && this.isWord(first, "response")) {
        if (properties.response)
          throw new ParseError("Duplicate response", first.line, first.column);
        properties.response = this.parseParams();
      } else if (
        (omit !== undefined && this.isWord(first, "displacement")) ||
        (omit &&
          (this.isWord(first, "shells") ||
            this.isWord(first, "maxWidth") ||
            this.isWord(first, "thickness")))
      ) {
        this.advance();
        if (first.value === "displacement") displacement = first;
        else layers = first;
        const key =
          first.value === "displacement"
            ? "displacement"
            : first.value === "shells"
              ? "shells"
              : first.value === "maxWidth"
                ? "maxWidth"
                : "thickness";
        if (properties[key] !== undefined)
          throw new ParseError("Duplicate " + key, first.line, first.column);
        const n = Number(this.expect(TokenType.NUMBER).value);
        if (
          key === "shells"
            ? !Number.isInteger(n) || n < 0 || n > 32
            : !(Math.fround(n) > 0 && Number.isFinite(Math.fround(n)))
        )
          throw new ParseError(
            key === "shells"
              ? "shells takes an integer from 0 to 32"
              : key + " needs a positive finite number",
            first.line,
            first.column,
          );
        properties[key] = n;
      } else if (omit && this.isWord(first, "grow")) {
        strandOption = this.advance();
        if (properties.grow)
          throw new ParseError("Duplicate grow", first.line, first.column);
        const token = this.expect(TokenType.STRING);
        try {
          properties.grow = validateGrow(String(token.value));
        } catch (error) {
          throw new ParseError(
            "grow: " + (error instanceof Error ? error.message : String(error)),
            token.line,
            token.column,
          );
        }
      } else if (
        omit &&
        (this.isWord(first, "segments") || this.isWord(first, "maxBend"))
      ) {
        strandOption = this.advance();
        const key = first.value === "segments" ? "segments" : "maxBend";
        if (properties[key] !== undefined)
          throw new ParseError("Duplicate " + key, first.line, first.column);
        const n = Number(this.expect(TokenType.NUMBER).value);
        if (
          key === "segments"
            ? !Number.isInteger(n) || n < 1 || n > 8
            : !(n >= 0 && Number.isFinite(Math.fround(n)))
        )
          throw new ParseError(
            key === "segments"
              ? "segments takes an integer from 1 to 8"
              : "maxBend needs a nonnegative finite number",
            first.line,
            first.column,
          );
        properties[key] = n;
      } else if (omit && this.isWord(first, "strands")) {
        this.advance();
        const surface = this.isWord(this.current(), "surface");
        if (strands || (!surface && !this.isWord(this.current(), "gridXZ")))
          throw new ParseError(
            "Use strands gridXZ or strands surface once",
            first.line,
            first.column,
          );
        if (surface) properties.surfaceStrands = true;
        strands = first;
        this.advance();
      } else if (omit && this.isWord(first, "lod")) {
        lod = this.advance();
        const near = Number(this.expect(TokenType.NUMBER).value);
        const far = Number(this.expect(TokenType.NUMBER).value);
        if (
          properties.lod ||
          !(near >= 0 && near < far && Number.isFinite(far))
        )
          throw new ParseError(
            "Use lod near far once with 0 <= near < far",
            first.line,
            first.column,
          );
        properties.lod = [near, far];
      } else if (omit !== undefined && this.isWord(first, "coverageMode")) {
        this.advance();
        if (mode)
          throw new ParseError(
            "Duplicate coverageMode",
            first.line,
            first.column,
          );
        mode = this.advance();
        if (
          (mode.value !== "mask" &&
            mode.value !== "opaque" &&
            mode.value !== "blend" &&
            mode.value !== "cutout") ||
          mode.type === TokenType.STRING
        )
          throw new ParseError(
            "coverageMode must be opaque, blend, mask or cutout",
            first.line,
            first.column,
          );
        properties.coverageMode = mode.value;
      } else if (omit && this.isOwnBlock(first, "vertex")) {
        this.parseVertex(properties);
      } else if (omit && this.isScatterBlock(first)) {
        const scatter = this.parseScatter();
        if (
          properties.scatter ||
          scatter.surface ||
          scatter.density === undefined ||
          scatter.count !== undefined ||
          Object.keys(scatter.properties).length
        )
          throw new ParseError(
            "A material takes one scatter with density and an implicit surface, without a transform or count",
            first.line,
            first.column,
          );
        const staticShape = (child: SceneNode, inside = false): boolean => {
          switch (child.type) {
            case "nature":
              return (
                inside &&
                child.kind === "tree" &&
                !child.fields.some((f) => f.name === "wind")
              );
            case "lod":
              return child.children.every((c) =>
                staticShape(c, !!child.impostor),
              );
            case "group":
              return child.children.every((c) => staticShape(c, inside));
            case "shape":
              return !child.children?.length;
            case "mesh":
              return !!child.indexed;
            case "tube":
            case "material":
            case "color":
            case "detail":
              return true;
            default:
              return false;
          }
        };
        if (
          !scatter.children.length ||
          !scatter.children.every((c) => staticShape(c))
        )
          throw new ParseError(
            "Material scatter needs a static prototype made of primitives, tubes or indexed meshes",
            first.line,
            first.column,
          );
        properties.scatter = scatter;
      } else if (omit !== undefined && this.isGlslLine(first)) {
        if (omit && fn)
          throw new ParseError(
            "Duplicate glsl in shader",
            first.line,
            first.column,
          );
        fn = first;
        properties.glsl = this.parseGlsl(true);
      } else if (!this.parseProperty(properties, glsl)) break;
      if (omit && properties.params !== previous)
        omit.push([first, this.current()]);
      this.expectEndOfStatement();
      this.skipNewlines();
    }

    if (omit !== undefined) {
      const info = properties.glsl ? glslInfo(properties.glsl) : undefined;
      if (properties.stock && !info?.stock)
        throw new ParseError(
          "stock needs a Surface shader ending in vec4 stock",
          properties.stock.line,
          properties.stock.column,
        );
      if (
        info?.stock &&
        (properties.shells ||
          properties.scatter ||
          properties.coverageMode === "cutout")
      )
        throw new ParseError(
          "stock does not support shells, scatter or cutout",
          properties.stock?.line ?? this.current().line,
          1,
        );
      if (
        properties.response &&
        (!info?.surface ||
          info.arity !== 5 ||
          properties.coverageMode === "cutout" ||
          properties.shells ||
          properties.scatter ||
          properties.texture)
      )
        throw new ParseError(
          "response needs a five-argument Surface shader without cutout, shells, texture or scatter",
          properties.response.line,
          properties.response.column,
        );
      if (
        displacement &&
        (!info ||
          info.mode === 3 ||
          properties.shells ||
          properties.coverageMode === "cutout")
      )
        throw new ParseError(
          "displacement requires a vec4 or Surface shader without shells or cutout",
          displacement.line,
          displacement.column,
        );
      if (strandOption && !strands)
        throw new ParseError(
          "grow, segments and maxBend need strands gridXZ or strands surface",
          strandOption.line,
          strandOption.column,
        );
      if (strandOption && properties.grow && properties.maxBend === undefined)
        throw new ParseError(
          "grow needs maxBend",
          strandOption.line,
          strandOption.column,
        );
      if (
        (strands || properties.maxWidth) &&
        !(
          strands &&
          properties.maxWidth &&
          properties.shells &&
          properties.lod?.[0]
        )
      ) {
        const at = strands ?? layers ?? this.current();
        throw new ParseError(
          "strands gridXZ or strands surface needs maxWidth, shells and lod with a positive near distance",
          at.line,
          at.column,
        );
      }
      if (lod && !properties.shells)
        throw new ParseError(
          "lod needs shells above zero",
          lod.line,
          lod.column,
        );
      if (layers && properties.shells) {
        if (
          !info?.surface ||
          info.arity !== 6 ||
          !properties.thickness ||
          (mode && mode.value !== "cutout")
        )
          throw new ParseError(
            "shells need a six-argument Surface shade, positive thickness and coverageMode cutout",
            layers.line,
            layers.column,
          );
        properties.coverageMode = "cutout";
      } else if (
        layers &&
        properties.thickness &&
        properties.shells === undefined
      )
        throw new ParseError(
          "thickness requires shells",
          layers.line,
          layers.column,
        );
      if (mode && !info?.surface)
        throw new ParseError(
          "coverageMode requires a Surface shader",
          mode.line,
          mode.column,
        );
      if (
        fn &&
        info?.coverage &&
        mode?.value !== "mask" &&
        mode?.value !== "blend" &&
        properties.coverageMode !== "cutout"
      )
        throw new ParseError(
          "Surface coverage requires coverageMode blend, mask or cutout",
          fn.line,
          fn.column,
        );
    }
    return properties;
  }

  /** One property statement into `properties`; false when the current token
   *  does not begin one (the caller decides what it is instead). */
  private parseProperty(properties: ShapeProperties, glsl = true): boolean {
    const token = this.current();
    switch (token.type) {
      case TokenType.POSITION:
        this.advance();
        properties.position = this.parseVectorOrExpression();
        return true;
      case TokenType.ROTATION:
        this.advance();
        properties.rotation = this.parseVectorOrExpression();
        return true;
      case TokenType.ORIENTATION:
        this.advance();
        properties.orientation = this.parseVectorOrExpression();
        return true;
      case TokenType.SIZE:
        this.advance();
        properties.size = this.parseVectorOrExpression();
        return true;
      case TokenType.COLOR:
        this.advance();
        properties.color = this.parseVectorOrExpression();
        return true;
      case TokenType.OPACITY:
        this.advance();
        properties.opacity = this.parseExpression();
        return true;
      case TokenType.MATERIAL:
        if (properties.params && this.paramSlots.has(properties.params))
          throw new ParseError(
            "A material cannot follow named params",
            token.line,
            token.column,
          );
        this.advance();
        properties.material = this.parseExpression();
        return true;
      case TokenType.METALLICITY:
      case TokenType.ROUGHNESS:
      case TokenType.GLOW:
      case TokenType.TEXTURE:
        this.advance();
        properties[String(token.value).toLowerCase() as "glow"] =
          this.parseVectorOrExpression();
        return true;
      case TokenType.DETAIL:
      case TokenType.SMOOTHING:
        this.advance();
        properties[String(token.value).toLowerCase() as "detail"] =
          this.parseExpression();
        return true;
      case TokenType.IDENTIFIER: {
        if (this.isOwnBlock(token, "finish")) {
          if (properties.finish)
            throw new ParseError("duplicate finish", token.line, token.column);
          this.advance();
          properties.finish = this.parseSceneFields("finish");
          return true;
        }
        if (this.isGrainLine(token)) {
          properties.grain = this.parseGrain();
          return true;
        }
        if (this.isNoiseLine(token)) {
          properties.noise = this.parseNoise();
          return true;
        }
        if (this.isRefractionLine(token)) {
          properties.refraction = this.parseRefraction();
          return true;
        }
        if (this.isToonLine(token)) {
          properties.toon = this.parseToon();
          return true;
        }
        if (glsl && this.isOwnBlock(token, "weathering")) {
          if (properties.weathering)
            throw new ParseError(
              "Duplicate weathering",
              token.line,
              token.column,
            );
          this.advance();
          properties.weathering = this.parseSceneFields("weathering");
          return true;
        }
        if (glsl && this.isOwnBlock(token, "imprints")) {
          if (properties.imprints)
            throw new ParseError(
              "Duplicate imprints",
              token.line,
              token.column,
            );
          this.advance();
          this.expect(TokenType.LBRACE);
          this.skipNewlines();
          properties.imprints = [];
          while (this.current().type !== TokenType.RBRACE) {
            const word = this.current();
            if (
              properties.imprints.length >= 32 ||
              !(this.isWord(word, "stamp") || this.isWord(word, "wet"))
            )
              throw new ParseError(
                "imprints takes up to 32 stamp or wet lines",
                word.line,
                word.column,
              );
            properties.imprints.push({
              ...this.parseParams(),
              wet: word.value === "wet",
            });
            this.expectEndOfStatement();
            this.skipNewlines();
          }
          if (!properties.imprints.length)
            throw new ParseError(
              "imprints needs stamp or wet",
              token.line,
              token.column,
            );
          this.advance();
          return true;
        }
        if (glsl && this.isGlslLine(token)) {
          properties.glsl = this.parseGlsl();
          return true;
        }
        if (
          glsl &&
          this.isOwnWord(token, "stock") &&
          !this.isTaken("stock") &&
          this.peek().line === token.line
        ) {
          if (properties.stock)
            throw new ParseError("Duplicate stock", token.line, token.column);
          properties.stock = this.parseParams();
          return true;
        }
        if (glsl && this.isNamedParams(token) && properties.material) {
          const mat = properties.material;
          const parent =
            mat.type === "identifier" ? this.shaders.get(mat.name) : undefined;
          if (properties.params || properties.glsl !== undefined)
            throw new ParseError(
              "Named params must follow a single material",
              token.line,
              token.column,
            );
          properties.params = this.parseNamedParams(
            parent?.properties.params ?? null,
            true,
          );
          return true;
        }
        if (glsl && this.isParamsLine(token)) {
          if (properties.params && this.paramSlots.has(properties.params))
            throw new ParseError("Duplicate params", token.line, token.column);
          properties.params = this.parseParams();
          return true;
        }
        if (glsl && this.isOwnWord(token, "surfaceMask")) {
          this.advance();
          if (properties.surfaceMask || !this.isWord(this.current(), "up"))
            throw new ParseError(
              "Use surfaceMask up once on a shape with shells",
              token.line,
              token.column,
            );
          this.advance();
          properties.surfaceMask = { line: token.line };
          return true;
        }
        if (glsl && this.isOverlayLine(token)) {
          const layer = this.parseOverlay();
          const previous = properties.overlay;
          if (layer.name && previous?.name) {
            if (previous.previous?.previous?.previous)
              throw new ParseError(
                "A shape takes up to four overlays",
                token.line,
                token.column,
              );
            layer.previous = previous;
          }
          properties.overlay = layer;
          return true;
        }
        const key = String(token.value);
        if (
          ![
            "sides",
            "radiusTop",
            "radiusBottom",
            "height",
            "innerRadius",
            "outerRadius",
            "radius",
            "name",
          ].includes(key)
        )
          return false;
        this.advance();
        properties[key as "sides"] = this.parseExpression();
        return true;
      }
      default:
        // Not a property token: the caller reads it.
        return false;
    }
  }

  private parseBlockContents(): SceneNode[] {
    return this.scoped(() => {
      this.skipNewlines();

      const nodes: SceneNode[] = [];

      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const node = this.parseStatementLine();
        if (node) {
          nodes.push(node);
        }
        this.skipNewlines();
      }

      return nodes;
    });
  }

  /** Run `parse` with the callable and block name sets scoped to it, so a
   *  `define max 5` inside a block stops shadowing the built-in at the
   *  block's closing brace — the parser-side mirror of the runtime scope. */
  private scoped<T>(parse: () => T): T {
    const shaders = this.shaders;
    this.shaders = new Map(shaders);
    const callable = this.callable;
    const rules = this.rules;
    this.rules = new Map(rules);
    const partNames = this.partNames;
    this.partNames = new Set(partNames);
    const blocks = this.blocks;
    const blockOptions = this.blockOptions;
    const values = this.values;
    const effects = this.effects;
    this.blockOptions = new Map(blockOptions);
    this.callable = new Set(callable);
    this.blocks = new Set(blocks);
    this.values = new Set(values);
    this.effects = new Map(effects);
    try {
      return parse();
    } finally {
      this.effects = effects;
      this.callable = callable;
      this.shaders = shaders;
      this.rules = rules;
      this.partNames = partNames;
      this.blocks = blocks;
      this.blockOptions = blockOptions;
      this.values = values;
    }
  }

  private parseBlock(): SceneNode[] {
    this.expect(TokenType.LBRACE);
    const nodes = this.parseBlockContents();
    this.expect(TokenType.RBRACE);
    return nodes;
  }

  private parseDecal(props: ShapeProperties): boolean {
    const token = this.current();
    if (!this.isOwnBlock(token, "decal")) return false;

    this.advance();
    const fields = this.parseSceneFields("decal");
    (props.decal ??= []).push(fields);
    const keys = new Set(["texture", "position", "size", "crop"]);
    for (const field of fields)
      if (!keys.delete(field.name))
        throw new ParseError(
          "Unknown or duplicate decal field " + field.name,
          token.line,
          token.column,
        );
    keys.delete("crop");
    if (keys.size)
      throw new ParseError(
        "decal needs texture, position and size",
        token.line,
        token.column,
      );
    return true;
  }

  // Keep the polygon/value grammar for ordinary meshes, including user
  // definitions called vertices or faces. Only direct data blocks opt in.
  private indexedBody(): boolean {
    let depth = 0;
    for (let i = this.pos; i < this.tokens.length; i++) {
      const t = this.at(i);
      if (t.type === TokenType.LBRACE) depth++;
      else if (t.type === TokenType.RBRACE && --depth === 0) break;
      else if (
        depth === 1 &&
        (i === this.pos + 1 || this.at(i - 1).type === TokenType.NEWLINE) &&
        t.type === TokenType.IDENTIFIER &&
        !this.blocks.has(String(t.value))
      ) {
        const next = this.at(i + 1).type;
        if (
          (t.value === "vertices" || t.value === "faces") &&
          next === TokenType.LBRACE
        )
          return true;
        if (t.value === "geometry" && next === TokenType.STRING) return true;
      }
    }
    return false;
  }

  private parseVertex(properties: ShapeProperties) {
    const { line, column } = this.advance();
    if (properties.vertex)
      throw new ParseError("Duplicate vertex", line, column);
    if (properties.wind)
      throw new ParseError("Use only one of wind and vertex", line, column);
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const options: Partial<NonNullable<ShapeProperties["vertex"]>> = {};
    while (this.current().type !== TokenType.RBRACE) {
      const field = this.current();
      const key = field.value;
      if (
        field.type !== TokenType.IDENTIFIER ||
        (key !== "glsl" &&
          key !== "params" &&
          key !== "maxOffset" &&
          key !== "duration")
      )
        throw new ParseError(
          "vertex takes glsl, params, maxOffset and duration",
          field.line,
          field.column,
        );
      if (options[key] !== undefined)
        throw new ParseError(
          "Duplicate vertex " + key,
          field.line,
          field.column,
        );
      if (key === "params") options.params = this.parseParams();
      else {
        this.advance();
        if (key === "glsl") {
          const source = this.expect(TokenType.STRING);
          try {
            options.glsl = normalizeDeform(String(source.value));
          } catch (error) {
            throw new ParseError(
              error instanceof Error ? error.message : String(error),
              source.line,
              source.column,
            );
          }
        } else options[key] = this.parseExpression();
      }
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.advance();
    const { glsl, maxOffset } = options;
    if (!glsl || !maxOffset)
      throw new ParseError("vertex needs glsl and maxOffset", line, column);
    properties.vertex = { ...options, line, column, glsl, maxOffset };
  }

  /** Only the three surface kinds that accept material scatter take wind. */
  private parseDeformation(properties: ShapeProperties): boolean {
    if (this.isOwnBlock(this.current(), "vertex")) {
      this.parseVertex(properties);
      return true;
    }
    const token = this.current();
    if (!this.isOwnBlock(token, "wind")) return false;
    const { line, column } = this.advance();
    if (properties.wind) throw new ParseError("Duplicate wind", line, column);
    if (properties.vertex)
      throw new ParseError("Use only one of wind and vertex", line, column);
    const wind: NonNullable<ShapeProperties["wind"]> = { line, column };
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (this.current().type !== TokenType.RBRACE) {
      const field = this.current();
      const key = field.value;
      if (
        field.type !== TokenType.IDENTIFIER ||
        (key !== "direction" &&
          key !== "amplitude" &&
          key !== "period" &&
          key !== "wavelength" &&
          key !== "gust" &&
          key !== "stiffness")
      )
        throw new ParseError(
          "wind takes direction, amplitude, period, wavelength, stiffness and gust",
          field.line,
          field.column,
        );
      if (wind[key] !== undefined)
        throw new ParseError("Duplicate wind " + key, field.line, field.column);
      this.advance();
      if (key === "direction")
        wind.direction = [
          this.parsePathValue(),
          this.parsePathValue(),
          this.parsePathValue(),
        ];
      else wind[key] = this.parseExpression();
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.advance();
    properties.wind = wind;
    return true;
  }

  private parseMesh(): MeshNode {
    if (this.current().type !== TokenType.LBRACE || !this.indexedBody())
      return { type: "mesh", children: this.parseBlock() };
    const start = this.expect(TokenType.LBRACE);
    const properties: ShapeProperties = {};
    let vertices: number[][] | undefined;
    let faces: number[][] | undefined;
    const fail = (t: Token, message: string) =>
      new ParseError("Indexed mesh: " + message, t.line, t.column);
    const rows = (count: number) => {
      this.expect(TokenType.LBRACE);
      const result: number[][] = [];
      this.skipNewlines();
      while (this.current().type !== TokenType.RBRACE) {
        const first = this.current();
        const row: number[] = [];
        for (let i = 0; i < count; i++) {
          const negative = this.current().type === TokenType.MINUS;
          if (negative) this.advance();
          if (this.current().type !== TokenType.NUMBER)
            throw fail(
              first,
              count === 5
                ? "expected X Y Z U V"
                : "expected three vertex indices",
            );
          row.push((negative ? -1 : 1) * Number(this.advance().value));
        }
        if (count === 3 && row.some((v) => !Number.isInteger(v) || v < 0))
          throw fail(first, "indices must be nonnegative integers");
        this.expectEndOfStatement();
        result.push(row);
        this.skipNewlines();
      }
      this.advance();
      return result;
    };
    this.scoped(() => {
      while (true) {
        Object.assign(properties, this.parseProperties());
        const t = this.current();
        if (t.type === TokenType.RBRACE) break;
        if (this.parseDeformation(properties)) {
          this.expectEndOfStatement();
          this.skipNewlines();
          continue;
        }
        if (this.isWord(t, "geometry")) {
          if (vertices || faces)
            throw fail(t, "geometry and inline data are exclusive");
          this.advance();
          const value = this.expect(TokenType.STRING);
          try {
            ({ vertices, faces } = decodeGeometry(String(value.value)));
          } catch (error) {
            throw fail(
              t,
              error instanceof Error ? error.message : String(error),
            );
          }
        } else if (this.isWord(t, "vertices")) {
          if (vertices) throw fail(t, "duplicate vertices");
          this.advance();
          vertices = rows(5);
        } else if (this.isWord(t, "faces")) {
          if (faces) throw fail(t, "duplicate faces");
          this.advance();
          faces = rows(3);
        } else
          throw fail(
            t,
            "expected vertices and faces or geometry, without polygons",
          );
        this.expectEndOfStatement();
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    if (!vertices || vertices.length < 3 || !faces?.length)
      throw fail(start, "expected at least three vertices and one face");
    for (const row of vertices) {
      if (row.some((v) => !Number.isFinite(Math.fround(v))))
        throw fail(start, "coordinates must be finite float32 values");
      if (row.slice(3).some((v) => v < 0 || v > 1))
        throw fail(start, "UV coordinates must be in 0..1");
    }
    const count = vertices.length;
    for (const face of faces) {
      if (face.some((v) => !Number.isInteger(v) || v < 0 || v >= count))
        throw fail(start, "vertex index out of range (0.." + (count - 1) + ")");
      if (face[0] === face[1] || face[1] === face[2] || face[0] === face[2])
        throw fail(start, "a face needs three distinct indices");
    }
    return {
      type: "mesh",
      children: [],
      indexed: { vertices, faces, properties },
    };
  }

  private parseShape(primitive: ShapePrimitive): ShapeNode {
    this.advance(); // consume primitive token

    const properties: ShapeProperties = {};
    let points: PathCommand[] | undefined;

    if (this.current().type === TokenType.LBRACE) {
      this.expect(TokenType.LBRACE);
      this.scoped(() => {
        // A polygon block may list its vertices — `point`, `color`, loops and
        // defines — beside the usual properties.
        while (
          this.current().type !== TokenType.RBRACE &&
          this.current().type !== TokenType.EOF
        ) {
          Object.assign(properties, this.parseProperties());
          const token = this.current();
          if (token.type === TokenType.RBRACE || token.type === TokenType.EOF)
            break;
          if (
            this.parseDeformation(properties) ||
            this.parseDecal(properties)
          ) {
            this.expectEndOfStatement();
            this.skipNewlines();
            continue;
          }
          if (primitive !== "polygon")
            throw new ParseError(
              `Unexpected token in ${primitive}: ${token.type}`,
              token.line,
              token.column,
            );
          (points ??= []).push(this.parsePathCommand("polygon"));
          this.expectEndOfStatement();
          this.skipNewlines();
        }
      });
      this.expect(TokenType.RBRACE);
    }

    return {
      type: "shape",
      primitive,
      properties,
      ...(points === undefined ? {} : { points }),
    };
  }

  private parseCSG(
    operation: "union" | "difference" | "intersection" | "xor" | "stencil",
  ): CSGNode {
    const { line } = this.advance(); // consume operation token

    const children = this.parseBlock();

    return {
      type: "csg",
      operation,
      children,
      line,
    };
  }

  /** `for [name in] <range or tuple> { … }`. The range is an ordinary
   *  expression (`1 to n step 2`, or a symbol holding one), so `for 1 to 5`
   *  and `for i in loops` read the same way. */
  private parseForLoop(): ForLoopNode {
    this.advance(); // consume 'for'
    const { variable, iterable } = this.parseLoopHeader();
    // The loop variable shadows a function of the same name inside the body.
    const body = this.scoped(() => {
      this.bindName(variable);
      return this.parseBlock();
    });
    return { type: "for", variable, iterable, body };
  }

  /** A keyword that a binding in scope has claimed as a value — a shape,
   *  builder or control-flow word used as a parameter or loop variable.
   *  Property and transform commands (`size`, `color`, `scale`, …) are not
   *  included: `define size 1 2` must not turn a later `size` command into a
   *  value, and inside a block they are read as properties anyway. */
  private isBoundKeyword(token: Token): boolean {
    return (
      BINDABLE_KEYWORD_TOKENS.has(token.type) &&
      typeof token.value === "string" &&
      this.values.has(token.value)
    );
  }

  /** A name bound in the current scope — loop variable, parameter, option —
   *  is a value there: not a callable, and not the shape it may spell. */
  private bindName(name: string): void {
    this.shaders.delete(name);
    this.callable.delete(name);
    this.values.add(name);
  }

  private parseLoopHeader(): { variable: string; iterable: Expression } {
    let variable = "_i";
    // Any symbol name may be the loop variable, a keyword's spelling included.
    const token = this.current();
    if (
      typeof token.value === "string" &&
      /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token.value) &&
      this.peek().type === TokenType.IN
    ) {
      variable = token.value;
      this.advance();
      this.advance();
    }
    return { variable, iterable: this.parseExpression() };
  }

  private parseIf(): IfNode {
    this.advance(); // consume 'if'

    const condition = this.parseExpression();
    const thenBody = this.parseBlock();

    let elseBody: SceneNode[] | undefined;

    this.skipNewlines();

    if (this.current().type === TokenType.ELSE) {
      this.advance();
      this.skipNewlines();

      // Check for 'else if'
      if (this.current().type === TokenType.IF) {
        elseBody = [this.parseIf()];
      } else {
        elseBody = this.parseBlock();
      }
    }

    return {
      type: "if",
      condition,
      thenBody,
      ...(elseBody === undefined ? {} : { elseBody }),
    };
  }

  private parseSwitch(): SwitchNode {
    this.advance(); // consume 'switch'

    const value = this.parseExpression();

    this.expect(TokenType.LBRACE);
    this.skipNewlines();

    const cases: Array<{ values: Expression[]; body: SceneNode[] }> = [];
    let defaultCase: SceneNode[] | undefined;

    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        if (this.current().type === TokenType.CASE) {
          this.advance();

          const caseValues: Expression[] = [];
          caseValues.push(this.parseExpression());

          // Multiple values for same case
          while (
            this.current().type !== TokenType.NEWLINE &&
            this.current().type !== TokenType.LBRACE &&
            this.current().type !== TokenType.EOF
          ) {
            caseValues.push(this.parseExpression());
          }

          this.skipNewlines();

          // Case body can be a block or statements until next case
          let caseBody: SceneNode[];
          if (this.current().type === TokenType.LBRACE) {
            caseBody = this.parseBlock();
          } else {
            caseBody = [];
            while (
              this.current().type !== TokenType.CASE &&
              this.current().type !== TokenType.ELSE &&
              this.current().type !== TokenType.RBRACE &&
              this.current().type !== TokenType.EOF
            ) {
              const node = this.parseStatementLine();
              if (node) caseBody.push(node);
              this.skipNewlines();
            }
          }

          cases.push({ values: caseValues, body: caseBody });
        } else if (this.current().type === TokenType.ELSE) {
          this.advance();
          this.skipNewlines();

          if (this.current().type === TokenType.LBRACE) {
            defaultCase = this.parseBlock();
          } else {
            defaultCase = [];
            while (
              this.current().type !== TokenType.CASE &&
              this.current().type !== TokenType.RBRACE &&
              this.current().type !== TokenType.EOF
            ) {
              const node = this.parseStatementLine();
              if (node) defaultCase.push(node);
              this.skipNewlines();
            }
          }
        } else {
          this.skipNewlines();
          if (
            this.current().type !== TokenType.CASE &&
            this.current().type !== TokenType.ELSE &&
            this.current().type !== TokenType.RBRACE
          ) {
            this.advance(); // skip unexpected token
          }
        }

        this.skipNewlines();
      }
    });

    this.expect(TokenType.RBRACE);

    return {
      type: "switch",
      value,
      cases,
      ...(defaultCase === undefined ? {} : { defaultCase }),
    };
  }

  private parseDefine(part?: "export" | "import"): DefineNode {
    const declaration = this.advance(); // consume 'define'

    const nameToken = this.expectIdentifier();
    const name = nameToken.value as string;

    if (this.partNames.has(name))
      throw new ParseError(
        "Duplicate part name " + name,
        nameToken.line,
        nameToken.column,
      );
    if (part) this.partNames.add(name);
    // `shader {` and `aurora {`, unless the script gave the word a meaning;
    // a part may say `material {`, which elsewhere stays the plain value.
    const word = this.current();
    const braced = this.peek().type === TokenType.LBRACE;
    if (
      braced &&
      this.isWord(word, "sound") &&
      (part || !this.isTaken("sound"))
    ) {
      if (this.isTaken(name) || nameToken.type !== TokenType.IDENTIFIER)
        throw new ParseError(
          "A sound needs a unique name",
          nameToken.line,
          nameToken.column,
        );
      this.advance();
      this.expect(TokenType.LBRACE);
      this.skipNewlines();
      if (this.current().value !== "score")
        throw new ParseError("Expected sound score", word.line, word.column);
      this.advance();
      const json = this.expect(TokenType.STRING);
      this.skipNewlines();
      this.expect(TokenType.RBRACE);
      try {
        return {
          type: "define",
          name,
          ...(part ? { part } : {}),
          rule: "sound",
          sound: parseSoundScore(String(json.value)),
        };
      } catch (e) {
        throw new ParseError(
          e instanceof Error ? e.message : String(e),
          json.line,
          json.column,
        );
      }
    }
    if (
      part &&
      braced &&
      word.type !== TokenType.STRING &&
      ["scatter", "motion", "behavior"].includes(String(word.value))
    ) {
      const rule = word.value as RuleKind;
      if (
        this.isTaken(name) ||
        nameToken.type !== TokenType.IDENTIFIER ||
        name === "Boids"
      )
        throw new ParseError(
          "A rule needs a unique name other than Boids",
          nameToken.line,
          nameToken.column,
        );
      const node = this.scoped(() => {
        this.rules.clear();
        this.blocks.clear();
        this.values.clear();
        this.callable = new Set(BUILT_IN_FUNCTION_NAMES);
        if (rule === "scatter") return this.parseScatter(true);
        if (rule === "behavior") return this.parseSwarm(true);
        let i = this.pos + 2;
        while (this.at(i).type === TokenType.NEWLINE) i++;
        if (["dance", "face", "life"].some((k) => this.isWord(this.at(i), k))) {
          this.advance();
          this.expect(TokenType.LBRACE);
          const actor: RigNode = {
            type: "rig",
            kind: "anime",
            options: {},
            children: [],
            properties: {},
          };
          this.skipNewlines();
          while (this.current().type !== TokenType.RBRACE) {
            const t = this.current();
            if (this.isWord(t, "face") && !actor.face)
              actor.face = this.parseRigFace();
            else if (this.isWord(t, "dance") && !actor.dance)
              actor.dance = this.parseRigDance();
            else if (this.isWord(t, "life") && !actor.life)
              actor.life = this.parseRigLife();
            else
              throw new ParseError(
                "An acting motion accepts one face, dance and life block each",
                t.line,
                t.column,
              );
            this.skipNewlines();
          }
          this.advance();
          return actor;
        }
        return this.parseAnimate(true);
      });
      try {
        validateRule(node);
      } catch (e) {
        throw new ParseError(
          String(e instanceof Error ? e.message : e),
          word.line,
          word.column,
        );
      }
      this.rules.set(name, node);
      return {
        type: "define",
        name,
        part,
        rule,
        ...(node.type === "rig" ? { acting: true as const } : {}),
      };
    }
    const shader =
      braced &&
      (this.isWord(word, "shader") ||
        (part && word.type === TokenType.MATERIAL))
        ? "material"
        : braced && this.isWord(word, "aurora")
          ? "aurora"
          : undefined;
    const kind =
      shader && !this.isTaken(String(word.value)) ? shader : undefined;
    const effect = kind ? undefined : this.effectWord(word);
    this.effects.delete(name);
    this.shaders.delete(name);
    if (effect) return this.parseEffectDefine(nameToken, effect, part);
    // `export define Tower generator {`: the word says what the block is and
    // changes nothing of how it is read. (Only on a part: it was never a block's
    // second word, so no script's own `generator` is taken from it.)
    // A pinned import keeps the word (`part define High generator {`, which
    // `linkParts` writes), so what is called is still known to be one.
    const generator =
      !!part && !kind && braced && this.isWord(word, "generator");
    if (generator) this.advance();
    if (
      part &&
      ((!kind && this.current().type !== TokenType.LBRACE) ||
        this.isTaken(name) ||
        nameToken.type !== TokenType.IDENTIFIER)
    )
      throw new ParseError(
        "A part needs a unique block name",
        nameToken.line,
        nameToken.column,
      );
    if (kind) {
      this.advance();
      const node: DefineNode = { type: "define", name, shader: kind };
      if (part) node.part = part;
      const parents = this.shaders;
      let template: ShaderTemplate | undefined;
      // Only a variant's explicit parent may come from outside the braces.
      this.scoped(() => {
        this.shaders.clear();
        this.partNames = new Set();
        this.rules.clear();
        this.blocks = new Set();
        this.values = new Set();
        this.callable = new Set(BUILT_IN_FUNCTION_NAMES);
        let bad: string | undefined;
        if (kind === "aurora") {
          node.fields = this.parseSceneFields(kind);
          bad = node.fields.find(
            (f, i, all) =>
              !AURORA_FIELDS.test(f.name) ||
              all.findIndex((g) => g.name === f.name) < i,
          )?.name;
        } else {
          const start = this.advance();
          this.skipNewlines();
          if (this.current().type === TokenType.MATERIAL) {
            const key = this.advance();
            const base = this.expectIdentifier();
            const parent = parents.get(String(base.value));
            this.expectEndOfStatement();
            this.skipNewlines();
            if (
              (!this.isParamsLine(this.current()) &&
                !this.isNamedParams(this.current())) ||
              part === "import"
            )
              throw new ParseError(
                "A material cannot take `material` except as a shader variant with params",
                key.line,
                key.column,
              );
            const first = this.current();
            const params = this.isNamedParams(first)
              ? this.parseNamedParams(parent?.properties.params ?? null)
              : this.parseParams();
            const last = this.current();
            this.expectEndOfStatement();
            this.skipNewlines();
            this.expect(TokenType.RBRACE);
            if (!parent?.properties.glsl)
              throw new ParseError(
                "A shader variant needs an earlier GLSL shader or pinned shader import: " +
                  base.value,
                base.line,
                base.column,
              );
            if (glslInfo(parent.properties.glsl).arity < 5)
              throw new ParseError(PARAMS_OF_THREE, first.line, first.column);
            template = {
              ...parent,
              properties: { ...parent.properties, params },
            };
            node.value = { type: "material", properties: template.properties };
            if (part === "export")
              this.variant?.(
                name,
                parent,
                first,
                last,
                this.paramSlots.get(params),
              );
            return;
          }
          const omit: [Token, Token][] = [];
          const properties = this.parseProperties(true, omit);
          const end = this.expect(TokenType.RBRACE);
          const material = materialSubset(properties);
          template = {
            properties: material,
            start,
            end,
            omit,
            ...(part === "import" ? { importedAt: declaration } : {}),
          };
          bad = Object.keys(properties).find((key) => !(key in material));
          // Read with the whole block: `params` may stand before `glsl`.
          const { params } = material;
          if (
            params &&
            (material.glsl
              ? glslInfo(material.glsl).arity < 5
              : !material.scatter)
          )
            throw new ParseError(
              material.glsl ? PARAMS_OF_THREE : PARAMS_OF_NONE,
              params.line,
              params.column,
            );
          node.value = { type: "material", properties: material };
        }
        if (bad !== undefined)
          throw new ParseError(
            `A ${kind} cannot take \`${bad}\``,
            word.line,
            word.column,
          );
      });
      this.bindName(name);
      if (template) this.shaders.set(name, template);
      return node;
    }
    // `define name(a b) { … }` — a function with a return value
    if (
      this.current().type === TokenType.LPAREN &&
      !this.current().precedingWhitespace
    ) {
      return this.parseFunctionDefine(name);
    }

    // Check if this is a custom shape definition with a block
    if (this.current().type === TokenType.LBRACE) {
      // This is a custom shape definition
      this.blocks.add(name);
      this.callable.delete(name);
      this.advance(); // consume '{'

      const options: OptionNode[] = [];
      // Shared with the body's scope, so a call of the block inside itself
      // sees the options declared above it.
      const declared = new Set<string>();
      this.blockOptions.set(name, declared);
      const body: SceneNode[] = [];

      this.scoped(() => {
        if (part) {
          this.shaders.clear();
          this.partNames = new Set();
          this.rules.clear();
          this.effects = new Map();
          this.blocks = new Set();
          this.values = new Set();
          this.callable = new Set(BUILT_IN_FUNCTION_NAMES);
        }
        while (
          this.current().type !== TokenType.RBRACE &&
          this.current().type !== TokenType.EOF
        ) {
          // Each `option` / body statement sits on its own line, and NEWLINE
          // tokens now survive to the parser (they carry the case boundaries the
          // switch form needs), so consume them here rather than handing one to
          // `parseNode()`.
          this.skipNewlines();
          if (
            this.current().type === TokenType.RBRACE ||
            this.current().type === TokenType.EOF
          )
            break;
          // Check for option declarations
          if (this.current().type === TokenType.OPTION) {
            this.advance(); // consume 'option'

            const optionName = this.expectIdentifier().value as string;
            const defaultValue = this.parseVectorOrExpression();
            // An option is a symbol in the body, shadowing a function of that name.
            this.bindName(optionName);
            declared.add(optionName);

            options.push({
              type: "option",
              name: optionName,
              defaultValue,
            });
            this.expectEndOfStatement();
          } else {
            // Parse regular scene nodes
            const node = this.parseStatementLine();
            if (node) {
              body.push(node);
            }
          }
        }
      });

      this.expect(TokenType.RBRACE);
      if (generator && !options.length)
        throw new ParseError(
          `A generator is made from its inputs: \`${name}\` needs at least one \`option\` line (without one, write \`export define ${name} { … }\`)`,
          nameToken.line,
          nameToken.column,
        );

      return {
        type: "define",
        name,
        ...(part ? { part } : {}),
        ...(generator ? { generator: true as const } : {}),
        options,
        body,
      };
    }

    // Parse the value - a single expression, a space-separated tuple, or a shape.
    this.refuseUnsupported();
    const value = this.parseVectorOrExpression();
    this.callable.delete(name);
    this.values.add(name);

    return {
      type: "define",
      name,
      value,
    };
  }

  /** `particles KIND {`, `water {` or `clouds {` after a `define`'s name,
   *  unless the script gave the word a meaning. */
  private effectWord(word: Token): EffectKind | undefined {
    const next = this.peek();
    for (const effect of [
      "effect",
      "particles",
      "water",
      "surface",
      "clouds",
      "volume",
    ] as const)
      if (this.isWord(word, effect) && !this.isTaken(effect)) {
        const open = effect === "particles" ? this.peek(2) : next;
        return open.type === TokenType.LBRACE &&
          next.line === word.line &&
          (effect !== "particles" || danceWord(next) !== undefined)
          ? effect
          : undefined;
      }
    return undefined;
  }

  /** `define Spray particles glow { … }`, `define Surf water { … }`, `define
   *  Mist clouds { … }`: the lines of an effect block, kept for the blocks
   *  that name it. It draws nothing, and nothing outside its braces has a
   *  meaning inside them. */
  private parseEffectDefine(
    nameToken: Token,
    effect: EffectKind,
    part?: "export" | "import",
  ): DefineNode {
    const name = String(nameToken.value);
    const refuse = (why: string, at: Token = nameToken): ParseError =>
      new ParseError(why, at.line, at.column);
    if (
      nameToken.type !== TokenType.IDENTIFIER ||
      this.isTaken(name) ||
      name === effect
    )
      throw refuse(`A \`${effect}\` definition needs a unique name`);
    this.advance(); // the effect's word
    const node: DefineNode = { type: "define", name, shader: effect };
    if (part) node.part = part;
    const outer = this.effects;
    this.scoped(() => {
      this.shaders.clear();
      this.partNames = new Set();
      this.rules.clear();
      this.blocks = new Set();
      this.values = new Set();
      this.callable = new Set(BUILT_IN_FUNCTION_NAMES);
      this.effects = new Map();
      if (effect === "particles") {
        const kind = this.advance();
        // One definition is not made from another (or from itself).
        if (kind.value === name || outer.has(String(kind.value)))
          throw refuse(
            `\`${name}\` needs a kind of \`particles\` (\`glow\`, \`confetti\`), not the definition \`${String(kind.value)}\``,
            kind,
          );
        node.kind = String(kind.value);
        node.lines = this.parseParticleLines();
      } else if (effect === "effect") {
        this.expect(TokenType.LBRACE);
        this.skipNewlines();
        node.emitters = [];
        let cost = 0;
        node.fixtures = [];
        let phase: { start: number; end: number } | undefined;
        let phaseCost = 0;
        while (
          !!phase ||
          this.isWord(this.current(), "phase") ||
          this.isParticlesBlock(this.current()) ||
          /^(sphere|cube|cylinder|cone|torus|light|volume)$/.test(
            String(this.current().value),
          )
        ) {
          if (this.isWord(this.current(), "phase")) {
            const at = this.advance();
            if (phase) throw refuse("Effect phases cannot nest", at);
            const start = Number(this.expect(TokenType.NUMBER).value);
            const duration = Number(this.expect(TokenType.NUMBER).value);
            const end = start + duration;
            if (!(start >= 0 && end > start && end <= 100000))
              throw refuse(
                "Use phase OFFSET DURATION with a nonnegative offset and positive duration ending by 100000 seconds",
                at,
              );
            this.expect(TokenType.LBRACE);
            this.skipNewlines();
            phase = { start, end };
            phaseCost = ++cost;
            continue;
          }
          if (phase && this.current().type === TokenType.RBRACE) {
            if (cost === phaseCost)
              throw refuse("Empty effect phase", this.current());
            this.advance();
            phase = undefined;
            this.expectEndOfStatement();
            this.skipNewlines();
            continue;
          }
          if (!this.isParticlesBlock(this.current())) {
            const at = this.current();
            if (
              !/^(sphere|cube|cylinder|cone|torus|light|volume)$/.test(
                String(at.value),
              )
            )
              throw refuse("Unsupported effect phase component", at);
            if (this.peek().type !== TokenType.LBRACE)
              throw refuse("Use a literal block inside an effect", at);
            const child = this.parseStatementLine();
            if (child?.type === "shape") {
              const keys = Object.keys(child.properties);
              if (
                child.children?.length ||
                child.points ||
                keys.some(
                  (k) =>
                    ![
                      "position",
                      "orientation",
                      "size",
                      "color",
                      "glow",
                      "roughness",
                      "metallicity",
                      "opacity",
                    ].includes(k),
                )
              )
                throw refuse(
                  "Use simple static primitives inside an effect",
                  at,
                );
              cost += keys.length + 1;
            } else if (
              child?.type === "light" ||
              (child?.type === "nature" && child.kind === "volume")
            ) {
              const names = child.fields.map((f) => f.name);
              if (
                !names.includes("position") ||
                names.length !== new Set(names).size ||
                child.fields.some((f) => f.key) ||
                (child.type === "light" &&
                  (child.unread ||
                    !names.includes("falloff") ||
                    names.some(
                      (k) =>
                        !["color", "colour", "position", "falloff"].includes(k),
                    ))) ||
                (child.type === "nature" && !names.includes("size"))
              )
                throw refuse(
                  "An effect needs a positioned point light with finite falloff range or a positioned volume with size",
                  at,
                );
              cost += names.length + 1;
            } else throw refuse("Unsupported effect component", at);
            if (cost > MAX_EFFECT_LINES)
              throw refuse("Too many effect fields", at);
            if (phase) child.effectPhase = phase;
            node.fixtures.push(child);
            this.skipNewlines();
            continue;
          }
          const emitter = this.parseParticles();
          if (
            !["glow", "stars", "confetti"].includes(emitter.kind) ||
            emitter.lines.some(
              (l) =>
                l.name === "surface" ||
                l.name === "morphsurface" ||
                l.name === "follow",
            )
          )
            throw refuse(
              "An effect needs self-contained glow, stars or confetti emitters",
            );
          cost += 1 + emitter.lines.length;
          if (cost > MAX_EFFECT_LINES)
            throw refuse(
              "An effect holds up to " +
                MAX_EFFECT_LINES +
                " emitter headers and lines",
            );
          if (phase) emitter.effectPhase = phase;
          node.emitters.push(emitter);
          this.expectEndOfStatement();
          this.skipNewlines();
        }
        node.effectCost = cost;
        if (!node.emitters.length || this.current().type !== TokenType.RBRACE)
          throw refuse(
            "An effect requires particles and allows simple primitives, point lights and volumes",
            this.current(),
          );
        this.advance();
      } else node.fields = this.parseSceneFields(effect);
    });
    const lines = node.lines ?? node.fields ?? [];
    if (lines.length > MAX_EFFECT_LINES)
      throw refuse(
        `\`${name}\` has ${lines.length} lines, and a definition holds up to ${MAX_EFFECT_LINES}`,
      );
    const twice = lines.find(
      (each, i) =>
        (effect !== "particles" || !/^(burst|color)$/.test(each.name)) &&
        lines.findIndex((other) => other.name === each.name) < i,
    );
    if (twice || node.fields?.some((field) => field.key))
      throw refuse(
        twice
          ? `\`${name}\` has \`${twice.name}\` twice: a definition takes it once`
          : `\`${name}\` cannot take a \`key\``,
      );
    this.effects.set(name, node);
    return node;
  }

  /** The definition `name` stands for where a `word` block names it: its
   *  lines, counted against what a script's uses may expand to. */
  private useEffect(word: EffectKind, name: Token): DefineNode {
    const found = this.effects.get(String(name.value));
    const refuse = (why: string): ParseError =>
      new ParseError(why, name.line, name.column);
    if (!found)
      throw refuse(
        `Unknown \`${word}\` definition \`${String(name.value)}\`: \`define ${String(name.value)} ${word} { … }\` comes before its use`,
      );
    if (found.shader !== word)
      throw refuse(
        `\`${found.name}\` is a \`${found.shader}\` definition: write \`${found.shader} ${found.name} { … }\`, not \`${word} ${found.name}\``,
      );
    this.expanded += found.effectCost ?? 0;
    this.expanded += (found.lines ?? found.fields ?? []).length + 1;
    if (this.expanded > MAX_EFFECT_EXPANSION)
      throw refuse(
        `Effect definitions are used for more than ${MAX_EFFECT_EXPANSION} lines in all: use them less often`,
      );
    return found;
  }

  /** `water Surf { … }` or `clouds Mist { … }`: the definition's fields, and
   *  the block's own over them. */
  private parseEffectUse(token: Token): SceneNode | undefined {
    const name = this.peek();
    const word = (["water", "surface", "clouds", "volume"] as const).find(
      (each) => this.isWord(token, each),
    );
    if (
      !word ||
      this.isTaken(word) ||
      name.line !== token.line ||
      name.type !== TokenType.IDENTIFIER ||
      this.peek(2).type !== TokenType.LBRACE
    )
      return undefined;
    this.advance();
    const found = this.useEffect(word, this.advance());
    return {
      type: "nature",
      kind: word,
      line: token.line,
      fields: overrideLines(found.fields ?? [], this.parseSceneFields(word)),
    };
  }

  /** An upstream command this renderer lacks, named instead of failing on
   *  the brace that follows it. */
  private refuseUnsupported(): void {
    const token = this.current();
    const unsupported =
      token.type === TokenType.IDENTIFIER
        ? unsupportedMessage(String(token.value))
        : undefined;
    if (unsupported !== undefined)
      throw new ParseError(unsupported, token.line, token.column);
  }

  /** Whether `token` opens a statement rather than an expression — used where
   *  either may appear, such as a function body. */
  private startsStatement(token: Token): boolean {
    if (this.isBoundKeyword(token)) return false;
    if (STATEMENT_TOKENS.has(token.type))
      return !(
        token.type === TokenType.MATERIAL &&
        this.peek().type === TokenType.LBRACE
      );
    if (token.type !== TokenType.IDENTIFIER) return false;
    const name = String(token.value);
    return (
      this.blocks.has(name) ||
      isSceneBlock(name) ||
      this.isGrainLine(token) ||
      this.isNoiseLine(token) ||
      this.isBevelBlock(token) ||
      this.isTubeBlock(token) ||
      this.isSmoothUnionBlock(token) ||
      this.isSubdivisionBlock(token) ||
      this.isParametricBlock(token) ||
      this.deformBlock(token) !== undefined ||
      this.modifierBlock(token) !== undefined ||
      this.isScatterBlock(token) ||
      this.isAnimateBlock(token) ||
      this.isSkeletonBlock(token) ||
      this.isRigBlock(token) ||
      this.isSkinnedBlock(token) ||
      this.namedBlock(token) !== undefined ||
      this.physicsBlock(token) !== undefined ||
      this.isSwarmBlock(token) ||
      this.isSoundCall(token) ||
      this.isJingleBlock(token) ||
      this.isFormationBlock(token) ||
      this.isOwnBlock(token, "overlay") ||
      this.isOwnBlock(token, "irradiance") ||
      this.isOwnBlock(token, "postprocess") ||
      [
        "water",
        "surface",
        "cloth",
        "smoke",
        "sky",
        "clouds",
        "volume",
        "rainbow",
        "tree",
        "grass",
        "terrain",
        "snowfield",
        "cottage",
        "snowpine",
        "ridge",
      ].some((k) => this.isOwnBlock(token, k)) ||
      this.isParticlesBlock(token) ||
      this.isDialogueBlock(token) ||
      unsupportedMessage(name) !== undefined
    );
  }

  /** The body holds statements — `define`s, and shapes the function builds —
   *  and may end in the expression it returns. A function with no result
   *  expression returns what its statements built. */
  private parseFunctionDefine(name: string): DefineNode {
    this.expect(TokenType.LPAREN);
    const params: string[] = [];
    while (this.current().type !== TokenType.RPAREN) {
      const token = this.current();
      if (
        typeof token.value !== "string" ||
        !/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token.value)
      ) {
        throw new ParseError(
          "Expected a parameter name",
          token.line,
          token.column,
        );
      }
      params.push(token.value);
      this.advance();
    }
    this.expect(TokenType.RPAREN);
    // Registered before the body so a function may call itself.
    this.callable.add(name);
    this.expect(TokenType.LBRACE);
    const { body, value } = this.scoped(() => {
      for (const param of params) this.bindName(param);
      this.skipNewlines();
      const statements: SceneNode[] = [];
      let result: Expression | undefined;
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        if (this.startsStatement(token)) {
          const node = this.parseStatementLine();
          if (node) statements.push(node);
        } else {
          const written = this.parseVectorOrExpression();
          const ended = this.current().type === TokenType.NEWLINE;
          this.skipNewlines();
          if (this.current().type === TokenType.RBRACE) result = written;
          // A call or a name on a line that is not the last is a statement,
          // as it is in a block: what it builds is collected with the rest
          // (`leaf(1)` then `leaf(2)`), and is not taken for the result.
          else if (ended && written.type === "call")
            statements.push({ type: "expression", value: written });
          else if (ended && written.type === "identifier")
            statements.push({
              type: "customShape",
              name: written.name,
              properties: {},
            });
          else {
            throw new ParseError(
              `Function \`${name}\`: the expression it returns must be its last line`,
              this.current().line,
              this.current().column,
            );
          }
        }
        this.skipNewlines();
      }
      if (statements.length === 0 && result === undefined) {
        throw new ParseError(
          `Function \`${name}\` must build a shape or end with the expression it returns`,
          this.current().line,
          this.current().column,
        );
      }
      return { body: statements, value: result };
    });
    this.expect(TokenType.RBRACE);
    return {
      type: "define",
      name,
      params,
      body,
      ...(value === undefined ? {} : { value }),
    };
  }

  private parseDetail(): DetailNode {
    this.advance(); // consume 'detail'

    const value = this.parseExpression();

    return {
      type: "detail",
      value,
    };
  }

  private parseSeed(): SeedNode {
    this.advance(); // consume 'seed'
    return { type: "seed", value: this.parseExpression() };
  }

  private parseBackground(): BackgroundNode {
    this.advance(); // consume 'background'
    return { type: "background", value: this.parseVectorOrExpression() };
  }

  /** `opacity` / `metallicity` / `roughness` / `glow` / `texture` / `material`
   *  as a scoped command. */
  private parseMaterialCommand(): MaterialNode {
    const token = this.advance();
    const property = String(
      token.value,
    ).toLowerCase() as MaterialNode["property"];
    return {
      type: "material",
      property,
      value: this.parseVectorOrExpression(),
    };
  }

  /** `grain` at the start of a line, where the script has given the word no
   *  meaning of its own and an axis (or `none`) follows it: not a keyword, so
   *  a value, a function or a block named `grain` is still the script's. */
  private isGrainLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "grain") &&
      next.type === TokenType.IDENTIFIER &&
      ["x", "y", "z", "none"].includes(String(next.value)) &&
      !this.values.has("grain") &&
      !this.blocks.has("grain") &&
      !this.callable.has("grain")
    );
  }

  /** `grain x [scale s] [seed n]`, or `grain none`. The axis is a name, not a
   *  value (as a `bevel`'s `edges` is); `scale` and `seed`, in either order,
   *  each take one expression. */
  private parseGrain(): GrainSpec {
    this.advance(); // consume 'grain'
    const grain: GrainSpec = {
      axis: String(this.advance().value) as GrainSpec["axis"],
    };
    for (;;) {
      const token = this.current();
      const option =
        token.type === TokenType.SCALE
          ? "scale"
          : token.type === TokenType.SEED
            ? "seed"
            : undefined;
      if (!option) return grain;
      if (grain.axis === "none" || grain[option] !== undefined)
        throw new ParseError(
          grain.axis === "none"
            ? "`grain none` takes nothing after it"
            : `\`grain\` takes one \`${option}\``,
          token.line,
          token.column,
        );
      this.advance();
      grain[option] = this.parseExpression();
    }
  }

  /** Which of a `noise` line's options a token begins, if any. `bump` is a
   *  word and not a keyword; the others are keywords already. */
  private noiseOption(
    token: Token,
  ): "color" | "scale" | "seed" | "bump" | "pattern" | undefined {
    if (token.type === TokenType.COLOR) return "color";
    if (token.type === TokenType.SCALE) return "scale";
    if (token.type === TokenType.SEED) return "seed";
    return (["bump", "pattern"] as const).find((word) =>
      this.isWord(token, word),
    );
  }

  /** `noise` at the start of a line, where the script has given the word no
   *  meaning of its own and one of its options (or `none`) follows it: not a
   *  keyword, as `grain` is not. */
  private isNoiseLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "noise") &&
      (this.isWord(next, "none") || this.noiseOption(next) !== undefined) &&
      !this.values.has("noise") &&
      !this.blocks.has("noise") &&
      !this.callable.has("noise")
    );
  }

  /** `noise [pattern cells] [color c] [scale s] [seed n] [bump b]`, at least
   *  one of them and in any order, or `noise none`. A colour is read as `color` reads one, up
   *  to the next option; the others each take one expression. */
  private parseNoise(): NoiseSpec {
    this.advance(); // consume 'noise'
    const noise: NoiseSpec = {};
    if (this.isWord(this.current(), "none")) {
      this.advance();
      noise.none = true;
    }
    for (;;) {
      const token = this.current();
      const option = this.noiseOption(token);
      if (!option) return noise;
      if (noise.none || noise[option] !== undefined)
        throw new ParseError(
          noise.none
            ? "`noise none` takes nothing after it"
            : `\`noise\` takes one \`${option}\``,
          token.line,
          token.column,
        );
      this.advance();
      if (option === "pattern") {
        // A name and not a value: the one pattern a script may ask for.
        const name = this.current();
        if (!this.isWord(name, "cells"))
          throw new ParseError(
            "`noise pattern` needs `cells`, the one pattern",
            name.line,
            name.column,
          );
        this.advance();
        noise.pattern = "cells";
        continue;
      }
      if (option !== "color") {
        noise[option] = this.parseExpression();
        continue;
      }
      const elements = this.withValueList(true, () => {
        const read = [this.parseExpression()];
        while (
          this.startsComponent() &&
          this.noiseOption(this.current()) === undefined
        )
          read.push(this.parseExpression());
        return read;
      });
      const [first] = elements;
      noise.color =
        elements.length > 1 || !first ? { type: "tuple", elements } : first;
    }
  }

  /** Which of a `refraction` line's options a token begins, if any: words,
   *  and none of them a keyword. */
  private refractionOption(
    token: Token,
  ): "ior" | "thickness" | "transmission" | undefined {
    return (["ior", "thickness", "transmission"] as const).find((word) =>
      this.isWord(token, word),
    );
  }

  /** `refraction` at the start of a line, where the script has given the word
   *  no meaning of its own and one of its options, `none` or the line's end
   *  follows it: not a keyword, as `noise` is not. */
  private isRefractionLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "refraction") &&
      (next.type === TokenType.NEWLINE ||
        next.type === TokenType.RBRACE ||
        next.type === TokenType.EOF ||
        this.isWord(next, "none") ||
        this.refractionOption(next) !== undefined) &&
      !this.values.has("refraction") &&
      !this.blocks.has("refraction") &&
      !this.callable.has("refraction")
    );
  }

  /** `refraction [ior n] [thickness t] [transmission t]`, in any order, or
   *  `refraction none`. Each option takes one expression. */
  private parseRefraction(): RefractionSpec {
    this.advance(); // consume 'refraction'
    const refraction: RefractionSpec = {};
    if (this.isWord(this.current(), "none")) {
      this.advance();
      refraction.none = true;
    }
    for (;;) {
      const token = this.current();
      const option = this.refractionOption(token);
      if (!option) return refraction;
      if (refraction.none || refraction[option] !== undefined)
        throw new ParseError(
          refraction.none
            ? "`refraction none` takes nothing after it"
            : `\`refraction\` takes one \`${option}\``,
          token.line,
          token.column,
        );
      this.advance();
      refraction[option] = this.parseExpression();
    }
  }

  /** Which of a `toon` line's options a token begins, if any. */
  private toonOption(
    token: Token,
  ): "shade" | "outline" | "ink" | "gloss" | undefined {
    return (["shade", "outline", "ink", "gloss"] as const).find((word) =>
      this.isWord(token, word),
    );
  }

  /** `toon` at the start of a line, as `refraction` is: a word, not a
   *  keyword, where the script has given it no meaning of its own. */
  private isToonLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "toon") &&
      (next.type === TokenType.NEWLINE ||
        next.type === TokenType.RBRACE ||
        next.type === TokenType.EOF ||
        this.isWord(next, "none") ||
        this.toonOption(next) !== undefined) &&
      !this.isTaken("toon")
    );
  }

  /** `toon [shade r g b] [outline w] [ink r g b] [gloss g]`, in any order, or
   *  `toon none`. A colour takes one to three numbers. */
  private parseToon(): ToonSpec {
    this.advance(); // consume 'toon'
    const toon: ToonSpec = {};
    if (this.isWord(this.current(), "none")) {
      this.advance();
      toon.none = true;
    }
    for (;;) {
      const token = this.current();
      const option = this.toonOption(token);
      if (!option) return toon;
      if (toon.none || toon[option] !== undefined)
        throw new ParseError(
          toon.none
            ? "`toon none` takes nothing after it"
            : `\`toon\` takes one \`${option}\``,
          token.line,
          token.column,
        );
      this.advance();
      if (option === "outline" || option === "gloss") {
        toon[option] = this.parseExpression();
        continue;
      }
      const elements = this.withValueList(true, () => {
        const read = [this.parseExpression()];
        while (
          this.startsComponent() &&
          this.toonOption(this.current()) === undefined
        )
          read.push(this.parseExpression());
        return read;
      });
      const [first] = elements;
      toon[option] =
        elements.length > 1 || !first ? { type: "tuple", elements } : first;
    }
  }

  /** `glsl` at the start of a line, as `toon` is: a word, not a keyword,
   *  where the script has given it no meaning of its own. Only before a
   *  string, `none` or the end of the line, so `glsl 2` in a block whose
   *  definition has an option of that name is still the option. */
  private isGlslLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "glsl") &&
      (next.type === TokenType.STRING ||
        next.type === TokenType.NEWLINE ||
        next.type === TokenType.RBRACE ||
        next.type === TokenType.EOF ||
        this.isWord(next, "none")) &&
      !this.isTaken("glsl")
    );
  }

  /** `glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { … }"` (or `vec4 shade`,
   *  whose `w` is a height: the same line, no word of its own) or `glsl none`. The
   *  source is one string as written (it may run over lines), never an
   *  expression: it is validated here, and what is kept is the validated
   *  text, so nothing reaches a shader that was not read as that one
   *  function. Null for `none`. */
  private parseGlsl(allowCoverage = false): string | null {
    const word = this.advance(); // consume 'glsl'
    const token = this.current();
    if (this.isWord(token, "none")) {
      this.advance();
      this.endGlsl("`glsl none` takes nothing after it");
      return null;
    }
    if (token.type !== TokenType.STRING)
      throw new ParseError(
        '`glsl` takes one string, "vec3 shade(vec3 p, vec3 n, vec3 base) { … }", or `none`',
        word.line,
        word.column,
      );
    this.advance();
    this.endGlsl(
      "`glsl` takes one string as written, not an expression: nothing after it",
    );
    try {
      return validateGlsl(String(token.value), allowCoverage);
    } catch (error) {
      // `validateGlsl` names itself (`glsl: …`): said once, not twice.
      const said = error instanceof Error ? error.message : String(error);
      throw new ParseError(
        said.startsWith("glsl: ") ? said : `glsl: ${said}`,
        token.line,
        token.column,
      );
    }
  }

  /** `params` at the start of a line with values after it, where the script
   *  has given the word no meaning of its own (an option, a value, a block). */
  private isNamedParams(token: Token) {
    return (
      this.isWord(token, "params") &&
      !this.isTaken("params") &&
      this.peek().line === token.line &&
      this.peek().type === TokenType.LBRACE
    );
  }

  // undefined declares the four slots. null denotes a missing parent.
  private parseNamedParams(
    parent?: GlslParamsSpec | null,
    onShape = false,
  ): GlslParamsSpec {
    const { line, column } = this.advance();
    const inherited = parent && this.paramSlots.get(parent);
    if (parent !== undefined && !inherited)
      throw new ParseError(
        "Named params need a shader with named defaults",
        line,
        column,
      );
    const slots: ParamSlots = new Map(inherited || []);
    const seen = new Set<string>();
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (this.current().type !== TokenType.RBRACE) {
      const key = this.current();
      const name = String(key.value);
      if (
        key.type === TokenType.STRING ||
        !/^[A-Za-z_][A-Za-z_0-9]*$/.test(name) ||
        key.type === TokenType.EOF
      )
        throw new ParseError("Expected a parameter name", key.line, key.column);
      if (seen.has(name) || (inherited && !slots.has(name)))
        throw new ParseError(
          (seen.has(name) ? "Duplicate" : "Unknown") + " parameter " + name,
          key.line,
          key.column,
        );
      seen.add(name);
      this.advance();
      const start = this.current();
      const value = this.parseExpression();
      if (!onShape && !constantParam(value))
        throw new ParseError(
          "Named defaults need constant numeric arithmetic",
          key.line,
          key.column,
        );
      slots.set(name, { value, start, end: this.current() });
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.advance();
    if (!seen.size || slots.size !== 4)
      throw new ParseError(
        inherited
          ? "Override at least one named parameter"
          : "Declare four named parameters for params.xyzw",
        line,
        column,
      );
    const spec: GlslParamsSpec = {
      line,
      column,
      value: {
        type: "tuple",
        elements: Array.from(slots.values(), (entry) => entry.value),
      },
    };
    this.paramSlots.set(spec, slots);
    return spec;
  }

  private isParamsLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "params") &&
      next.line === token.line &&
      next.type !== TokenType.NEWLINE &&
      next.type !== TokenType.RBRACE &&
      next.type !== TokenType.EOF &&
      next.type !== TokenType.LBRACE &&
      !this.isTaken("params")
    );
  }

  /** `params a b c d`: four numbers for the `glsl` function in force, which
   *  says what each means. How many is known once they are evaluated. */
  private parseParams(): GlslParamsSpec {
    const { line, column } = this.advance(); // consume 'params'
    return { value: this.parseVectorOrExpression(), line, column };
  }

  /** `overlay` at the start of a line with something after it that is not a
   *  `{` (the screen's `overlay { … }` is another thing), where the script
   *  has given the word no meaning of its own. */
  private isOverlayLine(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "overlay") &&
      next.line === token.line &&
      next.type !== TokenType.NEWLINE &&
      next.type !== TokenType.RBRACE &&
      next.type !== TokenType.EOF &&
      next.type !== TokenType.LBRACE &&
      !this.isTaken("overlay")
    );
  }

  /** `overlay Name` or `overlay none`: one name as written, of a shader the
   *  script defines or imports. What it names is looked up where the shape
   *  is built, as a `material`'s name is. */
  private parseOverlay(): OverlaySpec {
    const { line, column } = this.advance(); // consume 'overlay'
    const token = this.current();
    if (token.type !== TokenType.IDENTIFIER)
      throw new ParseError(
        '`overlay` takes the name of a shader that has a `glsl` function (`define Name shader { glsl "…" }`, or an imported one), or `none`',
        line,
        column,
      );
    this.advance();
    this.endGlsl(
      "`overlay` takes one name, of one shader: nothing after it (its numbers are the shader's own `params`)",
    );
    const name = String(token.value);
    return { name: name === "none" ? null : name, line, column };
  }

  /** Nothing but the end of the line after a `glsl` line's one value. */
  private endGlsl(message: string): void {
    const { type, line, column } = this.current();
    if (
      type !== TokenType.NEWLINE &&
      type !== TokenType.RBRACE &&
      type !== TokenType.EOF
    )
      throw new ParseError(message, line, column);
  }

  /** `camera { name value … }` or `light { name value … }`: one field a
   *  line, each a name and the values after it. Which names mean something is
   *  the converter's to say, so a field this viewer has no use for (`width`)
   *  is read like any other. A block that is not of that form is skipped
   *  whole, as every camera and light was before they were read, and says
   *  why (`unread`): neither ever stops a script from rendering. */
  private parseSceneBlock(type: SceneBlock): CameraNode | LightNode {
    const start = this.pos;
    const { line } = this.current();
    try {
      this.advance();
      if (this.current().type !== TokenType.LBRACE)
        return { type, line, fields: [] };
      return { type, line, fields: this.parseSceneFields(type) };
    } catch (error) {
      if (!(error instanceof ParseError)) throw error;
      this.pos = start;
      // (Throws for a block that never closes: that is the script's error.)
      this.skipSceneBlock(type);
      return { type, line, fields: [], unread: error.message };
    }
  }

  /** `{ name value … }`, one field a line, from its opening brace to past its
   *  closing one. */
  private parseSceneFields(
    type: string,
    terrain?: { surface?: SceneNode[]; boundary?: Expression[] },
  ): SceneField[] {
    if (this.authoring && type === "clouds") {
      const { line, column } = this.current();
      throw new ParseError(
        "clouds is for legacy playback only. Use volume { type cumulus } for new work. Remove method volumetric and add sky {} if needed.",
        line,
        column,
      );
    }
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const fields: SceneField[] = [];
    const shots = new Map<string, SceneField[]>();
    while (this.current().type !== TokenType.RBRACE) {
      const token = this.current();
      if (
        typeof token.value !== "string" ||
        !/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(token.value)
      )
        throw new ParseError(
          token.type === TokenType.EOF
            ? `Unterminated \`${type}\` block`
            : `Expected a field name but got \`${String(token.value)}\``,
          token.line,
          token.column,
        );
      if (
        terrain &&
        (token.value === "surface" || token.value === "boundary")
      ) {
        const field = token.value;
        if (terrain[field])
          throw new ParseError(
            "Duplicate grass " + field,
            token.line,
            token.column,
          );
        this.advance();
        if (field === "surface") terrain.surface = this.parseBlock();
        else {
          const points = this.parseSceneFields("boundary");
          if (points.some((p) => p.name !== "point"))
            throw new ParseError(
              "Expected boundary point X Z",
              token.line,
              token.column,
            );
          terrain.boundary = points.map((p) => p.value);
        }
        this.expectEndOfStatement();
        this.skipNewlines();
        continue;
      }
      if (type === "terrain" && token.value === "surface") {
        this.advance();
        const code = this.expect(TokenType.NUMBER);
        const style = this.advance();
        if (
          !Number.isInteger(code.value) ||
          typeof style.value !== "string" ||
          style.line !== token.line
        )
          throw new ParseError(
            "Expected surface ID style",
            token.line,
            token.column,
          );
        fields.push({
          name: "surface" + code.value,
          value: { type: "string", value: style.value },
        });
        this.expectEndOfStatement();
        this.skipNewlines();
        continue;
      }
      if (
        type === "sky" &&
        token.value.toLowerCase() === "aurora" &&
        this.peek().type === TokenType.LBRACE
      ) {
        // Flattened, so a sky stays a list of named numbers.
        this.advance();
        fields.push(
          { name: "aurora.", value: { type: "number", value: 1 } },
          ...this.parseSceneFields("aurora").map((field) => ({
            ...field,
            name: "aurora." + field.name,
          })),
        );
        this.expectEndOfStatement();
        this.skipNewlines();
        continue;
      }
      if (
        type === "light" &&
        token.type !== TokenType.STRING &&
        token.value.toLowerCase() === "shadow" &&
        this.peek().type === TokenType.LBRACE
      ) {
        // Flattened, as a sky's aurora: a light stays a list of named values.
        this.advance();
        fields.push(...this.parseLightShadow());
        this.expectEndOfStatement();
        this.skipNewlines();
        continue;
      }
      const block = isSceneBlock(type) ? type : undefined;
      const keyed = block ? STAGE_KEY_WORDS[block] : undefined;
      if (
        type === "camera" &&
        keyed &&
        this.isWord(token, "shot") &&
        this.peek().type === TokenType.STRING
      ) {
        const preset = this.parseSceneKey("camera", keyed);
        const name = preset.value;
        if (
          name.type !== "string" ||
          !name.value ||
          !preset.key ||
          preset.key.cut ||
          !preset.key.fields.some((f) => f.name === "frame") ||
          preset.key.fields.some(
            (f) => !["frame", "from", "fill", "fov"].includes(f.name),
          ) ||
          shots.has(name.value)
        )
          throw new ParseError(
            "Expected a unique named shot with frame, optional from, fill and fov",
            token.line,
            token.column,
          );
        shots.set(name.value, preset.key.fields);
        this.expectEndOfStatement();
        this.skipNewlines();
        continue;
      }
      if (block && keyed && this.isWord(token, "key") && !this.isTaken("key")) {
        const field = this.parseSceneKey(block, keyed);
        const use = field.key?.fields.find((f) => f.name === "shot");
        if (use && field.key) {
          const preset =
            use.value.type === "string"
              ? shots.get(use.value.value)
              : undefined;
          if (!preset || field.key.fields.length !== 1)
            throw new ParseError(
              "Use a previously defined shot by itself",
              token.line,
              token.column,
            );
          field.key.fields = [
            ...preset,
            {
              name: "from",
              value: {
                type: "tuple",
                elements: [0, 0, 1].map((value) => ({ type: "number", value })),
              },
            },
            { name: "fill", value: { type: "number", value: 0.8 } },
            { name: "fov", value: { type: "number", value: 0.2 } },
          ].filter(
            (f, i, all) => all.findIndex((p) => p.name === f.name) === i,
          ) as SceneField[];
        }
        fields.push(field);
      } else if (
        keyed &&
        this.isWord(token, "ease") &&
        this.peek().type !== TokenType.STRING &&
        typeof this.peek().value === "string" &&
        /^[a-z]+$/.test(String(this.peek().value)) &&
        this.peek().line === token.line
      ) {
        // (A word, not a value: `ease smooth`, `ease curve`, where `curve`
        // is a path's keyword.)
        this.advance();
        const word = this.advance();
        fields.push({
          name: "ease",
          value: { type: "string", value: String(word.value) },
        });
      } else {
        this.advance();
        fields.push({
          name: token.value.toLowerCase(),
          value: this.parseVectorOrExpression(),
        });
      }
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.advance();
    return fields;
  }

  /** `shadow { center x y z radius r size n }` in a `light`: each word once
   *  with its values, on one line or one a line, as `shadow.center` and so
   *  on after a `shadow.` that says the block was written (SHADOWS.md). */
  private parseLightShadow(): SceneField[] {
    this.expect(TokenType.LBRACE);
    const fields: SceneField[] = [
      { name: "shadow.", value: { type: "number", value: 1 } },
    ];
    const wordOf = (): string | undefined => {
      const { type, value } = this.current();
      if (type === TokenType.STRING || typeof value !== "string")
        return undefined;
      const word = value.toLowerCase() === "centre" ? "center" : value;
      return LIGHT_SHADOW_WORDS.find((one) => one === word.toLowerCase());
    };
    this.skipNewlines();
    while (this.current().type !== TokenType.RBRACE) {
      const token = this.current();
      const word = wordOf();
      const wrong = (why: string): ParseError =>
        new ParseError(
          `${why} — \`shadow { center x y z radius r size 2048 }\``,
          token.line,
          token.column,
        );
      if (token.type === TokenType.EOF)
        throw new ParseError(
          "Unterminated `light` block",
          token.line,
          token.column,
        );
      if (!word)
        throw wrong(
          `A \`light\`'s \`shadow\` takes ${LIGHT_SHADOW_WORDS.join(", ")}, not \`${String(token.value)}\``,
        );
      if (fields.some((field) => field.name === `shadow.${word}`))
        throw wrong(`A \`light\`'s \`shadow\` takes one \`${word}\``);
      this.advance();
      const values: Expression[] = [];
      while (
        this.current().line === token.line &&
        this.startsValue() &&
        !wordOf()
      )
        values.push(this.parsePathValue());
      const [first] = values;
      if (!first)
        throw wrong(
          `A \`light\`'s \`shadow\` needs the values of its \`${word}\``,
        );
      fields.push({
        name: `shadow.${word}`,
        value: values.length > 1 ? { type: "tuple", elements: values } : first,
      });
      this.skipNewlines();
    }
    this.advance();
    return fields;
  }

  /** `key [bar|beat] t [cut] word values [word values …]` in a `camera` or a
   *  `light`: the time, then each of `words` once with its values, read as a
   *  path's coordinates are, up to the next word or the end of the line. */
  private parseSceneKey(
    type: SceneBlock,
    words: readonly string[],
  ): SceneField {
    const word = this.advance(); // consume 'key'
    const usage =
      type === "camera"
        ? '`key 2 position 0 1 5 target "lead"`, or `key bar 4 cut position 3 1 2 fov 0.1`'
        : '`key 2 color 1 0.8 0.6 2`, or `key beat 6 cut target "lead" intensity 0.5`';
    const wrong = (why: string, token = word): ParseError =>
      new ParseError(`${why} — ${usage}`, token.line, token.column);
    const onLine = (): boolean => this.current().line === word.line;
    const isField = (): boolean =>
      onLine() &&
      this.current().type !== TokenType.STRING &&
      typeof this.current().value === "string" &&
      words.includes(String(this.current().value).toLowerCase());
    const counted = this.current();
    const unit =
      onLine() &&
      (this.isWord(counted, "bar") || this.isWord(counted, "beat")) &&
      this.peek().line === word.line &&
      !this.isTaken(String(counted.value))
        ? (String(counted.value) as "bar" | "beat")
        : undefined;
    if (unit) this.advance();
    if (!onLine() || !this.startsValue() || isField())
      throw wrong(`A \`${type}\`'s \`key\` needs its time`);
    const time = this.parsePathValue();
    const cut = onLine() && this.isWord(this.current(), "cut");
    if (cut) this.advance();
    const fields: SceneField[] = [];
    while (isField()) {
      const token = this.advance();
      const name = String(token.value).toLowerCase();
      const same = name === "colour" ? "color" : name;
      if (fields.some((field) => field.name === same))
        throw wrong(`A \`${type}\`'s \`key\` takes one \`${same}\``, token);
      const values: Expression[] = [];
      while (onLine() && this.startsValue() && !isField())
        values.push(this.parsePathValue());
      const [first] = values;
      if (!first)
        throw wrong(
          `A \`${type}\`'s \`key\` needs the values of its \`${same}\``,
          token,
        );
      fields.push({
        name: same,
        value: values.length > 1 ? { type: "tuple", elements: values } : first,
      });
    }
    if (fields.length === 0)
      throw wrong(
        `A \`${type}\`'s \`key\` needs what it is at its time: ${words.filter((one) => one !== "colour").join(", ")}`,
      );
    return {
      name: "key",
      value: time,
      key: {
        line: word.line,
        ...(unit ? { unit } : {}),
        ...(cut ? { cut: true as const } : {}),
        fields,
      },
    };
  }

  /** `jingle {`, on the same terms as `bevel {`: not a keyword, so a script's
   *  own `jingle` value, function or block keeps its name. */
  private isSoundCall(token: Token): boolean {
    return (
      token === this.current() &&
      this.isWord(token, "sound") &&
      !this.isTaken("sound") &&
      this.peek().type === TokenType.IDENTIFIER &&
      this.peek(2).type === TokenType.LBRACE
    );
  }

  private isJingleBlock(token: Token): boolean {
    return this.isOwnBlock(token, "jingle");
  }

  /** `jingle { name value … }`: the fields as a `camera`'s are written. Which
   *  names mean something is the converter's to say. */
  private parseJingle(): JingleNode {
    const { line } = this.advance(); // consume 'jingle'
    return { type: "jingle", line, fields: this.parseSceneFields("jingle") };
  }

  /** `formation {`, on the same terms as `jingle {`. */
  private isFormationBlock(token: Token): boolean {
    return this.isOwnBlock(token, "formation");
  }

  /** `particles confetti {` or `particles stars {`, where the script has given
   *  `particles` no meaning of its own. Any word may stand for the kind, so
   *  that what is wrong is said. */
  private isParticlesBlock(token: Token): boolean {
    const kind = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "particles") &&
      kind.line === token.line &&
      danceWord(kind) !== undefined &&
      this.peek(2).type === TokenType.LBRACE &&
      !this.isTaken("particles")
    );
  }

  /** A word of a line of a `formation` or a `particles` block, whatever it
   *  is to the rest of the language (`position`, `color` and `seed` are
   *  keywords there): undefined for what is not a word. */
  private lineWord(token: Token): string | undefined {
    return token.type !== TokenType.STRING &&
      typeof token.value === "string" &&
      /^[a-z]+$/i.test(token.value)
      ? token.value.toLowerCase()
      : undefined;
  }

  /** `bar` or `beat` before a time, on the line of `word`. */
  private timeUnit(word: Token): "bar" | "beat" | undefined {
    const counted = this.current();
    const unit =
      counted.line === word.line &&
      (this.isWord(counted, "bar") || this.isWord(counted, "beat")) &&
      this.peek().line === word.line &&
      !this.isTaken(String(counted.value))
        ? (String(counted.value) as "bar" | "beat")
        : undefined;
    if (unit) this.advance();
    return unit;
  }

  /** `formation { face path; at bar 2 "lead" 1 0 0 face front; … }`: a
   *  `face` line, and an `at` line a mark. */
  private parseFormation(): FormationNode {
    const { line } = this.advance(); // consume 'formation'
    const usage =
      '`at bar 2 "lead" -1 0 0.5`, `at 4.5 "partner" 1 0 0 face path`, or `face path`';
    const wrong = (why: string, token: Token): ParseError =>
      new ParseError(`${why} — ${usage}`, token.line, token.column);
    const node: FormationNode = { type: "formation", line, marks: [] };
    const facing = (token: Token): string => {
      const said = this.lineWord(this.current());
      if (this.current().line !== token.line || said === undefined)
        throw wrong("`face` is `front` or `path`", token);
      this.advance();
      return said;
    };
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const said = this.lineWord(token);
      if (said === "face") {
        if (node.face) throw wrong("A `formation` takes one `face`", token);
        this.advance();
        node.face = { line: token.line, value: facing(token) };
      } else if (said === "at") {
        this.advance();
        const unit = this.timeUnit(token);
        const onLine = (): boolean => this.current().line === token.line;
        if (!onLine() || !this.startsValue())
          throw wrong("An `at` needs its time", token);
        const time = this.parsePathValue();
        if (!onLine() || !this.startsValue())
          throw wrong("An `at` needs the dancer's name in quotes", token);
        const name = this.parsePathValue();
        const place: Expression[] = [];
        while (
          onLine() &&
          this.startsValue() &&
          this.lineWord(this.current()) !== "face"
        )
          place.push(this.parsePathValue());
        if (place.length === 0)
          throw wrong("An `at` needs where the dancer stands, `x y z`", token);
        const mark: FormationNode["marks"][number] = {
          line: token.line,
          ...(unit ? { unit } : {}),
          time,
          name,
          place,
        };
        if (onLine() && this.lineWord(this.current()) === "face") {
          const face = this.advance();
          mark.face = facing(face);
        }
        node.marks.push(mark);
      } else
        throw wrong(
          `A \`formation\` has an \`at\` line a mark, and a \`face\`${said === undefined ? "" : `, not \`${said}\``}`,
          token,
        );
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `dialogue {`, on the same terms as `jingle {`. */
  private isDialogueBlock(token: Token): boolean {
    return this.isOwnBlock(token, "dialogue");
  }

  /** `dialogue { speech device; duck 0.3; line "lead" at bar 2 "Hi" … }`:
   *  a `speech` line, a `duck` line, and a `line` line each thing said. */
  private parseDialogue(): DialogueNode {
    const { line } = this.advance(); // consume 'dialogue'
    const usage =
      '`line "lead" at bar 2 "Hello!"`, `line "lead" at 4.5 for 2 "今日は" reading "こんにちは"`, `speech device` or `duck 0.3`';
    const wrong = (why: string, token: Token): ParseError =>
      new ParseError(`${why} — ${usage}`, token.line, token.column);
    const node: DialogueNode = { type: "dialogue", line, lines: [] };
    const OPTIONS = [
      "for",
      "reading",
      "vowels",
      "lang",
      "audio",
      "yomi",
      "voice",
      "ids",
      "steps",
      "sound",
      "near",
      "far",
      "volume",
    ] as const;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const said = this.lineWord(token);
      const onLine = (): boolean => this.current().line === token.line;
      if (said === "speech") {
        if (node.speech) throw wrong("A `dialogue` takes one `speech`", token);
        this.advance();
        const value = onLine() ? this.lineWord(this.current()) : undefined;
        if (value === undefined)
          throw wrong("`speech` is `device` or `none`", token);
        this.advance();
        node.speech = { line: token.line, value };
      } else if (said === "duck") {
        if (node.duck) throw wrong("A `dialogue` takes one `duck`", token);
        this.advance();
        if (!onLine() || !this.startsValue())
          throw wrong("`duck` needs the music's level, from 0 to 1", token);
        node.duck = { line: token.line, value: this.parsePathValue() };
      } else if (said === "line") {
        this.advance();
        if (!onLine() || !this.startsValue())
          throw wrong("A `line` needs who says it, in quotes", token);
        const speaker = this.parsePathValue();
        if (!onLine() || this.lineWord(this.current()) !== "at")
          throw wrong("A `line` needs `at` and its time after the name", token);
        this.advance();
        const unit = this.timeUnit(token);
        if (!onLine() || !this.startsValue())
          throw wrong("A `line` needs its time after `at`", token);
        const time = this.parsePathValue();
        const entry: Partial<DialogueNode["lines"][number]> = {
          line: token.line,
          ...(unit ? { unit } : {}),
          speaker,
          time,
        };
        while (
          onLine() &&
          this.current().type !== TokenType.RBRACE &&
          this.current().type !== TokenType.NEWLINE &&
          this.current().type !== TokenType.EOF
        ) {
          const word = this.lineWord(this.current());
          const option = OPTIONS.find((each) => each === word);
          if (option) {
            const at = this.advance();
            const name = option === "for" ? "length" : option;
            if (entry[name] !== undefined)
              throw wrong(`A \`line\` takes one \`${option}\``, at);
            if (name === "lang") {
              const lang = onLine() ? this.lineWord(this.current()) : undefined;
              if (lang === undefined) throw wrong("`lang` is `ja` or `en`", at);
              this.advance();
              entry.lang = lang;
            } else if (name === "volume") {
              // One level, or times and levels: every number up to the next
              // word of the line.
              const values: Expression[] = [];
              while (
                onLine() &&
                this.startsValue() &&
                !OPTIONS.some((each) => each === this.lineWord(this.current()))
              )
                values.push(this.parsePathValue());
              if (values.length === 0)
                throw wrong(
                  "`volume` needs a level, or times and levels in pairs",
                  at,
                );
              entry.volume = values;
            } else if (name === "sound") {
              if (!onLine() || this.lineWord(this.current()) !== "at")
                throw wrong(
                  '`sound` is `sound at "name"`: the part of the model the line is heard from',
                  at,
                );
              this.advance();
              if (!onLine() || !this.startsValue())
                throw wrong(
                  "`sound at` needs the name of a part of the model, in quotes",
                  at,
                );
              entry.sound = this.parsePathValue();
            } else {
              if (!onLine() || !this.startsValue())
                throw wrong(`\`${option}\` needs its value`, at);
              entry[name] = this.parsePathValue();
            }
          } else if (entry.text === undefined && this.startsValue())
            entry.text = this.parsePathValue();
          else
            throw wrong(
              `A \`line\` has what is said in quotes, once, then \`for\`, \`reading\`, \`vowels\`, \`lang\`, \`audio\` (with \`sound at\`, \`near\`, \`far\` and \`volume\`), or \`yomi\` with optional \`voice\`, optionally with \`ids\` and \`steps\` — not \`${String(this.current().value)}\``,
              this.current(),
            );
        }
        if (entry.text === undefined)
          throw wrong("A `line` needs what is said, in quotes", token);
        node.lines.push(entry as DialogueNode["lines"][number]);
      } else
        throw wrong(
          `A \`dialogue\` has a \`line\` line each thing said, a \`speech\` and a \`duck\`${said === undefined ? "" : `, not \`${said}\``}`,
          token,
        );
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `particles confetti { count 200; burst bar 4; color 1 0.8 0.2; … }`: a
   *  word a line and its values; a `burst` may be counted in bars or beats.
   *  Which words mean something is the converter's to say. */
  private parseParticles(): ParticlesNode {
    const { line } = this.advance(); // consume 'particles'
    const word = this.advance();
    // A definition's name stands for its kind and its lines.
    const found = this.effects.has(String(word.value))
      ? this.useEffect("particles", word)
      : undefined;
    const own = this.parseParticleLines();
    return {
      type: "particles",
      line,
      kind: found?.kind ?? String(word.value),
      // (No definition, nothing to override: the block's lines as written.)
      lines: found
        ? overrideLines(found.lines ?? [], own, emitterReplaces(own))
        : own,
    };
  }

  /** The lines of a `particles` block, from its opening brace to past its
   *  closing one. */
  private parseParticleLines(): ParticlesLine[] {
    const lines: ParticlesLine[] = [];
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const name =
        token.type === TokenType.IDENTIFIER &&
        String(token.value).toLowerCase() === "forcefield3d"
          ? "forcefield3d"
          : this.lineWord(token);
      if (name === undefined)
        throw new ParseError(
          `A \`particles\` block has a word a line, then its values — \`count 200\`, \`burst bar 4\`, not \`${String(token.value)}\``,
          token.line,
          token.column,
        );
      this.advance();
      const unit = name === "burst" ? this.timeUnit(token) : undefined;
      const values = this.scoped(() => {
        if (name === "morph" || name === "morphsurface") {
          for (const variable of ["i", "time", "age"]) this.bindName(variable);
        } else if (name === "motion") {
          if (
            this.current().line !== token.line ||
            this.lineWord(this.current()) !== "position"
          )
            throw new ParseError(
              "Use `motion position X Y Z`",
              token.line,
              token.column,
            );
          this.advance();
          for (const variable of ["i", "time", "age"]) this.bindName(variable);
        }
        const parts: Expression[] = [];
        // `emitter sphere`: `sphere` is a shape's keyword everywhere else,
        // and here the word the converter reads, as `box` and `disk` are.
        if (
          name === "emitter" &&
          this.current().line === token.line &&
          this.current().type === TokenType.SPHERE
        ) {
          this.advance();
          parts.push({ type: "identifier", name: "sphere" });
        }
        while (this.current().line === token.line && this.startsValue())
          parts.push(this.parsePathValue());
        return parts;
      });
      lines.push({
        line: token.line,
        name: name === "colour" ? "color" : name,
        ...(unit ? { unit } : {}),
        values,
      });
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return lines;
  }

  /** Steps over a block that could not be read, to its closing brace. */
  private skipSceneBlock(command: SceneBlock): void {
    this.advance();
    if (this.current().type === TokenType.LBRACE) {
      let depth = 0;
      do {
        const token = this.advance();
        if (token.type === TokenType.LBRACE) depth++;
        else if (token.type === TokenType.RBRACE) depth--;
        else if (token.type === TokenType.EOF)
          throw new ParseError(
            `Unterminated \`${command}\` block`,
            token.line,
            token.column,
          );
      } while (depth > 0);
    }
  }

  /** `font "Name"`: select a host-supplied face in the current scope. */
  private isFontCommand(token: Token): boolean {
    return (
      token.type === TokenType.IDENTIFIER &&
      token.value === "font" &&
      !this.values.has("font") &&
      !this.blocks.has("font") &&
      !this.callable.has("font")
    );
  }

  private parseFont(): SceneNode {
    const { line } = this.advance();
    return {
      type: "ignored",
      command: "font",
      font: this.parseVectorOrExpression(),
      line,
    };
  }

  /** `vrm "name"`, on the same line, where the script has given the word no
   *  meaning of its own. */
  private isVrmCommand(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "vrm") &&
      next.type === TokenType.STRING &&
      next.line === token.line &&
      !this.isTaken("vrm")
    );
  }

  /** `vrm "name" [{ position … orientation … size … name … dance { … } }]`,
   *  or with `motion "file.vrma" [speed n] [repeat n]` for the `dance`; and
   *  a `face { … }`. */
  private parseVrm(): VrmNode {
    const { line } = this.advance(); // consume 'vrm'
    const node: VrmNode = {
      type: "vrm",
      name: String(this.advance().value),
      properties: {},
      line,
    };
    if (this.current().type !== TokenType.LBRACE) return node;
    this.advance();
    this.skipNewlines();
    for (;;) {
      const token = this.current();
      const second = (): ParseError =>
        new ParseError(
          "A `vrm` has one `motion` or one `dance`, and this is another",
          token.line,
          token.column,
        );
      if (
        this.isWord(token, "motion") &&
        this.peek().type === TokenType.STRING &&
        this.peek().line === token.line &&
        !this.isTaken("motion")
      ) {
        if (node.motion || node.dance) throw second();
        node.motion = this.parseVrmMotion();
        this.skipNewlines();
        while (
          this.isWord(this.current(), "then") &&
          this.peek().type === TokenType.STRING
        ) {
          const first = this.advance();
          const name = String(this.advance().value);
          if (
            !this.isWord(this.current(), "blend") ||
            this.current().line !== first.line
          )
            throw new ParseError(
              "then needs blend in seconds",
              first.line,
              first.column,
            );
          this.advance();
          const blend = this.parseExpression();
          const speed =
            this.isWord(this.current(), "speed") &&
            this.current().line === first.line
              ? (this.advance(), this.parseExpression())
              : undefined;
          (node.motion.transitions ??= []).push({
            name,
            blend,
            ...(speed ? { speed } : {}),
          });
          this.expectEndOfStatement();
          this.skipNewlines();
        }
        this.skipNewlines();
        continue;
      }
      if (this.isWord(token, "seat") || this.isWord(token, "secondary")) {
        const key = token.value as "seat" | "secondary";
        if (node[key] || this.peek().line !== token.line)
          throw new ParseError(
            "Expected one value for " + key,
            token.line,
            token.column,
          );
        this.advance();
        node[key] = this.parsePathValue();
        this.expectEndOfStatement();
        this.skipNewlines();
        continue;
      }
      if (
        this.isWord(token, "dance") &&
        this.peek().type === TokenType.LBRACE &&
        this.peek().line === token.line &&
        !this.isTaken("dance")
      ) {
        if (node.motion) throw second();
        if (node.dance)
          throw new ParseError(
            "A `vrm` has one `dance`, and this is another — write all its moves in one",
            token.line,
            token.column,
          );
        node.dance = this.parseRigDance();
        this.skipNewlines();
        continue;
      }
      if (
        this.isWord(token, "face") &&
        this.peek().type === TokenType.LBRACE &&
        this.peek().line === token.line &&
        !this.isTaken("face")
      ) {
        if (node.face)
          throw new ParseError(
            "A `vrm` has one `face`, and this is another — write all its keys in one",
            token.line,
            token.column,
          );
        node.face = this.parseRigFace(true);
        this.skipNewlines();
        continue;
      }
      if (
        this.isWord(token, "layer") &&
        this.peek().type === TokenType.STRING &&
        this.peek().line === token.line &&
        !this.isTaken("layer")
      ) {
        (node.layers ??= []).push(this.parseVrmLayer());
        this.skipNewlines();
        continue;
      }
      if (
        this.isWord(token, "gaze") &&
        this.peek().line === token.line &&
        !this.isTaken("gaze")
      ) {
        if (node.gaze)
          throw new ParseError(
            "A `vrm` has one `gaze`, and this is another",
            token.line,
            token.column,
          );
        node.gaze = this.parseVrmGaze();
        this.skipNewlines();
        continue;
      }
      if (
        this.isWord(token, "reach") &&
        this.peek().line === token.line &&
        !this.isTaken("reach")
      ) {
        const reach = this.parseVrmReach();
        if (node.reach?.some(({ side }) => side === reach.side))
          throw new ParseError(
            `A \`vrm\` has one \`reach ${reach.side}\`, and this is another`,
            token.line,
            token.column,
          );
        (node.reach ??= []).push(reach);
        this.skipNewlines();
        continue;
      }
      if (
        (this.isWord(token, "gesture") ||
          (this.isWord(token, "idle") && this.peek().value === "natural")) &&
        this.peek().line === token.line &&
        !this.isTaken("gesture")
      ) {
        (node.gestures ??= []).push(this.parseVrmGesture());
        this.skipNewlines();
        continue;
      }
      const more = this.parseProperties();
      if (Object.keys(more).length === 0) break;
      Object.assign(node.properties, more);
    }
    const token = this.current();
    const other = Object.keys(node.properties).find(
      (key) =>
        !["position", "orientation", "rotation", "size", "name"].includes(key),
    );
    if (other !== undefined || token.type !== TokenType.RBRACE)
      throw new ParseError(
        "`vrm` takes `position`, `orientation`, `size`, `name`, `motion` or `dance`, `layer`, `gesture`, `gaze`, `reach` and `face`: a VRM model keeps its own materials",
        token.line,
        token.column,
      );
    this.advance();
    return node;
  }

  /** `layer "file.vrma" MASK start s duration d [blend b] [weight w]
   *  [speed n] [mode override|add]`, on a line of its own. */
  private parseVrmLayer(): VrmLayerNode {
    const before = this.tokens[this.pos - 1];
    const first = this.advance(); // consume 'layer'
    const { line } = first;
    const fail = (why: string, at = this.current()): ParseError =>
      new ParseError(
        `${why} — \`layer "Talk.vrma" upper start 0.25 duration 3\``,
        at.line,
        at.column,
      );
    if (before?.line === line && before.type !== TokenType.LBRACE)
      throw fail("A `layer` goes on a line of its own", first);
    const name = String(this.advance().value);
    const word = (): string | undefined =>
      this.current().line === line ? String(this.current().value) : undefined;
    const mask = VRM_LAYER_MASKS.find((each) => each === word());
    if (!mask)
      throw fail(
        `A \`layer\` names the bones it takes: ${VRM_LAYER_MASKS.join(", ")}`,
      );
    this.advance();
    const node: Partial<VrmLayerNode> = { name, mask, line };
    const options = [
      "start",
      "duration",
      "blend",
      "weight",
      "speed",
      "mode",
    ] as const;
    for (;;) {
      const option = options.find((each) => each === word());
      if (option === undefined) break;
      if (node[option]) throw fail(`A \`layer\` has one \`${option}\``);
      this.advance();
      if (option !== "mode") node[option] = this.parseExpression();
      else {
        const mode = (["override", "add"] as const).find(
          (each) => each === word(),
        );
        if (!mode) throw fail("`mode` is `override` or `add`");
        node.mode = mode;
        this.advance();
      }
    }
    if (!node.start || !node.duration)
      throw fail("A `layer` needs `start` and `duration`, on its line");
    this.expectEndOfStatement();
    return node as VrmLayerNode;
  }

  /** `gaze target "name" | target x y z | camera`, then `[start s] duration d
   *  [blend b] [weight w]`, on one line. */
  private parseVrmGaze(): VrmGazeNode {
    const { line } = this.advance(); // consume 'gaze'
    const fail = (why: string, at = this.current()): ParseError =>
      new ParseError(
        `${why} — \`gaze target "orb" duration 5\`, \`gaze target 1 1.5 2 duration 5\` or \`gaze camera duration 5\``,
        at.line,
        at.column,
      );
    const word = (): string | undefined =>
      this.current().line === line ? String(this.current().value) : undefined;
    let target: VrmGazeNode["target"];
    if (word() === "camera") {
      this.advance();
      target = { camera: true };
    } else if (word() === "target")
      target = this.parseVrmAimTarget("gaze", line, fail);
    else throw fail("A `gaze` looks at a `target` or the `camera`");
    return { target, line, ...this.parseVrmAimTiming("gaze", line, fail) };
  }

  /** `reach left|right target "name" | target x y z`, then a gaze's options,
   *  on one line. */
  private parseVrmReach(): VrmReachNode {
    const { line } = this.advance(); // consume 'reach'
    const fail = (why: string, at = this.current()): ParseError =>
      new ParseError(
        `${why} — \`reach left target "orb" duration 5\` or \`reach right target 0.3 1.3 0.32 duration 5\``,
        at.line,
        at.column,
      );
    const word = (): string | undefined =>
      this.current().line === line ? String(this.current().value) : undefined;
    const side = (["left", "right"] as const).find((each) => each === word());
    if (!side) throw fail("A `reach` is of the `left` or the `right` arm");
    this.advance();
    if (word() !== "target") throw fail("A `reach` goes to a `target`");
    return {
      side,
      target: this.parseVrmAimTarget("reach", line, fail),
      line,
      ...this.parseVrmAimTiming("reach", line, fail),
    };
  }

  /** A number of a `gaze` or a `reach`, on its line. */
  private parseVrmAimNumber(
    command: "gaze" | "reach",
    line: number,
    fail: (why: string) => ParseError,
  ): Expression {
    // (An option's word would otherwise read as a variable of that name.)
    if (
      this.current().line !== line ||
      !this.startsValue() ||
      Parser.VRM_AIM_OPTIONS.some((each) => each === this.current().value)
    )
      throw fail(`A \`${command}\` is missing a number`);
    return this.parsePathValue();
  }

  /** `target "name"` or `target x y z`. */
  private parseVrmAimTarget(
    command: "gaze" | "reach",
    line: number,
    fail: (why: string) => ParseError,
  ): string | [Expression, Expression, Expression] {
    this.advance(); // consume 'target'
    const { type, line: on } = this.current();
    if (type === TokenType.STRING && on === line)
      return String(this.advance().value);
    const value = () => this.parseVrmAimNumber(command, line, fail);
    return [value(), value(), value()];
  }

  /** `[start s] duration d [blend b] [weight w]`, to the end of the line. */
  private speechAnchor(
    line: number,
    fail: (why: string) => ParseError,
  ): VrmGestureNode["anchor"] {
    const is = (value: string) =>
      this.current().line === line && this.current().value === value;
    if (!is("on")) return;
    this.advance();
    if (
      this.current().line !== line ||
      this.current().type !== TokenType.STRING
    )
      throw fail("on needs quoted words");
    const phrase = String(this.advance().value);
    if (!phrase.trim()) throw fail("Empty speech cue");
    let occurrence = 1;
    if (is("occurrence")) {
      this.advance();
      occurrence = Number(this.advance().value);
      if (!Number.isSafeInteger(occurrence) || occurrence < 1)
        throw fail("Expected positive occurrence");
    }
    if (is("offset")) {
      this.advance();
      return { phrase, occurrence, offset: this.parseExpression() };
    }
    return { phrase, occurrence };
  }

  private parseVrmAimTiming(
    command: "gaze" | "reach",
    line: number,
    fail: (why: string) => ParseError,
  ): Pick<
    VrmGazeNode,
    "start" | "duration" | "blend" | "weight" | "anchor" | "lag"
  > {
    const node: Partial<Pick<VrmGazeNode, "start" | "duration">> &
      Pick<VrmGazeNode, "blend" | "weight" | "lag"> = {};
    const anchor = this.speechAnchor(line, fail);
    for (;;) {
      if (
        command === "gaze" &&
        this.current().line === line &&
        this.current().value === "lag"
      ) {
        if (node.lag) throw fail("Only one gaze lag");
        this.advance();
        node.lag = this.parseVrmAimNumber(command, line, fail);
        continue;
      }
      const option = Parser.VRM_AIM_OPTIONS.find(
        (each) => this.current().line === line && each === this.current().value,
      );
      if (option === undefined) break;
      if (node[option]) throw fail(`A \`${command}\` has one \`${option}\``);
      this.advance();
      node[option] = this.parseVrmAimNumber(command, line, fail);
    }
    if (anchor && node.start) throw fail("Choose on or start");
    const duration =
      node.duration ??
      (anchor ? { type: "number" as const, value: 1.2 } : undefined);
    if (!duration)
      throw fail(`A \`${command}\` needs a \`duration\`, on its line`);
    this.expectEndOfStatement();
    return { ...node, duration, ...(anchor ? { anchor } : {}) };
  }

  /** `gesture KIND [left|right | "bone"] start s duration d [blend b]`, on
   *  one line; a `gesture bone` then has a block of `key` lines. */
  private parseVrmGesture(): VrmGestureNode {
    const idle = this.current().value === "idle";
    const { line } = this.advance(); // consume gesture or idle
    const usage =
      '`gesture wave right start 0.3 duration 2`, `gesture nod start 0 duration 1`, or `gesture bone "head" start 0 duration 2 { key 0 orientation 0 … }`';
    const fail = (why: string, at = this.current()): ParseError =>
      new ParseError(`${why} — ${usage}`, at.line, at.column);
    const word = (): string | undefined =>
      this.current().line === line ? String(this.current().value) : undefined;
    const kind = idle
      ? "idle"
      : (
          [
            "wave",
            "point",
            "nod",
            "shake",
            "bone",
            "present",
            "explain",
            "chest",
            "open",
            "bow",
            "shrug",
            "think",
            "clap",
            "surprise",
            "beckon",
          ] as const
        ).find((each) => each === word());
    if (!kind)
      throw fail(
        "Unknown gesture. Try wave, point, nod, shake, present, explain, chest, open, bow, shrug, think, surprise, clap, beckon or bone",
      );
    this.advance();
    const node: Partial<VrmGestureNode> = { kind, keys: [], line };
    if (
      [
        "wave",
        "point",
        "present",
        "explain",
        "chest",
        "think",
        "beckon",
      ].includes(kind)
    ) {
      const side = (["left", "right"] as const).find((each) => each === word());
      if (!side)
        throw fail(`A \`gesture ${kind}\` needs \`left\` or \`right\``);
      node.side = side;
      this.advance();
    }
    if (kind === "bone") {
      if (this.current().type !== TokenType.STRING || word() === undefined)
        throw fail("A `gesture bone` needs the bone's name in quotes");
      node.bone = String(this.advance().value);
    }
    if (idle) {
      node.start = { type: "number", value: 0 };
      node.blend = { type: "number", value: 0 };
    } else {
      const anchor = this.speechAnchor(line, fail);
      if (anchor) node.anchor = anchor;
    }
    for (;;) {
      if (idle && word() === "intensity") {
        if (node.weight) throw fail("Only one intensity");
        this.advance();
        node.weight = this.parseExpression();
        continue;
      }
      const option = (["start", "duration", "blend", "weight"] as const).find(
        (each) => each === word(),
      );
      if (option === undefined) break;
      if (node[option]) throw fail(`A \`gesture\` has one \`${option}\``);
      this.advance();
      node[option] = this.parseExpression();
    }
    if (node.anchor) {
      if (node.start) throw fail("Choose on or start");
      node.start = { type: "number", value: 0 };
      if (kind !== "bone")
        node.duration ??= {
          type: "number",
          value: kind === "nod" ? 0.65 : kind === "wave" ? 1.6 : 1.2,
        };
    }
    if (!node.start || !node.duration)
      throw fail("A `gesture` needs `start` and `duration`, on its line");
    if (kind !== "bone") {
      this.expectEndOfStatement();
      return node as VrmGestureNode;
    }
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (this.current().type !== TokenType.RBRACE) {
      const token = this.current();
      if (this.isWord(token, "key")) node.keys?.push(this.parseAnimateKey());
      else if (this.isWord(token, "ease")) {
        this.advance();
        const ease = (["linear", "smooth", "hold"] as const).find(
          (each) => each === String(this.current().value),
        );
        if (!ease) throw fail("`ease` is `linear`, `smooth` or `hold`");
        node.ease = ease;
        this.advance();
      } else throw fail("A `gesture bone` holds `key` and `ease` lines", token);
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.advance();
    return node as VrmGestureNode;
  }

  /** `motion "walk.vrma" [speed n] [repeat n] [loopBlend n] [plant n]`, the
   *  options on its line. */
  private parseVrmMotion(): VrmMotionNode {
    const { line } = this.advance(); // consume 'motion'
    const node: VrmMotionNode = { name: String(this.advance().value), line };
    for (;;) {
      const token = this.current();
      const option = (["speed", "repeat", "loopBlend", "plant"] as const).find(
        (each) => this.isWord(token, each),
      );
      if (option === undefined || token.line !== line) return node;
      if (node[option])
        throw new ParseError(
          `A \`motion\` has one \`${option}\``,
          token.line,
          token.column,
        );
      this.advance();
      node[option] = this.parseExpression();
    }
  }

  /** `text "Hello"` / `text i " apples"`, or a block of lines with options:
   *  `text { size 0.5; wrapwidth 3; "Hello,"; "World!" }`. */
  private parseText(): TextNode {
    this.advance(); // consume 'text'
    const node: TextNode = { type: "text", lines: [], properties: {} };
    if (this.current().type !== TokenType.LBRACE) {
      const token = this.current();
      if (!this.startsValue())
        throw new ParseError(
          "`text` needs a string, a value or a block",
          token.line,
          token.column,
        );
      node.lines.push(this.parseVectorOrExpression());
      return node;
    }
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        this.parseTextLine(node);
        this.expectEndOfStatement();
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** One line of a `text` block: an option, a property, or a line of text. */
  private parseTextLine(node: TextNode): void {
    const token = this.current();
    const option = this.textOption(token);
    if (option === "font") {
      node.fontLine = this.advance().line;
      node.font = this.parseVectorOrExpression();
      return;
    }
    if (option !== undefined) {
      this.advance();
      node[option] = this.parseExpression();
      return;
    }
    // A bound symbol on its own line is a line of text, even if it is spelled
    // like a property (`define label(name) { text { name } }`).
    if (
      this.isBoundKeyword(token) ||
      (token.type === TokenType.IDENTIFIER &&
        this.values.has(String(token.value)))
    ) {
      node.lines.push(this.parseVectorOrExpression());
      return;
    }
    if (this.parseProperty(node.properties)) return;
    if (!this.startsValue())
      throw new ParseError(
        `Unexpected token in \`text\`: ${token.type}`,
        token.line,
        token.column,
      );
    node.lines.push(this.parseVectorOrExpression());
  }

  /** An option of the text block, unless a binding of that exact spelling
   *  claims it — options are lowercase, like `along`, and symbols are
   *  case-sensitive (`define WrapWidth "W"` then `text { WrapWidth }`). */
  private textOption(
    token: Token,
  ):
    | "wrapWidth"
    | "lineSpacing"
    | "font"
    | "weight"
    | "depth"
    | "bevel"
    | undefined {
    if (token.type !== TokenType.IDENTIFIER) return undefined;
    const name = String(token.value);
    if (this.values.has(name) || this.blocks.has(name)) return undefined;
    if (name === "weight" || name === "depth" || name === "bevel") return name;
    return name === "wrapwidth"
      ? "wrapWidth"
      : name === "linespacing"
        ? "lineSpacing"
        : name === "font"
          ? "font"
          : undefined;
  }

  /** Camera-distance alternatives, each scoped like a group. */
  private parseImpostor(): LodNode {
    const { line } = this.advance();
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const impostor: NonNullable<LodNode["impostor"]> = {};
    while (true) {
      const token = this.current();
      const name = (["pixels", "resolution", "views", "atlas"] as const).find(
        (n) => this.isWord(token, n),
      );
      if (!name) break;
      // An existing model named atlas can still be the prototype.
      if (
        name === "atlas" &&
        this.tokens[this.pos + 1]?.type !== TokenType.STRING
      )
        break;
      if (impostor[name])
        throw new ParseError(
          "Duplicate impostor " + name,
          token.line,
          token.column,
        );
      this.advance();
      impostor[name] = this.parseExpression();
      this.skipNewlines();
    }
    const children = this.parseBlockContents();
    this.expect(TokenType.RBRACE);
    return {
      type: "lod",
      line,
      pixels: true,
      impostor,
      distances: [],
      children: [{ type: "group", children }],
    };
  }

  private parseLod(): LodNode {
    const { line } = this.advance();
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const children: GroupNode[] = [];
    const distances: Expression[] = [];
    let pixels = false;
    for (const level of ["near", "medium", "far"]) {
      const token = this.current();
      if (level === "medium" && this.isWord(token, "far")) continue;
      if (!this.isWord(token, level))
        throw new ParseError(
          "lod needs near distance { … }, optional medium distance { … }, then far { … }",
          token.line,
          token.column,
        );
      this.advance();
      if (level !== "far") {
        const unit = this.current();
        const projected =
          this.isWord(unit, "pixels") && this.peek().type !== TokenType.LBRACE;
        if (level === "near") pixels = projected;
        else if (pixels !== projected)
          throw new ParseError(
            "Use pixels on both lod thresholds or neither",
            unit.line,
            unit.column,
          );
        if (projected) this.advance();
        distances.push(this.parseExpression());
      }
      this.expect(TokenType.LBRACE);
      children.push({ type: "group", children: this.parseBlockContents() });
      this.expect(TokenType.RBRACE);
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return {
      type: "lod",
      line,
      children,
      distances,
      ...(pixels ? { pixels: true } : {}),
    };
  }

  private parseGroup(): GroupNode {
    this.advance(); // consume 'group'
    this.expect(TokenType.LBRACE);
    const children = this.parseBlockContents();
    this.expect(TokenType.RBRACE);
    return {
      type: "group",
      children,
    };
  }

  private parseBuilder(
    builderType: "extrude" | "loft" | "lathe" | "fill" | "hull" | "minkowski",
  ): ExtrudeNode | LoftNode | LatheNode | FillNode | HullNode | MinkowskiNode {
    this.advance(); // consume builder keyword

    // Use the same path parser for `lathe path { ... }` and nested paths,
    // including definitions, transforms, and loops.
    if (this.current().type === TokenType.PATH) {
      const path = this.parsePath();
      return builderType === "extrude"
        ? { type: "extrude", path, properties: {} }
        : { type: builderType, children: [path], properties: {} };
    }
    // `extrude circle`, `fill roundrect { … }`, `extrude cog { teeth 8 }`: one
    // child shape without a wrapping block, as upstream allows.
    if (this.current().type !== TokenType.LBRACE) {
      const child = this.parseNode();
      if (!child)
        throw new ParseError(
          `\`${builderType}\` needs a path or shape`,
          this.current().line,
          this.current().column,
        );
      return { type: builderType, children: [child], properties: {} };
    }
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const properties: ShapeProperties = {};
    const children: SceneNode[] = [];
    let along: SceneNode | undefined;
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        if (
          [
            TokenType.SIZE,
            TokenType.COLOR,
            TokenType.POSITION,
            TokenType.ROTATION,
            TokenType.ORIENTATION,
          ].includes(token.type)
        ) {
          Object.assign(properties, this.parseProperties());
        } else if (this.isAlongOption(token)) {
          along = this.parseAlong(builderType, along);
          this.expectEndOfStatement();
        } else {
          const node = this.parseStatementLine();
          if (node) children.push(node);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    if (builderType === "extrude" && along !== undefined)
      return { type: "extrude", children, properties, along };
    if (
      builderType === "extrude" &&
      children.length === 1 &&
      children[0]?.type === "path"
    ) {
      return { type: "extrude", path: children[0], properties };
    }
    return { type: builderType, children, properties };
  }

  /** `bevel {` at the current token, where the script has given `bevel` no
   *  meaning of its own. It is not a keyword (upstream has none), so a script
   *  that names a value, a function or a block `bevel` keeps its name. */
  private isBevelBlock(token: Token): boolean {
    return this.isOwnBlock(token, "bevel");
  }

  /** `name {` at the current token, where the script has given `name` no
   *  meaning of its own: one of this package's blocks that upstream lacks. */
  private isOwnBlock(token: Token, name: string): boolean {
    return (
      token === this.current() &&
      token.type === TokenType.IDENTIFIER &&
      token.value === name &&
      this.peek().type === TokenType.LBRACE &&
      !this.values.has(name) &&
      !this.blocks.has(name) &&
      !this.callable.has(name)
    );
  }

  /** `tube {`, on the same terms as `bevel {`: not a keyword, so a script's
   *  own `tube` value, function or block keeps its name. */
  private isTubeBlock(token: Token): boolean {
    return this.isOwnBlock(token, "tube");
  }

  /** `tube { … }`, one statement a line: `point x y z radius r` lines, the
   *  `for` loops and `define`s that make them, `smooth` (once, and not in a
   *  loop), and the options any shape takes (`position`, `orientation`,
   *  `size`, colour and material, `detail`, `name`) with `radius` and
   *  `sides`. */
  private parseTube(): TubeNode {
    const { line } = this.advance(); // consume 'tube'
    const node: TubeNode = { type: "tube", line, properties: {}, commands: [] };
    node.commands = this.parseTubeBody(node);
    return node;
  }

  /** `{ … }` of a tube, or of a `for` inside one (no `tube`: a loop holds
   *  points and not the tube's options). */
  private parseTubeBody(tube?: TubeNode): TubeCommand[] {
    this.expect(TokenType.LBRACE);
    const commands = this.scoped(() => {
      this.skipNewlines();
      const parsed: TubeCommand[] = [];
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        if (token.type === TokenType.POINT) parsed.push(this.parseTubePoint());
        else if (token.type === TokenType.DEFINE)
          parsed.push(this.parseDefine());
        else if (token.type === TokenType.FOR) {
          this.advance();
          const { variable, iterable } = this.parseLoopHeader();
          const body = this.scoped(() => {
            this.bindName(variable);
            return this.parseTubeBody();
          });
          parsed.push({ type: "for", variable, iterable, commands: body });
        } else if (tube && this.isWord(token, "smooth")) {
          if (tube.smooth)
            throw new ParseError(
              "`tube` takes one `smooth`",
              token.line,
              token.column,
            );
          this.advance();
          tube.smooth = this.startsValue()
            ? { steps: this.parseExpression() }
            : {};
        } else if (!tube || !this.parseProperty(tube.properties))
          throw new ParseError(
            tube
              ? `Unexpected \`${String(token.value)}\` in a \`tube\` — it takes \`point x y z radius r\` lines, \`for\` loops of them, \`smooth\`, \`radius\`, \`sides\` and a shape's own options`
              : `Unexpected \`${String(token.value)}\` in a \`tube\`'s loop — it holds \`point x y z radius r\` lines, \`define\`s and further loops`,
            token.line,
            token.column,
          );
        this.expectEndOfStatement();
        this.skipNewlines();
      }
      return parsed;
    });
    this.expect(TokenType.RBRACE);
    return commands;
  }

  private isWord(token: Token, word: string): boolean {
    return token.type === TokenType.IDENTIFIER && token.value === word;
  }

  /** `point x [y [z]] [radius r]` in a tube. The coordinates are read as a
   *  path's are, up to three; the word `radius` ends them, and what follows
   *  it is one expression. */
  private parseTubePoint(): TubePointCommand {
    const { line, column } = this.advance(); // consume 'point'
    const command: TubePointCommand = { type: "point", line, coordinates: [] };
    while (
      command.coordinates.length < 3 &&
      this.startsValue() &&
      !this.isWord(this.current(), "radius")
    )
      command.coordinates.push(this.parsePathValue());
    if (command.coordinates.length === 0)
      throw new ParseError(
        "A `tube`'s `point` needs coordinates — `point x y z radius r`",
        line,
        column,
      );
    if (this.isWord(this.current(), "radius")) {
      this.advance();
      command.radius = this.parseExpression();
    }
    return command;
  }

  /** `smoothUnion {`, `smoothDifference {` or `smoothIntersection {`, on the
   *  same terms as `bevel {`: none is a keyword, so a script's own value,
   *  function or block of the name keeps it. */
  private isSmoothUnionBlock(token: Token): boolean {
    return ["smoothUnion", "smoothDifference", "smoothIntersection"].some(
      (name) => this.isOwnBlock(token, name),
    );
  }

  /** `smoothUnion { … }`, one statement a line: `ball x y z radius r` and
   *  `capsule x y z x y z radius r` lines, the `for` loops and `define`s
   *  that make them, `blend`, `resolution` and `shell` (once each, not in a
   *  loop), and the options any shape takes (`position`, `orientation`,
   *  `size`, colour and material, `name`) with `radius`. */
  private parseSmoothUnion(): SmoothUnionNode {
    const { line, value } = this.advance(); // consume the block's name
    const node: SmoothUnionNode = {
      type: "smoothUnion",
      line,
      properties: {},
      commands: [],
    };
    if (value === "smoothDifference") node.operation = "difference";
    if (value === "smoothIntersection") node.operation = "intersection";
    node.commands = this.parseSmoothUnionBody(String(value), node);
    return node;
  }

  /** `{ … }` of a `smoothUnion`, or of a `for` inside one (no `block`: a
   *  loop holds parts and not the block's options). */
  private parseSmoothUnionBody(
    name: string,
    block?: SmoothUnionNode,
  ): SmoothUnionCommand[] {
    this.expect(TokenType.LBRACE);
    const commands = this.scoped(() => {
      this.skipNewlines();
      const parsed: SmoothUnionCommand[] = [];
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const option = (["blend", "resolution", "shell"] as const).find(
          (word) => this.isWord(token, word),
        );
        if (this.isWord(token, "ball") || this.isWord(token, "capsule"))
          parsed.push(this.parseSmoothPart(name));
        else if (token.type === TokenType.DEFINE)
          parsed.push(this.parseDefine());
        else if (token.type === TokenType.FOR) {
          this.advance();
          const { variable, iterable } = this.parseLoopHeader();
          const body = this.scoped(() => {
            this.bindName(variable);
            return this.parseSmoothUnionBody(name);
          });
          parsed.push({ type: "for", variable, iterable, commands: body });
        } else if (block && option) {
          if (block[option] !== undefined)
            throw new ParseError(
              `\`${name}\` takes one \`${option}\``,
              token.line,
              token.column,
            );
          this.advance();
          if (!this.startsValue())
            throw new ParseError(
              option === "blend"
                ? "`blend` needs a length — `blend 0.2`"
                : option === "shell"
                  ? "`shell` needs a thickness — `shell 0.1`"
                  : "`resolution` needs a whole number — `resolution 48`",
              token.line,
              token.column,
            );
          block[option] = this.parseExpression();
        } else if (!block || !this.parseProperty(block.properties))
          throw new ParseError(
            block
              ? `Unexpected \`${String(token.value)}\` in a \`${name}\` — it takes \`ball x y z radius r\` and \`capsule x y z x y z radius r\` lines, \`for\` loops of them, \`blend\`, \`resolution\`, \`shell\`, \`radius\` and a shape's own options`
              : `Unexpected \`${String(token.value)}\` in a \`${name}\`'s loop — it holds \`ball\` and \`capsule\` lines, \`define\`s and further loops`,
            token.line,
            token.column,
          );
        this.expectEndOfStatement();
        this.skipNewlines();
      }
      return parsed;
    });
    this.expect(TokenType.RBRACE);
    return commands;
  }

  /** `ball x [y [z]] [radius r]` or `capsule x y z x y z [radius r]` in a
   *  `smoothUnion`. The coordinates are read as a path's are; the word
   *  `radius` ends them, and what follows it is one expression. */
  private parseSmoothPart(name: string): SmoothPartCommand {
    const { line, column, value } = this.advance(); // consume the part's name
    const type = value === "ball" ? "ball" : "capsule";
    const command: SmoothPartCommand = { type, line, coordinates: [] };
    while (
      command.coordinates.length < (type === "ball" ? 3 : 6) &&
      this.startsValue() &&
      !this.isWord(this.current(), "radius")
    )
      command.coordinates.push(this.parsePathValue());
    if (command.coordinates.length === 0)
      throw new ParseError(
        type === "ball"
          ? `A \`${name}\`'s \`ball\` needs a centre — \`ball x y z radius r\``
          : `A \`${name}\`'s \`capsule\` needs its two ends — \`capsule x y z x y z radius r\``,
        line,
        column,
      );
    if (this.isWord(this.current(), "radius")) {
      this.advance();
      command.radius = this.parseExpression();
    }
    // The part's own material: each of a shape's material options that is a
    // keyword, once, to the end of the line.
    for (;;) {
      const token = this.current();
      const option = SMOOTH_PART_MATERIAL[token.type];
      if (option === undefined) break;
      const material = (command.material ??= {});
      if (material[option] !== undefined)
        throw new ParseError(
          `A \`${name}\`'s \`${type}\` takes one \`${option}\``,
          token.line,
          token.column,
        );
      this.parseProperty(material);
    }
    return command;
  }

  /** `subdivision {`, on the same terms as `bevel {`: not a keyword, so a
   *  script's own `subdivision` value, function or block keeps its name. */
  private isSubdivisionBlock(token: Token): boolean {
    return this.isOwnBlock(token, "subdivision");
  }

  /** A word that starts one of a block's own lines, where the script has
   *  given it no meaning of its own: not a keyword, so a value, a function
   *  or a block of the name is still the script's, in the block too. */
  private isOwnWord(token: Token, word: string): boolean {
    return (
      this.isWord(token, word) &&
      !this.values.has(word) &&
      !this.blocks.has(word) &&
      !this.callable.has(word)
    );
  }

  /** `subdivision { levels n; ends round; crease …; loft { … } }`, one
   *  statement a line. `levels` and `ends` are the block's own options, each
   *  given once, and `crease` its own line, any number of times; every other
   *  line is a statement as in a `group`, and together they build the loft. */
  private parseSubdivision(): SubdivisionNode {
    const { line } = this.advance(); // consume 'subdivision'
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const node: SubdivisionNode = {
      type: "subdivision",
      line,
      creases: [],
      children: [],
    };
    let ends = false;
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        if (this.isOwnWord(token, "levels")) {
          if (node.levels !== undefined)
            throw new ParseError(
              "`subdivision` takes one `levels`",
              token.line,
              token.column,
            );
          this.advance();
          if (!this.startsValue() || this.current().line !== token.line)
            throw new ParseError(
              "`levels` needs a whole number — `levels 2`",
              token.line,
              token.column,
            );
          node.levels = this.parseExpression();
          this.expectEndOfStatement();
        } else if (this.isOwnWord(token, "ends")) {
          if (ends)
            throw new ParseError(
              "`subdivision` takes one `ends`",
              token.line,
              token.column,
            );
          ends = true;
          this.advance();
          const how = this.current();
          const name = typeof how.value === "string" ? how.value : "";
          if (name !== "flat" && name !== "round")
            throw new ParseError(
              "`subdivision` needs `ends` to say how the loft's two ends are drawn — `ends flat` (flat, with a sharp rim, which is what it does without the line) or `ends round` (rounded over)",
              token.line,
              token.column,
            );
          this.advance();
          if (name === "round") node.ends = "round";
          this.expectEndOfStatement();
        } else if (this.isOwnWord(token, "crease")) {
          node.creases.push(this.parseSubdivisionCrease());
          this.expectEndOfStatement();
        } else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `crease rail i [j …] [sharpness s]` or `crease section k [l …]
   *  [sharpness s]`. The numbers are read as a path's coordinates are; the
   *  word `sharpness` ends them, and what follows it is one expression. */
  private parseSubdivisionCrease(): SubdivisionCreaseCommand {
    const { line, column } = this.advance(); // consume 'crease'
    const which = this.current();
    const along =
      this.isWord(which, "rail") || this.isWord(which, "rails")
        ? "rail"
        : this.isWord(which, "section") || this.isWord(which, "sections")
          ? "section"
          : undefined;
    if (along === undefined)
      throw new ParseError(
        "A `subdivision`'s `crease` names what it runs along — `crease rail 3` (along the loft, through point 3 of every section) or `crease section 2` (round section 2), with `sharpness s` after the numbers for a crease that is rounded a little",
        line,
        column,
      );
    this.advance();
    const command: SubdivisionCreaseCommand = { along, line, indices: [] };
    while (
      this.current().line === line &&
      this.startsValue() &&
      !this.isWord(this.current(), "sharpness")
    )
      command.indices.push(this.parsePathValue());
    if (command.indices.length === 0)
      throw new ParseError(
        `A \`subdivision\`'s \`crease ${along}\` needs the number of a ${along}, from 1 — \`crease ${along} 1\``,
        line,
        column,
      );
    if (
      this.isWord(this.current(), "sharpness") &&
      this.current().line === line
    ) {
      this.advance();
      if (!this.startsValue() || this.current().line !== line)
        throw new ParseError(
          "`sharpness` needs a number above 0 — `sharpness 2`",
          line,
          column,
        );
      command.sharpness = this.parseExpression();
    }
    return command;
  }

  /** `parametric {`, on the same terms as `bevel {`: not a keyword, so a
   *  script's own `parametric` value, function or block keeps its name. */
  private isParametricBlock(token: Token): boolean {
    return this.isOwnBlock(token, "parametric");
  }

  /** `parametric { … }`, one statement a line: `point x y z` (once, the
   *  formula, in `u` and `v`), the `define`s it reads, `range u a b`,
   *  `range v a b`, `segments n [m]`, `wrap u [v]` and
   *  `displace h [scale s] [seed n]` (once each), and the
   *  options any shape takes (`position`, `orientation`, `size`, colour and
   *  material, `name`). `u` and `v` are values in the block, whatever the
   *  script named so outside it. */
  private parseParametric(): ParametricNode {
    const { line } = this.advance(); // consume 'parametric'
    this.expect(TokenType.LBRACE);
    const node: ParametricNode = {
      type: "parametric",
      line,
      defines: [],
      properties: {},
    };
    /** `u` or `v` at the current token, on the line of `from`. */
    const parameter = (from: Token): "u" | "v" | undefined => {
      const token = this.current();
      if (token.line !== from.line) return undefined;
      if (this.isWord(token, "u")) return "u";
      return this.isWord(token, "v") ? "v" : undefined;
    };
    /** Up to `most` values on the line of `from`, read as a path's are. */
    const values = (from: Token, most: number): Expression[] => {
      const read: Expression[] = [];
      while (
        read.length < most &&
        this.current().line === from.line &&
        this.startsValue()
      )
        read.push(this.parsePathValue());
      return read;
    };
    const once = (token: Token, taken: boolean, what: string): void => {
      if (taken)
        throw new ParseError(
          `\`parametric\` takes one ${what}`,
          token.line,
          token.column,
        );
    };
    this.scoped(() => {
      this.bindName("u");
      this.bindName("v");
      this.skipNewlines();
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        if (token.type === TokenType.POINT) {
          once(token, node.point !== undefined, "`point`, its one formula");
          this.advance();
          const coordinates = values(token, 3);
          if (coordinates.length !== 1 && coordinates.length !== 3)
            throw new ParseError(
              "A `parametric`'s `point` needs the place of the surface at `u` and `v` — `point cos(u) sin(u) v`: three expressions, or one that is a vector",
              token.line,
              token.column,
            );
          node.point = { line: token.line, coordinates };
        } else if (token.type === TokenType.DEFINE) {
          node.defines.push(this.parseDefine());
        } else if (this.isWord(token, "range")) {
          this.advance();
          const which = parameter(token);
          if (which) this.advance();
          const [from, to] = which ? values(token, 2) : [];
          if (!which || !from || !to)
            throw new ParseError(
              "A `parametric`'s `range` names a parameter and where it starts and ends — `range u 0 2 * pi`",
              token.line,
              token.column,
            );
          const key = which === "u" ? "rangeU" : "rangeV";
          once(token, node[key] !== undefined, `\`range ${which}\``);
          node[key] = [from, to];
        } else if (this.isWord(token, "segments")) {
          once(token, node.segments !== undefined, "`segments`");
          this.advance();
          node.segments = values(token, 2);
          if (node.segments.length === 0)
            throw new ParseError(
              "A `parametric`'s `segments` needs the parts its surface is drawn in — `segments 48`, or `segments 96 24` along u and v",
              token.line,
              token.column,
            );
        } else if (this.isWord(token, "wrap")) {
          once(token, node.wrap !== undefined, "`wrap`");
          this.advance();
          const wrap: NonNullable<ParametricNode["wrap"]> = {};
          for (let which = parameter(token); which; which = parameter(token)) {
            wrap[which] = true;
            this.advance();
          }
          if (!wrap.u && !wrap.v)
            throw new ParseError(
              "A `parametric`'s `wrap` names the parameters that come back to where they started — `wrap u`, `wrap v` or `wrap u v`",
              token.line,
              token.column,
            );
          node.wrap = wrap;
        } else if (this.isWord(token, "displace")) {
          once(token, node.displace !== undefined, "`displace`");
          this.advance();
          const [height] = values(token, 1);
          if (!height)
            throw new ParseError(
              "A `parametric`'s `displace` needs how far its surface is raised by a noise — `displace 1.5 scale 40 seed 7`",
              token.line,
              token.column,
            );
          const displace: NonNullable<ParametricNode["displace"]> = {
            line: token.line,
            height,
          };
          // `scale` and `seed`, in either order, as a `noise` line's are.
          for (;;) {
            const next = this.current();
            const option =
              next.line !== token.line
                ? undefined
                : next.type === TokenType.SCALE
                  ? "scale"
                  : next.type === TokenType.SEED
                    ? "seed"
                    : undefined;
            if (!option) break;
            once(
              next,
              displace[option] !== undefined,
              `\`${option}\` for its \`displace\``,
            );
            this.advance();
            displace[option] = this.parsePathValue();
          }
          node.displace = displace;
        } else if (
          !this.parseDeformation(node.properties) &&
          !this.parseDecal(node.properties) &&
          !this.parseProperty(node.properties)
        )
          throw new ParseError(
            `Unexpected \`${String(token.value)}\` in a \`parametric\` — it takes \`point x y z\` (in \`u\` and \`v\`), \`define\`s, \`range u a b\`, \`range v a b\`, \`segments\`, \`wrap\`, \`displace\` and a shape's own options`,
            token.line,
            token.column,
          );
        this.expectEndOfStatement();
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `bend {`, `twist {` or `taper {`, on the same terms as `bevel {`: none
   *  is a keyword, so a script's own value, function or block of the name
   *  keeps its meaning. */
  private deformBlock(token: Token): DeformNode["kind"] | undefined {
    return DEFORM_KINDS.find((kind) => this.isOwnBlock(token, kind));
  }

  /** `mirror {` or `solidify {`, on the same terms. */
  private modifierBlock(token: Token): ModifierNode["kind"] | undefined {
    return MODIFIER_KINDS.find((kind) => this.isOwnBlock(token, kind));
  }

  /** `bend { angle a; axis y; toward x; segments n; … }`, `twist { angle a;
   *  axis y; segments n; … }` and `taper { factor f; axis y; segments n; … }`,
   *  one statement a line. */
  private parseDeform(kind: DeformNode["kind"]): DeformNode {
    const { line } = this.advance(); // consume the block's name
    const node: DeformNode = {
      type: "deform",
      kind,
      line,
      properties: {},
      children: [],
    };
    this.parseOwnBlockBody(node);
    return node;
  }

  /** `mirror { axis x; replace; … }` and `solidify { thickness t; offset o;
   *  … }`, one statement a line. */
  private parseModifier(kind: ModifierNode["kind"]): ModifierNode {
    const { line } = this.advance(); // consume the block's name
    const node: ModifierNode = {
      type: "modifier",
      kind,
      line,
      properties: {},
      children: [],
    };
    this.parseOwnBlockBody(node);
    return node;
  }

  /** `{ … }` of a deformation or a modifier. The block's options are each
   *  given once; `position`, `orientation` and `size` place the result, as a
   *  builder's do; every other line is a statement as in a `group`, and
   *  together they build what the block works on. */
  private parseOwnBlockBody(node: DeformNode | ModifierNode): void {
    const { kind } = node;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const own = OWN_BLOCK_OPTIONS[kind];
    const given = new Set<OwnBlockOption>();
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const option = OWN_BLOCK_OPTION_NAMES.find((name) =>
          this.isWord(token, name),
        );
        if (option !== undefined && own.includes(option)) {
          // (A lattice's `move` is a line for each control point.)
          if (given.has(option) && option !== "move")
            throw new ParseError(
              `\`${kind}\` takes one \`${option}\``,
              token.line,
              token.column,
            );
          given.add(option);
          this.advance();
          this.parseOwnBlockOption(node, option, token);
          this.expectEndOfStatement();
        } else if (
          option !== undefined &&
          !this.values.has(option) &&
          !this.blocks.has(option) &&
          !this.callable.has(option)
        ) {
          throw new ParseError(
            `\`${kind}\` has no \`${option}\` — it takes ${own.map((name) => `\`${name}\``).join(", ")}, \`position\`, \`orientation\`, \`size\` and the shapes it ${OWN_BLOCK_VERB[kind]}`,
            token.line,
            token.column,
          );
        } else if (
          token.type === TokenType.POSITION ||
          token.type === TokenType.ROTATION ||
          token.type === TokenType.ORIENTATION ||
          token.type === TokenType.SIZE
        ) {
          this.parseProperty(node.properties);
          this.expectEndOfStatement();
        } else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
  }

  /** What follows a deformation's or a modifier's option word. */
  private parseOwnBlockOption(
    node: DeformNode | ModifierNode,
    option: OwnBlockOption,
    word: Token,
  ): void {
    if (option === "axis") {
      node.axis = this.parseAxisName(node.kind, option);
    } else if (node.type === "deform") {
      if (option === "divisions" || option === "move") {
        // Numbers to the end of the line, read as a path's coordinates are.
        const values: Expression[] = [];
        while (this.current().line === word.line && this.startsValue())
          values.push(this.parsePathValue());
        if (values.length === 0)
          throw new ParseError(
            option === "move"
              ? "A `lattice`'s `move` needs a control point and how far it moves — `move 1 2 3 0.1 0 0`"
              : "A `lattice`'s `divisions` needs the parts its box is divided in — `divisions 2`, or `divisions 2 3 2` for x, y and z",
            word.line,
            word.column,
          );
        if (option === "divisions") node.divisions = values;
        else (node.moves ??= []).push({ line: word.line, values });
      } else if (option === "toward") {
        const negative = this.current().type === TokenType.MINUS;
        if (negative || this.current().type === TokenType.PLUS) this.advance();
        node.toward = { axis: this.parseAxisName(node.kind, option), negative };
      } else if (
        option === "angle" ||
        option === "factor" ||
        option === "segments"
      )
        node[option] = this.parseExpression();
    } else if (option === "replace") {
      // A word on its own: nothing follows it.
      node.replace = true;
    } else if (option === "thickness" || option === "offset")
      node[option] = this.parseExpression();
  }

  /** `scatter {`, on the same terms as `bevel {`: not a keyword, so a
   *  script's own `scatter` value, function or block keeps its name. */
  private isScatterBlock(token: Token): boolean {
    return this.isOwnBlock(token, "scatter");
  }

  /** `scatter { count n; seed s; align; size a [b]; turn t; surface { … };
   *  … }`, one statement a line. The options are the block's own, each given
   *  once: here `seed` and `size` are the scatter's (where its generator
   *  starts, and what a copy is scaled by), not the script's command and a
   *  shape's option. `surface { … }` holds statements as a `group` does, and
   *  builds what is scattered over; `position` and `orientation` place the
   *  result; every other line is a statement as in a `group`, and together
   *  they build what is copied. */
  private parseScatter(template = false): ScatterNode {
    let pattern: ScatterNode | undefined;
    const { line } = this.advance(); // consume 'scatter'
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const node: ScatterNode = {
      type: "scatter",
      line,
      properties: {},
      children: [],
    };
    const once = (token: Token, taken: boolean, what: string): void => {
      if (taken)
        throw new ParseError(
          `\`scatter\` takes one \`${what}\``,
          token.line,
          token.column,
        );
    };
    /** Statements to the closing brace, as a `group`'s. */
    const statements = (into: SceneNode[], own: () => boolean): void =>
      this.scoped(() => {
        while (
          this.current().type !== TokenType.RBRACE &&
          this.current().type !== TokenType.EOF
        ) {
          if (!own()) {
            const child = this.parseStatementLine();
            if (child) into.push(child);
          }
          this.skipNewlines();
        }
      });
    statements(node.children, () => {
      const token = this.current();
      if (
        template &&
        ![
          "count",
          "density",
          "seed",
          "spacing",
          "turn",
          "size",
          "align",
          "altitude",
          "slope",
        ].includes(this.lineWord(token) ?? "")
      )
        throw new ParseError(
          "A scatter rule contains only placement settings",
          token.line,
          token.column,
        );
      if (
        !template &&
        this.isWord(token, "pattern") &&
        this.peek().type === TokenType.IDENTIFIER &&
        !this.isTaken("pattern")
      ) {
        once(token, !!pattern, "pattern");
        this.advance();
        const alias = this.advance();
        const rule = this.rules.get(String(alias.value));
        if (rule?.type !== "scatter")
          throw new ParseError(
            "Expected a scatter rule",
            alias.line,
            alias.column,
          );
        pattern = rule;
        this.expectEndOfStatement();
        return true;
      }
      if (
        this.isWord(token, "surface") &&
        this.peek().type === TokenType.LBRACE
      ) {
        once(token, node.surface !== undefined, "surface");
        this.advance();
        this.expect(TokenType.LBRACE);
        this.skipNewlines();
        const children: SceneNode[] = [];
        statements(children, () => false);
        this.expect(TokenType.RBRACE);
        node.surface = { line: token.line, children };
      } else if (
        (this.isWord(token, "accept") ||
          this.isWord(token, "exclude") ||
          this.isWord(token, "minSpacing") ||
          this.isWord(token, "scaleBy")) &&
        !this.isTaken(String(token.value))
      ) {
        const field = token.value as
          "accept" | "exclude" | "minSpacing" | "scaleBy";
        once(token, node[field] !== undefined, field);
        this.advance();
        node[field] = this.parseExpression();
      } else if (this.isWord(token, "altitude")) {
        once(token, node.altitude !== undefined, "altitude");
        this.advance();
        node.altitude = [this.parsePathValue(), this.parsePathValue()];
      } else if (
        (this.isWord(token, "density") &&
          !this.blocks.has("density") &&
          !this.callable.has("density")) ||
        ["count", "turn", "spacing", "slope"].some((word) =>
          this.isWord(token, word),
        )
      ) {
        const option = token.value as
          "count" | "density" | "turn" | "spacing" | "slope";
        once(token, node[option] !== undefined, option);
        this.advance();
        node[option] = this.parseExpression();
      } else if (token.type === TokenType.SEED) {
        once(token, node.seed !== undefined, "seed");
        this.advance();
        node.seed = this.parseExpression();
      } else if (this.isWord(token, "align")) {
        once(token, node.align !== undefined, "align");
        this.advance();
        // A word on its own: nothing follows it.
        node.align = true;
      } else if (token.type === TokenType.SIZE) {
        once(token, node.size !== undefined, "size");
        this.advance();
        // Numbers to the end of the line, read as a path's coordinates are.
        const values: Expression[] = [];
        while (this.current().line === token.line && this.startsValue())
          values.push(this.parsePathValue());
        if (values.length === 0)
          throw new ParseError(
            "A `scatter`'s `size` needs what each copy is scaled by — `size 1.5`, or `size 0.7 1.3` for the least and the most",
            token.line,
            token.column,
          );
        node.size = values;
      } else if (
        token.type === TokenType.POSITION ||
        token.type === TokenType.ROTATION ||
        token.type === TokenType.ORIENTATION
      ) {
        this.parseProperty(node.properties);
      } else return false;
      this.expectEndOfStatement();
      return true;
    });
    this.expect(TokenType.RBRACE);
    if (pattern) {
      const defaults: ScatterNode = { ...pattern };
      if (node.count || node.density) {
        delete defaults.count;
        delete defaults.density;
      }
      return { ...defaults, ...node };
    }
    return node;
  }

  /** `animate {`, on the same terms as `bevel {`: not a keyword, so a
   *  script's own `animate` value, function or block keeps its name. */
  private isAnimateBlock(token: Token): boolean {
    return this.isOwnBlock(token, "animate");
  }

  /** `animate { ease smooth; key t position … orientation … size …; … }`, one
   *  statement a line. `ease` is given once and `key` once a time;
   *  `position`, `orientation` and `size` place the block where no key does;
   *  every other line is a statement as in a `group`, and together they build
   *  what the block carries. */
  private parseAnimate(template = false): AnimateNode {
    const { line } = this.advance(); // consume 'animate'
    const node: AnimateNode = {
      type: "animate",
      line,
      keys: [],
      properties: {},
      children: [],
    };
    this.parseAnimateBody(node, "animate", template);
    return node;
  }

  /** The braces of an `animate` or a `bone`, into `node`: the same lines in
   *  both. */
  private parseAnimateBody(
    node: AnimateLines,
    block: "animate" | "bone",
    template = false,
  ): void {
    let applied = false;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const timeline =
          this.isWord(token, "key") ||
          this.isAnimateLine(token, "motion") ||
          this.isAnimateLine(token, "duration") ||
          this.isAnimateLine(token, "steps") ||
          this.isWord(token, "ease");
        if (template && !timeline)
          throw new ParseError(
            "A motion rule contains only animation lines",
            token.line,
            token.column,
          );
        if (applied && timeline)
          throw new ParseError(
            "Use a single motion rule or inline animation lines",
            token.line,
            token.column,
          );
        if (
          !template &&
          this.isAnimateLine(token, "motion") &&
          this.peek().type === TokenType.IDENTIFIER &&
          this.rules.has(String(this.peek().value))
        ) {
          this.advance();
          const alias = this.advance();
          const rule = this.rules.get(String(alias.value));
          if (
            rule?.type !== "animate" ||
            node.keys.length ||
            node.motion ||
            node.duration ||
            node.steps ||
            node.ease ||
            (block === "bone" && rule.keys.some((k) => k.visible))
          )
            throw new ParseError(
              "Expected a single compatible motion rule",
              alias.line,
              alias.column,
            );
          node.keys = rule.keys.slice();
          if (rule.motion) node.motion = { ...rule.motion };
          if (rule.steps) node.steps = rule.steps;
          if (rule.duration) node.duration = rule.duration;
          if (rule.ease) node.ease = rule.ease;
          if (this.isWord(this.current(), "delay")) {
            this.advance();
            node.motionDelay = this.parseExpression();
          }
          applied = true;
          this.expectEndOfStatement();
        } else if (this.isWord(token, "key")) {
          node.keys.push(this.parseAnimateKey(block === "animate"));
          this.expectEndOfStatement();
        } else if (this.isAnimateLine(token, "motion")) {
          this.parseAnimateMotion((node.motion ??= {}));
          this.expectEndOfStatement();
        } else if (
          this.isAnimateLine(token, "duration") ||
          this.isAnimateLine(token, "steps") ||
          this.isWord(token, "ease")
        ) {
          this.parseAnimatePace(node, block);
        } else if (
          token.type === TokenType.POSITION ||
          token.type === TokenType.ROTATION ||
          token.type === TokenType.ORIENTATION ||
          token.type === TokenType.SIZE ||
          (block === "animate" && this.isNameLine(token))
        ) {
          this.parseProperty(node.properties);
          this.expectEndOfStatement();
        } else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
  }

  /** The `duration d`, `steps n` or `ease …` line at the current token, once
   *  a block: an `animate`'s, a `bone`'s, or a `skeleton`'s for its bones. */
  private parseAnimatePace(
    node: AnimateLines | SkeletonNode,
    block: "animate" | "bone" | "skeleton",
  ): void {
    const token = this.advance();
    const name = token.value as "duration" | "steps" | "ease";
    if (node[name] !== undefined)
      throw new ParseError(
        `\`${block}\` takes one \`${name}\``,
        token.line,
        token.column,
      );
    if (name === "ease") {
      const word = this.current();
      const ease =
        word.type === TokenType.IDENTIFIER && word.line === token.line
          ? String(word.value)
          : "";
      if (ease !== "linear" && ease !== "smooth" && ease !== "hold")
        throw new ParseError(
          `${block === "animate" ? "An" : "A"} \`${block}\`'s \`ease\` names how it moves between keys — \`ease linear\`, \`ease smooth\` or \`ease hold\``,
          token.line,
          token.column,
        );
      this.advance();
      node.ease = ease;
    } else node[name] = { line: token.line, value: this.parsePathValue() };
    this.expectEndOfStatement();
  }

  /** `skeleton {`, on the same terms as `bevel {`: not a keyword, so a
   *  script's own `skeleton` value, function or block keeps its name. */
  private isSkeletonBlock(token: Token): boolean {
    return this.isOwnBlock(token, "skeleton");
  }

  /** `bone "name" {`, `attach "name" {` or `ik "name" {`, where the script has
   *  given the word no meaning of its own. With no name after it (`bone {`) it is one still,
   *  so that what is missing is said. Where it may be used is the converter's
   *  to say: a `define` may hold one. */
  private namedBlock(
    token: Token,
  ): "bone" | "attach" | "ik" | "sway" | undefined {
    const next = this.peek();
    const named =
      next.type === TokenType.LBRACE ||
      next.type === TokenType.STRING ||
      next.type === TokenType.NUMBER ||
      next.type === TokenType.IDENTIFIER ||
      (next.type === TokenType.LPAREN && next.precedingWhitespace === true);
    if (token !== this.current() || !named || next.line !== token.line)
      return undefined;
    return (["bone", "attach", "ik", "sway"] as const).find(
      (name) =>
        this.isWord(token, name) &&
        !this.values.has(name) &&
        !this.blocks.has(name) &&
        !this.callable.has(name),
    );
  }

  /** The name between a `bone`, an `attach` or an `ik` and its brace: one
   *  value or several (`"thigh " side`), which are written together. */
  private parseBlockName(word: Token): Expression[] {
    const values: Expression[] = [];
    while (this.current().line === word.line && this.startsValue())
      values.push(this.parsePathValue());
    if (values.length === 0 || this.current().type !== TokenType.LBRACE) {
      const said = String(word.value);
      throw new ParseError(
        `${said === "bone" || said === "sway" ? "A" : "An"} \`${said}\` needs the bone's name in quotes, then its block — \`${said} "knee" {\``,
        word.line,
        word.column,
      );
    }
    return values;
  }

  /** `skeleton { duration 4; bone "hips" { … }; … }`: what its bones share,
   *  where it stands, then statements as in a `group`. */
  private parseSkeleton(): SkeletonNode {
    const { line } = this.advance(); // consume 'skeleton'
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const node: SkeletonNode = {
      type: "skeleton",
      line,
      properties: {},
      children: [],
    };
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const opens = (...words: string[]): boolean =>
          words.some((word) => this.isAnimateLine(token, word));
        if (opens("duration", "steps", "ease"))
          this.parseAnimatePace(node, "skeleton");
        else if (opens("key", "motion"))
          throw new ParseError(
            `A \`skeleton\` has no \`${String(token.value)}\` of its own: write it in the \`bone\` it moves, or put the \`skeleton\` in an \`animate\` to move the whole of it`,
            token.line,
            token.column,
          );
        else if (
          token.type === TokenType.POSITION ||
          token.type === TokenType.ROTATION ||
          token.type === TokenType.ORIENTATION ||
          token.type === TokenType.SIZE ||
          this.isNameLine(token)
        ) {
          this.parseProperty(node.properties);
          this.expectEndOfStatement();
        } else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `name "lead"` in an `animate`, a `skeleton` or a `rig`, as a shape's:
   *  what a `camera`'s or a `light`'s `target` names. */
  private isNameLine(token: Token): boolean {
    return (
      this.isWord(token, "name") &&
      this.peek().line === token.line &&
      !this.isTaken("name")
    );
  }

  /** Whether the script has given a word a meaning of its own. */
  private isTaken(word: string): boolean {
    return (
      this.values.has(word) || this.blocks.has(word) || this.callable.has(word)
    );
  }

  /** `rig humanoid {`, where the script has given the word no meaning of its
   *  own. Any word may stand for the kind, and none (`rig {`), so that what is
   *  wrong is said. */
  private isRigBlock(token: Token): boolean {
    const next = this.peek();
    return (
      token === this.current() &&
      this.isWord(token, "rig") &&
      next.line === token.line &&
      (next.type === TokenType.LBRACE ||
        (next.type === TokenType.IDENTIFIER &&
          this.peek(2).type === TokenType.LBRACE)) &&
      !this.isTaken("rig")
    );
  }

  /** `rig humanoid { … }`: its own lines, once each, and where it stands;
   *  then statements as in a `skeleton`. */
  private parseRig(): RigNode {
    const word = this.advance(); // consume 'rig'
    const wrong = (why: string, token = word): ParseError =>
      new ParseError(why, token.line, token.column);
    const said = this.current();
    const kind = RIG_KINDS.find((each) => this.isWord(said, each));
    if (!kind)
      throw wrong(
        `A \`rig\` is one of these kinds: ${RIG_KINDS.join(", ")} — \`rig humanoid {\`${said.type === TokenType.IDENTIFIER ? `, not \`${String(said.value)}\`` : ""}`,
      );
    this.advance();
    const node: RigNode = {
      type: "rig",
      line: word.line,
      kind,
      options: {},
      properties: {},
      children: [],
    };
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const option = RIG_OPTIONS.find((each) =>
          this.isAnimateLine(token, each),
        );
        if (
          this.isWord(token, "perform") &&
          this.peek().line === token.line &&
          !this.isTaken("perform")
        ) {
          this.advance();
          const alias = this.expect(TokenType.IDENTIFIER);
          const acting = this.rules.get(String(alias.value));
          if (kind !== "anime" || acting?.type !== "rig")
            throw wrong(
              "perform needs a face, dance or life motion on rig anime",
              token,
            );
          if (
            (acting.face && node.face) ||
            (acting.life && node.life) ||
            (acting.dance && node.dance)
          )
            throw wrong(
              "An acting motion duplicates a face, dance or life block",
              token,
            );
          if (acting.face) node.face = acting.face;
          if (acting.dance) node.dance = acting.dance;
          if (acting.life) node.life = acting.life;
          this.expectEndOfStatement();
        } else if (option) {
          this.advance();
          if (node.options[option] !== undefined)
            throw wrong(`\`rig\` takes one \`${option}\``, token);
          node.options[option] = {
            line: token.line,
            // (A colour may be several numbers.)
            value: (RIG_COLOR_OPTIONS as readonly string[]).includes(option)
              ? this.parseVectorOrExpression()
              : this.parsePathValue(),
          };
          this.expectEndOfStatement();
        } else if (this.isAnimateLine(token, "clip")) {
          if (node.clip)
            throw wrong(
              "A `rig` plays one `clip`, and this is another — `repeat` plays one again",
              token,
            );
          node.clip = this.parseRigClip();
          this.expectEndOfStatement();
        } else if (
          this.isWord(token, "dance") &&
          this.peek().type === TokenType.LBRACE &&
          this.peek().line === token.line &&
          !this.isTaken("dance")
        ) {
          if (node.dance)
            throw wrong(
              "A `rig` has one `dance`, and this is another — write all its moves in one",
              token,
            );
          node.dance = this.parseRigDance();
          this.skipNewlines();
        } else if (
          this.isWord(token, "life") &&
          this.peek().type === TokenType.LBRACE &&
          !this.isTaken("life")
        ) {
          if (kind !== "anime" || node.life)
            throw wrong(
              "life needs a rig anime and may appear only once",
              token,
            );
          node.life = this.parseRigLife();
          this.skipNewlines();
        } else if (
          this.isWord(token, "face") &&
          this.peek().type === TokenType.LBRACE &&
          this.peek().line === token.line &&
          !this.isTaken("face")
        ) {
          if (node.face)
            throw wrong(
              "A `rig` has one `face`, and this is another — write all its keys in one",
              token,
            );
          node.face = this.parseRigFace();
          this.skipNewlines();
        } else if (
          this.isWord(token, "animeHead") &&
          this.peek().type === TokenType.LBRACE &&
          this.peek().line === token.line &&
          !this.isTaken("animeHead")
        ) {
          if (node.head)
            throw wrong(
              "A `rig` has one `animeHead`, and this is another — write all its lines in one",
              token,
            );
          node.head = this.parseRigHead();
          this.skipNewlines();
        } else if (
          this.isWord(token, "gaze") &&
          this.peek().line === token.line &&
          !this.isTaken("gaze")
        ) {
          if (node.gaze)
            throw wrong("A `rig` has one `gaze`, and this is another", token);
          // (A `vrm`'s line, word for word; it ends its own statement.)
          node.gaze = this.parseVrmGaze();
        } else if (
          (this.isWord(token, "reach") || this.isWord(token, "plant")) &&
          this.peek().line === token.line &&
          !this.isTaken(String(token.value))
        ) {
          const reach = this.isWord(token, "reach");
          this.advance();
          const side = this.current();
          const right = this.isWord(side, "right");
          if (!right && !this.isWord(side, "left"))
            throw wrong("Choose left or right for a limb contact", side);
          this.advance();
          const ik: IkNode = {
            type: "ik",
            contact: reach ? "reach" : "plant",
            line: token.line,
            name: [
              {
                type: "string",
                value: (reach ? "hand " : "foot ") + (right ? "right" : "left"),
              },
            ],
            commands: [],
          };
          ik.commands = this.parseIkBody(ik);
          ik.pole ??= {
            line: token.line,
            values: (reach ? [-1, -0.45, right ? 0.32 : -0.32] : [1, 0, 0]).map(
              (value) => ({ type: "number" as const, value }),
            ),
          };
          node.children.push(ik);
        } else if (this.isWord(token, "bare") && !this.isTaken("bare")) {
          if (node.bare) throw wrong("`rig` takes one `bare`", token);
          this.advance();
          const names: Expression[] = [];
          while (this.current().line === token.line && this.startsValue())
            names.push(this.parsePathValue());
          node.bare = { line: token.line, names };
          this.expectEndOfStatement();
        } else if (
          token.type === TokenType.POSITION ||
          token.type === TokenType.ROTATION ||
          token.type === TokenType.ORIENTATION ||
          token.type === TokenType.SIZE ||
          this.isNameLine(token)
        ) {
          this.parseProperty(node.properties);
          this.expectEndOfStatement();
        } else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `clip walk [repeat n] [speed s] [duration d] [stride s] [around r]`, the
   *  options in any order. */
  private parseRigClip(): NonNullable<RigNode["clip"]> {
    const word = this.advance(); // consume 'clip'
    const wrong = (why: string, token = word): ParseError =>
      new ParseError(
        `${why} — \`clip walk repeat 4 speed 1.2\``,
        token.line,
        token.column,
      );
    const name = RIG_CLIPS.find((each) => this.isWord(this.current(), each));
    if (!name)
      throw wrong(
        `A \`clip\` is one of these: ${RIG_CLIPS.join(", ")}, not \`${String(this.current().value)}\``,
      );
    this.advance();
    const options: NonNullable<RigNode["clip"]>["options"] = {};
    while (this.current().line === word.line) {
      const token = this.current();
      const option = RIG_CLIP_OPTIONS.find((each) => this.isWord(token, each));
      if (!option) break;
      if (options[option] !== undefined)
        throw wrong(`A \`clip\` takes one \`${option}\``, token);
      this.advance();
      if (this.current().line !== word.line || !this.startsValue())
        throw wrong(`A \`clip\`'s \`${option}\` needs a number`, token);
      options[option] = this.parsePathValue();
    }
    return { line: word.line, name, options };
  }

  /** `dance { tempo 132; tap bars 2; spin beats 4 left with wave right }`: its
   *  own lines, and a move a line. The words are read here alone, so a
   *  script's own `step` or `left` does not change what a line says. */
  private parseRigDance(): RigDanceNode {
    const word = this.advance(); // consume 'dance'
    const wrong = (why: string, token: Token): ParseError =>
      new ParseError(
        `${why} — as \`tap bars 2\`, \`sidestep beats 4 left\` or \`spin beats 4 right with wave left\``,
        token.line,
        token.column,
      );
    const node: RigDanceNode = { line: word.line, options: {}, moves: [] };
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const said = danceWord(token);
      const option = DANCE_OPTIONS.find((each) => each === said);
      if (option) {
        this.advance();
        if (node.options[option] !== undefined)
          throw wrong(`A \`dance\` takes one \`${option}\``, token);
        if (this.current().line !== token.line || !this.startsValue())
          throw wrong(`A \`dance\`'s \`${option}\` needs a number`, token);
        node.options[option] = {
          line: token.line,
          value: this.parsePathValue(),
        };
      } else if (DANCE_MOVES.some((each) => each === said)) {
        node.moves.push(this.parseDanceMove());
      } else
        throw wrong(
          `A \`dance\` has a move a line, one of ${DANCE_MOVES.join(", ")}, or its \`tempo\`, \`meter\` or \`blend\`${said === undefined ? "" : `, not \`${said}\``}`,
          token,
        );
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return node;
  }

  private parseRigLife(): NonNullable<RigNode["life"]> {
    this.advance();
    const result: NonNullable<RigNode["life"]> = {};
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const names = [
      "seed",
      "breathing",
      "blink",
      "eyeMotion",
      "weightShift",
      "secondaryMotion",
    ] as const;
    while (this.current().type !== TokenType.RBRACE) {
      const token = this.current();
      const key = names.find(
        (name) =>
          token.type !== TokenType.STRING &&
          String(token.value).toLowerCase() === name.toLowerCase(),
      );
      if (!key || result[key])
        throw new ParseError(
          "life accepts one line each for " + names.join(", "),
          token.line,
          token.column,
        );
      this.advance();
      result[key] = { line: token.line, value: this.parsePathValue() };
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.advance();
    return result;
  }
  /** `face { blink every 3; key bar 2 expression happy mouth a; key beat 9
   *  wink left }`: its words read here alone, as a `dance`'s are. A `vrm`'s
   *  takes its own expressions, and no `hands`. */
  private parseRigFace(vrm = false): RigFaceNode {
    const word = this.advance(); // consume 'face'
    const wrong = (why: string, token: Token): ParseError =>
      new ParseError(
        `${why} — as \`key bar 2 expression happy\`, \`key 3.5 wink left\`, \`key beat 6 mouth a\`, \`key bar 4 hands peace right\` or \`blink every 3\``,
        token.line,
        token.column,
      );
    const node: RigFaceNode = { line: word.line, keys: [] };
    const said = (token: Token): string | undefined =>
      token.type === TokenType.IDENTIFIER || typeof token.value === "string"
        ? String(token.value).toLowerCase()
        : undefined;
    const pick = <T extends string>(
      list: readonly T[],
      what: string,
      token: Token,
    ): T => {
      const value = this.current();
      const name = value.line === token.line ? said(value) : undefined;
      const found = list.find((each) => each === name);
      if (!found)
        throw wrong(
          `A \`${what}\` is one of ${list.join(", ")}${name === undefined ? "" : `, not \`${name}\``}`,
          value,
        );
      this.advance();
      return found;
    };
    // `weight W`, right after an expression's or a mouth's name.
    const weight = (line: number): Expression | undefined => {
      const token = this.current();
      if (token.line !== line || said(token) !== "weight") return undefined;
      this.advance();
      if (this.current().line !== line || !this.startsValue())
        throw wrong("`weight` needs a number from 0 to 1", token);
      return this.parsePathValue();
    };
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const first = said(token);
      if (first === "blink") {
        if (node.blink) throw wrong("A `face` takes one `blink` line", token);
        this.advance();
        const next = this.current();
        if (next.line === token.line && said(next) === "none") {
          this.advance();
          node.blink = { line: token.line, none: true };
        } else if (next.line === token.line && said(next) === "every") {
          this.advance();
          if (this.current().line !== token.line || !this.startsValue())
            throw wrong(
              "`blink every` needs the seconds between blinks",
              token,
            );
          node.blink = { line: token.line, every: this.parsePathValue() };
        } else
          throw wrong(
            "A `blink` line is `blink none` or `blink every S`",
            token,
          );
      } else if (first === "key") {
        this.advance();
        const unit = this.timeUnit(token);
        if (this.current().line !== token.line || !this.startsValue())
          throw wrong("A `key` needs its time", token);
        const key: RigFaceKey = {
          line: token.line,
          ...(unit ? { unit } : {}),
          time: this.parsePathValue(),
        };
        let any = false;
        while (
          this.current().line === token.line &&
          this.current().type !== TokenType.NEWLINE &&
          this.current().type !== TokenType.RBRACE &&
          this.current().type !== TokenType.EOF
        ) {
          const at = this.current();
          const name = said(at);
          const twice = (): ParseError =>
            wrong(`A \`key\` takes one \`${name}\``, at);
          if (name === "expression") {
            if (key.expression) throw twice();
            this.advance();
            key.expression = pick<string>(
              vrm ? VRM_FACE_EXPRESSIONS : ANIME_EXPRESSIONS,
              "expression",
              at,
            );
            const share = weight(token.line);
            if (share) key.expressionWeight = share;
          } else if (name === "mouth") {
            if (key.mouth) throw twice();
            this.advance();
            key.mouth = pick(ANIME_MOUTHS, "mouth", at);
            const share = vrm ? weight(token.line) : undefined;
            if (share) key.mouthWeight = share;
          } else if (name === "wink") {
            if (key.wink) throw twice();
            this.advance();
            key.wink = pick(["left", "right"] as const, "wink", at);
          } else if (name === "blink") {
            if (key.blink) throw twice();
            this.advance();
            key.blink = true;
          } else if (name === "hands") {
            if (vrm) throw wrong("A `vrm`'s `face` takes no `hands`", at);
            if (key.hands) throw twice();
            this.advance();
            const gesture = pick(ANIME_GESTURES, "hands", at);
            const side = this.current();
            const which = side.line === token.line ? said(side) : undefined;
            if (which === "left" || which === "right" || which === "both") {
              this.advance();
              key.hands = { gesture, side: which };
            } else key.hands = { gesture };
          } else
            throw wrong(
              `A face \`key\` says \`expression\`, \`mouth\`, \`wink\`, \`blink\` or \`hands\`${name === undefined ? "" : `, not \`${name}\``}`,
              at,
            );
          any = true;
        }
        if (!any) throw wrong("A `key` needs what the face does then", token);
        node.keys.push(key);
      } else
        throw wrong(
          `A \`face\` has \`key\` lines and a \`blink\` line${first === undefined ? "" : `, not \`${first}\``}`,
          token,
        );
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `animeHead { width 1.1 / eyes x 0.16 size 1.1 / front "front.png" crop
   *  0.1 0 0.9 1 }` (one line each, in a `rig anime`): a line each, a word and then words and values. A bare word
   *  that the block knows is a word (so a script's own `x` does not change
   *  what a line says); anything else that starts a value is one. */
  private parseRigHead(): RigHeadNode {
    const word = this.advance(); // consume 'animeHead'
    const node: RigHeadNode = { line: word.line, lines: [] };
    const known = new Set<string>([...HEAD_LINES, ...HEAD_WORDS]);
    const wordOf = (token: Token): string | undefined =>
      token.type !== TokenType.STRING &&
      typeof token.value === "string" &&
      /^[a-z]+$/i.test(token.value) &&
      known.has(token.value)
        ? token.value
        : undefined;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const name = wordOf(token);
      if (name === undefined)
        throw new ParseError(
          `An \`animeHead\` has a line each: ${HEAD_LINES.join(", ")}${typeof token.value === "string" ? `, not \`${token.value}\`` : ""}`,
          token.line,
          token.column,
        );
      this.advance();
      const args: RigHeadNode["lines"][number]["args"] = [];
      while (
        this.current().line === token.line &&
        this.current().type !== TokenType.NEWLINE &&
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const at = this.current();
        const said = wordOf(at);
        if (said !== undefined) {
          this.advance();
          args.push({ word: said });
        } else if (this.startsValue()) {
          args.push({ value: this.parsePathValue() });
        } else
          throw new ParseError(
            `An \`animeHead\` line has words and values; \`${String(at.value)}\` is neither`,
            at.line,
            at.column,
          );
      }
      node.lines.push({ line: token.line, name, args });
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `spin beats 4 left with wave right`: a move, then its options in any
   *  order. */
  private parseDanceMove(): RigDanceNode["moves"][number] {
    const word = this.advance();
    const name = String(word.value);
    const move: RigDanceNode["moves"][number] = {
      line: word.line,
      name,
      options: {},
    };
    const wrong = (why: string, token: Token): ParseError =>
      new ParseError(
        `${why} — as \`tap beats 4 left with wave right\``,
        token.line,
        token.column,
      );
    while (
      this.current().line === word.line &&
      this.current().type !== TokenType.NEWLINE &&
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const said = danceWord(token);
      if (said === "left" || said === "right") {
        if (move.side) throw wrong(`\`${name}\` goes one way`, token);
        move.side = said;
        this.advance();
        continue;
      }
      if (said === "with") {
        if (move.gesture) throw wrong(`\`${name}\` takes one \`with\``, token);
        this.advance();
        const gesture = danceWord(this.current());
        if (!DANCE_GESTURES.some((each) => each === gesture))
          throw wrong(
            `\`with\` is one of ${DANCE_GESTURES.join(", ")}${gesture === undefined ? "" : `, not \`${gesture}\``}`,
            this.current(),
          );
        this.advance();
        move.gesture = { name: gesture as string };
        const side = danceWord(this.current());
        if (
          gesture !== "nod" &&
          this.current().line === word.line &&
          (side === "left" || side === "right" || side === "both")
        ) {
          move.gesture.side = side;
          this.advance();
        }
        continue;
      }
      const option = DANCE_MOVE_OPTIONS.find((each) => each === said);
      if (!option)
        throw wrong(
          `\`${name}\` takes \`beats\` or \`bars\`, \`left\` or \`right\`, \`turns\`, \`stride\`, \`blend\` and \`with\`${said === undefined ? "" : `, not \`${said}\``}`,
          token,
        );
      if (move.options[option] !== undefined)
        throw wrong(`\`${name}\` takes one \`${option}\``, token);
      this.advance();
      if (this.current().line !== word.line || !this.startsValue())
        throw wrong(`\`${name}\`'s \`${option}\` needs a number`, token);
      move.options[option] = this.parsePathValue();
    }
    return move;
  }

  /** `bone "name" { … }`: the lines of an `animate`, and what it carries. */
  private parseBone(): BoneNode {
    const word = this.advance(); // consume 'bone'
    const node: BoneNode = {
      type: "bone",
      line: word.line,
      name: this.parseBlockName(word),
      keys: [],
      properties: {},
      children: [],
    };
    this.parseAnimateBody(node, "bone");
    return node;
  }

  /** `attach "name" { … }`: statements as in a `group`. */
  private parseAttach(): AttachNode {
    const word = this.advance(); // consume 'attach'
    const name = this.parseBlockName(word);
    const children = this.scoped(() => this.parseBlock());
    return { type: "attach", line: word.line, name, children };
  }

  /** `skinned {`, on the same terms as `bevel {`: not a keyword, so a script's
   *  own `skinned` value, function or block keeps its name. */
  private isSkinnedBlock(token: Token): boolean {
    return this.isOwnBlock(token, "skinned");
  }

  /** How many `skinned` blocks the statement being read is inside: its lines
   *  are words of it alone. */
  private skinnedDepth = 0;

  /** `skinned { … }`: statements as in a `group`, its own lines among them. */
  private parseSkinned(): SkinnedNode {
    const { line } = this.advance(); // consume 'skinned'
    this.skinnedDepth++;
    try {
      const children = this.scoped(() => this.parseBlock());
      return { type: "skinned", line, children };
    } finally {
      this.skinnedDepth--;
    }
  }

  private skinLine(token: Token): SkinLineNode["kind"] | undefined {
    if (this.skinnedDepth === 0) return undefined;
    return (["bones", "blend", "weight"] as const).find((word) =>
      this.isAnimateLine(token, word),
    );
  }

  /** `bones "a" "b"`, `blend ["name"] b` or `weight "name" position x y z
   *  radius r [amount a]`, in a `skinned`. */
  private parseSkinLine(kind: SkinLineNode["kind"]): SkinLineNode {
    const word = this.advance();
    const usage = {
      bones: '`bones "upper arm" "forearm"`',
      blend: '`blend 0.2` for every joint, or `blend "knee" 0.2` for one',
      weight: '`weight "hand" position 0 1.2 0 radius 0.3`',
    }[kind];
    const wrong = (why: string, token = word): ParseError =>
      new ParseError(`${why} — ${usage}`, token.line, token.column);
    const own = (): "radius" | "amount" | undefined =>
      (["radius", "amount"] as const).find((name) =>
        this.isWord(this.current(), name),
      );
    /** The values from here to the next of the line's own words. */
    const values = (): Expression[] => {
      const read: Expression[] = [];
      while (
        this.current().line === word.line &&
        this.startsValue() &&
        !(kind === "weight" && own())
      )
        read.push(this.parsePathValue());
      return read;
    };
    const name = values();
    const node: SkinLineNode = {
      type: "skinLine",
      kind,
      line: word.line,
      name,
    };
    if (kind === "bones") {
      if (name.length === 0)
        throw wrong(
          "A `skinned`'s `bones` needs the names of the bones it follows",
        );
      return node;
    }
    if (kind === "blend") {
      const value = name.pop();
      if (!value) throw wrong("A `skinned`'s `blend` needs a length");
      node.value = value;
      return node;
    }
    while (this.current().line === word.line) {
      const token = this.current();
      const part = token.type === TokenType.POSITION ? "position" : own();
      if (!part) break;
      if (node[part] !== undefined)
        throw wrong(`A \`weight\` takes one \`${part}\``, token);
      this.advance();
      const [first, ...more] = values();
      if (!first)
        throw wrong(`A \`weight\`'s \`${part}\` needs its value`, token);
      if (part === "position") node.position = [first, ...more];
      else if (more.length > 0)
        throw wrong(`A \`weight\`'s \`${part}\` is one number`, token);
      else node[part] = first;
    }
    if (name.length === 0 || !node.position || !node.radius)
      throw wrong(
        "A `skinned`'s `weight` needs the bone's name, and the `position` and `radius` of what follows it",
      );
    return node;
  }

  /** `ik "name" { pole x y z; lift h; ease smooth; … }`, one statement a
   *  line: those three once each, and `lock`, `key` and `fk` lines in order
   *  of time, with the `for` loops and `define`s that make them. */
  private parseIk(): IkNode {
    const word = this.advance(); // consume 'ik'
    const node: IkNode = {
      type: "ik",
      line: word.line,
      name: this.parseBlockName(word),
      commands: [],
    };
    node.commands = this.parseIkBody(node);
    return node;
  }

  /** `{ … }` of an `ik`, or of a `for` inside one (no `ik`: a loop holds the
   *  lines that have times). */
  private parseIkBody(ik?: IkNode): IkCommand[] {
    this.expect(TokenType.LBRACE);
    const commands = this.scoped(() => {
      this.skipNewlines();
      const parsed: IkCommand[] = [];
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const span = (["lock", "key", "fk"] as const).find((name) =>
          this.isWord(token, name),
        );
        const own = (["pole", "lift", "ease"] as const).find((name) =>
          this.isWord(token, name),
        );
        if (span) parsed.push(this.parseIkSpan(span));
        else if (token.type === TokenType.DEFINE)
          parsed.push(this.parseDefine());
        else if (token.type === TokenType.FOR) {
          this.advance();
          const { variable, iterable } = this.parseLoopHeader();
          const body = this.scoped(() => {
            this.bindName(variable);
            return this.parseIkBody();
          });
          parsed.push({ type: "for", variable, iterable, commands: body });
        } else if (ik && own) this.parseIkOption(ik, own);
        else
          throw new ParseError(
            ik
              ? `Unexpected \`${String(token.value)}\` in an \`ik\` — it takes \`pole x y z\`, \`lift\`, \`ease\`, and \`lock\`, \`key\` and \`fk\` lines, or \`for\` loops of them`
              : `Unexpected \`${String(token.value)}\` in an \`ik\`'s loop — it holds \`lock\`, \`key\` and \`fk\` lines, \`define\`s and further loops`,
            token.line,
            token.column,
          );
        this.expectEndOfStatement();
        this.skipNewlines();
      }
      return parsed;
    });
    this.expect(TokenType.RBRACE);
    return commands;
  }

  /** The `pole`, `lift` or `ease` at the current token, each once. */
  private parseIkOption(ik: IkNode, name: "pole" | "lift" | "ease"): void {
    const word = this.advance();
    const wrong = (why: string): ParseError =>
      new ParseError(why, word.line, word.column);
    if (ik[name] !== undefined) throw wrong(`\`ik\` takes one \`${name}\``);
    if (name === "ease") {
      const ease = this.current();
      const said =
        ease.type === TokenType.IDENTIFIER && ease.line === word.line
          ? String(ease.value)
          : "";
      if (said !== "linear" && said !== "smooth")
        throw wrong(
          "An `ik`'s `ease` names how it goes from one place to the next — `ease smooth` or `ease linear`",
        );
      this.advance();
      ik.ease = said;
      return;
    }
    const values: Expression[] = [];
    while (this.current().line === word.line && this.startsValue())
      values.push(this.parsePathValue());
    const [first] = values;
    if (!first || (name === "lift" && values.length > 1))
      throw wrong(
        name === "pole"
          ? "An `ik`'s `pole` needs the way the middle joint bends — `pole 1 0 0`"
          : "An `ik`'s `lift` needs how high the bone rises between two locks — `lift 0.2`",
      );
    if (name === "pole") ik.pole = { line: word.line, values };
    else ik.lift = { line: word.line, value: first };
  }

  /** `lock from to …`, `key time …` or `fk from to`: the times, then `on`,
   *  `position` and `orientation`, each at most once. */
  private parseIkSpan(type: IkSpanCommand["type"]): IkSpanCommand {
    const word = this.advance();
    const usage = {
      lock: '`lock 0 1 position 0 0.1 0`, or `lock 0 1 on "lift" position 0 0.1 0`',
      key: "`key 1.5 position 0.3 0.4 0`",
      fk: "`fk 2 3`",
    }[type];
    const wrong = (why: string, token = word): ParseError =>
      new ParseError(`${why} — ${usage}`, token.line, token.column);
    /** Whether another value follows on the line (`on` is a word here). */
    const more = (): boolean =>
      this.current().line === word.line &&
      this.startsValue() &&
      !this.isWord(this.current(), "on");
    const times: Expression[] = [];
    while (times.length < (type === "key" ? 1 : 2)) {
      if (!more())
        throw wrong(
          type === "key"
            ? "An `ik`'s `key` needs its time and where the bone is then"
            : `An \`ik\`'s \`${type}\` needs the time it begins and the time it ends`,
        );
      times.push(this.parsePathValue());
    }
    const span: IkSpanCommand = { type, line: word.line, times };
    if (type === "fk") return span;
    while (this.current().line === word.line) {
      const token = this.current();
      const name =
        token.type === TokenType.POSITION
          ? "position"
          : token.type === TokenType.ORIENTATION
            ? "orientation"
            : this.isWord(token, "on")
              ? "on"
              : undefined;
      if (name === undefined) break;
      if (span[name] !== undefined)
        throw wrong(`A \`${type}\` takes one \`${name}\``, token);
      this.advance();
      const values: Expression[] = [];
      while (more()) values.push(this.parsePathValue());
      if (values.length === 0)
        throw wrong(
          name === "on"
            ? `A \`${type}\`'s \`on\` needs the name of a bone`
            : `A \`${type}\`'s \`${name}\` needs its numbers`,
          token,
        );
      span[name] = values;
    }
    if (type === "key" && span.position === undefined)
      throw wrong("An `ik`'s `key` needs its `position`");
    return span;
  }

  /** `sway "name" { stiffness s; damping d; mass m; gravity g; radius r;
   *  limit a; collide … }`, one statement a line: the six once each, and
   *  `collide` lines with the `for` loops and `define`s that make them. */
  private parseSway(): SwayNode {
    const word = this.advance(); // consume 'sway'
    const node: SwayNode = {
      type: "sway",
      line: word.line,
      name: this.parseBlockName(word),
      options: {},
      commands: [],
    };
    node.commands = this.parseSwayBody(node);
    return node;
  }

  /** `{ … }` of a `sway`, or of a `for` inside one (no `sway`: a loop holds
   *  `collide` lines). */
  private parseSwayBody(sway?: SwayNode): SwayCommand[] {
    this.expect(TokenType.LBRACE);
    const commands = this.scoped(() => {
      this.skipNewlines();
      const parsed: SwayCommand[] = [];
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const own = SWAY_OPTIONS.find((name) => this.isWord(token, name));
        if (this.isWord(token, "collide")) parsed.push(this.parseSwayCollide());
        else if (token.type === TokenType.DEFINE)
          parsed.push(this.parseDefine());
        else if (token.type === TokenType.FOR) {
          this.advance();
          const { variable, iterable } = this.parseLoopHeader();
          const body = this.scoped(() => {
            this.bindName(variable);
            return this.parseSwayBody();
          });
          parsed.push({ type: "for", variable, iterable, commands: body });
        } else if (sway && own) this.parseSwayOption(sway, own);
        else
          throw new ParseError(
            sway
              ? `Unexpected \`${String(token.value)}\` in a \`sway\` — it takes ${SWAY_OPTIONS.map((name) => `\`${name}\``).join(", ")} and \`collide\` lines, or \`for\` loops of them`
              : `Unexpected \`${String(token.value)}\` in a \`sway\`'s loop — it holds \`collide\` lines, \`define\`s and further loops`,
            token.line,
            token.column,
          );
        this.expectEndOfStatement();
        this.skipNewlines();
      }
      return parsed;
    });
    this.expect(TokenType.RBRACE);
    return commands;
  }

  /** One of a `sway`'s own lines, each once: one value, or for `gravity`
   *  one or three. */
  private parseSwayOption(sway: SwayNode, own: SwayOption): void {
    const word = this.advance();
    if (sway.options[own] !== undefined)
      throw new ParseError(
        `\`sway\` takes one \`${own}\``,
        word.line,
        word.column,
      );
    const values: Expression[] = [];
    while (this.current().line === word.line && this.startsValue())
      values.push(this.parsePathValue());
    const counts = own === "gravity" ? [1, 3] : [1];
    if (!counts.includes(values.length))
      throw new ParseError(
        own === "gravity"
          ? "A `sway`'s `gravity` is one number, how much downward, or three, `x y z` — `gravity 9.8`"
          : `A \`sway\`'s \`${own}\` is one number — \`${own} ${SWAY_EXAMPLES[own]}\``,
        word.line,
        word.column,
      );
    sway.options[own] = { line: word.line, values };
  }

  /** `collide "bone" radius r [position x y z] [to x y z | to "bone"]`: the
   *  name, then the three words, each once and `radius` among them. */
  private parseSwayCollide(): SwayCollideCommand {
    const word = this.advance(); // consume 'collide'
    const wrong = (why: string, token = word): ParseError =>
      new ParseError(
        `${why} — \`collide "head" radius 0.12\`, \`collide "head" radius 0.1 position 0 0.15 0\`, or \`collide "thigh left" radius 0.08 to "shin left"\``,
        token.line,
        token.column,
      );
    const part = (token: Token): "radius" | "position" | "to" | undefined =>
      token.type === TokenType.POSITION
        ? "position"
        : token.type === TokenType.TO
          ? "to"
          : this.isWord(token, "radius")
            ? "radius"
            : undefined;
    // (Each value short of a range: `to` is a word of the line here.)
    const values = (): Expression[] => {
      const read: Expression[] = [];
      while (
        this.current().line === word.line &&
        part(this.current()) === undefined &&
        this.startsValue()
      )
        read.push(this.withValueList(true, () => this.parseExpression(1)));
      return read;
    };
    const name = values();
    if (name.length === 0)
      throw wrong("A `collide` needs the name of the bone it is on");
    const said: Partial<Record<"radius" | "position" | "to", Expression[]>> =
      {};
    while (this.current().line === word.line) {
      const token = this.current();
      const which = part(token);
      if (!which) break;
      if (said[which])
        throw wrong(`A \`collide\` takes one \`${which}\``, token);
      this.advance();
      const read = values();
      if (read.length === 0)
        throw wrong(`A \`collide\`'s \`${which}\` needs its value`, token);
      said[which] = read;
    }
    const [radius, ...more] = said.radius ?? [];
    if (!radius) throw wrong("A `collide` needs its `radius`");
    if (more.length > 0) throw wrong("A `collide`'s `radius` is one number");
    return {
      type: "collide",
      line: word.line,
      name,
      radius,
      ...(said.position ? { position: said.position } : {}),
      ...(said.to ? { to: said.to } : {}),
    };
  }

  /** `motion`, `duration` or `steps` opening a line of an `animate`: the
   *  word with something after it on its line that is not a block's or a
   *  call's opening, where the script has not made the name a block or a
   *  function of its own. So a script from before these lines keeps its own
   *  `motion` block, function or shape (a value on a line by itself), and
   *  one with `define duration 4` writes `duration duration`. */
  private isAnimateLine(token: Token, word: string): boolean {
    const next = this.peek();
    return (
      this.isWord(token, word) &&
      !this.blocks.has(word) &&
      !this.callable.has(word) &&
      next.line === token.line &&
      next.type !== TokenType.NEWLINE &&
      next.type !== TokenType.RBRACE &&
      next.type !== TokenType.EOF &&
      next.type !== TokenType.LBRACE &&
      !(next.type === TokenType.LPAREN && !next.precedingWhitespace)
    );
  }

  /** `motion [position x y z] [orientation roll yaw pitch] [size x y z]`:
   *  each word once a block, with its numbers as a `key`'s are written, each
   *  an expression in which `time` is the block's own value, whatever the
   *  script named so outside the line. */
  private parseAnimateMotion(motion: NonNullable<AnimateNode["motion"]>): void {
    const word = this.advance(); // consume 'motion'
    const usage =
      "`motion orientation time / 2`, or `motion position cos(time) 0 sin(time) size 1 + time / 4`";
    const read = this.scoped(() => {
      this.bindName("time");
      return this.parseAnimateChannels(word, "motion", usage);
    });
    if (Object.keys(read).length === 0)
      throw new ParseError(
        `An \`animate\`'s \`motion\` needs what the block is at \`time\`: \`position\`, \`orientation\` or \`size\` — ${usage}`,
        word.line,
        word.column,
      );
    for (const name of ["position", "orientation", "size"] as const) {
      const values = read[name];
      if (values === undefined) continue;
      if (motion[name] !== undefined)
        throw new ParseError(
          `\`animate\` takes one \`motion\` of \`${name}\``,
          word.line,
          word.column,
        );
      motion[name] = { line: word.line, values };
    }
  }

  /** `key t [position x y z] [orientation roll yaw pitch] [size x y z]`: the
   *  time, then each word once with its numbers. */
  private parseAnimateKey(allowVisibility = false): AnimateKey {
    const word = this.advance(); // consume 'key'
    const usage =
      "`key 2 orientation 0.25`, or `key 2 position 0 1 0 orientation 0.25 size 1.5`";
    if (this.current().line !== word.line || !this.startsValue())
      throw new ParseError(
        `An \`animate\`'s \`key\` needs its time and what the block is then — ${usage}`,
        word.line,
        word.column,
      );
    const key: AnimateKey = {
      line: word.line,
      time: this.parsePathValue(),
    };
    if (
      allowVisibility &&
      this.current().line === word.line &&
      this.isWord(this.current(), "visible")
    ) {
      this.advance();
      if (this.current().line !== word.line || !this.startsValue())
        throw new ParseError(
          "Expected visible 0 or visible 1",
          word.line,
          word.column,
        );
      key.visible = this.parsePathValue();
    }
    Object.assign(key, this.parseAnimateChannels(word, "key", usage));
    if (
      key.visible === undefined &&
      key.position === undefined &&
      key.orientation === undefined &&
      key.size === undefined
    )
      throw new ParseError(
        `An \`animate\`'s \`key\` needs what the block is at its time: \`position\`, \`orientation\` or \`size\` — ${usage}`,
        word.line,
        word.column,
      );
    return key;
  }

  /** `[position …] [orientation …] [size …]` on the line of `word` (a `key`
   *  or a `motion`): each once with its numbers, read as a path's coordinates
   *  are, up to the next word or the end of the line. */
  private parseAnimateChannels(
    word: Token,
    called: string,
    usage: string,
  ): Partial<Record<"position" | "orientation" | "size", Expression[]>> {
    const key: Partial<
      Record<"position" | "orientation" | "size", Expression[]>
    > = {};
    const onLine = (): boolean => this.current().line === word.line;
    for (;;) {
      const token = this.current();
      const channel = !onLine()
        ? undefined
        : token.type === TokenType.POSITION
          ? "position"
          : token.type === TokenType.ORIENTATION
            ? "orientation"
            : token.type === TokenType.SIZE
              ? "size"
              : undefined;
      if (channel === undefined) break;
      if (key[channel] !== undefined)
        throw new ParseError(
          `A \`${called}\` takes one \`${channel}\``,
          token.line,
          token.column,
        );
      this.advance();
      const values: Expression[] = [];
      while (onLine() && this.startsValue()) values.push(this.parsePathValue());
      if (values.length === 0)
        throw new ParseError(
          `A \`${called}\`'s \`${channel}\` needs its numbers — ${usage}`,
          token.line,
          token.column,
        );
      key[channel] = values;
    }
    return key;
  }

  /** `physics {`, `ball {` or `box {`, on the same terms as `bevel {`: not
   *  keywords, so a script's own `ball` or `box` keeps its name. A body is
   *  read wherever it is written (a `define` before the `physics` may hold
   *  one); where it may be used is the converter's to say. */
  private physicsBlock(token: Token): "physics" | "ball" | "box" | undefined {
    return (["physics", "ball", "box"] as const).find((name) =>
      this.isOwnBlock(token, name),
    );
  }

  /** The lines of `block` named in `words`, each once and with its value,
   *  into `node`; every other line by `otherwise`, or as a statement. */
  private parsePhysicsLines(
    block: "physics" | "ball" | "box",
    words: readonly string[],
    node: { children: SceneNode[] },
    otherwise: (token: Token) => boolean = () => false,
  ): void {
    const lines = node as unknown as Record<string, AnimateLine | undefined>;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const word = words.find((each) => this.isAnimateLine(token, each));
        if (word !== undefined) {
          if (lines[word] !== undefined)
            throw new ParseError(
              `\`${block}\` takes one \`${word}\``,
              token.line,
              token.column,
            );
          this.advance();
          lines[word] = {
            line: token.line,
            value:
              word === "sound"
                ? this.parseSoundValue()
                : this.parseVectorOrExpression(),
          };
          this.expectEndOfStatement();
        } else if (otherwise(token)) this.expectEndOfStatement();
        else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
  }

  /** The values of a body's `sound marimba "C5" 0.8`. The instrument is a
   *  bare word, as the one that begins a `jingle`'s line: read as a string,
   *  unless the script has a value or a function of the name. */
  private parseSoundValue(): Expression {
    const word = this.current();
    const name = String(word.value);
    if (
      word.type !== TokenType.IDENTIFIER ||
      this.values.has(name) ||
      this.callable.has(name)
    )
      return this.parseVectorOrExpression();
    this.advance();
    const elements: Expression[] = [{ type: "string", value: name }];
    this.withValueList(true, () => {
      while (this.startsComponent()) elements.push(this.parseExpression());
    });
    return { type: "tuple", elements };
  }

  /** `swarm Name {`: the word, a name on its line and the brace, where the
   *  script has given `swarm` no meaning of its own. It is not a keyword, so
   *  a script's own `swarm` value, function or block keeps its name (and a
   *  call of such a block is `swarm {`, with no name before the brace). */
  private isSwarmBlock(token: Token): boolean {
    const name = this.peek();
    const brace = this.peek(2);
    return (
      token === this.current() &&
      this.isWord(token, "swarm") &&
      name.type === TokenType.IDENTIFIER &&
      name.line === token.line &&
      brace.type === TokenType.LBRACE &&
      brace.line === token.line &&
      !this.isTaken("swarm")
    );
  }

  /** `swarm Shoal { model Sardine; count 500; … }`: its lines, each once and
   *  on a line of its own. A statement of the script itself only: what a
   *  block, a loop or a condition holds is no place for one. What the values
   *  may be is the converter's to say. */
  private parseSwarm(template = false): SwarmNode {
    const word = this.advance(); // consume 'swarm'
    const refuse = (why: string, token: Token = word): ParseError =>
      new ParseError(why, token.line, token.column);
    let depth = 0;
    for (let index = 0; index < this.pos; index++) {
      const { type } = this.at(index);
      if (type === TokenType.LBRACE) depth++;
      else if (type === TokenType.RBRACE) depth--;
    }
    if (!template && depth !== 0)
      throw refuse(
        "A `swarm` is a statement of the script itself: take it out of the block, loop or condition it is in",
      );
    const node: SwarmNode = {
      type: "swarm",
      line: word.line,
      name: template ? "" : String(this.advance().value),
    };
    const lines = node as unknown as Record<string, unknown>;
    const onLine = (token: Token): boolean =>
      this.current().line === token.line &&
      this.current().type !== TokenType.NEWLINE &&
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const said = this.lineWord(token);
      const known = SWARM_LINES.find((each) => each === said);
      if (known === undefined)
        throw refuse(
          `A \`swarm\` has the lines ${SWARM_LINES.map((each) => `\`${each}\``).join(", ")}${said === undefined ? "" : `, not \`${said}\``}`,
          token,
        );
      if (
        template &&
        ![
          "perception",
          "spacing",
          "separation",
          "alignment",
          "cohesion",
          "steer",
        ].includes(known)
      )
        throw refuse(
          "A behavior rule contains Boids coefficients and steer lines only",
          token,
        );
      if (known !== "steer" && lines[known] !== undefined)
        throw refuse(`A \`swarm\` takes one \`${known}\``, token);
      this.advance();
      if (!onLine(token))
        throw refuse(`A \`swarm\`'s \`${known}\` needs its value`, token);
      if (known === "collider") {
        const args: Expression[] = [];
        this.withValueList(true, () => {
          while (onLine(token) && args.length < 8 && this.startsValue())
            args.push(this.parseExpression());
        });
        if ((args.length !== 5 && args.length !== 8) || onLine(token))
          throw refuse(
            "collider expects x y z radius bounce [vx vy vz]",
            token,
          );
        const list = (node.colliders ??= []);
        if (list.length >= 8)
          throw refuse("At most 8 collider lines per swarm", token);
        list.push({ line: token.line, args });
      } else if (known === "steer") {
        const mode = this.lineWord(this.advance());
        if (mode !== "guide" && mode !== "flee" && mode !== "avoid")
          throw refuse("Use steer guide, steer flee or steer avoid", token);
        const source =
          this.current().type === TokenType.STRING
            ? String(this.advance().value)
            : undefined;
        if (source === "") throw refuse("steer needs a named swarm", token);
        const args: Expression[] = [];
        this.withValueList(true, () => {
          while (onLine(token) && args.length < 8 && this.startsValue())
            args.push(this.parseExpression());
        });
        if (source !== undefined && (args.length !== 2 || onLine(token)))
          throw refuse(
            "steer with a named swarm expects radius and strength",
            token,
          );
        if (
          source === undefined &&
          ((args.length !== 5 && args.length !== 8) || onLine(token))
        )
          throw refuse(
            "steer expects x y z radius strength and optional vx vy vz",
            token,
          );
        const steering = (node.steer ??= []);
        if (steering.length >= 8)
          throw refuse("At most 8 steer lines per swarm", token);
        steering.push({
          line: token.line,
          mode,
          args,
          ...(source ? { source } : {}),
        });
      } else if (known === "model" || known === "behavior") {
        const name = this.advance();
        if (name.type !== TokenType.IDENTIFIER)
          throw refuse(
            known === "model"
              ? "A `swarm`'s `model` is the name of a block the script defines or imports (`model Sardine`)"
              : "A `swarm`'s `behavior` is a behaviour's name (`behavior Boids`)",
            name,
          );
        // `Boids()`: the parentheses of a behaviour with nothing given.
        if (
          known === "behavior" &&
          this.current().type === TokenType.LPAREN &&
          this.peek().type === TokenType.RPAREN
        ) {
          this.advance();
          this.advance();
        }
        lines[known] = { line: token.line, name: String(name.value) };
      } else if (known === "spawn") {
        const usage =
          "A `swarm`'s `spawn` is a box of three widths (`spawn box(4 4 4)`)";
        const shape = this.advance();
        if (
          this.lineWord(shape) !== "box" ||
          this.current().type !== TokenType.LPAREN
        )
          throw refuse(usage, shape);
        this.advance();
        const size: Expression[] = [];
        this.withValueList(true, () => {
          while (onLine(token) && this.current().type !== TokenType.RPAREN) {
            if (size.length >= 3 || !this.startsValue())
              throw refuse(usage, this.current());
            size.push(this.parseExpression());
            if (this.current().type === TokenType.COMMA) this.advance();
          }
        });
        if (size.length !== 3 || this.current().type !== TokenType.RPAREN)
          throw refuse(usage, this.current());
        this.advance();
        lines[known] = { line: token.line, size };
      } else {
        const value = this.parseVectorOrExpression();
        if (value.type === "tuple")
          throw refuse(
            `A \`swarm\`'s \`${known}\` is one value, and each of its lines is a line of its own`,
            token,
          );
        lines[known] = { line: token.line, value };
      }
      if (onLine(token))
        throw refuse(
          `Each line of a \`swarm\` is a line of its own: put what follows \`${known}\`'s value on the next`,
          this.current(),
        );
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    if (node.behavior && node.behavior.name !== "Boids") {
      const defaults = this.rules.get(node.behavior.name);
      if (defaults) {
        if (defaults.type !== "swarm") throw refuse("Expected a behavior rule");
        const steer = [...(defaults.steer ?? []), ...(node.steer ?? [])];
        if (steer.length > 8)
          throw refuse("At most 8 steer lines including behavior defaults");
        return {
          ...defaults,
          ...node,
          behavior: { line: node.behavior.line, name: "Boids" },
          ...(steer.length ? { steer } : {}),
        };
      }
    }
    return node;
  }

  /** `physics { duration 6; gravity 0 -9.8 0; … }`: its own lines, then
   *  statements as in a `group`. */
  private parsePhysics(): PhysicsNode {
    const { line } = this.advance(); // consume 'physics'
    const node: PhysicsNode = { type: "physics", line, children: [] };
    this.parsePhysicsLines(
      "physics",
      ["start", "duration", "gravity", "friction", "restitution"],
      node,
    );
    return node;
  }

  /** `ball { … }` or `box { … }`: its own lines, then statements that build
   *  what it is drawn as. */
  private parsePhysicsBody(kind: "ball" | "box"): PhysicsBodyNode {
    const { line } = this.advance(); // consume 'ball' or 'box'
    const node: PhysicsBodyNode = {
      type: "body",
      kind,
      line,
      properties: {},
      children: [],
    };
    const refuse = (token: Token, why: string): ParseError =>
      new ParseError(why, token.line, token.column);
    const { properties } = node;
    this.parsePhysicsLines(
      kind,
      kind === "ball"
        ? ["name", "radius", "velocity", "friction", "restitution", "sound"]
        : [
            "name",
            "mass",
            "velocity",
            "angularvelocity",
            "hinge",
            "pivot",
            "motor",
            "spring",
            "anchor",
            "friction",
            "restitution",
            "sound",
          ],
      node,
      (token) => {
        if (kind === "ball" && token.type === TokenType.SIZE)
          throw refuse(
            token,
            "A `ball` takes a `radius`, not a `size` — `radius 0.25` is a ball 0.5 across",
          );
        if (kind === "box" && this.isAnimateLine(token, "radius"))
          throw refuse(
            token,
            `A \`box\` takes no \`${String(token.value)}\`: use \`size x y z\` for its full widths`,
          );
        if (
          token.type !== TokenType.POSITION &&
          token.type !== TokenType.ROTATION &&
          token.type !== TokenType.ORIENTATION &&
          token.type !== TokenType.SIZE
        )
          return false;
        const word = String(token.value).toLowerCase() as "position";
        if (properties[word] !== undefined)
          throw refuse(token, `\`${kind}\` takes one \`${word}\``);
        return this.parseProperty(properties);
      },
    );
    if (kind === "box" && !node.mass && (node.velocity || node.angularvelocity))
      throw new ParseError(
        "A fixed box takes no `velocity` or `angularvelocity` — add `mass 1` to make it move",
        line,
        1,
      );
    return node;
  }

  /** The `x`, `y` or `z` after a deformation's `axis` or `toward`: a name,
   *  not a value, so a script's own `x` does not change it. */
  private parseAxisName(kind: string, option: string): AxisName {
    const token = this.current();
    const name =
      token.type === TokenType.IDENTIFIER
        ? String(token.value).toLowerCase()
        : "";
    if (name !== "x" && name !== "y" && name !== "z")
      throw new ParseError(
        `\`${kind}\` needs \`${option}\` to name an axis — \`${option} x\`, \`${option} y\` or \`${option} z\``,
        token.line,
        token.column,
      );
    this.advance();
    return name;
  }

  /** `bevel { radius r; segments n; edges x; … }`, one statement a line.
   *  `radius`, `segments` and the selection (`edges` of a cube, `rim` of an
   *  extrude) are the block's own options, each given once; every other line
   *  is a statement as in a `group`, and together they build the box. */
  private parseBevel(): BevelNode {
    const { line } = this.advance(); // consume 'bevel'
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const node: BevelNode = { type: "bevel", line, children: [] };
    // (Not `node.edges`: `edges all` and `rim both` leave nothing there.)
    const given = new Set<"edges" | "rim">();
    this.scoped(() => {
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        const token = this.current();
        const option =
          token.type === TokenType.IDENTIFIER &&
          (token.value === "radius" || token.value === "segments")
            ? token.value
            : undefined;
        if (option !== undefined) {
          if (node[option] !== undefined)
            throw new ParseError(
              `\`bevel\` takes one \`${option}\``,
              token.line,
              token.column,
            );
          this.advance();
          node[option] = this.parseExpression();
          this.expectEndOfStatement();
        } else if (this.isBevelSelection(token, "edges")) {
          if (given.has("edges"))
            throw new ParseError(
              "`bevel` takes one `edges`",
              token.line,
              token.column,
            );
          given.add("edges");
          this.advance();
          const edges = this.parseBevelEdges();
          if (edges !== undefined) node.edges = edges;
          this.expectEndOfStatement();
        } else if (this.isBevelSelection(token, "rim")) {
          if (given.has("rim"))
            throw new ParseError(
              "`bevel` takes one `rim`",
              token.line,
              token.column,
            );
          given.add("rim");
          this.advance();
          const rim = this.parseBevelRim();
          if (rim !== undefined) node.rim = rim;
          this.expectEndOfStatement();
        } else {
          const child = this.parseStatementLine();
          if (child) node.children.push(child);
        }
        this.skipNewlines();
      }
    });
    this.expect(TokenType.RBRACE);
    return node;
  }

  /** `edges` or `rim` at the start of a `bevel`'s line, where the script has
   *  given the word no meaning of its own: neither is a keyword, so a value,
   *  a function or a block of the name is still the script's, in a `bevel`
   *  too. */
  private isBevelSelection(token: Token, word: "edges" | "rim"): boolean {
    return (
      this.isWord(token, word) &&
      !this.values.has(word) &&
      !this.blocks.has(word) &&
      !this.callable.has(word)
    );
  }

  /** What follows a `bevel`'s `edges`: the axis the rounded edges run along
   *  (a name, not a value, as a deformation's `axis` is), or `all`. */
  private parseBevelEdges(): AxisName | undefined {
    const token = this.current();
    const name =
      token.type === TokenType.IDENTIFIER
        ? String(token.value).toLowerCase()
        : "";
    if (name !== "x" && name !== "y" && name !== "z" && name !== "all")
      throw new ParseError(
        "`bevel` needs `edges` to name the axis the rounded edges run along — `edges x`, `edges y` or `edges z` (or `edges all`, which is what it does without the line)",
        token.line,
        token.column,
      );
    this.advance();
    const more = this.current();
    if (
      more.type === TokenType.IDENTIFIER &&
      ["x", "y", "z", "all"].includes(String(more.value).toLowerCase())
    )
      throw new ParseError(
        "`bevel` rounds the edges along one axis or all of them, not along two — `edges x`, `edges y`, `edges z` or no `edges` line",
        more.line,
        more.column,
      );
    return name === "all" ? undefined : name;
  }

  /** What follows a `bevel`'s `rim`: `+z` or `-z`, the end of the extrusion
   *  whose rim is rounded, or `both`. */
  private parseBevelRim(): "+z" | "-z" | undefined {
    const token = this.current();
    const expected = (): ParseError =>
      new ParseError(
        "`bevel` needs `rim` to name an end of the extrusion — `rim +z` or `rim -z` (or `rim both`, which is what it does without the line); an `extrude` runs along its own Z",
        token.line,
        token.column,
      );
    if (this.isWord(token, "both")) {
      this.advance();
      return undefined;
    }
    const negative = token.type === TokenType.MINUS;
    if (!negative && token.type !== TokenType.PLUS) throw expected();
    this.advance();
    const axis = this.current();
    if (
      axis.type !== TokenType.IDENTIFIER ||
      String(axis.value).toLowerCase() !== "z"
    )
      throw expected();
    this.advance();
    return negative ? "-z" : "+z";
  }

  private isAlongOption(token: Token): boolean {
    return (
      token.type === TokenType.IDENTIFIER &&
      token.value === "along" &&
      !this.values.has("along") &&
      !this.blocks.has("along")
    );
  }

  /** `along <path or shape>` inside `extrude { … }`: the path the sections are swept along. */
  private parseAlong(
    builderType: string,
    previous: SceneNode | undefined,
  ): SceneNode {
    const token = this.current();
    if (builderType !== "extrude")
      throw new ParseError(
        "`along` is only valid inside `extrude`",
        token.line,
        token.column,
      );
    if (previous !== undefined)
      throw new ParseError(
        "`extrude` takes one `along` path",
        token.line,
        token.column,
      );
    this.advance();
    const path = this.parseNode();
    if (!path)
      throw new ParseError(
        "`along` needs a path or shape",
        token.line,
        token.column,
      );
    return path;
  }

  /** Run `parse` with the tuple-value break of `isStartOfNewValue` enabled or
   *  suppressed. Whitespace-separated value lists — property values, path
   *  values, the inside of a `( … )` — read ` -1` as the NEXT value; call
   *  arguments, subscripts and `for … to …` bounds are ordinary arithmetic. */
  private withValueList<T>(enabled: boolean, parse: () => T): T {
    const previous = this.valueList;
    this.valueList = enabled;
    try {
      return parse();
    } finally {
      this.valueList = previous;
    }
  }

  /** Whether the current token can begin another value of a whitespace-separated
   *  list, so `point +1 +0`, `position 1 -2 3` and `(1 2 3)` each read as
   *  several values rather than one arithmetic expression. */
  private startsValue(): boolean {
    const type = this.current().type;
    if (this.isBoundKeyword(this.current())) return true;
    return (
      type === TokenType.NUMBER ||
      type === TokenType.MINUS ||
      type === TokenType.PLUS ||
      type === TokenType.IDENTIFIER ||
      type === TokenType.LPAREN ||
      type === TokenType.STRING ||
      type === TokenType.HEXCOLOR
    );
  }

  /** As `startsValue`, but `name {` is a custom shape invocation rather than the
   *  next component of the list being read. */
  private startsComponent(): boolean {
    return (
      this.startsValue() &&
      !(
        this.current().type === TokenType.IDENTIFIER &&
        this.peek().type === TokenType.LBRACE
      )
    );
  }

  private isStartOfNewValue(): boolean {
    const token = this.current();
    return (
      (token.type === TokenType.MINUS || token.type === TokenType.PLUS) &&
      !!token.precedingWhitespace &&
      !this.peek().precedingWhitespace
    );
  }

  private parsePathValue(): Expression {
    return this.withValueList(true, () => this.parseExpression());
  }

  private parsePath(): PathNode {
    this.advance(); // consume 'path'
    const properties: ShapeProperties = {};
    const commands = this.parsePathBody("path", properties);
    return Object.keys(properties).length === 0
      ? { type: "path", commands }
      : { type: "path", commands, properties };
  }

  /** `{ … }` of a path or of a `for` inside one. Both accept the same
   *  commands, so one reader serves both instead of two drifting copies.
   *  Only the path itself (not a loop inside it) may carry the transform
   *  options, which land in `properties`. */
  private parsePathBody(
    where: string,
    properties?: ShapeProperties,
  ): PathCommand[] {
    this.expect(TokenType.LBRACE);
    const commands = this.scoped(() => {
      this.skipNewlines();
      const parsed: PathCommand[] = [];
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        if (properties !== undefined && this.parsePathProperty(properties)) {
          this.expectEndOfStatement();
          this.skipNewlines();
          continue;
        }
        parsed.push(this.parsePathCommand(where));
        this.expectEndOfStatement();
        this.skipNewlines();
      }
      return parsed;
    });
    this.expect(TokenType.RBRACE);
    return commands;
  }

  /** `position` / `orientation` (alias `rotation`) / `size` inside a path
   *  block, as upstream allows on any shape. Returns false for anything else. */
  private parsePathProperty(properties: ShapeProperties): boolean {
    const type = this.current().type;
    const key =
      type === TokenType.POSITION
        ? "position"
        : type === TokenType.SIZE
          ? "size"
          : type === TokenType.ORIENTATION || type === TokenType.ROTATION
            ? "orientation"
            : undefined;
    if (key === undefined) return false;
    this.advance();
    properties[key] = this.parseVectorOrExpression();
    return true;
  }

  private parsePathCommand(where: string): PathCommand {
    const token = this.current();
    switch (token.type) {
      case TokenType.DEFINE:
        return this.parseDefine();
      case TokenType.DETAIL: {
        this.advance();
        return { type: "detail", value: this.parseExpression() };
      }
      case TokenType.POINT:
      case TokenType.CURVE:
        return this.parsePathPoint(
          token.type === TokenType.POINT ? "point" : "curve",
        );
      case TokenType.ARC:
        return this.parseArc();
      case TokenType.COLOR: {
        this.advance();
        return { type: "color", value: this.parseVectorOrExpression() };
      }
      case TokenType.ROTATE: {
        this.advance();
        return { type: "rotate", angle: this.parseExpression() };
      }
      case TokenType.TRANSLATE:
      case TokenType.SCALE:
        return this.parsePathVector(
          token.type === TokenType.TRANSLATE ? "translate" : "scale",
        );
      case TokenType.FOR:
        return this.parsePathFor();
      default:
        throw new ParseError(
          `Unexpected token in ${where}: ${token.type}`,
          token.line,
          token.column,
        );
    }
  }

  /** `point x [y]` / `curve x [y]` — absolute coordinates in the path's local
   *  frame, as upstream. Y defaults to 0. */
  private parsePathPoint(type: "point" | "curve"): PointCommand | CurveCommand {
    this.advance();
    const x = this.parsePathValue();
    const y: Expression = this.startsValue()
      ? this.parsePathValue()
      : { type: "number", value: 0 };
    if (this.startsValue()) return { type, x, y, z: this.parsePathValue() };
    return { type, x, y };
  }

  /** `arc` or `arc { angle … position … orientation … size … }` inside a path. */
  private parseArc(): ArcCommand {
    this.advance();
    const arc: ArcCommand = { type: "arc" };
    if (this.current().type !== TokenType.LBRACE) return arc;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    while (
      this.current().type !== TokenType.RBRACE &&
      this.current().type !== TokenType.EOF
    ) {
      const token = this.current();
      const key = String(token.value).toLowerCase();
      if (key === "angle" && token.type === TokenType.IDENTIFIER) {
        this.advance();
        arc.angle = this.parseExpression();
      } else if (
        token.type === TokenType.POSITION ||
        token.type === TokenType.SIZE ||
        token.type === TokenType.ORIENTATION ||
        token.type === TokenType.ROTATION
      ) {
        this.advance();
        arc[
          token.type === TokenType.ROTATION
            ? "orientation"
            : (key as "position")
        ] = this.parseVectorOrExpression();
      } else {
        throw new ParseError(
          `Unexpected token in arc: ${token.type}`,
          token.line,
          token.column,
        );
      }
      this.expectEndOfStatement();
      this.skipNewlines();
    }
    this.expect(TokenType.RBRACE);
    return arc;
  }

  /** `translate x [y]` / `scale x [y]` inside a path. A lone `translate x`
   *  moves along X only; a lone `scale s` is uniform, recorded by leaving `y`
   *  out rather than by copying the expression (which would evaluate it twice). */
  private parsePathVector(
    type: "translate" | "scale",
  ): TranslateCommand | ScaleCommand {
    this.advance();
    const x = this.parsePathValue();
    if (type === "scale")
      return this.startsValue()
        ? { type, x, y: this.parsePathValue() }
        : { type, x };
    const y: Expression = this.startsValue()
      ? this.parsePathValue()
      : { type: "number", value: 0 };
    return { type, x, y };
  }

  private parsePathFor(): ForLoopPathCommand {
    this.advance(); // consume 'for'
    const { variable, iterable } = this.parseLoopHeader();
    // The loop is expanded during rendering.
    const commands = this.scoped(() => {
      this.bindName(variable);
      return this.parsePathBody("path for loop");
    });
    return { type: "for", variable, iterable, commands };
  }

  private parseNode(): SceneNode | null {
    this.skipNewlines();

    const token = this.current();

    if (
      token.type === TokenType.IDENTIFIER &&
      (token.value === "export" || token.value === "part") &&
      this.peek().type === TokenType.DEFINE
    ) {
      this.advance();
      return this.parseDefine(token.value === "export" ? "export" : "import");
    }
    if (this.isOwnBlock(token, "impostor") && !this.blocks.has("impostor"))
      return this.parseImpostor();
    if (
      this.isWord(token, "lod") &&
      this.peek().type === TokenType.LBRACE &&
      !this.blocks.has("lod")
    )
      return this.parseLod();
    type CSGOperation =
      "union" | "difference" | "intersection" | "xor" | "stencil";
    type BuilderType =
      "extrude" | "loft" | "lathe" | "fill" | "hull" | "minkowski";
    type TransformType =
      "color" | "rotate" | "translate" | "scale" | "orientation";

    // Map token types to shape names
    const shapeMap: Record<string, ShapePrimitive> = {
      [TokenType.CUBE]: "cube",
      [TokenType.SPHERE]: "sphere",
      [TokenType.ICOSPHERE]: "icosphere",
      [TokenType.ROUNDRECT]: "roundrect",
      [TokenType.CYLINDER]: "cylinder",
      [TokenType.CONE]: "cone",
      [TokenType.TORUS]: "torus",
      [TokenType.CIRCLE]: "circle",
      [TokenType.SQUARE]: "square",
      [TokenType.POLYGON]: "polygon",
    };

    // Map token types to CSG operations
    const csgMap: Record<string, CSGOperation> = {
      [TokenType.UNION]: "union",
      [TokenType.DIFFERENCE]: "difference",
      [TokenType.INTERSECTION]: "intersection",
      [TokenType.XOR]: "xor",
      [TokenType.STENCIL]: "stencil",
    };

    // Map token types to builder operations
    const builderMap: Record<string, BuilderType> = {
      [TokenType.EXTRUDE]: "extrude",
      [TokenType.LOFT]: "loft",
      [TokenType.LATHE]: "lathe",
      [TokenType.FILL]: "fill",
      [TokenType.HULL]: "hull",
      [TokenType.MINKOWSKI]: "minkowski",
    };

    // Map token types to transform types
    const transformMap: Record<string, TransformType> = {
      [TokenType.COLOR]: "color",
      [TokenType.ROTATE]: "rotate",
      [TokenType.TRANSLATE]: "translate",
      [TokenType.SCALE]: "scale",
      [TokenType.POSITION]: "translate", // position is an alias for translate
      [TokenType.ORIENTATION]: "orientation", // orientation sets absolute rotation (not relative like rotate)
      [TokenType.SIZE]: "scale", // `size` inside a group scales what follows, as the group's own size does upstream
    };

    // A custom block named like a built-in (`define arc { … }`) shadows it,
    // as a `define` does upstream — the script's own `arc { … }` is meant.
    if (
      typeof token.value === "string" &&
      token.type !== TokenType.IDENTIFIER &&
      this.blocks.has(token.value)
    ) {
      this.advance();
      return this.parseCustomShapeCall(token.value);
    }

    // A value as a statement: the result a function body ends with (`a * a`,
    // `data.last`, `1`, a parameter named `cube`), which the converter
    // collects; elsewhere an error.
    if (VALUE_START_TOKENS.has(token.type) || this.isBoundKeyword(token))
      return { type: "expression", value: this.parseVectorOrExpression() };

    // Check mapped operations first
    const shape = shapeMap[token.type];
    if (shape !== undefined) {
      return this.parseShape(shape);
    }
    const csg = csgMap[token.type];
    if (csg !== undefined) {
      return this.parseCSG(csg);
    }
    const builder = builderMap[token.type];
    if (builder !== undefined) {
      return this.parseBuilder(builder);
    }
    const transform = transformMap[token.type];
    if (transform !== undefined) {
      this.advance();
      return {
        type: transform,
        value: this.parseVectorOrExpression(),
      } as SceneNode;
    }

    switch (token.type) {
      case TokenType.FOR:
        return this.parseForLoop();

      case TokenType.IF:
        return this.parseIf();

      case TokenType.SWITCH:
        return this.parseSwitch();

      case TokenType.DEFINE:
        return this.parseDefine();

      case TokenType.GROUP:
        return this.parseGroup();

      case TokenType.DETAIL:
        return this.parseDetail();

      case TokenType.SEED:
        return this.parseSeed();

      case TokenType.BACKGROUND:
        return this.parseBackground();

      case TokenType.TEXTURE:
      case TokenType.MATERIAL:
      case TokenType.OPACITY:
      case TokenType.METALLICITY:
      case TokenType.ROUGHNESS:
      case TokenType.GLOW:
        return this.parseMaterialCommand();

      case TokenType.SMOOTHING:
        this.advance();
        return { type: "smoothing", value: this.parseExpression() };

      case TokenType.PRINT:
        this.advance();
        return { type: "print", value: this.parseVectorOrExpression() };

      case TokenType.ASSERT:
        this.advance();
        return { type: "assert", value: this.parseExpression() };

      case TokenType.PATH:
        return this.parsePath();

      case TokenType.MESH:
        this.advance();
        return this.parseMesh();

      case TokenType.TEXT:
        return this.parseText();

      case TokenType.RBRACE:
      case TokenType.EOF:
        return null;

      case TokenType.IDENTIFIER: {
        // Custom shape invocation (e.g., "cog { teeth 8 }")
        const name = token.value as string;
        if (!this.blocks.has(name)) {
          const effect = this.effects.get(name)?.shader;
          if (effect)
            throw new ParseError(
              `\`${name}\` is a \`${effect}\` definition: write \`${effect} ${name} { … }\``,
              token.line,
              token.column,
            );
          const used = this.parseEffectUse(token);
          if (used) return used;
          if (this.isGrainLine(token))
            return {
              type: "material",
              property: "grain",
              value: { type: "number", value: 0 },
              grain: this.parseGrain(),
            };
          if (this.isNoiseLine(token))
            return {
              type: "material",
              property: "noise",
              value: { type: "number", value: 0 },
              noise: this.parseNoise(),
            };
          if (this.isRefractionLine(token))
            return {
              type: "material",
              property: "refraction",
              value: { type: "number", value: 0 },
              refraction: this.parseRefraction(),
            };
          if (this.isToonLine(token))
            return {
              type: "material",
              property: "toon",
              value: { type: "number", value: 0 },
              toon: this.parseToon(),
            };
          if (this.isGlslLine(token))
            return {
              type: "material",
              property: "glsl",
              value: { type: "number", value: 0 },
              glsl: this.parseGlsl(),
            };
          if (this.isParamsLine(token))
            return {
              type: "material",
              property: "params",
              value: { type: "number", value: 0 },
              params: this.parseParams(),
            };
          if (this.isOverlayLine(token))
            throw new ParseError(
              "`overlay Name` is a shape's own line: write it inside the shape's braces, after its `material` (`cube { material Rock overlay Moss }`)",
              token.line,
              token.column,
            );
          if (isSceneBlock(name)) return this.parseSceneBlock(name);
          if (this.isBevelBlock(token)) return this.parseBevel();
          if (this.isTubeBlock(token)) return this.parseTube();
          if (this.isSmoothUnionBlock(token)) return this.parseSmoothUnion();
          if (this.isSubdivisionBlock(token)) return this.parseSubdivision();
          if (this.isParametricBlock(token)) return this.parseParametric();
          const deform = this.deformBlock(token);
          if (deform) return this.parseDeform(deform);
          const modifier = this.modifierBlock(token);
          if (modifier) return this.parseModifier(modifier);
          if (this.isScatterBlock(token)) return this.parseScatter();
          if (this.isAnimateBlock(token)) return this.parseAnimate();
          if (this.isSkeletonBlock(token)) return this.parseSkeleton();
          if (this.isRigBlock(token)) return this.parseRig();
          if (this.isSkinnedBlock(token)) return this.parseSkinned();
          const skinLine = this.skinLine(token);
          if (skinLine) return this.parseSkinLine(skinLine);
          const named = this.namedBlock(token);
          if (named === "bone") return this.parseBone();
          if (named === "ik") return this.parseIk();
          if (named === "sway") return this.parseSway();
          if (named) return this.parseAttach();
          const physics = this.physicsBlock(token);
          if (physics === "physics") return this.parsePhysics();
          if (physics) return this.parsePhysicsBody(physics);
          if (this.isSwarmBlock(token)) return this.parseSwarm();
          if (this.isSoundCall(token)) {
            this.advance();
            const name = String(this.advance().value);
            this.expect(TokenType.LBRACE);
            const fields: SceneField[] = [];
            this.skipNewlines();
            while (this.current().type !== TokenType.RBRACE) {
              const field = this.advance();
              const key = String(field.value);
              if (
                !["time", "gain", "pitch", "seed"].includes(key) ||
                fields.some((f) => f.name === key)
              )
                throw new ParseError(
                  "Unknown or repeated sound field " + key,
                  field.line,
                  field.column,
                );
              fields.push({ name: key, value: this.parseExpression() });
              this.skipNewlines();
            }
            this.advance();
            return { type: "sound", name, fields, line: token.line };
          }
          if (this.isJingleBlock(token)) return this.parseJingle();
          if (this.isFormationBlock(token)) return this.parseFormation();
          for (const kind of [
            "water",
            "surface",
            "cloth",
            "smoke",
            "sky",
            "clouds",
            "volume",
            "rainbow",
            "tree",
            "grass",
            "snowfield",
            "cottage",
            "snowpine",
            "ridge",
          ] as const)
            if (this.isOwnBlock(token, kind)) {
              this.advance();
              const terrain = kind === "grass" ? {} : undefined;
              const fields = this.parseSceneFields(kind, terrain);
              return {
                type: "nature",
                kind,
                line: token.line,
                fields,
                ...terrain,
              };
            }
          if (this.isOwnBlock(token, "terrain")) {
            this.advance();
            return {
              type: "terrain",
              line: token.line,
              fields: this.parseSceneFields("terrain"),
            };
          }
          if (this.isOwnBlock(token, "overlay")) {
            this.advance();
            return {
              type: "overlay",
              line: token.line,
              fields: this.parseSceneFields("overlay"),
            };
          }
          if (this.isOwnBlock(token, "irradiance")) {
            this.advance();
            return {
              type: "irradiance",
              line: token.line,
              fields: this.parseSceneFields("irradiance"),
            };
          }
          if (this.isOwnBlock(token, "postprocess")) {
            this.advance();
            return {
              type: "postprocess",
              line: token.line,
              fields: this.parseSceneFields("postprocess"),
            };
          }
          if (this.isParticlesBlock(token)) return this.parseParticles();
          if (this.isDialogueBlock(token)) return this.parseDialogue();
          if (this.isFontCommand(token)) return this.parseFont();
          if (
            this.isWord(token, "model") &&
            !this.isTaken("model") &&
            this.peek().type === TokenType.STRING &&
            this.peek().line === token.line
          ) {
            this.advance();
            const file = String(this.advance().value);
            if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.glb$/i.test(file))
              throw new ParseError(
                "Expected a local .glb filename",
                token.line,
                token.column,
              );
            const block = this.current().type === TokenType.LBRACE;
            if (block) {
              this.advance();
              this.skipNewlines();
            }
            const properties = block ? this.parseProperties() : {};
            if (block) {
              if (
                this.current().type !== TokenType.RBRACE ||
                Object.keys(properties).some(
                  (k) =>
                    ![
                      "position",
                      "orientation",
                      "rotation",
                      "size",
                      "name",
                    ].includes(k),
                )
              )
                throw new ParseError(
                  "model takes position, orientation, size and name",
                  token.line,
                  token.column,
                );
              this.advance();
            }
            return { type: "model", name: file, properties, line: token.line };
          }
          if (this.isVrmCommand(token)) return this.parseVrm();
          const unsupported = unsupportedMessage(name);
          if (unsupported !== undefined)
            throw new ParseError(unsupported, token.line, token.column);
          // A function called as a statement (`face data`), whose result is a
          // shape to place — or, inside `mesh`, a polygon to add; or an
          // expression that starts with a symbol (`i / 3`, `data.last`).
          if (
            this.callable.has(name) ||
            EXPRESSION_CONTINUATION_TOKENS.has(this.peek().type)
          ) {
            return {
              type: "expression",
              value: this.parseVectorOrExpression(),
            };
          }
        }
        this.advance();
        return this.parseCustomShapeCall(name);
      }

      default:
        throw new ParseError(
          `Unexpected token: ${token.type}`,
          token.line,
          token.column,
        );
    }
  }

  /** `name { option value … }` after the name has been consumed. */
  private parseCustomShapeCall(name: string): SceneNode {
    const properties: Record<string, unknown> = {};

    if (this.current().type === TokenType.LBRACE) {
      this.expect(TokenType.LBRACE);
      this.skipNewlines();

      // Parse option overrides (e.g., "teeth 8")
      while (
        this.current().type !== TokenType.RBRACE &&
        this.current().type !== TokenType.EOF
      ) {
        if (this.parseDecal(properties)) {
          this.expectEndOfStatement();
        } else if (STANDARD_PROPERTY_TOKENS.has(this.current().type)) {
          const props = this.parseProperties(false);
          Object.assign(properties, props);
        } else if (this.current().type === TokenType.IDENTIFIER) {
          // Parse custom option (e.g., "teeth 8")
          const optionName = this.current().value as string;
          this.refuseGlslOfCall(name);
          this.advance();
          const optionValue = this.parseVectorOrExpression();
          properties[optionName] = optionValue;
          this.expectEndOfStatement();
        } else {
          break;
        }

        this.skipNewlines();
      }

      this.expect(TokenType.RBRACE);
    }

    return {
      type: "customShape",
      name,
      properties,
    };
  }

  /** `glsl "…"` or `glsl none` in a call of a block that declares no option
   *  of that name: it would be kept as an option nothing reads, and the
   *  shader silently dropped. Refused, with where a shader is written. A
   *  block that declares `option glsl` is given its option, as it was, and a
   *  name whose options are not known here (not a block of this script) is
   *  left as it was. */
  private refuseGlslOfCall(name: string): void {
    const token = this.current();
    const next = this.peek();
    const declared = this.blocks.has(name)
      ? this.blockOptions.get(name)
      : undefined;
    if (
      declared &&
      !declared.has("params") &&
      this.isWord(token, "params") &&
      !this.isTaken("params")
    )
      throw new ParseError(
        `\`params\` is not an option of \`${name}\`, and a call of a block has no \`glsl\` function of its own to give them to: ` +
          `write the \`params\` line on a shape inside \`define ${name} { … }\`, after its \`material\` or \`glsl\` line`,
        token.line,
        token.column,
      );
    if (
      declared &&
      !declared.has("overlay") &&
      this.isWord(token, "overlay") &&
      next.type === TokenType.IDENTIFIER &&
      next.line === token.line &&
      !this.isTaken("overlay")
    )
      throw new ParseError(
        `\`overlay\` is not an option of \`${name}\`, and a call of a block takes no shader of its own: ` +
          `write the \`overlay\` line on a shape inside \`define ${name} { … }\`, after its \`material\``,
        token.line,
        token.column,
      );
    if (
      !this.isWord(token, "glsl") ||
      (next.type !== TokenType.STRING && !this.isWord(next, "none"))
    )
      return;
    if (!declared || declared.has("glsl")) return;
    throw new ParseError(
      `\`glsl\` is not an option of \`${name}\`, and a call of a block takes no shader of its own: ` +
        `write the \`glsl\` line on a shape inside \`define ${name} { … }\`, ` +
        `or on a line of its own in a \`group { … }\` around this call ` +
        `(or declare \`option glsl\` in \`${name}\` if the word is the block's own)`,
      token.line,
      token.column,
    );
  }

  // `parseNode()` answers `null` at a `}` so that a BLOCK's loop stops there and the
  // block itself consumes the brace. At the TOP level there is no block to close: if
  // nothing consumed the token, `this.pos` has not moved and `parse()` would spin on
  // that same `}` forever. That is not one hung request — the parse is synchronous, so
  // it pins the whole host process (one stray trailing `}` in an agent-written model
  // stopped MulmoTerminal's server from answering anything at all). An unmatched brace
  // is a parse error; report it as one, at its own line and column.
  private refuseStalledToken(posBefore: number): void {
    if (this.pos !== posBefore) return;
    const token = this.current();
    throw new ParseError(
      `Unexpected token: ${token.type}`,
      token.line,
      token.column,
    );
  }

  parse(): SceneNode[] {
    const nodes: SceneNode[] = [];

    while (this.current().type !== TokenType.EOF) {
      this.skipNewlines();
      const token = this.current();
      if (token.type === TokenType.EOF) break;
      if (
        this.isWord(token, "effect") &&
        !this.isTaken("effect") &&
        this.peek().type === TokenType.IDENTIFIER &&
        this.peek(2).type === TokenType.LBRACE
      ) {
        this.advance();
        const definition = this.useEffect("effect", this.advance());
        const instance = this.parseParticleLines();
        const seen = new Set<string>();
        for (const line of instance) {
          if (
            !["position", "delay", "start", "duration", "onimpact"].includes(
              line.name,
            ) ||
            seen.has(line.name)
          )
            throw new ParseError(
              "Use position, delay, start, onImpact and duration at most once in an effect",
              line.line,
              1,
            );
          seen.add(line.name);
        }
        if (seen.has("onimpact") && (seen.has("position") || seen.has("start")))
          throw new ParseError(
            "onImpact supplies both position and start",
            token.line,
            token.column,
          );
        if (
          (seen.has("start") || seen.has("onimpact")) &&
          !seen.has("duration")
        )
          throw new ParseError(
            "An effect start or onImpact needs a duration",
            token.line,
            token.column,
          );
        for (const emitter of definition.emitters ?? [])
          nodes.push({ ...emitter, instance });
        for (const child of definition.fixtures ?? [])
          nodes.push({ ...child, effectInstance: instance });
        this.expectEndOfStatement();
        continue;
      }
      const posBefore = this.pos;
      const node = this.parseStatementLine();
      if (node) nodes.push(node);
      this.skipNewlines();
      if (node === null) this.refuseStalledToken(posBefore);
    }

    return nodes;
  }
}

// Main export function
export function parseShapeScript(
  script: string,
  options: { authoring?: boolean } = {},
): SceneNode[] {
  try {
    const lexer = new Lexer(script);
    const tokens = lexer.tokenize();

    // Newlines are NOT filtered out. The parser is written to consume them —
    // 27 `skipNewlines()` calls, and `parseSwitch` stops collecting a case's
    // values at the line boundary — so stripping them first (as this used to,
    // "for simpler parsing") made the unbraced `switch` form the tool
    // definition advertises unparseable: the body and every later `case` were
    // swallowed as values until `Expected RBRACE but got EOF`.
    const parser = new Parser(tokens, options.authoring);
    return parser.parse();
  } catch (error) {
    if (error instanceof ParseError) {
      throw error;
    }
    throw new ParseError(
      error instanceof Error ? error.message : "Unknown parse error",
    );
  }
}

/** Where `water` is a terrain's surface style and not a scene's water: the
 *  third word of a `surface ID water` line (ID a whole number below 256, as
 *  survey.ts takes it), alone on its line and directly inside the braces of
 *  a `terrain {` that starts a statement. A script that defines `terrain`
 *  itself has none: its braces are not a terrain's. */
function terrainWaterLabels(tokens: Token[]): Set<number> {
  const labels = new Set<number>();
  const starts = (i: number) => {
    const before = tokens[i - 1];
    return (
      !before ||
      before.type === TokenType.NEWLINE ||
      before.type === TokenType.LBRACE
    );
  };
  const word = (i: number, value: string) =>
    tokens[i]?.type === TokenType.IDENTIFIER && tokens[i]?.value === value;
  if (
    tokens.some(
      (t, i) =>
        t.type !== TokenType.STRING &&
        t.value === "define" &&
        tokens[i + 1]?.value === "terrain",
    )
  )
    return labels;
  const terrains: boolean[] = [];
  for (const [i, t] of tokens.entries()) {
    if (t.type === TokenType.LBRACE)
      terrains.push(word(i - 1, "terrain") && starts(i - 1));
    else if (t.type === TokenType.RBRACE) terrains.pop();
    if (!terrains[terrains.length - 1] || !word(i, "surface") || !starts(i))
      continue;
    const id = tokens[i + 1],
      style = tokens[i + 2],
      end = tokens[i + 3];
    if (
      id?.type === TokenType.NUMBER &&
      Number.isInteger(id.value) &&
      Number(id.value) >= 0 &&
      Number(id.value) < 256 &&
      style?.type !== TokenType.STRING &&
      style?.value === "water" &&
      id.line === t.line &&
      style.line === t.line &&
      (!end ||
        end.type === TokenType.NEWLINE ||
        end.type === TokenType.RBRACE ||
        end.type === TokenType.EOF)
    )
      labels.add(i + 2);
  }
  return labels;
}

/** Only the optical block belongs to a scene. Terrain labels, particle
 *  sources and nested scatter/grass surfaces belong to their parent. */
function holdsOpticalSurface(tokens: Token[]): boolean {
  const blocks: boolean[] = [];
  for (const [i, token] of tokens.entries()) {
    if (token.type === TokenType.LBRACE) {
      const owner = tokens[i - 1]?.value;
      blocks.push(owner === "grass" || owner === "scatter");
    } else if (token.type === TokenType.RBRACE) blocks.pop();
    else if (token.type === TokenType.IDENTIFIER && token.value === "surface") {
      const next = tokens[i + 1];
      if (next?.type === TokenType.LBRACE && !blocks.at(-1)) return true;
      if (
        next?.type === TokenType.IDENTIFIER &&
        tokens[i + 2]?.type === TokenType.LBRACE
      )
        return true;
    }
  }
  return false;
}

/** Whether these tokens hold what belongs to a scene and not to a part: a
 *  scene's own blocks, or a texture file outside the published slots. */
function holdsSceneOnly(
  tokens: Token[],
  allowedTextures: ReadonlySet<string> = new Set(["texture.png"]),
): boolean {
  const labels = terrainWaterLabels(tokens);
  return (
    holdsOpticalSurface(tokens) ||
    tokens.some(
      (t, i) =>
        !labels.has(i) &&
        // Only the caption block belongs to the scene. A named surface
        // overlay can travel inside a published model.
        !(
          t.value === "overlay" &&
          tokens[i + 1]?.type === TokenType.IDENTIFIER &&
          tokens[i + 1]?.line === t.line
        ) &&
        t.type !== TokenType.STRING &&
        /^(camera|light|sky|water|background|overlay|postprocess|jingle|dialogue|vrm|glb|model|animeHead|physics|particles)$/.test(
          String(t.value),
        ),
    ) ||
    tokens.some(
      (t, i) =>
        t.type === TokenType.TEXTURE &&
        (tokens[i + 1]?.type !== TokenType.STRING ||
          !allowedTextures.has(String(tokens[i + 1]?.value))),
    )
  );
}

/** The same asked of what is inside an effect definition's braces, where no
 *  import, export or definition is a line of the block either. */
function holdsUnsafeEffectLines(inner: Token[]): boolean {
  return (
    holdsSceneOnly(inner) ||
    inner.some(
      (t) =>
        t.type !== TokenType.STRING &&
        /^(import|export|define|part)$/.test(String(t.value)),
    )
  );
}

// Use token locations so comments, nested comments and string literals
// cannot divert the insertion into an unrelated block.
export function embedAtlasSource(source: string, encoded: string) {
  const { tokens, at } = partTokens(source);
  let pos: number | undefined;
  for (const [i, t] of tokens.entries()) {
    if (t.type === TokenType.STRING || t.value !== "impostor") continue;
    const brace = tokens[i + 1];
    if (brace?.type !== TokenType.LBRACE) continue;
    if (pos !== undefined) throw Error("Embed one impostor block at a time");
    pos = at(brace) + 1;
  }
  if (pos === undefined) throw Error("Expected a local impostor block");
  return (
    source.slice(0, pos) + '\n atlas "' + encoded + '"\n' + source.slice(pos)
  );
}

function partTokens(source: string) {
  const tokens = new Lexer(source).tokenize();
  const offsets = [0];
  for (let i = 0; i < source.length; i++)
    if (source[i] === "\n") offsets.push(i + 1);
  const at = (t: Token) => (offsets[t.line - 1] ?? 0) + t.column - 1;
  return { tokens, at, offsets };
}

/** Bind an imported part's own picture to a host slot before linking.
 * Only literal texture references and finish fields name this asset. */
export function namespacePartTexture(block: string, name: string): string {
  return namespacePartTextures(block, new Map([["texture.png", name]]));
}

/** Rewrite each original slot once, even if a destination is also a source. */
export function namespacePartTextures(
  block: string,
  slots: ReadonlyMap<string, string>,
): string {
  for (const [source, target] of slots)
    for (const name of [source, target])
      if (
        typeof name !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(name)
      )
        throw Error("Invalid part texture name");
  const { tokens, at } = partTokens(block);
  let result = "",
    cursor = 0,
    depth = 0,
    finish = -1;
  for (const [i, t] of tokens.entries()) {
    const prev = tokens[i - 1];
    if (t.type === TokenType.LBRACE) {
      depth++;
      if (prev?.type === TokenType.IDENTIFIER && prev.value === "finish")
        finish = depth;
    }
    if (t.type === TokenType.RBRACE) {
      if (depth === finish) finish = -1;
      depth--;
    }
    if (t.type !== TokenType.STRING) continue;
    const name = slots.get(String(t.value));
    if (name === undefined || name === t.value) continue;
    if (
      prev?.type !== TokenType.TEXTURE &&
      !(
        depth === finish &&
        prev?.type === TokenType.IDENTIFIER &&
        /^(normal|roughness|metalness|displacement)map$/i.test(
          String(prev.value),
        )
      )
    )
      continue;
    const start = at(t) + 1;
    result += block.slice(cursor, start) + name;
    // The decoded name contains no quotes, so even an escaped spelling
    // ends at the next quote in the original source.
    cursor = block.indexOf('"', start);
  }
  return result + block.slice(cursor);
}

/** Locate actual declarations, ignoring braces and keywords in strings and comments. */
export function partDirectives(
  source: string,
  publishShader?: string,
  allowedTextures?: ReadonlySet<string>,
) {
  const { tokens, at, offsets } = partTokens(source);
  const sceneOnly = holdsSceneOnly(tokens, allowedTextures);
  const imports: { ref: string; alias: string; start: number; end: number }[] =
    [];
  const exports: {
    name: string;
    block: string;
    rule?: RuleKind;
    shader?: "material" | "aurora" | EffectKind;
    /** `export define Tower generator { … }`. Its `block` is the braces
     *  alone, as a shape's is: it is imported as any block. */
    generator?: true;
    /** On a `particles`, `water` or `clouds` export only, and only when what
     *  is inside its braces is more than its own lines: something of a scene,
     *  a file other than texture.png, or an `import`, `export`, `define` or
     *  `part`. (The keyword that opens the block is not inside it.) */
    unsafe?: true;
  }[] = [];
  let depth = 0;
  for (const [i, t] of tokens.entries()) {
    if (t.type === TokenType.LBRACE) depth++;
    if (t.type === TokenType.RBRACE) depth--;
    if (t.type !== TokenType.IDENTIFIER) continue;
    const next = tokens[i + 1],
      name = tokens[i + 2],
      alias = tokens[i + 3];
    if (t.value === "import" && next?.type === TokenType.STRING) {
      if (
        name?.value !== "as" ||
        alias?.type !== TokenType.IDENTIFIER ||
        alias.line !== t.line ||
        !/^\s*import\s+"[a-zA-Z0-9_./@-]+"\s+as\s+[A-Za-z_][A-Za-z0-9_]*$/.test(
          source.slice(at(t), at(alias) + String(alias.value).length),
        )
      )
        throw new ParseError(
          'Expected import "author/part@1.0" as Alias',
          t.line,
          t.column,
        );
      imports.push({
        ref: String(next.value),
        alias: String(alias.value),
        start: at(t),
        end: at(alias) + String(alias.value).length,
      });
    }
    if (t.value === "export" && next?.type === TokenType.DEFINE) {
      // `shader {`, `material {`, `aurora {`, `water {`, `clouds {` or
      // `particles KIND {`: the block has its keyword.
      const word =
        /^(shader|material|aurora|particles|water|surface|clouds|volume|effect|scatter|motion|behavior|sound)$/.exec(
          String(alias?.value),
        )?.[0];
      const kept = word === "particles" ? 5 : 4;
      const typed = word && tokens[i + kept]?.type === TokenType.LBRACE;
      const generator =
        alias?.type === TokenType.IDENTIFIER &&
        alias.value === "generator" &&
        tokens[i + 4]?.type === TokenType.LBRACE;
      const skip = typed ? i + kept + 1 : generator ? i + 5 : i + 4;
      const opens = generator ? tokens[i + 4] : alias;
      if (
        depth !== 0 ||
        name?.type !== TokenType.IDENTIFIER ||
        !alias ||
        !opens ||
        tokens[skip - 1]?.type !== TokenType.LBRACE
      )
        throw new ParseError("Export a top-level block", t.line, t.column);
      let level = 1;
      for (let j = skip; j < tokens.length; j++) {
        const end = tokens[j];
        if (!end) break;
        if (end.type === TokenType.LBRACE) level++;
        if (end.type === TokenType.RBRACE && --level === 0) {
          exports.push({
            name: String(name.value),
            block: source.slice(at(opens), at(end) + 1),
            ...(generator ? { generator: true as const } : {}),
            ...(typed &&
            (word === "scatter" ||
              word === "motion" ||
              word === "behavior" ||
              word === "sound")
              ? { rule: word as RuleKind }
              : typed
                ? {
                    shader:
                      word === "shader" || word === "material"
                        ? ("material" as const)
                        : (word as "aurora" | EffectKind),
                  }
                : {}),
            ...(typed &&
            /^(particles|water|surface|clouds|volume)$/.test(word) &&
            holdsUnsafeEffectLines(tokens.slice(skip, j))
              ? { unsafe: true as const }
              : {}),
          });
          break;
        }
      }
    }
  }
  if (
    publishShader &&
    exports.some((e) => e.name === publishShader && e.shader === "material")
  ) {
    const parser = new Parser(tokens);
    parser.variant = (name, parent, first, last, slots) => {
      if (name !== publishShader) return;
      const selected = exports.find((e) => e.name === name);
      if (!selected) return;
      let cursor = at(parent.start) + 1;
      // linkParts places the pinned credit just before "part define".
      // Carry it inside the snapshot so later imports retain attribution.
      const line = parent.importedAt?.line;
      const credit =
        line && line > 1
          ? source
              .slice(offsets[line - 2], offsets[line - 1])
              .match(/\/\/ @part [\w/-]+@[\d.]+ \(CC BY 4\.0\)\s*$/)?.[0]
          : undefined;
      let body = credit ?? "";
      for (const [start, end] of parent.omit) {
        body += source.slice(cursor, at(start));
        cursor = at(end);
      }
      body += source.slice(cursor, at(parent.end));
      const resolved = slots
        ? "params {\n" +
          Array.from(
            slots,
            ([key, entry]) =>
              key + " " + source.slice(at(entry.start), at(entry.end)).trim(),
          ).join("\n") +
          "\n}"
        : source.slice(at(first), at(last));
      selected.block = "shader {\n" + body + "\n" + resolved + "\n}";
    };
    parser.parse();
  }
  return { imports, exports, sceneOnly };
}

/** Resolve exact versions once. The returned source also works offline. */
export function linkParts(
  source: string,
  parts: ReadonlyMap<string, string>,
  /** The refs that are generators: each stays one under its alias. */
  generators?: { has(ref: string): boolean },
) {
  let result = "",
    cursor = 0;
  for (const { ref, alias, start, end } of partDirectives(source).imports) {
    const block = parts.get(ref);
    if (!block) throw Error("Missing part " + ref);
    result +=
      source.slice(cursor, start) +
      "// @part " +
      ref +
      " (CC BY 4.0)\npart define " +
      alias +
      (generators?.has(ref) ? " generator " : " ") +
      block;
    cursor = end;
  }
  return result + source.slice(cursor);
}

/** Embed only explicit geometry slots, never filenames in comments, shader
 * strings or unrelated properties. No file access is implied by the scene. */
export function bindGeometry(
  source: string,
  slots: ReadonlyMap<string, string>,
  maxChars = Infinity,
) {
  const { tokens, at } = partTokens(source);
  let cursor = 0,
    result = "";
  for (const [i, t] of tokens.entries()) {
    if (
      t.type !== TokenType.STRING ||
      tokens[i - 1]?.value !== "geometry" ||
      tokens[i - 1]?.type === TokenType.STRING
    )
      continue;
    const name = String(t.value);
    const data = slots.get(name);
    if (data === undefined) continue;
    const pos = at(t);
    if (!source.startsWith('"' + name + '"', pos))
      throw Error("Use a literal geometry slot name");
    if (result.length + pos - cursor + data.length + 2 > maxChars)
      throw Error("Geometry expansion exceeds tile budget");
    result += source.slice(cursor, pos) + JSON.stringify(data);
    cursor = pos + name.length + 2;
  }
  if (result.length + source.length - cursor > maxChars)
    throw Error("Geometry expansion exceeds tile budget");
  return result + source.slice(cursor);
}
