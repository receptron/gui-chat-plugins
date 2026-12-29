import * as T from "three";
import { impostorSources } from "./impostor";
import {
  applyImpostorBundle,
  bakeImpostorBundle,
  fingerprint,
} from "./impostorBundle";

// Browser-local only. Metadata lives separately so eviction never reads the
// atlas payloads. Concurrent tabs serialize modifications in one transaction.
const stores = ["used", "atlases"];
type Stamp = { key: string; bytes: number; time: number };

export function evictions(rows: Stamp[], next: Stamp) {
  let total = next.bytes;
  let count = 1;
  const remove: string[] = [];
  for (const row of rows.sort((a, b) => b.time - a.time)) {
    if (row.key === next.key) continue;
    if (total + row.bytes > 64 * 1024 * 1024 || count >= 128)
      remove.push(row.key);
    else {
      total += row.bytes;
      count++;
    }
  }
  return remove;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mulmo3d-impostor-v1", 1);
    request.onupgradeneeded = () => {
      for (const store of stores) request.result.createObjectStore(store);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function save(key: string, bytes: Uint8Array) {
  const db = await open();
  try {
    const tx = db.transaction(stores, "readwrite");
    const used = tx.objectStore("used"),
      data = tx.objectStore("atlases");
    const query = used.getAll();
    query.onsuccess = () => {
      const stamp = { key, bytes: bytes.length, time: Date.now() };
      for (const old of evictions(query.result, stamp)) {
        used.delete(old);
        data.delete(old);
      }
      data.put(bytes, key);
      used.put(stamp, key);
    };
  } finally {
    db.close();
  }
}

export interface AtlasStore {
  load: (keys: string[]) => Promise<unknown[]>;
  save: (key: string, bytes: Uint8Array) => Promise<void>;
}

const local: AtlasStore = {
  save,
  async load(keys) {
    const db = await open();
    try {
      const tx = db.transaction(stores, "readwrite");
      return await Promise.all(
        keys.map(
          (key) =>
            new Promise<unknown>((resolve, reject) => {
              const req = tx.objectStore("atlases").get(key);
              req.onerror = () => reject(req.error);
              req.onsuccess = () => {
                const bytes: unknown = req.result;
                if (bytes instanceof Uint8Array)
                  tx.objectStore("used").put(
                    { key, bytes: bytes.length, time: Date.now() },
                    key,
                  );
                resolve(bytes);
              };
            }),
        ),
      );
    } finally {
      db.close();
    }
  },
};

// Invoke before first display, after resolving pinned imports. A changed
// camera, placement, part alias or threshold can reuse the same pixels.
// Storage failure or a slow lookup must never block drawing.
export async function prepareImpostorCache(
  root: T.Object3D,
  store: AtlasStore = local,
): Promise<number> {
  const seen = new Set<T.Material>();
  const items: { node: T.Mesh; key: string }[] = [];
  root.traverse((node) => {
    if (
      !(node instanceof T.Mesh) ||
      Array.isArray(node.material) ||
      seen.has(node.material)
    )
      return;
    const entry = impostorSources.get(node.material);
    if (!entry || entry.embedded || entry.ready()) return;
    seen.add(node.material);
    const { source, center, radius, resolution, views } = entry;
    const key = [resolution, views, fingerprint(source, center, radius)].join(
      "/",
    );
    items.push({ node, key });
    entry.onBake = () => {
      // Off the first frame's shader compilation path.
      setTimeout(() => {
        void Promise.resolve()
          .then(() => store.save(key, bakeImpostorBundle(node)))
          .catch(() => {
            /* Private browsing or quota exceeded. */
          });
      }, 0);
    };
  });
  if (!items.length) return 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      store.load(items.map((item) => item.key)),
      new Promise<unknown[]>((resolve) => {
        timer = setTimeout(() => resolve([]), 100);
      }),
    ]);
    let hits = 0;
    for (const [index, { node }] of items.entries()) {
      const bytes = rows[index];
      if (Array.isArray(node.material)) continue;
      const entry = impostorSources.get(node.material);
      if (!(bytes instanceof Uint8Array) || !entry || entry.ready()) continue;
      try {
        applyImpostorBundle(node, bytes);
        delete entry.onBake;
        hits++;
      } catch {
        /* A stale or corrupt row will be replaced on first use. */
      }
    }
    return hits;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}
