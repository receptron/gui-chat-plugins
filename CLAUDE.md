# CLAUDE.md — gui-chat-plugins

[GUI Chat Protocol](https://github.com/receptron/gui-chat-protocol) plugins, one npm package per
plugin under `@gui-chat-plugin/`, in `packages/<name>/`. MIT. The hosts that use them are MulmoChat
(`../../chat`) and MulmoGlass (`../../MulmoGlass`); a change here has to keep working in both.
`packages/shapescript` is the exception: moved from MulmoClaude, its hosts are MulmoClaude and
MulmoTerminal, and it takes three extras the protocol doesn't define (`files.byPath`, `gallery`,
`renderThumbnail`), each optional and listed in its README.

`packages/brep` is the other exception: its `execute()` needs Node (the OpenCascade kernel, and
`node:vm` to run the model's script, unsandboxed), so it cannot run in a page and is for hosts
whose model can already run code on the machine. Its Vue entry imports nothing that reaches the
kernel (`test/test_page_entry.ts`), and its `execute` there refuses: the host runs the tool on its
server.

`packages/common` is a package that is not a plugin: no tools and no Views, only pure,
browser-safe helpers the plugins share. It depends only on `gui-chat-protocol` (a peer), and a
plugin lists it under `dependencies`.

`packages/shapescript-mcp` is not a plugin either: it is ShapeScript as an MCP server with one MCP
Apps view, for ChatGPT and Claude, which are not GUI Chat Protocol hosts. `serve(request, env)` is
a function from a Request to a Response with no DOM in it, and `dist/view.html` is the page a host
shows in the conversation, one file with the engine inside. `yarn dev` there runs the server and a
stand-in host page to try the view against. `dist/animation.html` is its other page, for a browser
a deployment gives as `McpEnv.animation` (`render_frames`, `animationReview`); puppeteer stays in
`scripts/`, and `yarn … verify-animation` there tries both in a real one. MulmoChat and MulmoGlass
do not load it. Given a site (`McpEnv.site`), a database and an X app, it shares models there.

`packages/mcp-site` is not a plugin either: it is the site around such servers, ported from
MulmoGames and of no kind in particular — signing in with X, the OAuth an assistant's host signs
somebody in through, a server's way in (JSON-RPC over HTTP), and what people share: a work of a
kind, at `/<handle>/<id>`, on a maker's page with their others. A site gives it a `Site` (its name,
its scope, its asking, its MCP servers and its kinds); a kind's package gives a `Kind` and keeps
what it shares with `keep`. Its tests run `schema.sql` in Node's own SQLite.

`packages/share-site` is the one site, share.mulmocast.com: private, never published, a Cloudflare
Worker and its D1 migrations. A new kind of thing to share is a `Kind` and a server added to its
`src/site.ts`, not a site of its own. It still answers where it began (shapescript.mulmocast.com,
`/mcp`, `/shapes/…`): hosts and addresses from then must keep working, and its tests say how. The
maintainer deploys it; don't deploy from an agent without being asked.

## Commands

- `yarn typecheck`, `yarn lint`, `yarn test`, `yarn build` — every package (in dependency order);
  CI runs them on Node 22/24 × ubuntu/windows/macos, plus `prettier --check`.
- **CI checks only what a pull request affects** (`scripts/affected.mjs`): the packages it changed
  and the ones that depend on them are built, typechecked and tested, and the workspace packages
  they depend on are built too. A change outside `packages/` that isn't a root doc (the lockfile,
  root config, the workflow, the script) checks every package, as do a push to main, the Monday
  run and a manual run. Lint and prettier always check the whole repo. To see what a branch
  affects: `node scripts/affected.mjs list origin/main`. Dependencies are read from each
  `package.json`, so a package that imports another workspace package must list it there, or a
  change to that package won't check it.
- `yarn release <package>` — publishes one package and pushes its `<package>-v<version>` tag
  (`scripts/release.sh`). The maintainer runs it after the PR that bumps the version and adds the
  package's `CHANGELOG.md` entry is merged. Don't publish from an agent.

## Rules

- **A plugin reaches its host only through gui-chat-protocol**: `context.app` (the documented
  conventions, `generateImage` and `editImages`, checked before use), `context.files.artifacts`,
  `context.userSpokeAt`, `context.currentResult`, and what it returns. No host imports, no
  `fetch` to a host route. Each package's README says what it needs and what happens without it.
- **`execute()` runs wherever the host runs it**: MulmoChat runs it on its server
  (`runOnServer`), MulmoGlass in the page. So the core entry (`.`) must not touch the DOM, and
  the Vue entry (`./vue`) only adds Views. Times are `Date.now()`, not `performance.now()`: they
  cross from browser to server.
- **Test with a fake host** (`test/fakeHost.ts`), then in the apps by voice. The unit tests cover
  what was found in the apps' testing and reviews; break a behaviour and check its test fails
  before trusting it.
- **Keep changes to MulmoClaude to a minimum**: its CI takes a long time. Nothing here should need
  one.
- A package's Views use Tailwind classes; the build compiles them into its `dist/style.css`, which
  both apps load for every `@gui-chat-plugin/*` package. Because every package's stylesheet is
  loaded together, a variant that overrides a plain class by width (`md:flex-row` or
  `@3xl:flex-row` over `flex-col`) is not safe: a later stylesheet's plain `flex-col` wins. Put
  layout that changes with width in the component's own `<style scoped>` (brep's View).
- **Trying a rebuilt package in MulmoChat**: `yarn build` here, `yarn upgrade @gui-chat-plugin/<name>`
  there, then delete `../../chat/node_modules/.vite/deps` and restart `yarn dev`. A `file:`
  dependency does not change the lockfile, so Vite keeps serving its pre-bundled copy of the old
  page code, beside the new stylesheet.
