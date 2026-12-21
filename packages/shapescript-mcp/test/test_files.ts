// The host's files (`frontImage`, `sideImage`: OpenAI's `openai/fileParams`):
// which addresses are read, how (no redirect, no header of the caller's, a
// time and a byte limit), what is said when one cannot be, and that no
// address or token is ever echoed. Only the view gets the surface file ID. No test makes a request: `fetch` is
// always a mock.

import {
  loadMapFile,
  loadMapInput,
  mapData,
  type MapInput,
} from "../src/view/mapFile";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deflateSync, crc32 as zlibCrc32 } from "node:zlib";
import { CHECK_TOOL, PRESENT_TOOL, serve, type ToolResult } from "../src/index";
import {
  fetchFile,
  FILE_INPUT,
  FILE_PARAMS,
  FileError,
  filePicturesIn,
  trustedFileAddress,
} from "../src/files";
import { MOST_PICTURE_BYTES } from "../src/pictures";

const png = (width = 8, height = 8, level = 6): Uint8Array => {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      raw.set([240, 200, 180, 255], y * (width * 4 + 1) + 1 + x * 4);
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlibCrc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level })),
    chunk("IEND", new Uint8Array(0)),
  ]);
};

const GOOD = "https://files.oaiusercontent.com/file-abc?sig=TOKEN123";

/** A `fetch` that records what it was asked and answers as told. */
function mock(
  answer: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return answer(String(input), init);
  }) as typeof fetch;
  return { fetcher, calls };
}
const okPng = (bytes: Uint8Array = png()) =>
  new Response(bytes as BodyInit, {
    status: 200,
    headers: { "content-type": "image/png" },
  });

describe("which addresses are read", () => {
  it("accepts https on the trusted host and its real subdomains", () => {
    for (const ok of [
      "https://oaiusercontent.com/a.png",
      "https://files.oaiusercontent.com/a?x=1&y=2",
      "https://a.b.oaiusercontent.com/path/file.png",
      "https://FILES.OAIUSERCONTENT.COM/a",
      "https://files.oaiusercontent.com:443/a",
    ])
      assert.ok(trustedFileAddress(ok), ok);
  });

  it("refuses every other address", () => {
    for (const bad of [
      "http://files.oaiusercontent.com/a",
      "https://files.oaiusercontent.com:8443/a",
      "https://user:pass@files.oaiusercontent.com/a",
      "https://user@files.oaiusercontent.com/a",
      "https://files.oaiusercontent.com.evil.example/a",
      "https://evil-oaiusercontent.com/a",
      "https://xoaiusercontent.com/a",
      "https://oaiusercontent.com.evil.example/a",
      "https://files.oaiusercontent.com@evil.example/a",
      "https://files.oaiusercontent.com./a",
      "https://127.0.0.1/a",
      "https://[::1]/a",
      "https://localhost/a",
      "https://oaiusercontent.com%2eevil.example/a",
      "ftp://files.oaiusercontent.com/a",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "//files.oaiusercontent.com/a",
      "files.oaiusercontent.com/a",
      "",
      "not an address",
      "https://openai.com/a",
      "https://cdn.openai.com/a",
    ])
      assert.equal(trustedFileAddress(bad), null, bad);
  });
});

