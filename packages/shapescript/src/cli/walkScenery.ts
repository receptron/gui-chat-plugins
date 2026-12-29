import * as T from "three";
import type { World } from "./walk";

// Navigation and the minimap own the full grid. Only nearby tiles allocate
// instance buffers. Each release closure owns one tile or one building.
export function walkScenery(
  w: World,
  scene: T.Scene,
  point: (i: number) => T.Vector3,
) {
  const regions: Region[] = [];
  const rows = w.cells.length / w.w;
  const whole = Math.max(rows, w.w) * w.cell <= retain;
  const path = new Set(w.path);
  const hidden = new T.Matrix4().makeScale(0, 0, 0);
  const cut = new Set<string>();
  const roots = new Map<
    string,
    Array<{ batch: T.InstancedMesh; index: number; original: T.Matrix4 }>
  >();
  const box = new T.BoxGeometry(),
    cone = new T.ConeGeometry(1, 1, 7);
  const roof = new T.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4);
  const materials = new Map<number, T.MeshStandardMaterial>();
  function mesh(
    root: T.Object3D,
    c: number,
    h: number,
    width: number,
    base: number,
    taper = false,
  ) {
    const material =
      materials.get(c) ??
      new T.MeshStandardMaterial({ color: c, flatShading: true });
    materials.set(c, material);
    const m = new T.Mesh(taper ? cone : box, material);
    m.position.y = base + h / 2;
    m.scale.set(width, h, width);
    root.add(m);
    return m;
  }
  const baseHeight = Math.min(...w.y);
  const covered = new Set(w.blocks?.covered);
  const glass = new Map<number, T.CanvasTexture>();
  for (const b of w.blocks?.buildings ?? []) {
    regions.push({
      left: b.x - b.width / 2,
      right: b.x + b.width / 2,
      top: b.z - b.depth / 2,
      bottom: b.z + b.depth / 2,
      load() {
        const style = Math.abs(Math.floor(b.x * 7 + b.z * 11 + b.height)) % 5;
        let map = glass.get(style);
        if (!map) {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 128;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw Error("Canvas unavailable");
          ctx.fillStyle = "#e4e3e0";
          ctx.fillRect(0, 0, 128, 128);
          const margin = style * 3 + 2;
          const gradient = ctx.createLinearGradient(0, 14, 0, 105);
          gradient.addColorStop(0, "#253345");
          gradient.addColorStop(1, "#97c0d5");
          ctx.fillStyle = gradient;
          ctx.fillRect(
            margin,
            12 + style * 3,
            128 - margin * 2,
            87 - style * 4,
          );
          ctx.fillStyle = "#526373";
          ctx.fillRect(0, 121, 128, 7);
          if (style % 2) ctx.fillRect(62, 12, 4, 86);
          map = new T.CanvasTexture(canvas);
          map.colorSpace = T.SRGBColorSpace;
          map.wrapS = map.wrapT = T.RepeatWrapping;
          glass.set(style, map);
        }
        const geom = new T.BoxGeometry(b.width, b.height, b.depth);
        const uv = geom.getAttribute("uv");
        for (let i = 0; i < uv.count; i++) {
          const face = Math.floor(i / 4);
          const cols = Math.max(
            1,
            Math.round((face < 2 ? b.depth : b.width) / (2 + style * 0.48)),
          );
          if (face === 2 || face === 3) uv.setXY(i, 0.5, 0.1);
          else uv.setXY(i, uv.getX(i) * cols, uv.getY(i) * b.floors);
        }
        const block = new T.Mesh(
          geom,
          new T.MeshStandardMaterial({ color: b.color, map }),
        );
        block.position.set(b.x, b.base + b.height / 2, b.z);
        block.castShadow = block.receiveShadow = true;
        scene.add(block);
        return () => {
          scene.remove(block);
          geom.dispose();
          block.material.dispose();
        };
      },
    });
  }

  const size = whole ? Math.max(rows, w.w) : 12;
  for (let z = 0; z < rows; z += size)
    for (let x = 0; x < w.w; x += size) {
      const endX = Math.min(w.w, x + size),
        endZ = Math.min(rows, z + size);
      regions.push({
        left: (x - 0.5) * w.cell,
        right: (endX - 0.5) * w.cell,
        top: (z - 0.5) * w.cell,
        bottom: (endZ - 0.5) * w.cell,
        load() {
          const tile = new T.Group();
          const owners = new Map<T.Object3D, string>();
          for (let r = z; r < endZ; r++)
            for (let col = x; col < endX; col++) {
              const i = r * w.w + col;
              const symbol = w.cells[i],
                g = new T.Group();
              g.position.copy(point(i));
              tile.add(g);
              const deck = w.decks?.[i];
              if (deck) {
                const bridge = new T.Group();
                bridge.position.y = deck.height - g.position.y;
                if (!deck.alongX) bridge.rotation.y = Math.PI / 2;
                g.add(bridge);
                mesh(bridge, 0xc29262, 0.2, w.cell, -0.2);
                for (const side of [-1, 1]) {
                  const rail = mesh(bridge, 0x63544a, 0.7, w.cell, 0);
                  rail.scale.z = 0.1;
                  rail.position.z = side * (w.cell / 2 - 0.05);
                }
              }
              const river = symbol === "~";
              const depth = g.position.y - baseHeight + 3;
              mesh(
                g,
                river
                  ? 0x37778c
                  : path.has(i)
                    ? 0xd1a771
                    : i % 3
                      ? 0x74985c
                      : 0x87a563,
                depth,
                w.cell,
                -depth - (river ? 0.45 : 0),
              );
              if (symbol === "X" && !covered.has(i)) {
                mesh(g, 0xe6c293, 3, w.cell * 0.84, 0);
                mesh(g, 0x944c35, 2, w.cell * 0.68, 3, true).geometry = roof;
                mesh(g, 0x6f5545, 1.6, 0.38, 3.35).position.x = w.cell * 0.23;
                for (let d = 0; d < 4; d++) {
                  const face = new T.Group();
                  face.rotation.y = (d * Math.PI) / 2;
                  g.add(face);
                  const door = mesh(face, 0x584036, 1.9, 0.85, 0);
                  door.scale.z = 0.07;
                  door.position.z = w.cell * 0.42;
                  for (const sign of [-1, 1]) {
                    const frame = mesh(face, 0x573d30, 0.94, 0.61, 0.92);
                    frame.position.x = sign * w.cell * 0.26;
                    frame.position.z = w.cell * 0.42;
                    frame.scale.z = 0.08;
                    const pane = mesh(face, 0xffcf80, 0.78, 0.46, 1);
                    pane.position.x = frame.position.x;
                    pane.position.z = frame.position.z + 0.04;
                    pane.scale.z = 0.035;
                  }
                }
              }
              if (symbol === "T") {
                const tower = new T.Group();
                g.add(tower);
                tower.position.x = w.cell * 0.35;
                mesh(tower, 0xffebc0, 8, 1.6, 0);
                mesh(tower, 0xffaa32, 1.6, 1.9, 8);
                mesh(tower, 0xaa4625, 2.8, 1.65, 9.6, true);
              }
              const id = w.trees[i];
              if (id) {
                const tree = new T.Group();
                g.add(tree);
                owners.set(tree, id);
                const h = 4 + ((i * 17) % 13) / 4;
                mesh(tree, 0x624535, h * 0.75, 0.32, 0);
                for (let k = 0; k < 3; k++)
                  mesh(
                    tree,
                    [0x214d40, 0x32654c, 0x4d8559][k] ?? 0,
                    h * 0.58,
                    w.cell * (0.42 - 0.075 * k),
                    h * (0.16 + 0.18 * k),
                    true,
                  );
              }
            }
          // Batch static geometry by shape and finish. Cutting hides only that tree's instances.
          tile.updateMatrixWorld(true);
          const batches = new Map<
            string,
            T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]
          >();
          tile.traverse((o) => {
            if (!(o instanceof T.Mesh)) return;
            const key = o.geometry.uuid + o.material.uuid;
            const list = batches.get(key) ?? [];
            list.push(o);
            batches.set(key, list);
          });

          const live: T.InstancedMesh[] = [];
          for (const list of batches.values()) {
            const first = list[0];
            if (!first) continue;
            const batch = new T.InstancedMesh(
              first.geometry,
              first.material,
              list.length,
            );
            batch.receiveShadow = true;
            batch.castShadow = true;
            list.forEach((m, index) => {
              batch.setMatrixAt(index, m.matrixWorld);
              const id = m.parent && owners.get(m.parent);
              if (!id) return;
              const records = roots.get(id) ?? [];
              records.push({ batch, index, original: m.matrixWorld });
              roots.set(id, records);
            });
            batch.computeBoundingSphere();
            scene.add(batch);
            live.push(batch);
          }

          const ids = Array.from(owners.values());
          return () => {
            for (const batch of live) {
              scene.remove(batch);
              batch.dispose();
            }
            for (const id of ids) {
              roots.delete(id);
              cut.delete(id);
            }
          };
        },
      });
    }
  const refresh = indexScenery(regions, w.w * w.cell, rows * w.cell);
  let last = -1;
  return (at: number, removed: ReadonlySet<string>) => {
    let changed = false;
    const cell = at % w.cells.length;
    if (cell !== last) {
      last = cell;
      const { x, z } = point(cell);
      changed = refresh(x, z);
    }
    for (const [id, instances] of roots) {
      const felled = removed.has(id);
      if (cut.has(id) === felled) continue;
      if (felled) cut.add(id);
      else cut.delete(id);
      for (const { batch, index, original } of instances) {
        batch.setMatrixAt(index, felled ? hidden : original);
        batch.instanceMatrix.needsUpdate = true;
      }
      changed = true;
    }
    return changed;
  };
}

