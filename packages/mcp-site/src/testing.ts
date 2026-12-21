// For a test, and for trying a site on one's own machine: the database as
// SQLite in memory, behind the few calls of D1 a site uses, and a stand-in
// for X. Needs Node (node:sqlite): never part of a deployment.
import { DatabaseSync } from "node:sqlite";
import type { Database, Statement } from "./base";

/** A database in memory with the tables `sql` makes: the texts of a site's
 *  migrations, in order. Gone when the process is. */
export function database(...sql: string[]): Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  for (const text of sql) raw.exec(text);
  const statement = (text: string, values: unknown[]): Statement => ({
    bind: (...next) => statement(text, next),
    first: async <T>() =>
      (raw.prepare(text).get(...(values as never[])) ?? null) as T | null,
    all: async <T>() => ({
      results: raw.prepare(text).all(...(values as never[])) as T[],
    }),
    run: async () => raw.prepare(text).run(...(values as never[])),
  });
  return {
    raw,
    prepare: (text) => statement(text, []),
    async batch(statements) {
      raw.exec("BEGIN");
      try {
        const results = await Promise.all(statements.map((s) => s.all()));
        raw.exec("COMMIT");
        return results;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

/** X, as `SiteEnv.outside`: whoever asks is this account. */
export const fakeX =
  (account: { id: string; username: string; name: string }): typeof fetch =>
  async (input) => {
    const address = String(input instanceof Request ? input.url : input);
    return address.includes("/oauth2/token")
      ? Response.json({ access_token: "from-x" })
      : Response.json({ data: account });
  };
