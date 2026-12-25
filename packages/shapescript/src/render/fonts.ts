// Opt-in faces for `text { font "Noto Sans JP" … }` in the viewer still
// (`renderShapeScriptStill`'s `loadFonts`). The engine draws a named face only
// when it is handed the glyphs (`astToThreeJS`'s `fonts`); without them the
// text is the built-in Latin outlines and a warning.
//
// The pages are the ones the MCP server reads (`shapescript-mcp/src/fonts.ts`,
// the same four families, weights and page tables), but nothing here knows
// where they are: the caller gives a reader, and it is asked for a FILE NAME of
// one fixed form, never a URL or a path. So no request leaves this module, and
// a script cannot name what is read. `fontDirectoryReader` is the reader for a
// directory on this machine.
//
// SERVER-ONLY with the rest of `./render` (the directory reader is Node's).

import { readFile } from "node:fs/promises";
import path from "node:path";
import { unzlibSync } from "three/examples/jsm/libs/fflate.module.js";
import { isRecord } from "../core/contract";
import type { Glyph } from "../shapescript/text";

/** Faces as `astToThreeJS` takes them: by family, with " 700" after a bold
 *  one, then by character. */
export type FontFaces = Record<string, Record<string, Glyph>>;

/** Reads one page by its file name (`notosansjp-700-96.bin`): the bytes as
 *  stored, zlib-compressed JSON. */
export type FontPageReader = (file: string) => Promise<Uint8Array>;

/** What `renderShapeScriptStill` is given: the faces a script needs. */
export type FontLoader = (script: string) => Promise<FontFaces>;

/** The only names a reader is ever asked for. */
export const FONT_PAGE_FILE = /^[a-z]+-(?:400|700)-\d{1,3}\.bin$/;
/** As the MCP server refuses: a scene that spans more is not a title. */
export const MAX_FONT_PAGES = 48;
/** A page as stored. The largest shipped is well under this. */
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const MAX_FACES = 8;
const MAX_OUTLINE = 65536;

const FAMILIES = [
  "Great Vibes",
  "Noto Sans JP",
  "Noto Serif JP",
  "Zen Maru Gothic",
] as const;

/** Whether a family has a page (512 code units each). The tables are those of
 *  `shapescript-mcp/src/fonts.ts`: change them together. */
function hasPage(family: string, page: number): boolean {
  if (family === "greatvibes")
    return [
      0, 1, 2, 7, 14, 15, 16, 17, 18, 19, 22, 83, 85, 123, 124, 125,
    ].includes(page);
  if (family === "zenmarugothic")
    return (
      [0, 1, 2, 15, 16, 17, 18, 19, 24, 25, 124, 125, 127].includes(page) ||
      (page >= 39 && page <= 79)
    );
  return (
    [0, 1, 2, 124, 125, 127].includes(page) ||
    (page >= 15 && page <= 79 && page !== 22)
  );
}

interface PageJob {
  /** The family as a script names it. */
  name: string;
  /** The face's key in `FontFaces`. */
  face: string;
  page: number;
  file: string;
}

/** Whether a script may draw `name` in bold: a `weight` statement anywhere
 *  (`weight 700` on its own line, for any family), or 700 right after the
 *  family on its line (`font "Noto Serif JP" 700`, for that family). The rule
 *  is the one in `shapescript-mcp/src/fonts.ts`: change them together. */
function asksBold(script: string, name: string): boolean {
  if (/\bweight\b/.test(script)) return true;
  for (const match of script.matchAll(/"([^"\n]*)"[ \t]+700(?![\w.])/g))
    if (match[1] === name) return true;
  return false;
}

function pageJobs(script: string): PageJob[] {
  if (!/\bfont\b/.test(script)) return [];
  const pages = new Set([0]);
  for (const match of script.matchAll(/"([^"\n]*)"/g))
    for (const c of match[1] ?? "") pages.add(c.charCodeAt(0) >> 9);
  const jobs: PageJob[] = [];
  for (const name of FAMILIES) {
    if (!script.includes(`"${name}"`)) continue;
    const family = name.toLowerCase().replaceAll(" ", "");
    const weights =
      family.startsWith("noto") && asksBold(script, name) ? [400, 700] : [400];
    for (const weight of weights)
      for (const page of pages)
        if (hasPage(family, page))
          jobs.push({
            name,
            face: name + (weight === 700 ? " 700" : ""),
            page,
            file: `${family}-${weight}-${page}.bin`,
          });
  }
  return jobs;
}

