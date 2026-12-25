# Private drafts over MCP (Phase 1)

A draft is what `present_shapescript` keeps for a signed-in user: a title, the script that runs
and, where it differs, the source as it was written (imports not yet linked, `vrm "Ani"` not yet
pinned). It is kept two days in the site's `drafts` table and is its owner's alone. These four
tools let an assistant read and change one without sending the whole script again. They are in
`src/drafts.ts`; `src/mcp.ts` only lists them and hands them their calls.

They are offered only where models are shared and people sign in (`McpEnv.site`, a database and
an X app). A server that keeps nothing lists none of them and answers a call to one as to any
unknown tool, as before. Each declares `oauth2` only.

- `list_drafts({ limit? })` — `limit` is 1–50, default 20. Answers
  `drafts: [{ draft, title, expiresAt }]`, newest first, and `truncated`.
- `get_draft_info({ draft })` — answers the title, `expiresAt`, `playbackUrl`, `of`, `lines`,
  `bytes`, `imports` and `needsTexture`.
- `get_draft_source({ draft, from?, to?, at?, search? })` — answers
  `lines: [{ line, text, at?, more? }]`, `totalLines`, `truncated`, `next` and `nextAt`.
- `edit_draft({ draft, edits: [{ old, new }], title? })`, with the files `present_shapescript`
  takes — answers what `present_shapescript` answers, for a **new** draft, plus `editedFrom`.

## Who may ask

Only the draft's owner, signed in through the host, with an account that is not set aside, while
the draft is unexpired. Anything else — another account's draft, an expired or unknown id — gets
one and the same answer, which does not say which it was, and nothing of the draft. Nobody signed
in is asked to sign in. No tool here returns an uploaded file, a signed address or another user's
work; `list_drafts` and `get_draft_info` return no script text at all.

## Reading

`get_draft_source` reads the authoring source (`of: "source"`), or the kept script where the two
are the same (`of: "script"`). Lines are numbered from 1; `from` and `to` are both inclusive.
`search` is exact, case-sensitive text of one line: only the lines that contain it come back, at
most 50 lines.

Nothing is dropped. A line of up to 2,000 characters is one record, `{ line, text }`. A longer
one comes as several records with the same `line`, each at most 2,000 characters: `at` is where
its text starts in the line and `more: true` says the line goes on. Their texts joined in order
are the line exactly, and the lines joined with `\n` are the source exactly. `at` counts UTF-16
units, as a JavaScript string is indexed; a piece never ends between the two halves of one
character, so each is whole UTF-8.

One call answers at most 500 records and 24,000 bytes of `lines` (as JSON in UTF-8, so empty
lines and escaped characters count for what they take; always at least one record). When
`truncated`, call again with `from: next` and the same `to` and `search`, and with `at: nextAt`
when `nextAt` is given: the call stopped inside line `next`, which is then also `to`. `at` must
be 0 or such a `nextAt`; anything past the line's end or inside a character is refused.

"Newest first" is by when a draft is kept until: the table has no other date, and a draft shown
again on its day is new again.

## Editing

`edit_draft` replaces exact text in the authoring source, in order, each edit applied to what the
one before left. The whole call is refused, and nothing is kept, when

- `edits` is empty, has more than 20 entries, or more than 100,000 bytes of `old` and `new` together;
- an `old` is empty, equal to its `new`, not found, or found more than once;
- the edits together change nothing, leave nothing, or make a script over `MOST_SCRIPT_BYTES`;
- `script` is sent (that is `present_shapescript`'s).

Matching is exact, by code unit: nothing is normalized, so a full-width `：` is not a `:`, and
line ends and spaces count. The limits are in UTF-8 bytes, not characters (Japanese is three bytes
a character). A call carries only its edits: `test/test_site.ts` changes four places of a 44 KB
source in Japanese with under 1 KB sent, and checks the kept source byte for byte.

The edited text then goes in exactly where a script sent to `present_shapescript` goes: imports
are linked, `vrm "Ani"` is pinned, files are read and checked, the model is built, drawn and kept.
So the answer has the new `draft` id, its `playbackUrl`, the picture and the View, and whatever
presenting refuses (a script that does not build, a missing `texture.png`, a camera refusal) is
refused here too, with the first draft named as unchanged. If the script builds but the new draft
cannot be saved, the call fails and no View or link is returned.

The draft edited is never written to: the result is another row with its own id, and the original
stays until it expires. Nothing is published; only `share_shapescript` publishes, and it is not
called.

## Limits of this phase

- A draft keeps text only. Private textures, pictures and an uploaded model must be sent again
  with `edit_draft` (`textures`, `textureImage`, `texture_id`, `model_id`), as when reopening a
  draft; `get_draft_info.needsTexture` says when `texture.png` is drawn.
- Synthesized `yomi` speech lives in the kept script, not in the source. An edit starts from the
  source, so the new draft has the speech only if `yomi` is sent again.
- An edit of a draft that pinned `vrm "Ani"` pins it again, to the library's version at that time.
- There is no delete, rename-in-place or diff, and no listing date other than the expiry.
- Each edit makes a draft; the site's daily tidy removes them after two days. There is no
  per-user cap on drafts beyond that.
