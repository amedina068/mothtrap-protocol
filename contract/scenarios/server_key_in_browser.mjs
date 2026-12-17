import assert from "node:assert/strict";

export default {
  name: "server_key_in_browser",
  description:
    "A page uses the server key (rbs_) by mistake. The SDK turns itself off before it sends, logs one error and sends nothing.",
  check(ctx) {
    assert.equal(ctx.requests.length, 0, `expected no request, got ${ctx.requests.length}`);
    assert.equal(ctx.output.sdk_errors, 1, "the SDK logs one error");
  },
};
