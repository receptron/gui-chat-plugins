// The Avatar Library's page: what it is served with, and its script run against
// a page stood in for — only what the script asks of a browser — and an API
// that answers from a list.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import vm from "node:vm";
import { avatarPage } from "../src/avatarPage";

const SHARE = "https://share.mulmocast.com";
const ID = "0123456789abcdef";
const SHA = "a".repeat(64);

const htmlOf = async (path: string): Promise<string> =>
  (await avatarPage(new Request(`${SHARE}${path}`))?.text()) ?? "";

const avatar = (more: Record<string, unknown> = {}) => {
  const a = {
    id: ID,
    name: "Ani",
    version: "1.0.0",
    sha256: SHA,
    owner: "alice",
    visibility: "public",
    license: "CC0-1.0",
    bytes: 1048576,
    ...more,
  };
  return { ref: `avatars/${a.id}/${a.version}/${a.sha256}.vrm`, ...a };
};

type Listener = (event: Record<string, unknown>) => void;
class Element {
  children: Element[] = [];
  attributes: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  value = "";
  checked = false;
  hidden = false;
  disabled = false;
  files: unknown[] = [];
  href = "";
  private text = "";
  constructor(readonly tag: string) {}
  get textContent(): string {
    return this.text + this.children.map((one) => one.textContent).join(" ");
  }
  set textContent(value: string) {
    this.text = String(value);
    this.children = [];
  }
  set innerHTML(_: string) {
    throw new Error("markup was written");
  }
  appendChild(child: Element) {
    this.children.push(child);
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  removeAttribute(name: string) {
    this.attributes = Object.fromEntries(
      Object.entries(this.attributes).filter(([key]) => key !== name),
    );
  }
  addEventListener(type: string, listener: Listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  fire(type: string) {
    for (const one of this.listeners[type] ?? []) one({ preventDefault() {} });
  }
  focus() {}
  scrollIntoView() {}
  reset() {}
  all(tag: string): Element[] {
    return this.children.flatMap((one) => [
      ...(one.tag === tag ? [one] : []),
      ...one.all(tag),
    ]);
  }
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await setImmediate();
};

/** The page at `path`, opened by `handle`. */
async function open(
  path: string,
  items: unknown[],
  handle: string | null = null,
) {
  const html = await htmlOf(path);
  const byId = new Map<string, Element>();
  for (const [, tag, id] of html.matchAll(/<(\w+)\b[^>]*? id="([\w-]+)"/g))
    byId.set(String(id), new Element(String(tag)));
  const $ = (id: string): Element => {
    const found = byId.get(id);
    assert.ok(found, `no element #${id}`);
    return found;
  };
  $("f-visibility").value = "private";
  $("f-license").value = "private";

  const sent: unknown[] = [];
  const asked: { method: string; url: string }[] = [];
  const copied: string[] = [];
  const frame = { postMessage: (message: unknown) => sent.push(message) };
  Object.assign($("preview"), { contentWindow: frame });
  const listeners: Record<string, Listener> = {};
  let loaded = () => {};
  const location = new URL(`${SHARE}${path}`);
  const script = /<script[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  vm.runInNewContext(script, {
    window: {
      addEventListener: (type: string, l: Listener) => (listeners[type] = l),
      confirm: () => true,
    },
    document: {
      documentElement: {},
      addEventListener: (_: string, l: () => void) => (loaded = l),
      getElementById: $,
      createElement: (tag: string) => new Element(tag),
      querySelectorAll: () => [],
    },
    navigator: {
      language: "en-US",
      clipboard: { writeText: async (text: string) => copied.push(text) },
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    location,
    history: { replaceState: () => {} },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    fetch: async (url: string, init: { method?: string } = {}) => {
      asked.push({ method: init.method ?? "GET", url });
      if (url === "/api/auth/me")
        return Response.json({
          user: handle ? { handle } : null,
          signIn: true,
        });
      if (url.endsWith(".vrm")) return new Response(new Uint8Array([1, 2, 3]));
      if (init.method === "POST") return Response.json({ item: avatar() });
      return Response.json({ items });
    },
  });
  loaded();
  await settle();
  return {
    $,
    sent,
    asked,
    copied,
    buttons: (within: string, label: string) =>
      $(within)
        .all("button")
        .filter((one) => one.textContent === label),
    ready: (source: unknown = frame) =>
      listeners.message?.({ source, data: { type: "ready" } }),
  };
}

describe("avatarPage", () => {
  it("answers the library's addresses and no others", () => {
    const status = (path: string, method = "GET") =>
      avatarPage(new Request(`${SHARE}${path}`, { method }))?.status;
    assert.equal(status("/avatars"), 200);
    assert.equal(status(`/avatars/${ID}?uploaded=1.0.0`), 200);
    assert.equal(status("/avatars", "POST"), 405);
    for (const path of [
      "/avatar-preview",
      "/avatars/ABCDEF0123456789",
      `/avatars/${ID}/1.0.0/${SHA}.vrm`,
      "/api/avatars",
    ])
      assert.equal(status(path), undefined, path);
  });

  it("runs its own script and nothing else, with the preview sandboxed", async () => {
    const response = avatarPage(new Request(`${SHARE}/avatars`));
    assert.ok(response);
    const csp = response.headers.get("content-security-policy") ?? "";
    const html = await response.text();
    const nonce = /script-src 'nonce-(\w+)'/.exec(csp)?.[1];
    assert.ok(html.includes(`<script nonce="${nonce}">`));
    assert.match(csp, /default-src 'none'/);
    assert.match(
      html,
      /<iframe id="preview" src="\/avatar-preview" sandbox="allow-scripts" title=/,
    );
    assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//);
  });

  it("names the product Mulmo3D and its language Mulmo3DScript, in both languages", async () => {
    const response = avatarPage(new Request(`${SHARE}/avatars`));
    assert.ok(response);
    const html = await response.text();
    assert.match(html, /<title>Avatar Library — Mulmocast<\/title>/);
    for (const words of [
      "use a fixed version of one in Mulmo3D.",
      'snippet: "Mulmo3DScript line, pinned to this exact file"',
      "版を固定したまま Mulmo3D で使えます。",
      'snippet: "このファイルに固定した Mulmo3DScript の行"',
    ])
      assert.ok(html.includes(words), words);
    assert.doesNotMatch(html, /ShapeScript/);
  });

  it("shows what it is told as text, and drops what is not as agreed", async () => {
    const page = await open("/avatars", [
      avatar({ name: "<img src=x onerror=alert(1)>" }),
      avatar({
        id: "fedcba9876543210",
        ref: "https://elsewhere.example/a.vrm",
      }),
      avatar({ id: "1111111111111111", version: '1.0.0" }' }),
    ]);
    assert.equal(page.$("items").children.length, 1);
    assert.match(page.$("items").textContent, /<img src=x onerror=alert\(1\)>/);
  });

  it("copies a pinned line, and offers none for a private version", async () => {
    const page = await open(`/avatars/${ID}`, [
      avatar(),
      avatar({
        version: "1.1.0",
        visibility: "private",
        license: "private",
      }),
    ]);
    const [newest, oldest] = page.$("versions").children;
    assert.ok(newest && oldest);
    assert.equal(newest.all("code").length, 0);
    assert.doesNotMatch(newest.textContent, /Copy script/);
    assert.equal(
      oldest.all("code")[0]?.textContent,
      `vrm "avatars/${ID}/1.0.0/${SHA}.vrm"`,
    );
    page.buttons("versions", "Copy script")[0]?.fire("click");
    await settle();
    assert.deepEqual(page.copied, [`vrm "avatars/${ID}/1.0.0/${SHA}.vrm"`]);
  });

  it("lets only the owner withdraw, or add a version", async () => {
    const other = await open(`/avatars/${ID}`, [avatar()], "bob");
    assert.equal(other.buttons("versions", "Withdraw").length, 0);
    assert.equal(other.$("upload-section").hidden, true);

    const owner = await open(`/avatars/${ID}`, [avatar()], "Alice");
    assert.equal(owner.$("upload-section").hidden, false);
    owner.buttons("versions", "Withdraw")[0]?.fire("click");
    await settle();
    assert.ok(
      owner.asked.some(
        (one) =>
          one.method === "DELETE" && one.url === `/api/avatars/${ID}/1.0.0`,
      ),
    );
  });

  it("sends the preview its bytes once it is ready, and not before", async () => {
    const page = await open("/avatars", [avatar()]);
    assert.ok(!page.asked.some((one) => one.url.endsWith(".vrm")));
    page.buttons("items", "Preview")[0]?.fire("click");
    await settle();
    page.ready({});
    await settle();
    assert.equal(page.sent.length, 0);
    page.ready();
    await settle();
    assert.equal(page.sent.length, 1);
    // Ready is said once: a later preview does not wait for it again.
    page.buttons("items", "Preview")[0]?.fire("click");
    await settle();
    assert.equal(page.sent.length, 2);
  });

  it("asks for the rights before a file is shared, not before one is kept", async () => {
    const page = await open("/avatars", [], "alice");
    page.$("f-name").value = "Ani";
    page.$("f-version").value = "1.0.0";
    page.$("f-file").files = [{ name: "ani.vrm", size: 10 }];
    const posts = () => page.asked.filter((one) => one.method === "POST");

    page.$("f-visibility").value = "public";
    page.$("f-visibility").fire("change");
    assert.equal(page.$("f-license").value, "");
    page.$("upload").fire("submit");
    assert.match(page.$("error").textContent, /Choose a license/);
    page.$("f-license").value = "CC-BY-4.0";
    page.$("upload").fire("submit");
    assert.match(page.$("error").textContent, /right to share/);
    assert.equal(posts().length, 0);

    page.$("f-rights").checked = true;
    page.$("upload").fire("submit");
    await settle();
    assert.match(
      String(posts()[0]?.url),
      /visibility=public&license=CC-BY-4.0&rights=1/,
    );

    page.$("f-visibility").value = "private";
    page.$("f-license").value = "private";
    page.$("upload").fire("submit");
    await settle();
    assert.equal(posts().length, 2);
    assert.doesNotMatch(String(posts()[1]?.url), /rights/);
  });

  it("does not send a file that is too large", async () => {
    const page = await open("/avatars", [], "alice");
    page.$("f-name").value = "Ani";
    page.$("f-version").value = "1.0.0";
    page.$("f-file").files = [{ name: "ani.vrm", size: 48 * 1024 * 1024 + 1 }];
    page.$("upload").fire("submit");
    assert.match(page.$("error").textContent, /48 MiB/);
    assert.ok(!page.asked.some((one) => one.method === "POST"));
  });
});
