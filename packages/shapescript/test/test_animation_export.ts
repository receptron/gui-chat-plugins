// A model's whole motion in a GLB and a USDZ: the one sampler both are
// written from (`samplePoseClip`), what it guards (times a file can tell
// apart, turns no player can take the wrong way, holds, joints inside
// joints), and that a file played back is the pose evaluator's own motion.
// Each file is read back here by what is already in the package: three's
// GLTFLoader and mixer for a GLB, and the archive's own text for a USDZ.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { FileOps } from "gui-chat-protocol";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { unzipSync, strFromU8 } from "three/examples/jsm/libs/fflate.module.js";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import {
  CLIP_TICK_RATES,
  MAX_CLIP_SAMPLES,
  MAX_CLIP_TICKS,
  animationOf,
  poseModel,
  samplePoseClip,
  type PoseClip,
  type PoseClipTrack,
} from "../src/shapescript/pose";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { sceneToUsdz, shapeScriptToUsdz } from "../src/export/usdz";
import { shapeScriptToStl } from "../src/export/stl";
import { USDZ_TIME_CODES_PER_SECOND } from "../src/export/clip";
import {
  EXPORT_USDZ_SCHEMA,
  executeExportShapeScriptUsdz,
} from "../src/export/tool";
import { samples } from "../src/core/samples";

/** The sample "Swinging Desk Lamp": three joints, each inside the last. */
const LAMP = samples.find((each) => each.name === "Keyframes")?.args
  .script as string;

const build = (script: string) => astToThreeJS(parseShapeScript(script));

/** Build `script`, read with it, and release it. */
function withModel<T>(script: string, read: (model: THREE.Group) => T): T {
  const model = build(script);
  try {
    return read(model);
  } finally {
    disposeObject3D(model);
  }
}

const clipOf = (script: string): PoseClip | undefined =>
  withModel(script, samplePoseClip);

/** A clip's tracks, a block before the blocks inside it: the order a file
 *  writes its nodes in. */
function inTreeOrder(clip: PoseClip): PoseClipTrack[] {
  const depth = (object: THREE.Object3D): number =>
    object.parent ? 1 + depth(object.parent) : 0;
  return [...clip.tracks].sort((a, b) => depth(a.target) - depth(b.target));
}

/** For each of a track's rotations after the first, its quaternion's dot
 *  with the one before: the cosine of half the turn between them, below 0
 *  when the two are on opposite sides. */
function stepsOf(track: PoseClipTrack): number[] {
  const turns = track.quaternion as number[];
  const at = (index: number) => new THREE.Quaternion().fromArray(turns, index);
  return track.times.slice(1).map((_time, index) => {
    return at(index * 4 + 4).dot(at(index * 4));
  });
}

const only = (clip: PoseClip | undefined): PoseClipTrack => {
  assert.ok(clip);
  assert.equal(clip.tracks.length, 1);
  return clip.tracks[0] as PoseClipTrack;
};

/** Every mesh's place in the world, in the tree's order. */
function placesOf(root: THREE.Object3D): number[][] {
  root.updateMatrixWorld(true);
  const places: number[][] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh)
      places.push(object.matrixWorld.toArray());
  });
  return places;
}

/** The furthest any number of one set of places is from the other's. */
function apart(a: number[][], b: number[][]): number {
  assert.equal(a.length, b.length);
  let most = 0;
  a.forEach((place, index) =>
    place.forEach((value, at) => {
      const other = (b[index] as number[])[at] as number;
      most = Math.max(most, Math.abs(value - other));
    }),
  );
  return most;
}

// ── Reading a GLB back ─────────────────────────────────────────────────────

