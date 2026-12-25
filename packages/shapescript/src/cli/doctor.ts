// `mulmo3d doctor` and `mulmo3d setup`: what this machine has of what the
// commands need, and the one thing the command line can put there itself.
//
// `doctor` only looks: Node, Puppeteer, a browser that is really started and
// asked for WebGL 2 (through ./frames, so it is the browser `render` would
// draw with), ffmpeg and a `--fonts` directory. `setup` says what is missing
// and installs nothing unless it is given `--install`; then it puts Puppeteer
// 25 and Chrome Headless Shell in a directory of the user's own
// (`runtimeDirectory`), never in the project the command is run from, and
// runs no package's install script. ffmpeg is not installed: it is said how.
//
// NODE-ONLY.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { FONT_PAGE_FILE } from "../render/fonts";
import {
  RUNTIME_RECORD,
  resolveRuntime,
  runtimeDirectory,
  withBrowser,
} from "./frames";
import type { CliDeps } from "./main";

type Deps = Pick<CliDeps, "stdout" | "stderr" | "cwd">;

export type DoctorStatus = "ok" | "warn" | "fail";

export interface DoctorCheck {
  name: "node" | "puppeteer" | "browser" | "ffmpeg" | "fonts";
  status: DoctorStatus;
  detail: string;
  /** What to do about it. */
  fix?: string;
}

export interface DoctorReport {
  /** Whether no check failed. A missing ffmpeg is a warning: only `movie`
   *  needs it. */
  ok: boolean;
  /** Which commands can run here. */
  commands: { check: boolean; audio: boolean; render: boolean; movie: boolean };
  /** `setup --install`'s directory. */
  runtime: string;
  checks: DoctorCheck[];
}

/** What a process answered. Never thrown: `missing` is a command not found. */
export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
  missing: boolean;
}

/** What drawing found, as far as it got. */
export interface Drawing {
  puppeteer?: { version: string | null; from: string; entry: string };
  /** A PUPPETEER_EXECUTABLE_PATH that names no file. */
  brokenPath?: string;
  browser?: {
    version: string;
    from: string;
    executablePath?: string;
    /** The WebGL renderer, as the browser names it. */
    renderer: string;
    software: boolean;
  };
  /** Why there is no Puppeteer, or no browser with WebGL 2. */
  problem?: string;
}

/** The machine, as much of it as is asked: stood in for in the tests. */
export interface DoctorSystem {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  /** `process.versions.node`. */
  nodeVersion: string;
  run: (
    command: string,
    args: string[],
    options: {
      cwd?: string;
      env?: NodeJS.ProcessEnv;
      shell?: boolean;
      timeout?: number;
      /** Told what the process writes, as it writes it. */
      said?: (text: string) => void;
    },
  ) => Promise<Ran>;
  drawing: (cwd: string, env: NodeJS.ProcessEnv) => Promise<Drawing>;
}

const USAGE = `Usage:
  mulmo3d doctor [--json] [--fonts <dir>]
  mulmo3d setup [--install] [--json]

doctor  Report what this machine has of what mulmo3d needs: Node, Puppeteer,
        a browser with WebGL 2 (started for real), ffmpeg and, with --fonts,
        a directory of font pages. Exit code 1 when check, audio or render
        cannot run.
setup   Say what is missing. With --install, download Puppeteer 25 and Chrome
        Headless Shell into a directory of your own (MULMO3D_HOME, by default
        ~/.mulmo3d): nothing is written where the command is run.
`;

const NODE_MAJOR = 22;
const PUPPETEER_MAJOR = 25;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const run: DoctorSystem["run"] = (command, args, options) =>
  new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (code: number | null, missing: boolean): void => {
      if (done) return;
      done = true;
      resolve({ code, stdout, stderr, missing });
    };
    try {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        shell: options.shell ?? false,
        timeout: options.timeout,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
        options.said?.(chunk.toString());
      });
      child.on("error", (error) => {
        stderr += messageOf(error);
        finish(null, (error as { code?: unknown }).code === "ENOENT");
      });
      child.on("close", (code) => finish(code, false));
    } catch (error) {
      stderr += messageOf(error);
      finish(null, false);
    }
  });

