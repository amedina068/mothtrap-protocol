import assert from "node:assert/strict";
import { assertProtocolVersion } from "../runner/probes.mjs";

export default {
  name: "protocol_header",
  description:
    "The SDK speaks protocol 1.1 (PROTOCOL.md, \"Changes in 1.1\"). Each request has Mothtrap-Protocol: 1.1 or later, or, for a browser request with no custom header, the query parameter protocol=1.1 or later. The SDK sends no Rustybar-Protocol. sdk.name starts with mothtrap.",
  check(ctx) {
    assert.ok(ctx.posts.length > 0, "the SDK sent no request");
    for (const post of ctx.posts) {
      assert.equal(post.headers["rustybar-protocol"], undefined, "the SDK sends the old header name");
      if (post.headers["mothtrap-protocol"] !== undefined) {
        assertProtocolVersion(post.headers["mothtrap-protocol"], "Mothtrap-Protocol");
      } else {
        assert.equal(post.key_source, "query", "a request with no Mothtrap-Protocol must be a browser request with the key in the query");
        assertProtocolVersion(post.query.protocol, "the query parameter protocol");
      }
      assert.match(post.batch?.sdk?.name ?? "", /^mothtrap\./, "sdk.name");
    }
    assert.ok(ctx.events.length > 0, "the server accepted no event");
  },
};
