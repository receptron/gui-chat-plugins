# Changelog

## 0.5.0

- With the plugin's shared repeats: a model of thousands of one part (6,000 spheres are 6.5M
  vertices drawn) is checked and shown where it was refused, and the server holds one geometry
  for them, not one each; past 20,000,000 drawn vertices it is `LIMIT_EXCEEDED` with the ceiling
  and what to do. The server still builds with the engine's own ceilings; a model of many
  different parts (about 43 bytes a vertex it allocates, 2.2 KB a part, measured in Node) may
  meet a Worker's 128 MB before them, which has not been measured on a Worker.

- The view has a new address, `ui://shapescript/view-0.5.0.html`, so that a host that kept the
  view of 0.4.0 asks for this one, which reads `rig anime`, `face`, `toon` and `dialogue`. The
  address of 0.4.0 is still answered, as those of 0.3.0, 0.2.3, 0.2.2, 0.2.1, 0.2.0 and 0.1.0 are.

- With the plugin's `dialogue` (lines a named character says at a time, in seconds, beats or bars,
  with or without a `jingle`; an anime face's mouth moves with them by itself): the language
  description says how to write one, the answers say how many lines, how they are heard and how
  many mouth shapes they made, and the view shows each line's caption over the model at its time,
  offers the captions as a WebVTT download, and plays the lines' recorded `audio` mixed with the
  music (which goes down under each line) on the music's clock once **Sound** is pressed. A
  `speech device` dialogue's other lines are said by the device's own voice, an on-device one only,
  never one over the network; where there is none, the view says so and shows the captions.
- With the plugin's `rig anime`, `face` and `toon` (a cel-shaded character for dance and
  close-ups): the language description says how to write them, and the view draws them.

## 0.4.0

- The view has a new address, `ui://shapescript/view-0.4.0.html`, so that a host that kept the
  view of 0.3.0 asks for this one, which reads `skeleton`, `ik`, `skinned`, `rig`, `dance` and
  `sway`. The address of 0.3.0 is still answered, as those of 0.2.3, 0.2.2, 0.2.1, 0.2.0 and 0.1.0
  are.

- With the plugin's `sway` blocks in a skeleton (a ponytail, a skirt's strands or a tail that
  swing after the bones they hang from, solved when the model is built and kept for its loop): the
  language description says how to write one, with its `collide` lines, and the answers say how
  far each line swings and whether it settled into the loop.
- With the plugin's `skeleton` blocks (named bones, one inside another, that carry shapes and turn
  from their rest): the tools' description of the language says how to write them, the answers draw
  the tree of bones, and the view plays such a model as it plays keys.
- With the plugin's `ik` blocks in a skeleton (a foot locked to the ground or to something that
  moves, with the knee worked out): the language description says how to write them, and the answers
  say how still each lock held and what was out of reach.
- With the plugin's `skinned` blocks in a skeleton (one seamless mesh that bends over the bones):
  the language description says how to write them, the answers say where each mesh bends, and the
  picture of four sides has it bent.
- With the plugin's `rig` blocks (a ready-made person, chibi, robot, four-legged animal or bird, with
  a walk, a run or a jump whose feet stay put): the language description tells an assistant to reach
  for one first, and how; the answers say its bones and what its clip came to.
- With the plugin's `dance` blocks in a rig (moves one after another on the beat of the `jingle`,
  blended, with overlays such as a wave): the language description says how to write one and to put
  the jingle above it; the answers say its tempo, its moves and whether it loops without a jump.
- With the plugin's `key`, `target` and `cut` lines in a `camera` or a `light` (a camera that is
  directed in shots and follows a dancer, follow-spots that change colour): the language
  description says how to write them, the answers say what moves and what it follows, and the
  view plays them with the model. The view's address stays `ui://shapescript/view-0.4.0.html`: a
  host that kept a copy of that view from before this change skips such a camera or light, with a
  warning, until it reads the view again.