/** The version in the `package.json` of the package `entry` is a file of. */
function packageVersion(entry: string, name: string): string | null {
  for (let dir = path.dirname(entry); ; dir = path.dirname(dir)) {
    try {
      const manifest = JSON.parse(
        readFileSync(path.join(dir, "package.json"), "utf8"),
      ) as { name?: unknown; version?: unknown };
      if (manifest.name === name)
        return typeof manifest.version === "string" ? manifest.version : null;
    } catch {
      // No manifest here.
    }
    if (dir === path.dirname(dir)) return null;
  }
}

/** Starts the browser `render` would, on an empty page, and asks it. */
const drawing: DoctorSystem["drawing"] = async (cwd, env) => {
  const found: Drawing = {};
  try {
    const runtime = await resolveRuntime({ cwd, env });
    found.puppeteer = {
      version: packageVersion(runtime.entry, "puppeteer"),
      from: runtime.from,
      entry: runtime.entry,
    };
    if (runtime.brokenPath) found.brokenPath = runtime.brokenPath;
    found.browser = await withBrowser(runtime, async (browser, started) => {
      const page = await browser.newPage();
      const renderer = await page.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl2");
        if (!gl) return null;
        const named = gl.getExtension("WEBGL_debug_renderer_info");
        return String(
          gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        );
      });
      if (renderer === null) return null;
      return {
        version: await browser.version(),
        from: started.from,
        ...(started.executablePath
          ? { executablePath: started.executablePath }
          : {}),
        renderer,
        software:
          started.args.length > 0 ||
          /swiftshader|llvmpipe|software/i.test(renderer),
      };
    });
  } catch (error) {
    found.problem = messageOf(error);
  }
  return found;
};

const SYSTEM = (): DoctorSystem => ({
  env: process.env,
  platform: process.platform,
  nodeVersion: process.versions.node,
  run,
  drawing,
});

/** How to get ffmpeg here. It is the user's to install. */
export function ffmpegGuidance(platform: NodeJS.Platform): string {
  const how =
    platform === "darwin"
      ? "brew install ffmpeg"
      : platform === "win32"
        ? "winget install ffmpeg"
        : "sudo apt install ffmpeg (Debian, Ubuntu), sudo dnf install ffmpeg (Fedora) or your distribution's own package";
  return `${how}, or a build from https://ffmpeg.org/download.html put on the PATH; then open a new terminal and run mulmo3d doctor again`;
}

const WHERE: Record<string, string> = {
  package: "beside mulmo3d",
  project: "where mulmo3d is run",
  setup: "mulmo3d setup",
  puppeteer: "Puppeteer's own download",
  PUPPETEER_EXECUTABLE_PATH: "PUPPETEER_EXECUTABLE_PATH",
};

function nodeCheck(system: DoctorSystem): DoctorCheck {
  const major = Number.parseInt(system.nodeVersion, 10);
  return major >= NODE_MAJOR
    ? { name: "node", status: "ok", detail: `Node ${system.nodeVersion}` }
    : {
        name: "node",
        status: "fail",
        detail: `Node ${system.nodeVersion}: mulmo3d needs ${NODE_MAJOR} or later`,
        fix: `install Node ${NODE_MAJOR} or later (https://nodejs.org)`,
      };
}

