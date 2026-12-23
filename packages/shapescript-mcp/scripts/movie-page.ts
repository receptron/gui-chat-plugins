// The page `render-movie.ts` runs in a browser: the view's own stage, one for
// each scene that is open, held at the movie's size, stood at each frame's
// time with the stage's own seek and read back as a PNG. A frame of a
// transition is two scenes, each stood at its own time and laid over the
// other here. It is told the scripts and their glyphs as data, fetches
// nothing, and plays no sound.
import { lumaDissolve } from "@gui-chat-plugin/shapescript";
import type { Faces } from "../src/fonts";
import { aniFilesOf } from "../src/view/ani";
import { makeStage, type Stage } from "../src/view/stage";
import { frameSum } from "./movieBlur";

export interface MovieJob {
  /** The name the scene is drawn by afterwards; "" unless given. */
  scene?: string;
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
  /** True where the script has music or speech. */
  sound: boolean;
}

/** One open scene's part in a frame: where it stands, and its share. */
export interface MovieLayer {
  scene: string;
  time: number;
  /** Opacity in a dissolve, the fraction covered in a wipe; 0 is not drawn. */
  weight: number;
}

/** A frame: one scene, or the leaving one then the arriving one. */
export interface MovieShown {
  layers: MovieLayer[];
  mix?: {
    kind: "dissolve" | "wipe" | "fadeBlack" | "luma";
    /** The share of the picture that is black. */
    black: number;
    direction?: "right" | "left" | "down" | "up";
    /** A `luma`'s own (`lumaDissolve`). */
    order?: "bright" | "dark";
    softness?: number;
  };
}

/** A storyboard's sheet: `columns` by `rows` panels, each a picture of
 *  `width` by `height` with a line of `label` pixels under it. */
export interface MovieSheet {
  columns: number;
  rows: number;
  width: number;
  height: number;
  label: number;
  gap: number;
}

export interface MoviePage {
  /** Draws a scene and keeps it open beside the others. */
  open(job: MovieJob): MovieOpened;
  /** The frame, as a PNG in base64. */
  frame(shown: MovieShown): string;
  /** One frame with motion blur: the mean of these pictures of it (each the
   *  frame a little later, `movieBlur.ts`), as a PNG in base64. */
  blurred(shown: MovieShown[]): string;
  /** Starts an empty sheet. */
  sheet(layout: MovieSheet): void;
  /** Draws a frame into panel `index` of the sheet, with `label` under it. */
  panel(index: number, label: string, shown: MovieShown): void;
  /** The sheet, as a PNG in base64. */
  sheetPng(): string;
  /** Closes one scene, or all of them. */
  close(scene?: string): void;
}

const stages = new Map<string, { stage: Stage; holder: HTMLElement }>();
let paper: HTMLCanvasElement | undefined;
let ground = "#000000";
let board: { canvas: HTMLCanvasElement; layout: MovieSheet } | undefined;

const png = (canvas: HTMLCanvasElement): string =>
  canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");

const pen = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const draw = canvas.getContext("2d");
  if (!draw) throw new Error("no 2D canvas");
  return draw;
};

/** Draws the frame on the paper. Each scene is copied in the same task as it
 *  was rendered, before it is cleared, and over the ground: what is
 *  see-through in the drawing is not in a movie. */
function compose({ layers, mix }: MovieShown): HTMLCanvasElement {
  if (!paper) throw new Error("no movie is open");
  const { width, height } = paper;
  const draw = pen(paper);
  draw.globalAlpha = 1;
  draw.fillStyle = ground;
  draw.fillRect(0, 0, width, height);
  layers.forEach((layer, index) => {
    if (!(layer.weight > 0)) return;
    const open = stages.get(layer.scene);
    if (!open) throw new Error(`scene "${layer.scene}" is not open`);
    const { canvas } = open.stage.at(layer.time);
    const arriving = index > 0;
    if (arriving && mix?.kind === "wipe") {
      // The arriving scene's own pixels, over the part its edge has passed.
      const down = mix.direction === "down" || mix.direction === "up";
      const far = mix.direction === "left" || mix.direction === "up";
      const side = down ? height : width;
      const span = Math.round(Math.min(1, layer.weight) * side);
      const from = far ? side - span : 0;
      if (span <= 0) return;
      draw.save();
      draw.beginPath();
      if (down) draw.rect(0, from, width, span);
      else draw.rect(from, 0, span, height);
      draw.clip();
      draw.drawImage(canvas, 0, 0, width, height);
      draw.restore();
      return;
    }
    if (arriving && mix?.kind === "luma") {
      // The leaving picture as drawn so far, the arriving one over the ground
      // again, and the two mixed pixel by pixel in the order of brightness.
      const mixed = draw.getImageData(0, 0, width, height);
      draw.fillRect(0, 0, width, height);
      draw.drawImage(canvas, 0, 0, width, height);
      const into = draw.getImageData(0, 0, width, height);
      lumaDissolve(mixed, mixed, into, layer.weight, mix);
      draw.putImageData(mixed, 0, 0);
      return;
    }
    draw.globalAlpha =
      arriving && mix?.kind === "dissolve" ? Math.min(1, layer.weight) : 1;
    draw.drawImage(canvas, 0, 0, width, height);
    draw.globalAlpha = 1;
  });
  if (mix && mix.black > 0) {
    draw.globalAlpha = Math.min(1, mix.black);
    draw.fillStyle = "#000000";
    draw.fillRect(0, 0, width, height);
    draw.globalAlpha = 1;
  }
  return paper;
}

