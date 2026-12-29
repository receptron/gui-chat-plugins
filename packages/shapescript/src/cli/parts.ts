// `mulmo3d search` and `mulmo3d fetch`, and the `import "author/part@1.0" as
// Alias` lines of a script: the parts catalog of share.mulmocast.com.
//
// The CLI asks PARTS_URL and its same-origin public texture paths, with no credentials and no
// redirect followed, within a time and a size. A script names an exact
// version only, and what the catalog answers for one never changes, so it is
// kept in a local cache (MULMO3D_CACHE_DIR, or the user's cache directory)
// and asked for once. What comes back, from the network or from the cache, is
// read as data and checked before it is used: a cache is a file somebody else
// may have written. `--offline` asks nothing of the network at all.
//
// A part the catalog marks `terrain` brings a survey with it: a ZIP, asked of
// the same address (`asset=terrain`), read by the engine's own loader and
// kept beside the part's file. The two are one entry of the cache: the part's
// file names the ZIP's length and SHA-256, and neither is used without the
// other. The ZIP's bytes are never printed, and are in nothing that is.

import { createHash, randomBytes } from "node:crypto";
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
import { readTexturePicture } from "../export/compare";
import { crc32 } from "../export/png";
import { MAX_GLB_BYTES } from "../shapescript/glb";
import { generatorInputs, type GeneratorInput } from "../shapescript/generator";
import {
  linkParts,
  namespacePartTextures,
  parseShapeScript,
  partDirectives,
} from "../shapescript/parser";
import { MAX_TEXTURE_BYTES } from "../shapescript/textures";
import type { Survey } from "../shapescript/survey";
import { CliError, UsageError } from "./args";

export const PARTS_URL = "https://share.mulmocast.com/api/mulmo3d/parts";

/** An exact version, as the catalog reads one: `author/slug@3.0`. */
const REF = /^([a-z0-9_]{1,15})\/([a-z0-9-]{1,60})@([1-9]\d{0,4})\.0$/i;
export const isPartRef = (ref: unknown): ref is string =>
  typeof ref === "string" && REF.test(ref);

/** Bound each downloaded definition independently of how many are linked. */
export const MOST_PART_SOURCE_BYTES = 200_000;
/** The most a part's picture is: the servers' surface map. */
export const MOST_TEXTURE_BYTES = 4_000_000;
const MOST_TEXTURE_SIDE = 2048;
const MOST_TEXTURE_PIXELS = 3_000_000;
/** The most that is read of an answer: a list, and one part with its
 *  picture as base64. */
const MOST_SEARCH_BYTES = 1_000_000;
const MOST_PART_BYTES = 8_000_000;
/** The most a part's terrain ZIP is: what the servers take of one. */
export const MOST_TERRAIN_BYTES = MAX_GLB_BYTES;
const MOST_FOUND = 50;
const TIMEOUT_MS = 20_000;
const TEXTURE_HEAD = "data:image/png;base64,";
const RULES = ["scatter", "motion", "behavior", "sound"];
const KINDS = ["shape", "shader", "material", "generator", ...RULES];
const GENERATOR = "generator";

export type Fetch = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, "status" | "headers" | "body">>;

/** A terrain ZIP's bytes as the survey the engine draws: throws for bytes
 *  that are not one. */
export type TerrainLoader = (bytes: Uint8Array) => Survey | Promise<Survey>;

export interface PartsDeps {
  fetch: Fetch;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** In place of the engine's `loadTerrainZip`, which is loaded when a
   *  terrain is first read. */
  terrain?: TerrainLoader;
}

/** The survey in a terrain ZIP, by the engine's loader (or `deps.terrain`).
 *  Throws what the loader throws. */
export async function loadTerrain(
  bytes: Uint8Array,
  deps: Pick<PartsDeps, "terrain">,
): Promise<Survey> {
  if (bytes.length > MOST_TERRAIN_BYTES)
    throw new Error(`it is over ${MOST_TERRAIN_BYTES} bytes`);
  // (A ZIP's first two bytes.)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new Error("it is not a ZIP");
  const load =
    deps.terrain ?? (await import("../shapescript/terrainZip")).loadTerrainZip;
  return load(bytes);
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
  priority?: number;
  textureNames?: string[];
  /** It draws a `terrain`, and its survey (a ZIP) comes with it. */
  terrain?: true;
}

