import { FILE_INPUT, fetchFile, fileObject } from "./files";
import {
  bytesOf,
  MOST_MAP_BYTES,
  MOST_MAP_TEXT,
  MOST_PICTURE_PIXELS,
  MOST_PICTURE_SIDE,
} from "./pictures";
import { decodePng } from "./png";

export interface TextureStore {
  copyPublished?(from: string, to: string): Promise<void>;
  origin: string;
  publish(key: string, png: Uint8Array): Promise<void>;
  shared(key: string): Promise<Uint8Array | null>;
  allow(owner: string): Promise<boolean>;
  convert(bytes: Uint8Array): Promise<Uint8Array>;
  save(
    owner: string,
    png: Uint8Array,
    kind?: "glb" | "zip" | "physics",
  ): Promise<string>;
  read(
    owner: string,
    id: string,
  ): Promise<{ png: Uint8Array; url: string } | null>;
}

export const UPLOAD_TOOL = "upload_texture";
export const transfer =
  'For texture.png first call upload_texture once with the original ChatGPT image file. Use the returned texture_id on check_shapescript, present_shapescript and, only with permission to publish the image, share_shapescript (including drafts). Keep texture "texture.png" in the script. The texture is drawn in the View; the local Mulmo3D CLI draws the shape in its plain colour. Never paste image bytes when a file is available, resize the image or invent file references.';
export const uploadTool = {
  name: UPLOAD_TOOL,
  title: "Upload a surface texture",
  description:
    transfer +
    " Private for 24 hours. Requires sign-in. Supply exactly one of image (PNG, JPEG or WebP) or base64 (PNG only). Maximum 4000000 bytes, 2048 pixels per side and 3000000 pixels.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      image: {
        ...FILE_INPUT,
        required: ["download_url"],
        description:
          "Original generated or attached image file supplied by ChatGPT.",
      },
      base64: {
        type: "string",
        maxLength: MOST_MAP_TEXT,
        description: "PNG Base64 only for clients without file support.",
      },
    },
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: true,
    idempotentHint: false,
  },
  _meta: { "openai/fileParams": ["image"] },
};

export const readMap = (bytes: Uint8Array) =>
  decodePng(bytes, {
    maxSide: MOST_PICTURE_SIDE,
    maxPixels: MOST_PICTURE_PIXELS,
  });

export async function upload(
  args: Record<string, unknown>,
  store: TextureStore,
  owner: string,
  fetcher?: typeof fetch,
  progress: (stage: string, bytes?: number) => void = () => {},
) {
  progress("input");
  if ((args.image === undefined) === (args.base64 === undefined))
    throw Error("Supply exactly one image file or base64 PNG.");
  progress("rate-limit");
  if (!(await store.allow(owner)))
    throw Error("Upload rate limit reached. Try again later.");
  let png: Uint8Array;
  if (args.image !== undefined) {
    progress("file-reference");
    const file = fileObject(args.image, "image", false);
    if (typeof file === "string") throw Error(file);
    progress("download");
    const bytes = await fetchFile(
      file.download_url,
      fetcher,
      undefined,
      MOST_MAP_BYTES,
      true,
    );
    progress(bytes[0] === 137 ? "png" : "convert", bytes.byteLength);
    png = bytes[0] === 137 ? bytes : await store.convert(bytes);
  } else {
    progress("base64");
    const bytes = bytesOf(args.base64, "base64", true);
    if (typeof bytes === "string") throw Error(bytes);
    png = bytes;
  }
  progress("decode", png.byteLength);
  const { width, height } = await readMap(png);
  progress("save", png.byteLength);
  const texture_id = await store.save(owner, png).catch(() => {
    throw Error("Texture storage unavailable.");
  });
  return { texture_id, width, height, expires_in_seconds: 86400 };
}

// Correlate calls and the separate browser fetch without logging a usable ID.
export async function textureTag(id: unknown) {
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) return undefined;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(id),
  );
  return Array.from(new Uint8Array(digest, 0, 6), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
