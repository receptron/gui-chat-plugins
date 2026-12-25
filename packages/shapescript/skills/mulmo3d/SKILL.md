---
name: mulmo3d
description: Create, inspect, and revise Mulmo3DScript (.shape) scenes, CLI first. Use for local checks, PNG previews, WAV audio, Chromium setup, and handoff to the Mulmo3D MCP View. An MP4 file only when the user explicitly asks for one.
---

# Mulmo3D

Keep one editable .shape file in the workspace. Prefer the `mulmo3d` CLI wherever it runs: it is the only way you see a frame. The MCP server draws no pictures. For a large scene, change the relevant lines and recheck. Preserve the user's source and existing exports: the CLI never overwrites a file, so give each output a new name.

"Make a video", "make an animation" or a movie (動画を作って, アニメーションを作って) asks for the scene, not a file: check it, look at PNG frames, and deliver it with `present_shapescript` and its private link. Do not run `movie`, encode a preview MP4 or set up FFmpeg unless the user explicitly asks for a downloadable video file, an export or an MP4 (動画ファイル, MP4, 書き出し, ダウンロード).

## Get the CLI

Needs Node.js 22 or later (`node --version`). Take the first that works:

1. A project that has it: `npx --no-install mulmo3d --help`.
2. npm, in the workspace (not global): `npm install @gui-chat-plugin/shapescript@latest`, then the same.
3. The kit, without npm: `get_mulmo3d_cli` lists `mulmo3d.mjs` and `SKILL.md` with a URL, byte count and SHA-256 each. Save the file from its URL, or in chunks with `file` and `offset` (follow `next`). Verify the byte count and SHA-256 before running it. Never paste the bundle into the conversation.

Then `npx --no-install mulmo3d doctor --json` says what this machine has of what the commands need (add `--fonts <dir>` to check font pages), and `mulmo3d setup` how to install what is missing, changing nothing. `mulmo3d setup --install` installs the browser (below). `mulmo3d docs [topic]` and `mulmo3d examples [topic]` show the command's own documentation and example scripts, offline.

The examples below use the npm form. With the kit, write `node /path/to/mulmo3d.mjs` for `npx --no-install mulmo3d`. `check` and `audio` need nothing else. A connected server alone is not local execution.

## Browser

`render` and `inspect` draw in headless Chromium through Puppeteer 25. It needs WebGL 2: the CLI tries the GPU, then software rendering by itself.

```sh
npx --no-install mulmo3d setup --install
```

That installs Puppeteer 25 and Chrome Headless Shell into a directory of their own (`MULMO3D_HOME`, or `~/.mulmo3d`), not into the workspace or globally. It does not install FFmpeg. `setup` without `--install` only says what is missing. By hand, a Puppeteer beside the CLI or in the directory you run it from is found too:

```sh
npm install puppeteer@25                 # in the workspace
npx puppeteer browsers install           # when the browser is missing (install scripts are often blocked)
# To use a Chrome or Chromium already on the machine, set PUPPETEER_EXECUTABLE_PATH to its real path.
npx --no-install mulmo3d render scene.shape --time 0 --width 320 --height 180 -o probe.png
```

Always try that tiny frame before a larger one or a sequence. If it fails, read the message once and fix what it names: no Puppeteer (install it), the browser did not start (install it, or set the path), no WebGL 2 (point the path at another Chrome). Never disable the sandbox (`--no-sandbox`) or add unsafe GPU flags. If the browser still cannot start, as in a container running as root, stop retrying: there is no picture from anywhere else. Go on with `check` and say that you saw no frame.

## Reuse published parts

Published shapes and effects are parts, each pinned to an exact version (`author/slug@1.0`). With CLI 8.22.0 or later, find and read one from the terminal:

```sh
npx --no-install mulmo3d search "ocean waves" --kind shader --json   # or --kind shape, --category nature
npx --no-install mulmo3d fetch "author/slug@1.0" --json
```

