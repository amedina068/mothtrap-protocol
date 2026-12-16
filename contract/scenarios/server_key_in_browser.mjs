import assert from "node:assert/strict";

export default {
  name: "server_key_in_browser",
  description: "A page uses the server key by mistake. The server answers 403 server_key_in_browser one time. The SDK sends nothing more.",
  check(ctx) {
    assert.equal(ctx.posts.length, 1, `expected 1 request, got ${ctx.posts.length}`);
    assert.equal(ctx.posts[0].response?.error?.code, "server_key_in_browser");
    assert.equal(ctx.output.sdk_errors, 1, "the SDK logs one error");
  },
};