interface GlbJson {
  nodes: { translation?: number[]; rotation?: number[]; matrix?: number[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  animations?: {
    name: string;
    channels: { sampler: number; target: { node: number; path: string } }[];
    samplers: { input: number; output: number; interpolation: string }[];
  }[];
}

function glbJson(bytes: Uint8Array): GlbJson {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(
    12,
    true,
  );
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
}

async function loadGlb(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  return new GLTFLoader().parseAsync(bytes.buffer, "");
}

/** A loaded GLB's one animation, to stand its scene at a time with: played
 *  once and kept at its end, so its last time is its last pose and not its
 *  first again. */
function playerOf(loaded: {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}): THREE.AnimationMixer {
  assert.equal(loaded.animations.length, 1);
  const mixer = new THREE.AnimationMixer(loaded.scene);
  const action = mixer.clipAction(loaded.animations[0] as THREE.AnimationClip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  return mixer;
}

// ── Reading a USDZ back ────────────────────────────────────────────────────

const usdaOf = (bytes: Uint8Array): string =>
  strFromU8(unzipSync(bytes)["model.usda"] as Uint8Array);

/** One prim's samples of one op: time codes and the numbers at each. */
interface UsdSamples {
  codes: number[];
  values: number[][];
}

/** Every `<op>.timeSamples` of a stage's text, in the order written. */
function usdSamples(usda: string, op: string): UsdSamples[] {
  const found: UsdSamples[] = [];
  const block = new RegExp(`xformOp:${op}\\.timeSamples = \\{([^}]*)\\}`, "g");
  for (const [, body] of usda.matchAll(block)) {
    const samples: UsdSamples = { codes: [], values: [] };
    for (const [, code, numbers] of (body as string).matchAll(
      /([-\d.e+]+): \(([^)]*)\)/g,
    )) {
      samples.codes.push(Number(code));
      samples.values.push((numbers as string).split(",").map(Number));
    }
    found.push(samples);
  }
  return found;
}

/** A sampled value at a time code: evenly between the two samples around it
 *  (the shorter turn for an orient, `w x y z`), as a USD stage reads one. */
function usdAt(samples: UsdSamples, code: number): number[] {
  const { codes, values } = samples;
  let next = codes.findIndex((each) => each >= code);
  if (next < 0) next = codes.length - 1;
  const before = Math.max(0, next - 1);
  const from = values[before] as number[];
  const to = values[next] as number[];
  const span = (codes[next] as number) - (codes[before] as number);
  const share = span > 0 ? (code - (codes[before] as number)) / span : 1;
  if (from.length !== 4)
    return from.map(
      (value, at) => value + ((to[at] as number) - value) * share,
    );
  const turn = (q: number[]) =>
    new THREE.Quaternion(q[1], q[2], q[3], q[0]).normalize();
  const q = turn(from).slerp(turn(to), share);
  return [q.w, q.x, q.y, q.z];
}

// ── The models ─────────────────────────────────────────────────────────────

const SLIDE = `animate {
    key 0 position 0 0 0
    key 2 position 4 0 0
    cube { size 1 }
}`;

const STILL = "cube {\n    size 1\n}";

/** Times in the lamp's four seconds: its keys, its ends, and times that are
 *  no sample's. */
const LAMP_TIMES = [0, 0.01, 0.5, 1, 1.2345, 2, 2.5, 3, 3.3333, 3.99, 4];

function memoryFiles(): FileOps & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    store,
    read: async (rel) => String(store.get(rel)),
    readBytes: async (rel) => store.get(rel) as Uint8Array,
    write: async (rel, content) => void store.set(rel, content),
    readDir: async () => [],
    stat: async () => ({ mtimeMs: 0, size: 0 }),
    exists: async (rel) => store.has(rel),
    unlink: async (rel) => void store.delete(rel),
  };
}

