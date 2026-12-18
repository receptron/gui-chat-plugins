// What `get_motion_info` answers: where Ani's bones are through one of her
// motions, read from numbers worked out beforehand (src/motionData.ts). No file
// is fetched or posed here; for "Ani" the host's library is asked which version
// is the latest.
import {
  ANI_AVATAR,
  ANI_MOTIONS,
  isAvatarRef,
  motionFile,
  type AniMotion,
} from "./ani";
import {
  latestLibraryAni,
  LIBRARY_ANI_ID,
  LIBRARY_ANI_NAME,
} from "./libraryAni";
import { MOTION_BONES, type MotionBone } from "./motionBones";
import { MOTION_DATA } from "./motionData";
import { comparedWithStill, VERIFIED_AVATARS } from "./motionEquivalence";

export const DEFAULT_SAMPLE_INTERVAL = 0.1;
export const LEAST_SAMPLE_INTERVAL = 0.05;
export const MOST_SAMPLE_INTERVAL = 2;
export const DEFAULT_MOTION_BONES: readonly MotionBone[] = [
  "hips",
  "head",
  "leftFoot",
  "rightFoot",
];
/** The most bone positions in one answer (samples × bones). */
export const MOST_MOTION_POSITIONS = 2000;

export const MOTION_INPUT_SCHEMA = {
  type: "object",
  properties: {
    model: {
      type: "string",
      description: `The character: "${ANI_AVATAR}" (the default, the bundled file), "${LIBRARY_ANI_NAME}" (the latest version of the library's Ani, where this server searches the library) or an exact ref of the library's Ani. "${LIBRARY_ANI_NAME}" and a ref are answered only for a file the numbers were verified for; anything else is refused.`,
    },
    motion: {
      type: "string",
      enum: ANI_MOTIONS.map(motionFile),
      description: "The motion, as a script names it.",
    },
    sampleInterval: {
      type: "number",
      minimum: LEAST_SAMPLE_INTERVAL,
      maximum: MOST_SAMPLE_INTERVAL,
      description: `Seconds between samples; ${DEFAULT_SAMPLE_INTERVAL} by default. The last sample is always at the motion's end.`,
    },
    bones: {
      type: "array",
      minItems: 1,
      maxItems: MOTION_BONES.length,
      uniqueItems: true,
      items: { type: "string", enum: [...MOTION_BONES] },
      description: `The bones to report; by default ${DEFAULT_MOTION_BONES.join(", ")}. Samples × bones is at most ${MOST_MOTION_POSITIONS}.`,
    },
  },
  required: ["motion"],
  additionalProperties: false,
};

type Answer = { ok: true; info: object } | { ok: false; message: string };

const rounded = (value: number, places = 4): number =>
  Number(value.toFixed(places));

/** What of the deployment an answer depends on. */
export type MotionHost = {
  searchAvatars?:
    ((query: string, id?: string) => Promise<unknown>) | undefined;
  /** Whether `render_frames` is offered, to name it in a refusal. */
  animates?: boolean;
};

type Avatar =
  | { ok: true; library: { resolvedRef: string; sha256: string } | null }
  | { ok: false; message: string };

const digestIn = (ref: string): string =>
  ref.slice(ref.lastIndexOf("/") + 1, -".vrm".length);

