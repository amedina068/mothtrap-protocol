import assert from "node:assert/strict";

export default {
  name: "unsupported_type",
  description:
    "The server does not accept the item type event. It answers with a Rustybar-Rate-Limits entry with the reason unsupported. The SDK stops sending events.",
  server: { supportedTypes: [] },
  check(ctx) {
    assert.equal(ctx.posts.length, 1, `expected 1 request, got ${ctx.posts.length}`);
    assert.equal(ctx.posts[0].status, 422);
    assert.match(ctx.posts[0].response_headers["rustybar-rate-limits"], /:event:server:unsupported/);
  },
};
