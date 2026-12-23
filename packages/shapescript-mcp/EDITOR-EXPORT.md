# The movie editor as one file

`scripts/export-editor.mjs` writes the movie editor ([editor/README.md](editor/README.md)) as a
single HTML file that opens from disk, by a double click, with no dev server and no network. It is
the same page and the same code as `yarn editor`: real preview, every edit, undo, save.

## Usage

```sh
yarn editor:build                      # editor/dist, which the export is made from
yarn editor:export                     # → editor/dist/movie-editor.html
yarn editor:export --watch -o /tmp/NOVA-Editor.html   # with the example
node scripts/verify-editor-export.mjs /tmp/NOVA-Editor.html --screenshot /tmp/NOVA-Editor.png
```

The workspace packages the editor imports must be built first (`yarn build` at the root), as for
`yarn editor`. Export again after any change to the editor: the file is a copy, not a link.

- `-o <file.html>`: where to write, which must be an `.html` file. The default is inside
  `editor/dist`, which git ignores.
- `--force`: replace the file if it is already there. Without it the export writes only a file
  that does not exist yet, and stops (exit 1) at one that does, the default one included: so a
  second `yarn editor:export` needs `--force`.
- Anything else on the command line is refused with the usage.
- `--watch`: also embeds the example film of this repository,
  `packages/shapescript/examples/movie/watch` (**NOVA / 01**): `watch.movie.json` and the four
  shapes its scenes name (`macro`, `assembly`, `orbit`, `hero`). The page then has one more button,
  **Open example: NOVA / 01**, which opens them as if picked in the two file dialogs. Nothing is
  opened until it is pressed, and the example is edited and saved like any other movie (Save writes
  a new `.movie.json`; the file itself never changes).

`verify-editor-export.mjs` (the last line above; needs the `--watch` export) opens the file in
Chromium by `file://` with the network off and checks that nothing is requested but the file, that
the example opens only when pressed, that each scene draws, playback, an edit with undo and save,
and that a cue's sound is rendered.

## What is in the file

- The page, and **one** inline module: `editor/dist`'s script with the chunk it would load later
  (the synthesizer for cues) bundled in by esbuild. No external script, stylesheet, font, picture
  or WebAssembly file; the interface uses the system's own font (`system-ui`).
- A content security policy: `default-src 'none'`, and `script-src` naming that one module by its
  SHA-256. The page cannot fetch, cannot load another script, and cannot make code from text
  (`eval`, `new Function`); the export refuses a build whose script contains those, a worker or a
  `.wasm` reference. Nothing in the file is code kept as base64.
- With `--watch`, the example as JSON text in `<script type="application/json" id="example">`: a
  data block, which a browser does not run. `<` is escaped in it, and the editor checks its shape
  (`editor/example.ts`) before offering it. The shapes are ShapeScript, read by the editor's own
  parser like any `.shape` a user picks; only the example of this repository is ever embedded (the
  path is fixed in the script, not an option).

## Limitations

- Everything in [the editor's own limits](editor/README.md#limits) holds: a 960 × 540 preview of
  shapes alone, no pictures for `texture`, no fonts for 3D text, no avatars or motion files.
- **manifold is left out** (the other CSG engine and the printable STL): it is WebAssembly in a
  file of its own. The editor never asks for it; CSG is drawn with the default engine, as in
  `yarn editor`.
- The example has **no score**: `music.shape` and a cue list are not embedded, so NOVA / 01 plays
  silent until cues are added (a cue may name one of the four shapes, which have no music).
- The file is about 2.3 MB and a snapshot of the build it was made from.
- From `file://`, Chromium browsers save through their save dialog; Safari and Firefox download the
  file instead (as they do from the dev server). Choosing a shapes folder needs a browser with
  folder upload (`webkitdirectory`): every current desktop one.
- The policy is a `<meta>` tag, so it protects the file as written; a copy someone has edited is
  another file. Share the file only with its checksum or from a place you trust.
- Tried in Chromium (Puppeteer) only.
