# Movie editor

A page on this machine for cutting a [movie timeline](../../shapescript/docs/TIMELINE.md): it opens a
`.movie.json`, draws its frames on the view's own ShapeScript stages, and edits its shots. Beside
the shots it has two [tracks of their own](#tracks-subtitles-and-sound-cues): subtitles (a WebVTT
file) and sound cues (a `.cues.json`). It is not part of the published package and no host loads
it. It fetches nothing but itself: the movie, its shapes and its tracks are files you pick, read in
the page and sent nowhere.

```sh
yarn build                                  # at the repository root, once: the engine it imports
yarn workspace @gui-chat-plugin/shapescript-mcp editor          # http://127.0.0.1:8792
yarn workspace @gui-chat-plugin/shapescript-mcp verify-editor   # tries it in Chromium
```

`editor:build` writes a static copy to `editor/dist/`.

## Using it

1. **Open movie…** picks a `.movie.json` (the spec `compileMovie` takes;
   [`examples/movie/timeline.json`](../../shapescript/examples/movie/timeline.json) is one). A movie
   that does not compile is not opened, and the page lists why; so for a file that is empty, not
   JSON, or JSON that is no movie. The movie already open stays as it was.
2. **Shapes folder…** picks the folder its scenes' `.shape` files are in (for the example,
   `examples/effects`). A scene's `source` is matched to a file by the end of its path
   (`../effects/garden.shape` is `effects/garden.shape` in the folder, or a lone `garden.shape`);
   a source that fits two files equally is left unmatched rather than guessed. Only `.shape` files
   up to 4 MB are kept, and only those the movie names are read. Each is built once as it is read,
   to measure how long it plays. Scenes without a file are drawn as a slate, so a movie can be cut
   before its shapes are chosen.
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
| Set a luma dissolve    | Kind `luma`, then what goes first (`bright`, `dark`) and its softness, 0–1.   |
| Rename a shot          | Type **Name**. Emptied, the shot has the name of its place (`shot-3`).        |
| Duplicate a shot       | **Duplicate**: the copy plays straight after it.                              |
| Add a shot             | Choose a scene by **New shot of**, then **Insert after** (the selected shot). |
| Delete a shot          | **Delete**.                                                                   |
| Give it a camera move  | Search by **Camera**, choose the move, then **Try** or **Apply** (see below). |
| Undo, redo (200 steps) | The buttons, `Ctrl/⌘ Z`, `Shift Ctrl/⌘ Z` or `Ctrl Y`.                        |

The track shows the shots on two rows, so the frames two of them share are seen; the hatched start
of a shot is its transition.

## A camera move

A move of the [shot library](../../shapescript/CAMERA-SHOTS.md) (an orbit, a dolly, a crane…: found
by name, alias or tag, as `searchCameraShots` finds them) is written into the selected shot's
`.shape` as the `camera` block `cameraShot` makes, with its defaults, timed to the span of the
source the shot plays. A scene is one file, so every shot of that scene has the camera.

- **Try** draws it on the stage and changes nothing else; **Cancel**, or any other edit, puts the
  shape back. **Apply** is an edit like the others: undo takes it back, to the character.
- The block takes the place of the first `camera` at the root of the script (the one the viewers
  look from), comments inside it included, or is put at the start of a script that has none. The
  rest of the text is not touched. A block that is not found plainly (a block comment or a brace
  inside it, something beside it on its lines, a transform before it) is left alone, with the
  reason; and the result is kept only where the parser reads it as the same script with that one
  camera. The functions are in [`camera.ts`](./camera.ts) (`test/test_editor_camera.ts`).
- The shape is not in the `.movie.json`: **Save shapes…** writes each changed shape under its own
  name, where you say (the file read is replaced only if you choose it). Until then the title says
  `unsaved shapes`, and saving the movie alone says so too.
- `path` is not offered (it needs its points), and no option of a move can be set here: those are
  edits to the file.

## Tracks: subtitles and sound cues

