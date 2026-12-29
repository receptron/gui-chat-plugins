import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  interactiveTileBudget,
  TileStream,
  type Tile,
} from "../src/display/tileStream";

function tile(id: string, z: number): Tile {
  return {
    id,
    bounds: [-1, -1, z - 2, 1, 1, z],
    levels: [
      {
        script: "cube",
        until: 10,
        textures: { "x.png": { file: "hi", width: 2, height: 2 } },
      },
      {
        script: "sphere",
        until: 30,
        textures: { "x.png": { file: "lo", width: 1, height: 1 } },
      },
    ],
  };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
describe("TileStream", () => {
  it("prioritizes nearer visible boxes, demotes for budget, orders ties by id and releases on camera change", async () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    const requests: string[] = [];
    let freed = 0;
    const stream = new TileStream(
      [
        tile("z", -6),
        tile("b", -5),
        tile("a", -5),
        tile("behind", 7),
        tile("beyond", -45),
      ],
      async (t, l) => {
        requests.push(t.id + l.script);
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(),
          new THREE.MeshBasicMaterial(),
        );
        m.geometry.addEventListener("dispose", () => freed++);
        return m;
      },
      { budget: 24, concurrency: 1 },
    );
    stream.update(camera);
    assert.equal(stream.stats().pending, 3);
    assert.equal(stream.stats().bytes, 16);
    await tick();
    assert.deepEqual(requests, ["acube", "bsphere", "zsphere"]);
    await stream.waitForVisible();
    assert.deepEqual({ ...stream.stats().levels }, { a: 0, b: 1, z: 1 });
    assert.equal(stream.stats().bytes, 24);
    camera.position.z = 5;
    stream.update(camera);
    await tick();
    assert.deepEqual({ ...stream.stats().levels }, { a: 1, b: 1, z: 1 });
    assert.equal(freed, 1);
    assert.deepEqual(stream.stats().omitted, []);
    camera.position.z = 100;
    stream.update(camera);
    assert.equal(freed, 4);
    assert.equal(stream.root.children.length, 0);
    assert.equal(stream.stats().bytes, 0);
    stream.dispose();
  });
  it("covers the view before upgrading nearby tiles or prefetching", async () => {
    const camera = new THREE.PerspectiveCamera();
    const future = camera.clone();
    future.position.z = 10;
    const stream = new TileStream(
      [tile("a", -5), tile("b", -6), tile("c", -7), tile("future", 6)],
      async () => new THREE.Group(),
      { budget: 20 },
    );
    stream.update(camera, future);
    await stream.waitForVisible();
    await tick();
    assert.deepEqual({ ...stream.stats().levels }, { a: 1, b: 1, c: 1 });
    assert.equal(stream.stats().prefetched, 1);
    assert.equal(stream.stats().bytes, 16);
    stream.dispose();
  });
  it("reserves a cheaper fine level only when eligible by distance", async () => {
    const a = tile("a", -5);
    a.levels[0] = { script: "cube", until: 10 };
    const stream = new TileStream(
      [a, tile("b", -6)],
      async () => new THREE.Group(),
      { budget: 4 },
    );
    const camera = new THREE.PerspectiveCamera();
    stream.update(camera);
    await stream.waitForVisible();
    assert.deepEqual({ ...stream.stats().levels }, { a: 0, b: 1 });
    camera.position.z = 6;
    stream.update(camera);
    await assert.rejects(
      stream.waitForVisible(),
      /budget excludes visible tiles: b/,
    );
    await tick();
    assert.deepEqual({ ...stream.stats().levels }, { a: 1 });
    stream.dispose();
  });
  it("reports omissions only when even the cheapest visible choices exceed budget", async () => {
    const stream = new TileStream(
      [tile("z", -6), tile("b", -5), tile("a", -5)],
      async () => new THREE.Group(),
      { budget: 8 },
    );
    stream.update(new THREE.PerspectiveCamera(), undefined, true);
    await assert.rejects(
      stream.waitForVisible(),
      /budget excludes visible tiles: z/,
    );
    await tick();
    assert.deepEqual(stream.stats().omitted, ["z"]);
    assert.deepEqual({ ...stream.stats().levels }, { a: 1, b: 1 });
    stream.dispose();
  });
  it("bounds concurrency even if canceled loads ignore abort, disposes stale results and handles immediate reentry", async () => {
    const camera = new THREE.PerspectiveCamera();
    const jobs: { signal: AbortSignal; finish: () => void }[] = [];
    let freed = 0;
    const stream = new TileStream(
      [tile("x", -5)],
      (_t, _l, signal) =>
        new Promise((resolve) =>
          jobs.push({
            signal,
            finish: () => {
              const m = new THREE.Mesh(
                new THREE.BoxGeometry(),
                new THREE.MeshBasicMaterial(),
              );
              m.material.addEventListener("dispose", () => freed++);
              resolve(m);
            },
          }),
        ),
      { concurrency: 1, budget: 16 },
    );
    stream.update(camera);
    camera.position.z = 6;
    stream.update(camera);
    assert.equal(jobs[0]?.signal.aborted, true);
    camera.position.z = 0;
    stream.update(camera);
    assert.equal(jobs.length, 1);
    jobs[0]?.finish();
    await tick();
    assert.equal(freed, 1);
    assert.equal(jobs.length, 2);
    assert.equal(stream.stats().bytes, 16);
    stream.dispose();
    jobs[1]?.finish();
    await tick();
    assert.equal(freed, 2);
    assert.equal(stream.stats().bytes, 0);
    assert.equal(stream.root.children.length, 0);
  });
  it("checks invalid descriptors and reports a failed level only once while selected", async () => {
    const camera = new THREE.PerspectiveCamera();
    let errors = 0;
    const load = async () => {
      throw Error("failed");
    };
    const bad = tile("bad", -5);
    assert.throws(() => new TileStream([bad, bad], load), /Duplicate/);
    assert.throws(
      () => new TileStream([bad], load, { budget: 512 * 1024 * 1024 + 1 }),
      /budget/,
    );
    assert.throws(
      () => new TileStream([{ ...bad, levels: bad.levels.reverse() }], load),
      /distances/,
    );
    const stream = new TileStream([tile("a", -6)], load, {
      onError: () => errors++,
    });
    stream.update(camera);
    await tick();
    stream.update(camera);
    await tick();
    assert.equal(errors, 1);
    assert.equal(stream.stats().pending, 0);
    assert.equal(stream.stats().bytes, 0);
    stream.dispose();
  });
});

