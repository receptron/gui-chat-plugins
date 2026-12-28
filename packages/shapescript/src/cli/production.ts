// Local shot journal. Blobs are content-addressed. A revision becomes
// visible only after every blob is durable and its manifest is complete.
import { reviewSequence } from "./sequence";
import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  readFile,
  realpath,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { CliError, UsageError } from "./args";

type Entry = { file: string; sha256: string; bytes: number };
type Snapshot = {
  revision: number;
  saved: string;
  note: string;
  files: Entry[];
  changed: string[];
};
const folder = ".mulmo3d-production";
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
const revisionName = (n: number) => "revision-" + n + ".json";

// Store portable relative names. Apply this again when reading manifests,
// before any source is opened or any recovery directory is created.
function checked(name: string) {
  if (
    typeof name !== "string" ||
    !/\.(shape|json)$/i.test(name) ||
    name.includes("\\") ||
    name.includes(":") ||
    name
      .split("/")
      .some(
        (p) =>
          !p ||
          p === "." ||
          p === ".." ||
          p.toLowerCase() === folder ||
          p.trimEnd() !== p ||
          p.endsWith("."),
      )
  )
    throw new UsageError(
      "Use a .shape or .json file inside the project: " + name,
    );
  return name;
}
async function regular(file: string) {
  if (!(await lstat(file)).isFile())
    throw new CliError("Expected a regular file: " + file);
  return readFile(file);
}
async function source(root: string, file: string) {
  const full = path.join(root, file);
  if ((await realpath(full)) !== full)
    throw new CliError(
      "Use a direct project path without symbolic links: " + file,
    );
  return regular(full);
}

// Exclusive insertion avoids replacing a concurrent writer's revision.
// A crash before link leaves at most a temporary file or an unused blob.
async function insert(dir: string, name: string, data: Buffer) {
  const tmp = path.join(dir, randomUUID() + ".tmp");
  await writeFile(tmp, data, { flag: "wx", mode: 0o600, flush: true });
  try {
    await link(tmp, path.join(dir, name));
  } finally {
    await rm(tmp, { force: true });
  }
}

async function snapshot(dir: string, revision: number): Promise<Snapshot> {
  const row: Snapshot = JSON.parse(
    (await regular(path.join(dir, revisionName(revision)))).toString(),
  );
  if (
    row?.revision !== revision ||
    !Array.isArray(row.files) ||
    !row.files.length ||
    row.files.some(
      (f) =>
        !f ||
        !checked(f.file) ||
        typeof f.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(f.sha256),
    ) ||
    new Set(row.files.map((f) => f.file)).size !== row.files.length
  )
    throw new CliError("Invalid production revision " + revision);
  return row;
}
async function blob(dir: string, entry: Entry) {
  const data = await regular(path.join(dir, entry.sha256));
  if (data.length !== entry.bytes || hash(data) !== entry.sha256)
    throw new CliError("Damaged snapshot for " + entry.file);
  return data;
}

export async function production(
  argv: readonly string[],
  cwd: string,
): Promise<string> {
  const op = argv[1];
  if (op === "review") return reviewSequence(argv, cwd, checked);
  const save = op === "init" || op === "checkpoint";
  const { values, positionals } = parseArgs({
    args: argv.slice(2),
    allowPositionals: true,
    options: {
      note: { type: "string" },
      out: { type: "string", short: "o" },
      revision: { type: "string" },
    },
  });
  if (
    (!save &&
      ((op !== "resume" && op !== "status") ||
        positionals.length ||
        values.note !== undefined)) ||
    (op === "init" && !positionals.length) ||
    (op === "resume"
      ? !values.out
      : values.out !== undefined || values.revision !== undefined)
  )
    throw new UsageError(
      "production init FILE... | checkpoint [FILE...] [--note TEXT] | status | resume --out NEW_DIR [--revision N]",
    );
  const root = await realpath(cwd);
  const dir = path.join(root, folder);
  let head: Snapshot | undefined;
  if (op !== "init") {
    const info = await lstat(dir).catch((e) => {
      if (missing(e)) throw new CliError("Run production init first");
      throw e;
    });
    if (!info.isDirectory()) throw new CliError("Invalid production directory");
    const latest = (await readdir(dir)).reduce(
      (n, name) =>
        Math.max(n, Number(/^revision-([1-9]\d*)\.json$/.exec(name)?.[1] ?? 0)),
      0,
    );
    if (!Number.isSafeInteger(latest) || !latest)
      throw new CliError("Missing production revisions");
    const requested =
      values.revision === undefined ? latest : Number(values.revision);
    if (!Number.isSafeInteger(requested) || requested < 1 || requested > latest)
      throw new UsageError("Unknown production revision");
    head = await snapshot(dir, requested);
  }
  if (op === "resume" && head && values.out) {
    const out = path.resolve(root, values.out);
    const target = path.join(
      await realpath(path.dirname(out)),
      path.basename(out),
    );
    if (target === dir || target.startsWith(dir + path.sep))
      throw new UsageError("Use a directory outside the journal");
    const data = [];
    for (const entry of head.files)
      data.push({ entry, body: await blob(dir, entry) });
    await mkdir(target, { mode: 0o700 });
    for (const { entry, body } of data) {
      const file = path.join(target, entry.file);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body, { flag: "wx", mode: 0o600 });
    }
    return JSON.stringify({ ...head, out: target });
  }
  const files: Entry[] = [],
    changed: string[] = [],
    absent: string[] = [];
  const tracked = new Map(head?.files.map((f) => [f.file, f.sha256]));
  const names = new Set(tracked.keys());
  for (const arg of positionals)
    names.add(
      checked(
        path.relative(cwd, path.resolve(cwd, arg)).split(path.sep).join("/"),
      ),
    );
  const blobs = new Map<string, Buffer>();
  for (const file of names) {
    const data = await source(root, file).catch((e) => {
      if (missing(e) && op === "status") return null;
      throw e;
    });
    if (data === null) {
      absent.push(file);
      continue;
    }
    const sha256 = hash(data);
    if (tracked.get(file) !== sha256) changed.push(file);
    files.push({ file, sha256, bytes: data.length });
    if (save) blobs.set(sha256, data);
  }
  if (!save)
    return JSON.stringify({ ...head, pending: { changed, missing: absent } });
  if (op === "init") await mkdir(dir, { mode: 0o700 });
  for (const [digest, data] of blobs) {
    const exists = await regular(path.join(dir, digest)).catch((e) => {
      if (missing(e)) return null;
      throw e;
    });
    if (exists) {
      if (!exists.equals(data))
        throw new CliError("Damaged journal blob " + digest);
      continue;
    }
    try {
      await insert(dir, digest, data);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (hash(await regular(path.join(dir, digest))) !== digest)
        throw new CliError("Damaged journal blob " + digest);
    }
  }
  const revision = (head?.revision ?? 0) + 1;
  const record: Snapshot = {
    revision,
    saved: new Date().toISOString(),
    note: values.note ?? "",
    files,
    changed,
  };
  const json = JSON.stringify(record);
  await insert(dir, revisionName(revision), Buffer.from(json));
  return json;
}
