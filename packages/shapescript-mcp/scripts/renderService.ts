// The private HTTP renderer's request handling: the other end of
// `serviceAnimationHost`. A job is POSTed to `/` as JSON with a bearer token,
// and a `WireResult` comes back. It draws with whatever `AnimationHost` it is
// given (renderServer.ts gives it puppeteer's). Like the rest of scripts/, not
// part of the published package.
import { createHash, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { textureAssetFromJson } from "@gui-chat-plugin/shapescript";
import {
  busyOf,
  frameSize,
  frameTimes,
  MOST_FRAME_SIDE,
  mostFrameSide,
  rejectedOf,
  REJECTED_STATUS,
  toBase64,
  type AnimationHost,
  type AnimationJob,
  type AnimationResult,
  type WireResult,
} from "../src/animation";
import { MOST_SCRIPT_BYTES } from "../src/mcp";
import {
  MAP_BYTES,
  MOST_VIEW_TEXTURE_BYTES,
  type TexturesJson,
} from "../src/textures";
import {
  MOST_YOMI_LINES,
  spokenIn,
  type YomiHost,
  type YomiSpoken,
} from "../src/yomi";
import { YomiError } from "./yomiHost";

export const LEAST_TOKEN_LENGTH = 32;
/** The most bytes of one `/yomi` job: far past three lines at their longest. */
export const MOST_YOMI_JOB_BYTES = 32 * 1024;

/** The most bytes of one job: a script at its longest (escaped), the pictures
 *  one model may carry as base64, and room for the rest. */
export const MOST_JOB_BYTES =
  MOST_SCRIPT_BYTES * 2 +
  Math.ceil((MAP_BYTES + MOST_VIEW_TEXTURE_BYTES) / 3) * 4 +
  64 * 1024;

/** Long, printable and not one character or a short run repeated. It cannot
 *  tell that a token is random: make it with `openssl rand -hex 32`. */
export const strongToken = (token: unknown): boolean =>
  typeof token === "string" &&
  token.length >= LEAST_TOKEN_LENGTH &&
  /^[\x21-\x7e]+$/.test(token) &&
  new Set(token).size >= 10;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textures = (value: unknown): TexturesJson | undefined => {
  if (!record(value)) return undefined;
  let left = MOST_VIEW_TEXTURE_BYTES;
  for (const [name, json] of Object.entries(value)) {
    if (json === null) continue;
    const asset = textureAssetFromJson(
      json,
      name === "texture.png" ? MAP_BYTES : left,
    );
    if (!asset) return undefined;
    if (name !== "texture.png") left -= asset.data.length;
  }
  return value as TexturesJson;
};

/** The job `value` is, or nothing: no field is defaulted and none ignored. */
export function jobIn(value: unknown): AnimationJob | undefined {
  if (!record(value)) return undefined;
  const {
    kind,
    script,
    width,
    height,
    times,
    glb,
    fonts,
    textures: sent,
    ...unknown
  } = value;
  if (Object.keys(unknown).length) return undefined;
  if (
    typeof script !== "string" ||
    script.trim() === "" ||
    Buffer.byteLength(script) > MOST_SCRIPT_BYTES
  )
    return undefined;
  if (typeof width !== "number" || typeof height !== "number") return undefined;
  if (kind !== "frames" && !(kind === "review" && times === undefined))
    return undefined;
  const asked = kind === "frames" ? frameTimes(times) : undefined;
  if (asked && !asked.ok) return undefined;
  // (A picture of one time alone may be larger: the same rule as the tool's.)
  const size = frameSize(
    width,
    height,
    asked ? mostFrameSide(asked.value.length) : MOST_FRAME_SIDE,
  );
  if (!size.ok) return undefined;
  const pictures = sent === undefined ? undefined : textures(sent);
  if (sent !== undefined && !pictures) return undefined;
  if (
    glb !== undefined &&
    (typeof glb !== "string" ||
      !glb.length ||
      glb.length > 16000000 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(glb))
  )
    return undefined;
  if (
    fonts !== undefined &&
    (!record(fonts) ||
      Object.keys(fonts).length > 6 ||
      !Object.values(fonts).every(
        (face) =>
          record(face) &&
          Object.entries(face).every(
            ([key, g]) =>
              key.length === 1 &&
              record(g) &&
              typeof g.ha === "number" &&
              Number.isFinite(g.ha) &&
              typeof g.o === "string" &&
              g.o.length < 65536 &&
              /^[mlqb 0-9-]*$/.test(g.o),
          ),
      ))
  )
    return undefined;
  const scene = {
    ...(fonts ? { fonts: fonts as import("../src/fonts").Faces } : {}),
    ...(typeof glb === "string" ? { glb } : {}),
    script,
    ...size.value,
    ...(pictures ? { textures: pictures } : {}),
  };
  return asked
    ? { kind: "frames", ...scene, times: asked.value }
    : { kind: "review", ...scene };
}

/** The lines `value` asks to have said, or nothing. */
export function speechIn(value: unknown): YomiSpoken[] | undefined {
  if (!record(value) || Object.keys(value).join() !== "lines") return undefined;
  const { lines } = value;
  if (!Array.isArray(lines) || !lines.length || lines.length > MOST_YOMI_LINES)
    return undefined;
  const said = lines.flatMap((line: unknown) => {
    const speech = spokenIn(line);
    return speech ? [speech] : [];
  });
  return said.length === lines.length ? said : undefined;
}

const toWire = (result: AnimationResult): WireResult =>
  result.kind === "frames" ? { ...result, png: toBase64(result.png) } : result;

const digest = (text: string): Buffer =>
  createHash("sha256").update(text).digest();

/** Every answer is JSON, and an error says no more than its own few words
 *  (but for a script the engine refused: 422, with the engine's diagnostic). */
const reply = (
  outgoing: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void => {
  outgoing.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...headers,
  });
  outgoing.end(JSON.stringify(body));
};

