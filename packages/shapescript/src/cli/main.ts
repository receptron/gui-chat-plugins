import { readBounded } from "./readBounded";
import { MAX_PLUME_BYTES, bindPlume } from "../display/plumeReplay";
import { rigidImport } from "./rigidImport";
import { evidencePage } from "./evidencePage";
import { tileDiff } from "./tileDiff";
import { readVertexCache, vertexPack } from "./vertexPack";
import { createVertexCache } from "./vertexCache";
import { unpackPhysics } from "./physicsChunks";
import { gpuReport } from "./gpuProfile";
import { profileReport } from "./profileReport";
import { physicsCacheCommand } from "./physicsCacheCommand";
import { createHash } from "node:crypto";
import { physicsPreview } from "./physicsPreview";
import { runWorld } from "./world";
// `mulmo3d`: Mulmo3DScript from a terminal. `check` and `audio` are the
// engine alone, in Node; `render`, `inspect` and `movie` draw in a headless
// Chromium (./frames, which needs puppeteer) and `movie` encodes with ffmpeg;
// `benchmark` times both; `storyboard`, `compare` and `analyze-motion` draw a
// few small frames of a motion to look it over (./sheet, ./motionReview, at
// the times of ./reviewTimes); `review` draws two scenes as a blind pair for
// a reviewer and `verdict` records the answer (./blind). Nothing is fetched but the parts a script imports
// by exact version (./parts), once each, and never with `--offline`; `search`
// and `fetch` ask that catalog by themselves. `doctor`, `setup`, `docs` and
// `examples` are not about one file: ./doctor and ./docs read their lines. A
// file is written only where a command was asked to write it, and never over
// one that is there.
//
// Built by scripts/build-cli.mjs into the one file dist/mulmo3d.mjs.

import { frameEvidence, suggestChecks } from "./frameEvidence";
import { runField } from "./field";
import { reframe } from "./reframe";
import { production } from "./production";
import { optimize } from "./optimize";
import { checkShot } from "./shotEvidence";
import { gi } from "./gi";
import { material } from "./material";
import { DEFAULT_BALL_DENSITY, waterProbe } from "./buoyancy";
import { bakeMotion } from "./bakeMotion";
import {
  bakeTimes,
  encodePhysicsBake,
  decodePhysicsBake,
  decodePhysicsWindow,
  MAX_BAKE_BYTES,
} from "../shapescript/physicsBake";
import type { RigidScene } from "../shapescript/rigid";
import { runBoundary } from "./boundary";
import { tileMovie } from "./tileMovie";
import { tilePage } from "./tiles";
import { spawn as spawnProcess } from "node:child_process";
import { constants, realpathSync, rmSync } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fontDirectoryLoader, type FontFaces } from "../render/fonts";
import { bakeImpostorBundle } from "../shapescript/impostorBundle";
import { disposeObject3D } from "../shapescript/dispose";
import { deflateRawSync } from "node:zlib";
import { bindGeometry, embedAtlasSource } from "../shapescript/parser";
import {
  geometryLiteral,
  MAX_GEOMETRY_BYTES,
} from "../shapescript/binaryGeometry";
import { stageCutTimes } from "../shapescript/stage";
import type { Survey } from "../shapescript/survey";
import { MAX_TEXTURE_BYTES, type TextureAssets } from "../shapescript/textures";
import { encodeWav, renderModelAudio } from "../sound/mix";
import {
  CliError,
  GROUPS,
  HELP,
  MOST_FRAMES,
  UsageError,
  checkReviewSize,
  isGroupCommand,
  parseArgs,
  type CliOptions,
} from "./args";
import { benchmarkScript, describeBenchmark } from "./benchmark";
import {
  PACKET_FILE,
  QUESTION,
  SHEET_FILES,
  auditionOrder,
  newSeed,
  orderOf,
  runVerdict,
  refinement,
  type PreviousChoice,
  sha256,
  type ReviewKey,
  type ReviewPacket,
} from "./blind";
import {
  ScriptError,
  buildScene,
  checkScript,
  describeCheck,
  describeFailure,
  sceneOf,
} from "./check";
import type { PageJob } from "./page";
import type { FrameViews } from "./frames";
import { clipSound, encodeMovie, type Spawn } from "./movie";
import { describeContinuity, describeRevision } from "./continuity";
import { reviewMotion } from "./motionReview";
import type { Inspection } from "./passData";
import {
  MOST_TERRAIN_BYTES,
  MOST_TEXTURE_BYTES,
  pngOf,
  isPartsCommand,
  linkImports,
  loadTerrain,
  runParts,
  type Fetch,
  type Linked,
  type TerrainLoader,
} from "./parts";
import { reviewTimes } from "./reviewTimes";
import { breakdownReport } from "./breakdown";
import { makeSheet } from "./sheet";
import { SESSION_HELP, serveSession, type OpenSession } from "./session";

/** `withFrames` of ./frames: a page that draws the script, for as long as
 *  `use` runs. `views` are a frame's passes and what is seen in it: a
 *  stand-in that draws pictures only hands none. */
export type WithFrames = (
  options: {
    meter?: boolean | "preview";
    profile?: boolean;
    onWebGPUProfile?: (sample: import("./gpuProfile").GpuSample) => void;
    trace?: number;
    evidence?: boolean;
    freezeEffects?: boolean;
    script: string;
    width: number;
    height: number;
    fonts?: FontFaces;
    texture?: PageJob["texture"];
    /** The survey a `terrain` block draws: a part's, or `--terrain`'s. */
    terrain?: Survey;
    glb?: { name: string; bytes: Uint8Array };
    vertexCache?: string;
    physicsWindow?: boolean;
    physicsBake?: string;
    volumeCache?: Uint8Array;
    impostors?: Uint8Array;
  },
  use: (
    draw: (time: number) => Promise<Uint8Array>,
    views?: FrameViews,
  ) => Promise<void>,
) => Promise<void>;

/** A group of commands that reads its own line, its command first, and
 *  answers the exit code. */
export type CommandGroup = (
  argv: string[],
  deps: Pick<CliDeps, "stdout" | "stderr" | "cwd">,
) => Promise<number>;

/** What a run touches besides the files it is asked for. */
export interface CliDeps {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Where relative paths are from. */
  cwd: string;
  frames: WithFrames;
  spawn: Spawn;
  /** `doctor` and `setup`. */
  doctor: CommandGroup;
  /** `docs` and `examples`. */
  docs: CommandGroup;
  /** What asks the parts catalog (./parts): nothing else is fetched. */
  fetch: Fetch;
  /** MULMO3D_CACHE_DIR, and where a user's cache directory is. */
  env: NodeJS.ProcessEnv;
  /** Reads a terrain ZIP, in place of the engine's `loadTerrainZip`. */
  terrain?: TerrainLoader;
  /** `render-server`: the browser it keeps (./session). */
  session: OpenSession;
  /** `render-server`: its requests, a line each. */
  lines: () => AsyncIterable<string>;
  /** A command run as a request of `render-server`. */
  request?: {
    /** The script, where the request carried it: no file is read for it. */
    source?: string;
    /** Whether the model of this job is the one the browser has built: it
     *  is not built in Node first, to say where it fails. */
    held?: (job: Parameters<WithFrames>[0]) => boolean;
    /** Told a failure as it was thrown, before it is said in words. */
    failed?: (error: unknown) => void;
    /** Told a file `render` wrote that it does not name on its output (the
     *  record beside a frame of `--evidence`), as it would be shown. */
    wrote?: (shown: string) => void;
  };
}

const BROWSER_HINT =
  "render, movie, inspect, breakdown, storyboard, compare, analyze-motion and review need Puppeteer 25 and a browser: run mulmo3d setup --install";

