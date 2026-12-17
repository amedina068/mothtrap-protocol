import assert from "node:assert/strict";
import { probe } from "../runner/probes.mjs";

export default {
  name: "server_idempotency",
  description:
    "The same batch, with the same item id, sent two times gets 202 and accepted two times. The server keeps one event, and the issue counts it one time (PROTOCOL.md, section 8).",
  check(ctx) {
    const first = probe(ctx, "first");
    const second = probe(ctx, "second");
    for (const record of [first, second]) {
      assert.equal(record.status, 202);
      assert.equal(record.response.items[0].status, "accepted");
    }
    assert.equal(second.response.items[0].id, first.response.items[0].id);
    assert.equal(ctx.events.length, 1);
    assert.equal(ctx.events[0].duplicates, 1);
    assert.equal(ctx.issues.length, 1);
    assert.equal(ctx.issues[0].times_seen, 1, "the issue counted the duplicate");
  },
};
