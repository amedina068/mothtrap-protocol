import assert from "node:assert/strict";
import { assertProtocolHeader, headerList, probe, rateLimits } from "../runner/probes.mjs";

export default {
  name: "server_legacy_header",
  description:
    "A client of protocol 1.0 sends Rustybar-Protocol: 1.0, no Mothtrap-Protocol and the SDK name prefix rustybar. Its batch gets 202 with Mothtrap-Protocol and Rustybar-Protocol, and with the same unsupported entry in Mothtrap-Rate-Limits and Rustybar-Rate-Limits. Its preflight allows both header names (PROTOCOL.md, \"Changes in 1.1\").",
  check(ctx) {
    const batch = probe(ctx, "old_header_batch");
    assert.equal(batch.headers["mothtrap-protocol"], undefined, "the probe sends no Mothtrap-Protocol");
    assert.equal(batch.status, 202, `the status is ${batch.status}: ${JSON.stringify(batch.response)?.slice(0, 300)}`);
    assert.equal(batch.response.accepted, 1);
    assert.equal(batch.response.items[1].error?.code, "unsupported_item_type");
    assert.equal(batch.response.protocol, assertProtocolHeader(batch), "the body protocol is the header value");
    const limits = rateLimits(batch);
    assert.match(String(limits), /:contract_unknown_type:server:unsupported/, `Mothtrap-Rate-Limits: ${limits}`);

    const preflight = probe(ctx, "old_header_preflight");
    assert.equal(preflight.status, 204, "the preflight status");
    const allowed = headerList(preflight, "access-control-allow-headers");
    for (const name of ["mothtrap-protocol", "rustybar-protocol"]) {
      assert.ok(allowed.includes(name), `Access-Control-Allow-Headers has no ${name}: ${allowed.join(", ")}`);
    }

    assert.equal(ctx.events.length, 1);
  },
  checkServer(ctx) {
    assert.equal(ctx.stored[0].event.message, "Probe old_header_batch");
  },
};
