// What people share, on a site of two kinds: a maker's page shows both, each
// kind keeps its own titles and opens in its own page, and an address the
// site had before is sent on to the one it has now.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addressOf,
  alike,
  idIn,
  keep,
  listDrafts,
  loadDraft,
  makerAddressOf,
  pathOf,
  saveDraft,
  site as around,
  workOf,
  type Kind,
  type Member,
  type Site,
  type SiteEnv,
} from "../src/index";
import { database } from "../src/testing";

const ORIGIN = "https://share.example";
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");

const kindOf = (key: string, one: string, madeWith: string): Kind => ({
  key,
  one,
  many: `${one}s`,
  madeWith,
  describes: `A ${one} to open`,
  page: async () =>
    `<!doctype html><html><head><title>${madeWith}</title></head><body data-kind="${key}"></body></html>`,
  csp: `default-src 'none'; img-src 'self' /* ${key} */`,
});
const SHAPE = kindOf("shape", "3D model", "ShapeScript");
const JINGLE = kindOf("jingle", "jingle", "JingleScript");

const SITE: Site = {
  name: "Share",
  about: "Things made with an assistant.",
  scope: "works:share",
  key: "sh",
  servers: [
    { path: "/mcp/shapes", name: "Shapes", about: "3D models, as text." },
    { path: "/mcp/jingles", name: "Jingles", about: "Jingles, as text." },
    { path: "/mcp", name: "Shapes" },
  ],
  kinds: [SHAPE, JINGLE],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share as ${handle}?`,
      what: "It will be able to publish what you ask it to.",
      blocked: "This account cannot share here.",
    },
  },
};

type World = { env: SiteEnv; db: ReturnType<typeof database> };
const world = (): World => {
  const db = database(SCHEMA);
  return { db, env: { db, xClientId: "x-app" } };
};
/** Somebody who signed in, as the database has them. */
function member(db: World["db"], handle: string, id = handle): Member {
  db.raw
    .prepare(
      "INSERT INTO users (id, handle, handle_lower, display_name, blocked, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 'then', 'then')",
    )
    .run(id, handle, handle.toLowerCase(), `${handle} the maker`);
  return {
    id,
    handle,
    displayName: `${handle} the maker`,
    avatarUrl: null,
    blocked: false,
  };
}
const at = (
  env: SiteEnv,
  address: string,
  given: Site = SITE,
): Promise<Response> =>
  around(
    new Request(address.startsWith("http") ? address : `${ORIGIN}${address}`),
    env,
    given,
  ).then((found) => found ?? new Response("not found", { status: 404 }));
const kept = async (
  db: World["db"],
  user: Member,
  kind: Kind,
  title: string,
  more: { update?: string; fresh?: boolean; card?: Uint8Array } = {},
): Promise<string> => {
  const { card, ...rest } = more;
  const done = await keep(db, user, kind, {
    title,
    script: `source of ${title}`,
    card: card ?? null,
    ...rest,
  });
  assert.ok(done.ok, done.ok ? "" : done.error);
  return done.id;
};

describe("a maker's page", () => {
  it("shows what they shared of every kind, each said to be what it is", async () => {
    const { env, db } = world();
    const alice = member(db, "Alice");
    const model = await kept(db, alice, SHAPE, "A chair", {
      card: new Uint8Array([1, 2, 3]),
    });
    const tune = await kept(db, alice, JINGLE, "A door bell");
    const page = await at(env, "/Alice");
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(
      html,
      new RegExp(
        `href="/Alice/${model}"><img src="/Alice/${model}/card\\.png\\?v=\\d+"[^>]*><span>A chair</span><small>3D model · `,
      ),
    );
    assert.match(
      html,
      new RegExp(
        `href="/Alice/${tune}"><img alt=""><span>A door bell</span><small>jingle · `,
      ),
    );
    assert.match(html, /<title>Alice the maker \(@Alice\) — Share<\/title>/);
    // The newest first, whatever its kind.
    assert.ok(html.indexOf(tune) < html.indexOf(model));
  });

  it("leaves out a kind the site does not have, and opens none of it", async () => {
    const { env, db } = world();
    const alice = member(db, "Alice");
    const tune = await kept(db, alice, JINGLE, "A door bell");
    const shapesOnly = { ...SITE, kinds: [SHAPE] };
    assert.doesNotMatch(
      await (await at(env, "/Alice", shapesOnly)).text(),
      new RegExp(tune),
    );
    assert.equal((await at(env, `/Alice/${tune}`, shapesOnly)).status, 404);
    assert.equal((await at(env, `/Alice/${tune}`)).status, 200);
  });

  it("is nobody's whose handle is a word of the site's own", async () => {
    const { env, db } = world();
    const api = member(db, "api");
    const id = await kept(db, api, SHAPE, "A cube");
    const work = await workOf(db, id);
    assert.ok(work);
    // Their work has an address all the same, with "-" where the handle is.
    assert.equal(pathOf(work), `/-/${id}`);
    assert.equal((await at(env, `/-/${id}`)).status, 200);
    assert.match(await (await at(env, `/-/${id}`)).text(), /"authorPath":null/);
    // As the site first had addresses, theirs was like any other: sent on.
    const sent = await at(env, `/shapes/api/${id}/card.png`);
    assert.equal(sent.headers.get("location"), `${ORIGIN}/-/${id}/card.png`);
    assert.equal((await at(env, "/shapes/api")).status, 404);
    assert.equal(makerAddressOf(new Request(ORIGIN), SITE, "api"), null);
    assert.equal(
      makerAddressOf(new Request(ORIGIN), SITE, "Alice"),
      `${ORIGIN}/Alice`,
    );
    // (/api is the site's, and /mcp an MCP server's: neither is a page.)
    assert.equal((await at(env, "/api")).status, 404);
    assert.equal((await at(env, "/mcp")).status, 404);
  });
});

describe("a work's page", () => {
  it("is its kind's page, with the work in it and its kind's own words", async () => {
    const { env, db } = world();
    const alice = member(db, "Alice");
    const model = await kept(db, alice, SHAPE, "A chair");
    const tune = await kept(db, alice, JINGLE, "A <bell>");
    const shape = await at(env, `/Alice/${model}`);
    const shapeHtml = await shape.text();
    assert.match(shapeHtml, /<body data-kind="shape">/);
    assert.match(shapeHtml, /<title>A chair — ShapeScript<\/title>/);
    assert.match(shape.headers.get("content-security-policy") ?? "", /shape/);
    const jingle = await at(env, `/Alice/${tune}`);
    const jingleHtml = await jingle.text();
    assert.match(jingleHtml, /<body data-kind="jingle">/);
    assert.match(jingleHtml, /<title>A &#60;bell&#62; — JingleScript<\/title>/);
    assert.match(
      jingleHtml,
      /og:description" content="A jingle to open — made with JingleScript, shared under CC BY 4\.0\."/,
    );
    assert.match(jingle.headers.get("content-security-policy") ?? "", /jingle/);
    const shared = JSON.parse(
      /id="shared">(.*?)<\/script>/.exec(jingleHtml)?.[1] ?? "",
    ) as Record<string, unknown>;
    assert.equal(shared.kind, "jingle");
    assert.equal(shared.script, "source of A <bell>");
    assert.equal(shared.authorPath, "/Alice");
    const told = (await (await at(env, `/api/works/${tune}`)).json()) as {
      kind: string;
      path: string;
    };
    assert.deepEqual([told.kind, told.path], ["jingle", `/Alice/${tune}`]);
  });
});

describe("a kind", () => {
  it("keeps its own titles: one of the same title of another kind is no second", async () => {
    const { db } = world();
    const alice = member(db, "Alice");
    const model = await kept(db, alice, SHAPE, "Bell");
    const tune = await kept(db, alice, JINGLE, "Bell");
    assert.notEqual(model, tune);
    assert.deepEqual(
      (await alike(db, alice.id, JINGLE, "bell")).map((one) => one.id),
      [tune],
    );
    const again = await keep(db, alice, JINGLE, {
      title: "BELL",
      script: "x",
      card: null,
    });
    assert.deepEqual(again, {
      ok: false,
      titled: true,
      error: "the user already shares a jingle of this title",
    });
  });

  it("updates its own alone: a model is not replaced by a jingle", async () => {
    const { db } = world();
    const alice = member(db, "Alice");
    const model = await kept(db, alice, SHAPE, "Bell");
    const wrong = await keep(db, alice, JINGLE, {
      title: "Bell",
      script: "a tune",
      card: null,
      update: model,
    });
    assert.equal(wrong.ok, false);
    assert.equal((await workOf(db, model))?.script, "source of Bell");
    assert.equal((await workOf(db, model))?.kind, "shape");
  });

  it("lists somebody's own unexpired drafts of a kind, the newest first and no more than asked", async () => {
    const { db } = world();
    const alice = member(db, "Alice");
    const bob = member(db, "Bob");
    const first = await saveDraft(db, alice, SHAPE, "First", "cube");
    const second = await saveDraft(db, alice, SHAPE, "Second", "sphere", "src");
    const third = await saveDraft(db, alice, SHAPE, "Third", "cone");
    const tune = await saveDraft(db, alice, JINGLE, "Tune", "notes");
    const his = await saveDraft(db, bob, SHAPE, "His", "cube");
    assert.ok(first && second && third && tune && his);
    const until = (id: string, by: number) =>
      db.raw
        .prepare("UPDATE drafts SET expires_at = expires_at + ? WHERE id = ?")
        .run(by, id);
    until(second, 20);
    until(third, 10);
    const listed = await listDrafts(db, alice, SHAPE, 10);
    assert.deepEqual(
      listed.map((one) => [one.id, one.title, one.sourced]),
      [
        [second, "Second", true],
        [third, "Third", false],
        [first, "First", false],
      ],
    );
    // Never the text: a list is of what there is, not of what is in it.
    assert.deepEqual(Object.keys(listed[0] ?? {}).sort(), [
      "expires",
      "id",
      "sourced",
      "title",
    ]);
    assert.deepEqual(
      (await listDrafts(db, alice, SHAPE, 2)).map((one) => one.id),
      [second, third],
    );
    // One by its id is its owner's alone, and of its kind.
    assert.deepEqual(
      (await listDrafts(db, alice, SHAPE, 5, third)).map((one) => one.id),
      [third],
    );
    assert.deepEqual(await listDrafts(db, bob, SHAPE, 5, third), []);
    assert.deepEqual(await listDrafts(db, alice, JINGLE, 5, third), []);
    assert.deepEqual(await listDrafts(db, alice, SHAPE, 5, "x' OR 1=1"), []);
    assert.deepEqual(
      (await listDrafts(db, bob, SHAPE, 10)).map((one) => one.id),
      [his],
    );
    // Past its time it is not listed, and an account set aside lists none.
    db.raw.prepare("UPDATE drafts SET expires_at = 1 WHERE id = ?").run(second);
    assert.deepEqual(
      (await listDrafts(db, alice, SHAPE, 10)).map((one) => one.id),
      [third, first],
    );
    assert.deepEqual(
      await listDrafts(db, { ...alice, blocked: true }, SHAPE, 10),
      [],
    );
  });

  it("reads its own drafts alone, and names one untitled after itself", async () => {
    const { db } = world();
    const alice = member(db, "Alice");
    const draft = await saveDraft(db, alice, SHAPE, "A chair", "cube");
    assert.ok(draft);
    assert.deepEqual(await loadDraft(db, alice, SHAPE, draft), {
      title: "A chair",
      script: "cube",
    });
    assert.match(
      String(await loadDraft(db, alice, JINGLE, draft)),
      /was not found/,
    );
    // The same words as a jingle are another draft.
    assert.notEqual(
      await saveDraft(db, alice, JINGLE, "A chair", "cube"),
      draft,
    );
    const unnamed = await kept(db, alice, JINGLE, "  ");
    assert.equal((await workOf(db, unnamed))?.title, "jingle");
  });
});

describe("an address the site had before", () => {
  it("is sent on, for good, to the one it has now", async () => {
    const { env, db } = world();
    const alice = member(db, "Alice");
    const id = await kept(db, alice, SHAPE, "A chair");
    for (const [old, now] of [
      [`/shapes/Alice/${id}`, `/Alice/${id}`],
      [`/shapes/Alice/${id}/card.png?v=3`, `/Alice/${id}/card.png?v=3`],
      ["/shapes/Alice", "/Alice"],
    ]) {
      const sent = await at(env, String(old));
      assert.equal(sent.status, 301, old);
      assert.equal(sent.headers.get("location"), `${ORIGIN}${now}`);
    }
    // What somebody pasted to a tool, as it was then, is still read.
    assert.equal(idIn(`https://old.example/shapes/Alice/${id}`), id);
  });

  it("is sent on to where the site shows what is shared, when it is asked elsewhere", async () => {
    const { env, db } = world();
    const alice = member(db, "Alice");
    const id = await kept(db, alice, SHAPE, "A chair");
    const moved = { ...SITE, origin: "https://share.example" };
    const old = "https://shapes.example";
    for (const [asked, now] of [
      [`${old}/shapes/Alice/${id}`, `/Alice/${id}`],
      [`${old}/Alice/${id}`, `/Alice/${id}`],
      [`${old}/Alice`, "/Alice"],
      [`${old}/`, "/"],
    ]) {
      const sent = await at(env, String(asked), moved);
      assert.equal(sent.status, 301, asked);
      assert.equal(sent.headers.get("location"), `https://share.example${now}`);
    }
    // There, it is shown; and what is not a page answers where it is asked.
    assert.equal((await at(env, `/Alice/${id}`, moved)).status, 200);
    assert.equal((await at(env, `${old}/api/works/${id}`, moved)).status, 200);
    assert.equal((await at(env, `${old}/api/auth/me`, moved)).status, 200);
    // A tool gives the address where it is shown, wherever the tool was asked.
    const work = await workOf(db, id);
    assert.ok(work);
    assert.equal(
      addressOf(new Request(`${old}/mcp`), moved, work),
      `https://share.example/Alice/${id}`,
    );
    assert.equal(
      addressOf(new Request(`${old}/mcp`), SITE, work),
      `${old}/Alice/${id}`,
    );
  });
});

describe("the front page", () => {
  it("names the servers a new host is connected to, and not one kept for the old", async () => {
    const { env } = world();
    const html = await (await at(env, "/")).text();
    assert.match(
      html,
      /<h2>Shapes<\/h2><p>3D models, as text\.<\/p><p><code>https:\/\/share\.example\/mcp\/shapes<\/code>/,
    );
    assert.match(html, /<code>https:\/\/share\.example\/mcp\/jingles<\/code>/);
    assert.doesNotMatch(html, /share\.example\/mcp<\/code>/);
  });
});

describe("a site's other pages", () => {
  const linked: Site = {
    ...SITE,
    tools: [{ path: "/library", label: "Parts <& more>" }],
  };
  const link = /<a href="\/library">Parts &#60;&#38; more&#62;<\/a>/;

  it("are linked from the front page and a maker's, where the site has any", async () => {
    const { env, db } = world();
    member(db, "Alice");
    for (const address of ["/", "/Alice"]) {
      assert.match(await (await at(env, address, linked)).text(), link);
      assert.doesNotMatch(await (await at(env, address)).text(), /\/library/);
    }
  });
});
