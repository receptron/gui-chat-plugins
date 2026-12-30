---
name: mulmo3d
description: Create, inspect, and revise Mulmo3DScript (.shape) scenes, CLI first. Use for local checks, PNG previews, storyboard and before/after sheets, motion review, independent blind A/B review, craft recipes (materials, cell-pattern noise shaders such as cracked ice and stone joints, one-function GLSL shading, a GLSL overlay painted over a material, camera, lighting, nature, characters, particles), WAV audio, Chromium setup, and handoff to MulmoTerminal Canvas or ChatGPT View. An MP4 file only when the user explicitly asks for one.
---

# Mulmo3D

Keep one editable .shape file in the workspace. Prefer the `mulmo3d` CLI wherever it runs: it is the only way you see a frame. The MCP server draws no pictures. For a large scene, change the relevant lines and recheck. Preserve the user's source and existing exports: the CLI never overwrites a file, so give each output a new name.

"Make a video", "make an animation" or a movie (動画を作って, アニメーションを作って) asks for the scene, not a file: check it, look at PNG frames, and deliver it in the current host (see Deliver). Do not run `movie`, encode a preview MP4 or set up FFmpeg unless the user explicitly asks for a downloadable video file, an export or an MP4 (動画ファイル, MP4, 書き出し, ダウンロード).

Choose one presentation tool for the destination, even when both are listed.

- MulmoTerminal Canvas: use the local mulmoterminal_render tool `presentShapeScript` with `title` and either `script` (source) or `path` (existing file). Keep local work local. If unavailable, report the missing render tool and provide the .shape file. Never fall back to remote upload automatically.
- ChatGPT View: use the Mulmo3D MCP tool `present_shapescript` and its private link when available. Remote draft and upload IDs belong to that service.

## Get the CLI

Use Node.js 22+. Try `npx --no-install mulmo3d --help` locally. If missing, run `npm install @gui-chat-plugin/shapescript@latest` in the workspace or use the kit.

`get_mulmo3d_cli` lists `mulmo3d.mjs`, `SKILL.md` and optionally `mulmo3d-webgpu.mjs`. Download by URL or chunks (`file`, `offset`, follow `next`). Verify size and SHA-256 before execution. Never paste the bundle into chat. Replace `npx --no-install mulmo3d` below with `node /path/to/mulmo3d.mjs` for the kit.

Run `mulmo3d doctor --json` for dependencies (optionally `--fonts <dir>`), `setup` for instructions, `docs [topic]` or `examples [topic]` offline. `check` and `audio` need no browser. MCP alone cannot run the CLI.

## Browser

`render` and `inspect` draw in headless Chromium through Puppeteer 25. It needs WebGL 2: the CLI tries the GPU, then software rendering by itself.

```sh
npx --no-install mulmo3d setup --install
```

This installs Puppeteer 25 and Chrome Headless Shell under `MULMO3D_HOME` (default `~/.mulmo3d`). Alternatively install `puppeteer@25` locally and run `npx puppeteer browsers install`, or point `PUPPETEER_EXECUTABLE_PATH` to a working Chrome.

Test a small frame first:

```sh
npx --no-install mulmo3d render scene.shape --time 0 --width 320 --height 180 -o probe.png
```

Fix missing browser or WebGL 2 as indicated. Never disable sandboxing or use unsafe GPU flags. If the WebGPU sidecar, adjacent `webgpu@0.6.2` and adapter are available, `render --backend webgpu` works without Chromium. Read preview warnings. If no renderer works, use `check` and report that no frame was seen.

## Reuse published parts

Pin each part. For effects use `--kind sound` (8.106+) or design one locally via `get_feature("sound parts")`. Trigger with `sound Tap { time .2 }`.

```sh
npx --no-install mulmo3d search "ocean waves" --kind shader --json   # or --kind shape, --category nature
npx --no-install mulmo3d fetch "author/slug@1.0" --json
```

`fetch` prints usage, options, author and licence. Keep its pinned `import "author/slug@1.0" as Alias` in the source for CLI and MCP. Commands resolve imports from share.mulmocast.com once, then use the local cache (`MULMO3D_CACHE_DIR` or user cache). No imports means no network. `--offline` reports missing parts with the fetch command. Each part owns its PNGs, even when names coincide.

**Multiple surface images (CLI 8.42.0+, MCP 0.28.0+).** Import each pinned part once and repeat its alias. The former eight-import and 200,000-byte expanded-source limits are removed. MCP still limits the original script to 200,000 UTF-8 bytes and the CLI limits each fetched definition to 200,000 bytes.

For local images use `texture "wall.png"` and `texture "roof.png"` on the corresponding shapes. Repeat the same bindings for every CLI command. A cube tiles the image once per unit. Use `decal` to fit a full façade image to a single face.

```bash
mulmo3d check scene.shape --texture wall.png=wall.png --texture roof.png=roof.png
mulmo3d render scene.shape --texture wall.png=wall.png --texture roof.png=roof.png -o preview.png
```

For MCP, pass each local PNG in `textures` as `{"name":"wall.png","data":"<PNG base64>","surface":true}` on check, present and authorized share calls, including when sharing a draft. Omit images carried by imports. Only send surface images the user agrees to publish. Publish each part with its own named maps, then import it in the scene. For an independently streamed LOD part, put one static `lod` block inside the export and use separate PNGs such as `near.png`, `medium.png` and `far.png` in the matching levels. The View fetches only the selected levels. CLI fetch and ordinary linked CLI commands cache all maps for offline use. Set `part.priority` to an integer from 0 to 100 (default 0). After reserving visible coverage, the View spends remaining memory on higher priorities first, then nearer tiles. Use `update` with the existing work ID when explicitly asked to publish a revision, then pin the exact returned version. Each PNG may use up to 4,000,000 bytes, 2048 pixels per side and 3,000,000 pixels. Count local and imported images together against 128 MiB decoded (width × height × 4 bytes each). MCP additionally limits directly supplied images to 32 MiB decoded and the host may impose a smaller transport limit. Use pinned imports for large sets of pictures.

**Indexed geometry and tile viewers (8.44.0+).** For many textured faces, use one `mesh` per material and atlas. Put `texture "texture.png"` and two blocks in the mesh. In `vertices { … }` give one literal X Y Z U V row per vertex, UVs 0–1 from bottom left. In `faces { … }` give one counterclockwise triangle per line as three zero-based indices. Split vertices at UV seams. Alternatively replace both blocks with `geometry "wall.bin"`. M3D1 is ASCII M3D1, uint32 vertex and triangle counts, five float32 values per vertex, three uint32 indices per triangle, all little-endian. Limit 16 MiB per file.

```sh
mulmo3d check building.shape --geometry wall.bin=wall.bin --texture texture.png=atlas.png --bundle-geometry portable.shape
mulmo3d render portable.shape --texture texture.png=atlas.png -o view.png
```

Repeat `--geometry NAME=PATH` for each local file. Use the bundled script for presentation or authorized sharing. Send the PNG separately. Split parts if the base64 pushes MCP input past 200,000 bytes.

**Streaming parts (8.46.0+).** Use a separate named PNG in each near, medium and far level of one exported static lod block. With publication permission, send the images as `textures` entries with `name`, Base64 `data` and `surface:true` to share_shapescript. Use `part.priority` (integer 0–100, default 0) or `priority` on a CLI tile. Visible coverage comes first. Smaller `distance / (1 + priority / 100)` wins detail upgrades. Actual distance selects eligible levels. Direct pinned placements in the streaming View load only selected levels. Normal CLI imports cache every map for offline use.

