import { loadGlb, loadTerrainZip } from "@gui-chat-plugin/shapescript";
import type { Group } from "three";

export function isZip(bytes: Uint8Array) {
  return bytes[0] === 80 && bytes[1] === 75;
}

export async function loadModelAsset(
  bytes: Uint8Array,
  images = true,
): Promise<Map<string, Group>> {
  if (!isZip(bytes))
    return new Map([["model.glb", await loadGlb(bytes, images)]]);
  return new Map([["terrain.zip", loadTerrainZip(bytes)]]);
}
