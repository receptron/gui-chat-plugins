import type { Database } from "@gui-chat-plugin/mcp-site";
import {
  partDirectives,
  linkParts,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";

export const partHelp =
  'Use search_parts and get_part for reusable shapes. Write import "author/golf-cart@1.0" as Cart on its own line before Cart { ... }. Always pin an exact returned version. For part authors use export define GolfCart { ... } and instantiate it in the showcase. Put all options, helper definitions and imports inside the export. Keep lights, camera and environment outside. A part can include texture "texture.png" on a shape or decal. Publish the PNG with permission. A textured import supplies the one surface map automatically, including in drafts. Do not upload another map. Only on explicit request include part: {name:"GolfCart",category:"Vehicles",tags:["golf"]} when sharing. Imports are saved inline with credits. To print a logo on a part, add decal {\n texture "texture.png"\n position 0 0 1\n size 0.65 0.25\n crop 0 0 1 0.5\n} inside the caller block. Use a transparent PNG. Repeat up to eight decals per surface. Position is the outward direction from local origin, size is local width and height, optional crop is left top width height in fractions of the image.';
const string = { type: "string", minLength: 1, maxLength: 60 };
export const partInput = {
  type: "object",
  description:
    "Opt in to listing one export as a reusable CC BY 4.0 part. Name must match export define.",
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
export const partTools = [
  {
    name: "search_parts",
    description:
      "Find listed ShapeScript parts by keyword or category. Returns up to 20 current versions.",
    annotations,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, category: { type: "string" } },
      additionalProperties: false,
    },
  },
  {
    name: "get_part",
    description:
      "Inspect a pinned part (author/slug@1.0), its preview, options and import example.",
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
};
const visible = ` FROM part_versions p JOIN works w ON w.id=p.work_id JOIN users u ON u.id=w.user_id
WHERE w.kind='shape' AND w.hidden=0 AND w.listed=1 AND u.blocked=0 AND w.part IS NOT NULL
AND p.path=json_extract(w.part,'$.path')`;
export const reference = (p: Part) => p.path + "@" + p.version + ".0";
export const example = (p: Part) =>
  "export define " + p.name + " " + p.block + "\n" + p.name;
function describe(p: Part, id: string) {
  const ref = reference(p);
  return {
    ref,
    ...(p.textureKey ? { textured: true } : {}),
    name: p.name,
    category: p.category,
    tags: p.tags,
    author: p.path.split("/")[0],
    license: "CC BY 4.0",
    workId: id,
    usage: 'import "' + ref + '" as ' + p.name + "\n" + p.name,
  };
}
export async function searchParts(db: Database, args: Record<string, unknown>) {
  const query = String(args.query ?? "").trim(),
    category = String(args.category ?? "").trim();
  const rows = await db
    .prepare(
      `SELECT w.id,json_remove(w.part,'$.block','$.options') AS data` +
        visible +
        `
 AND p.version=json_extract(w.part,'$.version')
 AND instr(lower(p.path||' '||w.title||' '||json_extract(w.part,'$.name')||' '||json_extract(w.part,'$.category')||' '||json_extract(w.part,'$.tags')),lower(?))>0
 AND (?='' OR lower(json_extract(w.part,'$.category'))=lower(?))
 ORDER BY w.updated_at DESC,w.id LIMIT 20`,
    )
    .bind(query, category, category)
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
  return { part, info: { ...describe(part, row.id), options: part.options } };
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
  const block = selected[0]?.block;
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
      'Parts must be self-contained geometry. Use only texture "texture.png" and keep scene settings and other files outside the export.',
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
    options: (node.options ?? []).map(({ name, defaultValue }) => ({
      name,
      defaultValue,
    })),
  };
}
