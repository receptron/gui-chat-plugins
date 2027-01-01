// The `mulmo3d` command line, read: which command, which file, and its
// options, each checked before anything is built or written.

import { PASSES, type Pass } from "./passData";

/** A command line that cannot be run as written: exit code 2. */
export class UsageError extends Error {
  override name = "UsageError";
}

/** What went wrong in running a command, said as it is: exit code 1. */
export class CliError extends Error {
  override name = "CliError";
}

export const COMMANDS = [
  "check",
  "bake-physics",
  "impostor",
  "boundary",
  "render",
  "movie",
  "audio",
  "inspect",
  "breakdown",
  "benchmark",
  "storyboard",
  "compare",
  "analyze-motion",
  "review",
  "audition",
  "refine",
  "verdict",
] as const;
export type Command = (typeof COMMANDS)[number];

/** Commands that are not about one `.shape` file: each word, and the module
 *  (./doctor, ./docs) that reads the rest of its line itself. */
export const GROUPS = {
  doctor: "doctor",
  setup: "doctor",
  docs: "docs",
  examples: "docs",
} as const;
export type GroupCommand = keyof typeof GROUPS;

export const isGroupCommand = (
  word: string | undefined,
): word is GroupCommand => word !== undefined && Object.hasOwn(GROUPS, word);

/** The commands that draw a few small frames of a motion to look it over. */
const REVIEWS: readonly Command[] = [
  "storyboard",
  "compare",
  "analyze-motion",
  "review",
  "audition",
];
/** Those that write one sheet, a PNG. (`review` writes two, in a directory.) */
const SHEETS: readonly Command[] = ["storyboard", "compare"];
/** Every command but `verdict`, which reads no script. */
const SCENES: readonly Command[] = COMMANDS.filter(
  (command) => command !== "verdict",
);
/** review --seed: a whole number an order is made of (./blind). */
export const MOST_SEED = 0xffffffff;
/** review --brief, verdict --reason: the most characters of either. */
export const MOST_WORDS = 4000;

export interface CliOptions {
  backend?: "webgpu" | "webgl";
  command: Command;
  boundary?: { axis: "x" | "y" | "z"; step: number; threshold: number };
  /** The `.shape` file, as written. verdict: the directory of a review. */
  file: string;
  /** compare, review: the second `.shape` file, the scene after the change. */
  after?: string;
  /** review, audition: what the scene is for, as the reviewer is told it. */
  brief?: string;
  /** review: what the order of the two sheets is made of. */
  seed?: number;
  /** review: where the key is written. verdict: the key to unblind with. */
  key?: string;
  /** verdict: the sheet the reviewer chose. */
  pick?: "A" | "B" | "C" | "D" | "E" | "F";
  candidates?: string[];
  /** refine: previous private key for an already recorded decision. */
  fromKey?: string;
  /** The same pixel rectangle of every rendered frame, from the top left. */
  crop?: { x: number; y: number; width: number; height: number };
  /** verdict: why, in the reviewer's words. */
  reason?: string;
  /** storyboard, compare, analyze-motion: how many frames, without --times. */
  frames?: number;
  /** storyboard, compare, review: the tiles in a row of a sheet. */
  columns?: number;
  /** analyze-motion: the named object the report is about. */
  subject?: string;
  json: boolean;
  /** Ask nothing of the network: an imported part comes from the cache. */
  legacy: boolean;
  offline: boolean;
  out?: string;
  time?: number;
  times?: number[];
  /** Zero-based target movie frame for storyboard or compare. */
  around?: number;
  fps: number;
  start: number;
  end?: number;
  width: number;
  height: number;
  meter?: boolean;
  profile?: boolean;
  trace?: number;
  evidence?: boolean;
  supersample?: 2 | 4;
  /** A directory of font pages (`fontDirectoryLoader`). */
  fonts?: string;
  /** A local terrain ZIP, for a script's own `terrain` block. */
  terrain?: string;
  model?: string;
  geometries?: Record<string, string>;
  bundleGeometry?: string;
  textures?: Record<string, string>;
  physics?: string;
  volumeCache?: string;
  vertexCache?: string;
  replayHtml?: boolean;
  physicsWindow?: boolean;
  ballDensity?: number;
  waterFlow?: import("./buoyancy").WaterFlow;
  engine?: import("./bakeMotion").BakeEngine;
  inputsOnly?: boolean;
  preview?: string;
  embedAtlas?: boolean;
  impostors?: string;
  /** render: what to draw each frame as, in place of the picture. */
  pass?: Pass;
  /** render --pass depth: the depths its greys are spread between. */
  depthRange?: [near: number, far: number];
}

export const MATERIAL_HELP = `  mulmo3d material probe preset.shape samples.json [--name ShaderName]
  mulmo3d material lighting normals.png albedo.png lit1.png [lit2.png ...]
  mulmo3d material fit reference.png -o preset.shape [--name Fitted]
  mulmo3d material fit reference.png --template preset.shape --range x:0:2,y:-1:1 -o tuned.shape [--name ShaderName] [--reference extra.png ...] [--validate heldout.png]
  mulmo3d material compare reference.png candidate.png
  mulmo3d material bake preset.shape -o directory [--name ShaderName] [--reference extra.png ...] [--validate heldout.png] [--size 256] [--span 1] [--time 0]`;

