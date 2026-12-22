# Movie editor

A page on this machine for cutting a [movie timeline](../../shapescript/docs/TIMELINE.md): it opens a
`.movie.json`, draws its frames on the view's own ShapeScript stages, and edits its shots. It is not
part of the published package and no host loads it. It fetches nothing but itself: the movie and its
shapes are files you pick, read in the page and sent nowhere.

```sh
yarn build                                  # at the repository root, once: the engine it imports
yarn workspace @gui-chat-plugin/shapescript-mcp editor          # http://127.0.0.1:8792
yarn workspace @gui-chat-plugin/shapescript-mcp verify-editor   # tries it in Chromium
```

`editor:build` writes a static copy to `editor/dist/`.

## Using it

1. **Open movie…** picks a `.movie.json` (the spec `compileMovie` takes;
   [`examples/movie/timeline.json`](../../shapescript/examples/movie/timeline.json) is one). A movie
   that does not compile is not opened, and the page lists why.
2. **Shapes folder…** picks the folder its scenes' `.shape` files are in (for the example,
   `examples/effects`). A scene's `source` is matched to a file by the end of its path
   (`../effects/garden.shape` is `effects/garden.shape` in the folder, or a lone `garden.shape`);
   a source that fits two files equally is left unmatched rather than guessed. Only `.shape` files
   up to 4 MB are kept, and only those the movie names are read. Scenes without a file are drawn as
   a slate, so a movie can be cut before its shapes are chosen.
3. **Save…** writes the movie as edited, through the browser's save dialog (a download where the
   browser has none).

| To                     | Do                                                                            |
| ---------------------- | ----------------------------------------------------------------------------- |
| Seek                   | Drag the slider, or press or drag on the track outside a shot. `←` `→` step.  |
| Play, pause            | **Play**, or the space bar. It stops at the last frame.                       |
| Select a shot          | Press it.                                                                     |
| Reorder                | Drag a shot past the middle of another, or **◀ Move** / **Move ▶**.           |
| Trim                   | Drag a shot's left or right end, or type **In** (seconds) and **Frames**.     |
| Change speed           | Type **Speed**: the shot plays the same span of its source in more or fewer.  |
| Set a transition       | Choose its kind, frames, ease, and a wipe's direction, for the selected shot. |
| Delete a shot          | **Delete**.                                                                   |
| Undo, redo (200 steps) | The buttons, `Ctrl/⌘ Z`, `Shift Ctrl/⌘ Z` or `Ctrl Y`.                        |

The track shows the shots on two rows, so the frames two of them share are seen; the hatched start
of a shot is its transition.

## What an edit does

The edits are functions from a spec to a spec in [`model.ts`](./model.ts)
(`test/test_editor_model.ts`), and the compiler decides whether each stands: one it refuses (a
transition longer than its shot, a shot past its scene's `duration`) changes nothing, and its
reasons are shown under the track.

- A shot that is trimmed or retimed is written back as `in`, `frames` and `speed`, whatever it said
  before (`out`, fit to fill): the values it compiled to, with the change.
- A moved shot keeps its transition. The first shot cuts in, and where a kept transition no longer
  fits, the joins the move made become cuts.
- A speed ramp is kept through other edits and when its tail is trimmed (it ends at the speed it
  had reached). Typing a speed replaces it; its head cannot be trimmed until then.
- Where a shot reads past the end of a shape as its stage measured it, the page warns and saves
  all the same: the movie's own `duration`s are what is checked.

## Limits

- The preview is silent, 960 × 540, and draws shapes alone: no pictures for `texture`, no fonts, no
  avatars or motion files.
- Six scenes are kept built at once; another is built when the playhead reaches it, which a heavy
  shape makes a pause.
- No new shots or scenes, no editing of ramp keys, handles or names: those are edits to the file.
