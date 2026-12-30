import { it } from "node:test";
import assert from "node:assert/strict";
import { database } from "../scripts/sqlite";
import { preparePart, getPart, resolveParts, example } from "../src/parts";
import {
  parseShapeScript,
  astToThreeJS,
  disposeObject3D,
} from "@gui-chat-plugin/shapescript";
it("a motion can be shared as an acting preset with a playable pinned example", async () => {
  const db = database();
  const source =
    "export define Hello motion { life {seed 32}\nface {key 1 expression smile weight .7} }";
  const part = await preparePart(db, "alice", undefined, source, {
    name: "Hello",
    kind: "motion",
  });
  assert.equal(part.acting, true);
  assert.match(example(part), /perform Hello/);
  db.raw.exec(
    "INSERT INTO users(id,handle,handle_lower,display_name,created_at,updated_at) VALUES('u','Alice','alice','Alice','','')",
  );
  db.raw
    .prepare(
      "INSERT INTO works(id,user_id,kind,title,title_key,script,created_at,updated_at,part) VALUES('AbCd123456','u','shape','Hello','hello',?,'','',?)",
    )
    .run(source, JSON.stringify(part));
  const { info } = await getPart(db, "alice/hello@1.0");
  assert.match(info.usage, /perform Hello/);
  assert.match(info.requires ?? "", /8\.110\.0/);
  const { script } = await resolveParts(db, info.usage);
  const model = astToThreeJS(parseShapeScript(script));
  disposeObject3D(model);
});
