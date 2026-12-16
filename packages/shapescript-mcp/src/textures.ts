// A deployment's textures on their way from the server to the view
// (`_meta.shape.textures`): what one answer may carry, and how the view reads
// what came. No DOM and nothing of the server: both ends load this.
import {
  textureAssetFromJson,
  type TextureAsset,
  type TextureAssetJson,
  type TextureAssets,
} from "@gui-chat-plugin/shapescript";

/** The most pixel bytes of textures (a deployment's `McpEnv.textures`, and the
 *  pictures a call sends, each made at most 512 × 512) that go to the view
 *  with one model: four such pictures, 4 MiB. They travel in the
 *  tool's answer, as base64. A texture past this stays behind, is said so,
 *  and the view draws its shape in its plain colour. The view holds what it
 *  is sent to the same. */
export const MOST_VIEW_TEXTURE_BYTES = 4 * 512 * 512 * 4;

/** The textures of one model as they travel, by the name a script writes: the
 *  pixels, or null for a picture the deployment has under that name and did
 *  not send (too large, or not one that can be drawn). The null is what keeps
 *  the view from drawing anything else under the name: the engine's generated
 *  `test-pattern`, where a deployment has a picture of its own by that name. */
export type TexturesJson = Record<string, TextureAssetJson | null>;

/** A dictionary by names a script or a server wrote: with no prototype, so
 *  `__proto__` and `constructor` are names like any other. */
export const named = <T>(): Record<string, T> =>
  Object.create(null) as Record<string, T>;

/** What stands under a name whose picture did not come: no picture at all,
 *  which the engine reports and draws the shape's plain colour for. */
const WITHHELD: TextureAsset = Object.freeze({
  width: 0,
  height: 0,
  data: new Uint8Array(0),
});

/** The textures a server sent, as the view gives them to the engine; nothing
 *  where it sent none. Read as what a stranger may have written: each
 *  picture's size is checked, and counted against what one answer carries
 *  (`MOST_VIEW_TEXTURE_BYTES`, all of them together), before a byte of it is
 *  decoded, and one that is past it, or is no picture, is withheld like one
 *  the server sent null for. */
export function texturesIn(value: unknown): TextureAssets | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const found = named<TextureAsset>();
  let left = MOST_VIEW_TEXTURE_BYTES;
  for (const [name, json] of Object.entries(value)) {
    const asset = textureAssetFromJson(json, left);
    if (asset) left -= asset.data.length;
    found[name] = asset ?? WITHHELD;
  }
  return Object.keys(found).length ? found : undefined;
}

/** True when two sets of textures are the same pictures under the same names:
 *  every pixel, not only the names and the sizes. */
export function sameTextures(
  a: TextureAssets | undefined,
  b: TextureAssets | undefined,
): boolean {
  const names = Object.keys(a ?? {});
  if (names.length !== Object.keys(b ?? {}).length) return false;
  return names.every((name) => {
    const one = a?.[name];
    const other = b && Object.hasOwn(b, name) ? b[name] : undefined;
    if (!one || !other) return false;
    if (one === other) return true;
    if (
      one.width !== other.width ||
      one.height !== other.height ||
      one.data.length !== other.data.length
    )
      return false;
    for (let i = 0; i < one.data.length; i++)
      if (one.data[i] !== other.data[i]) return false;
    return true;
  });
}
