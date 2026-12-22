# Media

What a host may add to a script's pictures and overlays, all of it opt-in: a host that does none of
this draws every script as before.

- [Video frames](#video-frames): a video the host decoded, drawn where a picture is.
- [Overlay images](#overlay-images): a picture or a video on the screen, as an overlay.
- [Anchored overlays](#anchored-overlays): an overlay that follows a named part of the model.
- [Reviewing overlays](#reviewing-overlays): which text collides or leaves the frame.

Everything here is exported from `@gui-chat-plugin/shapescript`, and none of it touches the DOM, a
file or a network.

## Video frames

A script never loads a video, as it never loads a picture: it writes a name, and the host supplies
what the name stands for. A video is frames the host decoded beforehand:

```ts
interface VideoAsset {
  width: number;
  height: number;
  /** RGBA bytes from the top row, as a TextureAsset's, and the second each is shown from. */
  frames: { time: number; data: Uint8Array | Uint8ClampedArray }[];
  duration?: number; // else the last frame is held as long as the others were apart
  loop?: boolean; // starts again after `duration`; otherwise the last frame stays
}
```

`videoAssetProblem(video)` says why one cannot be drawn, or null. It is bounded: up to
`MAX_VIDEO_FRAMES` (600) frames, `MAX_VIDEO_BYTES` (128 MiB) of pixels together, each frame within
`MAX_TEXTURE_SIZE` (2048) a side, times of 0 or more and rising. A clip of 10 seconds at 24 frames a
second and 640 × 360 is 240 frames and 221 MB: over. Decode at the size it is drawn (320 × 180 is
55 MB), or at fewer frames a second.

`videoFrameIndex(video, time)` is the seek: the last frame whose time has come, the first before
any has, the last after the end (or with `loop`, the frame that far into the next round). It only
looks up, so the same time gives the same frame whatever was asked before: a movie rendered twice,
or from its middle, is the same movie.

### On a 3D object

A video reaches a script as the texture asset of one of its frames, under its name, so `texture`,
its limits and its warnings are unchanged:

```shapescript
texture "clip"
sphere
```

```ts
import {
  astToThreeJS,
  parseShapeScript,
  seekVideoTextures,
  videoAssetProblem,
  videoTextureAssets,
  type VideoAssets,
} from "@gui-chat-plugin/shapescript";

// Decoded by the host, however it likes (a canvas, WebCodecs, ffmpeg on a server).
const videos: VideoAssets = { clip: { width: 320, height: 180, frames } };
const problem = videoAssetProblem(videos.clip); // tell whoever supplied it

const model = astToThreeJS(parseShapeScript(script), {
  textures: { ...pictures, ...videoTextureAssets(videos) }, // each video's first frame
});

// Each frame, before rendering at `time` (seconds of the model's own playback):
seekVideoTextures(model, videos, time);
```

`seekVideoTextures` writes the frame into the textures already on the model, found by their name,
and returns how many changed (0 while the same frame is still showing). The model is not rebuilt.
A texture of another size than the video is left alone. A video that cannot be drawn is left out
by `videoTextureAssets`, and the script is told its texture is missing, as for a picture.
`setTextureAssets` takes the same assets for every conversion in a realm.

The byte budget of a script's textures (`MAX_TEXTURE_BYTES`) counts one frame of a video. An
export that cannot carry a picture (STL, USDZ) draws the shape in its colour, as for any `texture`.

## Overlay images

```shapescript
overlay {
  image "clip"
  width 480
  x 0.82
  y 0.2
  safe auto
  start 1
  fadeIn 0.4
}
```

`image "name"` is a fifth kind of overlay (see [OVERLAYS.md](OVERLAYS.md) for the fields every
overlay takes): the host's picture or video of that name, `width` pixels wide (480) and as tall as
the picture's own shape makes it, unless `height` is given. `color` tints it (white leaves it as
it is). Where the host supplied no such picture the overlay is not drawn and the script is warned.
The name is told in `sceneInfoOf(model).textures`, with the textures of the shapes.

The engine does not draw overlays; a viewer does. For an overlay with `image`, it draws the asset
on the overlay's one sprite (a `width` by `height` rectangle) in place of rasterizing the sprite's
shapes, and places it as `overlayFrame` says:

```ts
const asset = findTextureAsset(overlay.image, assets); // undefined: draw nothing
const map = textureFromAsset(asset, overlay.image); // named, so a seek finds it
const [left, bottom, right, top] = overlay.sprites[0].box;
const mesh = new THREE.Mesh(
  new THREE.PlaneGeometry(right - left, top - bottom),
  new THREE.MeshBasicMaterial({ map, color: overlay.color, transparent: true }),
);
titles.add(mesh);
// Each frame: seekVideoTextures(titles, videos, time), then place mesh by overlayFrame.
```

ShapeScript's MCP view does this (`stage.supply(textures, models, videos)`).

## Anchored overlays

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
`x` and `y`; `offset` moves it that many pixels right and up of the part (pixels of a frame 1080
high, as every overlay length). `align`, the entrances and `safe` work as before: with `safe` a
label stays whole inside the margins while its part leaves the frame. A `shape line` takes no
anchor.

The viewer gives the point each frame, from the camera that frame is drawn from (after a script
camera, a camera shot or the user's own turn has moved it):

```ts
const width = (OVERLAY_HEIGHT * canvas.width) / canvas.height;
for (const overlay of sceneInfoOf(model).overlays ?? []) {
  const point =
    overlay.anchor === undefined
      ? undefined
      : overlayAnchorPoint(model, overlay.anchor, camera, width);
  const draws = overlayFrame(overlay, time, width, point);
}
```

`overlayAnchorPoint` is the centre of the part's box, projected: `{ x, y }` in frame pixels (y up),
or null where the script has no such part or it is behind the camera, and an anchored overlay
given no point draws nothing. An overlay without `anchor` does not read the point, so a viewer
that never passes one draws every earlier script as before.

## Reviewing overlays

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
