# The four-view picture of a heavy model

`check_shapescript` and `present_shapescript` answer a model that builds with four views of it
(`renderSheet` in `src/render.ts`, README "A picture of it"). Drawing has two limits, and a model
past either used to get the report alone. A model moderately past them now gets an **approximate
preview**, labelled; one far past them gets no picture, as before.

Only the sheet changes. The script, the saved draft, the shared model, the view the user sees,
`render_frames`, the card (`renderCard`) and the character views (`renderInspection`) are as they
were: the last two are still whole or not drawn. The report is of the whole model in every case.

## What is drawn when

| Model                                                                     | Picture                                   |
| ------------------------------------------------------------------------- | ----------------------------------------- |
| Up to 400,000 triangles (`MOST_SHEET_TRIANGLES`), within the pixel budget | The sheet as it always was, byte for byte |
| Up to 1,600,000 triangles (`MOST_SAMPLED_SHEET_TRIANGLES`)                | From a sample of its triangles, labelled  |
| More pixel tests than `MOST_SHEET_PIXEL_TESTS` at the usual resolution    | At a coarser resolution, labelled         |
| Past 1,600,000 triangles, or past the budget at the coarsest resolution   | None (`No picture came with this answer`) |
| No mesh (lines alone), or a model checked with a stand-in avatar          | None, as before                           |

Both reductions can apply to one model.

## The sample

- One triangle in `stride` is kept, where `stride` is the smallest whole number (2 or more) that
  brings the count to 400,000. Triangles are counted in the order the model is walked, across
  meshes, so the same model always gives the same picture. Nothing is random.
- A mesh of 64 triangles or fewer (a floor, a wall, a box) is kept whole, while such meshes are
  together no more than 100,000 triangles; past that they are sampled with the rest.
- A kept triangle of a sampled mesh is grown about its middle by √`stride`, to the area of the
  triangles it stands for. A surface stays mostly closed, but not wholly: expect pinholes, and
  edges up to a triangle's width fatter than they are.
- The memory is that of 400,000 triangles, as before. The dropped ones are stepped over, not read.

## The coarser resolution

The pixels a view would try are counted first (each triangle's box on the screen, as the
rasteriser counts them), without trying one. The first of these that fits the one budget is drawn,
once:

1. the usual: two samples a pixel along each axis;
2. one sample a pixel (about a quarter of the work; edges are stairs);
3. half the tile along each axis, one sample, enlarged to the tile (about a sixteenth).

So no more work is spent on a picture than before, and none on a picture that is then given up.

## The label

An approximate sheet has an amber band along its top reading `APPROXIMATE PREVIEW`
(`APPROXIMATE_LABEL`), 20 pixels on the usual sheet, which is that much taller (769 × 597). The
sentence beside every picture (`SHEET_CAPTION`) says what the band means and what not to read off
such a picture. `sheetPixels` returns `approximate: { stride, divide, samples }` for a caller that
wants to say more.

## Limits

- The tool's answer does not say which reduction was made or by how much: the caption is the same
  for every picture, and `mcp.ts` was left alone. The band is in the picture only.
- A sample is poor for thin parts, wire-like meshes and small holes, and for a mesh whose triangles
  differ much in size: a large triangle dropped leaves a gap its grown neighbour does not fill.
- A picture laid by texture coordinates (an `animeHead`) is stretched over a grown triangle.
- A skinned mesh still has every vertex posed before it is sampled.
- The limits are constants, not measured against a worker's clock.