export const HELP = `mulmo3d — check, draw and hear a Mulmo3DScript (.shape) file

Usage:
  mulmo3d check scene.shape [--json]
  mulmo3d volume-slice scene.shape -o slice.html [--volume 1 --axis z --at .5 --time 0]
  mulmo3d bake scene.shape output.glb|output.usdz [--texture 64|128|256|512|1024]   (experimental static colour bake)
  mulmo3d world map.json [--state save.json [--migrate old-map.json]] [--html walk.html] [--terrain survey.zip] [--placements scatter.json] [--collision mesh.json [--schedule START,STEP,COUNT]]
  mulmo3d field scatter blocks.json --verify Tower.shape [--verify Hotel.shape] [--json]
  mulmo3d field sample fields.json [--terrain survey.zip]
  mulmo3d field scatter grove.json [--terrain survey.zip] [--json]
  mulmo3d acting-review scene.shape --subject NAME --times 0,1,2 [--aspect 1.77778] [--max-turn 45] [--max-slip .01]
  mulmo3d direct scene.shape --spec shots.json -o takes [--max-frames 24] [--min-pixels 16] [--target-luma .18]
  mulmo3d reframe scene.shape --spec shot.json -o fixed.shape [--attempts 8] [--min-pixels N [--max-frames N]]
  mulmo3d contract scene.shape --spec shot.json [--json] [--min-pixels N] [--html report.html [--only-failures]]
  mulmo3d optimize scene.shape -o smaller.shape
  mulmo3d production init scene.shape shot.json [--note TEXT]
  mulmo3d production checkpoint [additional.shape] [--note TEXT]
  mulmo3d production review sequence.json [--jobs 2] [--repair-out NEW_DIR] [--handoffs [--completed log.json]]
  mulmo3d production status
  mulmo3d production resume --out NEW_DIR [--revision N]
${MATERIAL_HELP}
  mulmo3d gi scene.shape -o lit.shape [--grid 10 --samples 96 --bounces 2]
  mulmo3d tile-shot standalone.html -o frame.png [--time S --width W --height H]  Save PNG and tile diagnostics JSON.
  mulmo3d tile-movie standalone.html -o output.mp4 [--width W --height H --fps N]  Render a tile camera path.
  mulmo3d tiles tiles.json [--standalone]  Write index.html for HTTP or standalone.html with local assets embedded.
  mulmo3d boundary scene.shape -o evidence --axis z --step 0.00001 --threshold 0.001
  mulmo3d render scene.shape --vertex-cache fabric.json -o replay.html
  mulmo3d rigid-import take.json -o pieces.shape
  mulmo3d fluid-bake settings.json -o plume.plm  Local WebGPU smoke or fire with optional obstacles.
  mulmo3d fluid-bake water.json -o waves.json.gz  Shallow water with drops and reflecting obstacles.
  mulmo3d fluid-bake settings.json|plume.plm [--style colors.json] -o cells.json.gz
  mulmo3d vertex-pack take.json -o take.json.gz [--json]
  mulmo3d tile-diff BEFORE.json AFTER.json [--json]
  mulmo3d physics-pack take.physics -o take.m3p [--seconds 2]
  mulmo3d physics-sample take.m3p --time S
  mulmo3d bake-physics scene.shape --engine cannon --fps 24 -o scene.physics [--preview replay.html]
  mulmo3d render scene.shape --physics scene.physics --time 1 -o preview.png
  mulmo3d impostor bake scene.shape -o scene.imp
  mulmo3d impostor embed part.shape -o packed.shape
  mulmo3d render scene.shape --time 1 -o frame.png [--impostors scene.imp]
  mulmo3d render scene.shape --times 0,1,2 -o frames
  mulmo3d render-server [--software]   (one browser for many renders: a line of JSON a request)
  mulmo3d render scene.shape --pass depth --time 1 -o depth.png
  mulmo3d inspect scene.shape [--backend webgpu|webgl] [--time 1] [--json]
  mulmo3d movie scene.shape [--fps 24] [--start 0] [--end 2] -o movie.mp4
  mulmo3d audio scene.shape [--start 0] [--end 2] -o audio.wav
  mulmo3d breakdown scene.shape [--time 0] [--width 1280] [--height 720] -o comparison.html [--json]
  mulmo3d breakdown scene.shape --json [--time 0]
  mulmo3d benchmark scene.shape [--backend webgl|webgpu] [--profile] [--meter] [--preview profile.html] [--times 0,1,2] [--width 1280] [--height 720] [--json]
  mulmo3d storyboard scene.shape [--frames 8] [--columns 3] -o sheet.png
  mulmo3d storyboard scene.shape --around 60 --fps 30 --frames 5 -o detail.png
  mulmo3d compare before.shape after.shape [--frames 8] -o pair.png
  mulmo3d analyze-motion scene.shape [--frames 16] [--subject NAME] [--json]
  mulmo3d audition a.shape b.shape c.shape --brief "…" --key key.json -o takes
  mulmo3d review before.shape after.shape --brief "…" --key key.json -o pair
  mulmo3d refine pair fix.shape --from-key key.json --key next.json -o next
  mulmo3d verdict pair --pick A --reason "…"
  mulmo3d verdict pair --key key.json [--json]
  mulmo3d search "ocean waves" [--kind shape|shader|material|generator|scatter|motion|behavior|sound] [--category nature] [--json]
  mulmo3d fetch "author/slug@1.0" [--json] [--offline]
  mulmo3d doctor [--json] [--fonts dir]
  mulmo3d setup [--install]
  mulmo3d docs [topic]
  mulmo3d examples [topic]

Commands:
  check   Build the script and report it: errors with their line, counts,
          a memory estimate, the duration and the motion warnings.
  bake-physics  Sample a physics block at 1–60 fps. --engine builtin (balls
          and fixed boxes), cannon (rigid bodies), buoyancy (balls and boxes on water), or physika (default,
          local Python and physika==0.4.2). --inputs-only exports JSON
          for an external solver without running any simulation.
          Set MULMO3D_PYTHON to the Python executable. Supports balls and boxes.
  gi        Bake diffuse indirect lighting into a copy of a self-contained scene.
            --grid 2..16, --samples 8..512, --bounces 1..5.
  boundary  Compare tiny camera translations on either side of a boundary at
            --time, facing forward and back. Save PNGs, differences and JSON.
            --axis x|y|z (x), --step in scene units (0.00001), --threshold
            maximum fraction of pixels changing by >8 levels (0.001).
  render  Draw one frame as a PNG (--time), or several into a directory
          (--times, as frame-0001.png …).
  render-server
          Keep one browser and draw for as long as its input lasts: a quick
          render after each edit. Each input line is a render request as
          JSON, each answered with one line of JSON. A script that has not
          changed is not built again. See mulmo3d render-server --help.
  movie   Draw every frame from --start to --end (the motion's length by
          default) and encode an MP4, with the model's sound. An export:
          only when a video file is explicitly asked for.
  audio   Render the model's sound (music, timed effects and recorded lines) as a WAV.
  inspect Say what is seen of each named object in the frame at --time: its
          id, the pixels it is the nearest surface in, their box, and its
          colour in the object-id pass. Objects not seen are listed too.
  breakdown
          Build a standalone HTML comparison at one time. Step through
          lighting, shadows, GI, reflections, refraction, waves, caustics,
          foam and postprocessing with pixel differences and draw times.
          --json prints metrics and diagnostics without image data. Omit
          -o with --json to skip the HTML file.
  benchmark
          Time the script: its build in Node, the browser's startup, the first
          frame and each frame after it (at --times), with memory, counts and
          what takes longest. Writes nothing.
  storyboard
          Draw a few small frames of the motion (--frames of them, 8 by
          default, or those of --times) on one contact sheet, each with its
          time. Report within-shot RGB changes and suggest times to check
          possible holds, jumps and flashes. For fast changes, sample at
          most 0.1 s apart, e.g. --times 0,.04,.08,.12. Hints concern
          sampled images only. Use --json for continuity.pairs and findings.
  compare Draw the same times of two scripts, before and after a change, as
          pairs on one sheet, and say how much of each frame changed
          (changedFraction and meanAbsoluteError, both 0 to 1).
          --json includes continuity.resolved, persisted, new and skipped.
          Hints compare shared samples only, excluding cuts in either script.
          Both commands give inspectTimes for --times, including the original
          endpoints, flash peak and extra samples between frames. --around
          also identifies the original zero-based frame numbers per hint.
  analyze-motion
          Inspect the frames of the motion (16 by default) and report what
          moves in the picture between them, apart from its cuts: of every
          named object, or of --subject.
  review  Prepare a blind pair for a reviewer who has seen neither script:
          a directory with A.png and B.png (each scene's storyboard, at the
          same times) and review.json (the brief and the question). Which of
          the two is the scene after the change is decided by --seed (one is
          drawn where none is given) and written only in the --key file,
          with the seed: keep that file from the reviewer. Nothing in the
          directory tells before from after. No model is called: the
          reviewer is the host's own agent, or a person.
  audition Compare 2 to 6 anonymous candidates of equal duration at the same
          times. Use the review options and keep the key outside the directory.
  refine  Compare a revision to the verified winner of a completed review
          or audition. Run from the original working directory. Keep the
          same duration, browser and assets. The new blind pair inherits
          the brief, times, frame size and crop. Record a fresh verdict.
  verdict Record the reviewer's answer in the review's directory, as
          verdict.json: --pick one sheet letter, and --reason. With --key, say which
          scene the recorded pick was, before or after: only once there is
          an answer.
  search  List published parts (shapes and shaders) that match a query, each
          with its exact version, from share.mulmocast.com.
  fetch   Get one part by its exact version and keep it in the local cache:
          its licence, its options and the import line that uses it.
  doctor  Say what this machine has of what the commands need: Node,
          puppeteer and its Chromium, WebGL 2, ffmpeg, and the font pages of
          --fonts.
  setup   Say how to install what is missing, and change nothing. With
          --install, put Puppeteer 25 and Chrome Headless Shell in a directory
          of their own: MULMO3D_HOME, or ~/.mulmo3d. FFmpeg is not installed:
          that is done by hand.
  docs    Show the documentation, or one topic of it.
  examples
          Show example scripts, or those of one topic.

Options:
  -o, --output <path>  Where to write. An existing file is never overwritten.
  --meter              benchmark only. Measure brightness without overlays. Includes profiling.
  --profile            benchmark only. Capture renderer CPU phases and GPU time when available.
  --preview FILE.html  With render --evidence, inspect object bounds and occlusion offline.
  --trace N            WebGPU still path tracing, 1 to 512 samples per pixel.
  --evidence           Save matching frame.json beside each colour PNG with camera, object IDs, bounds and visibility.
                       With --times, compare visibility changes and PNG equality at repeated times.
  --supersample 2|4    Draw render/movie at 2× or 4× per axis then reduce to output size (16 MiPixel limit).
  --width <pixels>     Frame width (default 1280).
  --height <pixels>    Frame height (default 720).
                       storyboard, compare, analyze-motion, review: of one
                       frame of the sheet (default 384 x 216, at least 128 x 72, at
                       most 2048 a side). All their frames together are at
                       most 12,000,000 pixels, and a sheet 16,000,000.
  --frames <count>     storyboard, compare, analyze-motion, review: how many
                       frames of the motion, 2 to 32.
  --around <frame>     storyboard, compare: consecutive movie frames centred
                       on a zero-based index from time 0, in place of --times.
                       Use an odd --frames from 3 to 31 (default 5). Clip at
                       the ends, using the longer motion for compare. A still
                       has frame 0 only. --json includes frameNumbers and fps.
  --fps <rate>         bake-physics, movie or --around: frames per second, 1 to 60 (24 by
                       default). Frame i is sampled at i / fps seconds.
  --times <a,b,…>      The times to draw, in seconds. storyboard, compare,
                       analyze-motion, review: 1 to 32 of them, each later
                       than the one before, in place of --frames.
  --columns <count>    storyboard, compare, review: the frames (compare: the
                       pairs) in a row of the sheet (default 3, compare 1).
  --crop <x,y,w,h>     review, audition: show the same rectangle at 1:1 on
                       each sheet. Give whole pixels from the top left of the
                       full frame, at least 128 x 72. Full render limits apply.
  --brief <text>       review, audition: what the scene is for, as the reviewer reads
                       it. Leave the change, and both file names, out of it.
  --seed <number>      review, audition: a whole number from 0 to 4294967295 that
                       decides the order: the same seed, the same pair.
  --from-key <file>    refine: the previous review or audition key.
  --key <file.json>    review, audition, refine: where the seed and the order are written,
                       outside the pair's directory. verdict: that file, to
                       unblind the recorded answer.
  --pick <A-F>         verdict: the sheet that serves the brief better.
  --reason <text>      verdict: why, in the reviewer's words.
  --subject <name>     analyze-motion: the named object to report.
  --fonts <dir>        A local directory of font pages, for text { font "…" }.
  --geometry NAME=PATH  Supply a named M3D1 binary mesh, repeatable.
  --bundle-geometry FILE  check only: save a portable script with local meshes embedded.
  --backend webgl|webgpu
                       render, movie and benchmark default to WebGL in Chromium. The
                       experimental WebGPU preview uses Node and the webgpu
                       package without Chromium. Use the matching
                       mulmo3d-webgpu.mjs. Passes and impostors require WebGL.
  --volume-cache FILE  Replay a local PLM1 density bake in one smoke or steam volume (render, inspect, movie).
  --vertex-cache FILE  Use local fixed-topology frames with check, render, inspect, movie, storyboard or analyze-motion.
  --current VX,VZ    World-space water flow in m/s for --engine buoyancy.
  --vortex X,Z,R,V   Swirl at X,Z reaching signed speed V m/s at radius R metres.
  --ball-density N   Ball density for --engine buoyancy (50..25000 kg/m³, default 500).
  --physics-window   Read only requested intervals and endpoints of a local .m3p take.
                     --times skips gaps. Auto-framing uses the retained poses.
  --physics FILE    Replay .physics or .m3p (M3P2) with render, inspect or movie.
  --impostors FILE  Use a baked .imp atlas bundle for render or movie.
                    The scene must contain matching impostor prototypes.
  --texture NAME=PATH  Supply a named local PNG, e.g. --texture wall.png=wall.png.
                       Repeat for different names. Each PNG is at most 4 MB,
                       2048 per side and 3 million pixels. The 128 MiB decoded
                       budget includes all imported pictures.
  --model <file.glb>   One explicit local static GLB for check, render or movie.
                       Match the basename in model "file.glb". Max 12 MB.
                       Embed textures as PNG for native WebGPU.
  --terrain <file.zip> A local terrain ZIP (height.f32, surface.u8 and
                       terrain.json), for the script's own terrain { … }: at
                       most 12 MB. Not with an imported terrain part, which
                       brings its own.
  --pass <name>        render: draw each frame as one of
                         depth      16-bit grey, nearer the brighter, spread
                                    between the frame's nearest and farthest
                                    (printed beside the file); 0 is nothing
                         normals    camera-space normals, as n / 2 + 0.5
                         object-id  each named object in its own colour
                         shadows    white in the light, black in shadow
                         lighting   the frame with every lit surface white
  --depth-range <near>,<far>
                       render --pass depth: the depths the greys are spread
                       between, so the frames of --times share one scale.
  --json               check, inspect, breakdown, benchmark, storyboard, compare,
                       analyze-motion, review, verdict, doctor, search,
                       fetch, bake-physics: answer as JSON.
  --legacy             Check an archived scene with playback syntax (check only).
  --offline            Ask nothing of the network: an imported part must be
                       in the cache already (mulmo3d fetch), and search fails.
  -h, --help           Show this help.

A script's import "author/slug@1.0" as Alias lines are resolved before any
command reads it: each part is fetched once from share.mulmocast.com and kept
in MULMO3D_CACHE_DIR, or this user's cache directory. Imported parts can
each bring a different PNG, up to 128 MiB of decoded pixels together. A
terrain part cannot share a scene with a textured part. Its survey
(a ZIP) is fetched and kept with it. A script with no import asks nothing of
the network, and --offline never does.

check, audio and verdict need nothing but Node 22 or later. render, inspect,
movie, storyboard, compare, analyze-motion, review, breakdown and benchmark's frames
normally need Puppeteer 25 and a browser: mulmo3d setup --install
installs both (see setup above). movie also needs ffmpeg on the PATH,
installed by hand. A video file is an export: run movie only when one is
explicitly asked for, and look at a scene with render, and at its motion with
storyboard: neither it, compare nor analyze-motion writes a video.

An agent starts with mulmo3d docs and mulmo3d examples, for the language and
the commands, and with mulmo3d doctor, then setup --install where a browser
is missing.
`;