// Loaded when a frame is first asked for: `check` and `audio` never reach it.
const browserFrames: WithFrames = async (options, use) => {
  const { withFrames } = await import("./frames");
  return withFrames(options, use);
};

const browserSession: OpenSession = async (options) =>
  (await import("./frames")).openSession(options);

/** The lines of this process's input. Once no more are asked for, the input
 *  is let go of: one still open (a pipe nobody has closed) would otherwise
 *  keep the process from ending. */
async function* stdinLines(): AsyncGenerator<string> {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    yield* lines;
  } finally {
    lines.close();
    process.stdin.destroy();
  }
}

// Each loaded when one of its commands is run.
const doctorGroup: CommandGroup = async (argv, deps) =>
  (await import("./doctor")).runDoctor(argv, deps);
const docsGroup: CommandGroup = async (argv, deps) =>
  (await import("./docs")).runDocs(argv, deps);

const codeOf = (error: unknown): unknown =>
  (error as { code?: unknown } | null | undefined)?.code;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A failure in words: what to install, where it is puppeteer missing. */
const saidOf = (error: unknown): string =>
  codeOf(error) === "ERR_MODULE_NOT_FOUND" && /puppeteer/.test(messageOf(error))
    ? BROWSER_HINT
    : messageOf(error);

const exists = (file: string): Promise<boolean> =>
  lstat(file).then(
    () => true,
    () => false,
  );

async function refuseExisting(file: string, shown: string): Promise<void> {
  if (await exists(file))
    throw new CliError(`${shown} already exists: it is not overwritten`);
}

/** Writes a file that is not there yet. */
async function writeNew(
  file: string,
  shown: string,
  bytes: Uint8Array,
): Promise<void> {
  try {
    await writeFile(file, bytes, { flag: "wx" });
  } catch (error) {
    throw new CliError(
      codeOf(error) === "EEXIST"
        ? `${shown} already exists: it is not overwritten`
        : `cannot write ${shown}: ${messageOf(error)}`,
    );
  }
}

interface Scene {
  vertexDuration?: number;
  vertexCache?: string;
  physicsWindow?: boolean;
  physicsBake?: string;
  volumeCache?: Uint8Array;
  impostors?: Uint8Array;
  localModel?: [string, import("three").Group];
  /** The script, with each import as its part's block. */
  script: string;
  /** The script as its file has it. */
  source: string;
  fonts?: FontFaces;
  /** The parts it imports, for their credit. */
  parts?: Linked["parts"];
  texture?: PageJob["texture"];
  /** Sized placeholders for the builds in Node. */
  textures?: TextureAssets;
  /** The survey its `terrain` block draws: an imported part's, or the ZIP
   *  of `--terrain`. */
  terrain?: Survey;
  glb?: { name: string; bytes: Uint8Array };
}

/** The survey in the ZIP `--terrain` names. Nothing of it is printed. */
async function readTerrain(shown: string, deps: CliDeps): Promise<Survey> {
  const file = path.resolve(deps.cwd, shown);
  let bytes: Uint8Array;
  try {
    const found = await stat(file);
    if (!found.isFile()) throw new Error("it is not a file");
    if (found.size > MOST_TERRAIN_BYTES)
      throw new Error(`it is over ${MOST_TERRAIN_BYTES} bytes`);
    bytes = await readFile(file);
  } catch (error) {
    throw new CliError(`cannot read --terrain ${shown}: ${messageOf(error)}`);
  }
  try {
    return await loadTerrain(bytes, deps);
  } catch (error) {
    throw new CliError(
      `--terrain ${shown} is not a terrain ZIP: ${messageOf(error)}`,
    );
  }
}

async function readScene(
  options: CliOptions,
  deps: CliDeps,
  expectedHash?: string,
): Promise<Scene> {
  const { cwd } = deps;
  let script: string;
  try {
    script =
      deps.request?.source ??
      (await readFile(path.resolve(cwd, options.file), "utf8"));
  } catch (error) {
    throw new CliError(`cannot read ${options.file}: ${messageOf(error)}`);
  }
  if (expectedHash && sha256(script) !== expectedHash)
    throw new CliError("the winning script has changed since it was reviewed");
  if (options.geometries) {
    const files = new Map<string, string>();
    for (const [name, shown] of Object.entries(options.geometries)) {
      const file = path.resolve(cwd, shown);
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_GEOMETRY_BYTES)
        throw new CliError("Invalid or oversized --geometry " + name);
      files.set(name, geometryLiteral(await readFile(file)));
    }
    script = bindGeometry(script, files);
  }
  const linked = await linkImports(
    script,
    deps,
    options.offline,
    (message) => deps.stderr(`warning: ${message}\n`),
    Object.keys(options.textures ?? {}),
  );
  const scene: Scene = linked
    ? { script: linked.script, source: script, parts: linked.parts }
    : { script, source: script };
  const pictures = linked?.pictures ?? [];
  let pixels = pictures.reduce((sum, p) => sum + p.width * p.height * 4, 0);
  for (const [name, shown] of Object.entries(options.textures ?? {})) {
    try {
      const file = path.resolve(cwd, shown);
      const found = await stat(file);
      if (!found.isFile()) throw Error("not a file");
      if (found.size > MOST_TEXTURE_BYTES)
        throw Error(`over ${MOST_TEXTURE_BYTES} bytes`);
      const url = "data:image/png;base64," + (await readFile(file, "base64"));
      const { width, height } = pngOf(url);
      pixels += width * height * 4;
      if (pixels > MAX_TEXTURE_BYTES)
        throw Error(`textures exceed ${MAX_TEXTURE_BYTES} decoded bytes`);
      pictures.push({ name, width, height, url });
    } catch (error) {
      throw new CliError(`--texture ${name}=${shown}: ${messageOf(error)}`);
    }
  }
  if (pictures[0]) {
    scene.texture =
      pictures.length === 1 && pictures[0].name === "texture.png"
        ? pictures[0].url
        : Object.fromEntries(pictures.map(({ name, url }) => [name, url]));
    // Node checks dimensions and pixel budgets without decoding the PNGs.
    // Only dimensions and byte lengths are inspected with drawTextures:false.
    // One shared zero buffer avoids reserving up to 128 MiB of placeholders.
    const blank = new Uint8Array(
      pictures.reduce((max, p) => Math.max(max, p.width * p.height * 4), 0),
    );
    scene.textures = Object.fromEntries(
      pictures.map(({ name, width, height }) => [
        name,
        { width, height, data: blank.subarray(0, width * height * 4) },
      ]),
    );
  }
  if (options.model !== undefined) {
    if (options.replayHtml)
      throw new CliError("Replay HTML cannot embed --model");
    const file = path.resolve(deps.cwd, options.model),
      name = path.basename(file);
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.glb$/i.test(name))
      throw new CliError("Expected a local .glb filename for --model");
    const { loadGlb, MAX_GLB_BYTES } = await import("../shapescript/glb");
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_GLB_BYTES)
      throw new CliError("Expected a static GLB file of at most 12 MB");
    const bytes = await readFile(file);
    scene.localModel = [name, await loadGlb(bytes, false)];
    scene.glb = { name, bytes };
  }
  if (linked?.terrain && options.terrain !== undefined)
    throw new CliError(
      `--terrain ${options.terrain} and the terrain of the imported ${linked.terrain.ref}: a scene draws one terrain. Leave out --terrain, or the import`,
    );
  if (linked?.terrain) scene.terrain = linked.terrain.survey;
  else if (options.terrain !== undefined)
    scene.terrain = await readTerrain(options.terrain, deps);
  if (options.volumeCache !== undefined)
    scene.volumeCache = await readBounded(
      path.resolve(cwd, options.volumeCache),
      MAX_PLUME_BYTES,
      "PLM1",
    );
  if (options.vertexCache !== undefined) {
    const file = path.resolve(cwd, options.vertexCache);
    scene.vertexCache = await readVertexCache(file);
    if (options.command !== "check") {
      const cache = createVertexCache(scene.vertexCache);
      scene.vertexDuration = cache.duration;
      cache.dispose();
    }
  }
  if (options.physics !== undefined && !options.physicsWindow) {
    const file = path.resolve(cwd, options.physics);
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_BAKE_BYTES)
      throw new CliError("Invalid or oversized --physics file");
    scene.physicsBake = /\.m3p$/i.test(file)
      ? await unpackPhysics(file)
      : await readFile(file, "utf8");
  }
  if (options.impostors !== undefined) {
    const file = path.resolve(cwd, options.impostors);
    // Two RGBA8 planes, 4 Mi pixels total, plus per-prototype records.
    const info = await stat(file);
    if (!info.isFile() || info.size < 16 || info.size > 33 * 1024 * 1024)
      throw new CliError("Invalid --impostors file or bundle size");
    scene.impostors = await readFile(file);
  }
  if (options.fonts === undefined) return scene;
  const directory = path.resolve(cwd, options.fonts);
  const isDirectory = await stat(directory).then(
    (found) => found.isDirectory(),
    () => false,
  );
  if (!isDirectory)
    throw new CliError(`--fonts ${options.fonts} is not a directory`);
  try {
    return {
      ...scene,
      fonts: await fontDirectoryLoader(directory)(scene.script),
    };
  } catch (error) {
    throw new CliError(`--fonts ${options.fonts}: ${messageOf(error)}`);
  }
}

