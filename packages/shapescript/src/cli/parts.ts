// `mulmo3d search` and `mulmo3d fetch`, and the `import "author/part@1.0" as
// Alias` lines of a script: the parts catalog of share.mulmocast.com.
//
// The one address asked is PARTS_URL, over HTTPS, with no credentials and no
// redirect followed, within a time and a size. A script names an exact
// version only, and what the catalog answers for one never changes, so it is
// kept in a local cache (MULMO3D_CACHE_DIR, or the user's cache directory)
// and asked for once. What comes back, from the network or from the cache, is
// read as data and checked before it is used: a cache is a file somebody else
// may have written. `--offline` asks nothing of the network at all.

import { randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { linkParts, partDirectives } from "../shapescript/parser";
import { CliError, UsageError } from "./args";

export const PARTS_URL = "https://share.mulmocast.com/api/mulmo3d/parts";

/** An exact version, as the catalog reads one: `author/slug@3.0`. */
const REF = /^([a-z0-9_]{1,15})\/([a-z0-9-]{1,60})@([1-9]\d{0,4})\.0$/i;
export const isPartRef = (ref: unknown): ref is string =>
  typeof ref === "string" && REF.test(ref);

/** As the servers have them: imports in a script, and its bytes once every
 *  import is its part's block. */
export const MOST_IMPORTS = 8;
export const MOST_LINKED_BYTES = 200_000;
/** The most a part's picture is: the servers' surface map. */
const MOST_TEXTURE_BYTES = 4_000_000;
const MOST_TEXTURE_SIDE = 2048;
const MOST_TEXTURE_PIXELS = 3_000_000;
/** The most that is read of an answer: a list, and one part with its
 *  picture as base64. */
const MOST_SEARCH_BYTES = 1_000_000;
const MOST_PART_BYTES = 8_000_000;
const MOST_FOUND = 50;
const TIMEOUT_MS = 20_000;
const TEXTURE_HEAD = "data:image/png;base64,";
const KINDS = ["shape", "shader"];

export type Fetch = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, "status" | "headers" | "body">>;

export interface PartsDeps {
  fetch: Fetch;
  env: NodeJS.ProcessEnv;
  cwd: string;
}

/** What a search lists of a part. */
export interface PartInfo {
  ref: string;
  name: string;
  kind: string;
  shader?: string;
  category: string;
  tags: string[];
  author: string;
  license: string;
  workId: string;
  usage: string;
  textured?: true;
}

/** A part as fetched and as cached. */
export interface Part extends PartInfo {
  options?: unknown;
  block: string;
  /** `texture.png`, as a PNG data URL: a textured part only. */
  texture?: string;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Text from elsewhere, safe on a terminal's line. */
const plain = (text: string): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim();

// ---------------------------------------------------------------------------
// Reading an answer: nothing of it is used that is not checked here.

class Invalid extends Error {}

function textOf(value: unknown, what: string, most: number): string {
  if (typeof value !== "string" || value.length > most)
    throw new Invalid(`its ${what} is not text of at most ${most} characters`);
  return value;
}

function infoOf(value: unknown): PartInfo {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Invalid("it is not an object");
  const given = value as Record<string, unknown>;
  const ref = given.ref;
  if (!isPartRef(ref)) throw new Invalid("its ref is not author/slug@1.0");
  const name = textOf(given.name, "name", 60);
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name))
    throw new Invalid("its name is not a name a script can write");
  const tags = given.tags ?? [];
  if (!Array.isArray(tags) || tags.length > 10)
    throw new Invalid("its tags are not a list of at most 10");
  return {
    ref,
    name,
    kind: textOf(given.kind, "kind", 20),
    ...(given.shader === undefined
      ? {}
      : { shader: textOf(given.shader, "shader", 20) }),
    category: textOf(given.category ?? "", "category", 60),
    tags: tags.map((tag) => textOf(tag, "tag", 60)),
    author: textOf(given.author, "author", 15),
    license: textOf(given.license, "license", 60),
    workId: textOf(given.workId ?? "", "workId", 64),
    usage: textOf(given.usage ?? "", "usage", 4000),
    ...(given.textured === true ? { textured: true as const } : {}),
  };
}

