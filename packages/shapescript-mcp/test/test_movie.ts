// Saving the view as a movie: the choices of size and format, the recording of
// one playthrough against a recorder and a playback that are stood in for,
// and what the page's own part (view.ts) is held to.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ModelPlayback } from "@gui-chat-plugin/shapescript";
import {
  MOVIE_FPS,
  MovieCancelled,
  movieBitrate,
  movieSize,
  movieType,
  recordPlaythrough,
  waitForSound,
  type RecorderLike,
} from "../src/view/movie";

const source = (name: string): string =>
  readFileSync(join(import.meta.dirname, "../src/view", name), "utf8");

describe("a movie's size", () => {
  it("is 720p by default, with the shape of what is on screen", () => {
    assert.equal(MOVIE_FPS, 30);
    assert.deepEqual(movieSize(640, 360), { width: 1280, height: 720 });
    assert.deepEqual(movieSize(640, 480), { width: 960, height: 720 });
    assert.deepEqual(movieSize(400, 800), { width: 360, height: 720 });
    assert.deepEqual(movieSize(500, 500), { width: 720, height: 720 });
  });

  it("is 1080p when asked", () => {
    assert.deepEqual(movieSize(640, 360, 1080), { width: 1920, height: 1080 });
    assert.deepEqual(movieSize(640, 480, 1080), { width: 1440, height: 1080 });
    assert.ok(movieBitrate(1080) > movieBitrate(720));
  });

  it("keeps the shape of a very wide frame, no wider than 16:9 is at that height", () => {
    const { width, height } = movieSize(2000, 500);
    assert.deepEqual({ width, height }, { width: 1280, height: 320 });
    assert.ok(Math.abs(width / height - 4) < 0.02);
  });

  it("always has even sides, and takes a frame with no size as 16:9", () => {
    for (const [w, h] of [
      [333, 217],
      [641, 479],
      [1, 1000],
      [1000, 1],
    ] as const) {
      const size = movieSize(w, h);
      assert.equal(size.width % 2, 0);
      assert.equal(size.height % 2, 0);
      assert.ok(size.width >= 2 && size.height >= 2);
    }
    assert.deepEqual(movieSize(0, 0), { width: 1280, height: 720 });
    assert.deepEqual(movieSize(Number.NaN, 5), { width: 1280, height: 720 });
  });
});

describe("a movie's format", () => {
  const only =
    (...types: string[]) =>
    (type: string) =>
      types.includes(type);

  it("is MP4 where the browser can make it, and WebM after that", () => {
    const both = movieType(
      only("video/webm;codecs=vp9,opus", "video/mp4;codecs=avc1,mp4a.40.2"),
      true,
    );
    assert.equal(both?.extension, ".mp4");
    assert.match(both?.mimeType ?? "", /^video\/mp4/);
    const webm = movieType(only("video/webm;codecs=vp9,opus"), true);
    assert.deepEqual(webm, {
      mimeType: "video/webm;codecs=vp9,opus",
      extension: ".webm",
    });
    assert.equal(movieType(only("video/webm"), true)?.extension, ".webm");
    assert.equal(movieType(only("video/mp4"), false)?.mimeType, "video/mp4");
  });

  it("asks for an audio codec only where there is sound", () => {
    const asked: string[] = [];
    movieType((type) => (asked.push(type), false), false);
    assert.ok(asked.length > 0);
    assert.ok(!asked.some((type) => /opus|mp4a|aac/.test(type)));
    const heard: string[] = [];
    movieType((type) => (heard.push(type), false), true);
    assert.ok(heard.some((type) => /mp4a/.test(type)));
    assert.ok(heard.some((type) => /opus/.test(type)));
  });

  it("is none where no type is supported, and a type that throws is not supported", () => {
    assert.equal(
      movieType(() => false, true),
      undefined,
    );
    assert.equal(
      movieType((type) => {
        if (type.includes("avc1.640028")) throw new Error("no");
        return type === "video/mp4";
      }, false)?.mimeType,
      "video/mp4",
    );
  });
});

