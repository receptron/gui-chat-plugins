# Spatial sound: a recorded line heard from a part of the model

A `dialogue` line's own recording (`audio "BASE64"`, 16 kHz mono µ-law) can be heard from a named
part of the model, followed as it moves, by the script's `camera`; and its level can be keyed over
its time. Nothing is composed, generated or fetched: both are gains on the samples the user gave.

```
dialogue {
    line "bird" at 1 "chirp" audio "…" sound at "bird" near 2 far 30 volume 0 1 1.5 0.2
}
animate {
    name "bird"
    key 0 position -6 2 0
    key 4 position 6 2 0
    sphere { size 0.3 }
}
camera {
    position 0 1.5 5
    orientation 0 0 0
}
```

## The words

All four go on a `line` that has `audio`, after what is said, in any order.

| Words              | Meaning                                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sound at "name"`  | The part the line is heard from: a name a camera's `target` takes (a shape, an `animate`, a `rig` or a bone with `name`; `"lead/head"` for a bone in a rig).      |
| `near N`           | Within this distance of the camera the line is at its own level. Default 1, from 0.001 to 1e6, in the script's units. Needs `sound at`.                           |
| `far F`            | Past this distance it gets no quieter. More than `near`. Default: none. Needs `sound at`.                                                                         |
| `volume L`         | The line's level throughout, from 0 to 2.                                                                                                                         |
| `volume t L t L …` | Keys: a time in seconds from the line's start and a level, up to 32, each time after the one before. Even between keys, held before the first and after the last. |

`volume` works with or without `sound at`; the two multiply.

## The numbers

- **Distance.** `gain = near / clamp(distance, near, far)`: 1 within `near`, half at twice `near`,
  and `near / far` from `far` on (`distanceGain`).
- **Direction.** The pan is the part of the unit way from the camera to the source that lies along
  the camera's right (`forward × +Y`): -1 hard left, 0 ahead, 1 hard right (`panOf`). The channels
  are at equal power: `left = cos((pan + 1)π/4)`, `right = sin((pan + 1)π/4)` (`stereoGains`). So a
  placed line straight ahead at `near` is √½ (-3 dB) a channel, where an unplaced line is 1.
- **The camera** is the script's, where it is at each time (`cameraAt`): its `position`, and the
  way to its `target`, else its `orientation`, else the origin (`listenerOf`).
- **Over time.** The gains are read 50 times a second over the line (`LINE_PLACE_RATE`), the model
  stood at each time, and go evenly between readings: a camera's cut is a 20 ms fade.
  `info.dialogue.lines[i].sound` and `.volume` say what was read; `linePlaceOf(line)` gives the gains.

## Where it applies

It is applied in the one mix (`mixModelAudio`), so it is the same wherever that is used, with no
change to them: the plugin's View and the MCP view (the buffer the sound button plays, which is the
playback's clock), a recording of the viewer (`ModelSound.tap`), and Node (`renderModelAudio`,
`scripts/render-sound.ts`). The gains are read from the model the first time a mix asks, once per
build, and the model is stood back where it stood (`standingTime`).

Warnings, with the line heard in the middle at its own level: a `sound at` name that is not in the
model; a script with no `camera` that has a `position`. Errors, with the line: any of the four
words without `audio`, `near`/`far` without `sound at`, a `far` not above `near`, and `volume`
numbers that are not one level or pairs.

## Limits

- **The listener is the script's camera, not the viewer's.** Once the user turns the view, or in a
  script with no `camera`, the picture and the sound's place no longer agree: the mix is made
  before it plays, as one buffer. Following the viewer's own camera needs a node a line in the
  audio graph.
- **Only a line's own `audio`.** Not `yomi` speech, not the device's voice (the browser says it
  outside the graph), not the `jingle` and not a `physics` body's `sound` notes.
- **Level and pan only.** No Doppler shift, no delay for distance, no difference in time or tone
  between the ears (no HRTF), no occlusion, no reverb. A source behind the camera sounds as one
  ahead of it; one straight above or below is in the middle.
- **Distance is in the script's units**, so `near` has to be chosen for the model's size.
- A camera that frames something (`frame`) is read for a 16:9 picture.
- Motion faster than 50 readings a second, and `volume` keys closer than a sample, are smoothed.
- The mix is still turned down as a whole where it would clip (a `volume` above 1).
- The tool's guide (`src/core/definition.ts`), the README and the CHANGELOG do not say any of this
  yet, so a model does not know the words until they do.

## Tests

`test/test_spatial_sound.ts`: every formula above as numbers; a source crossing a still camera and
a camera passing a still source, each sample of the mix against `placedGains` of where they then
are; `near` and `far`; `volume` alone and with a place; that two mixes and two builds are the same
samples and the model is left standing where it stood; that a line with none of this is mixed as
before; and each warning and error.
