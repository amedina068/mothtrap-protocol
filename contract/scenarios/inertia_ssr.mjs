import assert from "node:assert/strict";

export default {
  name: "inertia_ssr",
  description: "An SSR render in Node with the plugin installed does not throw, and sends nothing.",
  check(ctx) {
    assert.equal(ctx.output.ssr_ok, true);
    assert.match(ctx.output.html ?? "", /Checkout/);
    assert.equal(ctx.posts.length, 0);
  },
};
