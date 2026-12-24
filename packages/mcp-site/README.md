# @gui-chat-plugin/mcp-site

A site around MCP servers, for ChatGPT and Claude: people sign in with X, an assistant's host
signs somebody in through OAuth, and what they make is shared at an address of its own, on a page
of its maker's with everything else they shared. Functions from a `Request` to a `Response`, with
no DOM and no framework, for a Cloudflare Worker or anywhere else a request can be answered.
Ported from [MulmoGames](https://github.com/snakajima/mulmogames).

It is not a GUI Chat Protocol plugin, and it is of no site in particular: what a site is called,
its MCP servers, the kinds of thing shared there and what it asks somebody before an assistant
acts for them all come from the site (`Site`). [`share-site`](../share-site) is the site built on
it; [`@gui-chat-plugin/shapescript-mcp`](../shapescript-mcp) is one of its servers and kinds.

## What a site gives

```ts
import type { Kind, Site } from "@gui-chat-plugin/mcp-site";

const JINGLE: Kind = {
  key: "jingle", // as it is kept in the database: never changed
  one: "jingle",
  many: "jingles",
  madeWith: "JingleScript",
  describes: "A jingle to play and read",
  page: async () => html, // the page one is shown in
  csp: "default-src 'none'; …", // that page's Content-Security-Policy
};

export const SITE: Site = {
  name: "Share", // on the asking page and the front page
  about: "Things made by talking with an assistant.",
  scope: "works:share", // the one thing an assistant signed in may do
  key: "sh", // cookie `__Host-sh_session`, tokens `sho_…`
  servers: [
    { path: "/mcp/jingles", name: "Jingles", about: "Jingles, as text." },
  ],
  kinds: [JINGLE],
  consent: {
    en: {
      ask: (client, handle) =>
        `Let ${client} share what you make with it as ${handle}?`,
      what: "It will be able to publish the things you ask it to, under your name. …",
      blocked: "This account cannot share here.",
    },
    // ja: { … }  shown to a browser that asks for Japanese
  },
};
```

- `consent.what` is the whole of what a yes allows, and what it does not: write it for the site,
  as its users will read it.
- `servers`: a token is for one of them (its address is the OAuth _resource_), so a host connected
  to one is not signed in at another. A server with no `about` is not on the front page: an
  address kept for the hosts that have it.
- `kinds`: what is kept of a work is a title, a text (its source) and a picture; what the text
  means and how it is shown is the kind's. Its `page` is a whole HTML document: the tags for where
  its address is posted are put in its head, and the work as JSON in
  `<script type="application/json" id="shared">` for the page's own script to show.
- `key` is in the names of the site's cookies and at the start of its tokens; changing it signs
  everybody out. `formerScopes` are what the scope was called before, still taken from a host that
  asks for one.
- `origin`, where the site is reached at more than one address: a page asked at another is sent
  on to this one, and an address a tool gives is at this one. Signing in and the MCP servers
  answer wherever they are reached.

And a deployment gives a `SiteEnv`: `db` (the database, as D1 is asked: `prepare`, `bind`, `first`,
`all`, `run`), `xClientId` and `xClientSecret` (the X app), and `adminToken`. Without `db` and
`xClientId` nobody signs in, and every function here says so rather than failing.

**A database is one site's.** A session, a code and a token are good for whichever `Site` reads the
database they are in. One site has several servers and kinds; two sites each have their own
database.

## The parts

|                                                                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `site(request, env, site)`                                          | Everything but the MCP servers: signing in, OAuth, the pages, `/api/works/…`, `/api/admin/…`, the front page. `null` for an address that is not the site's.                                                                                                                                                                                                                                                                                                                     |
| `serveRpc(request, options)`                                        | An MCP server's way in: stateless JSON-RPC over HTTP. The server gives `answer(message, user)`; this reads the request to a limit, tells whose it is by the token, bounds a batch, and answers 401 with `www-authenticate` for a token it does not know. The token is checked once, after `OPTIONS` and before the method and the body. With `mustSignIn: true` a request with no token is answered 401 too (`resource_metadata`, no `error`); without it, no token is allowed. |
| `keep(db, user, kind, given)`                                       | Keeps a work as somebody's: a new one, or with `update` in place of one of theirs of the same kind. Says why not, where it did not (`titled`: they already share one of this title).                                                                                                                                                                                                                                                                                            |
| `workOf(db, id)`, `alike(…)`, `idIn(given)`                         | A work by its id; the ones of a title; the id in an address somebody pasted.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `saveDraft`, `loadDraft`, `tidy`                                    | What a tool showed somebody signed in, kept two days so that sharing it does not send it again.                                                                                                                                                                                                                                                                                                                                                                                 |
| `addressOf(request, site, work)`                                    | A work's whole address, for a tool to give.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `signInMeta(request, site, what)`                                   | A tool result's `_meta` that asks the host to sign somebody in.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `schemesOf(site, needs)`                                            | A tool's `securitySchemes`: for `"nobody"`, `"somebody"` or `"either"`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| `auth`, `oauth`, `userOf`, `bearer`, `keeper`, `counted`, `countOf` | What `site` and `serveRpc` are made of, for a deployment that routes for itself.                                                                                                                                                                                                                                                                                                                                                                                                |

```ts
import { serveRpc, site } from "@gui-chat-plugin/mcp-site";

async function answer(request: Request, env: SiteEnv): Promise<Response> {
  if (new URL(request.url).pathname === "/mcp/jingles")
    return serveRpc(request, {
      env,
      site: SITE,
      mostRequestBytes: 400_000,
      mostBatch: 8,
      heavy: ["tools/call", "resources/read"],
      answer: async (message, user) => {
        if (message.method === "ping") return {};
        throw new TypeError(`method not found: ${message.method}`);
      },
    });
  return (
    (await site(request, env, SITE)) ??
    new Response("Not found", { status: 404 })
  );
}
```

## The addresses

|                                    |                                                                                                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                | What the site is, and its servers' addresses.                                                                                                        |
| `/<handle>`                        | A maker's page: what they shared of every kind, the newest first. There is no list of everybody's.                                                   |
| `/<handle>/<id>`                   | A work's page (its kind's), and `/<handle>/<id>/card.png`, the picture its address shows where it is posted. The handle is the maker's as it is now. |
| `/api/auth/…`                      | `x/start`, `x/callback`, `me`, `logout`.                                                                                                             |
| `/api/works/<id>`                  | `GET` it; `POST …/report`; signed in as its maker, `DELETE` it or `POST {"listed": false}`.                                                          |
| `/api/admin/…`                     | With `adminToken`: `GET reports`, `DELETE reports/<id>`, `POST works/<id> {"hidden": true}`, `POST users/<handle> {"blocked": true}`.                |
| `/.well-known/oauth-*`, `/oauth/…` | The authorization server, and each MCP server's metadata at `/.well-known/oauth-protected-resource<its path>`.                                       |

