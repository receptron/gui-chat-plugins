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
- Store optional `lessons` with a `tag`, `action` and `reason`. Each shot receives matching lessons in `advice` according to its `tags`. Authors choose whether to apply a suggestion. This command only reads the project.
