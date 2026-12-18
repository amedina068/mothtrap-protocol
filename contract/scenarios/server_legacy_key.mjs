import assert from "node:assert/strict";
import { assertError, assertProtocolHeader, probe } from "../runner/probes.mjs";

export default {
  name: "server_legacy_key",
  description:
    "A server key with the old prefix rbs_ in the header and a browser key with the old prefix rbp_ in the query get 202 (PROTOCOL.md, \"Changes in 1.1\"). A key with a prefix that is not mts_, mtp_, rbs_ or rbp_ gets 401 malformed_key.",
  needs: ["legacy_keys"],
  check(ctx) {
    for (const name of ["legacy_server_key", "legacy_browser_key"]) {
      const record = probe(ctx, name);
      assert.equal(record.status, 202, `${name}: the status is ${record.status}: ${JSON.stringify(record.response)?.slice(0, 200)}`);
      assert.equal(record.response.accepted, 1, `${name}: the server accepted the event`);
      assertProtocolHeader(record);
    }
    assert.equal(probe(ctx, "legacy_browser_key").key_source, "query");
    assertError(probe(ctx, "unknown_prefix"), 401, "malformed_key");
    assert.equal(ctx.events.length, 2);
  },
};