For small alternatives use `lod { near 150 { … } medium 500 { … } far { … } }` with each level on its own line. This loads every level. For large static worlds use `mulmo3d tiles tiles.json` and serve the output directory over HTTP, or add `--standalone` for an offline HTML file (128 MiB total input assets). Budget 128 MiB decoded for tiles (256 MiB on supported interactive desktops). A minimal manifest is `{"tiles":[{"id":"A","bounds":[-1,-1,-1,1,1,1],"levels":[{"until":50,"script":"near.shape","geometry":{"wall.bin":"wall.bin"},"textures":{"texture.png":{"file":"atlas.png","width":512,"height":512}}},{"script":"far.shape"}]}]}`. Use relative files, world-space bounds and static geometry. Use real PNG dimensions. Add top-level `camera` (one camera block as a string) and `duration` (seconds) for timeline playback. **Only when the user explicitly requests an MP4 file**, use `mulmo3d tile-movie standalone.html -o shot.mp4 --fps 24 --width 1280 --height 720` for a silent movie.

In CLI 8.23.0 or later, a part listed by `search` with `terrain: true` brings its survey. Import it directly. The CLI and MCP load the ZIP for that version automatically. Both accept one terrain part per scene and refuse a textured part alongside it. Before working offline, run `mulmo3d fetch "author/slug@1.0"` while connected to cache the definition and ZIP. Only publish a terrain part with permission to redistribute the entire archive, including any routing data.

For a `terrain { … }` written in the script itself, give the user's own ZIP (`height.f32`, `surface.u8` and `terrain.json`, at most 12 MB) to each command: `npx --no-install mulmo3d check scene.shape --terrain course.zip`. The file is read locally and sent nowhere. Do not give `--terrain` with an imported terrain part: it brings its own, and the command refuses both. In MCP the same script takes the ZIP as `model_id` from `upload_model`.

With imports, the line numbers in errors and warnings count the linked script, where each import line is its part's block: find the place by the `source` text beside the line. `check --json` lists the imported parts as `parts`. Keep the CC BY 4.0 attribution when you deliver. Only exact versions are imported: never `@latest` or a URL.

Without that CLI, use `search_parts` and `get_part`, keep the pinned `import` for MCP, and in a local preview copy replace the import line with `define Alias` followed by a space and the returned `definition`. Use CLI 8.51.0 or later for volumes and 8.53.0 or later for six-argument density functions or volume noise helpers.

**Generators (ジェネレーター, 街並み).** With CLI 8.29.0 or later, a generator is a shape made from named inputs: `search --kind generator` finds one, and `fetch` lists its `inputs` (name, type and default) in place of `options`. Import it and call it as any part, setting only the inputs to change. It may be called in a `for` loop or a `scatter`:

```shapescript
import "author/building@1.0" as Building
for lot in 0 to 9 {
  Building {
    position (lot * 12 - 54) 0 0
    floors (2 + lot % 4)
    variant (lot + 1)
  }
}
```

To offer one, write `export define Building generator { ... }` with at least one `option` (up to 32). Each default is a constant number, a vector of two to four numbers, or text, written from numbers and the options above it. Feed a `variant` input to `seed` inside the block so each call can differ and still repeat. See `examples/world/blocks.shape` in the package.

For example, if you name a particle effect `Sparks`, use `particles Sparks {}` for its defaults. Use `particles Sparks { position 2 1 0 }` for a second instance at a different location. Use `water Alias {}`, `surface Alias {}` or `volume Alias {}` for those effects. To offer a new effect, write a self-contained `export define` and show it in the scene. Publish only on explicit request.

**Surface (8.34.0+).** Use `Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)`
with a direct `return Surface(base, 0.0, vec3(0.0), .35, .8, 1.0);`.
In order these are linear RGB, signed bump height, additive linear emission (HDR allowed),
roughness and metallicity (both clamped to 0–1), and coverage (literal 1.0 in opaque mode).
In 8.35.0+, set `coverageMode blend` in the named shader to allow variable coverage.
The final alpha is opacity times coverage clamped to 0–1. Two blended layers multiply
their coverage. Transparent surfaces do not write depth. Standard transparency sorting
and shadow limitations apply. For hard holes in a single Surface material, use `coverageMode cutout` (8.36.0+).
Pixels with opacity times coverage below 0.5 are discarded. The rest are opaque
and write depth. Use a light with shadows enabled to project the same pattern.
Keep the material simple and use a single layer, without textures, vertex colours,
refraction, displacement maps or toon shading. Cutouts do not alter mesh geometry or collisions.
Use `opacity` for uniform transparency. An overlay adds height and emission.
The uppermost Surface sets roughness and metallicity. A vec3 or vec4 overlay preserves both.

## Named shader defaults (8.33.0+)

Reuse an earlier five-argument shader or pinned import. The only lines inside a variant are the parent and four new defaults. Publish the variant with `export define` when requested.

```shapescript
define Cedar shader {
 material Bark
 params .045 8 .08 .005
}
cylinder { material Cedar }
```

## Swarms (群れ)

With CLI 8.31.0+, use up to four top-level `swarm` blocks for neighbors that steer together. Define a small static model facing +X, with +Y up. Start with a few members and short duration before checking a dense school. The spawn box only sets starting positions. Optional `tail "tail"` swings a shape named `tail` around its local Y axis at the joint. Use a fixed seed for repeatable seeks. Up to 500 members in total and 20 seconds per swarm. Only built-in Boids is available.

```shapescript
define Dart {
  cube { size .2 .045 .05 }
}
swarm Flight {
  model Dart
  count 80
  seed 42
  spawn box(4 4 4)
  duration 8
  behavior Boids
}
```

## Iterate

```sh
npx --no-install mulmo3d check scene.shape --json
npx --no-install mulmo3d render scene.shape --time 0 --width 640 --height 360 -o opening.png
npx --no-install mulmo3d render scene.shape --times 3.99,4,4.01 -o cut-frames
npx --no-install mulmo3d render scene.shape --time 0 --pass depth -o depth.png
npx --no-install mulmo3d inspect scene.shape --time 0 --json
npx --no-install mulmo3d benchmark scene.shape --times 0,1,2 --json
npx --no-install mulmo3d audio scene.shape -o mix.wav
```

For fine distant patterns, try `render --supersample 2` (4× internal pixels, colour PNGs only).

`check` exits 0 when the script builds, and an error names its line. Fix errors, then motion warnings. For a switch, use keys with `ease hold`. For repeating particles, keep each one hidden across the reset. For a smooth fast movement, increase only its sampling steps, within the scene budget. Informational notes alone require no retry.

Choose times within the scene (`duration` from `check`) and look at frames around cuts, fast motion and focus changes. Compare mesh and triangle counts and the memory estimate before and after simplifying repeated geometry. A local estimate cannot predict a remote limit exactly. When a picture does not explain itself, draw one pass of it with `render --pass`: `depth` (16-bit grey, nearer the brighter; add `--depth-range near,far` so several frames share one scale), `normals`, `object-id` (each named object in its own colour), `shadows` (needs a `light` with `shadow true`) or `lighting`. `inspect --time T --json` draws that frame in the same browser and lists every object with its `name`, `pixels`, `coverage`, `visible` and `bbox`: use it to find a named part that is hidden, off-screen or too small. Name the parts you want to tell apart.

When a scene is slow, run `benchmark` before simplifying. It times the build in Node, the browser's startup, the first frame and each frame after it apart, and `bottleneck` names the phase that costs most, with `advice`. Act on that phase: a costly `startup` or `firstFrame` is paid once a command, so ask for several frames in one command; costly `frames` want a smaller frame or less drawn. Compare runs on the same machine only. Without a browser the answer is partial: `ok` is `false`, the build is timed, `render` and `bottleneck` are `null`, `renderError` says why, and it exits 1. Do not read a bottleneck into that: install the browser and run it again.

## Review in pictures

With CLI 8.24.0 or later (`mulmo3d --help` lists them), three commands look at a whole scene in one call. Use them at each milestone: after blocking, after lighting and materials, after motion, and before delivery.

```sh
npx --no-install mulmo3d storyboard scene.shape -o sheet.png
npx --no-install mulmo3d compare before.shape after.shape -o pair.png --json
npx --no-install mulmo3d analyze-motion scene.shape --subject hero --json
```

