import * as THREE from "three";
import { disposeObject3D } from "../shapescript/dispose";
import { MAX_TEXTURE_BYTES, MAX_TEXTURE_SIZE } from "../shapescript/textures";

// The host selects residency. A downloaded manifest cannot raise this limit.
export function interactiveTileBudget(device: {
  userAgent: string;
  maxTouchPoints?: number;
  deviceMemory?: number;
  userAgentData?: { mobile: boolean };
}) {
  const ua = device.userAgent;
  if (
    device.userAgentData?.mobile ||
    /Android|Mobile|iPhone|iPod|iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && (device.maxTouchPoints ?? 0) > 1) ||
    !/Windows NT|Macintosh|X11|CrOS/i.test(ua) ||
    (device.deviceMemory !== undefined && !(device.deviceMemory > 4))
  )
    return MAX_TEXTURE_BYTES;
  return 256 * 1024 * 1024;
}

export type TileLevel = {
  /** Exclusive world-distance threshold. Only the last level can omit it. */
  until?: number;
  script: string;
  textures?: Record<string, { file: string; width: number; height: number }>;
  geometry?: Record<string, string>;
};
export type Tile = {
  id: string;
  /** Discount distance for budget allocation by up to a factor of two. */
  priority?: number;
  /** World axis-aligned box, min XYZ then max XYZ. */
  bounds: [number, number, number, number, number, number];
  levels: TileLevel[];
};
type Options = {
  budget?: number;
  concurrency?: number;
  /** Fraction of a distance boundary to hold the preceding level. */
  hysteresis?: number;
  /** Include the full mip chain in every RGBA reservation. */
  mipmaps?: boolean | "auto";
  /** Maximum recently hidden levels to retain beyond the prefetch set. */
  retain?: number;
  onChange?: () => void;
  onError?: (id: string, error: unknown) => void;
};
type Level = {
  tile: Tile;
  level: TileLevel;
  index: number;
  bytes: number;
  mipmapBytes: number;
};

export function tilePriority({ id, priority = 0 }: Tile) {
  if (!Number.isInteger(priority) || priority < 0 || priority > 100)
    throw Error("Tile priority must be an integer from 0 to 100: " + id);
  return priority;
}

function describe(tile: Tile, mipmaps: boolean) {
  const { id, levels, bounds } = tile;
  const box = new THREE.Box3(
    new THREE.Vector3().fromArray(bounds),
    new THREE.Vector3().fromArray(bounds, 3),
  );
  if (
    !id ||
    typeof id !== "string" ||
    bounds.length !== 6 ||
    !bounds.every(Number.isFinite) ||
    box.isEmpty() ||
    !levels.length
  )
    throw Error("Invalid tile id, bounds or levels: " + id);
  let start = 0;
  const choices = levels.map((level, index) => {
    const { until } = level;
    if (
      until === undefined
        ? index !== levels.length - 1
        : !Number.isFinite(until) || until <= start
    )
      throw Error("Tile distances must be positive and increasing: " + id);
    start = until ?? Infinity;
    let bytes = 0,
      mipmapBytes = 0;
    for (const { width, height } of Object.values(level.textures ?? {})) {
      if (
        ![width, height].every(
          (n) => Number.isInteger(n) && n > 0 && n <= MAX_TEXTURE_SIZE,
        )
      )
        throw Error("Invalid texture dimensions in tile " + id);
      bytes += 4 * width * height;
      if (mipmaps) {
        let w = width,
          h = height;
        while (w > 1 || h > 1) {
          w = Math.max(1, Math.floor(w / 2));
          h = Math.max(1, Math.floor(h / 2));
          mipmapBytes += 4 * w * h;
        }
      }
    }
    return { tile, level, index, bytes: bytes + mipmapBytes, mipmapBytes };
  });
  return { tile, id, box, choices, priority: tilePriority(tile) };
}

/** Call update after moving the camera. A loader hands over an independently
 * owned subtree per request, including on a late success after cancellation.
 * A rejected load owns its own cleanup. Byte reservations count decoded RGBA. */
