import type { MapEntry } from "./mapBundle";

// Carry dimensions alongside a child key during linking, as for a single
// permanent PNG. Only the numeric path is sent to storage or to the browser.
const childPattern =
  /^(permanent\/[a-f0-9]{32}\.maps\/(?:0|[1-9]\d*))-(\d+)-(\d+)-(\d+)\.png$/;

export function mapKey(key: string, maps: MapEntry[], name: string) {
  const index = maps.findIndex((entry) => entry.name === name);
  const entry = maps[index];
  if (!entry || !/^permanent\/[a-f0-9]{32}\.maps$/.test(key))
    throw Error("Missing published part texture " + name);
  return (
    key +
    "/" +
    index +
    "-" +
    entry.width +
    "-" +
    entry.height +
    "-" +
    entry.checksum +
    ".png"
  );
}

export function storageKey(key: string) {
  return key.replace(childPattern, "$1.png");
}

// A new, immutable object per publication. Dimensions and pixel checksum
// travel in the key so a shared page needs no image bytes in its HTML.
export function sharedMap(origin: string, id: string, key: string) {
  const match =
    childPattern.exec(key) ??
    /^permanent\/([a-f0-9]{32})-(\d+)-(\d+)-(\d+)\.png$/.exec(key);
  if (!match) throw Error("Invalid permanent texture key");
  return {
    url: origin + "/api/textures/" + id + "/" + storageKey(key),
    width: Number(match[2]),
    height: Number(match[3]),
    checksum: Number(match[4]),
  };
}

// Cached r20 widgets only accept /api/textures/<32 hex>?token=<32 hex>.
// Encode the ten ASCII work-id characters followed by a fixed suffix.
// Hex digit 16 is 3..7, disjoint from the 8..b variant of draft UUIDs.
// The token selects a public version; it never grants draft access.
export function sharedViewMap(origin: string, id: string, key: string) {
  const map = sharedMap(origin, id, key);
  if (!/^[a-zA-Z0-9]{10}$/.test(id)) throw Error("Invalid work ID");
  if (childPattern.test(key)) return map;
  const encoded = Array.from(id, (c) => c.charCodeAt(0).toString(16)).join("");
  const version = key.slice("permanent/".length, "permanent/".length + 32);
  return {
    ...map,
    url: origin + "/api/textures/" + encoded + "000000000000?token=" + version,
  };
}

export function sharedViewId(id: string): string | undefined {
  if (!/^[a-f0-9]{20}000000000000$/.test(id)) return;
  const work = id
    .slice(0, 20)
    .replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)));
  return /^[a-zA-Z0-9]{10}$/.test(work) ? work : undefined;
}
