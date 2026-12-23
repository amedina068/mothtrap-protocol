import assert from "node:assert/strict";

export default {
  name: "idempotent_retry",
  retries: true,
  description: "The server keeps the batch but drops its answer. A background sender sends the batch again with the same id. The server has one event.",
  faults: [{ dropResponse: true }],
  check(ctx) {
    assert.ok(ctx.posts.length >= 2, `expected a retry, got ${ctx.posts.length} requests`);
    const first = ctx.posts[0].batch.items.map((item) => item.id);
    const second = ctx.posts[1].batch.items.map((item) => item.id);
    assert.deepEqual(second, first, "the retry has the same ids");
    assert.equal(ctx.events.length, 1);
    assert.equal(ctx.events[0].duplicates, 1);
  },
};