function drawingChecks(found: Drawing): DoctorCheck[] {
  const install =
    "mulmo3d setup --install (its own Puppeteer and browser, outside your project)";
  if (!found.puppeteer)
    return [
      {
        name: "puppeteer",
        status: "fail",
        detail: "Puppeteer is not installed: render and movie cannot draw",
        fix: install,
      },
      {
        name: "browser",
        status: "fail",
        detail: "not tried: there is no Puppeteer to start one",
        fix: install,
      },
    ];
  const { version, from, entry } = found.puppeteer;
  const major = version === null ? Number.NaN : Number.parseInt(version, 10);
  const puppeteer: DoctorCheck =
    major === PUPPETEER_MAJOR
      ? {
          name: "puppeteer",
          status: "ok",
          detail: `Puppeteer ${version} (${WHERE[from] ?? from}: ${entry})`,
        }
      : {
          name: "puppeteer",
          status: "warn",
          detail: `Puppeteer ${version ?? "of an unknown version"} (${WHERE[from] ?? from}: ${entry}): mulmo3d is tested with ${PUPPETEER_MAJOR}`,
          fix: `install puppeteer@${PUPPETEER_MAJOR} there`,
        };
  const broken = found.brokenPath
    ? `PUPPETEER_EXECUTABLE_PATH names ${found.brokenPath}, which is not a file`
    : null;
  if (!found.browser)
    return [
      puppeteer,
      {
        name: "browser",
        status: "fail",
        detail: found.problem ?? "no browser with WebGL 2 started",
        fix: broken
          ? `unset PUPPETEER_EXECUTABLE_PATH or point it at a Chrome that is there, or ${install}`
          : install,
      },
    ];
  const { browser } = found;
  const detail =
    `${browser.version} (${WHERE[browser.from] ?? browser.from}` +
    `${browser.executablePath ? `: ${browser.executablePath}` : ""}), WebGL 2 ` +
    `${browser.software ? "in software" : "on the GPU"} (${browser.renderer})`;
  return [
    puppeteer,
    broken
      ? {
          name: "browser",
          status: "warn",
          detail: `${broken}: it is passed over. ${detail}`,
          fix: "unset PUPPETEER_EXECUTABLE_PATH or point it at a Chrome that is there",
        }
      : { name: "browser", status: "ok", detail },
  ];
}

async function ffmpegCheck(system: DoctorSystem): Promise<DoctorCheck> {
  const ran = await system.run("ffmpeg", ["-version"], {
    env: system.env,
    timeout: 15_000,
  });
  if (ran.code === 0)
    return {
      name: "ffmpeg",
      status: "ok",
      detail: ran.stdout.split(/\r?\n/, 1)[0]?.trim() || "ffmpeg",
    };
  return {
    name: "ffmpeg",
    status: "warn",
    detail: ran.missing
      ? "ffmpeg is not on the PATH: movie cannot encode (check, audio and render do not need it)"
      : `ffmpeg does not run: ${(ran.stderr.trim() || `it ended with ${ran.code}`).slice(0, 300)}`,
    fix: ffmpegGuidance(system.platform),
  };
}

async function fontsCheck(
  fonts: string | undefined,
  cwd: string,
): Promise<DoctorCheck> {
  if (fonts === undefined)
    return {
      name: "fonts",
      status: "ok",
      detail:
        'no --fonts directory given: text { font "…" } is drawn in the built-in Latin outlines',
    };
  const directory = path.resolve(cwd, fonts);
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return {
      name: "fonts",
      status: "fail",
      detail: `--fonts ${fonts} is not a directory that can be read`,
      fix: "give the directory the font pages (notosansjp-400-0.bin …) are in",
    };
  }
  const pages = names.filter((name) => FONT_PAGE_FILE.test(name));
  if (!pages.length)
    return {
      name: "fonts",
      status: "warn",
      detail: `--fonts ${fonts} has no font page (a file such as notosansjp-400-0.bin)`,
      fix: "put the pages of the families your scripts name there",
    };
  const families = [
    ...new Set(pages.map((name) => name.slice(0, name.indexOf("-")))),
  ].sort();
  return {
    name: "fonts",
    status: "ok",
    detail: `--fonts ${fonts}: ${pages.length} pages (${families.join(", ")})`,
  };
}