/** A PNG's bytes from its data URL, its size read from its header. */
export function pngOf(url: string): {
  bytes: Uint8Array;
  width: number;
  height: number;
} {
  const text = url.slice(TEXTURE_HEAD.length);
  if (
    !url.startsWith(TEXTURE_HEAD) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(text) ||
    text.length % 4 !== 0
  )
    throw new Invalid("its texture is not a PNG as base64");
  const bytes = Buffer.from(text, "base64");
  if (bytes.length > MOST_TEXTURE_BYTES)
    throw new Invalid(`its texture is over ${MOST_TEXTURE_BYTES} bytes`);
  if (
    bytes.length < 33 ||
    bytes.subarray(0, 8).toString("latin1") !== "\x89PNG\r\n\x1a\n" ||
    bytes.subarray(12, 16).toString("latin1") !== "IHDR"
  )
    throw new Invalid("its texture is not a PNG");
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (
    width < 1 ||
    height < 1 ||
    width > MOST_TEXTURE_SIDE ||
    height > MOST_TEXTURE_SIDE ||
    width * height > MOST_TEXTURE_PIXELS
  )
    throw new Invalid(
      `its texture is ${width} x ${height} pixels: the most is ${MOST_TEXTURE_SIDE} a side and ${MOST_TEXTURE_PIXELS} in all`,
    );
  return { bytes, width, height };
}

/** The part an answer or a cached file holds for `ref`. */
function partOf(value: unknown, ref: string): Part {
  const info = infoOf(value);
  if (info.ref !== ref) throw new Invalid(`it is ${plain(info.ref)}`);
  const given = value as Record<string, unknown>;
  const block = given.block;
  if (
    typeof block !== "string" ||
    !block.trim() ||
    Buffer.byteLength(block) > MOST_LINKED_BYTES
  )
    throw new Invalid("it has no block a script can hold");
  // One block and nothing after it, importing nothing itself: what a script's
  // `import` line is replaced with stays inside its own braces.
  let whole = false;
  try {
    const { imports, exports } = partDirectives(
      `export define ${info.name} ${block}`,
    );
    whole =
      imports.length === 0 &&
      exports.length === 1 &&
      exports[0]?.block === block;
  } catch {
    // Not a block.
  }
  if (!whole) throw new Invalid("its block is not one definition");
  const texture = given.texture;
  if (texture !== undefined) {
    if (typeof texture !== "string")
      throw new Invalid("its texture is not a PNG as base64");
    pngOf(texture);
  } else if (info.textured) {
    // Said to have a picture and holding none: a cached file cut short, or
    // an answer without it. Its shapes would be drawn in their plain colour.
    throw new Invalid("it is textured and has no texture.png");
  }
  return {
    ...info,
    ...(given.options === undefined ? {} : { options: given.options }),
    block,
    ...(texture === undefined ? {} : { texture, textured: true as const }),
  };
}

// ---------------------------------------------------------------------------
// The network.

