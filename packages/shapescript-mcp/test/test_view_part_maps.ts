import { texturesIn, namedSurfaces } from "../src/textures";
import { it } from "node:test";
import assert from "node:assert/strict";
import { browserUrl } from "../src/view/browser";
import { packMaps } from "../src/mapBundle";
import { crc32 } from "../src/png";
import { encodePng } from "../src/render";
import { loadPartMaps, loadMapsBundle, pixelBytes } from "../src/view/mapFile";

const root = "https://example.org/api/textures/";
const id = "a".repeat(32);
const pinned = root + id + "?token=" + id;
const permanent = root + "0123456789/permanent/" + id;
const pixel = (value: number) => ({
  width: 1,
  height: 1,
  data: new Uint8Array([value, 0, 0, 255]),
});
const urls = {
  "texture.png": pinned,
  "part-2.png": permanent + "-1-1-" + crc32(pixel(55).data) + ".png",
};
const png: typeof fetch = async (url, init) => {
  assert.equal(init?.credentials, "omit");
  assert.equal(init?.redirect, "error");
  return new Response(
    new Uint8Array(
      await encodePng(pixel(url === pinned ? 42 : 55).data, 1, 1, 4),
    ),
    { headers: { "content-type": "image/png" } },
  );
};
it("loads part slots individually, retaining a named-only import", async () => {
  const maps = await loadPartMaps(urls, 8, png);
  assert.equal(maps["texture.png"]?.data[0], 42);
  assert.equal(maps["part-2.png"]?.data[0], 55);
  assert.equal(pixelBytes(maps), 8);
  assert.equal(
    (await loadPartMaps({ "part-1.png": pinned }, 4, png))["part-1.png"]?.width,
    1,
  );
  await assert.rejects(loadPartMaps(urls, 7, png), /pixels/);
  await assert.rejects(loadPartMaps({ "../name": pinned }, 4, png), /slots/);
  await assert.rejects(
    loadPartMaps({ "x.png": permanent + "-1-1-0.png" }, 4, png),
    /Invalid part texture/,
  );
  await assert.rejects(
    loadPartMaps({ "x.png": pinned + "#bad" }, 4, png),
    /link/,
  );
});
it("loads only a permanent bounded bundle with the expected MIME type", async () => {
  const maps = { "Brick.png": pixel(1), "Timber.png": pixel(2) };
  const url = permanent + ".maps";
  const bundle = async () =>
    new Response(new Uint8Array(packMaps(maps)), {
      headers: { "content-type": "application/octet-stream" },
    });
  assert.deepEqual({ ...(await loadMapsBundle(url, bundle)) }, maps);
  await assert.rejects(loadMapsBundle(url + "?x", bundle), /link/);
  await assert.rejects(loadMapsBundle(url, png), /unavailable/);
});
it("passes pinned URLs through browser links without resending imported pixels", async () => {
  const url = await browserUrl({
    title: "city",
    script: "cube",
    partMaps: urls,
    textures: {
      "texture.png": pixel(1),
      "part-2.png": pixel(2),
      "front.png": pixel(3),
    },
  });
  const bytes = Buffer.from(new URL(url).hash.slice(1), "base64url");
  const data = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json();
  assert.deepEqual(data.partMaps, urls);
  assert.deepEqual(Object.keys(data.textures), ["front.png"]);
});

it("allows more than eight slots within the byte limit", async () => {
  const many = Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => ["part-" + i + ".png", pinned]),
  );
  assert.equal(pixelBytes(await loadPartMaps(many, 48, png)), 48);
});

