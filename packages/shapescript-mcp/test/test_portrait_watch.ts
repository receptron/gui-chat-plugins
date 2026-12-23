// scripts/portrait-watch.ts: the 9:16 edition of the watch film. It is made
// from the four scenes as they are, so what is checked is what it changes and
// what it must not: the watch, the lights' count, each scene's length and the
// edit are the wide film's; each camera is another, and the end card's words
// are in the tall frame, in the middle and under the watch. No browser and no
// ffmpeg run here: PORTRAIT.md has the render.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { describe, it } from "node:test";
import * as THREE from "three";
import {
  animationOf,
  astToThreeJS,
  cameraAt,
  compileMovie,
  parseShapeScript,
  sceneInfoOf,
  seekPose,
  type MovieSpec,
} from "@gui-chat-plugin/shapescript";
import {
  MOVIE,
  PORTRAIT,
  SHOTS,
  WATCH_DIR,
  inside,
  portraitFiles,
  portraitMovie,
  portraitScene,
  writeEdition,
  type Shot,
} from "../scripts/portrait-watch";

const wide = (name: string): string =>
  readFileSync(join(WATCH_DIR, name), "utf8");
const files = portraitFiles();
const tall = (shot: Shot): string => files[`${shot}.shape`] ?? "";
const build = (script: string) => astToThreeJS(parseShapeScript(script));
const SECONDS: Record<Shot, number> = {
  macro: 6,
  assembly: 10,
  orbit: 10,
  hero: 5.5,
};
const ASPECT = PORTRAIT.width / PORTRAIT.height;
const SCENE = "// ---- the scene ----";
const CAMERA = /^camera \{\n[\s\S]*?\n\}$/m;
const without = (script: string, part: RegExp): string => {
  assert.match(script, part);
  return script.replace(part, "");
};

/** The scene's camera at a time, as three's, for a picture nine by sixteen. */
function cameraOf(script: string, time: number): THREE.PerspectiveCamera {
  // (Only the script down to the watch is built: the camera is before it.)
  const top = script.slice(0, script.indexOf("// ---- NOVA / 01: the watch"));
  const scripted = sceneInfoOf(build(top)).camera;
  assert.ok(scripted, "the scene has a camera");
  const { position, look, fov } = cameraAt(scripted, time, ASPECT);
  assert.ok(position && look && fov, "it stands, looks and has an angle");
  const camera = new THREE.PerspectiveCamera(fov, ASPECT, 0.1, 100);
  camera.position.set(position.x, position.y, position.z);
  camera.lookAt(look.x, look.y, look.z);
  camera.updateMatrixWorld(true);
  return camera;
}

/** Where a box is in the picture: -1 to 1 across and up it. */
function inPicture(box: THREE.Box3, camera: THREE.PerspectiveCamera) {
  const out = new THREE.Box2();
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        out.expandByPoint(new THREE.Vector2(p.x, p.y));
      }
  return out;
}

