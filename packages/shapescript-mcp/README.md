# @gui-chat-plugin/shapescript-mcp

**Mulmo3D**: Mulmo3DScript for an assistant that is not a GUI Chat Protocol host: an **MCP server**
with one **MCP Apps view**, so ChatGPT or Claude can write a 3D model as Mulmo3DScript, have it
checked, and show it in the conversation. The engine is
[`@gui-chat-plugin/shapescript`](../shapescript); this package is the way in, built the way
MulmoGames' server is.

The product is **Mulmo3D** and its language **Mulmo3DScript**, written so in English and in
Japanese alike. They were called ShapeScript, and what a machine holds keeps that name: this
package's, the server's `serverInfo.name` (`shapescript`; its `title` is `Mulmo3D`), the tools
(`check_shapescript` and the others), the view's address (`ui://shapescript/…`), the routes and
domains, and the `.shape` file. A host or a conversation that knows them needs no change.

View r35 adds [golf terrain and putting](../shapescript/README.md#golf-turf). View r34 supports [polished metals and seeded vegetation](../shapescript/README.md#shapescript-language) in both the widget and frame renderer.

This is not a plugin: it has no `ToolPlugin` and no Vue View, and MulmoChat and MulmoGlass do not
load it.

## What an assistant gets

| Tool                    | Does                                                                                                                                                                   | View |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `get_shapescript_guide` | Returns basic syntax and a feature index. Pass `{topic: "full"}` for the complete reference.                                                                           | no   |
| `list_features`         | Lists the built-in catalog with short descriptions. Pass `{category: "Environment"}` to narrow it down.                                                                | no   |
| `get_feature`           | Returns a copyable example, keywords and reference notes for a listed name such as `{name: "water"}`.                                                                  | no   |
| `search_features`       | Looks up one built-in by English keyword or Japanese alias, e.g. `{query: "海面"}` or `{query: "虹"}`. Returns matching documentation locally, up to 8,000 characters. | no   |
| `check_shapescript`     | Builds a script and returns the mistake with its line, or the report of what was built, in words. No picture, and nothing shown.                                       | no   |
| `present_shapescript`   | Parses a script and sends it to the view, which builds and draws it in the user's browser. A script that does not parse is not sent (`isError`).                       | yes  |

`get_motion_info` answers how [the bundled avatar](#how-she-moves-get_motion_info) moves;
it has no view. `list_shots`, `search_shots` and `get_shot` give named camera moves as `camera`
blocks, `get_timeline` reads the key times, cuts and duration of one script's camera, and
`get_exploded_view` writes named parts as `animate` blocks that fly apart and come back; they
have no view either, and [CAMERA-MCP.md](./CAMERA-MCP.md) describes them. Where a deployment has
the files, [`get_mulmo3d_cli`](#the-cli-get_mulmo3d_cli) hands an agent with a terminal the
engine's command line and its skill.

These tools only read: nothing is saved, nothing is published, and a server run standalone asks
nobody to sign in. (The hosted server at `share.mulmocast.com` sets `McpEnv.mustSignIn`: a host
signs somebody in when it connects, before any tool, and every tool there declares `oauth2` only
in `securitySchemes` and `_meta.securitySchemes`.) A deployment that
keeps shared models (below) offers two more:

| Tool                | Does                                                                                                                | View |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ---- |
| `share_shapescript` | Publishes a model to a page of its own under the user's X handle. Needs them signed in, and their yes to CC BY 4.0. | yes  |
| `show_shapescript`  | Opens a shared model by its address or id: shows it, and returns its source to build on. No sign-in of its own.     | yes  |

## What the server answers

The server draws nothing: no four-view sheet, no character views, no card and no swatch. Every tool
answers in text and data. The view is drawn in the user's browser, which an assistant cannot see:
the instructions tell it to go by the report, and never to say it saw the model or the view. An
agent that needs frames draws them itself, with [the CLI](#the-cli-get_mulmo3d_cli).

**`check_shapescript`** builds the script and answers the mistake with its line, or the report in
words (`describeShapeReport`: size, counts, what each CSG block did, warnings) and as data
(`structuredContent.report`).

- **Motion feedback.** Where a `motion` formula was read at too few `steps`, the engine's
  `motionWarnings` are `report.motionWarnings` (its objects: `line`, `property`, `count`, `steps`,
  `maxError`, `span`, `severity`, `suggestion`, `message`), the material ones first and at most
  `MOST_MOTION_WARNINGS` (8; `report.motionWarningsOmitted` counts the rest). Their `message`s are
  in `report.warnings` as well, and on a `Motion feedback` line of the text, beside an overlap
  warning where there is one. They are not on the `Not rendered` line and do not count as skipped:
  nothing of such a motion is left undrawn. A `warning` is to be corrected and checked again
  unless the effect is meant; `info` alone asks for no fix and no second call.

**`present_shapescript`** does not build a script that stands alone (one without asset or speech dependencies). It parses it, answers one that does not parse with the mistake and its line,
and forwards any other to the view, which builds it. Nothing is evaluated on the server, so the
answer has no report and does not say that the script builds: `check_shapescript` or the CLI's
`check` says that. What a call carries beside its script is still validated as its kind requires
(an uploaded texture, a GLB or a terrain ZIP, a character's pictures), and a call whose asset
fails is refused. The answer is in three parts, each for one reader:

- `content` — sentences for the model: that the script was sent to the view, that its display is
  not confirmed, and what the user can do there. No picture.
- `structuredContent` — the title and `built: false` for standalone scenes. Signed-in users also receive `draft` and
  `playbackUrl` ([below](#the-link-to-play-a-draft)).
- `_meta.shape` — `{ title, script }`, for the view alone. The model wrote the script and is not
  sent it again.

### The link to play a draft

Whether a host drew the view is not something the server learns, so neither `present_shapescript`
nor `show_shapescript` says that the user already sees the model. Where a draft was kept — a user
signed in on a deployment that shares, for a new model and for one reopened with
`present_shapescript({draft})` alike — the answer carries the address the draft plays at:

- `structuredContent.playbackUrl` — `<origin>/movie/open/<draft>`, where the origin is the site's
  (`Site.origin`; `https://share.mulmocast.com` on the hosted server) or, with none set, the one
  the request came to.
- the same address written whole in `content`, with the instruction to send it to the user as a
  link they can click.

The address is the draft's id and nothing else. The page behind it has nothing of the model in
it; the title and script are read by the draft's owner signed in, for the two days the draft is
kept, and by nobody else. With no draft (nobody signed in, or a server that keeps nothing) there
is no `playbackUrl` and no link in `content`. The view is sent as before.

## The view

`dist/view.html` is one file with all its code in it (the engine, three, the VRM loader, the MCP
Apps client, the synthesizer: about 2 MB; its script is built without whitespace, with only what
it uses of the client's libraries and with its longer strings deflated in one table that the page
inflates as it starts (`scripts/pack-strings.mjs`), and a test holds the
`resources/read` answer under 2.3 MB, though no host is known to limit it). View r56 (`VIEW_URI`) reads earlier inline and linked results.

A published static shape with a single independent outer [lod block](../shapescript/docs/tiles.md)
can provide `GET /api/mulmo3d/parts?ref=…&asset=manifest` and
`&asset=level&level=0` (zero-based). The manifest describes world bounds,
level distances, script paths and optional validated texture links. Levels
can share an atlas or name separate maps. Give the far level a plain colour for low memory use.

When every pinned import has a manifest and is placed once without transforms,
present sends bounds for framing and a stream plan. Camera, light, background
and postprocess are allowed. At least one part must have multiple levels. Bare indexed meshes with
no properties except an optional texture can join as single-level tiles.
An outer `lod` can follow local `define` blocks that each contain one indexed
mesh. Each requested level receives those definitions and only its own maps.
The host reads public metadata in one query and saves the pinned source.
Sharing a streaming scene by script or draft stores those same version pins.
This requires no extra files or part export. The server neither fetches nor
bundles the imported pixels. The 128 MiB decoded texture budget applies to
resident levels in the View. Public pages and MCP opens recheck availability.
If a required part is withdrawn, unlisted or blocked, the scene becomes
unavailable. The View fetches visible levels and can preload the camera path 2.5 seconds
ahead. The private playback link uses the same plan for an unchanged expansion.
File and video downloads in this mode are disabled. Use the standalone CLI tile
viewer for offline capture. Scenes with unsupported parts or transformed instances use ordinary linking.

For older indexed meshes and LOD parts with shared mesh definitions, generate missing bounds offline.
From the package directory, after building ShapeScript, run the following
against a local copy or an authorized read-only export. The script prints SQL
for review. It does not write to the database. Apply the reviewed statements
to the same database before relying on streaming for older mixed scenes.
Only missing metadata on the exact pinned work and version is updated.

```sh
wrangler d1 execute shapescript --local --config ../share-site/worker/wrangler.toml --json \
  --command "SELECT p.path,p.version,p.work_id,p.data FROM part_versions p JOIN works w ON w.id=p.work_id JOIN users u ON u.id=w.user_id WHERE w.kind='shape' AND w.listed=1 AND w.hidden=0 AND u.blocked=0 AND p.path=json_extract(w.part,'$.path') AND json_extract(p.data,'$.lod') IS NULL AND (p.data LIKE '%m3d1:%' OR p.data LIKE '%lod%')" \
  | yarn -s tsx scripts/mesh-manifests.ts > manifests.sql
```

For a large exact import expansion (over 300,000 JavaScript string units), present can
send the original source, texture slot assignments and a SHA-256 digest. The View reads
each distinct pinned public definition once via `GET /api/mulmo3d/parts?ref=…&asset=source`
(up to three simultaneous requests), links locally and checks the digest before drawing.
The endpoint uses the catalog visibility checks and returns only the kind and block.
The server still validates the scene and saves the full draft. Small scenes and scripts
rewritten for speech or avatars keep the inline path.
Package updates and diagnostic `VIEW_REVISION` changes do not change it.
Keep tool results readable by cached clients. A breaking HTML, JavaScript, CSS or CSP
change needs a new cache key and a retained reader for the prior generation. A host may retain an older
URI in a conversation and check it against `resources/list` before requesting the page.
For example, ChatGPT requested 0.2.0 after 0.2.1 was deployed. The list therefore includes
the current URI first, followed by every known alias in `EARLIER_VIEW_URIS`. For each alias,
`resources/read` serves compatible HTML under the requested URI. The server logs the
known URI and build revision when it receives the read. It cannot change a host's
stored tool binding or force a host to request the resource.

If an older conversation cannot load a widget, open a published work with
`show_shapescript({shape})`. Signed-in owners can reopen a two-day draft with
`present_shapescript({draft})`, supplying the original private assets again when needed.
This uses the saved script and draft ID without extending its expiry or publishing it.
For expired drafts, present the original title and script again.

A signed-in owner's assistant can also list, read and edit their drafts (`list_drafts`,
`get_draft_info`, `get_draft_source`, `edit_draft`): see [DRAFTS.md](DRAFTS.md).

The View builds the script with the engine `check_shapescript` and the CLI use, and draws it with the
plugin View's lights. It has the model to orbit and zoom, the report's one-line summary, warnings
and skipped commands as a notice, the source with a copy button, **Download** (none for a model with a `vrm`; USDZ, GLB, STL —
made in the page, handed over through the host's `downloadFile` where it offers that; and, for a
model that speaks, its captions as WebVTT), and full
screen where the host offers it. It follows the host's light or dark theme. A model with a
`dialogue` shows its captions over the model at the time it stands at; its sound (the music, each
line's recorded `audio`, and for `speech device` the device's own on-device voice) is off until
the **Sound** button is pressed, and a line under the row says which voice speaks or why none
does.

**Studio light** is opt-in and for comparison: it swaps the default lights for an environment map
made in the page (still nothing fetched), tone mapping and a shadow on a ground under the model,
and gives all three back when pressed again (but for the map where the model has a metal, which
reflects it under the default lights too, as in the plugin's View). The model, its report and the downloads are the same
under either. To compare with the plugin's View from the same place, a host may send
`_meta.shape.camera` (`{ position: { x, y, z }, target: { x, y, z } }`): the view looks from there
in place of its fitted view (the angle of view is the same 50° in both; the frame's shape is the
host's). `yarn dev`'s **lighting comparison** button does this with `STUDIO_COMPARISON`.

Shapes that repeat (a `scatter`'s copies, what a loop builds again) are drawn as instances, one
draw call a kind, as in the plugin's View and by the same module (`createModelDisplay`; the
plugin's README, "Repeated shapes are drawn as instances", says what is left a mesh of its own
and what was measured). It is display only: the model, its report and the downloads are the same.

A model that moves (an `animate`, a `skeleton` or a `physics`, after time 0) has a row under it: **Play** or
**Pause**, the time to drag, in seconds, and `1.2 / 4.0 s`. It plays as it opens and round again,
and stands paused at the start for somebody who asked their system for less motion. It is drawn
only while it plays or something changes, as a still model is drawn only when something changes.
The playback is the plugin View's own (`createModelPlayback`; the plugin's README, "Playing
it"). A model that stands still has no such row.

A moving model whose script has a `jingle`, or a `physics` with a body that has a `sound`, also has
**Sound** there: off until pressed, then the music plays in time with the model, synthesized in the
page with nothing fetched. Pressed again it mutes. (The plugin's README, "Music: `jingle`" and
"Impacts that sound: `sound`".) Tried in Chrome, not yet inside a host's frame.

### Save Movie and GIF

In chat, choose **Open in Browser** to record a movie. Shared models open on
their own page. For private drafts, sign in with the same account if prompted.
Drafts last two days and uploaded assets last 24 hours. Nothing is published.
For models without a draft, the browser link contains the compressed source.
The link can also contain temporary asset credentials or inline textures.
Keep it private. If the compressed payload exceeds 1,450,000 bytes, use
`upload_texture` and present the model with its `texture_id`.

- **Save Movie** on the browser page records one full playthrough locally
  at 720p (default) or 1080p and starts the download in that browser.
  Video bytes stay in the browser. The file is
  MP4 where the browser's `MediaRecorder` can make one (H.264, with AAC where there is sound) and
  WebM (VP9 or VP8, with Opus) where it cannot; the file's name says which. It is 30 frames a
  second. The picture is the stage's own canvas, drawn for the recording at the size asked for
  and in the shape of the frame on screen (not stretched; a very wide frame is no wider than
  16:9 is at that height), and the size told afterwards is the **drawing buffer the browser
  really gave** (a device that cannot make a buffer so large gives less, and the movie is that).
  Where the model names no background the page's own ground is behind it: a video has no
  see-through. A VRM (an avatar, its motions and its face) is in it as drawn, since it is the same
  canvas.
- The **sound** is a tap on the sound's own audio graph (`ModelSound.tap()` in
  `@gui-chat-plugin/shapescript/sound`): what goes to the speakers goes to the recorder too, so
  the music (`jingle`), a `dialogue`'s recorded lines and the speech made for its `yomi`
  (YomiScript) lines are in it exactly as heard, ducking and all, and nothing is recorded from the
  microphone or the screen. Pressing **Save Movie** is the press that turns the sound on (for
  `yomi` it makes the speech first, which takes the time it takes, with a Cancel), and the sound is
  left as it was. A `speech device` line the device's own voice says is outside the audio graph
  and is **not** in the movie; the notice after the save says so for such a model. Captions are
  shown over the model in the page, not in the picture: **Download → Captions (WebVTT)** is the
  captions for a player.
- While it records, the **controls are held**: the play and time controls, the sound, the
  downloads, Studio light, Reset view, full screen and the camera cannot be used (`inert`: the
  keyboard too), and a strip over the model says the time and has **Cancel** (Escape does the
  same). A page that goes out of sight stops it ("keep it in view"), as does a recorder that
  fails, a playback that does not come to its end in time, a new model that replaces the one
  being recorded, the host closing the view, and a page left; each says why in the notice (but a
  replacement, which only stops). The recorder, its streams and the tap are given back however it
  ends. When it is over, or cancelled, or failed, the model is put back as it stood: its time,
  whether it was playing, its sound on or off, and its camera, its lights and its size.
- **GIF** is short, silent and looping: the first 10 seconds of the motion (the whole of a shorter
  one) at 10 frames a second, at most 100 pictures, the longer side at most 480 pixels, drawn at
  even times and made by a GIF writer of about 250 lines in the page (`src/view/gif.ts`: a palette
  of 256 colours for the whole loop by median cut, LZW, bounded in the size and number of its
  pictures). No library, no worker and nothing fetched. Cancel and the same holds apply, and
  it is put back the same way.

Not in a movie: a `speech device` line (above), the captions over the model, and anything the
page draws over it. GIF and 3D exports remain available in chat.
Run `node scripts/verify-movie-download.mjs` after building to test the chat
button, browser handoff and local recording in Chromium.

`check_shapescript` and `present_shapescript` take an optional `time`, in seconds:
`check_shapescript`'s report is then of the model's pose at that time (by the plugin's one
evaluator, `poseModelAt`; the answer says `Posed at 1 s of 4 s.`), and `present_shapescript`
sends it as `_meta.shape.time`, where the view opens standing, paused, in place of playing.
Without `time` both are what they were: the first pose, and a view that plays as it opens. A time
past the end is the last pose; one that is no time is refused (`INVALID_ARGUMENT`); a model that
does not move is as without one. **Download** gives the model as it stood when the format was picked,
playing or not: the time is read at the click, and the file is made from a model of its own, so
the one on screen plays on. For a model that moves the menu also has **USDZ (animated)** and
**GLB (animated)**: the same file, which plays the whole motion as well (the plugin's README,
"The whole motion in a GLB or a USDZ"). `share_shapescript` and `show_shapescript` take no time.
(The plugin's README, "At a time".)

A script's own `light` blocks light the model here as in the plugin's View (a subset of
upstream's, in the plugin's README under "The script's own lights": `color` with its alpha as
the brightness, `position`, `orientation`, `spread`, `penumbra`; ambient, directional, point and
spot). Add `shadow true` inside a non-ambient light to cast shadows between opaque meshes during playback. Ambient lights are added to the default lights and any other kind takes their place, up
to 8 of them. **Studio light** overrides them, and pressing it again gives them back as they
were. What is not used of a light is in the notice. The report and the downloads do not change.

Where the camera stands is by the module the plugin's View uses too (`createViewerCamera`; the
plugin's README, "Where the camera stands", has the rules in full). First to last: the user's own
turn, pan or zoom, kept while the model is up; the host's `_meta.shape.camera`; the script's own
`camera` block, where it has one (its `position`, `orientation` and `fov`, 60° where it names
none as upstream: a subset of upstream's, in the plugin's README under "The script's own camera"; what is not used of it is in
the notice); the fitted view, which holds the whole model in the narrower of the frame's two
angles of view whatever its size and wherever it stands. **Reset view** goes back to the host's
viewpoint, to the script's camera where the host sent none, or to the fitted view where the
script has none. A model put up in place of another starts from there too. When the frame
changes shape (full screen, a narrow column) a fitted view is fitted again and any other steps
back along its own line, so what was in sight stays in sight.

A script is drawn only once the tool has answered that it was sent. On ChatGPT the view also reads
`window.openai.toolResponseMetadata`, which may fill after the standard messages or in place of
them.

## The bundled avatar

One VRM character is bundled, named and never addressed by a script (others come from the
[Avatar Library](#avatar-library-references)):

```
camera {
    position 0 1 3.5
}
vrm "Ani.vrm" {
    motion "Salsa.vrma" speed 1 repeat 2
}
```

The motions are `Salsa`, `Walk`, `Run`, `Jump`, `Leap`, `Talk`, `Explain` and `Charleston`
(`.vrma`), or a `dance` in place of one. No URL and no local file of the user's is taken, a
script places at most 4 avatars. A [`dialogue`](#speaking-dialogue) moves her mouth. She faces +Z.

- **The server** has no copy and decodes nothing. `check_shapescript` builds the script with a
  stand-in figure (`src/standin.ts`) and motions of the same length, so names, syntax and timing
  are checked; the report's sizes and counts are the stand-in's, which it says, and it sets
  `structuredContent.standIn`.
- **The view** (in a conversation and on a shared page) fetches what the script asks for from
  `https://share.mulmocast.com/assets/<ANI_COMMIT>/vrm/`
  (`src/ani.ts`), each file once, and loads it with the
  plugin's `loadVrmLibrary`. A file that cannot be had is said, with **Try again**. Her toon
  materials are lit by one directional light and a little ambient, unless the script has `light`s
  of its own. The motions are credited under the model, with a link to `credits.txt`. There is no
  **Download**: no export writes a VRM.
- **What a host must allow:** `connect` to `https://share.mulmocast.com` and `blob:`, and `blob:`
  resources (the loader's textures). `resources/read` asks for both.

The files are in [receptron/mulmocast-media](https://github.com/receptron/mulmocast-media)'s
`vrm/`: `Ani.vrm`, the eight `.vrma` and `credits.txt`, served by share.mulmocast.com at the one
commit `ANI_COMMIT` names, so a change there does nothing here until that is moved (with `ANI_MOTION_SECONDS`, which the
server checks a script by, and the motion numbers below). A host's frame with these files has not
been tried yet.

### Blending repeats

To smooth a change of pose between cycles, overlap them in playback seconds.
For example, `motion "Walk.vrma" speed 0.86 repeat 2 loopBlend 1.55 plant 1`
takes about 10 seconds. Choose an overlap where both cycles have the same supporting foot.
The rotations and hips blend first, then the engine stabilizes foot contacts.
The overlap defaults to zero and can be at most half a cycle. A positive value requires
at least two cycles. Place camera and layer keys within the new duration
`repeat * clipDuration / speed - (repeat - 1) * loopBlend`.

### Foot contacts (`plant`)

```
vrm "Ani.vrm" {
    motion "Walk.vrma" speed 1 repeat 1 plant 1
}
```

`plant` (0 to 1, default 0: off) goes on a `motion` line and stabilizes foot contacts by leg IK,
to reduce sliding in a VRM Animation. It is not full-body IK (it does not move the hands,
balance the body or avoid collisions) and does not guarantee that no foot slides or sinks. The server's stand-in cannot show
its effect. `get_motion_info`'s numbers are of the raw motion, without it.

### Layers

```
vrm "Ani.vrm" {
    motion "Walk.vrma" plant 1
    layer "Explain.vrma" upper start 0.5 duration 3.5 blend 0.35
}
```

A `layer` plays another of the motions on part of the body over the base `motion`:
`layer "<file>.vrma" <mask> start S duration D [blend B] [weight W] [speed V] [mode override|add]`.

- **Mask.** `upper`, `arms`, `leftArm`, `rightArm` (the character's own side) or `head`. Only those
  bones' own turns change, and the layer never moves the hips over the ground.
- **Time.** `start` and `duration` are required, in seconds within the base motion. A layer motion
  shorter than the duration holds its last pose. `start` plus `duration` must not pass the base
  motion's end, as played. At most 16 `layer` lines for one `vrm`, and none over a `dance`.
- **Options.** `blend` fades it in and out (default the smaller of 0.25 and `duration`/4), `weight`
  is 0 to 1 (default 1), `speed` 0.1 to 10 (default 1), `mode` is `override` (default) or `add`.
- **Order.** After `plant`, before gestures.

A layer takes only the motions listed above: any other name or a URL is refused, and nothing is
fetched for it. `get_motion_info`'s numbers do not include layers.

### Gestures

For a speaking character, put the resting pose first. The idle layer relaxes
the arms when there is no motion clip and adds subtle breathing. Set its
intensity from 0 to 1. Omit it for a still pose.

```shapescript
// @yomi [{"speaker":"Ani","at":0.5,"accent":"おはよう:2","words":[{"text":"おはよう","reading":"おはよう"}]}]
camera {
    position 0 1.43 2
    target 0 1.32 0
    fov 0.235
}
vrm "Ani.vrm" {
    name "Ani"
    idle natural duration 4 intensity 0.4
    gaze camera duration 4 lag 0.12
    gesture wave right on "おはよう" offset -0.3 duration 1.6
    gesture bow start 2.4 duration 1.2 weight 0.5
}
```

For gesture, gaze or reach, `on "word" occurrence 2 offset -0.2` replaces
`start`. The optional occurrence counts literal matches in that speaker's
lines, starting at 1. The optional offset is in seconds. The cue uses the
start of the tagged word after synthesis. Silent previews and lines without
matching timing tags use a text-based estimate. A gaze lag lets eyes lead
the head as a gaze begins.

Use `present`, `chest`, `explain`, `think` or `beckon` with a side.
Use `open`, `shrug`, `bow`, `clap` or `surprise` without one.
For motion sequences, follow a motion line with
`then "Salsa.vrma" blend 0.4 speed 1`. Up to 16 clips can overlap by
at most half the shorter clip's playback length per transition.

`gesture` lines in a `vrm` block add to a `motion` or a `dance`, or move her on their own:

```
vrm "Ani.vrm" {
    motion "Walk.vrma" repeat 2
    gesture wave right start 0.5 duration 2
    gesture nod start 3 duration 1
    gesture bone "head" start 5 duration 2 {
        key 0 orientation 0
        key 1 orientation 0.1 0 0
        key 2 orientation 0
    }
}
```

`wave` and `point` take `left` or `right` (the character's own side); `nod` and `shake` take none.
The syntax is the plugin's, and `get_shapescript_guide` gives it. The server's stand-in checks
names and timing on a figure that has every humanoid bone; it cannot tell whether an avatar's own
file has an optional one (a finger, a toe, the jaw): the view, which loads that file, refuses a
`gesture bone` it lacks. `get_motion_info`'s numbers do not include
gestures.

### Face

```
vrm "Ani.vrm" {
    motion "Talk.vrma"
    face {
        blink every 3
        key 0 expression happy mouth rest
        key 0.5 mouth a weight 0.65
        key 0.9 mouth rest
        key 1.5 expression neutral
        key 2 wink left
    }
}
```

`face` goes beside the `motion`: `blink every S` or `blink none`, and `key T` (seconds) with
`expression neutral|happy|smile|relaxed|sad|angry|surprised`, `mouth a|i|u|e|o|n|rest`, `wink left|right`
or `blink`. No `hands`. It drives the avatar file's
VRM 1.0 morph target binds; the server's stand-in has no expressions, so a successful check does
not show that anything is visible on a face.

Use `key 1 expression surprised weight 0.6 mouth o weight 0.35` to soften a reaction. Each weight
ranges from 0 to 1 and defaults to 1. Some expressions already open the mouth. Use `mouth rest` to
remove the vowel. Use `expression neutral` before a wink if a smile closes both eyes.

Expression and mouth keys hold independently and fade over 0.1 s. An avatar without its own
`smile` uses half of `happy`. The default blink interval is about four seconds. With a jingle you
can also use `key beat 2` or `key bar 1`.

### Speaking (`dialogue`)

```
dialogue {
    speech device
    line "host" at 0.5 "こんにちは!"
    line "host" at 2 "Welcome to our little stage."
}
vrm "Ani.vrm" {
    name "host"
}
```

A `dialogue` at the root, above a `vrm` whose `name` its lines say, moves that avatar's mouth with
no new syntax, with or without a `motion` or a `face`. The timing is a `rig anime`'s (the plugin's
README, "Characters that speak"): kana a mora each, English only approximately, and a line's
recorded `audio` opens the mouth only where it is voiced. During a line its shapes take the place
of the face's `mouth` keys.

- **Sound** is off until the button is pressed. `speech device` is optional: it speaks only where
  the browser inside the host's frame offers an on-device voice, which has not been checked in
  ChatGPT or Claude, and the mouth is not synchronized to it. Otherwise the line is captions.
- **YomiScript** requires the optional speech service below. Where it is unavailable, use
  an existing recording with its kana `reading` or explain the limitation. Ask before switching
  to a device voice.
- **What shows** depends on the vowel binds of the avatar's file. The server's stand-in has no
  expressions, so a successful check does not show a mouth moving.

#### Japanese speech (`yomi`, opt-in)

When the deployment provides `McpEnv.yomi`, pass an array of lines as the `yomi` argument to
`present_shapescript`. The production host prepares an accented YomiScript plan and the browser synthesizes it. For a VRM named `Ani`,
the following value starts a greeting half a second into the scene.

```json
[
  {
    "speaker": "Ani",
    "voice": "aya",
    "at": 0.5,
    "accent": "おはよう:2",
    "words": [
      { "text": "おはよう", "reading": "おはよう" },
      { "text": "。", "reading": "" }
    ]
  }
]
```

For browser synthesis, set `voice` on each line to `saya` (紗耶), `aya` (彩), `akane` (茜),
`tsubaki` (椿) or `eri` (絵里). Repeat it for the same character. Omission retains cast presets
and otherwise defaults to Saya. Use numeric accents for Chibi. Detailed pitch contours select Kokoro. The client keeps the choice in the script. Hosts returning
recordings or fixed token timings require omitting this field.

Give one accent per phrase, e.g. `明日は:3 休みです:0`. Older requests that omit accents
use level pitch per word. With the view reader, a line can instead supply `ys` alone alongside
`speaker` and `at`, e.g. `ja /<a:2>ohajoɯ<t:おはよう。> ↘/`. Only the speech fields go to the reader.

The server writes a `dialogue` above the script with each line's text, kana reading and speech, so
a `vrm` named as the `speaker` moves its mouth. `McpEnv.yomi` answers, for each line, a compact
`YomiPlan` (written as `yomi "…"`, with `ids` and `steps` for v1 only, which stays editable in the shared script;
the view makes its sound in the page, see the plugin's README) or, as before, a recording's base64
text (16 kHz mono µ-law). **Sound is off until the user presses the view's sound button.** The script must have no `dialogue` of its own. A call that
cannot be said is refused: the device's voice and captions are never put in its place.

A host that shows no `yomi` argument (older ChatGPT shows only `title` and `script`) can ask with
the script's first nonblank line, `// @yomi ` and then the same array as JSON on that one line. The
line is left blank in the model. No other comment asks for speech. `check_shapescript` validates it
and synthesizes nothing.

```
// @yomi [{"speaker":"Ani","at":0.5,"accent":"おはよう:2","words":[{"text":"おはよう","reading":"おはよう"}]}]
```

- **Limits** are 3 lines per call and 40 words per line. A word can have 48 text characters and
  64 reading characters. A line can have 80 text characters and 120 reading characters.
  Exclude double quotes, backslashes and control characters. The original source is at most 200,000 bytes, which holds about 9 seconds of recording; plans are far smaller, and are held to 12 s a line and 40 s a model.
- **Privacy**: only words and accents or inline YomiScript are sent to the YomiScript service
  at share.mulmocast.com. A plan's sound is made in the viewer's page; a recording's, by the
  renderer with the service's player page. Either is part of the
  model: it is in the view, in the draft of a signed-in user (two days), and in a model they share
  from that draft, where anybody can hear it.

### Gaze

```
animate {
  name "orb"
  key 0 position -0.6 1.5 1.5
  key 5 position 0.6 1.5 1.5
  sphere { size 0.1 }
}
vrm "Ani.vrm" {
    motion "Talk.vrma"
    gaze target "orb" start 0 duration 5 blend 0.3 weight 1
}
```

A camera skipped for its `fov` (half-turns, above 0 and under 1), or a `gaze camera` with no
positioned camera, is refused by `check_shapescript`.

`gaze` turns the head, neck and eyes, within their limits, toward a named object of the script
(here `"orb"`), followed as it moves, or a point (`gaze target 1 1.5 2 duration 5`), in world
space. `duration` is required; `start` is 0, `blend` the smaller of 0.25 and a quarter of the
duration, and `weight` 1 by default. A `vrm` takes one. A check with the server's stand-in does
not show where the character looks.
Use `gaze camera duration 5` to follow the position keys of a scripted camera.
Moving the viewer camera by hand has no effect on the gaze.
Eye tracking needs eye bones. If an avatar uses only expressions to move its eyes,
the head can still turn. A target directly behind the character releases the gaze.

### Reach

```
animate {
  name "orb"
  key 0 position 0.25 1.2 0.3
  key 5 position 0.4 1.4 0.25
  sphere { size 0.08 }
}
vrm "Ani.vrm" {
    motion "Talk.vrma"
    reach left target "orb" start 0 duration 5 blend 0.3 weight 1
    reach right target -0.25 1.3 0.32 duration 5
    gaze target "orb" duration 5
}
```

`reach left|right` moves that wrist (the origin of the hand bone) toward a named `animate` block
(here `"orb"`, with `name` on the `animate` itself), followed as it moves, or a point, in scene
coordinates, by turning the upper and lower arm. `left` and `right` are the character's own sides,
and each arm takes one. `duration` is required; `start`, `blend` and `weight` default as for
`gaze`. A target out of the arm's reach is clamped. Nothing is grasped, and collisions are not
avoided. `reach` does not turn the head: a `gaze` at the same target does. A check with the
server's stand-in does not show where a hand goes.

### Avatar Library references

A published VRM of the Avatar Library is placed by its immutable reference, with the same
motions (or a `dance`):

```
vrm "avatars/<id>/<version>/<sha256>.vrm" {
    motion "Walk.vrma"
}
```

`<id>` is 16 lowercase hex digits, `<version>` is `x.y.z` in numbers (no leading zero, no
pre-release) and `<sha256>` is the file's, 64 lowercase hex digits (`isAvatarRef`). There is no
alias such as `latest`, and no URL is accepted. The view (and a host's own animation renderer) fetch
`https://share.mulmocast.com/<reference>` and load the file only where its SHA-256, by WebCrypto,
is the one in its name; the view follows no redirect for it. That origin must answer any origin
(CORS). The server fetches nothing: its stand-in checks the form of the reference, not that the
file is there. `get_motion_info`'s numbers are Ani's: of other avatars it answers only a file
[verified to move the same](#how-she-moves-get_motion_info).

### "Ani" where the library is searched

With `searchAvatars`, "Ani" means the library's avatar `7ee8fce67a9c0680` (by snakajima), not an
avatar of that name and not the bundled `Ani.vrm`: the instructions, tool descriptions and guide
say so. A new script given to `check_shapescript`, `present_shapescript`, `render_frames` or
`share_shapescript` may write `vrm "Ani"`. The server asks `searchAvatars("", id)` once and pins
the highest version marked `visibility: "public"` before anything reads the script; the answer
(`structuredContent.script`), the view, the draft and the shared model carry the pinned script. If
no valid version can be had, the call fails: the bundled file is never put in its place.

`Ani.vrm`, pinned refs, drafts and shared models stay as written. Without `searchAvatars`,
`vrm "Ani"` is not a name. `get_motion_info`'s numbers are measured on the bundled `Ani.vrm`; for
the library's Ani see its `model` below.

### How she moves: `get_motion_info`

`{ motion: "Jump.vrma", sampleInterval?: 0.1, bones?: [...], model?: "Ani.vrm" | "Ani" | ref }` answers JSON
text: `duration`, `hipsDisplacement` (end minus start), `events` (`takeoff`, `apex`, `landing` in seconds, and `apexPosition`),
and `samples`, each a `time`, a `groundClearance` and the asked bones' `[x, y, z]`.

- **Frame.** Metres, in the world of a script that places her with nothing: y up, ground at y 0,
  she starts facing +Z. Positions are bone joints, not the surface.
- **Time.** One play at speed 1. `sampleInterval` is 0.05 to 2 s (default 0.1), from 0, and the
  end is always the last sample. Values are interpolated linearly between frames stored at 60 a
  second.
- **Bones.** By default `hips`, `head`, `leftFoot`, `rightFoot`; also spine to neck, shoulders,
  arms, hands, legs and toes (`src/motionBones.ts`). Samples × bones is at most 2000.
- **Events.** `groundClearance` is the lowest point of her shoes (the vertices skinned mostly to
  feet and toes) above where it is when she stands with no motion. Airborne is over 0.03 m
  (standing motions stay under 0.02). Of the longest airborne stretch of 0.1 s or more, at 60
  frames a second: `takeoff` is its first frame, `landing` the first frame back down, `apex` the
  frame between with the highest hips, and `apexPosition` the hips' `[x, y, z]` at that frame,
  given whatever `bones` asks for. null where there is none; a run's short flight counts.

The numbers are in `src/motionData.ts`, generated with the engine's own loader and posing in a
headless Chrome from a clone of the media repository (nothing is fetched), with each file's
SHA-256:

```bash
yarn build   # at the root
yarn workspace @gui-chat-plugin/shapescript-mcp motion-data <mulmocast-media clone>
```

Run it again when `ANI_COMMIT` or the engine's retargeting of a VRM Animation changes.

**Which model.** Omitted or `"Ani.vrm"` is the bundled file. `"Ani"` asks `searchAvatars` for the
latest public version of the library's Ani; an exact ref of hers needs no lookup. Both are answered
only where the file's SHA-256 is a verified one (`src/motionEquivalence.ts`: version 0.20.1,
`79027667…`, 0.20.2, `d3f4d2b0…`, and the latest, 0.21.0, `986941fb…`), and the answer adds `resolvedRef`, `sha256`, `verification` and `caveats`. Any other
version, avatar or name is refused. To verify a file, without writing anything:

```bash
yarn workspace @gui-chat-plugin/shapescript-mcp motion-data <mulmocast-media clone> --verify <avatar.vrm>
```

It poses that file in place of `Ani.vrm`, compares all eight motions with the stored ones and exits
1 where any differs. The equivalence is pinned to the data's media commit and file digests, and
lapses when those change. Data generated again from the same files (after a change to the engine's
retargeting) has the same ones: verify again then.

## Looking at motion: `render_frames` and `animationReview`

**Not deployed.** share.mulmocast.com gives no `McpEnv.animation` and runs no render service, so
neither tool is offered there: an agent draws its frames with
[the CLI](#the-cli-get_mulmo3d_cli). This section, and the private renderer under it, are for a
host of its own that supplies a renderer, and for `yarn dev` on this machine.

Offered only where the deployment gives `McpEnv.animation`, a function that does a job in a real
browser. The server has no WebGL and no VRM loader; it sends the job as data (the script, its
pictures, times and a size) to `animation.html`, which builds it with the view's own stage,
camera, lights, textures and avatar loader.

- **`render_frames`** `{ script | draft, times, width?, height? }`: 1 to 6 times (0 to 300 s; past
  the end is the last pose), tiles of 64 to 512 pixels (512×384), one PNG in time order, each tile
  labelled. A single time may be up to 1280 a side (1280×720, say), for a close look at one
  moment; two or more times stay at 512, whatever the times are. `draft` is a signed-in user's
  own draft; nothing is published. It also takes `textures`, `frontImage` and `sideImage`.
  - **`compareWith`** (optional, off unless given): a reference PNG as base64 text. A second
    picture then follows the frames, the reference beside them under `REFERENCE` and `RENDER`
    labels. No address is fetched, and nothing is kept. See the engine's
    [COMPARE.md](../shapescript/COMPARE.md).
  - **Automatic warnings** (`src/frameAdvice.ts`), from the frames already answered and nothing
    more asked of the renderer. `structuredContent.warnings` is a list of
    `{ kind, frames, times, message }` (`frames` counted from 1 as the tiles are labelled, `times`
    the seconds drawn), beside the `duration` and `frames` it always had; the text gains one
    `Automatic warnings (advisory…)` paragraph after what it said before, only when there is one.
    - `dark` / `white`: at least 90% of a frame near black (luma ≤ 5) or near white (≥ 250), or
      its mean luma under 12 or over 243.
    - `clipped`: at least 25% near white (highlights) or 60% near black (shadows).
    - `identical`: frames the same pixel for pixel at different drawn times. A time asked twice,
      or two times past the end (both the last pose), is one time and does not count.
    - The near-black and near-white shares are the renderer's own `metrics` where it gave them;
      the mean and the comparison are read from the sheet's pixels. `warningsChecked` lists what
      was looked for (`"exposure"`, `"identical"`): a sheet that cannot be read, or is not laid
      out as `animation.html` lays it out, is not compared, and an empty `warnings` then says
      nothing about it.
    - All of it is advice to confirm in the picture. A night scene is dark on purpose, a plain
      white backdrop reads as clipped, and identical frames show a hold, a motion that has not
      begun or is over, or movement out of view: not that playback froze.
  - **Overlay warnings.** Where the script has `overlay`s, each of `structuredContent.frames`
    also has `overlays`, read at that frame's time, camera and shape (the engine's
    `reviewOverlays`), in pixels of a frame 1080 high and with overlays numbered from 1 in the
    script's order: `outOfFrame` (text or a counter past an edge, and by how much), `collisions`
    (two texts whose boxes overlap) and `unanchored` (an `anchor` whose part is behind the camera
    or missing). The words say the same as an `OVERLAY WARNING` beside the frame's time, or that
    nothing was found. Boxes, not glyph outlines; shapes, charts and images are not judged; one
    shape a call, so ask again at 512×288, 384×384 and 288×512 for a film cut three ways. A
    renderer built before this answers frames without `overlays`, and nothing is said of them.
- **`check_shapescript` `animationReview: {}`** (or `{ width, height }`): samples the motion 30
  times a second, at most 240 samples (a longer motion is sampled more coarsely, and warned of),
  and answers `structuredContent.animationReview`:
  - `cameraCoverage.fullyVisible`: whether every vertex of each VRM avatar was in the frame of the
    opening camera (the script's, or the fitted view) at this view shape. `null` with no avatar.
  - `feet.contacts`: shoe vertices more than 2 cm below y = 0 or inside a named `cube` (any
    rotation or size; also one passed through between two samples), with `minClearance` above each
    upright box. A named shape that is not a box is listed in `feet.notChecked`.

**Motion blur.** A script whose `postprocess` block has `motionBlur` (0 to 1 of a 1/24 s frame,
off by default) is drawn with it by the view and by `render_frames`, which share the stage: a
frame at `t` is the mean of up to 8 draws of the scene (`MAX_MOTION_BLUR_SAMPLES`; `motionBlur
0.5` draws 4) at times from the shutter's opening up to `t`. The times depend on `t` alone, so a
tile of `render_frames`, a scrub and a frame played through are the same picture. The shutter
does not open before the last `cut` key of the `camera` or a `light`, or before 0: the frame at a
cut and the first frame are sharp. The samples are stood by the playback's `sample`, not by a seek:
the time shown, the listeners and the sound's clock are untouched, and the model stands at `t`
after the draw. `overlay` text is drawn after it, sharp. A script without the field is drawn once,
as before. `scripts/verify-motion-blur.ts` draws these in a real browser (after `yarn build`).

**What it does not do.** Sampled times only. Not the user's own turning of the camera, and not
whether something hides the avatar. Only VRM avatars (not rigs), only their shoes (not legs or
body), only the floor plane y = 0 and named boxes, by vertices: a thin edge can slip between them.
A jump of more than 0.5 m between samples (a repeat starting over) is not read as travel.

**A renderer.** `scripts/animationHost.ts` is one with puppeteer, for this machine (`yarn dev`
uses it): the page's requests are answered by Node, only for the files at `ANI_COMMIT` and Avatar
Library references, one job at a time in a browser of its own, ended after 120 s. It is not part of the published package.
`serviceAnimationHost(service)` POSTs the job as JSON to a service the deployment trusts, which
answers the same JSON a page does (`WireResult`); share.mulmocast.com has no such service.
It asks once, waits 150 s, and reads at most 16 MB. A 429 or 503 is a `RendererBusyError` with the
answer's `Retry-After` (15 s where it names none), which an `AnimationHost` of your own may throw
too: `render_frames` then says the renderer is busy and when to call again
(`structuredContent.error`: `RENDERER_BUSY`, `retryAfterSeconds`), and `animationReview` answers
`{ status: "busy", retryAfterSeconds }`. A host is also given `{ signal }`, aborted when the
caller has gone ([RENDER-REVIEW.md](RENDER-REVIEW.md)).

```bash
yarn build   # at the root
yarn workspace @gui-chat-plugin/shapescript-mcp verify-animation <out dir> [mulmocast-media clone]
```

### A private renderer over HTTP

`scripts/renderServer.ts` serves that renderer to a deployment that has no browser. None runs for
share.mulmocast.com; it is kept for a host of its own. It runs from a checkout of this repository
(with its dev dependencies, puppeteer among them):

```bash
yarn build   # at the root
export RENDERER_TOKEN=$(openssl rand -hex 32)
yarn workspace @gui-chat-plugin/shapescript-mcp render-server
```

- It listens at `127.0.0.1:8792` (`RENDERER_HOST`, `RENDERER_PORT`), in plain HTTP: put a TLS
  proxy in front for anything beyond the machine, and keep it private.
- It does not start without a token of 32 characters or more. `POST /` with
  `authorization: Bearer <token>` and an `application/json` job is all it answers, with a
  `WireResult`. Errors say only what kind they are; the cause is logged on the machine.
- A job is at most about 6 MB. One is drawn at a time, for 120 s at most; up to three more wait
  their turn in order, each for 20 s at most. One past either bound is not begun: 503
  `{ "error": "busy", "retryAfter": n }` with `Retry-After: n` (seconds, from how long jobs have
  lately taken). A job whose asker closed the connection leaves the line, or has its browser
  closed. See [RENDER-REVIEW.md](RENDER-REVIEW.md) for the whole path and its numbers.
- Run it as an ordinary user, so Chrome's sandbox works. No flag turns the sandbox off.

**Speech.** Started with `RENDERER_YOMI=on`, the same server answers `POST /yomi`
(`{ "lines": [{ "words": [{ "text", "reading" }] }] }` → `{ "audio": [base64] }`) with the same
token, one job at a time (503 otherwise). It sends the words to
`https://share.mulmocast.com/mcp/yomiscript`, then opens the YomiScript player page in a browser of
its own and runs that page's worker, so **it runs that service's code**. Without the variable the
path is 404.

## Serving it

```ts
import { serve } from "@gui-chat-plugin/shapescript-mcp";

// Anywhere a Request is answered with a Response. `view` reads this package's
// view.html however the deployment keeps files.
export const onRequest = (context) =>
  serve(context.request, { view: () => readViewHtml() });
```

`serve` is stateless JSON-RPC over HTTP: one POST, one JSON answer, no session and no stream. It
answers `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, and
empty lists for prompts and resource templates.

`McpEnv.allowedOrigins` names the origins a browser page may call the server from; a request that
names another `Origin` gets 403, and one with none (an assistant's host, calling from its servers)
is always taken. Left out, any page may call, which suits a public server that keeps nothing. The
dev server names its own and listens on this machine alone.

`McpEnv.viewDomains` lists origins for the view's content security policy, for a deployment that
serves a view of its own that loads from somewhere. The shipped view needs none beyond the
bundled avatar's, which are asked for by themselves.

`McpEnv.textures` are the pictures a script's `texture "name"` may draw, by name:
pixels the deployment holds in memory (`{ width, height, data }`, RGBA bytes from the top row;
the plugin's README, "Textures", says what is drawn and how). Texture names never
authorize file or network access. The generated `test-pattern` needs no deployment.
The view checks dimensions and pixel budgets before decoding. Ordinary inline pictures
use up to 4 MiB (`MOST_VIEW_TEXTURE_BYTES`). Explicit surface maps and imported part
images count toward the 128 MiB combined budget described under [Surface maps](#surface-maps).
A missing ordinary texture is reported and the shape uses its colour. Mesh downloads
do not bake these maps. A shared page loads the published maps from permanent storage.

The view is declared both ways: the MCP Apps fields (`_meta.ui.resourceUri`, `_meta.ui.csp`) and
ChatGPT's own keys (`openai/outputTemplate`, `openai/widgetCSP`, `openai/widgetDomain`,
`openai/toolInvocation/*`). The view's address carries the package version
(`ui://shapescript/view-<version>.html`), so a host that keeps a view by its address fetches a
new release.

## The CLI: `get_mulmo3d_cli`

The engine has a command line (`mulmo3d`, its `dist/mulmo3d.mjs`: one ESM file for Node 22+) and a
skill that tells an agent how to use it (`skills/mulmo3d/SKILL.md`). An assistant with a terminal
gets both through this server, without npm. The tool is offered where a deployment gives
`McpEnv.cli`; it needs no site, no database and no sign-in of its own.

With `McpEnv.cli` the server's `instructions` gain one line, near their beginning, and the tool's
description says the same: an agent with a shell and Node 22+ prefers the CLI. It keeps the scene
as a local `.shape` file and checks it with the CLI (and renders it, where Puppeteer is
installed) rather than calling the server for every change, then calls `present_shapescript` as
usual. That parses the script and hands it to the View, which draws it in the user's browser. An
uploaded asset may still have to pass validation. No picture goes back to the assistant, which is
told never to say it saw the user's View. Syntax still comes from the guide and
`search_features`. With no shell or Node 22+, or when the CLI cannot be fetched, the assistant
uses `check_shapescript` for diagnostics and `present_shapescript` for the user. Without
`McpEnv.cli` neither the line nor the tool is there: the instructions are what they were.

The CLI is where an agent's frames come from. share.mulmocast.com has no render service and
draws no thumbnails or shader swatches on a server. A standalone host of this library may still
supply an animation renderer of its own (`McpEnv.animation`).

```ts
import { assetsCli, serve } from "@gui-chat-plugin/shapescript-mcp";

// `node scripts/cli-kit.mjs <dir>/mulmo3d` wrote the directory (after the engine's build):
// mulmo3d.mjs, SKILL.md and manifest.json. `fetch` reads this server's own static files by
// path; `origin` is where the same paths are public (left out: no address, chunks only).
serve(request, {
  view,
  cli: assetsCli({
    fetch: (path) => readStatic(path),
    origin: "https://example.com",
  }),
});
```

- **With no arguments** it answers a short text and `structuredContent`: the engine's `version`,
  and for each file its `name`, `bytes`, `sha256` (hex), `integrity` (`sha256-…`), `mimeType` and
  `url`, then the commands (`check`, `render`, `movie`, `audio`) and what each needs. A host that
  says MCP 2025-06-18 or later (`MCP-Protocol-Version`) also gets a `resource_link` for each
  file. Only the manifest is read for it.
- **With `file`** (`mulmo3d.mjs` or `SKILL.md`, no other name and no path) it answers one chunk,
  for a client whose MCP connection is its only way out: `offset` (0), `length` (65,536; at most
  262,144 bytes), `encoding` (`base64`, or `utf8` for text, which ends a chunk on a character)
  and optionally the file's `sha256`, refused once the file has changed. The answer is two
  texts, the chunk's facts as JSON (`file`, `offset`, `length`, `total`, `next` or null,
  `encoding`, `chunkSha256`, `sha256`; also `structuredContent`) and the data. The whole file
  is checked against the manifest before any of it is answered.

The files are never in the server's script: `scripts/cli-kit.mjs` copies them to a directory a
deployment serves as static files, and the server reads them only through `fetch`. A `CliKit`
of a deployment's own is `{ manifest, read? }`; without `read` the files are only downloaded.

## Sharing

The conversation View offers **Publish** on a successfully drawn presentation
when sharing is enabled. It shows the title, publication scope and CC BY 4.0
terms in English or Japanese. Confirmation calls `share_shapescript` through
the host using the draft and texture ID when available. Other presentations
send their script, and only the surface image if one is present. The title
can be changed without rewriting the draft. When a title already exists, the
server returns `structuredContent.conflicts`. The user must choose a new copy
or a specific replacement and confirm again. Shared pages have no Publish button.

A model is shared at a site that keeps what people make with these servers: one account, one page
for a maker, a model beside whatever else they shared. The site is
[`@gui-chat-plugin/mcp-site`](../mcp-site); this server is one of its MCP servers, and the 3D
model one of its kinds:

```ts
import { site, type Site } from "@gui-chat-plugin/mcp-site";
import { serve, shapeKind } from "@gui-chat-plugin/shapescript-mcp";

const SITE: Site = {
  // its name, its scope, its asking: see mcp-site
  servers: [
    {
      path: "/mcp/mulmo3d",
      name: "Mulmo3D",
      about: "3D models, as text.",
    },
  ],
  kinds: [shapeKind(view)],
};
if (pathname === "/mcp/mulmo3d")
  return serve(request, { ...env, view, site: SITE });
return (
  (await site(request, env, SITE)) ?? new Response("not found", { status: 404 })
);
```

With `McpEnv.site`, a database (`McpEnv.db`) and an X app's id (`McpEnv.xClientId`):

- **Sharing** asks three things before anything is published: the user signed in (called for
  nobody, `share_shapescript` answers with `mcp/www_authenticate`, and the host shows the way to
  connect), their agreement to CC BY 4.0 (`acceptLicense: true`, which the assistant passes only
  after asking), and — when they already shared a model of the same title — whether this is a
  newer one (`update`: the same address) or another (`fresh`). `present_shapescript` answers
  somebody signed in with a `draft` id, so a long model is shared without being sent twice. A
  script is built again when it is shared. No card is drawn for it: where its address is posted,
  it shows words alone.
- **A shared model's page**, `/<the maker's X handle>/<id>`, is the view's own page with the model
  written into it, so it looks as it does in a conversation. Under it: whose it is, the licence,
  Report, and for its maker signed in, Take off my page and Delete.
- **`show_shapescript`** opens a 3D model by its address or id. What is shared there of another
  kind is said to be that, and not opened.

Each tool says who it is for in `securitySchemes` (and the same in `_meta`): `oauth2` for
sharing and uploads, `noauth` and `oauth2` for showing, `noauth` for the rest. With
`McpEnv.mustSignIn` the server answers no request without a token (401 before the body is
read), and every tool declares `oauth2` only.

Without `site` and `db` the server keeps nothing, as before; with them and no `xClientId`, what
was shared is shown and nothing new is. The site these models are shared at is
[`packages/share-site`](../share-site).

## Trying it

```bash
yarn build   # the view, then the server
yarn dev     # http://localhost:8791
```

- `http://localhost:8791/` is a **stand-in host**: a page that calls the server as an assistant
  would and shows the view in a sandboxed frame, speaking the host's half of MCP Apps. Use it to
  work on the view without ChatGPT.
- Sharing works there with nothing outside this machine: the database is SQLite in memory, and X
  is answered by the dev server, so whoever signs in is `@dev_maker`. Tick "as @dev_maker" for the
  stand-in host to call as them, as a host does once somebody connected.
- `http://localhost:8791/mcp` is the server. To try it in ChatGPT, put it behind an HTTPS tunnel
  and add `https://<tunnel>/mcp` as a custom MCP server (developer mode).

## Where it is live

Add **`https://share.mulmocast.com/mcp/mulmo3d`** as a custom MCP server in ChatGPT
(developer mode) or Claude and select OAuth. The hosted server requires sign-in with X when
you connect, before any tool is used: creating and viewing models needs it too, not only
sharing. See [the hosted site](../share-site) for deployment details.

Existing connections to `https://share.mulmocast.com/mcp/shapescript` and
`https://shapescript.mulmocast.com/mcp` continue to work. Each URL has its own OAuth
resource identifier. If you switch URLs, authorize the new connection separately.

## Surface maps

### Multiple PNGs in one scene (MCP 0.28.0+, CLI 8.42.0+)

Give each surface a name in the script, such as `cube { texture "wall.png" }`
and `sphere { texture "globe.png" }`. Preview the same file locally with
`mulmo3d render scene.shape --texture wall.png=wall.png --texture globe.png=earth.png -o preview.png`.
Repeat `--texture NAME=PATH` for every local PNG on each CLI invocation.
For `check_shapescript`, `present_shapescript` and an authorized `share_shapescript`,
include this field with the actual PNG bytes encoded as Base64:

```json
{
  "textures": [
    { "name": "wall.png", "data": "<wall PNG base64>", "surface": true },
    { "name": "globe.png", "data": "<earth PNG base64>", "surface": true }
  ]
}
```

Use distinct names of up to 64 ASCII letters, digits, spaces, dots, hyphens
or underscores, starting with a letter or digit. Set `surface: true` on each
named map so it retains its resolution and can be shared. Every supplied map
must be used. Send local images again when sharing a draft. Pinned imports
bring their own images automatically. The view receives those links in
`_meta.shape.partMaps` when multiple maps are used. For non-streamed scenes, sharing stores a permanent
`.maps` bundle of the decoded pixels, available via `_meta.shape.mapsUrl` when
the work is reopened. Obtain permission to publish all included images.

Each surface PNG is limited to 4,000,000 bytes, 2048 pixels per side and
3,000,000 pixels. MCP 0.29.0 and CLI 8.43.0 support **128 MiB** of decoded RGBA pixels
including imported images. Direct MCP inputs retain a **32 MiB** decoded limit.
For large imports the View loads each image separately. Published scenes keep
independent copies with dimensions and pixel checksums so removing a source
part does not invalidate the published scene. The request
body limit also applies to Base64 text. For many buildings, publish each
textured part separately and import its pinned version in the scene.

### Single default map

On the hosted site, sign in and call `upload_texture` once. Pass the generated
or attached file as `image` (ChatGPT fills `download_url` and may include
`file_id`). PNG, JPEG and WebP are accepted. A client without file support
can send a PNG in `base64` instead. Use only one input. The server checks
the image at full resolution and returns `texture_id`, width, height and TTL.
Pass that ID as `texture_id` to check, present and, with permission,
share, even with a draft. The script uses `texture "texture.png"`.

View r32 reads the original-size PNG via an expiring bearer link in
`_meta.shape.mapAsset` and validates its dimensions and decoded pixel CRC-32.
Anyone with this link can read the image during the 24-hour lifetime. Keep
it private. Only the uploader can reuse the ID. An expired preview requires
a new upload. Shared pages keep their own pixels independently of this link.

For older clients, pass a generated or attached PNG as `textures: [{name: "texture.png", data: "<PNG base64>"}]` or as a host file via `textureImage` on each call to `check_shapescript`,
`present_shapescript` or an authorized `share_shapescript`. Use `texture "texture.png"` inside a shape.
For Earth, generate a flat 2:1 equirectangular map, north up, with matching edges.
Other shapes use triplanar projection. The surface map limits above apply. The interactive
view receives the original texture.png at up to 3,000,000 pixels, maximum 2048 per side.
For this single default map sent as Base64 the conversation view reads the original Base64 PNG from the tool input.
The result carries only its dimensions and pixel CRC-32. The view checks both
before drawing. The host must expose the complete input to the view.
For file references, attach the original PNG as the top-level
`textureImage` file parameter on every present call. The host supplies
`file_id` and `download_url`. The server validates the PNG, then sends only
`_meta.shape.mapFile` (fileId, width, height) for that map. The view requests
a fresh URL with `window.openai.getFileDownloadUrl({fileId})` and reads the PNG
from the host file service. This requires the ChatGPT file bridge and browser
access to the returned URL. No temporary copy is saved on the site.
There is no thumbnail fallback. The view shows the decoded map dimensions
beside the title. When publishing, pass the same PNG via `textures` or `textureImage` to `share_shapescript` even for a draft.
Obtain permission to publish the surface image along with the model. Only its decoded pixels
are stored with the shared version. The host URL, PNG metadata and character references stay private.
Apply share-site migrations through 0005 before rolling out the server.
Sharing requires a texture store. The worker writes a full-resolution RGBA PNG
under a unique R2 permanent/ key, then commits that key with the work. Both
the shared page and the MCP view fetch that version. Legacy D1 images remain
readable until replaced.

## Reference pictures for a character

`check_shapescript` and `present_shapescript` take pictures for a `rig anime` character's
`animeHead` (`front "front.png"`, `side "side.png"`). Two ways, one script:

- **`textures`**: `[{ "name": "front.png", "data": "<base64 of a PNG>" }]` (or a
  `data:image/png;base64,…` address). The server fetches nothing for it: a URL, file id or download
  link in an entry is refused.
- **`frontImage` / `sideImage`**: where the host exposes files to tools (ChatGPT fills
  `{ download_url, file_id, mime_type, file_name }`), they are read as `front.png` and `side.png`.
  This is the one fetch the server makes: https on `oaiusercontent.com` only, never followed to
  another host, 10 s for a file. Both ways may be mixed, but not for the same name.

For character references, use up to **4 pictures** per call. Each character
PNG can use at most **1,500,000 bytes**, **2048 pixels** a side and 3,000,000 pixels.
Each character picture is kept at up to 262,144 pixels, and at most 4 MiB of them go to the view with a
model. Files are fetched, decoded and shrunk one at a time. A picture that cannot be read refuses
the whole call and says what to do without it. Nothing is saved: the pictures serve the call and
that model's view. Sharing omits character references, so the shared copy draws the
character's own features. Keep private character references out of surface maps.

```
rig anime {
    animeHead {
        front "front.png" crop 0.1 0 0.9 1 eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
        side "side.png" facing right
    }
}
```

The side picture is a profile with the face turned to the **right**, which is `facing`'s default;
for one turned left write `facing left`. `check_shapescript` answers the report alone: there is
no `inspect: "character"` to ask for and no character views come back, so how the character
compares with the references is seen in the view, by the user.
A GLB download is made in the view with the model's own pictures passed to that one conversion,
so it never carries another model's pictures; a USDZ and an STL carry no pictures.

## Limits, and what is not here

- **Where it runs.** A build is CPU work: a plain model takes milliseconds, a `difference` of 41
  shapes took ten seconds on Cloudflare. The worker allows a request 30 s of CPU (`cpu_ms`, which
  needs the Workers Paid plan) and is stopped there. The engine's own thirty-second budget does not
  act in a worker, where the clock stands still while code runs.
- **Host compatibility.** Tests check that every supported View URI is listed and readable.
  Reopening a previously failing conversation in ChatGPT still needs verification after
  deployment. File downloads have been tested in a stand-in host only.
- **Sharing is not tried in ChatGPT or Claude yet**, nor against X itself: the tests stand in for
  both. Whether a host shows its way to connect when `share_shapescript` asks is to be found there.
- **Not the gallery.** A model shared here is not in mulmoserver's gallery (`manageShapeScript`),
  which signs people in with Google. Both are CC BY 4.0, so one can be carried to the other later.
- **No likes, comments or list of everybody's models**, and no page for whoever runs the site.
- **No printable STL.** The view's STL is the model as displayed. The watertight export
  (`exportShapeScriptStl`, manifold) is not offered.
- The publication dialog supports Japanese and English. The main toolbar is in English.

## Scripts

```bash
yarn build      # view (one HTML file) + server + d.ts
yarn dev        # the server and the stand-in host on this machine
yarn typecheck
yarn test       # the server, asked as a host asks it
node scripts/verify-publish.mjs  # after build, using a local stand-in host
node scripts/verify-motion-warnings.mjs  # after build: the view's closed list of motion precision
```

### Seated conversation and automatic framing

Seated dialogue uses seat 0.43 inside each vrm (seat height in model metres, add stools separately, no dance or motion), idle natural duration 7 intensity 0.4 and gaze target "guest" duration 7 lag 0.13. Hands rest on the lap and return after each gesture. Omit manual resting arm keys when seated. Face inward with orientation 0 -0.32 0 on the left and 0 0.32 0 on the right. Optional secondary 0.5 bakes VRM spring motion. For automatic framing, define shots in camera on separate lines. Use a key to push in and cut to switch cameras.

```shapescript
camera {
 ease smooth
 shot "wide" frame "host" "guest" from 0 0.15 1 fill 0.86
 shot "hello" frame "host/head" from 0.45 0.02 1 fill 0.78
 shot "reply" frame "guest/head" from -0.45 0.02 1 fill 0.78
 key 0 shot "wide"
 key 1.2 shot "hello"
 key 2.6 cut shot "reply"
 key 4.8 shot "reply"
 key 6.8 shot "wide"
}
```

### Reviewing rendered frames

For `render_frames`, where a host of its own offers it (not deployed, [above](#looking-at-motion-render_frames-and-animationreview)). Each new browser-rendered frame includes approximate percentages of near-black and near-white pixels, mean local luminance change and the fraction of strong edges within four pixels of the frame boundary. Measurements exclude time labels. Compare them across frames and inspect the sheet before concluding that focus, exposure or framing needs adjustment. A night sky may legitimately be mostly dark. Earlier rendering services may omit measurements.

For a packed material map, use the existing texture upload and reference the same `"texture.png"` in the desired `finish` fields. See the [channel layout and examples](../shapescript/README.md#lighting-and-natural-surfaces).

### Replay a local physics take

Bake with the [CLI](../shapescript/docs/physika.md), then sign in and send the
version 1 `.physics` file to `upload_model` (up to 12 MB). Pass its
`model_id` with the original physics block to `check_shapescript` and
`present_shapescript`. The take replaces simulation. The View fetches the
file directly. A private draft keeps only the script, so always resend the
ID when reopening. No private browser link is generated for these takes.

Only with permission to publish both source and **all** motion data, send
`share_shapescript` the same `model_id` and draft (or title and script).
The permanent copy stays playable after the private upload expires. The
attachment occupies the work's single model slot. No GLB, terrain ZIP,
separate surface texture upload, streaming tiles or part publication with
a take. Changing solver inputs requires a matching new take.

### GLB in View r36

With private asset storage enabled, sign in and call `upload_model` with
`file` (ChatGPT attachment) or `base64` (raw GLB). Send the returned
`model_id` on check, present, render and share calls, including drafts.
Use one self-contained GLB per work and reuse its alias as needed.

```shapescript
animate {
  key 0 position -2 0 0
  key 4 position 2 0 0
  model "model.glb" {
    orientation 0 0.25 0
    size 1.5
  }
}
```

The server validates the file and draws no preview of it. The View loads embedded images.
Upload links expire after 24 hours. Publishing copies the entire original file,
including metadata and unused content, into permanent storage accessible to
anyone with the public link. Obtain permission first. Separate surface maps
cannot be published alongside the GLB. See the engine README for file limits.

### Reusable parts (View r37)

Apply migrations through `share-site/migrations/0007_source.sql` before upgrading the server.
From r38 the Source panel, Copy and show_shapescript use the submitted source.
The server stores it alongside the runnable snapshot when they differ. Existing
works without a separate source still show their saved script. A copied import
needs the pinned part to remain available when building a new scene.
A single publication can list one exported definition. The complete scene is
still visible on its public page. For example, this simple cart has a body,
roof, supports and four wheels.

```shapescript
export define GolfCart {
  option bodyColor #298363
  cube {
    position 0 0.53 0
    size 2 0.38 1
    color bodyColor
  }
  cube {
    position 0 1.62 0
    size 1.88 0.09 1.04
    color #f2eadb
  }
  for i in 0 to 1 {
    for j in 0 to 1 {
      cylinder {
        position (i * 1.4 - 0.7) 0.25 (j * 1 - 0.5)
        size 0.5 0.15 0.5
        orientation 0 0 0.5
        color #25272a
      }
      cylinder {
        position (i * 1.4 - 0.7) 1.15 (j * 0.88 - 0.44)
        size 0.04 0.86 0.04
        color #aaa8a5
      }
    }
  }
}
GolfCart
light { color 0.7 }
```

Choose **Publish** and check **Publish as a reusable part**. Select GolfCart,
enter an optional category and comma-separated tags, and confirm CC BY 4.0.
In `share_shapescript` send `part: {name:"GolfCart", category:"Vehicles", tags:["golf"]}`
only when requested and with the user's license agreement. Omitting `part`
publishes a regular work and removes an updated work from the part catalog.

Use `search_parts` with `query` or `category`, then `get_part` with the exact
`ref` to read its options, dimensions and usage, in text: no picture comes with
it. Replace the example reference with one returned by the server.

```shapescript
import "alice/golf-cart@1.0" as Cart
Cart {
  position -1.5 0 0
  bodyColor #b62040
}
Cart {
  position 1.5 0 0
  bodyColor #1066ad
}
```

`get_part`'s `size` is the part alone as it was measured when it was shared:
publishing builds the export by itself and keeps that build's size in the part
version, for every part (a shape, a textured part, a terrain part, a material,
an aurora, particles, water, optical surfaces and volumes). `get_part` answers it from the version
without building the part or reading its PNG or terrain ZIP, with the same
fields and under the same visibility as before: a part of a hidden work, of one
off its maker's page, of a blocked maker or of a deleted work is not answered.
Only the server writes that size. `part` takes `name`, `category` and `tags`,
and a `size` sent with it is not kept. A version published before this, or one
whose kept size is not three finite numbers of zero or more, is measured as
before, by reading and validating its file and building it. So `get_part` no
longer says whether a new version's file is still readable: publishing, an
`import` of the part and a request for the file itself (`asset=terrain`,
`partTerrainZip`) read and validate it every time. No migration: the size is
in the version's own record.

MCP 0.28.0 and CLI 8.42.0 remove the eight-import limit and the 200,000-byte
limit on expanded scripts. MCP still limits the original script to 200,000 UTF-8
bytes. Each definition fetched by the CLI has a 200,000-byte limit. Import a part
once and reuse its alias for additional instances. Define helpers and import
dependencies inside the export. Keep scene settings outside the export. Each
part may bring one surface PNG or one terrain archive. Each published part
revision gets a new number (1.0, 2.0, …). Search returns the current revision.
Hidden, unlisted or deleted works cannot supply new imports. Saved scenes
retain the resolved definitions and credits, including nested dependencies.

### Reusable shaders

A part can also be a shader: a material, or an aurora for a sky. It is written
with Mulmo3DScript's own properties, exported at the top level, and used in the
same script. `material` is a synonym for `shader`. There is no JavaScript in
one, and no GLSL program: the only GLSL is a material's one validated `shade`
function (see "A GLSL function in a part" below).

```shapescript
export define Frost shader {
  color .8 .9 1
  roughness .35
  glow .05 .1 .2
  noise color #ffffff bump .4 scale 2 seed 3
}
sphere {
  material Frost
}
```

```shapescript
export define Borealis aurora {
  intensity .8
  curtains 3
}
sky {
  aurora Borealis
  duration 12
}
cube {
  position 0 -.05 0
  size 4 .1 4
}
```

It is published the same way, opted in with the unchanged
`part: {name:"Frost", category:"Ice", tags:["winter"]}`, and gets a pinned
version like any part. An import keeps its syntax; the alias is then a material
for any number of shapes, or a sky's aurora, each further sky field on a line of
its own.

```shapescript
import "alice/frost@1.0" as Ice
import "alice/borealis@1.0" as Lights
sphere {
  material Ice
}
cube {
  position 2 0 0
  material Ice
}
sky {
  aurora Lights
  duration 12
}
```

#### A GLSL function in a part

With ShapeScript 8.26.0, a material takes one `glsl` line: a double-quoted
string, written literally, that holds exactly one function with this name and
signature. `p` is the point in the shape's own frame (in the model's units, so
a `size` does not stretch the pattern), `n` the unit normal there in the same
frame, and `base` the material's diffuse colour as linear RGB. What it returns
is the diffuse colour, held to 0 to 1, that the lights then fall on. The string
may run over several lines, and `glsl none` ends it.

```shapescript
export define Stripes shader {
  color .9 .5 .2
  roughness .5
  glsl "vec3 shade(vec3 p, vec3 n, vec3 base) {
    float band = smoothstep(0.4, 0.6, fract(p.y * 4.0));
    vec3 dark = base * 0.35;
    return mix(dark, base, band) * (0.75 + 0.25 * n.y);
  }"
}
sphere {
  material Stripes
}
```

Publish it as any shader, with `part: {name:"Stripes", category:"Patterns", tags:["glsl"]}`.
`search_parts` finds it with `kind: "shader"`, and `get_part` answers
`shader: "material"`, its `usage`, and its `definition` in its maker's words,
the function included. Replace the reference with one the server returned:

```shapescript
import "alice/stripes@1.0" as Tiger
sphere {
  material Tiger
}
cube {
  position 2 0 0
  material Tiger
}
```

A shape part may hold the line too, on the shapes inside its export. It is
then a shape (`kind: "shape"`), imported and called like any other:

```shapescript
export define Bead {
  option tint #e6802f
  sphere {
    size .5
    color tint
    glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { return base * (0.6 + 0.4 * abs(n.y)); }"
  }
  cube {
    position 1 0 0
    size .4
    glsl none
  }
}
Bead
```

```shapescript
import "alice/bead@1.0" as Pearl
Pearl {
  tint #3366ff
}
Pearl {
  position 0 2 0
}
```

From ShapeScript 8.29.0 the function may take two more arguments, both or
neither: `vec4 params`, the four numbers of a `params` line, and `float time`,
the scene's time in seconds. A `vec3` one gives the colour and a `vec4` one the
colour and a height, as with three.

```shapescript
export define RippleWater shader {
  color .065 .24 .32
  roughness .18
  params .28 .004 6 0
  glsl "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
    float k = 6.2831853 / max(abs(params.x), .0001);
    float phase = 6.2831853 * (time / max(abs(params.z), .001) + params.w);
    return vec4(base, params.y * sin(k * p.x - phase));
  }"
}
animate {
  key 0 position 0 0 0
  key 6 position 0 0 0
  cube {
    size 2 .02 2
    material RippleWater
  }
}
```

The `params` line in the definition is the part's defaults, published and
pinned with it (with no line, four zeros). Where it is imported, a shape gives
its own four after the material, for itself alone:

```shapescript
import "alice/ripple-water@1.0" as Ripple
animate {
  key 0 position 0 0 0
  key 6 position 0 0 0
  cube {
    size 2 .02 2
    material Ripple
    params .16 .007 3 .25
  }
}
```

What the four mean is the part's to say: put it in the description it is
shared with (here: wavelength, amplitude, period in seconds, phase in turns).
The time is the scene's own, the same in the View, a frame rendered at a time
and a shared page, and it is not saved with the work. A scene with no motion
has no length, so its time stays 0: `check_shapescript` warns. `get_part`
answers `requires` for such a part, as it does for a `vec4 shade`: a View or
a CLI before 8.29.0 refuses the head and the `params` line where they are
written, and one from 8.28.0 still reads every part with three arguments.

The function is not a shader program, and its text is not what a GPU is given:
`validateGlsl` (ShapeScript's `src/shapescript/glsl.ts`) reads it with a small
grammar of its own and writes it out again. What it accepts:

- **The body**: up to 16 locals, each `float`, `vec2`, `vec3` or `vec4`, given
  its value where it is declared and never set again, then one `return` of
  what the head names (a `vec3`, or the `vec4` of a `vec4 shade`) as the last
  statement.
- **Values**: `p`, `n`, `base` (and `params` and `time` in a function of five
  arguments), the locals before, and decimal numbers (`6` is
  read as `6.0`; no exponent and no suffix), with `+ - * /`, one unary minus,
  parentheses, swizzles of one set of letters (`.xyz` or `.rgb`, not `.xgb`)
  and the constructors `float(…)`, `vec2(…)`, `vec3(…)`, `vec4(…)`. Types are
  checked as GLSL ES 3.00 checks them: two operands are the same size, or one
  of them is a float.
- **Builtins**: `sin`, `cos`, `tan`, `asin`, `acos`, `atan` (with one argument
  or two), `exp`, `log`, `exp2`, `log2`, `sqrt`, `inversesqrt`, `abs`, `sign`,
  `floor`, `ceil`, `fract`, `radians`, `degrees`, `normalize`, `pow`,
  `reflect`, `mod`, `min`, `max`, `step`, `clamp`, `mix`, `smoothstep`,
  `length`, `dot`, `distance` and `cross`.
- **Nothing else**: no `if`, loop, `?:` or comparison, no assignment, no
  `int`, `bool` or matrix, no comment or `#` directive, no sampler or texture,
  no uniform of its own (with three arguments there is no time and the colour
  is static; the four values and the time below are the only others), no other
  function to call and no second function beside `shade`.
- **Limits**: 2,048 characters of source, 512 tokens, 16 levels of
  parentheses and calls, 32 characters to a name, 16 to a number, and 16
  different functions in one model.

Anything else is refused with what was wrong, when the script is checked or
shown, when the part is published, and again where a pinned version is
imported: a stored version that no longer holds that one function is not
imported. The source is the string as written, never an option or a variable
(`glsl code` is refused). What a part may not hold otherwise is unchanged (a
light inside the export, another picture in a shader).

In the scene, the function takes the place of a `grain` or a `noise` on the
same material, a surface with a `texture` keeps its picture, and exports show
the material's plain colour.

From 8.93.0, publish several particle emitters together as one shader part
with subtype `effect`. Give `share_shapescript` the part
`{"name":"Blast","kind":"shader"}` after approval. Search with
`{"kind":"shader","query":"effect"}`. Import the exact version returned by
`get_part` and place each instance with its own position offset and optional `delay` in seconds.
Use glow, stars or confetti. Keep follow targets and trails outside the effect.
From 8.94.0, add static primitives, a volume with position and size, or a
point light with position and finite falloff range. The instance translates
all components. Delay shifts particle bursts only. From 8.95, add duration and optional start on separate lines of an effect instance to time the entire group. Use a number or impactTime after physics for start.

```shapescript
export define Blast effect {
  particles glow {
    count 40
    life 1
    speed 2
  }
  particles glow {
    count 8
    life 2
    speed .5
  }
}
effect Blast { position 0 1 0 }
```

Particle systems, water, optical surfaces and volumes can also be published as shaders.
Use the matching keyword and an empty block to keep all defaults.
Specify only the fields that should change in this scene. Each publication
lists one export. The references below illustrate four separate publications.

```shapescript
export define Spray particles glow {
  count 80
}
export define MirrorPane surface {
  reflection 1
  roughness .02
  orientation 0 0 -.5
}
export define Surf water {
  size 40 40
  amplitude .04
}
export define Mist volume {
  type cumulus
}
particles Spray {
  position 0 1 0
}
surface MirrorPane { position 0 2 -4 }
water Surf {
}
sky { sun -.45 .35 -1 }
volume Mist {
}
```

```shapescript
import "alice/spray@1.0" as Fountain
import "alice/mirror-pane@1.0" as Mirror
import "alice/surf@1.0" as Sea
import "alice/mist@1.0" as Overcast
particles Fountain {
  position 0 2 0
  count 40
}
surface Mirror { position 0 2 -4 }
water Sea {
  amplitude .02
}
sky { sun -.45 .35 -1 }
volume Overcast {
}
```

The parser checks the contents of each exported effect. Keep scene settings,
imports and other definitions outside its braces. The server checks the effect
in isolation using its defaults and a small ground plane. A caller overriding
an invalid field cannot conceal it during publication. No server rendering is
needed. A CLI that reads the part catalog (below) resolves the import itself.
With a CLI from before, copy the `definition` returned by `get_part` after
`define Alias` and use that alias in the scene.

#### Volume parts (8.51.0+)

For a bank of mist, publish the following scene with `part.name` set to
`MorningMist` and `part.kind` set to `shader`. Place the effect at the scene
root. Use `search_parts` with `kind: "shader"` and `query: "volume"`, then
`get_part` to obtain the exact reference and defaults.

For custom cloud self-shadowing, use a cloud type with
`float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed)`.
This signature and the volume noise helpers require 8.53.0+. See
`get_feature` with name `volume` for coordinates and cache behaviour.

```shapescript
export define MorningMist volume {
 type fog
 density .15
 falloff .8
 wind .2 0 0
}
volume MorningMist {
 position 0 1 0
 size 20 4 20
}
sphere { position 0 .5 0 }
```

In a second scene use the actual returned reference in place of the sample below.

```shapescript
import "alice/morning-mist@1.0" as Haze
volume Haze {
 density .08
 quality high
}
cube
```

For a cloud part, export a `volume` with an explicit cloud type and set
the sun in the calling scene with `sky`. See `get_feature` for `volume`.
Existing scenes retain playback of legacy `clouds` blocks.

#### The catalog over HTTP (`partsCatalog`)

A reader that is not an MCP host, the Mulmo3D CLI for one, reads the same
catalog with a plain `GET`. A site answers `PARTS_API` (`/api/mulmo3d/parts`)
with `partsCatalog(request, { db, textureStore })`, which needs no sign-in:

- `?query=…&kind=shape|shader|material|generator|scatter|motion|behavior|sound&category=…` (each optional, at most 200
  characters) answers `{ "parts": [...] }`: the entries `search_parts`
  answers, up to 20 current versions.
- `?ref=author%2Fslug%401.0` answers one part flat: the fields `get_part`
  describes it with (`ref`, `name`, `kind`, `shader`, `category`, `tags`,
  `author`, `license`, `workId`, `usage`, `options`, `textured`), `block` (its
  definition including the leading keyword for rules such as `sound`, to follow `define Alias`), and for a textured
  part using a single legacy PNG, `texture` as `data:image/png;base64,…`. Named maps use `textureLinks` keyed by filename, each with a same-origin URL, width, height and checksum. Only an exact version
  is read: no range and no `latest`.

A mistake is `{ "error": "…" }`: 400 for what was asked (a `kind` that is
neither, a `ref` that is not an exact version), 404 for a part that is not
available, 405 for anything but `GET`. A textured part whose picture cannot be
read is a 404 too, never the part without it. Answers are `no-store`: a part
hidden or taken down is gone from the next one.

It reads through `searchParts` and `getPart`, so it has what the tools have and
no more: a part of a hidden work, of one taken off its maker's page, or of a
blocked maker is not there, a version stays readable while its work is listed
as a part, and no draft, upload or storage key is in any answer. `get_part`'s
`size` and `preview` are not there either: nothing is built to answer.

Where a deployment gives both `McpEnv.site` and `McpEnv.cli`, the
`instructions` gain one line after the parts' own: a CLI that reads the catalog
resolves a pinned import itself, keeps it in a local cache and builds offline
afterwards, so the import line stays in the `.shape` file; the CLI's skill and
help name its commands to search and fetch. Such a deployment should answer
`PARTS_API`.

`search_parts` and `get_part` answer each part with `kind` (`"shape"`, `"generator"`, `"material"`,
`"shader"`, `"scatter"`, `"motion"`, `"behavior"` or `"sound"`) and, for a shader, `shader` (`"material"`, `"aurora"`,
`"particles"`, `"effect"`, `"water"`, `"surface"`, `"volume"` or legacy `"clouds"`). `search_parts` takes an optional
`kind` to find only one of them, and the subtype is among the words a `query`
is matched against (`{query: "water", kind: "shader"}`). Parts from
before have no `shader` and are shapes. `get_part` answers a shader with its
`usage`, in text like a shape's: no swatch is drawn and no four views, so how
a material or an aurora looks is seen where a scene that uses it is drawn, in
the view.

From Mulmo3D 8.106.0, `get_feature` with name `sound parts` gives a complete
example of `export define Tap sound { score "…" }`. Encode the JingleScript JSON
as a quoted string. To list the score, pass `part: {name: "Tap", kind: "sound"}`
when sharing the scene. Use `search_parts` with `kind: "sound"`, then
`get_part` with the exact reference to read the definition and example.
The server validates the score and measures the example geometry. The View
plays the sound when the user enables audio.

```shapescript
import "author/tap@1.0" as Click
sound Click { time 0 }
cube {}
```

A generator is a shape made from named inputs, published as
`export define Building generator { option floors 3 … }` with at least one
`option`, each default a constant number, a vector of two to four numbers, or
text (up to 32 of them). `search_parts` takes `kind: "generator"`, and
`get_part` answers one with `inputs` (each a `name`, a `type` of `"number"`,
`"vector"` or `"string"`, and a `default`), read from its own `option` lines
when it was published, and a `usage` that calls it. An import is called as
any part, in a `for` loop or a `scatter` too:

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

A generator with no `option`, or with a default that is not a constant, is
refused when it is checked and published. The engine's
[`examples/world/blocks.shape`](../shapescript/examples/world/blocks.shape) is
a street and a park made from one such definition.

A shown model's `publish` lists every export in `parts`, and the shaders among
them again in `shaderParts`, for the Publish dialog to tell them apart, with
what each is in `shaderTypes` (`{"Spray": "particles"}`): the dialog says
materials, particles, compound effects, water, optical surfaces and volumes by name, and "shader" of an aurora or
a name it has no type for (a server from before sends none). As with
any part, updating the work without `part` takes it out of the catalog: saved
scenes keep the definition they were built with, and its name stays its first
work's.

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
no velocity vectors and may still leave trails. Motion blur, stills and CLI movie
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

### Material parts (View r52)

To list an independent surface, use `export define WetStone material { ... }`
and show it on a shape with `material WetStone`. After the author consents,
pass `part: {name: "WetStone", kind: "material"}` on `share_shapescript`.
The View offers the same choice. A shape or an effect cannot be published
as a material. Omit the kind for legacy inference. Search with
`kind: "material"` to include earlier surface shaders and exclude sky and
particle effects. The broader `kind: "shader"` includes both generations.
Use the exact versions returned by the catalog. For example, given an
image-backed base and a compatible GLSL overlay, a scene can use

```shapescript
import "artist/wet-stone@1.0" as Stone
import "artist/shell@1.0" as Shell
sphere {
  material Stone
  overlay Shell
}
```

The two exports keep separate defaults and versions. In 8.47.0 or later,
add up to four `overlay` lines over a solid colour, image, noise, grain or GLSL material.
Each GLSL layer sees the previous colour. With `coverageMode mask`, a
`Surface` layer mixes colour, relief, emission, roughness and metallicity
while preserving the opacity of the backing. Set `displacement .01` in
a material to move vertices. The signed relief is limited by the sum of
the declared bounds. Use a dense mesh to show detail in silhouettes and
cast shadows. See `get_feature` with `name: "glsl overlay"` for a complete
example. The catalog stores its definition.
Rendering runs in the View or local CLI.

In 8.48.0 or later, a material may carry a `scatter` block. The static
shape wearing the material supplies the upward-facing surface. Omit
`surface` inside this block. Use `density params.x` for candidates per
square unit and `seed params.w` for reproducible placement. The caller
can override all four values with `params` after `material`. Ask
`get_feature` for `material scatter` for a complete example. A standalone
`scatter` still needs a surface and now accepts `density` in place of `count`.

### Textured parts (View r47)

For independent images at different distances, place a literal texture name in
each level of an exported static shape. Use separate PNGs so the far level can
actually reserve fewer pixels.

```shapescript
export define District {
  lod {
    near 150 { cube { texture "near.png" } }
    medium 500 { cube { texture "mid.png" } }
    far { cube { texture "far.png" } }
  }
}
District
```

When authorized to publish, include the following fields in
`share_shapescript` alongside the title, script and license confirmation.
Replace the placeholders with the PNG data. To update in place, also pass
the existing work ID in `update` and keep the export name. This creates a new
pinned version. Existing imports continue to use the images and priority
of their original version.

```json
{
  "part": { "name": "District", "priority": 80 },
  "textures": [
    { "name": "near.png", "surface": true, "data": "<base64 PNG>" },
    { "name": "mid.png", "surface": true, "data": "<base64 PNG>" },
    { "name": "far.png", "surface": true, "data": "<base64 PNG>" }
  ]
}
```

Each supplied map must be used by the exported textured part. The streaming
View fetches only the maps named by selected levels, including camera prefetch.
A normal CLI import caches all maps for offline use. In both streaming viewers,
`priority` is an optional integer from 0 to 100, default 0. After reserving
coverage, rank detail by increasing distance to the bounds divided by
`1 + priority / 100`. LOD thresholds use the original distance.

Publish an exported definition that uses `texture "texture.png"` directly or
in a decal. Include the PNG and confirm its publication under the work's
license. A logo can be added to an existing untextured part this way.

```shapescript
export define PrintedBall {
  import "alice/golf-ball@1.0" as GolfBall
  GolfBall {
    decal {
      texture "texture.png"
      position 0 0 1
      size 0.6 0.3
    }
  }
}
PrintedBall
```

Use the actual published reference. A consumer importing PrintedBall supplies
no image. Search and inspection report `textured: true`. Each textured part
keeps its own maps. A scene can combine several such parts with
[named surface maps](#surface-maps). A caller's `texture.png` retains its name.
The linker gives imported images separate internal names, so leave the original
imports intact. Drafts require the pinned versions to remain available.
Publication copies the images to permanent storage independent of the parts.

### Terrain parts

An exported definition can hold one `terrain` block (and `grass`, over a
`surface` of its own). Share it with the `model_id` of its terrain ZIP and
`part`: the version is pinned to that publication of **the entire ZIP**,
routing included, so share it only with permission to publish the archive.

```shapescript
export define Links {
  terrain {
    heightMap "height.f32"
    surfaceMap "surface.u8"
  }
}
Links
```

`search_parts` and `get_part` report `terrain: true` (never with
`textured: true`: a part has one file, so a terrain part cannot also use
`texture.png`). A scene that writes `import "alice/links@1.0" as Links` is
given that exact archive when it is checked, presented, reopened from a
draft, rendered and shared: nothing is uploaded, and `model_id` is refused
beside it, as a scene has one model file. One terrain part a scene. Sharing
such a scene copies the archive to a permanent object of its own, with the
definition inline, so the shared model stands without the part. A draft
needs the part version to remain available.

Textured parts may be imported beside a terrain part. A work keeps one file,
so such a scene is shared with no copy of either: its page, its draft's page
and `show_shapescript` are told where the pinned versions keep the archive
and the maps (`modelUrl`, `partMaps`), resolved from the imports in its
source each time. Nothing of the caller's own may be sent with it (no
`textures`, `textureImage`, `texture_id` or `model_id`), and it is not
shared as a `part`. Unlike other shared models it needs those part versions
to remain available: with one withdrawn, its page has the script and no
files to draw it from.

Updating the part's work with another ZIP makes the next version; earlier
versions keep the archive they were published with, at the address they had,
for as long as the part is offered (its work is not deleted or hidden, is on
its maker's page and is still that part). A GLB is never a part's file.

A deployment that serves the archive by reference calls the package's
`partTerrainZip(db, store, ref)`: `null` where there is no available terrain
part of that exact version, or `{ bytes, key, workId }` with the validated
ZIP as it was published (`key` names those bytes only, so it can be a cache
key). It throws if the stored archive is missing or fails validation. This
package adds no HTTP route for it.

### Type in the View and in movies

Use the exact family names in quotes. The two Noto faces support weight 400
and 700. Zen Maru Gothic and Great Vibes use 400. Great Vibes is for Latin
lettering. Bare text keeps the original outline behavior. A selected face
gives a filled surface, with optional depth and bevel in local units.

```shapescript
text {
  font "Noto Serif JP"
  weight 700
  depth 0.12
  bevel 0.003
  "銀河鉄道"
}
overlay {
  text "Happy Holidays!"
  font "Great Vibes"
  size 96
  color #FFD700
  align center
  x 0.5
  y 0.8
  start 1
  fadeIn 1
  end 8
  fadeOut 1
}
```

Overlay positions run from the top left (0, 0) to bottom right (1, 1).
Size is relative to a 1080-pixel frame height. Times are seconds. Titles
are composited after postprocessing and excluded from geometry exports.

The Worker and browser load compressed outline pages from
`share-site/worker/public/fonts/v1`. Where a host of its own runs a renderer
(none is deployed), the animation job carries its glyphs so that renderer can
stay offline. Each family has a copy of
its OFL in that directory. Sources from Google Fonts include
[Noto Sans JP](https://github.com/google/fonts/tree/main/ofl/notosansjp),
[Noto Serif JP](https://github.com/google/fonts/tree/main/ofl/notoserifjp),
[Zen Maru Gothic](https://github.com/google/fonts/tree/main/ofl/zenmarugothic)
and [Great Vibes](https://github.com/google/fonts/tree/main/ofl/greatvibes).
See `scripts/font-outlines.py` for regeneration.

To draw these faces in a local still without this server or the network, see
[Japanese lettering in the still](../shapescript/README.md#japanese-lettering-in-the-still-loadfonts-opt-in)
in `@gui-chat-plugin/shapescript`: `renderShapeScriptStill`'s opt-in `loadFonts`
reads the same pages from a directory. Its page tables and its rule for bold
are a copy of `src/fonts.ts`; change both together. Both load a Noto family's
700 pages for a `weight` statement anywhere in the script, or for 700 right
after the family on its line (`font "Noto Serif JP" 700`).

### Registered terrain

Call `upload_model` once with a terrain ZIP (up to 12 MB) and pass its
`model_id` to check, present, render and share. A scene uses one uploaded model.
Publishing copies **the entire ZIP**, including optional metadata and routing.
Check redistribution rights and include any required attribution before sharing.

```shapescript
terrain {
  heightMap "height.f32"
  surfaceMap "surface.u8"
  surface 2 rough
  mowing checker
  stripe 5
  direction 30
}
```

Use a single-disk, unencrypted ZIP (store or deflate, no archive comment).
At the root include little-endian Float32 heights in metres and unsigned
8-bit surface codes, both row-major, up to 12,000,000 bytes each. Include
`terrain.json` (up to 16 KiB) with the two grid registrations. The original
Kukio archive is recognized by its README formulas. Optional files are
`README.txt` (32 KiB) and `routing.jsonl` (1 MB). Routing is preserved but
does not draw flags or paths automatically.

```json
{
  "size": [100, 80],
  "datum": 120,
  "height": [101, 81, 50, 1, 0, 40, 0, 1],
  "surface": [201, 161, 100, 2, 0, 80, 0, 2]
}
```

Size is width and depth in metres, centered at X=Z=0, X east and Z south.
For each grid use [columns, rows, c, a, b, r, d, e]. Sample column c+aX+bZ
and row r+dX+eZ with edge clamping. Local Y is bilinear height minus datum.
The viewer adjusts mesh resolution by camera distance. The surface texture
uses the full mask, cubic B-splines across surface boundaries and tapered
procedural blades for close views. At junctions the viewer smooths the road
edge independently of the grass types beside it. Sand receives an additional depression in the
display mesh (`bunkerDepth` in metres, default 0.32, range 0–2). Use
`bunkerDepth 0` for surveys that already capture the sand contours.
For dryland trees use `tree { type kiawe }` with a distinct seed per location.
Up to 320 single kiawe trees (omit count) can accompany the 16 natural effects.
Terrain class defaults are 0 other, 1 and
2 rough, 3 fairway, 4 green, 5 tee, 6 bunker, 7 path, 8 road and 9 water.
Override any byte code with a surface line. Use firstcut only where known.
Mowing supports none, stripes and checker, stripe width in metres and direction
in degrees. Terrain is visual only. Ball physics and rolling resistance do not
sample these grids.

### Material parts in View r55

Use CLI 8.54.0+ for [solid coordinates](../shapescript/demos/materials/Cedar.shape)
and [surface responses](../shapescript/MATERIAL-EVENTS.md). Publish the shader
definition with its defaults. The consuming scene supplies cut offsets and timed
events. The client handles relief refinement. [Fitting and baking](../shapescript/MATERIAL-CLI.md)
run in the local CLI.

### Live playback resolution

The 3D View starts at Full. Select 75% or 50% to reduce each drawing-buffer dimension
during playback. Auto measures frame intervals locally after warmup. It steps down
after 24 of 30 intervals exceed 40 ms and recovers after three windows with at least
27 of 30 below 22 ms. Pausing restores full resolution. Recording uses its requested size.

Hover over Auto during playback to see the current backend, counts of slow
and fast intervals, and why the resolution changed or stayed put. With at least
five GPU timings per window, the median must exceed 22 ms to step down and
stay below 18 ms for a window to count toward recovery. With fewer samples
the tooltip reports the shortfall and Auto uses frame intervals alone.
Streaming interrupts sampling. A fresh 12-frame warmup follows loading,
resizing, resuming, backend changes and resolution steps.