const frameOptions = (
  options: CliOptions,
  scene: Scene,
): Parameters<WithFrames>[0] => ({
  script: scene.script,
  width: options.width * (options.supersample ?? 1),
  height: options.height * (options.supersample ?? 1),
  ...(options.meter ? { meter: options.preview ? "preview" : true } : {}),
  ...(options.profile ? { profile: true } : {}),
  ...(options.trace ? { trace: options.trace } : {}),
  ...(options.evidence ? { evidence: true } : {}),
  ...(options.supersample ? { supersample: options.supersample } : {}),
  ...(scene.fonts ? { fonts: scene.fonts } : {}),
  ...(scene.texture ? { texture: scene.texture } : {}),
  ...(scene.glb ? { glb: scene.glb } : {}),
  ...(scene.terrain ? { terrain: scene.terrain } : {}),
  ...(scene.vertexCache !== undefined
    ? { vertexCache: scene.vertexCache }
    : {}),
  ...(scene.physicsWindow ? { physicsWindow: true } : {}),
  ...(scene.physicsBake !== undefined
    ? { physicsBake: scene.physicsBake }
    : {}),
  ...(scene.volumeCache ? { volumeCache: scene.volumeCache } : {}),
  ...(scene.impostors ? { impostors: scene.impostors } : {}),
});

/** Who made the parts a script imports, and under what licence. */
const credits = (scene: Scene): string[] =>
  (scene.parts ?? []).map(
    (part) => `part: ${part.ref} by ${part.author} (${part.license})`,
  );

async function check(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const result = checkScript(
    scene.script,
    scene.fonts,
    scene.textures,
    scene.terrain,
    !options.legacy,
    scene.vertexCache,
    scene.localModel,
  );
  if (result.ok && options.bundleGeometry) {
    const bytes = new TextEncoder().encode(scene.source);
    if (bytes.length > 200_000)
      deps.stderr(
        "warning: bundled source exceeds the 200000-byte MCP input limit. Split the part into smaller tiles.\n",
      );
    await writeNew(
      path.resolve(deps.cwd, options.bundleGeometry),
      options.bundleGeometry,
      bytes,
    );
  }
  if (options.json)
    deps.stdout(
      `${JSON.stringify(
        {
          file: options.file,
          ...result,
          ...(scene.parts ? { parts: scene.parts } : {}),
        },
        null,
        2,
      )}\n`,
    );
  else if (result.ok)
    deps.stdout(
      `${[describeCheck(options.file, result), ...credits(scene)].join("\n")}\n`,
    );
  else deps.stderr(`${describeFailure(options.file, result)}\n`);
  return result.ok ? 0 : 1;
}

function replayInfo(scene: Scene) {
  const text = scene.physicsBake;
  const result = sceneOf(
    scene.script,
    scene.fonts,
    scene.textures,
    scene.terrain,
    text === undefined
      ? undefined
      : (input) =>
          (scene.physicsWindow ? decodePhysicsWindow : decodePhysicsBake)(
            input,
            text,
          ),
    scene.localModel,
  );
  if (scene.volumeCache) bindPlume(result.info.volumes, scene.volumeCache);
  result.duration = Math.max(result.duration, scene.vertexDuration ?? 0);
  return result;
}