/** A part as fetched and as cached. */
export interface Part extends PartInfo {
  options?: unknown;
  /** A generator's named inputs, read here from its own `option` lines
   *  (never from what the catalog says of them): a `kind` "generator" only. */
  inputs?: GeneratorInput[];
  block: string;
  /** `texture.png`, as a PNG data URL: a textured part only. */
  texture?: string;
  textures?: Record<string, string>;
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
    ...(Array.isArray(given.textureNames) &&
    given.textureNames.every(
      (name) => typeof name === "string" && SLOT.test(name),
    )
      ? { textureNames: given.textureNames as string[] }
      : {}),
    ...(typeof given.priority === "number" &&
    Number.isInteger(given.priority) &&
    given.priority >= 0 &&
    given.priority <= 100
      ? { priority: given.priority }
      : {}),
    ...(given.textured === true ? { textured: true as const } : {}),
    ...(given.terrain === true ? { terrain: true as const } : {}),
  };
}

/** A PNG's bytes from its data URL, its size read from its header. */
const MAX_BUNDLE_PNG = 13_000_000; // A re-encoded 3 MP RGBA map can exceed its original compressed size.
export function pngOf(
  url: string,
  maxBytes = MOST_TEXTURE_BYTES,
): {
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
  if (bytes.length > maxBytes)
    throw new Invalid(`its texture is over ${maxBytes} bytes`);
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

const SLOT = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/;
function mapEntries(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Invalid("invalid part textures");
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length || entries.some(([name]) => !SLOT.test(name)))
    throw new Invalid("invalid part texture names");
  return entries;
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
    Buffer.byteLength(block) > MOST_PART_SOURCE_BYTES
  )
    throw new Invalid("it has no block a script can hold");
  // One block and nothing after it, importing nothing itself: what a script's
  // `import` line is replaced with stays inside its own braces.
  let whole = false;
  let rule: string | undefined;
  try {
    const { imports, exports } = partDirectives(
      `export define ${info.name} ${block}`,
    );
    rule = exports[0]?.rule;
    whole =
      imports.length === 0 &&
      exports.length === 1 &&
      exports[0]?.block === block;
  } catch {
    // Not a block.
  }
  if (!whole) throw new Invalid("its block is not one definition");
  if (rule || RULES.includes(info.kind)) {
    if (rule !== info.kind || info.shader !== undefined)
      throw new Invalid("part kind does not match the exported rule");
    try {
      const [node, more] = parseShapeScript(
        `export define ${info.name} ${block}`,
      );
      if (node?.type !== "define" || node.rule !== rule || more)
        throw Error("expected a single rule");
    } catch (error) {
      throw new Invalid(
        `invalid ${rule}: ${plain(messageOf(error)).slice(0, 300)}`,
      );
    }
  }
  if (info.kind === "material") {
    try {
      const [node, more] = parseShapeScript(
        `export define ${info.name} ${block}`,
      );
      if (
        node?.type !== "define" ||
        node.shader !== "material" ||
        more ||
        (info.shader !== undefined && info.shader !== "material")
      )
        throw new Error("expected a material definition");
    } catch (error) {
      throw new Invalid(
        `invalid material: ${plain(messageOf(error)).slice(0, 300)}`,
      );
    }
  }
  // A generator is what its block says: a block of typed, constant options.
  // (This is what `fetch` tells of it, and what makes its import one.)
  let inputs: GeneratorInput[] | undefined;
  if (info.kind === GENERATOR) {
    try {
      const [node, more] = parseShapeScript(
        `export define ${info.name} generator ${block}`,
      );
      if (node?.type !== "define" || more) throw new Error("not one block");
      inputs = generatorInputs(node);
    } catch (error) {
      throw new Invalid(
        `it is listed as a generator and its block is not one: ${plain(messageOf(error)).slice(0, 300)}`,
      );
    }
  }
  const texture = given.texture;
  let textures: Record<string, string> | undefined;
  if (given.textures !== undefined) {
    if (texture !== undefined || info.terrain)
      throw new Invalid("conflicting part assets");
    textures = Object.create(null) as Record<string, string>;
    let decoded = 0;
    for (const [name, url] of mapEntries(given.textures)) {
      if (typeof url !== "string") throw new Invalid("invalid cached texture");
      const { width, height } = pngOf(url, MAX_BUNDLE_PNG);
      decoded += width * height * 4;
      if (decoded > MAX_TEXTURE_BYTES)
        throw new Invalid("part textures exceed decoded budget");
      textures[name] = url;
    }
  }
  if (
    info.textureNames &&
    (!textures ||
      Object.keys(textures).length !== info.textureNames.length ||
      !info.textureNames.every((name) => Object.hasOwn(textures ?? {}, name)))
  )
    throw new Invalid("incomplete set of named part textures");
  if (info.terrain && (texture !== undefined || info.textured))
    throw new Invalid(
      "it is marked both a terrain part and a textured part: a part publishes one file",
    );
  if (texture !== undefined) {
    if (typeof texture !== "string")
      throw new Invalid("its texture is not a PNG as base64");
    pngOf(texture);
  } else if (info.textured && !textures) {
    // Said to have a picture and holding none: a cached file cut short, or
    // an answer without it. Its shapes would be drawn in their plain colour.
    throw new Invalid("it is textured and has no texture.png");
  }
  return {
    ...info,
    ...(given.options === undefined ? {} : { options: given.options }),
    ...(inputs ? { inputs } : {}),
    block,
    ...(texture === undefined ? {} : { texture, textured: true as const }),
    ...(textures ? { textures, textured: true as const } : {}),
  };
}

