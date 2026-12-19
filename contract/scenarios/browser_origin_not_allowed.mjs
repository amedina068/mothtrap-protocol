import assert from "node:assert/strict";

export default {
  name: "browser_origin_not_allowed",
  description:
    "A page uses a browser key with allowed origins, and the origin of the page is not in the list. The first request gets 403 origin_not_allowed (PROTOCOL.md, section 4, \"Allowed origins\"). The SDK turns itself off, logs one error and sends nothing more.",
  needs: ["origin_key"],
  check(ctx) {
    assert.equal(ctx.posts.length, 1, `expected 1 request, got ${ctx.posts.length}`);
    const [post] = ctx.posts;
    assert.equal(post.status, 403, `the status is ${post.status}`);
    assert.equal(post.response?.error?.code, "origin_not_allowed");
    assert.equal(ctx.events.length, 0, "the server keeps no event");
    assert.equal(ctx.output.ok, true);
    assert.equal(ctx.output.sdk_errors, 1, "the SDK logs one error");
  },
};