async function bakePhysics(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  if (options.preview) {
    if (scene.terrain)
      throw new CliError("--preview does not yet embed terrain");
    const previewPath = path.resolve(deps.cwd, options.preview);
    if (previewPath === out)
      throw new CliError("Choose different paths for the bake and preview");
    await refuseExisting(previewPath, options.preview);
  }
  let input: RigidScene | undefined;
  let startTime = 0;
  const model = buildScene(
    scene.script,
    scene.fonts,
    undefined,
    scene.textures,
    scene.terrain,
    false,
    (body, start) => {
      startTime = start ?? 0;
      input = body;
      return { paths: [], impacts: [], dropped: 0 };
    },
  );
  let swell;
  try {
    if (options.engine === "buoyancy") swell = waterProbe(model, startTime);
  } finally {
    disposeObject3D(model);
  }
  if (!input) throw new CliError("Expected a physics block");
  if (options.ballDensity !== undefined && !input.balls.length)
    throw new CliError("--ball-density needs at least one ball");
  const density =
    options.engine === "buoyancy" && input.balls.length
      ? (options.ballDensity ?? DEFAULT_BALL_DENSITY)
      : undefined;
  const times = bakeTimes(input, options.fps);
  const report = (bytes: Uint8Array, engine?: string, bodies?: number) => {
    const manifest = {
      file: shown,
      kind: engine ? "physics" : "inputs",
      version: 1,
      engine,
      ballDensityKgPerM3: density,
      waterFlow: options.waterFlow,
      preview: options.preview,
      units: { length: "m", time: "s", up: "Y", rotation: "xyzw" },
      fps: options.fps,
      duration: times.at(-1),
      samplesPerBody: times.length,
      movingBodies: bodies,
      // Each body stores a time, XYZ and XYZW for each sample.
      packedFloat64Bytes:
        bodies === undefined ? undefined : bodies * times.length * 8 * 8,
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    deps.stdout(JSON.stringify(manifest, null, 2) + "\n");
  };
  if (options.inputsOnly) {
    const data = JSON.stringify({
      version: 1,
      scene: input,
      fps: options.fps,
      times,
    });
    const bytes = new TextEncoder().encode(data);
    await writeNew(out, shown, bytes);
    if (options.json) report(bytes);
    else
      deps.stdout(
        shown + " · physics inputs · " + times.length + " samples per body\n",
      );
    return 0;
  }
  const engine = options.engine ?? "physika";
  const paths = await bakeMotion(
    input,
    engine,
    options.fps,
    times,
    swell,
    density,
    options.waterFlow,
  );
  const physicsBake = encodePhysicsBake(input, paths, options.fps);
  const bytes = new TextEncoder().encode(physicsBake);
  await writeNew(out, shown, bytes);
  if (options.preview) {
    const html = physicsPreview(
      {
        script: scene.script,
        physicsBake,
        width: 1280,
        height: 720,
        ...(scene.fonts ? { fonts: scene.fonts } : {}),
        ...(scene.texture ? { texture: scene.texture } : {}),
      },
      credits(scene),
    );
    await writeNew(
      path.resolve(deps.cwd, options.preview),
      options.preview,
      new TextEncoder().encode(html),
    );
    if (!options.json) deps.stdout(options.preview + "\n");
  }
  if (options.json) report(bytes, engine, paths.length);
  else
    deps.stdout(
      `${shown} · ${engine} · ${paths.length} moving bodies · ${options.fps} fps · ${bytes.length} bytes\n`,
    );
  return 0;
}

async function render(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  // A script that does not build says where, before a browser is started.
  // (A session's browser may have this very model built: it builds.)
  if (!deps.request?.held?.(frameOptions(options, scene))) replayInfo(scene);
  if (options.replayHtml) {
    if (scene.terrain) throw new CliError("Replay HTML cannot embed terrain");
    await refuseExisting(out, shown);
    const html = physicsPreview(
      {
        script: scene.script,
        width: options.width,
        height: options.height,
        ...(scene.physicsBake !== undefined
          ? { physicsBake: scene.physicsBake }
          : {}),
        ...(scene.vertexCache !== undefined
          ? { vertexCache: scene.vertexCache }
          : {}),
        ...(scene.fonts ? { fonts: scene.fonts } : {}),
        ...(scene.texture ? { texture: scene.texture } : {}),
      },
      credits(scene),
      /\.gz$/i.test(options.vertexCache ?? "") ||
        /\.m3p$/i.test(options.physics ?? ""),
      scene.volumeCache,
    );
    await writeNew(out, shown, new TextEncoder().encode(html));
    deps.stdout(shown + "\n");
    return 0;
  }
  const { pass, depthRange } = options;
  /** The frame at `time`, as the pass asked for if one was, with what there
   *  is to say of it beside its file. */
  const drawn = async (
    draw: (time: number) => Promise<Uint8Array>,
    views: FrameViews | undefined,
    time: number,
  ): Promise<{ png: Uint8Array; note: string }> => {
    if (pass === undefined) return { png: await draw(time), note: "" };
    const { png, depth } = await viewsOf(views).pass(time, pass, depthRange);
    return { png, note: depth ? `\tdepth ${depth[0]}..${depth[1]}` : "" };
  };
  const compareEvidence = frameEvidence();
  const preview = options.preview ? evidencePage() : undefined;
  if (options.preview) {
    const target = path.resolve(deps.cwd, options.preview);
    if (target === out) throw new CliError("Choose a separate --preview file");
    await refuseExisting(target, options.preview);
  }
  const finish = async () => {
    if (preview && options.preview) {
      await writeNew(
        path.resolve(deps.cwd, options.preview),
        options.preview,
        preview.html(),
      );
      deps.stdout(options.preview + "\n");
    }
    return 0;
  };
  const sidecar = (file: string) => file.slice(0, -4) + ".json";
  const preflight = async (file: string, label: string) => {
    await refuseExisting(file, label);
    if (options.evidence) await refuseExisting(sidecar(file), sidecar(label));
  };
  const save = async (
    file: string,
    label: string,
    png: Uint8Array,
    views: FrameViews | undefined,
    time: number,
  ) => {
    const inspection = options.evidence
      ? await viewsOf(views).inspect(time)
      : undefined;
    await writeNew(file, label, png);
    if (inspection) {
      const image = path.basename(label);
      const pngSha256 = createHash("sha256").update(png).digest("hex");
      const changes = compareEvidence(inspection, time, image, pngSha256);
      const record = {
        version: 1,
        image,
        requestedTime: time,
        pngSha256,
        ...changes,
        checks: suggestChecks(inspection, changes?.repeat),
        ...inspection,
      };
      preview?.add(record, png);
      await writeNew(
        sidecar(file),
        sidecar(label),
        new TextEncoder().encode(JSON.stringify(record, null, 2) + "\n"),
      );
      deps.request?.wrote?.(sidecar(label));
    }
  };
  if (options.times === undefined) {
    const time = options.time ?? 0;
    await preflight(out, shown);
    let note = "";
    await deps.frames(frameOptions(options, scene), async (draw, views) => {
      const frame = await drawn(draw, views, time);
      await save(out, shown, frame.png, views, time);
      ({ note } = frame);
    });
    deps.stdout(`${shown}${note}\n`);
    return finish();
  }
  const { times } = options;
  const files = times.map(
    (_, index) => `frame-${String(index + 1).padStart(4, "0")}.png`,
  );
  if ((await exists(out)) && !(await stat(out)).isDirectory())
    throw new CliError(`${shown} is not a directory`);
  for (const file of files)
    await preflight(path.join(out, file), path.join(shown, file));
  await deps.frames(frameOptions(options, scene), async (draw, views) => {
    await mkdir(out, { recursive: true });
    for (const [index, file] of files.entries()) {
      const { png, note } = await drawn(draw, views, times[index] as number);
      await save(
        path.join(out, file),
        path.join(shown, file),
        png,
        views,
        times[index] as number,
      );
      deps.stdout(`${path.join(shown, file)}\t${times[index]}${note}\n`);
    }
  });
  return finish();
}

function viewsOf(views: FrameViews | undefined): FrameViews {
  if (!views) throw new CliError("this build draws pictures only: no passes");
  return views;
}

/** An inspection as lines for a terminal: an object a line, by id. */
function describeInspection(file: string, seen: Inspection): string {
  const total = seen.width * seen.height;
  const share = (pixels: number): string =>
    `${((pixels / total) * 100).toFixed(2)}%`;
  const lines = [
    `${file} at ${seen.time} s, ${seen.width}x${seen.height}: ${
      seen.objects.filter((object) => object.visible).length
    } of ${seen.objects.length} objects seen, ${share(seen.background)} empty`,
    "id\tcolor\tpixels\tshare\tbox (x y width height)\tname",
  ];
  for (const object of seen.objects) {
    const box = object.bbox
      ? `${object.bbox.x} ${object.bbox.y} ${object.bbox.width} ${object.bbox.height}`
      : object.drawables
        ? "hidden"
        : "not drawn";
    lines.push(
      [
        object.id,
        object.color,
        object.pixels,
        share(object.pixels),
        box,
        object.name ?? "(no name)",
      ].join("\t"),
    );
  }
  return lines.join("\n");
}

async function inspect(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  replayInfo(scene);
  let seen: Inspection | undefined;
  await deps.frames(frameOptions(options, scene), async (_draw, views) => {
    seen = await viewsOf(views).inspect(options.time ?? 0);
  });
  if (!seen) throw new CliError("the browser inspected no frame");
  deps.stdout(
    options.json
      ? `${JSON.stringify({ file: options.file, ...seen, checks: suggestChecks(seen) }, null, 2)}\n`
      : `${describeInspection(options.file, seen)}\n`,
  );
  return 0;
}

async function audio(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const { info, duration } = sceneOf(
    scene.script,
    scene.fonts,
    scene.textures,
    scene.terrain,
  );
  const sound = await renderModelAudio(
    info,
    Math.max(duration, options.end ?? 0),
  );
  if (!sound)
    throw new CliError(
      `${options.file} has no sound to render: no jingle, timed effect or recorded line`,
    );
  // One round of the motion, as the viewers play it, unless told otherwise.
  const end =
    options.end ??
    (duration > 0 ? duration : sound.audio[0].length / sound.sampleRate);
  if (end <= options.start)
    throw new CliError(
      `--start ${options.start} is not before the end of the sound (${end} s)`,
    );
  await writeNew(out, shown, encodeWav(clipSound(sound, options.start, end)));
  deps.stdout(`${shown}\n`);
  return 0;
}

async function movie(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const { info, duration } = replayInfo(scene);
  const { start, fps } = options;
  const until = options.end ?? duration;
  if (until <= start)
    throw new CliError(
      duration > 0
        ? `--start ${start} is not before the end of the motion (${duration} s)`
        : `${options.file} does not move: give --end for a movie of it`,
    );
  const count = movieFrameCount(until - start, fps);
  if (count > MOST_FRAMES)
    throw new CliError(
      `${count} frames are more than a movie's ${MOST_FRAMES}: lower --fps or --end`,
    );
  // The sound is cut to the frames: as long as they are, from where they begin.
  const end = start + count / fps;
  const sound = await renderModelAudio(info, Math.max(duration, end));

  // ffmpeg writes in a directory of its own; the movie is put where it was
  // asked for only once it is whole.
  const work = await mkdtemp(path.join(tmpdir(), "mulmo3d-"));
  const interrupted = (): void => {
    rmSync(work, { recursive: true, force: true });
    process.exit(130);
  };
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);
  try {
    const made = path.join(work, "movie.mp4");
    let wav: string | undefined;
    if (sound) {
      wav = path.join(work, "audio.wav");
      await writeFile(wav, encodeWav(clipSound(sound, start, end)));
    }
    await encodeMovie({
      spawn: deps.spawn,
      fps,
      out: made,
      ...(wav === undefined ? {} : { audio: wav }),
      frames: (write) =>
        deps.frames(frameOptions(options, scene), async (draw) => {
          for (let frame = 0; frame < count; frame++)
            await write(await draw(start + frame / fps));
        }),
    });
    try {
      await copyFile(made, out, constants.COPYFILE_EXCL);
    } catch (error) {
      if (codeOf(error) === "EEXIST")
        throw new CliError(`${shown} already exists: it is not overwritten`);
      await rm(out, { force: true });
      throw new CliError(`cannot write ${shown}: ${messageOf(error)}`);
    }
  } finally {
    process.off("SIGINT", interrupted);
    process.off("SIGTERM", interrupted);
    await rm(work, { recursive: true, force: true });
  }
  deps.stdout(
    `${shown}\t${count} frames at ${fps} fps${sound ? ", with sound" : ""}\n`,
  );
  return 0;
}