/** The catalog's answer to `query` as JSON, or a `CliError` saying why not. */
async function ask(
  deps: PartsDeps,
  query: Record<string, string>,
  most: number,
  what: string,
): Promise<unknown> {
  const url = `${PARTS_URL}?${new URLSearchParams(query)}`;
  let status: number;
  let text: string;
  try {
    const response = await deps.fetch(url, {
      method: "GET",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    ({ status } = response);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > most) throw new Error(`an answer of over ${most} bytes`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    for (;;) {
      const read = await reader?.read();
      if (!read || read.done) break;
      size += read.value.length;
      if (size > most) {
        await reader?.cancel().catch(() => undefined);
        throw new Error(`an answer of over ${most} bytes`);
      }
      chunks.push(read.value);
    }
    text = Buffer.concat(chunks).toString("utf8");
  } catch (error) {
    throw new CliError(
      `cannot reach the parts catalog for ${what}: ${plain(messageOf(error))}`,
    );
  }
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    answer = undefined;
  }
  if (status !== 200) {
    const said = (answer as { error?: unknown } | null | undefined)?.error;
    throw new CliError(
      `the parts catalog has no ${what} (${status})${
        typeof said === "string" ? `: ${plain(said).slice(0, 300)}` : ""
      }`,
    );
  }
  return answer;
}

// ---------------------------------------------------------------------------
// The cache.

/** Where fetched parts are kept: MULMO3D_CACHE_DIR, or this user's cache. */
export function cacheDirectory(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
  platform: NodeJS.Platform = process.platform,
): string {
  if (env.MULMO3D_CACHE_DIR) return path.resolve(cwd, env.MULMO3D_CACHE_DIR);
  if (platform === "darwin")
    return path.join(homedir(), "Library", "Caches", "mulmo3d");
  if (platform === "win32")
    return path.join(
      env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"),
      "mulmo3d",
      "Cache",
    );
  return path.join(
    env.XDG_CACHE_HOME && path.isAbsolute(env.XDG_CACHE_HOME)
      ? env.XDG_CACHE_HOME
      : path.join(homedir(), ".cache"),
    "mulmo3d",
  );
}

/** The file a part is cached in. Its name is made of the ref's own checked
 *  pieces (letters, digits, `_` and `-`), in lower case, so it is inside the
 *  cache whatever the ref. */
export function cacheFile(directory: string, ref: string): string {
  const match = REF.exec(ref);
  if (!match) throw new CliError(`${plain(ref)} is not author/slug@1.0`);
  const [, author = "", slug = "", version = ""] = match;
  return path.join(
    directory,
    "parts",
    author.toLowerCase(),
    `${slug.toLowerCase()}@${version}.0.json`,
  );
}

/** The cached part, undefined where there is none, or a `CliError`'s reason
 *  (as `problem`) where the file is not one. */
async function readCached(
  file: string,
  ref: string,
): Promise<{ part?: Part; problem?: string }> {
  let text: string;
  try {
    const found = await lstat(file);
    if (!found.isFile()) return { problem: "it is not a file" };
    if (found.size > MOST_PART_BYTES) return { problem: "it is too large" };
    text = await readFile(file, "utf8");
  } catch (error) {
    return (error as { code?: unknown }).code === "ENOENT"
      ? {}
      : { problem: messageOf(error) };
  }
  try {
    return { part: partOf(JSON.parse(text), ref) };
  } catch (error) {
    return {
      problem: error instanceof Invalid ? error.message : "it is not JSON",
    };
  }
}

/** Writes the file whole or not at all: beside it first, then renamed. */
async function writeCached(file: string, part: Part): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(partial, `${JSON.stringify(part)}\n`, { flag: "wx" });
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

export interface Fetched {
  part: Part;
  /** Where it is cached, or undefined where the cache could not be written
   *  (`problem` says why). */
  file?: string;
  cached: boolean;
  problem?: string;
}

/** One part by its exact version: from the cache, or else, unless `offline`,
 *  from the catalog and into the cache. */
export async function fetchPart(
  ref: string,
  deps: PartsDeps,
  offline: boolean,
): Promise<Fetched> {
  if (!isPartRef(ref))
    throw new CliError(
      `"${plain(ref)}" is not an exact part version: write author/slug@1.0`,
    );
  const file = cacheFile(cacheDirectory(deps.env, deps.cwd), ref);
  const kept = await readCached(file, ref);
  if (kept.part) return { part: kept.part, file, cached: true };
  if (offline)
    throw new CliError(
      kept.problem
        ? `--offline: the cached ${ref} cannot be used (${kept.problem}): ${file}`
        : `--offline: ${ref} is not cached. Run mulmo3d fetch "${ref}" with a network first`,
    );
  let part: Part;
  try {
    part = partOf(await ask(deps, { ref }, MOST_PART_BYTES, ref), ref);
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    throw new CliError(
      `the parts catalog's answer for ${ref} cannot be used: ${error.message}`,
    );
  }
  try {
    await writeCached(file, part);
  } catch (error) {
    return { part, cached: false, problem: messageOf(error) };
  }
  return { part, file, cached: false };
}

// ---------------------------------------------------------------------------
// A script's imports.

export interface Linked {
  /** The script with each import as its part's block. */
  script: string;
  /** The parts it uses, for their credit. */
  parts: { ref: string; author: string; license: string }[];
  /** The one picture its parts draw as `texture "texture.png"`. */
  texture?: { url: string; width: number; height: number };
}

/** The script with its imports resolved, or undefined for one that has
 *  none: nothing is asked of the cache or the network for it. */
export async function linkImports(
  script: string,
  deps: PartsDeps,
  offline: boolean,
  warn: (message: string) => void = () => undefined,
): Promise<Linked | undefined> {
  if (!/\bimport\b/.test(script)) return undefined;
  let imports: ReturnType<typeof partDirectives>["imports"];
  try {
    ({ imports } = partDirectives(script));
  } catch {
    // The build says what is wrong with it, with its line.
    return undefined;
  }
  if (!imports.length) return undefined;
  if (imports.length > MOST_IMPORTS)
    throw new CliError(
      `At most ${MOST_IMPORTS} imports. Instantiate aliases repeatedly.`,
    );
  const blocks = new Map<string, string>();
  const parts: Linked["parts"] = [];
  let texture: string | undefined;
  let bytes = Buffer.byteLength(script);
  for (const { ref } of imports) {
    if (!blocks.has(ref)) {
      const { part, problem } = await fetchPart(ref, deps, offline);
      if (problem) warn(`${ref} is not cached: ${problem}`);
      if (part.texture !== undefined) {
        if (texture !== undefined && texture !== part.texture)
          throw new CliError(
            "Only one distinct part texture is supported per scene.",
          );
        ({ texture } = part);
      }
      blocks.set(ref, part.block);
      parts.push({ ref, author: part.author, license: part.license });
    }
    bytes += Buffer.byteLength(blocks.get(ref) ?? "");
    if (bytes > MOST_LINKED_BYTES)
      throw new CliError(
        `Expanded part source exceeds ${MOST_LINKED_BYTES} bytes`,
      );
  }
  const linked: Linked = { script: linkParts(script, blocks), parts };
  if (texture !== undefined) {
    const { width, height } = pngOf(texture);
    linked.texture = { url: texture, width, height };
  }
  return linked;
}

// ---------------------------------------------------------------------------
// The two commands.

export const PARTS_COMMANDS = ["search", "fetch"] as const;
export const isPartsCommand = (
  word: string | undefined,
): word is (typeof PARTS_COMMANDS)[number] =>
  (PARTS_COMMANDS as readonly string[]).includes(word ?? "");

interface PartsLine {
  words: string[];
  json: boolean;
  offline: boolean;
  kind?: string;
  category?: string;
}

function readLine(command: string, rest: readonly string[]): PartsLine {
  const line: PartsLine = { words: [], json: false, offline: false };
  const valued = command === "search" ? ["kind", "category"] : [];
  const seen = new Set<string>();
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (!word.startsWith("-") || word === "-") {
      line.words.push(word);
      continue;
    }
    const [name = "", inline] = word.slice(2).split(/=(.*)/s, 2);
    const flag = name === "json" || name === "offline";
    if (!word.startsWith("--") || !(flag || valued.includes(name)))
      throw new UsageError(
        name === "kind" || name === "category"
          ? `${command} takes no --${name}`
          : `unknown option ${word}`,
      );
    if (seen.has(name)) throw new UsageError(`--${name} is given twice`);
    seen.add(name);
    if (flag) {
      if (inline !== undefined)
        throw new UsageError(`--${name} takes no value`);
      line[name] = true;
      continue;
    }
    const value = inline ?? rest[++i];
    if (value === undefined || value === "")
      throw new UsageError(`--${name} needs a value`);
    line[name as "kind" | "category"] = value;
  }
  return line;
}

