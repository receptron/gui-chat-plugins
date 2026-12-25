# Diagnostics for large scripts

What a build says to the model that wrote the script, kept short enough to act on. The code is
`src/shapescript/diagnostics.ts` (pure: no three.js, no DOM) and `src/core/diagnose.ts`; the tests
are `test/test_diagnostics.ts`. `shapescript-mcp` uses the same functions for `check_shapescript`
and the tools that build as it does.

## Warnings by kind

Two warnings are of one **kind** when they are the same sentence but for their numbers, their
names in quotes and their line (`warningKind`). Two hundred `animate` blocks that are each a little
off their formulas are one kind.

**While a script is converted** (`WarningLog`, behind `Converter.warn`):

- a warning said again word for word is kept once, as before;
- a kind is kept `MAX_WARNINGS_PER_KIND` (20) times, and 200 warnings are kept in all, as before;
- the rest are counted, not dropped unseen: `sceneInfoOf(model).omittedWarnings` is
  `{ like, count }[]`, `like` being the first warning of the kind. It is absent when every warning
  was kept, so a script that says few is answered exactly as it was.

One kind can therefore no longer use up the list before a warning of another kind (a texture not
drawn, a limb out of reach) is said. `sceneInfoOf(model).warnings` stays a list of whole sentences:
code that reads it (a viewer, a filter on a camera's warnings) needs no change.

**What is said to a model** (`describeWarnings(warnings, { omitted, budget })`, used for the
`Not rendered:` line of `presentShapeScript`, `renderShapeScript` and the MCP tools):

- a kind said once or twice is said word for word;
- a kind said `WARNING_GROUP_FROM` (3) times or more is said once, as its first warning, followed by
  `[×N like this, at lines 1, 7, 13, 19, 25 and 15 more]`: the count (kept or not) and the first
  `MAX_GROUP_PLACES` (5) lines. A kind that names no line gives its names in quotes instead
  (`for "a.png", "b.png"`);
- the sentences come to `WARNING_BUDGET` (4000) characters at most. Over it, every sentence is cut
  to an even share (never under 160 characters) before any kind is left out; kinds that still do not
  fit are counted in a last sentence (`… and 50 more warnings of 50 kinds not listed`).

`groupWarnings(warnings, omitted)` gives the same groups as data: `message`, `messages`, `count`,
`lines`, `names`, `morePlaces`.

## Motions off their formulas, as data

An `animate` with `motion` formulas goes evenly between the times its formulas are read at. Where
that is more than 0.5% of the formula's span from the formula, halfway between two readings, it
says so in `warnings`, as before. Twenty of those sentences are kept, so the one that matters (a
wing read only where it is level, after twenty turns that are a hair off) could be the twenty-first.

`sceneInfoOf(model).motionWarnings` is the same finding as data, taken from the numbers before a
sentence is made, deduplicated or capped. Absent for a script with none. One `MotionWarning` for
each `animate` line and property:

| Field        | What it is                                                                       |
| ------------ | -------------------------------------------------------------------------------- |
| `line`       | The line of the `animate` (0 in a tree not parsed from source)                   |
| `property`   | `position`, `orientation` or `size`                                              |
| `count`      | How many times it was found there (a loop, a block used again)                   |
| `steps`      | The steps the worst of them was read in                                          |
| `maxError`   | How far the worst is from its formula, halfway between two readings              |
| `span`       | How far that formula takes the block in all                                      |
| `severity`   | `warning` from 5% of the span (`MOTION_WARNING_FROM`), `info` under it           |
| `suggestion` | What to change                                                                   |
| `message`    | One sentence: the line, the property, the count, the worst error, the suggestion |

- The worst is the one furthest off as a share of its span; its `steps`, `maxError` and `span` are
  kept together.
- They are sorted most serious first (share of the span, then count, then line), and
  `MAX_MOTION_WARNINGS` (32) are given. While a script is converted
  `MAX_MOTION_WARNING_PLACES` (256) are held: past that, the least serious gives its place to one
  more serious, so a serious one late in a script is not lost.
- The suggestion is more `steps` for a move or a turn meant to be smooth. Where nearly all of the
  worst step's change is in one half of it, the formula may switch or reset there (a flip, a wrap,
  a move while hidden), and `key` lines with `ease hold` are suggested first. It is a guess from
  three readings and is worded as one: nothing says the formula jumps.
- `warnings` and `omittedWarnings` are unchanged, so the sentences are still there.
  `isMotionWarning(message)` tells them from the rest: code that shows `motionWarnings` filters
  `warnings` with it, and only when `motionWarnings` is present.

