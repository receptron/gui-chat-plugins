# share-site

> **アバターライブラリの正式なドキュメント(日本語):
> [Avatar3DScript/docs/avatar-library.md](https://github.com/receptron/Avatar3DScript/blob/main/docs/avatar-library.md)**
> (the canonical documentation of the Avatar Library). What is below is only what running it here
> needs.

The one site what is made with these MCP servers is shared at: **https://share.mulmocast.com**. One
account (X), one page for a maker (`/<handle>`) with everything they shared whatever its kind, and
an address for each thing (`/<handle>/<id>`). It is a Cloudflare Worker with a D1 database, and is
not published to npm.

| Kind     | MCP server                                | From                                    |
| -------- | ----------------------------------------- | --------------------------------------- |
| 3D model | `https://share.mulmocast.com/mcp/mulmo3d` | [`shapescript-mcp`](../shapescript-mcp) |

What signs people in, keeps what they share and shows it is
[`@gui-chat-plugin/mcp-site`](../mcp-site). Here is what the site says of itself (`src/site.ts`:
its name, its scope, its asking, its servers and kinds), the worker, and the database's
migrations.

## Avatar Library

VRM 1.0 avatars that people upload, keep and share. It is there only where the R2 bucket is bound
(`AVATARS`).

### Domains and paths

`workers_dev` and `preview_urls` are off: the worker answers at these two domains only.

| Domain                      | What answers                                                              |
| --------------------------- | ------------------------------------------------------------------------- |
| `share.mulmocast.com`       | Everything: the site, the library, the bundled files, `/mcp/mulmo3d`      |
| `shapescript.mulmocast.com` | The site's old address (below): `/mcp` and old links. No library or files |

On `share.mulmocast.com`:

| Path                                            | What it is                                                    |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `/avatars`, `/avatars/<id>`                     | Search, your own, upload; one avatar's versions               |
| `/avatar-preview`                               | The sandboxed page a file is drawn in                         |
| `GET /api/avatars?q=…` (`&mine=1` for your own) | List (the public ones when not `mine`)                        |
| `GET /api/avatars/<id>`                         | Its versions (private ones to their owner only)               |
| `POST /api/avatars?name=…&version=…`            | Upload (the body is the file), signed in, from this site      |
| `DELETE /api/avatars/<id>/<version>`            | Withdraw; the number is never used again                      |
| `/avatars/<id>/<version>/<sha256>.vrm`          | The file                                                      |
| `/assets/<ANI_COMMIT>/vrm/<file>`               | The bundled avatar (`Ani.vrm`), its motions and `credits.txt` |

`POST` also takes `id` (a new version of an avatar of yours), `visibility`, `license` and
`rights=1`.

### The part catalog: `/api/mulmo3d/parts`

`GET /api/mulmo3d/parts` is the reusable parts (shapes, generators, materials and shaders) for a reader that is not an MCP
host, the Mulmo3D CLI for one: no sign-in, read only, JSON.

| Address                                                   | What                                                       |
| --------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /api/mulmo3d/parts?query=…&kind=material&category=…` | `{ parts }`: what `search_parts` answers (each optional)   |
| `GET /api/mulmo3d/parts?ref=author%2Fslug%401.0`          | That exact version, flat, with `block` and maybe `texture` |

`texture` is there for a textured part only, as `data:image/png;base64,…`. A mistake is
`{ "error": "…" }` (400 for what was asked, 404 for a part that is not available). It is
[`shapescript-mcp`'s `partsCatalog`](../shapescript-mcp#the-catalog-over-http-partscatalog), which
reads as `search_parts` and `get_part` do: a hidden work's part, one off its maker's page and a
blocked maker's are not there, and no draft or storage key is told. Answers are `no-store`.

### The Mulmo3D CLI: `/mulmo3d/…`

`/mulmo3d/mulmo3d.mjs`, `/mulmo3d/SKILL.md` and `/mulmo3d/manifest.json` are static files
(`worker/public/mulmo3d`, not committed): `yarn kit` copies the engine's built CLI and its skill
there and writes their lengths and SHA-256, and `yarn deploy` runs it after the builds, failing
when either file is missing. Cloudflare serves them without running the worker, and the worker's
script holds none of them: `get_mulmo3d_cli` reads the manifest through the `ASSETS` binding, and
a file only when a host asks for a chunk of it
([`shapescript-mcp`](../shapescript-mcp#the-cli-get_mulmo3d_cli)). Deployed without the kit, the
tool answers that the CLI is not available.

### Bundled files: the pinned commit, and no fallback

`Ani.vrm`, the eight motions and `credits.txt` are those of
[`receptron/mulmocast-media`](https://github.com/receptron/mulmocast-media) at the commit
`ANI_COMMIT` in [`shapescript-mcp/src/ani.ts`](../shapescript-mcp/src/ani.ts) (now
`9bd3ef9a6c372c7febd4d3ba4d2a36f57c04feda`). The bucket is their only source: nothing falls back to
GitHub or anywhere else, so **a file that was not seeded is a 404** and a model that uses it cannot
show it. To move the pin, change `ANI_COMMIT`, run `yarn motion-data <media checkout>` in
`shapescript-mcp`, seed, then deploy. Keep the old commit's objects in the bucket.

### Sizes and limits

- A file is at most 48 MiB, to upload and to preview.
- One person: 20 uploads begun in a day, 100 versions and 1 GiB kept at once.
- A file must also pass `src/validateAvatar.ts`: a self-contained VRM 1.0 GLB, PNG or JPEG images,
  no compression extensions, and limits on triangles (2 million), image size (8192 a side) and
  more.

### Visibility and consent

- `private` (the default): only the owner, signed in.
- `unlisted`: anybody who has its id or address; never in search.
- `public`: listed and found by anybody, and by assistants.

`unlisted` and `public` need a license (`CC0-1.0` or `CC-BY-4.0`) and the uploader's statement that
they have the right to share it (`rights=1`, a checkbox on the page). Withdrawing stops the site
serving a file (a cache may keep it for five minutes); it does not take back copies or the CC
license on them. A shared model that names an `unlisted` avatar gives its address to whoever reads
the model.

### Content security

- `/avatars` pages: `default-src 'none'`, scripts by nonce only, `connect-src` and `frame-src`
  `'self'`, not frameable.
- `/avatar-preview`: `sandbox allow-scripts` (an opaque origin) with `connect-src blob:`, framed by
  this site only. It gets the file's bytes from its parent and fetches nothing.
- The MCP view is allowed to fetch from `https://share.mulmocast.com`, and checks a library file's
  SHA-256 against its name.

## Adding a kind

1. Its package exports a `Kind` (as `shapeKind` is) and a `serve(request, env)` that keeps what it
   shares with mcp-site's `keep`, as shapescript-mcp does.
2. In `src/site.ts`: add the kind to `kinds`, a server to `servers` (`/mcp/<name>`), and its path
   to `answer`. In `worker/worker.ts`: its view.
3. Nothing in the database changes: a work's kind is a column.

## Where the site began

It was ShapeScript's alone, at `shapescript.mulmocast.com`, with its MCP server at `/mcp` and a
model at `/shapes/<handle>/<id>`. The worker still answers at that address:

- `https://shapescript.mulmocast.com/mcp` is the ShapeScript server, for the hosts that have that
  address. A host signed in there stays signed in (a token is for the address it was got at), and
  what it shares is at `share.mulmocast.com`.
- A page asked there, or at an address under `/shapes/`, is sent on (301) to where it is now.
  Models shared then have the ids they had.
- A browser signs in again at `share.mulmocast.com`: a cookie is one address's.

The worker's name (`shapescript-mcp`), the letters in its cookies and tokens (`ss`) and the
database's name (`shapescript`) are from then too, and are kept: changing them would sign
everybody out, or need the secrets and the data moved.

The 3D server is now called **Mulmo3D** where people read its name, and its language
**Mulmo3DScript**: the front page, the Avatar Library, and what a host is told the server is
called (`resource_name`, at every address). The tools' names (`present_shapescript`, …), what the
server says it is (`serverInfo.name`, `shapescript`), the view's address (`ui://shapescript/…`),
the scopes and the `[ShapeScript texture]` log prefix are the ones hosts and log filters have, and
stay.

It has an address with that name too, and it is the one to give a new host:

| Address                                       | For                                                  |
| --------------------------------------------- | ---------------------------------------------------- |
| `https://share.mulmocast.com/mcp/mulmo3d`     | A host connected from now on. On the front page      |
| `https://share.mulmocast.com/mcp/shapescript` | The hosts that have it. Not on the front page        |
| `https://share.mulmocast.com/mcp`             | The same, and what a host means that names no server |
| `https://shapescript.mulmocast.com/mcp`       | The hosts from when the site was ShapeScript's alone |

- The same server and the same view answer at each. None is sent on to another: a host posts to
  the address it has, and a redirect would not carry that.
- Each is a resource of its own (`/.well-known/oauth-protected-resource/<path>` names the address
  asked), and a token is for the one it was got at. A host signed in at `/mcp/shapescript` or
  `/mcp` stays signed in there; moved to `/mcp/mulmo3d`, it signs in once more.
- A host that names no resource means `/mcp`, as before: `/mcp/mulmo3d` is never the unnamed one.
- A host signs somebody in when it connects, at every one of these addresses (`mustSignIn`): a
  request with no token — `initialize` and `tools/list` too — is answered `401` with
  `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/<path>",
scope="works:share"` before its body is read, and one with a token that is not known or is past
  its time the same with `error="invalid_token"`. `OPTIONS` (a browser's preflight), the
  `/.well-known/…` and `/oauth/…` addresses a host is sent to, the site's pages, the Avatar
  Library and `/mcp/yomiscript` are answered as before. A host connected earlier without signing
  in is asked to on its next request.
- Every tool of the 3D server, the upload and Avatar Library tools too, declares `oauth2` only
  (scope `works:share`) in `securitySchemes` and `_meta.securitySchemes`: none says `noauth`.

## Deploying

The maintainer deploys by hand, with `wrangler` installed and signed in (`wrangler login`;
`wrangler` is not among this repo's dependencies). From `packages/share-site`, in this order:

```bash
# 1. once: the bucket. Keep it private (no r2.dev address, no domain of its own)
wrangler r2 bucket create mulmocast-avatars
# 2. before the first deploy, and whenever ANI_COMMIT changes: the bundled files
node scripts/seed-avatars.mjs <mulmocast-media checkout>            # dry run: checks SHA-256s
node scripts/seed-avatars.mjs <mulmocast-media checkout> --remote   # uploads
# 3. when migrations/ has a new file (0003_avatars.sql, the library's table, is one)
yarn migrate
# 4.
yarn deploy    # builds what it is made of, then wrangler deploy
```

The checkout must have the pinned commit: the files are read from its git objects, not its working
tree.

A migration that changes a table the running worker reads (`0002_works.sql` does) is applied and
the worker deployed straight after: between the two, the old worker cannot read what is shared.
`0003_avatars.sql` only adds a table.

Also made once, each written out in `worker/wrangler.toml`:

- the D1 database, bound as `DB`;
- the X app's id and secret as the secrets `X_CLIENT_ID` and `X_CLIENT_SECRET`, with a callback
  address in the app for each address people sign in at
  (`https://share.mulmocast.com/api/auth/x/callback` and
  `https://shapescript.mulmocast.com/api/auth/x/callback`). The app only says who somebody is, so
  it is one app ("Mulmocast") for every site that signs in this way;
- `DAILY_SHARE_EXEMPT_ID_HASH`, an optional Worker variable containing the lowercase SHA-256 hex digest of one authenticated internal `users.id`. This account skips the daily counter for Mulmo3D publications and updates. Other accounts share a limit of 40 successful writes per UTC day. The 500-work storage limit, ownership and moderation rules still apply. This setting grants no administration rights.
- `ADMIN_TOKEN`, a secret of 24 characters or more, for whoever runs the site;
- the two custom domains (`routes`): the `mulmocast.com` zone is in the account that deploys.

### Rendering in the browser and CLI

The site hands a scene to the browser View. Agents with a shell can inspect frames
with the [Mulmo3D CLI](#the-mulmo3d-cli-mulmo3d). The site does not expose
`render_frames`, `animationReview`, or server-generated preview images. It ignores
any animation host supplied by a caller. See `test/test_share.ts`.

The deployed configuration uses `YOMI=view`. A legacy installation that explicitly
sets `YOMI=on` still needs `ANIMATION_URL` and `ANIMATION_TOKEN` for speech at
`/yomi`. Neither speech mode sends 3D jobs to a server.

### Speech made in the view (`YOMI=view`)

With the secret `YOMI` set to `view`, the worker makes no sound and needs no renderer: it sends the
words and accents or inline YomiScript of each line to `/mcp` at `YOMI_ORIGIN` (`speak_japanese`), with the secret
`YOMI_SERVICE_KEY` in the `X-Yomi-Service-Key` header, and the view makes the sound from the plans
it answers. This same worker serves `/mcp/yomiscript` on `share.mulmocast.com` in deployment and
must not fetch from itself, so `YOMI_ORIGIN` is another address: a bare HTTPS origin (no
credentials, path, query or fragment), and neither of the site's own. With either secret missing, or
such an origin, there is no speech. A redirect is refused.

Before deploying the Chibi reader, stage the pinned browser modules and Apache license
once in R2. From `packages/share-site` run the following commands. The upload rechecks
all four hashes. Keep earlier prefixes for cached views.

```sh
assets=$(mktemp -d)
npm pack yomiscript@0.2.0 --ignore-scripts --pack-destination "$assets"
tar -xzf "$assets/yomiscript-0.2.0.tgz" -C "$assets"
node scripts/seed-yomi.mjs "$assets/package/dist" --chibi
node scripts/seed-yomi.mjs "$assets/package/dist" --chibi --upload
```

The browser fetches `browser.mjs`, `ja-chibi_voices.mjs` and `ja-chibi_engine.mjs` from
`/yomi/chibi-0.2.0/` with a license link to `CHIBI-LICENSE` there.

The view gets its Kokoro fallback from
`GET /yomi/v2/<file>`, served out of the Avatar Library's bucket to any page, cached for good. Only
these files are served:

```
prosody_runtime.mjs  prosody_worker.mjs  word_gain.mjs
lib/core.mjs  lib/kokoro.mjs
ort/ort.wasm.min.mjs  ort/ort-wasm-simd-threaded.mjs  ort/ort-wasm-simd-threaded.wasm
models/enc_w16.onnx  models/f0n_w16.onnx  models/dec_w16.onnx
voices/jf_alpha.bin
NOTICE.txt
```

Each is answered with `Link: </yomi/v2/NOTICE.txt>; rel="license"`.

Set it up in this order, from `packages/share-site`, with those files in one directory laid out as
above:

```bash
node scripts/seed-yomi.mjs <asset directory>            # dry run, offline: checks SHA-256s
node scripts/seed-yomi.mjs <asset directory> --upload   # publishes: see the licenses below
yarn deploy
wrangler secret put YOMI_ORIGIN --config worker/wrangler.toml       # https://…
wrangler secret put YOMI_SERVICE_KEY --config worker/wrangler.toml
wrangler secret put YOMI --config worker/wrangler.toml              # view
```

Production already has `YOMI_ORIGIN` and `YOMI_SERVICE_KEY` set. After deploying, try one spoken
line: the tests use a fake speech server.

The pinned SHA-256s are in the script. Since a cache keeps each address for good, never upload other
bytes under an existing version. Keep v1 available for cached views. Before deploying v2,
stage the updated YomiScript web files including `lib/core.mjs` and `prosody_runtime.mjs`.
Upload all 13 verified files under v2 before switching views.

After the first v2 deployment, to redeploy, or to fill another bucket, the pinned files already served at
`https://share.mulmocast.com/yomi/v2/` can be the asset directory. A `yarn deploy` alone leaves the
bucket as it is and needs no seeding. From `packages/share-site`:

```bash
assets=$(mktemp -d)
for file in prosody_runtime.mjs prosody_worker.mjs word_gain.mjs lib/core.mjs lib/kokoro.mjs \
  ort/ort.wasm.min.mjs ort/ort-wasm-simd-threaded.mjs ort/ort-wasm-simd-threaded.wasm \
  models/enc_w16.onnx models/f0n_w16.onnx models/dec_w16.onnx voices/jf_alpha.bin NOTICE.txt; do
  curl --fail --create-dirs -o "$assets/$file" "https://share.mulmocast.com/yomi/v2/$file"
done
node scripts/seed-yomi.mjs "$assets"            # checks every SHA-256
node scripts/seed-yomi.mjs "$assets" --upload
```

Until `NOTICE.txt` has been uploaded and the worker that names it deployed, its download fails: copy
it into the directory from the staging input instead.

**Licenses and attribution.** Uploading publishes these files. `NOTICE.txt`, served beside them,
carries the Apache-2.0 license for YomiScript and Kokoro, the MIT license for ONNX Runtime Web and
the third-party notices. Whenever a file changes, check its terms and the notice again; a changed
notice is other bytes too, so it also needs a new version.

`manifold-3d`, ShapeScript's optional CSG kernel, is left out of the worker
(`worker/no-manifold.ts`): the server never calls it.

## Running the site

Whoever holds `ADMIN_TOKEN` sends it as a bearer token:

```bash
curl -H "authorization: Bearer $ADMIN_TOKEN" https://share.mulmocast.com/api/admin/reports
curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" -d '{"hidden":true}' \
  https://share.mulmocast.com/api/admin/works/<id>          # taken down, not gone
curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" -d '{"blocked":true}' \
  https://share.mulmocast.com/api/admin/users/<handle>      # nothing of theirs shows
```

There is no admin call for one avatar: blocking its owner is what stops it being served.

## Scripts

```bash
yarn typecheck
yarn test       # migrations, both addresses, and the library's API, pages and validator
```

The tests use the workspace packages' `dist`, so run `yarn build` at the root first. They use
stand-ins for D1 and R2: after a deploy, try an upload, its preview and a model with `Ani.vrm`
by hand.

### ShapeScript texture uploads

Before enabling the worker, create the private R2 bucket
`mulmocast-shape-textures` and set a lifecycle rule deleting objects with
prefix `draft/` after one day. Keep public bucket access disabled. The worker
also checks age on every read. Configure the Images binding for JPEG and
WebP conversion to PNG at original resolution. PNG input skips conversion.
The texture upload rate limit is 10 per minute per signed-in account.
Keep query strings on /api/textures/ out of logs because the token grants
temporary read access. Apply migrations through 0005 before deployment.
Keep permanent/ outside the draft lifecycle. Public texture requests check
the current work, its visibility and its author before serving R2 bytes.
Large multi-image works keep a versioned manifest at
`/api/textures/<work>/permanent/<key>.maps` and their own PNG copies at
`<manifest-url>/<index>.png`, starting at zero. The same visibility check
protects each file, and removing the original part leaves published copies
intact. A request streams just the requested object. The daily job deletes up
to 80 queued versions and their child files, including superseded and deleted
versions and uploads unclaimed after 24 hours. The original draft stays private
until expiry. Legacy work_assets rows remain readable until replacement.
A terrain part's ZIP is the exception to "the current work": a version pinned
to it keeps `/api/textures/<work>/permanent/<key>.zip` after its work is
updated, while the work is listed, visible and still that part. The cleanup
never deletes an object a part version names, a PNG or a ZIP, until the work
and its versions are deleted. No migration is needed for it.

Filter Worker application logs by `[ShapeScript texture]`. The per-call
`trace` groups upload stages and matches presentation events to browser
console messages. The 12-hex `tag` links uploaded, resolved, result and
serve events for the same image. A serve event means a response started.
Only the browser can report successful pixel validation. Keep invocation
logging off to avoid recording the query string of private reads.
