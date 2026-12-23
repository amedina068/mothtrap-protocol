import assert from "node:assert/strict";

export default {
  name: "retry_limit",
  retries: true,
  description: "The server answers 503 four times. A background sender tries 3 retries, then drops the batch. The app does not fail.",
  faults: [
    { status: 503, code: "cannot_store" },
    { status: 503, code: "cannot_store" },
    { status: 503, code: "cannot_store" },
    { status: 503, code: "cannot_store" },
  ],
  timeoutMs: 180_000,
  settleMs: 1500,
  check(ctx) {
    assert.equal(ctx.posts.length, 4, `expected 1 request and 3 retries, got ${ctx.posts.length}`);
    assert.equal(ctx.events.length, 0);
    assert.equal(ctx.output.ok, true);
  },
};
