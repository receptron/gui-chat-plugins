---
name: mulmo3d
description: Create, inspect, and revise Mulmo3DScript (.shape) scenes with the Mulmo3D CLI. Use for local checks, PNG previews, WAV audio or MP4 exports, and handoff to the Mulmo3D MCP View.
---

# Mulmo3D

Keep one editable .shape file in the workspace. For a large scene, change the relevant lines and recheck locally. Preserve the user's source and existing exports.

## Choose an execution path

- Check `node --version` and `mulmo3d --help`. For a trusted standalone bundle on Node.js 22 or later, substitute `node /path/to/mulmo3d.mjs` for `mulmo3d`. A project install may expose `node_modules/.bin/mulmo3d`.
- When the connector offers `get_mulmo3d_cli`, use its manifest to obtain the CLI if the environment can save it. Verify the exact byte count and SHA-256 against the manifest before running it. Avoid pasting a large binary or JavaScript bundle into the conversation.
- Local checks and WAV export need no browser. Local images need Puppeteer and Chromium with WebGL. Movies also need FFmpeg. Try one small frame before a sequence. If a dependency or file transfer is unavailable, use the connected MCP tools for that step. Do not promise local execution just because a connector is installed.

## Iterate

Use `get_shapescript_guide`, `search_features` and `get_feature` for unfamiliar syntax when available. For an existing private draft use `get_draft_source` with the draft ID. Follow pagination using `next` and `nextAt`, joining split lines in order. Keep imported parts and uploaded assets in mind when comparing local and server results.

```sh
mulmo3d check scene.shape --json
mulmo3d render scene.shape --time 0 --width 640 --height 360 -o opening.png
mulmo3d render scene.shape --times 3.99,4,4.01 -o cut-frames
mulmo3d audio scene.shape -o mix.wav
mulmo3d movie scene.shape --fps 24 --start 0 --end 2 -o preview.mp4
```

Choose times within the actual scene. Inspect images around cuts, fast motion and focus changes. Compare the mesh and triangle counts and memory estimates before and after simplifying repeated geometry. A local memory estimate cannot predict a remote limit exactly. For Japanese text use `--fonts` with a directory of Mulmo3D font pages and check the lettering in a frame.

Review motion warnings first. For a switch, use keys with `ease hold`. For repeating particles, keep each one hidden across the reset. For a smooth fast movement, increase only its sampling steps, within the scene budget. Informational differences alone require no retry.

## Deliver

Use `check_shapescript` and `render_frames` where local checks or previews cannot run. If the renderer reports a busy interval, respect it. On repeated resource failures, simplify the scene or use a local preview before retrying. Return requested files with a brief account of what you verified. Still frames alone cannot establish audio quality or smooth playback.

Use `present_shapescript` for an interactive View, preserving the original source and required assets. Give the user the exact private playback link when the tool returns one. Use `edit_draft` for small changes to a saved draft. Only publish when the user asks.
