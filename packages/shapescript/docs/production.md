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
