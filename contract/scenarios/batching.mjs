import assert from "node:assert/strict";

export default {
  name: "batching",
  description: "Three captures before one flush make one request with three items.",
  check(ctx) {
    assert.equal(ctx.posts.length, 1, `expected 1 request, got ${ctx.posts.length}`);
    assert.equal(ctx.posts[0].batch.items.length, 3);
    assert.equal(ctx.events.length, 3);
    const ids = new Set(ctx.posts[0].batch.items.map((item) => item.id));
    assert.equal(ids.size, 3, "each item has its own id");
  },
};