export class TileStream {
  readonly root = new THREE.Group();
  private readonly baseOnly: boolean;
  private readonly entries: ReturnType<typeof describe>[];
  private readonly budget: number;
  private readonly limit: number;
  private readonly loaded = new Map<Level, THREE.Object3D>();
  private readonly displayed = new Map<Tile, Level>();
  private readonly active = new Map<Level, AbortController>();
  private readonly failed = new Map<Level, unknown>();
  private readonly cache = new Map<Level, THREE.Object3D>();
  private future = new Set<Level>();
  private previous = new Map<Tile, number>();
  private waiters = new Set<{
    diagnostic: boolean;
    resolve: () => void;
    reject: (error: unknown) => void;
  }>();
  private omitted: string[] = [];
  private requested = 0;
  private hits = 0;
  private evictions = 0;
  private readonly retain: number;
  private readonly hysteresis: number;
  private wanted = new Set<Level>();
  private queue: Level[] = [];
  private bytes = 0;
  private disposed = false;
  constructor(
    tiles: Tile[],
    private readonly load: (
      tile: Tile,
      level: TileLevel,
      signal: AbortSignal,
    ) => Promise<THREE.Object3D>,
    private readonly options: Options = {},
  ) {
    this.entries = tiles.map((tile) => describe(tile, !!options.mipmaps));
    this.retain = options.retain ?? 0;
    this.hysteresis = options.hysteresis ?? 0;
    if (!Number.isSafeInteger(this.retain) || this.retain < 0)
      throw Error("Invalid tile retention");
    if (!(this.hysteresis >= 0 && this.hysteresis < 1))
      throw Error("Invalid tile hysteresis");
    if (new Set(this.entries.map((e) => e.id)).size !== tiles.length)
      throw Error("Duplicate tile id");
    this.budget = options.budget ?? MAX_TEXTURE_BYTES;
    // Choose once, before texture upload. Switching on every camera movement
    // would invalidate already resident textures and their byte reservations.
    const minimum = (withMips: boolean) =>
      this.entries.reduce(
        (sum, { choices }) =>
          sum +
          choices.reduce(
            (best, c) =>
              Math.min(best, withMips ? c.bytes : c.bytes - c.mipmapBytes),
            Infinity,
          ),
        0,
      );
    this.baseOnly =
      options.mipmaps === "auto" &&
      minimum(true) > this.budget &&
      minimum(false) <= this.budget;
    if (this.baseOnly) {
      for (const { choices } of this.entries)
        for (const level of choices) {
          level.bytes -= level.mipmapBytes;
          level.mipmapBytes = 0;
        }
    }
    this.limit = options.concurrency ?? 3;
    if (
      !Number.isSafeInteger(this.budget) ||
      this.budget < 0 ||
      this.budget > 512 * 1024 * 1024
    )
      throw Error("Invalid tile texture budget");
    if (!Number.isSafeInteger(this.limit) || this.limit < 1)
      throw Error("Invalid tile concurrency");
  }
  private visible(camera: THREE.PerspectiveCamera) {
    camera.updateWorldMatrix(true, false);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
      camera.coordinateSystem,
    );
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const visible = this.entries
      .filter((e) => frustum.intersectsBox(e.box))
      .map((e) => {
        const distance = e.box.distanceToPoint(eye);
        // A landmark can outrank a moderately closer block, never one
        // twice as close. Actual distance still determines LOD eligibility.
        return {
          ...e,
          distance,
          rankDistance: distance / (1 + e.priority / 100),
        };
      });
    visible.sort(
      (a, b) =>
        a.rankDistance - b.rankDistance ||
        a.distance - b.distance ||
        b.priority - a.priority ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    return visible;
  }
  /** An exact seek discards camera history and makes a fresh LOD decision.
   * Future levels use spare capacity and never appear in the draw tree. */
  update(
    camera: THREE.PerspectiveCamera,
    future?: THREE.PerspectiveCamera,
    exact = false,
  ) {
    if (this.disposed) return;
    const next = new Set<Level>();
    const history = new Map<Tile, number>();
    this.omitted = [];
    const reserved: { eligible: Level[]; base: Level }[] = [];
    let left = this.budget;
    for (const { choices, distance } of this.visible(camera)) {
      const tile = choices[0]?.tile;
      if (!tile) continue;
      const last = exact ? undefined : this.previous.get(tile);
      // History follows distance, not load latency or budget demotions.
      // Retain choices.length for an explicit outer cutoff.
      const index = choices.findIndex((c) => {
        const factor =
          last === undefined
            ? 1
            : c.index < last
              ? 1 - this.hysteresis
              : 1 + this.hysteresis;
        const threshold = (c.level.until ?? Infinity) * factor;
        return factor < 1 ? distance <= threshold : distance < threshold;
      });
      history.set(tile, index < 0 ? choices.length : index);
      if (index < 0) continue;
      // Reserve coverage before spending anything on detail. The coarsest
      // level usually costs least, but manifests need not order texture sizes.
      const eligible = choices.slice(index);
      const base = eligible.reduce((a, b) => (a.bytes < b.bytes ? a : b));
      if (base.bytes <= left) {
        reserved.push({ eligible, base });
        left -= base.bytes;
      } else this.omitted.push(tile.id);
    }
    // Upgrade in weighted distance order. Only the final choices enter the queue.
    for (const { eligible, base } of reserved) {
      left += base.bytes;
      const choice = eligible.find((c) => c.bytes <= left) ?? base;
      next.add(choice);
      left -= choice.bytes;
    }
    this.previous = history;
    // A speculative failure gets a fresh attempt once actually visible.
    for (const key of next) if (!this.wanted.has(key)) this.failed.delete(key);
    this.wanted = next;
    this.future = new Set();
    if (future) {
      for (const { choices, distance } of this.visible(future)) {
        const choice = choices.find(
          (c) =>
            distance < (c.level.until ?? Infinity) &&
            (next.has(c) || c.bytes <= left),
        );
        if (choice && !next.has(choice)) {
          this.future.add(choice);
          left -= choice.bytes;
        }
      }
    }
    for (const level of this.failed.keys())
      if (!next.has(level) && !this.future.has(level))
        this.failed.delete(level);
    const selected = new Set(Array.from(next, (l) => l.tile));
    let changed = false;
    for (const [level, object] of this.loaded) {
      if (!selected.has(level.tile)) {
        this.release(level, object, true);
        changed = true;
      }
    }
    for (const key of next) {
      const object = this.cache.get(key);
      if (object) {
        this.cache.delete(key);
        this.hits++;
        this.show(key, object);
        changed = true;
      }
    }
    this.trimCache();
    const missing = Array.from(next).some(
      (l) => !this.loaded.has(l) && !this.failed.has(l),
    );
    for (const [key, controller] of this.active)
      if (!next.has(key) && (missing || !this.future.has(key)))
        controller.abort();
    const before = this.loaded.size;
    this.enqueue();
    this.pump();
    this.notify();
    if (changed || before !== this.loaded.size) this.options.onChange?.();
  }
  private show(key: Level, object: THREE.Object3D) {
    this.dropDisplayed(key.tile, true);
    this.loaded.set(key, object);
    this.displayed.set(key.tile, key);
    this.root.add(object);
  }
  private release(level: Level, object: THREE.Object3D, keep = false) {
    this.loaded.delete(level);
    this.displayed.delete(level.tile);
    object.removeFromParent();
    if (keep && (this.retain || this.future.has(level)))
      this.cache.set(level, object);
    else {
      this.bytes -= level.bytes;
      disposeObject3D(object);
    }
  }
  private evict(key: Level, object: THREE.Object3D) {
    this.evictions++;
    this.cache.delete(key);
    this.bytes -= key.bytes;
    disposeObject3D(object);
  }
  private trimCache() {
    let retained = 0;
    for (const key of this.cache.keys()) if (!this.future.has(key)) retained++;
    for (const [key, obj] of this.cache) {
      if (retained <= this.retain) break;
      if (!this.future.has(key)) {
        this.evict(key, obj);
        retained--;
      }
    }
  }
  /** Wait for the current view only, following the latest camera update. */
  waitForVisible(): Promise<void> {
    return this.wait(false);
  }
  /** Diagnostic capture tolerates omissions and failed requests, but waits for
   * all other visible tiles. Movies still require a complete frame. */
  waitForSnapshot(): Promise<void> {
    return this.wait(true);
  }
  private wait(diagnostic: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      this.waiters.add({ diagnostic, resolve, reject });
      this.notify();
    });
  }
  private notify() {
    if (!this.waiters.size) return;
    let failure = this.disposed ? Error("Tile stream disposed") : undefined;
    if (!failure && this.omitted.length)
      failure = Error(
        "Texture budget excludes visible tiles: " + this.omitted.join(", "),
      );
    let pending = false;
    for (const key of this.wanted) {
      if (this.failed.has(key)) {
        failure = Error("Could not load visible tile " + key.tile.id, {
          cause: this.failed.get(key),
        });
        continue;
      }
      if (!this.loaded.has(key)) pending = true;
    }
    if (!failure && pending) return;
    for (const waiter of this.waiters) {
      if (waiter.diagnostic && !this.disposed && pending) continue;
      if (failure && (!waiter.diagnostic || this.disposed))
        waiter.reject(failure);
      else waiter.resolve();
      this.waiters.delete(waiter);
    }
  }
  private enqueue() {
    this.queue = [...this.wanted, ...this.future]
      .filter(
        (level) =>
          !this.loaded.has(level) &&
          !this.cache.has(level) &&
          !this.failed.has(level) &&
          !this.active.has(level),
      )
      .reverse();
  }
  private dropDisplayed(tile: Tile, keep = false) {
    const old = this.displayed.get(tile);
    if (old) {
      const object = this.loaded.get(old);
      if (object) this.release(old, object, keep);
    }
  }
  // Keep each replacement's predecessor visible through download and decode.
  // If an in-flight swap or abort will free space, wait for it first. Otherwise
  // reclaim only obsolete levels, largest weighted distance first.
  private makeRoom(key: Level) {
    const bytes = key.bytes;
    if (this.bytes + bytes <= this.budget) return true;
    for (const [k, obj] of this.cache) {
      if (!this.future.has(k)) this.evict(k, obj);
      if (this.bytes + bytes <= this.budget) return true;
    }
    // Speculative loads may never displace visible fallback geometry.
    if (!this.wanted.has(key)) return false;
    for (const [level, controller] of this.active) {
      if (controller.signal.aborted || this.displayed.get(level.tile)?.bytes)
        return false;
    }
    // Prefer a visible predecessor to speculative cache entries.
    for (const [k, obj] of this.cache) {
      this.evict(k, obj);
      if (this.bytes + bytes <= this.budget) return true;
    }
    for (const level of Array.from(this.wanted).reverse()) {
      const old = this.displayed.get(level.tile);
      if (old && old !== level && old.bytes) this.dropDisplayed(level.tile);
      if (this.bytes + bytes <= this.budget) return true;
    }
    return false;
  }
  private pumping = false;
  private pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.disposed && this.active.size < this.limit) {
        const level = this.queue.at(-1);
        if (!level) break;
        if (!this.wanted.has(level)) {
          if (this.cache.has(level) || this.loaded.has(level)) {
            this.queue.pop();
            continue;
          }
          if (
            this.failed.size &&
            Array.from(this.wanted).some((k) => this.failed.has(k))
          ) {
            this.queue.length = 0;
            break;
          }
          if (Array.from(this.active.keys()).some((k) => this.wanted.has(k)))
            break;
        }
        if (!this.makeRoom(level)) break;
        this.queue.pop();
        const controller = new AbortController();
        this.active.set(level, controller);
        this.bytes += level.bytes;
        this.requested++;
        void this.fetchLevel(level, controller.signal);
      }
    } finally {
      this.pumping = false;
    }
  }
  private async fetchLevel(key: Level, signal: AbortSignal) {
    // Hold the reservation until even an uncooperative loader settles.
    try {
      const object = await this.load(key.tile, key.level, signal);
      if (this.baseOnly && !signal.aborted) {
        object.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          for (const material of Array.isArray(node.material)
            ? node.material
            : [node.material]) {
            if (!material.map) continue;
            material.map.generateMipmaps = false;
            material.map.minFilter = THREE.LinearFilter;
          }
        });
      }
      if (signal.aborted) disposeObject3D(object);
      else if (this.wanted.has(key)) {
        this.show(key, object);
        this.trimCache();
      } else this.cache.set(key, object);
    } catch (error) {
      if (!signal.aborted) {
        this.failed.set(key, error);
        if (this.wanted.has(key)) this.options.onError?.(key.tile.id, error);
      }
    } finally {
      this.active.delete(key);
      if (!this.loaded.has(key) && !this.cache.has(key))
        this.bytes -= key.bytes;
      if (!this.disposed) {
        if (signal.aborted && (this.wanted.has(key) || this.future.has(key)))
          this.enqueue();
        this.pump();
        this.notify();
        this.options.onChange?.();
      }
    }
  }
  /** Borrowed for synchronous inspection only. Includes displayed fallbacks. */
  displayedRoots(): Map<string, THREE.Object3D> {
    return new Map(
      Array.from(this.loaded, ([level, object]) => [level.tile.id, object]),
    );
  }
  /** Read-only snapshot of the last selection. No loads or camera updates.
   * Report residency independently of selection (a fallback can be visible
   * during a failed or incomplete upgrade). */
  diagnostics() {
    const requested = new Map(
      Array.from(this.wanted, (k) => [k.tile, k] as const),
    );
    return this.entries.map(({ tile, id, choices }) => {
      const ideal = this.previous.get(tile);
      const target = requested.get(tile);
      const shown = this.displayed.get(tile);
      const state =
        ideal === undefined
          ? "outside-frustum"
          : ideal === choices.length
            ? "distance-cutoff"
            : !target
              ? "over-budget"
              : this.failed.has(target)
                ? "failed"
                : shown === target
                  ? "resident"
                  : this.active.has(target)
                    ? "loading"
                    : "queued";
      return {
        id,
        state,
        distanceLevel:
          ideal !== undefined && ideal < choices.length ? ideal : null,
        targetLevel: target?.index ?? null,
        displayedLevel: shown?.index ?? null,
        displayedBytes: shown?.bytes ?? 0,
        reducedForBudget: target !== undefined && target.index !== ideal,
      };
    });
  }
  stats() {
    const levels: Record<string, number> = Object.create(null);
    for (const k of this.loaded.keys()) levels[k.tile.id] = k.index;
    const pending = this.active.size + this.queue.length;
    let visiblePending = 0,
      errors = 0,
      visibleBytes = 0,
      prefetched = 0,
      mipmapBytes = 0;
    for (const k of this.wanted) {
      if (this.failed.has(k)) errors++;
      else if (!this.loaded.has(k)) visiblePending++;
    }
    for (const k of this.loaded.keys()) visibleBytes += k.bytes;
    for (const k of this.cache.keys()) if (this.future.has(k)) prefetched++;
    for (const keys of [
      this.loaded.keys(),
      this.active.keys(),
      this.cache.keys(),
    ])
      for (const k of keys) mipmapBytes += k.mipmapBytes;
    return {
      pending,
      loaded: this.loaded.size,
      budget: this.budget,
      bytes: this.bytes,
      levels,
      omitted: [...this.omitted],
      visiblePending,
      errors,
      visibleBytes,
      prefetched,
      retained: this.cache.size - prefetched,
      mipmapBytes,
      requested: this.requested,
      hits: this.hits,
      evictions: this.evictions,
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.wanted.clear();
    this.future.clear();
    this.previous.clear();
    this.notify();
    for (const [key, object] of this.cache) this.evict(key, object);
    this.queue = [];
    this.failed.clear();
    for (const ctrl of this.active.values()) ctrl.abort();
    for (const [level, object] of this.loaded) this.release(level, object);
    this.root.removeFromParent();
  }
}
