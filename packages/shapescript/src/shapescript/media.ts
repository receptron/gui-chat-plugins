// Video frames: pictures that change with time, for a script's
// `texture "name"` and an overlay's `image "name"`.
//
// As with a picture (`textures.ts`), a script names a video and never loads
// one: the host decodes it beforehand, into a bounded run of RGBA frames with
// their times, and nothing here touches a file, a network or the DOM. A video
// reaches a script as the texture asset of one of its frames
// (`videoTextureAssets`), so the script, its limits and its warnings are those
// of a picture; a viewer then writes the frame of each time into the textures
// already on the model (`seekVideoTextures`). A host that never calls either
// has no video and nothing changes.

import type * as THREE from "three";
import {
  textureAssetProblem,
  type TextureAsset,
  type TextureAssets,
} from "./textures";

/** One frame: its pixels (as a `TextureAsset`'s: RGBA bytes from the top
 *  row) and the second it is shown from, until the next frame's. */
export interface VideoFrame {
  time: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** A decoded video: frames of one size, their times rising from the first. */
export interface VideoAsset {
  width: number;
  height: number;
  frames: readonly VideoFrame[];
  /** Seconds it lasts. Without it, the last frame is held as long as the
   *  frames before it were apart. */
  duration?: number;
  /** Starts again after `duration`; otherwise its last frame stays. */
  loop?: boolean;
}

/** Videos by the name a script writes, as `TextureAssets` are. */
export type VideoAssets = Readonly<Record<string, VideoAsset>>;

/** The most frames one video holds. */
export const MAX_VIDEO_FRAMES = 600;
/** The most pixel bytes one video's frames hold together. */
export const MAX_VIDEO_BYTES = 128 * 1024 * 1024;
/** A time this close before a frame's is that frame's: `frame / fps` computed
 *  two ways lands on one frame. */
const SEEK_EPSILON = 1e-6;

/** Why a video cannot be drawn, or null for one that can. */
export function videoAssetProblem(video: unknown): string | null {
  const { width, height, frames, duration } = (video ??
    {}) as Partial<VideoAsset>;
  if (!Array.isArray(frames) || frames.length < 1) return "it has no frames";
  if (frames.length > MAX_VIDEO_FRAMES)
    return `it has ${frames.length} frames, and the most is ${MAX_VIDEO_FRAMES}`;
  let before = -Infinity;
  for (const [index, frame] of frames.entries()) {
    const time: unknown = (frame as Partial<VideoFrame> | null)?.time;
    if (typeof time !== "number" || !Number.isFinite(time) || time < 0)
      return `frame ${index} has no time of 0 or more seconds`;
    if (time <= before) return `frame ${index} is not after the one before it`;
    before = time;
    const problem = textureAssetProblem({ width, height, data: frame.data });
    if (problem !== null) return `frame ${index}: ${problem}`;
  }
  const bytes = frames.length * (width as number) * (height as number) * 4;
  if (bytes > MAX_VIDEO_BYTES)
    return `its frames hold ${bytes} bytes, and the most is ${MAX_VIDEO_BYTES}`;
  if (
    duration !== undefined &&
    !(typeof duration === "number" && duration > before && duration < Infinity)
  )
    return "its duration is not after its last frame";
  return null;
}

/** Seconds a video lasts: its `duration`, or its last frame held as long as
 *  the others were apart on average (0 for a single frame). */
export function videoDuration(video: VideoAsset): number {
  if (video.duration !== undefined) return video.duration;
  const first = video.frames[0]?.time ?? 0;
  const last = video.frames.at(-1)?.time ?? 0;
  const steps = video.frames.length - 1;
  return steps > 0 ? last + (last - first) / steps : last;
}

/** Which frame is shown at `time` seconds: the last one whose time has come,
 *  the first before any has, and after the end the last (or, with `loop`, the
 *  one that far into the next round). The same answer for the same time,
 *  whatever was asked before: nothing is played, only looked up. */
export function videoFrameIndex(video: VideoAsset, time: number): number {
  const { frames } = video;
  let t = Number.isFinite(time) ? time : 0;
  const duration = videoDuration(video);
  if (video.loop && duration > 0 && t >= duration) {
    const into = t % duration;
    // (A whole number of rounds computed a hair short is the first frame.)
    t = duration - into <= SEEK_EPSILON ? 0 : into;
  }
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((frames[middle]?.time ?? Infinity) <= t + SEEK_EPSILON) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The frame shown at `time`, as a picture (its pixels are the video's own,
 *  not a copy). */
export function videoFrameAt(video: VideoAsset, time: number): TextureAsset {
  const frame = video.frames[videoFrameIndex(video, time)];
  if (!frame) throw new Error("a video with no frames has no picture");
  return { width: video.width, height: video.height, data: frame.data };
}

/** Each video's frame at `time` as a texture asset of its name: what a host
 *  adds to the pictures it supplies (`ConversionOptions.textures`,
 *  `setTextureAssets`), so `texture "clip"` draws the video. A video that
 *  cannot be drawn (`videoAssetProblem`) is left out, and the script is then
 *  told its texture is missing, as for a picture. */
export function videoTextureAssets(
  videos: VideoAssets,
  time = 0,
): TextureAssets {
  const assets: Record<string, TextureAsset> = {};
  for (const [name, video] of Object.entries(videos))
    if (videoAssetProblem(video) === null)
      assets[name] = videoFrameAt(video, time);
  return assets;
}

/** The frame each texture's pixels were last written from. */
const shown = new WeakMap<THREE.Texture["source"], VideoFrame>();
/** The frame each texture was last told to send to the graphics card. */
const uploaded = new WeakMap<THREE.Texture, VideoFrame>();

/** Writes each video's frame at `time` into the textures of its name under
 *  `root` (a built model, or a viewer's own scene of overlay images): the
 *  data textures `textureFromAsset` made, found by their name. A texture of
 *  another size than the video (the host's asset of that name was a picture)
 *  is left alone, as is one already showing the frame. Returns how many
 *  textures changed, so a viewer knows whether to draw again. */
export function seekVideoTextures(
  root: THREE.Object3D,
  videos: VideoAssets,
  time: number,
): number {
  const seen = new Set<THREE.Texture>();
  let changed = 0;
  root.traverse((object) => {
    const { material } = object as Partial<THREE.Mesh>;
    for (const one of [material ?? []].flat())
      for (const value of Object.values(one)) {
        const texture = value as THREE.DataTexture | null;
        if (!texture?.isDataTexture || seen.has(texture)) continue;
        seen.add(texture);
        if (!Object.hasOwn(videos, texture.name)) continue;
        const video = videos[texture.name] as VideoAsset;
        const { width, height, data } = texture.image;
        const frame = video.frames[videoFrameIndex(video, time)];
        const rowBytes = width * 4;
        if (
          !frame ||
          !data ||
          video.width !== width ||
          video.height !== height ||
          frame.data.length !== rowBytes * height
        )
          continue;
        // Textures laid two ways share their pixels (`texture.clone()`):
        // written once, and each told to send them again.
        const fresh = shown.get(texture.source) !== frame;
        const stale = uploaded.get(texture) !== frame;
        if (fresh) {
          const pixels = data as Uint8Array;
          // Bottom row first, as `textureFromAsset` lays a picture.
          for (let row = 0; row < height; row++)
            pixels.set(
              frame.data.subarray(row * rowBytes, (row + 1) * rowBytes),
              (height - 1 - row) * rowBytes,
            );
          shown.set(texture.source, frame);
        }
        if (!stale) continue;
        uploaded.set(texture, frame);
        texture.needsUpdate = true;
        changed++;
      }
  });
  return changed;
}