/** An answer given without the whole body: what is left of it is dropped, and
 *  the connection is not used again. */
const refuse = (
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  status: number,
  error: string,
  headers: Record<string, string> = {},
): void => {
  incoming.resume();
  reply(outgoing, status, { error }, { connection: "close", ...headers });
};

/** The body, or nothing once it is past `most` (however it is framed). */
const bodyOf = (
  incoming: IncomingMessage,
  most: number,
): Promise<Buffer | undefined> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    incoming.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes <= most) {
        chunks.push(chunk);
        return;
      }
      chunks.length = 0;
      resolve(undefined);
    });
    incoming.on("end", () => resolve(Buffer.concat(chunks)));
    incoming.on("error", reject);
  });

export function renderService({
  token,
  host,
  mostBytes = MOST_JOB_BYTES,
  log = console.error,
  yomi,
}: {
  token: string;
  host: AnimationHost;
  /** With it, speech is synthesized at `/yomi`, one job at a time. */
  yomi?: YomiHost;
  mostBytes?: number;
  /** Where a failed render is told of, on this machine only. */
  log?: (cause: unknown) => void;
}): Server {
  if (!strongToken(token))
    throw new Error(
      `the token is at least ${LEAST_TOKEN_LENGTH} random printable characters (openssl rand -hex 32)`,
    );
  const expected = digest(`Bearer ${token}`);
  let speaking = false;

  const speak = async (
    say: YomiHost,
    body: Buffer,
    outgoing: ServerResponse,
  ): Promise<void> => {
    let lines: YomiSpoken[] | undefined;
    try {
      lines = speechIn(JSON.parse(body.toString("utf8")));
    } catch {
      lines = undefined;
    }
    if (!lines) return reply(outgoing, 400, { error: "not a valid job" });
    if (speaking) return reply(outgoing, 503, { error: "busy" });
    speaking = true;
    try {
      reply(outgoing, 200, { audio: await say(lines) });
    } catch (cause) {
      // (Only words of our own: another's may quote what was to be said.)
      log(
        cause instanceof YomiError
          ? `speech failed: ${cause.message}`
          : "speech failed",
      );
      reply(outgoing, 500, { error: "speech failed" });
    } finally {
      speaking = false;
    }
  };

  const handle = async (
    incoming: IncomingMessage,
    outgoing: ServerResponse,
  ): Promise<void> => {
    const given = digest(incoming.headers.authorization ?? "");
    if (!timingSafeEqual(given, expected))
      return refuse(incoming, outgoing, 401, "unauthorized", {
        "www-authenticate": "Bearer",
      });
    const speech = incoming.url === "/yomi" ? yomi : undefined;
    if (incoming.url !== "/" && !speech)
      return refuse(incoming, outgoing, 404, "not found");
    if (incoming.method !== "POST")
      return refuse(incoming, outgoing, 405, "method not allowed", {
        allow: "POST",
      });
    const type = incoming.headers["content-type"]?.split(";")[0]?.trim();
    if (type?.toLowerCase() !== "application/json")
      return refuse(incoming, outgoing, 415, "send application/json");
    const most = speech ? MOST_YOMI_JOB_BYTES : mostBytes;
    if (Number(incoming.headers["content-length"] ?? 0) > most)
      return refuse(incoming, outgoing, 413, "too large");
    const body = await bodyOf(incoming, most);
    if (!body) return refuse(incoming, outgoing, 413, "too large");
    if (speech) return speak(speech, body, outgoing);
    let job: AnimationJob | undefined;
    try {
      job = jobIn(JSON.parse(body.toString("utf8")));
    } catch {
      job = undefined;
    }
    if (!job) return reply(outgoing, 400, { error: "not a valid job" });
    // Whoever asked may go before the answer (a timeout of its own, a closed
    // connection): the job then leaves the line, or its browser is closed.
    const asker = new AbortController();
    const left = (): void => {
      if (!outgoing.writableEnded) asker.abort();
    };
    outgoing.on("close", left);
    try {
      const drawn = await host(job, { signal: asker.signal });
      if (!asker.signal.aborted) reply(outgoing, 200, toWire(drawn));
    } catch (cause) {
      // (Nobody is there to be told, and it is no failure of the renderer.)
      if (asker.signal.aborted) return;
      const busy = busyOf(cause);
      if (busy) {
        // Not begun, and not this job's fault: when to ask again, both as
        // the header a platform or a client reads and in the body.
        log(`busy: asked to return in ${busy.retryAfter} s`);
        return reply(
          outgoing,
          503,
          { error: "busy", retryAfter: busy.retryAfter },
          { "retry-after": String(busy.retryAfter) },
        );
      }
      // The engine refused the script: its diagnostic, read field by field
      // (`rejectedOf`), is the asker's own to have. All else stays here.
      const diagnostic = rejectedOf(cause);
      if (diagnostic)
        return reply(outgoing, REJECTED_STATUS, {
          error: "script",
          diagnostic,
        });
      log(cause);
      reply(outgoing, 500, { error: "render failed" });
    } finally {
      outgoing.off("close", left);
    }
  };

  const server = createServer((incoming, outgoing) => {
    handle(incoming, outgoing).catch((cause: unknown) => {
      log(cause);
      outgoing.destroy();
    });
  });
  // How long a request has to arrive (a render may take longer to answer).
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return server;
}
