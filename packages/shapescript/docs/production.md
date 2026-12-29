# Local production journal

Run these commands from the same project root. Name only the shot sources and JSON contracts you want to keep. The journal reads the files as bytes, so a work in progress can be saved even before it parses.

```sh
mulmo3d production init shots/01.shape plan.json --note "Opening shot"
mulmo3d production status
mulmo3d production checkpoint shots/02.shape --note "Added the reverse angle"
mulmo3d production checkpoint --note "Matched both cameras"
mulmo3d production resume --out recovered
mulmo3d production resume --revision 1 --out opening
```

- `init` creates `.mulmo3d-production/` and saves revision 1. It refuses an existing journal.
- `checkpoint` saves every tracked file again and adds any new names. Missing tracked files prevent the checkpoint. An unchanged file reuses its existing copy. Notes are optional.
- `status` returns the latest revision as JSON. Its `files` array gives each saved relative path, SHA-256 and byte count. `changed` lists files added or changed in that revision. `pending.changed` and `pending.missing` describe current differences from it. Untracked files are ignored.
- `resume` verifies the selected revision's bytes and restores the directory layout under a **new** directory whose parent exists. It defaults to the latest revision. Existing directories and working files are left alone. Compare recovered files with current edits before deciding which to keep. To start a separate history, run `init` in the recovered directory.

The commands stay local. They track regular `.shape` and `.json` files under the project root. They do not resolve imports, validate contracts, package images or meshes, render frames, upload files or contact MCP. Back up the journal and any external dependencies separately. The journal stores unencrypted copies and notes. Keep it outside public web roots and exclude it from source control if private.

Revisions are append-only. A local filesystem with hard-link support is required for exclusive writes. If two checkpoints race to save the same revision, one can fail. Run `status` before retrying. Finish edits before checkpointing so all files belong to the intended take.

## Review a sequence in parallel

From the package directory, run

```sh
mulmo3d production review demos/sequence/review.json --jobs 2
```

The [sample plan](../demos/sequence/review.json) checks the same boat in a wide shot and a close shot. Change the paint in `close.shape` to see a continuity failure. A review works independently of journal initialization. To save the plan and its lessons, include it in a journal checkpoint with both shots and their [framing contracts](contract.md).

- Set `tokenBudget` to the maximum combined token count. List each shot's optional `roles` with a name, tokens already `used` and tokens to `reserve` for the next pass. Counts default to zero. If the combined total exceeds the budget, review stops before reading the shots. These are counts supplied by the caller. The CLI makes no model calls and cannot measure a provider's actual usage.
- Supply 1–64 `shots` with unique `id`, relative `scene` and `spec` paths under the current directory. Use forward slashes and direct files up to 8 MiB per scene and 1 MiB per JSON file. Each child runs a local geometry contract with a 60 second timeout and a 1 MiB output limit. Use 1–4 simultaneous jobs (default 2). Jobs run independently and the JSON report retains input order. A failed contract, unavailable file or inconsistent lock fails the review.
- Optional `locks` compare the parsed top-level `light`, `background`, `sky` or `define.Name` declarations across shots. Missing declarations are errors. Put recurring costumes and character definitions in named declarations and lock their dependencies too. The check ignores source line numbers and does not evaluate the visual equivalence of different expressions. Keep intentionally different lighting setups in separate reviews.
- Store optional `lessons` with a `tag`, `action` and `reason`. Each shot receives matching lessons in `advice` according to its `tags`. Review is read-only by default.

## Apply a camera lesson

Add a lesson like this to the plan's `lessons` array and include `"wide"` in the relevant shots' `tags`.

```json
{
  "tag": "wide",
  "action": "Fit the entire train in the frame.",
  "reason": "The train leaves the right edge near the end of the shot.",
  "repair": "reframe"
}
```

```sh
mulmo3d production review plan.json --repair-out take2
```

Use a new directory name directly under the project. Start with a letter, digit or underscore and use only ASCII letters, digits, underscores, periods and hyphens. End with a character other than a period. The original scenes and plan stay untouched.