- With the plugin's `formation`, `follow` and `particles` (dancers that travel between marks with
  their feet held, a camera that goes with them or their middle, seeded confetti and stars on the
  beat): the language description says how to write them, the answers say where the dancers go,
  how near they come and how many pieces are drawn, and the view plays them with the model. The
  view's answer to `resources/read` is 1,792,234 bytes, under the 2 MB the tests hold it to. The
  address stays `ui://shapescript/view-0.4.0.html`: a host that kept a copy of that view from
  before this change does not know the new blocks until it reads the view again.

## 0.3.0

- The view has a new address, `ui://shapescript/view-0.3.0.html`, so that a host that kept the
  view of 0.2.3 asks for this one, which reads `physics` and `sound`. The address of 0.2.3 is still
  answered, as those of 0.2.2, 0.2.1, 0.2.0 and 0.1.0 are.

- With the plugin's `sound` lines (`sound marimba "C5" 0.8` in a `box` or a `ball` of a `physics`):
  each impact on the body is a note, at the moment of the impact and as loud as it was fast. The
  language's description says how to write one, the answers say which impacts sound, when and as
  what, and the view offers **Sound** for such a model as it does for a `jingle`, silent until it
  is pressed.

- With the plugin's `physics` blocks (balls that fall, roll and bounce among boxes): the tools'
  description of the language says how to write them, the answers list the impacts, and the view
  plays such a model as it plays keys. The `resources/read` answer grew by 18 kB for them.

## 0.2.3

- Fixed **Pause** doing nothing in WebKit (Safari) when pressed while a model plays. The view wrote
  the button's words again for every frame, and WebKit fires no click where the text pressed was
  replaced before the press was let go. They are now written only when the model stops or starts.

- The view has a new address, `ui://shapescript/view-0.2.3.html`, so that a host that kept the
  view of 0.2.2 asks for this one. The address of 0.2.2 is still answered, as those of 0.2.1,
  0.2.0 and 0.1.0 are.

## 0.2.2

- The view has a new address, `ui://shapescript/view-0.2.2.html`, so that a host that kept the
  view of 0.2.1 asks for this one, with the motion formulas, music, lights and refraction below.
  The address of 0.2.1 is still answered, as those of 0.2.0 and 0.1.0 are.

- Fixed ChatGPT's "Could not open widget", seen for any model after 0.2.1 was deployed.
  `resources/read` answers the view's addresses of earlier releases
  (`ui://shapescript/view-0.2.1.html`, `ui://shapescript/view-0.2.0.html`,
  `ui://shapescript/view-0.1.0.html`) with the view of today, under the address asked by, for a
  host that kept a tool's description from then. Only today's address is listed and named
  on the tools, and any other address is refused as before.

  The cause is confirmed: after 0.2.1 was deployed, ChatGPT asked `resources/read` for
  `ui://shapescript/view-0.2.0.html`. The server of 0.2.1 knew only its own address and refused
  with `-32602`, which ChatGPT reported as `-32603` (`INVALID_ARGUMENT`, not to be retried). The
  fix is tested here and not yet verified in ChatGPT.

- With `@gui-chat-plugin/shapescript`'s motion formulas (`animate { duration d; motion position … }`,
  each an expression of `time`): the tools' description of the language says how to write them,
  and the view plays such a model as it plays keys.

- With the plugin's `jingle` blocks (music for a model that moves): the view has a **Sound** button
  for such a model, off until pressed, and plays the music in time with the model. The synthesizer
  is in the view's script, so nothing is fetched for it; the server does not load it. The
  `resources/read` answer grows from 1.70 to 1.98 MB for it, still under the 2 MB a test holds it
  to, with about 20 kB to spare.

- With the plugin's lights: a metal has a room to reflect under the default lights, where its flat
  faces were nearly black (a model with no metal, or with `light` blocks of its own, is as it
  was), and under **Studio light** the shadow of a model that moves is as sharp as a still one's.
  The view grows by about 2 kB.

