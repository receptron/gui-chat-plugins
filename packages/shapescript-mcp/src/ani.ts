// The avatars and motions: the names a script may ask for, and where a browser
// gets their bytes. The server and the view both read this, so no DOM here. A
// name is one of the bundled files or an Avatar Library reference
// (`isAvatarRef`); no other name is ever made into an address.

/** The commit of receptron/mulmocast-media the files are read at: the view's
 *  and the one `get_motion_info`'s numbers were worked out from. After a change
 *  here, run scripts/generate-motion-data.ts. */
export const ANI_COMMIT = "9bd3ef9a6c372c7febd4d3ba4d2a36f57c04feda";

/** Where every file is: the bundled ones (receptron/mulmocast-media's vrm/ at
 *  `ANI_COMMIT`) and the Avatar Library's. It must answer any origin. */
export const ANI_ORIGIN = "https://share.mulmocast.com";
export const ANI_BASE = `${ANI_ORIGIN}/assets/${ANI_COMMIT}/vrm/`;
export const ANI_CREDITS_URL = `${ANI_BASE}credits.txt`;

/** The avatar, as a script names it. */
export const ANI_AVATAR = "Ani.vrm";

// Older views accept immutable avatar refs but only know Ani by filename.
export const HATENA_REF =
  "avatars/541b5381a910766c/0.1.1/e03690d097a49a219ebfc2d84c48898bf761276ee7ad6f99c8a1f5079a3aeaaa.vrm";
export const HATENA_REF_010 =
  "avatars/541b5381a910766c/0.1.0/541b5381a910766c3aa13015f6316bc69ff13961351c9b90e35c50fc0ecce2c1.vrm";

/** Each motion and about how long it lasts, in seconds (what the server
 *  checks a script by: it has no file). */
export const ANI_MOTION_SECONDS = {
  Salsa: 15,
  Walk: 4.9667,
  Run: 1.3667,
  Jump: 2.2333,
  Leap: 1.8667,
  Talk: 11,
  Explain: 7.9,
  Charleston: 4.5667,
} as const;

export type AniMotion = keyof typeof ANI_MOTION_SECONDS;

export const ANI_MOTIONS = Object.keys(ANI_MOTION_SECONDS) as AniMotion[];

/** A motion as a script names it. */
export const motionFile = (name: AniMotion): string => `${name}.vrma`;

/** Every file there is, as a script names it. */
export const ANI_FILES: readonly string[] = [
  ANI_AVATAR,
  ...ANI_MOTIONS.map(motionFile),
];

/** `avatars/<id>/<version>/<sha256>.vrm`: an id of 16 and a SHA-256 of 64
 *  lowercase hex digits, and a version of three numbers as semver writes them
 *  (no leading zero, no pre-release or build). */
const AVATAR_REF =
  /^avatars\/[0-9a-f]{16}\/(?:(?:0|[1-9]\d*)\.){2}(?:0|[1-9]\d*)\/[0-9a-f]{64}\.vrm$/;

/** Whether `name` is an immutable Avatar Library reference: the file at that
 *  path of `ANI_ORIGIN`, whose bytes have the SHA-256 it is named by. No URL
 *  and no alias (`latest`) is one. */
export function isAvatarRef(name: string): boolean {
  return AVATAR_REF.test(name);
}

/** How many times one script may place an avatar, all of them together: each
 *  is posed and drawn on its own. (The engine's own limit of 300 s of motion holds for each.) */
export const MOST_ANI = 4;
