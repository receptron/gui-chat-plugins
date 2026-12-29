import { open } from "node:fs/promises";
export async function readBounded(path: string, limit: number, label: string) {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size === 0 || info.size > limit)
      throw Error(
        `Expected a nonempty ${label} file of at most ${limit / 1048576} MiB`,
      );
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
    if (offset !== info.size) throw Error(label + " changed while being read");
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}