describe("TileStream transitions", () => {
  function transitions(budget: number) {
    const camera = new THREE.PerspectiveCamera();
    const jobs: {
      signal: AbortSignal;
      finish: () => void;
      fail: () => void;
    }[] = [];
    const disposed: string[] = [];
    const frames: string[][] = [];
    const stream: TileStream = new TileStream(
      [tile("a", -5)],
      (_tile, level, signal) =>
        new Promise((resolve, reject) => {
          jobs.push({
            signal,
            fail: () => reject(Error("failed")),
            finish: () => {
              const m = new THREE.Mesh(new THREE.BoxGeometry());
              m.name = level.script;
              m.geometry.addEventListener("dispose", () =>
                disposed.push(m.name),
              );
              resolve(m);
            },
          });
        }),
      {
        budget,
        onChange: () => frames.push(stream.root.children.map((c) => c.name)),
      },
    );
    const move = (z: number) => {
      camera.position.z = z;
      stream.update(camera);
    };
    return { stream, move, jobs, disposed, frames };
  }
  it("swaps only on arrival and never displays stale replacements", async () => {
    const { stream, move, jobs, disposed, frames } = transitions(20);
    move(0);
    jobs[0]?.finish();
    await tick();
    move(6);
    assert.equal(stream.stats().levels.a, 0);
    assert.equal(stream.stats().bytes, 20);
    move(0);
    assert.equal(jobs[1]?.signal.aborted, true);
    jobs[1]?.finish();
    await tick();
    assert.equal(stream.stats().bytes, 16);
    assert.deepEqual(disposed, ["sphere"]);
    move(6);
    jobs[2]?.finish();
    await tick();
    assert.equal(stream.stats().levels.a, 1);
    assert.equal(stream.stats().bytes, 4);
    assert.deepEqual(disposed, ["sphere", "cube"]);
    assert.ok(frames.every((f) => f.length === 1));
    stream.dispose();
    assert.deepEqual(disposed, ["sphere", "cube", "sphere"]);
  });
  it("evicts first when a swap cannot fit", async () => {
    const { stream, move, jobs, disposed } = transitions(16);
    move(6);
    jobs[0]?.finish();
    await tick();
    move(0);
    assert.deepEqual(disposed, ["sphere"]);
    assert.equal(stream.stats().bytes, 16);
    assert.equal(stream.stats().loaded, 0);
    jobs[1]?.finish();
    await tick();
    assert.equal(stream.stats().levels.a, 0);
    stream.dispose();
  });
  it("releases a failed reservation, retaining the visible fallback only while needed", async () => {
    const { stream, move, jobs, disposed } = transitions(20);
    move(6);
    jobs[0]?.finish();
    await tick();
    move(0);
    jobs[1]?.fail();
    await tick();
    move(0);
    assert.equal(jobs.length, 2);
    assert.equal(stream.stats().levels.a, 1);
    assert.equal(stream.stats().bytes, 4);
    move(100);
    assert.equal(stream.stats().bytes, 0);
    assert.deepEqual(disposed, ["sphere"]);
    stream.dispose();
  });
});

