# Render review: `render_frames` under load

What happens to a `render_frames` call (and `animationReview`, and `get_part`'s swatch) between an
assistant and the browser that draws it, where each bound is, and what the caller is told when a
bound is met. Read from the code and from `ops/renderer/README.md`; nothing here was measured
against production (see [Not verified](#not-verified)).

## The path as deployed

```
assistant ── MCP ──> share-site Worker        packages/share-site/worker/worker.ts
                       serve() → frames()      src/mcp.ts
                       serviceAnimationHost    src/animation.ts   asks once, 150 s, reads ≤ 16 MB
                       privately()             share-site/src/renderer.ts
                         │  HTTPS, Bearer ANIMATION_TOKEN, no redirect
                         ▼
                     Cloud Run shapescript-render   (--timeout=160, --max-instances=2)
                       renderService           scripts/renderService.ts   validates the job again
                       renderQueue             scripts/renderQueue.ts     FIFO, bounded
                       puppeteerAnimationHost  scripts/animationHost.ts   one browser per job, 120 s
```

The Worker has no `ANIMATION` service binding in `wrangler.toml`, so production takes the
`ANIMATION_URL` branch. `privately()` hands the renderer's status and headers back untouched, so
`Retry-After` survives it (`share-site/test/test_renderer.ts`).

## Bounds

Each with what happens past it:

- MCP (`framesAsked`): 1 to 6 times, each 0 to 300 s. Refused before any picture is read.
- MCP and renderer: a tile 64 to 512 a side, a single time 64 to 1280. Refused by the tool; 400
  from the renderer.
- MCP: the script, pictures and files, bounded as for every tool. Refused.
- Renderer (`jobIn`): no unknown field; script, textures, glb and fonts each checked. 400
  `not a valid job`.
- Renderer: a body up to `MOST_JOB_BYTES`, declared or chunked. 413.
- Renderer's line: one drawing and three waiting (`mostWaiting`). 503 busy with `Retry-After`.
- Renderer's line: 20 s waiting for a turn (`mostWaitMs`). 503 busy with `Retry-After`.
- Renderer: 120 s drawing (`timeoutMs`), then the browser is ended. 500 `render failed`.
- Worker's client: 150 s for the whole answer (`SERVICE_TIMEOUT_MS`). "did not answer in 150 s".
- Worker's client: an answer up to 16 MB (`MOST_RESULT_BYTES`). "answered more than is read", and
  the rest is dropped.
- Cloud Run: 160 s a request. Its own 504.

The times nest: 20 s waiting + 120 s drawing + up to 5 s closing a browser = 145 s, under the
Worker's 150 s, under Cloud Run's 160 s. Change one and check the others.

**One frame at 1280.** A tile's side is `mostFrameSide(times.length)`: 512 for two or more times,
1280 for exactly one (the same time twice is two tiles). One 1280×1280 frame is 1.6 M pixels,
about six 512×384 tiles (1.2 M), so it is about the same work and the same size of answer. The MCP
server and the renderer both apply the rule (`frameSize(width, height, most)`); `animationReview`
and its view stay at 512. The page (`dist/animation.html`) needed no change.

## When the renderer has no room

A job turned away was never begun, and nothing about it is wrong. That is kept apart from a render
that failed, all the way to the assistant:

1. `renderQueue` throws `RendererBusyError(retryAfter)`: seconds from a running mean of how long
   jobs have lately taken, times the jobs ahead, kept within 1 to 120.
2. `renderService` answers 503 `{ "error": "busy", "retryAfter": n }` with `Retry-After: n`.
3. `serviceAnimationHost` reads **429 or 503** as busy, takes `Retry-After` (seconds or a date),
   or 15 s where there is none, drops the body, and throws `RendererBusyError`. It does not ask
   again itself: a retry inside one tool call would hold the caller for minutes and add load at
   the worst time.
4. The tool answers:
   - `render_frames`: `isError`, "the renderer is busy … make the same call again in about n s,
     unchanged", and `structuredContent.error = { code: "RENDERER_BUSY", message,
retryAfterSeconds }`. Its description tells an assistant the same, so a busy answer is not
     taken for a broken script.
   - `check_shapescript` with `animationReview`: the check still answers; the review is
     `{ status: "busy", retryAfterSeconds }` (a failure stays `{ status: "failed" }`).
   - `get_part`: the fallback note says the renderer is busy and to ask again, not that it failed.

Cloud Run answers 429 by itself when every instance is full; it names no wait, so the caller is
told 15 s.

## Nothing left behind

- **A caller that goes.** `AnimationHost` takes `{ signal }`. `render_frames` passes the request's
  signal; the Worker's fetch carries it and its own 150 s; `renderService` aborts a signal of its
  own when the connection closes before its answer. A job waiting then leaves the line
  (`GivenUpError`), and one being drawn has its browser closed. Nothing is answered or logged as a
  failure for it.
- **A browser.** Closed in `finally` whatever came of the job; `SIGKILL` after 5 s where it will
  not close, and the line is not held past that. One that finishes launching after its job was
  over is closed too.
- **The line.** A waiting job's timer and abort listener are removed when it gets its turn, times
  out or leaves; a job that fails hands the turn on.
- **An answer not read.** A busy, failed or oversized answer's body is cancelled.

## Tests

- `test/test_renderQueue.ts`: order, the bound on length, the bound on waiting, an asker that
  goes (waiting, and before its turn), a failed job, the hint's bounds.
- `test/test_renderService.ts`: 503 with `Retry-After` in header and body and through the client,
  the single-frame size rule, a closed connection aborting its job.
- `test/test_animation.ts`: the size rule and the schema an assistant sees, the busy answers of
  `render_frames` and `animationReview`, the client's reading of 429/503/`Retry-After`, its bound
  on an answer, its timeout and its caller's signal.
- `share-site/test/test_renderer.ts`: the hint through the deployed (`ANIMATION_URL`) branch.

No test drives a real Chrome: `scripts/verify-animation.ts` does, by hand.

## To deploy

1. **Renderer before Worker.** The renderer validates sizes itself: an old one answers 400 to a
   single frame over 512, which the tool reports as a failed render.
2. **Cloud Run concurrency.** `ops/renderer/README.md` deploys with `--concurrency=1`. With that,
   Cloud Run never hands the process a second request: the line above is never used, and a full
   service is Cloud Run's own 429 with no `Retry-After` (still read as busy, with 15 s). For
   first-come-first-served and a real hint, deploy with `--concurrency=4` (one drawing and three
   waiting, `mostWaiting + 1`). Drawing is still one browser at a time in each instance.
3. Keep `--timeout=160` at or above the Worker's 150 s.

## Not verified

- Nothing was run here: no tests, typecheck, lint, prettier, build or deploy. The new tests were
  written against the code by reading it.
- The deployed settings are taken from `ops/renderer/README.md`, not read from Cloud Run. How
  Cloud Run spreads requests over two instances at `--concurrency=4`, and how long it holds a
  request before its own 429, were not measured.
- Render time at 1280 a side under SwiftShader is argued from pixel counts, not timed. If it nears
  120 s on heavy scenes, lower `MOST_SINGLE_FRAME_SIDE`.
- `request.signal` only fires in a Worker with the `enable_request_signal` compatibility flag,
  which `wrangler.toml` does not set (and this change does not add): there, the Worker's 150 s is
  what ends a call whose caller left. The renderer's own check (a closed connection) works
  regardless.
- The MCP endpoint takes `render_frames` without signing in, and the Worker has no rate limit on
  it (only `/mcp/yomiscript` has one). The renderer's bounds protect the renderer, not fairness
  between callers.
- `/yomi`'s 503 is as it was (no `Retry-After`).

## Left for a separate change: before and after of two drafts

Comparing two private drafts at the same times is not in this change. Done with what exists it is
two jobs for one call: two places in a line of four, and up to twice 145 s, past what a tool call
should take, so it would make the renderer less reliable for everybody else. Done properly it is a
new job kind (two scripts, one browser, one sheet with the pairs side by side, or a difference
picture), which changes `animation.html`, the wire format, `jobIn`, payload limits for two sets of
pictures, and the draft ownership checks for both ids. That is a renderer release of its own.
Until then: call `render_frames` once for each draft with the same `times`, `width` and `height`.
