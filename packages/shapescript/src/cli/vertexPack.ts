// Local CLI transport only. Keep the on-disk and inflated byte limits
// independent so a small gzip cannot expand into an unbounded pose array.
import { open, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync, gunzipSync } from "node:zlib";
import { UsageError } from "./args";
import { createVertexCache, MAX_VERTEX_CACHE_BYTES } from "./vertexCache";

const gzipName = /\.gz$/i;
async function readBounded(path: string) {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size === 0 || info.size > MAX_VERTEX_CACHE_BYTES)
      throw Error("Expected a nonempty vertex cache file of at most 20 MiB");
    // Read one sentinel byte beyond the original file to detect growth.
    const data = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(
        data,
        offset,
        data.length - offset,
        offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size)
      throw Error("Vertex cache changed while being read");
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}

export async function readVertexCache(file: string): Promise<string> {
  let bytes: Uint8Array = await readBounded(file);
  if (gzipName.test(file)) {
    try {
      bytes = gunzipSync(bytes, { maxOutputLength: MAX_VERTEX_CACHE_BYTES });
    } catch {
      throw Error("Invalid gzip vertex cache or inflated data exceeds 20 MiB");
    }
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

function argumentsOf(argv: readonly string[]) {
  try {
    return parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: {
        output: { type: "string", short: "o", multiple: true },
        json: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(
      error instanceof Error ? error.message : "Invalid vertex-pack arguments",
    );
  }
}
export async function vertexPack(
  argv: readonly string[],
  cwd: string,
): Promise<string> {
  const { values, positionals } = argumentsOf(argv);
  const [source] = positionals;
  const output = values.output?.[0];
  if (
    !source ||
    positionals.length !== 1 ||
    !output ||
    values.output?.length !== 1 ||
    !gzipName.test(output)
  )
    throw new UsageError("vertex-pack take.json -o take.json.gz [--json]");
  const text = await readVertexCache(resolve(cwd, source));
  const cache = createVertexCache(text);
  const { geometry } = cache.mesh;
  const metadata = {
    file: output,
    sourceBytes: Buffer.byteLength(text),
    duration: cache.duration,
    vertices: geometry.getAttribute("position").count,
    triangles: (geometry.index?.count ?? 0) / 3,
  };
  cache.dispose();
  const data = gzipSync(text);
  if (data.length > MAX_VERTEX_CACHE_BYTES)
    throw Error("Packed vertex cache exceeds 20 MiB");
  await writeFile(resolve(cwd, output), data, { flag: "wx" });
  return values.json
    ? JSON.stringify({ ...metadata, bytes: data.length }, null, 2) + "\n"
    : output +
        " · " +
        metadata.sourceBytes +
        " bytes to " +
        data.length +
        " bytes\n";
}
