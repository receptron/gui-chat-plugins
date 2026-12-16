// The one bundled avatar and its motions: the names a script may ask for, and
// where a browser gets their bytes. The server and the view both read this, so
// no DOM here. There is no other source: a script's name is looked up in this
// list and is never made into an address by itself.

/** The commit of receptron/mulmocast-media the files are read at: the view's
 *  and the one `get_motion_info`'s numbers were worked out from. After a change
 *  here, run scripts/generate-motion-data.ts. */
export const ANI_COMMIT = "9bd3ef9a6c372c7febd4d3ba4d2a36f57c04feda";

/** Where the files are: receptron/mulmocast-media's vrm/, read from GitHub
 *  directly (it answers any origin). */
export const ANI_ORIGIN = "https://raw.githubusercontent.com";
export const ANI_BASE = `${ANI_ORIGIN}/receptron/mulmocast-media/${ANI_COMMIT}/vrm/`;
export const ANI_CREDITS_URL = `${ANI_BASE}credits.txt`;

/** The avatar, as a script names it. */
export const ANI_AVATAR = "Ani.vrm";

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

/** How many times one script may place the avatar: each is posed and drawn on
 *  its own. (The engine's own limit of 120 s of motion holds for each.) */
export const MOST_ANI = 4;
