# NOVA / 01: a thirty-second watch film

An advertisement for a mechanical wristwatch that does not exist, written in ShapeScript alone:
no texture, no font, no model and no sound file is loaded. Four scenes, one score and one edit.

| File               | What it is                                                                             | Length |
| ------------------ | -------------------------------------------------------------------------------------- | ------ |
| `macro.shape`      | The lens drifts from the crown, over the indices and the name, to the balance.         | 6 s    |
| `assembly.shape`   | Movement, dial, hands, bezel and crown come home to the case, one after another        | 10 s   |
| `orbit.shape`      | A slow arc round the finished watch, from the nine o'clock side to the crown.          | 10 s   |
| `hero.shape`       | The end card: the whole watch, `NOVA / 01` and the line, as the key comes up.          | 5.5 s  |
| `music.shape`      | The score: a `jingle` of twelve bars at 96 beats a minute.                             | 30 s   |
| `watch.movie.json` | The edit: which scene each shot plays, for how many frames, and the dissolves.         | 30 s   |
| `luma.movie.json`  | The same edit with two luma dissolves, to try them ([LUMA.md](../../../docs/LUMA.md)). | 30 s   |

## The watch

The same watch is in every scene: the lines between `// ---- NOVA / 01: the watch` and
`// ---- end of the watch ----` are the same in all four files, character for character
(`test/test_movie_watch.ts` checks it), so a change to the watch is made in each. Only `define T`,
the scene's length in seconds, is written before them: the going train and the seconds hand turn
for that long.

- **Case.** Polished gold (`material gold`): a band with rounded rims, cut for the movement, a
  caseback, four lugs with screws and spring bars, crown guards, and a bezel with a coin edge
  under a thin crystal.
- **Crown.** A stem, a fluted barrel with a bevelled cap, and a blue cabochon.
- **Dial.** Dark sapphire blue under a clear coat, opened at six over the balance; a raised minute
  track, applied gold indices and hands with lume inlays, and the name in raised letters.
- **Movement.** A rhodium plate, five wheels in mesh (48, 24, 40, 16 and 20 teeth of one module,
  each turning at the rate its neighbour drives it), a balance beating at 2 Hz with its
  hairspring, a bridge, jewels and blued screws.
- **Strap.** Padded brown leather with a grain (`noise`) and saddle stitching, curving back.

Each scene has a `camera` with `key` lines, an ambient light, two soft boxes (`area`), a
directional kicker, a spotlight that pools blue on a dark wall, and a `postprocess` block (ACES,
multisampling, ambient occlusion, a little bloom; depth of field in `macro` and `orbit`). In
`hero` the key light's `intensity` is keyed up over the first seconds and a rule draws itself
under the name. The letters are the engine's built-in face.

## The edit

`watch.movie.json` is `{ name, fps, scenes, shots }`:

- `scenes`: `{ name, source }`, a `.shape` file beside the JSON.
- `shots`, in order: `{ name, scene, frames }`, and from the second on
  `transition: { kind: "dissolve", frames }`, a dissolve from the shot before that both shots
  share: its frames are the last of the one and the first of the other.

| Shot       | Frames | Starts at frame | Scene seconds |
| ---------- | ------ | --------------- | ------------- |
| `macro`    | 144    | 0               | 0 to 6        |
| `assembly` | 240    | 132             | 0 to 10       |
| `orbit`    | 240    | 360             | 0 to 10       |
| `hero`     | 132    | 588             | 0 to 5.5      |

144 + 240 + 240 + 132 = 756 frames of shots, less three dissolves of 12, is 720 frames: 30 s at
24 frames a second. Every shot plays its scene from 0 s, one frame a twenty-fourth of a second.

## The music

`music.shape` holds the `jingle` (vibraphone tune, electric piano, a music box for the
escapement, marimba bass), all synthesized from the score. A jingle plays with a motion, so the
file has one of its own length: a seconds hand that goes half way round a ring in 30 s. Lay its
sound under the whole edit from frame 0; the turn to D major is bar 11, at 25 s, half a second
after the end card begins. As a WAV, from `packages/shapescript`:

```sh
yarn tsx scripts/render-sound.ts examples/movie/watch/music.shape nova-01.wav
```

## The film

From `packages/shapescript-mcp`, after `yarn build` at the root, the edit and the score become one
MP4 and a sheet of stills (`MOVIE.md` there has the options, `--shot hero` and `--draft` among
them):

```sh
W=../shapescript/examples/movie/watch
yarn tsx scripts/render-movie.ts $W/watch.movie.json --size 640x360 --audio $W/music.shape \
  -o /tmp/NOVA-01.mp4 --storyboard /tmp/NOVA-sheet.png
```

## Checking

`yarn test` in `packages/shapescript` parses and converts all five scripts with no warning, and
checks the lengths, the camera keys, the shared watch and the edit's arithmetic. The stills were
looked at in the MCP view's animation page (`packages/shapescript-mcp`, `render_frames`), which
draws the script's camera, lights and `postprocess` at a time.