describe("the samples of a motion", () => {
  it("are none for a model that does not move", () => {
    assert.equal(clipOf(STILL), undefined);
    assert.equal(
      clipOf("animate {\n    key 0 position 1 0 0\n    cube\n}"),
      undefined,
    );
    // Keys after time 0 that all say the same move nothing either.
    assert.equal(
      clipOf(
        "animate {\n    key 0 position 1 0 0\n    key 2 position 1 0 0\n    cube\n}",
      ),
      undefined,
    );
  });

  it("are the keys alone where the motion between them is even", () => {
    const clip = clipOf(SLIDE);
    const track = only(clip);
    assert.equal(clip?.duration, 2);
    assert.equal(clip?.samples, 2);
    assert.deepEqual(track.times, [0, 2]);
    assert.deepEqual(track.position, [0, 0, 0, 4, 0, 0]);
    // What stays is not written.
    assert.equal(track.quaternion, undefined);
    assert.equal(track.scale, undefined);
  });

  it("leave the model standing as it stood, to the bit", () => {
    for (const time of [undefined, 0.7, 4]) {
      const model = build(LAMP);
      if (time !== undefined) poseModel(model, time);
      const before = placesOf(model);
      samplePoseClip(model);
      assert.deepEqual(placesOf(model), before);
      disposeObject3D(model);
    }
  });

  it("are the same each time", () => {
    assert.deepEqual(
      clipOf(LAMP)?.tracks.map(({ target: _target, ...rest }) => rest),
      clipOf(LAMP)?.tracks.map(({ target: _target, ...rest }) => rest),
    );
  });

  it("step through an eased motion, and through each key", () => {
    const track = only(
      clipOf(`animate {
    ease smooth
    key 0 position 0 0 0
    key 0.25 position 1 0 0
    key 2 position 4 0 0
    cube
}`),
    );
    // 60 a second between keys, and the key at 0.25 itself.
    assert.equal(track.times.length, 1 + 15 + 105);
    assert.ok(track.times.includes(0.25));
    const at = track.times.indexOf(0.25);
    assert.equal(track.position?.[at * 3], 1);
    // Between keys a sample is the pose at its own time.
    const share = (track.times[3] as number) / 0.25;
    assert.equal(track.position?.[9], share * share * (3 - 2 * share));
  });

  it("turn no further than a player can follow", () => {
    // Two whole turns between two keys: a player given the keys alone would
    // not turn at all.
    const track = only(
      clipOf(`animate {
    key 0 orientation 0
    key 2 orientation 4
    cube
}`),
    );
    assert.equal(track.times.length, 49);
    // 15° a step: the half-angle's cosine, and never the far side.
    for (const dot of stepsOf(track))
      assert.ok(Math.abs(dot - Math.cos(Math.PI / 24)) < 1e-12);
  });

  it("keep to one side of a turn read back from a frame", () => {
    // A block written after a `rotate` is placed by a matrix read back as a
    // rotation, which comes back on either side: two whole turns would be
    // written as a turn that doubles back on itself.
    const track = only(
      clipOf(`rotate 0.3 0.2 0.1
animate {
    key 0 orientation 0
    key 2 orientation 4
    cube
}`),
    );
    assert.equal(track.times.length, 49);
    for (const dot of stepsOf(track))
      assert.ok(Math.abs(dot - Math.cos(Math.PI / 24)) < 1e-9, `${dot}`);
  });

  it("jump where a `hold` jumps, over one tick", () => {
    const clip = clipOf(`animate {
    ease hold
    key 0 position 0 0 0
    key 1 position 2 0 0
    key 3 position 5 0 0
    cube
}`);
    const track = only(clip);
    const tick = 1 / (clip?.tickRate as number);
    assert.deepEqual(track.times, [0, 1 - tick, 1, 3 - tick, 3]);
    assert.deepEqual(
      track.times.map((_time, at) => track.position?.[at * 3]),
      [0, 0, 2, 2, 5],
    );
  });

  it("give each block its own times, and its place in its parent", () => {
    const clip = clipOf(`animate {
    key 0 position 0 0 0
    key 4 position 2 0 0
    translate 0 1 0
    animate {
        key 1 size 1
        key 2 size 3
        cube
    }
}`);
    assert.equal(clip?.tracks.length, 2);
    const [outer, inner] = inTreeOrder(clip as PoseClip) as [
      PoseClipTrack,
      PoseClipTrack,
    ];
    assert.deepEqual(outer.times, [0, 4]);
    // The inner block holds its first key until its time, its last after,
    // over the whole clip, and is written in its parent's space: where it
    // was written (0 1 0) never moves, though its parent does.
    assert.deepEqual(inner.times, [0, 1, 2, 4]);
    assert.deepEqual(inner.scale, [1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3, 3]);
    assert.equal(inner.position, undefined);
    assert.equal(inner.target.parent, outer.target);
  });

  it("keep every time apart in both files", () => {
    // The last ticks of the longest clip at each rate: as a GLB's 32-bit
    // seconds and as a USDZ's seven-digit time codes.
    for (const rate of CLIP_TICK_RATES) {
      let seconds = -1;
      let code = "";
      for (let tick = MAX_CLIP_TICKS - 50; tick <= MAX_CLIP_TICKS; tick++) {
        const written = Math.fround(tick / rate);
        assert.ok(written > seconds);
        seconds = written;
        const text = (written * USDZ_TIME_CODES_PER_SECOND).toPrecision(7);
        assert.notEqual(text, code);
        assert.equal(Number(text), (tick * USDZ_TIME_CODES_PER_SECOND) / rate);
        code = text;
      }
    }
  });

  it("write keys closer than a tick as one, the later", () => {
    const track = only(
      clipOf(`animate {
    key 0 position 0 0 0
    key 1 position 1 0 0
    key 1.0000001 position 9 0 0
    key 2 position 9 0 0
    cube
}`),
    );
    assert.deepEqual(track.times, [0, 1, 2]);
    assert.deepEqual(
      track.times.map((_time, at) => track.position?.[at * 3]),
      [0, 9, 9],
    );
  });

  it("take a slower tick for a long motion, and refuse one too long", () => {
    const long = (seconds: number) => `animate {
    key 0 position 0 0 0
    key ${seconds} position 1 0 0
    cube
}`;
    assert.equal(clipOf(long(6000))?.tickRate, 600);
    assert.equal(clipOf(long(60000))?.tickRate, 60);
    assert.throws(
      () => clipOf(long(70000)),
      /too long to write as an animation/,
    );
  });

  it("are bounded: fewer between keys, then refused", () => {
    // An eased hour asks for 216000 samples and is given what there is.
    const eased = clipOf(`animate {
    ease smooth
    key 0 position 0 0 0
    key 3600 position 1 0 0
    cube
}`);
    assert.ok(eased);
    assert.ok(eased.samples <= MAX_CLIP_SAMPLES);
    assert.ok(eased.samples > MAX_CLIP_SAMPLES - 2);
    // A turn that cannot be sampled within a third of a half-turn a step.
    assert.throws(
      () =>
        clipOf(`animate {
    key 0 orientation 0
    key 6000 orientation 30000
    cube
}`),
      /too much to write as an animation: it takes 90001 samples at least/,
    );
  });

  it("refuse a turn too fast for its ticks, and play a jump as one", () => {
    // 50 turns in a tenth of a second: 60 ticks cannot tell which way.
    assert.throws(
      () =>
        clipOf(`cube
animate {
    key 0 orientation 0
    key 0.1 orientation 100
    cube
}`),
      /turns too fast to write as an animation: the `animate` block at line 2 turns 50 times between 0 s and 0.1 s/,
    );
    // Half a turn between two keys a tick apart is a jump, and is written.
    const track = only(
      clipOf(`animate {
    key 0 orientation 0
    key 1 orientation 0
    key 1.001 orientation 1
    cube
}`),
    );
    assert.equal(track.times.length, 3);
  });
});

