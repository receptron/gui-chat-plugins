import { it } from "node:test";
import assert from "node:assert/strict";
import { movieResponse, type MovieBucket } from "../src/movie";

it("separates short-lived movie write tickets and one-hour read links", async () => {
  const ticket = "1".repeat(32),
    id = "2".repeat(32);
  const base = "https://share.mulmocast.com/api/movies/";
  const write = base + "upload/" + ticket + "?ext=webm";
  const read = base + id;
  let saved = false;
  const uploaded = new Date();
  const data = new Uint8Array([1, 2, 3]);
  const bucket: MovieBucket = {
    async head(key) {
      if (key === "draft/movie-ticket-" + ticket)
        return { uploaded, size: 0, customMetadata: { id } };
      if (saved && key === "draft/movie-" + id)
        return { uploaded, size: 3, customMetadata: { ext: "webm" } };
      return null;
    },
    async put(key, body, opts) {
      assert.equal(key, "draft/movie-" + id);
      assert.equal(opts.onlyIf.etagDoesNotMatch, "*");
      if (saved) return null;
      assert.deepEqual(
        new Uint8Array(await new Response(body).arrayBuffer()),
        data,
      );
      saved = true;
      return {};
    },
    async get() {
      return { uploaded, size: 3, body: new Blob([data]).stream() };
    },
  };
  const post = (url = write, size = 3) =>
    movieResponse(
      new Request(url, {
        method: "POST",
        headers: { "Content-Length": String(size) },
        body: data,
      }),
      bucket,
    );
  const get = (url = read) => movieResponse(new Request(url), bucket);
  assert.equal((await post(write, 90000001)).status, 413);
  assert.equal((await post(write.replace(ticket, id))).status, 404);
  assert.equal((await get()).status, 404);
  assert.equal(await (await post()).text(), id);
  assert.equal((await post()).status, 409);
  assert.equal((await get(base + ticket)).status, 404);
  uploaded.setTime(Date.now() - 301000);
  assert.equal((await post()).status, 404);
  const response = await get();
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="shapescript.webm"',
  );
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), data);
  uploaded.setTime(Date.now() - 3600001);
  assert.equal((await get()).status, 404);
});