/** The page files a script's lettering needs, by name: what to have in the
 *  directory before rendering it offline. Empty for a script with no `font`
 *  of a known family. */
export function fontFilesFor(script: string): string[] {
  return pageJobs(script).map((job) => job.file);
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * The faces `script` names, with the glyphs it uses, read through `read`.
 *
 * Nothing is read for a script with no `font`. Throws when a page cannot be
 * read or is not a page, naming the family and the file.
 */
export async function loadFontFaces(
  script: string,
  read: FontPageReader,
): Promise<FontFaces> {
  const faces: FontFaces = Object.create(null) as FontFaces;
  const jobs = pageJobs(script);
  if (jobs.length > MAX_FONT_PAGES)
    throw new Error("Too many font pages in this scene");
  for (const job of jobs)
    faces[job.face] ??= Object.create(null) as Record<string, Glyph>;
  const one = async (job: PageJob): Promise<void> => {
    let table: unknown;
    try {
      const stored = await read(job.file);
      if (!(stored instanceof Uint8Array))
        throw new Error("the reader did not answer with bytes");
      if (stored.byteLength > MAX_PAGE_BYTES)
        throw new Error("the page is too large");
      table = JSON.parse(new TextDecoder().decode(unzlibSync(stored)));
    } catch (error) {
      throw new Error(
        `Cannot load font "${job.name}" (${job.file}): ${messageOf(error)}`,
        { cause: error },
      );
    }
    if (!isRecord(table))
      throw new Error(
        `Cannot load font "${job.name}" (${job.file}): not a page`,
      );
    const face = faces[job.face];
    if (!face) return;
    for (const char of Object.keys(table)) {
      // All of ASCII, as a counter or a formatted number may draw it, and of
      // the rest what the script holds.
      const ascii = job.page === 0 && char.charCodeAt(0) < 128;
      if (!ascii && !script.includes(char)) continue;
      const glyph = glyphOf(char, table[char]);
      if (glyph) face[char] = glyph;
    }
  };
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let job = queue.pop(); job; job = queue.pop()) await one(job);
    }),
  );
  return faces;
}

/** One glyph as the engine reads it, or null for what is not one. */
function glyphOf(char: string, value: unknown): Glyph | null {
  if ([...char].length !== 1 || !isRecord(value)) return null;
  const { ha, o } = value;
  if (typeof ha !== "number" || !Number.isFinite(ha)) return null;
  if (o === undefined) return { ha };
  if (typeof o !== "string" || o.length >= MAX_OUTLINE) return null;
  if (!/^[mlqbz 0-9.eE+-]*$/.test(o)) return null;
  return { ha, o };
}

/**
 * What a `FontLoader` answered, as faces safe to build with and to hand to the
 * page: plain data, copied, on objects with no prototype. Throws on anything
 * that is not faces, since a loader is the caller's code and its answer goes
 * into the page's request.
 */
export function checkedFontFaces(value: unknown): FontFaces {
  if (!isRecord(value)) throw new Error("the font loader gave no faces");
  const names = Object.keys(value);
  if (names.length > MAX_FACES)
    throw new Error("the font loader gave too many faces");
  const faces: FontFaces = Object.create(null) as FontFaces;
  for (const name of names) {
    const table = value[name];
    if (!isRecord(table))
      throw new Error(`the font loader's face "${name}" is not glyphs`);
    const face = Object.create(null) as Record<string, Glyph>;
    for (const char of Object.keys(table)) {
      const glyph = glyphOf(char, table[char]);
      if (!glyph)
        throw new Error(
          `the font loader's face "${name}" has a glyph that is not one`,
        );
      face[char] = glyph;
    }
    faces[name] = face;
  }
  return faces;
}

/**
 * A reader of pages kept in one directory on this machine, as
 * `share-site/worker/public/fonts/v1` keeps them. It opens only a file of the
 * pages' own form directly in that directory, whatever it is asked for.
 */
export function fontDirectoryReader(directory: string): FontPageReader {
  const root = path.resolve(directory);
  return async (file) => {
    if (!FONT_PAGE_FILE.test(file))
      throw new Error(`not a font page: ${JSON.stringify(file)}`);
    try {
      return new Uint8Array(await readFile(path.join(root, file)));
    } catch {
      throw new Error(`not found in ${root}`);
    }
  };
}

/** The loader for `renderShapeScriptStill`'s `loadFonts`, over the pages in a
 *  local directory. */
export function fontDirectoryLoader(directory: string): FontLoader {
  const read = fontDirectoryReader(directory);
  return (script) => loadFontFaces(script, read);
}