/** Which options take a value, and which commands take each. */
const VALUED: Record<string, readonly Command[]> = {
  axis: ["boundary"],
  step: ["boundary"],
  threshold: ["boundary"],
  backend: ["render", "movie", "benchmark", "inspect"],
  engine: ["bake-physics"],
  current: ["bake-physics"],
  vortex: ["bake-physics"],
  "ball-density": ["bake-physics"],
  preview: ["bake-physics", "benchmark", "render"],
  "volume-cache": ["render", "inspect", "movie"],
  "vertex-cache": [
    "check",
    "render",
    "inspect",
    "movie",
    "storyboard",
    "analyze-motion",
  ],
  physics: ["render", "movie", "inspect"],
  impostors: ["render", "movie"],
  output: [
    "bake-physics",
    "impostor",
    "breakdown",
    "boundary",
    "render",
    "movie",
    "audio",
    ...SHEETS,
    "review",
    "audition",
    "refine",
  ],
  time: ["boundary", "render", "inspect", "breakdown"],
  times: ["render", "benchmark", ...REVIEWS],
  frames: REVIEWS,
  columns: [...SHEETS, "review", "audition"],
  subject: ["analyze-motion"],
  crop: ["review", "audition"],
  brief: ["review", "audition"],
  seed: ["review", "audition", "refine"],
  "from-key": ["refine"],
  key: ["review", "audition", "verdict", "refine"],
  pick: ["verdict"],
  reason: ["verdict"],
  fps: ["bake-physics", "movie", ...SHEETS],
  around: SHEETS,
  start: ["movie", "audio"],
  end: ["movie", "audio"],
  width: [
    "boundary",
    "render",
    "movie",
    "inspect",
    "breakdown",
    "benchmark",
    ...REVIEWS,
  ],
  height: [
    "boundary",
    "render",
    "movie",
    "inspect",
    "breakdown",
    "benchmark",
    ...REVIEWS,
  ],
  fonts: SCENES,
  terrain: SCENES,
  model: ["check", "render", "movie"],
  geometry: SCENES,
  "bundle-geometry": ["check"],
  texture: SCENES,
  trace: ["render"],
  supersample: ["render", "movie"],
  pass: ["render"],
  "depth-range": ["render"],
};
const FLAGS: Record<string, readonly Command[]> = {
  json: [
    "bake-physics",
    "check",
    "inspect",
    "breakdown",
    "benchmark",
    ...REVIEWS,
    "verdict",
    "refine",
  ],
  "inputs-only": ["bake-physics"],
  meter: ["benchmark"],
  profile: ["benchmark"],
  "physics-window": ["render", "inspect", "movie"],
  evidence: ["render"],
  legacy: ["check"],
  offline: SCENES,
};

