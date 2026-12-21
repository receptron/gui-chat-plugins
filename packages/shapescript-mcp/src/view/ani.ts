// The avatars in a browser: which of its files a script needs, and
// those files fetched and loaded, each once and only when a script asks. No
// DOM here but what `fetch` is, so it is tested with a stand-in for both.
import {
  astToThreeJS,
  disposeObject3D,
  parseShapeScript,
  type VrmLibrary,
} from "@gui-chat-plugin/shapescript";
import type { LoadedVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";
import {
  ANI_BASE,
  ANI_FILES,
  ANI_ORIGIN,
  HATENA_REF,
  isAvatarRef,
} from "../ani";
import { standIn } from "../standin";

/** The files `script` needs: none for one with no `vrm`. Read by building it
 *  with the stand-in, so a name in a `define` or a loop counts as the engine
 *  counts it. Throws what the engine throws for a script that does not build. */
export function aniFilesOf(script: string): ReadonlySet<string> {
  if (!/\bvrm\b/.test(script)) return new Set();
  const probe = standIn();
  disposeObject3D(
    astToThreeJS(parseShapeScript(script), { vrm: probe.library }),
  );
  return probe.used;
}

/** Throws unless `bytes` have the SHA-256 the reference is named by. */
async function verify(ref: string, bytes: ArrayBuffer): Promise<void> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (!ref.endsWith(`/${hex}.vrm`))
    throw new Error(`"${ref}" was not loaded: its SHA-256 does not match`);
}

/** Whose a library avatar is, as the share site said with its file. */
export interface AvatarCredit {
  name: string;
  owner: string;
  version: string;
  license: "CC0-1.0" | "CC-BY-4.0";
}

/** The credit a file of `ref` came with: undefined where there is none, or it
 *  is not as the share site writes it (the model is loaded all the same). */
function creditIn(
  ref: string,
  header: string | null,
): AvatarCredit | undefined {
  if (!header) return undefined;
  try {
    const { name, owner, version, license } = JSON.parse(
      decodeURIComponent(header),
    ) as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim() || name.length > 100)
      return undefined;
    if (typeof owner !== "string" || owner.length > 100) return undefined;
    if (typeof version !== "string" || version !== ref.split("/")[2])
      return undefined;
    if (license !== "CC0-1.0" && license !== "CC-BY-4.0") return undefined;
    return { name, owner, version, license };
  } catch {
    return undefined;
  }
}

/** A library avatar's line under the model: plain words, and the address of
 *  its page, made of the reference's id alone. */
export function avatarCreditLine(
  ref: string,
  credit: AvatarCredit | undefined,
): { words: string; rest: string; url: string } {
  const [, id = "", version = ""] = ref.split("/");
  return {
    words: credit ? credit.name : `Library avatar ${id} v${version}`,
    rest: credit
      ? `${credit.owner ? ` by ${credit.owner}` : ""} · v${credit.version} · ${credit.license}`
      : "",
    url: `${ANI_ORIGIN}/avatars/${id}`,
  };
}

/** The longest one file is waited for, in milliseconds. */
const FETCH_TIMEOUT_MS = 90_000;

export interface AniLoader {
  /** The library for `files`, if every one of them is loaded; else null. */
  held(files: ReadonlySet<string>): VrmLibrary | null;
  /** Fetches and loads what is not yet held. A file that fails is forgotten,
   *  so that asking again tries again. */
  load(files: ReadonlySet<string>): Promise<VrmLibrary>;
  /** Whose a loaded library avatar is, where its file said. */
  creditOf(ref: string): AvatarCredit | undefined;
  /** Frees what was loaded, and what is still on its way once it comes.
   *  Dispose of the models drawn from it first. */
  dispose(): void;
}

export function createAniLoader(
  /** `loadVrmLibrary`: handed in, as it needs a browser. */
  loadLibrary: (
    files: Record<string, ArrayBuffer>,
  ) => Promise<LoadedVrmLibrary>,
  fetchFile: typeof fetch = (input, init) => fetch(input, init),
): AniLoader {
  const loaded = new Map<string, LoadedVrmLibrary>();
  const pending = new Map<string, Promise<void>>();
  const credits = new Map<string, AvatarCredit>();
  let disposed = false;

  const fetched = async (file: string): Promise<ArrayBuffer> => {
    // (A bundled name or a reference alone is ever made into an address.)
    const ref = isAvatarRef(file);
    const teacher = file === "HatenaSensei.vrm";
    if (!ref && !teacher && !ANI_FILES.includes(file))
      throw new Error(`There is no "${file}"`);
    const address = teacher
      ? ANI_ORIGIN + "/" + HATENA_REF
      : ref
        ? `${ANI_ORIGIN}/${file}`
        : `${ANI_BASE}${file}`;
    const answered = await fetchFile(address, {
      mode: "cors",
      credentials: "omit",
      ...(ref ? { redirect: "error" as const } : {}),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).catch((cause: unknown) => {
      throw new Error(
        `"${file}" could not be fetched: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    });
    if (!answered.ok)
      throw new Error(
        `"${file}" could not be fetched (HTTP ${answered.status})`,
      );
    const bytes = await answered.arrayBuffer();
    if (teacher) await verify(HATENA_REF, bytes);
    if (ref) {
      await verify(file, bytes);
      const credit = creditIn(file, answered.headers.get("x-avatar-credit"));
      if (credit) credits.set(file, credit);
    }
    return bytes;
  };

  const one = (file: string): Promise<void> => {
    if (loaded.has(file)) return Promise.resolve();
    let coming = pending.get(file);
    if (!coming) {
      coming = fetched(file)
        .then((bytes) => loadLibrary({ [file]: bytes }))
        .then((library) => {
          if (disposed) {
            library.dispose();
            credits.delete(file);
          } else loaded.set(file, library);
        })
        .catch((error: unknown) => {
          credits.delete(file);
          throw error;
        })
        .finally(() => pending.delete(file));
      pending.set(file, coming);
    }
    return coming;
  };

  const held = (files: ReadonlySet<string>): VrmLibrary | null => {
    if (![...files].every((file) => loaded.has(file))) return null;
    const motions = [...files].filter((file) => file.endsWith(".vrma"));
    return {
      names: [...files].filter((file) => !file.endsWith(".vrma")),
      create: (name) => (loaded.get(name) as LoadedVrmLibrary).create(name),
      motionNames: motions,
      motion: (name) => (loaded.get(name) as LoadedVrmLibrary).motion(name),
    };
  };

  return {
    held,
    creditOf: (ref) => credits.get(ref),
    async load(files) {
      await Promise.all([...files].map(one));
      const library = held(files);
      if (!library) throw new Error("The view was closed");
      return library;
    },
    dispose() {
      disposed = true;
      loaded.forEach((library) => library.dispose());
      loaded.clear();
      credits.clear();
    },
  };
}