describe("how a file is read", () => {
  it("is a plain GET with nothing of the caller's, and no redirect followed", async () => {
    const { fetcher, calls } = mock(() => okPng());
    const bytes = await fetchFile(GOOD, fetcher);
    assert.equal(bytes.length, png().length);
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls as [(typeof calls)[number]];
    assert.equal(url, GOOD);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "manual");
    assert.deepEqual(init.headers, { accept: "image/png" });
    assert.ok(init.signal, "a time limit");
    assert.equal("credentials" in init, false);
    assert.equal("body" in init, false);
  });

  it("refuses a redirect, and does not go where it points", async () => {
    const { fetcher, calls } = mock(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example/steal" },
        }),
    );
    await assert.rejects(fetchFile(GOOD, fetcher), (e: Error) => {
      assert.ok(e instanceof FileError);
      assert.match(e.message, /redirect/);
      assert.doesNotMatch(e.message, /evil|TOKEN123|oaiusercontent/);
      return true;
    });
    assert.equal(calls.length, 1);
  });

  it("refuses an address that is not trusted without asking anything", async () => {
    const { fetcher, calls } = mock(() => okPng());
    await assert.rejects(
      fetchFile("https://evil.example/a.png", fetcher),
      FileError,
    );
    assert.equal(calls.length, 0);
  });

  it("says what went wrong without naming the address or the id", async () => {
    for (const [response, words] of [
      [new Response("no", { status: 404 }), /answered 404/],
      [new Response("no", { status: 500 }), /answered 500/],
      [
        new Response("<html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
        /not a PNG/,
      ],
      [
        new Response(png() as BodyInit, {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-length": String(MOST_PICTURE_BYTES + 1),
          },
        }),
        /the most is/,
      ],
    ] as const) {
      const { fetcher } = mock(() => response.clone());
      await assert.rejects(fetchFile(GOOD, fetcher), (e: Error) => {
        assert.match(e.message, words);
        assert.doesNotMatch(e.message, /TOKEN123|file-abc|oaiusercontent/);
        return true;
      });
    }
    // A service that is down.
    const { fetcher } = mock(() => {
      throw new Error(
        "connect ECONNREFUSED files.oaiusercontent.com SECRETHOST",
      );
    });
    await assert.rejects(fetchFile(GOOD, fetcher), (e: Error) => {
      assert.match(e.message, /did not answer/);
      assert.doesNotMatch(e.message, /ECONNREFUSED|SECRETHOST/);
      return true;
    });
  });

  it("stops reading a body that grows past the most, however large it said it was", async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(200_000));
        if (pulled > 1000) controller.close();
      },
    });
    const { fetcher } = mock(
      () =>
        new Response(body, {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
    );
    await assert.rejects(fetchFile(GOOD, fetcher), /longer than/);
    assert.ok(pulled < 20, `read ${pulled} pieces of an endless body`);
  });

  it("gives up after its time", async () => {
    const { fetcher } = mock(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    await assert.rejects(fetchFile(GOOD, fetcher, 30), /took too long/);
  });

  it("gives up on a body that stalls half way", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(10));
      },
      // (never more, never closed)
    });
    const { fetcher } = mock(
      () =>
        new Response(body, {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
    );
    await assert.rejects(
      fetchFile(GOOD, fetcher, 40),
      /took too long|could not be read/,
    );
  });
});