`fetch` prints the part's `usage` (its `import "author/slug@1.0" as Alias` line and a call), its `options`, author and licence, and keeps it in a local cache. Write that `import` line in the `.shape` file and leave it there: the same source works in the CLI and in MCP. `check`, `render`, `inspect`, `audio`, `benchmark` and `movie` resolve a script's imports themselves, fetching each part once from share.mulmocast.com and then reading the cache (`MULMO3D_CACHE_DIR`, or the user's cache directory). A script with no import asks nothing of the network. `--offline` never does: a part that is not cached fails with the `fetch` to run. A textured part brings its one `texture.png`, which `render` draws; a scene takes one such picture.

A part that `search` or `fetch` marks `terrain: true` brings its survey, a terrain ZIP (CLI 8.23.0 or later). Nothing more is needed: the same commands fetch the ZIP once with the part and keep it in the cache beside it, and the imported `terrain { … }` is built and drawn from it. A scene takes one terrain part: a second is refused, and MCP also refuses a textured part beside it, so use neither. With `--offline`, run `mulmo3d fetch "author/slug@1.0"` once beforehand: it caches the ZIP too.

For a `terrain { … }` written in the script itself, give the user's own ZIP (`height.f32`, `surface.u8` and `terrain.json`, at most 12 MB) to each command: `npx --no-install mulmo3d check scene.shape --terrain course.zip`. The file is read locally and sent nowhere. Do not give `--terrain` with an imported terrain part: it brings its own, and the command refuses both. In MCP the same script takes the ZIP as `model_id` from `upload_model`.

With imports, the line numbers in errors and warnings count the linked script, where each import line is its part's block: find the place by the `source` text beside the line. `check --json` lists the imported parts as `parts`. Keep the CC BY 4.0 attribution when you deliver. Only exact versions are imported: never `@latest` or a URL.

Without that CLI, use `search_parts` and `get_part`, keep the pinned `import` for MCP, and in a local preview copy replace the import line with `define Alias` followed by a space and the returned `definition`. Use CLI 8.21.0 or later for particles, water and clouds.

For example, if you name a particle effect `Sparks`, use `particles Sparks {}` for its defaults. Use `particles Sparks { position 2 1 0 }` for a second instance at a different location. Water and cloud effects use `water Alias {}` and `clouds Alias {}`. To offer a new effect, write a self-contained `export define` and show it in the scene. Publish only on explicit request.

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

`check` exits 0 when the script builds, and an error names its line. Fix errors, then motion warnings. For a switch, use keys with `ease hold`. For repeating particles, keep each one hidden across the reset. For a smooth fast movement, increase only its sampling steps, within the scene budget. Informational notes alone require no retry.

Choose times within the scene (`duration` from `check`) and look at frames around cuts, fast motion and focus changes. Compare mesh and triangle counts and the memory estimate before and after simplifying repeated geometry. A local estimate cannot predict a remote limit exactly. When a picture does not explain itself, draw one pass of it with `render --pass`: `depth` (16-bit grey, nearer the brighter; add `--depth-range near,far` so several frames share one scale), `normals`, `object-id` (each named object in its own colour), `shadows` (needs a `light` with `shadow true`) or `lighting`. `inspect --time T --json` draws that frame in the same browser and lists every object with its `name`, `pixels`, `coverage`, `visible` and `bbox`: use it to find a named part that is hidden, off-screen or too small. Name the parts you want to tell apart.

When a scene is slow, run `benchmark` before simplifying. It times the build in Node, the browser's startup, the first frame and each frame after it apart, and `bottleneck` names the phase that costs most, with `advice`. Act on that phase: a costly `startup` or `firstFrame` is paid once a command, so ask for several frames in one command; costly `frames` want a smaller frame or less drawn. Compare runs on the same machine only. Without a browser the answer is partial: `ok` is `false`, the build is timed, `render` and `bottleneck` are `null`, `renderError` says why, and it exits 1. Do not read a bottleneck into that: install the browser and run it again.

For Japanese text pass `--fonts` with a directory of Mulmo3D font pages and check the lettering in a frame.

The CLI draws from the script alone: it does not load a `vrm`, a `model` or a `texture` file (but an imported part's own `texture.png`). Those appear only in the user's View, so say that you have not seen them.

For unfamiliar syntax use `get_shapescript_guide`, `search_features` and `get_feature`. For an existing private draft use `get_draft_source` with the draft ID, follow `next` and `nextAt`, and join split lines in order.

## Deliver

Call `present_shapescript` with the same source and its required assets. The server parses the script and hands it to the View, which draws it in the user's browser. An uploaded asset may still have to pass the server's validation. No picture comes back to you: never say you saw the user's View. Report what `check` and your own local frames showed.

Without the CLI, use `check_shapescript` for diagnostics and `present_shapescript` for the user, and say that no frame was rendered.

Give the user the exact private playback link when the tool returns one. Use `edit_draft` for small changes to a saved draft. Only publish when the user asks. Return requested files with a brief account of what you verified, and by which path. Still frames alone cannot establish audio quality or smooth playback.

## Video file, only on request

Only when the user explicitly asked for a downloadable video file, an export or an MP4. Never as a preview, a check or an extra.

```sh
npx --no-install mulmo3d movie scene.shape --fps 24 -o scene.mp4
```

`movie` draws in the same browser as `render` and takes `--start`, `--end`, `--width` and `--height`. It also needs `ffmpeg` on the PATH with H.264 and AAC (`ffmpeg -version`). If it is missing, ask before installing it (`brew install ffmpeg`, `apt-get install -y ffmpeg`), or deliver frames and `audio` separately and say so.
