import assert from "node:assert/strict";

export default {
  name: "browser_pagehide",
  description: "An error just before the page goes away reaches the server, with keepalive on pagehide.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.match(event.exceptions[0].message, /browser_pagehide/);
    assert.ok(ctx.posts[0].raw_bytes <= 60 * 1024);
  },
};
