// A signed-in user's own private drafts, read and edited without sending the
// whole script again (DRAFTS.md). Offered only where models are shared and
// people sign in; every tool here is for the draft's owner alone. An edit is
// presented through the same path as `present_shapescript` and is kept as a
// new draft: the one it was made from is never written to, and nothing is
// published.
import {
  listDrafts,
  loadDraft,
  signInMeta,
  signsIn,
  type Member,
} from "@gui-chat-plugin/mcp-site";
import { sharingOf, type Env } from "./site/base";
import type { ToolResult } from "./mcp";

export const DRAFT_SOURCE_TOOL = "get_draft_source";
export const DRAFT_INFO_TOOL = "get_draft_info";
export const LIST_DRAFTS_TOOL = "list_drafts";
export const EDIT_DRAFT_TOOL = "edit_draft";
const NAMES = [
  DRAFT_SOURCE_TOOL,
  DRAFT_INFO_TOOL,
  LIST_DRAFTS_TOOL,
  EDIT_DRAFT_TOOL,
];
export const isDraftTool = (name: string): boolean => NAMES.includes(name);

/** The most drafts one `list_drafts` answers with, and how many unasked. */
export const MOST_DRAFTS_LISTED = 50;
const DRAFTS_LISTED = 20;
/** The most one `get_draft_source` answers with: its `lines`, as JSON in
 *  UTF-8 (so empty lines and escaped characters count for what they take). */
export const MOST_SOURCE_BYTES = 24_000;
/** The most records in those `lines`, however short each is. */
export const MOST_SOURCE_LINES = 500;
/** A longer line comes in pieces of this many UTF-16 units at most, each
 *  saying where in the line it starts (`at`) and whether more follows. */
export const MOST_LINE_CHARS = 2_000;
/** The most lines a search answers with, and its longest query. */
export const MOST_MATCHES = 50;
export const MOST_SEARCH_CHARS = 200;
/** The most replacements in one `edit_draft`, and their text together. */
export const MOST_EDITS = 20;
export const MOST_EDIT_BYTES = 100_000;

const DRAFT_ID = /^[A-Za-z0-9]{12}$/;
const DRAFT_INPUT = {
  type: "string",
  pattern: DRAFT_ID.source,
  description:
    "The 12-character id of one of the signed-in user's own unexpired drafts.",
};
const reads = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: true,
};

type PresentTool = { inputSchema: { properties: object }; _meta?: object };

/**
 * The draft tools as they are listed. `present` is `present_shapescript` as
 * this deployment offers it: `edit_draft` takes the same files and options,
 * and opens the same View.
 */
