import { readFileSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

import { cellsWithStats } from "./cells.mjs";
export { cells, cellsWithStats } from "./cells.mjs";
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [, , src, out, stride = "3", size = "1", palette] = process.argv;
  if (!src || !out?.endsWith(".json.gz") || process.argv.length > 7)
    throw Error(
      "Usage: node plume-cells.mjs FILE.plm NEW.json.gz [stride] [size] [palette-JSON]",
    );
  if (statSync(src).size > 16 + 300 * 64 ** 3)
    throw Error("Oversized PLM1 file");
  const { mesh, active, retained } = cellsWithStats(
    readFileSync(src),
    Number(stride),
    {
      size: Number(size),
      palette: palette === undefined ? undefined : JSON.parse(palette),
    },
  );
  if (retained < active)
    console.error(
      "Retaining",
      retained,
      "of",
      active,
      "blocks by peak density",
    );
  const text = JSON.stringify(mesh);
  if (Buffer.byteLength(text) > 20 * 1024 ** 2)
    throw Error("Cache exceeds 20 MiB. Increase stride.");
  writeFileSync(out, gzipSync(text), { flag: "wx" });
}
