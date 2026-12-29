import {
  linkParts,
  namespacePartTexture,
  namespacePartTextures,
  partDirectives,
  parseShapeScript,
} from "@gui-chat-plugin/shapescript";

export type ImportPlan = {
  catalog: string;
  slots: Record<string, string | Record<string, string>>;
  prefix: string;
  length: number;
  digest: string;
};

export async function scriptDigest(script: string) {
  const bytes = new TextEncoder().encode(script);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}

// Fetch only public definitions. The private script and draft never leave the
// View. Reuse the engine linker, including generator aliases, in source order.
export async function expandViewImports(
  source: string,
  plan: ImportPlan,
  fetcher = fetch,
) {
  const catalog = new URL(plan.catalog);
  if (
    catalog.protocol !== "https:" ||
    catalog.pathname !== "/api/mulmo3d/parts"
  )
    throw Error("Invalid part catalog.");
  const refs = [...new Set(partDirectives(source).imports.map((i) => i.ref))];
  const parts = new Map<string, string>();
  const generators = new Set<string>();
  let next = 0;
  const worker = async () => {
    while (next < refs.length) {
      const ref = refs[next++];
      if (ref === undefined) return;
      const url = new URL(catalog);
      url.search = new URLSearchParams({ ref, asset: "source" }).toString();
      try {
        const response = await fetcher(url.href, {
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw Error();
        const { block, kind } = (await response.json()) as {
          block: string;
          kind: string;
        };
        if (typeof block !== "string" || !block) throw Error();
        // Linked rule blocks retain their keyword. Validate them in isolation
        // before the caller can supply any local names or overrides.
        if (
          ["scatter", "motion", "behavior", "sound"].includes(kind) ||
          /^(scatter|motion|behavior|sound)\b/.test(block)
        ) {
          const [node, more] = parseShapeScript(
            "export define PinnedRule " + block,
          );
          if (
            node?.type !== "define" ||
            !node.rule ||
            node.rule !== kind ||
            more
          )
            throw Error();
        }
        if (kind === "generator") generators.add(ref);
        const slot = plan.slots[ref];
        parts.set(
          ref,
          typeof slot === "string"
            ? namespacePartTexture(block, slot)
            : slot
              ? namespacePartTextures(block, new Map(Object.entries(slot)))
              : block,
        );
      } catch {
        next = refs.length;
        throw Error(
          "Could not load pinned part " +
            ref +
            ". Check its availability and reopen the draft.",
        );
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, refs.length) }, worker));
  const script = plan.prefix + linkParts(source, parts, generators);
  if (
    script.length !== plan.length ||
    (await scriptDigest(script)) !== plan.digest
  )
    throw Error(
      "Imported scene differs from the validated source (" +
        script.length +
        " of " +
        plan.length +
        " characters). Reopen the draft.",
    );
  return script;
}