- With the plugin's `refraction` (glass that bends what is behind it): the view draws it, and the
  tools' description of the language says how to write it. The four-view picture draws such a shape
  solid and says so. The view grows by about 8 kB: the `resources/read` answer is 1.99 MB, about
  10 kB under the 2 MB a test holds it to.

- Apart from that fix, and optional: the view's script is built without its whitespace.
  `dist/view.html` was 1.68 MB for it where it had been 2.03 MB, and the `resources/read` answer
  that carries it 1.70 MB where it had been 2.23 MB (a test holds it under 2 MB). The page does what it did. Nothing
  shows that ChatGPT limits a view's size, and the failure above was not one of size.

## 0.2.1

- The sentences beside the four-view picture say what it left out of the model at hand: the
  script's `camera`, its `light`s, its `background`, wood grain, noise, `opacity` below 1,
  reflections on metal, bare paths, each only where the model has it (`Not in this picture, though
the script has it and the viewer draws it: …`). The caption said "flat-shaded, with transparency
  and bare paths left out" of every model, and a grained table drawn plain read as a script
  without its grain. A model with none of these gets no such line, and the picture is unchanged.
  `SHEET_DRAWS` is what the sheet draws, for the plugin's `describeOmissions`.
- The view has a **Studio light** button, off unless pressed: the studio lights of
  `@gui-chat-plugin/shapescript` 8.5.0 (an environment map made in the page, tone mapping, a
  shadow on a ground), to compare with the default ones. Display only; the report and the
  downloads do not change. The default lights are the same as before, and now come from the
  module the plugin's View takes its own from.
- The view draws a model's repeated shapes (a `scatter`'s copies, a loop's boxes) as instances,
  one draw call a kind, by the plugin's `createModelDisplay`: display only, with the report, the
  fitted view, the studio's shadow and the downloads as they were. What an instance would draw
  wrongly (a material that is not opaque, a projected texture, a mirrored or skewed placement)
  stays a mesh of its own. The plugin's README, "Repeated shapes are drawn as instances", has
  what was measured.
