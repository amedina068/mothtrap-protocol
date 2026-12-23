import assert from "node:assert/strict";

export default {
  name: "retry_5xx",
  retries: true,
  description: "The server answers 503, then 500. A background sender sends again with the same ids after a wait, and the third request is accepted.",
  faults: [
    { status: 503, code: "cannot_store" },
    { status: 500, code: "internal_error" },
  ],
  timeoutMs: 120_000,
  check(ctx) {
    assert.equal(ctx.posts.length, 3, `expected 3 requests, got ${ctx.posts.length}`);
    assert.deepEqual(
      ctx.posts.map((request) => request.status),
      [503, 500, 202],
    );
    const ids = ctx.posts.map((request) => JSON.stringify(request.batch.items.map((item) => item.id)));
    assert.equal(new Set(ids).size, 1, "each retry has the same ids");
    assert.equal(ctx.events.length, 1);
  },
};