describe("a GLB with its motion", () => {
  it("is asked for: without `animation` the file is what it was", async () => {
    const plain = glbJson(await shapeScriptToGlb(LAMP));
    assert.equal(plain.animations, undefined);
    assert.equal(
      glbJson(await shapeScriptToGlb(LAMP, { animation: false })).animations,
      undefined,
    );
    assert.equal(
      glbJson(await shapeScriptToGlb(LAMP, { time: 1 })).animations,
      undefined,
    );
    // A model that does not move is still, asked or not.
    let told: unknown = "untold";
    const still = await shapeScriptToGlb(STILL, {
      animation: true,
      onClip: (clip) => {
        told = clip;
      },
    });
    assert.equal(told, undefined);
    assert.deepEqual(glbJson(still), glbJson(await shapeScriptToGlb(STILL)));
  });

  it("holds one animation over the moving nodes, each as its parts", async () => {
    let clip: PoseClip | undefined;
    const json = glbJson(
      await shapeScriptToGlb(LAMP, {
        animation: true,
        onClip: (sampled) => {
          clip = sampled;
        },
      }),
    );
    assert.equal(json.animations?.length, 1);
    const animation = json.animations?.[0];
    assert.equal(animation?.name, "motion");
    // Three joints, each turning and nothing else.
    assert.equal(clip?.tracks.length, 3);
    assert.deepEqual(
      animation?.channels.map((channel) => channel.target.path),
      ["rotation", "rotation", "rotation"],
    );
    assert.equal(
      new Set(animation?.channels.map((channel) => channel.target.node)).size,
      3,
    );
    for (const sampler of animation?.samplers ?? []) {
      assert.equal(sampler.interpolation, "LINEAR");
      const times = json.accessors[sampler.input];
      assert.deepEqual([times?.min, times?.max], [[0], [4]]);
    }
    // A node a channel moves has no matrix: glTF plays only parts.
    for (const channel of animation?.channels ?? [])
      assert.equal(json.nodes[channel.target.node]?.matrix, undefined);
  });

  it("plays back as the pose evaluator's own motion", async () => {
    const loaded = await loadGlb(
      await shapeScriptToGlb(LAMP, { animation: true }),
    );
    const { scene } = loaded;
    const mixer = playerOf(loaded);
    const model = build(LAMP);
    assert.equal(loaded.animations[0]?.duration, 4);
    assert.equal(animationOf(model)?.duration, 4);
    // Keys, times between samples, and times that are nobody's sample.
    for (const time of LAMP_TIMES) {
      mixer.setTime(time);
      poseModel(model, time);
      const gap = apart(placesOf(scene), placesOf(model));
      // The lamp is 2.6 high: a tenth of a millimetre on a lamp that size.
      assert.ok(gap < 1e-4, `apart by ${gap} at ${time}`);
    }
    disposeObject3D(model);
  });

  it("stands as `time` says, and plays the whole motion all the same", async () => {
    const first = await loadGlb(
      await shapeScriptToGlb(LAMP, { animation: true }),
    );
    const posed = await loadGlb(
      await shapeScriptToGlb(LAMP, { animation: true, time: 1.5 }),
    );
    const model = build(LAMP);
    assert.ok(apart(placesOf(first.scene), placesOf(model)) < 1e-6);
    poseModel(model, 1.5);
    assert.ok(apart(placesOf(posed.scene), placesOf(model)) < 1e-6);
    assert.deepEqual(posed.animations[0]?.toJSON().tracks.map(valuesOf), [
      ...(first.animations[0]?.toJSON().tracks.map(valuesOf) ?? []),
    ]);
    disposeObject3D(model);
  });

  it("plays holds, sizes, moves and joints in joints", async () => {
    const script = `animate {
    ease hold
    key 0 position 0 0 0
    key 1 position 0 2 0
    cube { size 0.5 }
    rotate 0.25
    translate 1 0 0
    scale 2
    animate {
        key 0 orientation 0 0 0 size 1
        key 2 orientation 1.5 0.5 0.25 size 1 2 3
        cube
        animate {
            ease smooth
            key 0.5 position 0 0 1
            key 1.5 position 0 3 1
            sphere
        }
    }
}`;
    const loaded = await loadGlb(
      await shapeScriptToGlb(script, { animation: true }),
    );
    const { scene } = loaded;
    const mixer = playerOf(loaded);
    const model = build(script);
    for (const time of [0, 0.3, 0.75, 0.99, 1, 1.01, 1.4, 1.9, 2]) {
      mixer.setTime(time);
      poseModel(model, time);
      const gap = apart(placesOf(scene), placesOf(model));
      assert.ok(gap < 2e-3, `apart by ${gap} at ${time}`);
    }
    disposeObject3D(model);
  });

  it("is written from a tree that is put back as it was", async () => {
    const model = build(LAMP);
    poseModel(model, 1);
    const before = placesOf(model);
    const clip = samplePoseClip(model) as PoseClip;
    const bytes = await sceneToGlb(model, { clip });
    assert.equal(glbJson(bytes).animations?.length, 1);
    assert.deepEqual(placesOf(model), before);
    disposeObject3D(model);
  });
});

