import assert from "node:assert/strict";

export default {
  name: "unsupported_type_legacy_header",
  description:
    "The server acts as a server older than v0.5.0: it sends only the old names Rustybar-Protocol: 1.0 and Rustybar-Rate-Limits. It does not accept the item type event. The SDK reads the old name and stops sending events.",
  server: { supportedTypes: [], headerNames: ["rustybar"], protocolVersion: "1.0" },
  check(ctx) {
    assert.equal(ctx.posts.length, 1, `expected 1 request, got ${ctx.posts.length}`);
    const [post] = ctx.posts;
    assert.equal(post.status, 422);
    assert.equal(post.response_headers["mothtrap-rate-limits"], undefined, "the server sends no new name");
    assert.equal(post.response_headers["rustybar-protocol"], "1.0");
    assert.match(post.response_headers["rustybar-rate-limits"], /:event:server:unsupported/);
  },
};
