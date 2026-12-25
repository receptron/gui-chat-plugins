// `mulmo3d doctor` and `mulmo3d setup` (src/cli/doctor.ts), and the runtime
// `render` draws with (src/cli/frames.ts): what is reported and with which
// exit code, that nothing is installed without `--install`, that an install
// goes to the user's own directory with no install script and leaves the
// project alone, and that a PUPPETEER_EXECUTABLE_PATH naming no file is
// passed over, not started. No browser, npm or ffmpeg is run: the machine is
// a stand-in.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ffmpegGuidance,
  runDoctor,
  type DoctorReport,
  type DoctorSystem,
  type Drawing,
  type Ran,
} from "../src/cli/doctor";
import {
  FramesUnavailableError,
  RUNTIME_RECORD,
  resolveRuntime,
  runtimeDirectory,
  withBrowser,
} from "../src/cli/frames";

let project = "";
let home = "";
beforeEach(async () => {
  project = await mkdtemp(path.join(tmpdir(), "mulmo3d-project-"));
  home = await mkdtemp(path.join(tmpdir(), "mulmo3d-home-"));
});
afterEach(async () => {
  await rm(project, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
});

const ran = (given: Partial<Ran> = {}): Ran => ({
  code: 0,
  stdout: "",
  stderr: "",
  missing: false,
  ...given,
});

const PUPPETEER = {
  version: "25.19.0",
  from: "project",
  entry: "/p/puppeteer.js",
};
const BROWSER = {
  version: "Chrome/160.0.0.0",
  from: "puppeteer",
  renderer:
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
  software: false,
};
const DRAWS: Drawing = { puppeteer: PUPPETEER, browser: BROWSER };
const NO_PUPPETEER: Drawing = { problem: "render and movie need Puppeteer 25" };

interface Call {
  command: string;
  args: string[];
  options: Parameters<DoctorSystem["run"]>[2];
}

/** A machine with ffmpeg and a browser, unless told otherwise. */
function machine(given: Partial<DoctorSystem> & { ffmpeg?: Ran } = {}): {
  system: DoctorSystem;
  calls: Call[];
} {
  const calls: Call[] = [];
  const { ffmpeg, ...rest } = given;
  const system: DoctorSystem = {
    env: { MULMO3D_HOME: home },
    platform: "linux",
    nodeVersion: "24.1.0",
    drawing: async () => DRAWS,
    run: async (command, args, options) => {
      calls.push({ command, args, options });
      if (command === "ffmpeg")
        return (
          ffmpeg ??
          ran({ stdout: "ffmpeg version 7.1 Copyright\nbuilt with\n" })
        );
      throw new Error(`${command} was started`);
    },
    ...rest,
  };
  return { system, calls };
}

async function doctor(
  argv: string[],
  system: Partial<DoctorSystem>,
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await runDoctor(
    argv,
    {
      stdout: (text) => void (out += text),
      stderr: (text) => void (err += text),
      cwd: project,
    },
    system,
  );
  return { code, out, err };
}

const checkOf = (report: DoctorReport, name: string) => {
  const found = report.checks.find((each) => each.name === name);
  assert.ok(found, `no ${name} check`);
  return found;
};

describe("mulmo3d doctor", () => {
  it("reports a machine that has everything, and answers 0", async () => {
    const { system, calls } = machine();
    const { code, out, err } = await doctor(["doctor"], system);
    assert.equal(code, 0);
    assert.equal(err, "");
    assert.match(out, /ok {4}node {7}Node 24\.1\.0/);
    assert.match(out, /ok {4}puppeteer {2}Puppeteer 25\.19\.0/);
    assert.match(
      out,
      /ok {4}browser .*Chrome\/160.*WebGL 2 on the GPU \(ANGLE/,
    );
    assert.match(out, /ok {4}ffmpeg {5}ffmpeg version 7\.1 Copyright\n/);
    assert.match(out, /check ready, audio ready, render ready, movie ready/);
    assert.deepEqual(
      calls.map((each) => [each.command, each.args, each.options.shell]),
      [["ffmpeg", ["-version"], undefined]],
    );
  });

  it("answers as JSON, with which commands can run", async () => {
    const { system } = machine({
      drawing: async () => ({
        ...DRAWS,
        browser: {
          version: "HeadlessChrome/160.0.0.0",
          from: "setup",
          executablePath: "/h/chrome-headless-shell",
          renderer:
            "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)",
          software: true,
        },
      }),
    });
    const { code, out } = await doctor(["doctor", "--json"], system);
    const report = JSON.parse(out) as DoctorReport;
    assert.equal(code, 0);
    assert.equal(report.ok, true);
    assert.deepEqual(report.commands, {
      check: true,
      audio: true,
      render: true,
      movie: true,
    });
    assert.equal(report.runtime, path.join(home, "runtime"));
    assert.deepEqual(
      report.checks.map((each) => each.name),
      ["node", "puppeteer", "browser", "ffmpeg", "fonts"],
    );
    assert.match(
      checkOf(report, "browser").detail,
      /mulmo3d setup: \/h\/chrome-headless-shell\), WebGL 2 in software \(.*SwiftShader/,
    );
  });

  it("fails without Puppeteer, and says how to get it", async () => {
    const { system } = machine({ drawing: async () => NO_PUPPETEER });
    const { code, out } = await doctor(["doctor", "--json"], system);
    const report = JSON.parse(out) as DoctorReport;
    assert.equal(code, 1);
    assert.equal(report.ok, false);
    assert.deepEqual(report.commands, {
      check: true,
      audio: true,
      render: false,
      movie: false,
    });
    assert.equal(checkOf(report, "puppeteer").status, "fail");
    assert.match(
      checkOf(report, "puppeteer").fix ?? "",
      /mulmo3d setup --install/,
    );
    assert.equal(checkOf(report, "browser").status, "fail");
  });

  it("fails with a browser that does not start or has no WebGL 2", async () => {
    const { system } = machine({
      drawing: async () => ({
        puppeteer: PUPPETEER,
        problem: "this machine's Chromium gives no WebGL 2",
      }),
    });
    const { code, out } = await doctor(["doctor"], system);
    assert.equal(code, 1);
    assert.match(out, /ok {4}puppeteer/);
    assert.match(
      out,
      /fail {2}browser {4}this machine's Chromium gives no WebGL 2/,
    );
    assert.match(out, /render not ready, movie not ready/);
  });

  it("warns of a PUPPETEER_EXECUTABLE_PATH that names no file", async () => {
    const passed = machine({
      drawing: async () => ({ ...DRAWS, brokenPath: "/gone/chrome" }),
    });
    const fine = await doctor(["doctor", "--json"], passed.system);
    const browser = checkOf(JSON.parse(fine.out) as DoctorReport, "browser");
    assert.equal(fine.code, 0);
    assert.equal(browser.status, "warn");
    assert.match(
      browser.detail,
      /names \/gone\/chrome, which is not a file: it is passed over/,
    );
    assert.match(browser.fix ?? "", /unset PUPPETEER_EXECUTABLE_PATH/);

    const none = machine({
      drawing: async () => ({
        puppeteer: PUPPETEER,
        brokenPath: "/gone/chrome",
        problem:
          "PUPPETEER_EXECUTABLE_PATH names /gone/chrome, which is not a file",
      }),
    });
    const failed = await doctor(["doctor", "--json"], none.system);
    const without = checkOf(JSON.parse(failed.out) as DoctorReport, "browser");
    assert.equal(failed.code, 1);
    assert.equal(without.status, "fail");
    assert.match(
      without.fix ?? "",
      /unset PUPPETEER_EXECUTABLE_PATH.*mulmo3d setup --install/,
    );
  });

  it("warns of another major version of Puppeteer", async () => {
    const { system } = machine({
      drawing: async () => ({
        ...DRAWS,
        puppeteer: { version: "22.0.0", from: "project", entry: "/p/p.js" },
      }),
    });
    const { code, out } = await doctor(["doctor"], system);
    assert.equal(code, 0);
    assert.match(
      out,
      /warn {2}puppeteer {2}Puppeteer 22\.0\.0.*tested with 25/,
    );
  });

  it("fails on a Node before 22", async () => {
    const { system } = machine({ nodeVersion: "20.11.0" });
    const { code, out } = await doctor(["doctor", "--json"], system);
    const report = JSON.parse(out) as DoctorReport;
    assert.equal(code, 1);
    assert.equal(checkOf(report, "node").status, "fail");
    assert.deepEqual(report.commands, {
      check: false,
      audio: false,
      render: false,
      movie: false,
    });
  });

  it("warns without ffmpeg, which only movie needs, and says how to install it", async () => {
    for (const [platform, how] of [
      ["darwin", /brew install ffmpeg/],
      ["win32", /winget install ffmpeg/],
      ["linux", /sudo apt install ffmpeg/],
    ] as const) {
      const { system } = machine({
        platform,
        ffmpeg: ran({ code: null, missing: true }),
      });
      const { code, out } = await doctor(["doctor", "--json"], system);
      const report = JSON.parse(out) as DoctorReport;
      const ffmpeg = checkOf(report, "ffmpeg");
      assert.equal(code, 0);
      assert.equal(ffmpeg.status, "warn");
      assert.match(ffmpeg.detail, /not on the PATH: movie cannot encode/);
      assert.match(ffmpeg.fix ?? "", how);
      assert.match(ffmpeg.fix ?? "", /ffmpeg\.org/);
      assert.equal(ffmpeg.fix, ffmpegGuidance(platform));
      assert.equal(report.commands.render, true);
      assert.equal(report.commands.movie, false);
    }
    const broken = machine({
      ffmpeg: ran({ code: 1, stderr: "dyld: no library" }),
    });
    const { out } = await doctor(["doctor"], broken.system);
    assert.match(
      out,
      /warn {2}ffmpeg {5}ffmpeg does not run: dyld: no library/,
    );
  });

  it("checks a --fonts directory", async () => {
    const { system } = machine();
    const none = await doctor(["doctor"], system);
    assert.match(none.out, /ok {4}fonts {6}no --fonts directory given/);

    const missing = await doctor(["doctor", "--fonts", "nowhere"], system);
    assert.equal(missing.code, 1);
    assert.match(
      missing.out,
      /fail {2}fonts {6}--fonts nowhere is not a directory/,
    );

    mkdirSync(path.join(project, "fonts"));
    writeFileSync(path.join(project, "fonts", "readme.txt"), "");
    const empty = await doctor(["doctor", "--fonts=fonts"], system);
    assert.equal(empty.code, 0);
    assert.match(empty.out, /warn {2}fonts {6}--fonts fonts has no font page/);

    for (const name of [
      "notosansjp-400-0.bin",
      "notosansjp-700-96.bin",
      "notoserifjp-400-1.bin",
    ])
      writeFileSync(path.join(project, "fonts", name), "");
    const found = await doctor(["doctor", "--fonts", "fonts"], system);
    assert.equal(found.code, 0);
    assert.match(
      found.out,
      /ok {4}fonts {6}--fonts fonts: 3 pages \(notosansjp, notoserifjp\)/,
    );
  });

  it("refuses a command line it cannot run", async () => {
    const { system, calls } = machine();
    for (const argv of [
      ["doctor", "--install"],
      ["doctor", "--fonts"],
      ["doctor", "scene.shape"],
      ["setup", "--fonts", "fonts"],
      ["check"],
      [],
    ]) {
      const { code, err, out } = await doctor(argv, system);
      assert.equal(code, 2, argv.join(" "));
      assert.match(err, /^mulmo3d: .*\nUsage:/);
      assert.equal(out, "");
    }
    assert.deepEqual(calls, []);
    const help = await doctor(["setup", "--help"], system);
    assert.equal(help.code, 0);
    assert.match(help.out, /mulmo3d setup \[--install\] \[--json\]/);
  });
});

describe("mulmo3d setup", () => {
  /** npm and Puppeteer's command, as far as `setup` reads what they leave. */
  function installer(options: { npm?: Ran; fetched?: boolean } = {}) {
    const runtime = path.join(home, "runtime");
    const shell = path.join(runtime, "browsers", "chrome-headless-shell");
    const calls: Call[] = [];
    const system: Partial<DoctorSystem> = {
      env: {
        MULMO3D_HOME: home,
        PUPPETEER_EXECUTABLE_PATH: "/gone/chrome",
        PUPPETEER_SKIP_DOWNLOAD: "1",
        PATH: "/bin",
      },
      platform: "linux",
      nodeVersion: "24.1.0",
      drawing: async () =>
        existsSync(path.join(runtime, RUNTIME_RECORD))
          ? { ...DRAWS, browser: { ...BROWSER, from: "setup" } }
          : NO_PUPPETEER,
      run: async (command, args, given) => {
        calls.push({ command, args, options: given });
        if (command === "ffmpeg")
          return ran({ stdout: "ffmpeg version 7.1\n" });
        if (command === "npm") {
          if (options.npm) return options.npm;
          const puppeteer = path.join(runtime, "node_modules", "puppeteer");
          mkdirSync(puppeteer, { recursive: true });
          writeFileSync(
            path.join(puppeteer, "package.json"),
            JSON.stringify({ name: "puppeteer", bin: "./lib/cli.js" }),
          );
          return ran();
        }
        if (options.fetched === false)
          return ran({ code: 1, stderr: "no network" });
        mkdirSync(path.dirname(shell), { recursive: true });
        writeFileSync(shell, "");
        return ran({ stdout: `Downloading\n${shell}\n` });
      },
    };
    return { system, calls, runtime, shell };
  }
  const installs = (calls: Call[]): Call[] =>
    calls.filter((each) => each.command !== "ffmpeg");

  it("installs nothing unless asked to, and says what it would", async () => {
    const { system, calls, runtime } = installer();
    const { code, out } = await doctor(["setup"], system);
    assert.equal(code, 1);
    assert.match(out, /fail {2}puppeteer/);
    assert.match(
      out,
      /mulmo3d setup --install would download Puppeteer 25 and Chrome Headless Shell/,
    );
    assert.ok(out.includes(runtime));
    assert.deepEqual(installs(calls), []);
    assert.equal(existsSync(runtime), false);
    assert.deepEqual(readdirSync(project), []);

    const asJson = await doctor(["setup", "--json"], system);
    assert.deepEqual(JSON.parse(asJson.out).setup, {
      directory: runtime,
      needed: true,
      installed: false,
    });
  });

  it("installs into its own directory, with no install script, and leaves the project alone", async () => {
    const { system, calls, runtime, shell } = installer();
    const { code, out, err } = await doctor(
      ["setup", "--install", "--json"],
      system,
    );
    assert.equal(code, 0);
    const report = JSON.parse(out) as DoctorReport & { setup: unknown };
    assert.deepEqual(report.setup, {
      directory: runtime,
      needed: true,
      installed: true,
    });
    assert.equal(report.commands.render, true);
    // What npm and the download say is not in the JSON's way.
    assert.match(err, /installing puppeteer@25 in /);

    const [npm, fetch, ...more] = installs(calls) as [Call, Call];
    assert.deepEqual(more, []);
    assert.equal(npm.command, "npm");
    assert.deepEqual(npm.args, [
      "install",
      "puppeteer@25",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ]);
    assert.equal(npm.options.cwd, runtime);
    assert.equal(npm.options.shell, false);
    assert.equal(fetch.command, process.execPath);
    assert.deepEqual(fetch.args, [
      path.join(runtime, "node_modules", "puppeteer", "lib", "cli.js"),
      "browsers",
      "install",
      "chrome-headless-shell",
      "--format",
      "{{path}}",
    ]);
    assert.equal(fetch.options.cwd, runtime);
    assert.equal(
      fetch.options.env?.PUPPETEER_CACHE_DIR,
      path.join(runtime, "browsers"),
    );
    // A variable that would skip the download, or name another browser, is
    // not handed on.
    for (const each of [npm, fetch]) {
      assert.equal(each.options.env?.PUPPETEER_SKIP_DOWNLOAD, undefined);
      assert.equal(each.options.env?.PUPPETEER_EXECUTABLE_PATH, undefined);
      assert.equal(each.options.env?.PATH, "/bin");
    }

    assert.deepEqual(
      JSON.parse(readFileSync(path.join(runtime, "package.json"), "utf8")),
      { name: "mulmo3d-runtime", private: true },
    );
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(runtime, RUNTIME_RECORD), "utf8")),
      { executablePath: shell },
    );
    assert.deepEqual(readdirSync(project), []);
  });

  it("starts npm through a shell on Windows only", async () => {
    const { system, calls } = installer();
    await doctor(["setup", "--install"], { ...system, platform: "win32" });
    const [npm, fetch] = installs(calls) as [Call, Call];
    assert.equal(npm.options.shell, true);
    assert.equal(fetch.options.shell, undefined);
  });

  it("installs nothing where render is ready already", async () => {
    const { system, calls } = installer();
    const { code, out } = await doctor(["setup", "--install"], {
      ...system,
      drawing: async () => DRAWS,
    });
    assert.equal(code, 0);
    assert.match(out, /render is ready: there is nothing to install/);
    assert.deepEqual(installs(calls), []);
  });

  it("says what failed, and records no browser", async () => {
    const npm = installer({ npm: ran({ code: 1, stderr: "E404 not found" }) });
    const first = await doctor(["setup", "--install"], npm.system);
    assert.equal(first.code, 1);
    assert.match(
      first.err,
      /mulmo3d: npm install failed \(1\): E404 not found/,
    );
    assert.equal(installs(npm.calls).length, 1);

    const absent = installer({ npm: ran({ code: null, missing: true }) });
    const second = await doctor(["setup", "--install"], absent.system);
    assert.equal(second.code, 1);
    assert.match(second.err, /npm is not on the PATH/);

    const offline = installer({ fetched: false });
    const third = await doctor(["setup", "--install"], offline.system);
    assert.equal(third.code, 1);
    assert.match(
      third.err,
      /Chrome Headless Shell was not installed \(1\): no network/,
    );
    assert.equal(existsSync(path.join(offline.runtime, RUNTIME_RECORD)), false);
    assert.deepEqual(readdirSync(project), []);
  });
});