/** Which file `model` means, when the stored numbers hold for it. */
async function avatarOf(model: unknown, host: MotionHost): Promise<Avatar> {
  if (model === ANI_AVATAR) return { ok: true, library: null };
  const refuse = (why: string): Avatar => ({
    ok: false,
    message: `${why}. Numbers are stored for "${ANI_AVATAR}" (the bundled file) and verified for ${VERIFIED_AVATARS.map(({ ref }) => ref).join(", ")}; do not give them as another file's${host.animates ? " (render_frames shows how one moves)" : ""}`,
  });
  let ref: string;
  if (model === LIBRARY_ANI_NAME) {
    if (!host.searchAvatars)
      return refuse(
        `this server cannot search the Avatar Library, so it cannot tell which file "${LIBRARY_ANI_NAME}" is`,
      );
    const latest = latestLibraryAni(
      await host.searchAvatars("", LIBRARY_ANI_ID).catch(() => null),
    );
    if (!latest)
      return refuse(
        `the Avatar Library could not give Ani (id ${LIBRARY_ANI_ID}) just now: try again later`,
      );
    ref = latest;
  } else if (
    typeof model === "string" &&
    isAvatarRef(model) &&
    model.split("/")[1] === LIBRARY_ANI_ID
  )
    ref = model;
  else
    return refuse(
      `\`model\` is "${ANI_AVATAR}", "${LIBRARY_ANI_NAME}" or an exact ref of the library's Ani (id ${LIBRARY_ANI_ID})`,
    );
  const sha256 = digestIn(ref);
  if (!VERIFIED_AVATARS.some((avatar) => avatar.sha256 === sha256))
    return refuse(
      `the numbers have not been verified for ${ref}${model === LIBRARY_ANI_NAME ? ", the latest version of her" : ""}`,
    );
  if (!comparedWithStill(MOTION_DATA.source))
    return refuse(
      "the stored numbers have changed since that file was verified",
    );
  return { ok: true, library: { resolvedRef: ref, sha256 } };
}

