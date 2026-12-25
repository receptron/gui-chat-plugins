# A render beside a reference picture

An opt-in helper: one PNG with a reference picture and a render side by side, each under a label,
for whoever has to say where the render differs from what it was meant to match. Nothing calls it
by default, and no tool, schema or picture changes for a caller that does not use it.

```ts
import { readFile, writeFile } from "node:fs/promises";
import {
  compareWithReference,
  renderShapeScriptStill,
} from "@gui-chat-plugin/shapescript/render";

const { png } = await renderShapeScriptStill({
  script,
  width: 960,
  height: 540,
  lighting: "default",
  zoom: 1,
});
const reference = await readFile("reference.png");
const compared = await compareWithReference(png, reference);
// compared.order is ["REFERENCE", "RENDER"]
await writeFile("compared.png", compared.png);
```

`src/export/compare.ts`. Exported by `./render`, and by the main entry too: the module is pure
(no DOM, no Node, no dependency; the platform's `DecompressionStream` and `CompressionStream`), so
a caller that cannot load `./render` (a Worker) uses the same code.

## What it takes

`compareWithReference(rendered, reference, options?)`. Each picture is a PNG as a `Uint8Array`,
as base64 text (what `renderShapeScriptSheet` and `renderShapeScriptStill` answer), as a
`data:image/png;base64,` address, or as pixels already read (`{ width, height, data }`, RGBA).
**No address is fetched and no file is read**: a string that is a URL or a path is refused. The
caller reads its own files.

| option            | default             |                                                              |
| ----------------- | ------------------- | ------------------------------------------------------------ |
| `order`           | `"reference-first"` | or `"render-first"`: which is on the left; the labels follow |
| `maxOutputBytes`  | 4 000 000           | the most bytes of the comparison's PNG                       |
| `referenceLimits` | `COMPARISON_LIMITS` | `{ maxBytes, maxSide, maxPixels }` of the reference          |
| `renderLimits`    | `COMPARISON_LIMITS` | the same, of the render                                      |

`readComparisonPicture(input, what?, limits?)` reads one picture alone, for a caller that must
refuse a bad reference before it spends a render (MCP's `render_frames` does).

## What it draws

- **One scale, both shapes kept.** Both panels have one height, the render's own (at most 1024):
  the render is never enlarged, and a reference of another size is brought to it. Each is as wide
  as its own shape makes it; neither is stretched, cropped or padded. Made smaller by a box
  average, larger by the nearest pixel. Transparency is drawn over white.
- **Labels in order.** A dark band above each panel says `REFERENCE` or `RENDER`; an 8-pixel gap
  is between them. The answer says the same as data: `order` (the labels left to right) and
  `panels` (each one's label, place, size and the size of its source).
- **Bounded output.** At most 2048 pixels wide; past that the panels' height is less. If the PNG
  is past `maxOutputBytes` the panels are made smaller (×0.7 at a time) down to 64 pixels high,
  and past that the comparison is refused rather than answered too large.

## What it refuses

A `ComparisonError` (`isComparisonError(cause)`, told by its name across copies of the module)
whose message is one sentence naming the picture ("the reference picture is …"):

- before anything is decoded: not bytes or text, more than `maxBytes` (8 000 000; base64 is
  measured before it is decoded), not base64, a `data:` address of another kind, a URL or a path;
- from the header, **before a byte is inflated**: not a PNG, a side over `maxSide` (4096), more
  than `maxPixels` (2048 × 2048), a side under 16, one side over 8 times the other, a colour type
  or bit depth PNG does not have, interlacing (Adam7);
- while reading: a chunk past the end or with a failed check, no end, pixel data that does not
  inflate, is shorter than the header says or **longer** (the stream is stopped at the header's
  size, not read through), a row filter or a palette index that does not exist;
- an `order` or a `maxOutputBytes` that is not one, and a comparison that cannot fit its bytes.

All 8-bit, 16-bit, palette, grey and keyed-transparency PNGs are read; 16 bits are shown as 8.

## Limits

- It shows; it measures nothing. No difference image, no score, no alignment: the two pictures
  are not registered to each other, and a reference framed differently is simply beside the
  render. Whoever looks says what differs.
- PNG only, and not interlaced. No JPEG, WebP or animated picture, and no video: nothing here
  edits or reads one.
- The labels are the two fixed words; there is no caption of the caller's.
- Colour is copied as stored: no gamma, ICC profile or colour space is applied to either picture.
- `renderShapeScript` (the tool, `executeRenderShapeScript`) does not take a reference: an
  assistant has no bytes to hand it, and reading a path is the host's to offer. A host composes
  after the tool, as above.
- Memory: a picture at the default limits is read into about 16 MB of pixels, after up to twice
  that while it is inflated (a 16-bit RGBA one). A caller short of memory gives smaller limits.
- The decoder is a second one in this repository (`shapescript-mcp/src/png.ts` reads textures):
  kept apart so that nothing existing changed. Folding the two is a later change.

## In MCP: `render_frames` `compareWith`

`@gui-chat-plugin/shapescript-mcp`'s `render_frames` takes an optional `compareWith`: the
reference PNG as base64 text, at most 1 500 000 bytes, 2048 pixels a side and 3 000 000 pixels (a
character picture's limits). It is read, and refused with `No frames were drawn: …`, before the
script is built or a renderer asked. The answer then has a **second** picture after the frames,
the reference on the left, at most 3 000 000 bytes, with `structuredContent.comparison`
(`{ made: true, width, height, order, panels }`). Where the comparison cannot be made (the
renderer's sheet cannot be read, or it cannot fit) the frames are answered as usual, the text says
why, and `comparison` is `{ made: false, reason }`. Without `compareWith` the answer is unchanged.

The right panel is the whole picture of the frames, tile labels and all, so it is clearest with a
single time. The reference is used for that call only: not saved, not sent to the renderer, not
shown in the view. The host's file inputs (`openai/fileParams`) do not carry it.
