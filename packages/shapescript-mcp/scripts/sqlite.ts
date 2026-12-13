// The database for a test and for `yarn dev`: SQLite in memory, with the
// tables a site keeps (@gui-chat-plugin/mcp-site's schema.sql).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { database as made } from "@gui-chat-plugin/mcp-site/testing";

export { fakeX } from "@gui-chat-plugin/mcp-site/testing";

const schema = readFileSync(
  createRequire(import.meta.url).resolve(
    "@gui-chat-plugin/mcp-site/schema.sql",
  ),
  "utf8",
);

export const database = (): ReturnType<typeof made> => made(schema);