- `storyboard` draws sampled frames as one contact-sheet PNG: read composition, lighting continuity and cuts from a single image.
- `compare` draws both scenes at the same timestamps, side by side. `--json` gives, for each time, `changedFraction` and `meanAbsoluteError` (RGB), both 0 to 1: near 0 means the edit did not show, and a large value on a small edit means something else moved. Each scene is drawn with its own camera: to compare like with like, keep the `camera` block and every `seed` identical in both files yourself. Nothing locks them for you.
- `analyze-motion` samples the scene and reports, as JSON, what is seen of its objects over time and around cuts. `--subject NAME` selects the object with that `name`: give each lead one. Read the report before trusting motion you only saw in stills.

All three take `--frames N` (2 to 32; default 8, or 16 for `analyze-motion`) or `--times 0,1.5,3` (1 to 32 times, in place of `--frames`), `--width` and `--height` of one tile (default 384 by 216), `--terrain`, `--offline`, `--fonts` and `--json`. The two sheets take `--columns N` (default 3 for `storyboard`, 1 for `compare`). They need the same browser as `render`. They write PNG or JSON only: no video, and nothing is published.

Loop: change one thing, `check`, `compare` against the copy from before the change, and keep the edit only if the picture improved.

### Grow fibres on curved meshes (8.107.0+)

Use `strands surface` for fur or velvet on a static mesh with normals
in WebGPU or WebGL. In the Tufts example below, replace `strands gridXZ` with
`strands surface`, use `sphere { material Tufts }` and use `p` in place
of `p.xz` in the coverage pattern (change `vec2 cell` to `vec3 cell`).
Set `params.x` to at least 1. Its square controls roots per square scene
unit. The optional `surfaceMask up` keeps roots where local normal Y exceeds
0.5. Both `grow` and `shade` receive the interpolated root normal.
Check for shell fallback above the 50,000-root budget. To compare custom
growth and shadows, render `demos/materials/WindShadow.shape` at 1 and 3
seconds with `--backend webgpu` and `--backend webgl`. The tips and their
shadows change direction together while the roots stay fixed.

### Animate strand tips and revisit suspect frames (8.41.0+)

Use `strands gridXZ` on a cube with `surfaceMask up` as below. Add these
lines inside its shader definition for flexible tips. Each root receives
a stable seed. The centerline offset in scene units is limited to
`maxBend` and held at zero at the root. The fourth value is half-width
limited to `maxWidth`. Use 1–8 segments (default 1). Give the scene a
duration for playback. Match the wind separately in the mid-distance
shell mask. See `demos841/wind.shape` for two instances sharing a clock.

```shapescript
segments 4
maxBend .02
grow "vec4 grow(vec3 root, vec3 n, vec4 params, float time, float layer, float seed) {
 float sway=.018*sin(time*3.14159265+root.z+seed)*layer*layer;
 return vec4(sway,0.0,0.0,.006*(1.0-layer));
}"
```

With `storyboard` or `compare --json`, join a continuity hint's
`inspectTimes` with commas and rerun with `--times` in place of the
movie window. This includes the peak of a flash and surrounding samples.
With `--around`, use zero-based `fromFrame`, `toFrame` and, for flashes,
`peakFrame` to locate the issue in a movie.

### Inspect a repair and render individual fibers (8.40.0+)

Run `mulmo3d compare before.shape after.shape --around 50 --fps 25 --frames 5 -o pair.png --json`.
Look at `continuity.resolved`, `continuity.persisted` and `continuity.new` alongside the actual
images. Check `continuity.skipped` for cuts or unequal durations. A finding disappearing
only describes the sampled frames. Recheck between frames if needed.

For a short pile on a cube top use a named shader with `surfaceMask up` on the cube.
The first distance in `lod 2 8` selects crossed, tapered triangles close to the camera.
Farther away the shells take over, then only the base remains. Set `params.x` to the
number of roots per unit along each axis and `maxWidth` to the half-width at the root.
This first grid mode is static. Use modest densities and check warnings for fallback.

```shapescript
define Tufts shader {
 color .13 .36 .04
 params 60 .39 0 0
 shells 10
 thickness .05
 strands gridXZ
 maxWidth .006
 lod 2 8
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {
  vec2 cell=fract(p.xz*params.x)-.5;
  float mask=1.0-step(params.y*(1.0-.8*layer),length(cell))*step(.001,layer);
  return Surface(base*(.5+.75*layer),0.0,vec3(0.0),.85,0.0,mask);
 }"
}
cube {
 material Tufts
 surfaceMask up
 size 1 .04 1
}
```

### Inspect a movie frame or a material transition (8.39.0+)

Use `mulmo3d storyboard scene.shape --around 60 --fps 30 --frames 5 -o sheet.png --json`
to see frames 58 through 62. For a repair, use the same options with
`mulmo3d compare before.shape after.shape`. The frame index starts at zero.
The window defaults to five samples at 24 fps and clips to available frames.
Choose an odd window of 3–31 and omit `--times`. No movie is encoded.

For positive `shells` in a named shader, add `lod 0 12` to hide the extra layers
at 12 scene units and beyond. The pile thins over the final 10% of the distance
(10.8 to 12 in this example), with the same transition in shadows. The base remains.
The first number is reserved
for a future near representation. Use 0 ≤ near < far. Distance is measured
to the nearest point of the transformed mesh bounds. Split very large surfaces
into tiles if distant parts need to lose detail independently.

### Inspect continuity and shell placement (8.38.0+)

Run `mulmo3d storyboard scene.shape --times 0,.04,.08,.12 -o sheet.png --json`
around a suspected jump. Read `continuity.findings` and sample the suggested
`recheck` times before changing a shot. A near-duplicate can be an intentional hold or a
loop. Samples at most 100 ms apart can flag abrupt changes and isolated flashes.
Declared cuts between samples are skipped. Changes between samples can still be missed.

For a layer of moss on top of a rock, put `surfaceMask up` after `material Moss` on
the shape. Use a shader with positive `shells`. Where the local unit normal has
Y ≤ 0.5 the rock keeps the constant material without the pattern or extra layers.
Rotating the rock rotates the mask with it.

### Compare a revision against a previous winner (8.37.0+)

After recording a verdict for an audition or review, run
`mulmo3d refine takes revised.shape --from-key private.json --key repair-key.json -o repair`.
Use the original working directory and keep the duration unchanged. The previous winner must
still match its source and rendered sheet. The new blind pair uses the same brief, dimensions,
crop and sample times. Give reviewers only the new review directory, then use `verdict`
as before. Keep both keys private.

### Materials and placement (8.37.0+)

- For angle-dependent reflections on scales or coated metal use a `finish` block with
  `iridescence 1` (strength 0–1), `filmThickness 390` (1–2000 nm) and `filmIOR 1.46`
  (index 1–3), one per line. Either optical parameter enables the film by default.
- For short pile on a static single-material mesh use `shells 12` (0–32 extra layers)
  and `thickness .02` inside a named shader with a sixth argument `float layer` after
  time in `Surface shade`. The original surface has layer 0 and the outermost layer has 1.
  Keep the base covered and narrow the coverage towards the tips. Positive shell counts
  require positive thickness and use cutout. Budget warnings indicate reduced detail.
- From 8.48.0, `density N` replaces `count` in scatter. Floor(area × N) candidates
  precede exclusion and minSpacing. For a reusable forest, put one scatter with
  density and no surface inside an exported material. Apply it directly to a
  primitive, indexed mesh or parametric surface. It plants only upward faces.
  Use a static prototype of primitives, tubes or indexed meshes with optional
  lod. Publish as kind material. For example the following defaults mean
  .08 candidates/m², 2 m gap, ±20% size variation and seed 42.

```
export define Grove material {
 color .1 .2 .05
 params .08 2 .2 42
 scatter {
  density params.x
  minSpacing params.y
  size 1 - params.z 1 + params.z
  seed params.w
  turn 1
  cone {
   position 0 2 0
   size 2 4 2
  }
 }
}
cube {
 size 30 .02 30
 material Grove
 params .1 2 .2 42
}
```

