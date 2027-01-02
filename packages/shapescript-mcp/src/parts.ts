import { Box3 } from "three";
import type { MapEntry } from "./mapBundle";
import { mapKey, sharedViewMap } from "./sharedMap";
import type { Database } from "@gui-chat-plugin/mcp-site";
import {
  animationOf,
  astToThreeJS,
  disposeObject3D,
  sceneInfoOf,
  type SceneNode,
  partDirectives,
  linkParts,
  namespacePartTextures,
  parseShapeScript,
  generatorInputs,
  readGeneratorInputs,
  generatorCall,
  type GeneratorInput,
} from "@gui-chat-plugin/shapescript";
import { isZip, loadModelAsset } from "./modelAsset";
import type { TextureStore } from "./upload";

/** What a reader of `vec4 shade` must be, and what to do where one is not:
 *  said where the height is taught, and by `get_part` of a part that has one. */
export const VEC4_SHADE_NEEDS =
  "vec4 shade requires Mulmo3D 8.28.0+: if it is rejected, update an older CLI or reload the current View.";
/** The same for a function of five arguments and its `params` line. */
export const PARAMS_TIME_NEEDS =
  "A shade of five arguments (vec4 params, float time) and a params line require Mulmo3D 8.29.0+: if they are rejected, update an older CLI or reload the current View.";