describe("TileStream lookahead and exact frame readiness", () => {
  const cameraAt = (z: number) => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = z;
    return camera;
  };
  const load = async () => new THREE.Group();
  it("reserves coverage before priority upgrades and respects distance thresholds", async () => {
    const tiles = [tile("near", -5), { ...tile("tower", -8), priority: 100 }];
    for (const [budget, levels] of [
      [20, { near: 1, tower: 0 }],
      [16, { near: 1, tower: 1 }],
      [4, { tower: 1 }],
    ] as const) {
      const stream = new TileStream(tiles, load, { budget });
      stream.update(cameraAt(0));
      await tick();
      assert.deepEqual({ ...stream.stats().levels }, levels);
      assert.deepEqual(stream.stats().omitted, budget === 4 ? ["near"] : []);
      stream.update(cameraAt(4));
      await tick();
      assert.equal(stream.stats().levels.tower, 1);
      stream.dispose();
    }
  });
  it("balances distance against priority on camera moves and exact seeks", async () => {
    const tiles = [
      tile("local", -3),
      { ...tile("landmark", -5), priority: 50 },
    ];
    const stream = new TileStream(tiles, load, { budget: 20 });
    // 3 < 5/1.5, then 5 > 7/1.5. Both remain within near range.
    for (const [z, expected] of [
      [0, "local"],
      [2, "landmark"],
      [1, "local"],
      [0, "local"],
    ] as const) {
      stream.update(cameraAt(z), undefined, true);
      await stream.waitForVisible();
      assert.equal(stream.stats().levels[expected], 0);
      assert.equal(stream.stats().loaded, 2);
      assert.equal(stream.stats().bytes, 20);
    }
    stream.dispose();
  });
  it("rejects malformed priorities", () => {
    for (const priority of [-1, 101, 1.1, NaN, null, "10"])
      assert.throws(
        () => new TileStream([{ ...tile("x", -5), priority } as Tile], load),
        /priority/,
      );
  });
  it("uses asymmetric enter and exit distances, with exact seeks independent of history", async () => {
    const stream = new TileStream([tile("x", -5)], load, { hysteresis: 0.1 });
    for (const [z, index, exact] of [
      [0, 0, false],
      [5.5, 0, false],
      [6, 1, false],
      [4.5, 1, false],
      [4, 0, false],
      [5.1, 1, true],
      [4.8, 0, true],
    ] as const) {
      stream.update(cameraAt(z), undefined, exact);
      await stream.waitForVisible();
      assert.equal(stream.stats().levels.x, index);
    }
    stream.dispose();
  });
  it("disables mip generation before upload only when it restores coverage", async () => {
    const tiles = [tile("a", -4), tile("b", -5)];
    for (const t of tiles) t.levels.pop();
    for (const budget of [32, 40]) {
      const maps: THREE.Texture[] = [];
      const stream = new TileStream(
        tiles,
        async () => {
          const map = new THREE.Texture();
          maps.push(map);
          return new THREE.Mesh(
            new THREE.BoxGeometry(),
            new THREE.MeshStandardMaterial({ map }),
          );
        },
        { budget, mipmaps: "auto" },
      );
      stream.update(cameraAt(0));
      await stream.waitForVisible();
      assert.equal(maps.length, 2);
      assert.equal(stream.stats().bytes, budget);
      for (const map of maps) {
        assert.equal(map.generateMipmaps, budget === 40);
        assert.equal(
          map.minFilter,
          budget === 40 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
        );
      }
      stream.dispose();
    }
  });
  it("reserves odd and non-square mip chains and demotes before starting requests", async () => {
    const a = tile("x", -5);
    a.levels[0] = {
      until: 10,
      script: "cube",
      textures: {
        a: { file: "a", width: 7, height: 3 },
        b: { file: "b", width: 1, height: 4 },
      },
    };
    // 7×3 + 3×1 + 1×1, and 1×4 + 1×2 + 1×1
    for (const budget of [128, 127]) {
      const stream = new TileStream([a], load, { mipmaps: true, budget });
      stream.update(cameraAt(0));
      assert.equal(stream.stats().mipmapBytes, budget === 128 ? 28 : 0);
      await stream.waitForVisible();
      assert.equal(stream.stats().bytes, budget === 128 ? 128 : 4);
      stream.dispose();
    }
  });
  it("waits only for the visible frame and promotes a prefetched level without drawing it early", async () => {
    const jobs: (() => void)[] = [];
    const stream = new TileStream(
      [tile("x", -5)],
      async () =>
        new Promise((resolve) => jobs.push(() => resolve(new THREE.Group()))),
      { budget: 20 },
    );
    stream.update(cameraAt(0), cameraAt(7));
    assert.equal(jobs.length, 1);
    const ready = stream.waitForVisible();
    jobs[0]?.();
    await ready;
    assert.equal(jobs.length, 2);
    assert.equal(stream.stats().pending, 1);
    assert.equal(stream.stats().visiblePending, 0);
    const first = stream.root.children[0];
    jobs[1]?.();
    await tick();
    assert.equal(stream.stats().prefetched, 1);
    assert.equal(stream.root.children.length, 1);
    assert.equal(stream.root.children[0], first);
    stream.update(cameraAt(7));
    await stream.waitForVisible();
    assert.equal(stream.stats().hits, 1);
    assert.equal(stream.stats().requested, 2);
    assert.equal(stream.stats().bytes, 4);
    assert.equal(stream.stats().levels.x, 1);
    assert.notEqual(stream.root.children[0], first);
    stream.dispose();
  });
  it("evicts retained and speculative levels before sacrificing the current view", async () => {
    const stream = new TileStream([tile("x", -5)], load, {
      budget: 16,
      retain: 1,
    });
    stream.update(cameraAt(6), cameraAt(0));
    await stream.waitForVisible();
    await tick();
    assert.equal(stream.stats().requested, 1);
    stream.update(cameraAt(100));
    assert.equal(stream.stats().retained, 1);
    assert.equal(stream.root.children.length, 0);
    stream.update(cameraAt(0));
    await stream.waitForVisible();
    assert.equal(stream.stats().evictions, 1);
    assert.equal(stream.stats().visibleBytes, 16);
    stream.update(cameraAt(100));
    stream.update(cameraAt(0));
    assert.equal(stream.stats().hits, 1);
    stream.dispose();
    assert.equal(stream.stats().bytes, 0);
  });
  it("rejects visible failures and pending waits on disposal", async () => {
    const stream = new TileStream([tile("x", -5)], async () => {
      throw Error("bad");
    });
    stream.update(cameraAt(0));
    await assert.rejects(stream.waitForVisible(), /visible tile x/);
    assert.equal(stream.stats().errors, 1);
    stream.update(cameraAt(100));
    await stream.waitForVisible();
    stream.update(cameraAt(0));
    const pending = stream.waitForVisible();
    stream.dispose();
    await assert.rejects(pending, /disposed/);
  });
});

