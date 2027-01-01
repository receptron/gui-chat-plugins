# Changelog

## 8.111.0

- Build the offline Yui expression study and export a static pose. CLI check, render and movie accept one explicit local GLB via `--model` on both rendering paths.

- [Local character study](docs/portrait-vrm.md) compares a built-in rig with VRM avatars, including a reference overlay and PNG export. WebGPU hosts can pass an MToon material class. VRM 0.x loading requires explicit experimental opt-in.

## 8.110.0

- [Anime portraits](docs/portrait.md) add optional cheek, jaw, pupil, skin gloss and build controls.
- [Acting](docs/acting.md) combines weighted expressions, seeded idle motion and dance as reusable motion parts with `perform`.
- [Rig contacts](docs/rig-contacts.md) add wrist and foot locks. The local `acting-review` command checks face framing, head direction and solver slip.

## 8.109.0

- Compare camera and lighting alternatives with [direct](docs/direct.md) and review every requested time before adopting a take.
- Render a local WebGPU [path-traced still](docs/webgpu-trace.md) with indirect lighting, metal and glass.
- Animate prescribed spherical obstacles in [fluid bakes](scripts/experimental/fluid/Replay.md) to push smoke and leave wakes.
- Apply a reusable turf shader to [grass](demos/materials/Links.shape) and surveyed terrain while retaining the underlying golf physics.

## 8.108.0

- [WebGPU Compute](docs/population-compute.md) handles dense vegetation wind and swarm poses. The CLI can opt
  into short local runs with up to 10,000 members.
- [Dynamic diffuse light and automatic exposure](docs/dynamic-light.md)
  support up to three screen-space bounces on WebGPU and WebGL.
- [Local WebGPU fluid baking](scripts/experimental/fluid/Replay.md) adds
  static obstacles, heat plumes and reflecting shallow-water waves.
- [WebGPU inspection](docs/webgpu-review.md) pairs object visibility with
  measured luminance and suggests checks in JSON and offline HTML.

## 8.107.0

Replay a [local plume](scripts/experimental/fluid/Replay.md) as a volume with
`--volume-cache` in WebGL and WebGPU. Grow [curved fibres](docs/surface-strands.md)
with `strands surface` in WebGPU and WebGL. WebGPU temporal filtering now reprojects moving
views and rejects stale depth. The local fracture baker accepts simple concave
slab outlines. See [CrownFall](demos/physics/CrownFall.shape) and the
[impact sound and particle example](demos/physics/Ricochet.shape).

Draw again and again without starting a browser each time: `mulmo3d render-server` keeps one browser and reads a `render` request a line, as JSON. A script that has not changed is not built again, a failed request is answered and the next is read, and its frames are the bytes `render` writes.

## 8.106.0

Create short synthesized sound effects in ShapeScript or find and import a published sound part. Schedule them by time or trigger them on physics impacts. View, WAV and movie output use the same local mix.

## 8.105.0

Bake a wind-driven plume locally with `fluid-bake`. Reuse its density with different colours and particle sizes via the [Jade workflow](scripts/experimental/fluid/EmberCells.md). Configure `morphShadow` with two to eight samples, default four.

## 8.104.0

Place compound effects at a recorded collision with `onImpact`, char and remove cloth along a tear with `burn`, and interpolate directional particle shading with `morphShadow`. The local Ember Cells converter now exports 3D fluid motion to vertex caches.

## 8.103.0

Add opt-in underwater planar reflections and convex outlines with a configurable impact point in the local fracture baker. Include standalone WebGPU experiments for a 3D plume and moving particle shadows.

## 8.102.0

Add timed phases to compound effects, particle transitions between two mesh
surfaces, and depth-based underwater fog. A local experimental baker splits
a slab into convex shards for reversible playback. See [examples](examples/vfx/README.md).

## 8.101.0

Add a painterly post effect, seeded cloth tears and an experimental local
debris baker with reverse playback. See the [examples](examples/vfx/README.md)
and the public AshSilk material.

## 8.100.0

Add directional wave trains with `breakers` and underwater transmission
with `underwater 1`. See [four examples](examples/vfx/README.md) including
the published aurora and wind ribbon parts.

## 8.99.0

Replay animated vertex color with position in v2 vertex caches. Bring
[locally simulated dye](scripts/experimental/fluid/README.md) into a lit
scene. Add a benchmark adapter check and two public material examples.

## 8.98.0

Bake directional self-shadowing into glow bursts. Reuse WebGPU particle
compute results for repeated views and skip hidden emitters. Include
two particle comparisons and two public [material studies](examples/vfx/README.md).

## 8.97.0

Morph glow particles and trails between two arrangements. Apply a seeded
curl field on WebGL and both WebGPU paths. Try OrbitMorph and CurlStream
with the new [material studies](examples/vfx/README.md).

## 8.96.0

Place effects at recorded contacts with impactPosition. Add forceField3D for
vertical and horizontal attraction. Compare both fields in PointVortex and
try two new public [material presets](examples/vfx/README.md).

## 8.95.0

Time a compound effect with start and duration, including the result of
impactTime. See [ImpactBloom](examples/vfx/ImpactBloom.shape). Add three
public presets and a standalone [WebGPU flow experiment](scripts/experimental/fluid/README.md).

## 8.94.0

Place simple geometry, finite-range point lights and volumes alongside
particle emitters in a reusable effect. See [EmberBeacon](examples/vfx/EmberBeacon.shape).
Add lightning, campfire and splash studies to the [gallery](examples/vfx/README.md).

## 8.93.0

Group particle emitters in reusable [effect parts](examples/vfx/README.md).
Place and delay each instance independently. Add a localized forceField
to solid and luminous particles on WebGL and WebGPU.

## 8.92.0

Add per-instance [motion delays](docs/rules.md), WebGPU CLI benchmark
profiles and a [leaf MSAA comparison](docs/leaf-msaa.md).

## 8.91.0

Render toon shading, hard highlights, flat colours and silhouette ink in
the WebGPU View and CLI. Animated toon scenes can now switch backends.

## 8.90.0

Keep camera-selected vegetation detail through WebGPU shadow passes and
resolution changes. Match backlit foliage transmission and render animated
smoke billboards in the WebGPU View and CLI. Keep shader parameters separate
when multiple materials reuse the same function.

## 8.89.0

Publish and import [scatter, motion and behavior rules](docs/rules.md).
Batch compatible repeated shader surfaces including wind deformation.
Add opt-in WebGPU particle compute and preserve the scene behind titles
with postprocessing in the browser View. WebGPU now evaluates bounded
vertex displacement for untextured GLSL surfaces and their masked overlays.

## 8.88.0

Add opt-in [wind transport for smoke and steam](docs/plumes.md) to WebGL
and WebGPU. Reuse [mesh definitions in rigid takes](docs/physika.md) and
try the [moving sphere and cloth demo](docs/drape.md).

## 8.87.0

Convert [external rigid tracks](docs/physika.md) into animated ShapeScript
with `rigid-import`. Compare full-frame and [trimmed exposure suggestions](docs/exposure.md)
from the same frames. The MCP View explains automatic playback resolution
changes and recovery.

## 8.86.0

Track visible pixels and foreground obstructions in a standalone
[render report](docs/tiles.md). Benchmark reports rank CPU phases after
warmup and link to their slowest frames. [Swarm obstacles](docs/swarm-steering.md)
can move at a constant velocity.

## 8.85.0

Embed a precomputed [impostor atlas](docs/nursery.md) in a reusable model
with the local CLI. Add swept [swarm collisions](docs/swarm-steering.md)
against static spheres and a spatial index for [walk scenery](docs/world.md)
to reduce the number of buildings checked during camera movement.

## 8.84.0

Trace foreground objects in occlusion probes, compare visibility across
frames and verify repeated seeks with [render evidence](docs/tiles.md).
Add optional [leaf fading](docs/thinning.md), [currents and vortices](docs/buoyancy.md)
for buoyancy bakes and local [scenery streaming](docs/world.md) for large walks.

## 8.83.0

Report per-frame shader compile and link calls in WebGL profiles. Submission
and link-status CPU times overlap the frame phases and exclude deferred work.
Set reproducible [exposure ramps](docs/exposure.md) with `exposureKey`
and obtain suggested keys from `benchmark --meter --json`.
Float spheres alongside boxes with `--ball-density`. Support bridges on
survey grids. Use optional WebGPU timestamps in MCP View Auto resolution.

## 8.82.0

Bake [buoyancy](docs/buoyancy.md) for multiple boxes on animated water.
Skip gaps between requested times when reading local physics windows.
Route above and below [bridges](docs/world.md) on explicit grids.
Use asynchronous WebGL GPU timings in the MCP View's Auto resolution mode
when available.

## 8.81.0

Search timed world routes with safe waiting and detours via `world --schedule`.
Add a [buoyancy experiment](docs/buoyancy.md) and a cedar material with
adjustable relief for distant views.

## 8.80.0

Support 2× and 4× supersampling for local PNG and movie output on WebGL and
WebGPU. Detect large brightness changes and stable intervals in metered
benchmarks. Add rotating obstacle sweeps for world navigation and a moving
tassel replay example.

## 8.79.0

Add local `vertex-pack` and gzip input for fixed-topology animation. Offline HTML
can keep replay data compressed. Compare tile visibility, resolution and budget
changes between snapshots with `tile-diff`.

## 8.78.0

Replay fixed-topology vertex samples locally, including offline HTML playback for vertex and rigid takes. Tile snapshots now distinguish visible pixels, confirmed occlusion and inconclusive measurements.

## 8.77.0

Read a local physics interval and its endpoints with `--physics-window`. WebGL and WebGPU share the same checked samples. Full replay remains the default.

## 8.76.0

Replay local M3P2 compressed physics caches with render, inspect or movie. Add paired images to offline metering reports. JSON remains image-free.

## 8.75.0

Add optional local scene metering to `benchmark --meter`. Compare brightness across sampled times in JSON or an offline HTML report, with overlays excluded.

## 8.74.0

Profile WebGL frames locally with `benchmark --profile` or save an expandable report with `--preview profile.html`. Inspect compressed pose intervals with `physics-pack` and `physics-sample`. MCP View adds optional playback resolution controls.

## 8.73.0

Add held visibility keys to animate and the Physika conversion example. Diagnose tile residency using Snapshot or `tile-shot`. Reduce foliage shimmer and trails during camera motion with WebGL temporal filtering and 4× MSAA.

## 8.72.0

Pair WebGL frames with inspection JSON using `render --evidence`. Reproject live temporal history during gradual camera movement. Add a local Physika fracture conversion example.

## 8.71.0

Direct assistants to the local MulmoTerminal Canvas or the ChatGPT View according to the requested destination. Add a local `bake-physics --json` report and a water contact replay example.

## 8.70.0

Export the physics take validator and decoder for hosts that replay saved motion.

## 8.69.0

Bake a physics block with the built-in ball solver, cannon-es or local Physika. Export solver inputs for independent Python programs. Replay validated poses with render, inspect or movie, or make a standalone HTML preview. See [the CLI example](docs/physika.md).

## 8.68.0

Draw screen-space vector overlays in the Node WebGPU preview, including animated titles and anchored labels. Add replay checks for snow and titles, and opt-in experiments for wind shelter and dispersive rain ripples.

## 8.67.0

Use shared gusts across trees, grass and scatter materials. Add local view direction for colour shaders and WebGPU support for screen-space indirect lighting and baked probe grids. Match viewport LOD, canopy filtering, deformation normals, fog and temporal sampling. Preserve screen overlays in the browser WebGPU View.

## 8.66.0

Add an opt-in Node WebGPU preview for local PNG and movie rendering. Preview validated height and Surface shaders, overlays, wind, survey ground, external PNGs, volumes, bloom and focus. The optional Dawn adapter can use software Vulkan. WebGL remains the default.

## 8.65.0

Embed static GLSL colour maps in GLB and USDZ via the export API or Vue download menu. Thin foliage in eighths and resume local review queues with validated completion logs.

## 8.64.0

Optionally supersample local colour PNGs. Name shader parameters and override a subset on shapes or published variants. Route review findings to local role queues, add an intermediate foliage density, reserve the swept bounds of moving obstacles and verify texture bindings before export.

## 8.63.0

Bake static GLSL colour to embedded PNG textures in GLB and USDZ with the local CLI. Improve CPU shader evaluation and migrate saved walks between compatible maps with an explicit old map.

## 8.62.0

Inspect cloud slices and CPU shader values, render shot pairs during local review and check paths between terrain samples with continuous static mesh clearance.

## 8.61.0

Scale interactive tile texture budgets by device. Check multiple building generators, trace terrain routes around generated footprints and optionally reframe shots during local production review.

## 8.60.0

Bake static shader colours locally with the experimental CLI bake command for GLB and USDZ. Include a growing palm example. Improve sky lighting in the source-only Dawn experiments.

## 8.59.0

Review shot sequences locally, estimate studio lighting from reference maps and steer swarms toward or away from moving targets. Check generated lots and walk a local grid with saved changes.

## 8.58.0

Check local shot contracts, compact standalone scripts and save explicit production checkpoints. Fit a static camera with bounded retries and optional pixel checks. Generate vegetation and city lots from local recipes. Compare texture spectra and fit against multiple references. Calibrate impostors, thin distant leaves and light fog, steam or smoke with point lights.

## 8.57.0

Add client-side multi-view impostors for static geometry and scatter, screen-size switching, and a local image calibration script. Cache atlas bundles offline with the core API. Adjust tree maturity, pruning and season. Bake and reuse matching scene caches with `impostor bake` and `--impostors` for render and movie.

## 8.56.0

Add interactive surfaces driven by timed stamps or named objects. Opt into GPU waves with five looks, caustics, foam and spray, or deformable ground with recovery and loose particles. Track putts and other contacts on turf or surveyed terrain. Compare cumulative render layers locally with HTML and JSON breakdown reports.

## 8.55.0

Add local diffuse GI baking with directional probes, wet planar reflections, runoff from named sources and a CLI camera boundary test.

## 8.54.0

Add stock coordinates for solid materials, timed surface imprints, adaptive refinement for static relief, and local material fit, compare and cached PBR baking commands.

## 8.53.0

Custom volume density functions can use normalized coordinates, volume size, seed and six noise helpers. Keep the original three-argument densityAt form for existing presets.

## 8.52.0

Add reusable optical surfaces with independent planar reflection, refraction, depth absorption, waves and seeded rain impacts. Existing water scenes retain their rendering.

## 8.51.1

Use volume for new clouds. CLI check accepts archived clouds with --legacy. Existing scenes retain their original rendering.

## 8.51.0

