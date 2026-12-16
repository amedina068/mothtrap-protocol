import assert from "node:assert/strict";

export default {
  name: "too_large",
  description: "A batch of 4 events is larger than the body limit and gets 413. The SDK splits it one time and sends the halves.",
  server: { maxBodyBytes: 10000 },
  check(ctx) {
    assert.deepEqual(
      ctx.posts.map((request) => request.status),
      [413, 202, 202],
    );
    assert.deepEqual(
      ctx.posts.map((request) => request.batch?.items?.length ?? 0).slice(1),
      [2, 2],
    );
    assert.equal(ctx.events.length, 4);
  },
};