/** A track's times and values, without the name a loader gave its node. */
const valuesOf = (track: { times: number[]; values: number[] }) => [
  track.times,
  track.values,
];

describe("a USDZ with its motion", () => {
  it("is asked for: without `animation` the file is what it was", async () => {
    const plain = usdaOf(await shapeScriptToUsdz(LAMP));
    assert.ok(!plain.includes("timeSamples"));
    assert.ok(!plain.includes("endTimeCode"));
    assert.ok(
      !usdaOf(await shapeScriptToUsdz(LAMP, { time: 1 })).includes(
        "timeSamples",
      ),
    );
    const still = usdaOf(await shapeScriptToUsdz(STILL, { animation: true }));
    assert.ok(!still.includes("timeSamples"));
    assert.ok(!still.includes("endTimeCode"));
  });

  it("says when its time starts and ends, and samples each joint", async () => {
    const usda = usdaOf(await shapeScriptToUsdz(LAMP, { animation: true }));
    assert.match(usda, /startTimeCode = 0\n/);
    assert.match(usda, /endTimeCode = 240\n/);
    assert.match(usda, /timeCodesPerSecond = 60\n/);
    const orients = usdSamples(usda, "orient");
    assert.equal(orients.length, 3);
    assert.equal(usdSamples(usda, "translate").length, 0);
    assert.equal(usdSamples(usda, "scale").length, 0);
    for (const { codes } of orients) {
      assert.equal(codes[0], 0);
      assert.equal(codes[codes.length - 1], 240);
      codes.forEach((code, at) => {
        if (at > 0) assert.ok(code > (codes[at - 1] as number));
        // A whole number of ticks: tenths of a time code.
        assert.equal(Math.round(code * 10), code * 10);
      });
    }
  });

  it("holds the samples the GLB holds", async () => {
    const usda = usdaOf(await shapeScriptToUsdz(LAMP, { animation: true }));
    const clip = clipOf(LAMP) as PoseClip;
    const orients = usdSamples(usda, "orient");
    inTreeOrder(clip).forEach((track, index) => {
      const written = orients[index] as UsdSamples;
      assert.equal(written.codes.length, track.times.length);
      track.times.forEach((time, at) => {
        assert.ok(
          Math.abs(
            (written.codes[at] as number) - time * USDZ_TIME_CODES_PER_SECOND,
          ) < 1e-9,
        );
        // A USD quaternion is written `w x y z`.
        const [w, x, y, z] = written.values[at] as number[];
        const turn = (track.quaternion as number[]).slice(at * 4, at * 4 + 4);
        [x, y, z, w].forEach((value, axis) =>
          assert.ok(
            Math.abs((value as number) - (turn[axis] as number)) < 1e-6,
          ),
        );
      });
    });
  });

  it("plays back as the pose evaluator's own motion", async () => {
    // The stage's text read as a USD stage reads it: each joint's orient at a
    // time code, evenly between the samples around it, set on the joints of
    // a model built here, against the same model posed at that time.
    const usda = usdaOf(await shapeScriptToUsdz(LAMP, { animation: true }));
    const orients = usdSamples(usda, "orient");
    const played = build(LAMP);
    const joints = inTreeOrder(samplePoseClip(played) as PoseClip).map(
      (track) => track.target,
    );
    const model = build(LAMP);
    for (const time of LAMP_TIMES) {
      joints.forEach((joint, index) => {
        const [w, x, y, z] = usdAt(
          orients[index] as UsdSamples,
          time * USDZ_TIME_CODES_PER_SECOND,
        ) as [number, number, number, number];
        joint.quaternion.set(x, y, z, w);
      });
      poseModel(model, time);
      const gap = apart(placesOf(played), placesOf(model));
      assert.ok(gap < 1e-4, `apart by ${gap} at ${time}`);
    }
    disposeObject3D(played);
    disposeObject3D(model);
  });

  it("moves the right prims of a model whose colours are split", async () => {
    // A mesh of two colours is split into two prims on the way to a USDZ,
    // which reorders its parent's children: the block after it still moves.
    const script = `mesh {
    polygon {
        color 1 0 0
        point 0 0
        point 1 0
        point 1 1
    }
    polygon {
        color 0 0 1
        point 0 0
        point 1 1
        point 0 1
    }
}
${SLIDE}`;
    const usda = usdaOf(await shapeScriptToUsdz(script, { animation: true }));
    const moves = usdSamples(usda, "translate");
    assert.equal(moves.length, 1);
    assert.deepEqual(moves[0]?.codes, [0, 120]);
    assert.deepEqual(moves[0]?.values, [
      [0, 0, 0],
      [4, 0, 0],
    ]);
    // The prim that moves holds one mesh, the cube; the two the coloured
    // mesh became are outside it.
    assert.equal(usda.split("prepend references").length - 1, 3);
    const line = usda
      .split("\n")
      .find((each) => each.includes("xformOp:translate.timeSamples")) as string;
    const pad = line.slice(0, line.search(/\S/) - 1);
    const prim = usda.slice(usda.indexOf(line)).split(`\n${pad}}`)[0] as string;
    assert.equal(prim.split("prepend references").length - 1, 1);
  });

  it("is written from a tree that is put back as it was", async () => {
    const model = build(LAMP);
    const before = placesOf(model);
    const clip = samplePoseClip(model) as PoseClip;
    const bytes = await sceneToUsdz(model, { clip });
    assert.equal(usdSamples(usdaOf(bytes), "orient").length, 3);
    assert.deepEqual(placesOf(model), before);
    disposeObject3D(model);
  });
});

