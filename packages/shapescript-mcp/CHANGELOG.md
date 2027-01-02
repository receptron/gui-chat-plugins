# Changelog

## 0.47.0

- A scene may import textured parts beside a terrain part. A work keeps one file, so such a scene is shared with no copy of either: its page and `show_shapescript` are told where the pinned versions keep the archive and the maps, resolved from the imports in its source. Nothing of the caller's own may be sent with it, and it is not shared as a part. It needs those part versions to remain available.
- The View's address is `ui://shapescript/view-0.18.0-r72.html`: its publish dialog says, before consent, that a scene shared from its parts' pinned files keeps no copy of them. Earlier addresses continue to resolve.
- `render_frames` says which maps it left out of the frames for being larger than the renderer takes (`structuredContent.texturesLeftOut`, and in words, without saying what the View draws of them), and gives a draft's imported terrain part its archive.
- A draft's page (`/movie/open/<draft>`) is told where an imported terrain part's archive is: `draftPartMaps` answers `modelUrl` beside `partMaps`. A bare draft link of such a scene stopped at "Supply the terrain ZIP".

## 0.46.0

View r61 reports texture residency and gives interactive streams more room on desktop. Server limits remain unchanged.

## 0.45.0

View r60 supports guided, fleeing and obstacle-aware swarms.

## 0.44.0

View r59 supports projected foliage density with leafPixels and point light scattering in fog, steam and smoke with localLights. Earlier View addresses continue to resolve.

## 0.43.0

View r58 draws multi-view impostors. Describe the new syntax and report compatible engine versions for shared parts. Reuse generated atlases in a bounded browser-local cache across imported scenes.

## 0.42.0

View r57 supports reusable wave and track surfaces. Document contact controls and report the minimum engine version on retrieval.

## 0.41.0

View r56 reads baked indirect lighting, weathering and wet optical surfaces.

## 0.40.0

View r55 supports solid material coordinates and timed surface imprints. Part discovery reports their engine requirements.

## 0.39.0

View r54 uses Mulmo3D 8.53.0 for custom volume shading. Reusable volume presets can use the extended densityAt signature and procedural noise helpers. Rendering stays on the client.

## 0.38.0

View r53 draws optical surfaces with Mulmo3D 8.52.0. Publish a surface preset as a shader and import it by version.

## 0.37.2

Require volume for new cloud scenes and parts. Saved works and drafts still play using their original clouds.

## 0.37.1

Publish streaming scenes from pinned imports or drafts without copying level textures. Revalidate public dependencies on every open.

## 0.37.0

View r52 adds depth-aware clouds and volumes in Mulmo3D 8.51.0. Publish a volume as a reusable shader, search by subtype and override its fields on pinned imports. Rendering stays on the client.

## 0.36.0

Select instanced foliage by projected pixel size, filter distant highlights and optionally stabilize interactive playback with temporal antialiasing.

## 0.35.0

Add per-surface wind and bounded GLSL vertex deformation for ordinary meshes and scattered material instances, including shadow passes, timeline seeking and pinned imports. Estimate lighting normals on the bent surface and batch compatible seeded copies. See the rice field example.

## 0.34.1

Stream pinned parts that define indexed meshes once and reuse them across LOD levels. Generate missing level metadata offline for existing versions without republishing textures or geometry.

## 0.34.0

View r49 uses Mulmo3D 8.48.0. Publish and import materials that scatter geometry over upward-facing surfaces. Discover area-based density and per-shape overrides through `get_feature` and `search_features`.

## 0.33.0

Publish, search and pin materials through MCP, the public catalog and View r48. Material search also finds existing surface shaders. Report the CLI requirement for displaced materials.

## 0.32.0

Publish versioned named PNGs with independent LOD links and per-part priority. View r47 uses weighted distance for detail and fetches selected images individually.

## 0.31.1

View r46 reserves visible coverage before detail. Present and reopen pinned tile scenes using a single metadata lookup. Allow bare indexed meshes to join LOD scenes.

## 0.31.0

View r45 supports indexed UV meshes, bundled M3D1 geometry and distance-based detail. Eligible pinned static parts carry bounds and per-level URLs. The View requests visible levels on demand and keeps the original imports in the source panel.