A maker whose X handle is a word of the site's own (`api`, `mcp`, …) has no page, and their works'
addresses have `-` where the handle is. An address under `/shapes/` (how the first site had them)
is sent on to the one it is now.

Limits: 40 works shared or updated a day and 500 kept for one account, 20 reports a day from one
address, 2000 hosts registered a day, a draft kept two days, a browser signed in thirty days from
when it was last seen, an assistant's token good for thirty. Everything shared is under CC BY 4.0.

## The tables

`schema.sql` (exported as `@gui-chat-plugin/mcp-site/schema.sql`) makes the tables these functions
read and write: `users`, `identities`, `sessions`, `oauth_clients`, `oauth_requests`,
`oauth_codes`, `oauth_tokens`, `works`, `drafts`, `reports` and `counts`. A site's migrations come
to the same tables (share-site has a test that compares the two). D1 and SQLite both take the
file as it is.

## The X app

One X app serves several sites: it only says who somebody is (scopes `tweet.read users.read`, and
X's token is dropped once it has answered). Each address people sign in at has its callback
address, `<origin>/api/auth/x/callback`, in the app.

## For tests and a dev server

`@gui-chat-plugin/mcp-site/testing` needs Node 22.5 or later (`node:sqlite`) and is never part of a
deployment: `database(...sql)` is the database in memory with the tables the texts make, and
`fakeX(account)` stands in for X as `SiteEnv.outside`.
