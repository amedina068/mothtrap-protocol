import assert from "node:assert/strict";
import { probe } from "../runner/probes.mjs";

export default {
  name: "deploy_duplicate_is_idempotent",
  protocol: "1.2",
  description:
    "The same deploy batch, with the same item id, sent two times gets 202 and accepted two times. The server keeps one deploy (PROTOCOL.md, section 8).",
  check(ctx) {
    const first = probe(ctx, "deploy_first");
    const second = probe(ctx, "deploy_second");
    for (const record of [first, second]) {
      assert.equal(record.status, 202);
      assert.equal(record.response.items[0].status, "accepted");
    }
    assert.equal(second.response.items[0].id, first.response.items[0].id);
    assert.equal(ctx.deploys.length, 1);
    assert.equal(ctx.deploys[0].duplicates, 1);
  },
  checkServer(ctx) {
    assert.equal(ctx.storedDeploys[0].length, 1, "the server stored the deploy two times");
  },
};
