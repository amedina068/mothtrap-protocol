import assert from "node:assert/strict";
import { assertProtocolVersion } from "../runner/probes.mjs";

export default {
  name: "browser_no_preflight",
  description: "The default browser request is a simple request: text/plain, the key in the query, the query parameter protocol=1.1 or later, no custom header. The browser sends no OPTIONS before it.",
  check(ctx) {
    assert.equal(ctx.requests.filter((request) => request.method === "OPTIONS").length, 0);
    assert.ok(ctx.posts.length >= 1);
    for (const request of ctx.posts) {
      assert.match(request.headers["content-type"], /^text\/plain/);
      assert.equal(request.key_source, "query");
      assertProtocolVersion(request.query.protocol, "the query parameter protocol");
      assert.equal(request.headers.authorization, undefined);
      assert.equal(request.headers.cookie, undefined, "the request sends no cookie");
    }
    assert.ok(ctx.events.length >= 1);
  },
};
