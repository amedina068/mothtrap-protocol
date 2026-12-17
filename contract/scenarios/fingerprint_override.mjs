import assert from "node:assert/strict";

export default {
  name: "fingerprint_override",
  description: "Two different errors with the same custom fingerprint make one issue.",
  check(ctx) {
    assert.equal(ctx.events.length, 2);
    for (const event of ctx.eventData) assert.deepEqual(event.fingerprint, ["contract-group"]);
    assert.equal(ctx.issues.length, 1);
    assert.equal(ctx.issues[0].times_seen, 2);
  },
  checkServer(ctx) {
    for (const entry of ctx.stored) assert.deepEqual(entry.event.fingerprint, ["contract-group"]);
  },
};