interface Region {
  left: number;
  right: number;
  top: number;
  bottom: number;
  load: () => () => void;
}

// At 100 m fog covers 98.8%. Allow an extra cell ahead of the walker
// during interpolation, then keep a 20 m band to avoid reloading on turns.
const reach = 110;
const retain = 130;

export function indexScenery(regions: Region[], width: number, depth: number) {
  if (Math.max(width, depth) <= retain) {
    let loaded = false;
    return () => {
      if (loaded) return false;
      for (const region of regions) region.load();
      loaded = true;
      return true;
    };
  }

  // Each bucket lists candidates for every walker position inside it.
  // Clip expanded footprints to the grid even for kilometres-wide buildings.
  const cols = Math.ceil(width / reach),
    rows = Math.ceil(depth / reach);
  const buckets = Array.from({ length: cols * rows }, (): Region[] => []);
  for (const region of regions) {
    const west = Math.max(0, Math.floor((region.left - reach) / reach));
    const east = Math.min(cols - 1, Math.floor((region.right + reach) / reach));
    const north = Math.max(0, Math.floor((region.top - reach) / reach));
    const south = Math.min(
      rows - 1,
      Math.floor((region.bottom + reach) / reach),
    );
    for (let r = north; r <= south; r++)
      for (let c = west; c <= east; c++) buckets[r * cols + c]?.push(region);
  }
  const resident = new Map<Region, () => void>();
  return (x: number, z: number) => {
    const distance = (region: Region) =>
      Math.hypot(
        Math.max(region.left - x, 0, x - region.right),
        Math.max(region.top - z, 0, z - region.bottom),
      );
    let changed = false;
    for (const [region, release] of resident) {
      if (distance(region) <= retain) continue;
      release();
      resident.delete(region);
      changed = true;
    }
    const bucket = Math.floor(z / reach) * cols + Math.floor(x / reach);
    for (const region of buckets[bucket] ?? []) {
      if (resident.has(region) || distance(region) > reach) continue;
      resident.set(region, region.load());
      changed = true;
    }
    return changed;
  };
}