## Screen-space foliage LOD (8.50.0+)

For fine plants place one `lod` directly in the material's scatter. Keep the
same local origin and height across levels. A near model can carry grains,
the medium one wider blades and the far one a broad clump in averaged colours.
The renderer selects one level per root. Use the same material vertex function
to carry a gust across all levels. See `demos/vertex/RiceLOD.shape`.

```
export define Field material {
 scatter {
  density 12
  seed 42
  lod {
   near pixels 180 { cone { size .18 1 .18 } }
   medium pixels 60 { cone { size .24 1 .24 } }
   far { cube { size .28 1 .28 } }
  }
 }
}
cube {
 size 4 .01 4
 material Field
}
postprocess {
 samples 4
 temporal .6
}
```

The thresholds are positive and descending in framebuffer pixels per local
unit at the origin, including scale, depth and zoom. A fixed per-root offset
spreads switches across ±12%. All variants are built in memory. Compatible
opaque meshes batch by level. Distant scattering materials soften normals
and broaden highlights. Keep existing distance syntax for streamed tiles.

Use `samples 4` for edges. Optional `temporal` (0–0.9, default 0) blends
clamped history on consecutive live frames with a fixed camera. Two extra
half-float targets are needed. A changed camera, resize, seek, pause, loop
or gap above 150 ms invalidates history. Motion blur, stills and CLI movie
frames do not accumulate history. For supersampling, render at twice the
width and height and downsample the result.

## Vertex replay (8.78+)

For baked cloth use `render scene.shape --vertex-cache take.json -o replay.html`. JSON has version 1, name, linear RGB color, fixed triangle indices and frames of {time, positions} (seconds from 0, flat XYZ). Check with `check --vertex-cache take.json --json`. Local only. MCP presentation omits this mesh.

## Wind and vertex deformation (8.49.0+)

Add `wind` directly on the shape carrying a scattering material, even when
the imported part predates wind. The prototype stays static. Each plant bends
on the GPU with its own world-space phase and a shared scene clock.

```shapescript
import "snakajima/bamboo-grove@1.0" as BambooGrove
cube {
 size 20 .02 20
 material BambooGrove
 params .4 .85 .2 42
 wind {
  direction 1 0 .3
  amplitude .6
  period 12
  wavelength 15
  stiffness 2.5
 }
}
```

Defaults are direction (1,0,0), amplitude .6 scene units, period 12 seconds,
wavelength 15 scene units and stiffness 2.5. Amplitude zero stops wind.
Direction must be nonzero. The wave travels along the normalized direction.
The offset grows as the positive fraction of prototype height raised to
stiffness. Put roots at local Y=0 and use intermediate vertices for bending.

Set `gust 1` inside the wind block for narrow travelling fronts with lateral
sway. The blend ranges from 0 (original wind, default) to 1. For matching
`tree` and untyped `grass`, set `wind .8`, `gust 1`, `period 6` and
`duration 6` on separate lines directly in each block. Set `period 6` on
the scatter wind too. Use the same wavelength (default 15) and +X direction.
Each plant samples at its world root. Tree and grass retain their original
non-looping motion in partial blends. See `scripts/experimental/fixtures/gust.shape`.

For other motions put one `vertex` block inside an exported material or
directly on a primitive, indexed mesh or parametric surface. A shape's
`vertex` or `wind` replaces the material's deformation. On a scattering
material it affects the copies only. The four numbers inside `vertex`
default to zero and are independent of material and density parameters.

```
export define Pulse material {
 color .16 .51 .72
 vertex {
  maxOffset .12
  duration 4
  params .1 4 7 0
  glsl "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) {
    float phase = 6.2831853 * (fract(time / params.y) + seed);
    return n * (params.x * sin(params.z * p.y + phase));
  }"
 }
}
sphere {
 detail 64
 material Pulse
}
```

Use the exact signature and the same restricted math as `shade`. The position
`p` is relative to the plant root or shape origin, in world axes and scene
units. `root` is that origin in world space, `n` the original world normal,
`time` the scene time in seconds and `seed` a fixed value in [0,1) per placement.
Return a world-space offset. The renderer limits its length to the required
positive `maxOffset` and treats nonfinite offsets as zero. Wind adjusts
normals analytically. Custom deformation estimates the lighting normal with
two extra samples along the surface, holding the input normal fixed. Depth
and shadow passes need just the center offset. Geometry exports, picking
and collisions use the original vertices. No extra vertices are generated.
Opaque copies eligible for instancing can share a draw even with different
seeds. Use `root.xz` for a wave across a field and `seed` for local variation.

With no other animation, the longest wind period or time-dependent vertex
duration supplies the timeline (default 12 seconds, positive, up to 3600).
Custom functions always receive absolute seconds. Choose a periodic formula
for a seamless loop. The built-in wind and custom gust examples are in
`demos/vertex/bamboo-wind.shape` and `demos/vertex/bamboo-vertex.shape`.

- In `scatter`, try `exclude abs(site.x) < 2` to leave a path clear and `minSpacing .72`
  to thin accepted sites in 3D. Both reduce the count without replacement. Use the existing
  `spacing` when you need retries.

### Check a detail at full resolution (8.36.0+)

Use `--crop x,y,width,height` on `review` or `audition` to examine a small feature
at identical pixel coordinates across all candidates. The origin is the top left
of each frame. Render a full sheet first to locate the feature. Keep the feature
inside the rectangle at every chosen time. For example, to check the centre of
a 1280 × 720 shot at two times, add `--width 1280 --height 720 --times 0,2 --crop 480,240,320,240`.
The crop must be at least 128 × 72. The full frames still count towards the rendering limit.
Give each review its own output directory and private key.

### Compare competing shots (8.35.0+)

When framing or lighting is uncertain, keep the subject, seed, timing and action fixed.
Make two to six versions of the same duration. Change one decision per round.
Use shared sample times, including the hardest instant for the subject to read.

```bash
mulmo3d audition wide.shape low.shape high.shape --times 0,2,4 --brief "Enter the city at dusk with the central tower in sight" --key private.json -o takes
mulmo3d verdict takes --pick C --reason "The tower remains visible above the moving foreground"
mulmo3d verdict takes --key private.json --json
```

Give a fresh reviewer only the brief and anonymous sheets inside `takes`.
Keep the key, input names and scripts private until the choice is recorded.
The letter and reason above illustrate the format. Record the actual reviewer's decision.
If no independent reviewer is available, offer the sheets for review and label any self-assessment.
Keep the selected source. To fix one problem, edit a copy of that shot and compare it
against the winner with `review`. No step invokes a remote model or renders a movie.

## Independent review

You wrote the change, so you are not its only judge. With CLI 8.27.0 or later, at a milestone or when an edit is a matter of taste, hand it to a reviewer who has seen neither script nor the edit: a fresh agent with none of this conversation, or the user. The CLI prepares the pair and records the answer. It calls no model.

```sh
npx --no-install mulmo3d review before.shape after.shape --brief "A product shot of a glazed vase" --key ../review-keys/vase.json -o pair
npx --no-install mulmo3d verdict pair --pick B --reason "the reviewer's words"
npx --no-install mulmo3d verdict pair --key ../review-keys/vase.json --json
```

