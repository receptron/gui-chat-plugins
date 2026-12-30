# @gui-chat-plugin/shapescript

`presentShapeScript` — interactive 3D visualizations authored in the **Mulmo3DScript** language.
The plugin ships its own Mulmo3DScript parser / evaluator and a Three.js renderer (CSG via
`three-bvh-csg`), so a model is described as text and rendered in the chat canvas.

**Names.** The product is **Mulmo3D** and its language is **Mulmo3DScript**, in every language
the View speaks. The language began as a subset of [ShapeScript](https://shapescript.info/mac/)
and "upstream ShapeScript" below means that one. What a program reads keeps its name: this
package (`@gui-chat-plugin/shapescript`), the tools (`presentShapeScript`, `renderShapeScript`,
`exportShapeScriptUsdz`, `exportShapeScriptStl`, `manageShapeScript`), the exported functions and
types, the `.shape` extension and `artifacts/shapes/`.

Ported from [`@gui-chat-plugin/present3d`](https://github.com/receptron/GUIChatPluginPresent3D)
(MIT, same authors). The tool is named `presentShapeScript` here — the upstream `present3D`
name, and the `Present3D*` type names, are renamed throughout.

Moved here from MulmoClaude in 8.0.0: it was `@mulmoclaude/shapescript-plugin` up to 7.1.0, with the
same code and tools. MulmoClaude and MulmoTerminal are its hosts today; MulmoChat and MulmoGlass
don't use it yet.

See [Indexed meshes, LOD and streaming tiles](docs/tiles.md) for UV coordinates, portable geometry, CityGML conversion, camera paths and offline tile movies.

## What a host provides

Everything reaches the host through gui-chat-protocol's context. Beyond `files.artifacts`, three
things are optional extensions the protocol doesn't define: a host that has them passes them in,
and each tool says what happens without one.

|                                                       | Used for                                                                         | Without it                                                                    |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `files.artifacts` (`FileOps`)                         | saving a new `script` under `artifacts/shapes/`, reading and editing it, exports | the model is shown but not saved (no `filePath`); `path` and the exports fail |
| `files.byPath` (`FileOps`, not in the protocol)       | a `path` to a `.shape` outside `artifacts/shapes/`                               | such a `path` is refused; `artifacts/shapes/…` paths still work               |
| `gallery` (`ShapeGalleryWriter`, `manageShapeScript`) | the public gallery on mulmoserver, over the host's signed-in session             | `manageShapeScript` throws `NOT_CONNECTED_MESSAGE`                            |
| `renderThumbnail` (`manageShapeScript`)               | a thumbnail for a gallery post, usually `renderShapeThumbnail` from `./render`   | the post lands without a picture                                              |

`./render` rasterises with Puppeteer's headless Chromium, an optional peer. A host without it gets
`RenderUnavailableError`, carrying the install hint, from `renderShapeScript`, and
`renderShapeThumbnail` answers `null`.

## Exports

| Entry         | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.`           | `TOOL_NAME`, `TOOL_DEFINITION`, `executePresentShapeScript`, `pluginCore`, `samples`, `parseShapeScript`, `astToThreeJS`, `executeShapeScriptDispatch` + the `artifacts/shapes` path rules                                                                                                                                                                                                                                                                                                                                    |
| `.` (export)  | `shapeScriptToUsdz`, `sceneToUsdz`, `USDZ_MIME_TYPE`, `USDZ_EXTENSION`, and the **`exportShapeScriptUsdz`** tool (`executeExportShapeScriptUsdz`, `EXPORT_USDZ_*`); `shapeScriptToGlb` / `sceneToGlb` / `GLB_*` and `shapeScriptToStl` / `sceneToStl` / `STL_*` alongside; the printable STL and the **`exportShapeScriptStl`** tool (`shapeScriptToPrintableStl`, `executeExportShapeScriptStl`, `EXPORT_STL_*`). Browser-safe: none needs a canvas, so the View's download buttons and a host's MCP tool run the same code. |
| `./render`    | **server-only** — `renderShapeScriptSheet`, `renderShapeScriptStill` (the viewers' own picture, opt-in: "Looking at a model") and the render pages. Rasterises a model to a PNG with Puppeteer's headless Chromium (an OPTIONAL peer); a host without one gets `RenderUnavailableError` carrying the install hint.                                                                                                                                                                                                            |
| `./sound`     | **for a page alone** — `createModelSound`, the music of a model that moves, in time with its playback ("Music: `jingle`"). The synthesizer is loaded only once the sound is turned on; nothing on `.` imports this entry.                                                                                                                                                                                                                                                                                                     |
| `./vue`       | the `ToolPlugin` (View + Preview + `SYSTEM_PROMPT`), plus everything on `.`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `./style.css` | the compiled component styles (Vite lib mode does not auto-inject them)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

```ts
import type { ToolContext } from "gui-chat-protocol";
import { executePresentShapeScript } from "@gui-chat-plugin/shapescript";

// The handler does not read the context; the host passes its own.
const context = {} as ToolContext;

const result = await executePresentShapeScript(context, {
  title: "Circular Pattern",
  script: `
define count 12
for i in 1 to count {
    define angle ((i / count) * 6.283)
    cube {
        position (cos(angle) * 3) 0 (sin(angle) * 3)
        color (i / count) 0.5 (1 - i / count)
        size 0.5
    }
}`,
});
```

## USDZ export

`exportShapeScriptUsdz` writes a model out as a USDZ archive (AR Quick Look on Apple devices, or
any USD viewer): a still model, at an optional `time`, and with `animation: true` one that plays
its whole motion ("The whole motion in a GLB or a USDZ"). A host wires it against the same `{ files: { artifacts, byPath? } }` context shape
`executeShapeScriptDispatch` takes — a full `FileOps`, or just `read` / `write` / `exists`
(`ShapeFileOps`) — no browser, no `node:*`:

```ts
import {
  executeExportShapeScriptUsdz,
  EXPORT_USDZ_TOOL_NAME,
  EXPORT_USDZ_DESCRIPTION,
  EXPORT_USDZ_SCHEMA,
  EXPORT_USDZ_PROMPT,
} from "@gui-chat-plugin/shapescript";

// register { name: EXPORT_USDZ_TOOL_NAME, description: EXPORT_USDZ_DESCRIPTION, inputSchema: EXPORT_USDZ_SCHEMA }
const { message, filePath } = await executeExportShapeScriptUsdz(
  { files: shapeFiles },
  args,
);
```

The file lands at `artifacts/shapes/<slug>-<epoch-ms>-<token>.usdz`. The View's **Download**
menu (USDZ item) builds the same archive in the browser with `shapeScriptToUsdz` and saves it locally.
USDZ units are metres, so `size 1` is one metre in AR.

The same menu also offers **GLB** (binary glTF, for the web and game engines; vertex colours
survive as `COLOR_0`) and **STL** (binary, geometry only, in world space, for slicers),
built the same way by `shapeScriptToGlb` and `shapeScriptToStl`. That STL is the model as displayed,
every part a separate shell; for printing, use the printable STL below.

A GLB and a USDZ carry each shape once. Shapes that are the same vertex for vertex — the tiles a
loop places, a `define`d part placed again — are written as one mesh that every node drawing it
points at (in a USDZ, one geometry file that every prim refers to), and materials that are the
same are one material: plain glTF and plain USD, which every reader takes. A model of 2,701 parts
in five shapes (694,794 triangles) is a GLB of 0.46 MB instead of 24.5 MB and a USDZ of 1.6 MB
instead of 57.2 MB. Shapes that differ in `size` are different shapes, since `size` is in the
vertices.

## VRM characters: `vrm`

A script places a VRM 1.0 model the host has loaded, as it places a shape:

```
vrm "avatar.vrm" {
  position 0 0 0
  orientation 0 0.5 0   // turned half round, in half-turns
  size 1
}
cube {
  position 1 0.25 0
  size 0.5
}
```

`position`, `orientation` (`rotation`), `size`, `name` and the transforms in force place it. It
is in metres with its feet at the origin, facing +Z. It keeps its own materials (MToon and its
outlines), nodes, skeleton, morph weights and the pose its file has; `color` and `material` do not
apply to it. It cannot be used in a boolean, a builder, `mesh`, a value made into one of those, a
`skinned` or a `physics` body.

**Display only**: no spring bone simulation (hair and skirts move with their bones, without
swinging). MToon's scrolling textures stand still. Without a `motion` or a `dance` it stands as its file has it.

### Playing a VRM Animation: `motion`

```
vrm "avatar.vrm" {
  motion "walk.vrma" speed 1.2 repeat 3 plant 1
}
```

`motion` plays a [VRM Animation 1.0](https://vrm.dev/en/vrma/) file the host has loaded, on the
model's humanoid bones: walking, running, jumping, vaulting, dancing, talking gestures, whatever
the clip holds. `speed` (0.1 to 10), `repeat` (a whole number, 1 to 100) and `plant` (0 to 1,
[below](#foot-planting-plant)) are optional and go on the same line. A `vrm` has one `motion` or one `dance`, not both; different `vrm`s in a scene may
each have their own.

- Each bone is turned as the file turns it from its T pose. The hips travel as in the file, scaled
  by the model's hips height over the file's, then placed and sized with the model. A `repeat` goes
  on from where the one before ended on the ground (x and z, not height); a clip that does not end
  in the pose or facing it began with jumps there.
- The clip is read at 60 poses a second. It plays, seeks and goes round as any motion does, and a
  camera's `target "name"` follows the hips.
- Not read: expressions, lip sync, look-at, and any animation after the file's first. A talking
  clip moves the body, not the mouth; for the mouth, use [`dialogue`](#characters-that-speak-dialogue)
  or a [`face`](#the-face-face).
- No contact correction unless `plant` asks for the feet's: on proportions unlike the
  performer's, feet may slide or sink and hands may miss or pass through the body. There is no ground, wall or prop collision, so place
  what a vault goes over yourself. Use `layer` for upper-body clips.
- The model's file pose is taken to be the T pose VRM 1.0 requires, and so is the animation's. A
  bone the model lacks is skipped, its turn still carried to the bones below it.

#### Blending repeats

To smooth a change of pose between cycles, overlap them in playback seconds.
For example, `motion "Walk.vrma" speed 0.86 repeat 2 loopBlend 1.55 plant 1`
takes about 10 seconds. Choose an overlap where both cycles have the same supporting foot.
The rotations and hips blend first, then the engine stabilizes foot contacts.
The overlap defaults to zero and can be at most half a cycle. A positive value requires
at least two cycles. Place camera and layer keys within the new duration
`repeat * clipDuration / speed - (repeat - 1) * loopBlend`.

#### Foot planting: `plant`

`plant 1` holds a standing foot still over the ground, to remove the slide a retargeted walk or run
can have. It is 0, the clip as it is, unless asked; between 0 and 1 takes that share of the
correction.

- A foot stands while it and its toes are near the ground and the toes are nearly still, for a
  tenth of a second or more (at `speed` 1). It is then held where its toes (the foot, without
  toe bones) were on average, and the correction fades in and out over 0.12 s on either side.
- Only the thighs, shins and feet are turned, and only x and z are corrected: heights, the foot's
  own turn, the hips, the upper body and any `gesture` stay. A knee keeps the way it bends.
- A contact that wanders more than 0.15 of the leg's length is taken for a slide the clip means
  and left alone. A leg already straight cannot reach farther, so some slide may remain there.
- The ground is flat, at y 0 of the model. It does not stop feet sinking or floating.

#### Upper-body layers: `layer`

```
vrm "avatar.vrm" {
  motion "Walk.vrma" repeat 4 plant 1
  layer "Talk.vrma" upper start 0.25 duration 3 blend 0.35 weight 0.8 speed 1 mode override
}
```

A `layer` plays part of another VRM Animation over the upper body while the `motion` goes on: a
character that walks and talks. It goes on a line of its own, with the file, then the mask, then
its options.

- The mask is `upper` (spine, chest, neck, head, shoulders, arms, hands and fingers), `arms`,
  `leftArm`, `rightArm` (shoulder to fingers, the character's own side) or `head` (neck, head, jaw
  and eyes). No mask takes the hips or legs, and a layer's own travel is not used.
- `start` and `duration` are required, in seconds of the `motion` as played. The layer must end by
  the `motion`'s end (raise `repeat` for more). Its clip is read from its beginning; one shorter
  than the window holds its last pose.
- `blend` is the seconds of fade in and of fade out (0 to half the `duration`; by default the less
  of 0.25 and a quarter of it). `weight` is 0 to 1 and `speed` 0.1 to 10, both 1 by default.
- `mode override`, the default, takes the bones toward the layer's pose. `mode add` adds the
  layer's turn from rest to what the bones already do.
- Each bone takes the turn on its parent that the layer's clip has, so it sits on the `motion`
  below it. A bone the clip or the model lacks is left to the `motion`.
- Layers need a `motion` (not a `dance`). They apply after `plant`, in the order written, and before
  any `gesture`. A `vrm` takes at most 16.

### The face: `face`

```
vrm "avatar.vrm" {
  motion "Talk.vrma"
  face {
    blink every 3
    key 0 expression happy mouth rest
    key 0.5 mouth a weight 0.65
    key 0.7 mouth o
    key 0.9 mouth rest
    key 1.5 expression neutral
    key 2 wink left
  }
}
```

`face` goes in the `vrm` block, beside its `motion`, one statement per line.

- `blink every S` (seconds) or `blink none`.
- `key T` (`T` in seconds), then any of `expression neutral|happy|smile|relaxed|sad|angry|surprised`,
  `mouth a|i|u|e|o|n|rest`, `wink left|right` or `blink`.
- This is a subset of a [`rig`](#ready-made-characters-rig)'s `face`: no `hands`, and none of its
  other expression or mouth names.
- It drives the morph target binds of the model's VRM 1.0 expressions, so what shows depends on the
  avatar's file.
- A [`dialogue`](#characters-that-speak-dialogue) line naming the `vrm` moves its mouth by itself.
  During a line its shapes take the place of the face's `mouth` keys, which hold outside the
  lines.

Use `key 1 expression surprised weight 0.6 mouth o weight 0.35` to soften a reaction. Each weight
ranges from 0 to 1 and defaults to 1. Some expressions already open the mouth. Use `mouth rest` to
remove the vowel. Use `expression neutral` before a wink if a smile closes both eyes.

Expression and mouth keys hold independently and fade over 0.1 s. An avatar without its own
`smile` uses half of `happy`. The default blink interval is about four seconds. With a jingle you
can also use `key beat 2` or `key bar 1`.

### Looking: `gaze`

```
animate {
  name "orb"
  key 0 position -0.6 1.5 1.5
  key 5 position 0.6 1.5 1.5
  sphere { size 0.1 }
}
vrm "avatar.vrm" {
  gaze target "orb" start 0 duration 5 blend 0.3 weight 1
}
```

`gaze` goes in the `vrm` block, on a line of its own. It turns the head, neck and eyes, within
their limits, toward a target in world space: an object by its `name`, followed as it moves, or a
point, as in `gaze target 1 1.5 2 duration 5`.

- `duration` is required, in seconds. `start` is 0 by default.
- `blend` is the seconds of fade in and of fade out, by default the less of 0.25 and a quarter of
  the `duration`. `weight` is 1 by default.
- A `vrm` takes one `gaze`.
  Use `gaze camera duration 5` to follow the position keys of a scripted camera.
  Moving the viewer camera by hand has no effect on the gaze.
- The eyes follow the way the avatar's VRM 1.0 `lookAt.type` says. A `bone` avatar turns its eye
  bones. An `expression` avatar (painted eyes) is shown its `lookLeft`, `lookRight`, `lookUp` and
  `lookDown`, as strong as the file's range maps make them, and its eye bones are left alone.
  Where none of those four has anything bound to it, eye bones are turned if the model has them;
  otherwise only the head and neck turn.
- A target directly behind the character releases the gaze.

### Reaching: `reach`

```
animate {
  name "orb"
  key 0 position 0.25 1.2 0.3
  key 5 position 0.4 1.4 0.25
  sphere { size 0.08 }
}
vrm "avatar.vrm" {
  reach left target "orb" start 0 duration 5 blend 0.3 weight 1
  reach right target -0.25 1.3 0.32 duration 5
  gaze target "orb" duration 5
}
```

`reach` goes in the `vrm` block, on a line of its own, with the arm (`left` or `right`, the
character's own side) and a target. It moves that wrist, the origin of the hand bone, toward the
target by turning the upper and lower arm.

- The target is in scene coordinates: an `animate` block by its `name` (written on the `animate`
  itself), followed as it moves, or a point, `target x y z`.
- `duration` is required, in seconds. `start`, `blend` and `weight` default as for
  [`gaze`](#looking-gaze): 0, the less of 0.25 and a quarter of the `duration`, and 1.
- A `vrm` takes one `reach` for each arm.
- The arm starts from the current motion, layers and gestures. The solver leaves the hand's
  local rotation alone. Use a hand bone gesture to turn the palm.
- The wrist stays between 20% and 99.99% of the arm length during a full solve. The reach fades
  near the shoulder and behind the opposite side of the torso to avoid flipping the elbow.
- Arms are solved before gaze. When aiming at a bone on another character's head, the arm uses
  the bone's position before gaze turns the head on that frame.
- Nothing is grasped or held, and there is no collision avoidance: the arm may pass through the
  body or an object.
- `reach` does not turn the head. Add a `gaze` at the same target, as above, for the character to
  look at what it reaches for.

### Dancing: `dance`

```
jingle {
  tempo 128
  musicbox "C5 E5 G5 E5:5"
}
vrm "avatar.vrm" {
  dance {
    step bars 1
    sidestep beats 4 right
    sidestep beats 4 left
    spin beats 4 with wave right
  }
}
```

The `dance` is a [`rig`](#ready-made-characters-rig)'s: the same moves, `with` gestures, `tempo`, `meter` and
`blend`, on the `jingle`'s beat (write the `jingle` first), or at the dance's own `tempo` (beats a
minute), or 120. It is at most 300 s and plays, seeks and goes round as any motion does. It is
what a `rig humanoid` would dance, put onto the model's humanoid bones from its rest pose, which
VRM 1.0 has as a T pose. The dancer's right is its own right, and it faces +Z. Its hips and feet
are scaled to the length of its legs, so feet that are down stay down on other proportions; hands
are not aimed, so a `clap` or `hips` may miss or pass through a body shaped unlike the rig's, and
so may sleeves and skirts. A `formation` does not place a `vrm`. A camera's `target "name"`
follows a dancing model's hips.

### Acting: `gesture`

```
vrm "avatar.vrm" {
  motion "walk.vrma" repeat 3
  gesture wave right start 0.3 duration 2
  gesture point left start 3 duration 1
  gesture nod start 0 duration 1
  gesture shake start 4 duration 1 blend 0.15
  gesture bone "head" start 5 duration 2 {
    key 0 orientation 0
    key 1 orientation 0 0.15 0
    key 2 orientation 0
  }
}
```

A `gesture` is laid over the `motion` or `dance`, or plays on a model with neither. It moves only
the bones it uses; the hips' place, the legs and every other bone go on as before.

- `wave` and `point` take `left` or `right` (the character's own side) and pose that arm, hand and
  fingers in place of what the arm was doing. `nod` and `shake` are added to the head's and neck's
  own movement.
- `start` and `duration` (0.1 or more) are seconds, on the gesture's line, and are not changed by a
  `motion`'s `speed` or `repeat`. `blend` is the seconds of fade in and of fade out, from 0 to half
  the duration; without it, a quarter of the duration, at most 0.25.
- `gesture bone "name"` keys any VRM humanoid bone. A key's time is seconds from the gesture's
  start. Its `orientation` is `roll yaw pitch` in half-turns, each from -1 to 1, turned from the
  bone's rest pose about the model's axes, and takes the place of the bone's own movement. An
  `ease linear`, `smooth` (the default) or `hold` line says how it goes between keys. Joint limits
  are not checked: keep an elbow or a knee to the way it bends.
- A later gesture goes over an earlier one on the bones they share. A `vrm` takes at most 32, each
  ending by 300 s. One that ends after the `motion` or `dance` makes the whole longer, and the base
  holds its last pose meanwhile.
- The wave and the point do not look at the body: on unusual proportions a hand may pass through
  hair or clothes.

### In a page

The converter is synchronous, so the files are loaded first, with the browser entry `./vrm`:

```ts
import {
  astToThreeJS,
  parseShapeScript,
  disposeObject3D,
} from "@gui-chat-plugin/shapescript";
import { loadVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";

// Bytes you hold, by the name the script asks for: a picked file, a bundled asset.
// A name ending `.vrma` is an animation; any other is a model.
const vrm = await loadVrmLibrary({
  "avatar.vrm": await file.arrayBuffer(),
  "walk.vrma": await motionFile.arrayBuffer(),
});
const model = astToThreeJS(parseShapeScript(script), { vrm });
// …draw it…
disposeObject3D(model); // each model first,
vrm.dispose(); // then the library: its geometry and textures are every instance's
```

Each `vrm` statement is an instance of its own (nodes, bones, morph weights, materials); the
geometry and textures are shared. A script places at most 16.

Nothing is fetched and no name is resolved: a script reaches only the files handed in. A file that
refers to anything outside itself (any URI but `data:`), a VRM 0.x, a plain glTF, or one over
64 MiB (256 MiB together, `maxFileBytes` / `maxTotalBytes`) is refused. Texture dimensions are not
limited, so load files from people you trust.

A `.vrma` is held to the same: a binary glTF with `VRMC_vrm_animation` 1.0 and a `hips` bone above
the ground, naming nothing outside itself and requiring no other extension (no compression or
sparse accessors). At most 16 MiB a file (`maxMotionBytes`), 32 animations a library, 300 s a clip
(and 300 s as played, with `speed` and `repeat`), 1024 nodes, and 100,000 keys a channel.

Light it with one directional light of intensity π and a little ambient, as three-vrm's examples
do: the plugin viewers' default rig is brighter and washes MToon out. A script's own `light`s are
used as written. To play a `motion` or a `dance`, hand `createModelDisplay(model)` to `createModelPlayback`
and call its `frame(now)` on each animation frame, as `scripts/vrm-viewer-page.ts` does.

### A viewer in one file

In this repository:

```sh
yarn workspace @gui-chat-plugin/shapescript vrm-viewer scene.shape avatar.vrm walk.vrma -o viewer.html
```

The script names each model and animation by its file name. `viewer.html` holds the code, the
script and those files, and opens from disk in a browser, with no server and no network; drag to orbit, scroll to
zoom. A scene that moves has play, pause and a time control (it starts paused where the system
asks for reduced motion). The page plays no sound: a `jingle` gives the dance its beat. The command never writes over a file: if the output (`viewer.html` without `-o`) is already
there, name a new one, such as `-o viewer-2.html`, or remove the old page yourself. Its copy of the
files is as private as they are. `verify-vrm-viewer` checks such a
page in a headless browser.

### Where it does not work

| Host                                                                         | `vrm` |
| ---------------------------------------------------------------------------- | ----- |
| Your own page, with `./vrm` (and the viewer above)                           | yes   |
| The plugin's chat View and `presentShapeScript` (MulmoClaude, MulmoTerminal) | no    |
| `renderShapeScript`, stills, `./render`                                      | no    |
| `shapescript-mcp` and share.mulmocast.com                                    | some  |
| GLB, USDZ and STL export                                                     | no    |

Each `no` refuses the script with an error naming the model; none leaves it out.
[`shapescript-mcp`](../shapescript-mcp/README.md) takes only its bundled avatar and public shared
avatars, with its bundled motions.

## CSG engine: three-bvh-csg or manifold

The preview evaluates CSG blocks with three-bvh-csg by default. manifold, the engine the printable
STL export uses, can evaluate them instead: per conversion with `csgEngine: "manifold"`, or for
every conversion after one `await enableManifoldCsg()` (in the browser before the first View
renders, on the server before the first tool call — the conversion itself is synchronous, so
manifold has to be loaded first). A host that never opts in never loads manifold.

With manifold the result of every block is watertight, each face keeps its operand's material,
normals are carried through, and `stencil` repaints the first operand's surface; a block with an
operand manifold cannot take (an open or flat one) falls back to three-bvh-csg. On the shipped
models the renders differ from three-bvh-csg's in at most 0.12% of pixels, and manifold is two to
three times faster. A lattice inside a `union` previews with manifold (10 x 10 x 10 in about 8 s)
where three-bvh-csg is refused at the time limit. `scripts/compare-csg-engines.ts` repeats the
render comparison.

## Printable STL: `exportShapeScriptStl`

`exportShapeScriptStl` writes the model as **one watertight solid** for a slicer, through
[manifold](https://github.com/elalish/manifold) (`manifold-3d`, WebAssembly) instead of the
preview's CSG engine, whose output is not watertight:

- **Every top-level solid is merged**: parts placed side by side print as one object, without a
  `union` block. CSG blocks are evaluated by manifold too, in the order the preview evaluates
  them (`union`, `difference`, `intersection`, `xor`; `stencil` keeps its first operand's shape),
  wherever they occur — placed, stored with `define`, or returned by a function. A block whose
  result is empty is left out and reported; a model with nothing left is refused.
- **Print coordinates**: millimetres, Z up, resting on Z = 0. `unitScale` is millimetres per
  Mulmo3DScript unit (default 1, so `cube` is a 1 mm cube).
- **Parts that are not closed solids** — a flat `circle`, a `fill`, an open path, text outlines —
  are skipped and listed, by `name` where they have one; a CSG block whose first operand is one
  of them is skipped too.

It answers the saved path and a printability report (`PrintReport`, also returned on its own by
`shapeScriptToPrintableStl`). For a 2 x 2 x 2 cube lattice — a strut on every cell edge, a joint
sphere on every node — at `unitScale` 10:

```
Size 23.5 x 23.5 x 23.5 mm, 1 body, genus 28, volume 1681.4 mm3, 9468 triangles.
81 part(s) merged, 0 skipped; 0 non-manifold edges.
```

Genus 28 is struts - nodes + 1 (54 - 27 + 1): the struts and joints are fused, not overlapping.

with a warning when parts only touch (non-manifold edges after merging vertices within 1e-5 mm,
as a slicer does), when parts were skipped, and when the result is more than one body.

manifold is loaded on first use with a dynamic `import()`, so a host that never exports a
printable STL never loads its WebAssembly. It is a dependency of this package, and it brings its
own (`@gltf-transform/*`, `commander`, … for its CAD tooling, which this package does not call).
Wire the tool like the USDZ one, with the same `{ files }` context and
`EXPORT_STL_TOOL_TIMEOUT_MS`.

**Lattices.** A lattice of hundreds of struts and joints is best written as loose parts, with
no `union` block: this export merges them into one solid (a 10 x 10 x 10 cube lattice — 3,630
struts and 1,331 joint spheres — exports as 1 body of genus 2,300 in about 9 s), while the
preview still evaluates a `union` with three-bvh-csg, which is too slow for hundreds of parts and
is refused at the time limit. The tool and the language prompt both tell the agent so.

Export time and file size grow with the triangle count, so a very large lattice is best written at
`detail 8`. Measured on a 20 x 20 x 20 cube lattice (26,460 struts, 9,261 joints; 1 body, genus
17,200, no non-manifold edges either way):

| `detail` | Time | STL    | Peak memory |
| -------- | ---- | ------ | ----------- |
| 12       | 54 s | 174 MB | 4.1 GB      |
| 8        | 32 s | 92 MB  | 2.7 GB      |
| 6        | 34 s | 131 MB | 3.0 GB      |

Below 8 the coarse struts and spheres intersect into more pieces, so the file grows and the export
is no faster. The union is done region by region (`spatialUnion`): manifold's WebAssembly build is
single-threaded, and a lattice's parts overlap only their neighbours.

The View's **Download → STL** still writes the displayed model (`shapeScriptToStl`); it does not
load manifold in the browser yet.

## The gallery: `manageShapeScript`

`manageShapeScript` is the user's models in the public gallery on mulmoserver
(server.mulmocast.com/shapes), one tool with an `action` — as `manageCollection` is:

| `action`  | Does                                                                                                   | Needs                                                             |
| --------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `publish` | Posts a new model and answers its URL.                                                                 | `title`, `script` or `path`; `acceptLicense: true` unless a draft |
| `update`  | Changes the user's own post in place, sending only the fields given.                                   | `id`                                                              |
| `delete`  | Removes the user's own post and every object under it.                                                 | `id`                                                              |
| `get`     | One post's readable fields and its Mulmo3DScript source — anyone's published one, or the user's draft. | `id`; `save: true` writes a .shape                                |
| `getList` | The user's own posts, drafts included, newest first.                                                   | `limit` (default 20, at most 100)                                 |

The tool's contract — schema, description, the document a post is (`SHAPE_POST_KEYS`, which
mulmoserver's rules pin with `hasOnly`), the keyword normalisation — is the package's; Firebase is
not. A host supplies a `ShapeGalleryWriter` over its own signed-in session (the remote-host
session, which is the user's account on mulmoserver's Firebase) and a `renderThumbnail` —
`renderShapeThumbnail` from `./render`, which answers `null` where no headless browser is installed,
so a post still lands, without a picture:

```ts
import {
  executeManageShapeScript,
  MANAGE_TOOL_NAME,
  MANAGE_DESCRIPTION,
  MANAGE_SCHEMA,
  MANAGE_PROMPT,
} from "@gui-chat-plugin/shapescript";
import { renderShapeThumbnail } from "@gui-chat-plugin/shapescript/render";

// gallery: { uid, authorName,
//            createPost(id, doc), readPost(id), updatePost(id, patch, expect), deletePost(id, expect),
//            listPosts(uid, limit), readScript(ownerUid, id, scriptId),
//            uploadThumbnail(id, png), uploadScript(id, script), deleteObject(id, objectId) }
//          — every member required; null when not signed in
const result = await executeManageShapeScript(
  { files: shapeFiles, gallery, renderThumbnail: renderShapeThumbnail },
  args,
);
result.message; // the sentence (publish / update / delete) or the JSON (get / getList) the agent reads
```

`createPost` must add `createdAt` / `updatedAt` as `serverTimestamp()`; the rules refuse a client
clock. `deleteObject` is what takes an uploaded thumbnail back out when `createPost` is refused, so
no object is left that nothing references. With `gallery: null` the tool throws
`NOT_CONNECTED_MESSAGE`, which tells the user to connect Remote Host.

Publishing a post licenses it under **CC BY 4.0** (`SHAPE_LICENSE`, `SHAPE_LICENSE_URL`), as the
gallery's own editor asks before publishing. The tool asks the same way: publishing a public post,
making a draft public, or editing a public post that has no license yet needs `acceptLicense: true`
— the user's explicit agreement, which `MANAGE_PROMPT` tells the model to ask for and never to pass
on its own — and is refused with `LICENSE_REQUIRED_MESSAGE`, before any upload, without it. A draft
(`published: false`) needs none and records none. The document carries `license` (`"CC-BY-4.0"` or
`null`, a pinned key), and the host stamps `licenseAcceptedAt` as `serverTimestamp()` beside a
grant — in `createPost` when `doc.license` is set, in `updatePost` when the patch carries `license`
(the owner's first agreement; the plugin never sends it for a post already licensed). The rules let
a grant be made once and never moved or removed, so `updatePost` must drop both keys if the stored
document turns out to be licensed already; MulmoClaude's adapter does that inside its transaction.
`get` / `getList` answer `license` and `licenseAcceptedAt` (an ISO string, `""` when none). A
public post with `license: null` predates the gallery's asking and carries no grant; the prompt
tells the model not to present such a model as reusable.

This is a **breaking change of the `ShapeGalleryWriter` contract** (5.x → 6.0.0): a host built
against 5.x does not stamp `licenseAcceptedAt`, so with this plugin its `createPost` / `updatePost`
would send `license` without the stamp and the rules would refuse every public write. A host
takes 6.x only once its adapter stamps the grant.

`update` rewrites the user's own post `id` in place: `readPost` fetches it, the tool refuses it
unless its `uid` is the writer's (only the publisher may change a post; the gallery's rules say the
same, but without a reason), and `updatePost` merges a PATCH — only the fields the caller gave,
plus new object ids — with a server `updatedAt` and no `createdAt`, which the rules freeze. It must
be a field-level update (Firestore `updateDoc`), never a whole-document write, so a field not given
keeps what the document holds now rather than what the read saw; and it must be CONDITIONAL on
`expect` (owner, object ids and published state as read), refusing with `POST_CHANGED_MESSAGE` when the post changed
meanwhile — a `runTransaction` that re-reads, compares and updates — so two racing edits cannot
orphan each other's objects. A field given replaces the post's (an explicit `""` clears
`description` / `prompt` / `aiModel`), one omitted keeps it. A new `script` / `path` uploads a new
script object and thumbnail and removes the replaced ones once the document points at the new ids.

`delete` is the same owner check, then `deletePost` — the document first, so the post is gone at
once, and conditional on `expect` exactly as `updatePost` is (a transaction that re-reads, compares
and deletes), so an update that landed meanwhile keeps its post and its new objects. It answers the
document as deleted, and that version's objects are what `deleteObject` then removes — the script,
the thumbnail and any reference photos, a photo the web editor swapped in meanwhile included, since
`expect` pins the model and not the photos; an object that will not go is a warning, since nothing
links to it.

`get` and `getList` are reads: `readPost` / `listPosts` answer documents as stored (the server
stamps may stay whatever the SDK returns — a `Date`, or anything with `toDate()` — the tool turns
them into ISO strings), and `readScript` downloads the source from under the post's OWNER, which
need not be the session user: the Storage rule opens the objects to anyone. `readPost` must answer
`null`, not throw, for a document the rules hide (another account's draft), as it does for a wrong
id. `listPosts` is the gallery's own "My models" query — `uid == me`, `createdAt` descending — which
the rules admit and the composite index serves.

<a id="shapescript-language"></a>

## Mulmo3DScript language

[Polished metals](examples/effects/metal34.shape) use `material gold` or `material silver`.
The renderer captures the surroundings at the initial pose for the two largest
eligible non-instanced mesh materials. The maps stay fixed during playback.
Use `finish { reflections 1 }` on custom materials to opt in or 0 to opt out.
With sky IBL, metals with metallicity ≥ 0.9 and roughness ≤ 0.32 opt in automatically.

[The meadow](examples/effects/forest34.shape) combines root-level `tree` and `grass`
blocks. Use `type oak`, `type birch` or `type pine` on trees. Give each block a
base centre with `position x y z`, planting footprint with `size width depth`,
nominal `height`, leaf `color r g b`, integer `seed` and `count` (1–40 trees
or 1–40000 blades). Wind ranges from 0 (still) to 1 and runs for 12 seconds
unless you specify `duration`. Add a ground surface separately.

- **Primitives**: `cube`, `sphere`, `icosphere`, `cylinder`, `cone`, `torus`, `circle`, `square`,
  `roundrect`, `polygon`
- **Properties**: `position X Y Z`, `orientation ROLL YAW PITCH` (alias `rotation`), `size X Y Z`,
  `detail`, `smoothing`, `name`
- **Materials** (as properties or scoped commands): `color`, `opacity`, `metallicity`, `roughness`,
  `glow`, `material NAME`, and `refraction`
  ([not upstream's](#glass-that-bends-light-refraction)); `texture "NAME"` draws a picture the host supplied, on a sphere
  by its own coordinates and on any other shape by projection
  ([a subset](#textures-pictures-the-host-supplies))
- **CSG**: `union`, `difference`, `intersection`, `xor`, `stencil`
- **Builders**: `extrude`, `loft`, `lathe`, `fill`, `hull`, `minkowski`, and `bevel`
  ([not upstream's](#rounded-boxes-bevel)), `tube` ([not upstream's](#tubes-tube)) and
  `smoothUnion`, `smoothDifference` and `smoothIntersection`
  ([not upstream's](#smooth-unions-smoothunion)) and `subdivision`
  ([not upstream's](#subdivision-surfaces-subdivision))
- **Deformations**: `bend`, `twist`, `taper`
  ([not upstream's](#deformations-bend-twist-taper)) and `lattice`
  ([not upstream's](#lattice-deformation-lattice))
- **Modifiers**: `mirror`, `solidify` ([not upstream's](#modifiers-mirror-solidify))
- **Scattering**: `scatter` ([not upstream's](#scattering-scatter))
- **Terrain**: `displace` in a `parametric` ([not upstream's](#terrain-displace))
- **Variables & expressions**: `define`, arithmetic / comparison / boolean operators, `in`, ranges,
  parentheses, custom functions
- **Control flow**: `for … in …`, `if` / `else`, `switch` / `case`
- **Built-ins**: `round floor ceil abs sign sqrt pow min max`, `sin cos tan asin acos atan atan2`
  (radians), `dot cross length normalize sum`, `rgb hsb`, `join split trim`, `rnd`
- **Commands**: `detail N`, `seed N`, `smoothing N`, `background`, `print`, `assert`, and the relative
  `rotate` / `translate` / `scale`; a `camera` block is where the viewers look from
  ([a subset](#the-scripts-own-camera)); `light` blocks light them
  ([a subset](#the-scripts-own-lights))

A call is either C-like, with **no space** before its parenthesis (`sin(x)`; `sin (x)` is not a
call), or bare, as upstream: `max 0 (j - 1)`, `sqrt 9`, `sin pi / 2` — the function takes every
value after it, so parenthesise it inside a larger expression: `(sqrt 9) + (sqrt 16)`. Arguments are
a value list; commas (`max(0, j - 1)`) also work here but not in the upstream app. One statement per
line, as upstream: `define a 1 define b 2` on one line is a parse error naming the rule.

## Storage

A new `script` is saved to `artifacts/shapes/<slug>-<epoch-ms>.shape` and the
result names it as `data.filePath`; pass `path` instead of `script` to present a
source that already exists — a `.shape` this tool wrote, or any other on disk —
and it is rendered in place rather than copied. The two are mutually exclusive.
The View's source editor writes edits back to that same file (dispatch kinds
`loadShape` / `saveShape`), and refreshes from disk on open, so a model the agent
rewrote is what the user sees.

All file access goes through the host's generic gui-chat-protocol capability:
`files.artifacts` for `artifacts/shapes/**`, `files.byPath` for anything else.
A host that supplies neither keeps the pre-1.1 behaviour — the script travels
inside the tool result and nothing is written — rather than failing.

## Validation and errors

`executePresentShapeScript` checks arguments, parses the source, evaluates expressions,
and builds geometry headlessly before returning success. Temporary geometry is disposed.
Failures are returned as values, with **no `data` field**, so the host does not open a
broken visualization. The same diagnostic is available as `error` and `jsonData.error`
(the latter is included in the calling agent's tool response):

```ts
const result = await executePresentShapeScript(context, {
  title: "Example",
  script: "cube { size missing }",
});
if ("error" in result) {
  console.log(result.error.code, result.error.message);
  // EVALUATION_ERROR, "Undefined variable: missing"
}
```

Codes: `INVALID_ARGUMENT`, `PARSE_ERROR`, `EVALUATION_ERROR`, `LIMIT_EXCEEDED`.
Parse diagnostics include `line` and `column` when available. Invalid input does not
throw from the tool handler. Successful results retain their existing `{ title, data: { script } }`
contract. Validation executes the script, including geometry construction; the browser
constructs it again for display. The source editor also validates geometry before saving.

## The report

A script that builds is not always the model its author meant: a cutter placed beside the part
cuts nothing, and the engine has nothing to say about it. So every successful build returns what
was built, for the model to check against what it meant (`ShapeReport`, in `jsonData.report` and
as sentences in the message):

```
Saved Mulmo3DScript to artifacts/shapes/bracket-1796999808978-2b9275ec.shape
Warnings:
  line 14: `difference` removed nothing: no shape after the first reaches into it. Move them into the first shape, or take them out of the block.
Size 4 x 3.5 x 1 units (x y z), 2 meshes, 739 triangles.
CSG:
  line 1: `difference` of 3 shapes removed 12.5% of the first
  line 14: `difference` of 2 shapes removed nothing
```

- **Size** is the box of every vertex drawn, in Mulmo3DScript units; **meshes** counts a CSG block
  as one; bare paths and text outlines are counted as paths.
- **Each CSG block of the source is one line**, in the order the blocks were first evaluated (an
  inner block before the one around it). A block a loop or a function runs more than once is
  still one line, with the number of runs. The first twenty are listed.
- **Warnings**, each with what to do about it:
  - a `difference` or an `intersection` that **removed nothing**: its result has the first
    shape's triangle count, its box (to the rounding of a stored position) and its volume (to one
    part in a million). All three, because volume alone cannot tell: a 0.001 notch in a cube of 2
    removes 1.6e-11 of it, and manifold hands a turned cylinder back untouched with its volume
    moved by 2.5e-8. A notch adds triangles; a cut that shaves a whole face, which manifold
    returns with the twelve triangles the cube had, moves the box. Where an engine returns the
    first shape simplified, the block is not reported;
  - a block that **left nothing**;
  - a script that **draws nothing**.

  They are the second thing in the message, and the result's instructions begin with them. The
  model is shown all the same: a warning is not an error.

Not warned of: a `union` whose shapes do not touch, which in a model made to be looked at is an
ordinary way to group parts. A `stencil` and a block of one shape are listed and never warned of.
A block whose first shape is flat has no volume to compare.

The View shows the size, mesh and triangle counts above the model and the warnings as a notice.
It computes them itself (`shapeReportOf` on the scene it built), so they describe the script as
edited in its editor, which the tool never saw. `data` does not carry the report.

## Looking at a model: `renderShapeScript`

The report says how big a model is, not how it looks. `./render` has the tool an assistant looks
with (`executeRenderShapeScript`, with its schema and its description: a host supplies where a
`.shape` is read from and where a PNG is kept). It draws in Puppeteer's headless Chromium, the
optional peer, offline: the page is answered from disk and every other request is refused.

| `quality`         | The picture                                                                                                                                                                                                                                                                                       | For                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `sheet` (default) | Four views on one sheet (or one, `views: "single"`), as before: the model's triangles in their colours under a light of the sheet's own, on a grid.                                                                                                                                               | shape and layout                 |
| `viewer` (opt-in) | **One still drawn by the viewers' own code**: the script's `camera` (or the fitted view both viewers open with), its `light` blocks under the default lights or `lighting: "studio"` (the Studio Lighting below), wood grain, noise, opacity, the `background`. 960 x 540 unless sized (to 1600). | materials, lighting, composition |

**The still is the View's picture, not a second description of it.** Its page
(`dist/still-page.js`, built by `vite.still.config.ts` from `src/render/stillPage.ts`) is handed
the script and runs what the View runs: `astToThreeJS` with its shaders, `createViewerLighting`,
`createModelDisplay`, `scriptFraming` or `fitFraming`. `azimuth` or `elevation`, if given, looks at
the whole model from that side in place of the script's camera; `zoom` moves a fitted view and
never a script camera. The message says what the page drew (read off its scene), what it did not,
and then the report:

```
Saved viewer still to artifacts/images/table.png (960 x 540, drawn as the user's viewer draws it: the script's `camera` (fov 36°); studio lighting; wood grain on 5 materials). Read that file to see the model, then correct its materials, lights or camera in the script and render again.
Size 1.6 x 1.36 x 0.9 units (x y z), 6 meshes, 4572 triangles.
```

**What a picture leaves out is said, for the model at hand** (`sceneEffectsOf` and
`describeOmissions` on `.`). The sheet's message used to be the path alone, and a walnut table
drawn plain brown read as a script that forgot its grain. It now ends with what this model has
that the sheet does not draw, and says nothing more for a model it shows whole:

```
Not in this picture, though the script has it and the viewer draws it: the script's `camera` (the picture frames the whole model); wood grain on 5 materials (drawn in the plain colour); reflections on 1 material with a `metallicity` (nothing around the model to reflect). The sheet is for shape and layout; render with quality "viewer" to see those.
```

|                                         | sheet (`./render`) | viewer still                                               |
| --------------------------------------- | ------------------ | ---------------------------------------------------------- |
| the script's `camera`                   | no: fitted views   | yes, unless a side is asked for                            |
| the script's `light` blocks             | no: a headlight    | yes under `default`; off under `studio`, as in the viewers |
| wood grain, `noise`                     | no: plain colour   | yes                                                        |
| reflections on metal                    | no                 | yes; under `default`, not with `light` blocks of its own   |
| the ground shadow                       | no                 | under `studio`                                             |
| `texture` (a picture the host supplies) | no: plain colour   | no: plain colour (the generated `test-pattern` is drawn)   |
| `opacity`, `background`, bare paths     | yes                | yes                                                        |
| `refraction`                            | yes                | yes                                                        |

**Nothing new is required, and the still fails safe.** Where it cannot be drawn (the page's file
is not found, or the page fails in this browser: `StillUnavailableError`) the same call answers
with the sheet, a first line that says why, the omissions and the report
(`RenderToolResult.quality` is then `"sheet"` and `fallback` the reason). A host with no browser
answers as before, without a picture (`rendered: false`). A script that does not build, and a page
that timed out, throw as before: the sheet is not tried after a timeout, since the host's transport
is sized for one render (`RENDER_TOOL_TIMEOUT_MS`).

To set a render beside a reference picture, `./render` has an opt-in helper,
`compareWithReference(rendered, reference)`: one labelled PNG of the two, from PNGs the caller
supplies. Nothing uses it by default. See [COMPARE.md](./COMPARE.md).

Limits: the still is rasterised, not path traced (PLAN.md, phase 7, has that comparison), in
Chromium's software GL as the sheet is. The model is built twice, once in Node for the report and
once in the page, and the page's CSG is three-bvh-csg's whichever engine the host enabled. A
script's `background` alpha is not used, as in the View; behind a model with no background is a
light grey (the viewers show their host's own ground there).

`yarn tsx scripts/visual-feedback.ts <directory>` writes two drafts and their corrections (a
grain's axis and a bowl that should be brass; a lamp that shines from behind) as stills and as
sheets, with every message the tool answered.

### Japanese lettering in the still: `loadFonts` (opt-in)

`text { font "Noto Sans JP" … }` is drawn in its face only by a viewer that is handed the glyphs.
`renderShapeScriptStill` loads none by default: it makes no request, and such a text is the
built-in Latin outlines (`?` for Japanese) with a `font` warning, as before. Give it `loadFonts`
and it asks that loader once for the faces the script needs, builds with them in Node (so the
report is of the real lettering) and hands the same glyphs to the page as data. The page still
fetches nothing.

The families, weights and files are the MCP server's: `"Noto Sans JP"` and `"Noto Serif JP"` (400,
700), `"Zen Maru Gothic"` and `"Great Vibes"` (400), in compressed pages named
`<family>-<weight>-<page>.bin`. `fontDirectoryLoader(dir)` reads them from a directory on this
machine, and opens nothing but files of that form directly in it.

1. Install, with a browser for the still:

   ```sh
   npm install @gui-chat-plugin/shapescript puppeteer
   ```

2. Get the pages once. They are not in the npm package; they are in this repository at
   `packages/share-site/worker/public/fonts/v1` (with each family's OFL as `.txt`; keep the
   licence beside any copy you pass on):

   ```sh
   git clone --depth 1 --filter=blob:none --sparse https://github.com/receptron/gui-chat-plugins
   git -C gui-chat-plugins sparse-checkout set packages/share-site/worker/public/fonts/v1
   cp -R gui-chat-plugins/packages/share-site/worker/public/fonts/v1 fonts
   ```

   For only what one script needs, `fontFilesFor(script)` lists the file names (the example below
   needs `notosansjp-{400,700}-{0,24,52}.bin`). The bold (700) pages of a Noto family are listed
   when the script has a `weight` statement, or 700 right after the family on its line
   (`font "Noto Serif JP" 700`).

3. Render (`still.mjs`, then `node still.mjs`), with the network off if you like:

   ```js
   import { writeFile } from "node:fs/promises";
   import {
     fontDirectoryLoader,
     renderShapeScriptStill,
   } from "@gui-chat-plugin/shapescript/render";

   // examples/fonts/sakura-ja.shape
   const script = `background .98 .94 .95
   color #D9577A
   text {
    font "Noto Sans JP"
    weight 700
    depth 0.12
    bevel 0.003
    "桜さくら"
   }`;

   const { png } = await renderShapeScriptStill({
     script,
     width: 960,
     height: 540,
     lighting: "default",
     zoom: 1,
     loadFonts: fontDirectoryLoader("./fonts"),
   });
   await writeFile("sakura.png", Buffer.from(png, "base64"));
   ```

A page that is missing fails the call before the browser starts, naming it:
`The still's fonts could not be loaded: Cannot load font "Noto Sans JP" (notosansjp-700-52.bin): not found in /…/fonts`.
That is a plain Error, not `StillUnavailableError`.

A loader is any `(script) => Promise<FontFaces>`. To keep the pages somewhere else, give
`loadFontFaces(script, read)` a `read(file)` of your own: it is passed a file name
(`FONT_PAGE_FILE`), never a URL or a path from the script, and answers the stored bytes. What a
loader answers is checked and copied before it is used (at most 8 faces, one character per glyph,
outline commands only).

Limits: the tool (`executeRenderShapeScript`) and the sheet do not take a loader yet, so there a
`font` is still skipped with its warning. The still draws no `overlay`, so only `text` blocks in
the scene gain a face. A script may span 48 font pages (`MAX_FONT_PAGES`). The page tables are
copied from `shapescript-mcp/src/fonts.ts` and must change with it.

## Studio lighting (opt-in, for comparison)

The View's **Studio Lighting** toggle swaps its default lights for a studio rig: an environment
map made in the page from a neutral room with soft boxes (no image is fetched), Khronos PBR
Neutral tone mapping, and the key light's shadow on a ground at the model's lowest point. It is
off unless pressed, is not kept with the result, and is display only: the ground and the lights
are added to the scene, never to the model, so the report, the size and the downloads do not
change. Leaving the studio disposes what it made (environment map, shadow map, ground). It needs
nothing from the host.

The lights are one module, on `.`, that the MCP view (`@gui-chat-plugin/shapescript-mcp`) uses
too, so a model is lit the same in both:

```ts
import {
  createViewerLighting,
  STUDIO_COMPARISON,
} from "@gui-chat-plugin/shapescript";

const lighting = createViewerLighting(scene, renderer); // the default rig, as it always was
lighting.setScript(sceneInfoOf(group).lights ?? null); // the script's own lights, or null
lighting.setSubject(group); // the model: the ground and the shadow are fitted to it
lighting.setMode("studio"); // or one part at a time, to measure each:
lighting.setMode("studio", { groundShadow: false, toneMapping: false });
lighting.setMode("default"); // disposes what the studio held
lighting.setSubject(null); // before disposing the model
lighting.dispose(); // before disposing the renderer
```

**A metal reflects under the default lights too.** They have nothing around the model, so a flat
face of `material metal` was nearly black. Materials with a `metallicity` above 0, and those with a
`refraction`, now reflect the studio's room there, and no others: less of it for a lower
`metallicity` (or `transmission`) and for a rougher surface
(`METAL_REFLECTION`). A model with neither makes no map and is the picture it was, pixel for
pixel; so is a script with any `light` of its own, which is lit by what it says alone. Where the
map cannot be made, metals are drawn as before. It is made once, for the first metal shown, shared
with the studio rig, and given back by `dispose()`. `lighting.reflections` says whether metals
have it.

**A moving model's shadow is as sharp as a still one's.** The studio's shadow map covered the
whole motion, so a small model that goes far had a coarse, blurred shadow. Given the model's box
in each pose (`const motion = motionReach(group)`, then
`setSubject(group, display.object, motion?.room, motion?.poses)`), it covers the model and goes
with it: call `lighting.update()` after each change of pose. A model that moves in its place has
the map fitted more closely to the whole motion, and it stays there.

`scripts/measure-lighting-quality.ts <directory>` pictures and times both, before and after, in
the installed Chrome (`--software` for a machine with no graphics card).

`STUDIO_COMPARISON` is `{ title, script, camera }`: a scene to compare lighting with (a row of
metal and a row of paint, each from roughness 0 to 1, and three solids standing on the ground)
and the fixed viewpoint to see it from, `HOME_VIEWPOINT`. A host names it to get it: for the View
as the result's `viewState.initialCamera`, for the MCP view as `_meta.shape.camera`. The angle of
view is `VIEWER_FOV` (50°) in both. Ambient occlusion is not part of the rig: it was tried in a
developer's script and left there (`scripts/measure-studio-effects.ts`,
[below](#the-scripts-own-lights)). Thumbnails and `./render` keep their own lights.

### Where the camera stands

The View and the MCP view place their camera by one module, so a model opens framed alike in both
and resetting means the same thing. What decides where the camera is, first to last:

1. **The user's own camera.** Once they turn, pan or zoom, it stays theirs through an applied
   edit and a viewport that changes shape. The View saves it with the result
   (`viewState.cameraState`, `{ position, target }`) and looks from it when the result is opened
   again. The MCP view keeps it only while the model is up.
2. **A viewpoint the host names**, in place of the script's camera and of the fitted view:
   `viewState.initialCamera` for the View (optional; read and never written),
   `_meta.shape.camera` for the MCP view. Either is read with `readViewpoint`, and one that is
   not six finite numbers, or stands on its own target, is ignored.
3. **The script's own `camera` block**, where it has one the viewers can use
   ([below](#the-scripts-own-camera)).
4. **The fitted view**: the model's bounding ball inside the narrower of the frame's two angles
   of view, seen from above, in front and to the right, with the near and far planes a hundredth
   and a hundred times the distance. So a narrow pane, a model far from the origin, one a
   thousandth of a unit across and one ten thousand across are all whole and in sight. Nothing to
   show is framed as a ball of radius 1 at the origin.

**Reset Camera** (the MCP view's **Reset view**) forgets 1 and goes to 2; where the host named
none, to 3; where the script has no camera, to 4. In the View it also drops the saved camera from
the result, so the model is opened afresh next time.

While nobody has moved the camera it follows the script: an edit that changes its `camera`
block goes to the new one, and without a camera an edit that moves or resizes the model is fitted
again (a host's viewpoint stays where the host put it). When the frame changes shape, a fitted
view is fitted to the new shape, and any other steps back along its own line by as much as the
frame narrowed, so what was in sight stays in sight. Only the user's own move is saved, not a
fit, a reset or a step back.

```ts
import {
  createViewerCamera,
  readViewpoint,
  sceneInfoOf,
} from "@gui-chat-plugin/shapescript";

const view = createViewerCamera(camera, controls, { onAdjust: save }); // the user moved it
view.resize(width, height); // now, and whenever the frame changes
view.setScript(sceneInfoOf(group).camera ?? null); // the script's camera, or null
view.setSubject(group); // the model: fitted while nobody has moved the camera
view.setHome(readViewpoint(fromHost)); // the host's viewpoint, or null
view.look(saved); // a camera the user left: kept until reset
view.reset(); // the host's viewpoint, the script's camera, or the fitted view
view.viewpoint(); // where it is now, to save
view.dispose(); // before disposing the controls
```

`fitFraming(group, fov, aspect)` is the fitted view by itself (`{ position, target, near, far }`),
and `scriptFraming(scriptCamera, group, fov, aspect)` is where a script's camera puts it.

### The script's own camera

A `camera` block is read, as upstream's is, and says where both viewers look from when neither
the user nor the host says otherwise:

```
camera {
    position 2.22 1.6111 1.8919      // where it stands, in the script's units
    orientation 0 -0.2818 0.1264     // roll yaw pitch, in half-turns
    fov 0.3                          // the angle of view, in half-turns (54°)
}
```

It is a subset of upstream's camera, and this is all of it:

| Field                                              | Here                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `position x y z`                                   | Where the camera stands. One value is X alone, as every `position`.                                                                                                                                                                                                                                                     |
| `orientation roll yaw pitch`                       | Which way it looks, with every orientation's units and signs: half-turns, clockwise. A camera that is not turned looks down -Z; a positive yaw turns it toward +X, a positive pitch tips it down. Only the direction is kept: the viewers hold the horizon level, so a **roll** is reported in a warning and not shown. |
| `fov`                                              | The vertical angle of view in half-turns, above 0 and under 1. A camera without it has upstream's default, 60° (`SCRIPT_CAMERA_FOV`). A `fov` of 0 or less is upstream's orthographic view, which the viewers do not have: it is reported in a warning and the camera is kept without it, in perspective at that 60°.   |
| `name`                                             | Read and unused: there is one camera to look from.                                                                                                                                                                                                                                                                      |
| `target`, `key`, `ease`                            | This package's own: what it looks at, and where it is at a time of the model's motion ([below](#a-camera-and-lights-that-move-key-target-cut)).                                                                                                                                                                         |
| anything else (`width`, `height`, `background`, …) | Not used, and named in a warning. `width` and `height` size the picture upstream's app exports; here the frame is the host's.                                                                                                                                                                                           |

What a camera leaves out is filled in from the model:

- `position` and `orientation`: it stands there and looks that way. What the view then turns
  about is the point on that line nearest the model's middle.
- `position` alone: it looks at the model's middle.
- `orientation` alone: it looks that way at the whole model, from as far as the fitted view
  stands.
- neither (a `fov` alone): the fitted view, through that angle.

A camera with no `orientation` is not taken as looking down -Z, which is only where an
orientation starts from (`orientation 0 0 0`): it is aimed at the model, as above. A block with
nothing the viewers use (empty, only unused fields, or only an orthographic `fov`) is no camera:
the fitted view, through the viewers' own 50°.

Only the script's **first** camera is looked from, and only one **at the root of the script**: not
inside a block, a loop or a condition, and not after a root-level `translate`, `rotate` or
`scale`. Upstream places a camera by the transforms around it and lets its user pick among
several; neither is done here, and each such camera is skipped with a warning that names its
line.

A camera never stops a script, and never changes the model. Before 8.5.0 every `camera` block was
skipped unread, so a block this reader cannot make sense of (two fields on a line, a value that
is not numbers, a `fov` of a half-turn or more, an undefined symbol) is still skipped, with a warning that
says why; only a block that never closes is an error, as it was. A camera adds nothing to the
scene: the report, the sizes and the USDZ, GLB and STL downloads are those of the script without
it (a GLB carries the script's warnings, as it always has, and so the wording of a camera's). Its
values are read in a scope and a random sequence of their own, so an `rnd` in a camera does not
move what the script scatters.

The script camera's angle (its `fov`, or 60° without one) is the angle of view while the script's
camera is where Reset goes, also after the user turns from it. Under a host's viewpoint, and for
a script with no camera, the angle is the viewers' own 50° (`VIEWER_FOV`), so a host's picture is
the same whatever the script says and a model without a camera opens as it always did. The View's
saved camera keeps a position and a target and no angle.

What `fov` means is upstream's, from its documentation
([Cameras](https://shapescript.info/mac/cameras.html)): the vertical angle, 60° by default, and
orthographic at 0 or less. The one departure is the last: with no orthographic camera here, such
a camera is shown in perspective at the default 60°, standing and looking where it says, in
place of being skipped. The signs and the order of `orientation` were worked out from upstream's
own example scripts: Ball's saved camera looks exactly at its ball only under these signs and
this order, and Train's, Cog's and Chessboard's each face their model. Thumbnails (`Preview`) and `./render` do not read the camera: the render tool takes its own
`azimuth`, `elevation` and `zoom`.

### The script's own lights

A `light` block is read, as upstream's is, and lights the model in both viewers:

```
light {
    color 1 0.9 0.8 0.7
    position 2 4 3
    orientation 0 -0.2 0.3
    spread 0.3
    penumbra 0.5
}
```

It is a subset of upstream's light
([Lights](https://shapescript.info/mac/lights.html)), and this is all of it:

| Field                                | What the viewers do with it                                                                                                                                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`                              | The light's colour, written as any colour is: numbers, a hex colour, a name. White without one. Its **alpha is the light's brightness** (`color 1 1 1 0.5`, `color red 0.5`): 1 without one, and more than 1 is brighter.   |
| `position x y z`                     | Where a point light or a spotlight stands, in the script's units. One value is X alone, as every `position`.                                                                                                                |
| `orientation roll yaw pitch`         | Which way a directional light or a spotlight shines, with every orientation's units and signs: half-turns, clockwise. A light that is not turned shines down -Z, as a camera looks; the same values turn both the same way. |
| `spread`                             | A spotlight's alone: the whole angle of its cone in half-turns, from 0 to 1. 0.25 (45°) without one, as upstream (`SCRIPT_LIGHT_SPREAD`).                                                                                   |
| `penumbra`                           | A spotlight's alone: how much of the cone, from its edge inward, the light fades over, from 0 (a sharp edge) to 1 (fading all the way from the middle). 1 without one, as upstream (`SCRIPT_LIGHT_PENUMBRA`).               |
| `intensity`, `target`, `key`, `ease` | This package's own: the brightness in place of the colour's alpha, what a spotlight aims at, and how the light is at a time of the model's motion ([below](#a-camera-and-lights-that-move-key-target-cut)).                 |
| `shadow true` or `shadow false`      | Enable shadows between opaque meshes for a directional, point or spot light. Off by default. This is a fixed setting, outside the keys.                                                                                     |
| anything else                        | Named in a warning and not used.                                                                                                                                                                                            |

Which of `position` and `orientation` a light has says what kind it is, as upstream:

| The block has | The light is                                                   |
| ------------- | -------------------------------------------------------------- |
| neither       | **ambient**: from everywhere alike. `light {}` is a white one. |
| `orientation` | **directional**: from infinitely far, the same way everywhere. |
| `position`    | a **point** light: in every direction from where it stands.    |
| both          | a **spotlight**: a cone from where it stands, `spread` wide.   |

**Ambient lights are added to the default lights; a light of any other kind takes their place**,
as upstream's lights take the place of its default lighting. So a script with one directional
light is lit by that light alone, and the sides it does not reach are black unless the script
adds an ambient light too (`light { color 0.3 }`). Up to **8** lights that are not ambient are
used (`MAX_SCRIPT_LIGHTS`, upstream's limit); those after are skipped with a warning. Ambient
lights are not counted.

A white light with no alpha shows a surface facing it in the surface's own colour
(`SCRIPT_LIGHT_INTENSITY`), and a light is as bright far away as near: nothing dims with
distance. For an eclipse, aim one directional light along -Z and move the nearer sphere across the beam.
Use a side view to see both bodies. Ambient light and glow remain visible in shadow.

```
light {
    orientation 0 0 0
    shadow true
}
light { color 0.06 }
sphere { size 1 }
animate {
    key 0 position -1 0 -2
    key 2 position 0 0 -2
    key 4 position 1 0 -2
    sphere { size 0.4 }
}
```

The shadow map covers the model's motion. Distant scenery reduces detail, and point lights
require six views per update. The light's `penumbra` controls spotlight falloff only.
The shadow does not simulate refraction through an atmosphere.

**Studio Lighting overrides them.** Under the studio rig no script light is lit and the picture
is the studio's own, the same with a script's lights as without. Leaving it gives the script's
lights back as they were, pixel for pixel: they are kept, not made again. A script applied while
the studio is on has its lights held until then.

Only a light **at the root of the script** is used: not one inside a block, a loop, a condition
or a custom shape, nor one after a root-level `translate`, `rotate` or `scale`. Upstream places
a light by the transforms around it; that is not done here, and each such light is skipped with a
warning that names its line. A `spread` or a `penumbra` on a light that is not a spotlight is
reported and the light is used without it.

A light never stops a script, and never changes the model. Before 8.5.0 every `light` block was
skipped unread, so nothing in one may refuse a script that rendered then: a block that cannot be
read as fields, or a value that is not what its field takes (a `spread` outside 0 to 1, a
negative colour or alpha), skips that light with a warning that says why; only a block that never
closes is an error, as it was. A light adds nothing to the scene the script builds: the lights a
viewer makes of it are the viewer's, beside the model and never in it, so the report, the size
and the USDZ, GLB and STL exports are the same with or without it (`sceneInfoOf(group).lights` is
not in the group's `userData`, which a GLB carries; the GLB does carry the script's warnings, as
always). Its values are read in a scope and a random sequence of their own, so an `rnd` in a
light does not shift the numbers the rest of the script draws.

What is upstream's here was checked against its Lights page: an empty block is a white ambient
light added to the default lighting, an orientation alone is directional and shines down -Z
turned as a camera is, a position alone is a point light, both make a spotlight, a light that is
not ambient replaces the default lighting, at most 8 of those, the alpha of `color` as the
brightness, `spread` as the whole cone in half-turns from 0 to 1 with 0.25 the default, and the
default `penumbra` of 1. What is this package's own choice, and not upstream's: how bright a
light of alpha 1 is (`SCRIPT_LIGHT_INTENSITY`), and that lights do not dim with distance (no
falloff). Thumbnails (`Preview`)
and `./render` do not read the lights and keep their own.

For developers, `scripts/compare-lighting.ts` repeats the comparison in the built MCP view and in
the built View, `dist/vue.js` (`yarn build` first; it needs Puppeteer's Chromium, the optional
peer of `./render`). From the repository root:

```sh
yarn tsx packages/shapescript/scripts/compare-lighting.ts <output directory> [--runs 3] [--gpu]
```

It shows upstream's Train, Cog and Fillet and `STUDIO_COMPARISON`, each from one fixed viewpoint,
in both views, and writes `<model>-<view>-before.png`, `-studio.png` and `-after.png` (default
lights, studio lights, default lights again; `<view>` is `mcp` or `vue`),
`<model>-<view>-outline.png` (the model alone, with nothing behind it),
`<model>-<view>-fitted.png` (the same with no viewpoint given: the script's own camera for Train
and Cog, each view's fitted view for the others), `<model>-<view>-fitted-no-camera.png` (Train
and Cog with the `camera` block commented out) and `results.json` into the directory, which is
yours to choose: the pictures are not kept in the repository. It prints, as the median of the
runs, the time to the first display and the time each switch of lights takes, and exits 1 unless
the picture after is the picture before, pixel for pixel, and the model covers the same pixels of
a stage of the same size in both views: from the fixed viewpoint (given to each as a host's, which a script's camera must
not move, nor lend its angle of view), and with no viewpoint given. It also drags each view that was given no viewpoint and
presses its reset: the drag must change the picture, and the reset must give the picture back,
pixel for pixel (in the View, with the dragged camera saved to the result and then dropped from
it), which for Train and Cog is back to the script's camera. A script with a camera must be
framed differently from the same script without it, and that one alike in both views.
Last, it puts `light` blocks before the comparison scene, a set for each kind of light and one of
several together (`lights-<set>-<view>-before.png`, `-studio.png`, `-after.png`): each set must
change the picture the default lights give, the studio lights must give the very picture they
give the scene with no lights of its own, and going back must give the script's lights again,
pixel for pixel.
Chromium's software GL by default, so the pictures do not depend on the machine's graphics card;
`--gpu` leaves Chromium its own choice.

The View is mounted as a host mounts it, in a page the script bundles in memory: a runtime at
`PLUGIN_RUNTIME_KEY`, the model as its result, the viewpoint as the result's
`viewState.cameraState`, and each result the View emits given back to it. Its viewport is made
the size the MCP view's stage came out, since each view's stage is otherwise whatever its frame
leaves it. From the same viewpoint on the same stage the two frame a model alike, to the pixel,
and so do their fitted views and their views from a script's camera. What still differs between their pictures is not framing: the View
opens with its grid on and stands on the host theme's ground (its own dark one without a theme),
and the page has no icon font (the host loads Material Icons; the toolbar is outside the
pictures).

`scripts/measure-studio-effects.ts` measures what each part of the studio rig does and costs, and
tries ambient occlusion beside them. It needs no build (its page is bundled from the sources in
memory), only Puppeteer's Chromium:

```sh
yarn tsx packages/shapescript/scripts/measure-studio-effects.ts <output directory> [--runs 3] [--frames 90] [--gpu]
```

It draws the same four models from the same fixed viewpoints on a canvas made as both viewers
make theirs (800 x 441, antialiased, transparent), under `createViewerLighting`, seven ways: the
default lights; the studio rig whole; the rig without tone mapping, without the ground shadow,
and with the shadow's edge not blurred (`shadowRadius: 0`); the rig through Three.js's
post-processing chain with no effect in it (`EffectComposer`, `RenderPass`, `OutputPass`); and
that chain with its ambient occlusion pass (`GTAOPass`). For each it times the first frame and
every frame of one turn of the camera about the model, each frame finished before the next is
begun, and writes `<model>-<way>.png`, `<model>-ao-occlusion.png` (the occlusion alone) and
`results.json`. It prints the timings (medians of the runs), how each picture differs from the
one it is compared with (pixels, alpha, the outline, brightness), and what the chain and the AO
pass would add to a bundle that already holds three. The default lights are drawn again last and
must give their first picture, pixel for pixel, or it exits 1.

**The ambient occlusion is in that script's page alone.** Neither viewer imports the
post-processing chain, `StudioSettings` has no switch for it, and the default display is as it
was. What the measurements said, and why it stays an experiment, is in
[PLAN.md](./PLAN.md) (phase 1).

## Textures: pictures the host supplies

`texture "NAME"` draws a picture on a shape: on a `sphere` as a map lies on a globe, and on any
other shape by projecting it along three axes. The picture is never the script's to load: a name
is looked up, as written, among pictures the host put in memory beforehand. Nothing reads a file
or a network address on a script's behalf, so `texture "/etc/passwd"` or
`texture "https://…/wood.png"` is a name with no picture, like any other.

```ts
import {
  setTextureAssets,
  astToThreeJS,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";

// Package-wide: every conversion in this JavaScript realm (the tool, the View, the Preview).
setTextureAssets({ "Earth.png": { width, height, data } }); // null leaves none
// Or for one conversion, in place of the package-wide set:
astToThreeJS(parseShapeScript(script), { textures: { "Earth.png": asset } });
```

**What a host supplies** (`TextureAsset`): `width`, `height`, and `data`, a `Uint8Array` or
`Uint8ClampedArray` of `width × height × 4` bytes — red, green, blue, alpha, sRGB, rows from the
top. A browser's `ImageData` is one as it stands. Encoded files (PNG, JPEG) are not taken: the
core has no decoder and no DOM, so a host decodes with what it has (`createImageBitmap` and a
canvas in a page, an image library on a server). The alpha is carried and not drawn. A picture is
at most 2048 pixels on a side (`MAX_TEXTURE_SIZE`), and the pictures one script draws hold at most
128 MiB of pixels together (`MAX_TEXTURE_BYTES`). A host whose tool runs on a server and whose
View runs in a page sets the assets in both; the assets are held, not copied, until a model is
built, which copies the pixels it draws.

**One name needs no host**: `texture "test-pattern"` is a generated grid (`testPatternTexture()`,
256 × 128: eight columns of hues from red at the left, four rows from light at the top, a white
square in each cell's top left corner), for checking how a picture lies. A host's asset of the same
name takes its place, drawable or not: a host's `test-pattern` that cannot be drawn (below) is
reported and the shape is in its colour, not in the generated grid. The sample "Textured Globe"
uses it.

**How it lies on a sphere**: as a map of the Earth does. The top row is at the north pole (+Y),
the picture's centre faces +X, and it runs eastward (towards -Z from there), so it is not
mirrored seen from outside. These are three.js's sphere coordinates, checked vertex by vertex in
`test/test_textures.ts` with upstream's `Earth.shape`, and in both viewers pixel by pixel
(`scripts/verify-textures.ts`). Which meridian upstream puts the picture's centre on was not
confirmed against upstream's code, so a sphere may be turned about Y from upstream's.

**How it lies on every other shape**: projected along the three axes (a triplanar projection),
which needs no texture coordinates. This is this plugin's own; upstream lays a picture by each
shape's coordinates, so a script's cube is not textured here as it is there. A `sphere` written
as one is the only shape laid by its coordinates; a cube, a cylinder, an extrusion, a lathe, a
tube, a `bevel`'s or a boolean's result, a `mirror`ed or deformed shape, and a sphere that became
one of those or was stored with `define`, are all projected.

- **The frame** is the shape's own: the axes it was built along, before its `orientation` and
  `position`. So the picture turns and moves with the shape, and **turning a shape turns its
  grain**: a plank rolled a quarter turn has its picture a quarter turn round. A builder's or a
  boolean's result is one shape, projected in the frame of its block, so the picture runs
  unbroken across the parts it was made from.
- **The scale** is the model's: one picture covers one unit by one unit, whatever its own
  proportions, and tiles from there. `size` does not stretch it, on the shape or on a block
  around it: `cube { size 2 }` has four pictures a face, and a unit cube has one, centred.
- **Which way up**: a face is drawn as it is seen from outside, never mirrored. On the four sides
  the picture's top is towards +Y; on the top and the bottom it is towards -Z.
- **Between the axes**: a face across an axis is drawn by that axis alone. A slope or a round
  blends the three by the fourth power of its normal, so a bevel's rounds pass from one face's
  picture to the next's.
- **In a boolean**, each face keeps its shape's material: the faces of a textured shape are
  projected, and the cut a plain shape made is in that shape's colour.

The projection is in the material's shader and nowhere else. A shape's vertices, normals, texture
coordinates and triangles are the same with a texture as without (`test/test_textures.ts`), so
what is measured, cut, printed and exported does not change. It is checked pixel by pixel in both
viewers (`scripts/verify-textures.ts`): the scale, which way up, a `size` that stretches the
shape and not the picture, a bevel, a boolean's two materials, and a rolled cube. Not yet there:
a scale and a direction a script can set for a picture (wood has both: "Material presets and wood
grain", below), and a picture's own proportions. The sample "Projected Texture" shows it.

**The colour and the texture**: a texture is drawn as it is, in place of the colour (not tinted by
it), until a later `color` or `texture ""`, and ends with its block. Opacity, roughness,
metallicity and glow apply as before. `texture` is also a shape's own property
(`sphere { texture "a" }`) and a field of a `material { … }` value.

**What is reported and drawn in the shape's plain colour instead** (a warning in
`sceneInfoOf(group).warnings`, the tool result and the viewers; never an error):

- a name the host supplied no picture for;
- an asset that is not RGBA bytes of its stated size, or is larger than the limits;
- a texture on a shape with no normals, which nothing can be projected onto (no shape a script
  builds today is one).

A mesh whose polygons carry their own colours keeps them, with no texture and nothing reported,
as before.

`sceneInfoOf(group).textures` lists the names drawn. `textureAssetToJson` and
`textureAssetFromJson` carry an asset to a viewer in another realm; the reader decodes nothing
until the size a value states is one that is drawn (and, given a budget, within it:
`textureAssetJsonBytes` is that size alone) and its base64 is exactly as long as those pixels. A
`sceneToGlb` or `sceneToUsdz` of a model on screen writes from a copy without the pictures: the
model itself is not changed while the write is awaited. Use `finish` for normal maps. Script-defined tiling and offsets for `texture`
and `background "file"` are unsupported.

**Where it is drawn**:

| Where                                                              | Textures                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| The View and the Preview (`./vue`)                                 | drawn, from `setTextureAssets` in the page (also exported from `./vue`) and `test-pattern` |
| The MCP view (`@gui-chat-plugin/shapescript-mcp`)                  | draws supplied pictures, imported maps and `test-pattern`                                  |
| CLI 8.42.0+ (`render`, `movie` and other browser-based commands)   | draws local PNGs supplied with `--texture`, imported maps and `test-pattern`               |
| `executePresentShapeScript` (validation)                           | checks against `setTextureAssets` where the tool runs                                      |
| GLB, USDZ (`shapeScriptTo…`, `sceneTo…`, the tools, the downloads) | the shape's plain colour without images                                                    |
| STL, printable STL                                                 | geometry only                                                                              |
| `./render` (contact sheets and thumbnails)                         | plain colour                                                                               |
| The MCP shared model page                                          | draws published surface maps and `test-pattern`                                            |

**Sharing.** `manageShapeScript` shares source alone. MCP's `share_shapescript` also
stores [surface maps](../shapescript-mcp/README.md#surface-maps) supplied for publication
or carried by imported parts. A host's private in-memory assets and character references
stay private. The built-in `test-pattern` is always available.

**Disposal**: a built model has one copy of a name's pixels and one `THREE.Texture` for each way
the name is laid in it (on a sphere, projected: two at most, sharing the pixels, which count once
against the 128 MiB), which go with the model:
`disposeObject3D(group)` (exported) releases its geometries, materials and textures, and is what
the View, the Preview and the MCP view call when a model is replaced or the view goes. A
conversion with `drawTextures: false`, or one that fails, makes no texture. An export of a model
on screen takes the pictures off for the write and puts them back.

## Material presets and wood grain

Not upstream's: an extension of this package. Neither adds a dependency or needs anything of the
host.

```
material wood        // also: metal, ceramic, glass
grain x scale 0.4 seed 3
cube { size 1 0.1 0.1 }
```

**Presets.** `wood`, `metal`, `ceramic` and `glass` are material values a script has without
defining them, used wherever a material is (`material wood` as a command or a shape's property,
`define oak wood`):

| Preset    | colour         | metallicity | roughness | opacity | grain |
| --------- | -------------- | ----------- | --------- | ------- | ----- |
| `wood`    | 0.72 0.5 0.3   | 0           | 0.6       | 1       | `y`   |
| `metal`   | 0.78 0.79 0.81 | 1           | 0.3       | 1       | none  |
| `ceramic` | 0.94 0.93 0.9  | 0           | 0.12      | 1       | none  |
| `glass`   | 0.82 0.93 0.95 | 0           | 0.05      | 0.3     | none  |

Each is a whole material, so one after another leaves nothing of the one before (wood after glass
is opaque; metal after wood has no grain), and it ends with its block. The properties after one
change it as they change any material: `color`, `roughness`, `metallicity`, `glow`, `grain`, and
`opacity`, which multiplies as everywhere (`material glass` then `opacity 0.5` is 0.15). A `color`
keeps the grain and the glass's opacity. The names are not keywords: a script that defines `wood`,
`metal`, `ceramic` or `glass` (a colour, a material, a block, a function, an option) uses its own.

**`grain AXIS [scale S] [seed N]`** draws wood over the colour, wherever `texture` is written (a
command, a shape's property, a line of `material { … }`). The wood is a solid, not a picture: growth
rings around a line along `x`, `y` or `z` of the shape's own frame (before its `orientation`), so a
board shows lines down its sides and arcs on its ends, and turning the shape turns its grain. Give
each board the axis of its length.

- `scale`: 1 when absent, where a growth ring is about 0.05 units wide (`GRAIN_RING`); greater
  than 0. A shape's `size` does not stretch it.
- `seed`: which piece of wood, 0 when absent. The same seed is the same piece on every machine;
  boards that share a definition look alike until their seeds differ. It is the grain's own number:
  the script's `seed` and `rnd` do not change it, and it draws nothing from `rnd`.
- A line says the whole grain (`grain z` after `grain x scale 2` has scale 1). `grain none` ends it.
  `grain` is not a keyword either: a script's own `grain` value, function or block keeps its name.
- A `texture` in force is drawn in the grain's place. A mesh with its own vertex colours has none.

**Where it is drawn.** The presets are the existing colour, metallicity, roughness and opacity, so
every viewer and format shows them as it shows those (glass is `opacity`: see-through in the
viewers and a GLB, `opacity` in a USDZ, solid in an STL; a metal has reflections in the viewers,
and highlights alone under a script's own lights). The grain is in the material's shader,
like a projected texture, and changes no geometry:

| Where                                                       | Grain                             |
| ----------------------------------------------------------- | --------------------------------- |
| The View, the Preview, the MCP view                         | drawn                             |
| `executePresentShapeScript`, and `drawTextures: false`      | not drawn; nothing is reported    |
| GLB, USDZ, STL, `./render`, the MCP server's sheet and card | the wood's plain colour, no image |

`grainOf(material)` is the grain drawn on a material, `grainUniforms` what its shader is given,
`MATERIAL_PRESETS` the table above. A model holds one small noise texture for all its grains,
released with it (`disposeObject3D`). `test/test_material_presets.ts` checks the values, the
names a script defines itself and the seed; `scripts/verify-textures.ts` reads the grain's
direction, scale and seed and the glass pixel by pixel in both viewers. The samples "Wooden Chair"
(each board cut along its length) and "Chair and Material Swatches" show them. Not there: grain
baked into an export. A second colour and a bump are `noise`, next; glass that bends what is behind
it is [`refraction`](#glass-that-bends-light-refraction).

## Surface noise: `noise`

Not upstream's: an extension of this package. No dependency, no texture, nothing asked of the host.

```
color 0.8 0.78 0.74
noise color 0.45 0.43 0.4 scale 2.5 seed 7 bump 0.3
cube { size 2 0.1 2 }
```

**`noise [pattern cells] [color C] [scale S] [seed N] [bump B]`** (at least one of them, in any order) is a
solid noise drawn in the material, written wherever `grain` is (a command, a shape's property, a
line of `material { … }`). It is a number from 0 to 1 at every point of the shape's own frame, so
it meets across edges, turns and moves with the shape, and is not stretched by a `size`.

- `color`: the second colour, read as `color` reads one (numbers, a name, a hex, a value). The
  shape's own colour is blended towards it where the noise is high, by a smooth step between 0.3
  and 0.7 of the noise (`NOISE_BLEND`), so both colours are seen whole. Its alpha is not used: the
  opacity is the material's. Without it the colour is left alone (`noise bump 0.5`).
- `scale`: 1 when absent, where the largest features are about 0.1 units wide (`NOISE_CELL`);
  greater than 0. Four lattices are summed, each half the size and half the weight of the last.
- `seed`: which noise, 0 when absent. The same seed is the same noise on every machine. It is the
  noise's own number: the script's `seed` and `rnd` do not change it, and it draws nothing from
  `rnd`.
- `bump`: 0 (none) when absent, up to 4. The surface is shaded as if raised by the noise times
  `bump` × `scale` × 0.1 units, so the slopes are the same at every scale (0.3 is shallow, 1 rough).
  Only the shading's normal changes: the outline and the geometry stay as they were.
- `pattern cells`: the edges between seeded cells in place of patches, for ice cracks, stone joints
  and veins. Each cell of a 3D lattice (0.1 units a side at `scale 1`) holds one point placed by the
  seed, and the noise is 1 where the two nearest points are as near as each other, falling to 0
  inside a cell (`exp(-12 × (d2 - d1))`, in cells: `NOISE_CELL_EDGE`). So `color` is the colour of
  the edges, and `bump` cuts them into the surface where it raises the patches of a plain noise. It
  is solid as the plain noise is: the edges meet around a corner. `cells` is the one pattern a
  script may name; any other word is an error. Without `pattern`, a noise is what it was.

  ```
  color 0.62 0.84 0.96
  noise pattern cells color 0.95 0.98 1 scale 4 seed 5 bump 0.3
  sphere { size 2 }
  ```

- A line says the whole noise (`noise bump 1` after `noise color red` has no colour or pattern).
  `noise none` ends it. A noise and a `grain` take each other's place: of two commands the later
  one is drawn, and of the two among one shape's own lines (or in one `material { … }`), which are
  read together, the noise. A preset (`material metal`) ends a noise, and a `color` after a noise
  keeps it. A `texture` in force is drawn in its place; a mesh with its own vertex colours has none.
- `noise` and `bump` are not keywords: a script's own `noise` value, function or block keeps its
  name, and a line is a noise only when `color`, `scale`, `seed`, `bump`, `pattern` or `none`
  follows the word. `pattern` and `cells` are not keywords either.

**Where it is drawn, and what is shown where it is not.** The noise is in the material's shader
(WebGL 2 integer arithmetic, no texture), and the shape's own colour, opacity, metallicity and
roughness stay the material's. Where no shader draws it, that plain material is what is shown, and
nothing is reported:

| Where                                                  | Noise                                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| The View, the Preview, the MCP view                    | drawn: both colours and the bump                                                         |
| `executePresentShapeScript`, and `drawTextures: false` | not drawn; `noiseOf` still says what it is                                               |
| GLB                                                    | the shape's own colour and opacity (`alphaMode: BLEND` below 1); no image, no normal map |
| USDZ                                                   | the shape's own colour and `inputs:opacity`; no image                                    |
| STL                                                    | the shape alone                                                                          |
| `./render`, the MCP server's sheet and card            | the shape's own colour                                                                   |

So a format keeps the first colour, never the second, and never the bump: choose the `color` a
shape should have without the noise. Transparency is unchanged by a noise in every row (glass with
a noise is as see-through as glass).

**The noise as numbers.** The same function is written twice, in GLSL for the viewers and in
TypeScript for anything that has to know it without a GPU, such as an export that bakes it into
vertex colours or a picture (not done yet). Both hash the same lattice points with the same
integers, so the TypeScript one is the same bits on every machine and the shader agrees with it to
a float's precision. A point is where a vertex is in its geometry, times `noiseFrameScale(mesh.matrixWorld)`:

```ts
const noise = noiseOf(mesh.material); // there with drawTextures: false too
const [sx, sy, sz] = noiseFrameScale(mesh.matrixWorld);
const point = [x * sx, y * sy, z * sz] as const;
noiseValueAt(noise, point); // 0 to 1 (pattern cells: 1 on an edge)
noiseColorAt(noise, [r, g, b], point); // the colour drawn there
noiseHeightAt(noise, point); // the bump's height, in the model's units (cells: 0 or below)
```

`noiseBlendAt` is the share of the second colour, `noiseUniforms` what the shader is given,
`noiseDrawnOn(material)` whether a shader draws it. `test/test_surface_noise.ts` pins the numbers,
the seed and what each format writes; `scripts/verify-textures.ts` holds the shader against the
numbers in both viewers (the colours along two lines of a face, for a cube as it is, scaled and
rolled; the bump's shading against the height's slope) and sees through a noisy glass. The sample
"Perfume Bottle" is a stone slab, glass, a frosted neck and a hammered cap.

Limits: the noise is value noise, whose lattice shows faintly in a deep bump; the bump is shading
only (no silhouette, no shadowing of itself) and fades, with the colours, to its mean where the
pattern is finer than pixels; a script names one pattern, `cells` (the veins of `material marble`
and `material lava` are those finishes' own), whose edges are wider where two cells' points are far
apart and which fades to half the second colour, not to its own lower mean; nothing is baked into
an export.

## Surface colour in GLSL: `glsl`

Not upstream's: an extension of this package, for a pattern that `grain` and `noise` do not draw.

```
color 0.9 0.5 0.2
glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }"
sphere { size 2 }
```

**`glsl "SOURCE"`** is a material line whose string is one GLSL function, named `shade`, with this
signature and no other:

```glsl
vec3 shade(vec3 p, vec3 n, vec3 base) {
  float v = sin(p.x * 6.0);
  return base * (0.5 + 0.5 * v);
}
```

| Argument | What it is                                                            |
| -------- | --------------------------------------------------------------------- |
| `p`      | the point being drawn, in the shape's own frame, in the model's units |
| `n`      | the surface's normal there, in the same frame, of length 1            |
| `base`   | the material's diffuse colour, as linear RGB (not sRGB values)        |

`p` is measured as a `noise` measures a point: along the shape's own axes from its own origin, but
in the model's units and not the shape's, so a `size` does not stretch the pattern. The example's
`sphere { size 2 }` sees `p` out to ±1, not ±0.5. A flat-shaded shape's `n` is its face's.

What it returns is the diffuse colour at that point, linear RGB as `base` is, held to 0–1 in each
channel (0 where it is no number). It takes the place of `base` and is not the pixel: the lights and
the shadows then fall on it, and the roughness, the metallicity and the opacity are the material's
as before. The example darkens the shape's orange in bands along its x.

**A height: `vec4 shade`** (8.28.0). The same function, written with `vec4` before its name, gives
a relief beside the colour:

```
glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }"
sphere { size 1 }
```

The arguments are the same three. Of what it returns, `rgb` is the colour, exactly as a `vec3`
function's, and `w` is the surface's height at `p`: how far it stands out of the shape along its
normal (negative: how far it is cut in), in the units of `p`, the model's. The example is ridges
0.002 high across x, about nineteen to a unit.

- **Lit, not moved.** The lights fall on the surface as on one that high: its normal is tilted by
  the height's slope, as a `noise`'s `bump` tilts it. No vertex moves, so the outline, the shadow
  it casts and what is hit or measured are the plain shape's. Only the slope is seen: a constant
  `w` is flat, and `w + 1.0` draws as `w` does.
- **Not an opacity.** `w` is never an alpha: the opacity is the material's `opacity`, as before.
- **A `vec3 shade` is drawn exactly as it was.** Nothing of a function without a height changed,
  and there is no new word in the language: the head of the one function says which it is. What it
  returns must be what its head names (a `vec4` from a `vec3 shade`, or the other way round, is an
  error at the line).
- **How the slope is found.** Where `w` does not read `n`, the function is called once a pixel
  and the slope is the screen derivatives of its height (`dFdx`, `dFdy`). Where `w` reads `n`,
  through a local too, or that cannot be told, it is called at two more points, `p` shifted by
  `dFdx(p)` and by `dFdy(p)` with the same `n` and `base`, and the slope is the two differences.
  So a height that is a function of `p` alone costs one call; one that uses `n` costs three.
  The colour may read `n` freely.
- **Still in the place of a `grain` or a `noise`.** A height does not add to a `noise bump`: the
  three lines take each other's place as before (below).
- **A `finish`'s `clearcoat` is unchanged**: the coat stays the smooth shape's, over the relief.
- **Nothing is baked.** GLB, USDZ and STL hold the plain shape and its plain colour, with no
  normal map and no displaced vertices.
- **An older reader** (before 8.28.0) refuses `vec4 shade` at its line, as it refuses any other
  head: a host or CLI must be updated to draw one. Parts published before need nothing: a
  `vec3 shade` reads and draws as it did.

A longer one, full-grain leather: pores (`grain`) and creases (`fold`) darken the dye and are cut
into the height, as a shader a script may `export`.

```shapescript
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

**Viewing direction and brushed reflections.** A colour function can take a sixth
argument, the unit vector from the surface toward the camera in the same
scale-corrected local frame as `n`. For an orthographic camera this direction
is parallel across the whole image. Use it to tint grazing angles on scales or
enamel. The physical reflection follows the light and camera independently.
Use `finish` to control its strength and direction relative to the UV tangent.
An `angle` of 0.5 turns the brush direction by 90 degrees.

```shapescript
sphere {
 roughness .25
 metallicity .6
 finish {
  anisotropy .85
  angle .5
 }
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec3 viewDir) {
  float edge = 1.0 - abs(dot(n,viewDir));
  return mix(base,vec3(1.0,.4,.1),edge*edge);
 }"
}
```

Only `vec3` colour functions accept `viewDir`. Keep vertex displacement out
of stacks containing this input so that the geometry stays independent of
the camera. CPU material probes and texture bakes sample along the normal.
Baked colours stay fixed as the camera moves.

**Values and time: `params` and five arguments** (8.29.0). A function may take two more
arguments, a `vec4 params` and a `float time`, and then both, in this order:

```glsl
vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)
vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)
```

There is no form with four arguments, and the two names are the head's: `params` and `time`. A
`vec3` one gives a colour and a `vec4` one a colour and a height, as with three arguments.

```shapescript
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

Two slabs of one water: the second changes its colour and its four values, and nothing of the
first. `demos829/ripples.shape` is this with a camera and lights that show the highlights
moving, and `demos829/tatami.shape` a woven facing that reads its values and no time.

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

**Named defaults (8.33.0).** After the definition of `RippleWater` above, give the second
set of numbers a name. Every shape can now select it with one line.

```shapescript
define ShortWaves shader {
 material RippleWater
 params .16 .007 3 .25
}
cube { material ShortWaves }
```

A variant takes exactly these two lines, in order. The parent must be an earlier five-argument
GLSL shader, including a pinned import or another variant. It supplies the colour, finish and
function. A shape may still override the four values after selecting the variant. The parent
and siblings keep their defaults. Use `export define` to publish a variant. The catalog stores
a standalone snapshot of its parent with the replacement defaults and retains the pinned
import credit. See [bark](demos833/Cedar.shape) and [scales](demos833/FineScales.shape).

- **`params A B C D`** is a material line of exactly four numbers, the function's `params`
  (`.x .y .z .w`). What each one means is the function's own business: a shader says it in its
  description, as this table does for the three studied.

  | Shader         | `x`                 | `y`              | `z`                | `w`             |
  | -------------- | ------------------- | ---------------- | ------------------ | --------------- |
  | `RippleWater`  | wavelength          | amplitude        | period, in seconds | phase, in turns |
  | `IgusaStudy`   | rushes to a unit    | rows to a unit   | height of a rush   | depth of a seam |
  | `LeatherStudy` | density, as a ratio | depth of a grain | depth of a crease  | how much darker |

- **Where the line goes.** In a `shader` definition, before or after its `glsl` line: these are
  the shader's defaults. On a shape, after the `material Name` or the `glsl` line it speaks to:
  all four are replaced, for that shape alone. Each `material Name` begins again from the
  definition's values, so neither the definition nor a sibling is changed by another's line. With
  no `params` line all four are 0.
- **Errors, at the line**: a `params` where no five-argument function is in force (none at all,
  or one of three arguments), a count other than four, and a value that is no finite number as a
  32-bit float.
- **What ends a function ends its values**: `glsl none`, another material, a preset, a `noise`
  or a `grain` in its place.
- **Not an opacity, and not the height.** `params.w` is a value given to the function and the
  returned `w` is the height: neither is the other, and neither is an alpha.
- **`time`** is the scene's time in seconds: where the playback stands, the same number for every
  surface of one scene, and the one a still, a frame of a movie or a shared page asked at a time is
  drawn at. It goes on through a cut and inside a nested `animate`, a seek sets it (back as well
  as forward), a paused scene holds it, and each sample of a motion blur is drawn at its own. It is
  not kept in what is saved or shared.
- **A function alone gives a scene no length.** The length is the motion's (the `animate` above
  stands still for six seconds to give one). A scene with none stays at time 0, and `check` warns
  that its function reads a time that never passes.
- **A function that does not read `time` is not drawn again for it**, a `time` in a local that
  the result never uses included. `demos829/tatami.shape` is such a one.
- **Shapes with different values share one program.** The program is the function's; the four
  values are each material's own and the time the scene's. Sixteen functions a model is counted in
  functions, as before. Shapes with a function are not drawn as instances, as before.
- **The height of a five-argument `vec4 shade`** is found in one call where `w` reads only `p`,
  `params`, `time` and numbers. Where it reads `n` or `base`, or that cannot be told, it is three
  calls, with the same `n`, `base`, `params` and `time` at each. A three-argument function is
  drawn exactly as in 8.28.0.
- **`p` is each shape's own.** Two shapes side by side do not continue one wave across their
  edge: use one mesh, or correct for the shape's place in the function. The water is written for a
  face in XZ and the tatami for one in XY.
- **Only what is lit.** No outline, no collision and no vertex follows the values or the time, the
  values cannot be keyed or named, and GLB, USDZ and STL hold the plain shape.
- **An older reader** (before 8.29.0) refuses a five-argument head and a `params` line at their
  lines. A part with three arguments needs nothing new and is not published again.

### Layered materials and geometric displacement (8.47.0)

Use `export define Name material` for a reusable surface. The existing `shader` spelling also works.
[Intertidal.shape](examples/materials/Intertidal.shape) contains three independent exports. In the
View's Publish dialog choose one definition at a time. With `share_shapescript` specify
`part.kind` as `material` and `part.name` as the selected definition. Each definition must stand
alone. Include the PNG when publishing a textured backing. Existing shader parts need no migration.
Use `search_parts` with kind `material` or `mulmo3d search "rock" --kind material`, then get
the exact reference with `get_part`. Replace the illustrative references below with returned pins.

```shapescript
import "demo/wet-rock@1.0" as Rock
import "demo/moss@1.0" as Moss
import "demo/barnacles@1.0" as Shells
sphere {
 material Rock
 overlay Moss
 overlay Shells
}
```

Each shape takes up to four ordered overlays. The last is on top. `overlay none` clears
the stack. A backing can be a plain colour, PNG texture, grain, noise or GLSL material.
Each overlay requires its own validated `glsl` function and uses its own `params`.
A shape's `params` override only the backing. All functions use the same scene time.
Screen captions still use the separate root `overlay { … }` block.

```shapescript
export define Ridges material {
 coverageMode mask
 displacement .004
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  float m = smoothstep(.1,.85,cos(90.0*p.y));
  return Surface(vec3(.77,.66,.52),.004,vec3(0.0),.81,.0,m);
 }"
}
sphere {
 color .06 .13 .14
 roughness .24
 overlay Ridges
}
```

- With `coverageMode mask`, the last Surface argument controls how much colour, roughness,
  metalness and shader emission to mix over the previous surface. Its signed height times the
  mask adds to the underlying height. The mask leaves the object's opacity alone. Use mask
  as an overlay for this effect. As a standalone base it displays the full material.
- A vec3 or vec4 overlay computes its own colour from `base`, the colour so far.
  The fourth component adds height. These functions retain the underlying finish.
- By default height affects shading only. A positive `displacement` on a height-producing
  material also enables vertex movement for the combined stack. The sum of the declared
  limits clamps the final signed displacement in model units. Colour and shadow passes use
  the same geometry. On noise and grain the fragment sees the procedural colour and vertices
  see the nominal tint. For consistent relief, derive height and coverage from position,
  normal, parameters and time, independently of the backing colour.
- Use continuous normals and a single material on a static mesh. Hard edges may split.
  Skeletal and morph animation, cutout, shells, toon, refraction, vertex colours and
  `finish displacementMap` are outside this path. For supported triangle meshes the
  renderer adds up to 196,608 triangles per mesh within a scene budget of 786,432
  refined triangles. The projected size selects an index range for each draw. Dense
  sources, custom vertex attributes and instanced geometry can retain their own tessellation.
  The finest vertices stay resident. Collision, bounds reported by CLI check, and file
  exports use the original surface. This feature does not bake displaced vertices.
- Each function retains the 2,048-character and 512-token limits. Each distinct stack
  counts against the scene's 16 shader programs.

**Solid materials and surface events (8.54.0+)**

Use `Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec4 stock)`
to keep the texture of a solid continuous across separate pieces. Set `stock X Y Z SEED`
in the shader and override it after `material Name` on each piece. All four numbers default
to zero. Sample `p + stock.xyz` in the original block's axes and use `stock.w` as a seed
in the expression. For example, two pieces of width .64 have offsets −.32 and +.32.
Their cut faces then sample the same location even after moving the pieces apart.
The shader author controls the mapping. This does not infer a cut or rotate the sampling
axes. The stock input takes the place of the shell layer argument.

See [cedar](demos/materials/Cedar.shape), [marble](demos/materials/Marble.shape),
[stone paving](demos/materials/Setts.shape), [brickwork](demos/materials/Brickwork.shape)
and [gravel](demos/materials/Gravel.shape). Publish the exported shader as a shader part
and apply its pinned import with `material`. See [local PNG fitting, comparison and PBR baking](MATERIAL-CLI.md).

Static displaced surfaces can use fewer triangles in flat regions. The renderer estimates
midpoint height error on the subdivision lattice with a threshold of 1% of the displacement
limit. Features smaller than the lattice can be missed. Animated heights, imprints, mapped
surfaces, subdivisions below 16 and meshes beyond the scene's 160,000 sample budget use
regular refinement. See [surface responses](MATERIAL-EVENTS.md) for fading footprints and
wet spots on five-argument Surface shaders.

- **A ShapeScript string, written literally.** The source stands in double quotes after the word,
  and may run over several lines:

  ```
  glsl "vec3 shade(vec3 p, vec3 n, vec3 base) {
    float band = step(0.0, sin(p.y * 20.0));
    return mix(base, base * 0.4, band);
  }"
  ```

- **`glsl none`** ends it.
- **Where it is written.** Among a shape's own lines, in a `material { … }` value, in a `shader`
  definition, or on a line of its own, where it holds for the shapes after it to the end of its
  block. Not in the braces of a call of a block the script defined: a word there is that block's
  option, so `Foo { glsl "…" }` is not this line. Write it on a line of its own before the call,
  inside the definition, or as `Foo { material material { glsl "…" } }`.
- **In the place of a `grain` or a `noise`.** The three take each other's place, and the later line
  is the one drawn; among one shape's own lines, or in one `material { … }`, they are read together
  and the function is drawn whatever their order. A material preset (`material gold`) ends a
  function in force, as it ends a grain and a noise.
- **Not drawn with a picture.** A surface with a `texture` shows the texture and keeps no function.
  A host that builds with `drawTextures: false` keeps the function on the material and does not
  draw it. An export shows the shape's plain colour: nothing is baked into one, a height included.
- **Sixteen functions a model at most** (`MAX_GLSL_PROGRAMS`), each a shader of its own; the same
  function on many shapes is one. More is a `ShapeScriptLimitError` when the model is built.
- **One pure function, not a shader program.** The script gives a colour as a function of a point,
  its normal and the base colour, and nothing more: with three arguments it is a static colour,
  the same at every moment, given no time, no picture and no value of the script's. With five it
  is given the four numbers of a `params` line and the scene's time, and still no picture, no
  uniform of its own and no other value. The text is
  not handed to the GPU as written. It is validated when the script is read, a text that is not
  such a function is an error at its line, and what the material keeps is the validated function
  in a canonical form (`glsl?: string | null` on a material), its locals renamed.
- **What the braces may hold** (`validateGlsl` in `src/shapescript/glsl.ts`, whose errors name what
  it refused): locals, then one `return` of what the head names (a `vec3`, or the `vec4` of a
  `vec4 shade`), and nothing else.
  - A local is `float`, `vec2`, `vec3` or `vec4`, given a value of its own type where it is
    declared and never set again: `float v = sin(p.x * 6.0);`. Sixteen at most.
  - A value is a number (a bare `6` is read as `6.0`), `p`, `n`, `base` (and, in a function of
    five arguments, `params` and `time`; in one of three those two are names a local may still
    have), a local declared before
    it, `+ - * /` and a single unary minus (float with float, vectors of one size, or a float
    beside a vector), parentheses, a swizzle (`.xyz` or `.rgb`, one set of letters, up to four), a
    constructor (`vec3(1.0)`, `vec3(p.xy, 0.0)`: one float, or exactly its components) or a call
    of `sin` `cos` `tan` `asin` `acos` `atan` `exp` `log` `exp2` `log2` `sqrt` `inversesqrt` `abs`
    `sign` `floor` `ceil` `fract` `radians` `degrees` `normalize` `pow` `mod` `min` `max` `step`
    `clamp` `mix` `smoothstep` `reflect` `length` `dot` `distance` `cross`, each in the forms GLSL
    ES 3.00 has (`atan` with one argument or two).
  - Refused: `if`, loops, comparisons and `?:`, assignment to a name already declared, `int`,
    `bool` and matrices, comments, `#` directives, uniforms, samplers and `texture`, any other
    function or a second one, and anything before or after the function.
  - Limits: 2048 characters of source, 512 tokens, 16 levels of parentheses and calls, 32
    characters in a name, 16 in a number. The arguments are not among the sixteen locals.
- **Reusable.** It is a material line, so a `shader` definition may hold one, and an exported one
  is a part (see "Shaders as parts: `shader`, `aurora`").

**In the source, not the package.** None of this is exported from the package's entries: a host
gets a function by building a script that has one, and these are for code in this package.
`validateGlsl(source: string): string` (`src/shapescript/glsl.ts`, with `MAX_GLSL_SOURCE`) returns
the canonical text of the function, still named `shade` with the same arguments and the `vec3` or
`vec4` its source began with, and throws an
`Error` for a source it does not accept. In `src/shapescript/glslMaterial.ts`,
`applyGlsl(material: THREE.MeshStandardMaterial, source: string): void` validates the source again
and installs it on the material, so no text reaches a shader without having passed the validator;
`noteGlsl(material, source)` validates and keeps it without drawing it (`drawTextures: false`);
`glslOf(material)` is the function a built material was given, `glslDrawnOn(material)` whether its
shader calls it; and `MAX_GLSL_PROGRAMS` is the sixteen.

## Glass that bends light: `refraction`

Not upstream's: an extension of this package, and opt-in. `material glass` and `opacity` blend a
shape over what is behind it and bend nothing; a script without this line is drawn as it was.

```
sphere {
    size 1.3
    material glass
    refraction ior 1.5 thickness 0.9
}
```

**`refraction [ior N] [thickness T] [transmission T]`**, in any order, is written wherever `grain`
is (a command, a shape's property, a line of `material { … }`):

| Option         | Absent | Range    | What it is                                                                                       |
| -------------- | ------ | -------- | ------------------------------------------------------------------------------------------------ |
| `ior`          | 1.5    | 1 to 2.5 | how strongly light is bent: 1 not at all, water 1.33, glass 1.5, diamond 2.42                    |
| `thickness`    | 0.5    | 0 or up  | how far light goes inside, in the shape's units (a `scale` around it scales it); 0 bends nothing |
| `transmission` | 1      | 0 to 1   | the share of light that goes through; 0 is an opaque shape                                       |

- A number out of range is an error that says the range. `refraction none` ends it, and so does a
  preset after it (`material ceramic`). A line says the whole of it: what it leaves out is the default.
- `color` tints the glass and `roughness` frosts it (0.05 where the script names none). The 0.3 of
  `material glass` is not applied with it; an `opacity` of the script's own still fades the shape.
- A `noise`, a `grain` or a `texture` is drawn on it as on any material.
- A `metallicity` above 0 lets no light through: the shape is drawn without it, with a warning.
- A shape kept as a value (`define ball sphere { … }`) keeps its colour alone, as before: write the
  line where the value is placed.
- `refraction`, `ior`, `thickness` and `transmission` are not keywords: a script's own keep their
  meaning.

**What is seen through it.** Three.js's `MeshPhysicalMaterial` draws it from a picture of the
model's **opaque** shapes. So put opaque details behind the glass: a shape with an `opacity` below
1, a bare path and another refracting shape are not seen through it, nor is its own far side. It is
one bend at the near surface, not a traced ray. Each refracting shape is drawn by itself, never as
an [instance](#repeated-shapes-are-drawn-as-instances), and the opaque shapes are drawn once more a
frame. Where a script names no `background`, the page shows through.

| Where                               | Refraction                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| The View, the Preview, the MCP view | drawn; under the default lights it reflects the studio's room, as a metal does            |
| `./render`, sheet and still         | drawn                                                                                     |
| GLB                                 | `KHR_materials_transmission`, `_volume` and `_ior`; a viewer without them shows it opaque |
| USDZ                                | no such property there: see-through by `inputs:opacity`, 0.3 at `transmission` 1          |
| STL                                 | the shape alone                                                                           |
| The MCP server's sheet and card     | the plain colour, and the message says so                                                 |

`refractionOf(material)` is what a material draws, `REFRACTION_DEFAULTS` the table's defaults.
`test/test_refraction.ts` checks the language, the materials and the files;
`scripts/verify-textures.ts --only refraction` reads the bending pixel by pixel in both viewers (a
ball that swaps the two colours behind it, and does not at `ior 1`). The sample "Crystal Ball on
Brass" shows it.

## Builders and additional expressions

```text
// Loft joins sections and caps the ends; hull forms a convex envelope.
loft {
    square
    translate 0 0 2
    circle
}
hull {
    cube { position -1 0 0 }
    cube { position 1 0 0 }
}
extrude { polygon { sides 5 } }
fill { square }
lathe path {
    point 0 0
    point 1 0
    curve 1.5 1
    point 1 2
    point 0 2
}

// Paths: absolute points, Bézier control points, a frame moved by rotate/translate/scale.
extrude path {
    point 0 0
    point 1 0
    point 1 1
    point 0 1
    point 0 0
}
fill path {
    for 0 to 8 {
        curve 0 1
        rotate 1 / 8
    }
}

// Stencil changes surface material without cutting away the first shape.
stencil {
    cube { color 1 0 0 }
    cube {
        position 0.5 0 0
        color 0 1 0
    }
}

define offsets ((1 2 3), (4 5 6))
cube { position offsets[0].x offsets[1].y offsets.count }

// Materials, as upstream: hex and named colours, alpha, PBR properties, bundles.
define brass material {
    color #d4a017
    metallicity 1
    roughness 0.3
}
material brass
sphere
cube {
    position 2
    color red 0.5      // red at 50% alpha
    glow orange * 0.3  // emissive
}

// Ranges, the `in` operator, custom functions and bare calls.
define steps 0 to 1 step 0.25
define ease(t) { t * t * (3 - 2 * t) }
for t in steps {
    if t in 0.25 to 0.75 {
        cube {
            position (t * 4) (ease t) 0
            size max 0.1 (t / 2)
        }
    }
}

// A rounded slab from two arcs, extruded; a bare path draws as a line.
extrude path {
    arc { angle -0.5 }
    point -0.5 0
    point 1.5 0
    arc {
        position 1 0
        orientation 0.5
        angle -0.5
    }
    curve 0 0.5
}
```

Also supported: `pi` (no `tau`, as upstream; write `2 * pi`), `true`, `false`, scientific notation, unary `+`,
short-circuit `and`/`or`, string literals, `join`/`split`/`trim`, tuple arguments to `min`/`max`,
zero-based tuple/string subscripts (negative from the end, or by name: `v["y"]`), `.count`, ordinal
members `.first` … `.tenth`, `.last`, `.allButFirst`, `.allButLast`, vector `.x/.y/.z/.w`, size
`.width/.height/.depth`, rotation `.roll/.yaw/.pitch`, color `.red/.green/.blue/.alpha` (or
`.r/.g/.b/.a`) and `.hue/.saturation/.brightness`, custom shape definitions with options (placed
and coloured through `position` / `orientation` / `size` / `color` / `material` on the call), and
`polygon { sides N }` (integer 3–256). Lathe samples curved profiles (drawn on either side of the
axis), and inline builder paths use the same parser as nested paths, including loops and
definitions. A `material` command inside a builder block applies to the builder's result, and
`size` on a builder or group scales it (an extrude's Z is its depth). `print` lines and the
commands that were skipped come back on the root group's `userData` (`sceneInfoOf(group)`) and in
the tool result message.

## Rounded boxes: `bevel`

`bevel` is **an extension of this package: upstream ShapeScript has no such block**, and a script
that uses it does not open in the upstream app. It rounds the edges and corners of a box, or the
rims of a straight extrusion ([below](#rounded-rims-an-extrude-in-the-block)), and a line more
chooses which of them ([`edges` and `rim`](#choosing-the-edges-edges-and-rim)).

```text
bevel {
    radius 0.1
    segments 6
    cube {
        size 2 1 1
        color red
    }
}
```

One statement a line, as everywhere. The rounding is cut from the box and nothing is added, so
the result is exactly as wide, tall and deep as the cube was: a 2 x 1 x 1 cube is still
2 x 1 x 1, and stands where the cube stood.

- **`radius`** (required) is the rounding's radius in the block's own units. More than 0, and at
  most half the cube's shortest side. At exactly half, the faces across that side have no flat
  part left (a `size 3 1 1` cube at `radius 0.5` is a capsule, a unit cube a ball).
- **`segments`** (optional) is how many steps each quarter turn is drawn in: a whole number from
  1, where 1 is a chamfer (a flat cut). Without it, a quarter of `detail` (8 at the default
  `detail` of 32), as a `roundrect`'s corners are drawn. At most 64 (`MAX_BEVEL_SEGMENTS`, the
  steps a quarter of a circle has at the highest `detail`): above that it is drawn at 64, and the
  result's warnings say so, naming the line.
- **The rest of the block builds the box**: one `cube`, with its own `size`, `position`,
  `orientation`, colour, material properties and `name`, all of which the result keeps. The block
  takes the statements a `group` does, so a `translate`, `rotate`, `scale` (or `position`,
  `orientation`, `size` as commands), a `color`, a `define`, a custom block or a loop may come
  before the cube or make it. A `scale` inside the block resizes the box and not the rounding:
  `scale 3 1 1` before a unit cube is a 3 x 1 x 1 box rounded by `radius` all round. Transforms
  outside the block move, turn and scale the finished shape, rounding included, as they would
  any shape.
- `radius` and `segments` may be written anywhere in the block, once each, and are read before
  its other lines, in the scope the `bevel` is written in: a `define` inside the block is not
  in sight of them.
- It is a shape like any other: `define tile bevel { … }` is a value to place again, with
  `.bounds` and `.volume`.

The result is **one closed mesh**: 8 corner patches (eighths of a sphere), 12 edge strips
(quarters of a cylinder) and 6 flat faces sharing their vertices, `8n² + 24n + 12` triangles at
`n` segments. A boolean cuts it and cuts with it under either CSG engine, the printable STL
reports one body with no open edges, and the USDZ, GLB and STL downloads and both viewers take
it as they take a cube. Its normals are smooth across the rounding and flat on the faces, so no
seam shows.

What it refuses, each with an error naming the `bevel`'s line and the reason (nothing is drawn
in place of what was asked for):

| Script                                                      | Error                                                                                                                               |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| No `radius`                                                 | `` `bevel` (line 1) needs a `radius` ``                                                                                             |
| `radius` of 0 or less, or not a number                      | `` `bevel` (line 1) needs a `radius` above 0, not 0 ``                                                                              |
| `radius` over half the shortest side                        | `` `bevel` (line 1) has a `radius` of 0.4, more than half the cube's shortest side — the most a cube of 2 x 1 x 0.6 takes is 0.3 `` |
| `segments` that is not a whole number of at least 1         | `` `bevel` (line 1) needs `segments` to be a whole number from 1 to 64, not 2.5 ``                                                  |
| `radius` or `segments` twice                                | a parse error at the second: `` `bevel` takes one `radius` ``                                                                       |
| Any shape that is not a `cube` or an `extrude`              | `` `bevel` (line 1) rounds a `cube` or a straight `extrude` only, for now ``                                                        |
| No shape, or more than one                                  | `` `bevel` (line 1) rounds one `cube` or `extrude`, and its block built 2 shapes ``                                                 |
| A cube skewed (an uneven `scale` before a rotation) or flat | `` `bevel` (line 1) cannot round a cube that is skewed or flattened ``                                                              |

"Not a `cube` or an `extrude`" is every other primitive, every other builder, a boolean's result,
and a cube or an extrude that became a value first (`define box cube`, then `box` in the block):
only a `cube` or an `extrude` statement, which a custom block or a loop may hold, is known to be
a box or an extrusion.

`bevel` is not a reserved word. A script that defines a value, a function or a custom block named
`bevel` keeps its own meaning for it, and only `bevel {` with no such definition in sight is this
block. The geometry on its own is `roundedBoxGeometry(size, radius, segments)` in
`src/shapescript/bevel.ts`; the package exports nothing new for it.

### Rounded rims: an `extrude` in the block

With one `extrude` in place of the cube, `bevel` rounds the extrusion's **rims**.

```text
bevel {
    radius 0.1
    segments 6
    extrude {
        size 2 2 0.5
        polygon {
            sides 6
        }
    }
}
```

**Which edges.** An extrusion has two kinds of edge, and `bevel` rounds one of them:

- **The rims are rounded**: the edges where the two flat ends meet the side walls. Both ends,
  all the way round, with the one `radius`. The hexagonal slab above has 12 such edges, 6 an
  end.
- **The side edges are not**: the edges that run the length of the extrusion, one for each
  corner of the outline (6 above). They are the outline's own corners and stay as the outline
  has them: sharp for a `square` or a `polygon`, round already for a `circle`, a `roundrect` or
  a path with `curve` points. To round them, round the outline.

A `rim +z` or `rim -z` line rounds one end's rim and leaves the other sharp
([below](#choosing-the-edges-edges-and-rim)). There is no choosing some sides of a rim, and no
radius of its own for an edge.

The rounding is cut from the extrusion and nothing is added: the result has the extrusion's
bounding box, the wall between the two rims is the extrusion's wall, and each flat end is the
outline drawn in by `radius` on every side. Where two sides of the outline meet at a sharp
corner, their roundings meet in a mitre along it.

**What can be rounded** is a _straight_ extrusion of _one closed, convex outline with no hole_:

- the `extrude` extrudes along its own Z, by its `size`'s third number (1 without one), and has
  no `along`;
- its outline is one `square`, `circle`, `polygon`, `roundrect`, or one closed path that turns
  the same way at every point (drawn clockwise or counter-clockwise, with `point`s, `curve`s or
  both). Points in the middle of a straight side do no harm;
- the extrude's `position`, `orientation`, `size` and material, a path's own `position`,
  `orientation` and `size`, and transforms inside the block all apply, as for the cube. A
  `scale` or a `size` resizes the extrusion and not the rounding.

**`radius`** has two limits here, and both are refused beyond, never trimmed:

- **at most half the depth**. At exactly half, the two rims' roundings meet and no straight wall
  is left;
- **less than the inset at which a side of the outline closes up**, so that each end keeps a
  flat part with every side of the outline on it. That inset is half the width of a `square`,
  half the shorter side of a rectangle, the inradius of a triangle or a regular `polygon`, and
  about the radius of a `circle`; the error names it for the outline at hand. Unlike the cube's,
  this limit is not itself allowed: at it an end would lose a side, or all of them.

`segments` is as for the cube. The result is **one closed mesh**: for an outline of `s` sides at
`n` segments, `4s(n + 1) - 4` triangles (2 flat ends, 2 rims of `n` strips and the wall), or
`2s` fewer at a radius of half the depth. A boolean cuts it and cuts with it under either CSG
engine, and the printable STL reports one body with no open edges. Its normals are smooth round
each rim and flat on the ends and walls; across a corner of the outline that turns by 30° or
less (a `circle` at a `detail` of 12 or more) they are smooth too, and a sharper corner keeps
its crease, with a vertex for each side at one place, as a cube's edge has.

What it refuses of an extrude, as above with the `bevel`'s line and the reason:

| Script                                                          | Error                                                                                                                                                                |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extrude { … along path }`                                      | `` `bevel` (line 1) rounds a straight `extrude` only, for now — this one is swept `along` a path ``                                                                  |
| An open path (a wall), alone or beside an outline               | `` `bevel` (line 1) cannot round an `extrude` of an open path, which is a wall with no ends to round — close the path (end it on its first point) ``                 |
| Several outlines in one extrude                                 | `` `bevel` (line 1) rounds an `extrude` of one outline, and this one has 2 — round each in a `bevel` of its own ``                                                   |
| An outline with a hole (a letter `o`, a ring)                   | `` `bevel` (line 1) cannot round an `extrude` whose outline has a hole, for now — round the outline without it and cut the hole from the result with `difference` `` |
| A concave outline (an L, a star, a dent)                        | `` `bevel` (line 1) cannot round an `extrude` whose outline is concave (it turns inward somewhere), for now ``                                                       |
| An outline that crosses itself (a star drawn through itself)    | `` `bevel` (line 1) cannot round an `extrude` whose outline crosses itself ``                                                                                        |
| `radius` over half the depth                                    | `` `bevel` (line 1) has a `radius` of 0.3, more than half the extrusion's depth — the most an `extrude` 0.5 deep takes is 0.25 ``                                    |
| `radius` at or over the outline's limit                         | `` `bevel` (line 1) has a `radius` of 0.5, which leaves the ends no flat part — a side of the outline closes up at 0.5, and the radius has to be less than that ``   |
| An extrude skewed (an uneven `scale` before a rotation) or flat | `` `bevel` (line 1) cannot round an `extrude` that is skewed or flattened ``                                                                                         |

A hole is cut afterwards: `difference { bevel { … } cylinder { … } }`, a line each. A concave
shape can be a `union` of convex ones, each in a `bevel` of its own, though the rims then meet
where the pieces do. The geometry on its own is `roundedPrismGeometry(outline, depth, radius,
segments)` over a `convexOutline(points)`, in `src/shapescript/bevelPrism.ts`.

### Choosing the edges: `edges` and `rim`

Without either line a `bevel` rounds what it always did: every edge and corner of a cube, both
rims of an extrude. One more line in the block rounds some of them and leaves the rest sharp,
which is what a part needs where it meets the next one: a board with eased long edges and
square ends, a watch case rounded on top and flat at the back.

```text
bevel {
    radius 0.02
    edges y
    cube {
        size 0.1 0.9 0.1
    }
}

bevel {
    radius 0.3
    rim +z
    extrude {
        size 4 4 1
        circle
    }
}
```

**`edges x`, `edges y` or `edges z`, of a cube**: the four edges that run along that axis, and
no others. The other eight edges and the eight corners stay sharp, so the two faces across the
axis stay flat and keep their full size: the leg above stands on a 0.1 x 0.1 foot.

- The axis is **the cube's own**: the one its `size`'s first, second or third number is along,
  wherever the cube is turned to. `edges z` of a cube with `orientation 0 0 0.5`, or after a
  `rotate` in the block, rounds the edges along the cube's Z, which then stands along the
  world's Y. A script's own value named `x`, `y` or `z` does not change the line: it names an
  axis.
- **`radius`** is at most half the _shorter of the two sides across the edges_. The side along
  them does not count, so a plate `size 2 1 0.1` takes `radius 0.4` with `edges z` (round
  corners on a thin plate), which the whole cube refuses. At exactly half, the two flat sides
  across that side have no width left (a slot's section), and at half of both the result is a
  cylinder along the axis.
- The result is one closed mesh, a rounded rectangle carried along the axis: `16n + 12`
  triangles at `n` segments. Its normals turn with the rounding and are flat on the four sides,
  with no seam between; each end meets the sides in a crease, as a cube's faces do.
- One axis, or all: `edges x y` is refused. Rounding the edges along two axes and not the third
  is not implemented.

**`rim +z` or `rim -z`, of an extrude**: the rim of the end that faces that way, and not the
other's, which keeps its sharp edge and the outline's full size.

- The end is **the extrude's own**: an extrude runs along its own Z, and `+z` is the end its
  outline's plane faces, wherever the extrude is turned to. `rim +z` of an extrude with
  `orientation 0 0 0.5` rounds the end that then faces up. An extrude mirrored by a negative
  `scale` or `size` in the block has the rim rounded that its `+z` end became.
- **`radius`** is then at most the _whole_ depth (at exactly that, no straight wall is left: a
  dome on the outline). The outline's limit is as it was: less than the inset at which a side
  closes up.
- The result is one closed mesh of `2s(n + 2) - 4` triangles for an outline of `s` sides at `n`
  segments (`2s` fewer with no wall). The sharp end meets the walls in a crease.

`edges all` and `rim both` say what the block does without them. Each line may be written once,
anywhere in the block. Both results are cut by a boolean and cut with it under either CSG
engine, and the printable STL reports one body with no open edges, as for the whole `bevel`.
The samples "Wooden Chair" and "Wristwatch" are built of nothing else: a custom block for each
kind of part (`define post { option length 1; bevel { edges y; … } }`, a line each), placed
again and again, and each prints as one piece.

What the two lines refuse:

| Script                                     | Error                                                                                                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `edges` with no axis, or `edges w`         | a parse error at it: `` `bevel` needs `edges` to name the axis the rounded edges run along — `edges x`, `edges y` or `edges z` (or `edges all`, which is what it does without the line) ``                                |
| `edges x y`                                | a parse error at the second: `` `bevel` rounds the edges along one axis or all of them, not along two ``                                                                                                                  |
| `rim z`, `rim +x`, `rim top`               | a parse error at it: `` `bevel` needs `rim` to name an end of the extrusion — `rim +z` or `rim -z` (or `rim both`, which is what it does without the line); an `extrude` runs along its own Z ``                          |
| `edges` or `rim` twice                     | a parse error at the second: `` `bevel` takes one `edges` ``                                                                                                                                                              |
| `rim +z` with a `cube`                     | `` `bevel` (line 1) has a `rim` line, which chooses an end of an `extrude` — of a `cube`, `edges x`, `edges y` or `edges z` chooses the four edges along that axis ``                                                     |
| `edges z` with an `extrude`                | `` `bevel` (line 1) has an `edges` line, which chooses the edges of a `cube` along one axis — of an `extrude`, `rim +z` or `rim -z` chooses the end whose rim is rounded, and the edges along it are the outline's own `` |
| `radius` over half the shorter side across | `` `bevel` (line 1) has a `radius` of 0.6, more than half the cube's shorter side across its x edges — with `edges x` the most a cube of 5 x 1 x 2 takes is 0.5 ``                                                        |
| `radius` over the depth, with one rim      | `` `bevel` (line 1) has a `radius` of 1.2, more than the extrusion's depth — with `rim -z` the most an `extrude` 1 deep takes is 1 ``                                                                                     |

Everything a `bevel` refused without the lines it refuses with them, in the same words. Neither
`edges` nor `rim` is a reserved word: a script that defines a value, a function or a custom
block of either name keeps its meaning, inside a `bevel` too, where the word then does not
begin this line. The geometry on its own is `edgeRoundedBoxGeometry(size, radius, segments,
axis)` in `src/shapescript/bevel.ts` and `roundedPrismGeometry`'s last argument, `"both"`,
`"+z"` or `"-z"`.

Not implemented: the edges of a cube along two axes and not the third, single edges, some sides
of a rim, a radius for each edge, concave outlines and outlines with holes, an extrusion `along`
a path, and any shape that is neither a `cube` nor an `extrude`.

## Tubes: `tube`

`tube` is **an extension of this package: upstream ShapeScript has no such block**, and a script
that uses it does not open in the upstream app. It draws a round tube through points in space,
as thick at each as that point says: a branch, a cable, a pipe, a horn.

```text
tube {
    smooth
    color (0.45 0.3 0.18)
    point 0 0 0 radius 0.3
    point 0.1 1 0 radius 0.2
    point 0.6 1.8 0.3 radius 0.1
    point 0.8 2.6 0.2 radius 0
}
```

One statement a line, as everywhere.

- **`point x y z radius r`** is a place the tube passes through, in the tube's own space, and its
  radius there. It is a **radius**, not a diameter as a `size` is: `radius 0.5` is a tube 1 wide.
  The place is one to three numbers (a missing `y` or `z` is 0, as in a path) or one vector
  (`point tip radius 0.1`); the radius is one expression (`radius 0.3 - i / 20`). At least two
  points, at most 1024 (`MAX_TUBE_POINTS`), in the order the tube runs.
- **`radius r`** on a line of its own is the radius of every point that names none: a cable is one
  `radius` and a list of places. A point with neither is an error.
- **The ends.** Each end is closed by a flat cap, square to the tube there. The first and the
  last point may have a radius of 0, which ends the tube in a point with no cap (a branch's tip,
  a thorn, a cone). No other point may: a tube does not pinch shut in the middle.
- **`smooth`** draws a curve through the points in place of straight pieces: it passes through
  every one (a centripetal Catmull-Rom spline, which does not loop or overshoot between points
  unevenly spaced), and the radius is eased from each point's to the next's without passing
  either, so a taper stays a taper. `smooth n` draws `n` pieces between each two points, a whole
  number from 1 to 32 (`MAX_TUBE_STEPS`; above that it is drawn at 32 and the result's warnings
  say so); bare `smooth` draws a quarter of `detail` (8 at the default `detail` of 32). Once,
  and not inside a loop.
- **`sides`** is how many sides the tube has round: a whole number from 3 to 64
  (`MAX_TUBE_SIDES`; above it, drawn at 64 with a warning). Without it, `detail`, up to 64.
- **Loops and definitions**: `for … in … { point … }` and `define` are read inside the block as
  inside a path, so a helix or a hanging cable is a loop. Nothing else goes in a loop there.
- **The shape's own options** are those of any builder: `position`, `orientation`, `size` (which
  scales the finished tube), `color` and the material properties, `detail`, `name`. The options
  are read first, then the points in order. Transforms outside the block apply as to any shape.
- It is a shape like any other: `define branch tube { … }` is a value to place again, with
  `.bounds` and `.volume`.

**Without `smooth`** the tube is straight from point to point, and each bend is **mitred**: the
ring there lies in the plane that halves the turn and is the oval both pieces cut it in, so a
pipe stays its full width right up to the corner and through it, as a mitred picture frame does
(a ring simply turned to face the bend would pinch the tube by the cosine of half the turn).

**The frame is carried, not looked up.** Each ring starts from the same side of the tube as the
ring before it: the first ring's start is turned at each bend by that bend alone, the least
rotation that takes one piece's direction to the next. No up direction is consulted on the way,
so the sides run straight along the tube with no twist, and nothing flips where the tube passes
the vertical or any other direction. The one choice made is the first ring's start, from the
first piece only: toward the axis it leans on least (X before Y before Z in a tie), so a tube
that starts up `+Y` starts its ring at `+X`.

The result is **one closed mesh**: `2 x sides` triangles for each piece (`sides` where it runs to
a point) and `sides` for each cap. A boolean cuts it and cuts with it under either CSG engine,
the printable STL reports one body with no open edges, and the USDZ, GLB and STL downloads and
both viewers take it as they take a cylinder. Its normals are smooth round the tube and along
it; a joint that turns by more than 30°, in direction or in taper (a cylinder that runs into a
cone), keeps a crease, with a vertex for each side at one place, as a cube's edge has.

**What limits a bend.** A tube cannot turn tighter than it is thick without passing through
itself, and three rules refuse that before anything is drawn, each naming the points:

- **No two points in a row at one place.**
- **No turn over 0.75 half-turns (135°) at one point** (`MAX_TUBE_TURN`): past that the tube is
  doubling back. Put points round the bend, use `smooth`, or end the tube and start another.
- **Room for the mitres.** A mitre at a turn of `a` reaches `radius x tan(a / 2)` along the tube
  on both sides of its point. Between two points, the thicker end's radius times the sum of the
  two ends' `tan(a / 2)` has to be less than the distance between them. A right angle needs each
  of its legs longer than the radius; for a curve drawn finely this is the plain rule that the
  bend's radius is more than the tube's.

A `smooth` curve is checked the same way after it is drawn, so a curve can be refused where its
points looked far enough apart (a hairpin), and can be drawn where straight pieces could not (it
rounds a turn that was too sharp at one point). The remedy the error names is always one of:
lower the `radius` there, move the points apart, make the bend gentler.

What it refuses, each with an error naming the `tube`'s line, the points by number and line, and
the reason (nothing is drawn in place of what was asked for):

| Script                                              | Error                                                                                                                                                                                           |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fewer than two points                               | `` `tube` (line 1) needs at least two `point` lines, and its block has one ``                                                                                                                   |
| A point with no radius, and no `radius` line        | `` `tube` (line 1) has no radius for point 2 (line 3) — write `point x y z radius r`, or give the tube a `radius` line for the points that name none ``                                         |
| A negative radius                                   | `` `tube` (line 1) has a `radius` of -0.5 at point 2 (line 3) — a radius is 0 or more ``                                                                                                        |
| A radius of 0 between the ends                      | `` `tube` (line 1) has a `radius` of 0 at point 2 (line 3) — only the first and the last point may have none, which ends the tube in a point ``                                                 |
| Two points, both of radius 0                        | `` `tube` (line 1) has a `radius` of 0 at both of its two points, which leaves nothing to draw ``                                                                                               |
| A place that is not up to three finite numbers      | `` `tube` (line 1) needs up to three finite numbers for the place of point 2 (line 4) ``                                                                                                        |
| Two points in a row at one place                    | `` `tube` (line 1) has point 3 (line 5) at the same place as point 2 (line 4) — leave one of them out ``                                                                                        |
| A turn over 0.75 half-turns at one point            | `` `tube` (line 1) turns back on itself at point 2 (line 4): a turn of 1 half-turns, and the most a tube takes at one place is 0.75 ``                                                          |
| A bend too tight for the radius                     | `` `tube` (line 1) is too thick for its bend between point 1 (line 3) and point 2 (line 4): at a radius of 0.5 the turns at the two ends take up 0.5 of the 0.3 between them ``                 |
| The same, of a `smooth` curve                       | `` `tube` (line 1) is too thick for its bend between point … and point …: at a radius of 0.5 the curve's turns take up … of the … between two of its steps ``                                   |
| `sides` or `smooth` not a whole number in its range | `` `tube` (line 1) needs `sides` to be a whole number from 3 to 64, not 2 ``                                                                                                                    |
| More than 1024 points                               | `` `tube` (line 1) has more than 1024 points, the most a tube takes — draw it as several tubes, or with fewer points and `smooth` ``                                                            |
| More vertices than the budget has left              | `` `tube` (line 1) exceeds 1000 vertices: 10 points in 8 pieces each at 32 sides may take 4738 — lower `sides`, `smooth` or `detail`, or use fewer points `` (here for a host's budget of 1000) |
| Anything else in the block (a shape, a `curve`)     | a parse error at it: ``Unexpected `cube` in a `tube` — it takes `point x y z radius r` lines, `for` loops of them, `smooth`, `radius`, `sides` and a shape's own options``                      |
| `smooth` twice                                      | a parse error at the second: `` `tube` takes one `smooth` ``                                                                                                                                    |

The vertex budget (5,000,000 for a script unless the host sets another, less what the script has
drawn already) is counted before the tube is built, at the most it could take: two rings at
every station (a crease) and both caps.

`tube` is not a reserved word, and neither are `smooth`, `radius` and `sides`. A script that
defines a value, a function or a custom block named `tube` keeps its own meaning for it, and only
`tube {` with no such definition in sight is this block; `point` in a path or a polygon is what
it was (`radius` after a path's point is not read). Inside a tube's `point` line the word
`radius` always begins the radius, so a value named `radius` can be the radius
(`point 0 0 0 radius radius`) but not a coordinate. The geometry on its own is
`tubeGeometry(stations, sides)`, with `smoothTube(points, steps)` and `tubeProblem(stations)`, in
`src/shapescript/tube.ts`; the package exports nothing new for it.

Not implemented: a tube that closes on itself (a ring; a `torus` is one, and an
`extrude … along` a closed path), rounded ends (a `sphere` at the end is one), a section that is
not round or that turns along the tube (`extrude … along` sweeps any section, at one size), a
radius of 0 between the ends, branches as one mesh (a tree is one tube a branch, overlapping;
`union` joins them for printing), and a check that a tube does not pass through an earlier part
of itself far from the bend: that is drawn as written, and a boolean or a print of it may fail
as of any self-intersecting shape.

## Smooth unions: `smoothUnion`

`smoothUnion` is **an extension of this package: upstream ShapeScript has no such block**, and a
script that uses it does not open in the upstream app. It joins balls and capsules into one body
with a fillet where they meet in place of a crease: a head and its ears, a body and its limbs.

```text
smoothUnion {
    blend 0.16
    resolution 64
    color (0.68 0.46 0.26)
    ball 0 1.8 0 radius 0.56
    ball 0.42 2.28 0 radius 0.2
    ball -0.42 2.28 0 radius 0.2
    capsule 0 0.62 0 0 0.92 0 radius 0.66
}
```

One statement a line, as everywhere.

- **`ball x y z radius r`** is every place within `r` of a point. The place is one to three
  numbers (a missing `y` or `z` is 0) or one vector.
- **`capsule x y z x y z radius r`** is every place within `r` of the straight line between two
  points: a rod with a round end at each. The two ends are six numbers or two vectors. (No `to`
  between them: `0 to 0` would be a range.)
- **`radius r`** on a line of its own is the radius of every part that names none. It is a
  **radius**, not a diameter as a `size` is.
- **`blend b`**, required, is how near two parts' surfaces come before a fillet joins them, in
  the block's units. Where no other part is within `b`, the surface is the part's own, exactly: a
  blend changes the joins and nothing else. Where two surfaces meet square the fillet is an arc of
  radius `b`. Two parts that do not touch are joined across a gap of up to `(2 − √2) b`, about
  0.59 of the blend. `blend 0` is a plain union, with a crease.
- **`resolution n`** is how fine the grid the surface is drawn on is: `n` cubic cells along the
  longest side of the parts' own box, a whole number from 4 to 256
  (`MAX_SMOOTH_RESOLUTION`; more is drawn at 256 with a warning), 48 without the line. Triangles
  go as its square, the work as its cube.
- **The two are independent.** The size of a cell is the parts' box over the resolution, whatever
  the blend; the fillet is the blend, whatever the resolution. The same blend on a finer grid is
  the same body drawn finer.
- Parts may come from `for` loops, with `define`s among them. A block takes at most 4096 parts
  (`MAX_SMOOTH_PARTS`; 1024 for a `smoothIntersection`, below). What a part costs is the work
  below, counted from its own box, so many parts are cheap when they are spread out: a mat of
  48 × 48 beads a unit apart (2,304 parts, radius 0.6 so each overlaps its neighbours, one body,
  at `resolution 192`) builds in about 50 ms, 4096 balls on a plane in about 45 ms and 4096 beads
  on a coil in about 80 ms (Node 24, a macOS arm64 laptop, medians of 3 or more runs). 4096 heaped together
  are refused by the work bound, with the resolution that fits. Parts that neither overlap nor
  come within the blend of each other stay separate bodies in the one mesh: the same mat with
  beads of radius 0.35 is 2,304 closed bodies.
- The options any shape takes: `position`, `orientation`, `size` (which scales the finished
  body), `color` and the material properties, `name`. `detail` is not the resolution.
- It is a shape like any other: `define body smoothUnion { … }` is a value to place again, and a
  boolean and every export read it as a solid.

**How it is made.** Each part is a distance: how far a place is from its surface, negative
inside. With `d` each part's distance and `b` the blend, the body is where

```text
f = nearest d                      where no part is nearer than b
f = b − √( Σ max(b − d, 0)² )      elsewhere
```

is negative. It is one sum over the parts, so the order they are written in changes nothing, and
a model that is the same on both sides is drawn the same on both sides. The surface is drawn by
**Marching Cubes** with the table three.js ships (Bourke's, which settles a face two cells share
the same way from both sides, so the cells' triangles meet edge to edge). There is one vertex
for each edge of the grid the surface crosses, shared by every triangle round it: **a closed,
indexed mesh**, with the gradient of `f` as the normal at each vertex, so a coarse grid still
shades smooth. A surface that passes through a point of the grid would put several vertices at
that one point; each is kept a hundredth of a cell off it, so no two vertices coincide and no
triangle has no area. Marching Cubes was chosen over its alternatives for this first stage
because it is closed by construction on a grid whose outermost points are outside the body,
which is arranged, and because its failure is plain: detail finer than a cell is lost, and the
result says so. Sharp features, which it rounds within a cell, are what a blend removes anyway.

**What it costs is known before anything is measured.**

| Bound                 | What it is                                                                                                                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The grid              | The parts' box, with room on every side for what the blend adds (`blend × (1 − 1/√n)` for `n` parts, which is as far as it can swell a body) and one cell more. Arithmetic on the parts' boxes                                                             |
| The work              | A step for each of the grid's points, and one for each part at each point within the blend and a cell of that part's box (further off it changes nothing). Counted from the boxes, and at most 100,000,000 (`MAX_SMOOTH_WORK`): under a second on a laptop |
| The memory            | Two layers of the grid at a time, never the whole of it, and the mesh                                                                                                                                                                                      |
| The mesh              | Stops at the vertices the script has left (5,000,000 unless the host sets another, less what it has drawn already)                                                                                                                                         |
| The conversion's time | The work bound is a few seconds on a slow machine, inside the 30 seconds one conversion has                                                                                                                                                                |

The sample's teddy bear (10 parts at `resolution 64`) is a grid of 303,000 points, 642,000 steps
of work, 26,096 triangles and 10 to 30 ms on a laptop.

What it cannot draw is refused, on the line of the `smoothUnion`, with what to change:

| Script                                         | Error                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No `blend`                                     | `` `smoothUnion` (line 1) needs a `blend` line: how near two of its parts' surfaces come before a fillet joins them — `blend 0.2`, or `blend 0` for a plain union ``                                                                             |
| A `blend` below 0                              | `` `smoothUnion` (line 1) needs `blend` to be 0 or more, not -0.1 ``                                                                                                                                                                             |
| `resolution` not a whole number from 4         | `` `smoothUnion` (line 1) needs `resolution` to be a whole number from 4 to 256, not 10.5 ``                                                                                                                                                     |
| No parts                                       | `` `smoothUnion` (line 1) needs at least one `ball` or `capsule` line, and its block has none ``                                                                                                                                                 |
| A part with no radius, and no `radius` line    | `` `smoothUnion` (line 1) has no radius for part 2 (line 4, a `ball`) — write `radius r` at the end of its line, or give the block a `radius` line for the parts that name none ``                                                               |
| A radius of 0 or less                          | `` `smoothUnion` (line 1) has a `radius` of 0 at part 1 (line 3, a `capsule`) — a radius is more than 0 ``                                                                                                                                       |
| A capsule without six numbers                  | `` `smoothUnion` (line 1) needs six finite numbers (or two vectors) for the two ends of part 1 (line 3, a `capsule`), and has 5 — `capsule x y z x y z radius r` ``                                                                              |
| More work than the bound                       | `` `smoothUnion` (line 1) is more than a smooth union measures: 14 parts at `resolution` 256 are a grid of 635 × 635 × 635 points and 2093113859 steps of work, and the most is 100000000 — lower `resolution` to 91 or less ``                  |
| The same, where no resolution would do         | ``… — lower `blend` (4000), which the grid makes room for on every side``                                                                                                                                                                        |
| More vertices than the budget has left         | `` `smoothUnion` (line 1) exceeds 1000 vertices: at `resolution` 32 its surface took the 1000 that were left in 10 of its grid's 27 layers — lower `resolution` to about 17 `` (here for a host's budget of 1000; the resolution is an estimate) |
| Every part thinner than a cell, and none drawn | `` `smoothUnion` (line 1) has no part its grid can draw: every one is thinner than a cell (2.495) and none holds a point of the grid — make it thicker (a `resolution` of 3992 would draw it, and the finest is 256) ``                          |
| Parts far from the block's origin              | `` `smoothUnion` (line 1) is 2 across and reaches 1001 from its block's origin, too far for its vertices to be told apart — write its parts about the origin and place the block with `position` `` (more than 64 times its own size away)       |
| More than 4096 parts                           | `` `smoothUnion` (line 1) has more than 4096 parts, the most a smooth union takes — draw it as several, joined by a `union` ``                                                                                                                   |
| Anything else in the block (a shape)           | a parse error at it: ``Unexpected `sphere` in a `smoothUnion` — it takes `ball x y z radius r` and `capsule x y z x y z radius r` lines, `for` loops of them, `blend`, `resolution`, `shell`, `radius` and a shape's own options``               |

**Detail finer than a cell is lost, and reported.** A part whose radius is less than a cell may
be missing or in pieces. The body is drawn all the same (closed, as always), with a warning that
names the thinnest such part and the resolution that draws it:
`` `smoothUnion` (line 1) has 2 parts thinner than its grid draws: part 3 (line 6, a `ball`) has a radius of 0.02, less than a cell (0.1525), and may be missing or in pieces — raise `resolution` to 153 or more, or make it thicker ``.

`smoothUnion` is not a reserved word, and neither are `ball`, `capsule`, `blend`, `resolution`
and `radius`. A script that defines a value, a function or a custom block named `smoothUnion`
keeps its own meaning for it, and only `smoothUnion {` with no such definition in sight is this
block. Inside the block a line that begins `ball`, `capsule`, `blend` or `resolution` is the
block's, and `radius` after a part's place always begins its radius. The geometry on its own is
`smoothUnionGeometry(parts, blend, grid)`, with `smoothUnionGrid(parts, blend, resolution)` and
`smoothUnionDistance(parts, blend, place)`, in `src/shapescript/smoothUnion.ts`; the package
exports nothing new for it.

The sample "Teddy Bear" is one `smoothUnion` (body, head, snout, tail, ears, arms and legs) with
eyes, a nose and pads as ordinary shapes. Its ears are three `define`s; moving or resizing them
leaves them joined to the head without a fold, and leaves the rest of the bear as it was
(`test/test_smooth_union.ts`).

### `smoothDifference`, `smoothIntersection` and `shell`

Two more blocks of the same lines, and one more line for any of the three. They are extensions
too, read on the same terms (`smoothDifference`, `smoothIntersection` and `shell` are not
reserved), and everything above holds for them but what is said here.

```text
smoothDifference {
    blend 0.08
    ball 0 0 0 radius 0.6
    ball 0 0.25 0 radius 0.5
}
```

- **`smoothDifference`** is its **first part, less every part after it**: a bowl, a socket, a
  groove. `blend` rounds the rim a cut leaves, and the cuts may be written in any order. It
  takes 4096 parts, its first and 4095 cuts. More is refused with "has more than 4096 parts, the
  most a smooth difference takes — use fewer cuts, or cut in batches: this block with at most
  4095 cuts first in a `difference`, then the other cuts after it as a `smoothUnion` (their rims
  are not rounded by this block's `blend`)". Not as several blocks joined by a `union`: each
  block's body would fill the others' cuts back in.

  ```text
  difference {
      smoothDifference {
          blend 0.05
          capsule 0 0 0 8 0 0 radius 1
          ball 1 1 0 radius 0.6
      }
      smoothUnion {
          blend 0
          ball 5 1 0 radius 0.6
      }
  }
  ```

- **`smoothIntersection`** is what **every part holds**: a lens, a pebble. `blend` rounds its
  edges. Every two parts must overlap. It takes at most 1024 parts
  (`MAX_SMOOTH_INTERSECTION_PARTS`), since every two are measured against each other before
  the grid, which the work bound does not count: 1024 is about half a million pairs, 0.3 s on a
  laptop, and 4096 would be 8.4 million, about 5 s. More is refused with "has more than 1024
  parts, the most a smooth intersection takes (it measures every two of them against each
  other) — draw it as several, joined by an `intersection`".
- **`shell t`**, in any of the three, makes the body hollow. The outer surface does not move, and
  the wall is **nowhere thinner than `t`**: exactly `t` on a part alone, more where parts meet. A
  part no thicker than the wall stays solid. The hollow is sealed: cut the body with `difference`
  to open it, or to let resin or powder out of a print. `shell 0` is solid.
- A blend only takes away from these two bodies (it only adds to a union), so neither is ever
  outside its plain counterpart, and `blend 0` is the plain one, creased.
- The grid is the first part's box (a difference) or the box every part's box shares (an
  intersection), with no room for the blend, and `resolution` is the cells along its longest
  side. A part read from its outside (every part of an intersection, the first of a difference)
  is measured at every point of the grid, and the work is counted so.

**How they are made.** An intersection is the union's function with every distance turned over,
and turned back: `f = √( Σ max(b + d, 0)² ) − b` where some part's surface is within `b`, the
farthest `d` elsewhere. A difference is the intersection of its first part and the outsides of
the rest. A shell's hollow is the same body made of parts `t` smaller and cuts `t` larger. The
function only rises with a distance, and a distance changes by no more than the step taken, so
every place within `t` of the hollow is inside the body: that is the wall's least thickness,
whatever the parts and the blend. The mesh is the same Marching Cubes: closed and indexed, a
hollow body as two closed surfaces with the inner one facing in. A print reports it as one body
with one cavity (`cavities: 1`).

**Thin features are reported before they are lost**, from the parts' radii and how far apart
their axes are, with the resolution that draws them:

| Script                                                 | Warning or error                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `shell` thinner than a cell                          | `` `smoothUnion` (line 1) has a wall thinner than its grid draws: its `shell` is 0.05 thick, less than a cell (0.2), and may be holed or missing — raise `resolution` to 40 or more, or make it thicker ``                                                                             |
| A cut that leaves less than a cell behind it           | ``… what part 2 (line 5, a `ball`) leaves of part 1 (line 4, a `ball`) is 0.15 thick, less than a cell (0.2), …`` (the same for a cut inside the body, less than a cell under its surface)                                                                                             |
| Two parts of an intersection that share less           | ``… what part 1 (line 4, a `ball`) and part 2 (line 5, a `ball`) share is 0.444366 thick, less than a cell (0.5), …``                                                                                                                                                                  |
| A `shell` that leaves no hollow                        | `` `smoothUnion` (line 1) is solid: its `shell` (1.5) leaves no hollow its grid can draw (a cell is 0.0416667) — lower `shell`, or take the line out ``                                                                                                                                |
| Two parts of an intersection that do not overlap       | an error: `` `smoothIntersection` (line 1) has nothing to draw: part 1 (line 3, a `ball`) and part 2 (line 4, a `ball`) are 0.5 apart, and an intersection is what every part holds — move them together, or join them with `smoothUnion` ``                                           |
| Nothing left, or nothing a point of the grid is inside | an error: `` `smoothDifference` (line 1) has nothing its grid can draw: the parts after part 1 (line 3, a `ball`) cut all of it away, or what is left is thinner than a cell (0.0416667) — raise `resolution` or move the parts `` (with a blend: ``lower it, raise `resolution`, …``) |
| A `shell` below 0                                      | an error: `` `smoothIntersection` (line 1) needs `shell` to be 0 or more, not -1 — it is how thick the wall of the hollow body is, and 0 is solid ``                                                                                                                                   |

Only the thinnest wall is named. The measure is of the parts' own surfaces: a blend takes a
little more, and a wall three or more parts leave between them is not looked for. A cell's
width of wall is what the grid needs; what a printer needs is for its slicer to say.

The sample "Bowl, Pebble and Shell" is one of each, the hollow one cut open to show its wall.
In `src/shapescript/smoothUnion.ts` the body is a last argument, `{ operation, shell }`, of
`smoothUnionGrid` and `smoothUnionDistance`, and the grid carries it to `smoothUnionGeometry`.

### A material for a part

A `ball` or `capsule` line of any of the three blocks may end with a material of its own, after
its radius. The body is still one closed mesh.

```text
smoothUnion {
    color 0.07 0.08 0.11
    blend 0.14
    resolution 96
    capsule 0 0.75 0 0 1.25 0 radius 0.62
    capsule 0 0.72 0.17 0 1.2 0.15 radius 0.54 color 0.96 0.96 0.93
    capsule 0 1.86 0.5 0 1.82 0.74 radius 0.08 color 0.98 0.58 0.12 roughness 0.4
}
```

- **What a line takes**: `color`, `material` (a value made with `material { … }`, which is how a
  part has a `grain` or a `noise`), `opacity`, `metallicity`, `roughness`, `glow` and `texture`,
  each once, in any order, over the block's own material. A part without any has the block's.
- **Which part a place is.** Each triangle has the material of the part **nearest its middle**,
  as the block reads its parts: in a `smoothUnion` the part whose surface it is, in a
  `smoothDifference` the cut's on the wall a cut leaves, in a `smoothIntersection` each face its
  own part's, and both surfaces of a `shell`. Where two are as near, the part written first. So
  the line between two materials runs through the middle of their fillet, the same every time
  the script is drawn, and a part inside another shows nowhere.
- **Nothing is split, and nothing moves.** The vertices, their normals and the triangles are the
  ones the block draws without the materials; only the order of the triangles changes, one group
  a material, with the vertices on a line shared by both sides. A boolean, a print and every
  export read the same closed body: GLB and USDZ write one mesh with a material for each, an STL
  has no materials. A block with no such line is drawn exactly as before, index for index.
- **The line follows the triangles**, within a cell of where the two parts are equally near, so
  it is as jagged as the grid is coarse: raise `resolution` for a crisper one.
- **Bounded.** Parts with the same material share one, and a block is drawn in at most 32
  (`MAX_SMOOTH_MATERIALS`); a material no triangle has is not made. Only the parts nearest a
  triangle's own corners are measured for it: at most two distances a vertex and four a
  triangle, whatever the number of parts.
- A texture is projected onto its part as onto any shape without a layout of its own, and its
  pixels, a grain's and a noise's are let go with the model, as any shape's are.

| Script                              | Error                                                                                                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An option twice on a line           | a parse error at the second: ``A `smoothUnion`'s `ball` takes one `color` ``                                                                                                                      |
| More than 32 materials in one block | `` `smoothUnion` (line 1) has more than 32 materials, the most a smooth union is drawn in: part 32 (line 5, a `ball`) is one more — give parts the same material, or draw it as several blocks `` |

The sample "Penguin" is one `smoothUnion` in three materials, and a bowl glazed inside. In
`src/shapescript/smoothUnion.ts` the materials are a last argument of `smoothUnionGeometry`, the
slot of each part (`test/test_smooth_materials.ts`).

Not implemented for materials: a line drawn across the triangles (the mesh would have to be cut
along it), a soft edge between two materials, and a body kept as a value
(`define body smoothUnion { … }`) with more than one: a value has a colour and no materials, so
it keeps its first, as a boolean's result does. Write it in a block of the script's own
(`define body { smoothUnion { … } }`) to place it again with all of them.

Not implemented: shapes other than balls and capsules (an ellipsoid, a box, a capsule with a
radius at each end, any mesh), a body of several parts in a `smoothDifference` (its first part
is the body: cut a finished `smoothUnion` with `difference`), blocks inside one another, a wall
measured outward, a blend for each part, a grid finer where the surface curves (the cells are one size
throughout), features kept sharp (Dual Contouring: at `blend 0` a rim is rounded within a cell),
and vertices moved onto the surface after
they are found (each is where the function, taken as straight along its edge, is 0: measured,
within 0.15 of a cell where parts blend and within a few hundredths on a ball alone).

## Subdivision surfaces: `subdivision`

`subdivision` is **an extension of this package: upstream ShapeScript has no such block**, and a
script that uses it does not run in the upstream app. It draws the one `loft` its block builds
as a smooth surface: a car body, a hull, a bottle, a helmet, from a few sections.

```
subdivision {
    levels 3
    ends round
    crease rail 1 2 sharpness 2
    loft {
        color 0.8 0.05 0.07
        path {
            position 0 0 2
            point -0.5 0.3
            point 0.5 0.3
            point 0.6 0.5
            point 0 0.6
            point -0.6 0.5
            point -0.5 0.3
        }
        path {
            position 0 0 0
            point -0.8 0.15
            point 0.8 0.15
            point 0.95 0.6
            point 0 0.9
            point -0.95 0.6
            point -0.8 0.15
        }
        path {
            position 0 0 -2
            point -0.6 0.3
            point 0.6 0.3
            point 0.7 0.6
            point 0 0.7
            point -0.7 0.6
            point -0.6 0.3
        }
    }
}
```

- **The control mesh is the loft before it is cut into triangles**: its sections' points, a
  quad between each two points and the two that go with them on the next section, and one
  polygon at each end. The surface is its [Catmull–Clark](https://en.wikipedia.org/wiki/Catmull%E2%80%93Clark_subdivision_surface)
  subdivision. A section's points are control points: the surface is drawn toward them and
  inside them, not through them, so write the sections a little larger than the body.
- **Every section has the same number of points**, joined one to one from section to section. A
  curved point counts as the points it is drawn through, and a `circle` as its `detail`.
- **The sections are aligned first.** Each is wound the way the one before it is, and started
  at the point that goes with the one before's first: the start at which its points, each
  measured from its section's middle, lie nearest. So where a path happens to start, and
  whether it runs clockwise, does not twist the body, and a section can be rewritten from
  another corner without changing anything. A turn the script draws on purpose is kept up to
  half a step (an eighth of a turn for a square); past that the nearer start is taken.
- `levels` is how many times the surface is divided, each four times the faces: a whole number
  from 0 (the loft itself, with its sections aligned) to 5, and 2 without the line. Over 5 it is
  drawn at 5 and the result says so.
- `ends flat`, which is what it does without the line, keeps the two ends flat with a sharp rim,
  as a loft's are: the end's outline is the smooth curve of its section's points. `ends round`
  rounds the ends over, into a nose and a tail.
- `crease rail I` is a sharp line along the loft through point `I` of every section, and
  `crease section K` one round section `K`. Both count from 1: sections in the order written,
  and rails by the points of the first section in order. A line takes several numbers
  (`crease rail 1 2`), and the block any number of lines. `sharpness S` after the numbers is
  how many levels the crease stays sharp before it is rounded (a fraction is part way), so
  `sharpness 1` is a soft edge and `sharpness 2` a firmer one; without it the crease is sharp
  at every level. Where a sharp rail meets a flat end, the corner stays at the section's point.
- A rail is numbered by the first section **as its `path` is written in the loft**, from the
  path's first point. For a section that is not written there (a `circle`, a path a function
  returns) the numbering starts where the outline's mesh does: use `path` blocks when a
  `crease rail` matters.
- The material is the loft's, and the result is placed where the loft is: give the loft its
  `position`, `orientation` and `size`, or write the block after a `translate`. It is a shape
  like any other: `define body subdivision { … }` is a value, and a boolean cuts it.

**A `loft` on its own is drawn exactly as before**: its sections may have different numbers of
points, and are joined from wherever each outline starts. Only a `subdivision` aligns them.

What is not a smooth, closed surface is decided as follows, in the rules themselves
(`src/shapescript/subdivision.ts`), whatever mesh they are given:

| What                                                                        | How it is treated                                                                                                                            |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| A crease                                                                    | Its edge points are the middles of its edges; a vertex of two sharp edges follows the crease's own curve, and one of three or more stays put |
| A boundary (an edge of one face)                                            | A crease that is sharp for good: an open surface keeps its outline, the curve through its boundary's points, whatever the faces beside it do |
| An end of a loft                                                            | One polygon of the section's points, so the control mesh is closed; `ends flat` creases its rim, `ends round` does not                       |
| An edge of three faces or more                                              | Refused: `is not a manifold: the edge between vertices 0 and 1 is shared by three faces or more, and a surface has at most two to an edge`   |
| Two faces that face opposite ways                                           | Refused: `is not a manifold: the two faces at the edge between vertices 4 and 5 face opposite ways (both run the edge the same way)`         |
| Two sheets that meet at one point                                           | Refused: `is not a manifold: the faces at vertex 0 are not one fan (two sheets meet at the point)`                                           |
| A face of two points, or one that names a vertex twice; a vertex of no face | Refused, naming the face or the vertex                                                                                                       |

All of it is checked before a level is built. A loft's control mesh is closed and a manifold by
construction, so in a script only the first three rows are seen; the rest is for the meshes a
later block may hand the same rules.

**Limits are counted from the control mesh before any triangle is made**: a level makes a quad
of every corner of every face, so the faces, the triangles and a bound on the vertices follow
from the sections and their points alone. A surface is drawn in at most 1,000,000 triangles
(`MAX_SUBDIVISION_TRIANGLES`) and within the vertices the host's budget has left; over either
it is refused with the `levels` that fit. Aligning tries every start of every section, so its
comparisons (the points of a section squared, for each section after the first) are counted
before it starts too, and refused over 10,000,000 (`MAX_ALIGNMENT_WORK`) at any `levels`.

The mesh is closed and indexed, with a normal at each vertex: the faces round it, each by its
area. Along a crease that is still sharp at the level drawn (and round a flat end) a vertex is
written once for each side, so the crease is shaded as an edge while the triangles still meet
at one place: a boolean (three-bvh-csg and manifold), a print and every export read it as one
solid. Texture coordinates run round the section and along the loft.

What it cannot draw is refused, on the line of the `subdivision`, with what to change:

| What                                    | Message                                                                                                                                                                                                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No loft, or more than one shape         | `` `subdivision` (line 1) smooths one `loft`, and its block built nothing ``                                                                                                                                                                                                                                  |
| Another shape                           | `` `subdivision` (line 1) smooths a `loft` only, for now — its block built another shape (a primitive, another builder, a boolean's result or a shape used by name) ``                                                                                                                                        |
| Sections of different numbers of points | `` `subdivision` (line 1) needs every section of its loft to have the same number of points, and section 1 has 4 where section 2 has 32 — they are the surface's control points, joined one to one from section to section: write each section as a `path` of as many points ``                               |
| `levels` not a whole number from 0      | `` `subdivision` (line 1) needs `levels` to be a whole number from 0 to 5, not 2.5 ``                                                                                                                                                                                                                         |
| A rail or a section there is not        | `` `subdivision` (line 1) has a `crease rail` (line 2) that names rail 5, and its loft's sections have 4 points: rails are numbered 1 to 4, by the points of the first section in order ``                                                                                                                    |
| A `sharpness` of 0 or less              | `` `subdivision` (line 1) has a `crease rail` (line 2) with a `sharpness` of 0 — it is above 0: the levels the crease stays sharp for (leave it out for a crease that is sharp at every level) ``                                                                                                             |
| Sections in one place                   | `` `subdivision` (line 1) has a loft whose sections enclose no volume — set them apart along the loft ``                                                                                                                                                                                                      |
| More than is drawn                      | `` `subdivision` (line 1) is more than is drawn: 3 sections of 256 points at `levels` 5 are 1310720 triangles and up to 688130 vertices, and the most is 1000000 triangles — `levels` 4 fits ``                                                                                                               |
| More points than are aligned            | `` `subdivision` (line 1) has more points than are aligned: 2 sections of 30000 points are 900000000 comparisons, and the most is 10000000 — write sections of 3162 points or fewer ``                                                                                                                        |
| A line it cannot read                   | a parse error at it: ``A `subdivision`'s `crease` names what it runs along — `crease rail 3` (along the loft, through point 3 of every section) or `crease section 2` (round section 2), with `sharpness s` after the numbers for a crease that is rounded a little``, `` `subdivision` takes one `levels` `` |

`subdivision` is not a reserved word, and neither are `levels`, `ends`, `crease`, `rail`,
`section` and `sharpness`. A script that defines a value, a function or a custom block named
`subdivision` keeps its own meaning for it, and `levels`, `ends` and `crease` start a line of
the block only where the script has given the word no meaning of its own.

The sample "Sports Car" is two of them, a body of seven sections of eight points and a canopy of
four, each section a row of numbers; the wheel arches are cut from the body with `difference`.
Changing a row, taking a section out or putting one in leaves the body closed, the same on both
sides and smooth, and rewriting a section from another point or the other way round leaves it
as it was (`test/test_subdivision.ts`). The package exports nothing new.

Not implemented: a control mesh that is not a loft (a cage of the script's own faces, a
primitive, a boolean's result), sections of different numbers of points, a loft closed into a
ring, a crease along part of a rail or with a sharpness that changes along it, a loft's
`name`, a material for a part of the surface, vertices moved to the limit surface (they are
where the last level leaves them, inside it by less each level), triangles finer where the
surface curves.

## Deformations: `bend`, `twist`, `taper`

`bend`, `twist` and `taper` are **extensions of this package: upstream ShapeScript has no such
blocks**, and a script that uses one does not open in the upstream app. Each deforms the shapes
its block builds along one of the block's axes. One statement a line:

```
bend {
    angle 0.5
    cube {
        position 0 1.5 0
        size 0.6 3 0.6
    }
}
```

| Block   | Its amount | What it does                                                                                                                                                                                        |
| ------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bend`  | `angle a`  | Curls the axis into an arc of `a` half-turns, the far end over toward one side. The line the axis was keeps its length: what is inside the bend is squeezed along it, what is outside is stretched. |
| `twist` | `angle a`  | Turns each cross-section about the axis: by nothing at the low end, by `a` half-turns at the far end. Positive turns the way `rotate` about that axis does.                                         |
| `taper` | `factor f` | Scales each cross-section about the axis: by 1 at the low end, by `f` at the far end. Above 0; over 1 flares.                                                                                       |

- **The block is a space of its own**, as a `group`'s. Its lines build shapes there by whatever
  statements (primitives, builders, booleans, custom blocks, loops, `translate` / `rotate` /
  `scale`, `color`), and those are what is deformed. **The axis is the block's own, through its
  origin**: `axis x`, `axis y` or `axis z`, `y` without the line. A shape that stands off the
  axis is swung round it by a `twist`, moved in or out by a `taper`, and for a `bend` lies inside
  or outside the arc.
- **The span** runs from the lowest place the shapes reach on the axis to the highest, all the
  block's shapes together, so several shapes deform as one. **The low end stays as it is**; the
  whole of the amount is reached at the high end.
- **`angle`** is in half-turns, as everywhere: `0.5` is a quarter turn. It is the whole turn over
  the span, not a turn per unit. A `bend` takes from -2 to 2 (`MAX_BEND_ANGLE`; at 2 the shape is
  a whole circle and its two ends meet face to face, not joined), a `twist` from -64 to 64
  (`MAX_TWIST_ANGLE`).
- **`toward`** (a `bend`'s) is the side the far end curls to: `toward x`, `toward -x`,
  `toward z` …, any axis but the bend's own. Without it, `x`, or `y` when the bend runs along
  `x`. A negative `angle` curls the other way.
- **`segments`** is the resolution: how many parts the shapes are cut in along the axis before
  they are moved, a whole number from 1 to 256 (`MAX_DEFORM_SEGMENTS`; over it the block is cut
  in 256, with a warning). A `cube` has no vertices between its ends, and would only shear;
  cut in 12 it bends in 12 straight parts. Without the line, a `bend` or a `twist` is cut as a
  circle's arc of the same turn is drawn at the `detail` in force (a quarter turn in 8 at the
  default `detail` of 32), and a `taper` is not cut at all: a box's straight sides stay
  straight, so a tapered cube is still 12 triangles. A `twist` is cut across its axis too, each
  of the other two ways, in parts as long as the ones along it (never more of them than
  `segments`, nor than 16): its faces become surfaces like a propeller's blade, which strips
  across the axis alone would fold along their diagonals. The cuts are evenly spaced planes, so
  a shape that has vertices enough already (a `sphere`) is cut where they fall as well.
- **`position`, `orientation` and `size`** in the block place the result, as a builder's do; so
  do the transforms in force outside it. The options are read before the block's other lines, in
  the scope the block is written in, so `detail` or a `define` inside the block does not reach
  them.
- **Each shape stays a mesh of its own**, with its material (colour, opacity, metal, roughness,
  glow, vertex colours, `smoothing 0`) and its `name`: a block of two colours is two colours
  bent. One shape is that mesh; more are a group.
- It is a shape like any other: `define horn taper { … }` is a value, a function may build one,
  and a boolean takes one as an operand.

**Order.** Blocks nest, and **the inner is done first**: the outer deforms the inner's result,
and measures its span on that result.

```
bend {              // 3. the twisted, tapered post, bent over
    angle 0.5
    twist {         // 2. the tapered post, twisted
        angle 1
        taper {     // 1. the post, tapered
            factor 0.5
            cube {
                position 0 1.5 0
                size 0.6 3 0.6
            }
        }
    }
}
```

The order matters wherever the two do not commute. Tapered then bent, a post is an arc whose
far end is thinner; bent then tapered along `y`, the arc itself is drawn in toward the axis. A
`twist` and a `taper` along one axis give the same shape either way. Two blocks side by side
are two deformations, each of its own shapes.

**Closed stays closed.** A cut edge gets one new vertex, the same from both triangles that
share it, and a vertex moves by where it is alone, so a closed mesh comes out closed with its
triangles facing out (a mirrored shape's too): a boolean cuts a deformed solid and cuts with it
under both CSG engines, a deformation takes a boolean's result, and the printable STL reports
one body. **Normals are carried, not recomputed**: each vertex keeps the normal it had, taken
through the deformation, so a face that was flat is shaded as the curve it became and an edge
that was sharp stays sharp. A bent cube's faces are smooth along the bend and still meet in
creases.

What is refused, each with an error naming the block's line and the reason:

| Script                                           | Error                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No `angle` (`bend`, `twist`)                     | `` `bend` (line 1) needs an `angle` (a line such as `angle 0.5`: the whole turn, in half-turns) ``                                                                                                                                                                                                   |
| An `angle` out of range                          | `` `bend` (line 1) needs an `angle` from -2 to 2 half-turns, not 2.5 — at 2 it is a whole circle ``                                                                                                                                                                                                  |
| No `factor` (`taper`), or one not above 0        | `` `taper` (line 1) needs a `factor` above 0, not 0 — for a point, a small one such as 0.01 ``                                                                                                                                                                                                       |
| `segments` not a whole number from 1             | `` `twist` (line 1) needs `segments` to be a whole number from 1 to 256, not 2.5 ``                                                                                                                                                                                                                  |
| A bend toward its own axis                       | `` `bend` (line 1) runs along y, so it cannot curl `toward y` — name one of the other two axes ``                                                                                                                                                                                                    |
| A bend tighter than the shapes are wide          | `` `bend` (line 1) curls tighter than its shapes are wide: 1 half-turns over a length of 1 is an arc of radius 0.31831, and the shapes reach 1 from the block's y axis toward its middle — lower the `angle`, make the shapes longer or thinner, or move them so the axis runs along their inside `` |
| Nothing in the block                             | `` `twist` (line 1) has nothing to deform — put the shapes inside its block ``                                                                                                                                                                                                                       |
| A line (a bare `path`)                           | `` `bend` (line 1) deforms shapes with faces, and its block drew a line (a bare `path`) — `fill` or `extrude` it first ``                                                                                                                                                                            |
| Shapes with no length along the axis             | `` `twist` (line 1) needs shapes with some length along z, and these have none — give it another `axis`, or turn the shapes ``                                                                                                                                                                       |
| More vertices than the budget has left           | `` `bend` (line 1) exceeds 4000 vertices: its shapes cut in 200 segments take 9588 or more — lower `segments`, or the `detail` of the shapes `` (here for a host's budget of 4000)                                                                                                                   |
| An `axis` or `toward` that is not `x`, `y`, `z`  | a parse error at it: `` `twist` needs `axis` to name an axis — `axis x`, `axis y` or `axis z` ``                                                                                                                                                                                                     |
| An option twice, or another deformation's option | a parse error at it: `` `bend` takes one `angle` ``, `` `taper` has no `angle` — it takes `factor`, `axis`, `segments`, `position`, `orientation`, `size` and the shapes it deforms ``                                                                                                               |

**What limits a bend.** The arc's radius is the span's length over the angle in radians. On the
inside of the bend the shape is squeezed along the arc, and at the arc's middle to nothing: so
the shapes must stop short of the middle, on the side the bend curls to. A shape centred on the
axis can reach half its width, so keep what is bent long and thin for its angle; or move it in
the block so that the axis runs along its inside face, and all of it is outside the arc.

The cuts are counted before they are made (a triangle a plane passes through becomes three), set
by set, against the vertex budget (5,000,000 for a script unless the host sets another, less what
the script has drawn already). The shapes the block built are not counted once they are
replaced.

`bend`, `twist` and `taper` are not reserved words, and neither are `angle`, `factor`, `axis`,
`toward` and `segments`. A script that defines a value, a function or a custom block named
`twist` keeps its own meaning for it, and only `twist {` with no such definition in sight is
this block. Inside a block its option words begin its options (`angle angle` is the option, then
a script's value); `x`, `y` and `z` after `axis` and `toward` are names, not values. The
geometry on its own is `sliceGeometry`, `deformCuts`, `deformer` and `deformGeometry` in
`src/shapescript/deform.ts`, which all three share; the package exports nothing new for it.

Not implemented: a span that is part of the shape (a bend that starts
halfway up: build the straight part outside the block); a `factor` of 0 (a point); a taper or a
twist that is not linear along the axis; a bend's ends joined into a ring at 2 half-turns (a
`torus`, or an `extrude … along` a closed path, is one); cuts where the shape needs them only
(they are planes through everything in the block); and a check that a deformed shape does not
pass through itself, which is drawn as written, and a boolean or a print of it may fail as of
any self-intersecting shape.

## Lattice deformation: `lattice`

`lattice` is **an extension of this package: upstream ShapeScript has no such block**. It is a
prototype of free-form deformation: a box of control points stands round the shapes its block
builds, and moving a control point reshapes them smoothly. It is for local edits of a finished
shape (a face's cheeks and jaw) by a number each, without rebuilding the shape. One statement a
line:

```
define cheek 0.2
lattice {
    divisions 2 3 2
    move 1 2 3 -cheek 0 0
    move 3 2 3 cheek 0 0
    smoothUnion {
        blend 0.2
        ball 0 1.3 0 radius 0.8
        ball 0 0.8 0.2 radius 0.6
    }
}
```

- **The box** is the bounds of the block's shapes, all together. **`divisions`** is the parts it
  is divided in along x, y and z: one whole number for all three or one for each, 1 to 8
  (`MAX_LATTICE_DIVISIONS`), 2 without the line. There is a control point at every corner of
  every part, so `divisions 2 3 2` has 3 by 4 by 3 of them, **numbered from 1** at the low end of
  each axis.
- **`move i j k dx dy dz`** moves control point `i j k` by `dx dy dz`, in the block's units. A
  control point takes one `move`. Each number is an expression, so a `define` above the block is
  a control to edit; like the block's other options, the lines are read before the block's
  shapes, in the scope the block is written in.
- **What moves.** A point of a shape moves by the offsets of the control points, each weighed by
  the product of three Bernstein polynomials of the point's place in the box (a Bézier volume).
  A control point pulls most near itself and smoothly less farther off, and not at all on the
  box's faces it is not on: with 3 control points along an axis, the middle one's pull is half
  at most. Nothing moves with no `move`, and the result stays inside the box the moved control
  points span. Moving a left and a right control point by opposite `dx` keeps a symmetric shape
  symmetric.
- **`segments n`** cuts the shapes in `n` parts along each axis first, as a `bend`'s does along
  one, for a shape with few vertices (a `cube`). Without it nothing is cut.
- The rest is [the deformations'](#deformations-bend-twist-taper), whose pipeline this is:
  several shapes deform as one and stay meshes of their own with their materials, `position`,
  `orientation` and `size` place the result, blocks nest with the inner done first, a closed
  shape stays closed (for a boolean, a print and every export), and **normals are carried**
  through the rule (by the inverse transpose of its derivative), not recomputed.

What is refused, on the line of the `lattice`, with the reason:

| Script                                         | Error                                                                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `divisions` not whole numbers from 1 to 8      | `` `lattice` (line 1) needs `divisions` to be one whole number from 1 to 8, or three (along x, y and z), not 9 ``                                                             |
| A `move` without six numbers                   | `` `lattice` (line 1) has a `move` (line 2) of 5 values — it takes six numbers: … ``                                                                                          |
| A control point there is not                   | `` `lattice` (line 1) has a `move` (line 3) that names control point 1 5 1, and its box has 3 by 4 by 3: they are numbered 1 to 3, 4, 3 along x, y and z ``                   |
| An offset that is not finite                   | `` `lattice` (line 1) has a `move` (line 2) that moves its control point by Infinity 0 0 — the three are numbers, in the block's units ``                                     |
| A control point moved twice                    | `` `lattice` (line 1) has a second `move` (line 3) for control point 1 1 1 — a control point takes one `move`: add the two together ``                                        |
| A move that folds the shape through itself     | `` `lattice` (line 1) folds its shapes through themselves at 17 of a shape's vertices: a control point was moved past its neighbours — make the `move`s smaller, or … ``      |
| Flat shapes, or none                           | `` `lattice` (line 1) needs shapes with some size along x, y and z, and these have none along z — … ``, `` `lattice` (line 1) has nothing to deform — … ``                    |
| More than the budget                           | `` `lattice` (line 1) exceeds 20000 vertices: its shapes cut in 64 segments take … ``, `` `lattice` (line 1) is more than is moved: … weights, and the most is 100000000 … `` |
| A line it cannot read, or a block option twice | a parse error at it: `` A `lattice`'s `move` needs a control point and how far it moves — `move 1 2 3 0.1 0 0` ``, `` `lattice` takes one `divisions` ``                      |

**Bounded work.** Every number is checked before a vertex moves. The work is a weight a vertex
for each control point that moved (at most 729), counted before it is done and refused over
100,000,000 (`MAX_LATTICE_WORK`); cuts are counted against the vertex budget as a `bend`'s are.
A fold is found where the rule's derivative turns space inside out at a vertex, so one between
vertices is not seen.

`lattice`, `divisions` and `move` are not reserved words: a script's own value, function or
block named `lattice` keeps its meaning. The rule on its own is `latticeDeformer` in
`src/shapescript/lattice.ts`; the package exports nothing new. The sample "Stylized Face" is a
face with a `cheek` and a `jaw` number to edit.

Not implemented: named control points and `move`s made in a loop; a symmetry option; a box
other than the shapes' bounds; weights with local support (B-splines), so every `move` reaches
across the box a little; a lattice over part of a shape.

## Parametric surfaces: `parametric`

`parametric` is **an extension of this package: upstream ShapeScript has no such block**. It is
a prototype of surfaces from a formula: `point` says where the surface is at two parameters, `u`
and `v`, and the block draws it. It is for what no primitive or builder is (a shell, a wave, a
petal). One statement a line:

```
parametric {
    range u 0 2 * pi
    range v 0 2 * pi
    wrap u v
    segments 64 24
    define out 1 + 0.35 * cos(v)
    point out * cos(u) 0.35 * sin(v) out * sin(u)
}
```

- **`point x y z`**, once, is the formula: three expressions (read as a path's coordinates are),
  or one that is a vector. They are the language's own expressions, evaluated by the evaluator
  every other line uses: its operators and functions, the script's values and functions. Nothing
  else is run. **`u` and `v`** are the block's own values, whatever the script calls so outside.
- **`define`** lines in the block are read again at every point, before `point`, so a formula's
  parts have names. They are numbers, vectors or functions, and only `point` sees them. Each
  point reads them afresh: a `define a (a + 1)` is one more than the script's `a` at every point,
  not one more a point.
- **`range u a b`** and **`range v a b`** are where a parameter starts and ends: 0 to 1 without
  the line. `sin` and `cos` take radians, so a full turn is `range u 0 2 * pi`.
- **`segments n`** or **`segments n m`** is the parts the surface is drawn in along `u` and `v`:
  whole numbers from 1 to 1024 (`MAX_PARAMETRIC_SEGMENTS`), 32 without the line.
- **`wrap u`**, **`wrap v`** or **`wrap u v`** says a parameter comes back to where it started.
  The seam is checked (within a millionth of the surface's size) and then closed exactly; a
  surface that does not come back is refused, with how far apart its two ends are.
- **Poles.** An end of a parameter where every point is at one place (a ball's top) is made one
  point: its triangles with no area are left out and it has one normal.
- **Closed or open.** A surface with no edge left (each parameter wraps, or ends in a point at
  both ends) is a solid, turned faces out whichever way it was written: a boolean, a print and
  every export read it as one. Any other is an open surface, seen from the side `du × dv`
  points to, as a `fill` is; swap a range's ends to turn it over, or put it in
  [`solidify`](#solidify) for a wall.
- **Normals and uv.** A vertex's normal is square to the surface's two directions there, each
  measured from the point before to the point after, across a seam; the surface is smooth, with
  no crease. uv is 0 to 1 along `u` and along `v`, and a seam has a vertex for each side.
- `position`, `orientation`, `size`, a colour or material and `name` are the shape's own. The
  options (`range`, `segments`) are read first, where the block is written: no `u` there.

What is refused, on the line of the `parametric`, with the reason:

| Script                                | Error                                                                                                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A point that is not finite            | `` `parametric` (line 1) has a `point` (line 2) that is not three finite numbers at u = 0, v = 0: it is 0 Infinity 0 — a division by 0, … ``                         |
| A point past a 32-bit number's range  | `` `parametric` (line 1) has a `point` (line 2) too far away to draw at u = 0, v = 0: it is 0 0 1e+40 — a coordinate of a surface is at most about 3.4e38 ``         |
| `segments` not whole, or out of range | `` `parametric` (line 1) needs `segments` to be one whole number from 1 to 1024, or two (along u and v), not 0 ``                                                    |
| A range of no length, or not finite   | `` `parametric` (line 1) needs `range u` to be two different finite numbers, where u starts and where it ends, not 2 2 ``                                            |
| A `wrap` that does not come back      | `` `parametric` (line 1) cannot `wrap u`: its surface does not come back to where it started — at u = 1 it is 1 from where it is at u = 0 (at v step 1). … ``        |
| No surface                            | `` `parametric` (line 1) draws no surface: its `point` (line 2) is at one place, or along one line, for every u and v — … ``                                         |
| More than the budget                  | `` `parametric` (line 1) is more than is drawn: `segments` 1024 1024 are 1050625 points of its formula, and the most is 250000 — … ``, `… exceeds 20000 vertices: …` |
| A line it cannot read, or one twice   | a parse error at it: `` A `parametric`'s `range` names a parameter and where it starts and ends — `range u 0 2 * pi` ``, `` `parametric` takes one `point` ``        |

**Bounded work.** The points the formula is asked for, `(segments u + 1) × (segments v + 1)`,
and the vertices (one a point) are counted from `segments` alone and refused over 250,000
points (`MAX_PARAMETRIC_SAMPLES`) or the host's vertex budget, before the formula is asked for a
point or an array is made. Every number of every point is checked to be finite as it is read,
and to be one the geometry's 32-bit numbers hold.

`parametric`, `range`, `segments` and `wrap` are not reserved words: a script's own value,
function or block named `parametric` keeps its meaning. The surface on its own is
`parametricSurface` in `src/shapescript/parametric.ts`; the package exports nothing new. The
sample "Seashell" is a shell with its turns, growth, height and ribs to edit.

Not implemented: creases and flat shading, a seam that joins with a twist (a Möbius band is
drawn open), finer triangles where the surface curves, a check that a surface does not pass
through itself, `if` and loops as statements in the block (they are expressions in a `define`).

### Terrain: `displace`

A `displace` line in a `parametric` raises its surface by a seeded noise: a level field becomes
hills, a ball a rock. It is this package's too, and the only new word: the grid is the
`parametric`'s and the noise is [`noise`](#surface-noise-noise)'s, here moving the points
instead of shading them.

```
parametric {
    range u -6 6
    range v -6 6
    segments 64
    displace 1.5 scale 30 seed 7
    point u 0 -v
}
```

- **`displace h [scale s] [seed n]`**, once. Every point of the grid is moved along the
  surface's normal there by `h` times the noise at the point, which is 0 to 1 (about a half on
  average): never back, and at most `h`. A negative `h` dents instead.
- **`scale`** and **`seed`**, in either order, are a `noise` line's, with its defaults: at
  `scale 1` the widest hills are about 0.1 units across (`NOISE_CELL`), so a field 12 wide wants
  about 30; `seed` is which hills, 0 without it. **The same script is the same hills every time,
  on every machine** (`noiseValueAt`, four lattices summed). The seed is the noise's own: it
  neither reads nor moves the script's `seed` and `rnd`.
- **Which way is up** is the surface's own front, `du × dv`: `point u 0 -v` is a field facing
  up. A closed surface is raised outwards whichever way it was written.
- **The formula is the land, the noise its roughness.** Put a bowl for a lake, a ridge or an
  island's fall to the sea in `point`; `displace` is added to whatever it draws. The noise is
  read where a point is and nowhere else, so a seam and a pole stay joined (a displaced ball is
  still one closed solid), and a block over part of a range has the hills the whole has: the
  land from a lake's bank out is the same land, to scatter trees over.
- **Normals and uv.** The raised points are a surface of their own: its normals are the hills',
  measured as any `parametric`'s are, and the uv, the vertices and the triangles are the grid's,
  unchanged. A texture, a `grain` or a `noise` on the block is drawn as on any shape.
- **Scatter.** It is a mesh as any other, so a [`scatter`](#scattering-scatter) takes it as its
  `surface`: copies by the area of the slopes, upright without `align` (trees) and on the slope
  with it (rocks). Name the block (`define land { … }`) to draw it and scatter over it.
- The line's numbers are read where the block is written, as `segments` is: the script's
  values, not the block's `define`s or `u` and `v`. `displace 0` is the surface as it was.

**Bounded work.** Nothing is added to what a `parametric` counts before it starts: the same
points (at most 250,000) and vertices, the noise read once a point in a fixed number of steps,
and the surface built twice (once for the normals to move along, once raised). The most a block
may ask for, 500 × 500 points, is drawn in about 1.4 s (M2 Max, Node 24).

What is refused, on the line of the `parametric`: a `displace` that is not finite
(``needs `displace` to be a finite number, …``), a `scale` not above 0, a `seed` not finite, and
a height that takes the surface past a 32-bit number's range. A bare `displace`, a second one
and an option twice are parse errors at the line. `displace` is not a reserved word.

The sample "Pine Lake" is a round land with a bowl for a lake and a ridge behind it, raised
by one `displace`, solidified for an underside, with 420 pines and 60 maples scattered from the
bank out and 90 rocks laid on the slopes: 1,892 meshes of 9 geometries, built in about 0.4 s
(M2 Max, Node 24). Its seeds, heights and counts are one number each.

Not implemented: a height map from an image, ridged or eroded noise and a choice of octaves,
displacing a shape that is not a `parametric`, a scatter's density by height or slope (the lake
is kept clear by where the scattered surface begins), a check that a height larger than a
surface's curve does not fold it through itself.

## Scatter as a material (8.48.0+)

Write one static prototype inside a named material. Apply it directly to a
primitive, indexed mesh or parametric surface. Its upward-facing triangles
(geometric normal Y > 0 in the placement frame) supply the area and the roots.
The surface itself stays visible. A later parent transform moves and scales
the whole planting together. A terrain archive is not a supported target.

```
export define Grove material {
  color .1 .2 .05
  params .08 2 .2 42
  scatter {
    density params.x
    minSpacing params.y
    seed params.w
    size 1 - params.z 1 + params.z
    turn 1
    lod {
      near 18 {
        cylinder {
          position 0 1 0
          size .2 2 .2
          color .22 .1 .04
        }
        cone {
          position 0 3 0
          size 2 4 2
          color .07 .23 .04
        }
      }
      far {
        cone {
          position 0 2.5 0
          size 2 5 2
          color .07 .23 .04
        }
      }
    }
  }
}
cube {
  size 30 .02 30
  material Grove
  params .12 1.5 .18 42
}
```

Here X is candidates per square unit, Y the minimum gap between roots,
Z the fractional size variation (0 to less than 1) and W the seed. The
author chooses the mapping. With metre units the defaults give 72 candidates
on 900 m². Raising X preserves earlier sites with the same seed and gap.
The shape's four numbers override the defaults together. Placement uses the
original numeric precision, while an optional five-argument GLSL function
gets the same values rounded to float32.

Use one density-based scatter per material. Omit its surface and placement
transforms. Build the prototype with groups, primitives, tubes, indexed
meshes and optional LOD. Each copy shares geometry and switches detail at
its own distance. All levels count against construction limits. Publish as
a material and pin its exact version for reuse. From the package directory
run `node examples/forest/materials.mjs` to write two ready-to-render examples,
`CedarForest.shape` and `BambooGrove.shape`, in the current directory.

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
clamped history on consecutive WebGL live frames. From 8.72 gradual camera
motion and zoom reproject history using depth. Two extra half-float targets
with depth are needed. Large camera changes, resize, seek, pause, loop or
a gap above 150 ms invalidate history. Independently moving surfaces have
no velocity vectors and may still leave trails. With 4× MSAA during camera
motion, 8.73 skips subpixel jitter and reduces history at high-contrast edges.
Run `node scripts/verify-temporal.mjs comparison.html` for the foliage test. Motion blur, stills and CLI movie
frames do not accumulate history. For supersampling, render at twice the
width and height and downsample the result.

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

## Scattering: `scatter`

`scatter` is **an extension of this package: upstream ShapeScript has no such block**. It places
many copies of the shapes its block builds over the surface of other shapes: blossoms on twigs,
grass on a hill, pebbles on a path. One statement a line:

```
scatter {
    count 200
    seed 7
    align
    size 0.7 1.3
    turn 1
    surface {
        sphere { size 4 }
    }
    cone {
        color 1 0.75 0.85
        position 0 0.15 0
        size 0.1 0.3 0.1
    }
}
```

- **`surface { … }`**, once, builds the shapes scattered over, by whatever statements a `group`
  takes. **They are not drawn**: a surface is somewhere to put things. To see it, place it as
  well; a block or a value by name (`define hill { … }`) is written once and used for both.
- **Everything else in the block** builds what is copied: one shape, or several, which are then
  copied together. It is built once.
- **`density d`** (8.48.0+) replaces `count` with floor(area × d) candidates across all surface faces. Use a finite nonnegative density. Zero yields no copies. The same 100,000 candidate cap applies before masking and minimum spacing.
- **`count n`** is how many copies: a whole number from 1 to 100,000 (`MAX_SCATTER_COUNT`).
- **By area.** A copy goes on a triangle of the surface by the triangle's share of the
  surface's area, and anywhere on the triangle as likely as anywhere else. The area is the one
  a triangle has where its shape is placed: a shape stretched by `size`, `scale` or a block's
  transform is weighed as it is drawn, so copies are as dense on it as on its neighbours.
- **`seed s`** starts the scatter's own generator (0 without the line), and **the same script
  gives the same places every time, on every machine**. Inside a `scatter` the line is the
  scatter's own: it neither reads nor moves the script's `seed` and `rnd`. A copy takes its
  numbers in one order whatever the options, so adding `align`, `size` or `turn` moves no copy,
  and a higher `count` adds copies to the ones there were.
- **`align`**, a word on its own, turns each copy's +Y to the surface's normal where it stands
  (the normals of the triangle's corners, weighed as the place is; the way the triangle faces
  where a shape has none). Build the copy standing on the block's origin, along +Y. Without the
  line every copy stands as it was built.
- **`size a b`** scales each copy by a number from `a` to `b` of the seed's choosing, and
  `size a` every copy by `a` (1 without the line). In a `scatter` the line is the copies' size,
  not the result's.
- **`turn t`** turns each copy about its own +Y by up to `t` half-turns either way: 0 (as
  built, without the line) to 1 (any way round).
- `position` and `orientation` place the result. The options are read first, in the scope the
  block is written in.

**One geometry.** A copy is not a new shape: it is the block's objects again, drawing with the
very geometry and materials of the first, at its own place, turn and scale. A thousand
blossoms hold one blossom's vertices. A block of one shape is one mesh a copy; of several, a
group of them a copy (join them with `union` for one mesh, which keeps their colours). The GLB
and the USDZ write the shape once and place it `count` times; an STL, a print and a boolean
read every copy where it stands. The copies are separate meshes: instanced drawing on the GPU
is not done yet.

**Nesting.** A `scatter` may stand in another's `surface` (blossoms over twigs that were
themselves scattered over boughs) or in another's block (each copy is then the inner scatter
whole). A block used in two places with one seed gives the same copies in both, which is how
the twigs drawn are the twigs the blossoms stand on.

What is refused, on the line of the `scatter`, with the reason:

| Script                              | Error                                                                                                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No `count`, or not a whole number   | `` `scatter` (line 1) needs a `count` … ``, ``… needs `count` to be a whole number from 1 to 100000, not 2.5``                                           |
| No surface, or nothing on it        | `` `scatter` (line 1) needs a `surface { … }` block inside it: … ``, `` … has nothing to scatter over — put shapes inside its `surface { … }` ``         |
| Nothing to copy                     | `` `scatter` (line 1) has nothing to scatter — put the shapes to copy inside its block, beside the `surface { … }` ``                                    |
| A line (a bare `path`)              | `` `scatter` (line 1) scatters over shapes with faces, and its `surface` drew a line (a bare `path`) — `fill` or `extrude` it first ``                   |
| A surface of no area, or not finite | `` `scatter` (line 1) has a `surface` with no area to scatter over, or one out of reach of numbers — … ``                                                |
| A `size` or a `turn` out of range   | ``… needs `size` to be one number above 0, or the least and the most (`size 0.7 1.3`), not 2 1``, ``… needs `turn` from 0 … to 1 …, not 1.5``            |
| More than the budget                | `` `scatter` (line 1) exceeds 100000 objects: 300 copies of its 401 objects are 120300, and … are left — … ``, `… exceeds 20000 vertices: 1000 copies …` |
| An option twice, or a bare `size`   | a parse error at it: `` `scatter` takes one `count` ``, ``A `scatter`'s `size` needs what each copy is scaled by — …``                                   |

**Bounded work.** The numbers are checked before anything is built, and everything is counted
before a copy is made: the surface's triangles and the copies' objects (refused over
100,000,000 steps, `MAX_SCATTER_WORK`), the objects against the conversion's own count
(`maxNodes`, 100,000), and the vertices the copies draw: where the `scatter` is drawn as it is,
the first copy's against the vertex budget and every copy's against the drawn one
(`maxDrawnVertices`, 20,000,000), since they are stored once; inside a boolean or a builder,
each copy's against the vertex budget. A `scatter` inside the block is copied whole, so its copies are
counted again in each: 300 copies of 400 are 120,000 objects, refused before one is made. What
the block built on the way (the surface, the first of the copies) is not charged once it is
done. The surface is read where it is, with no copy of it made.

`scatter`, `count`, `align`, `turn` and `surface` are not reserved words: a script's own value,
function or block named `scatter` keeps its meaning. The places on their own are
`scatterPlaces` in `src/shapescript/scatter.ts`; the package exports nothing new. The sample
"Cherry Blossom Tree" scatters twigs over boughs, 2,200 blossoms over the twigs and fallen
petals over the lawn, with three counts and three seeds to edit.

Not implemented: displaced terrain, several kinds of copy chosen among by the seed, a density
that varies over the surface (a map, a slope or a height limit), a least distance between
copies, copies kept from passing through one another, and a tilt between upright and the
normal.

### Local fields for placement and size

Starting in 8.32.0, a scatter can sample the same function for both density and size.

```shapescript
define cover(p) { min(1 max(0 .5 + p.y / 4)) }
scatter {
  count 600
  seed 12
  accept cover(site)
  scaleBy .2 + cover(site)
  surface { sphere { size 4 } }
  sphere { size .1 }
}
```

- `site` and `siteNormal` are the sampled point and unit normal in the scatter block, before
  its enclosing transforms. `elevation` is `site.y`. `slopeDegrees` is the angle from +Y in
  degrees (0–180). The existing `slope` option still uses half-turns.
- `accept` takes a boolean or probability in [0, 1]. `count` candidates are generated with the
  existing constraints including spacing. A rejected candidate leaves a gap. The engine does
  not retry or move other points. The budget is checked against the full candidate count.
- `scaleBy` multiplies the sampled size by a positive finite number on accepted sites.
  `siteId` starts at zero before filtering. Each expression has its own seeded random stream.
  Changing the surface, seed or spacing can change the candidate list.

## Keyframes: `animate`

Not upstream's: an extension of this package. An `animate` block is a group that moves: its
`key` lines say where it is at a time, and it carries what it holds, another `animate` included.
One statement a line. `animate`, `key` and `ease` are not keywords: a script's own value,
function or block of the name keeps its meaning.

```
animate {
    position 0 0.1 0             // fixed: it has no keys of position
    ease smooth
    key 0 orientation -0.1       // time in seconds, then what the block is then
    key 2 orientation 0.1
    key 4 orientation -0.1
    cylinder {
        position 0 0.5 0
        size 0.06 1 0.06
    }
    translate 0 1 0              // to the elbow, which the arm carries
    animate {
        key 0 orientation 0.3
        key 4 orientation 0.45
        cylinder {
            position 0 0.5 0
            size 0.06 1 0.06
        }
    }
}
```

- **Visibility (8.73+)** Put `visible 0` (hidden) or `visible 1` (shown)
  immediately after the key time, optionally followed by transforms. The
  first value applies from the start. Each value holds until the next
  visibility key regardless of easing. This affects rendering only. Exported
  transform clips omit visibility.
- **Transform keys** use `key t` and one or more of `position x y z`, `orientation roll yaw pitch`
  (half-turns) and `size s` or `size x y z` (above 0), each with one to three numbers as on a
  shape. Times are seconds from 0, each later than the key before; a block takes up to 1024. The
  keys are read first, in the scope the block is written in.
- **Between keys** each of the three is on its own: it goes from the key before that names it to
  the next that does, component by component (so `orientation 0` to `orientation 4` is two whole
  turns), holds its first key before it and its last after it. `ease linear` (the default) moves
  evenly, `ease smooth` eases out of each key and into the next, `ease hold` stays at each until
  the next. What a block has no keys of stays where its own `position`, `orientation` and `size`
  lines put it; a line and keys of the same thing are refused.
- **The joint** is the block's own origin: its shapes are built about it, as a boolean's are, and
  the `translate`, `rotate` and `scale` in force where the block is written say where the joint
  is in its parent, which no key changes. An `animate` inside another is in that one's space.
  A frame that is a move, a turn and one scale is part of the block's own group's placement. Any
  other (`scale 2 1 1`, a skew, a mirror) is kept exactly, on a group of its own around the keyed
  one: a turn inside it is a shear, which a position, a rotation and a scale cannot hold. That
  group's matrix is the frame and is not recomputed (`matrixAutoUpdate` is off), it is one more
  object against the model's count, and a track's `target` is the keyed group inside it.
- **Numbers** of a key, and of the block's own `position` and `size` lines, are within what a
  32-bit float holds (about 3.4e38 either way), as a renderer and every file keep them: one past
  it is refused.
- **Time** runs from 0 to the model's latest key (`animationOf(model).duration`), and a time
  outside is the nearer end (one that is no number is 0). A pose depends on its time alone: the
  same time gives the same numbers whatever was sought before.
- **The model as built stands at time 0**, so the report, the size, the views, the thumbnails and
  every export of a script with `animate` are those of its first pose unless a time is asked for
  ("At a time", below), and a script without one is what it always was. A block that makes one shape of what it holds, or copies it (a boolean, a
  builder, a modifier, a `scatter`, a shape as a value), reads an `animate` inside it at time 0,
  and a warning says it does not move.

On `.`, for a host or a viewer (nothing here touches the DOM, and nothing is rebuilt: a seek
writes the position, rotation and scale of the keyed groups):

```ts
const model = astToThreeJS(parseShapeScript(script));
const animation = animationOf(model); // undefined without an `animate`
seekPose(model, 1.5); // a frame of a playback: the renderer does the rest
poseModel(model, 1.5); // and the world matrices, for bounds or an export
const glb = await sceneToGlb(model); // the model as it stands at 1.5
```

### Formulas: `motion`

A block that goes round, swings or slides by a rule is written as the rule, not as its keys:
`duration` and `motion` lines in place of `key` lines.

```
define reach 2
animate {
    duration 4                                   // seconds: required
    motion position reach * cos(pi * time / 2) 0 reach * sin(pi * time / 2)
    motion orientation 0 time / 2                // or both on one line
    sphere
}
```

- **A formula** follows `motion position`, `motion orientation` or `motion size` as a key's
  numbers do: one to three expressions in the language's own arithmetic and functions (`sin` and
  `cos` take radians, an orientation is roll yaw pitch in half-turns, a size is above 0), with
  the script's values and its `define name(t) { … }` functions. Each of the three once a block.
- **`time`** is the seconds the formula is read at, from 0 to `duration`, and is a value on a
  `motion` line only: anywhere else `time` is the script's own name, or none.
- **It is read into keys**, once, as the model is built: at even steps over the duration (60 a
  second, `POSE_FORMULA_RATE`, or `steps n`), and the block moves evenly from each to the next
  as an `ease linear` block of those keys does, to the bit. So seeking, playing, `time` and the
  animated GLB and USDZ read it as any block; the formula is never evaluated at a seek, and
  there is no `eval`: it is the script's evaluator, under the limits every expression has.
- **A function of its time alone.** Each reading has a scope of its own, where nothing an
  earlier one set is left, and `rnd` there is a sequence of its own begun again each time: a
  formula draws nothing from the script's random numbers, and the same script gives the same
  keys.
- **Cost**, known from `duration` and `steps` before a formula is read: a block is 1024 keys at
  most (`steps` from 1 to 1023), each formula is read `2 × steps + 1` times, and a model's
  formulas `MAX_POSE_FORMULA_READS` (65,536) times in all; past either the script is refused. A
  duration past 17 seconds is read at fewer than 60 steps a second unless `steps` says more.
- **Accuracy.** The second reading of each step is at its middle, and says how far the formula
  is there from the even move between the step's ends. The check ignores floating-point
  roundoff on each axis. Where the remaining difference is more than 1/200
  (`POSE_FORMULA_ACCURACY`) of how far the formula takes the block in all, the model is still
  built and a warning gives both numbers and the steps to raise. A jump in a formula (`floor`)
  is drawn as a move over one step, and is warned of the same way.
- **Not with keys.** A block has `key` lines or `motion` lines, and `ease` is for keys; put the
  two kinds in blocks of their own, one inside the other. A `position`, `orientation` or `size`
  line beside a `motion` of the same thing is refused, as beside keys of it. `duration` or
  `steps` without a `motion` is refused. After its duration a block holds its last reading: end
  where time 0 is for a motion that repeats.
- **Names.** `motion`, `duration` and `steps` are read as these lines only with something after
  them on the line, and not where the script made the name a block or a function: a script from
  before keeps its own, and `define duration 4` then `duration duration` is the line.

The sample "Running Steam Engine" is a slider crank (a crank of radius 0.56, a rod of 2.35, two
turns in four seconds) in four `motion` lines; as keys at 25 a second it is 404 `key` lines. At
the default 60 steps a second, over 2,000 times (`test/test_motion_formulas.ts`): the rod's far
end is within 0.0001 of the crosshead, its near end within 0.0002 of the crank's pin (the pin
goes round its arc, the rod's end along the chord), and the crosshead within 0.00025 of where
the closed form puts it, of a stroke of 1.12.

Not there: a formula that reads another block's pose, a `time` for colour or material, `ease`
or looping written in a block, and steps placed where a formula bends most (they are even).

### At a time

Whatever takes a model without playing it takes an optional `time`, in seconds, and reads the
model's pose then, by that one evaluator (`poseModelAt`, over `poseModel`). **Without `time`
each is exactly what it was**: nothing is posed, and no line is added to what it says.

| Where                                                | With `time`                                                                                                     |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `presentShapeScript`                                 | The report is of that pose (`jsonData.pose` says where), and `data.time` opens the View standing there, paused. |
| `renderShapeScript`                                  | The sheet and the viewer still (`quality: "viewer"`) are of that pose, as is the report beside the still.       |
| `exportShapeScriptUsdz`, `exportShapeScriptStl`      | The file stands in that pose; for the STL, the one solid and its print report.                                  |
| `shapeScriptToUsdz` / `Glb` / `Stl` / `PrintableStl` | `{ time }` in the options; `onPosed` is told where the model was stood.                                         |
| `renderShapeScriptSheet`, `renderShapeScriptStill`   | `time` in the options.                                                                                          |
| The View's and the MCP view's **Download**           | The model as it stood when the format was picked, playing or not.                                               |

- **The time** is 0 or more; one past the model's end is its last pose, and the answer says so
  (`Posed at 2 s of 2 s (…past the end…)`). What is not a time (negative, not a number) is
  refused as an argument, before anything is built. A model that does not move is as it is
  without `time`, and the answer says that it does not move.
- **A file is still** unless its motion is asked for (below): it holds the pose and no keys.
- **The viewer still at a time is a frame of the playback**: the camera, the ground and the
  shadow are fitted to the room the whole motion takes (`motionBounds`), as the viewers' are,
  so stills at different times are seen from one place. Without `time` it is fitted to the
  model's own box, as before. The sheet is fitted to the pose it draws.
- **A download never touches the model on screen.** The time is read at the click, before
  anything is awaited; the file is made from a model of its own, built from the script and
  stood at that time, while the one on screen goes on playing. A viewer standing at the start
  downloads the file it always did.
- The View's own summary under the viewport (size, meshes, triangles) is still the model at
  time 0, whatever time it shows.
- Not taken: `manageShapeScript` (a gallery card is the first pose), and the MCP server's
  `share_shapescript` and `show_shapescript`.

```ts
const time = poseTimeOf(args.time); // undefined for none; throws for what is not a time
const pose = poseModelAt(model, time); // undefined, and nothing touched, for none
if (pose) say(describePoseAt(pose)); // "Posed at 1.5 s of 4 s."
const stl = await shapeScriptToStl(script, { time: 1.5 });
```

### Playing it

The View and the MCP view play a model that moves (one with keys after time 0), by one module.
Under the model: play or pause, the time to drag, in seconds, and `1.2 / 4.0 s`. A model that
stands still has no such row, and is drawn, fitted and lit as it always was.

- It plays as it opens and goes round again past the end. Somebody who asked their system for
  less motion (`prefers-reduced-motion: reduce`) sees it standing at the start, paused, until
  they play it.
- While the time is dragged no time passes; let go, a model that was playing goes on from there.
  In the View, the same result built again (an edit, the wireframe) goes on from where it was.
- **Display only.** The report and the size are still the model at time 0. A download is the
  model as it stood when its format was picked ("At a time", above): made from the script, not
  from what is on screen, which goes on playing.
- A result that names a time (`data.time`, from the tool's `time`) opens standing there, paused,
  whatever the system says of motion; Play goes on from there.
- **The camera does not follow the motion.** It, and the studio's ground and shadow, are fitted
  to about the room the model takes over the whole of its motion (`motionBounds`), so the view
  is the same whenever it is reset or resized. A camera the user turned, a host's viewpoint and
  a script's `camera` are as before.
  - **That room is read from poses, and is not a bound.** `motionBounds` joins the model's box
    with its moving parts at the start, at 48 even steps to the end, at the time of each key,
    and halfway between each key and the next. Keys close together in a long motion (out and
    back in 0.2 s of a minute) are therefore read, as is a turn between two of them.
  - **What it can miss.** Between the times read, nothing: a part that swings wide and returns
    between two of them (a turn of several half-turns between two keys, an arm on a turning arm)
    may pass outside the room, and the camera, the ground or the shadow may cut it off for that
    moment. The camera can be zoomed out by hand.
  - **Many keys.** At most 256 key times are read (`MAX_REACH_KEYS`). A model with more distinct
    key times has the first, the last and 254 evenly between them by order read, always the
    same ones, so at most 560 poses are read for any model; the keys left out are as any other
    time between two that are read.
- **Instances.** What an `animate` block moves is never in a run of instances; the still shapes
  of the same model are, as before. `display.sync()` brings what is drawn up to the pose.

```ts
const display = createModelDisplay(model);
const playback = createModelPlayback(display, {
  reducedMotion: prefersReducedMotion(), // starts paused
}); // null for a model with nothing to play
playback?.listen(() => showTime(playback.time, playback.playing));
// each frame of the viewer, with requestAnimationFrame's time: true when the model moved
playback?.frame(now);
playback?.seek(1.5); // or play(), pause(), hold(true) while its control is dragged
playback?.dispose(); // before the display and the model
```

Nothing in it touches the DOM or keeps a timer. `scripts/verify-playback.ts` tries it in headless
Chrome in both built viewers, on the lamp sample: play, pause, a seek and a real drag, the same
picture at the same time however reached, under both lights, with still instances beside a
moving arm, with less motion asked for, and unmounting while playing; then a result opened at a
time, a download picked while it plays (the file is the pose at the click, and the playback
goes on), and `renderShapeScript`'s sheet and viewer still at a time.

Not yet: a choice not to loop, keys from a loop, an ease for each key, a repeat of a block's
own, colours and materials.

### Characters: `skeleton`, `bone`, `attach`

Not upstream's. Bones are named joints, one inside another, and each carries the shapes in its
block, rigidly.

```
define run 2
define leg {
    option called "left"
    option side 1
    bone "thigh " called {                 // a name is values joined: "thigh left"
        position 0 0 side * 0.2            // where the joint rests in the bone around it
        motion orientation side * 0.1 * sin(2 * pi * time / run)
        cylinder {
            position 0 -0.25 0
            size 0.15 0.5 0.15
        }
        bone "shin " called {
            position 0 -0.5 0
            orientation 0.05               // rests a little bent, and turns from there
            motion orientation 0.05 - side * 0.05 * cos(2 * pi * time / run)
            cylinder {
                position 0 -0.25 0
                size 0.12 0.5 0.12
            }
        }
    }
}
skeleton {
    duration run                           // for every bone with a motion and no duration
    bone "hips" {
        position 0 1 0
        cube { size 0.3 0.2 0.5 }
        leg
        leg {
            called "right"
            side -1
        }
    }
    attach "hips" {                        // more for a bone, before or after it
        sphere {
            position 0 0.3 0
            size 0.4
        }
    }
}
```

- **Rest and motion.** A bone's `position` and `orientation`, in the space of the bone around it,
  are its rest. Its `key` or `motion` lines are those of `animate`, with the same `duration`,
  `steps` and `ease`, and move and turn it **from that rest**: `orientation 0` is the rest
  itself. The skeleton's own `duration` and `steps` (for `motion`) and `ease` (for `key`) are for
  every bone that names none. A bone with neither line holds still in its parent.
- **No scale in a bone.** `size` is refused, as is a scaled or mirrored frame within the
  skeleton; size the shapes. The skeleton itself takes `position`, `orientation` and `size`.
- **Names** are unique in a skeleton; another skeleton may have the same ones. They are the
  names of the nodes in a GLB.
- **`attach "name" { … }`** adds shapes to a bone of the same skeleton about its joint, in that
  bone's frame, wherever it is written. It may hold an `animate`, and no bone.
- **From a `define`**: a limb (bones in a custom block, as above), or a whole figure, placed many
  times. A `define` that holds a bone is used inside a skeleton.
- **Yours first.** `skeleton`, `bone` and `attach` are not keywords: a script that defines one of
  these names means its own.
- **Costs and limits.** 256 bones a skeleton (`MAX_SKELETON_BONES`). A skeleton, a bone and an
  `attach` each count as one object. A `motion` counts as an `animate`'s does. A seek costs as
  many moving bones as there are, and no shape is built again.
- **What is refused** names the line: a bone or an `attach` outside a skeleton, in an `attach`,
  in an `animate` of the skeleton, or in a block that makes one shape (`union`, `hull`,
  `scatter`…); an empty name or one used twice; an `attach` to no bone (the bones are listed).
  A skeleton in a boolean stands at time 0, and a warning says so.

A bone is a track of the model's one animation, so `time`, the viewers, the bounds, STL at a time
and the animated GLB and USDZ read it as they read an `animate`. The tools answer with the tree:
`Skeleton (line 23): 5 bones, 4 with motion: hips (thigh left (shin left), thigh right (shin right)).`

```ts
sceneInfoOf(model).skeletons; // each skeleton's bones: name, line, parent (an index),
// object (the group that moves), rest (a matrix), moves; and its `ik`s
```

The sample "Brass Robot on a Small World" is 18 bones: one `define` makes both legs, whose
formulas solve the knee so that a planted foot stays on its place on the turning road (within
0.001 of a unit). `scripts/measure-skeleton.ts` measures it and draws its stride. An `ik`, below,
does that without the formulas.

Not yet: ready-made rigs and clips, blending (`PLAN.md`, phases 16 to 18).

### Feet that stay put: `ik`

Not upstream's. An `ik "name" { … }` in a `skeleton` says where a bone is and when, and the two
bones above it (a thigh and a shin, an upper arm and a forearm) are turned for it. A foot that is
locked to a step stays on it while the body goes on.

```
define leg {
    bone "thigh" {
        sphere { size 0.16 }
        cylinder {
            position 0 -0.25 0
            size 0.13 0.5 0.13
        }
        bone "shin" {
            position 0 -0.5 0
            sphere { size 0.14 }
            cylinder {
                position 0 -0.25 0
                size 0.11 0.5 0.11
            }
            bone "foot" {
                position 0 -0.5 0
                cube {
                    position 0.05 -0.05 0
                    size 0.26 0.1 0.12
                }
            }
        }
    }
}
skeleton {
    bone "hips" {
        key 0 position 0 0.95 0
        key 1 position 0.15 0.95 0
        key 2 position 0.6 1 0
        key 3 position 0.6 1.3 0
        cube { size 0.2 0.2 0.3 }
        leg
    }
    bone "lift" {
        position 0.6 0 0
        key 2 position 0 0 0
        key 3 position 0 0.3 0
        cube {
            position 0 0.05 0
            size 0.5 0.1 0.5
        }
    }
    ik "foot" {
        pole 1 0 0                             // the knee bends toward +x
        lift 0.15                              // the foot rises on its way
        lock 0 1 position 0 0.1 0              // on the ground
        lock 1.5 3 on "lift" position 0 0.2 0  // on the lift, and up with it
    }
}
```

| Line                                                          | What it says                                                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `pole x y z`                                                  | The way the middle joint bends, in the axes of the bone the limb hangs from (so it turns with the body). Needed.    |
| `lock from to [on "bone"] position x y z [orientation r y p]` | The bone is there, without moving, from one time to the other.                                                      |
| `lock from to [on "bone"]`                                    | The same, where its bones' own lines have it when the lock begins.                                                  |
| `key time [on "bone"] position x y z [orientation r y p]`     | It passes there at a time.                                                                                          |
| `fk from to`                                                  | The limb's bones follow their own `key` and `motion` lines.                                                         |
| `lift h`                                                      | How high it rises on its way from one lock straight to the next: up a step it climbs first, down one it drops last. |
| `ease linear`                                                 | Evenly from one place to the next; `smooth` without the line.                                                       |

- **Where.** A place is of the bone's joint (a foot's ankle, not its sole). Without `on` it is in
  the skeleton's own space, which is the ground: move the figure by its first bone, not by an
  `animate` around the skeleton, which carries the ground along (a warning says so). With `on` it
  is in the axes of another bone, and goes where that goes: a lift, a pedal, a turning world, a
  rail in the other hand. `orientation` turns the bone from how it rests in the skeleton, in the
  same axes; without it a foot stays as level as it rests.
- **When.** The lines are in order of time, each beginning after the one before has ended, and may
  be made by `for` loops. Between two places the bone goes from one to the other, each where it
  then is, so a step on to something that moves meets it. Between a place and an `fk` the bones
  turn from the one answer to the other. The first and the last hold before and after.
- **Worked out once**, while the model is built, by the law of cosines, and written as the turns of
  the three bones: a seek, a playback, `time` and the animated GLB and USDZ solve nothing. While a
  lock holds, the middle of every step between keys is looked at and the step halved until the
  joint is within 1/10,000 of the limb's length of its place (to 480 keys a second at most).
- **What it cannot do it says**, and the model is still built: a place out of reach (the limb is
  held straight; when, and how much too short), one nearer than two unequal bones fold, a limb in
  line with its `pole`, and a lock that something carries away in a jump.
- **The limb** is three bones directly one in another; the two offsets between them are its
  lengths. They may rest bent and turned. Their own lines may turn them (for `fk`) and not move
  them. A bone is turned by one `ik`. An `ik` may place a bone on one that another `ik` turns, and
  is solved after it; two that wait for each other are refused.
- **Costs and limits.** An `ik` makes no object. A model's limbs are solved 16,384 times in all
  (`MAX_IK_SOLVES`), counted before any is: 60 a second, twice that while a lock holds. A time
  that asks exactly what the time before it asked takes that answer and is not counted, so a
  locked limb whose bones stand still is solved once however long it stands
  ([IK-STILL.md](IK-STILL.md)). One `ik` has 1024 lines at most. `ik` is not a keyword; a script that defines the name means its own.

The tools say how still each lock is:
`Skeleton (line 25): 5 bones, 5 with motion: hips (thigh (shin (foot))), lift. IK: foot by thigh and shin, 2 locks (on lift and the ground) held within 0.0001.`
`sceneInfoOf(model).skeletons[0].iks` has the same: the bones (indices), `locks`, `slip` and `keys`.

The sample "The Lighthouse Keeper's Stairs" climbs a winding stair with its feet locked to the
treads, steps on to a lift with both locked to that, and holds its rail with a hand that swung
by its own lines on the way up.

### One mesh over many bones: `skinned`

Not upstream's. A bone's own shapes are rigid, so a knee made of them is two parts and a ball to
hide the gap. What is in a `skinned { … }` block of a `skeleton` is one mesh that bends: an arm, a
tail, a whole animal with no seam.

```
skeleton {
    bone "shoulder" {
        position 0 2 0
        bone "elbow" {
            position 0 -0.9 0
            key 0 orientation 0
            key 1 orientation -0.5
            bone "wrist" {
                position 0 -0.8 0
                key 0 orientation 0
                key 1 orientation 0.15
            }
        }
    }
    skinned {
        blend "wrist" 0.1                      // a tighter bend there (a line few need)
        smoothUnion {                          // where the bones rest, in the skeleton's space
            blend 0.08
            resolution 64
            capsule 0 2 0 0 1.1 0 radius 0.18
            capsule 0 1.1 0 0 0.3 0 radius 0.14
            ball 0 0.2 0 radius 0.18
        }
    }
}
```

Any shape will do, and several, each with its material: a `tube`, a `smoothUnion`, a `loft`, a
`subdivision`. Write them **where the bones rest**, in the skeleton's own space. A bone may carry
rigid shapes as well (eyes, a hat). No weights are needed; three lines change what is worked out:

| Line                                               | What it says                                                                                                                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bones "a" "b"`                                    | Follow these bones only, and those between them: the mesh of one arm, not the hip beside it.                                                                                                        |
| `blend 0.2`, `blend "knee" 0.2`                    | How far each side of a joint the bend is spread, for every joint or for one. 0 is a hard fold. Without it, as far as the mesh is thick at that joint, and no more than half the shorter bone there. |
| `weight "head" position x y z radius r [amount a]` | What is in this ball follows this bone: wholly to half its radius, and less from there to its edge. `amount` 0.5 for half as much.                                                                  |

A bone's name of several values goes in parentheses: `bones ("shin " called) ("foot " called)`.

- **Weights** are worked out of where a point is and where the bones are, never of the triangles:
  a point beyond a joint follows the bone after it, one before it the bone before, with an easing
  over the `blend`. So two vertices in one place always move together and a closed mesh stays
  closed. Four joints a vertex at most. Limbs that rest against one another, or against the body,
  are told apart by distance alone: rest them apart, or give each a `skinned` with its `bones`.
- **Vertices are added** where the mesh has too few to bend (a `cylinder` has none along its
  length), on the surface as it was: the shape at rest does not change.
- **Volume.** A mean of two turns is thinner than either, and a joint bent by the plain formula
  pinches. So beside each bone that turns is a joint that turns half as far, and the bend goes
  through it. It is still the one formula (linear blend skinning) that every viewer, glTF and USD
  have; dual quaternions, which keep more, neither file format holds. Of a round arm, two bones
  alone in brackets (`scripts/measure-skinning.ts`):

  | Turn       | Volume kept     | Thinnest section |
  | ---------- | --------------- | ---------------- |
  | bend 45°   | 99.7 % (99.1 %) | 98.1 % (92.4 %)  |
  | bend 90°   | 98.9 % (96.9 %) | 92.5 % (70.7 %)  |
  | bend 135°  | 97.7 % (94.7 %) | 83.3 % (38.3 %)  |
  | twist 90°  | 98.0 % (94.2 %) | 85.5 % (50.0 %)  |
  | twist 179° | 93.3 % (88.3 %) | 50.9 % (0 %)     |

  The inside of a sharp bend presses into itself, as no skinning of this kind prevents, and
  muscles do not bulge. Spread a large turn over several bones. A turn of more than 180° goes the
  short way for the half joint, and a warning says so.

- **Normals** turn with the bones. They are within 4° of the bent surface's own (mean over an arm,
  bent or twisted 90°), and 7° at 135°.
- **With `key`, `motion` and `ik`** there is nothing to do: the mesh follows the bones, whatever
  turns them.
- **What reads the bent mesh**: both viewers, the report and the size at a `time`, the pictures,
  an STL, a still GLB and a still USDZ (a plain mesh in that pose). With the motion, a GLB has a
  glTF skin and a USDZ a USD skeleton (`UsdSkel`). In a boolean, a `scatter` or another block that
  makes one shape it is the plain mesh of time 0. A pattern or a `noise` stays on the skin where
  it was at rest.
- **Costs and limits.** A seek moves bones and no vertex; the graphics card bends the mesh. Each
  shape in a `skinned`, the block and each half joint count as an object, and the vertices added
  count toward the model's. The weighing is counted before it is done: 16,000,000 steps a model
  (`MAX_SKIN_WORK`), and 256 `weight` lines a block (`MAX_SKIN_PAINTS`). An animated USDZ writes
  every joint at every time, 400,000 in all. A skinned mesh is not instanced.
- **What is refused** names the line: a `skinned` outside a skeleton or in a bone, a bone in one, an
  empty one, a name that is no bone's. A skin that nothing bends is built as a plain mesh, with a
  warning. `skinned`, `bones`, `blend` and `weight` are not keywords; a script that defines one means
  its own.

The tools say where each mesh bends:
`Skeleton (line 1): 3 bones, 2 with motion: shoulder (elbow (wrist)). Skinned: line 15, 3068 vertices (444 added to bend), bends at elbow (blend 0.19), wrist (blend 0.1).`
`sceneInfoOf(model).skeletons[0].skins` has the same: the bones (indices), `bends`, `vertices`, `added`.

The sample "The Elephant's Bow" is one mesh from trunk to tail over 25 bones, with its feet locked
to a drum by `ik`.
`scripts/verify-playback.ts` holds both viewers to it.

Not yet: limbs of more than two bones, a limit on how far a joint turns, a foot that rolls from
heel to toe while it stands.

### Ready-made characters: `rig`

Not upstream's. A `skeleton` written for the script: its bones, a body, and a walk, a run or a jump
whose feet stay where they are put down. The lines say how this one differs.

```
rig quadruped {
    height 0.9
    legs 0.8
    color 0.3 0.3 0.32
    accent 1 1 1
    clip walk repeat 4 speed 1.2
    attach "neck" {
        torus {
            position 0.03 0.015 0
            orientation 0.2 0 0
            size 0.2
            color 0.86 0.2 0.28
        }
    }
}
```

| Kind        | Height | Bones                                                                                                                 | Proportions                                                            |
| ----------- | ------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `humanoid`  | 1.8    | hips, spine, chest, neck, head; upper arm, forearm, hand, thigh, shin, foot (left, right)                             | `head`, `neck`, `body`, `legs`, `width`, `arms`                        |
| `chibi`     | 1.2    | the same, with a head nearly half its height                                                                          | the same                                                               |
| `robot`     | 1.6    | the same, of rigid parts                                                                                              | the same                                                               |
| `quadruped` | 1      | hips, spine, chest, neck, head; thigh, shin, foot (front left, front right, back left, back right); tail (1, 2, 3, 4) | `head`, `neck`, `body`, `legs`, `width`, `ears`, `tail`                |
| `bird`      | 0.7    | hips, chest, neck, head, tail; wing, forewing, wingtip, thigh, shin, foot (left, right)                               | `head`, `neck`, `body`, `legs`, `width`, `tail`, `wings`; `spread` 0–1 |

A figure faces +x, its up is +y and its right +z, and stands on y = 0 at the rig's `position`.

- **Proportions** are factors of the kind's own, from 0.4 to 2.5: `legs 0.7` is a dachshund's,
  `head 1.4` a kitten's. `height` is the height it stands at whatever they are; `position`,
  `orientation` and `size` place the whole of it.
- **Its body** is in the colour or material the rig's lines leave in force (a `color`, a
  `material`); `accent r g b` is the second colour (trousers, paws and muzzle, a breast, a robot's
  trim), `skin r g b` a person's face and hands. The parts that bend are one `skinned` mesh (a
  robot's are rigid). `bare` leaves all of its own shapes out, `bare "head"` those of one bone, to
  draw your own in an `attach` or a `skinned`.
- **What the script adds**: `attach "hand right" { … }` (a lantern, a hat, a collar, a balloon) goes
  where the bone goes. `ik` and `skinned` are a skeleton's.
- **`clip walk|run|jump`**, then any of these, in any order:

  | Option       | What it says                                                                                                                                            |
  | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `repeat n`   | Cycles, a whole number to 64 (1). The motion loops from its end.                                                                                        |
  | `speed s`    | 2 is twice as quick, over the same ground. Not with `duration`.                                                                                         |
  | `duration d` | Seconds, all the cycles together. Give rigs that should loop together the same one.                                                                     |
  | `stride s`   | The length of a step against the clip's own, 0 (on the spot) to 1.4.                                                                                    |
  | `around r`   | Round a circle of radius `r` whose centre is the rig's `position`, on its left. Without `repeat`, as many cycles as close the circle, so that it loops. |

  A cycle's length and time come from the legs: a step is a share of the leg, and its time goes
  by the leg's square root (a pendulum's), so a kitten takes more and shorter steps than its
  mother. The body is carried as low as its legs need to reach the ground, and no lower. A
  quadruped walks one foot after another and gallops to run; a bird bobs its head, and beats its
  wings as it jumps.

- **Feet** are held by the rig's own `ik`s (above), locked to the ground while they are down and
  solved once, as the model is built. Every kind and clip holds them within 0.0007 at its own
  height, and within 0.001 at any proportions the tests try (`test/test_rig.ts`).
- **Costs and limits.** 300 seconds a clip, 64 cycles. Keys are 30 a second, and one cycle is
  worked out for all of them. A rig's feet count toward `MAX_IK_SOLVES`, its body is a `skinned`
  mesh and its parts are shapes, as if the script had written them. A rig is not instanced.
- **What is refused** names the line: a kind or a clip that is not one of these, a proportion the
  kind does not have or out of its range, two `clip`s, both `speed` and `duration`, a clip too long,
  a circle too small for it, a `bare` or an `attach` of a bone it does not have, a rig in a
  `skeleton`. `rig`, `clip`, `bare` and the names of its lines are not keywords; a script that
  defines one means its own.

The tools tell its bones and what its clip came to:
`Rig (line 1): quadruped, 0.9 high, 21 bones: hips, spine, chest, neck, head; thigh, shin, foot (front left, front right, back left, back right); tail (1, 2, 3, 4). walk x 4: 2.8 s, 2.02 forward, feet planted within 0.00025.`
`sceneInfoOf(model).skeletons[0].rig` has the same: `kind`, `height` and the `clip` (its `name`,
`repeat`, `duration`, `distance` and `around`).

The sample "Once Round the Apple Tree" has a cat, her kitten and a bird going round a tree, each
one `rig`. `scripts/measure-rigs.ts` draws every kind and clip in eight stills and measures it.

Not yet: turning as it walks, stairs and uneven ground, a hand that holds on while it walks (an
`ik` of the script's own holds a hand of a rig that stands or steps on the spot). One clip into
another, and turning on the spot, are a `dance` (below).

### Dancing to the music: `dance`

Not upstream's. In place of its `clip`, a `rig` takes a `dance`: moves one after another, each so
many beats long, on the beat of the script's `jingle`. Each move blends into the next, a foot
that is down stays where it came down, and a dance that ends where it began goes round without a
seam, with its music.

```
jingle {
    tempo 132
    marimba "C3 E3 G3 E3 | F3 A3 C4 A3 | G3 B3 D4 B3 | C4:4"
}
rig robot {
    dance {
        tap bars 1
        sidestep beats 4 left with wave right
        sidestep beats 4 right
        spin bars 1 left with nod
    }
}
```

| Move                | What it does                                                                                       | Options                        |
| ------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ |
| `step`              | Knees up on the spot, one foot a beat, each down where it was on the beat.                         | `left`/`right` (which leads)   |
| `tap`               | A brush forward to a tap of the toe on the off-beat, and back down on the beat: two sounds a beat. | `left`/`right`                 |
| `heel`              | A heel dug in ahead and out, toe up, and back; the hips swung the other way.                       | `left`/`right`                 |
| `kick`              | A kick forward every two beats, one leg and the other, over the foot that stays down.              | `left`/`right`                 |
| `sidestep`          | To the side, a step and a close every two beats, the arms opening; beats in 2s.                    | `left`/`right`, `stride` 0–1.4 |
| `spin`              | Round on the spot, a foot down every half beat, turning on its ball; arms drawn in, head spotting. | `left`/`right`, `turns` (1)    |
| `hold`              | Stands, its knees giving on each beat.                                                             |                                |
| `walk` `run` `jump` | A clip (above), two beats a cycle, forward from where the dance has got to.                        | `stride` 0–1.4                 |

- **Lengths** are `beats n` or `bars n` (a whole number either; `bars` are `meter` beats, 4 unless
  the dance says `meter 3`), one bar without either.
- **The beat** is the `jingle`'s: its `tempo`, and its `start` as the first beat, before which the
  rig stands still. Write the `jingle` above the rigs that dance to it (a jingle below one that
  danced at another beat is refused). A dance without a jingle is at 120 beats a minute, or its
  own `tempo`; a `tempo` of its own beside a jingle's other one is a warning. Notes and moves are
  counted from the same first beat in the same seconds, so the viewer's clock, which follows the
  sound while it plays (above), keeps them together.
- **Blends.** Over `blend` beats (half a beat unless the dance or a move says, 0 for a cut) about
  the line between two moves, every bone's turn is slerped from the one move's to the next's,
  and the body's place mixed likewise. A foot that is down in the same place in both stays
  locked; one that is down in two places (a walk into a tap) steps between them, lifted, and is
  never slid. The last move blends into the first, round the loop.
- **Overlays.** `with wave`, `with jazz` (jazz hands), `with clap`, `with point`, `with hips`
  (hands on the hips, elbows out, a bounce on the beat), `with cheer` (both arms up in a V,
  punched higher on each beat) and `with cheek` (a hand up by the cheek, for a wink and a peace
  sign in a close-up) turn an arm, or both (`left`, `right`, `both`; a wave, a point and a cheek
  are the right arm's unless told), over what the move does with the rest of the body: waving
  while it sidesteps. `with nod` adds a nod to the head's own turn. An overlay comes and goes
  with its move's blend, and keeps the dance's beat from one move to the next. Arms are the
  two-legged kinds'; `nod` is any kind's. A `sidestep`, `heel` or `kick` opens the arms out
  about level by itself; give it an overlay where a T is not wanted.
- **Feet** are the rig's `ik`s, as a clip's, locked while they are down and solved once, from
  the beginning of the dance to its end; the body is carried as low as the legs need and no lower.
  A spinning foot turns on its ball, which stays where it came down.
- **The loop.** A dance whose sidesteps come back and whose spins are whole turns ends where it
  began, and goes round without a jump. One that does not is told how far it ends from where it
  began, and jumps back as it loops. Rigs that dance together are given the same number of beats.
- **Costs and limits.** 300 seconds and 64 moves a dance; a spin turns half a turn a beat at most.
  Keys are 30 a second, and more where feet land and leave; the feet are worked out over the whole
  dance and count toward `MAX_IK_SOLVES`, as a clip's do.
- **What is refused** names the line: a move or an overlay that is not one of these, a `clip` and
  a `dance` both, `beats` and `bars` both, a length that is not a whole number, a sidestep of odd
  beats, a spin too quick, a walk not in its cycles, a `tap`, `heel` or `kick` on four legs, arms
  on a kind without them, a side on a move without one, a dance too long, a step the legs do not
  reach. `dance` and the words in it are not keywords; a script that defines `dance` means its own.

The tools tell what the dance came to:
`Rig (line 5): robot, 1.6 high, 17 bones: hips, spine, chest, neck, head; upper arm, forearm, hand, thigh, shin, foot (left, right). Dance at 132 beats a minute, 4 a bar: 4 bars (16 beats), 7.27 s: tap 4, sidestep 4 left with wave right, sidestep 4 right, spin 4 left with nod; it ends where it began, so it loops without a jump; feet planted within 0.0001.`
`sceneInfoOf(model).skeletons[0].rig.dance` has the same: `tempo`, `meter`, `start`, `beats`,
`duration`, the `moves` (each its `name`, `beats`, `at` in seconds, `side` and `gesture`), and
`drift` and `turned`, how far from where it began it ends.

The sample "Three Brass Cats Tap-Dance" has three clockwork cats tap-dancing to a jazz tune of
eight bars, each with moves of its own.

Not yet: a move of the script's own, an overlay over more than one move at once (give each move
the same `with`), a dance's moves on a quadruped's or a bird's wings, music that changes tempo.

### Hair and skirts that swing: `sway`

Not upstream's. `sway "name" { … }` in a `skeleton` or a `rig` makes the named bone and the line
of bones below it swing as the skeleton moves: a ponytail, a strand of a skirt, a ribbon, an
ear, a tail. Each joint is held where the bone above would carry it by a spring, flung on by how
fast it was going, pulled down by gravity, and kept out of balls and capsules that stand for the
body. Write no keys: it is worked out once, as the model is built, and kept as the bones' turns.

```
skeleton {
    duration 2
    bone "wand" {
        position 0 1 0
        motion orientation 0.15 * sin(pi * time)
        cylinder {
            position 0 0.3 0
            size 0.04 0.6 0.04
        }
        bone "ribbon 1" {
            position 0 0.6 0
            bone "ribbon 2" {
                position 0.15 0 0
                cube {
                    position -0.075 0 0
                    size 0.15 0.06 0.01
                    color 0.9 0.2 0.3
                }
                bone "ribbon 3" {
                    position 0.15 0 0
                    cube {
                        position -0.075 0 0
                        size 0.15 0.06 0.01
                        color 0.9 0.2 0.3
                    }
                    bone "ribbon 4" {
                        position 0.15 0 0
                        cube {
                            position -0.075 0 0
                            size 0.15 0.06 0.01
                            color 0.9 0.2 0.3
                        }
                    }
                }
            }
        }
    }
    sway "ribbon 1" {
        stiffness 200
        damping 8
        collide "wand" radius 0.04 to 0 0.45 0
    }
}
```

- **The line** is the named bone and the one bone in each below it, down to a bone with none,
  which is its tip: every bone of it but the tip is turned. Where a bone holds two, the `sway`
  is refused; give each line its own (a skirt is a line for each strand, written in a loop). A
  bone of the line is moved by its `sway` alone: no `key`, `motion` or `ik` of its own.
- **Lines**, each once: `stiffness` (40; 0 to 10000) is how hard each joint is pulled back to
  where the bone above would carry it, `damping` (4; 0 to 1000) how fast its swinging past that
  dies, `mass` (1; 0.01 to 100) what both are divided by, so a heavier line swings slower and
  longer; `gravity` (9.8 downward in the skeleton's axes, or `x y z`); `radius` (0) how thick
  the line is, kept out of what it collides with; `limit` (0.75; 0.01 to 0.95, in half-turns) the
  most a bone turns from its rest.
- **`collide "bone" radius r`** is a ball about that bone's joint, `position x y z` moves it in
  the bone's axes, and `to x y z` (in the same axes) or `to "other bone"` (to that one's joint)
  makes it a capsule. A head is a ball, a back or a thigh a capsule. A ball or capsule that the
  joint above a point is already in is passed over for it: start a thigh's capsule a little down
  the thigh (`position 0 -0.12 0 to "shin left"`) so that a skirt can ride over a kick. Up to 32
  a `sway`, in `for` loops if need be; the bones they are on may not swing themselves.
- **Hung on a rig.** An `attach` holds bones when the bone it names is written before it, as a
  rig's are: `attach "head" { bone "pony 1" { … } }` hangs a ponytail on a rig's head. Then the
  rig's own body follows the rig's bones alone. A `skinned` may cover the swinging bones as any
  others: a skirt of one mesh is skinned over its strands, with `bones` naming them.
- **Worked out** in fixed steps of 1/240 s at least, after the rig's dance, the clips and every
  `ik` are, through the model's whole motion as it repeats: it is warmed up loop after loop until
  every point comes back within 1/1000 of its line's length of where it was a loop before (60
  s of warm-up at most), and the next loop is kept. What little is left between that loop's end
  and its start is spread over it, so it goes round without a jump. Keys are 30 a second, as a
  dance's, at most 1024 a bone; a skeleton that does not move hangs for 6 s and keeps one pose. A seek, the
  player, a still and a file read the keys: the same at any frame rate and in any order. It
  feels its own skeleton's motion only: move a figure by its first bone, not by an `animate`
  around the skeleton (a warning says so).
- **Costs and limits.** A point moved a step is one unit of work, and one more for each ball or
  capsule it is kept out of: 24,000,000 a model. The warm-up is cut short to stay within it, and a
  motion whose one loop is more is refused.
- **Warnings:** a line that still swings differently from one loop to the next after its warm-up
  (more `damping` settles it), and one that stays in what it collides with by more than 1/20 of
  its length at a key, with when.
- **What is refused** names the line: a `sway` outside a skeleton, a name that is no bone, a
  bone with none below it or with two, a bone in two `sway`s or with motion of its own, a
  `collide` on a bone that swings or on no bone, values out of range, a line given twice.
  `sway` and `collide` are not keywords.

The tools tell what each came to:
`Skeleton (line 1): 5 bones, 4 with motion: wand (ribbon 1 (ribbon 2 (ribbon 3 (ribbon 4)))). Sway: "ribbon 1" to "ribbon 4" (3 turned, 1 collider), up to 20° from rest, settled in 3 warm-up loops.`
`sceneInfoOf(model).skeletons[0].sways` has the same: each one's `bones`, `colliders`, `keys`,
`warmup`, `settled`, `seam` (how far its loop's end was from its start before it was spread)
and `swing` (the most a bone turned, in radians).

The sample "A Twirl in a Ponytail and a Flared Skirt" has a dancer in a `rig` with a ponytail of
six bones on the head and a skirt of twelve strands skinned as one mesh, dancing to a tune of
eight bars: the skirt flares in the spins and rides over the kicks.

Not yet: cloth (strands do not hold to each other), a line that branches, collisions between two
lines, a line that swings with what carries the whole skeleton.

### Rigid bodies and rolling balls: `physics`

Not upstream's. In a `physics` block every `ball` falls, rolls, bounces and knocks into the others,
and into each `box`, which stays fixed unless given a positive `mass`. The motion is worked out **once, while the model is
built**; what comes out is keys, so a seek, a playback, `time` and the animated GLB and USDZ read
it as they read an `animate`.

```
physics {
    start 0                     // optional, seconds on the model clock
    duration 4                  // simulated seconds, required
    gravity 9.8                 // how much downward (9.8), or x y z
    friction 0.5                // of every body that names none (0.5), 0 to 10
    restitution 0.7             // likewise (0.5): 0 does not bounce, 1 loses nothing
    box {
        name "floor"
        position 0 -0.1 0
        size 6 0.2 3            // full widths, as a cube's
        color 0.5 0.35 0.2
    }
    box {
        position -1.5 1 0
        orientation 0.1         // a positive roll goes down toward +x
        size 2 0.1 1
    }
    ball {
        name "red"
        radius 0.2              // 0.5 without the line
        position -2.2 2 0
        velocity 0.5 0 0        // units a second, at the start
        restitution 0.9
        color 1 0.2 0.2
    }
}
```

- **Timing.** With `start 25` and `duration 10`, bodies are visible and held in their initial
  poses until 25 s, move until 35 s, then hold their final poses. Impacts and sounds use model
  time. The default start is 0. Start must be nonnegative and the run must end by 300 s.
  Only simulated seconds count toward the work budget.
- **What is drawn.** A body is drawn as what its block builds, about its own centre, and a ball
  carries that as it rolls. With no shape in it, it is drawn as the ball or the box it is. What is
  hit is always the ball or the box, whatever is drawn. Other shapes in the block are scenery:
  nothing hits them.
- **Where bodies may be.** In loops, conditions, `group`s and the script's own blocks, moved and
  turned by them. The whole `physics` may be moved, turned and scaled. Refused, with the line: a
  second `physics`, one inside an `animate`, a body inside an `animate`, another body, a scale, or a
  block that makes one shape of what it holds, and a ball that starts inside something.
- **Rigid bodies.** Give a box `mass` (0.001 to 10000) to enable cannon-es for the entire
  block. Moving boxes accept initial `velocity x y z` and `angularvelocity x y z` (right-handed
  radians per second in the enclosing frame). Balls have unit density, so a ball of radius r
  has mass 4πr³/3. Start moving bodies clear of each other. Contacts are discrete at 240 Hz,
  baked at 60 Hz. Very fast objects can cross thin walls between steps. Box impacts also
  trigger `sound`. For compatibility the first participant in an impact is still called
  `ball`. Check its `kind` for box collisions.

These dominoes start upright. Only the first receives an initial push and spin.

```
physics {
 duration 4
 friction 0.01
 restitution 0.3
 box {
 friction 0.55
 position 1 -0.05 0
 size 5 0.1 2
 }
 for i in 0 to 15 {
 box {
 name "tile" i
 mass 1
 position (i * 0.145) 0.226 0
 size 0.04 0.452 0.21
 velocity ((i = 0) * 1.5) 0 0
 angularvelocity 0 0 ((i = 0) * -7)
 }
 }
}
```

With only balls and fixed boxes, the original continuous solver applies.

- **Two that meet** use the geometric mean of their `friction`, and of their `restitution`. Balls
  are solid and all as dense, so one twice the radius is eight times the weight. Nothing slows a
  ball that rolls on the level, and there is no air.
- **The same every time.** It goes in steps of 1/240 s from the start of the run, in the order the bodies are
  written, with no clock and no random number, and a step uses only arithmetic and `Math.sqrt`,
  which engines round alike. So the server, the page and a file have one run. Within a step a ball
  stops at the first thing it meets, so it goes through no box, however thin.
- **Quiet at rest.** A meeting slower than gravity adds in three steps (0.12 at 9.8) does not bounce
  and is no impact, so a ball comes to rest, and one that rolls over a seam makes no noise.
- **Limits.** 300 s, 32 balls, 64 boxes, and 12,000,000 pairs of bodies looked at
  (`MAX_PHYSICS_WORK`: steps × balls × what each may meet), known and refused before the first
  step. The work, not the seconds, is what is limited (it was not raised with them), so a long run
  takes fewer bodies: 32 balls and 64 boxes are refused for 30 s already. Collisions within a step
  count too, and a run that takes more than twice that is stopped.
  Every number is checked to be finite and within reach.
- A ball that falls away from everything is a warning, since the view is fitted to the whole motion.
- `physics`, `ball` and `box` are not keywords: a script's own block, function or value of the name
  keeps its meaning.

**The impacts** are data, for what is to happen when a ball strikes something. A body with a `sound`
plays them ("Impacts that sound", below).

```ts
const { physics } = sceneInfoOf(model); // absent without a `physics`
for (const { time, speed, ball, other } of physics.impacts)
  // ball and other: { kind: "ball" | "box", index, name?, line? }
  console.log(`${time} s: ${ball.name} on ${other.name} at ${speed}`);
```

`speed` is how fast the two came together along the line they push each other on, just before. Two
bodies make one impact at one moment. The first 1024 are kept (`MAX_PHYSICS_IMPACTS`); the rest
are counted in `dropped`, with a warning. The tools' answers list the first 16.

The keys are 60 a second and one at each kept impact, so the corner of a bounce is not cut; between
two a ball goes evenly, and turns the shorter way. One that turns more than half a turn between two
keys (188 radians a second) is drawn turning the other way. The sample "Marble Run" is five marbles,
three ramps and a stair of chime bars; `scripts/verify-playback.ts` plays it in both viewers and
holds the marbles of a download from the page to where Node has them.

The solver handles balls and boxes. Objects moved by `animate` stay outside the simulation.

### Cueing effects from impacts and driving boxes

See [the swinging bar](examples/effects/impacts.shape). After the physics block,
`define hit impactTime("ball" "bar")` makes `hit` an absolute time including
`physics.start`. Use `burst hit` in a particle block, `key hit intensity 1`
in a light, or `key (hit + 0.1) size 1` in an animation. Give both bodies
distinct unique names. Either order works. A third argument selects the hit
(starting at 1). `impactSpeed` uses the same arguments. Use `position impactPosition("ball" "bar")` for the contact point in physics-local coordinates. The continuous solver takes the point on the sphere. The fixed-step solver uses the midpoint of the two contact anchors for the strongest recorded contact of that pair in that step. A missing occurrence
is an error. `impactCount("ball" "bar")` counts the recorded hits, possibly zero.
The queries use the same capped impact list as sound, so seeking never fires
a callback twice.

Inside a moving box with mass, choose one fixed support. Each field goes on its own line.

- `hinge 0 0 1` turns around a local axis through the box centre.
  `pivot 0 0.5 0` moves the pivot in the box's own coordinates. That point stays
  fixed in simulation space. Optional `motor 2` drives the hinge at a target of
  2 radians per second (signed, magnitude at most 60).
- `anchor 0 2 0` fixes the anchor at an offset in the box's initial local frame.
  `spring 40 4 1` connects it to the centre with stiffness 40, damping 4 and
  rest length 1. Stiffness must be positive and at most 14400 times the mass.
  Damping ranges from zero to 120 times the mass. Rest length is nonnegative.

### Impacts that sound: `sound`

Not upstream's. A `box` or a `ball` of a `physics` with a `sound` line plays a note each time it is
struck, so a model is an instrument: what is written is the bars, and when they sound follows from
where they are, the gravity and the bounce.

```
define notes "C5" "E5" "G5"
jingle {                                // optional: written music beside it
    reverb "hall"
    vibraphone "C3+G3:4" 0.3
}
physics {
    duration 3
    restitution 0.3
    for i in 0 to 2 {
        box {
            name "bar " (i + 1)
            position i 0 0
            size 0.8 0.1 0.5
            sound glockenspiel notes[i] 0.8   // an instrument, a note, how loud
        }
        ball {
            radius 0.15
            position i (1.5 + i) 0
        }
    }
}
```

- **The line** is one of a `jingle`'s instruments, a note or a chord (`"C5"`, `"C4+E4"`, with no
  length) and how loud the fastest impact is, above 0 and up to 1 (0.8). A body has one; where two
  that meet both have one, both sound. A body without one is silent, as a floor or a rail should be.
- **When.** A note begins at its impact's own time, the one `physics.impacts` has, to the last bit.
  Nothing is detected while the model plays: the notes are made with the model and are part of the
  one score a `jingle` is, so everything below about the sound button, the clock, a seek, a pause
  and another round is as for written music.
- **How loud.** In proportion to the speed of the impact: the fastest that sounds is as loud as its
  line says, and one half as fast is half as loud.
- **What makes no note.** A ball that rolls or rests, since that is no impact; one slower than a
  twentieth of the fastest; the slower of two on one body within 0.05 s; and one in the motion's
  last 0.05 s.
- **With a `jingle`** both play together. One with only a `reverb` (or nothing) is allowed here, and
  sets how the impacts sound; without a `jingle` the reverb is `"room"`.
- **Limits** are the `jingle`'s, for both together: 300 s, 6 lines (each instrument that impacts play
  is one), 3200 notes and 2400 s of holding (an impact's note is held 0.5 s). What is written comes
  first. Where there are too many impacts the fastest are kept, the earlier of two alike, and a
  warning says how many are silent; an instrument with no line left is named in one. The same script
  always keeps the same notes.

`sceneInfoOf(model).physics.music` has the notes (`time`, `body`, `instrument`, `pitch`, `volume`),
how many strikes were too quiet and how many were over a limit; the tools' answers list the first 16
notes. `sceneInfoOf(model).jingle` is the whole score, for `./sound`.

The sample **"Marble Run"** is such an instrument. Its stair is eight vibraphone bars, C4 D4 E4 G4 A4
C5 D5 E5 from the longest, and each of five marbles plays up them, a step about every quarter of a
second, so that they overlap as a round does: a scale with no F or B sounds well wherever they meet.
Soft chords are written in a `jingle`. To play with it, add `gravity 12` under its `duration` (the
first bar sounds at 6.7 s where it was 7.4), or change the 2.2 in `height` to move the stair.

`scripts/verify-jingle.ts` holds both viewers to it in Chrome: the model stood within 6 ms of the
time Node has the ball land at as its note sounded, from the start, a round later, and after a seek
and a pause.

### Music: `jingle`

Not upstream's. One `jingle` block at the script's root is music for a model that moves: it
begins with the motion, goes round with it, and both viewers play it in time with the model.

```
define beat 0.5
jingle {
    tempo 60 / beat                         // beats a minute, 20 to 400 (120)
    start 1                                 // the first beat, in seconds of the motion (0)
    reverb "room"                           // or "none", "hall"
    musicbox "C5 E5 G5 E5 | F5:2 D5:2"      // an instrument and its melody
    vibraphone "C4+G4:4 | B3+G4:4" 0.4      // another with it, quieter (0.8)
}
animate {
    key 0 orientation 0
    key 1 + 8 * beat orientation 0 2
    cube
}
```

- **A melody** is notes one after another: a letter and an octave (`C5`, `F#4`, `Bb3`) for one
  beat, `C5:2` for two, `C5:0.5` for half. `C4+E4+G4` is a chord, `-` a rest; `|` is only for
  the reader. Instruments: `musicbox`, `glockenspiel`, `vibraphone`, `marimba`, `xylophone`,
  `electricpiano`, `organ`, `ukulele`, all synthesized: a score names no file or address.
- **Silent until asked.** The viewer shows a sound button for such a model. Nothing sounds, and no
  audio is set up, until the user presses it; pressed again it mutes, and the model plays on.
  Another model starts silent. A model with neither a `jingle` nor an impact that sounds has no
  button.
- **The sound is the clock.** While it sounds, the model's time is read from the audio being
  heard (the device's reported delay allowed for), so a seek, a pause and any number of rounds
  stay together. Muted, or in a hidden page, the model goes by the viewer's frames as ever.
- **Limits**, checked as the script is read and before anything is rendered: a motion of 300 s, 6
  lines, 3200 notes (each of a chord counted), 8 s a note, 2400 s of notes together, 32,000
  characters a line, and every note ending within the motion. Past one, or with a melody that
  cannot be read, the script is refused with the line to correct. A `jingle` on a model that does
  not move is a warning.
- **No part of the model.** The geometry, the report's size and every download are as without it:
  GLB, USDZ and STL files carry no sound.
- **What it costs.** The score is data ([JingleScript](https://www.npmjs.com/package/jinglescript)
  1.8.0's) and is rendered in the page, once, at the first press. That holds the page up: about
  1 s for the sample "Dancer in a Music Box" in Chrome, and 2 to 4 s for 160 notes over 30 s,
  measured in Node. It grows with the notes and the seconds: one local Chrome run took about 32 s
  to prepare 3200 music box notes over 300 s. Timing varies by device and instrument.

```ts
import { createModelSound } from "@gui-chat-plugin/shapescript/sound";

const sound = createModelSound({ onChange: () => showSound(sound.state) });
sound.attach(playback, sceneInfoOf(model).jingle); // again for each model
button.onclick = () =>
  sound.state === "on" ? sound.turnOff() : void sound.turnOn(); // from a press
sound.dispose(); // gives the audio device back
```

`scripts/verify-jingle.ts` holds both built viewers to this in the installed Google Chrome, reading
the page's own audio graph: in its runs the model stood within 6 ms of a note's time as the note
sounded, from the start, a round later, and after a seek, a pause, a hidden page and a mute.

### A camera and lights that move: `key`, `target`, `cut`

Not upstream's. The script's own [`camera`](#the-scripts-own-camera) and
[`light`s](#the-scripts-own-lights) take `key` lines, as an `animate` does: where the camera
stands, what it looks at and how wide it sees, and what colour, how bright and where each light
is, at a time of the model's own motion. A `target` follows a part of the model by name as it
moves. So a dance is filmed in shots, cut on the bar, with follow-spots on the dancers.

```
rig humanoid {
    name "lead"
    clip walk around 2 duration 12
}
camera {
    fov 0.25
    ease curve
    key 0 position 0 1.8 7 target "lead"
    key 4 position 5 2.5 3
    key 8 position 0 3 -6
    key 8 cut position 0 1.6 0 target "lead/head" fov 0.12
    key 12 position 0 1.6 0
}
light { color 0.2 }
light {
    position 0 6 0
    target "lead"
    spread 0.12
    color 1 0.4 0.7 1.5
    key bar 2 color 0.4 0.8 1 2
    key bar 4 cut intensity 0.4
}
cylinder {
    position 0 -0.05 0
    size 6 0.1 6
}
```

- **A key** is `key t` and one or more words, each once, with its values: a camera's `position`,
  `orientation`, `target` and `fov`; a light's `color` (its alpha the brightness, as in a line),
  `intensity` (the brightness alone, in place of the alpha), `position`, `orientation`, `target`,
  `spread` and `penumbra`. Each value is what the block's own line of the word takes. Keys are in
  the order of their times.
- **Time** is seconds from the start of the motion, or `beat n` or `bar n` counted from the
  `jingle`'s first beat at its tempo (from 0: `bar 2` is two bars in; a bar is 4 beats,
  `STAGE_BAR_BEATS`, a `dance`'s own). Without a jingle, 120 beats a minute from 0 s.
- **Between keys** each word goes on its own from the key before that names it to the next, and
  holds its first key's value before it and its last's after it. The block's `ease`: `linear`
  (the default), `smooth` (out of each key and into the next), `hold`, or `curve`, a smooth path
  through every key with no corner at one (a camera that flies round). A direction is the mix of
  the two, made a unit again.
- **A cut**: `key t cut …` is jumped to. What was in force holds until its time, and a cut may be
  at the same time as the key before it (two keys, the end of a shot and the start of the next).
  A curve does not reach across a cut.
- **The block's own lines** are its values at 0 s: a camera with `fov 0.3` and `key 4 fov 0.1`
  zooms from the one to the other. Where a word has a key at 0 s, its line is not used, and a
  warning says so.
- **`target "name"`** is looked at (a camera; it takes the place of an `orientation`, which is
  then reported unused), or aimed at (a light, from its `position`: a light with a target is a
  spotlight). It follows what the model has of that name wherever the motion takes it: a shape,
  an `animate`, a `skeleton` or a `rig` with `name "lead"` (a line those three now take, as a
  shape always has; a skeleton or a rig is followed by its first bone, a rig's hips), or a bone
  in one, as `"lead/head"`. `target x y z` is a point. Between a key of one dancer and a key of
  another the camera pans from where the one is to where the other is. A name the model does not
  have is reported and not followed.
- **The timeline is the model's.** The keys play with its motion (a rig's `dance` or `clip`, an
  `animate`, a `physics`) and go round with it: end where you began, or cut back to the first
  shot. A key after the motion's end is reported, and on a model that does not move the camera
  and the lights stand as at 0 s, with a warning. Where each is at a time is a function of that
  time alone and of where the model then stands, so play, pause, a seek, a drag of the time and
  a loop give the same view at the same time however it was reached.
- **Kinds.** A light's kind is said by all its lines and keys together (a `position` in any of
  them, and an `orientation` or a `target`), and stays that one kind. A `target` without a
  `position`, and a `spread` or `penumbra` on a light that is no spotlight, are reported unused.
- **What is not read**, as for any camera and light, skips that block with a warning that says
  why, and never stops the script: keys out of order (two at a time but for a cut), a key with no
  time or no word, a word twice in a key, a value its word does not take (a key's `fov` of 0 or
  less too), an `ease` that is none of the four, more than 1,024 keys (`MAX_STAGE_KEYS`). `key`,
  `cut`, `target` and `intensity` are not keywords: a script that defines `key` reads its camera
  as before.

**In the viewers** (the View and the MCP view, by one module each). The camera goes where the
script has it at the playback's time, frame by frame, while nobody has moved it: the user's
turn, pan or zoom takes it, and it stays theirs through the playback; **Reset** gives it back to
the script, where the script has it at that moment. A host's viewpoint is looked from in its
place, as before. The angle of view is the camera's `fov` at the time. The lights change with
the time under the default lights; the studio's put them out, as any script light. Nothing is
built again for a frame: a light's colour, brightness, place and aim, and the camera's place,
target and angle, are set.

**Everywhere else** the camera and the lights are as at 0 s, as the model is: the View's report,
the thumbnails and every export. A viewer still of `renderShapeScript` at a `time` is seen from
the camera and lit by the lights as they are then. The camera and the lights are never part of
the model: its size and the GLB, USDZ and STL files are the same with them as without.

The tools tell what moves:
`Stage: the camera moves: 5 keys to 12 s (1 cut), curve, following "lead", "lead/head". 1 light moves: a spot light, 2 keys to 8 s (1 cut), linear, following "lead".`

```ts
const camera = cameraAt(sceneInfoOf(model).camera, 3.5); // where it is at 3.5 s
const light = lightAt(sceneInfoOf(model).lights[0], 3.5); // as the model stands then
view.setTime(playback.time); // createViewerCamera: goes there, while the script's
lighting.setTime(playback.time); // createViewerLighting: the lights with keys
```

The sample "A Duet in Four Shots" films a dancer and her partner in four shots on the bar lines
of an original tune: a wide view that flies in, a close-up of the lead's spin, a low shot that
pans from the partner to her, and a crane that comes down to the opening view; a follow-spot on
each changes colour, and a third sweeps the curtain.

Not yet: a roll, an orthographic camera, shadows from the lights, a `meter` other than 4 for
`bar`, and keys on a light's or camera's own clock apart from the model's. (A camera that goes
with a dancer, `follow`, is in the next section.)

### A moving group of models with `swarm`

Mulmo3D 8.31.0 adds up to four top-level swarms. Give it a static model facing along +X, with +Y up.
Here the same block supplies all 80 bodies. The box sets the **starting** positions. Its walls
do not confine the group.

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

The three Boids weights control different responses. `separation 4` pushes close neighbors
apart within `spacing .35`. `alignment 1.2` brings velocities closer together and `cohesion .8`
steers toward the local center. Set `perception 1.2` to change how far each member looks.
Spacing cannot exceed perception. These example values are the defaults. Separation does
not guarantee collision avoidance.

Use `tail "tail"` to swing a named shape about its local Y axis. Put the shape’s origin at
the joint. For a named block call, place its joint at the model origin and offset the body. The phase depends on elapsed time and distance traveled. Without this line the
whole model turns with its velocity. See [a school of 500 fish](demos831/shoal.shape).

The simulation advances in 1/60 s steps. Seeking uses saved states and may take longer
the first time. With the same seed and inputs on the same engine, the motion at a given
time is independent of playback frame rate. Start small when adjusting a dense group.
The first version supports up to 500 members in total and 20 seconds per swarm. Boids is built in. Custom
behavior parts, obstacles and externally controlled paths are outside this version.

### Formations, a camera that follows, and particles: `formation`, `follow`, `particles`

Not upstream's. A `formation` says where each dancing `rig` stands on the stage at a time, and
the dancers step from mark to mark on the beat, a foot held where it comes down. A camera may
`follow` a dancer, or the middle of several, and look at the middle of several. `particles`
throw seeded confetti and stars at a time of the music.

```
jingle {
    tempo 120
    marimba "C4 E4 G4 C5 | G4 E4 C4 G3 | C4 E4 G4 C5 | C5:4"
}
formation {
    face path
    at bar 0 "a" -1 0 0
    at bar 1 "a" -1 0 0
    at bar 2 "a" 1 0 0.7
    at bar 4 "a" -1 0 0
    at bar 0 "b" 1 0 0
    at bar 1 "b" 1 0 0
    at bar 2 "b" -1 0 -0.7
    at bar 4 "b" 1 0 0
}
rig humanoid {
    name "a"
    dance { step bars 4 with clap }
}
rig robot {
    name "b"
    dance { step bars 4 }
}
camera {
    follow "a" "b"
    position 0 1.6 6
    target "a" "b"
    key 0 fov 0.25
    key bar 2 fov 0.18
    key bar 4 fov 0.25
}
particles confetti {
    seed 7
    burst bar 3
}
cylinder {
    position 0 -0.05 0
    size 5 0.1 5
}
```

- **A mark** is `at t "name" x y z`, in seconds or `beat n` / `bar n` as a key's time, where the
  `rig` of that `name` stands then, in the space the rig is written in (its block's). A dancer
  stands on its first mark until its time and on its last after it, and goes in a straight line
  from one mark to the next: it gathers speed over a beat, goes at one speed, and slows over a
  beat to stand on the mark at its time. Two marks at one place are a wait.
- **Its feet**: it steps as it goes, a step a beat (two a beat if a step would be long), each
  foot put down under the body and held there by the rig's foot `ik` until it lifts: no foot
  slides on the floor, whatever the dance does above the feet. A step longer than 1.6 legs even
  at two a beat (`MAX_TRAVEL_STEP`) stops the script with what to change: more beats, or a nearer
  mark.
- **`face front`** (the default) keeps the dancer facing as its rig is turned; **`face path`**
  turns it to the way it goes, smoothly, and back on the mark. `face` is a line of the block, or
  the end of one mark's line (`at bar 2 "a" 1 0 0 face front`), for the way to that mark.
- **What it is for**: a `rig` with a `dance` and a `name`, below the `formation` and in no
  `position` of its own (its first mark is its place). The formation is one block at the root of
  the script, of 64 marks a dancer and 32 dancers at most. A mark at another height than the
  first, one not after the one before, or one after the dance ends stops the script; a name no
  rig below has, two dancers whose bodies come within each other's reach (the closest moment is
  said), and a dancer that does not end where it began (it jumps back as the motion loops) are
  warnings.
- **`follow "name"`** in a `camera` (a line, or a key's word) puts the camera at its `position`
  _from_ that thing: from where a skeleton or a rig stands on the floor (its formation's path,
  without the bounce of its dance), or from a part's place. `follow "a" "b" "c"` and
  `target "a" "b" "c"` go with the middle of several names (8 at most). A `follow` without a
  `position` is reported unused.
- **`particles confetti { … }` and `particles stars { … }`**, at the root of the script, up to
  64 blocks across all particle kinds: `burst t` (one line a burst, 64 at most; `burst 0` if none), `count` pieces a burst,
  `seed`, `position` and `area` (the box they start in), `velocity` and `speed` (how fast, in a
  seeded direction about it), `gravity`, `wind`, `drag` (0.1 to 20), `spin`, `life` (seconds),
  `scale`, `floor` (the height confetti lands flat on; stars have none) and `color` lines (one a
  colour, picked from by the seed). What is not said is the kind's (`PARTICLE_DEFAULTS`). The
  model's particles are 4,096 at most together (`count` × bursts, `MAX_PARTICLES`).
- **The same every time**: a piece's place is a formula of its seed and its age, not stepped, so
  a time gives the same particles whatever was seen before, and a burst near the end goes on at
  the start as the motion loops, without a seam. A model whose only motion is particles plays for
  its last burst and life.

**Luminous particles and trails.** Use an explicit camera and a dark background.
Each block below draws a single GPU point cloud. Use one field per line.

```shapescript
background #000105
camera {
 position 0 2 6
 target 0 0 0
 fov 0.25
}
animate {
 name "comet"
 duration 12
 motion position 2 * cos(time * pi / 3) sin(time * pi / 3) 0
 sphere { size 0.1 }
}
particles trail {
 follow "comet"
 rate 300
 life 2
 scale 0.05
 speed 0.1
 color #88DDFF
 fade 1
}
particles glow {
 count 20000
 emitter disk
 radius 2
 vortex 0.8
 attraction 0.1
 life 12
 scale 0.02
 color #5588FF
 color #FF88CC
}
```

- Use `count` per burst (default burst at zero) or `rate` per second. A trail
  requires `follow "name"` and defaults to 120 per second. It samples the named
  object's origin along its animate tracks at each birth. Continuous emission
  starts afresh on each loop. The combined budget is 131,072 luminous points,
  counting each burst or rounding rate × lifetime up per block. Each block
  that samples a named object's position with `follow` is limited to 32,768.
- Use `area X Y Z` for a box, `emitter disk` in XZ or `emitter sphere` with
  `radius`. Alternatively, `surface "name"` samples a mesh or group by triangle
  area in its initial pose (up to 500,000 triangles). It does not track deformation.
- `scale` sets diameter. `blend additive` is the default, or use `blend normal`.
  `fade` is the fraction of life spent fading out (default 1 for continuous
  emission and 0 for bursts). `vortex` rotates offsets about Y in radians per
  second. `attraction` contracts offsets exponentially per second, with negative
  values expanding them. These are visual effects without particle collisions.
- Glow bursts accept `bakedShadow -1 1 .4 1.2`. Give the direction toward
  the light and strength from 0 (disabled) to 64. Each burst projects its
  initial samples onto a grid of up to 128 × 128 cells and attenuates tint
  behind nearer particles. Equal-depth particles do not shade each other.
  This works best for dense sphere, area and surface emitters. Shadows
  follow individual particles through subsequent motion. They do not update
  after deformation, follow scene lights or affect nearby geometry.
  Continuous rate emitters and trails are unsupported. See
  [ShadowPearl](examples/vfx/ShadowPearl.shape).
- In 8.102+, [ShapeDrift](examples/vfx/ShapeDrift.shape) uses `surface "pearl"` and
  `morphSurface "orbit" (.5-.5*cos(time*pi/3))` on separate lines in `particles glow`.
  The weight clamps to 0–1. Samples are paired by spatial rank in the initial poses.
  Both meshes stay in the scene. The match is approximate and does not track later
  deformation. Choose either `morphSurface` or `morph`.
- [AmberOrbit](examples/vfx/AmberOrbit.shape) adds `morphShadow -1 1 .45 .52` to glow bursts with `morphSurface` (8.104+). Use the direction and strength ranges of `bakedShadow`. Choose one shadow mode. By default this stores four gains per particle at weights 0, ⅓, ⅔ and 1, then interpolates linearly. In 8.105+, append an integer 2–8 to change the number of evenly spaced projections. The extra attributes use 16 bytes per particle for 2–4 samples and 32 for 5–8. More samples increase build time. The estimate assumes synchronized morph weights and ignores additional motion, forces and scene lights.
- [ContactFlare](examples/vfx/ContactFlare.shape) uses `onImpact "gold0" "blue0"` inside an effect instance (8.104+). This sets both position and start from recorded physics. Supply `duration` on another line and omit explicit position and start. Either body order works. Append a positive occurrence number to select a later hit (default 1).
- In a compound effect definition, wrap emitters, local lights, volumes or
  primitives in `phase OFFSET DURATION { … }` to give them a local clock in
  seconds (8.102+). Use numeric literals. Phases may overlap, must fit inside
  any specified instance duration and cannot nest. Each phase includes its
  start and excludes its end. See [Afterglow](examples/vfx/Afterglow.shape).
- For glow or trail, `morph (.5+.5*cos(time)) sin(i) cos(i) 0` blends
  from the sampled offset plus `motion position` to an emitter-local XYZ
  target. Weight is clamped to 0..1. The four expressions share a budget
  of 512 nodes and the same scalar operations as motion. Velocity, gravity
  and fields still act on the blended result. See [OrbitMorph](examples/vfx/OrbitMorph.shape).
- `curlFlow .89 5.5 1.8` adds a seeded, divergence-free field evaluated at
  the moving point before noise. Supply amplitude (0..100), spatial frequency
  (positive, up to 1000) and phase speed (−100..100). The displacement ramps
  with age/(1+age). It uses no previous frame or numerical integration.
  See [CurlStream](examples/vfx/CurlStream.shape).
- `forceField3D X Y Z radius pull spin` attracts particles toward a fixed point along all three axes. Use positive pull to draw inward and negative to push outward. Spin is in radians per second about Y. Like `forceField`, the warp is analytic, strongest at the centre, fades to zero at the radius and follows compound instance offsets. Use one of the two fields per block. Either overrides the other in a particle preset. Confetti limits its vertical offset near the floor and preserves the original landing time. This is a visual warp with deterministic seeking, not a simulation of collisions.
- `forceField 1 0 0 4 .7 2` adds a localized horizontal whirl to any particle
  kind after other motion. Supply a fixed world centre X Y Z (each ±10000),
  sphere radius (.001 to 10000), pull (±100 per second, negative repels)
  and spin (±1000 rad/s about Y, positive turns +X toward +Z). At distance
  d inside radius R, weight w = (1 − d²/R²)². At particle age t rotate by
  spin × t × w and multiply horizontal offsets by 1 − w × q/(1 + |q|),
  where q = pull × t. Outside the sphere nothing changes. This visual warp
  needs no history, preserves height and stops at landing. Use one per block.
- For glow and trail, `scale 0.01 0.06` varies the diameter between the two
  bounds (0.001 to 100). `brightness 0.1 2` varies the multiplier on the linear
  colour (0 to 64). One number fixes either field. The seed makes the ranges
  repeatable and changing them preserves the particle positions.
- `noise 0.15 2 0.3` adds a smooth 3D displacement field before vortex and
  attraction. The numbers are amplitude per axis (0 to 100), spatial frequency
  (positive up to 1000, default 1), and drift in cells per second (−100 to 100,
  default 0). Nearby particles move together. Noise uses absolute time.
- A single line such as `motion position cos(i) * 0.5 sin(time + i) * 0.2 age * 0.1`
  adds an offset to each point. Use zero-based slot index `i`, `time` and `age` in
  seconds, `pi`, numbers, arithmetic, sin, cos, sqrt, abs, floor, ceil, exp, min,
  max and pow. Each block allows 512 syntax nodes across all three expressions.

**HDR and bloom.** Add one optional root block. It applies to the whole frame,
including glowing surfaces, lights reflected by solid objects and particles.

```shapescript
postprocess {
 tone aces
 exposure 0.85
 bloom 0.5
 threshold 0.8
 radius 0.45
}
```

The viewer accumulates linear light in a half-float buffer. Above `threshold`
(peak colour channel from 0 to 64, default 0.8), highlights spread into
neighbouring pixels. `bloom` controls strength (0 to 5, default 0) and `radius`
weights the blur from narrow to wide (0 to 1, default 0.5). The combined light
is mapped to display colours with `exposure` (0.01 to 16, default 1) and
`tone` (`aces` by default, or `reinhard` or `linear`). Start with a dark
background. Lower brightness for densely overlapping particles. This block
requires WebGL floating-point colour buffer support and adds rendering passes.
Omit it to keep the standard renderer.

**Focus and atmosphere.** See [the waterside scene](examples/effects/garden.shape).
In the same `postprocess` block, `focus 7` sets axial camera distance and
`aperture 12` sets maximum blur radius in pixels (0–32). Optional
`rackFocus 1 3 9` smoothly shifts focus from 7 to 9 between seconds 1 and 3
of the existing animation. Depth blur uses the visible depth buffer, so
transparent layers can share the focus of objects behind them.

**Focus by name** (8.27.0). `focus "hero"` sets the lens by a named object in place of a typed
distance, and follows it as it or the camera moves; `rackFocus 1 3 "rival"` racks to another
name between seconds 1 and 3. Either end of a rack may be a name or a distance (`focus 4` with
`rackFocus 1 3 "rival"`, `focus "hero"` with `rackFocus 1 3 9`).

```shapescript
postprocess {
 focus "near orb"
 rackFocus 1.1 2.9 "far orb"
 aperture 14
}
```

The distance in focus is the object's depth in front of the camera, along where it looks: the
plane a typed `focus` sets, not the length of the line to the object, so a subject off to one
side is as sharp as one in the middle at the same depth. It is read from the object's own origin
as the model is posed at that time, and during a rack each end is where its object is then. A
name is found as a camera's `target` finds one: a shape, a group or an `animate` with that
`name`, or one inside another (`"lead/head"`); a skeleton or a rig is followed by its first bone.
A name nothing in the model has is an error that gives the `postprocess` block's line.
`aperture` needs a `focus`, and a named one will do. A typed `focus` and `rackFocus` are read as
before. `inspect` and `analyze-motion` say what the lens is set by (see "A motion looked over").
Start with aperture 2–5 for fine detail. Blur samples use matched colour and
depth texels to keep sharp edges from bleeding into the background.
`fog 0.03` applies exponential squared fog to fog-aware materials, with
`fogColor 0.12 0.22 0.38` in linear RGB. `rays 1` (0–5) scatters visible
highlights above threshold near `rayOrigin 0.72 0.88`, normalized from bottom left.
These shafts are a screen-space effect. The origin stays fixed when the camera moves.

**Film grade.** Four more fields in the same `postprocess` block finish the
frame after the bloom and the focus above.

```shapescript
postprocess {
 look cinematic
 bloom 0.4
 grain 0.2
}
```

- `waterFog .145 0` (8.102+) applies [underwater fog](examples/vfx/BlueDepth.shape)
  along the portion of the camera ray below a horizontal plane. Give density
  (0–100) and the world Y of the waterline. Set `fogColor` to change its tint.
  Transparent objects use the depth buffer approximation. This attenuation
  stacks with surface absorption and does not follow waves.
- `painterly .85` (0 to 1, default 0, 8.101+) mixes in [canvas strokes](examples/vfx/BrushHarbor.shape). The pattern stays fixed in screen space while the camera moves. Both renderers take five extra samples per pixel when enabled.
- `vignette 0.4` (0 to 1, default 0) darkens the scene light toward the corners,
  before tone mapping.
- `contrast 1.2` (0 to 2, default 1) steepens or flattens the tone-mapped picture
  about middle grey. Black stays black.
- `saturation 0.8` (0 to 2, default 1) scales colourfulness. 0 is monochrome.
- `grain 0.2` (0 to 1, default 0) adds monochrome film grain, weaker in
  highlights and absent where a transparent canvas is empty. The pattern is a
  hash of the pixel and of the animation time in 24ths of a second. No clock
  and no random number is read, so a frame rendered twice at one size is the
  same frame, a paused model holds its grain, and a model that does not move
  has one pattern.
- `look` names a starting point: `neutral` (nothing), `cinematic`, `noir`,
  `vintage`, `dream` or `vivid`. A look only sets the fields below. Any of them
  written in the block replaces the look's value, wherever the line is.

| look        | bloom | threshold | radius | contrast | saturation | vignette | grain |
| ----------- | ----- | --------- | ------ | -------- | ---------- | -------- | ----- |
| `cinematic` | 0.25  |           |        | 1.12     | 0.9        | 0.35     | 0.12  |
| `noir`      |       |           |        | 1.35     | 0          | 0.55     | 0.3   |
| `vintage`   | 0.2   |           | 0.7    | 0.9      | 0.7        | 0.45     | 0.4   |
| `dream`     | 0.8   | 0.6       | 0.8    | 0.9      | 1.1        | 0.2      |       |
| `vivid`     |       |           |        | 1.1      | 1.35       |          |       |

A field left at its default (`grain 0`, `vignette 0`, `contrast 1`,
`saturation 1`, `look neutral`) compiles nothing into the output pass: the block
draws exactly as it does without the line.

**Motion blur.** One more field in the same block, off unless it is written.

```shapescript
postprocess {
 motionBlur 0.5
}
```

- `motionBlur 0.5` (0 to 1, default 0) is how much of a 1/24 s frame the
  shutter stays open: 0.5 is a 180 degree shutter, 1/48 s. No `look` sets it.
- A frame at time `t` is the mean, in scene light before the focus, the bloom
  and the tone map, of the scene drawn at evenly spaced times from the
  shutter's opening up to `t` itself: the model's pose, a `camera` and
  `light`s with keys, particles and whatever else follows the animation time.
- The cost is explicit and capped: `motionBlur 1` draws the scene 8 times a
  frame (`MAX_MOTION_BLUR_SAMPLES`), a shorter shutter proportionally fewer
  (0.5 draws 4), never fewer than 2. Without the field, with `motionBlur 0`,
  and for a model that does not move, the scene is drawn once and nothing is
  allocated for it.
- The sample times are a function of `t` alone (`motionBlurTimes`). No frame
  before is kept, so a seek, a scrub, a pause and a loop give the frame that
  playing through gives, and a frame rendered twice is the same frame.
- The shutter never opens before the last `cut` key of the `camera` or of a
  `light`, nor before time 0: the frame at a cut and the first frame are
  drawn once and are sharp, and nothing of the shot before, or of the end of
  a loop, shows through.
- The samples are stood by `ModelPlayback.sample(time)`, which moves the model
  and nothing else. The playback's time, its listeners and the clock of its
  sound are untouched, and the model stands at `t` when the frame is drawn.
- `overlay` text is drawn after the blur and stays sharp. A turn of the view
  by hand is not blurred: only what the animation time moves is.

A viewer passes `createPostprocess(…).render` the way to stand its scene at a
time (`MotionShutter`) to get the blur. The MCP view (`shapescript-mcp`) and
its `render_frames` do. Without it the block draws once, as before.

**Sky and clouds.** A sky fills the WebGL background and appears in water reflections.
It adds no export geometry. Set `sky { sun -.45 .35 -1 }` to point toward
the sun. Its elevation controls the sky colour and cloud lighting. Use
`light` blocks for the objects. A rainbow enables the sky automatically. Add `sky` explicitly for clouds.

```shapescript
camera {
 position 0 1 6
 target 0 2.25 0
 fov .34
}
sky { sun 0 .24 1 }
volume {
 type cirrus
 position 0 10 -14
 size 40 2 22
 coverage .35
 density .75
 wind .28 0 .04
 seed 42
 duration 12
}
rainbow {
 intensity .75
 secondary .5
}
```

Existing scenes can still play `clouds` blocks. For new scenes use `volume`,
remove any `method volumetric` line and choose the type explicitly. Use
`type cumulus` for the old default. Volumes default to fog and have no exact
equivalent of the old `cirrocumulus` pattern.

The primary rainbow (intensity 0–3) arcs about 42 degrees from the direction
opposite the sun. With a rainbow, the default sun is behind a camera looking
toward −Z. A positive secondary fraction (0–1) adds a fainter reversed arc.

**Volumetric clouds and mist (8.51.0+).** Use a bounded `volume` to fly into
clouds or put a tower partly inside them. The camera below moves through the front of the cloud box.
The tower is opaque so each ray stops at its first visible surface.

```shapescript
camera {
 key 0 position 0 8 42 target 0 12 -8
 key 12 position 0 12 0 target 0 14 -8
}
sky { sun -.45 .35 -1 }
volume {
 type cumulonimbus
 position 0 12 -8
 size 50 24 40
 seed 42
 density 1.2
 coverage .54
 erosion .8
 scattering 1
 anisotropy .65
 wind 2 0 .3
 shear .4
 lift .2
 swirl .15
 quality high
 duration 12
}
cube {
 position 4 7 -8
 size 3 14 3
}
```

Choose `cumulus`, `cumulonimbus`, `cirrus`, `lenticular`, `mammatus`,
`stratocumulus`, `supercell` or `sea` (a sea of clouds). These formations use
seeded 3D density fields and cached solar lighting.
The same `volume` block also accepts `fog` (default), `steam` and `smoke`.
Volumes leave the background to you. They use a separate rendering
budget and leave the 16 slots for other natural
effects available. Keep boxes tight to reduce overlap. The existing
`smoke` block and `postprocess` fog retain their separate meanings.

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

- `position` is the centre of a fixed world-space box. `size` gives its three
  positive dimensions. The camera may begin inside. `wind` moves detail
  within the box. `shear`, `lift` and `swirl` shape the built-in flow.
- `seed` is an integer from −10000 to 10000. `duration` is .001–300 seconds
  (default 12). Each field holds its final time after its duration. For
  reproducible CLI frames, pin the seed and render at explicit times. The
  renderer uses the scene clock, including on a seek. GPU rounding can vary.
- `density` (0–100) controls extinction. Built-in cloud extinction scales
  inversely with box height. For mist and custom fields, increasing the
  distance through a uniform medium increases optical depth. `scattering`
  (0–8) and RGB `color` scale scattered light. Positive `anisotropy`
  (−.99 to .99) brightens the view towards the sun.
- For clouds, tune `coverage` and `erosion` (0–1). For fog and plumes, increase
  `falloff` to thin the top or `noiseScale` for larger patches.

**Custom density.** Supply one pure scalar GLSL function. This example makes
alternating drifting bands. The four `params` are spatial frequency, angular
speed, vertical decay and phase. Each use may override all four numbers.

```shapescript
export define Bands volume {
 params 2 .4 1 0
 density .35
 wind .1 0 0
 glsl "float densityAt(vec3 p, vec4 params, float time) {
   float h = exp(-abs(p.y) * params.z);
   float wave = sin(p.x * params.x + time * params.y + params.w);
   return h * (.5 + .5 * wave);
 }"
}
volume Bands { size 12 4 12 }
```

`p` is the sample position relative to the box centre in scene units, shifted
by `-wind * time`. `params` defaults to four zeros. `time` is in seconds.
The renderer clamps the returned density multiplier to 0–32, ignores
non-finite values and fades the box edges. The function replaces the preset
density. It uses the same restricted expression language as `shade` (16
locals, 512 tokens, 2048 characters). No loops, texture access, derivatives
or extra function definitions.

**Seeded density and cloud lighting (8.53.0+).** The six-argument form adds
the normalized position `uvw = p / size + .5`, full box dimensions `size` and
the volume's integer `seed` as a float. Wind shifts both coordinates, so
`uvw` can drift outside 0–1. Use `p` for a fixed physical feature size and
`uvw` to stretch a formation to fit. Use the seed in your expression to
vary the pattern. Here the four parameters set frequency, lower and upper
density thresholds (keep them in increasing order) and a density bias.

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

Both signatures accept the following functions of one `vec3`. For soft
detail try `noise3D` or multi-scale `fbm`. For cells, ridges or turbulent
detail use `worley3D`, `ridgeNoise` or `turbulence`. Each returns a float
in 0–1. `curlNoise` returns a signed `vec3` for warping coordinates,
for example `fbm(q + .1 * curlNoise(q))`.

Use the six-argument form with a cloud type for cached solar self-shadowing.
Extinction still uses scene units, so reduce `density` when enlarging the
box to keep a similar optical depth. For static clouds, set `wind 0 0 0`
explicitly and omit `time` from the result so the renderer can reuse lighting.
Both wind and direct time dependence can require cache updates as the scene
advances. The default `fog` uses direct evaluation at each ray sample, so keep
its function short.

**Many volumes.** A root-level `for` loop can position volumes in world space.
Each volume counts toward the usual scene node budget. The renderer culls
boxes outside the camera frustum, selects cloud detail by projected size
and groups visible boxes into 192-pixel tiles. Each pass integrates up to
twelve volumes together on WebGL 2 with 16 texture units. Above six, built-in
clouds sample density at the lighting grid resolution. More than twelve
overlapping boxes need multiple passes with approximate depth ordering
between batches. Check dense overlaps from the camera angles used in the shot.

The cloud cache has a 32 or 64 MiB budget based on the GPU’s maximum texture
size. Repeat cloud types, seeds, proportions and density to encourage reuse
of shape and lighting data. Under memory pressure the renderer can substitute
a shared field for the same cloud family and issues a warning.

**Quality and composition.** Quality sets a target scale per axis.
Steps are a target per volume crossing. Empty gaps are skipped and
nearly opaque rays end early.

| quality          | scale | steps |
| ---------------- | ----: | ----: |
| low              |   25% |    32 |
| medium (default) |   50% |    64 |
| high             |   75% |    96 |
| cinematic        |  100% |   192 |

During continuous interactive playback, the renderer reprojects the previous
volume image at the estimated scattering depth. It reduces the working
resolution on sustained slow frames and restores it as frame times improve.
Exact seeks, stills and CLI frames skip temporal history and live frame-time
adjustments. Run `node scripts/verify-volumes.mjs` to check opaque depth, overlapping
media, camera entry and repeatable seeks on WebGL 2.

The WebGL viewer composites scattered light and transmittance in linear HDR
before bloom and tone mapping. A volume automatically enables postprocessing.
Depth-aware reconstruction uses opaque scene depth. Transparent surfaces
without depth writes can composite in the wrong order. Built-in clouds cast
approximate shadows on visible surfaces. The water mirror includes the
volume pass at up to half resolution per axis. These effects add no export
geometry. The CLI renders locally and the interactive View renders on the client.
The cloud implementation adapts [Cloud Lab](https://github.com/lovisdotio/cloud-lab/tree/ca81df1)
by Lovis Odin (MIT, revision `ca81df1`).

**Night sky.** Use `sky { stars 1 }` for a star field alone. Add the Milky Way
with a bright core and dark dust lanes using the following settings.

```shapescript
sky {
 stars 1
 milkyWay 1
 tilt .22
 azimuth 0
 seed 42
}
```

Brightness ranges from 0 to 4 for each component. Specifying either one
places the sun below the horizon unless you supply `sun` explicitly.
With a sun alone the stars and band both fade in at dusk. Tilt and azimuth
are in half turns (−2 to 2). At zero azimuth look toward −Z and slightly up.
An integer seed from −10000 to 10000 selects a repeatable artistic sky.

**Sky gradient.** `horizon R G B` and `zenith R G B` in a `sky` paint it in
the script's own colours, with an optional `mid R G B` at `midHeight` (0 the
horizon, 1 overhead, default .35). The sun, stars, aurora, clouds and rainbow
draw over it. See [SKY-GRADIENT.md](SKY-GRADIENT.md) and
[cherry trees at dusk](examples/sky/sakura-dusk.shape).

```shapescript
sky {
 horizon 1 .78 .6
 mid 1 .62 .74
 midHeight .3
 zenith .34 .36 .72
}
```

The stars are procedural and do not represent catalogued constellations.
Clouds can obscure them and water can reflect them.

**Animated scenery.** Up to 16 root blocks in total. `water` ripples in XZ,
`cloth` waves in XY with its left edge pinned, and `smoke` rises from its base.
Use `position x y z`, `size width height` (depth for water), `color r g b`,
`opacity` (0–1), `amplitude` (0–100) and `speed` (0–50). The default
`duration 8` supplies a timeline when no tracks set one (up to 300 seconds).
These are procedural viewer effects. They do not collide with bodies or
export as animated vertex caches.

On a root `cloth` in 8.101+, `tear 1 3.6 .81` opens a seeded seam from the
free right edge towards the pinned left edge. Supply start and end in scene
seconds within duration, then the fraction of width in (0, 1]. Change `seed`
to vary the seam. Wind speed changes flutter independently of tear timing.
[EmberBanner](examples/vfx/EmberBanner.shape) adds `burn .39` alongside `tear` in 8.104+. The width on each side is a fraction of cloth height greater than zero and at most .5. Triangles char and disappear along the advancing seam. This is a seeded visual approximation with no heat simulation.
See [TornBanner](examples/vfx/TornBanner.shape). The split is authored and
has no tension solver. For a material that burns holes on a sheet facing
+Z, see [AshSilk](examples/vfx/AshSilk.shape).

**Trailing cloth.** A `cloth { … }` inside an `attach "bone" { … }` of a `rig` or a `skeleton`
is another thing: a strip pinned at that bone by one end (a scarf, a ribbon, a pennant) that
trails behind how the bone moves, with `size width length`, `direction`, `segments`, `lag`,
`droop`, `taper`, `amplitude`, `speed`, `color` and `opacity`. It is the same at any seek, collides
with nothing, and there are 16 in a model at most. See [TRAIL-CLOTH.md](TRAIL-CLOTH.md).

In WebGL each visible water surface renders a planar reflection of the scene
above it, excluding other water surfaces. Long Gerstner waves deform the mesh.
Inside water, use an integer `seed` from −10000 to 10000 (default 37) to vary the directions, lengths, weights and phases without changing them on replay. Smaller ripples change the reflected image and lighting, with stronger
reflection at grazing angles. Try amplitude 0.04 and speed 0.6 for sheltered
water, or amplitude 0 for a still surface. Give the sky a colour and place
a bright object above the horizon to see its reflection. The mirror uses a
512 × 512 render target per sheet. For the view from below see [UnderGlass](examples/vfx/UnderGlass.shape).

**Optical planes (8.52.0+).** Use a root `surface` to combine waves, planar reflection,
screen-space refraction and absorption. Existing `water` scenes retain their original
settings. A `surface` starts as a flat gray XZ rectangle facing +Y. Give it
`orientation 0 0 -.5` for a vertical pane facing +Z. View the optics from the
positive normal side. For a mirror, set `reflection 1`. For wet pavement, start with
`reflection .04`, dark gray `color` and a little `rain`.

```shapescript
sky { sun -.4 .25 -1 }
camera {
  position 0 2 5
  target 0 0 0
}
export define Pool surface {
  size 6 5
  reflection .025
  refraction .9
  ior 1.333
  absorption .6 .12 .04
  depth 4
  drops 1
  radius .22
  impact .5
  lifetime 1.2
  seed 17
  duration 8
}
surface Pool {}
sphere { position 0 -.6 0 }
```

The same fields as `water` apply. The plane defaults to amplitude 0 and color .5 .5 .5.
Use `rain` for fine ripples and `drops` for distinct expanding rings. A flat plane
with no rain or drops needs no animation unless you specify a duration.

| Field      | Range                        | Default | Meaning                                                 |
| ---------- | ---------------------------- | ------- | ------------------------------------------------------- |
| reflection | 0–1                          | 0       | Normal-incidence reflectance. Zero disables the mirror. |
| refraction | 0–1                          | 0       | Mix in the scene seen through the plane.                |
| ior        | 1–2.5                        | 1.333   | Index of refraction.                                    |
| absorption | 0–100 per channel            | 0 0 0   | Red, green and blue absorption per scene unit.          |
| depth      | greater than 0 through 10000 | 10      | Maximum travel distance through the medium.             |
| roughness  | 0–1                          | .22     | Roughness for surface lighting.                         |
| drops      | 0–100                        | 0       | Seeded impacts per square scene unit per second.        |
| radius     | .01–10                       | .22     | Radius reached by an expanding ring.                    |
| lifetime   | .1–10                        | 1.2     | Ring lifetime in seconds.                               |
| impact     | 0–1                          | .5      | Ring strength.                                          |

Keep `drops * radius² * lifetime <= 1`. For `k = sqrt(drops * lifetime)`, the
rain grid needs `ceil(width * k) * ceil(height * k)` cells, at most 16,384.
The renderer approximates transmission from visible scene color and depth.
Offscreen details can be missing, and the optical passes exclude other sheets.
Absorption attenuates transmitted color exponentially with distance.
Use a separate `volume` for suspended mist. Publish the plane as a shader
part and use `surface Alias {}` after import. A GLSL `Surface` return value
and the `surface` selector inside a scatter block retain their own syntax.

**Finishes.** Use `material marble` or `material lava` for winding veins,
`snow`, `rust` or `ice` for textured surfaces and `pearl`, `iridescent` or
`hologram` for thin-film colour. Aim a directional light at the surface
to bring out specular highlights.

**Drawn beside the model.** Each block uses one draw call. Confetti and stars
use an instanced mesh. Both viewers draw the effect with the model (`createModelDisplay`), and a viewer
still at a `time` shows it then. Particles are never part of the model: its size, the report,
the thumbnails and the GLB, USDZ and STL files are the same with them as without.

The tools tell where the dancers go and what is thrown:
`Formation: 2 dancers ("a", "b"), 4 travels, 8.48 in all; nearest, "a" and "b" 0.65 apart at 6.2 s; every dancer ends where it began.`
`Particles: confetti (line 32), 150 a burst at 6 s, 5 s each, seed 7: 150 in all, in 1 draw call.`

```ts
travelAt(marks, travelsOf(marks, beat), 3.5); // where a dancer stands at 3.5 s, and its turn
particlesOf(model)?.object; // the instanced meshes drawn beside the model
```

The sample "Three Dancers Trade Places" has a dancer, a chibi and a robot trade places round a
triangle three times to an original tune of eight bars, a step a beat, and come back to their
line for a finale under falling confetti and bursts of stars; the camera follows the middle of
the three, closes in on the chibi as they spin, cranes up as they cross, and comes back to the
opening view; a follow-spot on each flashes white on the finale, and two beams sweep the
curtain.

### A cel-shaded character with a face: `rig anime`, `face`, `toon`

`rig anime` is a rig (it takes `height`, the person proportions, `clip`, `dance`, a place in a
`formation`, `attach` and `bare` as the others do) drawn as a character from a Japanese
animated film, about six and a half heads tall, in geometry of its own: a tapered body with a
fine neck and narrow wrists, knees and ankles; hands of five fingers on two bones each; a face
drawn onto a real head (a soft, short chin; almond eyes lifted at the outer corner, with a
dark winged liner, gradient irises and highlights; brows, a small nose, blush); a fringe parted
a little off the middle, its broad locks sweeping out and curling in to a scalloped edge, side
locks framing the face, a glossy band and twin tails tied high, each a bundle of slim locks
that taper to points of their own lengths, shaded gold to amber; an off-shoulder frilled
concert dress with a laced corset, a belt whose gold buckle sits over the skirt, a lace choker,
gloves, a pleated flared skirt, safety shorts and over-the-knee boots. Every part is a solid
form that turns with the view; none is a flat card. A ball on each upper arm's bone fills the
shoulder as the arm is raised; the bare leg ends inside the boot, so none shows through it at
the knee; the skirt is drawn from both sides, so where a raised knee folds it no hole shows.
The twin tails and the skirt swing by `sway`s on bones of the rig's own
(`"twin tail left 1"` … `"twin tail left tip"`, `"skirt 1"` … `"skirt 10 tip"`), which no clip
or dance moves. They swing for a motion that ends where it began, and hang still on a walk, a run
or a dance that travels, which jumps back as it loops.

```
rig anime {
    orientation 0 0.5 0
    hair 1 0.72 0.3          // and eyes, skin, color (the outfit), accent (buckle, eyelets)
    eyes 0.08 0.3 0.95
    color 0.03 0.03 0.035
    accent 0.9 0.62 0.18
    dance { step bars 2 with clap }
    face {
        blink every 3                    // about; 4 by default; or blink none
        key 0 expression smile
        key bar 1 expression grin wink right hands peace right
        key bar 1.5 mouth a              // vowels: rest n a i u e o
        key bar 2 mouth rest hands relaxed
    }
}
```

- **Its face** plays on the shared timeline, in seconds, beats or bars: `expression` (calm,
  smile, happy, grin, surprised, sad, angry) sets the eyes, brows and mouth together; `mouth`
  shows a vowel and holds until the next; `wink left|right` and `blink` close an eye for a
  moment; it blinks by itself at seeded intervals, the same at every seek. `hands relaxed|open|
fist|peace|point [left|right|both]` turns the fingers over what the dance does. A rig with a
  face and no motion moves for its face alone (6 s, or 2 s past its last key).
- **Colours**: unset, lavender hair, teal eyes, a navy dress and silver.
- **Body**: the person proportions `head`, `neck`, `body`, `legs`, `arms` and `width` are factors
  of its own (0.4 to 2.5, 1 unset) at a `height` that stays (1.58): `legs 1.3` lifts the hips,
  `arms 1.3` lengthens the arms alone, `width 1.3` broadens the shoulders, `head 1.3` leaves
  less body. Every part is skinned to the same bones, so they keep the skin and the sway.
- **`outfit "concert"`** (the default) **or `"casual"`**: casual is a plain top with bare arms
  and hands, without the frill, corset, belt, lacing, choker, sleeves or gloves, over the same
  skirt, shorts and boots. The bones, the skin and the swing of the skirt and the tails are the
  same in both. Anything else is refused, naming the line.
- **`hairLength L`** (0.4 to 2.5, 1 unset): how far the hair hangs. The twin tails' bones go
  longer or shorter (their `sway` is the same), and so does a `bob`, `long` or `shoulder` from
  `animeHead`.
  The sample "Anime wardrobe" shows both outfits and two lengths.
- **`toon`** is a material line for any shape: `toon` alone, or with `shade R G B` (what its
  shadowed side is multiplied by), `outline W` (0 to 8), `ink R G B` and `gloss G` (0 to 4);
  `toon none` turns it off. The lit side is flat with a sharp, smooth edge to the shadow.
- **Ink outlines** are drawn by the viewer beside the model (an inverted hull, about two
  pixels on a 1080-line screen at any distance, at `outline 1`), never in the model: its size,
  the report and every export are the same with them as without. A dark toon takes a thin sheen
  at its edge where a light reaches it, so black cloth keeps its folds and its outline on a dark
  ground.
- Script lights add up on a toon's flat colours: light one softly, so that all the lights on it
  come to about 1.

**Faces from pictures.** `animeHead` may draw a face from a front and a side picture the host
supplies (`setTextureAssets`, or `textures` in one conversion's options; see "Textures"):

```
rig anime {
    animeHead {
        front "front.png" crop 0.1 0 0.9 1 eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
        side "side.png" facing right
    }
}
```

`facing` is `left` or `right` (default `right`): the way the profile's face is turned in the
picture. Pictures are RGBA, at most 2048 pixels a side. A name with no picture is left out and
the face keeps its own features. In `shapescript-mcp`, the pictures come in a call (at most 4, a
PNG of at most 1,500,000 bytes each) and are not shared with a model.

**Illustrated hair.** When the front picture already draws its hair well (detailed bangs, a
parting), add one line, `illustrated`, to the `animeHead`. The hair is then the picture's own, not
the generic hair laid over it:

```
rig anime {
    animeHead {
        front "front.png" eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
        side "side.png" facing right
        illustrated
    }
}
```

- One smooth scalp cap runs from the crown to the fringe (its edge sits just above the eyes at
  the middle, at the temples a little under their top, and 0.16 at the back), lifted 0.02–0.04
  off the head, with the head's own fixed texture coordinates, so the picture's hair and parting
  are projected onto it (the side picture shows on the sides). It is closed, needs no camera,
  and never covers an eye or an ear. Over the forehead above the eyes it sinks just inside the
  head, so the brows, fringe and skin seen there are the picture's own, on the face. A long tapering lock hangs at each temple to just below the
  chin, and the twin tails are broader and smoother, tied dark, with no bow. The generic cap,
  fringe, side locks, back locks and shine are not drawn, so the bangs are never doubled.
  `hair`, `ears`, `eyes` and the rest of the block keep working; the hair is flat and unlit like
  the face.
- The head is smoother too: centred elliptical sections from the chin to the neck (no flat shelf
  under the chin), a `profile` followed at the middle of the face only (about 0.075 wide at the
  nose to 0.13 at the lips), sunken eye orbits, mouth corners that fall away so a smile shows
  from the side, and more rows around the chin, nose, lips and eyes (the eye and mouth patches
  are on the same rows).
- Needs a `front` picture (else it is warned of and ignored). A head that does not say it is
  exactly as it was. The hair is drawn with one more 1024 × 1024 picture, made once per head.
- What fills the face under a blinking eye or a moving mouth is made of the picture's own skin
  (read from the cheeks and the nose, at any tone, keeping its shading): hair or a dark outline
  that reaches the edge of a feature is left out of the fill.

**Shoulder-length hair.** `hair shoulder` is a smooth lob to just past the shoulders: one
sculpted sheet round the back and sides, three tapered, overlapping locks a side, and a lock in
front of each ear framing the cheek, widest about the ears, curving into points at the ends, clear
of the eyes and mouth. It is opt-in:

```
rig anime {
    animeHead {
        front "front.png" eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
        illustrated
        hair shoulder
    }
}
```

With `illustrated` it wears the picture's hair colour, flat, with long cel shadows and a narrow
highlight in vertex colours, comes from under the cap, and its face-framing locks take the place
of the temple locks. Without it, it takes the rig's `hair` colour. `hairLength` sets how far it falls.
It needs no hair shapes of your own. It moves with the head and does not sway, and it covers the
ears.

The sample "An Idol's Encore" has the default colours sing and dance eight bars on a lit stage
to an original tune: the camera cuts to her face as she winks with a peace sign, circles her
spin, goes low for the kick and cranes up for the end, under stars and confetti.

### Characters that speak: `dialogue`

An extension of this package. What named characters say and when: captions in both viewers
(and as WebVTT), the mouth of a `rig anime` or a `vrm` moving with the words by itself, and the lines' own
sound mixed with the music. With or without a `jingle`.

```
dialogue {
    speech device
    duck 0.3
    line "host" at bar 0.25 "こんにちは!"
    line "host" at bar 0.75 "Welcome to our little stage."
    line "host" at 4.5 for 1.2 "今日は" reading "きょうは"
    line "host" at bar 3 "やっほー!" audio "…base64…"
    line "host" at bar 5 "Mm-hm" vowels "n - n a"
}
rig anime {
    name "host"
    orientation 0 0.5 0
}
```

- **Where**: one `dialogue` at the root, above the rigs and `vrm`s that say its lines (a line names
  a `rig`'s or a `vrm`'s `name`; a rig written above it is refused, as for a `formation`).
- **`line "name" at [bar|beat] T [for S] "words" …`**: `T` in seconds, or in the jingle's bars
  and beats from its `start` (120 a minute and 0 without a jingle; a bar is 4 beats). Without
  `for` (0.2 to 20 s) a line lasts as long as its words take at an easy pace (0.13 s a mora,
  0.2 s an English syllable, a pause at each mark). A speaker's line that runs into their next
  is cut there, with a warning.
- **The mouth** (a `rig anime` or a `vrm`): kana a mora a shape (small kana change the mora before,
  ー holds it, っ and ん shut the lips); English by simple rules (a group of vowel letters a
  syllable, its shape from its letters, a silent final `e` dropped, the lips shut a moment before
  a group that follows `m`, `b` or `p`); a kanji is guessed as two morae and warned of — give the
  line a `reading` in kana. `vowels "a i u - o n"` gives the shapes outright (`n` shut, `-` a
  pause), a mora each. The shapes are keys of the face (the `face` block's `mouth`), so a seek
  is the same in any order; the face's own `mouth` keys hold outside the lines, and after a line
  the shape it had comes back. A rig anime with no dance moves for its lines, until a second
  after the last. `lang ja|en` says which voice says the line (by default, `ja` where it has kana
  or kanji).
- **A `vrm`'s mouth** takes the same shapes and timing, with or without a `motion` or a `face`:

  ```
  dialogue {
      speech device
      line "host" at 0.5 "こんにちは!"
  }
  vrm "avatar.vrm" {
      name "host"
      motion "Talk.vrma"
  }
  ```

  It moves what the model's file binds to the VRM 1.0 vowel expressions, so a file that lacks them
  shows nothing. Shapes estimated from text are approximate (English most of all), and they are
  not synchronized to the device's voice.

  Without other motion, the VRM gets a second after its last line, up to 300 seconds total.
  A plain idle `rig anime` can share this timeline. Explicit motion and rigs with custom child
  blocks keep their own duration. Check the warnings for lines cut short or skipped.
  Mouth shapes fade over 50 ms during dialogue. Recording volume controls when to open and
  close the mouth. The script's reading supplies the vowels, so a recording alone does not
  identify the timing of each syllable.

- **`audio "BASE64"`**: the line's own recorded sound, 16 kHz, one channel, 8-bit µ-law (G.711),
  in standard base64 with its padding, in one string. At most 12 s a line
  (`MAX_LINE_AUDIO_SECONDS`) and 40 s a script; the text's length is checked before anything is
  allocated, and every character before it is decoded. A recorded line lasts as long as its
  sound (no `for`), and its mouth opens only where the recording is voiced (louder than a sixth
  of its loudest moment) and is shut in its silences, the shapes of its words spread over the
  voiced time. `encodeLineAudio(samples)` on `.` writes one from 16 kHz samples;
  `scripts/make-line-audio.ts` synthesises a voice-like one from vowels.
- **`sound at "part" [near N] [far F]`** and **`volume`**, on a line with `audio`, after its words:
  the recording is heard from that named part of the model as it moves, by the script's `camera`
  (panned, and quieter with distance between `near` and `far`), and `volume L` (0 to 2) or
  `volume t L t L …` (up to 32 keys from the line's start) sets or fades its level. Level and pan
  only, and the listener is the script's camera, not a view the user turned. See
  [SPATIAL-SOUND.md](SPATIAL-SOUND.md).
- **`yomi "ja /<a:2H>…/"`** carries accented Japanese speech. The view estimates timing from
  the reading until synthesis, then uses the actual audio for duration and lip sync. Older plans
  with both `ids` and `steps` retain their original timing. Omit `audio`, `for` and `speech device`.
  For an untimed line, append `voice "aya"` to override the character preset. Options are
  `saya` (default without a preset), `aya`, `akane`, `tsubaki` and `eri`. A `blob:` module worker
  loads YomiScript 0.2.0 from `https://share.mulmocast.com/yomi/chibi-0.2.0/`. Allow the worker,
  that origin and WebAssembly in the CSP. Kokoro under `/yomi/v2/` handles legacy timings,
  cast blends, unsupported contours and unavailable Chibi assets. Chibi returns no word
  timestamps, so phrase gestures use estimates within the synthesized duration.
  When sound is enabled, the model is paused while the button
  shows how far it is, and then plays with the sound from its start. A failure or a timeout is
  shown and pressing again retries; what was made is kept in memory only. The View builds the
  model again with it (`ConversionOptions.yomiAudio`), so the mouth follows the sound. The script
  is never changed, and exports and Node's renderers have the timed mouth with no sound.
- **`speech device`** (the block's; `none` by default): the lines with no `audio` are said by
  the device's own voice, through the page's speech synthesis, with a voice whose `localService`
  is true — never one over the network, so the words do not leave the device. Where the page
  has no synthesis or no such voice for the line's language, the line is its caption only, and
  the viewer says so under the time control. A line is said when the clock passes its start while
  the model plays: a play or a seek from inside a line does not start it halfway. A pause, a
  seek, a hidden page, the sound turned off and the model taken down stop what the page said,
  and only that: speech another page or app started is never cancelled, and a line is not said
  over it.
- **`duck D`** (0 to 1, 0.35 by default): the music's level while a line is said (from 0.1 s
  before it to 0.25 s after, with 0.12 s ramps), recorded or the device's.
- **Captions** are shown over the bottom of the model in both viewers, from a line's start to
  0.5 s after its end or to its speaker's next line; none between lines. They are a function of
  the time (`captionsAt(dialogue, time)`), so a seek shows the right ones at once. **Download →
  Captions (WebVTT)** (`shapeScriptToVtt`, `dialogueVtt`) writes them as cues with the speaker as
  the voice (`<v host>`), for a movie made of the model.
- **Sound**: nothing sounds and no audio context is made until the sound button is pressed, which
  a model with music, or with a line that is heard, has. The music and the recorded lines are
  one buffer, mixed in the page (`mixModelAudio`), which is the playback's clock: pause, seek,
  loop, a hidden page and `dispose` act on the lines as on the music. The same mix is made in
  Node (`renderModelAudio`, `encodeWav`; `scripts/render-sound.ts Dialogue out.wav` writes the
  WAV and the VTT) for a movie made to check.

```ts
import { createModelSound } from "@gui-chat-plugin/shapescript/sound";
const info = sceneInfoOf(model);
sound.attach(playback, info.jingle, info.dialogue); // again for each model
showCaptions(captionsAt(info.dialogue, playback.time)); // on each change of the playback
sound.speech; // "Lines are said by this device's own voice: Kyoko (ja)." or why not
```

Limits: 64 lines, 240 characters of words a line, 20 s a line, 400 mouth keys a speaker. A
line at or past the motion's end is never said, and one that runs past it is cut there (both
warned of). A speaker that is no rig, or a rig with no face, has captions and sound but no
mouth (warned of); a model in which nothing moves plays no lines (warned of). The device's voice
is not timed to the mouth: the mouth follows the estimate, and a voice may be slower or faster.
English rules are simple and miss many words; a kanji's reading is not known. No mouth shape
blends into the next (each changes in 0.05 s). The device's voice is not in `renderModelAudio`,
and no model file (GLB, USDZ, STL) holds captions or sound.

The sample "A Host Says Hello" has a host greet the audience in Japanese and English, dance a
little to an original tune and say "やっほー!" in a synthesised recorded voice, with the camera
close for each line.

### The whole motion in a GLB or a USDZ

Asked for, a GLB or a USDZ plays: **`animation: true`**, never the default. Without it every
file is the still model it was, with or without `time`.

| Where                                      | To ask                                                                |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `shapeScriptToGlb`, `shapeScriptToUsdz`    | `{ animation: true }`; `onClip` is told what was sampled.             |
| `sceneToGlb`, `sceneToUsdz`                | `{ clip: samplePoseClip(model) }`, for a model already built.         |
| `exportShapeScriptUsdz`                    | `animation: true`; the answer says how long, how many parts, samples. |
| The View's and the MCP view's **Download** | **USDZ (animated)** and **GLB (animated)**, for a model that moves.   |

```ts
const glb = await shapeScriptToGlb(script, { animation: true }); // plays the whole motion
const posed = await shapeScriptToGlb(script, { animation: true, time: 1.5 }); // and stands at 1.5 s
```

- **The file's own pose is unchanged**: the first, or the one at `time`. A viewer that plays
  nothing shows that; one that plays shows the motion from 0 to the model's duration. A model
  that does not move is written still, and `onClip` and the tool's answer say so. An STL holds
  no motion.
- **One sampler for both formats**, `samplePoseClip(model)` in `pose.ts`: it reads the pose
  evaluator at chosen times and leaves the model standing as it stood, to the bit. A GLB gets
  one animation, `motion`, with a `LINEAR` sampler for each moving node's translation, rotation
  or scale; a USDZ gets time samples on each moving prim's `xformOp:translate`, `orient` and
  `scale`, with the stage's `startTimeCode`, `endTimeCode` and 60 time codes a second. A channel
  that stays is not written. A block is written in its parent's space, so a joint inside a joint
  is carried by the file's own tree, as in the model. A `skinned` mesh has a glTF skin in a GLB,
  and in a USDZ a `Skeleton` with a `SkelAnimation` of its own.
- **What is sampled.** A player goes evenly between two samples: a straight line for a position
  and a scale, the shorter turn for a rotation. So the samples are every key; under `ease hold`,
  the old value one tick before each key (a jump takes one tick, not no time); and between keys:
  - nothing more where the motion is even (a position, a size, a turn about one axis, under
    `ease linear`) and no further than 15° a step for a turn. `orientation 0` to `orientation 4`
    is 48 steps, not two samples a player would see as no turn;
  - 60 a second under `ease smooth`, and for a turn about more than one axis.

  Each rotation is written on the side of the one before, of the two quaternions it has.

- **Time is in ticks**: 600 a second (60 for a motion over 6,666 s), so that every sample is a
  time of its own both as a GLB's 32-bit seconds and as a USDZ's seven-digit time codes. A key is
  written at the tick nearest it (at most 1/1200 s away), with the pose at the key itself; two
  keys of one block within a tick are written as the later.
- **It is bounded, and says when a motion does not fit.** A clip holds 65,536 samples at most
  (`MAX_CLIP_SAMPLES`), over all its blocks: a motion that asks for more is given fewer between
  its keys, every stretch by one share, down to the keys and a step each 60° of turn. Refused,
  with a sentence that names `time` as the way to a still file: a motion over 66,666 s, one whose
  keys and turns alone are more samples than the most, and a turn of more than 60° a tick (100
  turns a second), which no player could tell from another turn.
- **How near.** The sample "Swinging Desk Lamp" (three joints, `ease smooth`, 2.6 high), read
  back and played, is within 0.0001 of the pose evaluator at its keys and between them, in both
  formats (`test/test_animation_export.ts`).

Checked by reading the files back with what the package already has: a GLB by three's
`GLTFLoader` and `AnimationMixer`, a USDZ by its archive's text, interpolated as a USD stage
does. A reviewer played the lamp's two files in Blender 4.5.3 and found the same motion in both
(the meshes' greatest displacement at seconds 1 to 4: 0.7807, 1.4829, 0.7807, 0), with the
scene's frame rate set to the 60 a second the USDZ declares before importing it: at Blender's
default 24 the USDZ's timing is stretched. **Not checked**: AR Quick Look, a game engine or any
other player on a device.
A USDZ's time samples are standard USD, and whether Quick Look plays them on its own or loops
them is its to decide: the file asks for neither.

## Built shapes that repeat are held once

From 8.27.0 a shape a builder made, and that is the same as one built before, keeps one
geometry. A loop of one primitive (`cube { size 0.3 }` a thousand times) already held its
vertices once; a loop over one `define`d `lathe`, `extrude`, boolean, `bevel`, `tube`, `text` or
other built shape built and held every copy. Now each is still built, and where its geometry is
the same in content as an earlier one (every attribute, the index and the groups, number for
number: the test an export already shares by), the mesh draws with the earlier one and its own
is freed.

```shapescript
define bead {
 lathe {
  path {
   for k in 0 to 16 {
    point 0.2 * sin(pi * k / 16) -0.2 * cos(pi * k / 16)
   }
  }
 }
}
for i in 0 to 999 {
 bead { position i % 40 * 0.5 0 floor(i / 40) * 0.5 }
}
```

- **Nothing in a script turns it on or off**, and nothing is written differently: place the
  `define`d shape on a grid, a ring or a path with `for` as before. A copy that differs at all
  (another `size` inside the builder, another profile) is another geometry. A placement
  (`position`, `orientation`, `size` on the copy) and a material are the mesh's own, and do not
  make it another.
- **What it changes in the report.** A repeat's vertices count as drawn and not as held:
  `usage.vertices` has the shape once, `usage.drawnVertices` every copy, as for a primitive in a
  loop, and `check` counts one in `counts.geometries` and `memory.estimatedBytes`. Each copy is
  built before it is known to be a repeat, so a loop is refused where there is no room to build
  one more, and the time to build is not saved: the memory is.
- **What is left as it is**: a line, a skinned mesh, and what a pose moves the vertices of (a
  `cloth`, grass), which must be the mesh's own. Only a geometry with the same vertex and index
  counts as another is read through, so a model in which nothing repeats pays for no comparison.
- The display below (`createModelDisplay`) draws meshes that share a geometry and a material in
  one call, so these copies are instances there too, by the same rules.

## Repeated shapes are drawn as instances

The View and the MCP view draw a model's repeated shapes in one draw call a kind, with a matrix
an instance (`THREE.InstancedMesh`): a `scatter`'s copies, and what a loop builds again and
again. It is **display only, and nothing in a script turns it on or off**. The model the script
built is never changed and is not what is in the scene: beside it stands a tree that borrows its
geometries and materials, and the report, the size, the fitted camera, the studio's ground and
every download read the model itself, as before.

```ts
import { createModelDisplay } from "@gui-chat-plugin/shapescript";

const display = createModelDisplay(group); // group: what astToThreeJS answered
scene.add(display.object); // the group itself where nothing repeats
lighting.setSubject(group, display.object); // the ground by the model, the shadow by what is drawn
camera.setSubject(group); // the fit is the model's
const [hit] = raycaster.intersectObject(display.object, true);
if (hit) display.sourceOf(hit.object, hit.instanceId); // the model's own mesh
scene.remove(display.object);
display.dispose(); // the instances' matrices: all that it made
disposeObject3D(group); // the geometries and materials, as before
```

**What is one run**: meshes with the same geometry and the same material or materials, that
cast and take shadow alike. "The same" is the same object (a `scatter`'s copies), or the same
content, number for number (`cube { size 0.3 }` in a loop: the test an export already shares
by). A cube of another `size` is another geometry; a colour that differs at all is another
material. Two are enough (`MIN_INSTANCES`).

**What stays a mesh of its own**, drawn exactly as before:

| Left as it is                                                             | Why                                                                                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| A material that is not opaque (`opacity`, `material glass`)               | such meshes are drawn back to front, each by its own distance; instances of one call cannot be                                 |
| A projected `texture`, `grain`, `noise`, `glsl`                           | their shaders measure the mesh's own matrix, which an instance does not have (a `sphere`'s own picture repeats only by object) |
| A mirrored placement (`mirror`, a negative `scale`)                       | which side of a triangle is its front is told once for the whole call                                                          |
| A skewed placement (turned, then scaled unevenly by an enclosing block)   | an instance's normals are right for a turn and a scale along the shape's own axes only                                         |
| A flattened placement, or one not of finite 32-bit numbers                | nothing to draw, or nothing an instance's matrix can hold                                                                      |
| A mesh that holds other objects, lines, anything `renderOrder` has placed | not what this redraws                                                                                                          |

A model that holds something this does not know (a light, an object with a render callback) is
drawn whole as it was, as is one in which nothing repeats: `display.object` is then the model.
An instance's matrix is 32-bit and is told from the middle of its run, so a run far from the
origin keeps its small places; a picture differs from the plain one in a few edge pixels (below).
A run is left out of sight as a whole, not mesh by mesh, and its instances are drawn in the
model's order, not nearest first. Thumbnails and `./render` draw the model as before.

**Measured** with `scripts/measure-instancing.ts` (the method is at its top): each sample on a
canvas made as the viewers make theirs (800 x 441), from the fitted view, the model itself
("plain", what the viewers drew before) against its display; one turn of the camera (90 frames on
the M2 Max, 20 under software GL), every frame finished before the next; the median of 3 runs,
each a page of its own. Chrome 158, macOS arm64.

| Sample (meshes → objects drawn)  | Lights  | Draw calls a frame | Frame, Apple M2 Max | Frame, software GL (SwiftShader) |
| -------------------------------- | ------- | ------------------ | ------------------- | -------------------------------- |
| Cherry Blossom Tree (2,617 → 10) | default | 13,617 → 15        | 17.5 → 1.7 ms (×10) | 1,558 → 1,185 ms†                |
|                                  | studio  | 27,235 → 31        | 30.2 → 2.3 ms (×13) | 1,560 → 1,519 ms (×1.03)         |
| City After Rain (3,978 → 17)     | default | 3,978 → 17         | 16.3 → 0.5 ms (×33) | 95.7 → 77.9 ms (×1.2)            |
|                                  | studio  | 7,957 → 35         | 28.2 → 0.7 ms (×40) | 176 → 141 ms (×1.25)             |

| Sample              | Buffers given to the graphics card | JavaScript heap held by the page | Through the first frame (M2 Max) | Making the display |
| ------------------- | ---------------------------------- | -------------------------------- | -------------------------------- | ------------------ |
| Cherry Blossom Tree | 126 → 290 KB                       | 7.9 → 6.7 MB                     | 44 → 25 ms                       | 24 ms              |
| City After Rain     | 3,781 → 278 KB                     | 72 → 27 MB                       | 161 → 21 ms                      | 47 ms              |

The pictures are the same but for 0.003–0.009% of the pixels (edges, by a fraction of a pixel),
shadows included, and both built viewers were seen to make the draw calls measured (the View one
more, its grid). What the numbers do not say:

- The time is the draw calls': the triangles are the same (2.3 million a frame for the tree),
  so where drawing them is the cost (software GL) a frame is ×1.0 to ×1.3 shorter, not ×10.
  († Other work ran on the machine during that plain run; one quiet run before it gave 1,163 →
  1,172 ms, which is the tree's studio result too: no difference.)
- The tree's copies already shared ten geometries, so instancing adds to its buffers (64 bytes
  an instance); the city's loops made 3,978 geometries and materials, of which the graphics
  card now gets 17. The model itself is kept whole in memory either way.
- Making the display reads each repeated geometry through once (24 to 47 ms here), on every
  draw of a script.
- One machine, one frame size, one device pixel a pixel, a fixed turn at the fitted distance:
  no phone, no integrated graphics, no view from inside the model, and no host page around it.

## Modifiers: `mirror`, `solidify`

`mirror` and `solidify` are **extensions of this package: upstream ShapeScript has no such
blocks**, and a script that uses one does not open in the upstream app. `mirror` draws the
shapes its block builds and their reflection in one of the block's planes; `solidify` gives the
open surfaces its block builds a thickness. One statement a line:

```
mirror {
    solidify {
        thickness 0.1
        extrude {
            size 1 1 2
            path {
                point 0 0
                point 1 0
                point 1.5 1
            }
        }
    }
}
```

What the two share with the [deformations](#deformations-bend-twist-taper): the block is a space
of its own, as a `group`'s, and its lines build shapes there by whatever statements; each shape
stays a mesh of its own, with its material and its `name`; `position`, `orientation` and `size`
in the block place the result, as do the transforms outside it; the options are read before the
block's other lines, in the scope the block is written in; and blocks nest, with one another and
with `bend`, `twist` and `taper`, **the inner done first**.

### `mirror`

| Line      | What it does                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `axis x`  | The plane stands across this axis of the block, through the block's origin: `axis x` is the plane x = 0. `x` without the line.       |
| `replace` | Draws the reflection alone. Without the line the shapes are drawn as they were and reflected: build one half, and `mirror` it whole. |

- **The plane is the block's own**: move the shapes in the block to move them off it, and turn
  or move the block (`orientation`, `position`) to turn or move the plane with everything.
- **Normals and winding are put right in the geometry.** A reflection turns a surface inside
  out twice over (each normal's component across the plane changes sign, and each triangle runs
  the other way round); both are corrected, so the reflection is an ordinary mesh under an
  ordinary matrix, its triangles facing out and its normals standing on them. A closed shape's
  reflection is closed, an open surface's faces the way its reflection should. Every other
  attribute (uv, vertex colours) stays on its vertex.
- **A shape and its reflection are two meshes**, each with a material of its own (the same
  colour). Two closed shapes stay two closed shapes, whether they are apart, touch on the plane
  or overlap across it: nothing is cut at the plane and nothing is welded there. The printable
  STL unions them, so halves that meet or overlap print as one body.
- **In a boolean, wrap it**: a `difference` takes its first _mesh_ and subtracts the rest, as
  it does of a `group`, so `difference { mirror { … } hole }` would subtract the reflection.
  Write `difference { union { mirror { … } } hole }`.
- Kept as a value (`define pair mirror { … }`, or built by a function) it is one mesh, as a
  `group`'s value is.

### `solidify`

| Line          | What it does                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `thickness t` | How thick the surfaces are made, in the block's own units: above 0. A `scale` inside the block sizes the surface and not the thickness.                |
| `offset o`    | Where the thickness goes, from -1 to 1: `0`, without the line, is half each way; `1` is all in front of the faces, the way they face; `-1` all behind. |

An open surface is one with an edge where it stops: a `fill`, a flat `circle` or `square`, the
wall an open `path` extrudes to, a `lathe` of a profile that does not close, a `mesh` of
polygons that do not close. It has no volume, so a boolean cannot cut it and the printable STL
skips it. `solidify` makes it the skin of a solid: **the surface as it was (the front), a copy
facing the other way (the back), the two moved apart along the surface's normals, and a wall
round every open edge** to join them. The result is closed and faces out: a boolean cuts it and
cuts with it under both CSG engines, and the printable STL reports a body.

- **Which way a surface faces** is not always easy to tell from a script, and `offset 0` does
  not depend on it: the surface ends up in the middle of the solid. Use `1` or `-1` when one
  side has to stay where it was drawn.
- **Thickness is kept across a crease.** A vertex moves to where the planes of its faces, each
  moved by the same distance, meet: a wall's corner is a mitre, and an open box's walls are as
  thick at its corners as along its sides. On a curved surface (more than three planes at a
  vertex) it moves along the faces' mean normal, by as much more as that leans from them. No
  vertex moves more than 4 thicknesses (`MAX_SOLIDIFY_MITER`), so a fold sharper than about 29
  degrees is thinner at the fold, not a spike.
- **How a mesh is read.** Vertices are joined by where they are (within a millionth of the
  shape's reach), so a round shape's seam and a creased shape's corners are one surface. A
  surface drawn both ways (the wall of an open path is, as upstream draws it) is read once, the
  way it was drawn first, also after a deformation has cut its two faces differently. Triangles
  with no area between their vertices are left out.
- **Shading.** The front keeps the normals it had and the back has their opposites, so both are
  shaded as the surface was; a wall is flat. uv and vertex colours are carried to the back, and
  to a wall from the edge it stands on. Material groups are kept.
- **Each shape is thickened on its own**, and within a shape each connected part: an open part
  is thickened, a closed part is a solid already and is copied as it is.

**What `solidify` does not make a solid of**, and says so:

| The shape                                                    | What happens                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A closed solid among open surfaces                           | Left as it was, with a warning: `` `solidify` (line 1) left shape 1 of its 2 as it was: it is a closed solid already, with no open edge to thicken from ``                                                                                                               |
| Nothing but closed solids                                    | Refused: `` `solidify` (line 1) has no open surface to thicken: every shape in its block is a closed solid already — give it a `fill`, an `extrude` of an open path or an open `mesh`, or, for a hollow shell, take a smaller copy out of the solid with `difference` `` |
| An edge three or more faces share (a T of surfaces)          | Refused: `` `solidify` (line 1) cannot thicken its shape: 1 edge of it is shared by three or more faces, so it has no one front and back there — build the surfaces that meet there as separate shapes, or leave out the faces that overlap ``                           |
| Faces written opposite ways round                            | Refused: `` `solidify` (line 1) cannot thicken its shape: its faces do not all face one way (at 1 edge the two faces that meet run opposite ways round), so it has no one front — write every `polygon`'s points the same way round ``                                   |
| Parts that touch at a point only                             | Refused: `` `solidify` (line 1) cannot thicken its shape: at 1 point parts of it meet at the point alone, and their walls would cross there — build them as separate shapes, or let them share an edge ``                                                                |
| A line (a bare `path`)                                       | Refused: `` `solidify` (line 1) thickens surfaces, and its block drew a line (a bare `path`), which has none — `fill` it, or `extrude` it into a wall, first ``                                                                                                          |
| No `thickness`, or one not above 0; an `offset` past -1 or 1 | Refused: `` `solidify` (line 1) needs a `thickness` above 0, not 0 ``, ``… needs an `offset` from -1 (all behind the faces) to 1 (all in front of them), not 1.5``                                                                                                       |

A shape in these messages is its `name`, or its place among the block's shapes. A surface is
not reoriented for the script: faces written inconsistently are refused, not guessed at.

### Limits of both

- **Nothing in the block** and **a bare `path`'s line** are refused by `mirror` too:
  `` `mirror` (line 1) has nothing to mirror — put the shapes inside its block ``.
- **The vertex budget** (5,000,000 for a script unless the host sets another, less what the
  script has drawn already) is checked before anything is made, with the count:
  `` `mirror` (line 1) exceeds 60 vertices: its shapes and their reflections take 48 — … ``,
  `` `solidify` (line 1) exceeds 300 vertices: its surfaces with a back and walls take 384 — … ``.
  The shapes the block built are not counted once they are replaced.
- An option twice, or one the block does not take, is a parse error at it:
  `` `mirror` takes one `axis` ``, `` `solidify` has no `axis` — it takes `thickness`, `offset`,
`position`, `orientation`, `size` and the shapes it thickens ``.
- `mirror`, `solidify`, `replace`, `thickness` and `offset` are not reserved words: a script
  that defines a value, a function or a custom block of the name keeps its own meaning for it,
  and only `mirror {` with no such definition in sight is this block. Inside a block its option
  words begin its options. A `bend`, `twist` or `taper` block now names `replace`, `thickness`
  and `offset` as options it does not take, unless the script defines them.
- The geometry on its own is `mirrorGeometry` (`src/shapescript/mirror.ts`) and `surfaceOf`,
  `solidifyDirections` and `solidifyGeometry` (`src/shapescript/solidify.ts`); the package
  exports nothing new for it.

Not implemented: a `mirror` that cuts its shapes at the plane or welds the two halves into one
mesh there (Blender's bisect and merge: the halves are joined by a `union`, or by the printable
STL); a plane that is not across an axis of the block (turn the block); a `mirror` of a line; a
`solidify` of a closed solid into a hollow shell (a `difference` with a smaller copy is one);
faces turned to agree with one another; rounded or bevelled walls; and a check that a solidified
surface does not pass through itself, which it does where it curves tighter than it is made
thick: that is drawn as written, and a boolean or a print of it may fail as of any
self-intersecting shape.

## Units and path semantics — same as upstream

Since 2.0.0 the plugin follows the [upstream ShapeScript](https://shapescript.info/mac/)
conventions, so a script written against the upstream docs renders the same here:

- `size` is the **diameter** of `sphere`, `cylinder`, `cone`, `circle`, `polygon` and `torus`
  (a bare `sphere` fits the unit cube) and the edge length of `cube` / `square`.
- `orientation` (alias `rotation`) and `rotate` take **half-turns** as `roll yaw pitch` —
  rotations about Z, Y and X applied in that order, `0.5` = 90°, positive clockwise (Euclid's
  sign). A lone value is a roll; four values are `angle x y z`. Trig _functions_ still use radians.
- Path `point` / `curve` coordinates are **absolute** in the path's frame; `rotate`, `translate`
  and `scale` inside a path move that frame for later points. `curve` is a quadratic Bézier
  **control point** — the outline passes through the neighbouring `point`s, and two `curve`s in
  a row get an implicit on-curve midpoint (eight in an octagon draw a circle). A path block may
  carry `position` / `orientation` / `size` of its own, which is how a `loft` section is placed in
  3D; `lathe` refuses a placed profile.
- `rnd` uses upstream's generator (`x = x · 1664525 + 1013904223 mod 2³²`, seed 0) and `seed N`
  reseeds it for the enclosing block only.
- **Scope** (2.1.0): a shape block, `group`, builder or custom block resets transforms and
  materials at its closing brace; `for` / `if` / `switch` bodies scope only symbols, so a
  `translate` inside a loop carries on after it, as upstream's scope rules say.
- A **bare `path`** draws as a line (2.1.0), as upstream; `fill` / `extrude` / `lathe` / `loft`
  make a surface or solid of it.
- `size 1 2` pads to `1 2 1` (Euclid's `Vector(size:)`), so `cylinder { size 1 2 }` is a
  cylinder of diameter 1 and height 2.
- `extrude` is centred on its profile plane, spanning ±depth/2 (2.1.0; it ran 0…depth
  before), and a lathe always faces outward whichever way its profile is drawn.

Deviations that remain: an _open_ path whose first or last point is a `curve` treats it as a
corner (upstream extrapolates a tangent), path points are 2D, nested sub-paths (holes) are not
supported, and `smoothing` is flat (0) or smooth rather than an angle threshold. The gap list
lives in [`plans/feat-shapescript-upstream-parity.md`](../../../plans/feat-shapescript-upstream-parity.md).

## Compatibility and limits

This is the plugin's documented modeling subset, **not complete compatibility with
upstream ShapeScript**.

Loft accepts ordered, closed planar sections with one perimeter each, resamples differing
vertex counts, interpolates linearly, and triangulates the end caps. Sections must enclose
a volume. Hull accepts geometry from child meshes and filled paths. Primitive profiles
for fill/extrude must lie in XY; holes, twisted extrusion (`twist`) and arbitrary 3D path
commands are not implemented. `extrude … along` sweeps a section along a path (mitred at
corners, capped at the ends of an open path); an open path extrudes to a two-sided wall, as
upstream. `minkowski { a b }` is the hull of two convex solids' vertex sums, and for a
non-convex operand the merged per-face hulls (overlapping shells, not a boolean union — fine to
draw, not to feed to another boolean); `inset(mesh d)` slides every vertex to where its faces'
offset planes meet. `text "Hello"` lays glyph outlines out as upstream does — left margin at
x = 0, first baseline at y = 0, one world unit per line, `size` scaling it, `wrapwidth` and
`linespacing` as options, values interpolated (`text "Bob has " apples " apples"`) — in a bundled
Helvetica-like face (Helvetiker; `font` is accepted and skipped with a warning, and a character
the face lacks draws as `?`). Bare `text` draws outlines; `fill` and `extrude` turn it into faces
and solids, holes included, and it is a value with `.bounds`. `import`, `svgpath`, `object` values
and paths as values are refused with a message naming the feature. A texture is drawn when
the host supplied a picture of its name, laid on a sphere and projected on any other shape
([a subset](#textures-pictures-the-host-supplies)); any other texture, a background image and
normal maps are accepted and skipped with a warning that the
tool result and the View both report; a `camera` block is where the viewers look from
([a subset](#the-scripts-own-camera)) and `light` blocks light them
([a subset](#the-scripts-own-lights)), and what of either is not used is reported the same way. Unsupported commands and failed CSG operations return
errors instead of silently substituting different geometry. As with other polygonal CSG
engines, degenerate or self-intersecting inputs may fail.

The upstream project's own example scripts are test fixtures
(`test/fixtures/upstream-examples/`, MIT): all nine — Ball, Chessboard, Cog, Dodecahedron, Earth,
Fillet, Spirals, Spring and Train — render.

## Shapes as values, meshes and polygons

Since 2.2.0 a shape is a value, as upstream: `define ico icosphere { detail 0 }` keeps its mesh, `ico`
places it (with `position` / `orientation` / `size` on the call), and its members are readable —
`polygons` and `triangles` (each with `.center`, `.points`, `.bounds`), `bounds` (`.min` `.max`
`.center` `.size` `.width` `.height` `.depth`) and `volume`. The icosphere follows Euclid's
construction face for face, so scripts that index its faces (upstream's Dodecahedron) get the same
faces. `for v in … { expr }` and `if c { a } else { b }` are expressions, a function may build
shapes (`define face(data) { polygon { … } }`) and be called bare as a statement (`face data`), and
`mesh { … }` assembles the polygons its body produces — `polygon { color red … }` with one `point` per line
with 3D points, a tuple per point allowed — into one flat-shaded, vertex-coloured mesh. A value a
statement produces that is not a shape is an "unused value" error, as upstream. Paths as values and
`object` values remain unsupported.

`rnd` and `rand()` draw from a seeded generator (`randomSeed`, default
`DEFAULT_RANDOM_SEED` = 0, overridable in-script with `seed`) rather than `Math.random()`:
one script is evaluated twice — once on the server, which validates it, and again in the
browser, which renders it — and an unseeded generator lets those two runs take different
branches.

Conversion limits cover nodes (100,000), loop/path work (100,000 iterations), detail (3–256),
aggregate vertices (5,000,000 allocated, including CSG intermediates; 20,000,000 drawn), and a
coarse 30-second wall-clock budget checked between nodes — it refuses to start the next node
once the budget is spent, but cannot interrupt one long boolean. Every one is overridable
through `ConversionOptions`.

**Repeated shapes are built once.** A primitive (`cube`, `sphere`, `icosphere`, `cylinder`,
`cone`, `torus`, `circle`, `square`, `polygon`, `roundrect`) written again with the same numbers
— its size, `detail`, `sides`, radii, the values its expressions came to — is the first one's
geometry, and one with the same colour and material too is the first one's material. Each is
still a mesh of its own, placed where it was written, so its transform, its name, a `scatter`
or a viewer's instancing, every export and the report are as they were. Only where the shape is
drawn as it is: an operand of a boolean or a builder (`union`, `difference`, `mesh`, `extrude`,
`mirror`, `bend`, `skinned`, `scatter`'s own block…), a `define`d value and a function's result
are built each on their own, since what reads them may change or free their geometry. So two
budgets:

- **`maxVertices`** (`DEFAULT_MAX_VERTICES`, 5,000,000) counts what is **allocated**: a shared
  geometry once. Past it: ``Mulmo3DScript exceeds 5000000 vertices: its shapes take 5000574 —
lower `detail` or use fewer shapes. A shape repeated with the same size, `detail` and colour,
outside a boolean or a builder, is built once``.
- **`maxDrawnVertices`** (`DEFAULT_MAX_DRAWN_VERTICES`, 20,000,000) counts what is **drawn**,
  every copy again, a `scatter`'s too: ``Mulmo3DScript exceeds 20000000 drawn vertices: its shapes
draw 20000574, 19999485 of them repeats of shapes built once — lower `detail` or use fewer
shapes``. A host that passes `maxVertices` and not `maxDrawnVertices` gets its `maxVertices`
  for both, so a ceiling it chose holds for every copy as before. An STL (`shapeScriptToStl`, the
  printable export), which writes every copy's triangles out, is built with its drawn ceiling at
  the allocation ceiling.
- **`shareRepeats: false`** builds every shape afresh and charges every copy as allocated, as
  before.

Measured with `scripts/measure-capacity.ts` (Node 24.19, a macOS arm64 laptop, median of 3;
built is `astToThreeJS`, held is the heap and array buffers the model keeps after a collection):

| Model (in a `for` loop)          | Before: built         | Before: held | After: built           | After: held |
| -------------------------------- | --------------------- | ------------ | ---------------------- | ----------- |
| 100,000 cubes                    | 1,083 ms              | 681 MB       | 499 ms                 | 225 MB      |
| 4,000 spheres                    | 718 ms                | 208 MB       | 30 ms                  | 8 MB        |
| 8,000 spheres                    | refused (5M vertices) |              | 51 ms                  | 16 MB       |
| 18,000 spheres (19.6M drawn)     | refused (5M vertices) |              | 96 ms                  | 35 MB       |
| 8,000 spheres, a colour each     | refused (5M vertices) |              | 87 ms                  | 27 MB       |
| 4,000 spheres, a size each       | 613 ms                | 208 MB       | 737 ms                 | 203 MB      |
| 8,000 spheres, a size each       | refused (5M vertices) |              | refused (5M allocated) |             |
| 8,000 `group { sphere cube }`    | refused (5M vertices) |              | 104 ms                 | 50 MB       |
| 300 `difference { cube sphere }` | 3,117 ms              | 51 MB        | 2,995 ms               | 51 MB       |

Parts of a size each (`size 0.5 + i / 20000`, no two alike) share nothing but their material, so
they gain nothing: 4,000 of them allocate 4.36M vertices either way, and 8,000 are refused as
before. That row's "before" is the same build with `shareRepeats: false`.

For a size each, scale one shape in a `group` instead: the size is then the mesh's transform, and
the sphere is the same one each time, so 100 of them are one geometry (`test/test_shared_repeats.ts`):

```text
for i in 1 to 100 {
    group {
        translate i * 2 0 0
        scale 0.5 + i / 100
        sphere
    }
}
```

A viewer's display of 100,000 cubes is made in 311 ms (was 1,333: there is one geometry to tell
apart, not 100,000), and a GLB in 379 ms (was 1,369). The objects themselves are what is left:
about 2.2 KB a mesh, so `maxNodes` stays 100,000: 225 MB at the ceiling for one shape, and
554 MB (1,203 ms) for 100,000 cubes of a size each, which share nothing but their material —
raising it would raise that worst case with it. Booleans are unchanged: their operands are not
shared.

Measured, those ceilings bind in different places: a grid of 22,500 cubes is ~540k vertices and
converts in under 200 ms, 930 spheres of different sizes at `detail 64` reach the vertex budget
(one sphere repeated reaches the drawn budget at four times as many), and the wall clock
is in practice the CSG budget alone — 240k vertices of plain geometry take ~95 ms, while 100
boolean subtractions take 5.3 s. Remember the script is built TWICE, once on the server to
validate it and once in the browser to draw it, and that the browser's copy is what the user's
tab has to keep rendering.

## Command line: `mulmo3d`

The package installs a command, `mulmo3d`, for working on a `.shape` file from a terminal: one
file, `dist/mulmo3d.mjs`, an ES module for Node 22 or later with the engine, three and the
synthesizer inside it. It can be copied and run by itself (`node mulmo3d.mjs check scene.shape`).
`skills/mulmo3d/SKILL.md`, published with it, tells an agent how to work with it: the command
wherever it runs, since it is the agent's only way to see a frame, then `present_shapescript`,
which shows the model in the user's browser View and sends no picture back. Without the command
the agent uses `check_shapescript` for diagnostics and `present_shapescript` for the user, and
never says it saw the View.

```bash
npm install @gui-chat-plugin/shapescript@latest   # in the workspace
npx --no-install mulmo3d --help
npx --no-install mulmo3d check scene.shape --json
npx --no-install mulmo3d render scene.shape --time 1 -o frame.png
npx --no-install mulmo3d render scene.shape --times 0,1,0 --evidence -o review-frames
npx --no-install mulmo3d render scene.shape --times 0,1,2 -o frames      # frames/frame-0001.png …
npx --no-install mulmo3d render scene.shape --time 1 --pass depth -o depth.png   # or normals, object-id, shadows, lighting
npx --no-install mulmo3d inspect scene.shape --time 0 --json
npx --no-install mulmo3d audio scene.shape -o audio.wav
npx --no-install mulmo3d movie scene.shape --fps 24 --start 0 --end 2 -o movie.mp4   # an export: only when a video file is asked for
npx --no-install mulmo3d benchmark scene.shape --times 0,1,2 --json
npx --no-install mulmo3d storyboard scene.shape -o sheet.png           # the motion as one sheet of small frames
npx --no-install mulmo3d compare before.shape after.shape -o pair.png  # the same times of two scripts, in pairs
npx --no-install mulmo3d analyze-motion scene.shape --subject crate --json
npx --no-install mulmo3d audition wide.shape low.shape high.shape --brief "…" --key key.json -o takes
npx --no-install mulmo3d review before.shape after.shape --brief "…" --key key.json -o pair   # a blind pair for a reviewer
npx --no-install mulmo3d verdict pair --pick A --reason "…"            # the reviewer's answer; --key key.json unblinds it
npx --no-install mulmo3d search "ocean waves" --kind shader --json     # published parts, from share.mulmocast.com
npx --no-install mulmo3d fetch "author/slug@1.0" --json                # one part, into the local cache
npx --no-install mulmo3d doctor --json --fonts fonts
npx --no-install mulmo3d setup              # says what to install; changes nothing
npx --no-install mulmo3d setup --install    # Puppeteer 25 and Chrome Headless Shell, in ~/.mulmo3d
npx --no-install mulmo3d docs camera        # or: mulmo3d docs, for the topics
npx --no-install mulmo3d examples camera
```

Installed globally it is `mulmo3d`, as written below.

| Command            | Needs                                             | Writes                           |
| ------------------ | ------------------------------------------------- | -------------------------------- |
| `check`            | Node                                              | nothing: the answer is printed   |
| `audio`            | Node                                              | the `.wav` given with `-o`       |
| `render`           | `puppeteer` 25 and its Chromium                   | the `.png`, or the directory     |
| `inspect`          | `puppeteer` 25 and its Chromium                   | nothing: the answer is printed   |
| `storyboard`       | `puppeteer` 25 and its Chromium                   | the `.png` sheet given with `-o` |
| `compare`          | `puppeteer` 25 and its Chromium                   | the `.png` sheet given with `-o` |
| `analyze-motion`   | `puppeteer` 25 and its Chromium                   | nothing: the answer is printed   |
| `review`           | `puppeteer` 25 and its Chromium                   | the directory, and the key file  |
| `verdict`          | Node                                              | `verdict.json` in that directory |
| `movie`            | `puppeteer` 25, its Chromium and `ffmpeg` on PATH | the `.mp4` given with `-o`       |
| `benchmark`        | Node; `puppeteer` 25 and its Chromium for frames  | nothing: the answer is printed   |
| `search`           | Node and the network                              | nothing: the answer is printed   |
| `fetch`            | Node, and the network for a part not cached       | the part, in the cache           |
| `doctor`, `setup`  | Node                                              | nothing: the answer is printed   |
| `setup --install`  | Node, npm and the network                         | `MULMO3D_HOME`, or `~/.mulmo3d`  |
| `docs`, `examples` | Node                                              | nothing: the answer is printed   |

`check` and `audio` need no package beside the file, and fetch nothing for a script with no
`import` (see "Parts from the command line" below). `puppeteer` is imported
when a frame is first asked for, from beside the file and then from the directory the command is
run in, then from `setup --install`'s directory. Without it `render`, `inspect` and `movie` say
so, and name `mulmo3d setup --install`. `ffmpeg` is started by name with its arguments as
a list, never through a shell.

Setting up the browser, and what to do when it does not start. `mulmo3d setup` alone changes
nothing: it says what is missing and how to install it. `mulmo3d setup --install` installs
Puppeteer 25 and Chrome Headless Shell into a directory of their own, the one `MULMO3D_HOME`
names or `~/.mulmo3d`, apart from the workspace's and the global packages. It does not install
FFmpeg: that is done by hand, below. By hand, the browser is:

```bash
npm install puppeteer@25                 # in the workspace, not global
npx puppeteer browsers install           # when the browser is missing: package managers often block install scripts
# To use a Chrome or Chromium already on the machine, set PUPPETEER_EXECUTABLE_PATH to its real path.
npx --no-install mulmo3d render scene.shape --time 0 --width 320 --height 180 -o probe.png   # a small frame first
```

The page needs WebGL 2: the browser is started as it comes (its GPU), then with its software
renderer (`--use-angle=swiftshader`), and the command says so when neither gives one. It is never
started with `--no-sandbox` or an unsafe GPU flag, and has no option for one: where Chromium
cannot start in its sandbox (a container running as root), there is no frame: no server draws
one in its place. `movie` needs an `ffmpeg` with `libx264` and `aac`, installed by hand
(`brew install ffmpeg`, `apt-get install -y ffmpeg`): `setup --install` leaves it alone.

- **`check`** builds the script once, as `presentShapeScript` validates it, and exits 0 for a
  script that builds, 1 for one that does not. With `--json` it prints one object. For a script
  that builds: `ok: true`, `duration` (seconds of motion, 0 for a still model), `size`, `counts`
  (`meshes`, `paths`, `triangles`, `geometries` (from 8.27.0: what they draw with, a shared one
  counted once), and the `objects`, `vertices` and `drawnVertices` the budgets count),
  `memory.estimatedBytes` (the model's vertex and index buffers, a shared one counted
  once: a viewer holds about as much again on the GPU) and `memory.measuredBuildBytes` (what this
  process's heap and array buffers grew by in building it: measured on the run, so it varies, and
  is not a peak), `sound` (whether `audio` has anything to
  render), `warnings` (the report's: what to correct), `notRendered` (commands taken and not
  drawn, by kind), `motionWarnings` (the engine's objects, `warning` before `info`, most serious
  first, at most 8, with `motionWarningsOmitted` counting the rest), `usage` and `logs`. For one
  that does not: `ok: false`, `error` (`code`, `message`, `line`, `column` and `source`, the
  line as written) and `related`, the other statements that fail too. Without `--json` the same
  is said in lines, a failure as `file:line:column: CODE: message`.
- **`render`** draws the model as the viewers do, at `--time` (0 by default) into a `.png`, or at
  each of `--times` (64 at most) into a directory, made if it is not there, as `frame-0001.png`
  and on in the order given. The script is built in Node first, so a mistake is said with its
  line before a browser is started.
  `--pass` draws each frame as one pass in place of the picture, the model as it stands at that
  time, with no titles and no post-processing: `depth` (16-bit grey, nearer the brighter, 0 for
  nothing; the depths of its brightest and darkest grey are printed beside the file as
  `depth near..far`, the frame's own nearest and farthest unless `--depth-range near,far` gives
  them, so the frames of `--times` share one scale), `normals` (camera-space, as `n / 2 + 0.5`,
  alpha 0 for nothing), `object-id` (each named object in one colour of its own, everything
  unnamed in another, nothing black), `shadows` (white in the light, black in shadow: the default
  lights shadow only the ground, so give a `light` `shadow true` for shadows between shapes) and
  `lighting` (the frame with every lit surface white).
- **`inspect`** draws the frame at `--time` (0 by default) at `--width` by `--height` and says
  what is seen of each object, by `id` (from 1, in the model's order): its `name` (`null` for
  everything unnamed), `parent`, `drawables`, its `color` in `--pass object-id`, the `pixels` it
  is the nearest surface in, their `coverage` (0 to 1), `visible`, and `bbox` (`x`, `y`, `width`,
  `height` from the top left, `null` where none). Objects not seen are listed too, with
  `background`, the pixels nothing is drawn in. `--json` prints one object; without it, a line an
  object. It writes nothing.
- `render --evidence` pairs each WebGL colour PNG with a same-stem JSON
  file. It records the image SHA-256, requested and evaluated seconds,
  column-major camera matrices, exposure, scene warnings, counts by active
  Three.js LOD index and the object-ID inspection. Use `--times 0,1,0` to
  repeat a shot. The diagnostic passes cost extra and run locally.
  `outsideFrustum: true` means every drawable's bounding sphere misses the
  frustum. `occluded: true` means the object gained pixels after visible
  owners were hidden in a second ID pass. Other zero counts can remain
  ambiguous, including deeper layers or very small geometry. IDs describe
  source surfaces at the sample time, excluding titles and blur. This does
  not report tile download state. Omit `--pass` and `--supersample`.

- **`movie`** draws a frame every `1 / fps` seconds from `--start` (0) to `--end` (the length of
  the motion; a model that does not move needs `--end`) and pipes them as PNGs to `ffmpeg`, each
  written once the one before was taken. The model's sound is cut to the same seconds and laid
  under them (H.264 and AAC). `ffmpeg` works in a temporary directory of its own, removed
  whatever happens; the movie is copied to `-o` only when it is whole. `--width` and `--height`
  must be even.
- **`audio`** renders the model's sound exactly as the viewers play it (`renderModelAudio`: its
  `jingle`, and each `dialogue` line's recorded `audio`) as a 16-bit stereo WAV, one round of the
  motion long, or from `--start` to `--end`. The device's own voice is not in it: only a page has
  one. A model with no sound is an error.
- **`benchmark`** says where a script's time goes, measured on the run, and writes nothing. It
  builds the model once in Node as `check` does (`build.parseMs` to read the script, `buildMs` to
  make the model, `reportMs` to measure it, and `totalMs`), then opens the page `render` draws in
  and times three things apart: `render.startupMs`, from asking for a page to one that can draw
  (the browser started, and the model built again in its page); `render.firstFrameMs`, the first
  frame, with its shaders compiled and its buffers sent to the GPU; and `render.frames`, each of
  `--times` drawn after that (`time`, `ms`), with their median `frameMs` and `slowestFrameMs`.
  `closeMs` is the browser closed. The first time is so drawn twice. A frame's time is to its PNG
  in Node's hands, as `render` and `movie` wait for it. Without `--times` the start, the middle
  and the end of the motion are drawn, or the one frame of a still model. `counts`, `usage`,
  `duration` and `memory` are `check`'s, with `memory.peakRssBytes`, the most this Node process
  held at once; the browser's memory is not measured. `bottleneck` names the `phase` that costs
  most (`build`, `startup`, `firstFrame` or `frames`), its `ms` and `share`, the `basis` (one
  still, where a still model's picture is its first frame, or a movie of the whole motion at 24
  fps) and `advice`: what to change. The times are this machine's on this run: compare two
  scripts, or one before and after a change, on the same one. Where no frame can be drawn the
  answer is a partial result: `ok` is `false`, the build, `counts` and `memory` are still
  reported, `render` and `bottleneck` are `null` (the costliest phase is not known from the build
  alone), `renderError` says why and the exit code is 1. `ok` is `true` only when every frame
  asked for was timed. A script that does not build is answered as `check` answers it (`ok:
false` with `error`). The default times are not rounded, so a motion of a few milliseconds
  still has its middle and its end.
- **`doctor`** says what this machine has of what the commands need (`--json` as one object;
  `--fonts <dir>` checks a directory of font pages too), and **`setup`** how to install what is
  missing, changing nothing; **`setup --install`** installs Puppeteer 25 and Chrome Headless
  Shell into `MULMO3D_HOME`, or `~/.mulmo3d`, and never FFmpeg. **`docs`** shows the command's documentation, or one `topic` of it, and
  **`examples`** example scripts, or those of one topic. Each is loaded when it is run.

`--width` and `--height` set the frame of `render`, `inspect`, `movie` and `benchmark` (1280 × 720 by
default, 16 to 4096), and one frame of `storyboard`, `compare` and `analyze-motion` (see "A
motion looked over"). `--fonts <dir>` reads
the faces a script's `text { font "…" }` names from font pages in a local directory
(`fontDirectoryLoader`, see "Japanese lettering in the still"); without it such text is drawn in
the built-in face and `check` says so. An existing file is never written over: the command stops
and says which. Exit codes: 0, 1 for a script or a run that failed, 2 for a command line that
cannot be run. The command does not load a `vrm` or `model` file. It reads PNGs supplied via
`--texture NAME=PATH` and images or surveys that come with pinned imports. A script's own
`terrain` block takes a local ZIP with `--terrain` (see "A terrain from the command line").

### `mulmo3d benchmark`: how the model is drawn (`drawing`)

```sh
mulmo3d benchmark scene.shape --times 0,1,2 --profile --json
mulmo3d benchmark scene.shape --times 0,1,2 --preview timing.html
mulmo3d benchmark scene.shape --backend webgpu --times 0,1,2,1 --preview gpu.html --json
```

Profiling is opt-in. The HTML option enables profiling and writes a self-contained report.
With `--backend webgpu`, the CLI uses Dawn directly. With profiling enabled,
the HTML and JSON (`webgpu`) show the first draw separately, followed by samples
in request order. CPU wall times cover pose and compute submission, render submission,
readback including waits, compositing, PNG encoding and query resolution. GPU render
and compute times overlap CPU phases. Unavailable or sub-resolution measurements
are null. Compare with an unprofiled run to check measurement overhead.
`--meter` still requires WebGL.

With the default WebGL backend, after the first draw the report ranks phases by their share of total CPU wall time.
Compare each median with its peak and follow the peak link to the first sample with
that cost. Sample numbers distinguish repeated times. The GPU median uses only
successful measurements. The report shows how many samples contributed to it.
Expand a frame to see the CPU wall times inside Chromium. The first frame includes shader
setup during drawing. The other frames use a shared bar scale. In JSON, `drawing.profile`
holds the first frame and up to 64 samples. Scene submission excludes nested shadow draws
and secondary views. The volume phase covers light updates and volume compositing.
CPU times can include GPU waits. The WebGL timer query measures the whole draw before
readback. It overlaps CPU work. Pending, unsupported or disjoint measurements give
`gpuMs: null`. Use the end-to-end frame timings for total elapsed time.

Use `mulmo3d benchmark scene.shape --meter --times 0,1,2 --preview light.html --json`
to compare brightness across shots. This enables profiling and skips overlays during
the benchmark. Each `drawing.profile[].light` samples up to 256 × 256 pixels from
the composited output after tone mapping. The meter linearizes sRGB to calculate
mean relative luminance, fractions near black (≤0.003) and near white (≥0.97),
and the fraction with any channel at 255. Saturated colors can reach 255 too.
The first measured frame has no reference. Changes use the previous requested
sample in the order supplied, with a luminance floor of 0.0001. A difference
of one stop or more is highlighted even across intentional cuts. Metering adds
CPU work to readback and leaves the scene's exposure unchanged. With `--preview`,
the HTML pairs adjacent frames with their measured change. Only HTML embeds
the JPEG thumbnails. JSON and text output contain measurements alone.

The `drawing.meterTrend` report flags changes of at least one stop and looks
for a stable tail of at least four consecutive measurements in increasing
time order. It requires a total mean luminance span of at most 0.05 stops
and a mean absolute grid luminance change of at most 0.005 per step.
Camera motion and edits affect the result. It cannot isolate reflection
convergence.

For fine patterns in PNGs or movies, try `--supersample 2` first, then
`--supersample 4` for small frames. WebGL and WebGPU draw at the selected
multiple on each axis, then halve once or twice before writing the requested
size. This increases shaded pixel count by 4× or 16× respectively. The
internal frame may contain at most 16 MiPixels with no axis over 8192.
At 1280 × 720 both modes fit. At 1920 × 1080 use 2×. Defaults are unchanged.

From 8.99, [colored vertex caches](scripts/experimental/fluid/README.md) animate per-vertex color and motion together.

**Slab fracture (8.102+).** Run `node scripts/experimental/fracture.mjs > shards.shape`
from `packages/shapescript` to bake a plate in the XY plane. An optional JSON file
as the first argument sets `count` (2–64), `size` (width, height, thickness),
`seed`, `impulse`, `seconds`, `fps` and `mode`. Each Voronoi cell becomes a convex
prism for both collisions and drawing. See [ShatterGlass](examples/vfx/ShatterGlass.shape).

**Convex fracture (8.103+).** See the JSON at the top of [PrismFall](examples/vfx/PrismFall.shape). Supply an optional `outline` of 3–32 strictly convex XY vertices in either winding. Coordinates range from 0 to 1 relative to the lower left of the slab, with at least 1% area coverage. The optional impulse `origin` uses the same coordinates and must lie inside or on the polygon. It defaults to the mean of its vertices.

**Local debris experiment (8.101+).** From `packages/shapescript`, run
`node scripts/experimental/debris.mjs > blocks.shape` to generate animation
tracks. [ReverseRuin](examples/vfx/ReverseRuin.shape) adds lighting and a
stage to the default tracks. Pass a JSON settings path as the first argument
to adjust the simulation, for example

```json
{
  "mode": "reverse",
  "rows": 4,
  "columns": 6,
  "size": [0.79, 0.59, 0.42],
  "seed": 712,
  "impulse": 4,
  "fps": 20,
  "seconds": 3
}
```

Choose `forward`, `reverse`, or `mirror` (default, twice the duration).
The local solver handles up to 128 boxes, 12 seconds at up to 60 fps,
and 12,000 sampled intervals including mirrored playback. The output uses
standard keys. No physics service or external simulation file is needed.

Replay a sampled cloth mesh with [vertex caches](docs/physika.md#vertex-replay-878).
Use `render scene.shape --vertex-cache fabric.json -o replay.html` to save a
self-contained interactive WebGL preview. A full `--physics` take can also
be replayed this way. Run `vertex-pack fabric.json -o fabric.json.gz`
and pass the compressed file to `--vertex-cache` to reduce replay size.

In 8.105+, run `mulmo3d fluid-bake wind.json -o plume.plm` to simulate a rising plume on a local WebGPU adapter. Run `mulmo3d fluid-bake plume.plm --style jade.json -o jade.json.gz` to convert its density into a coloured vertex animation. See [Jade](scripts/experimental/fluid/EmberCells.md) for the input files, limits and single-command shortcut.

Compare two [tile snapshots](docs/tiles.md) with `tile-diff before.json after.json --json`
to track visibility, LOD changes and budget reductions by tile ID.

For local random access to baked motion, see [physics caches](docs/physika.md#random-access-to-local-poses-874).

`benchmark` also says where a scene's objects go when it is drawn, from the page it already
timed (nothing is built or drawn again for it). Three numbers that are not the same thing:

- `drawables` — the objects the script made: the draw calls it would cost with nothing instanced.
- `drawn` — what the renderer is handed for them: each run of repeats (same geometry, same
  material) as one instanced draw, and the rest one by one. `saved` is the difference, and
  `instancedShare` the part of the model drawn in runs (0 to 1).
- `frame.drawCalls` — what the last timed frame really cost: every draw of the frame, the model
  again for each shadow map, each `postprocess` pass and the overlays with it. `frame.triangles`
  likewise.

```json
"drawing": {
  "drawables": 3978, "drawn": 17, "batches": 16, "instances": 3977,
  "saved": 3961, "instancedShare": 1,
  "largestBatches": [{ "name": "tower", "instances": 984, "triangles": 12 }],
  "alone": {
    "total": 1, "notMeshes": 0, "moving": 0, "notOpaque": 0,
    "uniqueShapes": 1, "sameSizeAsAnother": 0,
    "byName": [{ "name": null, "objects": 1 }]
  },
  "frame": { "time": 0, "drawCalls": 17, "triangles": 66744 }
}
```

`largestBatches` are the five largest runs (`triangles` is of one instance) and `alone.byName`
the five names holding most objects drawn one by one; a name is the nearest `name "…"` over the
object, `null` under none — so naming the groups of a large scene makes this readable. Each object
drawn alone is counted once, under the first reason true of it:

| `alone.…`           | why it is a draw call of its own                                                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notMeshes`         | a line, points or a sprite                                                                                                                                 |
| `moving`            | under an `animate` block                                                                                                                                   |
| `notOpaque`         | transparent: sorted and drawn object by object                                                                                                             |
| `uniqueShapes`      | a mesh the size of no other left alone                                                                                                                     |
| `sameSizeAsAnother` | the size of another and still not in a run: likely the same shape with another material, a texture or shader of its own, or a mirrored or skewed placement |

`recommendation` is there only where it is warranted: one reason holds at least 50 objects and
a quarter of what is drawn, or a frame's draw calls are three times the objects drawn (shadows
and effects). It says what to change in the script. Without `--json` the same is printed as the
`drawing:` lines. `drawing` is absent where no frame could be drawn.

### A motion looked over

Three commands look at a motion as a few small frames, without a video file: none of them runs
`ffmpeg` or writes an MP4.

```bash
mulmo3d storyboard scene.shape -o sheet.png                    # 8 frames, 3 in a row
mulmo3d storyboard scene.shape --frames 12 --columns 4 -o sheet.png
mulmo3d compare before.shape after.shape -o pair.png --json    # 8 pairs, one in a row
mulmo3d analyze-motion scene.shape --subject crate --json      # 16 frames, inspected
```

- **`storyboard`** draws the frames on one contact sheet, each with its time, and prints the
  times and the scene's cuts (`file`, `out`, `duration`, `times`, `cuts`, `width`, `height` and
  `columns` with `--json`).
- **`compare`** draws two scripts at the same times and sets each pair side by side, the first
  script on the left. `changes` has an entry a time: `changedFraction`, the share of the frame's
  pixels that differ, and `meanAbsoluteError`, the mean difference of red, green and blue over
  every pixel, both from 0 to 1. A pixel differs when its red, green or blue is more than 2
  levels of 255 apart: a level or two is rounding, not a change, so two drawings of one script
  give 0. Both scripts are drawn at the same times, chosen once for the two together: over the
  longer of the two motions, and with the cuts of both (`cuts` is their union), so a cut only one
  script has is looked at too. Where the two motions are not the same length a note says so
  (`notes` with `--json`, a `note:` line on stderr without), and the shorter script is drawn past
  its end. With `--json` it prints `before`, `after`, `out`, `width`, `height`, `columns`,
  `times`, `cuts`, `changes` and `notes`.
- **`analyze-motion`** inspects each frame as `inspect` does and reports what moves in the
  picture between them: where each named object is on the screen and how large, and what of that
  looks wrong (it disappears, the frame cuts it off, it jumps or changes size at once). Without
  `--subject` that is every named object (the first 24); `--subject NAME` reports the one with
  that `name "…"`, written exactly as in the script, and objects that share the name are read as
  one subject. A name no object has is an error that lists the names there are (the first 12),
  after the frames are inspected. Frames either side of a cut are not taken for a movement. The
  report is JSON either way: with `--json` it is one object (`file`, `duration`, `width`,
  `height`, `times`, `cuts`, `subject` where one was given, and `report`), and nothing is
  written.

`--frames N` is how many frames, 2 to 32 (8 by default, 16 for `analyze-motion`). The length of
the motion and its cuts are the built scene's, not read off the script's text: the start and the
end are looked at, then each cut and the moment before it (a thirtieth of a second), and the
rest are spread over what is between. With more cuts than frames the ones looked at are spread
through them, and `cuts` lists every one all the same; a scene with no motion is looked at once,
at 0. `--times a,b,…` gives 1 to 32 times in place of `--frames` (not both), each later than the
one before, and they are drawn as given; the cuts are still reported. `--width` and `--height`
are of one frame, 384 × 216 by default, at least 128 × 72, below which a frame of a sheet cannot
be read, and at most 2048 a side. `--columns` is the frames (for `compare`, the pairs) in a row,
1 to 12: 3 by default, 1 for `compare`. Before a browser is started the frames are counted: at
most 12,000,000 pixels in all, both scripts of `compare` included, and a sheet of at most 8192
pixels a side and 16,000,000 pixels. Each script is drawn in one page, a frame
at a time, and `compare` closes the first script's page before it opens the second's.
`--terrain`, `--offline` and `--fonts` are as for `render`, and for both scripts of `compare`.

**What the lens is set by** (8.27.0). For a script whose `focus` or `rackFocus` names an object
(see "Focus by name"), `inspect --json` adds `focus`: `distance`, the depth in focus at that
time, and `subject`, the name the lens is set by. `analyze-motion` adds `report.focus`, an entry
a frame (`time`, `subject`, `distance`); `focused` on each sample of a subject, true where it is
what the lens is set by, itself or a part inside it (`hero` for a focus on `"hero/head"`); and
`stats.focused`, the frames it is. Before a rack begins the subject is the `focus` name and from
its end the rack's. While the rack is under way, between its two times, the lens is on neither:
`subject` is null and no subject is `focused`, and `distance` says where it is. A rack from a
name to the same name stays on it throughout. `subject` is null as well where that end is a
typed distance. A script that names no focus has none of
these.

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

### A blind review

The author of a change is not its only judge. `review` prepares two scenes for a reviewer who
has seen neither script, and `verdict` records the answer. Neither calls a model: the reviewer
is the host's own agent, in a context that has not seen the scripts or the edit, or a person.

```bash
mulmo3d review before.shape after.shape --brief "A product shot of a glazed vase" --key ../keys/vase.json -o pair
mulmo3d verdict pair --pick B --reason "The vase reads clearly against the wall"   # the reviewer's, word for word
mulmo3d verdict pair --key ../keys/vase.json --json                                # the author's: which scene was picked
```

| File             | Where                  | Whose          | What is in it                                                      |
| ---------------- | ---------------------- | -------------- | ------------------------------------------------------------------ |
| `A.png`, `B.png` | the `-o` directory     | the reviewer's | each scene's storyboard, at the same times                         |
| `review.json`    | the `-o` directory     | the reviewer's | the brief, the question, the sheets' names, the times and the cuts |
| the `--key` file | outside that directory | the author's   | the seed, the order, both file names, hashes of scripts and sheets |
| `verdict.json`   | the `-o` directory     | the reviewer's | the pick, the reason and the hashes of the two sheets it is about  |

- **`review`** draws each script as `storyboard` does, at times chosen once for the two (as
  `compare` chooses them), and writes the sheets as `A.png` and `B.png`. Which of them is the
  scene after the change is a function of the seed alone: `--seed N` (a whole number from 0 to 4294967295) gives the same pair again, and without it one is drawn at random. The seed and
  the order are written only to the `--key` file, which must be a `.json` outside the `-o`
  directory: one inside it is refused. Nothing in the directory tells before from after: not a
  file's name, not `review.json`, not the order the files are written in, and a sheet's bytes
  are its scene's alone, whichever name it has. What the command prints names no seed and no
  order, so it may be handed on with the directory. `--brief` is required (at most 4000
  characters): what the scene is for, as the reviewer reads it. Leave the change, and both file
  names, out of it. No existing file is written over. It takes `--frames`, `--times`, `--width`,
  `--height`, `--columns` (3 by default), `--terrain`, `--offline`, `--fonts` and `--json`,
  within the bounds above.
- **`verdict pair --pick A|B --reason "…"`** writes `verdict.json` into the directory, with the
  hashes of the sheets as they are then. An answer is recorded once and is not overwritten.
- **`verdict pair --key key.json`** says which scene the recorded pick was: `picked` (`before`
  or `after`), its `file`, the `other`, the `seed`, the `order` and the `reason`. It can be
  given with `--pick` to record and unblind in one call, but a key is only ever read once there
  is an answer. It refuses a key whose order is not its seed's (an order edited by hand), a key
  whose sheets are other pictures, and sheets that changed since the answer was recorded.

Keep the key where the reviewer cannot read it, and give the reviewer the directory alone. The
answer is one reviewer's judgement of two sheets: report it as theirs.

### Parts from the command line

Published parts (shapes, and `shader`, `aurora`, `particles`, `water`, `surface` and `volume` definitions)
are found and used from the terminal. A script pins each by its exact version:

```
import "alice/ocean-wave@2.0" as OceanWave
OceanWave { position 0 0 2 }
```

- **`search "ocean waves" [--kind shape|shader|material|generator|scatter|motion|behavior|sound] [--category nature] [--json]`** lists the parts
  that match: `ref`, `name`, `kind`, `shader`, `category`, `tags`, `author`, `license`, `workId`,
  `usage` and `textured`. An empty query lists the newest.
- **`fetch "author/slug@1.0" [--json] [--offline]`** gets one part and keeps it in the cache: the
  same fields with `options`, `block`, `cached` (whether it came from the cache) and `file`. A
  textured part's picture is kept in the cache and said by its size (`texture.width`, `height`,
  `bytes`), not printed.
- **`check`, `render`, `inspect`, `movie`, `audio` and `benchmark`** resolve the imports of the
  script they are given before reading it (`partDirectives`, then `linkParts`): each part comes
  from the cache, or is fetched once and cached. The file on disk is not changed. `check --json`
  lists them as `parts` (`ref`, `author`, `license`), and `check` prints a `part:` line for each:
  the credit a CC BY 4.0 part asks for. Line numbers in errors and warnings are those of the
  linked script, where an import line is a `// @part` comment and its part's block; the `source`
  text beside a line is the line meant.
- **`--offline`**, on any of them, asks nothing of the network: a part that is not in the cache
  is an error that names the `fetch` to run, and `search` fails. A script with no import never
  asks anything, with or without it.

The cache is `MULMO3D_CACHE_DIR`, or this user's cache directory: `~/Library/Caches/mulmo3d`
on macOS, `%LOCALAPPDATA%\mulmo3d\Cache` on Windows, `$XDG_CACHE_HOME/mulmo3d` or
`~/.cache/mulmo3d` elsewhere. A part is one file, `parts/<author>/<slug>@<n>.0.json`, written
beside itself and renamed, so it is whole or absent. An exact version never changes, so it is
never fetched again; delete the file to fetch it anew.

What is asked and what is trusted:

- The CLI reads `https://share.mulmocast.com/api/mulmo3d/parts` with `query`, `kind` and
  `category`, or `ref`. For a pinned part it requests `X-Mulmo-Texture: link` so the server can
  skip decoding the PNG. The CLI downloads the PNG from the same origin's public
  `/api/textures/` path for that work and version, verifies the dimensions and pixel checksum,
  and stores the image inline for offline use. Older catalogs can return the PNG inline.
  A script cannot specify a URL. No credentials are sent,
  a redirect is an error, a request ends after 20 seconds, and at most 1 MB of a search and 8 MB
  of a part are read.
- A ref is `author/slug@N.0` exactly (`[a-z0-9_]{1,15}/[a-z0-9-]{1,60}@N.0`), on the command
  line and in a script: no range, no `latest`, no path, no URL. The cache file's name is made of
  those checked pieces.
- An answer and a cached file are checked alike before use: the `ref` is the one asked for, the
  `block` is one definition with nothing after it and no import of its own, and a `texture` is
  PNG data (`data:image/png;base64,…`) of at most 4,000,000 bytes, 2048 pixels a side and
  3,000,000 pixels. A cached file that fails is fetched again, or refused with `--offline`.
- CLI 8.42.0 and MCP 0.28.0 remove the eight-import limit and the 200,000-byte
  limit on the **expanded** script. MCP still accepts up to 200,000 UTF-8 bytes of
  original source. The CLI checks each fetched definition against 200,000 bytes.
  Import each part once and reuse the alias to avoid repeating its definition.

#### Several surface maps in one scene (CLI 8.42.0+)

Give each local PNG a name matching the script. For example, save this as `street.shape`:

```shapescript
cube {
  position -0.6 0 0
  texture "brick.png"
}
cube {
  position 0.6 0 0
  texture "glass.png"
}
```

```bash
mulmo3d check street.shape --texture brick.png=walls/red.png --texture glass.png=walls/blue.png
mulmo3d render street.shape --texture brick.png=walls/red.png --texture glass.png=walls/blue.png -o street.png
```

Repeat `--texture NAME=PATH` on each command. Paths are relative to the working directory.
Use a distinct name for each binding, up to 64 ASCII letters, digits, spaces, dots, underscores
or hyphens, starting with a letter or digit. The script itself cannot open files. `check`
checks names and dimensions. Render a frame to verify the actual pixels. On a cube a
texture tiles once per unit. For one photograph across a façade use a
[decal](#decals-on-part-instances) sized to the face.

Imported parts bring their own PNGs automatically. Each can use `texture "texture.png"`
inside its definition, even when a local image also has that name. The linker assigns
separate names internally and reuses identical imported PNGs. Keep the original imports
in the source. Each PNG is limited to 4,000,000 bytes, 2048 pixels per side and 3,000,000
pixels. Local and imported images together have a 128 MiB decoded RGBA budget
(`width × height × 4` bytes per image). Thirty-two 1024 × 1024 images fill it.
For example, eleven buildings with a 2000 × 1500 façade each use about 126 MiB.
MCP also limits directly supplied images to 32 MiB decoded, subject to host transfer limits.
For large sets use pinned imports, so each building brings its own map.

To send the same scene to MCP, supply the local PNGs as
[named surface maps](../shapescript-mcp/README.md#surface-maps). Local paths stay on your machine.

#### A terrain from the command line

A `terrain { heightMap "height.f32" surfaceMap "surface.u8" }` block draws a survey, which the
command gets in one of two ways. A scene has one terrain.

```bash
npx --no-install mulmo3d check course.shape                       # imports "author/course@1.0": nothing more to give
npx --no-install mulmo3d render own.shape --terrain survey.zip -o frame.png   # the script's own terrain block
npx --no-install mulmo3d fetch "author/course@1.0" && npx --no-install mulmo3d check course.shape --offline
```

- **A pinned import of a terrain part** (`terrain` in `search`) brings its survey: no model id
  and no `--terrain`. Its ZIP is fetched once from the same address (`asset=terrain`, at most
  12 MB), read by `loadTerrainZip` and cached beside the part as
  `…@<n>.0.terrain.zip`, sealed in the part's file by its length and SHA-256; one without the
  other is not used. `fetch` says it as `terrain.zip <bytes> bytes` (`terrain: { bytes, file }`
  in `--json`), never its bytes.
- **`--terrain <file.zip>`** gives a script's own `terrain` a local ZIP (`height.f32`,
  `surface.u8` and `terrain.json`, at most 12 MB), on `check`, `render`, `inspect`, `movie`,
  `audio` and `benchmark`. Nothing of it is sent, cached or printed.
- **One terrain per scene.** Refused with exit code 1: `--terrain` beside an
  imported terrain part, two different terrain parts, a terrain part beside a textured part
  (in either order), and a part marked both.
- **`--offline`** uses a cached terrain part as it is; one whose ZIP is not cached is an error
  naming the `fetch` to run. `--terrain` never asks the network.

## Scripts

```bash
yarn build      # vite build + d.ts emit, then scripts/build-cli.mjs (esbuild) writes dist/mulmo3d.mjs
yarn typecheck  # vue-tsc --noEmit
yarn lint
yarn test       # node:test — tool execute + parser + Three.js conversion
yarn tsx scripts/visual-regression.ts [name…]           # every example against its reference storyboard, in the software renderer
yarn tsx scripts/visual-regression.ts --update [name…]  # make the references anew: never implied, and its diff sheets are for review
yarn tsx scripts/blind-review.ts prepare <pairs> <private> [--seed N] [--frames 6]  # the fixed set of 20 regressions as blind pairs (after yarn build)
yarn tsx scripts/blind-review.ts score <pairs> <private> [--json]  # unblind the recorded verdicts: 18 of 20 for the intact scene pass
yarn tsx scripts/verify-textures.ts [dir]  # textures in both viewers, in headless Chrome (after yarn build here and in ../shapescript-mcp)
yarn tsx scripts/measure-instancing.ts <dir> [--gpu]  # instanced against plain drawing: frame time, draw calls, memory, pictures
yarn tsx --expose-gc scripts/measure-capacity.ts [--runs 3] [--only <case>]  # how many parts a model takes: build time, memory, report, display, GLB, STL
yarn tsx scripts/verify-playback.ts <dir> [--gpu]  # playback of the lamp sample in both viewers, in headless Chrome (after yarn build here and in ../shapescript-mcp)
yarn tsx scripts/verify-jingle.ts <dir> [--gpu]  # music against the model's time in both viewers, in the installed Google Chrome (after yarn build here and in ../shapescript-mcp)
yarn tsx scripts/visual-feedback.ts <dir>  # renderShapeScript's viewer still against its sheet, on a material and a light corrected (after yarn build)
yarn tsx scripts/motion-study.ts  # the animate hierarchy against a skinned mesh and a simulated ball: seams, seeks and cost (PLAN.md, step 8)
yarn tsx scripts/measure-skeleton.ts <dir> [--gpu]  # the walking robot: build, seek and frame time, file sizes, and stills of its stride (after yarn build)
yarn tsx scripts/measure-skinning.ts  # a skinned arm bent and twisted: volume, thinnest section, normals; and the elephant's build, seek and files
yarn tsx scripts/measure-rigs.ts <dir> [--kind quadruped] [--clip walk] [--numbers]  # every rig and clip: build time, feet, GLB size, and a sheet of eight stills (after yarn build)
```

**Reference sheets for the examples** (8.27.0, `VISION-PLAN.md` stage 6).
`scripts/visual-regression.ts` bundles the page from the source (no build), draws every `.shape`
under `examples/` (22, each with a reference) with the software renderer of the Chromium Puppeteer brings, and sets each
against its reference in `test/regression/`: a small storyboard (four frames of 192 × 108, four
in a row; one frame for a scene that does not move) at `<name>.png`, where a name is the
example's path without `.shape` (`cloth/scarf`). The numbers are `compare`'s: the reference's
frames are read back out of its sheet and set beside the frames drawn now.

- `baselines.json` there has, for each example, its `times`, the sheet's `sha256` (a sheet put
  there by hand does not match) and its `tolerance`: 0.01 `meanAbsoluteError` and 0.02
  `changedFraction` for a new reference. It also has `pinned`: the browser's version, the WebGL
  renderer's name, the platform and the processor the references were made on.
- A frame over its tolerance **fails the run only where the references were made**, naming the
  example, the time and both numbers, and its diff sheet (A the reference, B now) is written
  under `MULMO3D_REGRESSION_OUT`, or a directory of the system's temporary one. On any other
  browser or machine the difference is reported and the run does not fail. With no browser
  nothing is drawn and the run is skipped, as it is with `MULMO3D_REGRESSION=off`.
- `--update` writes the references. Where there was one before, `<name>.diff.png` (the old
  beside the new) is written beside it and `baselines.json` records the change
  (`updated.from`, `updated.changes`), so an update is seen in the review of the change that
  made it.
- A run has five minutes: longer fails where the references were made, and stops drawing
  elsewhere.

An example with no reference is named by the run.

**The fixed set of a blind review** (8.27.0, `VISION-PLAN.md` stage 5).
`scripts/blind-review.ts prepare` draws the 20 regressions of `test/fixtures/blindReview.ts`
with `mulmo3d review`, so it needs the built command and the browser. `<pairs>` is all a
reviewer is given: `case-01` to `case-20`, each with `A.png`, `B.png` and `review.json`, and a
`README.md` that says how to answer with `mulmo3d verdict`. `<private>` is kept from them, and
is refused inside `<pairs>`: the scripts, each pair's key and `manifest.json` (which case is
which regression, and the seed). The order of the cases, and which scene of a case is given as
the one before, come from `--seed`, and the same seed gives the same set. A set already
prepared in either directory is not written over. `score` unblinds each recorded verdict with its key and exits 0 where the intact scene
was picked in at least 18 cases, 1 where it was not or a case has no answer. Neither calls a
model.

## Lighting and natural surfaces

See [sunlit waves](examples/effects/coast33.shape), [the aurora and forest](examples/effects/island33.shape), [metal and pearl](examples/effects/metal33.shape) and [backlit petals](examples/effects/petal33.shape).

```shapescript
sky {
 sun .37 .18 -1
 ibl .6
}
light {
 area 2 1
 position -2 4 2
 target 0 0 0
 color 1 .92 .82 10
}
postprocess {
 samples 4
 ao 1
 reach .4
 bounce .5
}
sphere {
 color .7 .24 .1
 metallicity .85
 roughness .24
 finish {
 clearcoat .7
 coatRoughness .1
 anisotropy .45
 angle .12
 }
}
```

- `ibl` (0–8, default 0) captures a filtered sky once when the scene loads. Studio lighting has its own environment. Water mirrors the live sky separately.
- `area` sets the width and height of a one-sided rectangle. Animate its position, target and intensity. A separate point, spot or directional light can cast shadows.
- `samples 4` requests multisampling for geometry edges on the HDR target. The default is 1. Ambient occlusion (`ao` 0–4) and approximate colour bleed (`bounce` 0–3) sample visible surfaces within `reach` scene units. Hidden surfaces and offscreen objects cannot contribute.
- In `finish`, use 0–1 for coat strength, coat roughness, anisotropy and thin diffuse `translucency`. The latter mixes front and back lighting for leaves and fabric under point, spot or directional lights. The anisotropy angle uses half-turns. For meshes with UVs, use a quoted asset name on each map line. `normalMap` reads tangent-space RGB. `displacementMap`, `roughnessMap` and `metalnessMap` can share a single linear PNG with heights in red, roughness in green and metallicity in blue. Set `relief` for displacement in local units (default 0.05). Use fine geometry. Vertex displacement affects drawing only.
- For a moving night sky, add `aurora .8` (0–3) and `duration 12` in `sky`. To shape it, write a block instead, one field per line, each optional: `aurora { intensity .8 / curtains 3 / altitude .3 / spread 1 / turbulence .5 / rays .7 / speed 1 / azimuth 0 / seed 43 }`. `curtains` (1–5) are layered at falling heights; `altitude` (0.05–1) is the highest one's lower edge as rise over distance, so 0.3 is about 17° up; `spread` (0.2–3) is how far they reach along the horizon and how much their headings differ; `turbulence` (0–2) winds the folds; `rays` (0–2) sets how tall and streaked the light above the edge is; `speed` (0–4) scales the motion; `azimuth` is in half-turns from −Z toward +X; `seed` defaults to the sky's. The curtains depend on the view direction and the time only, so they stay put as the camera moves and a seek repeats. In `water`, use `foam` for breaking crests and `rain` for expanding surface rings (each 0–1).
- In `scatter`, `spacing .3` keeps origins at least 0.3 units apart. `altitude .1 3` selects a local Y range and `slope .25` allows normals up to 45° from up. If bounded sampling cannot place every copy, reduce the count or relax a filter.

## Golf turf

Use a root-level `grass` block with a type to build the ground and its blades together.
Without a type, grass retains its original meadow behaviour.
See [a green with a bunker](examples/effects/course35.shape) and
[a breaking putt](examples/effects/putt35.shape).

```shapescript
grass {
 type green
 size 4 6
 mowing stripes
 stripe .27
 direction 30
 slope .025 0
 cup 0 0
 putt .2 1.5 0 -1.32
 resistance .55
 duration 4
}
```

- Choose `green`, `fairway`, `firstcut`, `rough` or `bunker`. Mowing accepts
  `none`, `stripes` or `checker`. Give the stripe width in metres and direction
  in degrees (zero runs parallel to Z). The sand uses the same direction for rake marks.
- Set `position x y z` for the patch centre and `size width depth` in metres.
  `slope x z` gives rise per metre along each axis. `undulation` adds rolling relief
  in metres. `green rx rz` adds a central green with a first-cut collar and
  `bunker x z rx rz` adds a sand hollow. All coordinates are local to the patch.
- Use `height` in metres, `color r g b`, integer `seed`, `count` (0–40000 tuft
  attempts) and `wind` (0–1). Zero count keeps just the shaded surface.
- `putt x z vx vz` starts a ball at local X/Z with velocity in m/s at `start`
  seconds. `duration` is the end time (default 8, maximum 60 seconds).
  `resistance` overrides the base cut's rolling deceleration in m/s².
  The ball follows the triangle surface and stops at the patch boundary.
  A slow putt passing inside `cup x z` drops in. This is an approximate rolling
  model for animation. It does not interact with separate physics bodies.

### Turf and terrain in a definition

`grass` and `terrain` may also stand directly in the body of a definition that is
placed at the root: a local `define`, an `export define`, or an imported part
(`part define`, as `linkParts` pins it). A hole or a course can then be published
and reused.

```shapescript
export define Hole {
 option tufts 400
 grass {
  type fairway
  count tufts
  mowing stripes
  surface {
   mesh {
    polygon {
     point 0 0 0
     point 0 0 4
     point 4 1 4
     point 4 1 0
    }
   }
  }
  boundary {
   point 0 0
   point 4 0
   point 4 2
   point 0 4
  }
 }
}
Hole {
 position 40 0 0
 orientation 0 .5 0
 size 2
}
```

- `surface` and `boundary` stay in the definition's own coordinates, and so do the
  mowing lines. The call's `position`, `orientation` and `size` place what was drawn,
  exactly as `translate`, `rotate` and `scale` before the same block at the root.
- The turf and the survey keep their own colours and shaders: a call's `color`,
  `opacity` or material does not tint them, and a `decal` on such a call is refused.
- They go in the definition's own lines, and the definition is placed at the root (or
  directly in another definition that is). In a `group`, a loop, a condition, CSG, an
  `animate`, a shape kept as a value or a function they are refused as before.
- `target` inside a definition names a `model` of that same definition, never one of
  the scene or of another definition. The scene cannot name a definition's model.
- The limits are the scene's: one `terrain` in all, wherever it is written, and 16
  natural effects counted for each placement. `terrain` draws the `terrain.zip` the
  host supplied for the scene. Publishing a terrain part stores the full ZIP with
  that version. The CLI and MCP retrieve it automatically for a pinned import.
  The definition itself contains only the script, so keep the ZIP with a local
  copy of an unpublished definition.
- The other root blocks (`tree`, `water`, `sky`, `overlay`, `particles`, a camera, a
  light) still go at the root of the script.

`loadTerrainZip(bytes)` reads a terrain ZIP into the `Survey` that `terrain` draws. It
is synchronous and runs in a page or in Node. The archive holds `height.f32`
(little-endian Float32 metres), `surface.u8` (class codes) and `terrain.json` (the
grids' registration) at its root, and optionally `routing.jsonl`. The original Kukio
archive, registered by its `README.txt`, is read too. Anything else throws: another
file, a duplicate, an encrypted or oversized entry, a failed checksum, or more than
12 MB.

```ts
import {
  loadTerrainZip,
  parseShapeScript,
  astToThreeJS,
} from "@gui-chat-plugin/shapescript";

const models = new Map([["terrain.zip", loadTerrainZip(bytes)]]);
const scene = astToThreeJS(
  parseShapeScript(
    'define Course {\n terrain {\n heightMap "height.f32"\n surfaceMap "surface.u8"\n }\n}\nCourse',
  ),
  { models },
);
```

### Place a binary glTF model

Supply the bytes directly in the host. Each key is a local filename.

```ts
import {
  loadGlb,
  parseShapeScript,
  astToThreeJS,
} from "@gui-chat-plugin/shapescript";

const models = new Map([["cart.glb", await loadGlb(bytes)]]);
const scene = astToThreeJS(parseShapeScript('model "cart.glb" { size 1.5 }'), {
  models,
});
```

The default scene keeps its origin, axes, child transforms and core PBR materials.
The loader uses browser image decoding. Pass false as the second argument for
geometry and base colours in a headless CPU check. Use a static triangle mesh
with embedded PNG or JPEG images. Animation tracks in the file are ignored.
Skins, morph targets, sparse accessors, required extensions, compressed meshes
and external files are unsupported. Limits include 12 MB per GLB, 500,000
triangles, 1,024 nodes, 24 million image pixels and 64 placements per script.

### Decals on part instances

Supply a transparent PNG with the scene. A part consumer can stamp the same
artwork onto both sides and use the lower half for a different marking.
Replace the example import with the part's published reference.

```shapescript
import "alice/ball@1.0" as GolfBall
GolfBall {
  decal {
    texture "texture.png"
    position 0 0 1
    size 0.65 0.325
    crop 0 0 1 0.5
  }
  decal {
    texture "texture.png"
    position 0 0 -1
    size 0.65 0.325
    crop 0 0 1 0.5
  }
  decal {
    texture "texture.png"
    position 1 0 0
    size 0.65 0.325
    crop 0 0.5 1 0.5
  }
}
```

Each decal projects from the given local direction toward the origin onto
front-facing surfaces in that half of the model. Use local width and height
for size. Optional crop values are left, top, width and height as fractions
of the PNG. Leave transparent padding around each design. Up to eight
layers per surface blend in order before lighting. Decals also work on
primitives and parametric surfaces. The WebGL view renders them at runtime.
Mesh downloads do not bake them into the exported material.

### Shaders as parts: `shader`, `aurora`

A part can be a material or an aurora instead of a shape. Write it as a
top-level export with its keyword, then use the name as a value:

```shapescript
export define Frost shader {
  color 0.8 0.9 1
  roughness 0.35
  glow 0 0.1 0.2
  noise color 0.3 0.5 0.9 scale 2 seed 7 bump 0.4
}
export define Borealis aurora {
  intensity .8
  curtains 4
  rays .85
}
sphere { material Frost }
sky {
  aurora Borealis
  duration 6
}
```

A `noise` line in one may name its pattern, so cracked ice is a part like any other:

```shapescript
export define CrackedIce shader {
  color 0.62 0.84 0.96
  roughness 0.12
  noise pattern cells color 0.95 0.98 1 scale 4 seed 5 bump 0.3
}
sphere { material CrackedIce }
```

A `shader` holds what a `material { … }` value does (`color`, `opacity`,
`metallicity`, `roughness`, `glow`, `texture`, `finish`, `grain`, `noise`,
`glsl`, `refraction`, `toon`); an export may say `material` for `shader`. An `aurora`
holds the fields of a sky's `aurora { … }` block, each once. Anything else
(`position`, `size`, `detail`, a shape, another sky field) is an error, not
ignored. In a `sky`, start a new line after `aurora Borealis`.

A definition reads nothing outside its braces: the built-in names (`pi`,
`red`, `min`, …) and no `define` of the script around it, so it means the same
wherever it is imported. There is no JavaScript in one, and the only GLSL is a
`glsl` line's one validated `shade` function ("Surface colour in GLSL: `glsl`"):

```shapescript
export define Stripes shader {
  color 0.9 0.5 0.2
  glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }"
}
sphere { material Stripes }
```

A `vec4 shade` (a colour and a height, from 8.28.0) is published and imported the same way, and
so is a function of five arguments (`params` and `time`, from 8.29.0): the definition's `params`
line is the part's defaults, and a shape that names the import may give its own four after it. The
function is validated where the definition is read, as anywhere else. An
importer names a definition as any part, and uses the alias as often as wanted:

```shapescript
import "alice/frost@1.0" as Ice
import "alice/borealis@1.0" as Lights
sphere { material Ice }
cube { material Ice }
sky { aurora Lights }
```

`define Frost shader { … }` and `define Borealis aurora { … }` without
`export` make the same isolated values for one script. `shader` and `aurora`
are not reserved: a script that defines either word keeps its own meaning, and
a plain `define Wood material { … }` still reads the script's values.

`partDirectives(source).exports` gives each export as
`{ name, block, shader? }`. `shader` is `"material"`, `"aurora"`, or an effect
definition's `"particles"`, `"water"`, `"surface"`, `"volume"` or legacy `"clouds"`, and absent for a
shape. A shader's `block` starts at its keyword (`shader { … }`,
`material { … }`, `aurora { … }`, `particles glow { … }`), so `linkParts`
writes `part define Alias shader { … }`.

### Effect definitions: `particles`, `water`, `surface`, `volume`

An effect block's settings can be defined once and used by name. A definition
says which block it is for, and draws nothing:

```shapescript
export define Spray particles glow {
  count 300
  life 2
  color 1 0.8 0.3
  color 1 0.4 0.1
  motion position sin(time + i) age 0
}
export define Surf water {
  size 8 8
  foam 0.4
}
export define Mist volume {
  type cirrus
  seed 7
}

particles Spray { position 0 1 0 }
particles Spray {
  position 2 1 0
  color 0.3 0.6 1
}
water Surf { }
sky { sun -.45 .35 -1 }
volume Mist { }
volume Mist {
  seed 9
  position 0 12 -20
}
```

`particles` names its kind (`glow`, `trail`, `confetti`, `stars`) in the
definition; a use names the definition in the kind's place. The braces of a use
are required and may be empty. `define` without `export` makes the same
definition for one script, and an import uses a published one under its alias:

```shapescript
import "alice/spray@1.0" as Sparks
particles Sparks { position 0 1 0 }
```

The parser writes each use out as the plain block: the definition's lines, then
the caller's. There is no new effect in the renderer, so a use takes the fields,
ranges and limits of the block written in full (64 `particles` blocks, the particle counts), and an error names the line it is on, in
the definition or in the use.

- A line the caller writes replaces the definition's line of that name:
  `position`, `life`, `seed`, and `motion position …` for `motion`.
- `burst` and `color` (or `colour`) may repeat, and are replaced as a set: one
  `color` in a use replaces every `color` of the definition.
- In `particles`, a line also replaces what it cannot stand beside: `rate`
  replaces `count` and `burst`, either of those replaces `rate`, `surface`
  replaces `follow`, `emitter`, `area` and `radius`, and any of `follow`,
  `emitter` and `area` replaces `surface`.
- Changing the emitter to `sphere` or `disk` drops the inherited `area`. Changing
  it to `box` drops the inherited `radius`. Explicit conflicting fields are errors.
- Every other line of the definition is kept, before the caller's.

What is refused, as a parse error at its line:

- a use under another keyword (`water Spray { }`), a definition's name used as
  a shape or a value (`Spray { }`), and a `water`, `surface` or `volume` use of a name
  that is not defined above it;
- a definition whose name is already defined, a line written twice in one
  (other than `burst` and `color`), more than 64 lines, or a `key`;
- a `particles` definition whose kind is itself or another definition: a
  definition is not made from a definition, so none can contain itself;
- uses that come to more than 4096 lines in one script.

Nothing outside a definition's braces has a meaning inside them, and a shape
part's body does not see the script's definitions. The values of a definition
are read where it is used, so one that is published should keep to numbers and
the built-in names. Whether its fields are its block's is checked at each use,
not at the definition. `particles`, `water`, `surface` and `volume` are not reserved: a
script that defines one of the words keeps its own meaning.

`partDirectives` reports `sceneOnly` as before: `particles` and `water` are
scene words, in a definition as anywhere.

### Generators: `generator`

A generator is a shape made from named inputs. It is an exported definition
with the word `generator` before its braces and at least one `option`:

```shapescript
export define Building generator {
  option floors 3
  option footprint 8 6
  option storey 3
  option paint 0.78 0.74 0.68
  option variant 1
  seed variant
  for i in 1 to floors {
    cube {
      position 0 ((i - 0.5) * storey) 0
      size (footprint.x - 0.3 * rnd) storey (footprint.y - 0.3 * rnd)
      color paint
    }
  }
}

for lot in 0 to 9 {
  Building {
    position (lot * 12 - 54) 0 0
    floors (2 + lot % 4)
    paint (0.6 + 0.03 * lot) 0.7 0.66
    variant (lot + 1)
  }
}
```

[The street](examples/world/blocks.shape) calls one `Building` from a `for`
loop, a lot at a time with its own inputs, and from a `scatter` over a park.

The word says what the block is and changes nothing of how it is read: it is
called as any definition with options, and an input the caller leaves out
takes its default. What it adds is the inputs, read from the `option` lines
alone:

- each input is a name, a type and a default, and the type is the default's:
  a number, a vector of two to four numbers (a colour is one), or text of at
  most 200 characters;
- a default is a constant, written from numbers and the options above it, so a
  catalog says what a generator takes without building it. One that reads
  anything else is refused;
- up to 32 inputs, no name twice, and a generator with no `option` is refused
  (write `export define Name { … }` for that).

`generator` is read only there, after `export define Name`, so a script's own
use of the word keeps its meaning. Published, it is a part of kind
`"generator"`: `mulmo3d search "tower" --kind generator` finds it, and
`mulmo3d fetch "author/building@1.0"` lists its `inputs` (name, type and
default) with its usage. An import is called as any part:

```shapescript
import "author/building@1.0" as Building
Building { floors 5 }
```

`partDirectives(source).exports` marks one with `generator: true` (its `block`
is the braces alone, as a shape's is), and `generatorInputs(node)` gives the
inputs of its definition, or an `Error` naming the `option` that is not one.

### Local shot checks (8.58.0+)

Try `mulmo3d reframe scene.shape --spec shot.json -o fixed.shape --min-pixels 250 --max-frames 3` for a static camera with numeric position, target and fov on separate lines. Use a fresh file. Only passing shots are written.
Use `field scatter recipe.json` for local planting or city lots. Opt into `leafPixels 3` on a tree for distant thinning or `localLights 1` in fog, smoke or steam to scatter point light.

For a standalone scene with an explicit camera, run `mulmo3d contract scene.shape --spec shot.json` with a spec such as `{"shots":[{"subject":"Hero","times":[0,1,2],"margin":0.05}]}`. Add `--min-pixels 100 --html evidence.html` to check visibility locally in Chromium. Use `optimize scene.shape -o compact.shape` to save a verified smaller source and `production init scene.shape shot.json` to start a local revision journal of explicit files. Keep original assets separately.

See [framing](docs/contract.md), [optimization](docs/optimize.md) and [checkpoints](docs/production.md).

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

After building the CLI in this checkout, run `node scripts/calibrate-impostor.mjs --views 9 -o oak.html` for a local comparison and a JSON threshold recommendation. See `demos/interaction/Grove.shape`. The core API can save `bakeImpostorBundle(root)` as bytes and restore with `applyImpostorBundle(root, bytes)` before displaying the same model. Keep the original scene alongside this optional cache. The multi-view workflow draws inspiration from [TreeLab](https://github.com/EX3D/treelab).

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
- For directional swell, set `breakers 4.6 .17 .63` on a [surface](examples/vfx/RollingSurf.shape) with positive amplitude. The three values are wavelength in scene units (at least .01 and eight grid cells), heading in half turns (0 toward +Z, .5 toward +X), and strength from 0 (original swell) to 1 (directional train). Crests sharpen without overturning.
- To [look up through water](examples/vfx/UnderGlass.shape), set `underwater 1` on a surface with positive refraction and wetness. Absorption applies along the submerged path. Beyond the refraction window the surface uses the water color as an approximation. Use [underwater 2](examples/vfx/MirrorLagoon.shape) (8.103+) to capture submerged objects in a planar reflection outside the window. This costs an additional scene pass and approximates a flat interface. Neither setting adds fog to submerged objects.
- Waves use `realistic`, `ink`, `lava`, `neon` or `ice`. Set `resolution` 32–512 (longest grid axis), `propagation` .01–20 units/s, `damping` 0–1 (velocity retained each 1/60 s, default .985), `caustics`, `foam` and `spray` 0–1. Leave speed at 1. Use a visible bed and refraction for projected caustics. Caustics approximate overhead light focusing from wave curvature plus procedural detail. Wave impulses fade over a bounded 3–6 second history. Small or fast pools use a coarser stable grid. Interactive displacement needs floating-point WebGL 2 render targets.
- For ground replace the whole definition with e.g. `export define Trail surface` containing `simulation tracks`, `style sand`, `size 6 5`, `depth .18`, `recovery 3` and `duration 4` on separate lines. Styles are `snow`, `sand`, `mud`, `grass`, `rice`. Recovery is seconds, 0 keeps tracks for this playback. Ground uses snowfield dimensions, seed and detail. Grass and rice here are built-in blade patches. Water settings do not apply. Add `powder .7` (0–1) for loose snow, sand or mud thrown up on contact.
- For a putting green, add separate lines `simulation tracks`, `interact "putt"`, `contactRadius .034`, `pressure .95` and `recovery 2.4` inside a sized `grass` block with a putt. This uses the computed ball path. On surveyed `terrain` use stamps or keyed targets. Pressure darkens turf and bends generated blades without changing collision heights. Up to 16 regions share one 512² pressure atlas. Distant groups of marks get separate tiles automatically. On very long continuous tracks, split the ground into patches if fine marks disappear. On mapped grass the uppermost clipped triangle supplies the contact height.
- Use up to 16 unique targets per surface, 4096 total contacts per scene and 524288 total requested wave cells. Duration defaults to 8 seconds. Outside the finite field, contacts are ignored.
- Run `mulmo3d breakdown scene.shape --time 1.2 --width 640 --height 360 -o comparison.html` locally for an offline ten-stage comparison. Use `--json` alone for machine-readable measurements, or combine it with `-o` to save both. Wipe between neighbouring stages or inspect amplified differences. Timings include compilation, rendering, readback and encoding. Use `benchmark` for repeated timing. Generate the comparison only when requested or useful for diagnosis.

### Indirect lighting and camera checks (8.55.0+)

Use [local GI baking](docs/lighting.md) for stable colour bleed from static
geometry onto walls and moving objects. Compare the [courtyard](demos/afterlight/Atrium.shape)
with its baked copy. Add [wet paving](docs/wet-floor.md) to reflect moving
objects, or [runoff](docs/weathering.md) below named sources. Test for
[discontinuities at camera crossings](docs/boundary.md) before delivery.

### Parallel shot review and local scenes (8.59.0+)

- [Review shots](docs/production.md) with token budgets and shared declarations.
- [Verify generator bounds](docs/fields.md) and [walk a grid world](docs/world.md).
- [Estimate lighting](MATERIAL-CLI.md) from aligned maps or [weather steel](docs/solids.md).
- [Steer a swarm](docs/swarm-steering.md) relative to a point or an earlier group.

## Sound effects (8.106+)

For a scene that needs sound, search the shared library with `search_parts({kind:"sound",query:"launch"})` or `mulmo3d search "launch" --kind sound --json`. Inspect the actual version with `get_part` or `mulmo3d fetch`. Use the returned reference in `import "author/slug@1.0" as Tap` in place of the definition below. Never invent a published ID.

If no part fits, design a short self-contained JingleScript score locally. This example makes a noise burst, then repeats it at a lower pitch. Use `JSON.stringify(JSON.stringify(score))` in JavaScript to produce the quoted ShapeScript literal.

```shapescript
define Tap sound {
  score "{\"format\":\"jinglescript/1\",\"tempo\":60,\"length\":{\"seconds\":0.25},\"master\":{\"reverb\":\"none\"},\"instruments\":{\"tap\":{\"kind\":\"sfx\",\"blocks\":[{\"noise\":\"pink\",\"decay\":0.1}]}},\"tracks\":[{\"instrument\":\"tap\",\"notes\":[{\"at\":0}]}]}"
}
cube {}
sound Tap { time .2 }
sound Tap {
  time .7
  gain .6
  pitch .75
  seed 42
}
```

For a physics ball or box, place `sound Tap .8` inside the body to trigger on collisions with gain proportional to impact speed. Top-level triggers use scene seconds. Gain is 0–1 and pitch is playback speed (0.25–4). A static scene lasts through the final effect. In a movie, allow time for tails before the animation ends.

Use local instrument blocks (noise, oscillators or modes), no external samples, and master reverb "none". Each score is 0.01–6 seconds with up to 16 instruments and 16 tracks. A scene allows up to 256 events in 300 seconds, subject to the synthesis budget. Run `check` and `audio` locally and invite listening before publication. The View starts muted. To share an approved effect, use `export define Tap sound`, include a short audition scene and publish with `part.kind` set to `sound` following the usual permission and licence requirements.