## Budgets: usage beside limits

`sceneInfoOf(model).usage` (`ShapeScriptUsage`) is `{ used, limit }` for each budget of a build:

| Field              | Counts                                                   | Limit                    |
| ------------------ | -------------------------------------------------------- | ------------------------ |
| `objects`          | objects put in the scene                                 | `maxNodes`               |
| `vertices`         | vertices built and kept (operands of a boolean refunded) | `maxVertices`            |
| `drawnVertices`    | vertices drawn, repeats of a shared shape counted again  | `maxDrawnVertices`       |
| `poseFormulaReads` | times `motion` formulas were read                        | `MAX_POSE_FORMULA_READS` |
| `ikSolves`         | times `ik` limbs were solved                             | `MAX_IK_SOLVES`          |
| `swayWork`         | steps `sway`s took                                       | `MAX_SWAY_WORK`          |
| `skinWork`         | steps `skinned` shapes took                              | `MAX_SKIN_WORK`          |
| `durationMs`       | milliseconds the build took                              | `maxDurationMs`          |
| `warnings`         | warnings kept                                            | 200                      |

- `presentShapeScript` returns it as `jsonData.usage`.
- `describeUsage(usage)` is the sentence in a tool's message, and says only the budgets used by
  half (`USAGE_SAID_FROM`) or more, as in "Budgets used: 36846 of 65536 `motion` formula reads
  (56%)." A model well within every limit is told nothing. Build time is left out unless asked for
  (`{ duration: true }`): it differs from run to run.
- `durationMs.used` is the only value here that two builds of one script differ in. A test that
  compares the whole info of two builds leaves it out, and nothing else, with `withoutElapsed`
  (`test/sceneInfoParity.ts`).
- A build refused by a limit (`LIMIT_EXCEEDED`) carries the budgets as they stood in
  `error.usage`, and the sentence follows its message.

## Where a failure is

`ShapeScriptDiagnostic.line` and `.column` (1-based) were set for parse errors only. They are now
set wherever one of these can tell (`locateFailure`), in this order:

1. the error's own `line` and `column` (a parse error);
2. the first line the message names (`` `animate` (line 12) has … ``);
3. the line of the innermost statement that was being converted and has one (the converter notes
   it on the error: `failureOf(error).line`);
4. for `Undefined variable: x` and `Unknown function: x`, the first use of the name in the source
   outside comments, with the column of the name.

A line found by 2 or 3 has no column of its own: `column` is then where that line's statement
begins (its first character that is not a space). The message is never changed.
`diagnosticOf(cause, otherwise, script)` builds the whole diagnostic.

## The other statements that fail

A build stops at the first failure. `furtherFailures(script, cause)` then builds the script again
without the statement that failed, and again without the next, and returns the failures it finds:
`presentShapeScript` puts them in `error.related` and lists them under the message, each with its
place, so three mistakes are corrected from one answer.

It says nothing more wherever what it would say could be the first failure's doing:

- a parse error (the parser stops at the first), a limit (budgets are of the whole model), or a
  failure of no one statement (a model's motion, its stage);
- the statement left out is a `define` or a `physics`, which later statements read;
- a later failure quotes a name that a statement left out gives.

It finds `MAX_FURTHER_FAILURES` (3) at most, within `FURTHER_FAILURES_MS` (1500 ms) in all, and is
not tried when the first failure took longer than that.

## Limitations

- Only one parse error is reported: collecting more needs recovery in the parser.
- `furtherFailures` is used by `presentShapeScript` only. The MCP server does not build a failed
  script again (its builds load fonts, models and stand-ins, and failing may have taken the time
  there was): its diagnostics get the place and the budgets, not `related`.
- Many statements (a plain `cube`, a transform) carry no line in the tree. A failure in one is
  placed by an enclosing block that has a line, or by rule 4, or not at all.
- Rule 4 is a search: where a name is used more than once it gives the first use, which need not
  be the one that failed.
- With a statement left out, what later statements draw at random (`rnd`) differs: a failure that
  depends on it may be missed, or be another.
- A kind is told from a sentence's text. Two warnings that differ in a word (`at 1 s` and
  `between 1 s and 2 s`) are two kinds, and warnings counted but not kept have no line to list.
- `vertices` is what is held when the build ends, not its peak.
- A `MotionWarning` that lost its place to a more serious one counts from 1 if its line is found
  again, and how many places were dropped is not told.
- `motionWarnings` is not said by `presentShapeScript` or `renderShapeScript` here: their
  `Not rendered:` line is as it was.
- The View still lists `sceneInfoOf(model).warnings` as they are (20 of a kind at most).