async function benchmark(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.preview;
  const out = shown && path.resolve(deps.cwd, shown);
  if (out && shown) await refuseExisting(out, shown);
  let result;
  try {
    result = await benchmarkScript({
      backend: options.backend ?? "webgl",
      ...frameOptions(options, scene),
      ...(scene.textures ? { textures: scene.textures } : {}),
      ...(options.times ? { times: options.times } : {}),
      frames: deps.frames,
      said: saidOf,
    });
  } catch (error) {
    if (!(error instanceof ScriptError) || !options.json) throw error;
    deps.stdout(
      `${JSON.stringify({ file: options.file, ...error.failed }, null, 2)}\n`,
    );
    return 1;
  }
  if (out && shown && result.render) {
    const rows = result.drawing?.profile;
    if (!rows?.length && !result.webgpu?.length)
      throw new CliError("No frame measurements available");
    await writeNew(
      out,
      shown,
      new TextEncoder().encode(
        result.webgpu
          ? gpuReport(options.file, result.width, result.height, result.webgpu)
          : profileReport(
              options.file,
              result.width,
              result.height,
              result.render,
              rows ?? [],
            ),
      ),
    );
    // Thumbnails are only for the local HTML, even when --json is combined with --preview.
    for (const row of rows ?? []) if (row.light) delete row.light.thumbnail;
  }
  deps.stdout(
    options.json
      ? `${JSON.stringify({ file: options.file, ...result }, null, 2)}\n`
      : `${describeBenchmark(options.file, result)}\n`,
  );
  // The build was timed, but not what was asked for: the frames.
  return result.render ? 0 : 1;
}

/** How long a scene's motion is and when its camera cuts, as the built
 *  scene has them: a cut a key's expression or the jingle's tempo places is
 *  where it is drawn. A script that does not build says where, before a
 *  browser is started. */
function motionOf(scene: Scene): { cuts: number[]; duration: number } {
  const { info, duration } = sceneOf(
    scene.script,
    scene.fonts,
    scene.textures,
    scene.terrain,
  );
  return {
    cuts: stageCutTimes(info.camera ? { camera: info.camera } : {}),
    duration: Math.max(duration, scene.vertexDuration ?? 0),
  };
}

// Keep targeted inspection on the exact same grid as a movie starting at 0.
// The end time is exclusive. A still gets a single sample at zero.
const movieFrameCount = (duration: number, fps: number) =>
  Math.max(1, Math.round(duration * fps));

interface FrameWindow {
  frameNumbers: number[];
  fps: number;
}

const describeWindow = (window: FrameWindow | undefined) =>
  window
    ? `frames at ${window.fps} fps: ${window.frameNumbers.join(", ")}`
    : "";

/** The times a review draws and the cuts among them (./reviewTimes), for
 *  one scene or for the two of `compare` together: one plan, over the cuts
 *  of every scene and the longest of their motions. Times that are given
 *  are drawn as given, and the cuts are the scenes' own all the same. */
function reviewPlan(
  options: CliOptions,
  motions: readonly { cuts: number[]; duration: number }[],
): { times: number[]; cuts: number[]; duration: number; window?: FrameWindow } {
  const duration = Math.max(0, ...motions.map((motion) => motion.duration));
  const count = options.times?.length ?? options.frames ?? 8;
  const { times, cuts } = reviewTimes(
    motions.flatMap((motion) => motion.cuts),
    duration,
    count,
  );
  const { around, fps } = options;
  if (around !== undefined) {
    const last = movieFrameCount(duration, fps) - 1;
    if (around > last)
      throw new CliError(
        `--around ${around} is outside frames 0 to ${last} at ${fps} fps (${duration} s)`,
      );
    const radius = (count - 1) / 2;
    const start = Math.max(0, around - radius);
    const end = Math.min(last, around + radius);
    const frameNumbers = Array.from(
      { length: end - start + 1 },
      (_, i) => start + i,
    );
    return {
      times: frameNumbers.map((frame) => frame / fps),
      cuts,
      duration,
      window: { frameNumbers, fps },
    };
  }
  return { times: options.times ?? times, cuts, duration };
}

/** One page for the scene, and its frames one after another. */
async function drawAll<T>(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
  times: readonly number[],
  one: (
    time: number,
    draw: (time: number) => Promise<Uint8Array>,
    views: FrameViews | undefined,
  ) => Promise<T>,
): Promise<T[]> {
  const made: T[] = [];
  await deps.frames(frameOptions(options, scene), async (draw, views) => {
    for (const time of times) made.push(await one(time, draw, views));
  });
  if (made.length !== times.length)
    throw new CliError(
      `the browser drew ${made.length} of ${times.length} frames`,
    );
  return made;
}

const seconds = (times: readonly number[]): string =>
  times.length
    ? times.map((time) => Number(time.toFixed(3))).join(", ")
    : "none";

async function storyboard(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const { width, height } = options;
  const columns = options.columns ?? 3;
  const { times, cuts, duration, window } = reviewPlan(options, [
    motionOf(scene),
  ]);
  checkReviewSize(times.length, 1, width, height, columns);
  const before = await drawAll(options, scene, deps, times, (time, draw) =>
    draw(time),
  );
  const { png, continuity } = await makeSheet({
    times,
    width,
    height,
    columns,
    before,
    continuityCuts: cuts,
    ...(window ? { frameRate: window.fps } : {}),
  });
  await writeNew(out, shown, png);
  const said = {
    file: options.file,
    out: shown,
    duration,
    times,
    cuts,
    ...window,
    continuity,
  };
  deps.stdout(
    options.json
      ? `${JSON.stringify({ ...said, width, height, columns }, null, 2)}\n`
      : `${shown}\t${times.length} frames of ${width}x${height}\ntimes: ${seconds(times)}\ncuts: ${seconds(cuts)}\n${window ? describeWindow(window) + "\n" : ""}${continuity ? describeContinuity(continuity) + "\n" : ""}`,
  );
  return 0;
}