## 0.30.0

Reassemble large imported scenes in the View from pinned public definitions. Check the result against the validated script before drawing so that a truncated transfer cannot be parsed as a model.

## 0.29.0

Support up to 128 MiB of decoded maps across imported parts. Load large sets in the View and preserve independent images on publication. Inline MCP images retain their 32 MiB budget.

## 0.28.0

Load multiple textured parts, publish named scene maps and keep a copy of the textures with each shared scene.

## 0.27.0

Describe animated strands and their minimum reader version.

## 0.26.0

Teach grid strands, pinned imports and comparison of continuity findings.

## 0.25.0

Teach distance limits for shell layers and frame-based shot inspection.

## 0.24.0

Teach upward surface masks and storyboard continuity checks.

## 0.23.0

Document thin films, layered cutouts, scatter exclusions and blind refinement. Report new reader requirements on shared parts.

## 0.22.0

Teach cutout shaders and full-resolution detail review. Report the reader requirement for published cutouts.

## 0.21.0

Teach material coverage and local shot auditions. Identify the minimum reader for blended shader parts.

## 0.20.0

Describe Surface channels and report the minimum reader version for shared Surface shaders.

## 0.19.0

- Define named variants of five-argument GLSL shaders with a parent material and four new defaults. Published variants include the original function and the new defaults in a standalone shader block.

