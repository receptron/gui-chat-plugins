// The page `render-movie.ts` runs in a browser: the view's own stage, held at
// the movie's size, stood at each frame's time with the stage's own seek and
// read back as a PNG. It is told the script and its glyphs as data, fetches
// nothing, and plays no sound.
import type { Faces } from "../src/fonts";
import { aniFilesOf } from "../src/view/ani";
import { makeStage, type Stage } from "../src/view/stage";

export interface MovieJob {
  script: string;
  fonts: Faces;
  width: number;
  height: number;
  /** What is behind a model whose script names no background, 0xRRGGBB. */
  ground: number;
}

export interface MovieOpened {
  /** Seconds the model's motion lasts: 0 where it stands still. */
  duration: number;
  /** The drawing buffer the browser really gave. */
  width: number;
  height: number;
  /** What the engine skipped or printed. */
  warnings: string[];
  /** True where the script has music or speech, which is not rendered here. */
  sound: boolean;
}

export interface MoviePage {
  open(job: MovieJob): MovieOpened;
  /** The frame at `time` seconds, as a PNG in base64. */
  frame(time: number): string;
  close(): void;
}

let stage: Stage | undefined;
let paper: HTMLCanvasElement | undefined;
let ground = "#000000";

const page: MoviePage = {
  open(job) {
    page.close();
    if (aniFilesOf(job.script).size)
      throw new Error(
        "the script places a `vrm` avatar, whose files this offline renderer does not have",
      );
    const holder = document.createElement("div");
    holder.style.width = `${job.width}px`;
    holder.style.height = `${job.height}px`;
    document.body.replaceChildren(holder);
    const made = makeStage(holder);
    stage = made;
    made.fonts(job.fonts);
    // (At time 0 and paused: only `at` moves it from here.)
    const drawn = made.draw(job.script, undefined, 0);
    const got = made.hold({ width: job.width, height: job.height }, job.ground);
    paper = document.createElement("canvas");
    paper.width = got.width;
    paper.height = got.height;
    ground = `#${job.ground.toString(16).padStart(6, "0")}`;
    return {
      duration: drawn.playback?.duration ?? 0,
      width: got.width,
      height: got.height,
      warnings: drawn.skipped,
      sound: Boolean(drawn.jingle ?? drawn.dialogue),
    };
  },
  frame(time) {
    if (!stage || !paper) throw new Error("no movie is open");
    const { canvas } = stage.at(time);
    // Copied in the same task as it was rendered, before it is cleared, and
    // over the ground: what is see-through in the drawing is not in a movie.
    const draw = paper.getContext("2d");
    if (!draw) throw new Error("no 2D canvas");
    draw.fillStyle = ground;
    draw.fillRect(0, 0, paper.width, paper.height);
    draw.drawImage(canvas, 0, 0, paper.width, paper.height);
    return paper.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
  },
  close() {
    stage?.dispose();
    stage = undefined;
    paper = undefined;
  },
};

Object.assign(window, { shapescriptMovie: page });