export async function motionInfo(
  args: Record<string, unknown>,
  host: MotionHost = {},
): Promise<Answer> {
  const refuse = (message: string): Answer => ({ ok: false, message });
  const unknown = Object.keys(args).filter(
    (key) => !Object.hasOwn(MOTION_INPUT_SCHEMA.properties, key),
  );
  if (unknown.length)
    return refuse(
      `unknown argument: ${unknown
        .map((key) => key.slice(0, 40))
        .slice(0, 4)
        .join(", ")}`,
    );
  const {
    model = ANI_AVATAR,
    motion: file,
    sampleInterval: interval = DEFAULT_SAMPLE_INTERVAL,
    bones = DEFAULT_MOTION_BONES,
  } = args;
  const motion: AniMotion | undefined = ANI_MOTIONS.find(
    (name) => motionFile(name) === file,
  );
  if (!motion)
    return refuse(
      `\`motion\` is one of ${ANI_MOTIONS.map(motionFile).join(", ")}`,
    );
  if (
    typeof interval !== "number" ||
    !(interval >= LEAST_SAMPLE_INTERVAL && interval <= MOST_SAMPLE_INTERVAL)
  )
    return refuse(
      `\`sampleInterval\` is a number of seconds from ${LEAST_SAMPLE_INTERVAL} to ${MOST_SAMPLE_INTERVAL}`,
    );
  if (
    !Array.isArray(bones) ||
    !bones.length ||
    bones.length > MOTION_BONES.length ||
    new Set(bones).size !== bones.length ||
    !bones.every((bone) => (MOTION_BONES as readonly unknown[]).includes(bone))
  )
    return refuse(
      `\`bones\` is a list, each once, of: ${MOTION_BONES.join(", ")}`,
    );
  const asked = bones as MotionBone[];
  // Last: the library is asked only for a call that is otherwise good.
  const avatar = await avatarOf(model, host);
  if (!avatar.ok) return refuse(avatar.message);
  const { library } = avatar;

  const data = MOTION_DATA.motions[motion];
  const { duration } = data;
  const times: number[] = [];
  for (let k = 0; k * interval < duration - 1e-4; k++) times.push(k * interval);
  times.push(duration);
  if (times.length * asked.length > MOST_MOTION_POSITIONS)
    return refuse(
      `${times.length} samples of ${asked.length} bones is more than ${MOST_MOTION_POSITIONS} positions: ask for fewer bones or a longer \`sampleInterval\``,
    );

  const last = data.positions.length - 1;
  const coordinate = (frame: number, at: number): number =>
    data.positions[frame]?.[at] as number;
  const frameTime = (at: number): number =>
    at === last ? duration : at / MOTION_DATA.rate;
  const samples = times.map((time) => {
    const from = Math.max(
      0,
      Math.min(last - 1, Math.floor(time * MOTION_DATA.rate + 1e-6)),
    );
    const share = Math.min(
      1,
      Math.max(
        0,
        (time - frameTime(from)) / (frameTime(from + 1) - frameTime(from)),
      ),
    );
    /** Between the two frames around it, millimetres to metres. */
    const between = (read: (frame: number) => number): number =>
      rounded((read(from) + (read(from + 1) - read(from)) * share) / 1000, 3);
    return {
      time: rounded(time),
      groundClearance: between((frame) => data.clearance[frame] as number),
      ...Object.fromEntries(
        asked.map((bone) => {
          const first = MOTION_DATA.bones.indexOf(bone) * 3;
          return [
            bone,
            [0, 1, 2].map((axis) =>
              between((frame) => coordinate(frame, first + axis)),
            ),
          ];
        }),
      ),
    };
  });

  const hips = MOTION_DATA.bones.indexOf("hips") * 3;
  const moved = [0, 1, 2].map((axis) =>
    rounded(
      (coordinate(last, hips + axis) - coordinate(0, hips + axis)) / 1000,
      3,
    ),
  );
  // The apex is one of the stored frames, so nothing is interpolated here.
  const { apex } = data.events;
  const apexFrame =
    apex === null
      ? null
      : apex === duration
        ? last
        : Math.round(apex * MOTION_DATA.rate);
  const apexPosition =
    apexFrame === null
      ? null
      : [0, 1, 2].map((axis) =>
          rounded(coordinate(apexFrame, hips + axis) / 1000, 3),
        );
  const time = (value: number | null) =>
    value === null ? null : rounded(value);
  const { source } = MOTION_DATA;
  return {
    ok: true,
    info: {
      model,
      ...(library
        ? {
            ...library,
            verification: `Not measured on this call: the file with this sha256 was run through the generator beforehand and all ${ANI_MOTIONS.length} motions equalled the numbers stored for ${ANI_AVATAR}, which \`source\` describes.`,
            caveats: [
              "Holds for this sha256 only: another version of Ani is another file.",
              "The motions alone: no layers, gestures, plant, reach or gaze. Positions are of bone joints, not of the surface.",
              "The server did not fetch the file, and does not say that the library still offers this ref.",
              ...(model === LIBRARY_ANI_NAME
                ? [
                    `"${LIBRARY_ANI_NAME}" was the latest version at this call. A script keeps the ref it was pinned to: check that it is this one.`,
                  ]
                : []),
            ],
          }
        : {}),
      motion: motionFile(motion),
      duration: rounded(duration),
      units:
        "seconds and metres, in the world of a script that places her with no position, orientation or size: y up, the ground at y 0, she starts facing +Z and her left is +X",
      sampleInterval: interval,
      sampling: `One play at speed 1. Retargeted onto Ani as ShapeScript does it, stored at ${MOTION_DATA.rate} frames a second and linearly interpolated between them; the last sample is at the end, so the last interval may be shorter. Positions are of the bone joints, not of the surface.`,
      playing:
        "`speed` s divides every time by s. With `repeat` n, each play starts from the horizontal place the one before ended at (hipsDisplacement x and z add up; height does not). A time past the end is the last pose.",
      hipsDisplacement: { x: moved[0], y: moved[1], z: moved[2] },
      events: {
        takeoff: time(data.events.takeoff),
        apex: time(data.events.apex),
        apexPosition,
        landing: time(data.events.landing),
      },
      eventDefinitions: `groundClearance is the height of the lowest point of her shoes above the ground (a little below 0 is a sole sinking into it). Airborne is clearance over 0.03 m. Of the longest airborne stretch of at least 0.1 s (read at 60 frames a second): takeoff is its first frame, landing the first frame back down, apex the frame between where the hips are highest, and apexPosition the [x, y, z] of the hips at that frame (whatever \`bones\` asks for). null where there is no such stretch (a run's short flight counts).`,
      source: {
        repository: source.repository,
        commit: source.commit,
        sha256: {
          [ANI_AVATAR]: source.sha256[ANI_AVATAR],
          [motionFile(motion)]: source.sha256[motionFile(motion)],
        },
      },
      bones: asked,
      samples,
    },
  };
}