- A part refused as not being self-contained geometry is told what an export may hold: shapes, `texture "texture.png"`, or one `terrain { … }` whose ZIP is sent as `model_id`, with scene settings such as a `water { … }` block kept outside the export. The refusal begins with the same sentence as before. A terrain part whose terrain styles a surface as water (`surface 9 water`) is published and imported like any other; a `water { … }` block inside a shape's export is still refused. Needs the engine's `partDirectives().sceneOnly` to read that surface line as the terrain's: release the engine first. No tool or schema change.
- `get_part` answers a part's `size` from its version, without building the part or reading its file. `share_shapescript` keeps the size of the standalone build it already makes to check a part (`preview.report.size`) in the part version, for every part: shapes, textured parts, terrain parts, materials, auroras, particles, water and clouds. The answer has the same fields, and the same visibility: nothing of a hidden, unlisted or deleted work, or of a blocked maker. The size is the server's own measurement: `part` still takes only `name`, `category` and `tags`, and a `size` sent with it is not kept. A version from before, or one whose kept size is not three finite numbers of zero or more, is read, validated and built as before. Publishing, imports and requests for the file itself (`asset=terrain`, `partTerrainZip`, a textured part's `texture`) still read and validate it, so `get_part` alone no longer reports a new version's file that has gone missing or is damaged. `search_parts` and the part catalog over HTTP are unchanged and carry no `size`. No tool, schema or migration change. A parallel change adds, to the Publish dialog, the disclosure that sharing a scene with an imported terrain part publishes the whole archive.
- Publish and import terrain parts. A part whose export draws one `terrain { … }` is shared with the terrain ZIP given as `model_id`, with permission to publish the entire archive: its version is pinned to that publication. `search_parts` and `get_part` say `terrain: true` for it, and an `import` of it supplies that exact archive to `check_shapescript`, `present_shapescript` and `share_shapescript`, drafts included, with no `model_id`. A scene takes one terrain part, and no textured part beside it. The part catalog over HTTP answers such a part flat with `terrain: true`, its `block` and no `texture`; `GET /api/mulmo3d/parts?ref=author%2Fslug%401.0&asset=terrain` answers the archive itself, validated, as `application/zip` with `no-store`, under the same visibility and with no storage key. An `asset` other than `terrain`, one without `ref`, or a repeated `ref` or `asset` is 400; a part with no terrain, or an archive that is gone or damaged, is 404. `partTerrainZip(db, store, ref)` is exported for a deployment that serves it otherwise. The terrain ZIP is read by the engine's `loadTerrainZip`. Requires ShapeScript 8.23.0.
- Add the part catalog over HTTP for readers that are not MCP hosts (the Mulmo3D CLI): `partsCatalog(request, { db, textureStore })` answers `GET /api/mulmo3d/parts` (`PARTS_API`) without sign-in. `?query=&kind=&category=` answers `{ parts }` as `search_parts` does; `?ref=author%2Fslug%401.0` answers that exact version flat, as `get_part` describes it, with its `block` and, for a textured part, `texture` (a PNG data URL). Errors are `{ error }` (400, 404, 405). It reads through `searchParts` and `getPart`, with the same visibility, and tells no draft, storage key or unlisted work. Where a deployment gives `McpEnv.site` and `McpEnv.cli`, the `instructions` gain one line: a CLI that reads the catalog resolves a pinned import itself, caches it and builds offline. No tool or schema change.
- Publish particle systems, water and clouds as versioned shaders. The Publish dialog identifies each effect, and `search_parts` and `get_part` return its type and usage. Each definition is checked with its defaults before publication. Requires ShapeScript 8.21.0. View r57 (same address) has the shader type labels in Publish.
- The hosted MCP sends standalone scripts to the browser View after parsing. A successful handoff has `structuredContent.built: false` and no server report. Use the CLI or `check_shapescript` for evaluation diagnostics. Asset validation and publication checks still run.
- Retire server-generated sheets, character views, shader swatches and social preview images. The hosted endpoints no longer offer `render_frames` or `animationReview`. Existing cards remain readable until a work changes.

- Where a deployment gives `McpEnv.cli`, the `instructions` gain one line after the feature index, and `get_mulmo3d_cli`'s description says the same: an agent with a shell and Node 22+ prefers the CLI, keeping the scene as a local `.shape` file and running `check` on it (and `render`, where Puppeteer is installed), then calls `present_shapescript` as usual to show it in the user's browser View. Without the CLI it uses `check_shapescript` for diagnostics and `present_shapescript` for the user. The guidance names no flag and no server picture, and tells the assistant never to say it saw the user's View. Without `McpEnv.cli` the instructions are unchanged. No tool or schema change here.

- Add `get_mulmo3d_cli`, offered where a deployment gives `McpEnv.cli` (`assetsCli` for a directory of static files written by `scripts/cli-kit.mjs`): where the engine's CLI (`mulmo3d.mjs`) and its skill (`SKILL.md`) are downloaded, with their lengths and SHA-256, and what the CLI's commands are. A client with no HTTP access reads either file through the tool in chunks of at most 262,144 bytes, each with its own digest and the file's. The files are not in the server's script. `ToolContent` gains `resource_link`, sent only to a host that says MCP 2025-06-18 or later. Needs the engine's `dist/mulmo3d.mjs` and `skills/mulmo3d/SKILL.md`: build the engine first.

- `check_shapescript` and other calls that return a build report say how a `motion` formula was read apart from what was not drawn: the engine's `motionWarnings` are `structuredContent.report.motionWarnings` (at most 8, the material ones first, `motionWarningsOmitted` for the rest), their sentences are in `report.warnings` and on a `Motion feedback` line, also beside an overlap warning. They are no longer on the `Not rendered` line, nor counted as skipped or omitted. A `warning` is to be corrected and checked again unless it is meant; `info` alone asks for no fix and no retry, and neither is "built with warnings". Needs the engine's `motionWarnings` and `isMotionWarning`: release the engine first.

- View r56 (same address) publishes through ChatGPT's bridge (`window.openai.callTool`) where the host proxies no tools, reads either shape of its answer, and asks once: a timeout, a failure, an abort nobody is named for or an unreadable answer says to check your shared works before trying again and takes the agreement back. `-32001` alone is no longer read as a timeout, and "cancelled" is said only where the user is named as refusing.

- `render_frames` takes an optional `compareWith`: a reference PNG as base64 text (at most 1,500,000 bytes and 2048 pixels a side; no URL, file id or path is fetched). A second picture then follows the frames, the reference on the left and the frames on the right under `REFERENCE` and `RENDER` labels, at one height and at most 3 MB, with `structuredContent.comparison`. A reference that cannot be read is refused before the script is built or a renderer asked; a comparison that cannot be made leaves the frames as they are and says why. Without `compareWith` the answer is unchanged. Needs the engine's `compareWithReference` (its COMPARE.md): release the engine first.

- `render_frames` draws a single time at up to 1280 pixels a side; two or more times stay at 6 tiles of at most 512. A renderer with no room is now told apart from one that failed: `serviceAnimationHost` reads 429 and 503 as a `RendererBusyError` carrying `Retry-After`, `render_frames` answers that the renderer is busy and when to make the same call again (`structuredContent.error.code` `RENDERER_BUSY`, `retryAfterSeconds`), and `animationReview` answers `{ status: "busy", retryAfterSeconds }`. `serviceAnimationHost` reads at most 16 MB of an answer and names its own timeout. `AnimationHost` takes an optional `{ signal }`. The private renderer (`scripts/`) queues first come first served with bounds on length and wait, answers 503 with `Retry-After`, and gives up a job whose asker has gone. A renderer deployed before this refuses a single frame over 512: deploy the renderer first. See RENDER-REVIEW.md.
- The tools that build a script say a warning repeated over many blocks once, with its count and lines, and keep the `Not rendered:` line within a budget so that other warnings are still read; budgets used by half or more are said (`Budgets used: …`), and a limit's refusal says what was used. A mistake that is not a parse error gets `error.line` and `error.column` where the engine can tell. See the engine's DIAGNOSTICS.md. No tool or schema change.
- The four-view picture of a moderately heavy model is drawn, where there was none: up to 1,600,000 triangles (`MOST_SAMPLED_SHEET_TRIANGLES`) from an even, repeatable sample of at most 400,000, and past the pixel budget at one sample a pixel or half the resolution, chosen by counting before drawing. Such a sheet has an amber `APPROXIMATE PREVIEW` band along its top (20 pixels taller), `sheetPixels` returns `approximate`, and `SHEET_CAPTION` says what the band means. Past those limits there is still no picture. A model within the old limits, the card, the character views, the view and what is saved are unchanged. See PREVIEWS.md.
- The four-view picture of a moderately heavy model is drawn, where there was none: up to 1,600,000 triangles (`REDUCED_SHEET_TRIANGLES`) from an even, repeatable sample of at most 400,000, up to 3,200,000 (`MOST_SAMPLED_SHEET_TRIANGLES`) from a reduced one (at most 100,000 triangles, one sample a pixel, no skinned meshes, a kept triangle grown 4 times at most), and past the pixel budget at one sample a pixel or half the resolution, chosen by counting before drawing. Such a sheet has an amber `APPROXIMATE PREVIEW` band along its top (20 pixels taller), `sheetPixels` returns `approximate`, and `SHEET_CAPTION` says what the band means. Past those limits there is still no picture. A model within the old limits, the card, the character views, the view and what is saved are unchanged. See PREVIEWS.md.
- Fonts: a Noto family's bold pages are loaded when 700 follows it on its line (`font "Noto Serif JP" 700`), as well as for a `weight` statement. Before, such a text had no bold face to draw with.

- `get_part` answers a shader with one real frame where the deployment has a renderer (`McpEnv.animation`): a material on a lit sphere, an aurora over stars with the camera turned to its azimuth as the engine evaluated it (so a one-line block, an expression or a comment aims it the same). `previewType` (`swatch`, `approximate`, `none`) and `preview` say which picture came. Without a renderer, or when it fails, a material keeps the four views flagged as approximate and an aurora gets no ground-only picture; the note says only that the renderer failed, never what it failed with. `usage` and a shape's answer are unchanged.

- `render_frames` adds advisory warnings from the frames it already returns: frames that are almost all dark or white, clipped highlights or shadows, and identical pictures at different times (a repeated time does not count), each with its times. They follow the existing text and sit in `structuredContent.warnings` with `warningsChecked`; `duration` and `frames` are unchanged. No renderer or view change.

- The view draws kinetic overlay text, 2D shapes, charts, counters, fixed images and labels anchored to a named part. `render_frames` reports, for each time, overlay text that leaves the frame or overlaps other text (`structuredContent.frames[].overlays`); frames from an older renderer are answered as before.

- Add list_shots, search_shots and get_shot for the camera shot library and get_timeline, which reads the key times, cuts and duration of one script's camera. See CAMERA-MCP.md.

- Add get_exploded_view, which writes named parts as `animate` blocks that fly apart and come back. It only writes source: at most 64 parts and 200 000 bytes.

- View r38 keeps the original MCP source for display and copying across drafts and publications. Apply migration 0007 before rollout.

- View r37 adds optional part publication, versioned imports, search_parts and get_part. Apply migration 0006 before rollout.

- View r36 loads embedded GLB models via upload_model, supports frame rendering and publishes the original file.

- View r35 supports golf turf and putts and keeps r34 addresses working.

- View r34 adds polished metals, trees and grass.

- View r33 packs shader sources and adds the new lighting and surface controls. Browser frame review reports exposure and edge statistics.
- View r32 supports night skies and the Milky Way and retains previous view addresses.

- View r31 renders sky, clouds and rainbows. Keep earlier view addresses readable.

- View r30 randomizes swell groups and wind ripples with a repeatable water seed. Depth blur integrates adjacent pixels before bloom.

- View r29 adds moving planar reflections and multiscale waves to water and prevents sharp edges from leaking into defocused backgrounds.

- View r28 supports the new physics cues, joints, optical effects, materials and scenery. Drive focus pulls from the player clock and keep earlier view addresses readable.

- Rest seated hands on the lap between gestures and drape tagged skirt panels over the thighs.

- Frame named subjects and switch shots. Support seated conversations, delayed torso turns and optional spring motion.

- Add natural idle, ten gestures, speech cues for gestures, gaze and reach,
  delayed head turns and crossfades between VRMA clips.

- Accept phrase accents or inline Japanese YomiScript and store compact v2 speech plans.

- **Download Movie** lets users save and retry a finished recording in chat.
  Shared pages still request the download automatically.

- **View discovery in older conversations.** `resources/list` includes every supported
  View URI so hosts can find saved references before calling `resources/read`.
  Tools continue to reference only the current View.

- **`torus` size `D t D`, `D D t`, `t D D`** (0 < t < D/2) is outer diameter D and tube diameter t,
  the ring in XZ, XY or YZ (engine fix from `@gui-chat-plugin/shapescript`); the tool guidance says so.
- **Save Movie and GIF** in the view, for a model that moves. **Save Movie** records one full
  playthrough, from 0 to the end and not looped, at 30 fps, 720p by default with a 1080p choice,
  from the stage's canvas at the drawing buffer the browser really gave and in the frame's own
  shape. Its sound is a tap on the sound's audio graph (`ModelSound.tap()`), so the `jingle`, a
  `dialogue`'s recorded lines and the speech of `yomi` lines are in it as heard; a `speech device`
  line is not. MP4 where `MediaRecorder` makes it, else WebM. The controls and the camera are held
  while it records, with a progress strip and Cancel (Escape); it stops cleanly, and puts the model
  back as it stood (time, playing, sound, camera), when cancelled, when the page is hidden, when
  the recorder fails, or when a new model, the host or a page leaving replaces what it records.
  The file goes through the host's `downloadFile`, else as a link. **GIF** is a short silent loop
  (the first 10 s at 10 fps, at most 100 pictures of at most 480 px) made in the page by a small
  encoder of its own, nothing fetched. The model downloads are as they were. Needs
  `@gui-chat-plugin/shapescript` with `ModelSound.tap()`, which is in its Unreleased.

- Motions of up to 300 s, as the engine now plays (a VRM's `motion` was 120 s, `physics`, `jingle`,
  `clip` and `dance` 30 s): `render_frames` takes times from 0 to 300 s, and the instructions say
  300 s at most for a `motion`. The review still samples at most 240 times, coarser on a long
  motion, and says so. A `yomi` line may start at up to 300 s (it was 120).

- `get_motion_info` and the Leap advice also hold for the library's Ani 0.20.2 (SHA-256
  `d3f4d2b0…`) and 0.21.0 (`986941fb…`), same library id, which matched all eight motions exactly
  in `motion-data --verify`; 0.20.1 still holds. "Ani" resolves to 0.21.0 when it is the latest.

