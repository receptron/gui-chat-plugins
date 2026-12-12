// The database for a test and for `yarn dev`: SQLite as Node has it, behind
// the few calls of D1 the site uses, with the tables of migrations/ made in
// it. In memory: gone when the process is.
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Database, Statement } from "../src/site/base";

export function database(): Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const folder = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(folder).sort())
    raw.exec(readFileSync(new URL(name, folder), "utf8"));
  const statement = (sql: string, values: unknown[]): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async <T>() =>
      (raw.prepare(sql).get(...(values as never[])) ?? null) as T | null,
    all: async <T>() => ({
      results: raw.prepare(sql).all(...(values as never[])) as T[],
    }),
    run: async () => raw.prepare(sql).run(...(values as never[])),
  });
  return { raw, prepare: (sql) => statement(sql, []) };
}

/** X, for a test and for `yarn dev`: whoever asks is this account. */
export const fakeX =
  (account: { id: string; username: string; name: string }): typeof fetch =>
  async (input) => {
    const address = String(input instanceof Request ? input.url : input);
    return address.includes("/oauth2/token")
      ? Response.json({ access_token: "from-x" })
      : Response.json({ data: account });
  };