Add depth-aware volumetric clouds, fog, smoke and steam, reusable volume presets and validated GLSL density functions. Root loops can place many volumes. The renderer culls offscreen boxes, batches overlapping media in screen tiles and shares cloud fields and lighting within a GPU cache budget. Existing background clouds keep their original rendering. Cloud formations adapt Lovis Odin’s MIT-licensed [Cloud Lab](https://github.com/lovisdotio/cloud-lab/tree/ca81df1).

## 8.50.0

Select instanced foliage by projected pixel size, filter distant highlights and optionally stabilize interactive playback with temporal antialiasing.

## 8.49.0

Add per-surface wind and bounded GLSL vertex deformation for ordinary meshes and scattered material instances, including shadow passes, timeline seeking and pinned imports. Estimate lighting normals on the bent surface and batch compatible seeded copies. See the rice field example.

## 8.48.0

Scatter by surface density. Named materials can place static geometry on upward faces using per-shape parameters, seeded spacing and optional per-copy LOD. Add cedar and bamboo examples.

## 8.47.0

Publish and import reusable materials. Stack up to four overlays on image, noise, grain, GLSL or solid backgrounds. Use Surface masks for local reflectance and signed relief, and opt into GPU vertex displacement with matching shadows and bounded subdivision. CLI renders now report shader compilation errors.

## 8.46.0

Cache and namespace multiple PNGs per pinned part. Rank streaming tiles by distance weighted by optional priority after reserving visible coverage.

## 8.44.1

Reserve visible tile coverage before upgrading nearby detail. Skip mip generation in the CLI viewer when that lets the whole collection fit the texture budget.

## 8.44.0

- Draw indexed XYZUV meshes and load M3D1 files with CLI `--geometry`. Embed the data with `check --bundle-geometry`.
- Switch geometry by camera distance with `lod`. Generate streaming or standalone HTML viewers with `tiles`, including optional camera tracks and explicit `tile-movie` export.
- Add offline workspace tools for a subset of PLATEAU CityGML, atlas packing and aerial imagery on terrain.

## 8.43.0

Raise the combined decoded texture budget to 128 MiB. Share validation buffers and release temporary browser canvases after decoding.

## 8.42.0

Link independent texture maps from pinned parts and accept repeated `--texture NAME=PATH` options. Remove the import count and combined source limits.

## 8.41.0

- Bend segmented strands with a bounded `grow` function on the scene clock.
- Include suspect frames and surrounding samples in continuity review hints.

## 8.40.0

- Render tapered strands near the camera on upward-facing cube tops.
- Compare continuity findings across revisions on a shared timeline.

## 8.39.0

- Limit extra shell layers to nearby meshes with `lod`.
- Request storyboard and comparison samples by movie frame number.

## 8.38.0

- Restrict shell materials to upward-facing areas with `surfaceMask up`.
- Check rendered storyboard samples for potential freezes, jumps and flashes.

## 8.37.0

- Add thin-film optics and bounded surface shells.
- Keep scatter candidates clear of exclusion zones and enforce minimum separation without resampling.
- Compare an exact prior winner against a revision with `refine`.

## 8.36.0

- Support hard Surface cutouts and corresponding shadow silhouettes.
- Crop matching details in `review` and `audition` sheets without rescaling the pixels.

## 8.35.0

- Allow named Surface shaders to vary coverage with `coverageMode blend`.
- Compare two to six synchronized candidates with `mulmo3d audition`, record a blind decision and reveal the selected source with `verdict`.

## 8.34.0

Allow five-argument Surface shaders to vary roughness, metallicity and additive emission alongside colour and bump height. Coverage is fixed at 1.0.

## 8.33.0

- Define named variants of five-argument GLSL shaders with a parent material and four new defaults. Published variants include the original function and the new defaults in a standalone shader block.

## 8.32.0

- Filter and resize scattered copies with local position, elevation, slope, normal and stable candidate index. Changing a mask keeps surviving candidates in place.

## 8.31.0

- Animate a static model in a seeded `swarm` with Boids steering. The timeline drives the group and an optional named tail joint at a fixed simulation rate. See `demos831/shoal.shape`.

## 8.30.0

One shader's `glsl` function painted over a shape's material. See the README, "Surface colour in GLSL: `glsl`".

- **`overlay Name`**: a line among a shape's own, after its `material`. `Name` is a shader that has a `glsl` function (`define Name shader { … }`, an `export define`, or a pinned `import "author/part@1.0" as Name`), and its function is drawn over what the shape's material gives: `cube { material Rock overlay Barnacles }`, each on a line of its own. The material under it needs no change, and one overlay shader goes over as many materials as name it.
- The overlay's function is the same validated `shade`, of three arguments or five, a `vec3` or a `vec4`. Its `base` is the colour the material under it gave (its own function's `rgb`, held to 0–1, or its plain colour), so `mix(base, paint, mask)` paints where `mask` is 1 and leaves the material where it is 0. The mask is the function's own: there is no alpha, and nothing else says where an overlay lies.
- Only its colour and its height are taken. The `w` of a `vec4` is a signed height added to the height of the material under it (0 for a `vec3`, and where the function gives 0). The overlay shader's `color`, `roughness`, `metallicity`, `opacity`, `glow` and the rest are not read: the shape keeps its material's.
- An overlay's `params` are its shader's own defaults (all 0 with none). A shape's `params` line still sets its material's four and not the overlay's; for other numbers, define another shader. `time` is the scene's one time for both.
- One overlay a shape: a second `overlay` line is an error at that line. `overlay none` leaves the shape with its base material alone. The screen's `overlay { … }` block is read as before, and `overlay` stays a script's own word where it has given it a meaning.
- An error with its line: a name that is no shader, or a shader with no `glsl` function; an `overlay` in a `shader` definition (an overlay has none of its own); one in the braces of a call of a block; and a material with a `noise`, a `grain` or a `texture` under an overlay (the presets that have one, such as `wood`, included).
- Each function is held to its limits alone (2048 characters, 512 tokens). The sixteen programs a model (`MAX_GLSL_PROGRAMS`) count each pair of a material's function and an overlay's as one.
- A reader before 8.30.0 does not read an `overlay Name` line, so a host or CLI must be updated to read a script or a part with one. Scripts and parts without one are read and drawn as before. Nothing is baked into GLB, USDZ or STL.
- The skill (`skills/mulmo3d/SKILL.md`) teaches it, and `demos829/barnacles.shape` lays one `Barnacles` over a rock and a ship's hull.

## 8.29.0

A `glsl` function's own numbers and the scene's time, and a block said to be a generator; the README and the skill follow.

- **`shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)`**: the one function may take two more arguments, both or neither (four arguments are refused). `params` is the material's four numbers, whose meaning is the function's own, and `time` the scene's seconds. Either head gives a `vec3` (a colour) or a `vec4` (a colour and a height in `w`), as before: `params.w` and the height are not each other, and neither is an opacity.
- **`params a b c d`**: four numbers for the function in force, replaced all at once. In a `shader` block it may stand before `glsl` and is the material's default; a shape that names the material starts from that default each time, and a `params` line after `material` (in the shape, or on a line of a scope) is that shape's or that scope's alone: the definition and the shapes beside it keep theirs. With none, all four are 0. The values are expressions (a value of four numbers too).
- A `params` with no function to be given to, one for a `shade` of three arguments, not four numbers, or a number that is not finite as a 32-bit float is an error with its line. Another `glsl`, `glsl none`, a `noise`, a `grain` and a preset end them with the function. `params` stays a script's own word where it has given it a meaning (an option, a value, a block).
- Materials that differ only in their numbers share one program (the key is the function's text, without the numbers or the time) and have a uniform each; they are not drawn as one instanced batch. The time is one uniform a model, another model's on the same page is its own.
- **`time`** is the time the model stands at: `seekPose`'s, so a seek, a scrub, a pause, a cut, each sample of a motion-blurred frame, a still at a time and the CLI's frames all read the same seconds, and one set before the first draw is the one first drawn. A function that reads `time` gives a scene no length: with no keys after 0 it is drawn at time 0, and `check` warns. A local that reads `time` and is no part of what is returned does not count.
- In the form of five arguments, a height that reads `n` or `base` (or may) is asked at three points with `n`, `base`, `params` and `time` held; one that reads only `p`, `params`, `time` and numbers is asked once. A `shade` of three arguments is read and drawn exactly as in 8.28.0, to the letter of its shader, and `params` and `time` are still names a local may have there.
- `glsl.ts` exports `glslInfo(validated)` (`mode`, `arity`, and whether the result reads `time` or `params`); `glslMaterial.ts` takes `applyGlsl(material, source, params?, clock?)` and exports `glslParamsOf`, `glslClock` and `setGlslTime`.
- A reader before 8.29.0 refuses the five-argument head and takes a `params` line for something else, so a host or CLI must be updated to read a script or a part with them. Parts published before need no change. Nothing is baked into GLB, USDZ or STL.
- **`export define Tower generator { option … }`**: a block said to be made from its `option` lines, its named inputs (1 to 32). Each input's type is its default's: a number, a vector of 2 to 4 numbers (a colour is one of 4), or text of at most 200 characters. A default is a constant, written from numbers and the inputs above it: a name outside the braces, a shape, a material, `rnd` and `rand()` are refused, where the block is defined as in a catalog, so both read the same defaults. `generatorInputs(node)`, `readGeneratorInputs(value)` and `generatorCall(name, inputs)` are exported from the core entry.
- A generator is called as any block is, in a loop or by a `scatter`. A call's value for an input must be of the input's type, and a vector of as many numbers as its default: `floors "three"` or `footprint 8 6 2` is an error naming the input. A plain `define` or `export define` block is read exactly as before.
- A pinned import keeps the kind under its alias: `linkParts(source, parts, generators?)` takes the refs that are generators and writes `part define Alias generator { … }`, which a reader before 8.29.0 refuses. Without the third argument a part is linked as a plain block, as before. `partDirectives` says `generator: true` of such an export, whose `block` is its braces alone.
- **View packing** (`@gui-chat-plugin/shapescript-mcp`, whose one-file View holds this engine): besides its longer strings, the page's deflated table now holds the fixed text of template literals (GLSL with a number put in, a message with a name; from 16 characters) and long tables of numbers (from 400 characters as written), which took the `resources/read` answer from 2,298,021 bytes to 2,256,172. The strings are the same once read, and nothing of the engine's API changes for it.

## 8.28.0

A height from a `glsl` function. See the README, "Surface colour in GLSL: `glsl`".

- **`glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { … }"`**: the one function may give a `vec4`. Its `rgb` is the colour, as a `vec3 shade` gives it, and `w` is the surface's signed height at `p`, in the units of `p` (the model's). The lights fall on the height's slope, as on a `noise`'s `bump`: `glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }"` draws ridges 0.002 high across x.
- `w` is not an opacity and it is not a displacement: no vertex moves, the outline and the shadow are the plain shape's, and a constant `w` is flat. A `finish`'s `clearcoat` is unchanged.
- A `vec3 shade` is read and drawn exactly as before. There is no new word in the language: the head of the function says which it is, and a `return` that is not what the head names is an error at the line.
- Where `w` does not read `n`, the function is called once a pixel and the slope is `dFdx` and `dFdy` of the height. Where it reads `n` (through a local too), or that cannot be told, it is called at two more points, `p` shifted by `dFdx(p)` and by `dFdy(p)` with `n` and `base` held, and the slope is their differences.
- A `glsl`, a `noise` and a `grain` still take each other's place: a height does not add to a `noise bump`.
- Nothing is baked: GLB, USDZ and STL hold the plain shape and colour.
- A reader before 8.28.0 refuses `vec4 shade` at its line, so a host or CLI must be updated to read a script or a part with one. Parts published before need no change.
- The README has a full-grain leather as an example (`export define FullGrainLeather shader { … }`), and the skill (`skills/mulmo3d/SKILL.md`) and the tool's description teach the height.

## 8.27.0

Stages 3 to 6 of `VISION-PLAN.md`, which records what was measured for each: built shapes held once, focus by name, a blind review, and reference sheets for the examples.