- The view and a shared model's page may import modules from
  `https://share.mulmocast.com` for the speech Worker (the page's CSP allows only `/yomi/v1/`
  there; the MCP view's `resourceDomains` names the origin).
- The view has a new address, `ui://shapescript/view-0.18.0-r2.html`, so that a host asks for the
  CSP again; the address of 0.18.0 is still answered, as the earlier ones are.
- `check_shapescript` and `present_shapescript` refuse a model whose camera was skipped for its
  `fov`, or whose `gaze camera` is unused for want of a positioned camera, saying how to write one.
  Nothing is synthesized or shown. Other warnings are as before.
- For calm talk the instructions, the guide and the Ani advice say not to use `Talk.vrma`, even at
  speed 1. The `dialogue` and `// @yomi` examples are now a quiet scene with a camera. A check with
  a `// @yomi` line no longer calls its mouth keys silent.
- For a host that shows only `title` and `script` on `present_shapescript` (older ChatGPT), a first
  nonblank line `// @yomi <JSON array>` in the script asks for speech as `yomi` does, and is left
  blank in the model. `check_shapescript` validates it without synthesizing. A misplaced,
  malformed or repeated line, one beside `yomi` or a `dialogue`, and one on a server without speech
  are refused. The guide and instructions say so where speech is configured.
- Opt-in Japanese speech: with `McpEnv.yomi`, `present_shapescript` takes `yomi` (up to 3 lines of
  words with kana readings) and writes a `dialogue` with the synthesized recording into the model.
  The private renderer synthesizes it at `/yomi` when started with `RENDERER_YOMI=on`. The
  assistant is never sent the recording, and `show_shapescript` leaves long recordings out of the
  source it reads.
- `check_shapescript` adds advice, in its text, for Ani pitfalls that still build: a T pose or
  both arms raised, a fast `Talk.vrma`, silent mouth keys, and a tested hurdle for a default
  `Leap.vrma`. The guide says the same. With advice, it asks for the advice to be reviewed before
  the model is shown.
- A check or showing of a model with an avatar no longer reports a face or a spoken mouth as not
  drawn because the stand-in has no VRM expressions: it says they are not evaluated.
- `get_motion_info` takes `model: "Ani"` (the latest version of the library's Ani) and an exact ref
  of hers, where the file is one the stored numbers were verified for (version 0.20.1). The answer
  says the resolved ref, its SHA-256, how it was verified and what it does not cover. Others are
  refused. `motion-data <clone> --verify <avatar.vrm>` checks a file without writing.
- The instructions and the guide say that `speech device` is not YomiScript, and is not to be put
  in its place.

## 0.18.0

- The instructions and the guide say that a `dialogue` above a named `vrm` moves its mouth (the
  engine is 8.17.0), with an example, and no longer say there is no lip sync. The timing is
  estimated from the text or a recording, the device's voice is not synchronized to it, and the
  server's stand-in check does not show a mouth moving.
- The view has a new address, `ui://shapescript/view-0.18.0.html`; the address of 0.17.0 is still
  answered, as the earlier ones are.

## 0.17.0

- The instructions and the guide say how to write `reach` in a `vrm` block (the engine is 8.16.0):
  one line for each arm moves its wrist toward a named `animate` block or a point, and a `gaze` at
  the same target makes the character look there. There is no grasping or collision avoidance, and
  the server's stand-in check does not show where a hand goes.
- The view has a new address, `ui://shapescript/view-0.17.0.html`; the address of 0.16.0 is still
  answered, as the earlier ones are.

## 0.16.0

- The instructions and the guide say how to write `gaze` in a `vrm` block (the engine is 8.15.0):
  the head and eyes turn toward a named object, followed as it moves, or a point. There is no
  automatic lip sync, and the server's stand-in check does not show where a character looks.
- The view has a new address, `ui://shapescript/view-0.16.0.html`; the address of 0.15.0 is still
  answered, as the earlier ones are.

## 0.15.0

- The instructions and the guide say how to write a `face` block in a `vrm` block, beside its
  `motion` (the engine is 8.14.0): blinks, winks, and keyed expressions and mouth shapes. There is
  no gaze or automatic lip sync, and the server's stand-in has no expressions.
- The view has a new address, `ui://shapescript/view-0.15.0.html`; the address of 0.14.0 is still
  answered, as the earlier ones are.

## 0.14.0

- `loopBlend` on a repeated VRMA motion overlaps successive cycles in playback seconds.
- The instructions and the guide say how to write `layer` in a `vrm` block, which plays another
  motion on part of the body (`upper`, `arms`, `leftArm`, `rightArm` or `head`) over the base
  `motion` (the engine is 8.13.0). The server's stand-in, the view and the animation renderer load
  the files a layer names, from the same list of motions.
- The view has a new address, `ui://shapescript/view-0.14.0.html`; the address of 0.13.0 is still
  answered, as the earlier ones are.

## 0.13.0

- The instructions and the guide say how to write `plant` (0 to 1, default 0) on a `vrm`'s
  `motion` line, which stabilizes foot contacts by leg IK (the engine is 8.12.0). It is not
  full-body IK, and `get_motion_info`'s numbers are still of the raw motion.
- The view has a new address, `ui://shapescript/view-0.13.0.html`; the address of 0.12.0 is still
  answered, as the earlier ones are.

## 0.12.0

- The instructions and the guide say how to write gestures over a `vrm`: `wave` and `point` (left
  or right), `nod`, `shake` and `gesture bone` keys, over a `motion` or a `dance`, or alone. The
  stand-in figure the server checks with now has every humanoid bone (the added ones have no box,
  so its size and counts are as before).
- The view has a new address, `ui://shapescript/view-0.12.0.html`; the address of 0.11.0 is still
  answered, as the earlier ones are.
- Where the avatar library is searched, "Ani" is the library's Ani (by id): a new script may write
  `vrm "Ani"`, which is pinned to her latest public version. The bundled `Ani.vrm` is unchanged.

## 0.11.0

- The avatar library: a new page, `avatar-preview.html` (exported like `animation.html`), shows a
  VRM file, head or full body, for a site where people keep and share avatars.
- The view has a new address, `ui://shapescript/view-0.11.0.html`; the address of 0.10.0 is still
  answered, as the earlier ones are.

## 0.10.0

- Where a deployment gives a real browser (`McpEnv.animation`), a model that moves can be looked
  at over time: a new tool `render_frames` (up to 6 times, one picture in tiles, of a script or of
  the signed-in user's own draft), and an opt-in `animationReview` on `check_shapescript` (an
  avatar leaving the opening camera's frame; its shoes below the floor or in a named `cube`).
  Without one, neither is offered and nothing else changes.
- The package has a second page, `animation.html`, which such a browser opens;
  `serviceAnimationHost` is a host that is another service.
- The view has a new address, `ui://shapescript/view-0.10.0.html`; the address of 0.9.0 is still
  answered, as the earlier ones are.

## 0.9.0

- A new read-only tool, `get_motion_info`: for each of Ani's eight motions, its duration, hips
  displacement, takeoff, apex and landing, the hips' position at the apex, and world positions of her bones in metres at regular
  times (`sampleInterval` 0.05 to 2 s, `bones`), as JSON text. The numbers are worked out
  beforehand from the real files (`scripts/generate-motion-data.ts`); a call fetches nothing.
- The view fetches her files at one commit of `receptron/mulmocast-media`, the one those numbers
  are of, in place of `main`.
- The view has a new address, `ui://shapescript/view-0.9.0.html`; the address of 0.8.0 is still
  answered, as the earlier ones are.

## 0.8.0

- One bundled VRM character: `vrm "Ani.vrm"`, moved by `motion "Salsa.vrma"` (or `Walk`, `Run`,
  `Jump`, `Leap`, `Talk`, `Explain`, `Charleston`) or by a `dance`. These names only: no URL and
  no file of the user's. At most 4 of her in a script. No lip sync.
- The view fetches her files from
  `https://raw.githubusercontent.com/receptron/mulmocast-media/main/vrm/`, only those a script
  asks for, the first time it asks; a failure is said, with **Try again**. Her motions are
  credited under the model. A model with her has no **Download**.
- The server loads no file: it checks a script with a stand-in figure and motions of the same
  length, and answers with no picture and no card, saying so (`structuredContent.standIn`).
- The view's content security policy names `https://raw.githubusercontent.com` and `blob:`
  (the loader's textures), in the MCP Apps fields and ChatGPT's; the shared page's `connect-src`
  names them too.
- `present_shapescript` and a share no longer say a model with her can be downloaded.
- The view has a new address, `ui://shapescript/view-0.8.0.html`; the address of 0.7.0 is still
  answered, as the earlier ones are.
- The view grew by the VRM loader: see the README for its size.

## 0.7.0

- With `@gui-chat-plugin/shapescript` 8.7.0: `hair shoulder` in an `animeHead` (a smooth
  shoulder-length lob), and no dark smears on an `illustrated` face under a blinking eye or a
  moving mouth. The guide says to add no hair lofts of one's own with it and when to give a
  `profile`.
- The view has a new address, `ui://shapescript/view-0.7.0.html`; the address of 0.6.0 is still
  answered, as the earlier ones are.

## 0.6.0

- Reference-driven anime characters. `check_shapescript` and `present_shapescript` take an optional
  `textures`: up to 4 PNGs a host holds (`{ name, data }`, `data` the PNG as base64 or a
  `data:image/png;base64,` address, at most 1.5 MB and 2048 pixels on a side) for a script to name
  in an `animeHead` (`front "front.png"`, `side "side.png"`). They are read by a small decoder here
  (colour types 0/2/3/4/6, 8 and 16 bits, every size checked before a byte is inflated; an
  interlaced PNG is refused with the reason), made at most 512 × 512 and drawn on the head in the
  pictures the assistant looks at, and go to the view of that call with the model
  (`_meta.shape.textures`, now up to 4 MiB of pixels). Nothing is fetched: an entry that gives a
  URL, a file id or a download link is refused with a sentence saying to send the PNG itself, and
  where a host cannot send an image it made the answer of the tool says to build without pictures.
  A picture sent and not named by the script is reported. The pictures are used for that call
  alone: a draft keeps only the script, and sharing publishes only the script.
- For ChatGPT, where an inline PNG cannot be sent: `check_shapescript` and `present_shapescript` (and
  no other tool) take optional `frontImage` and `sideImage`, files as the host gives them
  (`{ download_url, file_id, mime_type, file_name }`, declared in `_meta["openai/fileParams"]`),
  read as `front.png` and `side.png`. Only an https address, with no port or credentials, on
  `oaiusercontent.com` or a real subdomain is fetched: a plain GET with only an `accept` header, no
  redirect followed, a 10 s limit and the body stopped at 1.5 MB as it streams; then the same PNG
  reader and limits as inline pictures. Any other address is refused without a request, and no
  answer names an address, a file id or a token. A file that cannot be read refuses the whole call
  with a sentence saying to build without pictures. The Worker accepts them as it does the rest.
- A character's face keeps its pictures through blink, wink, expressions and mouth shapes: the
  painted eyes and mouth are taken out of the head's picture once (feathered, from the skin around)
  and put back as separate pieces on the head's exact surface, visible at rest and replaced by the
  drawn features when they move, so nothing is covered by a patch of colour. The view's GLB
  download of a script now carries the head's pictures (the download built the model without
  them before).
- `check_shapescript` takes `inspect: "character"`: five separate pictures of a character made with
  `animeHead` (front, 45°, side, back, and a face close-up), turned by the way its head faces, with
  the head's pictures laid on it, to be compared with the references before the model is shown.
  The sheet and the card draw a picture laid by a shape's own coordinates too (the engine's
  `drawTextures: "mapped"`).
- The guide says how to get a character's pictures: none given, generate an original front and
  then a matching profile from it; only a front given, generate the side from it; both given, use
  them. The server itself makes no pictures and calls no image service.
- The view has a new address, `ui://shapescript/view-0.6.0.html`; the address of 0.5.0 is still
  answered, as those before it are.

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