- The view plays a model that moves (`animate` blocks with keys after time 0): a row under it
  with **Play**/**Pause**, the time to drag (seconds) and `1.2 / 4.0 s`, by the plugin's
  `createModelPlayback`. It plays as it opens, round again, and stands paused at the start under
  `prefers-reduced-motion`. Frames are drawn only while it plays; a still model has no row and is
  drawn as before. The camera and the studio's ground and shadow are fitted to the whole motion.
  Display only: the report and the sheet are the first pose.
- `check_shapescript` and `present_shapescript` take an optional `time` in seconds: the report
  and the sheet are of the model's pose then (`Posed at 1 s of 4 s.`, and `pose` in the
  structured content), and the view opens standing there, paused (`_meta.shape.time`). Without
  it both are what they were. A time past the end is the last pose, one that is no time is
  refused, and a model that does not move is as without one. The view's **Download** gives the
  model as it stood when the format was picked, playing or not, from a model of its own: the one
  on screen plays on. `share_shapescript` and `show_shapescript` take no time.
- The view's **Download** of a model that moves has **USDZ (animated)** and **GLB (animated)**:
  the file stands as the plain one does and plays the whole motion as well, by the plugin's
  `animation: true`. A model that stands still is offered what it always was, and the plain
  items are unchanged.
- `_meta.shape.camera` (`{ position, target }`), where a host sends one, is where the view first
  looks from and returns to on **Reset view**, in place of the fitted view. The server sends
  none. `yarn dev`'s stand-in host has a **lighting comparison** button that presents the
  comparison scene from its fixed viewpoint.
- Where the camera stands is now by a module the plugin's View shares (`createViewerCamera`), so
  a model opens framed alike in both. The fitted view is the one this view always had, value for
  value. A fitted view is fitted again when the frame changes shape; a view the user turned, or
  one a host named, steps back along its own line as before, and its near and far planes now
  step with it. **Reset view** stops a turn that was still settling.
- A script's own `camera` block (`position`, `orientation`, `fov`: the subset in the plugin's
  README, "The script's own camera") is where the view first looks from and returns to on
  **Reset view**, in place of the fitted view. A host's `_meta.shape.camera` comes before it, and
  the user's own turn before both. A camera that names no `fov` is seen through upstream's
  default of 60°; a host's viewpoint and a script with no camera through the view's own 50°, as
  before. What of a camera is not used (`width`, `height`, a roll, an orthographic `fov`) is in
  the notice and on the tool result's `Not rendered` line, where "`camera` is not rendered" was.
  The report, the four-view sheet (`viewShape`) and the downloads do not change.
- A script's own `light` blocks light the model (`color` with its alpha as the brightness,
  `position`, `orientation`, `spread`, `penumbra`: the subset in the plugin's README, "The
  script's own lights"), where every one was skipped with "`light` is not rendered". Ambient
  lights are added to the default lights; a directional light, a point light or a spotlight
  takes their place, up to 8 of them. **Studio light** overrides them and gives them back as they
  were when pressed again. What of a light is not used is in the notice and on the tool result's
  `Not rendered` line. The report, the four-view sheet and the downloads do not change.

- A script's `texture "name"` is drawn on a sphere in the view (the plugin's README, "Textures"),
  where every texture was skipped. The engine's generated `test-pattern` needs nothing; any other
  name is a picture the deployment holds in memory, `McpEnv.textures`, and a script reaches no
  other. The pictures a shown model draws go to the view in the answer (`_meta.shape.textures`),
  up to `MOST_VIEW_TEXTURE_BYTES` of pixels; one past that, and a name with no picture, are on the
  `Not rendered` line and drawn in the shape's colour. The four-view sheet, the card and the
  downloads show the plain colour, and the answer says which textures the view draws: those that
  were sent and the generated pattern, not one that stayed behind. A deployment's own
  `test-pattern` that is not sent is drawn in the colour in the view too (its name goes with
  `null`), not in the generated grid. The view checks each picture's stated size, and the total
  against `MOST_VIEW_TEXTURE_BYTES`, before decoding any, and keeps them by name in a dictionary
  with no prototype. A shared model's page is given no pictures. The view releases a model's
  textures with it.

- The view builds a model it is told of again when what would be drawn differs: other pixels
  under the same texture names and sizes, or another `camera`. It compared the script and the
  title alone, so a model sent again from another viewpoint stayed where it was.

## 0.2.0

- **Sharing.** A model can be published to a page of its own, `/<X handle>/<id>`, under
  CC BY 4.0, at a site that keeps what people make with these servers
  (`@gui-chat-plugin/mcp-site`): the server is given the site (`McpEnv.site`, with `shapeKind`
  among its kinds), a database and an X app, and without them keeps nothing, as before. Two tools
  come with it: `share_shapescript` (needs the user signed in and their yes to the licence;
  `update` keeps the address) and `show_shapescript` (opens a shared 3D model and returns its
  source).
- `present_shapescript` answers somebody signed in with a `draft` id, to share by.
- The view links to a shared model's page, and is that page.
- `renderCard`: one view of a model, fitted to a 1200 × 630 card.
- The Cloudflare Worker is no longer here: the server is one of the servers of the site in
  `packages/share-site`, at `https://share.mulmocast.com/mcp/shapescript`.

## 0.1.0

- First version: ShapeScript as an MCP server with an MCP Apps view, for ChatGPT and Claude.
  `serve(request, env)` answers stateless JSON-RPC with three tools — `get_shapescript_guide`,
  `check_shapescript` and `present_shapescript` — and `view.html` is the page a host shows in the
  conversation: the model to turn, its source, and USDZ / GLB / STL downloads. Nothing is saved,
  nobody signs in.
- `worker/` and `yarn deploy`: the server as a Cloudflare Worker.
- A model that builds is answered with a picture of it in four views, drawn on the server without a
  browser (`renderSheet`), so the assistant sees what it made.
- The worker's address is `https://shapescript.mulmocast.com/mcp`.
