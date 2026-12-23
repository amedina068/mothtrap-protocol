import assert from "node:assert/strict";

export default {
  name: "retry_after",
  retries: true,
  description: "The server answers 429 with Retry-After: 1. A background sender waits 1 second or more, then sends the same batch again.",
  faults: [{ status: 429, code: "rate_limited", retryAfter: 1, rateLimits: "1::key:rate_limited" }],
  check(ctx) {
    assert.equal(ctx.posts.length, 2, `expected 2 requests, got ${ctx.posts.length}`);
    const gap = ctx.posts[1].received_ms - ctx.posts[0].received_ms;
    assert.ok(gap >= 950, `the SDK waited ${gap} ms`);
    assert.equal(ctx.posts[1].status, 202);
    assert.equal(ctx.events.length, 1);
  },
};