/** A playback that is told its times by hand. */
function fakePlayback(duration: number) {
  let time = 0;
  let playing = false;
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const tell = (): void => listeners.forEach((listener) => listener());
  const playback = {
    duration,
    get time() {
      return time;
    },
    get playing() {
      return playing;
    },
    play() {
      calls.push("play");
      playing = true;
    },
    pause() {
      calls.push("pause");
      playing = false;
    },
    seek(next: number) {
      calls.push(`seek ${next}`);
      time = next;
      tell();
    },
    listen(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    playback: playback as unknown as ModelPlayback,
    calls,
    listeners,
    /** A frame of the playback at `next`. */
    at(next: number) {
      time = next;
      tell();
    },
  };
}

/** A recorder that makes a chunk a second and says so when it stops. */
function fakeRecorder(options: { stops?: boolean } = {}) {
  const log: string[] = [];
  const recorder = {
    state: "inactive",
    ondataavailable: null,
    onstop: null,
    onerror: null,
    start(slice?: number) {
      log.push(`start ${slice}`);
      recorder.state = "recording";
    },
    stop() {
      log.push("stop");
      if (recorder.state === "inactive") return;
      recorder.state = "inactive";
      if (options.stops === false) return;
      queueMicrotask(() => {
        (recorder.ondataavailable as unknown as (e: { data: Blob }) => void)?.({
          data: new Blob(["movie"]),
        });
        (recorder.onstop as unknown as () => void)?.();
      });
    },
  };
  return { recorder: recorder as unknown as RecorderLike, log };
}

const tracks = () => {
  const stopped: string[] = [];
  return {
    stopped,
    stream: {
      getTracks: () =>
        ["video", "audio"].map((kind) => ({
          stop: () => void stopped.push(kind),
        })),
    } as unknown as MediaStream,
  };
};

const run = (
  fake: ReturnType<typeof fakePlayback>,
  extra: Partial<Parameters<typeof recordPlaythrough>[0]> = {},
) => {
  const { recorder, log } = fakeRecorder();
  const held = tracks();
  const asked: unknown[] = [];
  const controller = new AbortController();
  const done = recordPlaythrough({
    playback: fake.playback,
    stream: held.stream,
    mimeType: "video/mp4;codecs=avc1",
    bitsPerSecond: 4_000_000,
    makeRecorder: (_, options) => (asked.push(options), recorder),
    signal: controller.signal,
    tail: 0,
    ...extra,
  });
  return { done, log, held, asked, controller, recorder };
};

describe("one playthrough, recorded", () => {
  it("runs from the start to the end once, and is stopped where the loop comes round", async () => {
    const fake = fakePlayback(4);
    const heard: number[] = [];
    const { done, log, held, asked } = run(fake, {
      progress: (time) => heard.push(time),
    });
    fake.at(1);
    fake.at(2.5);
    fake.at(3.9);
    // The playback loops: this frame is the start again, which is not recorded.
    fake.at(0.03);
    const blob = await done;
    assert.equal(blob.type, "video/mp4");
    assert.equal(await blob.text(), "movie");
    assert.deepEqual(asked, [
      { mimeType: "video/mp4;codecs=avc1", videoBitsPerSecond: 4_000_000 },
    ]);
    assert.deepEqual(log, ["start 1000", "stop"]);
    // Played, then held at its end: the model stands at 4 s, not at 0.03.
    assert.deepEqual(fake.calls.slice(0, 1), ["play"]);
    assert.ok(fake.calls.includes("pause"));
    assert.equal(fake.calls.at(-1), "pause");
    assert.ok(fake.calls.includes("seek 4"));
    assert.equal(fake.playback.time, 4);
    assert.equal(fake.playback.playing, false);
    assert.ok(
      heard.every((time, at) => at === 0 || time >= (heard[at - 1] ?? 0)),
    );
    assert.ok(!heard.includes(0.03));
    assert.equal(heard.at(-1), 4);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
    assert.equal(fake.listeners.size, 0, "no longer listening");
  });

  it("ends the same way where its last frame came to the end exactly", async () => {
    const fake = fakePlayback(2);
    const { done } = run(fake);
    fake.at(1);
    fake.at(2);
    await done;
    assert.equal(fake.playback.time, 2);
  });

  it("is cancelled by its signal: nothing is made, everything is given back", async () => {
    const fake = fakePlayback(10);
    const { done, controller, log, held } = run(fake);
    fake.at(2);
    controller.abort(new MovieCancelled());
    await assert.rejects(done, MovieCancelled);
    assert.deepEqual(log, ["start 1000", "stop"]);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
    assert.equal(fake.playback.playing, false);
    assert.equal(fake.listeners.size, 0);
    // (Cancelled again, or told after it ended: nothing more happens.)
    controller.abort(new MovieCancelled());
    fake.at(3);
    assert.deepEqual(log, ["start 1000", "stop"]);
  });

  it("says why when the model it was recording was replaced", async () => {
    const fake = fakePlayback(10);
    const { done, controller, held } = run(fake);
    controller.abort(new MovieCancelled("A new model replaced it."));
    await assert.rejects(done, /A new model replaced it\./);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
  });

  it("never starts the recorder for a signal already aborted", async () => {
    const fake = fakePlayback(10);
    const controller = new AbortController();
    controller.abort(new MovieCancelled());
    const { recorder, log } = fakeRecorder();
    const held = tracks();
    await assert.rejects(
      recordPlaythrough({
        playback: fake.playback,
        stream: held.stream,
        mimeType: "video/webm",
        bitsPerSecond: 1,
        makeRecorder: () => recorder,
        signal: controller.signal,
        tail: 0,
      }),
      MovieCancelled,
    );
    assert.deepEqual(log, []);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
    assert.deepEqual(fake.calls, ["pause"]);
  });

  it("fails with the recorder's own words when the recorder fails", async () => {
    const fake = fakePlayback(10);
    const { done, recorder, held } = run(fake);
    fake.at(1);
    (recorder.onerror as unknown as (e: unknown) => void)({
      error: { message: "encoder lost" },
    });
    await assert.rejects(done, /recorder failed: encoder lost/);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
    assert.equal(fake.playback.playing, false);
  });

  it("is stopped when the page goes out of sight", async () => {
    const fake = fakePlayback(10);
    let hidden = false;
    const { done, held } = run(fake, { hidden: () => hidden });
    fake.at(1);
    hidden = true;
    fake.at(2);
    await assert.rejects(done, /page was hidden/);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
  });

  it("gives up on a playback that never comes to its end", async () => {
    const fake = fakePlayback(0.01);
    const { done, held, log } = run(fake, { slack: 20 });
    await assert.rejects(done, /did not come to its end/);
    assert.deepEqual(log, ["start 1000", "stop"]);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
  });

  it("gives up on a recorder that never says it has stopped, and on one that made nothing", async () => {
    const fake = fakePlayback(2);
    const slow = fakeRecorder({ stops: false });
    const held = tracks();
    const done = recordPlaythrough({
      playback: fake.playback,
      stream: held.stream,
      mimeType: "video/webm",
      bitsPerSecond: 1,
      makeRecorder: () => slow.recorder,
      signal: new AbortController().signal,
      tail: 0,
      settle: 20,
    });
    fake.at(1);
    fake.at(0);
    await assert.rejects(done, /did not finish/);
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);

    const empty = fakePlayback(2);
    const none = fakeRecorder();
    none.recorder.stop = function stop(this: RecorderLike) {
      (this as { state: string }).state = "inactive";
      queueMicrotask(() => (this.onstop as unknown as () => void)());
    };
    const result = recordPlaythrough({
      playback: empty.playback,
      stream: tracks().stream,
      mimeType: "video/webm",
      bitsPerSecond: 1,
      makeRecorder: () => none.recorder,
      signal: new AbortController().signal,
      tail: 0,
    });
    empty.at(1);
    empty.at(0);
    await assert.rejects(result, /made nothing/);
  });
});