async function compare(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const { width, height } = options;
  const columns = options.columns ?? 1;
  const after = options.after as string;
  const later = await readScene({ ...options, file: after }, deps);
  const first = motionOf(scene);
  let second: ReturnType<typeof motionOf>;
  try {
    second = motionOf(later);
  } catch (error) {
    // (`run` names the first file for a script that does not build.)
    if (!(error instanceof ScriptError)) throw error;
    deps.stderr(`${describeFailure(after, error.failed)}\n`);
    return 1;
  }
  // Both scripts are drawn at the same times, or there is nothing to set
  // side by side: one plan, over the cuts of both and the longer motion.
  const { times, cuts, window } = reviewPlan(options, [first, second]);
  const shared = Math.min(first.duration, second.duration);
  const notes =
    first.duration === second.duration
      ? []
      : [
          `${options.file} is ${first.duration} s long and ${after} ${second.duration} s: the times are over the longer`,
        ];
  checkReviewSize(times.length, 2, width, height, columns);
  const before = await drawAll(options, scene, deps, times, (time, draw) =>
    draw(time),
  );
  const drawnAfter = await drawAll(options, later, deps, times, (time, draw) =>
    draw(time),
  );
  const {
    png,
    changes = [],
    revision,
  } = await makeSheet({
    times,
    width,
    height,
    columns,
    before,
    after: drawnAfter,
    continuityCuts: cuts,
    ...(window ? { frameRate: window.fps } : {}),
    // An explicit time may sample the end pose. In a movie window the
    // shorter script's final frame lies strictly before that endpoint.
    sharedDuration: window
      ? (movieFrameCount(shared, window.fps) - 1) / window.fps
      : shared,
  });
  await writeNew(out, shown, png);
  if (options.json)
    deps.stdout(
      `${JSON.stringify(
        {
          before: options.file,
          after,
          out: shown,
          width,
          height,
          columns,
          times,
          cuts,
          ...window,
          changes,
          continuity: revision,
          notes,
        },
        null,
        2,
      )}\n`,
    );
  else {
    const percent = (share: number): string => `${(share * 100).toFixed(2)}%`;
    deps.stdout(
      `${[
        `${shown}\t${times.length} pairs of ${width}x${height}`,
        `cuts: ${seconds(cuts)}`,
        ...(window ? [describeWindow(window)] : []),
        "time\tchanged\tmean error",
        ...changes.map(
          (change) =>
            `${Number(change.time.toFixed(3))}\t${percent(change.changedFraction)}\t${percent(change.meanAbsoluteError)}`,
        ),
        ...(revision ? [describeRevision(revision)] : []),
      ].join("\n")}\n`,
    );
    for (const note of notes) deps.stderr(`note: ${note}\n`);
  }
  return 0;
}

async function analyzeMotion(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const { width, height, subject } = options;
  const { times, cuts, duration } = reviewPlan(options, [motionOf(scene)]);
  checkReviewSize(times.length, 1, width, height);
  const frames = await drawAll(
    options,
    scene,
    deps,
    times,
    async (time, _draw, views) => ({
      time,
      inspection: await viewsOf(views).inspect(time),
    }),
  );
  const names = new Set(
    frames.flatMap(({ inspection }) =>
      inspection.objects.map((object) => object.name),
    ),
  );
  if (subject !== undefined && !names.has(subject)) {
    const named = [...names].filter((name) => name !== null).slice(0, 12);
    throw new CliError(
      `${options.file} has no object named "${subject}"${
        named.length ? ` (it names ${named.join(", ")})` : ": it names none"
      }`,
    );
  }
  const report = reviewMotion(frames, cuts, subject);
  const said = { file: options.file, duration, width, height, times, cuts };
  // The report is JSON either way: with --json it is one object, alone.
  deps.stdout(
    options.json
      ? `${JSON.stringify({ ...said, ...(subject === undefined ? {} : { subject }), report }, null, 2)}\n`
      : `${options.file}\t${times.length} frames of ${width}x${height}\ntimes: ${seconds(times)}\ncuts: ${seconds(cuts)}\n${JSON.stringify(report, null, 2)}\n`,
  );
  return 0;
}

/** Where a path is once its links are followed, as far as it is there yet:
 *  what is still to be made is under the last directory that is. */
async function realOf(file: string): Promise<string> {
  const rest: string[] = [];
  for (let at = file; ;) {
    try {
      return path.join(await realpath(at), ...rest);
    } catch (error) {
      const parent = path.dirname(at);
      const missing = codeOf(error) === "ENOENT" || codeOf(error) === "ENOTDIR";
      if (!missing || parent === at)
        throw new CliError(`cannot read ${file}: ${messageOf(error)}`);
      rest.unshift(path.basename(at));
      at = parent;
    }
  }
}

/** Whether a file is a directory itself or anywhere under it, by the names
 *  on the way: `..key.json` in it is in it, `../key.json` is not. */
function isWithin(directory: string, file: string): boolean {
  const from = path.relative(directory, file);
  return from.split(path.sep)[0] !== ".." && !path.isAbsolute(from);
}

/** Refuses a key the reviewer would be given with the pair: one in the
 *  pair's directory, as written or by another name of it (a link to the
 *  directory, or to one above the key). */
async function refuseKeyInside(
  review: { out: string; shown: string },
  key: { file: string; shown: string },
): Promise<void> {
  if (
    isWithin(review.out, key.file) ||
    isWithin(await realOf(review.out), await realOf(key.file))
  )
    throw new CliError(
      `--key ${key.shown} is inside ${review.shown}, which the reviewer is given: keep the key somewhere else`,
    );
}

/** Refuses a directory that has anything in it: the reviewer is given all
 *  of it, and an answer left there (verdict.json) would be taken for this
 *  pair's. A file of a review says so by its own name. */
async function refuseOccupied(
  out: string,
  shown: string,
  names: readonly string[],
): Promise<void> {
  for (const name of names)
    await refuseExisting(path.join(out, name), path.join(shown, name));
  let found: string[];
  try {
    found = await readdir(out);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return;
    throw new CliError(`cannot read ${shown}: ${messageOf(error)}`);
  }
  const [other] = found.sort();
  if (other !== undefined)
    throw new CliError(
      `${shown} already has ${other} in it: a review is written to a directory of its own, with nothing else in it`,
    );
}

/** `review`: the two scenes as a blind pair. Each is a storyboard of its
 *  own, at the same times, written as A.png and B.png in the order of the
 *  seed, with the brief beside them; the seed and the order go to the key,
 *  outside that directory. A sheet's bytes are its scene's alone: whichever
 *  name it is written under, it is the same file. */