1. **Prepare.** `review` writes `pair/A.png` and `pair/B.png` (each scene's storyboard at the same times) and `pair/review.json` (the brief and the question). Which sheet is the scene after the change is random, and is written only in the `--key` file. Keep the `camera` block and every `seed` identical in both files, as for `compare`.
2. **Keep the key separate.** The key goes outside `pair` (the command refuses one inside it), in a place the reviewer is not given. Do not open it, and do not look at the sheets to work out the order before the answer is recorded: you cannot leak what you do not know. Pass `--seed N` only to replay an earlier review.
3. **Write the brief blind.** `--brief` says what the scene is for, in the user's terms. Leave out the change, what you hoped it would do, and both file names.
4. **Hand over the directory alone.** Give the reviewer `pair` and nothing else: not the scripts, the diff, the key, this conversation or your opinion. Ask them to read `review.json`, look at both sheets, and answer with one letter and a reason. For a fresh agent, that is its whole prompt.
5. **Record, then unblind.** Run `verdict pair --pick … --reason …` with the reviewer's letter and words, unedited. It is recorded once and never overwritten. Only then run `verdict pair --key …`: `picked` says `before` or `after`.
6. **Act on it.** If `before` was picked, the edit did not help this reader: revert it or try again, and do not re-run the review until the answer suits you. Report the pick and the reason as the reviewer's, one judgement of two sheets and not proof. Say who reviewed. If no independent reviewer was at hand, say that the change was reviewed by its author only.

With an older CLI, a second party can copy two `storyboard` sheets to `a.png` and `b.png` in an order they keep from you; the rule is the same, the order stays away from whoever judges.

## Craft recipes

Each line below is supported syntax, one field per line in a block. Confirm details with `get_feature`. Change one recipe at a time and `compare`.

**Materials.** Scale to the object: `noise … scale 1` draws patches about 0.1 wide and `grain AXIS scale 1` a ring about 0.05 wide, so lower the scale for large walls and raise it for small props. Edges: nothing real is razor sharp, so wrap a hero cube in `bevel` to catch a highlight. Wear: blend a darker second colour and raise roughness.

```
define Worn shader {
  color .55 .5 .45
  roughness .8
  noise color .3 .27 .24 scale 3 bump .4 seed 7
}
bevel {
  radius .03
  segments 3
  cube {
    name "crate"
    material Worn
  }
}
```

`material wood` with `grain y scale .4` runs along a board's length. `finish { clearcoat .8 }` is lacquer or car paint. `material gold` or `silver` needs a floor and side light to reflect. One `define Name shader { … }` reused by many shapes keeps a set consistent.

**Camera.** Write an explicit `camera` with `position`, `target` and `fov` (half-turns: .2 to .3 is a normal lens, under .15 a long lens for portraits and products). Put the subject off centre with foreground, subject and background at three depths. For a move, use `key T position … target …` lines with `ease smooth`, and `key T cut …` for a cut. Render both sides of each cut. Depth of field: `postprocess` with `focus` at the camera-to-subject distance and `aperture 2` to `5`; `rackFocus 1 3 9` shifts it. With CLI 8.27.0 or later, name the subject in place of measuring: `postprocess { focus "hero" / rackFocus 1 3 "rival" / aperture 4 }` (slashes are newlines) keeps a named object sharp as it or the camera moves, and racks to another. Either end may be a name or a distance, and a name no object has is an error at the `postprocess` line. `analyze-motion --subject hero --json` then says where the lens is: `report.focus` at each time and `focused` on each sample. While a rack is under way, between its two times, no subject is the focused one, unless both ends name the same object. Render a frame either side of the rack.

**Lighting.** Three roles: key, fill, separation.

```
sky { ibl .6 }
light { color .25 }
light {
  orientation 0 .2 .2
  color 1 .95 .85 2
  shadow true
}
light {
  area 2 1
  position -2 3 2
  target 0 1 0
  color .7 .8 1 6
}
postprocess {
  look cinematic
  ao 1
}
```

Any light that is not ambient replaces the defaults, so keep the ambient line. Warm key against cool fill reads as depth. Check `render --pass shadows` and `--pass lighting` when a frame is flat. In a large scene frame the shadow: `shadow { center 0 0 0 / radius 4 }` (slashes are newlines).

**Architecture.** Work in metres: a door is about 0.9 by 2.1, a storey about 3. Give walls thickness and cut openings with `difference`. Repeat a `define`d bay with `for`. Bevel what the camera is close to, add `noise` at a low scale for plaster or stone, and put a ground under it. `cottage` is a built-in to study.

With CLI 8.32+, use `accept elevation > 0` and `scaleBy 1 + abs(site.x)` on separate lines inside `scatter`. Both read local `site`, `siteNormal`, `elevation`, `slopeDegrees` and zero-based `siteId`. Rejected candidates leave gaps.

**Nature.** Start from built-ins: `sky`, `volume`, `water`, `tree`, `grass`, `terrain`, `snowfield`. Vary every repeat: a different `seed` per `tree`, and for rocks, flowers or debris a `scatter` with `size .7 1.3`, `turn 1`, `align` and `spacing`. Add `wind` so nothing is frozen, and `fog .03` in `postprocess` for distance. A scene has at most 16 natural effects.

**Optical planes (8.52.0+).** Use `water` for a sea, or a root `surface` for
custom reflection, refraction and waves. The plane starts flat in XZ, facing +Y.
For a vertical mirror facing +Z, set `orientation 0 0 -.5` and `reflection 1`.
For a pond try the following and place a stone below its surface to see refraction.

```shapescript
export define Pond surface {
  size 6 5
  reflection .025
  refraction .9
  ior 1.333
  absorption .6 .12 .04
  depth 4
  drops 1
  seed 17
  duration 8
}
surface Pond {}
```

Use `rain` for fine ripples, `drops` for expanding rings and `amplitude` for waves.
Keep `drops * radius² * lifetime <= 1` (defaults 0, .22 and 1.2).
For `k = sqrt(drops * lifetime)`, keep `ceil(width * k) * ceil(height * k) <= 16384`.
Publish a root optical plane with kind `shader`. The GLSL return type `Surface`
belongs to a separate material feature.

**Local plume replay (8.107+).** For a simulated plume use `fluid-bake wind.json -o wind.plm` with local Dawn. Example settings are `{"grid":48,"frames":180,"wind":[0.45,0.1]}`. Place one smoke or steam volume without glsl or advection, with duration 6 for 180 frames at 30 Hz. Use `render scene.shape --volume-cache wind.plm -o Mist.html` for offline WebGL playback. PNGs and movies support both backends. The cache cannot travel through present or share. Preview the procedural fallback separately before presenting the source.

**Volumetric atmosphere (8.51.0+).** Use `volume` with an explicit cloud type and set the sun with `sky`.
The old `clouds` keyword is for playback only.

```shapescript
sky { sun -.45 .35 -1 }
volume {
 type cumulonimbus
 position 0 12 -8
 size 50 24 40
 seed 42
 density 1.2
 erosion .8
 scattering 1
 anisotropy .65
 wind 2 0 .3
 shear .4
 lift .2
 swirl .15
 duration 12
 quality medium
}
```

Types are `cumulus`, `cumulonimbus`, `cirrus`, `lenticular`, `mammatus`,
`stratocumulus`, `supercell` and `sea` (cloud sea). For local mist or plumes
choose `fog` (default), `smoke` or `steam`.

```shapescript
export define MorningMist volume {
 type fog
 color #ddeeff
 density .15
 falloff .8
 noiseScale 4
 wind .3 0 0
}
volume MorningMist {
 position 0 2 0
 size 100 8 100
}
```

Use `volume Alias { }` after importing a pinned volume preset. The box stays
fixed. Position is its centre, size its dimensions. Check an opaque landmark
in front, inside and behind the box. Transparent geometry can sort incorrectly.
Linear HDR compositing includes the water mirror and approximate built-in
cloud shadows. Keep seeds fixed and check explicit CLI times, including a
frame inside the box. Set duration to cover the shot (default 12 seconds).
Use root-level `for` loops for many volumes. Keep boxes tight and reuse cloud
seeds and proportions to save memory. The renderer culls offscreen boxes and
adapts detail to projected size. Depth ordering across batches is approximate
when more than twelve volumes overlap. Start with
`low` (25% per axis, 32 steps) or `medium` (50%, 64). Try `high` (75%, 96)
or `cinematic` (100%, 192) for final frames.

For a procedural volume, use `glsl` to replace the preset density with a
multiplier clamped to 0–32. Here `params` sets spatial frequency and speed.

```shapescript
volume {
 params 2 .4 0 0
 glsl "float densityAt(vec3 p, vec4 params, float time) {
   return .5 + .5 * sin(p.x * params.x + time * params.y);
 }"
}
```

`p` is relative to the box centre in scene units minus `wind * time`.
Use the restricted `shade` expression subset. No textures, loops, derivatives
or extra function definitions. Default `fog` evaluates the field directly.

**Custom cloud lighting (8.53.0+).** Choose a cloud type and the following
signature for cached self-shadowing. Wind and direct `time` dependence
can both require cache updates as the scene advances. For static clouds,
set `wind 0 0 0` and omit `time` from the result to reuse lighting.
Density is per scene unit. Lower it for large clouds. Use `uvw = p / size + .5`
for normalized detail (wind may shift it outside 0–1). Use the seed in the
expression to vary the pattern. Here `params` sets frequency, lower and upper
thresholds and bias.

```shapescript
export define SunlitPuffs volume {
 type cumulus
 density .35
 wind .12 0 0
 params 4 .38 .62 0
 glsl "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed) {
   vec3 q = uvw * params.x + vec3(.17, .23, .31) * seed;
   float shape = 1.0 - 2.0 * length(uvw - .5);
   float field = shape + fbm(q) - .5 + params.w;
   return smoothstep(params.y, params.z, field);
 }"
}
sky { sun -.45 .35 -1 }
volume SunlitPuffs {
 size 28 14 24
 seed 42
}
```

Both density signatures accept `noise3D`, `worley3D`, `fbm`, `ridgeNoise`
and `turbulence` (one `vec3` to a float in 0–1). Warp coordinates with
`curlNoise` (one `vec3` to a signed `vec3`).

Cloud techniques adapted from [Cloud Lab](https://github.com/lovisdotio/cloud-lab/tree/ca81df1)
by Lovis Odin (MIT).

**Characters.** `rig humanoid { name "hero" / height 1.7 }` (the slash is a newline), `rig anime { animeHead { } }` or a `vrm`. Name each one, stand its feet on the ground, light the face with the key and keep the eyes in the upper third. A `vrm` is not drawn by the CLI: review framing with a rig stand-in and say that the avatar itself was not seen. Run `analyze-motion --subject hero` to confirm the lead stays in frame.

**Particles.** `particles glow { … }` at the root, against a dark background: `rate` (or `count` with `burst`), `life`, `scale .01 .04`, `brightness .2 1`, `color`, `gravity`, `wind`, `drag`, `seed`. Start sparse and dim, and add `bloom .4` in `postprocess` only after that. `particles trail { follow "comet" }` follows a named `animate` block. `check` warns when a repeating piece shows its reset.

**Shaders.** A shader is a named material: `define Frost shader { … }` holds material lines such as `color`, `roughness`, `metallicity`, `glow` and `noise`, and is used as `material Frost`. `export define` makes it a part. `search --kind shader` finds published ones. The only shader code is one `glsl` function (below): no whole GLSL program and no JavaScript.

**Cell patterns.** With CLI 8.25.0 or later, `noise pattern cells` draws the edges between seeded 3D cells in place of patches: ice cracks, stone joints, veins, scales. `color` is the edges' colour, `bump` cuts them into the surface, and a cell is about 0.1 wide at `scale 1`. Make it as an exported shader so it can be reused:

```
export define CrackedIce shader {
  color .62 .84 .96
  roughness .12
  noise pattern cells color .95 .98 1 scale 4 seed 5 bump .3
}
sphere {
  name "ice"
  material CrackedIce
}
```

Test it: `check` first (an error on the `pattern` line means an older CLI: update it, or drop `pattern cells` for plain patches), then a small `render` close enough to count a few cells across the object. To tune, copy the file, change only `scale`, `seed` or `bump`, and `compare` the two. The pattern is solid, so edges meet around corners and move with the shape; exports and thumbnails show the plain colour. Reuse it: `material CrackedIce` on every shape of the set in this file, and once published on explicit request, `import "author/slug@1.0" as CrackedIce` in any scene, found with `search "cracked ice" --kind shader`. An imported one draws the same.

**GLSL function.** With CLI 8.26.0 or later, a material takes one `glsl` line: a literal string holding exactly one pure function with this name and signature. `p` is the object-space position, `n` the normalized object-space normal, `base` the linear diffuse RGB, and the result is the diffuse colour. The string may span lines, and `glsl none` removes it.

```
export define Stripes shader {
  color .9 .5 .2
  roughness .5
  glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }"
}
sphere {
  name "ball"
  material Stripes
}
```

`check` validates the function and refuses anything else, naming the line: another name or signature, a second function, a `main`, or a string built from an option or variable. An error on the `glsl` line itself with a valid function means an older CLI: update it, or drop the line. Use literal floats (`6.0`, not `6`). Reach for it only when `noise`, `noise pattern cells` and `grain` cannot make the pattern. Render a close frame and `compare` it with a copy without the line to confirm what it drew. It is published and imported like any shader, and a shape inside an exported shape may carry a `glsl` line too: the function is validated again wherever it is imported.

**GLSL height (凹凸, relief).** With CLI 8.28.0 or later, write the same function as `vec4 shade` to add fine relief a `noise bump` cannot draw (grooves, stitching, knurling, weave, leather pores). `rgb` is the colour as before and `w` is the signed surface height in the units of `p`:

```
sphere {
  glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }"
}
```

The height is lit by its slope and moves nothing: `w` is not an opacity, the outline stays smooth, and GLB, USDZ and STL keep the plain shape. Keep it small beside the shape (about a thousandth to a hundredth of its size) and make it a function of `p` alone: a height that reads `n` is evaluated three times a pixel. Darken the colour where the height is cut in, as real creases are. `glsl` still replaces `noise` and `grain` on the same surface, and a `finish` clearcoat stays smooth over it. An error at a `vec4 shade` line that is valid means a CLI before 8.28.0: update it. A fuller example, full-grain leather as a part:

```
export define FullGrainLeather shader {
 color .42 .13 .046
 roughness .42
 glsl "vec4 shade(vec3 p, vec3 n, vec3 base) {
  vec3 t = vec3(p.x-.46*p.y,p.y-.43*p.x,.57*p.x+.76*p.y);
  vec3 a = sin(21.0*p+sin(31.0*p.zxy+11.0*p.yzx));
  vec3 b = sin(121.0*p+1.4*sin(159.0*p.zxy+27.0*p.yzx)+a);
  vec3 g = fract(t*vec3(27.0,38.0,31.0)+.57*a+.127*b);
  vec3 e = min(g,1.0-g);
  float r = min(min(e.x,e.y),e.z);
  float grain = 1.0-smoothstep(0.0,.14,r);
  float w = p.y-.61*p.x+.032*sin(6.0*p.x+4.0*p.z)+.012*a.x;
  float fold = 1.0-smoothstep(.0,.032,abs(fract(1.57*w+.39)-.5));
  vec3 dye = base*(1.0+.06*a.x-.12*grain-.18*fold);
  float height = -.00085*grain-.0024*fold;
  return vec4(dye,height);
 }"
}
sphere {
 size 1
 detail 64
 material FullGrainLeather
}
```

**GLSL values and time (設定値, 動く模様).** From 8.29.0 add both `vec4 params, float time` in this order for adjustable patterns and scene time in seconds. Colour-only `vec3 shade` can add a sixth `vec3 viewDir` (unit vector to the camera in `n`'s frame) for grazing tint via `1.0-abs(dot(n,viewDir))`. Avoid displacement with this input. For brushed highlights use `finish` with separate `anisotropy .8` and `angle .5` lines (half-turns).

```
export define RippleWater shader {
 color .065 .24 .32
 roughness .18
 params .28 .004 6 0
 glsl "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  float wavelength = max(abs(params.x), .0001);
  float period = max(abs(params.z), .001);
  float k = 6.2831853 / wavelength;
  float phase = 6.2831853 * (time / period + params.w);
  float a = sin(k * p.x - phase);
  float b = sin(k * (.6 * p.x + .8 * p.z) * 1.7 - 2.0 * phase);
  float h = params.y * (.72 * a + .28 * b);
  return vec4(base, h);
 }"
}
animate {
 key 0 position 0 0 0
 key 6 position 0 0 0
 cube {
  position -1.05 0 0
  size 2 .02 2
  material RippleWater
 }
 cube {
  position 1.05 0 0
  size 2 .02 2
  material RippleWater
  color .04 .17 .21
  params .16 .007 3 .25
 }
}
```

Use `params` with four numbers (default zero) in a shader or after `material Name`. In 8.64+ declare four named defaults in `params {` one per line in xyzw order. Override any subset after `material Name` in a shape or variant, e.g. `params { wavelength .14 }`. `check` rejects stray params, wrong counts and four-argument heads. `params.w` is an input. Output `w` is height. Neither controls opacity.

`time` alone gives the scene no length: without an `animate` (or other motion) the scene stays at time 0 and `check` warns. Give it one, as the `animate` above does with two equal keys, and choose periods that divide the length so that it loops. To see it move, `render --times 0,1.5,3` and compare the frames, or `storyboard`: a still shows one moment. Light it for the slope: a low light opposite the camera and a low `roughness` make the highlights travel. `p` is each shape's own, so a wave does not continue from one shape into its neighbour. An error at a valid five-argument line means a CLI before 8.29.0: update it.

**GLSL overlay (重ね塗り, フジツボ, 苔, 錆, 雪).** With CLI 8.47.0 or later, a shape takes up to four ordered `overlay Name` lines after its `material`: the `glsl` function of the shader `Name` is painted over what the material gives. Use it for what grows or settles on a surface (barnacles, moss, rust, snow, dirt), and write it once for every material it goes over:

```
define Rock shader {
 color .4 .38 .35
 roughness .9
}
define Barnacles shader {
 params 14 .004 0 0
 glsl "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  float d = length(fract(p * params.x) - .5);
  float mask = 1.0 - smoothstep(.3, .36, d);
  float pit = smoothstep(.06, .12, d);
  vec3 shell = vec3(.82, .8, .72) * (.55 + .45 * pit);
  return vec4(mix(base, shell, mask), params.y * mask * pit * (1.0 - 2.0 * d));
 }"
}
sphere {
 size 1
 detail 64
 material Rock
 overlay Barnacles
}
```

`Rock` needs no change: it may have a `glsl` of its own or only a colour. `Barnacles` must be a shader with a `glsl` function (a `define`, or a pinned `import … as Barnacles`), and that function decides by itself where it lies. There is no alpha: compute a `mask` from `p` and `n` (cells, a band, `smoothstep(.2, .6, n.y)` for the top), return `mix(base, paint, mask)` for the colour and `height * mask` in `w`, so that the rock shows untouched where the mask is 0. Its `base` is the colour `Rock` gave, and its `w` is added to `Rock`'s height.

For reusable surfaces, write `export define Name material { … }` and publish one independent definition via `share_shapescript` with `part.kind` set to `material`. Use `search_parts` with kind `material`, then pin the exact reference from `get_part`. Existing surface shaders work too. Apply an import with `material Alias` or, if it has GLSL, `overlay Alias`. Texture, grain, noise, solid colour and GLSL backings work. Order is bottom to top. `overlay none` resets the stack.

A vec4 overlay returns final RGB and additive height. For local changes to reflectance, use `coverageMode mask` inside an overlay material and return `Surface(color,height,emission,roughness,metallicity,coverage)`. Coverage mixes finish and colour and scales the added height without making holes. Each overlay keeps its own params. On a static continuous mesh, opt into actual relief and shadows with e.g. `displacement .004` inside a vec4 or Surface material. The combined signed height is clamped to the sum of declared limits in scene units. For alignment use position-based heights and masks independent of the backing colour. Hard edges may split. The default is bump shading. Collision and exports keep the original geometry.

**Optimization.** Read `counts` and `usage` in `check --json` first, then `benchmark`. Many copies of one shape belong in a `scatter`: every copy draws with one geometry. With CLI 8.27.0 or later a `for` over one `define`d built shape (a `lathe`, an `extrude`, a boolean) placed on a grid, a ring or a path also holds its geometry once, when every copy is built the same: vary `position`, `orientation` and `size` on the copy, not inside the builder. `usage.vertices` in `check --json` then has the shape once and `usage.drawnVertices` every copy. Lower `segments`, `detail` and `count` on what is far away, keep `shadow true` to one light, and drop `ao`, `bloom` and `motionBlur` before cutting geometry. `compare` the result with the original to confirm the picture held.

For Japanese text pass `--fonts` with a directory of Mulmo3D font pages and check the lettering in a frame.

The CLI loads local PNGs via `--texture NAME=PATH` and images from imported parts. It does not load `vrm` or `model` files. Say which assets you could not verify locally.

For unfamiliar syntax use `get_shapescript_guide`, `search_features` and `get_feature`. For an existing private draft use `get_draft_source` with the draft ID, follow `next` and `nextAt`, and join split lines in order.

## Deliver

For MulmoTerminal, use the local Canvas tool above and report the returned filePath. For ChatGPT, call `present_shapescript` with the same source and its required assets. The server parses the script and hands it to the View, which draws it in the user's browser. An uploaded asset may still have to pass the server's validation. No picture comes back to you: never say you saw the user's View. Report what `check` and your own local frames showed.

In ChatGPT without the CLI, use `check_shapescript` for diagnostics and `present_shapescript` for the user, and say that no frame was rendered.

Give the user the exact private playback link when the tool returns one. Use `edit_draft` for small changes to a saved draft. Only publish when the user asks. Return requested files with a brief account of what you verified, and by which path. Still frames alone cannot establish audio quality or smooth playback.

## Video file, only on request

Only when the user explicitly asked for a downloadable video file, an export or an MP4. Never as a preview, a check or an extra.

```sh
npx --no-install mulmo3d movie scene.shape --fps 24 -o scene.mp4
```

`movie` draws in the same browser as `render` and takes `--start`, `--end`, `--width` and `--height`. It also needs `ffmpeg` on the PATH with H.264 and AAC (`ffmpeg -version`). If it is missing, ask before installing it (`brew install ffmpeg`, `apt-get install -y ffmpeg`), or deliver frames and `audio` separately and say so.

### Solid materials and imprints (8.54.0+)

- Use a six-argument Surface shader ending in `float time, vec4 stock` for a cut through wood or stone. Set `stock X Y Z SEED` on the shader or after `material Name`. Add `stock.xyz` to p and use stock.w as the common seed. Use the centre of each piece before separation. Keep the sampling axes aligned.
- On a five-argument Surface shader use `response .05 .6 .1 5` for depth, darkening, wet roughness and recovery seconds. On an upward-facing shape use `imprints { stamp 1 0 0 .2 1 }`. Give each stamp or wet event its own line with time, local X, Z, radius and strength. Maximum 32. Use displacement for actual dents. Keep this material free of overlays.
- For a square RGB PNG swatch use local `mulmo3d material fit ref.png --name Study -o Study.shape`. Tune an existing shader with `--template Source.shape --range x:1:8`. Bake a local shader on a unit XY plane with `mulmo3d material bake Study.shape --size 512 -o maps`. Run `mulmo3d material compare ref.png maps/albedo.png` for equal-sized inputs. Colour fitting cannot recover physical depth from a single photograph.

### Local shot checks (8.58.0+)

Try `mulmo3d reframe scene.shape --spec shot.json -o fixed.shape --min-pixels 250 --max-frames 3` for a static camera with numeric position, target and fov on separate lines. Use a fresh file. Only passing shots are written.
Use `field scatter recipe.json` for local planting or city lots. Opt into `leafPixels 3` on a tree for distant thinning or `localLights 1` in fog, smoke or steam to scatter point light.

For a standalone scene with an explicit camera, run `mulmo3d contract scene.shape --spec shot.json` with a spec such as `{"shots":[{"subject":"Hero","times":[0,1,2],"margin":0.05}]}`. Add `--min-pixels 100 --html evidence.html` to check visibility locally in Chromium. Use `optimize scene.shape -o compact.shape` to save a verified smaller source and `production init scene.shape shot.json` to start a local revision journal of explicit files. Keep original assets separately.

### Static impostors and seasonal trees (8.57.0+)

Use one static prototype inside `scatter` (including material scatter) to share an atlas among placements. A model part can export this recipe and be imported by exact version.

```shapescript
export define AutumnOak {
 impostor {
  pixels 64
  resolution 96
  views 9
  tree {
   type oak
   height 5
   seed 37
   age .9
   pruning .2
   season autumn
  }
 }
}
AutumnOak {}
```

- Set options before the model. Below approximately `pixels` framebuffer pixels across the projected bounding sphere (default 48), a camera-facing plane blends three nearby upper-hemisphere views with normal and depth information. The threshold varies by placement by up to 12%. Use 0 for the original geometry. Keep close shots and views from below on the original geometry.
- `views` is the grid side (2–9, default 7). `resolution` sets pixels per cell (16–256, default 96). Their product must be at most 1024. Each prototype uses two RGBA8 atlases. The scene allows 4,194,304 atlas pixels across prototypes and 4 million triangle projections. The client bakes on first use. Publishing stores the recipe. Expect a first-use delay for dense models.
- Use opaque static geometry with simple colors. Textured, animated, nested LOD and custom shader sources are unsupported. Keep tree wind outside the prototype. The distant atlas is static.
- On a tree, `age` runs from 0 (35% of mature height) to 1 (default). Increasing `pruning` from 0 to 1 removes lower growth. Choose `season spring`, `summer` (default), `autumn` or `winter`. Oak and birch shed leaves in winter. Reuse the seed for comparisons.

The MCP View reuses baked images across scenes in the same browser storage partition (IndexedDB, up to 64 MiB of bundles and 128 entries). This also works for imported model parts. A missing, invalid or unavailable cache falls back to local generation. Nothing is uploaded. Explicit leaf color takes precedence over seasonal palette changes.

For repeated CLI renders, prepare a local cache once. The scene must contain enabled impostors.

```sh
mulmo3d impostor bake Grove.shape -o Grove.imp
mulmo3d render Grove.shape --impostors Grove.imp --time 4 -o grove.png
```

`movie` also accepts `--impostors`. Keep the scene and assets alongside the cache. Rebuild it when the prototype order, geometry, color or atlas grid changes. A mismatched explicit file is an error. Camera and pixel threshold changes can reuse the file.

### Contact surfaces and local breakdown (8.56.0+)

A reusable root `surface` can react to a named moving object or a timed impulse. Keep scene bindings on the instance. Publish the definition with kind `shader` and use `surface Alias { … }` after a pinned import.

```shapescript
export define Pool surface {
 simulation waves
 style realistic
 size 6 5
 color .03 .24 .31
 reflection .05
 refraction .75
 caustics .7
 foam .45
 spray .6
 resolution 128
 duration 4
}
surface Pool {
 stamp .2 1 0 .28 1
 interact "float"
 contactRadius .25
 pressure .4
}
animate {
 name "float"
 key 0 position -2 .12 0
 key 4 position 2 .12 0
 sphere { size .48 }
}
cube {
 position 0 -.7 0
 size 6 .1 5
}
```

- Use one field per line. Repeat `stamp seconds x z radius strength` in local space. Strength is 0–1, with negative values down to −1 also accepted for reverse water impulses. `interact "name"` samples a unique object's origin against the resting surface at 30 Hz. Put a named proxy at a foot or wheel for contact away from a model origin. A contact is a sphere with local `contactRadius` (default .22). `pressure` defaults to .6. This visual interaction leaves the object's path unchanged. Use explicit stamps for fast impacts between samples.
- Waves use `realistic`, `ink`, `lava`, `neon` or `ice`. Set `resolution` 32–512 (longest grid axis), `propagation` .01–20 units/s, `damping` 0–1 (velocity retained each 1/60 s, default .985), `caustics`, `foam` and `spray` 0–1. Leave speed at 1. Use a visible bed and refraction for projected caustics. Caustics approximate overhead light focusing from wave curvature plus procedural detail. Wave impulses fade over a bounded 3–6 second history. Small or fast pools use a coarser stable grid. Interactive displacement needs floating-point WebGL 2 render targets.
- For ground replace the whole definition with e.g. `export define Trail surface` containing `simulation tracks`, `style sand`, `size 6 5`, `depth .18`, `recovery 3` and `duration 4` on separate lines. Styles are `snow`, `sand`, `mud`, `grass`, `rice`. Recovery is seconds, 0 keeps tracks for this playback. Ground uses snowfield dimensions, seed and detail. Grass and rice here are built-in blade patches. Water settings do not apply. Add `powder .7` (0–1) for loose snow, sand or mud thrown up on contact.
- For a putting green, add separate lines `simulation tracks`, `interact "putt"`, `contactRadius .034`, `pressure .95` and `recovery 2.4` inside a sized `grass` block with a putt. This uses the computed ball path. On surveyed `terrain` use stamps or keyed targets. Pressure darkens turf and bends generated blades without changing collision heights. Up to 16 regions share one 512² pressure atlas. Distant groups of marks get separate tiles automatically. On very long continuous tracks, split the ground into patches if fine marks disappear. On mapped grass the uppermost clipped triangle supplies the contact height.
- Use up to 16 unique targets per surface, 4096 total contacts per scene and 524288 total requested wave cells. Duration defaults to 8 seconds. Outside the finite field, contacts are ignored.
- Run `mulmo3d breakdown scene.shape --time 1.2 --width 640 --height 360 -o comparison.html` locally for an offline ten-stage comparison. Use `--json` alone for machine-readable measurements, or combine it with `-o` to save both. Wipe between neighbouring stages or inspect amplified differences. Timings include compilation, rendering, readback and encoding. Use `benchmark` for repeated timing. Generate the comparison only when requested or useful for diagnosis.

### Indirect lighting, wet floors and camera checks (8.55.0+)

- For a self-contained scene with fixed lighting, run `mulmo3d gi source.shape -o lit.shape --grid 10 --samples 96 --bounces 2` locally. Keep the original for rebaking. Pass the entire generated file to the viewer, preserving the encoded irradiance data. Compare strength 0 and 1 with exposure fixed. The bake uses constant material tints, emissive meshes and explicit directional, spot and point lights. It omits textures, sky and custom shader detail. Thin walls may leak light.
- For a wet floor put `wetness .58`, `puddleScale 1.12`, `reflection .39`, `reflectionBlur .31` and `seed 42` on separate lines inside a surface. For a stain below a named static bracket put `weathering { source "bracket" }` on a nearby wall.
- For sudden brightness or LOD changes centre a saved camera pose on the boundary and run `mulmo3d boundary scene.shape -o test --axis z --step 0.00001`. Inspect the changed regions and the control frames in both directions. The test freezes time and suppresses grain and motion blur.

### Local tools

- `production review sequence.json --jobs 2 --handoffs` groups failures by role. For tagged `"repair":"reframe"` add `--repair-out NEW_DIR` and check review.json.
- `field scatter blocks.json --verify Tower.shape --json` (repeat for named generators in metres).
- `world map.json --html walk.html` accepts `--terrain survey.zip --placements lots.json --collision mesh.json` for approximate routes.
- `material lighting normals.png albedo.png lit.png`
- Swarm steering: `steer flee 0 0 0 2 3` or `steer guide "Leaders" 2 3`.
- Only on request, `bake scene.shape new.glb` (vertex colours) or `new.usdz` (64 shades per mesh). Add --texture 512 for fine static vec3 colour patterns in either format.
- 8.62+: use `volume-slice scene.shape -o cloud.html` to inspect cached cloud density and light, or `material probe shader.shape samples.json` for CPU locals with samples like `[{"p":[0,0,0]}]`.