async function search(
  line: PartsLine,
  deps: PartsDeps,
  stdout: (text: string) => void,
): Promise<number> {
  const [query = "", extra] = line.words;
  if (extra !== undefined)
    throw new UsageError(
      `search takes one query, in quotes: not "${extra}" too`,
    );
  if (query.length > 200)
    throw new UsageError("a search query is at most 200 characters");
  if (line.kind !== undefined && !KINDS.includes(line.kind))
    throw new UsageError(`--kind is shape or shader, not "${line.kind}"`);
  if ((line.category ?? "").length > 60)
    throw new UsageError("--category is at most 60 characters");
  if (line.offline)
    throw new CliError(
      "--offline: search asks the parts catalog, and nothing was asked",
    );
  const answer = await ask(
    deps,
    {
      query,
      ...(line.kind === undefined ? {} : { kind: line.kind }),
      ...(line.category === undefined ? {} : { category: line.category }),
    },
    MOST_SEARCH_BYTES,
    "search",
  );
  const listed = (answer as { parts?: unknown } | null | undefined)?.parts;
  let parts: PartInfo[];
  try {
    if (!Array.isArray(listed) || listed.length > MOST_FOUND)
      throw new Invalid("it is not a list of parts");
    parts = listed.map(infoOf);
  } catch (error) {
    throw new CliError(
      `the parts catalog's answer cannot be used: ${messageOf(error)}`,
    );
  }
  if (line.json) stdout(`${JSON.stringify({ parts }, null, 2)}\n`);
  else if (!parts.length) stdout("no parts found\n");
  else
    stdout(
      `${parts
        .map((part) =>
          [
            part.ref,
            part.shader ? `${part.kind} (${part.shader})` : part.kind,
            part.category,
            part.tags.join(", "),
            `${part.license}${part.textured ? ", textured" : ""}`,
          ]
            .map(plain)
            .join("\t"),
        )
        .join(
          "\n",
        )}\nUse one: mulmo3d fetch "author/slug@1.0", then the import line it prints.\n`,
    );
  return 0;
}