/** The longest motion the engine plays, in seconds. */
const MOST_SECONDS = 300;
export const MOST_TIMES = 64;
export const MOST_FRAMES = MOST_SECONDS * 60;
const LEAST_SIDE = 16;
const MOST_SIDE = 4096;
/** storyboard, compare, analyze-motion: the frames of one run, the least a
 *  frame of a sheet is still read at and the most its side may be, the
 *  pixels of all of them together (both scripts of compare), and the longest
 *  side of a sheet. */
export const MOST_REVIEW_FRAMES = 32;
const LEAST_TILE = [128, 72] as const;
const DEFAULT_TILE = [384, 216] as const;
export const MOST_TILE_SIDE = 2048;
export const MOST_REVIEW_PIXELS = 12_000_000;
export const MOST_SHEET_SIDE = 8192;
const MOST_COLUMNS = 12;
/** What ./sheet makes of the frames, so that a sheet it would refuse is
 *  refused here, before a frame is drawn: the most pixels of a sheet, and
 *  its margin, the gutter between its cells, the gap between the two tiles
 *  of a pair, and the rail above a tile (by the tile's width). They are
 *  ./sheet's own (which this file does not load: it reads PNGs), and
 *  test/test_cli_times.ts holds the two together. */
export const MOST_SHEET_PIXELS = 16_000_000;
const SHEET_MARGIN = 16;
const SHEET_GUTTER = 12;
const SHEET_PAIR_GAP = 4;
const sheetRail = (width: number): number => (width >= 160 ? 24 : 13);