describe("an STL", () => {
  it("holds no motion, whatever is asked", async () => {
    const options = { animation: true } as object;
    assert.deepEqual(
      await shapeScriptToStl(SLIDE, options),
      await shapeScriptToStl(SLIDE),
    );
  });
});

describe("exportShapeScriptUsdz with `animation`", () => {
  const run = async (args: Record<string, unknown>) => {
    const artifacts = memoryFiles();
    const result = await executeExportShapeScriptUsdz(
      { files: { artifacts } } as never,
      args,
    );
    const [bytes] = [...artifacts.store.values()] as [Uint8Array];
    return { result, usda: usdaOf(bytes) };
  };

  it("is in the schema, and optional", () => {
    assert.equal(EXPORT_USDZ_SCHEMA.properties.animation.type, "boolean");
    assert.deepEqual(EXPORT_USDZ_SCHEMA.required, []);
  });

  it("writes the motion and says what it wrote", async () => {
    const { result, usda } = await run({ script: LAMP, animation: true });
    assert.equal(usdSamples(usda, "orient").length, 3);
    assert.match(
      result.message,
      /\nThe file plays the whole motion: one animation of 4 s, 3 moving parts, \d+ samples\.$/,
    );
    assert.equal(result.animation?.duration, 4);
    assert.equal(result.animation?.parts, 3);
  });

  it("says so beside a `time`, and of a model that does not move", async () => {
    const posed = await run({ script: LAMP, animation: true, time: 1 });
    assert.match(
      posed.result.message,
      /\nPosed at 1 s of 4 s\.\nThe file plays/,
    );
    const still = await run({ script: STILL, animation: true });
    assert.match(still.result.message, /this model does not move/);
    assert.equal(still.result.animation, undefined);
    assert.ok(!still.usda.includes("timeSamples"));
  });

  it("is as it was without it, and refuses what is not a yes or a no", async () => {
    for (const args of [{ script: LAMP }, { script: LAMP, animation: false }]) {
      const { result, usda } = await run(args);
      assert.ok(!usda.includes("timeSamples"));
      assert.ok(!result.message.includes("\n"));
      assert.equal(result.animation, undefined);
    }
    await assert.rejects(
      run({ script: LAMP, animation: "yes" }),
      /`animation` must be true or false/,
    );
  });
});