async function fetchOne(
  line: PartsLine,
  deps: PartsDeps,
  stdout: (text: string) => void,
  stderr: (text: string) => void,
): Promise<number> {
  const [ref, extra] = line.words;
  if (ref === undefined || extra !== undefined)
    throw new UsageError(
      'fetch takes one part: mulmo3d fetch "author/slug@1.0"',
    );
  if (!isPartRef(ref))
    throw new UsageError(
      `"${plain(ref)}" is not an exact part version: write author/slug@1.0`,
    );
  const { part, file, cached, problem } = await fetchPart(
    ref,
    deps,
    line.offline,
  );
  if (problem) stderr(`warning: ${ref} is not cached: ${problem}\n`);
  // The picture is kept in the cache, not printed.
  const { texture, ...said } = part;
  const picture = texture === undefined ? undefined : pngOf(texture);
  if (line.json)
    stdout(
      `${JSON.stringify(
        {
          ...said,
          ...(picture
            ? {
                texture: {
                  width: picture.width,
                  height: picture.height,
                  bytes: picture.bytes.length,
                },
              }
            : {}),
          cached,
          ...(file === undefined ? {} : { file }),
        },
        null,
        2,
      )}\n`,
    );
  else
    stdout(
      `${[
        `${part.ref}\t${plain(part.name)}\t${plain(part.shader ? `${part.kind} (${part.shader})` : part.kind)}`,
        `by ${plain(part.author)}, ${plain(part.license)}`,
        ...(picture
          ? [
              `texture.png ${picture.width} x ${picture.height}: drawn by render, inspect, movie and benchmark`,
            ]
          : []),
        ...(file === undefined
          ? []
          : [`${cached ? "from the cache" : "cached"}: ${file}`]),
        ...(part.options === undefined
          ? []
          : [`options: ${plain(JSON.stringify(part.options))}`]),
        "usage:",
        ...part.usage.split(/\r?\n/).map((each) => `  ${plain(each)}`),
      ].join("\n")}\n`,
    );
  return 0;
}

/** `mulmo3d search …` and `mulmo3d fetch …`: the line with its command
 *  first. Answers the exit code; throws a `UsageError` or a `CliError`. */
export async function runParts(
  argv: readonly string[],
  deps: PartsDeps & {
    stdout: (text: string) => void;
    stderr: (text: string) => void;
  },
): Promise<number> {
  const [command = "", ...rest] = argv;
  const line = readLine(command, rest);
  return command === "search"
    ? search(line, deps, deps.stdout)
    : fetchOne(line, deps, deps.stdout, deps.stderr);
}
