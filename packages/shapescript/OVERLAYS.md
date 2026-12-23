# Overlays

An `overlay` block at a script's root draws on the screen, not in the scene: over the picture,
after postprocessing, the same wherever the camera is. One block is one of five things: `text`, a
`shape`, a `chart`, a `counter` or an `image`. A script takes up to 16. Lengths are pixels of a
frame 1080 high (a 4K frame doubles them), times are seconds, and there is one field a line.

[`examples/overlays/overlays.shape`](examples/overlays/overlays.shape) uses text, shapes, charts
and a counter, and [`timeline-ja.shape`](examples/overlays/timeline-ja.shape) lays them out as an
infographic. Besides: [images](#images), [labels that follow a part](#anchored-labels) and
[a review of a frame's text](#reviewing-a-frame).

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

| Field              | Default        | What                                                            |
| ------------------ | -------------- | --------------------------------------------------------------- |
| `x`, `y`           | `0.5`, `0.85`  | Where, from the top left (0, 0) to the bottom right (1, 1)      |
| `align`            | `center`       | `left`, `center` or `right`: which part of it stands at `x`     |
| `size`             | `64`, or `1`   | Text: pixels a line. A shape or a chart: a scale                |
| `color`            | white          |                                                                 |
| `start`, `end`     | `0`, none      | When it is there. With no `end` it stays                        |
| `fadeIn`           | `0`            | How long it (each unit of it) takes to enter                    |
| `fadeOut`          | `0`            | How long it fades before `end`, all of it together              |
| `rise`, `slide`    | `0`            | Enters from this many pixels below, or to the right             |
| `pop`              | `1`            | Enters from this scale                                          |
| `stagger`, `order` | `0`, `forward` | Seconds between units, and `forward`, `reverse` or `center`     |
| `safe`             | none           | The margins: see [Safe areas](#safe-areas)                      |
| `anchor`, `offset` | none, `0 0`    | A named part to follow: see [Anchored labels](#anchored-labels) |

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

## Images

```shapescript
overlay {
  image "logo"
  width 480
  x 0.82
  y 0.2
  safe auto
  start 1
  fadeIn 0.4
}
```

`image "name"` draws a picture the host supplied under that name (a texture asset, as for a
shape's `texture "name"`; `test-pattern` is always there), `width` pixels wide (480) and as tall
as the picture's own shape makes it, unless `height` is given. It is a still picture: it enters
and leaves as any overlay does, and nothing in it moves. `color` tints it (white leaves it as it
is). Where the host supplied no such picture the overlay is not drawn and the script is warned.
The name is told in `sceneInfoOf(model).textures`, with the textures of the shapes.

## Anchored labels

```shapescript
cube {
  name "crate"
  position 2 1 0
}
overlay {
  text "Fragile"
  anchor "crate"
  offset 0 90
  safe auto
}
```

`anchor "name"` stands an overlay at a named part of the model as the camera sees it, in place of
`x` and `y`: at the centre of the part's box, wherever an `animate` block, the script's camera or
the user's own turning has put it in the frame. `offset` moves it that many pixels right and up
of the part. `align`, the entrances and `safe` work as before: with `safe` a label stays whole
inside the margins while its part leaves the frame. A `shape line` takes no anchor. While the
part is behind the camera the overlay is not drawn, and a script whose anchor names no part is
warned.

## For a viewer

The engine does not draw overlays; a viewer does, as ShapeScript's MCP view does for the screen
and for a movie. Everything it needs is exported from `@gui-chat-plugin/shapescript` and touches
no DOM. `sceneInfoOf(model).overlays` gives each overlay's `sprites` (shapes to rasterize once,
with their box), and `overlayFrame(overlay, time, width, anchor?)` gives what to draw at a time
in a frame `width` wide and `OVERLAY_HEIGHT` (1080) high: each sprite's centre (y up), its scale
along its own axes, its turn and its opacity.

```ts
const width = (OVERLAY_HEIGHT * canvas.width) / canvas.height;
for (const overlay of sceneInfoOf(model).overlays ?? []) {
  // Each frame, from the camera that frame is drawn from, after the model is posed.
  const point =
    overlay.anchor === undefined
      ? undefined
      : overlayAnchorPoint(model, overlay.anchor, camera, width);
  const draws = overlayFrame(overlay, time, width, point);
}
```

`overlayAnchorPoint` answers `{ x, y }` in frame pixels (y up), or null where the script has no
such part or it is behind the camera; an anchored overlay given no point draws nothing. An
overlay without `anchor` does not read the point, so a viewer that never passes one draws every
script without an anchor as before.

For an overlay with `image`, the viewer draws the asset on the overlay's one sprite (a `width` by
`height` rectangle) in place of rasterizing the sprite's shapes:

```ts
const asset = findTextureAsset(overlay.image, assets); // undefined: draw nothing
const map = textureFromAsset(asset, overlay.image);
const [left, bottom, right, top] = overlay.sprites[0].box;
const mesh = new THREE.Mesh(
  new THREE.PlaneGeometry(right - left, top - bottom),
  new THREE.MeshBasicMaterial({ map, color: overlay.color, transparent: true }),
);
```

## Reviewing a frame

`reviewOverlays(overlays, time, width, anchors?)` reads one frame without drawing it:

```ts
const overlays = sceneInfoOf(model).overlays ?? [];
const anchors = overlays.map((o) =>
  o.anchor === undefined
    ? undefined
    : overlayAnchorPoint(model, o.anchor, camera, width),
);
const review = reviewOverlays(overlays, time, width, anchors);
// review.bounds[i]:  [minX, minY, maxX, maxY] of overlay i, or null while it draws nothing
// review.outOfFrame: [{ overlay: 2, box, past: [left, bottom, right, top] }]  pixels past each edge
// review.collisions: [{ overlays: [0, 3], box }]  two texts' boxes, and where they overlap
```

- It judges text and counters only. Shapes, charts and images are measured (`bounds`) and not
  reported: a plate under a title, or one that bleeds off the frame, is meant.
- Boxes, not glyph outlines: a collision is two boxes overlapping by more than half a pixel, for a
  reviewer to look at. Mid-entrance a box is of what is on screen then (`rise`, `slide`, `pop`).
- It is one frame in one aspect. Ask at the times that matter (each overlay's `start` plus its
  entrance, and wherever an anchored part moves) and for each width a film is cut to:
  `1920`, `1080` and `607.5` are 16:9, 1:1 and 9:16.
- It is pure: the same overlays, time, width and anchors give the same review. `overlayBounds` is
  one overlay's box alone.

ShapeScript's MCP server answers this review with each frame of `render_frames`, for an assistant
to read beside the picture.