export const draftTools = (
  present: PresentTool | undefined,
  store: boolean,
) => {
  const {
    title: _title,
    script: _script,
    draft: _draft,
    ...files
  } = (present?.inputSchema.properties ?? {}) as Record<string, unknown>;
  return [
    {
      name: LIST_DRAFTS_TOOL,
      title: "List your private drafts",
      description: `Lists the signed-in user's own unexpired private drafts, newest first: id, title and expiry only, never a script. At most ${MOST_DRAFTS_LISTED}.`,
      inputSchema: {
        type: "object",
        properties: {
          limit: {
            type: "integer",
            minimum: 1,
            maximum: MOST_DRAFTS_LISTED,
            description: `How many to list (default ${DRAFTS_LISTED}).`,
          },
        },
        additionalProperties: false,
      },
      annotations: reads,
    },
    {
      name: DRAFT_INFO_TOOL,
      title: "Read about a private draft",
      description:
        "Says what one of the user's own drafts is without its text: title, expiry, playbackUrl, line and byte counts, and whether it needs files that a draft does not keep.",
      inputSchema: {
        type: "object",
        properties: { draft: DRAFT_INPUT },
        required: ["draft"],
        additionalProperties: false,
      },
      annotations: reads,
    },
    {
      name: DRAFT_SOURCE_TOOL,
      title: "Read a private draft's source",
      description: `Reads the text of one of the user's own drafts as it was written (the original authoring source, with its imports; the kept script where no separate source exists). Lines are numbered from 1 and \`from\`/\`to\` are inclusive. With \`search\` only the lines containing that exact text are returned. Nothing is dropped: a line over ${MOST_LINE_CHARS} characters comes as several records of the same \`line\`, each with \`at\` (where its text starts in the line) and \`more: true\` while the line goes on; joined in order they are the line exactly. At most ${MOST_SOURCE_LINES} records and ${MOST_SOURCE_BYTES} bytes per call: when \`truncated\`, call again with \`from: next\` and, when \`nextAt\` is given, \`at: nextAt\`. Read before ${EDIT_DRAFT_TOOL}, which replaces exact text of this source.`,
      inputSchema: {
        type: "object",
        properties: {
          draft: DRAFT_INPUT,
          from: {
            type: "integer",
            minimum: 1,
            description: "First line, from 1 (default 1).",
          },
          to: {
            type: "integer",
            minimum: 1,
            description: "Last line, inclusive (default the last).",
          },
          at: {
            type: "integer",
            minimum: 0,
            description:
              "Where in line `from` to start (default 0): the `nextAt` of the answer before, to go on with a long line.",
          },
          search: {
            type: "string",
            maxLength: MOST_SEARCH_CHARS,
            description:
              "Exact, case-sensitive text: only lines containing it are returned.",
          },
        },
        required: ["draft"],
        additionalProperties: false,
      },
      annotations: reads,
    },
    {
      name: EDIT_DRAFT_TOOL,
      title: "Edit a private draft",
      description: `Changes one of the user's own drafts by exact text replacement in its authoring source (see ${DRAFT_SOURCE_TOOL}), then builds and shows the result exactly as present_shapescript does and keeps it as a NEW private draft with its own \`draft\` id and \`playbackUrl\`. The original draft is never changed. Each \`old\` must be non-empty and occur exactly once in the text as it stands after the edits before it; any empty, missing or ambiguous \`old\` refuses the whole call and nothing is kept. At most ${MOST_EDITS} edits and ${MOST_EDIT_BYTES} bytes of edit text. Nothing is published. Files a draft does not keep (textures, pictures, an uploaded model) and \`yomi\` speech must be sent again with this call, as for present_shapescript.`,
      inputSchema: {
        type: "object",
        properties: {
          ...files,
          ...(store
            ? {
                model_id: {
                  type: "string",
                  pattern: "^[a-f0-9]{32}$",
                  description:
                    "ID from upload_model for model.glb or terrain ZIP",
                },
                texture_id: {
                  type: "string",
                  pattern: "^[a-f0-9]{32}$",
                  description:
                    "ID from upload_texture. Do not also send textureImage or texture.png bytes.",
                },
              }
            : {}),
          draft: DRAFT_INPUT,
          edits: {
            type: "array",
            minItems: 1,
            maxItems: MOST_EDITS,
            description:
              "Applied in order, each to the result of the one before.",
            items: {
              type: "object",
              properties: {
                old: {
                  type: "string",
                  minLength: 1,
                  description:
                    "Exact text to replace: it must occur exactly once. Include enough of its surroundings to be unique.",
                },
                new: {
                  type: "string",
                  description: "What replaces it (empty deletes it).",
                },
              },
              required: ["old", "new"],
              additionalProperties: false,
            },
          },
          title: {
            type: "string",
            description: "A new title. Defaults to the draft's own.",
          },
        },
        required: ["draft", "edits"],
        additionalProperties: false,
      },
      // (A new draft is kept: not called reading. The same edit of the same
      // draft on the same day is the same new draft.)
      annotations: { ...reads, readOnlyHint: false },
      ...(present?._meta ? { _meta: present._meta } : {}),
    },
  ];
};

const text = (
  words: string,
  more: Omit<ToolResult, "content"> = {},
): ToolResult => ({ content: [{ type: "text", text: words }], ...more });
const failed = (words: string): ToolResult => text(words, { isError: true });
const answered = (result: Record<string, unknown>): ToolResult =>
  text(JSON.stringify(result), { structuredContent: result });
const bytesOf = (words: string): number =>
  new TextEncoder().encode(words).length;
const isoOf = (seconds: number): string =>
  new Date(seconds * 1000).toISOString();

