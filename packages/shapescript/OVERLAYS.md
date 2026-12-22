# Overlays

An `overlay` block at a script's root draws on the screen, not in the scene: over the picture,
after postprocessing, the same wherever the camera is. One block is one of four things: `text`, a
`shape`, a `chart` or a `counter`. A script takes up to 16. Lengths are pixels of a frame 1080
high (a 4K frame doubles them), times are seconds, and there is one field a line.

[`examples/overlays/overlays.shape`](examples/overlays/overlays.shape) uses every kind.

```shapescript
overlay {
  text "銀河鉄道の夜"
  font "Noto Sans JP"
  weight 700
  size 84
  by word
  stagger 0.18
  rise 40
  y 0.14
  safe auto
  start 0.4
  fadeIn 0.5
  end 7.5
  fadeOut 0.5
}
```

## Every overlay

| Field              | Default        | What                                                        |
| ------------------ | -------------- | ----------------------------------------------------------- |
| `x`, `y`           | `0.5`, `0.85`  | Where, from the top left (0, 0) to the bottom right (1, 1)  |
| `align`            | `center`       | `left`, `center` or `right`: which part of it stands at `x` |
| `size`             | `64`, or `1`   | Text: pixels a line. A shape or a chart: a scale            |
| `color`            | white          |                                                             |
| `start`, `end`     | `0`, none      | When it is there. With no `end` it stays                    |
| `fadeIn`           | `0`            | How long it (each unit of it) takes to enter                |
| `fadeOut`          | `0`            | How long it fades before `end`, all of it together          |
| `rise`, `slide`    | `0`            | Enters from this many pixels below, or to the right         |
| `pop`              | `1`            | Enters from this scale                                      |
| `stagger`, `order` | `0`, `forward` | Seconds between units, and `forward`, `reverse` or `center` |
| `safe`             | none           | The margins: see [Safe areas](#safe-areas)                  |

Entrances ease out. A unit is the whole overlay, unless `by` cuts a text into several or a chart
has several bars. An overlay with no `end` holds the scene until its last unit is in.

## Kinetic text

`text`, `font` and `weight` are as before; `by` cuts the text into the units `stagger` brings in:

- `by grapheme`: what a reader takes for one character. A kana with its dakuten, or an emoji
  sequence, is one.
- `by word`: words, cut with the platform's dictionary (`Intl.Segmenter`), so Japanese needs no
  spaces: `銀河鉄道の夜` is 銀河 / 鉄道 / の / 夜. Spaces and punctuation stay with the word before
  them, and an opening bracket with the one after.
- `by line`: each line of a text of several.

Units stand exactly where the uncut text has them, so adding `by` moves nothing at rest. Up to
128 units an overlay.

## Shapes

```shapescript
overlay {
  shape rect
  width 900
  height 150
  radius 24
  color #101830
  y 0.14
}
overlay {
  shape line
  x 0.25
  y 0.24
  to 0.75 0.24
  thickness 4
  fadeIn 0.8
}
```

`shape rect` (with `radius` for round corners) and `shape ellipse` take `width` and `height`.
`shape line` runs from `x`, `y` to `to x y` and is drawn on over `fadeIn`; its ends follow the
frame, so it underlines the same title in every aspect. Overlays are drawn in the script's order:
put a plate before the text on it.

## Charts and counters

```shapescript
overlay {
  chart bars
  values 3 5 4 8 6 9
  width 520
  height 240
  gap 0.3
  fadeIn 0.6
  stagger 0.12
}
overlay {
  counter 12800
  text "{} km"
  separator ","
  duration 2.5
  size 110
}
```

- `chart bars`: each bar grows from the baseline over `fadeIn`, `stagger` apart. `gap` is the part
  of a bar's slot left empty (0.25). Values are 0 or more.
- `chart line`: drawn through its points once, over `fadeIn` (1 second without). `thickness` in
  pixels.
- Both fill a `width` by `height` box (600 by 300), from 0 (or the least value of a line) to
  `max`, which is the greatest value unless given. Up to 64 values. Give two charts one box and
  one `max` to lay a line over bars.
- `counter N` counts from `from` (0) to N over `duration` (1 second), easing out, with `decimals`
  places and an optional thousands `separator`. `text` is what is around the number, with `{}`
  where it goes. Digits are as wide as each other, so the number does not shake as it counts.

## Safe areas

A film cut for 16:9, 1:1 and 9:16 is one script. `safe` gives an overlay margins: `x` and `y` are
then measured inside them, and the overlay is scaled and moved to stay whole inside them, whatever
its size and alignment.

- `safe auto`: 5% all round on a wide frame, 6% on a square one, and on a tall one 6% at the
  sides, 12% above and 20% below, where a phone app draws its own controls.
- `safe 0.05`, `safe 0.05 0.1` (sides, then above and below) or `safe 0.06 0.12 0.06 0.2` (left,
  top, right, bottom): fractions of the frame.

A frame is tall (`portrait`) under 9:10, wide (`landscape`) over 11:10, and `square` between.
`portraitX`, `portraitY`, `portraitSize` and `portraitSafe`, and the same for `square` and
`landscape`, replace `x`, `y`, `size` and `safe` in that frame:

```shapescript
overlay {
  counter 12800
  size 110
  align right
  x 1
  y 0.8
  portraitY 0.86
  portraitSize 90
  safe auto
}
```

Without `safe` an overlay is placed in the whole frame, and only narrowed to 96% of its width, as
before.

## For a viewer

The engine does not draw overlays; a viewer does, as ShapeScript's MCP view does for the screen
and for a movie. `sceneInfoOf(model).overlays` gives each overlay's `sprites` (shapes to
rasterize once, with their box), and `overlayFrame(overlay, time, width)` gives what to draw at a
time in a frame `width` wide and `OVERLAY_HEIGHT` (1080) high: each sprite's centre (y up), its
scale along its own axes, its turn and its opacity.
