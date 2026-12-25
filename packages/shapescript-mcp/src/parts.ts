import type { Database } from "@gui-chat-plugin/mcp-site";
import {
  partDirectives,
  linkParts,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";

export const partHelp =
  'Use search_parts and get_part for reusable shapes. Write import "author/golf-cart@1.0" as Cart on its own line before Cart { ... }. Always pin an exact returned version. For part authors use export define GolfCart { ... } and instantiate it in the showcase. Put all options, helper definitions and imports inside the export. Keep lights, camera and environment outside. A part can include texture "texture.png" on a shape or decal. Publish the PNG with permission. A textured import supplies the one surface map automatically, including in drafts. Do not upload another map. Only on explicit request include part: {name:"GolfCart",category:"Vehicles",tags:["golf"]} when sharing. Imports are saved inline with credits. Reusable shaders are parts too (search_parts kind "shader"). Publish a surface as top-level export define Frost shader { ... } (material is a synonym for shader) holding only material properties such as color, roughness, metallicity, opacity, glow, noise and grain, then sphere {\n material Frost\n}. Publish an aurora as export define Borealis aurora {\n intensity .8\n} then sky {\n aurora Borealis\n} with any further sky field on its own line. No GLSL or JavaScript. Import either the same way and write material Alias on any number of shapes or aurora Alias in sky. Particles, water and clouds are published the same way, each as a typed block of its own holding only the lines of that block: export define Spray particles glow {\n count 80\n} then particles Spray {\n position 0 1 0\n}, export define Surf water {\n amplitude .04\n} then water Surf {\n}, export define Mist clouds {\n type cumulus\n} then clouds Mist {\n}. Import one and write particles Alias { ... }, water Alias { ... } or clouds Alias { ... }: a line inside overrides the same line of the definition, and an empty block takes it as published. To print a logo on a part, add decal {\n texture "texture.png"\n position 0 0 1\n size 0.65 0.25\n crop 0 0 1 0.5\n} inside the caller block. Use a transparent PNG. Repeat up to eight decals per surface. Position is the outward direction from local origin, size is local width and height, optional crop is left top width height in fractions of the image.';
const string = { type: "string", minLength: 1, maxLength: 60 };
export const partInput = {
  type: "object",
  description:
    "Opt in to listing one export (a shape, or a shader, aurora, particles, water or clouds definition) as a reusable CC BY 4.0 part. Name must match export define.",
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
      'Find listed Mulmo3D parts (reusable shapes, and shaders: materials, auroras, particles, water and clouds) by keyword, category or kind. Returns up to 20 current versions. A shader\'s subtype is a keyword: query "water" with kind "shader".',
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
      "Inspect a pinned part or shader (author/slug@1.0): its options and import example, and a shader's definition as text. No picture is drawn.",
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
  shader?: Shader;
};
/** The subtypes whose definition is a block of its own keyword, used by that
 *  keyword again: `particles Spray { … }`, `water Surf { … }`. */
const EFFECTS = ["particles", "water", "clouds"] as const;
type Effect = (typeof EFFECTS)[number];
export type Shader = "material" | "aurora" | Effect;
const isEffect = (shader: unknown): shader is Effect =>
  EFFECTS.includes(shader as Effect);
const visible = ` FROM part_versions p JOIN works w ON w.id=p.work_id JOIN users u ON u.id=w.user_id
WHERE w.kind='shape' AND w.hidden=0 AND w.listed=1 AND u.blocked=0 AND w.part IS NOT NULL
AND p.path=json_extract(w.part,'$.path')`;
export const reference = (p: Part) => p.path + "@" + p.version + ".0";
/** How an alias of the part is written: a shape alone, a shader where it is used. */
const use = (p: Part, placed = true) =>
  p.shader === "aurora"
    ? "sky {\n aurora " + p.name + "\n}"
    : p.shader === "particles" && placed
      ? "particles " + p.name + " {\n position 0 1 0\n}"
      : isEffect(p.shader)
        ? p.shader + " " + p.name + " {\n}"
        : p.shader
          ? "sphere {\n material " + p.name + "\n}"
          : p.name;
/** The part alone, as it is checked. An aurora draws no geometry of its
 *  own, and particles, water and clouds none that is measured, so each
 *  stands over a small ground. An effect is used with an empty block, as
 *  published: a line here would take the place of the definition's own, and
 *  a wrong `position` in it would go unchecked. */
export const example = (p: Part) =>
  "export define " +
  p.name +
  " " +
  p.block +
  "\n" +
  use(p, false) +
  (p.shader === "aurora" || isEffect(p.shader) ? GROUND : "");
const GROUND =
  "\ncube {\n position 0 -.05 0\n size 4 .1 4\n color .1 .12 .16\n}";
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
    throw new PartError('kind is "shape" or "shader". Omit it for both.', 400);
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
    throw new PartError(
      "Use an exact part version, e.g. author/golf-cart@1.0",
      400,
    );
  const row = await db
    .prepare("SELECT w.id,p.data" + visible + " AND p.path=? AND p.version=?")
    .bind(match[1], Number(match[2]))
    .first<{ id: string; data: string }>();
  if (!row) throw new PartError("No available part " + ref, 404);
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
const SELF_CONTAINED =
  'A shader must be self-contained: only its own properties, texture "texture.png" as its one file, and no scene settings.';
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
    // (As the engine names it: one that knows more subtypes than this
    // server says so here, and is not published as something else.)
    shader: string | undefined = selected[0]?.shader;
  if (!block || selected.length !== 1)
    throw Error("Provide exactly one export define " + name + " block");
  if (
    shader &&
    shader !== "material" &&
    shader !== "aurora" &&
    !isEffect(shader)
  )
    throw Error("This server does not publish a " + shader + " definition.");
  const effect = isEffect(shader);
  // (The engine's own reading of what is inside the block's braces: the
  // keyword that opens it is not a scene setting there.)
  if (effect && selected[0]?.unsafe)
    throw Error(
      "A " +
        shader +
        ' definition must be self-contained: only the lines of its own block, texture "texture.png" as its one file, and no scene settings, imports or other definitions.',
    );
  const nodes = parseShapeScript("export define " + name + " " + block);
  const node = nodes[0];
  if (
    nodes.length !== 1 ||
    node?.type !== "define" ||
    (!effect && partDirectives(block).sceneOnly)
  )
    throw Error(
      shader
        ? SELF_CONTAINED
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
    ...(shader ? { shader: shader as Shader } : {}),
    options: (node.options ?? []).map(({ name, defaultValue }) => ({
      name,
      defaultValue,
    })),
  };
}