/** One answer for every draft that is not the caller's to read: which of
 *  missing, expired or somebody else's it is, is not said. */
const NO_DRAFT =
  "No such draft: it was not found among this user's unexpired drafts. Use list_drafts, or present the title and script again.";

/** A whole number from 1 in what was given; null for anything else. */
const lineOf = (given: unknown): number | null =>
  typeof given === "number" && Number.isInteger(given) && given >= 1
    ? given
    : null;

function source(
  args: Record<string, unknown>,
  id: string,
  title: string,
  authored: string,
  of: "source" | "script",
): ToolResult {
  const lines = authored.split("\n");
  const total = lines.length;
  const from = args.from === undefined ? 1 : lineOf(args.from);
  const to = args.to === undefined ? total : lineOf(args.to);
  if (from === null || to === null || from > to)
    return failed(
      "`from` and `to` are line numbers from 1, inclusive, with from ≤ to.",
    );
  if (from > total)
    return failed(`The draft has ${total} lines: \`from\` is past its end.`);
  const { search } = args;
  if (
    search !== undefined &&
    (typeof search !== "string" ||
      !search ||
      search.length > MOST_SEARCH_CHARS ||
      search.includes("\n"))
  )
    return failed(
      `\`search\` is non-empty text of one line, at most ${MOST_SEARCH_CHARS} characters.`,
    );
  const first = lines[from - 1] ?? "";
  const start = args.at === undefined ? 0 : args.at;
  if (
    typeof start !== "number" ||
    !Number.isInteger(start) ||
    start < 0 ||
    (start > 0 && (start >= first.length || splitsPair(first, start)))
  )
    return failed(
      `\`at\` is where a piece of line \`from\` starts: 0, or the \`nextAt\` of the answer before (line ${from} has ${first.length} characters).`,
    );
  const last = Math.min(to, total);
  const out: SourceRecord[] = [];
  // (The two brackets; each record is counted with its comma.)
  let bytes = 2;
  let next: { line: number; at: number } | undefined;
  let matches = 0;
  for (let line = from; line <= last && next === undefined; line++) {
    const whole = lines[line - 1] ?? "";
    if (search !== undefined) {
      if (!whole.includes(search)) continue;
      if (matches >= MOST_MATCHES) {
        next = { line, at: 0 };
        break;
      }
      matches++;
    }
    let at = line === from ? start : 0;
    do {
      const end = pieceEnd(whole, at);
      const more = end < whole.length;
      const record: SourceRecord = {
        line,
        text: whole.slice(at, end),
        ...(at > 0 || more ? { at } : {}),
        ...(more ? { more: true as const } : {}),
      };
      const size = bytesOf(JSON.stringify(record)) + 1;
      // (Always one record at least, so that a call from `next` goes on.)
      if (
        out.length > 0 &&
        (out.length >= MOST_SOURCE_LINES || bytes + size > MOST_SOURCE_BYTES)
      ) {
        next = { line, at };
        break;
      }
      bytes += size;
      out.push(record);
      at = end;
    } while (at < whole.length);
  }
  // (Stopped inside a line: that line is the last read and the next to read.)
  const inside = next !== undefined && next.at > 0;
  return answered({
    draft: id,
    title,
    of,
    totalLines: total,
    from,
    ...(start > 0 ? { at: start } : {}),
    to: next === undefined ? last : inside ? next.line : next.line - 1,
    ...(search !== undefined ? { search } : {}),
    lines: out,
    truncated: next !== undefined,
    ...(next !== undefined ? { next: next.line } : {}),
    ...(next !== undefined && inside ? { nextAt: next.at } : {}),
  });
}

/** One line, or one piece of a line too long for one record: `at` is where
 *  the piece starts in its line (UTF-16 units, as a string is indexed), and
 *  `more` says the line goes on after it. */
type SourceRecord = { line: number; text: string; at?: number; more?: true };

/** Whether a piece starting at `at` would begin with the second half of a
 *  character outside the basic plane. */
const splitsPair = (whole: string, at: number): boolean =>
  (whole.charCodeAt(at) & 0xfc00) === 0xdc00 &&
  (whole.charCodeAt(at - 1) & 0xfc00) === 0xd800;

