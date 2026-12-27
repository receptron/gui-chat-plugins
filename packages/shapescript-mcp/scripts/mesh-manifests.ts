// Offline metadata backfill. Read a Wrangler JSON export on stdin, write
// reviewable SQL to stdout. No network, database connection or publication.
import { readFileSync } from "node:fs";
import { parseShapeScript } from "@gui-chat-plugin/shapescript";
import { meshMetadata, lodMetadata } from "../src/parts";

const [{ results }] = JSON.parse(readFileSync(0, "utf8"));
const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
for (const row of results) {
  const part = JSON.parse(row.data);
  if (
    part.lod ||
    part.shader ||
    part.inputs ||
    part.terrain ||
    part.options?.length
  )
    continue;
  const nodes = parseShapeScript(
    "export define " + part.name + " " + part.block,
  );
  const node = nodes[0];
  if (nodes.length !== 1 || node?.type !== "define" || node.options?.length)
    continue;
  const names = new Set<string>(
    part.maps?.map((map: { name: string }) => map.name) ??
      (part.textureKey ? ["texture.png"] : []),
  );
  const lod =
    meshMetadata(part.block, node.body) ??
    lodMetadata(part.block, names, node.body);
  if (!lod || !Number.isSafeInteger(row.version)) continue;
  // Version and owner work are immutable. Never replace an existing manifest.
  console.log(
    "UPDATE part_versions SET data=json_set(data,'$.lod',json(" +
      quote(JSON.stringify(lod)) +
      ")) WHERE path=" +
      quote(row.path) +
      " AND version=" +
      row.version +
      " AND work_id=" +
      quote(row.work_id) +
      " AND json_extract(data,'$.lod') IS NULL;",
  );
}