describe("the view's part of saving a movie", () => {
  const view = source("view.ts");
  const stage = source("stage.ts");

  it("takes the sound from a tap on its audio graph, not from the speakers or a second render", () => {
    assert.match(view, /sound\.tap\(\)/);
    assert.match(view, /tap\?\.stream\.getAudioTracks\(\)/);
    assert.doesNotMatch(view, /getDisplayMedia|getUserMedia/);
  });

  it("records the stage's own canvas at the drawing buffer the browser really gave", () => {
    assert.match(view, /got\.canvas\.captureStream\(MOVIE_FPS\)/);
    assert.match(view, /movieBitrate\(got\.height\)/);
    assert.match(stage, /gl\.drawingBufferWidth/);
    assert.match(stage, /renderer\.setPixelRatio\(1\)/);
  });

  it("starts at 720p, offers 1080p, and puts the stage back as it was", () => {
    assert.match(view, /let movieHeight: MovieHeight = DEFAULT_MOVIE_HEIGHT/);
    assert.match(
      readFileSync(join(import.meta.dirname, "../src/view/movie.ts"), "utf8"),
      /DEFAULT_MOVIE_HEIGHT: MovieHeight = 720/,
    );
    assert.match(view, /mine\.release\(\)/);
    assert.match(view, /now\.seek\(was\.time\)/);
    assert.match(view, /if \(was\.playing\) now\.play\(\)/);
    assert.match(view, /!was\.sound && sound\.state !== "off"/);
  });

  it("holds the controls and the camera, and stops for a model that replaces it", () => {
    assert.match(view, /bar\.inert = on/);
    assert.match(view, /row\.inert = on/);
    assert.match(view, /if \(capturing\) row\.inert = true/);
    assert.match(stage, /controls\.enabled = false/);
    // Every way a model goes: a new one, taking it down, the host's, a page left.
    for (const reason of [
      "A new model replaced",
      "The model was taken down",
      "The host closed the view",
      "The page was left",
    ])
      assert.match(view, new RegExp(`stopCapture\\("${reason}`));
  });

  it("offers finished chat movies for a fresh click and retries", () => {
    assert.match(
      view,
      /if \(!page && work === makeMovie\) return offerMovie\(made\)/,
    );
    const offer = view.slice(
      view.indexOf("function offerMovie"),
      view.indexOf("async function capture("),
    );
    assert.match(offer, /direct\.download = name/);
    assert.match(offer, /if \(app\.getHostCapabilities\(\)\?\.downloadFile\)/);
    assert.match(offer, /const request = hostDownload\(bytes, name, mimeType\)/);
    assert.match(offer, /button\.onclick = save/);
    assert.match(offer, /close\.onclick = discardMovie/);
    assert.doesNotMatch(offer, /\.click\(\)|uploadFile|fetch\(|Save via host/);
    assert.match(view, /URL\.revokeObjectURL\(link\.href\)/);
    assert.doesNotMatch(view, /Saved \$\{made\.name\}/);
  });

  it("keeps automatic handoff for shared movies and GIFs", () => {
    assert.match(view, /await give\(made\.bytes, made\.name, made\.mimeType\)/);
    assert.match(view, /getHostCapabilities\(\)\?\.downloadFile/);
    assert.match(view, /link\.download = name/);
  });

  it("leaves the model exports as they were", () => {
    const formats = view.slice(
      view.indexOf("const FORMATS = ["),
      view.indexOf("] as const;", view.indexOf("const FORMATS = [")),
    );
    assert.doesNotMatch(formats, /movie|gif|mp4|webm/i);
    assert.match(formats, /"USDZ"/);
    assert.match(formats, /"GLB"/);
    assert.match(formats, /"STL"/);
    assert.match(formats, /Captions \(WebVTT\)/);
  });

  it("makes the GIF in the page, from its own encoder, with nothing fetched", () => {
    const gif = source("gif.ts");
    assert.doesNotMatch(gif, /^import /m);
    assert.doesNotMatch(gif, /fetch\(|importScripts|new Worker|import\(/);
    assert.match(view, /encodeGif\(/);
  });
});

describe("a movie's wait for the sound", () => {
  /** The sound of a model with speech to make, as the viewer drives it: the
   *  first preparation (what turnOn awaits) ends by building the model again,
   *  and the new playback is prepared by a second one, after it has returned. */
  function reattaching() {
    const listeners = new Set<() => void>();
    // (Preparing: turnOn was called in the press, before the wait.)
    const sound = { state: "preparing", problem: "", playback: "first" };
    const change = (state: string, problem = "") => {
      sound.state = state;
      sound.problem = problem;
      for (const each of [...listeners]) each();
    };
    return {
      sound,
      listeners,
      changes: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      change,
      /** turnOn: the first preparation returns while the second still goes. */
      async turnOn(later: () => void) {
        change("preparing");
        await Promise.resolve();
        sound.playback = "second";
        setTimeout(later, 5);
      },
    };
  }
  const never = () => new AbortController().signal;

  it("is for the state, not for turnOn: a preparation that returns early is waited past", async () => {
    const fake = reattaching();
    const waiting = waitForSound(fake.sound, fake.changes, never());
    await fake.turnOn(() => fake.change("on"));
    assert.equal(fake.sound.state, "preparing", "turnOn has returned early");
    await waiting;
    assert.equal(fake.sound.state, "on");
    assert.equal(fake.sound.playback, "second", "the new playback is the one");
    assert.equal(fake.listeners.size, 0, "no longer watching");
  });

  it("is over at once where the sound is already on", async () => {
    const fake = reattaching();
    fake.sound.state = "on";
    await waitForSound(fake.sound, fake.changes, never());
    assert.equal(fake.listeners.size, 0);
  });

  it("fails with the sound's reason, and where it is turned off", async () => {
    const failed = reattaching();
    const one = waitForSound(failed.sound, failed.changes, never());
    failed.change("preparing");
    failed.change("failed", "no audio device");
    await assert.rejects(one, /no audio device/);
    const off = reattaching();
    const two = waitForSound(off.sound, off.changes, never());
    off.change("off");
    await assert.rejects(two, /turned off/);
  });

  it("gives up after its timeout, and on Cancel, leaving nothing watching", async () => {
    const slow = reattaching();
    slow.sound.state = "preparing";
    await assert.rejects(
      waitForSound(slow.sound, slow.changes, never(), 10),
      /not ready in time/,
    );
    assert.equal(slow.listeners.size, 0);
    const cancel = new AbortController();
    const waiting = waitForSound(slow.sound, slow.changes, cancel.signal);
    cancel.abort(new MovieCancelled());
    await assert.rejects(waiting, MovieCancelled);
    assert.equal(slow.listeners.size, 0);
    const before = new AbortController();
    before.abort(new MovieCancelled());
    await assert.rejects(
      waitForSound(slow.sound, slow.changes, before.signal),
      MovieCancelled,
    );
  });

  it("is what the view does, before it reads the playback or taps the sound", () => {
    const view = source("view.ts");
    const press = view.slice(view.indexOf("async function makeMovie"));
    assert.match(press, /waitForSound\(/);
    assert.ok(
      press.indexOf("waitForSound(") <
        press.indexOf("const playback = playing"),
    );
    assert.ok(press.indexOf("sound.turnOn()") < press.indexOf("waitForSound("));
    assert.doesNotMatch(press, /could not be prepared/);
    // The row built again while it waits stays out of reach.
    assert.match(view, /if \(capturing\) row\.inert = true/);
  });
});

describe("a recording that goes wrong early", () => {
  it("stops the tracks even where the recorder cannot be made", async () => {
    const fake = fakePlayback(2);
    const held = tracks();
    await assert.rejects(
      recordPlaythrough({
        playback: fake.playback,
        stream: held.stream,
        mimeType: "video/mp4",
        bitsPerSecond: 1,
        makeRecorder: () => {
          throw new Error("no such type");
        },
        signal: new AbortController().signal,
        tail: 0,
      }),
      /no such type/,
    );
    assert.deepEqual(held.stopped.sort(), ["audio", "video"]);
    assert.equal(fake.listeners.size, 0);
  });

  it("leaves a playback that was replaced alone", async () => {
    const fake = fakePlayback(4);
    let replaced = false;
    const { done, controller } = run(fake, { current: () => !replaced });
    fake.at(1);
    fake.calls.length = 0;
    replaced = true;
    controller.abort(new MovieCancelled("replaced"));
    await assert.rejects(done, MovieCancelled);
    assert.deepEqual(fake.calls, [], "not paused, not moved");
  });

  it("gives the stage back when a capture is stopped, and measures the frame before its bar", () => {
    const view = source("view.ts");
    const stop = view.slice(
      view.indexOf("function stopCapture"),
      view.indexOf("function until"),
    );
    assert.match(stop, /session\.stage\.release\(\)/);
    const start = view.slice(view.indexOf("async function capture("));
    assert.ok(
      start.indexOf("frame: { width: holder.clientWidth") <
        start.indexOf("holder.append(box)"),
    );
    assert.match(view, /session\.frame\.width/);
    assert.doesNotMatch(view, /movieSize\(holder\.client/);
    assert.doesNotMatch(view, /gifSize\(holder\.client/);
    assert.match(view, /target \$\{MOVIE_FPS\} fps/);
    const css = readFileSync(
      join(import.meta.dirname, "../src/view/view.css"),
      "utf8",
    );
    assert.match(css, /#capture \{[^}]*position: absolute/);
  });
});