/** Where the piece of `whole` from `at` ends: never between the two halves
 *  of one character, so that every piece is whole UTF-8 by itself. */
function pieceEnd(whole: string, at: number): number {
  const end = Math.min(at + MOST_LINE_CHARS, whole.length);
  return end < whole.length && splitsPair(whole, end) ? end - 1 : end;
}

/** How often `part` is in `whole`, counting ones that overlap: 0, 1 or 2. */
function occurs(whole: string, part: string): { n: number; at: number } {
  const at = whole.indexOf(part);
  if (at < 0) return { n: 0, at };
  return { n: whole.indexOf(part, at + 1) < 0 ? 1 : 2, at };
}

/** The text after every edit, or why none was made. Nothing is kept here. */
export function applyEdits(
  authored: string,
  edits: unknown,
  mostBytes: number,
): { ok: true; text: string } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false as const, why });
  if (!Array.isArray(edits) || edits.length === 0)
    return no("`edits` is a non-empty array of { old, new }.");
  if (edits.length > MOST_EDITS)
    return no(`at most ${MOST_EDITS} edits in one call.`);
  let size = 0;
  for (const [index, edit] of edits.entries()) {
    const one = edit as { old?: unknown; new?: unknown } | null;
    if (
      !one ||
      typeof one !== "object" ||
      typeof one.old !== "string" ||
      typeof one.new !== "string"
    )
      return no(`edit ${index + 1}: \`old\` and \`new\` are strings.`);
    if (one.old === "") return no(`edit ${index + 1}: \`old\` is empty.`);
    if (one.old === one.new)
      return no(`edit ${index + 1}: \`old\` and \`new\` are the same.`);
    size += bytesOf(one.old) + bytesOf(one.new);
    if (size > MOST_EDIT_BYTES)
      return no(`the edits are more than ${MOST_EDIT_BYTES} bytes together.`);
  }
  let now = authored;
  for (const [index, edit] of (
    edits as { old: string; new: string }[]
  ).entries()) {
    const { n, at } = occurs(now, edit.old);
    if (n === 0)
      return no(
        `edit ${index + 1}: \`old\` was not found (it must match exactly, spaces and line ends included). Read the lines with ${DRAFT_SOURCE_TOOL}.`,
      );
    if (n > 1)
      return no(
        `edit ${index + 1}: \`old\` occurs more than once. Include more of its surroundings so that it is unique.`,
      );
    // (Cut and joined by hand: nothing in `new` is read as a pattern.)
    now = now.slice(0, at) + edit.new + now.slice(at + edit.old.length);
  }
  if (now === authored) return no("the edits change nothing.");
  if (!now.trim()) return no("the edits leave an empty script.");
  if (bytesOf(now) > mostBytes)
    return no(`the edited script is longer than ${mostBytes} bytes.`);
  return { ok: true, text: now };
}

/** What the server lends an edit: its own way of showing a model. */
export type DraftHost = {
  mostScriptBytes: number;
  /** `present_shapescript`, called as a host calls it. */
  present: (args: Record<string, unknown>) => Promise<ToolResult>;
};

/**
 * Answers a call to one of the draft tools; undefined for any other tool, and
 * where drafts are not kept (a server with no site answers as it always did).
 */
