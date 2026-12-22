// Puts the files a view says Japanese with in the R2 bucket the site serves
// them from, under /yomi/v2/. For the maintainer:
//
//   node scripts/seed-yomi.mjs <asset directory>            (dry run, offline)
//   node scripts/seed-yomi.mjs <asset directory> --upload   (upload)
//
// Every file is checked against the SHA-256 below and staged before any is
// uploaded. Uploading uses wrangler's own sign-in. What is served is cached for
// good, so other bytes need a new version (v3), here and in src/yomiAssets.ts.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const chibi = process.argv.includes("--chibi");
const PREFIX = "mulmocast-avatars/yomi/" + (chibi ? "chibi-0.2.0" : "v2");
const USAGE =
  "usage: node scripts/seed-yomi.mjs <asset-directory> [--chibi] [--upload]";

const SCRIPT = "text/javascript; charset=utf-8";
const BINARY = "application/octet-stream";

/** File, content type, SHA-256. */
const KOKORO = [
  [
    "prosody_runtime.mjs",
    SCRIPT,
    "621f2755f2bc3644a6b95480bdeaa8b5133e566c328adffe6562257e2d751454",
  ],
  [
    "prosody_worker.mjs",
    SCRIPT,
    "a0f562381f245661258f233a9bd64048022597a4a076bd448a04e64f8305096c",
  ],
  [
    "word_gain.mjs",
    SCRIPT,
    "19287d3cf1c1565a7c25d015da8a761c7fd0b2e53c412fdefbcc640171cdb759",
  ],
  [
    "lib/core.mjs",
    SCRIPT,
    "91fb6633d12f9f05c06b9f48ff8f5b69295cc5ac6c72fa8e0a428b03504cb802",
  ],
  [
    "lib/kokoro.mjs",
    SCRIPT,
    "47b9528f23ee07c2ac98a909795fc2c107be58d7128555d2de945a854214311e",
  ],
  [
    "ort/ort.wasm.min.mjs",
    SCRIPT,
    "c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234",
  ],
  [
    "ort/ort-wasm-simd-threaded.mjs",
    SCRIPT,
    "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3",
  ],
  [
    "ort/ort-wasm-simd-threaded.wasm",
    "application/wasm",
    "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d",
  ],
  [
    "models/enc_w16.onnx",
    BINARY,
    "b61109200ed3b540871bd5631e2f7dab13f35ccdfc9ddd2ca74b7381e00115e4",
  ],
  [
    "models/f0n_w16.onnx",
    BINARY,
    "0b422c88992d4b6e8f3332765e21370e2048f5c337a215a9f81438ec34448b63",
  ],
  [
    "models/dec_w16.onnx",
    BINARY,
    "8fb86dadfd22927672445bb7e821eb59869dd4fcdc9943b0fde634b5631837ad",
  ],
  [
    "voices/jf_alpha.bin",
    BINARY,
    "56b479360aad9f367aeb8cef908f9201cf48b4555e488c5f4590c9dfcd978bb6",
  ],
  [
    "voices/jm_kumo.bin",
    BINARY,
    "09e959d239724c734d65661f06f14cdabcddfd476bfaaad905a937099ae9e64f",
  ],
  [
    "voices/am_santa.bin",
    BINARY,
    "61150cf726ab6c5ed7a99f90a304f91f5a72c00c592e89ec94e5df11c319227a",
  ],
  [
    "voices/jf_nezumi.bin",
    BINARY,
    "13cb71eebb0b48739d444558322aa35a8c9a489b80e1e631f14d2e6aea93026b",
  ],
  [
    "NOTICE.txt",
    "text/plain; charset=utf-8",
    "150eb28f9c3e62e4fea7184d85bef1350f9aacb728d78e2154871fb881504e01",
  ],
];

// npm pack yomiscript@0.2.0, extract and pass package/dist with --chibi.
const CHIBI = [
  [
    "browser.mjs",
    SCRIPT,
    "fee11a1730636d3e2e03eddcdf43e5eafc991047a13866d0deb0fd06a9f914d3",
  ],
  [
    "ja-chibi_engine.mjs",
    SCRIPT,
    "c3f9cc78164943eb54d7c4c0e22f9b082c5a87bd3e1726f7396c845430d9d817",
  ],
  [
    "ja-chibi_voices.mjs",
    SCRIPT,
    "a8e1b51cbe86fe54447496a142087bede32417cebe1e2c8cc08014cf12f57fb3",
  ],
  [
    "CHIBI-LICENSE",
    "text/plain; charset=utf-8",
    "36dbd4235ba07efde1f88e70f553403b04a0d964892d21afbcdb28f41bcd3bd8",
  ],
];
const FILES = chibi ? CHIBI : KOKORO;

const site = fileURLToPath(new URL("..", import.meta.url));

/** Copies every file to `staging`, checked: what is uploaded is what was. */
function stage(directory, staging) {
  for (const [name, , expected] of FILES) {
    const bytes = readFileSync(join(directory, name));
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (hash !== expected)
      throw new Error(`${name}: SHA-256 ${hash}, expected ${expected}`);
    mkdirSync(dirname(join(staging, name)), { recursive: true });
    writeFileSync(join(staging, name), bytes);
    console.log(`${hash}  ${PREFIX}/${name}  ${bytes.length} B`);
  }
}

function upload(staging) {
  const path = [
    join(site, "node_modules/.bin"),
    join(site, "../../node_modules/.bin"),
    process.env.PATH,
  ].join(delimiter);
  for (const [name, type] of FILES)
    execFileSync(
      "wrangler",
      [
        "r2",
        "object",
        "put",
        `${PREFIX}/${name}`,
        "--file",
        join(staging, name),
        "--content-type",
        type,
        "--remote",
        "--config",
        "worker/wrangler.toml",
      ],
      { cwd: site, env: { ...process.env, PATH: path }, stdio: "inherit" },
    );
}

const args = process.argv.slice(2);
const send = args.includes("--upload");
const rest = args.filter((arg) => arg !== "--upload" && arg !== "--chibi");
if (rest.length !== 1 || rest[0].startsWith("-")) {
  console.error(USAGE);
  process.exit(1);
}

const staging = mkdtempSync(join(tmpdir(), "seed-yomi-"));
try {
  stage(resolve(rest[0]), staging);
  if (send) upload(staging);
  else console.log("dry run: nothing uploaded (--upload uploads)");
} finally {
  rmSync(staging, { recursive: true, force: true });
}
