// Puts the bundled avatar, its motions and their credits in the R2 bucket the
// site serves them from, under /assets/<ANI_COMMIT>/vrm/. For the maintainer:
//
//   node scripts/seed-avatars.mjs <mulmocast-media checkout>            (dry run)
//   node scripts/seed-avatars.mjs <mulmocast-media checkout> --remote   (upload)
//
// The files are read out of the checkout's git objects at ANI_COMMIT, so what is
// in its working tree does not matter. Uploading uses wrangler's own sign-in.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BUCKET = "mulmocast-avatars";
const USAGE =
  "usage: node scripts/seed-avatars.mjs <media-checkout> [--remote]";
const CREDITS = "credits.txt";
/** What motionData.ts must have a SHA-256 for: the avatar and its motions. */
const BINARIES = [
  "Ani.vrm",
  ...[
    "Salsa",
    "Walk",
    "Run",
    "Jump",
    "Leap",
    "Talk",
    "Explain",
    "Charleston",
  ].map((name) => `${name}.vrma`),
];

const site = fileURLToPath(new URL("..", import.meta.url));
const source = (name) =>
  readFileSync(join(site, "../shapescript-mcp/src", name), "utf8");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The commit src/ani.ts names, and the hashes generated for that commit. */
function pinned() {
  const commit = /^export const ANI_COMMIT = "([0-9a-f]{40})";/m.exec(
    source("ani.ts"),
  )?.[1];
  if (!commit) throw new Error("no ANI_COMMIT in shapescript-mcp/src/ani.ts");
  const data = source("motionData.ts");
  if (/"commit":"([0-9a-f]{40})"/.exec(data)?.[1] !== commit)
    throw new Error("motionData.ts is not for ANI_COMMIT: generate it again");
  const hashes = JSON.parse(/"sha256":(\{[^{}]*\})/.exec(data)?.[1] ?? "{}");
  const names = Object.keys(hashes).sort().join();
  if (names !== [...BINARIES].sort().join())
    throw new Error(`motionData.ts has hashes for other files: ${names}`);
  return { commit, hashes };
}

/** Every file at the commit, all of them checked before any is used. */
function read(checkout, { commit, hashes }) {
  return [...BINARIES, CREDITS].map((name) => {
    const bytes = execFileSync(
      "git",
      ["-C", checkout, "show", `${commit}:vrm/${name}`],
      { maxBuffer: 256 * 1024 * 1024 },
    );
    const hash = sha256(bytes);
    // (credits.txt has no recorded hash: the commit is what fixes it.)
    if (name !== CREDITS && hash !== hashes[name])
      throw new Error(`${name}: SHA-256 ${hash}, expected ${hashes[name]}`);
    return { name, bytes, hash };
  });
}

function upload(files, commit) {
  const temporary = mkdtempSync(join(tmpdir(), "seed-avatars-"));
  const path = [
    join(site, "node_modules/.bin"),
    join(site, "../../node_modules/.bin"),
    process.env.PATH,
  ].join(delimiter);
  try {
    for (const { name, bytes } of files) {
      const file = join(temporary, name);
      writeFileSync(file, bytes);
      execFileSync(
        "wrangler",
        [
          "r2",
          "object",
          "put",
          `${BUCKET}/assets/${commit}/vrm/${name}`,
          "--file",
          file,
          "--remote",
          "--config",
          "worker/wrangler.toml",
        ],
        { cwd: site, env: { ...process.env, PATH: path }, stdio: "inherit" },
      );
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
const remote = args.includes("--remote");
const rest = args.filter((arg) => arg !== "--remote");
if (rest.length !== 1 || rest[0].startsWith("-")) {
  console.error(USAGE);
  process.exit(1);
}

const pin = pinned();
const files = read(resolve(rest[0]), pin);
for (const { name, bytes, hash } of files)
  console.log(`${hash}  assets/${pin.commit}/vrm/${name}  ${bytes.length} B`);
if (remote) upload(files, pin.commit);
else console.log("dry run: nothing uploaded (--remote uploads)");
