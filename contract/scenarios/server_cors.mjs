import assert from "node:assert/strict";
import { header, headerList, probe } from "../runner/probes.mjs";

const EXPOSE = [
  "retry-after",
  "ratelimit-limit",
  "ratelimit-remaining",
  "ratelimit-reset",
  "mothtrap-rate-limits",
  "mothtrap-protocol",
  "rustybar-rate-limits",
  "rustybar-protocol",
  "deprecation",
  "sunset",
];

export default {
  name: "server_cors",
  description:
    "The preflight gets 204 with the CORS headers of PROTOCOL.md, section 4. A simple browser POST (text/plain, the browser key in the query) gets 202 with Access-Control-Allow-Origin and Access-Control-Expose-Headers. No answer has Access-Control-Allow-Credentials.",
  check(ctx) {
    const preflight = probe(ctx, "preflight");
    assert.equal(preflight.status, 204, "the preflight status");
    assert.equal(header(preflight, "access-control-allow-origin"), "*");
    assert.deepEqual(headerList(preflight, "access-control-allow-methods"), ["options", "post"]);
    assert.deepEqual(
      headerList(preflight, "access-control-allow-headers"),
      ["authorization", "content-encoding", "content-type", "mothtrap-protocol", "rustybar-protocol"],
    );
    assert.equal(header(preflight, "access-control-max-age"), "3600");
    assert.equal(header(preflight, "access-control-allow-credentials"), undefined);

    const post = probe(ctx, "browser_post");
    assert.equal(post.status, 202, `the browser POST status is ${post.status}: ${JSON.stringify(post.response)?.slice(0, 200)}`);
    assert.equal(post.key_source, "query");
    assert.equal(header(post, "access-control-allow-origin"), "*");
    assert.deepEqual(headerList(post, "access-control-expose-headers"), [...EXPOSE].sort());
    assert.equal(header(post, "access-control-allow-credentials"), undefined);
    assert.equal(ctx.events.length, 1);
  },
};
