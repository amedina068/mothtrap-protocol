import assert from "node:assert/strict";

export default {
  name: "dedupe",
  description:
    "10 equal errors make 1 issue that the server saw 10 times. The driver also sends one exception object two times. The SDK sends it one time.",
  check(ctx) {
    assert.equal(ctx.events.length, 10, `expected 10 events, got ${ctx.events.length}`);
    assert.equal(ctx.issues.length, 1);
    assert.equal(ctx.issues[0].times_seen, 10);
  },
};