async function review(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
  previous?: PreviousChoice,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  const shownKey = options.key as string;
  const keyFile = path.resolve(deps.cwd, shownKey);
  const pair = { out, shown };
  const kept = { file: keyFile, shown: shownKey };
  await refuseKeyInside(pair, kept);
  if ((await exists(out)) && !(await stat(out)).isDirectory())
    throw new CliError(`${shown} is not a directory`);
  const files = options.candidates ?? [options.file, options.after as string];
  const slots = "ABCDEF".slice(0, files.length).split("");
  const names = [...slots.map((slot) => slot + ".png"), PACKET_FILE];
  await refuseOccupied(out, shown, names);
  await refuseExisting(keyFile, shownKey);

  const { crop, width: frameWidth, height: frameHeight } = options;
  const { width, height } = crop ?? options;
  const provenance = crop ? { crop, frameWidth, frameHeight } : {};
  const source = crop
    ? { x: crop.x, y: crop.y, frameWidth, frameHeight }
    : undefined;
  const columns = options.columns ?? 3;
  const scenes = [scene];
  const motions = [motionOf(scene)];
  for (const file of files.slice(1)) {
    try {
      const next = await readScene({ ...options, file }, deps);
      scenes.push(next);
      motions.push(motionOf(next));
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      deps.stderr(`${describeFailure(file, error.failed)}\n`);
      return 1;
    }
  }
  const { times, cuts, duration } = reviewPlan(options, motions);
  if (
    previous &&
    motions.some((m) => Math.abs(m.duration - previous.duration) > 1e-8)
  )
    throw new CliError(
      "refine requires the original winner’s duration for both shots",
    );
  if (options.candidates) {
    if (motions.some((m) => Math.abs(m.duration - duration) > 1e-8))
      throw new CliError("audition needs candidates of equal duration");
    if (times.some((t) => t > duration + 1e-8))
      throw new CliError(
        `audition sample time exceeds the duration of ${duration} s`,
      );
  }
  checkReviewSize(times.length, files.length, frameWidth, frameHeight);
  checkReviewSize(times.length, 1, width, height, columns);
  const sheetOf = async (one: Scene): Promise<Uint8Array> => {
    const before = await drawAll(options, one, deps, times, (time, draw) =>
      draw(time),
    );
    return (
      await makeSheet({
        times,
        width,
        height,
        columns,
        before,
        ...(source ? { source } : {}),
      })
    ).png;
  };
  const seed = options.seed ?? newSeed();
  const brief = options.brief as string;
  const common = { brief, width, height, columns, times, ...provenance };
  const rendered: Uint8Array[] = [];
  for (const candidate of scenes) {
    const picture = await sheetOf(candidate);
    if (previous && candidate === scene && sha256(picture) !== previous.sheet)
      throw new CliError(
        "the winning sheet no longer renders identically. Check the original assets, fonts, CLI and browser",
      );
    rendered.push(picture);
  }
  const makePacket = () => {
    if (options.candidates) {
      const order = auditionOrder(seed, files.length);
      const packet = {
        mulmo3dAudition: 1,
        ...common,
        count: files.length,
        cuts,
        question:
          "Which shot best serves the brief? Answer with one sheet letter and your reason.",
        sheets: Object.fromEntries(slots.map((slot) => [slot, slot + ".png"])),
      };
      const pictures = order.map((i) => rendered[i] as Uint8Array);
      const hashes = Object.fromEntries(
        slots.map((slot, i) => [slot, sha256(pictures[i] as Uint8Array)]),
      );
      const key = {
        mulmo3dAuditionKey: 1,
        ...common,
        seed,
        order,
        files,
        duration,
        scripts: scenes.map((c) => sha256(c.source)),
        proof: sha256(JSON.stringify([packet, hashes])),
      };
      return { pictures, packet, key };
    }
    const order = orderOf(seed);
    const sheets = {
      before: rendered[0] as Uint8Array,
      after: rendered[1] as Uint8Array,
    };
    const packet: ReviewPacket = {
      mulmo3dReview: 1,
      ...common,
      question: QUESTION,
      sheets: SHEET_FILES,
      cuts,
    };
    const key: ReviewKey = {
      mulmo3dReviewKey: 1,
      ...(previous ? { previous } : {}),
      ...common,
      seed,
      order,
      before: options.file,
      after: options.after as string,
      scripts: {
        before: sha256(scene.source),
        after: sha256((scenes[1] as Scene).source),
      },
      sheets: { A: sha256(sheets[order.A]), B: sha256(sheets[order.B]) },
      durations: {
        before: motions[0]?.duration ?? 0,
        after: motions[1]?.duration ?? 0,
      },
    };
    return { pictures: [sheets[order.A], sheets[order.B]], packet, key };
  };
  const { pictures, packet, key } = makePacket();
  const json = (value: unknown): Uint8Array =>
    new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
  await mkdir(out, { recursive: true });
  await mkdir(path.dirname(keyFile), { recursive: true });
  // Asked again of the directories as they now are, before a byte is
  // written: one that was not there to follow is, and may be a link.
  await refuseKeyInside(pair, kept);
  await refuseOccupied(out, shown, names);
  // A first and then B, whichever scene each is: the order they are written
  // in says nothing either.
  for (const [i, slot] of slots.entries())
    await writeNew(
      path.join(out, slot + ".png"),
      path.join(shown, slot + ".png"),
      pictures[i] as Uint8Array,
    );
  await writeNew(
    path.join(out, PACKET_FILE),
    path.join(shown, PACKET_FILE),
    json(packet),
  );
  await writeNew(keyFile, shownKey, json(key));
  // What is printed may be handed on with the directory: no seed, no order.
  deps.stdout(
    options.json
      ? `${JSON.stringify(
          {
            out: shown,
            files: names,
            key: shownKey,
            ...provenance,
            width,
            height,
            columns,
            times,
            cuts,
          },
          null,
          2,
        )}\n`
      : `${[
          ...names.map((name) => path.join(shown, name)),
          `${times.length} frames of ${width}x${height} a sheet`,
          `times: ${seconds(times)}`,
          `key: ${shownKey} (the order: keep it from the reviewer)`,
        ].join("\n")}\n`,
  );
  return 0;
}

async function boundary(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const out = path.resolve(deps.cwd, options.out as string);
  await refuseExisting(out, options.out as string);
  let code = 1;
  await deps.frames(
    { ...frameOptions(options, scene), freezeEffects: true },
    async (_draw, views) => {
      const probe = viewsOf(views).probe;
      if (!probe)
        throw new CliError("this build cannot probe camera boundaries");
      const report = await runBoundary(options, scene.script, out, probe);
      deps.stdout(JSON.stringify(report) + "\n");
      code = report.pass ? 0 : 1;
    },
  );
  return code;
}
async function breakdown(options: CliOptions, scene: Scene, deps: CliDeps) {
  const shown = options.out;
  const out = shown === undefined ? undefined : path.resolve(deps.cwd, shown);
  if (out && shown) await refuseExisting(out, shown);
  sceneOf(scene.script, scene.fonts, scene.textures, scene.terrain);
  await deps.frames(frameOptions(options, scene), async (_, views) => {
    if (!views?.layer) throw new CliError("this build cannot draw layers");
    const { html, summary } = await breakdownReport(
      options,
      views.layer,
      credits(scene),
    );
    if (out && shown && html)
      await writeNew(out, shown, new TextEncoder().encode(html));
    deps.stdout((options.json ? JSON.stringify(summary) : shown) + "\n");
  });
  return 0;
}

async function impostor(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const root = buildScene(
    scene.script,
    scene.fonts,
    undefined,
    scene.textures,
    scene.terrain,
  );
  try {
    const bytes = bakeImpostorBundle(root);
    if (options.embedAtlas) {
      if (
        new DataView(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength,
        ).getUint32(8, true) !== 1
      )
        throw new CliError("Embed one enabled prototype called once");
      if (scene.parts?.length)
        throw new CliError(
          "Embed a self-contained local prototype before importing it",
        );
      const packed = embedAtlasSource(
        scene.source,
        deflateRawSync(bytes).toString("base64"),
      );
      if (Buffer.byteLength(packed) > 200000)
        throw new CliError(
          "Embedded source exceeds 200000 bytes. Reduce views or resolution, or use impostor bake.",
        );
      const check = buildScene(
        packed,
        scene.fonts,
        undefined,
        scene.textures,
        scene.terrain,
      );
      disposeObject3D(check);
      await writeNew(out, shown, Buffer.from(packed));
    } else await writeNew(out, shown, bytes);
    deps.stdout(shown + "\n");
    return 0;
  } finally {
    disposeObject3D(root);
  }
}

const RUN = {
  "bake-physics": bakePhysics,
  impostor,
  breakdown,
  boundary,
  audition: review,
  review,
  check,
  render,
  movie,
  audio,
  inspect,
  benchmark,
  storyboard,
  compare,
  "analyze-motion": analyzeMotion,
};

