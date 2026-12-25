# `rig anime` gaze

A `rig anime` takes the `gaze` line a `vrm` takes (README, "Looking: `gaze`"), word for word:

```shapescript
camera {
 key 0 position 0 1.45 2.6 target 0 1.4 0
 key 3 cut position -1.6 1.5 1.5 target 0 1.4 0
 key 6 position -1.9 1.5 .9 target 0 1.4 0
}
rig anime {
 orientation 0 .5 0
 gaze camera duration 6 blend .4
}
```

See [the demo](examples/gaze/anime-gaze.shape): three shots, two cuts, eye contact throughout.

| Form                   | Looks at                                                      |
| ---------------------- | ------------------------------------------------------------- |
| `gaze camera …`        | the script's `camera` position, through its keys and cuts     |
| `gaze target "name" …` | a named part, followed as it moves (a `vrm` or rig: its head) |
| `gaze target x y z …`  | a point in the scene's coordinates                            |

Then `[start S] duration D [blend B] [weight W] [lag L]`, or `on "words"` in place of `start` for
a named speaker of a `dialogue` (`duration` is then 1.2 s unless given). Otherwise `duration` is
required; the defaults and ranges are a `vrm`'s.
One `gaze` a rig. Only `rig anime` (and `vrm`) has one: another kind is refused, naming the line.

**What turns.** The same effect as a `vrm`'s (`vrmGaze.ts`), on the rig's bones
(`animeGaze.ts`): the neck and head take 70% of the way, up to 60° to a side and 30° up or down,
and the drawn irises the rest. With `lag` the eyes lead, the head follows and the chest turns a
little after. A target behind her releases the gaze. It is added on top of a `clip` or `dance`.

- **Irises.** Each iris, with its pupil and glints, is a group of its own (`"anime iris left"`,
  `"anime iris right"`) that slides over the face's surface: at most 0.016 head units across and
  0.005 up or down, at an eye's 20° and 12°. Eyes that are a picture's (`animeHead` with a
  `front` that paints them) are not moved: the head then goes the whole way.
- **A rig that stands still** moves for as long as it looks, as it does for its face.
- **Skins.** With a `gaze`, the neck and head (and the chest with `lag`) are bones that move, so
  the neck's skin bends with them, standing still too.

**Seeking and cuts.** Nothing is kept between seeks: the pose is worked out from the time and the
camera's own keys (`cameraAt`), so a frame is the same played, scrubbed or rendered out of order.
At a `cut` the camera is elsewhere in the next frame, and so is the gaze: there is no easing
across a cut (`lag` reads the camera a moment earlier, which is still a function of the time).
The viewer's own orbiting camera is never read.

**A rig with no `gaze` is unchanged**: the same nodes, tracks, skins and numbers. The iris groups,
the moving neck and head bones and the longer timeline exist only with the line.

## Scalp under a bob or a shoulder cut

`hair bob` and `hair shoulder` hang off the head, and the cap stopped at ear height at the sides
(higher over an `ears`), so the head's skin showed behind the ear in the gap between the hair and
the head. For those two styles the cap now goes on down behind the ears (`HANGING_CAP`: easing
from 1.45 rad round from the face's middle, down to 0.2 of the head's height from 1.85 rad), on
the generic cap and the `illustrated` one, over an ear too. In front of the ears and at the nape
it is where it was, and it is never higher. Same rows and columns: no vertex is added. Other
styles are untouched.

## Limits

- An exported animation (GLB, USDZ) carries the rig's tracks, not this effect, as for a `vrm`: a
  still export at a `time` has the gaze, a played file does not.
- The irises keep the outline the lids cut at rest. At the far end of a look toward the nose a
  thin edge of iris can pass the lower lid; the reach is kept small for that. No eyelid follows
  the gaze.
- The twin tails' and skirt's `sway` is worked out before the gaze, from the motion alone: the
  tails turn with the head and do not swing from it.
- A `bob`, `shoulder` or `long` cut turns with the head and can pass through a shoulder at the
  far end of a turn.
- A `vrm` that looks at a rig by its name still looks at the rig's origin; a rig looks at another
  rig's head.
- The cap change is from reading the geometry, not from a picture of the fault: check it in the
  viewer, from behind the ear and from below, with and without `illustrated` and `ears`.