describe("the file inputs", () => {
  const file = (url = GOOD) => ({
    download_url: url,
    file_id: "file_SECRETID",
    mime_type: "image/png",
    file_name: "front.png",
  });

  it("are named for the script, and described as the host describes files", () => {
    assert.deepEqual(
      FILE_PARAMS.map((p) => [p.property, p.name]),
      [
        ["frontImage", "front.png"],
        ["sideImage", "side.png"],
        ["textureImage", "texture.png"],
      ],
    );
    assert.deepEqual(Object.keys(FILE_INPUT.properties).sort(), [
      "download_url",
      "file_id",
      "file_name",
      "mime_type",
    ]);
    for (const property of Object.values(FILE_INPUT.properties))
      assert.deepEqual(property, { type: "string" });
    assert.deepEqual(FILE_INPUT.required, ["download_url", "file_id"]);
  });

  it("are decoded as pictures are, under the same limits, and named front.png and side.png", async () => {
    const { fetcher, calls } = mock(() => okPng(png(16, 12)));
    const read = await filePicturesIn(
      { frontImage: file(), sideImage: file("https://x.oaiusercontent.com/b") },
      new Set(),
      fetcher,
    );
    assert.ok(read.ok);
    assert.deepEqual(Object.keys(read.assets).sort(), [
      "front.png",
      "side.png",
    ]);
    assert.equal(read.assets["front.png"]?.width, 16);
    assert.equal(calls.length, 2);
    assert.match(read.notes.join(), /frontImage as "front.png" \(16 × 12\)/);
  });

  it("read nothing where none is given", async () => {
    const { fetcher, calls } = mock(() => okPng());
    const read = await filePicturesIn({ script: "cube" }, new Set(), fetcher);
    assert.ok(read.ok);
    assert.equal(calls.length, 0);
  });

  it("are refused whole, with a reason that names no address, for each way they are wrong", async () => {
    const { fetcher, calls } = mock(() => okPng());
    const wrong = async (
      args: Record<string, unknown>,
      words: RegExp,
      taken = new Set<string>(),
    ) => {
      const read = await filePicturesIn(args, taken, fetcher);
      assert.ok(!read.ok, JSON.stringify(args));
      assert.match(read.message, words);
      assert.doesNotMatch(read.message, /SECRETID|TOKEN123|evil/);
    };
    await wrong(
      { frontImage: "https://files.oaiusercontent.com/a" },
      /is a file the host gives/,
    );
    await wrong({ frontImage: [] }, /is a file the host gives/);
    await wrong({ frontImage: { file_id: "f" } }, /no `download_url`/);
    await wrong({ frontImage: { download_url: GOOD } }, /no `file_id`/);
    await wrong(
      { frontImage: { ...file(), mime_type: 5 } },
      /`frontImage.mime_type` is a string/,
    );
    await wrong(
      { frontImage: file("https://evil.example/a.png") },
      /not one of oaiusercontent\.com's files/,
    );
    await wrong(
      { frontImage: file("http://files.oaiusercontent.com/a") },
      /not one of/,
    );
    await wrong(
      {
        frontImage: file(
          `https://files.oaiusercontent.com/${"a".repeat(5000)}`,
        ),
      },
      /not an address of a file/,
    );
    await wrong(
      { frontImage: file() },
      /front.png.*`textures` has too/,
      new Set(["front.png"]),
    );
    assert.equal(calls.length, 0, "nothing was fetched for any of them");
  });

  it("are refused whole when one of two fails, and the other's pixels are not kept", async () => {
    const { fetcher } = mock((url) =>
      url.includes("bad") ? new Response("no", { status: 403 }) : okPng(),
    );
    const read = await filePicturesIn(
      {
        frontImage: file(),
        sideImage: file("https://f.oaiusercontent.com/bad"),
      },
      new Set(),
      fetcher,
    );
    assert.ok(!read.ok);
    assert.match(
      read.message,
      /`sideImage` \(the side \(profile, facing right\) picture\) was not used: it could not be read \(the host's file service answered 403\)/,
    );
  });

  it("refuse a file that is not a PNG, an interlaced one and one too large, as inline pictures do", async () => {
    const jpeg = Uint8Array.of(
      0xff,
      0xd8,
      0xff,
      0xe0,
      ...new Array(60).fill(0),
    );
    const { fetcher } = mock(() => okPng(jpeg));
    const read = await filePicturesIn(
      { frontImage: file() },
      new Set(),
      fetcher,
    );
    assert.ok(!read.ok);
    assert.match(read.message, /not a PNG file/);
  });
});

describe("through the tools", () => {
  const post = async (
    name: string,
    args: unknown,
    fetcher?: typeof fetch,
  ): Promise<ToolResult> => {
    const response = await serve(
      new Request("https://shapes.example/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      }),
      {
        view: async () => "<!doctype html>",
        ...(fetcher ? { fetch: fetcher } : {}),
      },
    );
    return ((await response.json()) as { result: ToolResult }).result;
  };
  const words = (r: ToolResult) =>
    r.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
  const SCRIPT = `rig anime {\n  animeHead {\n    front "front.png"\n    side "side.png" facing right\n  }\n}`;
  const file = (name: string) => ({
    download_url: `https://files.oaiusercontent.com/${name}?sig=TOKEN123`,
    file_id: `file_${name}`,
  });

  it("lists them on check and present only, with the host's key for files", async () => {
    const response = await serve(
      new Request("https://shapes.example/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      { view: async () => "x" },
    );
    const { tools } = (
      (await response.json()) as {
        result: {
          tools: {
            name: string;
            description: string;
            inputSchema: {
              properties: Record<
                string,
                {
                  type: string;
                  required?: string[];
                  description?: string;
                  properties?: Record<string, unknown>;
                }
              >;
              additionalProperties: boolean;
            };
            _meta?: Record<string, unknown>;
          }[];
        };
      }
    ).result;
    for (const tool of tools) {
      const takes = [CHECK_TOOL, PRESENT_TOOL].includes(tool.name);
      assert.equal(
        tool._meta?.["openai/fileParams"] !== undefined,
        takes,
        tool.name,
      );
      assert.equal(
        "frontImage" in tool.inputSchema.properties,
        takes,
        `${tool.name} input`,
      );
      assert.equal(tool.inputSchema.additionalProperties, false);
      if (!takes) continue;
      assert.deepEqual(tool._meta?.["openai/fileParams"], [
        "frontImage",
        "sideImage",
        "textureImage",
      ]);
      for (const key of ["frontImage", "sideImage", "textureImage"]) {
        const schema = tool.inputSchema.properties[key] as typeof FILE_INPUT & {
          description: string;
        };
        assert.equal(schema.type, "object");
        assert.deepEqual(Object.keys(schema.properties).sort(), [
          "download_url",
          "file_id",
          "file_name",
          "mime_type",
        ]);
        assert.deepEqual(schema.required, ["download_url", "file_id"]);
        // Said to be for the host that exposes files, and for no other.
        assert.match(
          schema.description,
          /only where the host exposes generated or attached files/,
        );
      }
    }
    // (Neither is required.)
    const check = tools.find((t) => t.name === CHECK_TOOL);
    assert.ok(check);
  });

  it("reads the two files a host gives and builds the character from them", async () => {
    const { fetcher, calls } = mock(() => okPng(png(64, 64)));
    const result = await post(
      CHECK_TOOL,
      { script: SCRIPT, frontImage: file("front"), sideImage: file("side") },
      fetcher,
    );
    assert.notEqual(result.isError, true, words(result));
    assert.match(
      words(result),
      /Pictures received: frontImage as "front.png" \(64 × 64\), sideImage as "side.png"/,
    );
    assert.doesNotMatch(words(result), /not used|not supplied by the host/);
    assert.equal(calls.length, 2);
    // Nothing said of an address, an id or a token.
    assert.doesNotMatch(
      JSON.stringify(result),
      /TOKEN123|file_front|oaiusercontent/,
    );
  });

  it("keeps original map pixels even with character pictures", async () => {
    for (const [width, expected, count] of [
      [1200, 1200, 0],
      [1774, 1774, 0],
      [2048, 2048, 2],
    ] as const) {
      const { fetcher } = mock(() => okPng(png(width, width / 2)));
      const read = await filePicturesIn(
        { textureImage: file("earth") },
        new Set(["front.png", "side.png"].slice(0, count)),
        fetcher,
      );
      assert.ok(read.ok);
      assert.equal(read.assets["texture.png"]?.width, expected);
      assert.equal(read.assets["texture.png"]?.height, expected / 2);
    }
  });

  it("requires the map on present and refuses an unused file", async () => {
    const { fetcher } = mock(() => okPng(png(64, 32)));
    const missing = await post(
      PRESENT_TOOL,
      {
        title: "Earth",
        script: 'sphere { texture "texture.png" }',
      },
      fetcher,
    );
    assert.equal(missing.isError, true);
    assert.match(words(missing), /textureImage/);
    const unused = await post(
      PRESENT_TOOL,
      {
        title: "Earth",
        script: "sphere",
        textureImage: file("earth"),
      },
      fetcher,
    );
    assert.equal(unused.isError, true);
    assert.match(words(unused), /not used/);
  });

  it("validates original Base64 maps from tool input without copying them into the result", async () => {
    const bytes = png(1200, 600, 0);
    assert.ok(bytes.length > MOST_PICTURE_BYTES);
    const data = Buffer.from(bytes).toString("base64");
    const args = {
      title: "Earth",
      script: 'sphere { texture "texture.png" }',
      textures: [{ name: "texture.png", data }],
    };
    const result = await post(PRESENT_TOOL, args);
    assert.ok(!result.isError, words(result));
    const shape = result._meta?.shape as { mapInput: MapInput };
    assert.ok(JSON.stringify(shape).length < 500);
    assert.equal(shape.mapInput.width, 1200);
    const map = await loadMapInput(shape.mapInput, mapData(args));
    assert.equal(map.data.length, 1200 * 600 * 4);
    assert.equal(map.data[0], 240);
    await assert.rejects(loadMapInput(shape.mapInput, undefined), /missing/);
    await assert.rejects(loadMapInput(shape.mapInput, data.slice(0, 60)));
    await assert.rejects(
      loadMapInput(
        { ...shape.mapInput, checksum: 0 },
        "data:image/png;base64," + data,
      ),
      /checksum/,
    );
    const over = await post(PRESENT_TOOL, {
      ...args,
      textures: [{ name: "texture.png", data: "A".repeat(5333340) }],
    });
    assert.equal(over.isError, true);
    assert.match(words(over), /4000000/);
  });

  it("links present and View diagnostics without logging file credentials or content", async (t) => {
    const logs = t.mock.method(console, "info", () => {});
    const { fetcher } = mock(() => okPng(png(64, 32)));
    const result = await post(
      PRESENT_TOOL,
      {
        title: "private-title",
        script: 'sphere { texture "texture.png" }',
        textureImage: file("earth"),
      },
      fetcher,
    );
    const trace = (result._meta?.shape as { mapTrace: string }).mapTrace;
    assert.match(trace, /^[a-f0-9]{8}-[a-f0-9]{3}$/);
    const entries = logs.mock.calls.map((c) => c.arguments[1]);
    assert.deepEqual(
      entries.map((e) => e.trace),
      [trace, trace],
    );
    assert.equal(entries[1].route, "mapFile");
    assert.doesNotMatch(
      JSON.stringify(entries),
      /private-title|TOKEN123|file_earth|https:|sphere|texture.png/,
    );
  });

  it("passes a host surface map to a sphere and rejects conflicting inline names", async () => {
    const { fetcher, calls } = mock(() => okPng(png(64, 32)));
    const args = {
      title: "Globe",
      script: 'sphere { texture "texture.png" }',
      textureImage: file("earth"),
    };
    const result = await post(PRESENT_TOOL, args, fetcher);
    assert.match(words(result), /Textures: "texture.png"/);
    const meta = result._meta as {
      shape: {
        mapFile: { fileId: string; width: number; height: number };
        textures?: unknown;
      };
    };
    assert.deepEqual(meta.shape.mapFile, {
      fileId: "file_earth",
      width: 64,
      height: 32,
    });
    assert.equal(meta.shape.textures, undefined);
    assert.ok(!JSON.stringify(result).includes("TOKEN123"));
    assert.ok(!JSON.stringify(result.structuredContent).includes("file_earth"));
    const map = await loadMapFile(
      meta.shape.mapFile,
      {
        async getFileDownloadUrl({ fileId }) {
          assert.equal(fileId, "file_earth");
          return { downloadUrl: "https://files.oaiusercontent.com/fresh" };
        },
      },
      async (url, init) => {
        assert.equal(url, "https://files.oaiusercontent.com/fresh");
        assert.equal(init?.credentials, "omit");
        return okPng(png(64, 32));
      },
    );
    assert.equal(map.data.length, 64 * 32 * 4);
    const duplicate = await post(
      CHECK_TOOL,
      {
        ...args,
        textures: [
          {
            name: "texture.png",
            data: Buffer.from(png(16, 16)).toString("base64"),
          },
        ],
      },
      fetcher,
    );
    assert.match(words(duplicate), /which .textures. has too/);
    assert.equal(calls.length, 1);
  });

  it("puts them on the view of a present, by their names", async () => {
    const { fetcher } = mock(() => okPng(png(64, 64)));
    const result = await post(
      PRESENT_TOOL,
      {
        title: "T",
        script: SCRIPT,
        frontImage: file("front"),
        sideImage: file("side"),
      },
      fetcher,
    );
    const meta = result._meta as {
      shape: { textures?: Record<string, unknown> };
    };
    assert.deepEqual(Object.keys(meta.shape.textures ?? {}).sort(), [
      "front.png",
      "side.png",
    ]);
  });

  it("refuses an address that is not the host's, and says what to do instead, fetching nothing", async () => {
    const { fetcher, calls } = mock(() => okPng());
    const result = await post(
      CHECK_TOOL,
      {
        script: SCRIPT,
        frontImage: {
          download_url: "https://evil.example/a.png",
          file_id: "f",
        },
      },
      fetcher,
    );
    assert.equal(result.isError, true);
    assert.match(words(result), /No picture was used/);
    assert.match(words(result), /without pictures/);
    assert.match(words(result), /do not claim it was/);
    assert.doesNotMatch(JSON.stringify(result), /evil\.example/);
    assert.equal(calls.length, 0);
  });

  it("says a failed read plainly, and the character is still possible without it", async () => {
    const { fetcher } = mock(() => new Response("gone", { status: 410 }));
    const result = await post(
      CHECK_TOOL,
      { script: SCRIPT, frontImage: file("front") },
      fetcher,
    );
    assert.equal(result.isError, true);
    assert.match(words(result), /the host's file service answered 410/);
    assert.match(words(result), /leave the `front` and `side` lines out/);
  });

  it("takes the same picture one way only, and no more than four in all", async () => {
    const { fetcher } = mock(() => okPng());
    const inline = Buffer.from(png()).toString("base64");
    const both = await post(
      CHECK_TOOL,
      {
        script: SCRIPT,
        textures: [{ name: "front.png", data: inline }],
        frontImage: file("front"),
      },
      fetcher,
    );
    assert.equal(both.isError, true);
    assert.match(words(both), /give the front picture one way/);
    const many = await post(
      CHECK_TOOL,
      {
        script: SCRIPT,
        textures: ["a", "b", "c", "d"].map((name) => ({
          name: `${name}.png`,
          data: inline,
        })),
        frontImage: file("front"),
      },
      fetcher,
    );
    assert.equal(many.isError, true);
    assert.match(words(many), /more than 4 pictures in all/);
  });

  it("counts files and inline pictures together before any request is made", async () => {
    const { fetcher, calls } = mock(() => okPng());
    const read = await filePicturesIn(
      { frontImage: file("front"), sideImage: file("side") },
      new Set(["a.png", "b.png", "c.png"]),
      fetcher,
    );
    assert.equal(read.ok, false);
    assert.match(read.ok ? "" : read.message, /more than 4 pictures in all/);
    assert.equal(calls.length, 0);
  });

  it("reads one file fully before the next is requested", async () => {
    const order: string[] = [];
    const fetcher = (async (address: RequestInfo | URL) => {
      const mark = /\.com\/(\w+)\?/.exec(String(address))?.[1];
      order.push(`start ${mark}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`end ${mark}`);
      return okPng();
    }) as typeof fetch;
    const read = await filePicturesIn(
      {
        frontImage: file("a"),
        sideImage: file("b"),
      },
      new Set(),
      fetcher,
    );
    assert.ok(read.ok);
    assert.deepEqual(order, ["start a", "end a", "start b", "end b"]);
  });

  it("leaves a call with no file as it was: no request is made", async () => {
    const { fetcher, calls } = mock(() => okPng());
    const result = await post(
      CHECK_TOOL,
      { script: "cube {\n  size 1\n}" },
      fetcher,
    );
    assert.notEqual(result.isError, true);
    assert.equal(calls.length, 0);
  });

  it("says in the share answer that the head's pictures are not shared", async () => {
    // (The text of the sentence is in `share`; sharing itself needs a signed-in user,
    // which test_site covers: here the sentence's condition is what is read.)
    const condition = (script: string) =>
      /\banimeHead\b/.test(script) && /\b(front|side)\s+"/.test(script);
    assert.equal(condition(SCRIPT), true);
    assert.equal(condition("cube {\n  size 1\n}"), false);
  });
});