- **Built shapes that repeat are held once.** A mesh whose built geometry is the same in content as one built before (every attribute, the index and the groups) draws with that one, and its own is freed: a `for` over one `define`d `lathe`, `extrude`, boolean or other built shape, on a grid, a ring or a path, holds its vertices once, as a loop of one primitive already did. Nothing in a script turns it on or off. A repeat is still built before it is found to be one, so a loop is refused where there is no room to build it; what it was charged then counts as drawn (`usage.drawnVertices`) and not as held (`usage.vertices`). Lines, skinned meshes, and what a pose moves the vertices of (`cloth`, grass) are left as they are. See the README, "Built shapes that repeat are held once".
- `mulmo3d check` adds `counts.geometries`, the geometries the meshes and paths draw with, a shared one counted once, and names the number beside its estimate of the geometry's memory.
- **Focus by name.** In `postprocess`, `focus "hero"` sets the lens by a named object in place of a typed distance, and follows it as it or the camera moves. `rackFocus 1 3 "rival"` racks to another name, and either end of a rack may be a name or a distance. The distance is the object's depth in front of the camera along where it looks, the plane a typed `focus` sets. A name is found as a camera's `target` finds one (`"lead/head"` included), and one nothing has is an error with the `postprocess` block's line. `aperture` is satisfied by a named `focus`. A typed `focus` and `rackFocus` are read as before. See the README, "Focus by name".
- `mulmo3d inspect --json` adds `focus` for a script that names its focus: `distance`, and `subject`, the name the lens is set by at that time. `analyze-motion` adds `report.focus` (the time, `subject` and `distance` of each frame), `focused` on each sample of a subject and `stats.focused`, the frames it is the focused object in. While a rack is under way, between its two times, `subject` is null and no subject is `focused`, unless both ends name the same object. A script that names no focus reports none of these.
- **`mulmo3d review before.shape after.shape --brief "…" --key key.json -o pair`**: a blind pair for a reviewer who has seen neither script. The directory gets `A.png` and `B.png` (each scene's storyboard, at the same times) and `review.json` (the brief, the question, the times and the cuts). Which sheet is the scene after the change is decided by `--seed` (0 to 4294967295; one is drawn where none is given) and written only in the `--key` file, which is refused inside the directory. Nothing in the directory or in what is printed tells before from after. It takes `--frames`, `--times`, `--width`, `--height`, `--columns`, `--terrain`, `--offline`, `--fonts` and `--json`, within the bounds of `storyboard`.
- **`mulmo3d verdict pair --pick A --reason "…"`** records the reviewer's answer as `verdict.json` in that directory, once: it is not overwritten. `mulmo3d verdict pair --key key.json` says which scene the recorded pick was, and reads a key only once there is an answer. A key whose order is not its seed's, a key of other sheets, and sheets changed since the answer are refused. `verdict` needs Node alone. Neither command calls a model: the reviewer is the host's own agent, or a person.
- `src/cli/blind.ts` has `orderOf(seed)`, `unblind(key, verdict)` and the types of the three files (`ReviewPacket`, `ReviewKey`, `Verdict`). `test/fixtures/blindReview.ts` holds the plan's fixed set as scripts: five small scenes, each broken four ways (lost shadow, subject out of frame, flat lighting, clipped highlight).
- `scripts/blind-review.ts` draws that set for reviewers and scores it: `yarn tsx scripts/blind-review.ts prepare <pairs> <private> [--seed N] [--frames 6]`, then `yarn tsx scripts/blind-review.ts score <pairs> <private> [--json]`, which exits 0 where the intact scene was picked in 18 of the 20. See the README, "Scripts".
- **Reference sheets for the examples.** `yarn tsx scripts/visual-regression.ts [name…]` draws every script under `examples/` with the browser's software renderer and sets it against its reference storyboard in `test/regression/` (four frames of 192 by 108, four in a row; one frame for a still scene), with `compare`'s numbers. All 22 examples have a reference. A frame over its tolerance (0.01 `meanAbsoluteError`, 0.02 `changedFraction`) fails the run only on the browser and machine the references were made on (`pinned` in `baselines.json`); elsewhere it is reported, and with no browser the run is skipped. Making references anew is `--update`, never implied, and writes a diff sheet beside each one it replaces. See the README, "Scripts".
- `withFrames` takes `software` (the software renderer only) and `onBrowser` (the browser's version and WebGL renderer, as it names them). `src/cli/sheet.ts` exports `sheetPlaces(input, paired)`: where `makeSheet` puts each frame, for reading a sheet's frames back out of it.
- The skill (`skills/mulmo3d/SKILL.md`) teaches the independent review with `review` and `verdict` and a key kept from the reviewer, focus by name, and a loop over one `define`d shape.

## 8.26.0

A surface's colour as a GLSL function. See the README, "Surface colour in GLSL: `glsl`".

- Add the material line `glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { … }"`: one GLSL function that gives the colour at each point of a surface. `p` is the point in the shape's own frame, `n` the unit normal there in the same frame, `base` the material's diffuse colour as linear RGB, and what it returns is drawn in place of `base`. The source is a ShapeScript string, which may run over several lines. `glsl none` ends it.
- It is one function of those three values and not a shader program: the text is validated when the script is read, anything else is an error at that line, and the material keeps the validated function in a canonical form (`glsl?: string | null` on a material).
- `src/shapescript/glsl.ts` has `validateGlsl(source)`, which returns that canonical `shade` or throws, and `src/shapescript/glslMaterial.ts` has `applyGlsl(material, source)`, which validates again and installs it on a `THREE.MeshStandardMaterial`.
- It is a material line, so a reusable `export define Name shader { … }` may hold one. The README no longer says a shader definition has no GLSL in it.

## 8.25.0

Surface noise. See the README, "Surface noise: `noise`".

- Add `noise pattern cells`: the edges between seeded 3D cells (Voronoi) in place of patches, for ice cracks, stone joints and veins, beside the same `color`, `scale`, `seed` and `bump`. `color` is the edges' colour and `bump` cuts them into the surface. It is written wherever a `noise` line is, a reusable `export define Name shader { … }` included, and an imported one draws the same.
- `noiseValueAt`, `noiseBlendAt`, `noiseColorAt`, `noiseHeightAt` and `noiseUniforms` take a noise's `pattern`: the TypeScript numbers and the shader are the same function, as before. Export `NOISE_CELL_EDGE`. `Noise["pattern"]` is `"vein" | "cells"`.
- A noise without `pattern` is drawn as it was, and `material marble` and `material lava` keep their veins. Any other word after `pattern` is refused, and so is a second `pattern` on a line.

## 8.24.0

The `mulmo3d` command looks a motion over without a video. See the README, "A motion looked over".

- Add `mulmo3d storyboard scene.shape -o sheet.png`: a few small frames of the motion on one contact sheet, each with its time (`--frames`, 8 by default, `--columns`, 3 by default).
- Add `mulmo3d compare before.shape after.shape -o pair.png`: the same times of two scripts as pairs on one sheet (`--columns`, 1 by default), with how much of each frame changed: `changedFraction` (a pixel has changed when its red, green or blue differs by more than 2 levels of 255) and `meanAbsoluteError` (of red, green and blue), both from 0 to 1. The times are chosen once for both scripts, over the longer motion and the cuts of either; a different length is a note.
- Add `mulmo3d analyze-motion scene.shape [--subject NAME]`: the frames inspected (16 by default) and what moves in the picture between them, reported apart from the scene's cuts. `--subject` takes the name exactly as the script has it, and a name no object has is an error that lists the names. It writes no file.
- All three take `--frames N` (2 to 32) or `--times a,b,…` (1 to 32), `--width` and `--height` of one frame (384 × 216 by default, at least 128 × 72, at most 2048 a side), `--terrain`, `--offline`, `--fonts` and `--json`. The length of the motion and its cuts are the built scene's; the times are chosen so that a cut is not missed (the cut and the moment before it), and the cuts are reported with them, for `--times` too.
- Their frames are bounded before a browser is started: at most 12,000,000 pixels in all (both scripts of `compare`), and a sheet of at most 8192 pixels a side and 16,000,000 pixels. Each script is drawn in one page, a frame at a time. None writes a video or over an existing file.
- `mulmo3d benchmark` adds `drawing`: how the model is drawn, from the page it already timed — the objects the script made (`drawables`), what the renderer is handed for them (`drawn`, `batches`, `instances`, `saved`, `instancedShare`, `largestBatches`), why the rest are drawn one by one (`alone`), the last frame's real cost (`frame.drawCalls`, `frame.triangles`), and a `recommendation` where one is warranted. See the README, "`mulmo3d benchmark`: how the model is drawn".

## 8.23.1

- `partDirectives(source).sceneOnly` no longer takes a terrain's `surface 9 water` for a scene's `water`: a `surface ID water` line (ID a whole number below 256) directly inside a `terrain { … }` is the surface's style, so a terrain with water in an `export define` can be published. A `water` block, a water effect, a malformed line and the same words outside a terrain are reported as before.

## 8.23.0

The `mulmo3d` command and terrain. See the README, "Parts from the command line".

- An imported terrain part brings its survey with it: `check`, `render`, `inspect`, `movie`, `audio` and `benchmark` fetch the part's terrain ZIP once from `https://share.mulmocast.com/api/mulmo3d/parts` (`asset=terrain`), read it with the engine's own loader and keep it in the cache beside the part, sealed by its length and SHA-256. `fetch` caches it too. A scene draws one terrain: a second terrain part is refused.
- Add `--terrain <file.zip>`: a local terrain ZIP (`height.f32`, `surface.u8` and `terrain.json`, at most 12 MB) for the script's own `terrain { … }`. Nothing of it is sent anywhere or printed. It is refused beside an imported terrain part, which brings its own.
- `--offline` covers the terrain as well: a terrain part whose ZIP is not cached is an error naming the `fetch` to run, and `--terrain` never asks the network.
- A scene uses one part file, as on the servers: a terrain part beside a textured part, or a part marked both, is refused.
- `grass` (its `mesh` surface too) and `terrain` may stand directly in an `export define` or an imported part placed at the root, so a hole or a course can be published and reused. See the README, "Turf and terrain in a definition".
- Export `loadTerrainZip(bytes)`: a terrain ZIP read into the `Survey` a `terrain` block draws, with its entries, sizes, checksums and grids checked.
- The builds in Node are given a part's picture and a survey for that one build: nothing is set package-wide (`setTextureAssets` is left as it was).
- The skill (`skills/mulmo3d/SKILL.md`) says how terrain parts are imported, and when to give `--terrain` and `--offline`.

## 8.22.0

The `mulmo3d` command and published parts. See the README, "Parts from the command line".

- Add `mulmo3d search "ocean waves" [--kind shape|shader] [--category …] [--json]`: the published parts that match, from share.mulmocast.com, each with its exact version.
- Add `mulmo3d fetch "author/slug@1.0" [--json]`: one part by its exact version (its `usage`, `options`, author and licence), kept in a local cache: `MULMO3D_CACHE_DIR`, or the user's cache directory.
- `check`, `render`, `inspect`, `movie`, `audio` and `benchmark` resolve a script's `import "author/slug@1.0" as Alias` lines before reading it, from the cache or by fetching each part once. `check` credits the parts (`parts` in `--json`, a `part:` line each). At most eight imports and 200,000 bytes linked, as on the servers. A script with no import asks nothing of the network.
- Add `--offline` to all of them: nothing is asked of the network, and a part that is not cached is an error naming the `fetch` to run.
- A textured part's `texture.png` is drawn by `render`, `inspect`, `movie` and `benchmark`: one distinct picture a scene.
- Only `https://share.mulmocast.com/api/mulmo3d/parts` is asked, without credentials or redirects, within 20 seconds and a size; refs are exact versions only; an answer and a cached file are checked before use; a cache file is written whole or not at all.
- The skill (`skills/mulmo3d/SKILL.md`) uses `search`, `fetch` and a kept `import` line in place of copying a definition by hand.

## 8.21.0

- Define reusable particle systems, water and clouds. Each instance can override selected fields. Use a pinned import in MCP or an inline definition in the CLI. See `examples/effects/harbor-lights.shape`.

## 8.20.0

The `mulmo3d` command. See the README, "Command line: `mulmo3d`".

- Add `mulmo3d render --pass depth|normals|object-id|shadows|lighting`: each frame as one pass in place of the picture. `depth` is 16-bit grey with its nearest and farthest printed beside the file; `--depth-range near,far` gives the frames of `--times` one scale.
- Add `mulmo3d inspect scene.shape [--time 1] [--json]`: what is seen of each named object in that frame (its id, its colour in the object-id pass, pixels, coverage, box), with the objects not seen listed too. It draws in the browser `render` uses and writes nothing.
- Add `mulmo3d benchmark scene.shape [--times 0,1,2] [--json]`: the build in Node, the browser's startup, the first frame and each frame after it timed apart, with counts, memory and a `bottleneck` with advice. It writes nothing; where no frame can be drawn the answer is partial (`ok: false`, `renderError`, exit 1).
- Add `mulmo3d doctor [--json] [--fonts dir]` (what this machine has of what the commands need) and `mulmo3d setup` (how to install the rest, changing nothing). `setup --install` puts Puppeteer 25 and Chrome Headless Shell in a directory of their own, `MULMO3D_HOME` or `~/.mulmo3d`, which `render`, `inspect`, `movie` and `benchmark` then find. FFmpeg is installed by hand.
- Add `mulmo3d docs [topic]` and `mulmo3d examples [topic]`: the documentation and example scripts, offline.
- The help and the skill name `mulmo3d setup --install` for a missing browser, and keep `movie` for when a video file is explicitly asked for.

## 8.19.0

- Add the `mulmo3d` command (`bin`, `dist/mulmo3d.mjs`: one ES module for Node 22 or later, with the engine inside). `mulmo3d check scene.shape --json` builds a script and prints its errors with their line, its counts, a memory estimate, its duration and its motion warnings, the material ones first; `mulmo3d audio scene.shape -o audio.wav` renders its sound. Both run offline with nothing else installed. `mulmo3d render` (`--time 1 -o frame.png`, or `--times 0,1,2 -o frames`) and `mulmo3d movie` (`--fps`, `--start`, `--end`, `-o movie.mp4`, with the sound cut to the frames) draw in a headless Chromium through the optional `puppeteer` 25; `movie` also needs `ffmpeg`. `--width`, `--height`, and `--fonts <dir>` for local font pages. An existing file is never overwritten. See the README, "Command line: `mulmo3d`".

- Add `sceneInfoOf(model).motionWarnings`: the `motion`s that are off their formulas between readings, as data, one for each `animate` line and property (`line`, `property`, `count`, `steps`, `maxError`, `span`, `severity`, `suggestion`, `message`), counted before warnings are deduplicated and capped and sorted most serious first, so a serious one after twenty of its kind is not lost. `warning` from 5% of the span, `info` under it. `warnings` is unchanged; `isMotionWarning` tells those sentences from the rest. Export `isMotionWarning`, `MotionWarning`, `MAX_MOTION_WARNINGS` and `MOTION_WARNING_FROM`. See DIAGNOSTICS.md.

- Add camera, named target and point gaze for `rig anime`, and improve scalp coverage under bob and shoulder hair. See ANIME-GAZE.md.
- Add trailing cloth: a `cloth { … }` inside an `attach` of a `rig` or a `skeleton` is a scarf, ribbon or pennant pinned to that bone that trails behind it (`lag`, `droop`, `taper`, `direction`, `segments`). A root `cloth` is unchanged. See TRAIL-CLOTH.md.
- Add spatial sound for a `dialogue` line's own `audio`: `sound at "part" [near N] [far F]` has it heard from a named part by the script's camera, and `volume L` or `volume t L t L …` sets or keys its level. See SPATIAL-SOUND.md.
- An `ik` limb that stands still under a lock is solved once and not counted again toward `MAX_IK_SOLVES` (`IkResult.reused`). See IK-STILL.md.
- The tool's guide (`TOOL_DEFINITION`) describes the three: `cloth` inside `attach`, `sound at` and `volume` under `dialogue`, and what a still `ik` limb costs.

- Add `compareWithReference(rendered, reference, options?)`, an opt-in helper exported by `./render` and by the main entry: a render beside a reference PNG the caller supplies, as one PNG with a `REFERENCE` and a `RENDER` label, both at the render's height and each in its own shape. PNGs come as bytes, base64 or pixels; no URL or path is read. Sizes are checked before a byte is inflated, the inflated size is capped, and the comparison is at most 2048 pixels wide and `maxOutputBytes` (4 MB). Also `readComparisonPicture`, `ComparisonError` and `isComparisonError`. No tool, schema or existing picture changes. See COMPARE.md.

- Fix four scripts read wrongly without an error: `font "Noto Serif JP" 700` (the weight after the name, or an error with the line), `glow` on a shape kept as a value or built by a function, a `motion` or `key` calling a function of its own `animate`, and shape calls on consecutive lines of a function. See LANGUAGE-FIXES.md.
- Add a sky gradient: `sky { horizon R G B / zenith R G B }` with an optional `mid` colour at `midHeight`, drawn by the sky's own shader under the sun, stars, aurora, clouds and rainbow. A sky without them is unchanged. See SKY-GRADIENT.md.
- A directional light's `shadow { center x y z radius r size 2048 }` frames its shadow map on a part of a large scene; `shadow true` and `shadow false` are as they were. A point light or a spotlight takes `falloff exponent [range]`; without it they are the same at any distance. `ScriptLight` gains `shadowMap`, `falloff` and `range`. See SHADOWS.md.
- Diagnostics for large scripts. Warnings of one kind (the same sentence but for its numbers, names and line) are kept 20 times and counted after (`sceneInfoOf(model).omittedWarnings`), so one kind no longer uses up the list; a tool's `Not rendered:` line says a kind of three or more once with its count and lines, within 4000 characters. `sceneInfoOf(model).usage` and `jsonData.usage` give each budget's use beside its limit (objects, vertices, `motion` formula reads, `ik` solutions, `sway` and `skinned` work), said in the message from half used, and carried by a `LIMIT_EXCEEDED` diagnostic. Evaluation and limit diagnostics get a `line` and `column` where they can be told, and `presentShapeScript` lists up to three other statements that fail too (`error.related`). Export `describeWarnings`, `groupWarnings`, `describeUsage`, `diagnosticOf`, `locateFailure` and `furtherFailures`. See DIAGNOSTICS.md.
- `renderShapeScriptStill` takes an opt-in `loadFonts`: the faces for `text { font "Noto Sans JP" … }`, built with in Node and handed to the page as data. Nothing is loaded without it. `./render` exports `fontDirectoryLoader`, `fontDirectoryReader`, `loadFontFaces` and `fontFilesFor` for font pages kept in a local directory. See the README, "Japanese lettering in the still".

- `fontFilesFor` and `loadFontFaces` ask for a Noto family's bold pages when 700 follows it on its line (`font "Noto Serif JP" 700`), as well as for a `weight` statement.

- Export `auroraAzimuthOf(group)`: the azimuth of a built scene's aurora as evaluated, in radians from -Z toward +X, or undefined without one. It reads numbers only and creates nothing for a GPU.

- Redraw the aurora as winding layered curtains with a narrow green lower edge, tall fading rays and pink and violet accents, computed in closed form. `sky { aurora 1 }` keeps working and looks different; `aurora { intensity, curtains, altitude, spread, turbulence, rays, speed, azimuth, seed }` shapes it.

- Add overlay kinetic text (`by`, `stagger`, `rise`, `slide`, `pop`), 2D shapes, charts, counters, safe areas per aspect, fixed images (`image "name"`) and labels that follow a named part (`anchor`, `offset`). Export `overlayFrame`, `overlayAnchorPoint`, `reviewOverlays` (text that collides or leaves the frame), `findTextureAsset` and `textureFromAsset` for viewers. See OVERLAYS.md.

- Add explodedView and matchCut, which write plain `animate` and `camera` blocks for one script. See ASSEMBLY.md.

- A built camera or light says which channels open with the block's own line (`stage.opens`).

- Load self-contained GLBs with loadGlb and place them with model "file.glb".

- Add golf turf with mowing patterns, graded greens, bunkers and seekable putts.

- Add reflective gold and silver, seeded oak, birch and pine groves and wind-blown grass.

- Add sky lighting, rectangular lights, screen-space shading, multisampling, physical surface maps, thin transmission, auroras, rain ripples, sea foam and filtered scattering.
- Add seeded star fields and a Milky Way band with adjustable direction and brightness.

- Add sunlight, drifting volumetric clouds and single or double rainbows to the sky reflected by water.

- Add impact timing and speed queries, fixed hinges, motors and springs on dynamic boxes, focus pulls, fog and light shafts, eight surface finishes and animated water, cloth and smoke.

- Rest seated hands on the lap between gestures and drape tagged skirt panels over the thighs.

- Frame named subjects and switch shots. Support seated conversations, delayed torso turns and optional spring motion.

- Add natural idle, ten gestures, speech cues for gestures, gaze and reach,
  delayed head turns and crossfades between VRMA clips.

- Play accented YomiScript v2 lines with lip sync timed from synthesized audio. Keep v1 plans playable.

- **`torus` size `D t D`, `D D t`, `t D D`** (0 < t < D/2) is outer diameter D and tube diameter t,
  the ring in XZ, XY or YZ. The size components after the first were ignored, which gave giant
  donuts. Scalar, uniform and wide-tube sizes, and explicit `innerRadius`/`outerRadius`, read as before.
- **`ModelSound.tap()`** (`@gui-chat-plugin/shapescript/sound`): a tap on the sound's own audio
  graph for a recorder. It returns `{ stream, release() }`, a `MediaStream` with one audio track
  of what is sounding (the music, the recorded lines and the speech of `yomi` lines, as heard,
  ducking included), or `undefined` before the sound has been turned on, while another tap is
  held, and after `dispose()`. What sounds goes to the speakers as before. A `speech device` line,
  said by the browser outside the graph, is not in it. New type `ModelSoundTap`. Nothing changes
  for a viewer that does not call it.

- **Longer motions, up to 300 seconds**: a `physics` `duration`, a `jingle`'s motion, a rig `clip`
  and a `dance`, and a VRM's `motion` (with `speed` and `repeat`), its `face` keys and its
  `dialogue` timeline, are now at most 300 s (they were 30 s, and 120 s for a VRM). A `jingle` takes
  3200 notes (160), 2400 s of holding (240) and 32,000 characters a line (4000); a note is still
  held 8 s at most and a jingle has 6 lines. `MAX_PHYSICS_SECONDS`, `MAX_JINGLE_SECONDS`,
  `MAX_JINGLE_NOTES`, `MAX_JINGLE_HELD`, `MAX_JINGLE_TEXT`, `MAX_CLIP_SECONDS`, `MAX_DANCE_SECONDS`
  and `MAX_VRM_MOTION_SECONDS` have the new values. The cost limits stay: `MAX_PHYSICS_WORK` (so a
  long `physics` takes fewer bodies), the 1024 impacts kept, 64 cycles and moves, 100 VRM `repeat`s,
  1024 keys a track, and the sway and IK work. A longer jingle takes longer to render at the first
  press of the sound button.

- **Speech plans in a `dialogue`**: a line takes `yomi "ja /…/" ids "…" steps "…"`, a compact
  YomiScript plan, in place of a recording. The View makes its sound when the sound button is
  pressed, with a worker from share.mulmocast.com, and the mouth then follows it. New exports:
  `YomiPlan`, `validateYomiPlan`, `yomiPlanSeconds`, `yomiPlanKey`, `lineYomiOf` and
  `ConversionOptions.yomiAudio`. A line's `voice` may now be `"yomi"`.

## 8.18.0

- **`gaze` moves painted eyes**: a VRM model whose `lookAt.type` is `expression` follows the target
  with its `lookLeft`, `lookRight`, `lookUp` and `lookDown` expressions, through the file's range
  maps. Its head now leaves part of the way to the eyes, as with eye bones, and eye bones it may
  have are no longer turned. `bone` models are unchanged.

## 8.17.0

- **A VRM character's mouth moves with its `dialogue`**: a `dialogue` at the root, above a `vrm`
  whose `name` its lines say, moves that model's mouth with no new syntax, with or without a
  `motion` or a `face`. The timing is a `rig anime`'s: kana a mora each, English approximately, and
  a recorded line's `audio` opens the mouth only where it is voiced. It is not synchronized to the
  device's voice (`speech device`). What shows depends on the vowel binds of the model's file.

## 8.16.0

- **A VRM character can reach for something**: `reach left target "orb" start 0 duration 5` or
  `reach right target -0.25 1.3 0.32 duration 5` inside `vrm "name" { … }` moves that wrist toward
  a named `animate` block, followed as it moves, or a point in scene coordinates, by turning the
  upper and lower arm. One per arm, with optional `blend` and `weight`. A target out of the arm's
  reach is clamped. No grasping or collision avoidance.

## 8.15.0

- **A VRM character can look at something**: `gaze target "orb" start 0 duration 5` or
  `gaze target 1 1.5 2 duration 5` inside `vrm "name" { … }` turns the head, neck and eyes, within
  limits, toward a named object, followed as it moves, or a point in world space. One per `vrm`,
  with optional `blend` and `weight`. No automatic lip sync.

## 8.14.0

- **A VRM character has a face**: a `face` block in `vrm "name" { … }` takes `blink every S` or
  `blink none`, and `key T` with `expression neutral|happy|smile|relaxed|sad|angry|surprised`,
  `mouth a|i|u|e|o|n|rest`, `wink left|right` or `blink`. Expression and mouth each take a `weight`. It drives the binds of the
  model's VRM 1.0 expressions. No `hands`, gaze or automatic lip sync with `dialogue`.

## 8.13.0

- `loopBlend` on a repeated VRMA motion overlaps successive cycles in playback seconds.
- **A VRM's upper body can do something else while it moves**: a `layer` line inside
  `vrm "name" { … }`, such as `layer "Talk.vrma" upper start 0.25 duration 3`, lays part of a second
  VRM Animation over its `motion`, with `blend`, `weight`, `speed` and `mode override|add`, on the
  `upper`, `arms`, `leftArm`, `rightArm` or `head` bones. The hips and legs stay the `motion`'s.

## 8.12.0

- **A VRM's feet can be planted**: `motion "walk.vrma" plant 1` (0 to 1, off by default) holds a
  standing foot still over the ground by turning its leg, leaving heights, the foot's turn, the
  hips and the upper body as the clip has them.

## 8.11.0

- **A VRM character can act**: `gesture wave right start 0.3 duration 2`, `point`, `nod` and `shake`
  inside `vrm "name" { … }`, laid over its `motion` or `dance` (or neither) with a smooth fade in
  and out. Only the gesture's own bones change.
- `gesture bone "name" start s duration d { key … }` keys any humanoid bone in the same way.

## 8.10.0

- **A VRM character can play a VRM Animation**: `vrm "avatar.vrm" { motion "walk.vrma" }`, with
  optional `speed` and `repeat`, moves the model's humanoid bones and carries its hips, scaled to
  its own height. Walking, running, jumping, vaulting, dancing or talking gestures: whatever the
  file holds. A `vrm` has a `motion` or a `dance`, not both.
- `loadVrmLibrary` takes VRM Animation 1.0 files beside models, by a name ending `.vrma`, and the
  one-file VRM viewer takes them on its command line. No new dependency.

## 8.9.0

- **A VRM character can dance**: `vrm "name" { dance { … } }` takes a `rig`'s dance, on the
  `jingle`'s beat or its own `tempo`, retargeted to the model's humanoid bones with its feet kept
  down on its own proportions. It plays and seeks as any motion does. A `vrm` with no `dance` is as
  before. No expressions or spring bones yet.
- The one-file VRM viewer has play, pause and a time control for a scene that moves.

## 8.8.0

- **`vrm "name"` shows a VRM 1.0 character in a scene**, for a host that loads the file: placed with
  `position`, `orientation`, `size` or the transforms in force, beside ordinary shapes, camera and
  lights, with its own MToon materials, skeleton, morph weights and pose. Static display only.
- **The `./vrm` entry**: `loadVrmLibrary(files)` loads bytes the host holds (`@pixiv/three-vrm`,
  a new dependency), fetching nothing, into the library `ConversionOptions.vrm` takes.
- A viewer in one HTML file, to open from disk: `yarn … vrm-viewer` in the repository.
- A GLB, USDZ or STL export refuses a model with a VRM rather than writing it without.

## 8.7.0

- **No more brown band above an illustrated face's eyes.** The hair cap now sinks into the head
  over the forehead, so the fringe and the skin between the brows are the picture's own.
- **`hair shoulder`** in an `animeHead` (opt-in): a smooth lob to just past the shoulders, one
  sculpted back-and-sides sheet with three tapered locks a side, a face-framing lock in front of
  each ear, pointed ends and clear eyes and mouth. On
  an `illustrated` head it wears the picture's hair colour with long cel shadows and a narrow
  highlight in vertex colours, and its face-framing locks replace the temple locks. `hairLength` sets its
  fall. Other hairstyles are unchanged.
- **No more dark smears from an illustrated face's moving features.** What fills the head under a
  blinking eye or a moving mouth is made of the face's own skin, at any tone and keeping its
  shading: hair or outlines at the temples or jaw that reach the rim of a feature are rejected.
  Heads that are not `illustrated` are filled as before.

## 8.6.0

- **Reference-driven anime characters.** A `rig anime` takes an opt-in `animeHead` block: head
  width, depth and chin, eye, nose and mouth controls, a sagittal `profile`, ears, `hair
twintails|bob|long`, teeth by expression, and `front "…"` / `side "…"` pictures (TextureAssets
  the host names) laid on one continuous head by a fixed unwrap (crop, landmarks, mirrored side,
  feathered join, no camera). Painted eyes and mouth are inpainted out of the head's picture once
  and drawn back as independent overlays on the exact surface, so blink, wink, expressions and
  vowels draw on clean skin with nothing pale or missing; the toon shade on a picture head is
  soft. `mouth lips L spread S` gives the mouth real relief (corners too), independent of the
  nose. At most 4 heads per model draw pictures. Missing pictures are warnings. A model without
  `animeHead` is unchanged. New "Anime portrait" sample.
- **`illustrated` hair for `animeHead`** (opt-in line, needs a `front` picture): the picture's own
  hair is projected by the head's fixed texture coordinates onto one smooth scalp cap, with a
  tapering lock at each temple and smoother tails, in place of the generic hair (no doubled
  bangs); the head becomes centred elliptical sections with a smooth chin-to-neck profile, a
  `profile` followed at the middle only, sunken eye orbits, falling mouth corners and denser rows
  around the features. A `profile` fades into the default dome above 0.85 so the crown stays round;
  temple locks reach below the chin and turn in toward the neck; tails are full to 0.72 of their
  length with separate curved tips, warm shadows and a painted glint (vertex colours, converted
  from the picture's sRGB to linear once; the atlas stays sRGB) and a near-black tie. Heads that do
  not say it are unchanged.
- `drawTextures: "mapped"` keeps pictures laid by a shape's own coordinates; GLB export writes
  each picture once (shared by the pieces that use it); `export/png.ts` writes PNGs.
- **Painted eyes and mouth stay visible.** The patch over a painted feature is now a block of
  the head's own mesh (the same rows, angles, UVs and triangle order, lifted along its normals),
  where a patch built on its own grid was wound by its first triangle alone and could be culled
  on one side of a narrow, curved head. A painted eye and mouth are shown or hidden in 1 ms steps
  and never squeezed. A picture head and its patches use a flat toon (`shade 1 1 1`): no lighting
  or hard shadow in the viewers, written unlit (`KHR_materials_unlit`) in a GLB, one brightness
  for head, eyes and mouth.
- **`rig anime` clothes and hair.** `outfit "concert"` (default) or `"casual"` (a plain top, bare
  arms and hands; same skirt, boots, bones and swing) and `hairLength` (0.4 to 2.5: the twin
  tails' bones, a bob, long hair). The body proportions it already had (`head`, `neck`, `body`,
  `legs`, `arms`, `width`) are verified and documented. New "Anime wardrobe" sample.

## 8.5.0

- **Repeated shapes are built once, and a model may draw four times what it allocates.** A
  primitive written again with the same numbers (size, `detail`, sides, radii, as evaluated) is
  the first one's geometry, and with the same colour and material its material, wherever it is
  drawn as it is; an operand of a boolean or a builder, a `define`d value and a function's
  result are still built each on their own. Each shape is still a mesh of its own, so where it
  is, the report, the viewers' instancing and every export are as they were (a test compares
  every mesh's matrix, vertices, normals and material with `shareRepeats: false`). The vertex
  budget is now two: `maxVertices` (5,000,000) counts what is allocated, a shared geometry once,
  and the new `maxDrawnVertices` (`DEFAULT_MAX_DRAWN_VERTICES`, 20,000,000) counts what is drawn,
  every copy and every `scatter` copy again. A host's own `maxVertices` with no
  `maxDrawnVertices` bounds both, as it did; the STL exports keep the drawn ceiling at the
  allocation ceiling, since they write every copy out; `shareRepeats: false` builds as before.
  The refusals say the ceiling, the count and what to do. Measured (`scripts/measure-capacity.ts`):
  100,000 cubes build in 499 ms and hold 225 MB (were 1,083 ms and 681 MB), and a viewer's
  display of them is made in 311 ms (was 1,333); 4,000 spheres in 30 ms and 8 MB (were 718 ms and
  208 MB); 8,000 to 18,000 spheres, which were refused, in 51 to 96 ms. Parts of a size each
  share only their material and gain nothing: 8,000 spheres of 8,000 sizes are still refused at
  the allocation ceiling. A line, a text outline, a value and a boolean's intermediates, which are
  charged outside a mesh, are held to both ceilings, whether they come before or after the
  repeats. `maxNodes` (100,000) and
  the loop ceiling are unchanged (README, "Repeated shapes are built once", says why). The
  language description tells the assistant that repeats are cheap. A size each from a `group`'s
  `scale`, rather than a shape's own `size`, keeps one geometry (README has the example).

- **`smoothUnion` and `smoothDifference` take 4096 parts (`MAX_SMOOTH_PARTS`, was 1024).** A
  part's cost is the work bound's (`MAX_SMOOTH_WORK`, 100,000,000 steps counted from the parts'
  boxes, unchanged), so spread-out parts are cheap: a mat of 48 × 48 overlapping beads (2,304
  parts, one body) builds in about 50 ms, 4096 balls on a plane in about 45 ms; 4096 heaped
  together are refused by the work bound as before. `smoothIntersection` stays at 1024
  (`MAX_SMOOTH_INTERSECTION_PARTS`): it measures every two parts against each other before its
  grid, 0.3 s at 1024 and about 5 s at 4096. The refusal now names its block (a difference's said
  "smooth union"), and an intersection's says why. A difference's no longer says to join several
  with a `union`, which would fill one block's cuts back in with another's body: it says to use
  fewer cuts, or to cut in batches, this block first in a `difference` and the other cuts after
  it as a `smoothUnion` (their rims not rounded by its `blend`).

- **Studio lighting, to compare with the default.** The View has a **Studio Lighting** toggle,
  off unless pressed: an environment map made in the page (a neutral room with soft boxes, no
  image fetched), tone mapping (Khronos PBR Neutral) and the key light's shadow on a ground at
  the model's lowest point. It is display only: the ground and the lights are the scene's, never
  the model's, so the report, the size and every download are the same under either. What the
  studio made (the environment map, the shadow map, the ground) is disposed when the default
  lights are entered again and when the View goes. It is not yet the default, and is not kept
  with the result: a View opens under the lights it always had. The room lights at 0.35 of its
  own brightness, where a matte surface is about as bright as under the default lights: at 0.7 a
  white model washed into a light background, and rough metal was nearly as bright.
- The lights are now one module the View and the MCP view share, `createViewerLighting` on `.`,
  with `DEFAULT_LIGHTING` (the three lights both had, value for value),
  `STUDIO_LIGHTING` and `setMode("studio", { … })` to switch the environment, the tone mapping
  or the shadow off one at a time. Nothing in it touches the DOM.
- `STUDIO_COMPARISON`: a scene to compare lighting with (two rows of spheres from mirror to
  matte, metal and paint, and three solids standing on the ground) and the viewpoint to see it
  from, `HOME_VIEWPOINT`. `readViewpoint` reads one a host sent.
- **The View opens fitted to its model, and Reset Camera fits it again.** It used to open every
  model from one place (5, 5, 10, looking at the origin) with fixed near and far planes, so a
  small model was a speck, a large one or one away from the origin was partly or wholly out of
  sight, and a very small or very large one was cut by a plane. It now frames the model as the
  MCP view always has: its bounding ball inside the narrower of the frame's two angles of view,
  from above, in front and to the right, with the planes following the distance. What decides
  where the camera is, first to last:
  1. the camera the user left the result with (`viewState.cameraState`), restored as before;
  2. a viewpoint the host names, `viewState.initialCamera` (`{ position, target }`, new and
     optional; the View reads it and never writes it);
  3. the fitted view.

  **Reset Camera** goes to 2, or to 3 without one, and drops the saved camera, so the result is
  fitted afresh when next opened rather than held where the fit was that day. While nobody has
  turned the view it follows the model: an applied edit that moves or resizes it is fitted
  again. Once the user turns, pans or zooms, their camera stays through edits. When the viewport
  changes shape, a fitted view is fitted to the new shape and any other steps back along its own
  line as the frame narrows, so what was in sight stays in sight. The camera is saved only when
  the user moved it, not when it was fitted, reset or stepped back.

- The camera's rules are one module the View and the MCP view share, `createViewerCamera` on `.`,
  with `fitFraming`, `framingOf`, `narrowestHalfAngle`, `FIT_DIRECTION` and `FIT_MARGIN`. Nothing
  in it touches the DOM.
- **A script's `camera` block is looked from.** It used to be skipped with a warning. Its
  `position`, `orientation` (roll yaw pitch in half-turns; the camera looks down -Z before it is
  turned) and `fov` (half-turns) now say where the View opens, between the host's viewpoint and
  the fitted view in the list above: the user's camera, the host's viewpoint, the script's camera,
  the fitted view. **Reset Camera** goes to the host's viewpoint, else the script's camera, else
  the fitted view. A position alone looks at the model's middle; an orientation alone is fitted
  to the model along that line. It is a subset of upstream's camera, set out in the README ("The
  script's own camera"): the horizon stays level (a roll is reported), a `fov` of 0 or less
  is not orthographic (it is reported, and the camera is kept in perspective), `width`, `height`, `background` and any other field are named in a warning and
  unused, and only the script's first camera, at its root and before any root-level transform,
  is looked from. Upstream's examples Train, Cog, Ball and Chessboard now open from their own
  cameras, and warn of `width` and `height` in place of the old "`camera` is not rendered".
  - A camera never stops a script: a block that cannot be read, or whose values are not what a
    field takes, is skipped with a warning naming its line, as every camera was skipped before.
  - A camera changes nothing of the model: the scene, the report and the USDZ, GLB and STL
    exports are those of the script without it, and an `rnd` in a camera draws nothing from the
    script's sequence. (`sceneInfoOf(group).camera` is not in the group's `userData`, which a GLB
    carries.)
  - `fov` is the vertical angle, and a camera without one has upstream's default of 60°
    (`SCRIPT_CAMERA_FOV`), not the View's own 50°. A script with no camera, and a host's
    viewpoint, are seen through the View's 50° as before.
  - The script camera's angle is the angle of view only while no host viewpoint is set. A camera
    the user saved (`viewState.cameraState`) for a script with a camera is now seen through that
    camera's angle, where it was saved through the View's own 50°: the same place, closer or
    farther.
  - New on `.`: `ScriptCamera`, `ShapeScriptSceneInfo.camera`, `ViewerCamera.setScript`,
    `scriptFraming` and `SCRIPT_CAMERA_FOV`. Thumbnails and `./render` do not read the camera.
- **A script's `light` blocks light the model.** They used to be skipped with a warning. A
  block's `color` (any colour; its alpha is the brightness), `position`, `orientation` (roll yaw
  pitch in half-turns; the light shines down -Z before it is turned, as a camera looks), and a
  spotlight's `spread` (the whole cone in half-turns, 0 to 1, 0.25 without one) and `penumbra`
  (0 to 1) are read. Neither a position nor an orientation is an ambient light (`light {}` is a
  white one), an orientation alone a directional light, a position alone a point light, both a
  spotlight. **Ambient lights are added to the default lights; any other kind takes their
  place**, so a script lit by one directional light is black where that light does not reach
  unless it adds an ambient one. It is a subset of upstream's light, set out in the README ("The
  script's own lights"): at most 8 lights that are not ambient, only lights at the script's root
  and before any root-level transform, no shadows, and any other field (`shadow`, …) named in a
  warning and unused.
  - **Studio Lighting overrides a script's lights**: under it none of them is lit and the picture
    is the studio's own. Leaving it gives them back as they were, pixel for pixel.
  - A light never stops a script: a block that cannot be read, or whose values are not what a
    field takes, is skipped with a warning naming its line, as every light was skipped before.
  - A light changes nothing of the model: the scene, the report and the USDZ, GLB and STL exports
    are those of the script without it, and an `rnd` in a light draws nothing from the script's
    sequence. (`sceneInfoOf(group).lights` is not in the group's `userData`, which a GLB
    carries.)
  - The warning "`light` is not rendered by this viewer and was skipped" is gone; a light's
    warnings now name the light's line and what of it was not used.
  - New on `.`: `ScriptLight`, `ShapeScriptSceneInfo.lights`, `ViewerLighting.setScript`,
    `MAX_SCRIPT_LIGHTS`, `SCRIPT_LIGHT_SPREAD`, `SCRIPT_LIGHT_PENUMBRA`, `SCRIPT_LIGHT_INTENSITY`
    and `SCRIPT_LIGHT_NAME`. Thumbnails and `./render` do not read the lights.
- **`bevel` rounds a box's edges and corners.** A new block, and an extension of this package
  (upstream ShapeScript has none): `bevel { radius 0.1; segments 6; cube { size 2 1 1 } }`, one
  statement a line. The rounding is cut from the box, so the result is exactly the cube's size
  and stands where the cube stood, with the cube's material and name. `radius` is required, more
  than 0 and at most half the cube's shortest side; `segments` is the steps in a quarter turn (1
  is a chamfer), a quarter of `detail` without one, and at most 64: above that it is drawn at 64
  with a warning naming the line. The block takes a `group`'s statements, so transforms, a
  colour, a custom block or a loop may place or make the cube; a `scale` inside the block resizes
  the box and not the rounding. This first step rounds one `cube` only: any other shape, no
  shape or several, a skewed cube, and a radius or segment count that cannot be used are errors
  naming the `bevel`'s line and the reason (README, "Rounded boxes: `bevel`").
  - The result is one closed mesh with shared vertices, smooth across the rounding and flat on
    the faces: a boolean cuts it and cuts with it under both CSG engines, the printable STL
    reports one body with no open edges, and the USDZ, GLB and STL exports and both viewers take
    it as they take a cube.
  - `bevel` is not a reserved word: a script's own value, function or custom block of that name
    keeps its meaning.
  - A new sample, "Rounded Boxes", and the tool description says how to write one.