export async function draftCall(
  name: string,
  args: Record<string, unknown>,
  { env, request, user }: { env: Env; request: Request; user: Member | null },
  host: DraftHost,
): Promise<ToolResult | undefined> {
  if (!isDraftTool(name)) return undefined;
  const sharing = sharingOf(env);
  if (!sharing || !signsIn(env)) return undefined;
  if (!user)
    return text("Sign in to Mulmo3D to read or edit your private drafts.", {
      isError: true,
      _meta: signInMeta(
        request,
        sharing.site,
        "Sign in to Mulmo3D with X to use your drafts",
      ),
    });
  if (user.blocked) return failed("Account blocked.");
  const { db, kind, site } = sharing;

  if (name === LIST_DRAFTS_TOOL) {
    const limit = args.limit === undefined ? DRAFTS_LISTED : lineOf(args.limit);
    if (limit === null || limit > MOST_DRAFTS_LISTED)
      return failed(`\`limit\` is from 1 to ${MOST_DRAFTS_LISTED}.`);
    const found = await listDrafts(db, user, kind, limit + 1);
    return answered({
      drafts: found.slice(0, limit).map((one) => ({
        draft: one.id,
        title: one.title,
        expiresAt: isoOf(one.expires),
      })),
      truncated: found.length > limit,
    });
  }

  const id = typeof args.draft === "string" ? args.draft.trim() : "";
  if (!DRAFT_ID.test(id))
    return failed("`draft` is a 12-character draft id (see list_drafts).");
  const loaded = await loadDraft(db, user, kind, id);
  if (typeof loaded === "string") return failed(NO_DRAFT);
  // What was written, where it is kept apart from what is run (imports not
  // yet linked, an avatar not yet pinned); otherwise the script itself.
  const of = loaded.source === undefined ? "script" : "source";
  const authored = loaded.source ?? loaded.script;

  if (name === DRAFT_SOURCE_TOOL)
    return source(args, id, loaded.title, authored, of);

  if (name === DRAFT_INFO_TOOL) {
    const [listed] = await listDrafts(db, user, kind, 1, id);
    if (!listed) return failed(NO_DRAFT);
    const origin = (site.origin ?? new URL(request.url).origin).replace(
      /\/+$/,
      "",
    );
    return answered({
      draft: id,
      title: loaded.title,
      expiresAt: isoOf(listed.expires),
      playbackUrl: `${origin}/movie/open/${id}`,
      of,
      lines: authored.split("\n").length,
      bytes: bytesOf(authored),
      imports: /^\s*import\s+"/m.test(authored),
      // The draft keeps text only: what it draws from files has to be sent
      // again with a call that shows or edits it.
      needsTexture:
        loaded.script.includes("texture.png") ||
        /\b(?:texture|normalMap|metalnessMap|roughnessMap|displacementMap)\s+"[^"]+"/.test(
          loaded.script,
        ),
      note: "A draft keeps its title and text only. Private files (textures, pictures, an uploaded model) and yomi speech input are not kept: send them again when presenting or editing it.",
    });
  }

  // edit_draft.
  if (args.script !== undefined)
    return failed(
      `${EDIT_DRAFT_TOOL} takes \`edits\`, not \`script\`. To send a whole script use present_shapescript.`,
    );
  if (args.title !== undefined && typeof args.title !== "string")
    return failed("`title` is a string.");
  const edited = applyEdits(authored, args.edits, host.mostScriptBytes);
  if (!edited.ok)
    return failed(
      `Nothing was changed and no draft was kept: ${edited.why} Draft ${id} is as it was.`,
    );
  const {
    draft: _draft,
    edits: _edits,
    title: _title,
    script: _script,
    ...rest
  } = args;
  const title =
    typeof args.title === "string" && args.title.trim()
      ? args.title
      : loaded.title;
  // The same way in as a script a host sends whole: imports linked, avatars
  // pinned, files checked, built, drawn and kept — or refused there.
  const shown = await host.present({ ...rest, title, script: edited.text });
  if (shown.isError)
    return {
      ...shown,
      content: [
        {
          type: "text",
          text: `The edit was not kept: the edited script was refused, as below. Draft ${id} is as it was.`,
        },
        ...shown.content,
      ],
    };
  const kept = shown.structuredContent?.draft;
  if (
    typeof kept !== "string" ||
    !DRAFT_ID.test(kept) ||
    typeof shown.structuredContent?.playbackUrl !== "string"
  )
    return failed(
      `The edit was not kept: the edited script builds, but the new draft could not be saved just now. Draft ${id} is as it was. Try again.`,
    );
  if (kept === id)
    return failed(`Nothing was changed: the edits change nothing in ${id}.`);
  return {
    ...shown,
    content: [
      {
        type: "text",
        text: `Edited draft ${id} into NEW private draft ${kept}: use ${kept} from now on. Draft ${id} was not changed and is still kept until it expires. Nothing was published.`,
      },
      ...shown.content,
    ],
    structuredContent: {
      ...shown.structuredContent,
      draft: kept,
      editedFrom: id,
      edits: (args.edits as unknown[]).length,
    },
  };
}
