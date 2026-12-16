import assert from "node:assert/strict";

export default {
  name: "invalid_key",
  description: "With a disabled key, the SDK sends one request, logs one error and sends nothing more. The app does not fail.",
  check(ctx) {
    assert.equal(ctx.posts.length, 1, `expected 1 request, got ${ctx.posts.length}`);
    assert.equal(ctx.posts[0].response?.error?.code, "key_disabled");
    assert.equal(ctx.output.ok, true);
    assert.equal(ctx.output.sdk_errors, 1, "the SDK logs one error");
  },
};