- **`bevel` rounds the rims of a straight `extrude`.** With one `extrude` in the block in place
  of the cube, `bevel { radius 0.1; extrude { size 2 2 0.5; polygon { sides 6 } } }` (one
  statement a line) rounds the edges where the extrusion's two flat ends meet its walls: both
  ends, all the way round. The edges along the extrusion are the outline's own corners and stay
  as the outline has them. The rounding is cut from the extrusion, so the result has its
  bounding box, and takes its position, orientation, size and material (README, "Rounded rims:
  an `extrude` in the block").
  - What is rounded is a straight extrusion of one closed, convex outline with no hole: a
    `square`, `circle`, `polygon`, `roundrect` or a convex path. An `along`, an open path,
    several outlines, a hole, a concave or self-crossing outline and a skewed extrude are each
    an error naming the `bevel`'s line and the reason.
  - `radius` is at most half the extrusion's depth, and less than the inset at which a side of
    the outline closes up (half a square's width, a regular polygon's inradius). Past either it
    is refused, naming the limit.
  - The result is one closed mesh, smooth round the rims and creased along the outline's sharp
    corners: a boolean cuts it and cuts with it under both CSG engines, and the printable STL
    reports one body with no open edges.
  - The box is as it was. Two of `bevel`'s errors now name both shapes: "rounds a `cube` or a
    straight `extrude` only, for now" and "rounds one `cube` or `extrude`, and its block built
    …".
  - A new sample, "Rounded Rims", and the tool description says how to write one.
- **`bevel` rounds the edges it is told to.** One more line in the block: `edges x`, `edges y`
  or `edges z` rounds the four edges of a cube that run along that axis of the cube's own and
  leaves its other edges and its corners sharp, and `rim +z` or `rim -z` rounds the rim of that
  end of an extrude and leaves the other's sharp (README, "Choosing the edges: `edges` and
  `rim`"). Without either line a `bevel` is what it was, triangle for triangle; `edges all` and
  `rim both` say so in words.
  - The radius is held to what is rounded: with `edges`, half the shorter side _across_ those
    edges, however short the cube is along them (a thin plate takes round corners); with one
    `rim`, the whole depth and not half of it.
  - The axis and the end are the shape's own, wherever it is turned to, and a mirrored extrude
    has the rim rounded that its `+z` end became.
  - Each is one closed mesh, its normals turning with the rounding and creased where a flat end
    meets the sides: cut and cutting under both CSG engines, one body with no open edges in the
    printable STL.
  - Refused with the reason: an `edges` that names no axis or names two, a `rim` that is not
    `+z`, `-z` or `both`, either line twice, `rim` with a cube and `edges` with an extrude (each
    naming the line that serves), and a radius past the limit of the edges chosen (naming it).
    Neither word is reserved: a script's own `edges` or `rim` keeps its meaning.
  - Two new samples built of them, "Wooden Chair" and "Wristwatch": a custom block for each kind
    of part, placed again and again, and each prints as one piece. The tool description says
    how to write the lines.
- **`tube` draws a round tube through points in space, with a radius at each.** A new block, and
  an extension of this package (upstream ShapeScript has none), for branches, cables, pipes and
  horns: `tube { smooth; point 0 0 0 radius 0.3; point 0.1 1 0 radius 0.2; point 0.6 2 0 radius 0 }`,
  one statement a line (README, "Tubes: `tube`").
  - Each `point x y z radius r` is a place and the radius there (a radius, not a diameter). A
    `radius` line of the block's own serves the points that name none; the first and the last
    may be 0, which ends the tube in a point, and any other end is a flat cap. Points may come
    from a `for` loop. `position`, `orientation`, `size`, the material and `name` are the
    shape's own.
  - `smooth` draws a curve through the points (it passes through each) and eases the radius
    between them without passing either; `smooth n` is the pieces between two points, a quarter
    of `detail` without a number, at most 32. Without `smooth` the pieces are straight and each
    bend is mitred, so a pipe keeps its width through a corner. `sides` is the sides round:
    `detail` without one, at most 64.
  - The ring's frame is carried along the tube, turned at each bend by that bend alone: no
    twist, and no flip where the tube passes the vertical.
  - What cannot be drawn is refused before anything is built, naming the `tube`'s line, the
    points by number and line, and the reason: fewer than two points or more than 1024, a
    missing, negative or mid-tube zero radius, two points at one place, a turn over 0.75
    half-turns at one point, and a bend too tight for the tube's thickness (the mitres at the
    two ends of a piece need more than its length), for a `smooth` curve as for straight
    pieces. Over the vertex budget it says what the tube would take and what to lower. `sides`
    and `smooth` over their most are drawn at it, with a warning.
  - The result is one closed mesh, smooth along and round the tube and creased at a joint that
    turns more than 30°: a boolean cuts it and cuts with it under both CSG engines, and the
    printable STL reports one body with no open edges.
  - `tube` is not a reserved word, nor are `smooth`, `radius` and `sides`: a script's own value,
    function or custom block named `tube` keeps its meaning, and a path's and a polygon's
    `point` are as they were.
  - A new sample, "Branches and Cables", and the tool description says how to write one.
