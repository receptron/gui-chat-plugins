import type { Database } from "@gui-chat-plugin/mcp-site";
import {
  partDirectives,
  linkParts,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";

export const partHelp =
  'Use search_parts and get_part for reusable shapes. Write import "author/golf-cart@1.0" as Cart on its own line before Cart { ... }. Always pin an exact returned version. For part authors use export define GolfCart { ... } and instantiate it in the showcase. Put all options, helper definitions and imports inside the export. Keep lights, camera and environment outside. A part can include texture "texture.png" on a shape or decal. Publish the PNG with permission. A textured import supplies the one surface map automatically, including in drafts. Do not upload another map. Only on explicit request include part: {name:"GolfCart",category:"Vehicles",tags:["golf"]} when sharing. Imports are saved inline with credits. Reusable shaders are parts too (search_parts kind "shader"). Publish a surface as top-level export define Frost shader { ... } (material is a synonym for shader) holding only material properties such as color, roughness, metallicity, opacity, glow, noise and grain, then sphere {\n material Frost\n}. Publish an aurora as export define Borealis aurora {\n intensity .8\n} then sky {\n aurora Borealis\n} with any further sky field on its own line. No GLSL or JavaScript. Import either the same way and write material Alias on any number of shapes or aurora Alias in sky. To print a logo on a part, add decal {\n texture "texture.png"\n position 0 0 1\n size 0.65 0.25\n crop 0 0 1 0.5\n} inside the caller block. Use a transparent PNG. Repeat up to eight decals per surface. Position is the outward direction from local origin, size is local width and height, optional crop is left top width height in fractions of the image.';
const string = { type: "string", minLength: 1, maxLength: 60 };
export const partInput = {
  type: "object",
  description:
    "Opt in to listing one export (a shape, or a shader or aurora definition) as a reusable CC BY 4.0 part. Name must match export define.",
  properties: {
    name: string,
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
const KINDS = ["shape", "shader"];
export const partTools = [
  {
    name: "search_parts",
    description:
      "Find listed ShapeScript parts (reusable shapes, and shaders: materials and auroras) by keyword, category or kind. Returns up to 20 current versions.",
    annotations,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string" },
        kind: {
          type: "string",
          enum: KINDS,
          description: "Only shapes or only shaders. Omit for both.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_part",
    description:
      "Inspect a pinned part or shader (author/slug@1.0), its preview, options and import example.",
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
  path: string;
  version: number;
  name: string;
  category: string;
  tags: string[];
  block: string;
  options: unknown[];
  textureKey?: string;
  /** A shader's subtype. Absent on a shape, and on every record from before. */
  shader?: "material" | "aurora";
};
const visible = ` FROM part_versions p JOIN works w ON w.id=p.work_id JOIN users u ON u.id=w.user_id
WHERE w.kind='shape' AND w.hidden=0 AND w.listed=1 AND u.blocked=0 AND w.part IS NOT NULL
AND p.path=json_extract(w.part,'$.path')`;
export const reference = (p: Part) => p.path + "@" + p.version + ".0";
/** How an alias of the part is written: a shape alone, a shader where it is used. */
const use = (p: Part) =>
  p.shader === "aurora"
    ? "sky {\n aurora " + p.name + "\n}"
    : p.shader
      ? "sphere {\n material " + p.name + "\n}"
      : p.name;
/** The part alone, as it is checked and previewed. An aurora draws no
 *  geometry of its own, so it stands over a small ground. */
export const example = (p: Part) =>
  "export define " +
  p.name +
  " " +
  p.block +
  "\n" +
  use(p) +
  (p.shader === "aurora" ? GROUND : "");
/** A shader's swatch: its size, within what a frame may be, and its time. */
export const SWATCH = {
  material: { width: 256, height: 256, time: 0 },
  aurora: { width: 384, height: 256, time: 3 },
};
const GROUND =
  "\ncube {\n position 0 -.05 0\n size 4 .1 4\n color .1 .12 .16\n}";
/** A shader as a real renderer should draw it for one small picture: a
 *  material on a lit sphere over a floor, an aurora in a starry sky with the
 *  camera tipped up and turned to `azimuth`: where the engine put the aurora
 *  when it evaluated the block (radians from -Z toward +X), never read from
 *  the text. Nothing but the record's own block and these lines, so no file
 *  but its "texture.png". */
export function swatch(
  p: Part,
  shader: "material" | "aurora",
  azimuth = 0,
): string {
  const define = "export define " + p.name + " " + p.block + "\n";
  if (shader === "material")
    return (
      define +
      use(p) +
      "\ncube {\n position 0 -.55 0\n size 3 .1 3\n color .45 .47 .5\n}\nlight {\n color .35\n}\nlight {\n orientation 0 -.15 .2\n color 1 1 1 1\n}\ncamera {\n position 1.05 .6 1.5\n target 0 -.03 0\n fov .24\n}"
    );
  const angle = Number.isFinite(azimuth) ? azimuth : 0;
  return (
    define +
    "sky {\n aurora " +
    p.name +
    "\n stars 1\n duration 12\n}" +
    GROUND +
    "\ncamera {\n position 0 1 0\n target " +
    [10 * Math.sin(angle), 5.5, -10 * Math.cos(angle)]
      // (`|| 0`: a rounded -0 is written as 0.)
      .map((n) => Number(n.toFixed(3)) || 0)
      .join(" ") +
    "\n fov .3\n}"
  );
}
/** How a shader's picture was made, as `get_part` answers it (`previewType`):
 *  drawn by a real renderer, the approximate four views, or none. */
export type PreviewType = "swatch" | "approximate" | "none";
const SAMPLE = {
  material: " sample usage with render_frames or present it.",
  aurora:
    " sample usage with render_frames, with stars 1 and duration 12 each on its own line in sky and a camera aimed slightly up toward the aurora's azimuth (half-turns from -Z toward +X).",
};
/** What `get_part` says of a shader's picture (`preview`), and no more than
 *  is so. `why` is what kept a real one from being drawn. */
export function previewNote(
  shader: "material" | "aurora",
  type: PreviewType,
  why = "",
): string {
  if (type === "swatch")
    return shader === "aurora"
      ? "The picture is one real WebGL frame of this aurora at 3 s over a star field, the camera tipped up and turned to its azimuth. It moves: for other times or your own scene" +
          SAMPLE.aurora
      : "The picture is one real WebGL frame of this material on a lit sphere over a plain floor. For other shapes or lights" +
          SAMPLE.material;
  const because = "no real swatch was drawn (" + why + ")";
  return type === "approximate"
    ? "APPROXIMATE FALLBACK: " +
        because +
        ". The four-view picture shows the material on a sphere without its full shading. For the real look" +
        SAMPLE.material
    : "NO PICTURE: " +
        because +
        ", and the four views draw no sky, so they would show only a ground. Do not describe the look from this answer. To see it" +
        SAMPLE.aurora;
}
function describe(p: Part, id: string) {
  const ref = reference(p);
  return {
    ref,
    ...(p.textureKey ? { textured: true } : {}),
    name: p.name,
    kind: p.shader ? "shader" : "shape",
    ...(p.shader ? { shader: p.shader } : {}),
    category: p.category,
    tags: p.tags,
    author: p.path.split("/")[0],
    license: "CC BY 4.0",
    workId: id,
    usage: 'import "' + ref + '" as ' + p.name + "\n" + use(p),
  };
}
export async function searchParts(db: Database, args: Record<string, unknown>) {
  const query = String(args.query ?? "").trim(),
    category = String(args.category ?? "").trim(),
    kind = String(args.kind ?? "");
  if (kind && !KINDS.includes(kind))
    throw Error('kind is "shape" or "shader". Omit it for both.');
  const rows = await db
    .prepare(
      `SELECT w.id,json_remove(w.part,'$.block','$.options') AS data` +
        visible +
        `
 AND p.version=json_extract(w.part,'$.version')
 AND instr(lower(p.path||' '||w.title||' '||json_extract(w.part,'$.name')||' '||json_extract(w.part,'$.category')||' '||json_extract(w.part,'$.tags')||' '||coalesce(json_extract(w.part,'$.shader'),'')),lower(?))>0
 AND (?='' OR lower(json_extract(w.part,'$.category'))=lower(?))
 AND (?='' OR ?=iif(json_extract(w.part,'$.shader') IS NULL,'shape','shader'))
 ORDER BY w.updated_at DESC,w.id LIMIT 20`,
    )
    .bind(query, category, category, kind, kind)
    .all<{ id: string; data: string }>();
  return rows.results.map((row) => describe(JSON.parse(row.data), row.id));
}
export async function getPart(db: Database, ref: unknown) {
  const match =
    typeof ref === "string" &&
    /^([a-z0-9_]{1,15}\/[a-z0-9-]{1,60})@([1-9]\d{0,4})\.0$/i.exec(ref);
  if (!match)
    throw Error("Use an exact part version, e.g. author/golf-cart@1.0");
  const row = await db
    .prepare("SELECT w.id,p.data" + visible + " AND p.path=? AND p.version=?")
    .bind(match[1], Number(match[2]))
    .first<{ id: string; data: string }>();
  if (!row) throw Error("No available part " + ref);
  const part: Part = JSON.parse(row.data);
  return {
    part,
    info: {
      ...describe(part, row.id),
      options: part.options,
    },
  };
}
export async function resolveParts(
  db: Database,
  source: string,
  limit: number,
) {
  const imports = partDirectives(source).imports;
  if (imports.length > 8)
    throw Error("At most eight imports. Instantiate aliases repeatedly.");
  const parts = new Map<string, string>();
  let image: { key: string; id: string } | undefined;
  let bytes = new TextEncoder().encode(source).length;
  for (const { ref } of imports) {
    let block = parts.get(ref);
    if (!block) {
      const { part, info } = await getPart(db, ref);
      block = part.block;
      if (part.textureKey) {
        if (image && image.key !== part.textureKey)
          throw Error("Only one distinct part texture is supported per scene.");
        image = { key: part.textureKey, id: info.workId };
      }
    }
    bytes += new TextEncoder().encode(block).length;
    if (bytes > limit)
      throw Error("Expanded part source exceeds " + limit + " bytes");
    parts.set(ref, block);
  }
  return { script: linkParts(source, parts), image };
}
export async function preparePart(
  db: Database,
  author: string,
  update: string | undefined,
  source: string,
  input: unknown,
): Promise<Part> {
  const { name, category = "", tags = [] } = (input ?? {}) as Partial<Part>;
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
  const selected = partDirectives(source).exports.filter(
    (e) => e.name === name,
  );
  const block = selected[0]?.block,
    shader = selected[0]?.shader;
  if (!block || selected.length !== 1)
    throw Error("Provide exactly one export define " + name + " block");
  const nodes = parseShapeScript("export define " + name + " " + block);
  const node = nodes[0];
  if (
    nodes.length !== 1 ||
    node?.type !== "define" ||
    partDirectives(block).sceneOnly
  )
    throw Error(
      shader
        ? 'A shader must be self-contained: only its own properties, texture "texture.png" as its one file, and no scene settings.'
        : 'Parts must be self-contained geometry. Use only texture "texture.png" and keep scene settings and other files outside the export.',
    );
  const slug = name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll("_", "-")
    .toLowerCase();
  if (slug.length > 60) throw Error("Part slug exceeds 60 characters");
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
  return {
    path,
    version: (last?.version ?? 0) + 1,
    name,
    category: category.trim(),
    tags: tags.map((t) => t.trim()),
    block,
    ...(shader ? { shader } : {}),
    options: (node.options ?? []).map(({ name, defaultValue }) => ({
      name,
      defaultValue,
    })),
  };
}
