import assert from "node:assert/strict";

export default {
  name: "rate_limit",
  description:
    "The key has a limit of 2 events each minute. The driver sends 4 events, one in each flush. After the first 429, the SDK sends nothing until Retry-After is over.",
  server: { rateLimitPerMinute: 2 },
  check(ctx) {
    assert.deepEqual(
      ctx.posts.map((request) => request.status),
      [202, 202, 429],
    );
    assert.equal(ctx.events.length, 2);
  },
};