- **`bend`, `twist` and `taper` deform the shapes their block builds, along an axis.** Three new
  blocks, extensions of this package (upstream ShapeScript has none):
  `bend { angle 0.5; cube { position 0 1.5 0; size 0.6 3 0.6 } }`, one statement a line (README,
  "Deformations: `bend`, `twist`, `taper`").
  - `bend { angle a }` curls the axis into an arc of `a` half-turns, the far end over
    `toward x` (or another side); `twist { angle a }` turns each cross-section about the axis, up
    to `a` at the far end, the way `rotate` turns; `taper { factor f }` scales each
    cross-section, up to `f` at the far end. The axis is the block's own through its origin,
    `axis x`, `y` (without the line) or `z`; the span is the shapes' whole reach along it, and
    the low end stays as it is.
  - `segments` is the resolution: the parts the shapes are cut in along the axis first, so that
    a `cube` has somewhere to bend. Without it a turn is cut as a circle's arc is drawn at
    `detail`, and a `taper` not at all. A `twist` is cut across its axis as well.
  - The block takes whatever statements build shapes, and deforms several as one. Each stays a
    mesh of its own with its material and name. `position`, `orientation` and `size` place the
    result, as do the transforms outside.
  - Blocks nest, the inner done first: `bend { … twist { … taper { … } } }` tapers, then twists,
    then bends.
  - A closed shape stays closed: a boolean cuts it and cuts with it under both CSG engines, a
    boolean's result can be deformed, and the printable STL reports one body. Normals are carried
    through the deformation and not recomputed, so a bent cube's faces are smooth along the bend
    and its edges still creased.
  - What cannot be drawn is refused, naming the block's line and the reason: no `angle` or
    `factor`, one out of range (a bend takes 2 half-turns, a twist 64, a factor is above 0), a
    bend tighter than its shapes are wide (with the arc's radius and the shapes' reach), an empty
    block, a bare path's line, shapes with no length along the axis, and more vertices than the
    budget, counted before they are made. `segments` over 256 is cut in 256, with a warning.
  - None of `bend`, `twist`, `taper`, `angle`, `factor`, `axis`, `toward` and `segments` is a
    reserved word: a script's own value, function or custom block of the name keeps its meaning.
  - A new sample, "Bent, Twisted and Tapered", and the tool description says how to write one.