const page: MoviePage = {
  open(job) {
    const name = job.scene ?? "";
    page.close(name);
    if (aniFilesOf(job.script).size)
      throw new Error(
        "the script places a `vrm` avatar, whose files this offline renderer does not have",
      );
    const holder = document.createElement("div");
    holder.style.width = `${job.width}px`;
    holder.style.height = `${job.height}px`;
    document.body.append(holder);
    const made = makeStage(holder);
    stages.set(name, { stage: made, holder });
    try {
      made.fonts(job.fonts);
      // (At time 0 and paused: only `at` moves it from here.)
      const drawn = made.draw(job.script, undefined, 0);
      const got = made.hold(
        { width: job.width, height: job.height },
        job.ground,
      );
      if (!paper || paper.width !== got.width || paper.height !== got.height) {
        paper = document.createElement("canvas");
        paper.width = got.width;
        paper.height = got.height;
      }
      ground = `#${job.ground.toString(16).padStart(6, "0")}`;
      return {
        duration: drawn.playback?.duration ?? 0,
        width: got.width,
        height: got.height,
        warnings: drawn.skipped,
        sound: Boolean(drawn.jingle ?? drawn.dialogue),
      };
    } catch (error) {
      page.close(name);
      throw error;
    }
  },
  frame(shown) {
    return png(compose(shown));
  },
  blurred(shown) {
    const [only] = shown;
    if (only && shown.length === 1) return page.frame(only);
    if (!paper) throw new Error("no movie is open");
    const { width, height } = paper;
    const sum = frameSum(width * height);
    for (const one of shown)
      sum.add(pen(compose(one)).getImageData(0, 0, width, height).data);
    const mean = new ImageData(width, height);
    sum.mean(mean.data);
    pen(paper).putImageData(mean, 0, 0);
    return png(paper);
  },
  sheet(layout) {
    const canvas = document.createElement("canvas");
    canvas.width = layout.gap + layout.columns * (layout.width + layout.gap);
    canvas.height =
      layout.gap + layout.rows * (layout.height + layout.label + layout.gap);
    const draw = pen(canvas);
    draw.fillStyle = "#111318";
    draw.fillRect(0, 0, canvas.width, canvas.height);
    board = { canvas, layout };
  },
  panel(index, label, shown) {
    if (!board) throw new Error("no sheet was started");
    const { canvas, layout } = board;
    const x =
      layout.gap + (index % layout.columns) * (layout.width + layout.gap);
    const y =
      layout.gap +
      Math.floor(index / layout.columns) *
        (layout.height + layout.label + layout.gap);
    const draw = pen(canvas);
    draw.imageSmoothingQuality = "high";
    draw.drawImage(compose(shown), x, y, layout.width, layout.height);
    draw.fillStyle = "#d8dce4";
    draw.font = `${Math.round(layout.label * 0.6)}px sans-serif`;
    draw.textBaseline = "middle";
    draw.fillText(
      label,
      x + 2,
      y + layout.height + layout.label / 2,
      layout.width - 4,
    );
  },
  sheetPng() {
    if (!board) throw new Error("no sheet was started");
    return png(board.canvas);
  },
  close(scene) {
    for (const [name, open] of [...stages])
      if (scene === undefined || scene === name) {
        open.stage.dispose();
        open.holder.remove();
        stages.delete(name);
      }
    if (!stages.size) paper = undefined;
  },
};

Object.assign(window, { shapescriptMovie: page });
