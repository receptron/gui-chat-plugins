// Which avatar, besides the bundled one, `get_motion_info`'s stored numbers
// (src/motionData.ts) hold for. One file of the library's Ani was run through
// the generator and gave all eight motions exactly:
//
//   yarn workspace @gui-chat-plugin/shapescript-mcp motion-data \
//     <mulmocast-media clone> --verify <that .vrm file>
//
// That was a comparison with the data of the provenance pinned here. After the
// data is generated again, run it again before changing these.

import type { MotionData } from "./motionBones";

export const VERIFIED_AVATAR = {
  /** The library's Ani, version 0.20.1. */
  ref: "avatars/7ee8fce67a9c0680/0.20.1/790276678e79442c3fd1a631ff12d9153e506ae5c061305d896bb3913761c482.vrm",
  /** Of the file: what makes another file the same one. */
  sha256: "790276678e79442c3fd1a631ff12d9153e506ae5c061305d896bb3913761c482",
  /** The stored numbers it was compared with: their media commit and the
   *  files they were measured on. */
  comparedWith: {
    commit: "9bd3ef9a6c372c7febd4d3ba4d2a36f57c04feda",
    sha256: {
      "Ani.vrm":
        "939651a7e24e1ea1505a2734337b0e96733cefd1ea52c0824b36b35a71cd5d33",
      "Salsa.vrma":
        "fcb2e6355d4e550ca61637b665bdb2502df71839777b3d8f69fc08d322a2570d",
      "Walk.vrma":
        "0fed9907509dc0458bed242238d846b92cffa3bfeb7df1e10d8e212f87ee163d",
      "Run.vrma":
        "6ccb5fec1f983aa43969d700e72de3d2280ffb81e00779fb7917a2b7804481d3",
      "Jump.vrma":
        "3da467f89dc611af9f3b9d52a0710be7adf52069cd110fbcad51711972346fed",
      "Leap.vrma":
        "de2a2da17721935306d5c4719988a861e63d1e313f8c5aa968a13818a424f1c3",
      "Talk.vrma":
        "edcaf77e8fec9091cb0ed5a461f9994f0b41644e3ce98345003ac7e7dcf984d4",
      "Explain.vrma":
        "44d2472cc42883be3804a657e221a3977c5a230d33a79d987785dabe9dcd46d3",
      "Charleston.vrma":
        "2793a3ed41ebac745f6132989aa219fb559b5b3e651c83e98d356b189a64e28f",
    } as Record<string, string>,
  },
} as const;

/** Whether the stored numbers are still the ones the comparison was made with,
 *  as far as their provenance says. */
export function comparedWithStill(source: MotionData["source"]): boolean {
  const { commit, sha256 } = VERIFIED_AVATAR.comparedWith;
  const files = Object.keys(sha256);
  return (
    source.commit === commit &&
    Object.keys(source.sha256).length === files.length &&
    files.every((name) => source.sha256[name] === sha256[name])
  );
}
