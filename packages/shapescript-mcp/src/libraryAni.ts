// The Avatar Library's Ani: the one a user means by "Ani" where the library is
// searched. A new script may write `vrm "Ani"`, and it is pinned here to the
// latest public version's ref before anything reads it.

import { isAvatarRef } from "./ani";

/** Ani's id in the library of share.mulmocast.com (uploaded by snakajima). An
 *  avatar is told by this id, never by its name. */
export const LIBRARY_ANI_ID = "7ee8fce67a9c0680";

/** How a script names her without a ref. */
export const LIBRARY_ANI_NAME = "Ani";

/** The lexer's tokens, as far as finding `vrm "Ani"` needs them: line
 *  comments, strings, words, hex colours, newlines and any other character.
 *  (A `/*` comment nests, so it is skipped by hand.) */
const TOKEN =
  /\/\/[^\n]*|\/\*|"(?:\\[\s\S]|[^"\\])*"?|[A-Za-z][A-Za-z0-9_]*|#[0-9a-fA-F]*|\n|[^ \t\r]/y;

type Token = { text: string; at: number };

function tokensOf(script: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < script.length) {
    TOKEN.lastIndex = at;
    const text = TOKEN.exec(script)?.[0];
    if (text === undefined) at += 1;
    else if (text === "/*") {
      const end = commentEnd(script, at);
      // (A comment over lines ends the line, as the lexer counts them.)
      if (script.slice(at, end).includes("\n")) tokens.push({ text: "\n", at });
      at = end;
    } else {
      if (!text.startsWith("//")) tokens.push({ text, at });
      at += text.length;
    }
  }
  return tokens;
}

/** Where the block comment opened at `from` ends: the script's end when it is
 *  never closed (the parser then refuses it). */
function commentEnd(script: string, from: number): number {
  const marks = /\/\*|\*\//g;
  marks.lastIndex = from;
  let depth = 0;
  for (let mark = marks.exec(script); mark; mark = marks.exec(script)) {
    depth += mark[0] === "/*" ? 1 : -1;
    if (depth === 0) return marks.lastIndex;
  }
  return script.length;
}

/** Where the script writes the command `vrm "Ani"`: the places of its quoted
 *  names. None when the script gives the word `vrm` a meaning of its own. */
function shorthandsIn(script: string, name = LIBRARY_ANI_NAME): number[] {
  const tokens = tokensOf(script);
  const own = tokens.some(
    ({ text }, index) =>
      text === "vrm" &&
      /^(define|for|option)$/.test(tokens[index - 1]?.text ?? ""),
  );
  if (own) return [];
  return tokens.flatMap(({ text, at }, index) => {
    const word = tokens[index - 1];
    const before = tokens[index - 2]?.text ?? "\n";
    return text === `"${name}"` &&
      word?.text === "vrm" &&
      ["\n", "{", "}"].includes(before)
      ? [at]
      : [];
  });
}

export const writesLibraryAni = (script: string): boolean =>
  shorthandsIn(script).length > 0;

/** The script with every `vrm "Ani"` naming `ref`. Nothing else is touched,
 *  and no line moves. */
export function pinLibraryAni(script: string, ref: string): string {
  return pinAvatar(script, LIBRARY_ANI_NAME, ref);
}

export function pinAvatar(script: string, name: string, ref: string): string {
  const length = name.length + 2;
  const parts: string[] = [];
  let start = 0;
  for (const at of shorthandsIn(script, name)) {
    parts.push(script.slice(start, at), JSON.stringify(ref));
    start = at + length;
  }
  parts.push(script.slice(start));
  return parts.join("");
}

/** The version in a ref of Ani's that an item of the host's answer gives, or
 *  nothing for one that is another avatar's or does not agree with itself. */
function versionOf(item: unknown): { ref: string; version: string[] } | null {
  const { id, ref, version, sha256, visibility } = (item ?? {}) as Record<
    string,
    unknown
  >;
  if (visibility !== "public") return null;
  if (id !== LIBRARY_ANI_ID || typeof ref !== "string" || !isAvatarRef(ref))
    return null;
  const [, owner, number = "", file] = ref.split("/");
  if (
    owner !== LIBRARY_ANI_ID ||
    (version !== undefined && version !== number) ||
    (sha256 !== undefined && `${String(sha256)}.vrm` !== file)
  )
    return null;
  return { ref, version: number.split(".") };
}

/** (Numbers without leading zeros: the longer is the larger.) */
const compare = (one: string[], other: string[]): number => {
  for (const [index, part] of one.entries()) {
    const against = other[index] ?? "";
    if (part !== against)
      return part.length - against.length || (part > against ? 1 : -1);
  }
  return 0;
};

/** The ref of the latest version among what the host answered for Ani's id, or
 *  null when it answered none that can be used. */
export function latestLibraryAni(answered: unknown): string | null {
  const { items } = (answered ?? {}) as { items?: unknown };
  if (!Array.isArray(items)) return null;
  const versions = items.flatMap((item) => versionOf(item) ?? []);
  versions.sort((one, other) => compare(other.version, one.version));
  return versions[0]?.ref ?? null;
}
