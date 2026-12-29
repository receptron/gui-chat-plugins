# Indexed geometry and distance-based rendering

Use an indexed mesh to share vertices across triangles and place a whole texture atlas on a surface. Use an in-scene `lod` block for alternatives small enough to load together. For a neighbourhood, a forest or a survey larger than the display budget, the CLI can make a separate HTML viewer from a tile manifest.

## A mesh with UVs

Save this as `wall.shape` to try the built-in grid.

```shapescript
mesh {
  texture "test-pattern"
  vertices {
    -1 -1 0 0 0
    1 -1 0 1 0
    1 1 0 1 1
    -1 1 0 0 1
  }
  faces {
    0 1 2
    0 2 3
  }
}
```

Each vertex row gives X, Y, Z, U, V as finite numbers. UVs run from 0 to 1, with (0,0) at the lower left. Each face gives three zero-based indices in counterclockwise order when seen from the front. Keep each row on its own line. Duplicate a position when adjacent faces use different UVs. Leave gutters around each atlas region to reduce bleeding during filtering. A mesh can use polygon faces, indexed rows or a binary asset. Choose one representation per mesh.

To use a PNG, change the texture name to `texture.png` and pass `--texture texture.png=wall.png` to each check and render. The name in the script is a slot. Code in the model cannot fetch the file.

## Compact geometry and portable parts

Save this as `building.shape` after generating an M3D1 file and atlas.

```shapescript
export define Building {
  mesh {
    texture "texture.png"
    geometry "wall.bin"
  }
}
Building
```

```sh
mulmo3d check building.shape --geometry wall.bin=city/wall.bin --texture texture.png=city/texture.png --bundle-geometry portable.shape
mulmo3d render portable.shape --texture texture.png=city/texture.png -o preview.png
```