describe("scripts/portrait-watch.ts", () => {
  it("is five files, the same each time, and 9:16", () => {
    assert.deepEqual(Object.keys(files), [
      ...SHOTS.map((shot) => `${shot}.shape`),
      MOVIE,
    ]);
    assert.deepEqual(portraitFiles(), files);
    assert.equal(PORTRAIT.width * 16, PORTRAIT.height * 9);
  });

  for (const shot of SHOTS)
    it(`${shot}: only the camera${shot === "hero" ? ", the key's aim and the card" : ""} is another`, () => {
      const [before, after] = [wide(`${shot}.shape`), tall(shot)];
      assert.match(
        after,
        /^\/\/ 9:16 edition, made by scripts\/portrait-watch/,
      );
      const body = after.slice(after.indexOf("\n") + 1);
      assert.notEqual(body.match(CAMERA)?.[0], before.match(CAMERA)?.[0]);
      if (shot !== "hero")
        // All of it but the camera: the watch, the lights, the look, the scene.
        assert.equal(without(body, CAMERA), without(before, CAMERA));
      else {
        // Up to the scene, all but the camera and two lines of the key light.
        const head = (script: string) =>
          without(script.slice(0, script.indexOf(SCENE)), CAMERA).split("\n");
        const differing = head(body).filter(
          (line, index) => line !== head(before)[index],
        );
        assert.deepEqual(differing, [
          "    position -5 5 9",
          "    target 0 -4 0",
        ]);
        assert.equal(head(body).length, head(before).length);
      }

      const model = build(after);
      const info = sceneInfoOf(model);
      assert.deepEqual(info.warnings, []);
      assert.equal(animationOf(model)?.duration, SECONDS[shot]);
      const was = sceneInfoOf(build(before));
      // The keys are at the times they were, so the moves land where they did.
      assert.deepEqual(
        info.camera?.stage?.position?.times,
        was.camera?.stage?.position?.times,
      );
      assert.equal(info.lights?.length, was.lights?.length);
      assert.deepEqual(info.postprocess, was.postprocess);
    });

  it("looks at the watch through every camera, all the way", () => {
    // The case's middle is the origin in every scene. It is in the picture at
    // each second of the three shots that are of the watch whole.
    for (const shot of ["assembly", "orbit", "hero"] as const)
      for (let time = 0; time <= SECONDS[shot]; time += 0.5) {
        const p = new THREE.Vector3().project(cameraOf(tall(shot), time));
        assert.ok(
          Math.abs(p.x) < 0.5 && Math.abs(p.y) < 0.6,
          `${shot} at ${time} s: the watch is at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`,
        );
      }
  });

  it("lays the end card out with the words under a watch in the middle", () => {
    const hero = tall("hero");
    const head = hero.slice(0, hero.indexOf(SCENE));
    const card = hero.slice(hero.indexOf("// The name"));
    assert.ok(card.length > 100 && !/\bWatch\b/.test(card));
    for (const text of ['"N" "O" "V" "A"', "TIME,  MACHINED.", "28 JEWELS"])
      assert.ok(card.includes(text), text);
    const boxOf = (script: string, time: number): THREE.Box3 => {
      const model = build(script);
      seekPose(model, time);
      model.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(model);
    };
    for (const time of [0, 3.2, 5.5]) {
      const words = boxOf(head + card, time);
      const watch = boxOf(
        `${head}group {\n orientation 0 -0.03 0.02\n Watch\n}\n`,
        time,
      );
      // In the world: the words are centred, and all under the strap's end.
      assert.ok(Math.abs(words.min.x + words.max.x) < 0.1, "centred");
      assert.ok(words.max.y < watch.min.y, "under the watch");
      // In the picture: inside it with a margin, and wide enough to read.
      const camera = cameraOf(hero, time);
      const seen = inPicture(words, camera);
      assert.ok(seen.min.x > -0.9 && seen.max.x < 0.9, `across at ${time} s`);
      assert.ok(seen.min.y > -0.95, `the last line is in at ${time} s`);
      assert.ok(seen.max.x - seen.min.x > 1.2, "over 60% of the width");
      // The case, 4.3 across, is in the middle and whole.
      const face = inPicture(
        new THREE.Box3(
          new THREE.Vector3(-2.15, -2.15, 0),
          new THREE.Vector3(2.15, 2.15, 0),
        ),
        camera,
      );
      assert.ok(Math.abs(face.min.x + face.max.x) < 0.01);
      assert.ok(face.max.y < 0.9 && face.max.x - face.min.x > 0.8);
    }
    // The small print: about 41 px to a unit at the end when the picture is
    // 360 across, so capitals of `size` 0.36 are about 8 px high.
    assert.match(card, /size 0\.36 0\.36 0\.01/);
  });

  it("keeps the edit: the same shots, frames and dissolves, 720 at 24", () => {
    const before = JSON.parse(wide(MOVIE)) as MovieSpec;
    const after = JSON.parse(files[MOVIE] ?? "") as MovieSpec;
    assert.equal(after.name, "NOVA / 01 (9:16)");
    assert.deepEqual({ ...after, name: before.name }, before);
    assert.equal(portraitMovie(wide(MOVIE)), files[MOVIE]);
    const durations = Object.fromEntries(
      SHOTS.map((shot) => [shot, SECONDS[shot]]),
    );
    const [a, b] = [before, after].map((spec) =>
      compileMovie(spec, { durations }),
    );
    assert.equal(b?.frames, 720);
    assert.equal(b?.fps, 24);
    assert.deepEqual(b?.shots, a?.shots);
  });

  it("refuses an original it no longer fits, and leaves the wide film be", () => {
    const hero = wide("hero.shape");
    assert.throws(
      () =>
        portraitScene("hero", hero.replace("target -1 0 0", "target 0 0 0")),
      /hero\.shape: the key light's aim was found 0 times, not once/,
    );
    assert.throws(
      () =>
        portraitScene(
          "orbit",
          `${wide("orbit.shape")}camera {\n    fov 0.2\n}\n`,
        ),
      /orbit\.shape: its camera was found 2 times, not once/,
    );
    assert.throws(() => portraitScene("macro", "cube"), /found 0 times/);
    // Nothing of the edition is in the wide film's directory.
    for (const shot of SHOTS)
      assert.doesNotMatch(wide(`${shot}.shape`), /9:16|portrait/);
  });

  describe("writing it", () => {
    const NAMES = [...SHOTS.map((shot) => `${shot}.shape`), MOVIE];
    type Place = { root: string; film: string };
    // A copy of the wide film's sources, so a write that went wrong would
    // spoil this and not the repository's.
    const within = (run: (at: Place) => void) => {
      const root = mkdtempSync(join(tmpdir(), "portrait-watch-"));
      const film = join(root, "watch");
      try {
        mkdirSync(film);
        for (const name of NAMES)
          cpSync(join(WATCH_DIR, name), join(film, name));
        run({ root, film });
        // Whatever happened, the film is its five files, as they were.
        assert.deepEqual(readdirSync(film).sort(), [...NAMES].sort());
        for (const name of NAMES)
          assert.equal(readFileSync(join(film, name), "utf8"), wide(name));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    it("makes a new directory with the five files, once", () =>
      within(({ root, film }) => {
        const dir = writeEdition(join(root, "tall"), film);
        assert.deepEqual(readdirSync(dir).sort(), [...NAMES].sort());
        for (const name of NAMES)
          assert.equal(readFileSync(join(dir, name), "utf8"), files[name]);
        // And not a second time: what is there now is kept.
        writeFileSync(join(dir, MOVIE), "mine");
        assert.throws(
          () => writeEdition(join(root, "tall"), film),
          /already there/,
        );
        assert.equal(readFileSync(join(dir, MOVIE), "utf8"), "mine");
      }));

    it("refuses a name that is taken, and replaces nothing", () =>
      within(({ root, film }) => {
        const mine = join(root, "mine");
        mkdirSync(mine);
        writeFileSync(join(mine, "hero.shape"), "mine");
        writeFileSync(join(root, "file"), "mine");
        mkdirSync(join(root, "empty"));
        symlinkSync(film, join(root, "to-film"));
        symlinkSync(mine, join(root, "to-mine"));
        symlinkSync(join(root, "nowhere"), join(root, "dangling"));
        symlinkSync(join(mine, "hero.shape"), join(root, "to-file"));
        const before = readdirSync(root).sort();
        for (const name of [
          "mine",
          "empty",
          "file",
          "to-film",
          "to-mine",
          "dangling",
          "to-file",
          "watch",
          "mine/../watch",
        ])
          assert.throws(
            () => writeEdition(join(root, name), film),
            /already there/,
            name,
          );
        assert.deepEqual(readdirSync(root).sort(), before);
        assert.deepEqual(readdirSync(mine), ["hero.shape"]);
        assert.equal(readFileSync(join(mine, "hero.shape"), "utf8"), "mine");
        assert.equal(readFileSync(join(root, "file"), "utf8"), "mine");
        assert.deepEqual(readdirSync(join(root, "empty")), []);
        assert.ok(!existsSync(join(root, "nowhere")));
      }));

    it("refuses a place inside the wide film, by any path", () =>
      within(({ root, film }) => {
        symlinkSync(film, join(root, "alias"));
        writeFileSync(join(root, "file"), "mine");
        for (const target of [join(film, "tall"), join(root, "alias", "tall")])
          assert.throws(
            () => writeEdition(target, film),
            /inside the wide film's own directory/,
          );
        for (const target of [
          join(root, "no", "tall"),
          join(root, "file", "tall"),
        ])
          assert.throws(
            () => writeEdition(target, film),
            /not a directory to make it in/,
          );
        assert.ok(!existsSync(join(root, "no")));
        assert.equal(readFileSync(join(root, "file"), "utf8"), "mine");
      }));

    // Windows CI: the film on D:, the temporary directory on C:. `relative`
    // has no way from one volume to another and gives the path back whole,
    // which begins with no `..` and was taken for a place inside.
    it("knows another volume is outside, and a boundary from a prefix", () => {
      type Case = [parent: string, path: string, is: boolean];
      const movie = String.raw`D:\a\repo\examples\movie`;
      const film = String.raw`${movie}\watch`;
      const temp = String.raw`C:\Users\runneradmin\AppData\Local\Temp\portrait-watch-NfEePI\tall`;
      assert.equal(win32.relative(film, temp), temp);
      const windows: Case[] = [
        [film, temp, false],
        [film, String.raw`C:\a\repo\examples\movie\watch\tall`, false],
        [film, String.raw`\\server\share\watch\tall`, false],
        [String.raw`\\server\share\watch`, String.raw`D:\tall`, false],
        [film, film, true],
        [film, String.raw`${film}\tall`, true],
        [film, String.raw`${film}\a\b`, true],
        [film, String.raw`${film}\..tall`, true],
        // Names fold on Windows, and either slash separates.
        [film, String.raw`d:\A\Repo\examples\movie\WATCH\tall`, true],
        [film, "D:/a/repo/examples/movie/watch/tall", true],
        [film, movie, false],
        [film, String.raw`${movie}\tall`, false],
        [film, String.raw`${movie}\watch-tall`, false],
        [film, String.raw`${movie}\watch2\tall`, false],
        [film, String.raw`D:\tall`, false],
      ];
      for (const [parent, path, is] of windows)
        assert.equal(inside(parent, path, win32), is, `${parent} > ${path}`);
      const elsewhere: Case[] = [
        ["/film/watch", "/film/watch", true],
        ["/film/watch", "/film/watch/tall", true],
        ["/film/watch", "/film/watch/..tall", true],
        ["/film/watch", "/film/watch-tall", false],
        ["/film/watch", "/film", false],
        ["/film/watch", "/tmp/tall", false],
      ];
      for (const [parent, path, is] of elsewhere)
        assert.equal(inside(parent, path, posix), is, `${parent} > ${path}`);
    });

    it("makes nothing for a film it does not fit", () =>
      within(({ root, film }) => {
        const other = join(root, "other");
        cpSync(film, other, { recursive: true });
        writeFileSync(join(other, "orbit.shape"), "cube\n");
        assert.throws(
          () => writeEdition(join(root, "tall"), other),
          /orbit\.shape: its camera was found 0 times/,
        );
        assert.ok(!existsSync(join(root, "tall")));
      }));

    it("as a script: exit 2 on a directory that is there, 0 on a new one", () => {
      const root = mkdtempSync(join(tmpdir(), "portrait-watch-"));
      try {
        const run = (target: string) =>
          spawnSync(
            process.execPath,
            [
              "--import",
              "tsx",
              join(import.meta.dirname, "../scripts/portrait-watch.ts"),
              target,
            ],
            { encoding: "utf8", cwd: join(import.meta.dirname, "..") },
          );
        const refused = run(root);
        assert.equal(refused.status, 2, refused.stderr);
        assert.match(refused.stderr, /portrait-watch: .* is already there/);
        assert.deepEqual(readdirSync(root), []);
        const made = run(join(root, "tall"));
        assert.equal(made.status, 0, made.stderr);
        assert.deepEqual(
          readdirSync(join(root, "tall")).sort(),
          [...NAMES].sort(),
        );
        assert.equal(run(WATCH_DIR).status, 2);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});