Under the shots are four lanes: the subtitles, and the cues of each layer (`music`, `effect`,
`dialogue`). Both tracks are timed in seconds of the movie and are independent of its shots: an edit
to the shots moves neither. Neither is in the `.movie.json`, and the timeline compiler knows of
neither: each is a file of its own, opened and saved by its own buttons, and a movie opens with both
empty. The title says which of the three files has unsaved edits.

| To                    | Do                                                                              |
| --------------------- | ------------------------------------------------------------------------------- |
| Add a subtitle, a cue | **+ Subtitle**, **+ Cue**: at the playhead (a subtitle for 2 s).                |
| Select one            | Press it on its lane: the lower inspector shows it.                             |
| Move one in time      | Drag it along its lane, or type **Start** / **End**, or **At**.                 |
| Change a subtitle     | Type its text, as WebVTT has it (`<v Ann>Hello`, `<i>`, `&amp;`).               |
| Change a cue          | **Source**, **Layer**, **Gain**, **Trim**, **Duration**, **Fade in** / **out**. |
| Delete one            | **Delete**, in the lower inspector.                                             |
| Read, write subtitles | **Import subtitles…**, **Export subtitles…**: a `.vtt`.                         |
| Read, write cues      | **Open cues…**, **Save cues…**: a `.cues.json`, as `render-movie.ts` takes one. |
| Hear the cues         | **Sound: off** → **on**, then **Play**.                                         |
| Undo, redo            | As for the shots: one history holds the movie and both tracks.                  |