/** The pixels of the sheet ./sheet makes: `count` cells, `columns` in a row,
 *  each one tile or the two of a pair. */
export function sheetSize(
  count: number,
  scenes: number,
  width: number,
  height: number,
  columns: number,
): [number, number] {
  const across = Math.min(columns, count);
  const down = Math.ceil(count / across);
  const cell = scenes === 2 ? width * 2 + SHEET_PAIR_GAP : width;
  return [
    SHEET_MARGIN * 2 + across * cell + (across - 1) * SHEET_GUTTER,
    SHEET_MARGIN * 2 +
      down * (sheetRail(width) + height) +
      (down - 1) * SHEET_GUTTER,
  ];
}

/** Refuses frames that are more than a review draws, before any is drawn:
 *  `count` frames of each of `scenes` scripts, `columns` in a row of a sheet
 *  (none for analyze-motion, which writes no sheet). */
export function checkReviewSize(
  count: number,
  scenes: number,
  width: number,
  height: number,
  columns?: number,
): void {
  const pixels = count * scenes * width * height;
  if (pixels > MOST_REVIEW_PIXELS)
    throw new UsageError(
      `${count * scenes} frames of ${width}x${height} are ${pixels} pixels, more than ${MOST_REVIEW_PIXELS}: lower --frames, --width or --height`,
    );
  if (columns === undefined) return;
  const wide = Math.min(columns, count) * scenes * width;
  const high = Math.ceil(count / columns) * height;
  if (wide > MOST_SHEET_SIDE || high > MOST_SHEET_SIDE)
    throw new UsageError(
      `the sheet would be about ${wide}x${high}, over ${MOST_SHEET_SIDE} pixels a side: change --columns, or lower --frames, --width or --height`,
    );
  // (The limits above are the nearer ones for the tiles a review draws:
  // this is ./sheet's own, so that none it would refuse is drawn first.)
  const [sheetWidth, sheetHeight] = sheetSize(
    count,
    scenes,
    width,
    height,
    columns,
  );
  if (sheetWidth * sheetHeight > MOST_SHEET_PIXELS)
    throw new UsageError(
      `the sheet would be ${sheetWidth}x${sheetHeight}, more than ${MOST_SHEET_PIXELS} pixels: change --columns, or lower --frames, --width or --height`,
    );
}

function countOf(name: string, text: string, least: number, most: number) {
  const value = numberOf(name, text);
  if (!Number.isInteger(value) || value < least || value > most)
    throw new UsageError(
      `--${name} is a whole number from ${least} to ${most}`,
    );
  return value;
}

function numberOf(name: string, text: string): number {
  const value = text.trim() === "" ? NaN : Number(text);
  if (!Number.isFinite(value))
    throw new UsageError(`--${name} takes a number, not "${text}"`);
  return value;
}

function secondsOf(name: string, text: string): number {
  const value = numberOf(name, text);
  if (value < 0 || value > MOST_SECONDS)
    throw new UsageError(`--${name} is from 0 to ${MOST_SECONDS} seconds`);
  return value;
}

function sideOf(name: string, text: string): number {
  const value = numberOf(name, text);
  if (!Number.isInteger(value) || value < LEAST_SIDE || value > MOST_SIDE)
    throw new UsageError(
      `--${name} is a whole number of pixels from ${LEAST_SIDE} to ${MOST_SIDE}`,
    );
  return value;
}

const isCommand = (word: string | undefined): word is Command =>
  (COMMANDS as readonly string[]).includes(word ?? "");

/** The command line as options, or "help" where help was asked for. Throws
 *  a `UsageError` for anything it cannot take as written. */