describe("mulmo3d: the runtime render draws with", () => {
  const record = (executablePath: string): void => {
    const runtime = path.join(home, "runtime");
    mkdirSync(runtime, { recursive: true });
    writeFileSync(
      path.join(runtime, RUNTIME_RECORD),
      JSON.stringify({ executablePath }),
    );
  };
  const browserFile = (name: string): string => {
    const file = path.join(home, name);
    writeFileSync(file, "");
    return file;
  };

  it("keeps setup's directory under MULMO3D_HOME, or the user's home", () => {
    assert.equal(
      runtimeDirectory({ MULMO3D_HOME: home }),
      path.join(home, "runtime"),
    );
    assert.match(runtimeDirectory({}), /\.mulmo3d[\\/]runtime$/);
  });

  it("uses Puppeteer's own browser, then setup's", async () => {
    const plain = await resolveRuntime({
      cwd: project,
      env: { MULMO3D_HOME: home },
    });
    assert.equal(typeof plain.puppeteer.launch, "function");
    assert.ok(existsSync(plain.entry));
    assert.deepEqual(plain.browsers, [{ from: "puppeteer" }]);
    assert.equal(plain.brokenPath, undefined);

    const shell = browserFile("shell");
    record(shell);
    const both = await resolveRuntime({
      cwd: project,
      env: { MULMO3D_HOME: home },
    });
    assert.deepEqual(both.browsers, [
      { from: "puppeteer" },
      { from: "setup", executablePath: shell },
    ]);

    // A record of a browser that has gone is no browser.
    record(path.join(home, "gone"));
    const gone = await resolveRuntime({
      cwd: project,
      env: { MULMO3D_HOME: home },
    });
    assert.deepEqual(gone.browsers, [{ from: "puppeteer" }]);
  });

  it("uses a PUPPETEER_EXECUTABLE_PATH that names a file", async () => {
    const chrome = browserFile("chrome");
    const runtime = await resolveRuntime({
      cwd: project,
      env: { MULMO3D_HOME: home, PUPPETEER_EXECUTABLE_PATH: chrome },
    });
    assert.deepEqual(runtime.browsers, [
      { from: "PUPPETEER_EXECUTABLE_PATH", executablePath: chrome },
    ]);
  });

  it("passes over a PUPPETEER_EXECUTABLE_PATH that names no file", async () => {
    const env = {
      MULMO3D_HOME: home,
      PUPPETEER_EXECUTABLE_PATH: path.join(home, "no-chrome"),
    };
    const none = await resolveRuntime({ cwd: project, env });
    assert.equal(none.brokenPath, env.PUPPETEER_EXECUTABLE_PATH);
    // Not Puppeteer's own either: it reads the variable itself.
    assert.deepEqual(none.browsers, []);
    await assert.rejects(
      withBrowser(none, async () => assert.fail("a browser was started")),
      (error: unknown) =>
        error instanceof FramesUnavailableError &&
        error.message.includes(
          `names ${env.PUPPETEER_EXECUTABLE_PATH}, which is not a file`,
        ) &&
        /mulmo3d setup --install/.test(error.message),
    );

    const shell = browserFile("shell");
    record(shell);
    const fallback = await resolveRuntime({ cwd: project, env });
    assert.equal(fallback.brokenPath, env.PUPPETEER_EXECUTABLE_PATH);
    assert.deepEqual(fallback.browsers, [
      { from: "setup", executablePath: shell },
    ]);
  });

  it("tries each browser in turn, with its software renderer second", async () => {
    const started: unknown[] = [];
    const closed: number[] = [];
    const fake = (fails: (path: string | undefined) => boolean) =>
      ({
        puppeteer: {
          launch: async (options: {
            executablePath?: string;
            args: string[];
            headless: unknown;
          }) => {
            if (fails(options.executablePath))
              throw new Error("no such browser");
            const id = started.push([
              options.executablePath,
              options.args,
              options.headless,
            ]);
            return { close: async () => void closed.push(id) };
          },
        },
        from: "project",
        entry: "",
        browsers: [
          { from: "puppeteer" },
          { from: "setup", executablePath: "/shell" },
        ],
      }) as unknown as Parameters<typeof withBrowser>[0];

    // The first does not start; the second has WebGL only in software.
    const got = await withBrowser(
      fake((file) => file === undefined),
      async (_browser, how) => (how.args.length ? how.from : null),
    );
    assert.equal(got, "setup");
    assert.deepEqual(started, [
      ["/shell", [], "shell"],
      ["/shell", ["--use-angle=swiftshader"], "shell"],
    ]);
    assert.deepEqual(closed, [1, 2]);

    await assert.rejects(
      withBrowser(
        fake(() => false),
        async () => null,
      ),
      /gives no WebGL 2/,
    );
    await assert.rejects(
      withBrowser(
        fake(() => true),
        async () => "drawn",
      ),
      /the browser did not start: no such browser/,
    );
    // What the attempt throws is not another browser's to try.
    started.length = 0;
    await assert.rejects(
      withBrowser(
        fake(() => false),
        async () => {
          throw new Error("the script does not build");
        },
      ),
      /the script does not build/,
    );
    assert.equal(started.length, 1);
  });
});