const materialScatter = (block: string) =>
  /^\s*(?:material|shader)\s*\{/.test(block) && /\bscatter\s*\{/.test(block);

/** What a part's own words need of their reader, if anything: read as text,
 *  the later need alone where both hold (8.29.0 reads a `vec4 shade` too). */
export function partNeeds(
  block: string,
  kind?: Part["kind"],
): string | undefined {
  if (
    /^\s*effect\s*\{/.test(block) &&
    /\b(?:light|volume|sphere|cube|torus|cylinder|cone)\s*\{/.test(block)
  )
    return "Effects with geometry, point lights or volumes require Mulmo3D 8.94.0+. Update the CLI or reload the current View.";
  if (/^\s*effect\s*\{/.test(block))
    return "Compound particle effects require Mulmo3D 8.93.0+. Update the CLI or reload the current View.";
  if (kind === "sound")
    return "Sound parts require Mulmo3D 8.106.0+. Update the CLI or reload the current View.";
  if (kind && kind !== "material")
    return "Rule parts require Mulmo3D 8.89.0+. Update the CLI or reload the current View.";
  if (/\bvolume\s*\{[^}]*\badvection\s/i.test(block))
    return "Volume advection requires Mulmo3D 8.88.0+. Update the CLI or reload the current View.";
  if (/\bimpostor\s*\{[^}]*\batlas\s*"/i.test(block))
    return "Embedded impostor atlases require Mulmo3D 8.85.0+. Update the CLI or reload the current View.";
  if (/\btree\s*\{[^}]*\bleafFade\s/i.test(block))
    return "Tree leafFade requires Mulmo3D 8.84.0+. Update the CLI or reload the current View.";
  if (/\bparams[ \t]*\{/.test(block))
    return "Named shader parameters require Mulmo3D 8.64.0+. Update the CLI or reload the current View.";
  if (/\bvolume\s*\{[^}]*\blocalLights\s/i.test(block))
    return "Volume localLights requires Mulmo3D 8.58.0+. Update the CLI or reload the current View.";
  if (/\btree\s*\{[^}]*\bleafPixels\s/i.test(block))
    return "Tree leafPixels requires Mulmo3D 8.58.0+. Update the CLI or reload the current View.";
  if (
    /\bimpostor\s*\{/i.test(block) ||
    /\btree\s*\{[^}]*\b(age|season|pruning)\s/i.test(block)
  )
    return "Impostors and seasonal trees require Mulmo3D 8.57.0+. Update the CLI or reload the current View.";
  if (
    /\b(?:surface|grass|terrain|snowfield)\s*\{/i.test(block) &&
    /\bsimulation\s+(?:tracks|waves)\b/i.test(block)
  )
    return "Simulated surfaces require Mulmo3D 8.56.0+. Update the CLI or reload the current View.";
  if (
    /\bweathering\s*\{/.test(block) ||
    (/^\s*surface\s*\{/.test(block) &&
      /\b(wetness|reflectionBlur|puddleScale)\s/.test(block))
  )
    return "Weathering and wet surfaces require Mulmo3D 8.55.0+. Update the CLI or reload the current View.";
  if (
    /(?:^|[\n{])\s*(?:stock\s|response\s|imprints\s*\{)/.test(block) ||
    /\bfloat\s+time\s*,\s*vec4\s+stock\s*\)/.test(block)
  )
    return "Solid stock coordinates and material responses require Mulmo3D 8.54.0+. Update the CLI or reload the current View.";
  if (/^\s*surface\s*\{/.test(block))
    return "Optical surfaces require Mulmo3D 8.52.0+. Update the CLI or reload the current View.";
  if (
    /^\s*volume\s*\{/.test(block) ||
    (/^\s*clouds\s*\{/.test(block) && /\bmethod\s+"?volumetric\b/.test(block))
  ) {
    if (
      /\bdensityAt\s*\(\s*vec3\s+p\s*,\s*vec3\s+uvw\b/.test(block) ||
      /\b(?:noise3D|worley3D|fbm|ridgeNoise|turbulence|curlNoise)\s*\(/.test(
        block,
      )
    )
      return "Extended volume density requires Mulmo3D 8.53.0+. Update the CLI or reload the current View.";
    return "Volume rendering requires Mulmo3D 8.51.0+. Update the CLI or reload the current View.";
  }
  if (/\bnear\s+pixels\s+(?!\{)/.test(block))
    return "Pixel LOD requires Mulmo3D 8.50.0+. Update the CLI or reload the current View.";
  if (/(?:^|[\n{])\s*(?:vertex|wind)\s*\{/.test(block))
    return "Vertex deformation and wind require Mulmo3D 8.49.0+. Update the CLI or reload the current View.";
  if (
    materialScatter(block) ||
    (/\bscatter\s*\{/.test(block) && /(?:^|[\n{])\s*density\s/.test(block))
  )
    return "Material scatter or area density requires Mulmo3D 8.48.0+. Update the CLI or reload the current View.";
  if (/\b(?:displacement\s|coverageMode\s+mask\b)/.test(block))
    return "Material displacement or mask coverage requires Mulmo3D 8.47.0+. Update the CLI or reload the current View.";
  return /\bstrands\s+gridXZ\b/.test(block) &&
    /\b(?:grow|maxBend|segments)\s/.test(block)
    ? "Segmented strands require Mulmo3D 8.41.0+. Update the CLI or reload the current View."
    : /\bstrands\s+gridXZ\b/.test(block)
      ? "Grid strands require Mulmo3D 8.40.0+. Update the CLI or reload the current View."
      : /\blod\s/.test(block) && /\bshells\s/.test(block)
        ? "Shell lod requires Mulmo3D 8.39.0+. Update the CLI or reload the current View."
        : /\bsurfaceMask\s+up\b/.test(block)
          ? "surfaceMask requires Mulmo3D 8.38.0+. Update the CLI or reload the current View."
          : /\b(?:shells|filmThickness|filmIOR|iridescence|minSpacing|exclude)\s|\bfloat\s+layer\s*\)/.test(
                block,
              )
            ? "This part requires Mulmo3D 8.37.0+. Update the CLI or reload the current View."
            : /\bcoverageMode\s+cutout\b/.test(block)
              ? "coverageMode cutout requires Mulmo3D 8.36.0+. Update the CLI or reload the current View."
              : /\bcoverageMode\s+(blend|opaque)\b/.test(block)
                ? "coverageMode requires Mulmo3D 8.35.0+. Update the CLI or reload the current View."
                : /\bSurface\s+shade\s*\(/.test(block)
                  ? "Surface shade requires Mulmo3D 8.34.0+. Update the CLI or reload the current View."
                  : /\bshade\s*\([^)]*\bvec4\s+params\s*,\s*float\s+time\s*\)/.test(
                        block,
                      )
                    ? PARAMS_TIME_NEEDS
                    : /\bvec4\s+shade\s*\(/.test(block)
                      ? VEC4_SHADE_NEEDS
                      : undefined;
}
export const partHelp =
  'Use search_parts and get_part for reusable shapes. From 8.89.0, publish and search independent rule parts by kind scatter, motion or behavior. Use pattern Alias in scatter, motion Alias in animate or behavior Alias in swarm. Keep the consuming model outside the rule. From 8.106.0, search kind "sound" for reusable JingleScript scores. Use sound Alias { time 0 } after a pinned import. Publish export define Chime sound { score "..." } with part.kind sound. See get_feature "sound parts". Write import "author/golf-cart@1.0" as Cart on its own line before Cart { ... }. Always pin an exact returned version. For part authors use export define GolfCart { ... } and instantiate it in the showcase. Put all options, helper definitions and imports inside the export. Keep lights, camera and environment outside. A part can include texture "texture.png" on a shape or decal. Publish the PNG with permission. For separate LOD images, use a literal texture filename per level and send each as {name, data, surface:true} in textures. Set part.priority to an integer 0–100 (detail after coverage ranks by distance / (1 + priority / 100)). Imports supply their own maps automatically. A part can instead hold one terrain { ... } drawn from the terrain ZIP given as model_id when it is shared, with permission to publish the entire archive: search_parts and get_part then say terrain: true, and its import supplies that exact archive automatically, including in drafts and when shared. Pass no model_id with such an import, and use one terrain part a scene. Textured parts may be imported beside it: shared, such a scene keeps no copy of those files and is drawn from the pinned versions, so send no texture or model of your own with it and share it without part. Only on explicit request include part: {name:"GolfCart",category:"Vehicles",tags:["golf"]} when sharing. Imports are saved inline with credits. To publish a material, use export define Rock material { ... } and part: {name:"Rock",kind:"material"}. Search kind "material" for these and earlier material shaders. Import a pinned version, then use material Rock as a base or overlay Rock for a GLSL layer. From 8.47.0 add up to four layers over colour, texture, noise, grain or GLSL. Use coverageMode mask with Surface for partial material coverage, preserving backing opacity. displacement .01 enables vertex relief, bounded by the sum of declared limits. See get_feature "glsl overlay". From 8.48.0 a material may scatter geometry over upward faces. See get_feature "material scatter". From 8.49.0 use wind on a planting surface or vertex for custom motion without expanding copies. See get_feature "vertex". Reusable shaders are parts too (search_parts kind "shader"). Publish a surface as top-level export define Frost shader { ... } (material is a synonym for shader) holding only material properties such as color, roughness, metallicity, opacity, glow, noise and grain, then sphere {\n material Frost\n}. Publish an aurora as export define Borealis aurora {\n intensity .8\n} then sky {\n aurora Borealis\n} with any further sky field on its own line. A material may hold one glsl line: a literal string that is exactly one pure function, glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }" (p is the object-space position, n the normalized object-space normal, base the linear diffuse RGB, and the result the diffuse colour; the string may span lines; glsl none removes it). Returning vec4 adds relief, vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }: w is the signed height in the units of p, lit by its slope by default (never opacity). ' +
  VEC4_SHADE_NEEDS +
  " Either may take two more arguments, always both: vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time). params is the four numbers of a material line params .28 .004 6 0: in the shader they are the part's defaults (0 0 0 0 with no line), and after material Alias on a shape they are that shape's own. Say what the four mean in the part's description. time is the scene's seconds, 0 in a scene with no motion. " +
  PARAMS_TIME_NEEDS +
  " From 8.54.0, use stock X Y Z SEED with a Surface shade ending in float time, vec4 stock for solid coordinates. For a five-argument Surface, publish response DEPTH DARKENING ROUGHNESS SECONDS in the material and put imprints on the consuming shape." +
  ' It goes in a published shader, or on a shape inside a published shape, and is validated when checked, published and imported: an invalid one is refused. Volume shaders may supply a checked float densityAt(vec3 p, vec4 params, float time) or, from 8.53.0, float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed). No other GLSL (never a whole program, and never from an option or variable) and no JavaScript. Import either the same way and write material Alias on any number of shapes or aurora Alias in sky. From 8.93.0, publish multiple particle emitters together using export define Blast effect { ... } with part.kind shader. Import an exact version and place it with effect Alias { position 0 1 0 }. From 8.94.0, include simple static primitives, a point light with position and finite falloff range or a volume with position and size alongside emitters. Delay only shifts particle bursts. Particles, water, optical surfaces and volumes are published the same way, each as a typed block of its own holding only the lines of that block: export define Spray particles glow {\n count 80\n} then particles Spray {\n position 0 1 0\n}, export define Surf water {\n amplitude .04\n} then water Surf {\n}, export define Mist volume {\n type cumulus\n} then sky { sun -.45 .35 -1 }\nvolume Mist {\n}, or export define Haze volume { type fog } then volume Haze { }. A generator is a shape made from named inputs (search_parts kind "generator"): publish export define Tower generator {\n option floors 3\n option footprint 8 6\n ...shapes...\n} with at least one option, each default a constant number, vector or text; get_part lists them as inputs, and an import is called as any part, Tower {\n floors 5\n}, in a for loop or a scatter too. Import one and write particles Alias { ... }, water Alias { ... }, surface Alias { ... }, or volume Alias { ... }: a line inside overrides the same line of the definition, and an empty block takes it as published. To print a logo on a part, add decal {\n texture "texture.png"\n position 0 0 1\n size 0.65 0.25\n crop 0 0 1 0.5\n} inside the caller block. Use a transparent PNG. Repeat up to eight decals per surface. Position is the outward direction from local origin, size is local width and height, optional crop is left top width height in fractions of the image.';
const string = { type: "string", minLength: 1, maxLength: 60 };
const KINDS = [
  "shape",
  "shader",
  "generator",
  "material",
  "scatter",
  "motion",
  "behavior",
  "sound",
];
export const partInput = {
  type: "object",
  description:
    "Opt in to listing one export (a shape, generator, scatter, motion, behavior, sound, shader, aurora, particles, effect, water, surface or volume definition) as a reusable CC BY 4.0 part. Name must match export define.",
  properties: {
    name: string,
    kind: {
      type: "string",
      enum: KINDS,
      description:
        "Optional. Use shader for a root surface effect and material for a reusable material, including GLSL. Must match the export. Omit for legacy inference.",
    },
    priority: {
      type: "integer",
      minimum: 0,
      maximum: 100,
      description:
        "Streaming detail priority after coverage. Rank by distance / (1 + priority / 100), default 0.",
    },
    category: { type: "string", maxLength: 60 },
    tags: { type: "array", maxItems: 10, items: string },
  },
  required: ["name"],
  additionalProperties: false,
};
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

/** A mistake in what was asked of the catalog (400), or a part that is not
 *  there for whoever asks (404): what the catalog over HTTP (./partsApi)
 *  answers it with. */
export class PartError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404,
  ) {
    super(message);
  }
}
export const partTools = [
  {
    name: "search_parts",
    description:
      'Find listed Mulmo3D parts (reusable shapes, scatter, motion, behavior, sound, generators (shapes made from named inputs), and shaders: materials, auroras, particles, compound effects, water, optical surfaces and volumes) by keyword, category or kind. Returns up to 20 current versions. A shader\'s subtype is a keyword: query "water" with kind "shader".',
    annotations,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string" },
        kind: {
          type: "string",
          enum: KINDS,
          description:
            "Use material for materials including legacy GLSL shaders. Use shader for root surface effects. shader includes all shader subtypes. Omit for all.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_part",
    description:
      "Inspect a pinned part, generator, scatter, motion, behavior, sound or shader (author/slug@1.0): its options and import example, a generator's inputs (name, type and default), and the definition of a shader or rule as text. terrain: true means its import supplies the part's own terrain ZIP (pass no model_id). No picture is drawn.",
    annotations,
    inputSchema: {
      type: "object",
      properties: { ref: { type: "string" } },
      required: ["ref"],
      additionalProperties: false,
    },
  },
];
type Part = {
  // Preserve the public kind on new material records without rewriting old shaders.
  kind?: "material" | "scatter" | "motion" | "behavior" | "sound";
  lod?: PublishedLod;
  priority?: number;
  maps?: MapEntry[];
  path: string;
  version: number;
  name: string;
  category: string;
  tags: string[];
  block: string;
  options: unknown[];
  /** The one file this version is pinned to, published with its work and
   *  kept while the version is: its texture.png, or (`terrain`) the whole
   *  terrain ZIP its `terrain` block is drawn from. */
  textureKey?: string;
  /** `textureKey` is a terrain ZIP (`permanent/<32 hex>.zip`), not a PNG. */
  terrain?: true;
  /** A shader's subtype. Absent on a shape, and on every record from before. */
  shader?: Shader;
  // Search results omit the source block but still need a valid call.
  gridXZ?: true;
  /** A generator's named inputs, as they were read from its `option` lines
   *  when it was published: at least one. Absent on anything else, and on
   *  every record from before. Its `block` is a shape's, braces alone. */
  inputs?: GeneratorInput[];
  /** The part alone, as it was measured when it was published (the report's
   *  `size` of `example`): what `get_part` answers without building it again
   *  or reading its file. Written by the server alone, never from what a
   *  caller sends, and absent on every record from before. */
  size?: PartSize;
};

export const PARTS_API = "/api/mulmo3d/parts";

type LevelSlice = {
  /** End of shared local mesh declarations inside the outer block. */
  prefixEnd?: number;
  start: number;
  end: number;
  until?: number;
  textured: boolean;
  names?: string[];
};
type PublishedLod = {
  bounds: [number, number, number, number, number, number];
  levels: LevelSlice[];
};

/** Offsets into the published block, not a second copy of the geometry.
 * The AST already identified one outer lod. Ignore braces in literals and
 * comments (including nested block comments) when slicing its direct levels. */
function ranges(block: string, definitions: number) {
  let prefixEnd = 0;
  const result: Pick<LevelSlice, "start" | "end" | "prefixEnd">[] = [];
  let depth = 0,
    start = 0,
    comments = 0;
  for (let i = 0; i < block.length; i++) {
    const pair = block.slice(i, i + 2);
    if (pair === "/*") {
      comments++;
      i++;
      continue;
    }
    if (comments) {
      if (pair === "*/") {
        comments--;
        i++;
      }
      continue;
    }
    if (pair === "//") {
      i = block.indexOf("\n", i);
      if (i < 0) break;
    } else if (block[i] === '"') {
      while (++i < block.length && block[i] !== '"') if (block[i] === "\\") i++;
    } else if (block[i] === "{") {
      if (++depth === 3 && !definitions) start = i;
    } else if (block[i] === "}") {
      if (depth === 2 && definitions) {
        definitions--;
        prefixEnd = i + 1;
      } else if (depth === 3 && !definitions) {
        result.push({ start, end: i + 1, ...(prefixEnd ? { prefixEnd } : {}) });
      }
      depth--;
    }
  }
  return result;
}

export function levelSource(block: string, level: LevelSlice) {
  if (level.prefixEnd)
    return (
      "group " +
      block.slice(0, level.prefixEnd) +
      "\n" +
      block.slice(level.start + 1, level.end)
    );
  return "group " + block.slice(level.start, level.end);
}

// A bare indexed mesh can participate in a mixed LOD scene at one fixed
// resolution. Bounds come from the already validated vertices, without a
// second geometry build. Keep transforms and inherited settings out of it.
export function meshMetadata(
  block: string,
  body?: SceneNode[],
): PublishedLod | undefined {
  const mesh = body?.[0];
  if (body?.length !== 1 || mesh?.type !== "mesh" || !mesh.indexed) return;
  const { vertices, properties } = mesh.indexed;
  if (Object.keys(properties).some((key) => key !== "texture")) return;
  const texture = properties.texture;
  if (
    texture &&
    (texture.type !== "string" || typeof texture.value !== "string")
  )
    return;
  const bounds: PublishedLod["bounds"] = [
    Infinity,
    Infinity,
    Infinity,
    -Infinity,
    -Infinity,
    -Infinity,
  ];
  for (const v of vertices) {
    for (const i of [0, 1, 2] as const) {
      const j = (i + 3) as 3 | 4 | 5;
      const value = v[i];
      if (value === undefined) return;
      bounds[i] = Math.min(bounds[i], value);
      bounds[j] = Math.max(bounds[j], value);
    }
  }
  if (!bounds.every(Number.isFinite)) return;
  return {
    bounds,
    levels: [
      {
        start: 0,
        end: block.length,
        textured: !!texture,
        ...(texture ? { names: [String(texture.value)] } : {}),
      },
    ],
  };
}

// Optional publication-time optimization only. If an alternative depends on
// caller state, randomness, motion or other assets, retain ordinary imports.
export function lodMetadata(
  block: string,
  allowed: ReadonlySet<string>,
  body?: SceneNode[],
): PublishedLod | undefined {
  const lod = body?.at(-1);
  if (
    lod?.type !== "lod" ||
    lod.pixels ||
    !body ||
    body
      .slice(0, -1)
      .some(
        (node) =>
          node.type !== "define" ||
          node.options?.length ||
          node.body?.length !== 1 ||
          node.body[0]?.type !== "mesh" ||
          !node.body[0].indexed,
      ) ||
    /\b(?:rnd|terrain|grass|animate|scatter)\b/.test(block)
  )
    return;
  const slices = ranges(block, body.length - 1);
  if (slices.length !== lod.children.length) return;
  const levels: LevelSlice[] = [];
  const box = new Box3();
  let previous = 0;
  for (const [index, slice] of slices.entries()) {
    const threshold = lod.distances[index];
    if (
      threshold &&
      (threshold.type !== "number" || threshold.value <= previous)
    )
      return;
    const level: LevelSlice = { ...slice, textured: false };
    if (threshold) {
      level.until = threshold.value;
      previous = threshold.value;
    }
    try {
      const model = astToThreeJS(parseShapeScript(levelSource(block, level)), {
        drawTextures: false,
        textures: Object.fromEntries(
          [...allowed].map((name) => [
            name,
            { width: 1, height: 1, data: new Uint8Array(4) },
          ]),
        ),
      });
      try {
        const info = sceneInfoOf(model);
        if (
          animationOf(model)?.duration ||
          info.warnings.length ||
          info.textures?.some((n) => !allowed.has(n))
        )
          return;
        level.textured = Boolean(info.textures?.length);
        if (level.textured) level.names = [...new Set(info.textures)];
        box.expandByObject(model, true);
      } finally {
        disposeObject3D(model);
      }
    } catch {
      return;
    }
    levels.push(level);
  }
  const { min, max } = box;
  const bounds: PublishedLod["bounds"] = [
    min.x,
    min.y,
    min.z,
    max.x,
    max.y,
    max.z,
  ];
  if (box.isEmpty() || !bounds.every(Number.isFinite)) return;
  return { levels, bounds };
}

type MapPart = Pick<Part, "textureKey" | "maps">;
export function partImages(part: MapPart, id: string) {
  const images = new Map<string, { key: string; id: string }>();
  const key = part.textureKey;
  if (key && part.maps) {
    for (const { name } of part.maps)
      images.set(name, { key: mapKey(key, part.maps, name), id });
  } else if (key) images.set("texture.png", { key, id });
  return images;
}

export function partLinks(part: MapPart, id: string, names?: string[]) {
  const images = partImages(part, id);
  return Object.fromEntries(
    (names ?? [...images.keys()]).map((name) => {
      const image = images.get(name);
      if (!image) throw Error("Missing published map " + name);
      return [name, sharedViewMap("", id, image.key)];
    }),
  );
}

type TextureLink = ReturnType<typeof sharedViewMap>;
type PublicTile = {
  id: string;
  bounds: PublishedLod["bounds"];
  priority: number;
  levels: Array<{
    script: string;
    until?: number;
    textureLink?: TextureLink;
    textureLinks?: Record<string, TextureLink>;
  }>;
};
export function partManifest(
  ref: string,
  part: Pick<Part, "lod" | "terrain" | "textureKey" | "maps" | "priority">,
  workId: string,
): PublicTile | undefined {
  const lod = part.lod;
  if (
    !lod ||
    part.terrain ||
    (!part.textureKey && lod.levels.some((l) => l.textured))
  )
    return;
  return {
    id: ref,
    priority: part.priority ?? 0,
    bounds: lod.bounds,
    levels: lod.levels.map(({ until, textured, names }, index) => ({
      ...(until === undefined ? {} : { until }),
      script:
        PARTS_API +
        "?ref=" +
        encodeURIComponent(ref) +
        "&asset=level&level=" +
        index,
      ...(textured && part.textureKey
        ? part.maps
          ? { textureLinks: partLinks(part, workId, names) }
          : { textureLink: sharedViewMap("", workId, part.textureKey) }
        : {}),
    })),
  };
}

export type PartSize = [number, number, number];
/** A size as a build reports one, or nothing: what is kept in a version, and
 *  what is believed of one read back. Anything else is measured again. */
export const partSize = (value: unknown): PartSize | undefined =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)
    ? [value[0], value[1], value[2]]
    : undefined;
/** The subtypes whose definition is a block of its own keyword, used by that
 *  keyword again: `particles Spray { … }`, `water Surf { … }`. */
const EFFECTS = [
  "effect",
  "particles",
  "water",
  "surface",
  "clouds",
  "volume",
] as const;
type Effect = (typeof EFFECTS)[number];
export type Shader = "material" | "aurora" | Effect;
const isEffect = (shader: unknown): shader is Effect =>
  EFFECTS.includes(shader as Effect);
/** A public terrain archive's key: no other key is read as one. */
const TERRAIN_KEY = /^permanent\/[a-f0-9]{32}\.zip$/;
/** Whether this version is pinned to a terrain ZIP. (Both are asked: a flag
 *  beside a PNG's key, or a ZIP's key with no flag, is not one.) */
export const holdsTerrain = (
  p: Pick<Part, "terrain" | "textureKey">,
): p is { terrain: true; textureKey: string } =>
  p.terrain === true && TERRAIN_KEY.test(p.textureKey ?? "");
const visible = ` FROM part_versions p JOIN works w ON w.id=p.work_id JOIN users u ON u.id=w.user_id
WHERE w.kind='shape' AND w.hidden=0 AND w.listed=1 AND u.blocked=0 AND w.part IS NOT NULL
AND p.path=json_extract(w.part,'$.path')`;
export const reference = (p: Part) => p.path + "@" + p.version + ".0";
/** How an alias of the part is written: a shape alone, a shader where it is used. */
const use = (p: Part, placed = true) => {
  if (p.kind === "sound") return `sound ${p.name} { time 0 }\ncube {}`;
  if (p.kind === "scatter")
    return `scatter {
 pattern ${p.name}
 surface { cube { size 6 .1 6 } }
 cube { size .05 }
}`;
  if (p.kind === "motion")
    return `animate {
 motion ${p.name}
 cube {}
}`;
  if (p.kind === "behavior") {
    const model = p.name === "SampleDart" ? "SmallDart" : "SampleDart";
    return `define ${model} { cube { size .05 } }
swarm ${p.name === "Flight" ? "School" : "Flight"} {
 model ${model}
 count 8
 duration 1
 behavior ${p.name}
}`;
  }
  return p.shader === "material" && materialScatter(p.block)
    ? "cube {\n size " +
        (placed ? "10 .02 10" : "1 .02 1") +
        "\n material " +
        p.name +
        "\n}"
    : p.gridXZ
      ? "cube {\n material " + p.name + "\n surfaceMask up\n size 1 .04 1\n}"
      : p.shader === "aurora"
        ? "sky {\n aurora " + p.name + "\n}"
        : p.shader === "particles" && placed
          ? "particles " + p.name + " {\n position 0 1 0\n}"
          : isEffect(p.shader)
            ? p.shader + " " + p.name + " {\n}"
            : p.shader
              ? "sphere {\n material " + p.name + "\n}"
              : p.inputs
                ? generatorCall(p.name, p.inputs)
                : p.name;
};
/** The part alone, as it is checked. An aurora draws no geometry of its
 *  own, and particles, water, optical surfaces and volumes none that is measured, so each
 *  stands over a small ground. An effect is used with an empty block, as
 *  published: a line here would take the place of the definition's own, and
 *  a wrong `position` in it would go unchecked. */
export const example = (p: Part) =>
  "export define " +
  p.name +
  (p.inputs ? " generator " : " ") +
  p.block +
  "\n" +
  (p.inputs ? p.name : use(p, false)) +
  (p.shader === "aurora" || isEffect(p.shader) ? GROUND : "");
const GROUND =
  "\ncube {\n position 0 -.05 0\n size 4 .1 4\n color .1 .12 .16\n}";
function describe(given: Part, id: string) {
  // (Read as what it is: a record whose inputs are not inputs is a shape.)
  const { inputs: kept, ...rest } = given;
  const inputs = rest.shader ? undefined : readGeneratorInputs(kept);
  const p: Part = { ...rest, ...(inputs ? { inputs } : {}) };
  const ref = reference(p);
  return {
    ref,
    ...(holdsTerrain(p)
      ? { terrain: true }
      : p.textureKey
        ? { textured: true }
        : {}),
    ...(p.priority !== undefined ? { priority: p.priority } : {}),
    ...(p.maps ? { textureNames: p.maps.map((m) => m.name) } : {}),
    name: p.name,
    kind: p.kind ?? (p.shader ? "shader" : inputs ? "generator" : "shape"),
    ...(p.shader ? { shader: p.shader } : {}),
    ...(inputs ? { inputs } : {}),
    category: p.category,
    tags: p.tags,
    author: p.path.split("/")[0],
    license: "CC BY 4.0",
    workId: id,
    usage: 'import "' + ref + '" as ' + p.name + "\n" + use(p),
  };
}
const PART_REF = /^([a-z0-9_]{1,15}\/[a-z0-9-]{1,60})@([1-9]\d{0,4})\.0$/i;
const versionOf = (ref: string): [string, number] => {
  const match = PART_REF.exec(ref);
  return [match?.[1] ?? "", Number(match?.[2])];
};
export async function searchParts(db: Database, args: Record<string, unknown>) {
  const query = String(args.query ?? "").trim(),
    category = String(args.category ?? "").trim(),
    kind = String(args.kind ?? "");
  if (kind && !KINDS.includes(kind))
    throw new PartError(
      'kind is "shape", "shader", "material", "generator", "scatter", "motion", "behavior" or "sound". Omit it for all.',
      400,
    );
  const rows = await db
    .prepare(
      `SELECT w.id,json_remove(w.part,'$.block','$.options') AS data` +
        visible +
        `
 AND p.version=json_extract(w.part,'$.version')
 AND instr(lower(p.path||' '||w.title||' '||json_extract(w.part,'$.name')||' '||json_extract(w.part,'$.category')||' '||json_extract(w.part,'$.tags')||' '||coalesce(json_extract(w.part,'$.shader'),'')||' '||coalesce(json_extract(w.part,'$.kind'),'')||iif(json_type(w.part,'$.inputs')='array',' generator','')),lower(?))>0
 AND (?='' OR lower(json_extract(w.part,'$.category'))=lower(?))
 AND (?='' OR (?='material' AND json_extract(w.part,'$.shader')='material') OR ?=iif(json_extract(w.part,'$.shader') IS NOT NULL,'shader',iif(json_type(w.part,'$.inputs')='array','generator',coalesce(json_extract(w.part,'$.kind'),'shape'))))
 ORDER BY w.updated_at DESC,w.id LIMIT 20`,
    )
    .bind(query, category, category, kind, kind, kind)
    .all<{ id: string; data: string }>();
  return rows.results.map((row) => describe(JSON.parse(row.data), row.id));
}
export async function readVersion(db: Database, ref: unknown) {
  if (typeof ref !== "string" || !PART_REF.test(ref))
    throw new PartError(
      "Use an exact part version, e.g. author/golf-cart@1.0",
      400,
    );
  const row = await db
    .prepare("SELECT w.id,p.data" + visible + " AND p.path=? AND p.version=?")
    .bind(...versionOf(ref))
    .first<{ id: string; data: string }>();
  if (!row) throw new PartError("No available part " + ref, 404);
  const part: Part = JSON.parse(row.data);
  return { part, id: row.id };
}
export async function getPart(db: Database, ref: unknown) {
  const { part, id } = await readVersion(db, ref);
  const requires = partNeeds(part.block, part.kind);
  return {
    part,
    info: {
      ...describe(part, id),
      options: part.options,
      // Its own words, looked at as text: nothing is parsed, and nothing kept.
      ...(requires ? { requires } : {}),
    },
  };
}

export type StreamPlan = {
  script: string;
  tiles: PublicTile[];
  origin: string;
};

// The cubes preserve framing while the View streams the actual geometry.
// Stay on the normal path whenever replacing a call might change its meaning.
function streamPlan(
  source: string,
  imports: ReturnType<typeof partDirectives>["imports"],
  manifests: Map<string, PublicTile>,
): Omit<StreamPlan, "origin"> | undefined {
  if (!imports.length || imports.length !== manifests.size) return;
  // Keep normal mesh downloads for scenes without any multi-level part.
  if (![...manifests.values()].some((m) => m.levels.length > 1)) return;
  const names = new Set(imports.map((i) => i.alias));
  if (names.size !== imports.length) return;
  const proxies = new Map<string, string>();
  for (const [ref, { bounds }] of manifests) {
    const [x, y, z, X, Y, Z] = bounds;
    const size = [X - x, Y - y, Z - z].map((d) => Math.max(d, 1e-6));
    const position = [(x + X) / 2, (y + Y) / 2, (z + Z) / 2];
    if (![...size, ...position].every(Number.isFinite)) return;
    proxies.set(
      ref,
      '{ cube {\n name "__mulmoTileProxy"\n opacity 0\n position ' +
        position.join(" ") +
        "\n size " +
        size.join(" ") +
        "\n} }",
    );
  }
  const script = linkParts(source, proxies);
  let declarations = 0;
  try {
    for (const node of parseShapeScript(script)) {
      switch (node.type) {
        case "camera":
        case "light":
        case "background":
        case "irradiance":
        case "postprocess":
          break;
        case "define":
          if (node.part !== "import" || !names.has(node.name)) return;
          declarations++;
          break;
        case "customShape":
          if (Object.keys(node.properties).length || !names.delete(node.name))
            return;
          break;
        default:
          return;
      }
    }
  } catch {
    return;
  }
  if (names.size || declarations !== imports.length) return;
  return { script, tiles: Array.from(manifests.values()) };
}

// A single bound list avoids a database round trip per building. Never transfer
// the (potentially megabyte-sized) level source to the presentation worker.
export async function publicManifests(db: Database, refs: string[]) {
  const result = new Map<string, PublicTile>();
  for (const ref of refs)
    if (!PART_REF.test(ref))
      throw new PartError(
        "Use an exact part version, e.g. author/golf-cart@1.0",
        400,
      );
  const rows = await db
    .prepare(
      "SELECT w.id,p.path,p.version,json_extract(p.data,'$.lod') AS lod,json_extract(p.data,'$.maps') AS maps,json_extract(p.data,'$.priority') AS priority,json_extract(p.data,'$.textureKey') AS textureKey,json_extract(p.data,'$.terrain') AS terrain" +
        visible +
        " AND (p.path,p.version) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))",
    )
    .bind(JSON.stringify(refs.map(versionOf)))
    .all<{
      id: string;
      path: string;
      version: number;
      lod: string | null;
      maps: string | null;
      priority: number | null;
      textureKey: string | null;
      terrain: number | null;
    }>();
  const byRef = new Map(
    rows.results.map((row) => [
      row.path.toLowerCase() + "@" + row.version + ".0",
      row,
    ]),
  );
  for (const ref of refs) {
    const row = byRef.get(ref.toLowerCase());
    if (!row) throw new PartError("No available part " + ref, 404);
    if (!row.lod || row.terrain) continue;
    const manifest = partManifest(
      ref,
      {
        lod: JSON.parse(row.lod),
        priority: row.priority ?? 0,
        ...(row.maps ? { maps: JSON.parse(row.maps) } : {}),
        ...(row.textureKey ? { textureKey: row.textureKey } : {}),
      },
      row.id,
    );
    if (manifest) result.set(ref, manifest);
  }
  return result;
}

export async function resolveStream(
  db: Database,
  source: string,
  origin: string,
): Promise<StreamPlan | undefined> {
  const imports = partDirectives(source).imports;
  const refs = imports.map((i) => i.ref);
  if (!refs.length || new Set(refs).size !== refs.length) return;
  const plan = streamPlan(source, imports, await publicManifests(db, refs));
  return plan && { ...plan, origin };
}

export async function resolveParts(
  db: Database,
  source: string,
  reserved: ReadonlySet<string> = new Set(),
) {
  const imports = partDirectives(source).imports;
  const manifests = new Map<string, PublicTile>();
  const parts = new Map<string, string>();
  // The refs read as a generator (`describe`): each stays one under its alias.
  const generators = new Set<string>();
  const images = new Map<string, { key: string; id: string }>();
  const slots = new Map<string, string>();
  const renamed: Record<string, string | Record<string, string>> =
    Object.create(null);
  let next = 1;
  let terrain: { key: string; id: string } | undefined;
  // The work each imported part is the part of: all of them, whatever they
  // give, since a script is resolved only while every one is offered.
  const works = new Set<string>();

  for (const { ref } of imports) {
    let block = parts.get(ref);
    if (!block) {
      const { part, info } = await getPart(db, ref);
      works.add(info.workId);
      const manifest = partManifest(ref, part, info.workId);
      if (manifest) manifests.set(ref, manifest);
      block = part.block;
      if (part.kind && part.kind !== "material") {
        const [node, extra] = parseShapeScript(
          "export define " + part.name + " " + block,
        );
        if (node?.type !== "define" || node.rule !== part.kind || extra)
          throw Error("Invalid published rule " + ref);
      }
      if (info.kind === "generator") generators.add(ref);
      if (holdsTerrain(part)) {
        if (terrain && terrain.key !== part.textureKey)
          throw Error("Only one terrain part is supported per scene.");
        terrain = { key: part.textureKey, id: info.workId };
      } else if (part.textureKey) {
        const mapping = new Map<string, string>();
        for (const [name, image] of partImages(part, info.workId)) {
          let slot = slots.get(image.key);
          if (!slot) {
            slot =
              next === 1 && !reserved.has("texture.png")
                ? "texture.png"
                : "part-" + next + ".png";
            while (reserved.has(slot)) slot = "part-" + ++next + ".png";
            next++;
            slots.set(image.key, slot);
            images.set(slot, image);
          }
          if (name !== slot) mapping.set(name, slot);
        }
        if (mapping.size) {
          renamed[ref] = part.maps
            ? Object.fromEntries(mapping)
            : (mapping.get("texture.png") ?? "texture.png");
          block = namespacePartTextures(block, mapping);
        }
      }
    }
    parts.set(ref, block);
  }
  // Keep reserved slot names in the private expansion. A draft may be reopened
  // without the caller's files. Its imported pixels must keep their old names.
  const taken = [...reserved].filter((name) => slotName.test(name));
  const prefix =
    images.size && taken.length
      ? "// @reserved-maps " + taken.join(",") + "\n"
      : "";
  const image = images.size === 1 ? images.get("texture.png") : undefined;
  return {
    stream: reserved.size ? undefined : streamPlan(source, imports, manifests),
    layout: { prefix, slots: renamed },
    script: prefix + linkParts(source, parts, generators),
    image,
    terrain,
    works,
    images: image ? new Map<string, { key: string; id: string }>() : images,
  };
}
/** Where a deployment serves a public terrain archive: the work it was
 *  published with, and its own key. (A pinned version's stays there after
 *  its work is updated.) */
export const terrainUrl = (origin: string, workId: string, key: string) =>
  origin + "/api/textures/" + workId + "/" + key;
/** A terrain part's archive, read and validated: the key and the bytes are
 *  those of that exact version, whatever its work holds now. */
export async function readPartTerrain(
  store: Pick<TextureStore, "shared"> | undefined,
  key: string,
): Promise<Uint8Array> {
  if (!store) throw Error("Part terrain storage unavailable.");
  if (!TERRAIN_KEY.test(key)) throw Error("Invalid published part terrain.");
  const bytes = await store.shared(key);
  if (!bytes) throw Error("Missing published part terrain.");
  if (!isZip(bytes)) throw Error("Invalid published part terrain.");
  // (The same reading an upload is given: entries, sizes, checksums, grids.)
  await loadModelAsset(bytes, false).catch(() => {
    throw Error("Invalid published part terrain.");
  });
  return bytes;
}
/**
 * The terrain ZIP of a pinned part (`author/slug@1.0`), for whoever serves it
 * raw: `null` where there is nothing to give (the ref is not an exact
 * version, no part of it is available — its work is deleted, hidden, off its
 * maker's page or its maker blocked — or the part is not a terrain part), and
 * the validated archive otherwise, byte for byte as it was published. It
 * throws where the part says it has one and the store cannot give it whole.
 * `key` never names other bytes, so it is a stable cache key for them.
 */
export async function partTerrainZip(
  db: Database,
  store: Pick<TextureStore, "shared"> | undefined,
  ref: unknown,
): Promise<{ bytes: Uint8Array; key: string; workId: string } | null> {
  if (typeof ref !== "string" || !PART_REF.test(ref)) return null;
  const row = await db
    .prepare("SELECT w.id,p.data" + visible + " AND p.path=? AND p.version=?")
    .bind(...versionOf(ref))
    .first<{ id: string; data: string }>();
  if (!row) return null;
  const part: Part = JSON.parse(row.data);
  if (!holdsTerrain(part)) return null;
  return {
    bytes: await readPartTerrain(store, part.textureKey),
    key: part.textureKey,
    workId: row.id,
  };
}
const SELF_CONTAINED =
  'A shader must be self-contained: only its own properties, texture "texture.png" as its one file, and no scene settings.';
export async function preparePart(
  db: Database,
  author: string,
  update: string | undefined,
  source: string,
  input: unknown,
  allowed: ReadonlySet<string> = new Set(["texture.png"]),
): Promise<Part> {
  const {
    name,
    category = "",
    tags = [],
    priority,
    kind,
  } = (input ?? {}) as Partial<Omit<Part, "kind">> & { kind?: unknown };
  if (
    !name ||
    typeof name !== "string" ||
    !/^[a-zA-Z][a-zA-Z0-9_]{0,59}$/.test(name) ||
    typeof category !== "string" ||
    category.length > 60 ||
    !Array.isArray(tags) ||
    tags.length > 10 ||
    tags.some((t) => typeof t !== "string" || !t.trim() || t.length > 60)
  )
    throw Error("Invalid part name, category or tags");
  if (
    priority !== undefined &&
    (!Number.isInteger(priority) || priority < 0 || priority > 100)
  )
    throw Error("part.priority must be an integer from 0 to 100.");
  const selected = partDirectives(source, name, allowed).exports.filter(
    (e) => e.name === name,
  );
  const block = selected[0]?.block,
    // (As the engine names it: one that knows more subtypes than this
    // server says so here, and is not published as something else.)
    shader: string | undefined = selected[0]?.shader,
    rule = selected[0]?.rule,
    generator = selected[0]?.generator === true;
  if (!block || selected.length !== 1)
    throw Error("Provide exactly one export define " + name + " block");
  if (
    shader &&
    shader !== "material" &&
    shader !== "aurora" &&
    !isEffect(shader)
  )
    throw Error("This server does not publish a " + shader + " definition.");
  const inferred =
    rule ?? (shader ? "shader" : generator ? "generator" : "shape");
  if (
    kind !== undefined &&
    kind !== inferred &&
    !(kind === "material" && shader === "material")
  )
    throw Error(
      "part.kind must match its export. Use material only for an exported material or GLSL shader. A root surface effect uses shader.",
    );
  const effect = isEffect(shader);
  // (The engine's own reading of what is inside the block's braces: the
  // keyword that opens it is not a scene setting there.)
  if (effect && selected[0]?.unsafe)
    throw Error(
      "A " +
        shader +
        ' definition must be self-contained: only the lines of its own block, texture "texture.png" as its one file, and no scene settings, imports or other definitions.',
    );
  const nodes = parseShapeScript(
    "export define " + name + (generator ? " generator " : " ") + block,
  );
  const node = nodes[0];
  if (
    nodes.length !== 1 ||
    node?.type !== "define" ||
    node.rule !== rule ||
    (!effect && !rule && partDirectives(block, undefined, allowed).sceneOnly)
  )
    throw Error(
      shader
        ? SELF_CONTAINED
        : // (The first sentence is the one from before, for whoever reads it.)
          "Parts must be self-contained geometry. Inside the export use only shapes, literal texture names supplied as surface maps, or one terrain { … } whose ZIP is sent as model_id (surface lines such as surface 9 water are part of the terrain). Keep scene settings (camera, light, sky, a water { … } block, screen overlay, postprocess, physics, particles, sound and dialogue), vrm and model files, and any other file outside the export, in the scene that places the part.",
    );
  const slug = name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll("_", "-")
    .toLowerCase();
  if (slug.length > 60) throw Error("Part slug exceeds 60 characters");
  // A generator's inputs, read from its own lines: one that is not typed, or
  // not constant, is not published.
  const inputs = generator ? generatorInputs(node) : undefined;
  const path = author + "/" + slug;
  const last = await db
    .prepare(
      "SELECT n.version,p.work_id FROM part_numbers n LEFT JOIN part_versions p ON p.path=n.path AND p.version=n.version WHERE n.path=?",
    )
    .bind(path)
    .first<{ version: number; work_id: string | null }>();
  if (last?.work_id && last.work_id !== update)
    throw Error(
      "Part name in use. Update the original work or rename the export.",
    );
  if (last && last.version >= 99999) throw Error("Part version limit reached");
  const lod =
    rule || shader || generator || node.options?.length
      ? undefined
      : (meshMetadata(block, node.body) ??
        lodMetadata(block, allowed, node.body));
  return {
    path,
    version: (last?.version ?? 0) + 1,
    ...(rule
      ? { kind: rule }
      : kind === "material"
        ? { kind: "material" as const }
        : {}),
    ...(lod ? { lod } : {}),
    ...(priority !== undefined ? { priority } : {}),
    name,
    category: category.trim(),
    tags: tags.map((t) => t.trim()),
    block,
    ...(shader ? { shader: shader as Shader } : {}),
    ...(node.value?.type === "material" && node.value.properties.maxWidth
      ? { gridXZ: true as const }
      : {}),
    ...(inputs ? { inputs } : {}),
    options: (node.options ?? []).map(({ name, defaultValue }) => ({
      name,
      defaultValue,
    })),
  };
}

const slotName = /^(?:texture|part-[0-9]+)\.png$/;
export function draftNames(script: string) {
  const names = /^\/\/ @reserved-maps ([^\n]+)\n/.exec(script)?.[1];
  return new Set(names?.split(",").filter((name) => slotName.test(name)));
}
/**
 * A kept script's imports, resolved as they were when it was linked. The
 * names its maps are drawn by depend on which were reserved then, and a kept
 * script says so in a leading `// @reserved-maps` line only where the server
 * wrote one: a line its maker wrote there reads the same. So the layout is
 * the one whose expansion the script is, with that line or without it, or
 * failing both the one whose every name a map line of the script draws.
 * Every reader of a draft or a shared work asks this, so that they agree.
 */
export async function resolveKept(
  db: Database,
  source: string,
  script: string,
): ReturnType<typeof resolveParts> {
  // (A name a map line draws, before any comment on its line: not one that
  // is only quoted in a comment.)
  const lines = script.split("\n");
  const draws = (name: string) => {
    const line = new RegExp(
      `\\b(?:texture|normalMap|metalnessMap|roughnessMap|displacementMap)\\s+"${name.replace(".", "\\.")}"`,
      // (Keywords are read whatever their case, as the parser reads them.)
      "i",
    );
    return lines.some((text) => {
      const at = text.search(line);
      const comment = text.indexOf("//");
      return at >= 0 && (comment < 0 || at < comment);
    });
  };
  const drawn = (found: Awaited<ReturnType<typeof resolveParts>>) =>
    [...found.images.keys(), ...(found.image ? ["texture.png"] : [])].every(
      draws,
    );
  const reserved = draftNames(script);
  const first = await resolveParts(db, source, reserved);
  if (!reserved.size || first.script === script) return first;
  // The expansion itself says which, where it was kept as it was linked;
  // one rewritten since (speech, a pinned avatar) is read by its names.
  const plain = await resolveParts(db, source);
  if (plain.script === script) return plain;
  if (drawn(first)) return first;
  return drawn(plain) ? plain : first;
}
export async function draftPartMaps(
  db: Database,
  origin: string,
  source: string,
  script: string,
): Promise<PartFiles | { script: string; stream: StreamPlan } | undefined> {
  if (script === source) {
    const stream = await resolveStream(db, source, origin);
    if (!stream) throw Error("Streaming draft no longer available");
    return { script: stream.script, stream };
  }
  const {
    image,
    images,
    terrain,
    stream,
    script: expanded,
  } = await resolveKept(db, source, script);
  if (stream && expanded === script)
    return { script: stream.script, stream: { ...stream, origin } };
  if (image) images.set("texture.png", image);
  return filesAt(origin, terrain, images);
}
/** Where the public files of a linked script's pinned imports are: a terrain
 *  part's archive and the textured parts' maps, by the names the script
 *  draws them under. A page with nothing else to learn them from (a draft's
 *  bare link, a work shared without copies of them) is told these. */
export type PartFiles = {
  modelUrl?: string;
  partMaps?: Record<string, string>;
};
const filesAt = (
  origin: string,
  terrain: { key: string; id: string } | undefined,
  images: ReadonlyMap<string, { key: string; id: string }>,
): PartFiles | undefined =>
  terrain || images.size
    ? {
        ...(terrain
          ? { modelUrl: terrainUrl(origin, terrain.id, terrain.key) }
          : {}),
        ...(images.size
          ? {
              partMaps: Object.fromEntries(
                [...images].map(([slot, x]) => [
                  slot,
                  sharedViewMap(origin, x.id, x.key).url,
                ]),
              ),
            }
          : {}),
      }
    : undefined;
/** The files of a work shared by its imports' pins alone (no copy of them is
 *  kept with it): `undefined` where the script's imports give none. */
export async function pinnedPartFiles(
  db: Database,
  origin: string,
  source: string,
  script: string,
): Promise<PartFiles | undefined> {
  const { images, terrain } = await pinnedParts(db, source, script);
  return filesAt(origin, terrain, images);
}
/** The files a linked script's imports give, under the names that script
 *  draws them by (`resolveKept`), the one map of a single textured part
 *  among them. */
export async function pinnedParts(
  db: Database,
  source: string,
  script: string,
): Promise<{
  images: Map<string, { key: string; id: string }>;
  terrain: { key: string; id: string } | undefined;
}> {
  const { image, images, terrain } = await resolveKept(db, source, script);
  if (image) images.set("texture.png", image);
  return { images, terrain };
}
