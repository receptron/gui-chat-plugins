import {
  decodePhysicsBake,
  MAX_GLB_BYTES,
  type ConversionOptions,
  loadGlb,
  loadTerrainZip,
} from "@gui-chat-plugin/shapescript";
import { Group } from "three";

export function isZip(bytes: Uint8Array) {
  return bytes[0] === 80 && bytes[1] === 75;
}

export async function loadModelAsset(
  bytes: Uint8Array,
  images = true,
): Promise<Map<string, Group>> {
  if (isPhysics(bytes)) {
    if (bytes.length > MAX_GLB_BYTES)
      throw Error("Physics upload exceeds 12 MB");
    const take = new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    const carrier = new Group();
    carrier.userData.physicsBake = take;
    return new Map([["scene.physics", carrier]]);
  }
  if (!isZip(bytes))
    return new Map([["model.glb", await loadGlb(bytes, images)]]);
  return new Map([["terrain.zip", loadTerrainZip(bytes)]]);
}

export function isPhysics(bytes: Uint8Array) {
  for (const b of bytes) {
    if (b !== 32 && b !== 10 && b !== 13 && b !== 9) return b === 123;
  }
  return false;
}

export function physicsOptions(
  models?: ReadonlyMap<string, Group>,
): Partial<ConversionOptions> {
  const take = models?.get("scene.physics")?.userData.physicsBake;
  return typeof take === "string"
    ? { physicsSolver: (scene) => decodePhysicsBake(scene, take) }
    : {};
}
