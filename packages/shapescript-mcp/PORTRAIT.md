# NOVA / 01 for a phone: the 9:16 edition

`scripts/portrait-watch.ts` makes a tall edition of the watch film
(`packages/shapescript/examples/movie/watch`, 30 s at 24 frames a second) from the four scenes as
they are. Nothing of it is kept in the repository: the wide film's 3,000 lines are read, a few of
them are replaced, and the result is written into a new directory you name. The wide film is not
touched, and no file that is already there is replaced.

```sh
# from packages/shapescript-mcp, after `yarn build` at the root
yarn tsx scripts/portrait-watch.ts /tmp/NOVA-portrait-src

W=../shapescript/examples/movie/watch
yarn tsx scripts/render-movie.ts /tmp/NOVA-portrait-src/watch.movie.json --size 360x640 \
  --audio $W/music.shape -o /tmp/NOVA-portrait.mp4 --storyboard /tmp/NOVA-portrait.png
```

The first command writes `macro.shape`, `assembly.shape`, `orbit.shape`, `hero.shape` and
`watch.movie.json` into the directory, which it makes, and prints the second. The same sources
give the same bytes. The second is the renderer as it is (`MOVIE.md`): any 9:16 `--size` will do,
`720x1280` or `1080x1920` for a real one.

## It only adds

The directory must not be there yet, and its parent must be. A name that is taken is refused with
exit code 2 and nothing written, whether by a directory (empty or not), a file, or a link, to
something or to nothing; so is one inside the wide film's directory, by whatever path (a link to
it, `..`). To make the edition again, give another name or remove the old directory yourself.

The directory is made by a `mkdir` that fails if the name was taken in the meantime, and each file
with `wx`: it is created or the script stops, and a link put in its place is not followed. The
scenes are all made before the directory is, so a wide film the replacements do not fit leaves
nothing behind.

## What is another, and what is not

| Scene      | Replaced                                         | Kept                                        |
| ---------- | ------------------------------------------------ | ------------------------------------------- |
| `macro`    | The `camera` block                               | Everything else, character for character    |
| `assembly` | The `camera` block                               | Everything else                             |
| `orbit`    | The `camera` block                               | Everything else                             |
| `hero`     | The `camera` block, where the key light stands   | The watch, the other lights, `postprocess`, |
|            | and aims (two lines), and the card after `Watch` | the wall, `T`, the keys of the light's rise |

`watch.movie.json` has another `name` (`NOVA / 01 (9:16)`) and is otherwise the same: four shots of
144, 240, 240 and 132 frames, three dissolves of 12, 720 frames. Every camera key is at the time
its original is at, so a move ends when it did, and the score (`music.shape`, read from the wide
film's directory) still turns to D major half a second into the end card.

Each replacement must be found exactly once in its scene. A wide film that has changed so that one
is not (a camera written another way, a key light moved) stops the script with a line that says
which, and no file is written for a film that would be quietly wrong.

## The cameras

A `fov` is the vertical angle, so through the same lens a 9:16 picture sees under a third of the
width a 16:9 one does. Each camera is wider, and the tall frame is used for what is tall.

- **macro.** The same drift from the crown over the name to the balance, at `fov` 0.3 to 0.26
  where it was 0.17 to 0.15. The name and the balance sit one over the other at the end.
- **assembly.** The wide film looks from the crown's side, with the parts strung out across the
  picture. Here the camera is under six o'clock (y from -6.2 to -2.5) and in front, so the axis the
  parts come down stands upright: bezel over hands over dial over movement, closing downward, then
  the camera rises to the face. It looks a little right of the case so the crown is in the picture
  while it waits.
- **orbit.** The same arc and targets, at `fov` 0.3 to 0.24, wide enough for case and crown. The
  strap runs out of the top and the bottom.
- **hero.** Straight on, eased in from 17.5 to 15.8 as before, aimed 3.1 under the watch so that
  the watch is in the upper half and the words under it.

## The end card

The watch stands upright on x = 0 (it was at x = -3.6, beside the words). Under the end of the
strap, each centred on x = 0:

| Line                       | Its `size` | Capitals, 360x640 |
| -------------------------- | ---------- | ----------------- |
| `NOVA / 01`, on a measure  | 0.8        | 17 px, 270 across |
| the rule that draws itself |            | 6.4 units long    |
| `TIME,  MACHINED.`         | 0.55       | 12 px             |
| `MECHANICAL    AUTOMATIC`  | 0.36       | 8 px              |
| `28 JEWELS`                | 0.36       | 8 px              |

The small print is two lines and more than twice the wide film's size (0.15): on one line it
would be under 5 px a letter at this size. The name's letters are less of a mirror than in the
wide film (`metallicity` 0.5, `roughness` 0.4), since a mirror shows the dark room until the key
light is up; and the key stands at `-5 5 9` and aims at `0 -4 0`, between the watch and the words.

## Tests

`test/test_portrait_watch.ts`, with no browser and no ffmpeg:

- the five files, the same on a second run;
- each scene is its original but for the replacements above (compared as text), parses and
  converts with no warning, is as long, and has its camera keys at the same times;
- the watch's middle is in the picture every half second of `assembly`, `orbit` and `hero`,
  through the camera `cameraAt` gives for a 9:16 picture;
- the end card's words, built without the watch: centred, all under the strap's end, inside the
  picture with a margin at 0 s, 3.2 s and 5.5 s, and over 60% of its width; the case whole and in
  the middle;
- the edit compiles to the same shots as the wide film's, 720 frames at 24;
- a scene the replacements do not fit is refused, by name;
- writing: a new directory gets the five files; one that is there, a file, a link to a directory
  (the wide film's among them), a link to nothing, a path into the wide film through a link, and
  a parent that is not there are each refused with everything as it was; a film that does not fit
  leaves no directory; the script run on a directory that is there exits 2.

What they do not check is the picture: look at the storyboard.

## Known limits

- At 360x640 the small print is about 8 px high: it reads, but only just. It is comfortable from
  720x1280.
- The strap is longer than the picture is tall once the words are under it, so the top of the
  strap is cut in `hero`, and both ends in `orbit`.
- In `assembly` the crown waits near the right edge until it slides in at 7.4 s.
- The cameras are numbers found by looking at storyboards, not derived from the wide ones: a
  change to the wide film's cameras does not move these.
- `macro`'s depth of field (`focus 2.5`, `aperture 5`) is the wide film's; through the wider lens
  the blur is a little less.
