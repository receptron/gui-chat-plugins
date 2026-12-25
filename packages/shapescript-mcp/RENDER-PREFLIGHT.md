# Render preflight: what `render_frames` does before the renderer

`render_frames` used to build every scene twice: once in the Worker (`build`, for the script's
errors, its fonts and its textures) and once in the renderer's browser, which draws it. For a
large scene, lettering in Japanese above all, the Worker's copy was the heavier half of the call
and gave the answer nothing. Now a script with no pictures and no model is only **read** in the
Worker, and built once, by the renderer. The code is `src/framesPreflight.ts` and `frames()` in
`src/mcp.ts`; the path past the Worker is in [RENDER-REVIEW.md](RENDER-REVIEW.md).

Only `render_frames` changed. `check_shapescript` (with or without `animationReview`),
`present_shapescript`, `get_part` and the rest build as before.

## The two paths

| The call has                                | In the Worker                                         |
| ------------------------------------------- | ----------------------------------------------------- |
| no pictures and no `model_id` (`readAlone`) | read: size, syntax, font pages. No scene is made.     |
| a picture (the deployment's or the call's)  | built, as before: which pictures the scene draws, and |
| or an uploaded model                        | whether the model is used, are known only by building |

Read alone (`readForRenderer`), in this order, each refused with the words it had before
(`No frames were drawn: the script does not build (line …): …`):

1. times, size and `compareWith` (unchanged, before anything else);
2. the script is a string of at most `MOST_SCRIPT_BYTES` (`sourceOf`);
3. it parses (`parseShapeScript`);
4. its font pages load (`loadFonts`: a page that cannot be read, or more than 48 pages).

The job is then `{ kind, script, textures: {}, fonts?, times, width, height }`, the same job a
built scene with no pictures gave, to the byte.

## What the renderer would turn away unread

`jobRefusal` mirrors `jobIn` and `MOST_JOB_BYTES` (`scripts/renderService.ts`), whose answers
are only `400 not a valid job` and `413 too large`: more than 6 font faces, a glyph outline of
65536 characters or more, a model past 16 000 000 base64 characters, and a script with its
outlines past the job's bytes. These are said in words before the renderer is asked, on both
paths. **Change the two files together**; a test holds `mostJobBytes` to `MOST_JOB_BYTES`.

## When the renderer could not draw

What reaches the Worker (`serviceAnimationHost`), and what `rendererFailure` makes of it:

| From the renderer                                | Kind          | The answer says                           |
| ------------------------------------------------ | ------------- | ----------------------------------------- |
| 429, 503 (`RendererBusyError`)                   | busy          | unchanged: `RENDERER_BUSY`, call again    |
| 422 with a diagnostic (`ScriptRejectedError`)    | rejected      | the engine's diagnostic, line and column  |
| 400, 413                                         | `refused`     | the job, not the script; do not repeat it |
| no answer in 150 s (or a local host's 120 s)     | `late`        | nothing learnt; a lighter call, or later  |
| any other status but 500, an answer not a result | `unreachable` | nothing learnt; the same call later       |
| 500 `render failed`, or any other error          | `failed`      | no reason given; the CLI, a lighter call  |

**The Worker never builds a scene because a renderer failed.** A scene a browser could not draw
may be more than the Worker has room for, whatever the status was. The only build in
`render_frames` is the one before the renderer is asked, for a call with pictures or a model.

A caller that has gone (`request.signal`) is answered so. The signal is still handed to the
renderer, and the queue and its busy answers are untouched.

## The script's diagnostic, from the renderer (422)

A script the engine refuses on building (a name not defined, a limit) is met in the renderer's
browser, and its diagnostic is carried back as data across each boundary:

1. **The page** (`src/view/animation.ts`): `Stage.draw` notes what the engine threw while
   reading and building the script (`refusedByEngine`, `src/view/stage.ts`), and only that is
   answered as `{ kind: "rejected", diagnostic }` (`diagnosticOf`, with the script for its
   place). Anything else the page throws (a canvas, WebGL, an avatar's file) is thrown as before.
2. **The host** (`fromWire`): a `rejected` answer becomes a `ScriptRejectedError`.
3. **The service** (`scripts/renderService.ts`): that error is answered
   `422 { "error": "script", "diagnostic": { code, message, line?, column? } }`. Every other
   failure is still logged there and answered `500 { "error": "render failed" }`.
4. **The Worker** (`serviceAnimationHost`): a 422 with such a body is a `ScriptRejectedError`
   again, and `frames()` answers `No frames were drawn: the script does not build (line …): …`,
   the words a build in the Worker gave.

At each step the diagnostic is read again field by field (`rejectionIn`): a `code` of
`PARSE_ERROR`, `EVALUATION_ERROR` or `LIMIT_EXCEEDED`, a message of at most 1000 characters, a
line and a column. Nothing else crosses: no stack, no budgets, no part of a picture, a model or
a font. A 422 that is not this is a failure that says its status alone.

Busy (429, 503 and `Retry-After`) and the time limits are as they were: a job past its time is
still a 500 from the service, or no answer in 150 s.

**With an older renderer** (one that answers 500 for a refused script too) the Worker cannot tell
the script from the renderer, and does not build to find out. The answer says the renderer gave
no reason, suggests a lighter call or the same call once more, and names the mulmo3d CLI
(`mulmo3d check scene.shape --json`, `mulmo3d render scene.shape --time 1 -o frame.png`) for
asking on the user's own machine. An older Worker with a new renderer reads the 422 as a
failure of the renderer, as it read the 500, so the two may be deployed in either order.

**What this costs.** A script that parses and does not build now reaches the renderer and takes
a browser for the seconds it needs to refuse it, where it was refused in the Worker before. The
engine's limits are the same in both places.
