import assert from "node:assert/strict";

export default {
  name: "gzip",
  description: "A server SDK compresses a body larger than 1 KiB with gzip. The server stores the events.",
  check(ctx) {
    assert.ok(ctx.posts.length >= 1);
    const request = ctx.posts[0];
    assert.equal(request.headers["content-encoding"], "gzip");
    assert.ok(request.decoded_bytes > 1024);
    assert.ok(request.raw_bytes < request.decoded_bytes);
    assert.equal(request.status, 202);
    assert.ok(ctx.events.length >= 1);
  },
};