it("allocates the larger budget only for explicitly named surfaces, with a shared 32 MiB cap", () => {
  const large = {
    width: 2048,
    height: 2048,
    rgba: Buffer.alloc(16 * 1024 * 1024).toString("base64"),
  };
  const tagged = { ...large, surface: true };
  const one = { width: 1, height: 1, rgba: "AAAAAA==" };
  const textures = texturesIn({
    old: large,
    a: tagged,
    b: tagged,
    c: { ...one, surface: true },
    other: one,
  });
  assert.ok(textures?.a);
  assert.equal(textures.old?.width, 0);
  assert.ok(namedSurfaces.has(textures.a));
  assert.equal(textures.b?.width, 2048);
  assert.equal(textures.c?.width, 0);
  assert.equal(textures.other?.width, 0);
});

it("keeps the script out of the link for an owner draft without a publish button", async () => {
  const textures = texturesIn({
    "brick.png": { width: 1, height: 1, rgba: "AAAAAA==", surface: true },
  });
  assert.ok(textures);
  const link = new URL(
    await browserUrl({
      draft: "aaaaaaaaaaaa",
      title: "my private draft",
      script: "secret",
      textures,
    }),
  );
  assert.equal(link.pathname, "/movie/open/aaaaaaaaaaaa");
  assert.equal(link.search, "?data");
  const data = await new Response(
    new Blob([Buffer.from(link.hash.slice(1), "base64url")])
      .stream()
      .pipeThrough(new DecompressionStream("gzip")),
  ).json();
  assert.equal("script" in data, false);
  assert.equal(data.textures["brick.png"].surface, true);
});

it("opens an owner draft with only pinned part maps without exposing any URLs in the fragment", async () => {
  assert.equal(
    new URL(
      await browserUrl({
        draft: "aaaaaaaaaaaa",
        title: "A",
        script: "cube",
        partMaps: urls,
        textures: { "texture.png": pixel(1), "part-2.png": pixel(2) },
      }),
    ).hash,
    "",
  );
});

it("opens indexed maps by ordinal, checking the shared budget before fetching PNGs", async () => {
  const url = permanent + ".maps";
  const entries = [42, 55].map((value, i) => ({
    name: "wall" + i + ".png",
    width: 1,
    height: 1,
    checksum: crc32(pixel(value).data),
  }));
  const seen: string[] = [];
  const fetcher: typeof fetch = async (path, init) => {
    seen.push(String(path));
    if (path === url)
      return new Response(JSON.stringify({ version: 2, maps: entries }), {
        headers: { "content-type": "application/octet-stream" },
      });
    return png(path === url + "/0.png" ? pinned : urls["part-2.png"], init);
  };
  await assert.rejects(loadMapsBundle(url, fetcher, 7), /budget/);
  assert.deepEqual(seen, [url]);
  seen.length = 0;
  const maps = await loadMapsBundle(url, fetcher, 8);
  assert.deepEqual(seen, [url, url + "/0.png", url + "/1.png"]);
  assert.equal(maps["wall0.png"]?.data[0], 42);
  assert.equal(maps["wall1.png"]?.data[0], 55);
  assert.ok(entries[1]);
  entries[1].checksum = 0;
  await assert.rejects(loadMapsBundle(url, fetcher), /Invalid part texture/);
});

it("checks 128 MiB of imported texture declarations before downloading and limits concurrent downloads", async () => {
  const links = Object.fromEntries(
    Array.from({ length: 11 }, (_, i) => [
      "wall" + i + ".png",
      permanent + "-2048-1440-0.png",
    ]),
  );
  let active = 0,
    peak = 0;
  const fetcher: typeof fetch = async (url, init) => {
    active++;
    peak = Math.max(active, peak);
    try {
      return await png(url, init);
    } finally {
      active--;
    }
  };
  await assert.rejects(
    loadPartMaps(
      { ...links, "extra.png": permanent + "-2048-1440-0.png" },
      undefined,
      fetcher,
    ),
    /budget/,
  );
  assert.equal(peak, 0);
  // The first eleven fit the 128 MiB limit. The tiny test PNG deliberately
  // differs from the claims to check validation after the bounded prefetch.
  await assert.rejects(
    loadPartMaps(links, undefined, fetcher),
    /Invalid part texture/,
  );
  assert.equal(peak, 2);
});
