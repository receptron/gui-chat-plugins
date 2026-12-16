# share-site

The one site what is made with these MCP servers is shared at: **https://share.mulmocast.com**. One
account (X), one page for a maker (`/<handle>`) with everything they shared whatever its kind, and
an address for each thing (`/<handle>/<id>`). It is a Cloudflare Worker with a D1 database, and is
not published to npm.

| Kind     | MCP server                                    | From                                    |
| -------- | --------------------------------------------- | --------------------------------------- |
| 3D model | `https://share.mulmocast.com/mcp/shapescript` | [`shapescript-mcp`](../shapescript-mcp) |

What signs people in, keeps what they share and shows it is
[`@gui-chat-plugin/mcp-site`](../mcp-site). Here is what the site says of itself (`src/site.ts`:
its name, its scope, its asking, its servers and kinds), the worker, and the database's
migrations.

## Adding a kind

1. Its package exports a `Kind` (as `shapeKind` is) and a `serve(request, env)` that keeps what it
   shares with mcp-site's `keep`, as shapescript-mcp does.
2. In `src/site.ts`: add the kind to `kinds`, a server to `servers` (`/mcp/<name>`), and its path
   to `answer`. In `worker/worker.ts`: its view.
3. Nothing in the database changes: a work's kind is a column.

## The bundled avatar's files

The ShapeScript view draws `vrm "Ani.vrm"` with files it fetches from
`https://share.mulmocast.com/ani-v06/`. They are **not in the repository** (git ignores the
directory): whoever deploys puts them in `worker/public/ani-v06/`, ready for a browser, each at
most 25 MiB (Cloudflare's limit for a static asset):

```
worker/public/ani-v06/
  Ani.vrm          a self-contained VRM 1.0
  Salsa.vrma  Walk.vrma  Run.vrma  Jump.vrma  Leap.vrma  Talk.vrma  Explain.vrma  Charleston.vrma
  credits.txt      whose the avatar and the motions are
```

The worker answers `GET` and `HEAD` for these names and no other, with
`Access-Control-Allow-Origin: *` (`src/ani.ts`). After a deploy, check one:

```bash
curl -sI https://share.mulmocast.com/ani-v06/Ani.vrm
```

Each motion should last about what the server checks a script by (`ANI_MOTION_SECONDS` in
shapescript-mcp's `src/ani.ts`): Salsa 15, Walk 4.9667, Run 1.3667, Jump 2.2333, Leap 1.8667,
Talk 11, Explain 7.9, Charleston 4.5667 seconds. `credits.txt` should carry the CMU Graphics Lab
Motion Capture Database's acknowledgement for the motions taken from it ("The data used in this
project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF
EIA-0196217.").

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

## Deploying

The maintainer deploys by hand, with `wrangler` installed and signed in (`wrangler login`):

```bash
yarn migrate   # wrangler d1 migrations apply: only when migrations/ has a new file
yarn deploy    # builds what it is made of, then wrangler deploy (with worker/public/)
```

A migration that changes a table the running worker reads (`0002_works.sql` does) is applied and
the worker deployed straight after: between the two, the old worker cannot read what is shared.

Made once, each written out in `worker/wrangler.toml`:

- the D1 database, bound as `DB`;
- the X app's id and secret as the secrets `X_CLIENT_ID` and `X_CLIENT_SECRET`, with a callback
  address in the app for each address people sign in at
  (`https://share.mulmocast.com/api/auth/x/callback` and
  `https://shapescript.mulmocast.com/api/auth/x/callback`). The app only says who somebody is, so
  it is one app ("Mulmocast") for every site that signs in this way;
- `ADMIN_TOKEN`, a secret of 24 characters or more, for whoever runs the site;
- the two custom domains (`routes`): the `mulmocast.com` zone is in the account that deploys.

The upload is about 3 MB (700 kB gzipped). `manifold-3d`, ShapeScript's optional CSG kernel, is
left out (`worker/no-manifold.ts`): the server never calls it.

## Running the site

Whoever holds `ADMIN_TOKEN` sends it as a bearer token:

```bash
curl -H "authorization: Bearer $ADMIN_TOKEN" https://share.mulmocast.com/api/admin/reports
curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" -d '{"hidden":true}' \
  https://share.mulmocast.com/api/admin/works/<id>          # taken down, not gone
curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" -d '{"blocked":true}' \
  https://share.mulmocast.com/api/admin/users/<handle>      # nothing of theirs shows
```

## Scripts

```bash
yarn typecheck
yarn test       # the migrations, and the site asked at both of its addresses
```