async function loadWebGPU(deps: CliDeps) {
  const url = new URL("./mulmo3d-webgpu.mjs", import.meta.url);
  const gpu: {
    withWebGPU: (
      ...args: [...Parameters<WithFrames>, CliDeps["stderr"]]
    ) => ReturnType<WithFrames>;
  } = await import(url.href).catch((error) => {
    throw new CliError(
      "WebGPU preview requires mulmo3d-webgpu.mjs beside the CLI from the same package. " +
        messageOf(error),
    );
  });
  deps.frames = (job, use) => gpu.withWebGPU(job, use, deps.stderr);
}

/** Runs one command line (without `node` and the script's own name) and
 *  answers its exit code: 0, 1 for a script or a run that failed, 2 for a
 *  command line that cannot be run. Never throws. */
export async function run(
  argv: readonly string[],
  given: Partial<CliDeps> = {},
): Promise<number> {
  const deps: CliDeps = {
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
    cwd: process.cwd(),
    frames: browserFrames,
    spawn: spawnProcess,
    doctor: doctorGroup,
    docs: docsGroup,
    // (Looked up when it is called: nothing is, for a script with no import.)
    fetch: (url, init) => globalThis.fetch(url, init),
    env: process.env,
    session: browserSession,
    lines: stdinLines,
    ...given,
  };
  let options: CliOptions | undefined;
  try {
    const [word] = argv;
    if (!argv.includes("--help") && !argv.includes("-h")) {
      if (word === "fluid-bake") {
        const { fluidBake } = await import("./fluidBake");
        deps.stdout(
          JSON.stringify(await fluidBake(argv, deps.cwd), null, 2) + "\n",
        );
        return 0;
      }
      if (word === "rigid-import") {
        deps.stdout((await rigidImport(argv, deps.cwd)) + "\n");
        return 0;
      }
      if (word === "vertex-pack" || word === "tile-diff") {
        const result = await (word === "vertex-pack" ? vertexPack : tileDiff)(
          argv,
          deps.cwd,
        );
        deps.stdout(result.trimEnd() + "\n");
        return 0;
      }
      if (word === "physics-pack" || word === "physics-sample") {
        deps.stdout(
          JSON.stringify(await physicsCacheCommand(argv, deps.cwd), null, 2) +
            "\n",
        );
        return 0;
      }
      if (word === "volume-slice") {
        const { runVolumeSlice } = await import("./volumeSlice");
        await runVolumeSlice(argv.slice(1), deps.cwd, deps.stdout);
        return 0;
      }
      if (word === "bake") {
        const { runBake } = await import("./bake-glb");
        deps.stdout((await runBake(argv.slice(1), deps.cwd)) + "\n");
        return 0;
      }
      if (word === "world") {
        await runWorld(argv.slice(1), deps.cwd, deps.stdout);
        return 0;
      }
      if (word === "field") {
        await runField(argv.slice(1), deps.cwd, deps.stdout);
        return 0;
      }
      if (word === "acting-review") {
        const { actingReview } = await import("./actingReview");
        const report = await actingReview(argv, deps.cwd);
        deps.stdout(JSON.stringify(report, null, 2) + "\n");
        return report.ok ? 0 : 1;
      }
      if (word === "direct") {
        const { direct } = await import("./direct");
        if (!given.frames) await loadWebGPU(deps);
        return await direct(argv, deps);
      }
      if (word === "reframe") return await reframe(argv, deps);
      if (word === "contract") return await checkShot(argv, deps);
      if (word === "production" || word === "optimize") {
        const action = word === "production" ? production : optimize;
        const result = await action(argv, deps.cwd);
        deps.stdout(result + "\n");
        return word === "production" &&
          argv[1] === "review" &&
          !JSON.parse(result).ok
          ? 1
          : 0;
      }
    }
    if (word === "render-server") {
      if (argv.includes("--help") || argv.includes("-h")) {
        deps.stdout(SESSION_HELP);
        return 0;
      }
      return await serveSession(argv.slice(1), deps, run);
    }
    if (word === "gi" && !argv.includes("--help") && !argv.includes("-h")) {
      deps.stdout((await gi(argv, deps.cwd)) + "\n");
      return 0;
    }
    if (word === "material") {
      deps.stdout((await material(argv, deps.cwd)) + "\n");
      return 0;
    }
    if (
      (word === "tile-movie" || word === "tile-shot") &&
      !argv.includes("--help") &&
      !argv.includes("-h")
    ) {
      deps.stdout((await tileMovie(argv, deps.cwd)) + "\n");
      return 0;
    }
    if (word === "tiles" && !argv.includes("--help") && !argv.includes("-h")) {
      deps.stdout((await tilePage(argv, deps.cwd)) + "\n");
      return 0;
    }
    // (Asked for help, a group's line is answered with this help too.)
    if (
      isGroupCommand(word) &&
      !argv.includes("--help") &&
      !argv.includes("-h")
    ) {
      const { stdout, stderr, cwd } = deps;
      return await deps[GROUPS[word]]([...argv], { stdout, stderr, cwd });
    }
    if (
      isPartsCommand(word) &&
      !argv.includes("--help") &&
      !argv.includes("-h")
    )
      return await runParts(argv, deps);
    const parsed = parseArgs(argv);
    if (parsed === "help") {
      deps.stdout(HELP);
      return 0;
    }
    options = parsed;
    if (parsed.backend === "webgpu") await loadWebGPU(deps);
    // (It reads a review's directory, and no script.)
    if (parsed.command === "verdict") return await runVerdict(parsed, deps);
    if (parsed.command === "refine") {
      const next = await refinement(parsed, deps.cwd);
      options = next.options;
      return await review(
        options,
        await readScene(options, deps, next.previous.script),
        deps,
        next.previous,
      );
    }
    const scene = await readScene(parsed, deps);
    if (parsed.physicsWindow && parsed.physics) {
      let offset: number | undefined;
      const { info } = sceneOf(
        scene.script,
        scene.fonts,
        scene.textures,
        scene.terrain,
        (_, start) => {
          offset = start;
          return { paths: [], impacts: [], dropped: 0 };
        },
        scene.localModel,
      );
      if (offset === undefined) throw new CliError("Expected a physics block");
      const start = offset;
      const shutter = (info.postprocess?.motionBlur ?? 0) / 24;
      const intervals =
        parsed.command === "movie"
          ? [
              {
                from: parsed.start - start - shutter,
                to: (parsed.end ?? Infinity) - start,
              },
            ]
          : (parsed.times ?? [parsed.time ?? 0]).map((time) => ({
              from: time - start - shutter,
              to: time - start,
            }));
      scene.physicsWindow = true;
      scene.physicsBake = await unpackPhysics(
        path.resolve(deps.cwd, parsed.physics),
        {
          intervals,
          report: (loaded, total, bytes) =>
            deps.stderr(
              "physics window: " +
                loaded +
                "/" +
                total +
                " chunks, " +
                bytes +
                " bytes read\n",
            ),
        },
      );
    }
    return await RUN[parsed.command](parsed, scene, deps);
  } catch (error) {
    deps.request?.failed?.(error);
    if (error instanceof UsageError) {
      deps.stderr(`mulmo3d: ${error.message}\nRun mulmo3d --help for usage.\n`);
      return 2;
    }
    if (error instanceof ScriptError) {
      deps.stderr(`${describeFailure(options?.file ?? "", error.failed)}\n`);
      return 1;
    }
    deps.stderr(`mulmo3d: ${saidOf(error)}\n`);
    return 1;
  }
}

/** Whether this file is what `node` was started with (through a link too). */
function isEntry(): boolean {
  const started = process.argv[1];
  if (!started) return false;
  try {
    return pathToFileURL(realpathSync(started)).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = await run(process.argv.slice(2));
