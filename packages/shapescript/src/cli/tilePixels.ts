import * as THREE from "three";

interface Evidence {
  occlusionSample?: { frontId: string; x: number; y: number };
  pixels: number;
  boundsPx: [number, number, number, number] | null;
  visibility: "visible" | "occluded" | "inconclusive";
}

// A depth-tested ID pass and at most one peel, independent of tile count.
// The colour capture has already happened. Use a separate target so the
// canvas is never replaced with the probe.
export function tilePixels(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  roots: ReadonlyMap<string, THREE.Object3D>,
) {
  const result = new Map<string, Evidence>();
  const { width, height } = renderer.domElement;
  if (
    !roots.size ||
    !width ||
    !height ||
    width * height > 4096 ** 2 ||
    Math.max(width, height) > renderer.capabilities.maxTextureSize ||
    roots.size > 0xffffff
  )
    return result;
  const entries: { name: string; root: THREE.Object3D; sample: Evidence }[] =
    [];
  const target = new THREE.WebGLRenderTarget(width, height);
  const buffer = new Uint8Array(width * height * 4);
  const oldTarget = renderer.getRenderTarget(),
    background = scene.background;
  const saved = new Map<THREE.Mesh, THREE.Mesh["material"]>();
  const materials: THREE.MeshBasicMaterial[] = [];
  const hidden: THREE.Object3D[] = [];
  // A compact ID per pixel avoids retaining another RGBA target for the peel.
  const owners =
    roots.size <= 255
      ? new Uint8Array(width * height)
      : roots.size <= 65535
        ? new Uint16Array(width * height)
        : new Uint32Array(width * height);
  const read = (peel: boolean) => {
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, buffer);
    for (let i = 0; i < buffer.length; i += 4) {
      const code =
        ((buffer[i] as number) << 16) |
        ((buffer[i + 1] as number) << 8) |
        (buffer[i + 2] as number);
      if (!code) continue;
      const s = entries[code - 1]?.sample;
      if (!s) continue;
      if (peel) {
        if (!s.pixels && !s.occlusionSample) {
          const front = entries[Number(owners[i / 4]) - 1];
          if (front) {
            s.visibility = "occluded";
            s.occlusionSample = {
              frontId: front.name,
              x: (i / 4) % width,
              y: height - 1 - Math.floor(i / 4 / width),
            };
          }
        }
        continue;
      }
      owners[i / 4] = code;
      const x = (i / 4) % width,
        y = height - 1 - Math.floor(i / 4 / width);
      s.pixels++;
      s.visibility = "visible";
      const b = s.boundsPx;
      if (!b) s.boundsPx = [x, y, x, y];
      else {
        b[0] = Math.min(b[0], x);
        b[1] = Math.min(b[1], y);
        b[2] = Math.max(b[2], x);
        b[3] = Math.max(b[3], y);
      }
    }
  };
  try {
    for (const [name, root] of roots) {
      const sample: Evidence = {
        pixels: 0,
        boundsPx: null,
        visibility: "inconclusive",
      };
      result.set(name, sample);
      const id = entries.push({ name, root, sample });
      const sides = new Map<THREE.Side, THREE.MeshBasicMaterial>();
      const flat = (m: THREE.Material) => {
        if (!m.visible) return m;
        let ink = sides.get(m.side);
        if (!ink) {
          ink = new THREE.MeshBasicMaterial({
            side: m.side,
            toneMapped: false,
          });
          // Instance colours must not multiply the encoded ID.
          ink.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              "#include <color_fragment>",
              "",
            );
          };
          ink.color.setRGB(
            (id >> 16) / 255,
            ((id >> 8) & 255) / 255,
            (id & 255) / 255,
          );
          sides.set(m.side, ink);
          materials.push(ink);
        }
        return ink;
      };
      root.traverseVisible((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.material) return;
        saved.set(mesh, mesh.material);
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(flat)
          : flat(mesh.material);
      });
    }
    scene.background = new THREE.Color(0);
    renderer.setRenderTarget(target);
    read(false);
    for (const { root, sample } of entries)
      if (sample.pixels) {
        hidden.push(root);
        root.visible = false;
      }
    if (hidden.length && hidden.length < entries.length) read(true);
  } finally {
    for (const root of hidden) root.visible = true;
    for (const [node, material] of saved) node.material = material;
    scene.background = background;
    renderer.setRenderTarget(oldTarget);
    target.dispose();
    for (const m of materials) m.dispose();
  }
  return result;
}
