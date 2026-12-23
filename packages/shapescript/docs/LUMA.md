# The luma dissolve

A `luma` transition is a dissolve that does not happen everywhere at once. Each part of the
picture changes over to the arriving shot in the order of the **leaving** shot's brightness: its
highlights give way first and its shadows last, or the other way about. It is a fifth transition
`kind` beside `cut`, `dissolve`, `wipe` and `fadeBlack` ([TIMELINE.md](./TIMELINE.md)), and a
movie that does not ask for it is the movie it was.

```json
"transition": { "kind": "luma", "frames": 12, "order": "dark", "softness": 0.05, "ease": "smooth" }
```

| Key        | Meaning                                                                               |
| ---------- | ------------------------------------------------------------------------------------- |
| `kind`     | `luma`.                                                                               |
| `frames`   | How many frames the two shots share, as for a dissolve.                               |
| `order`    | What the leaving picture gives up first: `bright` (default) or `dark`.                |
| `softness` | 0 to 1, 0.25 unless given: how wide a band of brightness is part way through at once. |
| `ease`     | `linear` (default) or `smooth`, as for the others.                                    |

`order` and `softness` are refused on any other kind, and `direction` on this one.

## On the timeline

A luma dissolve is **timed exactly as a dissolve** of the same `frames`: the same overlap, the
same shots at the same source times, the same `progress`, and layer weights of `1 − progress` and
`progress`. Only how a compositor mixes the two pictures is different. The compiled transition
and every sampled frame of it carry `order` and `softness`, the defaults filled in:

```ts
sampleMovieFrame(timeline, 138).transition;
// { kind: "luma", from: 0, to: 1, progress: 0.5384…, black: 0, order: "bright", softness: 0.25 }
```

## The pixels: `lumaDissolve`

`lumaDissolve(out, from, to, progress, { order, softness })` is the one compositor, shared by the
offline renderer's page and the editor's preview. It needs no DOM: a picture is
`{ data, width, height }` with RGBA bytes row by row, which an `ImageData` is.

```ts
import { lumaDissolve } from "@gui-chat-plugin/shapescript";

const from = ctx.getImageData(0, 0, width, height); // the leaving shot, drawn
// … draw the arriving shot …
const to = ctx.getImageData(0, 0, width, height);
lumaDissolve(from, from, to, layer.weight, sample.transition); // the arriving layer's weight
ctx.putImageData(from, 0, 0);
```

For each pixel of `out`:

1. The leaving pixel's luma `L` is `(54 R + 183 G + 19 B) / 256 / 255` (Rec. 709, on the stored
   values), from 0 to 1. Its place in the order is `k = 1 − L` (`bright`) or `k = L` (`dark`).
2. An edge travels from 0 to `1 + softness` as `progress` goes from 0 to 1. The pixel's share of
   the arriving picture is `smoothstep((progress × (1 + softness) − k) / softness)`.
3. Each of the four channels is the leaving value moved that share of the way to the arriving one.

What holds, and `test/test_movie_luma.ts` checks:

- **Endpoints.** At `progress` 0 the result is `from` exactly and at 1 `to` exactly, at any
  softness, and a progress outside 0 to 1 (or not a number) is the nearer end. `softness: 0` is
  one step of 8-bit brightness wide, the hardest edge that still keeps this.
- **Order.** At any moment a brighter leaving pixel is at least as far along as a darker one
  (`dark`: the other way). The order is read from the leaving picture alone, so it is fixed while
  both shots move under it.
- **No jumps.** A pixel only ever moves towards the arriving picture, and by no more in one step
  of progress than `1.5 × (1 + softness) / softness` times that step.
- **Sizes.** `from` and `to` may differ in size from `out` and from each other: each is read at
  the pixel nearest to `out`'s. `out` may be `from` or `to` itself where it is the same size.
- **Bounds.** Only `out`'s `width × height` pixels are written. A picture that is not whole
  numbers of pixels, has more than `MAX_LUMA_PIXELS` (36 million, past 8K) or has fewer bytes
  than its size needs throws a `RangeError` before anything is written. It allocates four small
  index tables and no picture.

## Choosing the values

- A picture's brightness seldom spans all of 0 to 1, so the change is over sooner than `frames`
  where the leaving shot has no shadows (`bright`) or no highlights (`dark`), and starts later
  where it lacks the other end. In the sample below the first join looks finished about three
  quarters of the way through its 12 frames. Give it a few more frames than a dissolve would get.
- `softness` near 0 is a hard, graphic edge that follows the shapes in the leaving shot; 0.25 is
  a soft burn; at 1 it is close to a plain dissolve that leads with the highlights.
- The mix is in stored (sRGB) values, as the plain dissolve's is.

## In the tools

- **`render-movie.ts`** composites it in its page with `lumaDissolve`, each scene drawn over the
  ground first. Motion blur (`--shutter`) averages whole composited frames, so it applies as to
  any transition. Nothing is asked on the command line: the movie's JSON says it.
- **The editor** lists `luma` under **Transition**, and shows the order and the softness for a
  shot that arrives by one. Its preview uses the same `lumaDissolve`. The saved file has `order`
  and `softness` only where they are not the defaults.
- **`compile_movie`** (the MCP tool) accepts and returns it as `compileMovie` does.

## A sample

`examples/movie/watch/luma.movie.json` is the watch film's edit with its first two dissolves made
luma dissolves: bright first at the default softness, then dark first, hard and eased.

```sh
cd packages/shapescript-mcp
yarn tsx scripts/render-movie.ts ../shapescript/examples/movie/watch/luma.movie.json \
  --size 640x360 --from 5.25 --to 6.25 --silent -o /tmp/luma.mp4
yarn verify-editor   # the editor in a real Chromium, a luma join among its checks
```