**Subtitles** are shown over the picture at the playhead's time, a seek included, without their
tags. A WebVTT file is read cue by cue (its notes, styles, regions and cue names are passed over;
a cue's settings, as `line:0`, are kept but not shown) and written numbered, in the order they
start. The page lays the text out itself, at the foot of the picture: it is a canvas, not a video a
browser would put a text track on.

**A cue** lays the sound of a `.shape` (its `jingle` and the recorded lines of its `dialogue`, mixed
as the viewers play them) on the movie. The file is the cue list
[`render-movie.ts --audio film.cues.json`](../MOVIE.md#a-cue-list) mixes into a rendered movie, and
no other: what **Save cues…** writes is read by its reader (`readCues`, `scripts/movieCues.ts`), and
what that reads **Open cues…** opens.

```json
{
  "sources": {
    "theme": { "kind": "score", "shape": "music.shape" },
    "door": { "kind": "effect", "shape": "sounds/door.shape" }
  },
  "cues": [
    {
      "source": "theme",
      "at": 0,
      "gain": 0.6,
      "trim": 1.5,
      "duration": 8,
      "fadeIn": 0.5,
      "fadeOut": 2
    },
    { "source": "door", "at": 3.2 },
    { "source": "theme", "at": 20, "gain": 0.3 }
  ]
}
```

| Key                 | Is                                                                               |
| ------------------- | -------------------------------------------------------------------------------- |
| `sources`           | The `.shape` files that sound, each by a name the cues use.                      |
| `kind`              | What a source is: `score`, `effect` or `voice`. Here, its cues' lane.            |
| `shape`             | Its `.shape`: here found in the shapes folder as a scene's is.                   |
| `source`            | The name of the source a cue plays. Several cues may play one.                   |
| `at`                | When on the movie it starts, in seconds: 0 to 600.                               |
| `gain`              | How loud, 0 to 8: 1 unless given.                                                |
| `trim`              | Where in the source it starts, in seconds: 0 unless given.                       |
| `duration`          | How long it sounds, in seconds (above 0): to the source's end unless given.      |
| `fadeIn`, `fadeOut` | Seconds it takes to come in and to go: 0 unless given, shortened to fit the cue. |

In the page a cue has its `.shape` (**Source**) and its lane (**Layer**), and the file's `sources`
are made of those when it is saved:

- A lane is a kind: `music` is a `score`, `dialogue` a `voice`, and `effect` an `effect`.
- Cues with the same `.shape` on the same lane are written as cues of one source, each with its own
  time, gain, trim, duration and fades. So are two sources of a file opened that name one `.shape`
  with one kind. The same `.shape` on two lanes is two sources, since a source has one kind.
- A source keeps the name it had in the file opened. A cue made here, or given another **Source**,
  has its source named for its `.shape` (`sounds/door.shape` is `door`); a name already another's
  gets a number (`door-2`).

The limits and checks are the reader's: 64 sources, 256 cues, a file of 2,000,000 bytes, every time
from 0 to 600 s, and nothing in the file but the keys above (a misspelt `fadeout` is told, not
dropped). A file that is not a cue list is not opened, and the page says which key of which cue or
source is at fault: so for the file this page wrote before (`cues` with a `source` path and a
`layer` each, no `sources`), which no renderer read. A source no cue plays is refused, as there. An
edit the same checks refuse changes nothing, and with no cue there is nothing to save: a cue list
has one at least. A source's `.shape` is found from the cue list's own directory by the renderer,
and by the end of its path in the shapes folder here: keep the cue list beside its shapes for both
to find them. The functions are in [`tracks.ts`](./tracks.ts) (`test/test_editor_tracks.ts`, which
hands what they write to `readCues` on disk).

**Sound** is off when the page opens, and nothing sounds and no audio device is asked for until
**Sound** is pressed; then the cues are heard while the movie plays, from the playhead. Each source
is rendered once, when first needed with the sound on, which is also when a cue with no `duration`
is known to end (until then its lane block runs on, with a dashed end). A source that is not in the
folder, does not build, or has no sound is listed under the track.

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
- A new shot cuts in, plays its scene from the start for a second (less where the scene is shorter)
  and is named for its scene. A copy has the shot's span, speed, handles and transition, and is
  named `<name> copy`; where the transition does not fit between the two, the copy cuts in. Either
  way the shot that follows keeps its transition where it still fits.
- A name another shot has is refused, as the compiler refuses it.

## What can render

A renderer goes by how long each shape really plays, not by the `duration` the file gives its
scene, so the page does too (`checkRender` in `model.ts`): with a folder chosen, the timeline is
compiled with the lengths measured, as `compileMovie(spec, { durations })` would be. A shot that
plays to the end of its scene is then as long on the track as it will be in the render.

Where the movie does not compile so, it **cannot render**: a shot reads past the end of its shape,
or its shape does not build. The shots at fault are outlined in red on the track with the reason as
their tooltip, and each is listed under the track; the timeline shown is then the file's own. An
edit the file's own `duration`s allow is kept even when it leaves a shot unable to render, and the
page says which shot it was (undo takes it back); a movie in that state can be saved, to be mended
in its shapes. A shape that stands still has no length and is never read past.

## Limits

- The preview is 960 × 540 and draws shapes alone: no pictures for `texture`, no fonts, no avatars
  or motion files. A scene's own sound is not heard, only the cues.
- The compiler takes the `.movie.json` alone. The cues reach a rendered movie as its `--audio`
  (`render-movie.ts`, [MOVIE.md](../MOVIE.md#a-cue-list)); the subtitles are previewed here and
  nowhere else yet. What is heard here is a preview of that mix, not the mix: layers are lanes, with
  no ducking of the scores under a voice as the renderer has, and no level of a layer's own. A line
  the device would say (`speech device`) is not in a cue's sound. A cue or subtitle past the movie's
  end is kept, off the lanes' right edge (a cue to 600 s, the renderer's limit).
- Six scenes are kept built at once; another is built when the playhead reaches it, which a heavy
  shape makes a pause.
- Every scene the folder has a shape for is built when the folder is chosen, to be measured: a
  movie of many heavy shapes takes a while to open, and the page says nothing while it does.
- A movie whose shots rely on a length only its shapes have (no `frames` or `out`, and no
  `duration` on the scene) does not compile on its own, and is not opened.
- No new scenes, no editing of ramp keys or handles, no renaming of scenes or of the movie: those
  are edits to the file.