export function parseArgs(argv: readonly string[]): CliOptions | "help" {
  if (argv.includes("--help") || argv.includes("-h") || argv[0] === "help")
    return "help";
  const [command, ...rest] = argv;
  if (command === undefined) throw new UsageError("no command given");
  if (!isCommand(command))
    throw new UsageError(
      `unknown command "${command}" (one of ${COMMANDS.join(", ")})`,
    );
  const embedAtlas = command === "impostor" && rest[0] === "embed";
  if (command === "impostor" && rest.shift() !== "bake" && !embedAtlas)
    throw new UsageError("use impostor bake scene.shape -o scene.imp");
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const geometries = new Map<string, string>();
  const textures = new Map<string, string>();
  const files: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "-o" || word.startsWith("--")) {
      const [name = "", inline] =
        word === "-o" ? ["output"] : word.slice(2).split(/=(.*)/s, 2);
      const takes = VALUED[name] ?? FLAGS[name];
      if (!takes) throw new UsageError(`unknown option ${word}`);
      if (!takes.includes(command))
        throw new UsageError(`${command} takes no --${name}`);
      if (values.has(name) || flags.has(name))
        throw new UsageError(`--${name} is given twice`);
      if (name in FLAGS) {
        if (inline !== undefined)
          throw new UsageError(`--${name} takes no value`);
        flags.add(name);
        continue;
      }
      const value = inline ?? rest[++i];
      if (value === undefined || value === "")
        throw new UsageError(`--${name} needs a value`);
      if (name === "texture" || name === "geometry") {
        const slots = name === "texture" ? textures : geometries;
        const split = value.indexOf("="),
          slot = value.slice(0, split);
        if (
          split < 1 ||
          split === value.length - 1 ||
          !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(slot)
        )
          throw new UsageError(
            "--" +
              name +
              " needs NAME=PATH (a name of up to 64 letters, digits, spaces, . _ - starting with a letter or digit)",
          );
        if (slots.has(slot))
          throw new UsageError("--" + name + " " + slot + " is given twice");
        slots.set(slot, value.slice(split + 1));
      } else values.set(name, value);
      continue;
    }
    if (word.startsWith("-") && word !== "-")
      throw new UsageError(`unknown option ${word}`);
    files.push(word);
  }
  const [file, second, third] = files;
  if (command === "refine" && (files.length !== 2 || files.includes("-")))
    throw new UsageError(
      "refine needs the previous review directory and a revised .shape file",
    );
  const pair =
    command === "compare" || command === "review" || command === "refine";
  if (file === undefined || file === "-")
    throw new UsageError(
      command === "verdict"
        ? "verdict needs the directory of a review: verdict pair --pick A"
        : `${command} needs a .shape file`,
    );
  if (pair && (second === undefined || second === "-"))
    throw new UsageError(
      `${command} needs two .shape files: ${command} before.shape after.shape`,
    );
  const audition = command === "audition";
  if (audition && (files.length < 2 || files.length > 6 || files.includes("-")))
    throw new UsageError("audition needs 2 to 6 .shape files");
  const extra = audition ? undefined : pair ? third : second;
  if (extra !== undefined)
    throw new UsageError(
      `${command} takes ${pair ? "two files" : command === "verdict" ? "one directory" : "one file"}, not "${extra}" too`,
    );

  const text = (name: string): string | undefined => values.get(name);
  const out = text("output");
  if (
    VALUED.output?.includes(command) &&
    out === undefined &&
    !(command === "breakdown" && flags.has("json"))
  )
    throw new UsageError(`${command} needs -o <path>`);

  const options: CliOptions = {
    command,
    file,
    json: flags.has("json"),
    legacy: flags.has("legacy"),
    offline: flags.has("offline"),
    fps: 24,
    start: 0,
    width: 1280,
    height: 720,
    ...(out === undefined ? {} : { out }),
    ...(audition ? { candidates: files } : {}),
    ...(pair && second !== undefined ? { after: second } : {}),
  };
  if (embedAtlas) {
    if (!/\.shape$/i.test(out ?? ""))
      throw new UsageError("impostor embed writes a .shape file");
    options.embedAtlas = true;
  } else if (command === "impostor" && !/\.imp$/i.test(out ?? ""))
    throw new UsageError("impostor bake writes a .imp file");
  const backend = text("backend");
  if (backend !== undefined) {
    if (backend !== "webgl" && backend !== "webgpu")
      throw new UsageError("--backend takes webgl or webgpu");
    options.backend = backend;
  }
  if (backend === "webgpu") {
    const unsupported = ["pass", "depth-range", "impostors"].find((name) =>
      values.has(name),
    );
    if (unsupported)
      throw new UsageError(
        `--backend webgpu does not support --${unsupported}. Use --backend webgl`,
      );
  }
  if (flags.has("meter")) {
    if (backend === "webgpu")
      throw new UsageError("--meter requires --backend webgl");
    options.meter = true;
    options.profile = true;
  }
  if (flags.has("profile")) options.profile = true;
  if (flags.has("evidence")) {
    if (values.has("pass") || values.has("supersample"))
      throw new UsageError(
        "--evidence needs a colour render without --pass or --supersample",
      );
    options.evidence = true;
  }
  const engine = text("engine");
  if (engine !== undefined) {
    if (
      engine !== "builtin" &&
      engine !== "cannon" &&
      engine !== "physika" &&
      engine !== "buoyancy"
    )
      throw new UsageError(
        "--engine takes builtin, cannon, buoyancy or physika",
      );
    options.engine = engine;
  }
  for (const key of ["current", "vortex"] as const) {
    const raw = text(key);
    if (raw === undefined) continue;
    if (options.engine !== "buoyancy")
      throw new UsageError("--" + key + " needs --engine buoyancy");
    const values = raw.split(",").map((v) => numberOf(key, v));
    const [x, z, radius, speed] = values;
    const flow = (options.waterFlow ??= {});
    if (key === "current") {
      if (
        values.length !== 2 ||
        x === undefined ||
        z === undefined ||
        Math.hypot(x, z) > 50
      )
        throw new UsageError("--current needs VX,VZ with speed up to 50 m/s");
      flow.current = { vx: x, vz: z };
    } else {
      if (
        values.length !== 4 ||
        x === undefined ||
        z === undefined ||
        radius === undefined ||
        speed === undefined ||
        radius <= 0 ||
        radius > 1e6 ||
        Math.max(Math.abs(x), Math.abs(z)) > 1e6 ||
        Math.abs(speed) > 50
      )
        throw new UsageError(
          "--vortex needs X,Z,R,V within 1000000 m, positive radius and speed up to 50 m/s",
        );
      flow.vortex = { x, z, radius, speed };
    }
  }
  const density = text("ball-density");
  if (density !== undefined) {
    if (engine !== "buoyancy")
      throw new UsageError("--ball-density needs --engine buoyancy");
    options.ballDensity = numberOf("ball-density", density);
    if (options.ballDensity < 50 || options.ballDensity > 25000)
      throw new UsageError("--ball-density is from 50 to 25000 kg/m³");
  }
  if (flags.has("inputs-only")) {
    if (engine !== undefined || text("preview") !== undefined)
      throw new UsageError(
        "--inputs-only cannot be combined with --engine or --preview",
      );
    options.inputsOnly = true;
  }
  const preview = text("preview");
  if (preview !== undefined) {
    if (!/\.html$/i.test(preview))
      throw new UsageError("--preview needs an .html file");
    if (command === "render" && !options.evidence)
      throw new UsageError("render --preview needs --evidence");
    options.preview = preview;
    if (command === "benchmark") options.profile = true;
  }
  const volumeCache = text("volume-cache");
  if (volumeCache !== undefined) options.volumeCache = volumeCache;
  const vertexCache = text("vertex-cache");
  if (vertexCache !== undefined) options.vertexCache = vertexCache;
  const physics = text("physics");
  if (physics !== undefined) options.physics = physics;
  if (flags.has("physics-window")) {
    if (!physics || !/[.]m3p$/i.test(physics))
      throw new UsageError("--physics-window needs --physics take.m3p");
    options.physicsWindow = true;
  }
  const impostors = text("impostors");
  if (impostors !== undefined) options.impostors = impostors;
  const review = REVIEWS.includes(command);
  if (command === "boundary") {
    const axis = text("axis") ?? "x";
    if (axis !== "x" && axis !== "y" && axis !== "z")
      throw new UsageError("--axis takes x, y or z");
    const step = numberOf("step", text("step") ?? "0.00001");
    const threshold = numberOf("threshold", text("threshold") ?? "0.001");
    if (!(
      Math.fround(step / 2) > 0 && Number.isFinite(Math.fround(1.5 * step))
    ))
      throw new UsageError("--step must be positive and finite");
    if (threshold < 0 || threshold > 1)
      throw new UsageError("--threshold must be between 0 and 1");
    options.time = secondsOf("time", text("time") ?? "0");
    options.boundary = { axis, step, threshold };
    options.width = 640;
    options.height = 360;
  }
  if (review) [options.width, options.height] = DEFAULT_TILE;
  if (geometries.size) options.geometries = Object.fromEntries(geometries);
  const bundle = text("bundle-geometry");
  if (bundle !== undefined) {
    if (!geometries.size)
      throw new UsageError("--bundle-geometry needs --geometry");
    if (options.vertexCache)
      throw new UsageError("--bundle-geometry cannot embed a vertex cache");
    options.bundleGeometry = bundle;
  }
  if (textures.size) options.textures = Object.fromEntries(textures);
  const fonts = text("fonts");
  if (fonts !== undefined) options.fonts = fonts;
  const model = text("model");
  if (model !== undefined) options.model = model;
  const terrain = text("terrain");
  if (terrain !== undefined) options.terrain = terrain;
  const width = text("width");
  if (width !== undefined) options.width = sideOf("width", width);
  const height = text("height");
  if (height !== undefined) options.height = sideOf("height", height);
  const start = text("start");
  if (start !== undefined) options.start = secondsOf("start", start);
  const end = text("end");
  if (end !== undefined) {
    options.end = secondsOf("end", end);
    if (options.end <= options.start)
      throw new UsageError("--end must be after --start");
  }
  const fps = text("fps");
  if (fps !== undefined) {
    if (
      command !== "movie" &&
      command !== "bake-physics" &&
      !values.has("around")
    )
      throw new UsageError(`${command} takes no --fps without --around`);
    options.fps = numberOf("fps", fps);
    if (command === "bake-physics" && !Number.isInteger(options.fps))
      throw new UsageError("bake-physics needs a whole --fps");
    if (options.fps < 1 || options.fps > 60)
      throw new UsageError("--fps is from 1 to 60");
  }

  const timesOf = (given: string): number[] => {
    const times = given.split(",").map((one) => secondsOf("times", one));
    if (times.length > MOST_TIMES)
      throw new UsageError(`--times takes at most ${MOST_TIMES} times`);
    return times;
  };
  if (command === "breakdown") {
    options.time = secondsOf("time", text("time") ?? "0");
    if (out !== undefined && !/\.html$/i.test(out))
      throw new UsageError("breakdown writes a .html file: -o comparison.html");
  }
  if (command === "benchmark") {
    const times = text("times");
    if (times !== undefined) options.times = timesOf(times);
  }
  if (command === "render") {
    const time = text("time");
    const times = text("times");
    if (time !== undefined && times !== undefined)
      throw new UsageError("give --time or --times, not both");
    if (
      (options.volumeCache || options.vertexCache || options.physics) &&
      /[.]html$/i.test(out ?? "")
    ) {
      if (
        time !== undefined ||
        times !== undefined ||
        options.backend === "webgpu" ||
        options.physicsWindow ||
        options.evidence ||
        text("pass") ||
        text("supersample") ||
        text("impostors")
      )
        throw new UsageError(
          "Replay HTML requires the full WebGL timeline without passes, evidence, impostors or supersampling",
        );
      options.replayHtml = true;
    } else if (times === undefined) {
      options.time = time === undefined ? 0 : secondsOf("time", time);
      if (!/\.png$/i.test(out ?? ""))
        throw new UsageError("render --time writes a .png file: -o frame.png");
    } else {
      options.times = timesOf(times);
    }
  }
  const trace = text("trace");
  if (trace !== undefined) {
    if (
      backend !== "webgpu" ||
      options.times ||
      options.evidence ||
      options.physics ||
      options.vertexCache ||
      options.volumeCache ||
      values.has("supersample") ||
      values.has("pass")
    )
      throw new UsageError(
        "--trace requires a single --backend webgpu colour PNG without passes, evidence, caches or supersampling",
      );
    options.trace = countOf("trace", trace, 1, 512);
    const pixels = options.width * options.height;
    if (pixels > 4 * 1024 * 1024 || pixels * options.trace > 512 * 1024 * 1024)
      throw new UsageError(
        "--trace exceeds 4 MiPixels or 512 Mi pixel-samples",
      );
  }
  const sampling = text("supersample");
  if (sampling !== undefined) {
    if ((sampling !== "2" && sampling !== "4") || text("pass") !== undefined)
      throw new UsageError(
        "--supersample takes 2 or 4 for colour output without --pass",
      );
    const scale = sampling === "4" ? 4 : 2;
    if (options.width * options.height * scale * scale > MOST_SIDE * MOST_SIDE)
      throw new UsageError(
        `--supersample ${scale} exceeds the 16 MiPixel drawing budget`,
      );
    if (Math.max(options.width, options.height) * scale > 8192)
      throw new UsageError(
        "--supersample exceeds 8192 pixels on one drawing axis",
      );
    options.supersample = scale;
  }
  if (command === "render") {
    const pass = text("pass");
    if (pass !== undefined) {
      if (!(PASSES as readonly string[]).includes(pass))
        throw new UsageError(
          `unknown --pass "${pass}" (one of ${PASSES.join(", ")})`,
        );
      options.pass = pass as Pass;
    }
    const range = text("depth-range");
    if (range !== undefined) {
      if (options.pass !== "depth")
        throw new UsageError("--depth-range goes with --pass depth");
      const [near, far, extra] = range
        .split(",")
        .map((one) => numberOf("depth-range", one));
      if (
        near === undefined ||
        far === undefined ||
        extra !== undefined ||
        near < 0 ||
        far <= near
      )
        throw new UsageError(
          "--depth-range is two depths, the nearer first: --depth-range 2,10",
        );
      options.depthRange = [near, far];
    }
  }
  if (command === "inspect") {
    const time = text("time");
    options.time = time === undefined ? 0 : secondsOf("time", time);
  }
  if (command === "movie") {
    if (!/\.mp4$/i.test(out ?? ""))
      throw new UsageError("movie writes a .mp4 file: -o movie.mp4");
    if (options.width % 2 !== 0 || options.height % 2 !== 0)
      throw new UsageError("movie needs an even --width and --height");
  }
  if (review) {
    if (options.width < LEAST_TILE[0] || options.height < LEAST_TILE[1])
      throw new UsageError(
        `${command} draws frames of at least ${LEAST_TILE[0]}x${LEAST_TILE[1]}: smaller ones cannot be read`,
      );
    if (options.width > MOST_TILE_SIDE || options.height > MOST_TILE_SIDE)
      throw new UsageError(
        `${command} draws frames of at most ${MOST_TILE_SIDE} pixels a side`,
      );
    const frames = text("frames");
    const times = text("times");
    const around = text("around");
    if (around !== undefined && times !== undefined)
      throw new UsageError("give --around or --times, not both");
    if (frames !== undefined && times !== undefined)
      throw new UsageError("give --frames or --times, not both");
    if (times !== undefined) {
      options.times = timesOf(times);
      if (options.times.length > MOST_REVIEW_FRAMES)
        throw new UsageError(
          `${command} --times takes at most ${MOST_REVIEW_FRAMES} times`,
        );
      // A sheet reads left to right as the motion runs, and what moves
      // between two frames is between one time and a later one.
      options.times.forEach((time, index, all) => {
        const last = all[index - 1];
        if (last !== undefined && time <= last)
          throw new UsageError(
            `${command} --times are each later than the one before: ${time} follows ${last}`,
          );
      });
    } else if (around !== undefined) {
      options.around = countOf("around", around, 0, MOST_FRAMES - 1);
      options.frames =
        frames === undefined
          ? 5
          : countOf("frames", frames, 3, MOST_REVIEW_FRAMES - 1);
      if (options.frames % 2 === 0)
        throw new UsageError("--around needs an odd --frames from 3 to 31");
    } else {
      options.frames =
        frames === undefined
          ? command === "analyze-motion"
            ? 16
            : 8
          : countOf("frames", frames, 2, MOST_REVIEW_FRAMES);
    }
    const sheet = SHEETS.includes(command);
    const blind = command === "review" || audition;
    if (sheet || blind) {
      const columns = text("columns");
      options.columns =
        columns === undefined
          ? command === "compare"
            ? 1
            : 3
          : countOf("columns", columns, 1, MOST_COLUMNS);
      if (sheet && !/\.png$/i.test(out ?? ""))
        throw new UsageError(`${command} writes a .png file: -o sheet.png`);
    }
    const subject = text("subject");
    if (subject !== undefined) options.subject = subject;
    const count = options.times?.length ?? (options.frames as number);
    const crop = text("crop");
    if (crop !== undefined) {
      const fields = crop.split(",").map((f) => f.trim());
      if (fields.length !== 4 || !fields.every((f) => /^\d+$/.test(f)))
        throw new UsageError(
          "--crop needs x,y,width,height in whole pixels from the top left",
        );
      const [x, y, width, height] = fields.map(Number) as [
        number,
        number,
        number,
        number,
      ];
      if (width < LEAST_TILE[0] || height < LEAST_TILE[1])
        throw new UsageError(
          `--crop needs at least ${LEAST_TILE[0]}x${LEAST_TILE[1]} pixels`,
        );
      if (x + width > options.width || y + height > options.height)
        throw new UsageError(
          `--crop must fit inside the ${options.width}x${options.height} frame`,
        );
      options.crop = { x, y, width, height };
    }
    // Every candidate costs a full render even for a close look. Only the
    // output sheet's layout and memory limits use the cropped dimensions.
    if (blind)
      checkReviewSize(count, files.length, options.width, options.height);
    // --around may be clipped to fewer frames. Its actual size is checked
    // after resolving the duration, still before opening a browser.
    if (options.around === undefined)
      checkReviewSize(
        count,
        pair && !blind ? 2 : 1,
        options.crop?.width ?? options.width,
        options.crop?.height ?? options.height,
        options.columns,
      );
  }
  const wordsOf = (name: string): string | undefined => {
    const given = text(name);
    if (given === undefined) return undefined;
    const words = given.trim();
    if (words === "") throw new UsageError(`--${name} needs words`);
    if (words.length > MOST_WORDS)
      throw new UsageError(
        `--${name} is at most ${MOST_WORDS} characters, not ${words.length}`,
      );
    return words;
  };
  const keyOf = (): string | undefined => {
    const key = text("key");
    if (key !== undefined && !/\.json$/i.test(key))
      throw new UsageError(`${command} --key is a .json file: --key key.json`);
    return key;
  };
  if (command === "review" || audition) {
    const brief = wordsOf("brief");
    if (brief === undefined)
      throw new UsageError(
        command +
          ' needs --brief "…": what the scene is for, as the reviewer reads it',
      );
    options.brief = brief;
  }
  if (command === "refine") {
    const from = text("from-key");
    if (!from || !/\.json$/i.test(from))
      throw new UsageError("refine needs --from-key <previous.json>");
    options.fromKey = from;
  }
  if (command === "review" || audition || command === "refine") {
    const key = keyOf();
    if (key === undefined)
      throw new UsageError(
        command +
          " needs --key <file.json>: where the order is kept from the reviewer",
      );
    options.key = key;
    const seed = text("seed");
    if (seed !== undefined) options.seed = countOf("seed", seed, 0, MOST_SEED);
  }
  if (command === "verdict") {
    const pick = text("pick");
    const reason = wordsOf("reason");
    const key = keyOf();
    if (pick !== undefined) {
      if (!/^[A-F]$/.test(pick))
        throw new UsageError(
          `--pick is A or B for a pair, A through F for an audition, not "${pick}"`,
        );
      if (reason === undefined)
        throw new UsageError('verdict --pick needs --reason "…": why');
      options.pick = pick as NonNullable<CliOptions["pick"]>;
      options.reason = reason;
    } else if (reason !== undefined)
      throw new UsageError("verdict --reason goes with --pick A or --pick B");
    else if (key === undefined)
      throw new UsageError(
        "verdict needs --pick A or --pick B to record an answer, or --key <file.json> to unblind one",
      );
    if (key !== undefined) options.key = key;
  }
  if (command === "audio" && !/\.wav$/i.test(out ?? ""))
    throw new UsageError("audio writes a .wav file: -o audio.wav");
  return options;
}