- **`mirror` reflects the shapes its block builds, and `solidify` gives open surfaces
  thickness.** Two new blocks, extensions of this package (upstream ShapeScript has none):
  `mirror { cube { position 1 0 0 } }`, `solidify { thickness 0.1; fill { … } }`, one statement a
  line (README, "Modifiers: `mirror`, `solidify`").
  - `mirror` draws its shapes and their reflection in the plane through the block's origin
    across `x`, or `axis y` / `axis z`; a `replace` line draws the reflection alone. Normals and
    winding are corrected in the geometry, so the reflection is an ordinary mesh that faces out.
    A shape and its reflection are two meshes: nothing is cut or welded at the plane. In a
    `difference`, wrap it in a `union`.
  - `solidify { thickness t }` makes each open surface (a `fill`, a flat primitive, an open
    path's wall, an open `lathe` or `mesh`) a closed solid: its front, a back facing the other
    way and a wall round every open edge. `offset` (-1 to 1) says where the thickness goes: half
    each way without it. Thickness is kept across a crease (a wall's corner is a mitre), up to
    4 thicknesses at a sharp fold.
  - Both take whatever statements build shapes, keep each shape's material and `name`, are
    placed by `position`, `orientation` and `size`, and nest with one another and with `bend`,
    `twist` and `taper`, the inner done first. A solidified surface is cut and cuts under both
    CSG engines, and the printable STL reports it as a body.
  - What `solidify` cannot make a solid of is refused with the block's line, the shape and what
    was found: an edge three or more faces share, faces written opposite ways round, parts that
    touch at a point. A closed solid among open surfaces is left as it was, with a warning; a
    block of nothing but closed solids is refused. Also refused: no `thickness` or one not
    above 0, an `offset` past -1 or 1, an empty block, a bare path's line, and more vertices
    than the budget, counted before they are made.
  - None of `mirror`, `solidify`, `replace`, `thickness` and `offset` is a reserved word. A
    `bend`, `twist` or `taper` block now names `replace`, `thickness` and `offset` as options
    it does not take, unless the script defines them.
  - A new sample, "Mirrored and Solidified", and the tool description says how to write one.

- **`texture "name"` draws a picture the host supplied, on a sphere.** It used to be skipped with
  a warning whatever it named. A name is looked up among pictures the host put in memory
  (`setTextureAssets`, or `textures` in a conversion's options: `{ width, height, data }`, RGBA
  bytes from the top row, at most 2048 a side and 32 MiB a script) and nowhere else: no file and
  no address is read for a script. `test-pattern` is a generated grid that needs no host
  (`testPatternTexture`), and the new sample "Textured Globe" uses it. On a `sphere` the picture
  lies as a map of the Earth does (north at +Y, its centre facing +X, eastward towards -Z), drawn
  in place of the colour until a later `color` or `texture ""`. A name with no picture, an asset
  that is not pixels or is too large, and a texture on any other shape (or on a shape made from a
  sphere) are reported and drawn in the shape's colour; the message for a name with no picture
  now says "was not supplied by the host" where it said "is not supported". The View, the
  Preview and the MCP view draw textures; GLB and USDZ are written without them, in the plain
  colour (`sceneToGlb` and `sceneToUsdz` write a model on screen from a copy without them, so the
  model keeps its pictures while the write is awaited), and STL,
  the `./render` pictures, validation and what is shared are as before.
  `sceneInfoOf(group).textures` lists the names drawn, `drawTextures: false` builds without the
  pictures, and `disposeObject3D` is exported: a model's textures go with it.
  `textureAssetFromJson` reads an asset another realm sent, and decodes nothing until its stated
  size is one that is drawn (within a budget, when given one) and its base64 is exactly that
  long. A host's own `test-pattern` that cannot be drawn is drawn in the colour, never in the
  generated grid. The README's
  "Textures" says what is and is not supported. Which meridian upstream centres the picture on
  was not confirmed.
- **A texture on any other shape is projected along three axes.** A cube, a cylinder, an
  extrusion, a `bevel`'s or a boolean's result, a mirrored or deformed shape and a sphere stored
  with `define` were reported and drawn in their colour; they now have the picture projected
  along the axes of the shape's own frame (a triplanar projection, this plugin's own and not
  upstream's per-shape coordinates), and nothing is reported. One picture covers one unit of the
  model whatever the shape's `size`, tiled; it turns and moves with the shape, so turning a
  shape turns its grain; a face is drawn as seen from outside, never mirrored, upright on the
  sides; a round blends the three; a boolean's faces keep their own shape's material. A `sphere`
  written as one is laid as before. The projection is in the material's shader
  (`onBeforeCompile`) and changes no geometry: vertices, normals, texture coordinates and
  triangles are those of the untextured shape, and GLB, USDZ and STL are written as before, with
  no picture. `drawTextures: false` makes no texture and no shader. A name laid both ways in one
  model is two textures of one copy of the pixels, counted once against the budget. The warning
  "is drawn on a `sphere` only so far" is gone; a shape with no normals (none a script builds
  today) is reported instead. `scripts/verify-textures.ts` reads the projection pixel by pixel
  in both viewers. A new sample, "Projected Texture".
- **Material presets and wood grain.** `material wood`, `material metal`, `material ceramic` and
  `material glass` are material values a script has without defining them: each sets a whole
  material (colour, metallicity, roughness, opacity), and the `color`, `roughness`,
  `metallicity`, `opacity` and `glow` after it change it. `grain x|y|z [scale S] [seed N]` (and
  `grain none`) draws wood over the colour, as a command, a shape's property or a line of
  `material { … }`: growth rings around a line along that axis of the shape's own frame, so a
  board shows lines down its sides and arcs on its ends, turns with the shape and is not
  stretched by its `size`. A seed is the grain's own number: the same seed is the same piece of
  wood, and the script's `seed` and `rnd` neither change it nor are changed by it. None of the
  names is a keyword: a script that defines `wood`, `metal`, `ceramic`, `glass` or `grain` keeps
  its own, and a name that was undefined before is the only one that changes meaning. The grain
  is in the material's shader and changes no geometry; where no texture is drawn
  (`drawTextures: false`, validation, `./render`, GLB, USDZ, STL) the wood is its plain colour and
  nothing is reported, and the presets' numbers are written as any material's are. No new
  dependency, and nothing asked of a host. `MATERIAL_PRESETS`, `grainOf`, `grainUniforms` and
  `GRAIN_RING` are exported. The sample "Wooden Chair" is now of `material wood`, each board's
  grain along its length (its shapes are unchanged), and a new sample, "Chair and Material
  Swatches", sets the four presets beside it. `scripts/verify-textures.ts` reads the grain and
  the glass pixel by pixel in both viewers. See the README's "Material presets and wood grain".
- **Surface noise.** `noise [color C] [scale S] [seed N] [bump B]` (and `noise none`) draws a solid
  noise in the material, written wherever `grain` is: the shape's own colour is blended towards
  `color` where the noise is high, and `bump` shades the surface as if dented by it (the shading's
  normal alone: no geometry and no outline changes). It is measured in the shape's own frame, so it
  turns with the shape and is not stretched by its `size`. A seed is the noise's own number: the
  same seed is the same noise on every machine, and the script's `seed` and `rnd` neither change it
  nor are changed by it. A noise and a grain take each other's place, a preset ends a noise, and a
  texture in force is drawn in its place. `noise` and `bump` are not keywords: a script that
  defines them keeps its own. The noise is one function written in GLSL for the viewers and in
  TypeScript for everything else (`noiseValueAt`, `noiseBlendAt`, `noiseColorAt`, `noiseHeightAt`,
  with `noiseOf`, `noiseDrawnOn`, `noiseUniforms`, `noiseFrameScale`, `NOISE_CELL`,
  `NOISE_OCTAVES` and `NOISE_BLEND` exported), so a later export can bake what the viewers draw.
  None does yet: where no shader draws it (`drawTextures: false`, validation, `./render`, GLB,
  USDZ, STL) the shape has its own colour and opacity, without the second colour or the bump, and
  nothing is reported. No texture, no new dependency, nothing asked of a host. A new sample,
  "Perfume Bottle" (stone, glass, a frosted neck, a hammered cap). `scripts/verify-textures.ts`
  holds the shader against the numbers in both viewers. See the README's "Surface noise: `noise`".
- **Smooth unions.** `smoothUnion { … }`, of `blend B`, `resolution N`, `ball X Y Z radius R` and
  `capsule X Y Z X Y Z radius R` lines, joins balls and capsules into one body with a fillet where
  they meet in place of a crease: a head and its ears, a body and its limbs. `blend` is how near
  two surfaces come before a fillet joins them (where no other part is within it, the surface is
  the part's own),
  and `resolution` the cells of the grid along the longest side of the parts' box (4 to 256, 48
  without the line); neither changes the other. The body is where one function of the parts'
  distances is negative, the same whatever order they are written in, and its surface is drawn by
  Marching Cubes (three.js's table) as one closed, indexed mesh with the function's gradient for
  normals: a solid for a boolean, a print and every export. The grid and the work are counted from
  the parts' boxes before anything is measured (at most 100,000,000 steps, `MAX_SMOOTH_WORK`), two
  layers of the grid are held at a time, and the mesh stops at the vertex budget; what is too much
  is refused with the resolution that is not. A part thinner than a cell is drawn if the grid
  catches it and reported either way, with the resolution that draws it. `smoothUnion`, `ball`,
  `capsule`, `blend` and `resolution` are not keywords: a script that defines them keeps its own.
  No new dependency, and nothing new exported. A new sample, "Teddy Bear", whose ears can be moved
  and resized and stay joined. See the README's "Smooth unions: `smoothUnion`".
- **Smooth differences, intersections and shells.** `smoothDifference { … }` is its first part
  less every part after it, and `smoothIntersection { … }` what every part holds, of the same
  `ball` and `capsule` lines with `blend` rounding the rim or the edge each leaves. A `shell T`
  line in any of the three makes the body hollow, with a sealed wall nowhere thinner than `T`
  and the outer surface where it was. They are the union's function with distances turned over,
  on the same grid, bounds and Marching Cubes: closed and indexed, a hollow body as one body
  with one cavity in a print. A `smoothUnion` without a `shell` is drawn as before, vertex for
  vertex. A wall thinner than a cell (a shell's, what a cut leaves, what two parts share) is
  reported with the resolution that draws it; a shell that leaves no hollow is reported; an
  intersection of parts that do not overlap, and a body with nothing left, are refused with what
  to change. None of the three words is a keyword. A new sample, "Bowl, Pebble and Shell". The
  one changed message: what a `smoothUnion` says of a line it does not take now lists `shell`.
  See the README's "`smoothDifference`, `smoothIntersection` and `shell`".
- **A material for a part of a smooth body.** A `ball` or `capsule` line of `smoothUnion`,
  `smoothDifference` and `smoothIntersection` may end with a material of its own after its
  radius (`ball 0 0.9 0.2 radius 0.5 color 1 1 1`): `color`, `material`, `opacity`,
  `metallicity`, `roughness`, `glow` and `texture`, each once, over the block's. Each triangle
  has the material of the part nearest its middle as the block reads its parts (a cut's on the
  wall it leaves, both surfaces of a shell), the part written first where two are as near. The
  mesh is the one drawn without the materials, vertex for vertex: only the order of its
  triangles changes, one group a material, so it is as closed as it was for a boolean, a print
  and every export (GLB and USDZ write one mesh with a material for each). A block with no such
  line is drawn exactly as before. Parts with the same material share one, a block has at most
  32, and telling them apart measures at most two distances a vertex and four a triangle. The
  line between two materials follows the triangles, within a cell of where the parts are
  equally near. A body kept as a value keeps one colour, as a boolean's result does. A new
  sample, "Penguin". See the README's "A material for a part".
- **Subdivision surfaces.** `subdivision { … }` draws the one `loft` its block builds as the
  Catmull–Clark surface of the loft's control mesh: its sections' points, a quad between each
  two on neighbouring sections and a polygon at each end, before any of it is cut into
  triangles. A car body, a hull or a bottle is a few sections of the same number of points. The
  sections are aligned first, each wound as the one before it and started at the point that
  goes with the one before's first, so where a path starts and which way it runs does not twist
  the body. `levels N` is how many times it is divided (0 to 5, 2 without the line); `ends flat`
  (as without the line) keeps the ends flat with a sharp rim and `ends round` rounds them over;
  `crease rail I` and `crease section K` are sharp lines along the loft and round a section,
  with `sharpness S` for one that is rounded after `S` levels. A boundary is a crease that is
  sharp for good, and what is not a manifold (an edge of three faces, faces that face opposite
  ways, two sheets at a point) is refused before a level is built. The triangles and a bound on
  the vertices are counted from the sections alone and refused over 1,000,000 triangles
  (`MAX_SUBDIVISION_TRIANGLES`) or the host's vertex budget, with the `levels` that fit; the
  comparisons aligning takes are counted before it starts and refused over 10,000,000
  (`MAX_ALIGNMENT_WORK`). The
  mesh is closed and indexed with a normal at each vertex, apart on the two sides of a crease
  that is still sharp: a solid for a boolean, a print and every export. **A `loft` on its own
  is drawn exactly as before**; only its sections are now kept beside its mesh. None of the
  block's words is a keyword. No new dependency, and nothing new exported. A new sample,
  "Sports Car". See the README's "Subdivision surfaces: `subdivision`".
- **Lattice deformation (a prototype).** `lattice { … }` stands a box of control points round
  the shapes its block builds (`divisions`, 1 to 8 parts an axis, 2 without the line) and each
  `move i j k dx dy dz` line moves one, numbered from 1: the shapes follow as a Bézier volume,
  most near the control point and not at all on the box's far faces. It runs through the
  pipeline `bend`, `twist` and `taper` share (`segments` cuts coarse shapes first, shapes keep
  their materials, a closed shape stays closed, normals are carried by the rule's derivative).
  Numbers are checked before a vertex moves (whole divisions and control points in range,
  finite offsets, one `move` a control point), a move that folds the shape through itself is
  refused, and the work is counted and refused over 100,000,000 weights (`MAX_LATTICE_WORK`).
  None of its words is a keyword, and nothing new is exported. A new sample, "Stylized Face",
  with a `cheek` and a `jaw` number to edit. See the README's "Lattice deformation: `lattice`".
- **Parametric surfaces (a prototype).** `parametric { … }` draws the surface a formula gives:
  `point x y z` is its place at the block's own `u` and `v`, in the language's expressions,
  evaluated by the evaluator every other line uses, with the block's `define`s read at each
  point, afresh (none sees what the point before defined). `range u a b` and `range v a b` are where the parameters run (0 to 1 without the
  line), `segments n m` the parts it is drawn in, and `wrap u v` closes a parameter that comes
  back to where it started, after checking that it does. An end that is one point is a pole. A
  surface with no edge left is a solid, faces out, for a boolean, a print and every export; any
  other is an open surface for `solidify`. It has a normal and a uv at each vertex. The points
  and vertices are counted from `segments` and refused over 250,000 points
  (`MAX_PARAMETRIC_SAMPLES`) or the host's vertex budget before the formula is asked for one,
  and every number is checked to be finite, as a geometry's 32-bit number too. None of its words is a keyword, and nothing new is
  exported. A new sample, "Seashell". See the README's "Parametric surfaces: `parametric`".
- **Scattering.** `scatter { … }` places `count` copies of the shapes its block builds over the
  shapes its `surface { … }` builds (which are not drawn): each triangle by its share of the
  area as its shape is placed, from a generator of the scatter's own, so the same `seed` gives
  the same places every time and the script's `seed` and `rnd` are not touched. `align` turns a
  copy's +Y to the surface's normal, `size a b` and `turn t` vary each copy by the seed. Every
  copy draws with the first's geometry and materials (a GLB and a USDZ write the shape once; an
  STL, a print and a boolean read every copy), and scatters nest, in a surface or in a block.
  Numbers are checked first, and the surface's triangles, the copies' objects and the vertices
  they draw are counted before a copy is made (`MAX_SCATTER_COUNT`, `MAX_SCATTER_WORK`, the
  node and vertex budgets), a nested scatter's copies with them. None of its words is a
  keyword, and nothing new is exported. A new sample, "Cherry Blossom Tree". Terrain and
  instanced drawing are not in it. See the README's "Scattering: `scatter`".
- **Repeated shapes are drawn as instances.** The View draws meshes that repeat (the same
  geometry and materials, by object as a `scatter`'s copies are, or by content as a loop's
  boxes are) in one draw call a kind, `THREE.InstancedMesh`, in a tree beside the model:
  `createModelDisplay` on `.`, which the MCP view uses too. Display only: the model is not
  changed, and the report, the fitted camera, the studio's ground and every download read it
  as before; `sourceOf` leads a ray's hit back to the model's own mesh, and `dispose` gives
  back the instances alone. Left as meshes of their own: materials that are not opaque,
  projected textures, `grain` and `noise`, mirrored, skewed or flattened placements, and
  anything not placed by finite numbers. `ViewerLighting.setSubject` takes what is drawn for
  the model as a second argument, to cast the shadow. On an Apple M2 Max a frame of "Cherry
  Blossom Tree" went from 17.5 ms to 1.7 ms (13,617 draw calls to 15) and of the new sample
  "City After Rain" from 16.3 ms to 0.5 ms (3,978 to 17); under software GL, where the
  triangles are the cost, ×1.0 to ×1.3. `scripts/measure-instancing.ts` measures
  it, and the README's "Repeated shapes are drawn as instances" has the method and what the
  numbers do not say. Thumbnails and `./render` draw as before.
- **Terrain.** A `displace h [scale s] [seed n]` line in a `parametric` raises its surface along
  its own normals by a seeded noise, 0 to `h`: a field becomes hills, a ball a rock. The grid is
  the `parametric`'s and the noise is `noise`'s (its `scale` and `seed`, with its defaults; the
  same seed is the same hills on every machine, and the script's `seed` and `rnd` are not
  touched), so the one new word is `displace`, which is not a keyword. The hills have normals of
  their own and the grid's uv, vertices and triangles; a seam and a pole stay joined; a block
  over part of a range has the hills of the whole; and a `scatter` takes the result as its
  `surface`. The work is what a `parametric` already counts before it starts, and the line's
  numbers are checked first. Nothing new is exported. A new sample, "Pine Lake". See the
  README's "Terrain: `displace`".
- **`renderShapeScript` can hand the assistant the viewers' own picture.** `quality: "viewer"`
  (opt-in; the four-view sheet is still the default, unchanged) renders one still by the code the
  View draws with: the script's `camera` or the fitted view, its `light` blocks under the default
  lights or `lighting: "studio"`, wood grain, noise, opacity and the `background`. It comes with
  what the page drew, what it did not, and the model's report, so materials, lights and
  composition can be corrected from it. The same optional headless Chromium as the sheet, offline
  as the sheet is, and nothing new to install: the page is `dist/still-page.js`, built with the
  package (three left to the page's import map). Where the still cannot be drawn the call answers
  with the sheet and says why (`RenderToolResult.quality`, `fallback`); a host with no browser
  answers as before. On `./render`: `renderShapeScriptStill`, `StillUnavailableError`,
  `stillOptionsFrom`, `stillMessage`. `azimuth` or `elevation` with it looks from that side in
  place of the script's camera.
- **The sheet says what it left out of the model.** Its message ends with what this model has that
  the sheet does not draw (the script's `camera` and `light`s, wood grain, noise, textures,
  reflections on metal), and is as it was for a model the sheet shows whole. On `.`:
  `sceneEffectsOf` (what a built model asks of a renderer) and `describeOmissions` (what a picture
  that draws only some of it left out); on `./render`, `SHEET_DRAWS` and `sheetOmissions`. A model
  built with `drawTextures: false` still knows its grain (not drawn, and `grainOf` is undefined
  there as before). `fitFraming` takes the side to see from as an optional fourth argument.
  `RenderShapeScriptOptions.onBuilt` is handed the model the sheet was built from. See the README's
  "Looking at a model".
- **Keyframes.** An `animate` block is a group whose `key t position … orientation … size …`
  lines place it at their times (seconds), with `ease linear`, `smooth` or `hold` between them,
  and which carries what it holds, another `animate` included: a joint, and the next joint on it.
  Not upstream's, and none of its words is a keyword. A model is built standing at time 0, so the
  report, the views and every download of such a script are its first pose, and a script without
  the block is unchanged; nothing new is needed to run. On `.`: `animationOf` (the duration and
  the tracks), `seekPose` and `poseModel` (stand the model as at a time, which writes the keyed
  groups' placements and rebuilds nothing; the same time is the same pose, however reached) and
  `clampPoseTime`. A block written where the scale is more one way than another (`scale 2 1 1`),
  or skewed or mirrored, has that frame on a group of its own around the keyed one (its matrix as
  written, `matrixAutoUpdate` off, one more object of the model's), since a turn inside such a
  frame is a shear that a position, a rotation and a scale cannot hold. A key or a line of an
  `animate` past what a 32-bit float holds (about 3.4e38) is refused. A new sample, "Swinging Desk Lamp". See the README's "Keyframes: `animate`".
- **Motion formulas.** An `animate` block takes `duration d` and `motion position …`,
  `motion orientation …` or `motion size …` in place of its keys: each an expression of `time`,
  the seconds from 0 to the duration, in the language's own arithmetic and functions. The
  formula is read once, as the model is built, at even steps (60 a second, or `steps n`) into
  the keys of an `ease linear` block, so a seek, a playback, a `time` and an animated GLB or
  USDZ read it as they read keys, and it is never evaluated at a seek. `time` is a value on a
  `motion` line only, and a formula's `rnd` is a sequence of its own: it draws nothing from the
  script's. Known before a formula is read: a block is 1023 steps at most, and a model's
  formulas are read 65,536 times at most (`MAX_POSE_FORMULA_READS`; each `2 × steps + 1`). A
  warning says how far the even move between two steps is from the formula at their middle,
  past 1/200 of how far the formula goes. A block has keys or `motion` lines, not both.
  `motion`, `duration` and `steps` are not keywords, and a script without them is what it was.
  On `.`: `POSE_FORMULA_RATE`, `POSE_FORMULA_ACCURACY`, `MAX_POSE_FORMULA_READS` and
  `poseFormulaSteps`. A new sample, "Running Steam Engine": a slider crank in four `motion`
  lines, where keys at 25 a second are 404. See the README's "Formulas: `motion`".
- **Music for a model that moves.** A `jingle` block at the root holds melodies for synthesized
  instruments (`musicbox "C5 E5 G5:2"`), read into a JingleScript 1.8.0 score as the script is
  built, under fixed limits (30 s, 6 lines, 160 notes). The View has a sound button for such a
  model, off until pressed; while it sounds, the audio is the clock the model is played by, through
  a seek, a pause and each round. Nothing is fetched for it, and a model without one is as it was.
  A new entry, `./sound` (`createModelSound`), loads the synthesizer at the first press; `.`
  imports neither. `ModelPlayback` has `follow(clock)`, which a host that implements that type
  itself must add. A new dependency, `jinglescript`, which installs its own (an MCP server's among
  them). A new sample, "Dancer in a Music Box". See the README's "Music: `jingle`".
- **The View plays a model that moves.** Under the viewport of a model with keys after time 0:
  a play/pause button, the time to drag (seconds) and `1.2 / 4.0 s`. It plays as it opens, round
  again past the end, and stands paused at the start for somebody who asked their system for
  less motion (`prefers-reduced-motion`). A drag holds the time under the pointer; the same
  result built again (an edit, the wireframe) goes on from where it was. A model that stands
  still has no such row and is drawn, fitted and lit exactly as before. Display only: the
  report and the downloads are still the first pose. Three new messages (`play`, `pause`,
  `playbackTime`) in all eight languages.
  - On `.`, shared with the MCP view: `createModelPlayback(display, { reducedMotion })` (null
    for a model with nothing to play; `play`, `pause`, `seek`, `hold`, `frame(now)`, `listen`,
    `dispose`; no DOM and no timer of its own), `prefersReducedMotion`, `motionBounds` and
    `playbackLabel`.
  - `ModelDisplay.sync()`: what an `animate` block moves is never in a run of instances and
    follows the pose; the still shapes of the same model stay instanced.
  - The camera and the studio's ground and shadow are fitted to about everywhere the model goes
    (`motionBounds`), so a reset or a resize mid-playback gives the same view:
    `ViewerCamera.setSubject` takes that box in place of a model, and
    `ViewerLighting.setSubject` as a third argument. The box is read from poses and is not a
    bound: the start, 48 even steps, each key's time and halfway between each key and the next,
    with at most 256 key times read (the same ones each time). A part that swings out and back
    between two of those may be cut off for that moment. See the README's limits.
  - `scripts/verify-playback.ts` tries all of this in headless Chrome, in both viewers.
- **A time, wherever a model is taken without being played.** `presentShapeScript`,
  `renderShapeScript` (the sheet and the viewer still), `exportShapeScriptUsdz` and
  `exportShapeScriptStl` take an optional `time` in seconds and read the model's pose then, by
  the one evaluator. Without it each call is exactly what it was. A time past the end is the
  last pose and is said to be; what is not a time is refused as an argument; a model that does
  not move is as without one, and the answer says so. A file holds the pose, still: no clip of
  the motion is written yet. See the README's "At a time".
  - `presentShapeScript`: the report is of that pose (`jsonData.pose`), and `data.time` opens
    the View standing there, paused.
  - The viewer still at a time is fitted as the viewers' playback is, to the whole motion, so
    stills at different times are seen from one place; without `time` it is fitted as before.
  - **The Download menu gives the model as it stood when the format was picked**, playing or
    not (it gave the first pose). The time is read at the click and the file is made from a
    model of its own, built from the script; the one on screen is not touched and plays on. A
    View standing at the start downloads the file it always did.
  - On `.`: `poseTimeOf` (an argument as a time), `poseModelAt` (stand a model at an optional
    time, and say where: `PoseAt`) and `describePoseAt`. `ExportOptions` (`shapeScriptToUsdz`,
    `Glb`, `Stl`, `PrintableStl`) takes `time` and `onPosed`; `RenderShapeScriptOptions`,
    `RenderShapeScriptStillOptions` and `StillRequest` take `time`; the export tools' results
    carry `pose`.
  - The View keeps whatever else a result's `data` carries when it writes the script back (an
    applied edit, a file read again): it wrote `script` and `filePath` alone.
- **The whole motion in a GLB or a USDZ, when asked for.** `shapeScriptToGlb` and
  `shapeScriptToUsdz` take `animation: true`, `exportShapeScriptUsdz` takes `animation`, and the
  Download menu of a model that moves has **USDZ (animated)** and **GLB (animated)**. Without it
  every file is the still model it was. With it the file still stands in its first pose, or the
  one at `time`, and plays the motion from 0 to its end: one animation in a GLB, time samples on
  each moving prim in a USDZ. A model that does not move is written still, and the answer says
  so. See the README's "The whole motion in a GLB or a USDZ".
  - Both are written from one sampler, `samplePoseClip` on `.`, which reads the pose evaluator
    and leaves the model as it stood: every key, the value before each `hold` jump, a step each
    15° of a turn, and 60 samples a second where the motion between keys is a curve.
  - Times are whole ticks (600 a second), which a GLB's 32-bit seconds and a USDZ's seven-digit
    time codes both keep apart. A clip holds 65,536 samples at most: a longer motion gets fewer
    between its keys, and one that cannot fit (over 66,666 s, or turning more than 60° a tick)
    is refused with a sentence, not written wrong.
  - On `.`: `samplePoseClip`, `describePoseClip`, `PoseClip`, `PoseClipTrack`,
    `CLIP_TICK_RATES`, `CLIP_SAMPLE_RATE`, `MAX_CLIP_TICKS`, `MAX_CLIP_SAMPLES`,
    `ClipExportOptions` (`animation`, `onClip`), `SerialiseOptions` (`sceneToGlb` and
    `sceneToUsdz` take `{ clip }`), `USDZ_TIME_CODES_PER_SECOND` and `CLIP_NAME`. The USDZ
    tool's result carries `animation`. One new message (`downloadAnimated`) in all eight
    languages.
  - Read back and played in the tests (three's `GLTFLoader` and mixer; a USDZ's own text), the
    sample lamp is within 0.0001 of the pose evaluator. Not tried in AR Quick Look or any other
    player.
- **Metals are no longer black under the default lights.** A material with a `metallicity` above 0
  reflects the studio's room there (`METAL_REFLECTION`, less for a rougher metal). The map is made
  once, only for a model that has a metal, and given back with the lights. A model with no metal,
  and a script with a `light` of its own, are the pictures they were, pixel for pixel.
- **A moving model's shadow under Studio Lighting is as sharp as a still one's**: the shadow map
  follows the model where it covered its whole motion.
  - `ViewerLighting` has `update()` (after each change of pose) and `reflections`, and
    `setSubject` takes the poses as a fourth argument; a host that implements that type itself
    must add them. `setScript` is best called before `setSubject`. New on `.`: `motionReach`
    (`motionBounds` with the box of each pose) and `METAL_REFLECTION`.
  - A viewer still's `drawn` has `reflections`, and its message says metals lack them only where
    they do.
  - `scripts/measure-lighting-quality.ts` pictures and times both, before and after.
- **Glass that bends what is behind it: `refraction [ior N] [thickness T] [transmission T]`.** An
  extension of this package, and opt-in: `material glass` and `opacity` without the line are the
  pictures they were. Three.js's `MeshPhysicalMaterial` draws it in the View, the Preview, the MCP
  view and `./render`. Only opaque shapes are seen through it, and a `metallicity` above 0 turns it
  off with a warning (README, "Glass that bends light").
  - A GLB has it as `KHR_materials_transmission`, `_volume` and `_ior`; a USDZ is see-through by
    its opacity, without the bending; an STL is the shape.
  - New on `.`: `refractionOf`, `REFRACTION_DEFAULTS`, `REFRACTION_ROUGHNESS`, `MAX_IOR` and the
    type `Refraction`. `SceneEffects` and `DrawnEffects` have a `refraction`, which a host that
    builds either itself must add.
  - New sample: "Crystal Ball on Brass".
  - `scripts/verify-textures.ts` runs again (its bundle of the MCP page came out in two parts),
    and has scenes for this.
- **Balls that fall, roll and bounce: `physics { ball { … } box { … } }`.** An extension of this
  package. Balls move under gravity, from a starting velocity, with friction and restitution,
  among each other and boxes at any angle. It is worked out once, while the model is built, in
  fixed steps, and becomes keys: playing, seeking, `time` and the animated GLB and USDZ are as for
  an `animate`. A script without one is what it was (README, "Balls that fall and roll").
  - Every impact is kept with its time, its speed and what met, as `sceneInfoOf(model).physics`,
    and the tool's answer lists the first 16.
  - New on `.`: `describePhysics`, `MAX_PHYSICS_SECONDS`, `MAX_PHYSICS_BALLS`, `MAX_PHYSICS_BOXES`,
    `MAX_PHYSICS_WORK`, `MAX_PHYSICS_IMPACTS` and the types `ScriptPhysics`, `PhysicsImpact`,
    `PhysicsBodyName` and `PoseTurn`. A `PoseTrack` may have a `turn` (quaternions) in place of an
    `orientation`.
  - New sample: "Marble Run".
- **Impacts that sound: `sound marimba "C5" 0.8`, a line of a `box` or a `ball`.** An extension of
  this package. Each impact on the body is a note, at the impact's own time and as loud as it was
  fast, in the one score a `jingle` is: both viewers play it as they play written music, silent until
  the sound button is pressed. Rolling, resting, the last small bounces and a second strike at once
  make no note. Written music and impacts play together within a `jingle`'s limits; past them the
  fastest impacts are kept and a warning counts the rest (README, "Impacts that sound"). A script
  without the line is what it was.
  - `sceneInfoOf(model).physics.music` has the notes, and the tool's answer lists the first 16. New
    types on `.`: `ImpactMusic` and `ImpactNote`.
  - "Marble Run" is an instrument: eight bars of eight pitches, and soft written chords.
- **Characters: `skeleton { … }` with named `bone "hips" { … }` joints, one inside another, and
  `attach "hips" { … }`.** An extension of this package. A bone carries its shapes rigidly; its
  `position` and `orientation` are where it rests, and `key` or `motion` lines turn it from there,
  as in an `animate`. Limbs and whole figures come from a `define`. A bone is a track of the
  model's one animation, so both viewers, `time`, the bounds and the animated GLB and USDZ read it
  as they did (README, "Characters"). The three words are not keywords: a script that defines one
  means its own, and a script without a `skeleton` is what it was.
  - `sceneInfoOf(model).skeletons` has each skeleton's bones with their parents and rests, and the
    tool's answer draws the tree. New on `.`: `describeSkeletons`, `MAX_SKELETON_BONES`, and the
    types `ScriptSkeleton` and `SkeletonBone`.
  - New sample: "Brass Robot on a Small World", a clockwork robot walking round a turning world.
- **Feet that stay put: `ik "foot" { … }` in a `skeleton`.** An extension of this package. It says
  where a bone is and when (`lock`, `key`), on the ground or on a bone that moves (`on "lift"`), and
  the two bones above it are turned for that, bending toward its `pole`; `fk` gives the limb back to
  its own lines for a while. Solved once, while the model is built, into the bones' rotation keys, so
  a seek and an export solve nothing and any order of seeks is the same pose. A place out of reach is
  a straight limb and a warning. `ik` is not a keyword, and a script without one is what it was
  (README, "Feet that stay put").
  - `sceneInfoOf(model).skeletons[…].iks` has each one's bones, locks and how far they strayed, and
    the tool's answer says so. New on `.`: `MAX_IK_SOLVES`, `MAX_IK_SPANS` and the type `SkeletonIk`.
    A bone's track may have a `turn` (a rotation's keys) with no `position`.
  - New sample: "The Lighthouse Keeper's Stairs", a winding stair climbed and a lift ridden down.
- **One mesh that bends over many bones: `skinned { … }` in a `skeleton`.** An extension of this
  package. Its shapes follow the bones they lie along, with weights worked out of places alone, so
  a closed mesh stays closed; vertices are added where it bends. A joint that turns half as far
  beside each bone keeps the bend from pinching: at a right angle the thinnest section of a round
  arm keeps 92.5 % of its area, not 70.7 %. `bones`, `blend` and `weight` lines change what is worked
  out. Keys, `motion` and `ik` move it alike. The report, pictures, an STL and still files have the
  bent mesh; an animated GLB has a glTF skin, an animated USDZ a USD skeleton. None of the words is a
  keyword, and a script without a `skinned` is what it was (README, "One mesh over many bones").
  - `sceneInfoOf(model).skeletons[…].skins` has each one's bones, bends and vertices, and the tool's
    answer says so. New on `.`: `MAX_SKIN_WORK`, `MAX_SKIN_PAINTS` and the type `SkeletonSkin`. A
    bone's track may be `half`.
  - New sample: "The Elephant's Bow", one mesh from trunk to tail on a circus drum.
- **Ready-made characters: `rig humanoid { … }`.** An extension of this package. A `skeleton`
  written for the script, of five kinds (`humanoid`, `chibi`, `robot`, `quadruped`, `bird`), with
  bones of known names, a body, and lines for its `height`, its proportions (`head`, `legs`,
  `tail`, …), its colours and `bare` to leave its own shapes out. `clip walk|run|jump` with `repeat`,
  `speed`, `duration`, `stride` and `around` (a circle) makes it go, its feet locked to the ground by
  its own `ik`s while they are down, at any proportions. `attach`, `ik` and `skinned` add the
  script's own. None of the words is a keyword, and a script without a `rig` is what it was (README,
  "Ready-made characters").
  - `sceneInfoOf(model).skeletons[…].rig` has its kind, height and clip, and the tool's answer says
    so. New on `.`: `RIG_KINDS`, `RIG_CLIPS`, `MAX_CLIP_REPEATS`, `MAX_CLIP_SECONDS` and the types
    `SkeletonRig`, `RigClip`, `RigKind` and `RigClipName`.
  - New sample: "Once Round the Apple Tree", a cat, her kitten and a bird going round a tree.
- **Dancing to the music: `dance { … }` in a `rig`.** An extension of this package. In place of a
  `clip`, moves one after another, each `beats n` or `bars n` long: `step`, `tap`, `heel`, `kick`,
  `sidestep`, `spin`, `hold`, and the clips `walk`, `run` and `jump`, with `left`/`right`, `turns`
  and `stride`. The beat is the `jingle`'s (its tempo and first beat), or the dance's own `tempo`,
  and a bar is `meter` beats. Over `blend` beats every bone is slerped from one move into the next,
  and a foot that is down in both stays locked; one between two places steps, lifted. `with
wave|jazz|clap|point` turns an arm or both over what the move does, `with nod` the head. The
  last move blends into the first, so a dance that ends where it began loops without a seam; one
  that does not is told how far off it ends. None of the words is a keyword, and a rig without a
  `dance` is what it was (README, "Dancing to the music").
  - `sceneInfoOf(model).skeletons[…].rig.dance` has its tempo, beats, moves and where it ends, and
    the tool's answer says so. New on `.`: `DANCE_MOVES`, `DANCE_GESTURES`, `MAX_DANCE_MOVES`,
    `MAX_DANCE_SECONDS` and the types `RigDance`, `DanceMoveName` and `DanceGesture`.
  - New sample: "Three Brass Cats Tap-Dance", three clockwork cats tap-dancing on a stage to a
    jazz tune of eight bars.
- **Hair and skirts that swing: `sway "pony 1" { … }` in a `skeleton` or a `rig`.** An extension
  of this package. The named bone and the line of bones below it swing after what carries them:
  each joint is pulled toward where the bone above would carry it (`stiffness`), its swinging dies
  away (`damping`), both over its `mass`, under `gravity`, kept to its lengths and within `limit` of
  its rest, and out of balls and capsules about other bones (`collide "head" radius 0.12`, and
  with a `to` a capsule). It is worked out once while the model is built, after every key,
  `ik`, rig clip and dance, at 240 fixed steps a second and kept as 30 rotation keys a second, so
  any frame rate, any order of seeks and the animated GLB and USDZ show the same swing. A looping
  motion is warmed up until the swing loops without a seam; one that does not settle has what is
  left spread over the loop, and a warning. A `skinned` mesh over the bones bends with them, as a
  skirt does. Bones in an `attach` of a rig's bone may now be bones of their own, and the rig's
  body then follows the rig's bones only. None of the words is a keyword, and a script without a
  `sway` is what it was (README, "Hair and skirts that swing").
  - `sceneInfoOf(model).skeletons[…].sways` has each one's bones, colliders, how far it swings and
    whether it settled, and the tool's answer says so. New on `.`: `MAX_SWAY_COLLIDERS`,
    `MAX_SWAY_KEYS`, `MAX_SWAY_WARMUP`, `MAX_SWAY_WORK`, `SWAY_DEFAULTS`, `SWAY_RANGES` and the type
    `SkeletonSway`.
  - New sample: "A Twirl in a Ponytail and a Flared Skirt", a dancer whose ponytail and skirt swing
    out as the dancer spins, to a tune of eight bars.
- **A camera and lights that move: `key`, `target` and `cut` in a `camera` or a `light`.** An
  extension of this package. `key t …` lines in seconds, or `key bar n` and `key beat n` of the
  `jingle`'s tempo from its first beat, say where the camera stands, what it looks at and its
  `fov` (a zoom), and a light's `color`, `intensity` (new: the brightness, in place of the
  colour's alpha), `position`, aim, `spread` and `penumbra`, on the model's own timeline. `ease
linear|smooth|hold|curve` goes between keys (`curve` a smooth path through them), and `key t
cut …` jumps there, the shot before held until then. `target "lead"` looks at, or aims a
  spotlight at, a part of the model by name wherever its motion takes it: a shape, an `animate`,
  a `skeleton` or a `rig` (each now takes `name`; a rig is followed by its hips), or a bone in it
  as `"lead/head"`; `target x y z` is a point. Both viewers go there frame by frame while nobody
  has turned the view; the user's own turn takes the camera, and Reset gives it back where the
  script has it then. A seek, a loop and a still of `renderShapeScript` at a `time` see the same.
  As for any camera and light, what cannot be read skips the block with a warning and never stops
  the script, and nothing of it is in the model or an export. A camera or a light without keys
  or a named target is what it was, and none of the words is a keyword (README, "A camera and
  lights that move").
  - `sceneInfoOf(model).camera.stage` and `.lights[…].stage` have the channels, keys, cuts and
    what each follows, and the tool's answer says so in a `Stage:` sentence. New on `.`:
    `cameraAt`, `lightAt`, `aimOf`, `channelAt`, `describeStage`, `MAX_STAGE_KEYS`,
    `STAGE_EASES`, `STAGE_BAR_BEATS` and the types `StageCamera`, `StageLight`, `StageChannel`
    and `StageEase`; `ScriptCamera` and `ScriptLight` have `look` and `stage`;
    `createViewerCamera(…).setTime(time)` and `createViewerLighting(…).setTime(time)`.
  - New sample: "A Duet in Four Shots", two dancers filmed in four shots cut on the bar, with a
    follow-spot on each and one sweeping the curtain, to an original tune of eight bars.
- **Dancers that travel, a camera that follows, and particles: `formation`, `follow` and
  `particles`.** An extension of this package. A `formation { … }` block at the root, above the
  rigs, of `at t "name" x y z` lines (seconds, or `bar n` / `beat n`) says where each dancing
  `rig` of that `name` stands at a time; it goes from mark to mark easing in and out, a step a
  beat (two if a step would be long), each foot put down under the body and held by its `ik`
  while it is down, so no foot slides. `face front` (the default) or `face path`, for the block or
  a mark. A step over 1.6 legs, marks out of order, at another height or after the dance stop the
  script; dancers that come too close, a name no rig below has and a dancer that does not end
  where it began are warnings. In a `camera`, `follow "lead"` (a line or a key's word) stands it
  at its `position` from where that dancer is on the floor, and `target` and `follow` take
  several names for their middle. `particles confetti { … }` and `particles stars { … }` throw
  seeded pieces at `burst` times: each piece's place is a formula of its seed and age, so a seek,
  a loop and a still are the same whatever came before, and a burst near the end goes on at the
  start. 4,096 pieces in all and 8 blocks, each one instanced mesh drawn beside the model by both
  viewers (`createModelDisplay`); they are not part of the model, its report or any export
  (README, "Formations, a camera that follows, and particles").
  - `sceneInfoOf(model).formation` and `.particles`, said in the `Stage:` sentence as
    `Formation: …` and `Particles: …`; a rig's `dance.travels`. New on `.`: `travelAt`,
    `travelsOf`, `travelShare`, `describeFormation`, `FORMATION_FACES`, `MAX_FORMATION_MARKS`,
    `MAX_FORMATION_DANCERS`, `MAX_TRAVEL_STEP`, `particlesOf`, `describeParticles`,
    `PARTICLE_KINDS`, `PARTICLE_DEFAULTS`, `MAX_PARTICLES`, `MAX_PARTICLE_BLOCKS`,
    `MAX_PARTICLE_BURSTS`, and the types `StageMark`, `StagePoint`, `FormationFace`,
    `ScriptFormation`, `TravelMark`, `Travel`, `ParticleField`, `ParticleKind`,
    `ScriptParticles` and `ParticlesDraft`.
  - New sample: "Three Dancers Trade Places", a dancer, a chibi and a robot who trade places
    round a triangle to an original tune of eight bars, with a finale under confetti and stars.
- **A cel-shaded character with a face: `rig anime`, `face` and `toon`.** An extension of this
  package. `rig anime { … }` is a rig of its own geometry, drawn as in a Japanese animated film:
  slender, about six and a half heads tall, with fingers on two bones each, a face drawn onto a
  real head (gradient irises with highlights, lashes, brows, blush), clumped bangs, twin tails
  and a pleated skirt that swing by themselves, and a modest concert dress with a corset, choker,
  gloves, shorts and tall boots; `hair`, `eyes`, `skin`, `color` and `accent` colour it. A
  `face { … }` block keys `expression`, `mouth` (vowels), `wink`, `blink` and `hands` (gestures)
  on the shared timeline, in seconds, beats or bars, with seeded blinks between, so a seek is
  the same whatever came before. `toon` is a material line for any shape (`shade`, `outline`,
  `ink`, `gloss`; `toon none`): flat light and shadow with a sharp, smooth edge, kept by its
  material's clones. Ink outlines are drawn by both viewers beside the model, about a line wide
  on the screen; they are not part of the model, its report or any export (README, "A
  cel-shaded character with a face").
  - A rig's clip or dance no longer keys the bones its `sway`s swing (the anime rig's tails and
    skirt). Other rigs have no such bones and are unchanged.
  - `RIG_KINDS` and `RigKind` on `.` have `"anime"`.
  - Under `toon`, the shadowed side takes 0.45 of each light, tinted, and the lit
    side 0.8 to 1 of it, so that several lights do not add up to white.
  - New sample: "An Idol's Encore", an idol in the default colours who sings, winks and dances
    eight bars on a lit stage, filmed with cuts to her face, to an original tune.
  - Drawn closer to its manner after review: a softer, shorter chin; almond eyes lifted at the
    outer corner with a dark winged liner, a smaller iris and a finer brow of the hair's tone; a
    nose drawn in a short line; a fringe parted off the middle whose broad locks curl in to a
    scalloped edge, and side locks turned to frame the face. The twin tails were fat tubes
    that kinked and broke into spikes as they swung (their locks were offset across the world,
    not across the tail, and stepped along it): each is now eleven slim lens-shaped locks laid
    in the tail's own frame along a smooth line from inside the tie, each tapering to its own
    point, shaded gold to amber with a fine ink of the hair's tone; its bones arc out and down.
    A ball on each upper arm's bone fills the shoulder as an arm is raised; the shoulders slope
    into the neck. The belt and its larger gold buckle sit over the skirt instead of under it;
    the choker has a lace knot at its front. The boots come over the knee and the bare leg ends
    inside them, so no skin shows through at the knee, and the shafts have no highlight stripe.
    The skirt's pleats are deeper; a lifted knee no longer shows through it (its thigh
    colliders are as thick as the leg, and its strands may give further, stiffer and damped).
  - `with hips`, `with cheer` and `with cheek` dance overlays: hands on the hips, both arms up
    in a V, and a hand up by the cheek for a wink and a peace sign in a close-up. A built
    part may be drawn from both sides (`double`), as the anime skirt is.
  - Ink outlines are about twice as wide (about two pixels on a 1080-line screen), and a dark
    toon takes a thin sheen at its edge where a light reaches it.
- **Characters that speak: `dialogue`.** An extension of this package. One `dialogue { … }` at
  the root, above the rigs that speak, of `line "name" at [bar|beat] T [for S] "words"` lines,
  each optionally with `reading "かな"`, `vowels "a i u - o n"`, `lang ja|en` and `audio
"BASE64"`, and the block's `speech device|none` and `duck D`. It works with or without a
  `jingle` (beats and bars are the jingle's, or the default 120 without one). README, "Characters
  that speak".
  - **Lip sync, baked.** A `rig anime`'s mouth moves with each line by itself: kana a mora a
    shape (small kana, ー, っ and ん read), English by simple rules (a vowel group a syllable,
    the lips shut before one after m, b or p), kanji guessed and warned of unless the line has a
    `reading`; `vowels` says the shapes outright. They are mouth keys of its face (phase 21's),
    so a seek is the same in any order and the face's own keys are kept outside the lines. A
    rig anime with no dance moves for its lines (until a second after the last).
  - **Recorded lines.** `audio` is the line's own sound: 16 kHz mono 8-bit µ-law (G.711) in
    standard base64, at most 12 s a line and 40 s a script, its length checked before anything
    is allocated and every character before it is decoded. A recorded line lasts as long as its
    sound, and its mouth opens only where it is voiced and is shut in its silences.
  - **Captions** in both viewers, over the bottom of the model, a function of the time (any seek
    shows the right ones), and a **Captions (WebVTT)** download (`shapeScriptToVtt`,
    `dialogueVtt`) where a model speaks.
  - **One sound.** `createModelSound().attach(playback, score, dialogue)` mixes the music, turned
    down under each line (`duck`, 0.35 by default), with the recorded lines into the one buffer
    that is the playback's clock, so pause, seek, loop, a hidden page and `dispose` act on the
    lines as on the music; a model with lines and no music has a sound button too. Still silent
    and no audio context until the button is pressed. `mixModelAudio`, `renderModelAudio` and
    `encodeWav` on `./sound` make the same mix in Node (`scripts/render-sound.ts`).
  - **The device's own voice**, opt-in by the script (`speech device`) and by the button: a line
    with no `audio` is said by the page's speech synthesis with a voice whose `localService` is
    true (never one over the network) as the clock passes its start; a pause, a seek, a hidden
    page and turning the sound off stop it, and only what this page said is ever cancelled (a
    line is not said over other speech: its caption is). `sound.speech` says which voice speaks,
    or why none does, and both viewers show it.
  - The answer says what the lines came to (`Dialogue: 4 lines by "host" (1 recorded, 3 said by
the device's own voice where it has one), 3.6 s said, 16 mouth keys; …`), and the tool's
    language description has a `dialogue` entry.
  - The anime face's mouth groups are named `mouth <shape>`; `mouthShownAt` reads which is shown.
  - New sample: "A Host Says Hello", a cel-shaded host who greets the audience in Japanese and
    English, dances a little to an original tune and says "やっほー!" in a synthesised recorded
    voice (`scripts/make-line-audio.ts`, no recording), filmed close for each line.

## 8.4.1

- Fix: `orientation` as a command inside a block (`group { orientation … }`, a custom shape's
  body) turned the block within the world instead of within the block around it, dropping every
  enclosing turn. A group of doors turned a quarter turn inside a train turned an eighth came out
  square to the world, lying across the body. It now sets the rotation within the frame its scope
  began in, as upstream's is a block's own orientation in its parent; a second `orientation` in the
  same scope still replaces the first, and at the root nothing changes. `orientation` as a
  property of a shape was already right.

## 8.4.0

- **`presentShapeScript` reports what it built.** A script that builds is not always the model its
  author meant, and the tool said only that it was displayed. Its message now carries the model's
  size, how many meshes and triangles are drawn, and what each CSG block did, by line:

  ```
  Saved ShapeScript to artifacts/shapes/bracket-1796999808978-2b9275ec.shape
  Warnings:
    line 14: `difference` removed nothing: no shape after the first reaches into it. Move them into the first shape, or take them out of the block.
  Size 4 x 3.5 x 1 units (x y z), 2 meshes, 739 triangles.
  CSG:
    line 1: `difference` of 3 shapes removed 12.5% of the first
    line 14: `difference` of 2 shapes removed nothing
  ```

  The warnings are a `difference` or an `intersection` that removed nothing, a block that left
  nothing, and a script that draws nothing. They come second in the message, and the result's
  instructions begin with them: correct each and call again, or tell the user. The model is still
  shown. The first line of the message is as before, and so are the skipped commands and `print`
  lines, which follow the report.

- **The same report as `jsonData.report`** on a successful result (`ShapeReport`), which had no
  `jsonData`. `data` is unchanged, and so are the tool's arguments: a host changes nothing.
- **The View shows it too**: a line of size, meshes and triangles above the model, and the
  warnings as a notice. It computes them from the script it drew, so they follow an edit made in
  its own editor.
- New on `.`: `shapeReportOf(group)`, `describeShapeReport`, `summarizeShapeReport`, and the types
  `ShapeReport`, `CsgBlockRecord` and `PresentShapeScriptJsonData`. `sceneInfoOf` answers `csg`
  beside `warnings` and `logs`, and a parsed `csg` node carries its `line`.
- **A GLB carries each shape once.** Shapes that are the same vertex for vertex (the parts a loop
  places, a `define`d part placed again) are written as one mesh that every node drawing it points
  at, and equal materials as one material. A model of 2,701 parts in five shapes is 0.46 MB
  instead of 24.5 MB. Nothing changes in what a reader shows; shapes that differ in `size` stay
  separate. The View's GLB download gets the same. STL is unchanged.
- **So does a USDZ**, from `exportShapeScriptUsdz` and from the View's download: one geometry file
  per shape, which every prim drawing it refers to. The same model is 1.6 MB instead of 57.2 MB.

## 8.3.0

- **The viewer takes the host's theme.** Its panel, text, border, control and accent colours are
  the host's custom properties when it has them (`--bg-panel`, `--bg-elevated`, `--text`,
  `--border`, `--accent` and the rest; they reach a shadow root), so in a light theme the card is
  light, and in a dark one it matches the panels around it. A host without them sees the viewer's
  own dark colours, as before. Errors and notices keep their own red and amber.
- **Models are lit so their faces read apart.** A sky/ground hemisphere light, a key light and a
  fill light replace one ambient and one directional light, under which every face of a box was
  nearly the same colour. Exports and `renderShapeScript` are unchanged.
- **The ground behind a model** is a soft gradient in the theme's colours; the canvas is
  transparent. A script's own `background` still paints the scene as before. The grid is drawn
  in the card's text colour, faint, and follows a change of the page's theme.
- **One toolbar row:** Reset camera, Wireframe and Grid are icon buttons, their words in the
  tooltip and the accessible name. Wireframe and Grid say whether they are on (`aria-pressed`).

## 8.2.3

- Dependencies: `three` and `@types/three` 0.187 (was 0.186), `three-mesh-bvh` 0.9.18. A host on
  `three` 0.187 no longer gets a second copy of it. No change in behaviour.

## 8.2.2

- Internal cleanup, no change in behaviour (the same as MulmoClaude #3360 made to its copy before it switched to
  this package). The evaluator's vector `+` / `-` / `*` / `/` share two helpers, `zipKeepingLeft` (keeps the left
  vector's length) and `zipToShorter` (truncates to the shorter one), instead of four copies of the loop; the
  converter's "merge the parts, dispose them" step is one `mergeOwnedParts`. A new test pins the length rules, and
  passes on the code before this change too.

## 8.2.1

- **`renderShapeScript` no longer fails on large models with "Navigating frame was detached".**
  The render page carried the whole scene as JSON inside one response, and the driver hands each
  response to Chromium as a single DevTools message: from about 100 MB the page's frame was
  detached mid-load. Every lattice of 20 x 20 x 20 cells did that (153 MB at `detail 8`, 286 MB at
  `detail 12`). The scene is now fetched by the page in parts of at most 16 MB (`sceneChunks`)
  and parsed once; those two lattices render in about 11 s and 17 s. Text from the script (an
  object's `name`) is no longer in the page at all, only in the scene data. Renders are otherwise
  unchanged: the shipped models compare exactly as before.

## 8.2.0

- **The preview's CSG can run through manifold** (phase 2 of the manifold proposal), behind an
  opt-in: `csgEngine: "manifold"` on a conversion, or `enableManifoldCsg()` once for every
  conversion. The default stays three-bvh-csg. With manifold, every CSG block's result is
  watertight, each face keeps its operand's material (a cut face shows the cutter's colour, as
  before), smooth normals are carried through and turned the right way on subtracted faces, and
  `stencil` repaints the first operand's surface. A block with an operand manifold cannot take (an
  open or flat one) is left to three-bvh-csg, so nothing shows less than before. It is also faster
  (Chessboard 865 -> 406 ms, Train 338 -> 112 ms), and a lattice inside a `union` previews: the
  10 x 10 x 10 one in about 8 s, where three-bvh-csg is refused at the time limit.
- **Compared on the shipped models** (`scripts/compare-csg-engines.ts`): Ball, Cog and the Hollow
  Sphere sample have the same surface per material; rendered, the models differ from
  three-bvh-csg in at most 0.12% of pixels (Chessboard, whose board keeps faces between coincident
  operands under three-bvh-csg that a watertight result cannot have).
- `exportShapeScript` and `renderShapeScriptSheet` take `csgEngine` and load manifold when asked;
  `ensureCsgEngine()`, `setDefaultCsgEngine()` and `csgEngineFor()` are exported, as are the
  `CsgEngine`, `CsgEvaluator` and `CsgOperand` types. manifold's loader is shared by the STL export
  and the preview (`src/shapescript/manifoldModule.ts`).

## 8.1.1

8.1.0 was published from a checkout without #21, so these shipped in neither it nor its notes.

- **Faster, lighter printable export for large lattices.** The union is done region by region
  (manifold's WebAssembly build is single-threaded, and a lattice's parts overlap only their
  neighbours), parts go to manifold without a separate three.js vertex merge, the report's
  vertex-merge check uses typed arrays, and inputs are freed once merged. A 20 x 20 x 20 cube
  lattice (35,721 parts) went from 124 s and 4.8 GB to 53 s and 4.0 GB at `detail 12`, and 31 s
  and 2.7 GB at `detail 8`; the 10 x 10 x 10 one from 8.6 s to 6.6 s. Same bodies, genus and
  volume.
- **`detail 8` for thousands of parts**: the language prompt, the STL tool's prompt and the README
  recommend it, with the measured times and sizes; below 8 the parts intersect into more pieces and
  the export gets no faster.
- **A model of thousands of parts that share one centre** (2,000 identical cubes, concentric
  solids) exports instead of overflowing the stack.

## 8.1.0

- **`exportShapeScriptStl`: a printable STL.** The model as one watertight solid for a slicer,
  through manifold (`manifold-3d`, WebAssembly) rather than the preview's CSG engine, whose output
  slicers reject as non-manifold. Every top-level solid is merged (no `union` needed), CSG blocks
  are evaluated by manifold in the preview's order wherever they occur (placed, stored with
  `define`, returned by a function), and the file is in millimetres, Z up, resting
  on Z = 0 (`unitScale`: mm per unit, default 1). The answer carries a report: size, parts merged
  and skipped (flat or open parts, by name), bodies, genus, volume, non-manifold edges after a
  slicer-style merge, and warnings. `shapeScriptToPrintableStl` is the same without the tool.
  manifold is a new dependency, loaded on first use. The View's Download -> STL is unchanged.
  A 10 x 10 x 10 cube lattice (3,630 struts, 1,331 joint spheres) exports as 1 body of genus
  2,300 with no non-manifold edges in about 9 s, as loose parts or inside a `union`. Sealed
  hollows are reported as `cavities`, not as extra bodies; lines and text outlines as skipped.
- **Lattice guidance for the agent**: the language prompt and the tool's prompt say to write a
  model of hundreds of parts without a `union` block — the STL export merges them, and the
  preview cannot evaluate such a union in time — and to make parts overlap where they join.
- **A large `union` no longer runs into the vertex ceiling.** A CSG block charged every
  intermediate result and kept them all, so a union of n parts cost about n^2 vertices; it now
  holds and charges only the latest. The time limit is also checked before each boolean, so a
  big block is refused at the limit rather than running for minutes.
- **Nested `for` expressions share one iteration budget** (#14): each loop alone was capped, so
  nesting could ask for 10^10 values. The time limit is checked inside them too.
- **Tuple `=` and `<>` compare recursively** (#19): nested tuples compared only their first
  components, and string tuples threw.
- **`cylinder`, `cone`, `circle` and `polygon` use every `size` component** (#18):
  `cylinder { size 1 2 3 }` was 1 x 2 x 1.
- **Portrait render tiles fit the model** (#17): the camera was framed by the height only, and a
  160 x 900 tile cropped the model to a fifth of its width. Square and landscape tiles are
  unchanged.
- **The source editor's saves are queued** (#15), so a second Apply cannot leave the older script
  on disk; **a reply for a result no longer shown is dropped** (#16).
- **No non-null assertions**, and no lint exemption for this package. Indexing the code has
  already bounded goes through `at()`, which throws rather than passing `undefined` on.

## 8.0.0

- **Moved from MulmoClaude**, where it was `@mulmoclaude/shapescript-plugin` up to 7.1.0. The code,
  the tools (`presentShapeScript`, `renderShapeScript`, `exportShapeScriptUsdz`,
  `manageShapeScript`) and the entries (`.`, `./vue`, `./render`, `./style.css`) are the same; the
  package name is what changes, so a host swaps its imports from `@mulmoclaude/shapescript-plugin`
  to `@gui-chat-plugin/shapescript`.
- **Nothing is imported from MulmoClaude.** The artifact path helpers come from
  `@gui-chat-plugin/common` (a dependency) and `ARTIFACTS_ROOT` from `gui-chat-protocol`, whose peer
  range is now `^2.3.0`. The `@mulmoclaude/core` peer is gone. The check a `path` outside
  `artifacts/shapes/` goes through (`files.byPath`) is a local copy of MulmoClaude's
  `classifyFilePath`, since the protocol doesn't define `byPath`.
- The README says what a host provides, and what each tool does without it.
- **Fixed: a script could inject markup into the render page.** `./render` put the scene into an
  inline `<script>` with `JSON.stringify`, which leaves `</script>` alone, so an object `name` or
  `print` text holding it ended the element and the rest ran in the headless browser — able to
  replace the PNG. The page now escapes `<` in everything it interpolates (`scriptJson`). 7.1.0
  has this bug.
- **`@types/three` is a dependency**, not a dev dependency: the published declarations import from
  `three`, which ships no types of its own, so a TypeScript consumer without its own `@types/three`
  got TS7016 with `skipLibCheck` off. 7.1.0 has this too.
- **`renderThumbnail` is optional** in `manageShapeScript`'s context, as a capability a host may not
  have; without it every post goes up without a picture. Before, a host had to pass a function
  that answered `null`.