// ---------------------------------------------------------------------------
// The network.

/** The catalog's answer to `query`: its status and at most `most` bytes, or a
 *  `CliError` saying why not. */
async function get(
  deps: PartsDeps,
  query: Record<string, string> | string,
  most: number,
  what: string,
  accept: string,
): Promise<{ status: number; bytes: Buffer }> {
  const url =
    typeof query === "string"
      ? new URL(query, PARTS_URL).href
      : `${PARTS_URL}?${new URLSearchParams(query)}`;
  try {
    const response = await deps.fetch(url, {
      method: "GET",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        accept,
        ...(typeof query !== "string" && query.ref && !query.asset
          ? { "X-Mulmo-Texture": "link" }
          : {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { status } = response;
    if (
      typeof query === "string" &&
      status === 200 &&
      response.headers.get("content-type") !== "image/png"
    )
      throw new Error("expected image/png");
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
    return { status, bytes: Buffer.concat(chunks) };
  } catch (error) {
    throw new CliError(
      `cannot reach the parts catalog for ${what}: ${plain(messageOf(error))}`,
    );
  }
}

/** An answer as JSON: undefined for one that is not. */
function jsonOf(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return undefined;
  }
}

/** Refuses an answer that is not a 200, with what the catalog said. */
function refuse(status: number, answer: unknown, what: string): void {
  if (status === 200) return;
  const said = (answer as { error?: unknown } | null | undefined)?.error;
  throw new CliError(
    `the parts catalog has no ${what} (${status})${
      typeof said === "string" ? `: ${plain(said).slice(0, 300)}` : ""
    }`,
  );
}

/** The catalog's answer to `query` as JSON, or a `CliError` saying why not. */
async function ask(
  deps: PartsDeps,
  query: Record<string, string>,
  most: number,
  what: string,
): Promise<unknown> {
  const { status, bytes } = await get(
    deps,
    query,
    most,
    what,
    "application/json",
  );
  const answer = jsonOf(bytes);
  refuse(status, answer, what);
  return answer;
}

/** Resolve only network answers, never links from a script or cached JSON.
 * Bind the exact public View path to the work ID, excluding draft paths. */
async function downloadPart(deps: PartsDeps, ref: string): Promise<Part> {
  const given = await ask(deps, { ref }, MOST_PART_BYTES, ref);
  if (
    !given ||
    typeof given !== "object" ||
    (!("textureLink" in given) && !("textureLinks" in given))
  )
    return partOf(given, ref);
  const record = given as Record<string, unknown>;

  const id = record.workId;
  if (
    record.ref !== ref ||
    record.textured !== true ||
    record.terrain ||
    record.texture !== undefined ||
    typeof id !== "string" ||
    !/^[a-zA-Z0-9]{10}$/.test(id) ||
    record.textures !== undefined ||
    ("textureLink" in record && "textureLinks" in record)
  )
    throw new Invalid("invalid public texture link");
  if ("textureLinks" in record) {
    const textures: Record<string, string> = Object.create(null);
    let decoded = 0;
    for (const [name, entry] of mapEntries(record.textureLinks)) {
      const link = entry as Record<string, unknown> | null;
      if (
        typeof link?.url !== "string" ||
        !/^\/api\/textures\/[a-zA-Z0-9]{10}\/permanent\/[a-f0-9]{32}\.maps\/(?:0|[1-9]\d*)\.png$/.test(
          link.url,
        ) ||
        !link.url.startsWith("/api/textures/" + id + "/permanent/")
      )
        throw new Invalid("invalid public texture link");
      const url = await downloadPicture(
        deps,
        ref,
        link,
        link.url,
        MAX_BUNDLE_PNG,
      );
      const { width, height } = pngOf(url, MAX_BUNDLE_PNG);
      decoded += width * height * 4;
      if (decoded > MAX_TEXTURE_BYTES)
        throw new Invalid("part textures exceed decoded budget");
      textures[name] = url;
    }
    return partOf({ ...record, textures }, ref);
  }
  const link = record.textureLink as Record<string, unknown> | null;
  if (
    typeof link?.url !== "string" ||
    !/^\/api\/textures\/[0-9a-f]{20}000000000000\?token=[0-9a-f]{32}$/.test(
      link.url,
    ) ||
    !link.url.startsWith("/api/textures/" + Buffer.from(id).toString("hex"))
  )
    throw new Invalid("invalid public texture link");
  return partOf(
    {
      ...record,
      texture: await downloadPicture(
        deps,
        ref,
        link,
        link.url,
        MOST_TEXTURE_BYTES,
      ),
    },
    ref,
  );
}

async function downloadPicture(
  deps: PartsDeps,
  ref: string,
  link: Record<string, unknown>,
  url: string,
  maxBytes: number,
) {
  const what = "texture of " + ref;
  const { status, bytes } = await get(deps, url, maxBytes, what, "image/png");
  refuse(status, undefined, what);
  // Check the original top-down RGBA once before writing the portable cache.
  const image = await readTexturePicture(bytes, what, {
    maxBytes,
    maxSide: MOST_TEXTURE_SIDE,
    maxPixels: MOST_TEXTURE_PIXELS,
  }).catch(() => {
    throw new Invalid("invalid texture PNG");
  });
  if (
    image.width !== link.width ||
    image.height !== link.height ||
    crc32(
      new Uint8Array(
        image.data.buffer,
        image.data.byteOffset,
        image.data.byteLength,
      ),
    ) !== link.checksum
  )
    throw new Invalid("published texture does not match its pixels");
  return TEXTURE_HEAD + bytes.toString("base64");
}

/** A terrain part's ZIP, as the catalog gives it. */
async function askTerrain(deps: PartsDeps, ref: string): Promise<Buffer> {
  const what = `terrain of ${ref}`;
  const { status, bytes } = await get(
    deps,
    { ref, asset: "terrain" },
    MOST_TERRAIN_BYTES,
    what,
    "application/zip",
  );
  // (What it says in refusing is short, and JSON.)
  refuse(
    status,
    status === 200 ? undefined : jsonOf(bytes.subarray(0, 4000)),
    what,
  );
  return bytes;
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

/** The file a terrain part's ZIP is cached in: beside the part's. */
export const terrainFile = (file: string): string =>
  file.replace(/\.json$/, ".terrain.zip");

/** What a cached part's file says of the ZIP beside it. */
interface Seal {
  bytes: number;
  sha256: string;
}

const sealOf = (bytes: Uint8Array): Seal => ({
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});

/** A part's survey, with how long its ZIP is and where that is kept. */
export interface PartTerrain {
  survey: Survey;
  bytes: number;
  file?: string;
}

interface Kept {
  part?: Part;
  terrain?: PartTerrain;
  problem?: string;
}

/** The ZIP beside a cached terrain part, where it is the one the part's file
 *  was written with. */
async function readCachedTerrain(
  file: string,
  seal: unknown,
  deps: PartsDeps,
): Promise<{ terrain?: PartTerrain; problem?: string }> {
  const { bytes: length, sha256 } = (seal ?? {}) as Partial<Seal>;
  if (
    typeof length !== "number" ||
    !Number.isInteger(length) ||
    length < 1 ||
    length > MOST_TERRAIN_BYTES ||
    typeof sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(sha256)
  )
    return { problem: "it does not say which terrain ZIP is its own" };
  const zip = terrainFile(file);
  let bytes: Buffer;
  try {
    const found = await lstat(zip);
    if (!found.isFile()) return { problem: "its terrain ZIP is not a file" };
    if (found.size !== length)
      return { problem: "its terrain ZIP is not the one it was cached with" };
    bytes = await readFile(zip);
  } catch (error) {
    return {
      problem:
        (error as { code?: unknown }).code === "ENOENT"
          ? "its terrain ZIP is not cached"
          : messageOf(error),
    };
  }
  const read = sealOf(bytes);
  if (read.bytes !== length || read.sha256 !== sha256)
    return { problem: "its terrain ZIP is not the one it was cached with" };
  try {
    return {
      terrain: {
        survey: await loadTerrain(bytes, deps),
        bytes: length,
        file: zip,
      },
    };
  } catch (error) {
    return {
      problem: `its terrain ZIP cannot be read: ${plain(messageOf(error))}`,
    };
  }
}

/** The cached part (with its terrain, for a part that has one), nothing
 *  where there is none, or the reason (as `problem`) where what is there
 *  cannot be used. */
async function readCached(
  file: string,
  ref: string,
  deps: PartsDeps,
): Promise<Kept> {
  let text: string;
  try {
    const found = await lstat(file);
    if (!found.isFile()) return { problem: "it is not a file" };
    // The portable cache embeds multiple PNGs as base64. The network metadata limit stays unchanged.
    if (found.size > MOST_PART_BYTES + MAX_TEXTURE_BYTES * 2)
      return { problem: "it is too large" };
    text = await readFile(file, "utf8");
  } catch (error) {
    return (error as { code?: unknown }).code === "ENOENT"
      ? {}
      : { problem: messageOf(error) };
  }
  let given: unknown;
  let part: Part;
  try {
    given = JSON.parse(text);
    part = partOf(given, ref);
  } catch (error) {
    return {
      problem: error instanceof Invalid ? error.message : "it is not JSON",
    };
  }
  if (!part.terrain) return { part };
  // A terrain part is its file and its ZIP, or it is not cached.
  const { terrain, problem } = await readCachedTerrain(
    file,
    (given as { terrainZip?: unknown }).terrainZip,
    deps,
  );
  return terrain ? { part, terrain } : { problem: problem ?? "" };
}

/** Writes a part whole or not at all: each file beside its place first, then
 *  renamed, a terrain's ZIP before the part's file that names it. A part's
 *  file left from before with another ZIP's seal is not read as cached. */
async function writeCached(
  file: string,
  part: Part,
  zip?: Uint8Array,
): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tail = `${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const partial = `${file}.${tail}`;
  const zipFile = terrainFile(file);
  const partialZip = `${zipFile}.${tail}`;
  try {
    await writeFile(
      partial,
      `${JSON.stringify(zip ? { ...part, terrainZip: sealOf(zip) } : part)}\n`,
      { flag: "wx" },
    );
    if (zip) {
      await writeFile(partialZip, zip, { flag: "wx" });
      await rename(partialZip, zipFile);
    }
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    await rm(partialZip, { force: true });
    throw error;
  }
}

export interface Fetched {
  part: Part;
  /** A terrain part's survey: never part of what is printed. */
  terrain?: PartTerrain;
  /** Where it is cached, or undefined where the cache could not be written
   *  (`problem` says why). */
  file?: string;
  cached: boolean;
  problem?: string;
}

/** One part by its exact version: from the cache, or else, unless `offline`,
 *  from the catalog and into the cache. A terrain part comes with its
 *  survey, from the same place. */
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
  const kept = await readCached(file, ref, deps);
  if (kept.part)
    return {
      part: kept.part,
      ...(kept.terrain ? { terrain: kept.terrain } : {}),
      file,
      cached: true,
    };
  if (offline)
    throw new CliError(
      kept.problem !== undefined
        ? `--offline: the cached ${ref} cannot be used (${kept.problem}): ${file}`
        : `--offline: ${ref} is not cached. Run mulmo3d fetch "${ref}" with a network first`,
    );
  let part: Part;
  try {
    part = await downloadPart(deps, ref);
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    throw new CliError(
      `the parts catalog's answer for ${ref} cannot be used: ${error.message}`,
    );
  }
  let zip: Buffer | undefined;
  let survey: Survey | undefined;
  if (part.terrain) {
    zip = await askTerrain(deps, ref);
    try {
      survey = await loadTerrain(zip, deps);
    } catch (error) {
      throw new CliError(
        `the parts catalog's terrain for ${ref} cannot be used: ${plain(messageOf(error))}`,
      );
    }
  }
  const terrain = (where?: string): { terrain?: PartTerrain } =>
    zip && survey
      ? {
          terrain: {
            survey,
            bytes: zip.length,
            ...(where === undefined ? {} : { file: terrainFile(where) }),
          },
        }
      : {};
  try {
    await writeCached(file, part, zip);
  } catch (error) {
    return { part, ...terrain(), cached: false, problem: messageOf(error) };
  }
  return { part, ...terrain(file), file, cached: false };
}

// ---------------------------------------------------------------------------
// A script's imports.

export interface Linked {
  /** The script with each import as its part's block. */
  script: string;
  /** The parts it uses, for their credit. */
  parts: { ref: string; author: string; license: string }[];
  /** Distinct pictures in first-use order, named at link time. */
  pictures: { name: string; url: string; width: number; height: number }[];
  /** The one survey its parts draw as `terrain`, and the part it is of. */
  terrain?: { ref: string; survey: Survey };
}

/** The script with its imports resolved, or undefined for one that has
 *  none: nothing is asked of the cache or the network for it. */
export async function linkImports(
  script: string,
  deps: PartsDeps,
  offline: boolean,
  warn: (message: string) => void = () => undefined,
  reservedNames: readonly string[] = [],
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
  const blocks = new Map<string, string>();
  // The refs whose part was read as a generator (`readPart`: listed as one,
  // and its block checked to be one): each stays one under its alias.
  const generators = new Set<string>();
  const parts: Linked["parts"] = [];
  const pictures = new Map<string, Linked["pictures"][number]>();

  // Local pictures retain their names. Number only distinct imported PNGs.
  const reserved = new Set(reservedNames);
  let slot = 1;
  let pixelBytes = 0;
  let terrain: Linked["terrain"];
  for (const { ref } of imports) {
    if (!blocks.has(ref)) {
      const fetched = await fetchPart(ref, deps, offline);
      const { part, problem } = fetched;
      if (problem) warn(`${ref} is not cached: ${problem}`);
      if (fetched.terrain) {
        if (terrain)
          throw new CliError(
            `Only one terrain part is supported per scene: ${terrain.ref} and ${ref} each bring one.`,
          );
        terrain = { ref, survey: fetched.terrain.survey };
      }
      const slots = new Map<string, string>();
      const textures =
        part.textures ??
        (part.texture === undefined ? {} : { "texture.png": part.texture });
      for (const [original, png] of Object.entries(textures)) {
        let picture = pictures.get(png);
        if (!picture) {
          const { width, height } = pngOf(png, MAX_BUNDLE_PNG);
          pixelBytes += width * height * 4;
          if (pixelBytes > MAX_TEXTURE_BYTES)
            throw new CliError(
              `Part textures exceed ${MAX_TEXTURE_BYTES} decoded bytes at ${ref}`,
            );
          let name =
            slot === 1 && !reserved.has("texture.png")
              ? "texture.png"
              : `part-${slot}.png`;
          while (reserved.has(name)) name = `part-${++slot}.png`;
          slot++;
          picture = { name, url: png, width, height };
          pictures.set(png, picture);
        }
        if (original !== picture.name) slots.set(original, picture.name);
      }
      if (terrain && pictures.size)
        throw new CliError(
          "A scene uses a terrain part or textured parts, not both.",
        );
      blocks.set(
        ref,
        slots.size ? namespacePartTextures(part.block, slots) : part.block,
      );
      if (part.inputs) generators.add(ref);
      parts.push({ ref, author: part.author, license: part.license });
    }
  }
  const linked: Linked = {
    script: linkParts(script, blocks, generators),
    parts,
    pictures: [...pictures.values()],
  };
  if (terrain) linked.terrain = terrain;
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
    throw new UsageError(
      `--kind must be one of ${KINDS.join(", ")}. Received "${line.kind}"`,
    );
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
            part.shader && part.shader !== part.kind
              ? `${part.kind} (${part.shader})`
              : part.kind,
            part.category,
            part.tags.join(", "),
            `${part.license}${part.textured ? ", textured" : ""}${part.terrain ? ", terrain" : ""}`,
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
  const { part, terrain, file, cached, problem } = await fetchPart(
    ref,
    deps,
    line.offline,
  );
  if (problem) stderr(`warning: ${ref} is not cached: ${problem}\n`);
  // The picture and the terrain are kept in the cache, not printed.
  const { texture, textures, ...said } = part;
  const summaries = Object.entries(textures ?? {}).map(([name, url]) => {
    const { width, height, bytes } = pngOf(url, MAX_BUNDLE_PNG);
    return [name, { width, height, bytes: bytes.length }] as const;
  });
  const picture = texture === undefined ? undefined : pngOf(texture);
  if (line.json)
    stdout(
      `${JSON.stringify(
        {
          ...said,
          ...(textures ? { textures: Object.fromEntries(summaries) } : {}),
          ...(picture
            ? {
                texture: {
                  width: picture.width,
                  height: picture.height,
                  bytes: picture.bytes.length,
                },
              }
            : {}),
          ...(terrain
            ? {
                terrain: {
                  bytes: terrain.bytes,
                  ...(terrain.file === undefined ? {} : { file: terrain.file }),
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
        `${part.ref}\t${plain(part.name)}\t${plain(part.shader && part.shader !== part.kind ? `${part.kind} (${part.shader})` : part.kind)}`,
        `by ${plain(part.author)}, ${plain(part.license)}`,
        ...summaries.map(([name, m]) => `${name} ${m.width} x ${m.height}`),
        ...(picture
          ? [
              `texture.png ${picture.width} x ${picture.height}: drawn by render, inspect, movie and benchmark`,
            ]
          : []),
        ...(terrain
          ? [
              `terrain.zip ${terrain.bytes} bytes: drawn by check, render, inspect, movie and benchmark`,
            ]
          : []),
        ...(file === undefined
          ? []
          : [`${cached ? "from the cache" : "cached"}: ${file}`]),
        ...(part.inputs
          ? [
              "inputs:",
              ...part.inputs.map(
                (input) =>
                  `  ${input.name}\t${input.type}\t${plain(JSON.stringify(input.default))}`,
              ),
            ]
          : part.options === undefined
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