async function examine(
  fonts: string | undefined,
  deps: Deps,
  system: DoctorSystem,
): Promise<DoctorReport> {
  const node = nodeCheck(system);
  const [drawn, ffmpeg, lettering] = await Promise.all([
    system.drawing(deps.cwd, system.env).then(drawingChecks),
    ffmpegCheck(system),
    fontsCheck(fonts, deps.cwd),
  ]);
  const checks = [node, ...drawn, ffmpeg, lettering];
  const engine = node.status !== "fail";
  const render = engine && drawn.every((each) => each.status !== "fail");
  return {
    ok: checks.every((each) => each.status !== "fail"),
    commands: {
      check: engine,
      audio: engine,
      render,
      movie: render && ffmpeg.status === "ok",
    },
    runtime: runtimeDirectory(system.env),
    checks,
  };
}

function describe(report: DoctorReport): string {
  const lines = report.checks.flatMap((each) => [
    `${each.status.padEnd(4)}  ${each.name.padEnd(9)}  ${each.detail}`,
    ...(each.fix ? [`${" ".repeat(17)}→ ${each.fix}`] : []),
  ]);
  const ready = Object.entries(report.commands)
    .map(([name, can]) => `${name} ${can ? "ready" : "not ready"}`)
    .join(", ");
  return `${lines.join("\n")}\n\n${ready}\n`;
}

/** Thrown for an install that stopped: said, and the run answers 1. */
class SetupError extends Error {}

/**
 * Puts Puppeteer and Chrome Headless Shell in `directory`, which is made
 * with a `package.json` of its own so npm works there and nowhere above it.
 * npm runs no install script (`--ignore-scripts`): the browser is fetched by
 * Puppeteer's own command, for the build that Puppeteer is pinned to, into
 * `directory` too. What the two say goes to stderr.
 */
async function install(
  directory: string,
  deps: Deps,
  system: DoctorSystem,
): Promise<void> {
  const said = (text: string): void => deps.stderr(text);
  await mkdir(directory, { recursive: true });
  const manifest = path.join(directory, "package.json");
  if (!existsSync(manifest))
    await writeFile(
      manifest,
      `${JSON.stringify({ name: "mulmo3d-runtime", private: true }, null, 2)}\n`,
    );
  const { PUPPETEER_EXECUTABLE_PATH: _unused, ...rest } = system.env;
  const env = Object.fromEntries(
    Object.entries(rest).filter(
      ([name]) => !/^PUPPETEER_.*SKIP_DOWNLOAD$/i.test(name),
    ),
  );

  deps.stderr(
    `mulmo3d: installing puppeteer@${PUPPETEER_MAJOR} in ${directory}\n`,
  );
  // (npm is a .cmd file on Windows, which only a shell starts. Every
  // argument is written here: none is the user's.)
  const npm = await system.run(
    "npm",
    [
      "install",
      `puppeteer@${PUPPETEER_MAJOR}`,
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ],
    { cwd: directory, env, shell: system.platform === "win32", said },
  );
  if (npm.code !== 0)
    throw new SetupError(
      npm.missing
        ? "npm is not on the PATH: it comes with Node (https://nodejs.org)"
        : `npm install failed (${npm.code}): ${npm.stderr.trim().slice(-600)}`,
    );

  const home = path.join(directory, "node_modules", "puppeteer");
  let command: string;
  try {
    const { bin } = JSON.parse(
      readFileSync(path.join(home, "package.json"), "utf8"),
    ) as { bin?: string | Record<string, string> };
    const file = typeof bin === "string" ? bin : bin?.puppeteer;
    if (!file) throw new Error("it has no command");
    command = path.join(home, file);
  } catch (error) {
    throw new SetupError(
      `the puppeteer npm installed cannot be read: ${messageOf(error)}`,
    );
  }

  deps.stderr("mulmo3d: downloading Chrome Headless Shell\n");
  const fetched = await system.run(
    process.execPath,
    [
      command,
      "browsers",
      "install",
      "chrome-headless-shell",
      "--format",
      "{{path}}",
    ],
    {
      cwd: directory,
      env: { ...env, PUPPETEER_CACHE_DIR: path.join(directory, "browsers") },
      said,
    },
  );
  const executablePath = fetched.stdout.trim().split(/\r?\n/).at(-1)?.trim();
  const there = (file: string): boolean => {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  };
  if (fetched.code !== 0 || !executablePath || !there(executablePath))
    throw new SetupError(
      `Chrome Headless Shell was not installed (${fetched.code}): ${(fetched.stderr.trim() || fetched.stdout.trim()).slice(-600)}`,
    );
  await writeFile(
    path.join(directory, RUNTIME_RECORD),
    `${JSON.stringify({ executablePath }, null, 2)}\n`,
  );
}

