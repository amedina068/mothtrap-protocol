import assert from "node:assert/strict";
import { assertError, header, headerList, probe } from "../runner/probes.mjs";

export default {
  name: "server_allowed_origins",
  description:
    "A browser key with the allowed origins https://allowed.example and https://*.allowed.example (PROTOCOL.md, section 4, \"Allowed origins\"). An allowed origin gets 202 and its own origin in Access-Control-Allow-Origin. Another origin, a deeper subdomain and a request with no Origin get 403 origin_not_allowed. The preflight with the key in the query echoes only an allowed origin.",
  needs: ["origin_key"],
  check(ctx) {
    for (const [name, origin] of [
      ["allowed_origin", "https://allowed.example"],
      ["allowed_subdomain", "https://shop.allowed.example"],
    ]) {
      const record = probe(ctx, name);
      assert.equal(record.status, 202, `${name}: the status is ${record.status}: ${JSON.stringify(record.response)?.slice(0, 200)}`);
      assert.equal(header(record, "access-control-allow-origin"), origin, `${name}: Access-Control-Allow-Origin`);
      assert.ok(headerList(record, "vary").includes("origin"), `${name}: Vary has Origin`);
    }

    for (const name of ["other_origin", "deep_subdomain", "http_scheme", "no_origin"]) {
      const record = probe(ctx, name);
      assertError(record, 403, "origin_not_allowed");
      // The refusal keeps "*", so that a browser SDK can read the code.
      assert.equal(header(record, "access-control-allow-origin"), "*", `${name}: Access-Control-Allow-Origin`);
    }

    const allowed = probe(ctx, "preflight_allowed");
    assert.equal(allowed.status, 204, "preflight_allowed: the status");
    assert.equal(header(allowed, "access-control-allow-origin"), "https://allowed.example");
    assert.ok(headerList(allowed, "vary").includes("origin"), "preflight_allowed: Vary has Origin");

    const refused = probe(ctx, "preflight_other_origin");
    assert.equal(refused.status, 403, "preflight_other_origin: the status");
    assert.equal(header(refused, "access-control-allow-origin"), undefined, "preflight_other_origin: no Access-Control-Allow-Origin");

    assert.equal(ctx.events.length, 2);
  },
};