it("bases interactive residency on the client, keeping film and headless defaults stable", () => {
  const mib = 1024 * 1024;
  for (const userAgent of ["Macintosh", "Windows NT", "X11", "CrOS"])
    assert.equal(interactiveTileBudget({ userAgent }), 256 * mib);
  for (const device of [
    { userAgent: "iPhone" },
    { userAgent: "Macintosh", maxTouchPoints: 5 },
    { userAgent: "Android X11" },
    { userAgent: "X11", deviceMemory: 4 },
    { userAgent: "Windows NT", userAgentData: { mobile: true } },
    { userAgent: "unknown" },
  ])
    assert.equal(interactiveTileBudget(device), 128 * mib);
  const load = async () => new THREE.Group();
  assert.equal(new TileStream([], load).stats().budget, 128 * mib);
  assert.equal(
    new TileStream([], load, { budget: 512 * mib }).stats().budget,
    512 * mib,
  );
});

it("retains the same visible blocks and upgrades more facades on desktop", async () => {
  const tiles = Array.from({ length: 12 }, (_, i) => {
    const t = tile(String(i), -5);
    assert.ok(t.levels[0]);
    t.levels[0].textures = {
      "x.png": { file: "hi", width: 2048, height: 1536 },
    };
    return t;
  });
  for (const [userAgent, expected] of [
    ["iPhone", 10],
    ["Windows NT", 12],
  ] as const) {
    const budget = interactiveTileBudget({ userAgent });
    const stream = new TileStream(tiles, async () => new THREE.Group(), {
      budget,
    });
    stream.update(new THREE.PerspectiveCamera());
    await stream.waitForVisible();
    const stats = stream.stats();
    assert.equal(stats.loaded, 12);
    assert.equal(
      Object.values(stats.levels).filter((x) => x === 0).length,
      expected,
    );
    assert.ok(stats.bytes <= budget);
    stream.dispose();
  }
});

it("diagnoses distance, frustum, budget, incomplete loads and resident LOD without new requests", async () => {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const stream = new TileStream(
    [
      tile("near", -3),
      tile("next", -4),
      tile("omitted", -5),
      tile("behind", 8),
      tile("far", -55),
    ],
    async (t) => {
      if (t.id === "near") throw Error("failed");
      return new THREE.Group();
    },
    { budget: 8, concurrency: 1 },
  );
  stream.update(camera);
  const before = stream.stats();
  assert.deepEqual(
    stream.diagnostics().map((t) => t.state),
    ["loading", "queued", "over-budget", "outside-frustum", "distance-cutoff"],
  );
  assert.deepEqual(stream.stats(), before);
  await Promise.all([
    stream.waitForSnapshot(),
    assert.rejects(stream.waitForVisible()),
  ]);
  const entries = stream.diagnostics();
  assert.equal(entries[0]?.state, "failed");
  assert.deepEqual(entries[1], {
    id: "next",
    state: "resident",
    distanceLevel: 0,
    targetLevel: 1,
    displayedLevel: 1,
    displayedBytes: 4,
    reducedForBudget: true,
  });
  stream.dispose();
  await assert.rejects(stream.waitForSnapshot(), /disposed/);
});