interface Asked {
  command: "doctor" | "setup";
  json: boolean;
  install: boolean;
  fonts?: string;
}

function parse(argv: readonly string[]): Asked | "help" | string {
  const [command, ...rest] = argv;
  if (command !== "doctor" && command !== "setup")
    return `unknown command ${JSON.stringify(command ?? "")}`;
  const asked: Asked = { command, json: false, install: false };
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index] as string;
    if (arg === "-h" || arg === "--help") return "help";
    if (arg === "--json") asked.json = true;
    else if (arg === "--install" && command === "setup") asked.install = true;
    else if (command === "doctor" && /^--fonts(=|$)/.test(arg)) {
      const value = arg.includes("=") ? arg.slice(8) : rest[++index];
      if (!value) return "--fonts needs a directory";
      asked.fonts = value;
    } else return `${command} does not take ${arg}`;
  }
  return asked;
}

/**
 * Runs `mulmo3d doctor` or `mulmo3d setup` (`argv` with the command first)
 * and answers its exit code: 0, 1 where check, audio or render cannot run
 * here (after `setup` too, installed or not) or an install failed, 2 for a command line that cannot be run. Never
 * throws. `system` is the machine, for the tests.
 */
export async function runDoctor(
  argv: string[],
  deps: Pick<CliDeps, "stdout" | "stderr" | "cwd">,
  system: Partial<DoctorSystem> = {},
): Promise<number> {
  const machine = { ...SYSTEM(), ...system };
  const asked = parse(argv);
  if (asked === "help") {
    deps.stdout(USAGE);
    return 0;
  }
  if (typeof asked === "string") {
    deps.stderr(`mulmo3d: ${asked}\n${USAGE}`);
    return 2;
  }
  try {
    if (asked.command === "doctor") {
      const report = await examine(asked.fonts, deps, machine);
      deps.stdout(
        asked.json ? `${JSON.stringify(report, null, 2)}\n` : describe(report),
      );
      return report.ok ? 0 : 1;
    }

    const directory = runtimeDirectory(machine.env);
    let report = await examine(undefined, deps, machine);
    const needed = !report.commands.render && report.commands.check;
    let installed = false;
    if (needed && asked.install) {
      await install(directory, deps, machine);
      installed = true;
      report = await examine(undefined, deps, machine);
    }
    const next = report.commands.render
      ? installed
        ? `Puppeteer and Chrome Headless Shell are in ${directory}: render is ready.`
        : "render is ready: there is nothing to install."
      : !report.commands.check
        ? "Node is too old for mulmo3d: nothing is installed until it is 22 or later."
        : installed
          ? `Installed in ${directory}, but render is still not ready: see the browser line.`
          : `mulmo3d setup --install would download Puppeteer ${PUPPETEER_MAJOR} and Chrome Headless Shell ` +
            `(a few hundred MB) into ${directory}, with npm and no install script. ` +
            "Nothing is written where you run it. Run it to go on.";
    if (asked.json)
      deps.stdout(
        `${JSON.stringify({ ...report, setup: { directory, needed, installed } }, null, 2)}\n`,
      );
    else deps.stdout(`${describe(report)}\n${next}\n`);
    return report.ok ? 0 : 1;
  } catch (error) {
    deps.stderr(`mulmo3d: ${messageOf(error)}\n`);
    return 1;
  }
}