Repeat `--geometry NAME=PATH` for each file. The CLI resolves paths from the current working directory. On a successful check, `--bundle-geometry` writes a new script with the supplied geometry references replaced by `"m3d1:…"` base64 strings. The PNG stays separate. For reusable parts, supply `texture.png` or a separate named surface PNG per level through [authenticated sharing](../../shapescript-mcp/README.md#textured-parts-view-r47). Get permission before sharing. A separately stored local binary path will not work for another user. MCP input still has a 200,000-byte limit including the base64. Split a large part or use the tile viewer locally.

### M3D1 layout

Integers and floats are little-endian. No padding, trailing bytes or compression.

| Offset in bytes | Contents                                                   |
| --------------- | ---------------------------------------------------------- |
| 0               | Four ASCII bytes `M3D1`                                    |
| 4               | Vertex count N, uint32, at least 3                         |
| 8               | Triangle count M, uint32, at least 1                       |
| 12              | N records of five float32 values X Y Z U V                 |
| 12 + 20N        | M records of three uint32 vertex indices, each less than N |

The total length is 12 + 20N + 12M bytes, at most 16 MiB per file. Use a local origin to retain precision. See [the offline CityGML tools](../scripts/citygml.md) for creating these files and atlases from supported PLATEAU polygons or mapping a registered aerial image onto ground triangles.

## An alternative inside a scene

```shapescript
lod {
  near 150 { cube { size 2 } }
  medium 500 { sphere { size 2 } }
  far {}
}
```

At zoom 1 the camera distance is measured to the centre of the near geometry in scene units. From 150 the medium model appears. At 500 the empty far block hides the model. Omit the medium block for a single transition. The levels share placement. All variants are constructed and count toward model and texture limits.

## A separate streaming viewer

Save a manifest as `tiles.json`. Here is a minimal example with a four-second camera track. The bounds cover a building at the origin. The near file can contain the mesh from `building.shape` above, with vertices already in world coordinates. For `far.shape` use `cube { size 2 }` or another static proxy in the same place.

```json
{
  "title": "Harbour",
  "credits": "Add the data and imagery credits here",
  "camera": "camera {\n key 0 position -9 5 12 target 0 0 0 fov .21\n key 4 position 2 2 5 target 0 0 0 fov .21\n}",
  "duration": 4,
  "tiles": [
    {
      "id": "tower",
      "priority": 90,
      "bounds": [-1, -1, -1, 1, 1, 1],
      "levels": [
        {
          "until": 10,
          "script": "building.shape",
          "geometry": { "wall.bin": "wall.bin" },
          "textures": {
            "texture.png": {
              "file": "atlas.png",
              "width": 1024,
              "height": 1024
            }
          }
        },
        { "script": "far.shape" }
      ]
    }
  ]
}
```

- Each unique ID owns one world-space box [minX, minY, minZ, maxX, maxY, maxZ]. Include every level in this box. Bounds control visibility and distance. They do not reposition geometry.
- Levels run from near to far. Use strictly increasing positive `until` distances. Omit the last threshold for unlimited visibility or set it for a cutoff. Distances are measured to the closest point of each box. Prefer a cheap final level without images.
- Use relative files inside the manifest directory, with ASCII letters, digits, dots, underscores or hyphens in each path segment. Do not use remote URLs, parent paths or paths through symlinks outside the directory. Specify exact PNG dimensions. Each tile script must be static and self-contained, with assets declared per level. Resolve public parts before packaging.
- Each level supports 200,000 bytes of UTF-8 script, a total of 16 MiB of named geometry files, and up to 4,000,000 bytes per PNG. Keep PNGs at most 2,048 pixels on each side. Interactive tile viewers reserve 256 MiB for decoded textures on recognized desktops, or 128 MiB on mobile, unknown clients and devices reporting at most 4 GiB of RAM. The readout includes in-flight reservations. This budget covers textures only. Movie export and the default TileStream host API retain 128 MiB for reproducibility. A host may explicitly request up to 512 MiB via the TileStream budget option in bytes. Individual levels still need to fit 128 MiB.
- The viewer first reserves the least expensive eligible level for each visible tile, usually the coarsest. It then spends the remaining budget on finer detail up to the distance-selected level. Set an optional integer `priority` from 0 to 100 on each tile (default 0). Both passes rank tiles by ascending `distance / (1 + priority / 100)`, measured to the nearest point of the bounding box. Ties prefer shorter actual distance, then higher priority and finally tile ID. A landmark 80 m away with priority 100 ranks as 40 m. It wins over a regular block at 50 m and yields to one at 30 m. Actual distances still determine level thresholds. Only the final choices load, and prefetching uses spare capacity. If the cheapest levels across the whole collection fit only without mipmaps, the viewer disables mip generation before upload and uses linear filtering throughout. This can increase distant shimmer. Interactive playback uses 10% hysteresis around distance thresholds and looks 2.5 seconds ahead for prefetching. A tile without an affordable level can disappear.
- The optional camera is a single Mulmo3DScript `camera` block as a JSON string. Supply positive `duration` in seconds. Use explicit positions and targets. Play, pause and drag the time slider to review the move. Orbiting or selecting a preset leaves the path. Play or seek to return to it. Without a camera the normal orbit controls and presets still work.

```sh
mulmo3d tiles tiles.json
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the local viewer](http://127.0.0.1:8000/) from the same directory. The generated `index.html` reads assets over HTTP as needed. For a portable offline file, use the following command.

```sh
mulmo3d tiles tiles.json --standalone
```

The resulting `standalone.html` embeds all assets, up to 128 MiB of distinct input files before base64 encoding. It still decodes levels on demand. It does not reduce the download size of the entire collection. Generating either page requires a fresh output filename.

### Optional silent MP4

Only export a movie when a file is requested. Use the standalone page with a camera track, Puppeteer, Chromium with WebGL 2, and ffmpeg on PATH.

```sh
mulmo3d tile-movie standalone.html -o harbour.mp4 --fps 24 --width 1280 --height 720
```

The command reads only the embedded data and runs its own viewer with external requests disabled. The film camera evaluates each frame at i / fps, starting at zero, for ceil(duration × fps) frames. It waits for selected visible levels, excludes controls and uses exact thresholds without interactive history or speculative loading. Budget choices can differ from interactive playback. Duration is at most 300 seconds. Frame rate is 1 to 60. Dimensions must be even and between 16 and 4096. Choose a new MP4 path.

## Diagnose a missing tile (8.73+)

Click **Snapshot** in a newly generated viewer to pause and save a local JSON
file containing a PNG data URL and a report. It can capture an unfinished
load. For a standalone page with a camera path, capture a specific time with

```sh
mulmo3d tile-shot standalone.html --time 3 -o street.png
```

The CLI writes street.png and street.json at the movie budget, without
starting an encoder. It waits for selected tiles to settle. Check
`complete` before accepting the frame. Failed and over-budget tiles produce
an incomplete diagnostic pair, while movie export still rejects such frames.

Each tile records its ID, distance-selected level (including hysteresis in
interactive mode), budget-adjusted target and currently displayed level.
Level zero is the most detailed. A fallback may remain displayed while a
replacement is loading or failed. The states are `outside-frustum`,
`distance-cutoff`, `over-budget`, `queued`, `loading`, `failed` and
`resident`. A resident tile can still be hidden by other geometry.
`reducedForBudget` identifies a cheaper level chosen to preserve coverage.
The snapshot reads the existing selection and never fetches extra assets.

Snapshots also measure displayed geometry, including fallbacks. Each measured
tile has a `pixels` count and `boundsPx` in inclusive [left, top, right, bottom]
coordinates from the top left of the PNG (null if unseen). `visibility` is
`visible` for tiles that cover a sample. A second pass hides all visible tiles.
An unseen tile that now covers pixels is `occluded`. Others stay
`inconclusive`, including deeper layers or subpixel objects. Residency and
`complete` retain their previous meaning.

This diagnostic uses single-sample depth-tested geometry with opaque ID
colours. Transparency, alpha cutouts, shader displacement and antialiased
edges can differ from the colour PNG. The fields are absent for unmounted
tiles and for buffers exceeding 16 Mi pixels or the GPU texture dimension
limit. Only a requested snapshot pays for the extra passes.

### Compare two snapshots

```sh
mulmo3d tile-diff before.json after.json --json
```

Compare either Snapshot downloads or tile-shot sidecars locally, in either
order. No PNG or tile assets are opened. The command accepts version 1
reports up to 32 MiB with up to 10,000 unique tile IDs of at most 512
characters. Omit `--json` for a text summary.

`gained` and `lost` count transitions between zero and positive sampled
pixels for IDs present in both reports. An undisplayed tile has zero pixels.
A displayed tile without a probe is unmeasured. Missing IDs are counted as
added or removed separately. Inconclusive zero pixels can mean a tiny tile
or multiple layers of occlusion. The report distinguishes fallback geometry,
changes in displayed LOD and reductions in requested quality for budget.
Check the warnings for camera, viewport and completeness differences before
attributing coverage changes to a regression.

## Trace an obstruction

In 8.84 or later, an occluded tile can have an `occlusionSample` with the
foreground tile's `frontId` and a pixel `x,y` from the top left. The viewer
compares the original ID pass with the pass that hides visible tiles. The
sample identifies one foreground owner at one revealed pixel. Other tiles
may also cover the building. Deeper layers can remain inconclusive.
`tile-diff` reports a change of the sampled foreground as `front-sample`.
The sample pixel can move when the camera changes.

For ordinary scenes, run a local WebGL probe with named shapes.

```sh
mulmo3d render street.shape --times 0,1,2,1 --evidence -o shots
```

Each JSON beside a PNG uses the numeric object ID for `occlusionSample.frontId`.
Look up that ID in `objects`. From the second frame, `previous.visibilityChanges`
compares the object states in request order. An object with no drawables may
be a parent whose named children own the pixels. Zero pixels with insufficient
evidence are marked inconclusive. At a repeated time, `repeat.identicalPng`
compares PNG bytes to the first request at that time, even after a rewind.
No extra frames are drawn for the comparison.

## Inspect visibility offline

```sh
mulmo3d render street.shape --times 0,0.5,1,0 --evidence --preview visibility.html -o shots
```

Open the HTML offline and choose a named object. Step through the frames in
request order to compare its visible pixel count. A green outline encloses
visible pixels. When the object is fully occluded, an orange point identifies
a sampled foreground object if the probe found one. Returning to a requested
time shows whether the original PNG bytes matched. The overlays live in the
page and leave the PNGs and JSON unchanged.

The optional report embeds up to 64 MiB of encoded images and object data.
Use smaller frames or omit `--preview` for long runs. It uses the existing
WebGL inspection passes and adds no renders.