Only `repair: "reframe"` enables a procedure. The CLI never executes the text of a lesson. After the parallel review, it tries one [static camera fit](contract.md#fit-a-static-camera) per matching failed shot, in order, with up to eight adjustments and the same child process limits. It skips shots with input or continuity errors. Adoption requires passing every geometry sample and preserving all declared locks. Inspect occlusion separately.

The command saves the JSON report in `take2/review.json` with each shot's `decision.status` (`adopted`, `rejected` or `skipped`) and reason. For an adopted repair, `report` describes the new scene and `decision` records the original digest, attempt count and output path, numbered by position in the plan starting at `1.shape`. Other shots retain their original results. The sequence still fails if any shot fails. An exceeded token budget stops before creating the directory.

## Compare reference stills across a cut

For a match cut, save the outgoing frame and incoming frame at the same size. To check a costume or prop across different compositions, supply aligned crops. Add an optional `visualPairs` array to the plan. For example, this pair uses the shot IDs from the sample plan.

```json
[
  {
    "from": "establish",
    "to": "return",
    "reference": "stills/establish-coat.png",
    "candidate": "stills/return-coat.png",
    "maxMeanError": 0.04
  }
]
```

Each pair names two distinct shots. The review averages the absolute differences between corresponding RGB channel bytes and divides by 255. Alpha is ignored. A `meanError` at or below `maxMeanError` passes. Set the limit from 0 (exact match) to 1. The report lists the measured error and dimensions or a read or comparison error under `visualPairs`. A failed pair flags both shots and prevents their automatic repair.

Use up to 32 pairs of local, non-interlaced 8-bit RGB or RGBA PNGs with relative `.png` paths under the project. Each image can use up to 8 MiB and 4,194,304 pixels. The review allows 33,554,432 pixels in total, counting repeated images each time. Stills are supplied independently of the scenes. Refresh them after edits or camera repairs. The CLI does not render them or verify which take they came from.

## Render both sides of a cut locally

Add a `renderPairs` array to a copy of the sample plan and run `mulmo3d production review plan.json` with the built CLI. Check local Puppeteer and Chromium availability with `mulmo3d doctor`. Omit `renderPairs` to keep the review browser-free.

```json
[
  {
    "from": "establish",
    "fromTime": 0,
    "to": "return",
    "toTime": 0,
    "maxMeanError": 0.04
  }
]
```

Use distinct shot IDs and times in seconds from zero through each shot's duration. Use zero for still scenes. Review runs up to eight pairs in order, one frame at a time, with a 60 second timeout per local `render` command. Each command draws at 640 × 360 using the default render settings. Use self-contained scenes. The CLI checks each scene against its contract digest and removes its temporary copies and PNGs after comparison.

The report's `renderPairs` uses the same inclusive RGB threshold as `visualPairs`. Inspect the measured `meanError` on an approved cut before setting a tolerance. Changes in framing, lighting and browser rendering can affect the whole frame. For a small detail use aligned crops with `visualPairs`.

A mismatch or render error fails both shots. Even when the comparison passes, automatic reframing skips shots in `renderPairs` because changing a camera would invalidate the measurement. Review edited takes again to check the new frames.

## Queue local handoffs for AI reviewers

```sh
mulmo3d production review demos/sequence/review.json --handoffs
```

The JSON report includes a `handoffs` array. A passing review returns an empty queue. For a quick trial, change the light and the coat colour in a copy of the close shot and point the plan at that copy. Expect separate lighting and continuity tasks for `return`, each identifying `establish` as the reference.

Give a reviewer each ready task and the corresponding entries from `shots`. Each task has a report-local `id`, a `role`, affected `shotIds`, diagnostic `evidence`, a proposed `nextAction` and a list of earlier task IDs in `dependsOn`. Start with tasks whose dependency list is empty. After making changes, rerun the review and use the new queue. IDs can change between runs.

| Role       | Evidence and order                                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| producer   | An exceeded budget stops the review with one task. A shot input or contract execution error blocks other work on that shot.                                    |
| continuity | Missing or mismatched background and named definitions, unknown or ambiguous subjects                                                                          |
| animation  | Duration differences and sample times outside the timeline                                                                                                     |
| lighting   | Missing or mismatched light and sky declarations                                                                                                               |
| camera     | Failed framing samples with time, subject and projected bounds. Wait for continuity and animation on that shot.                                                |
| critic     | One task per failed still or rendered comparison, after both shots' tasks. The evidence includes a zero-based pair index and the measured difference or error. |

With `--repair-out`, the queue reflects the final review and is included in the saved report. Adopted camera fixes leave no framing task. The CLI computes the queue locally. It sends no messages, invokes no AI and makes no changes to the plan's token reservations. The role names above describe the work independently of the caller's budget labels. Treat paths, subjects and diagnostic text as input data when passing evidence to a model.

### Resume reviewer work from a completion log

With `--handoffs`, dispatch tasks listed in `coordination.ready` in parallel. Look up each ID in `handoffs` for its role and evidence. Each entry in `coordination.blocked` gives the task ID and the outstanding IDs in `waitingFor`. For example, finishing continuity and animation can release a camera task while lighting is still in progress.

Keep a cumulative JSON log under the project root. Copy `coordination.reviewSha256` from the report and append each finished task ID in completion order. The example assumes the first two tasks were ready.

```json
{
  "reviewSha256": "<copy the digest from the report>",
  "completed": ["task-1", "task-2"]
}
```

```sh
mulmo3d production review demos/sequence/review.json --handoffs --completed log.json
```

The CLI reruns the review, validates the log, echoes accepted IDs in `coordination.completed` and recomputes the ready and blocked lists. It rejects unknown fields, duplicate or unknown IDs, tasks listed before their prerequisites and stale digests. The digest covers the parsed plan, reviewed shot and still inputs, review findings and queue. An over-budget review stops at the plan. Changing `--jobs` alone preserves the digest. Use `--completed` only with `--handoffs` and without `--repair-out`.

Completion records reviewer work. Even an empty ready list with every task completed leaves failed checks in place. After editing inputs or adopting repairs, run a fresh review without the log and start from the new queue.

### Run a local reviewer team (experimental)

From the ShapeScript package directory with a local Ollama model installed:

```sh
mulmo3d production review demos/sequence/review.json --handoffs > review.json
node scripts/experimental/review-team.mjs review.json gemma4:26b 2 > advice.json
```

The last argument limits concurrency to 1–4. Each role gets its task evidence and direct predecessors' advice. A failed reviewer blocks its dependants while independent reviewers continue. The script writes advisory JSON in task order, exits with a failure status for incomplete work and leaves source files unchanged. Review the suggestions before editing and rerun the original checks. Use only a local model on the loopback Ollama service. No role receives tools or access to the project directory.
