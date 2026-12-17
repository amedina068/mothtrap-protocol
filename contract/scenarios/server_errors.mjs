import assert from "node:assert/strict";
import { assertError, header, probe } from "../runner/probes.mjs";

/** The probe name is the error code. PROTOCOL.md, sections 3 and 6. */
const CASES = [
  ["missing_key", 401],
  ["malformed_key", 401],
  ["invalid_key", 403],
  ["key_in_query", 403],
  ["server_key_in_browser", 403],
  ["unknown_version", 404],
  ["method_not_allowed", 405],
  ["unsupported_media_type", 415],
  ["unsupported_encoding", 415],
  ["invalid_json", 400],
  ["invalid_batch", 400],
  ["too_many_items", 400],
];

export default {
  name: "server_errors",
  description:
    "Hand-made requests get the status and the error code of PROTOCOL.md, sections 3 and 6: the key checks, the version, the method, the media type, the encoding, the JSON, the batch shape and the item count. Each POST answer has Access-Control-Allow-Origin. No refused request stores an event.",
  check(ctx) {
    for (const [code, status] of CASES) {
      const record = probe(ctx, code);
      assertError(record, status, code);
      if (record.method === "POST") {
        assert.equal(header(record, "access-control-allow-origin"), "*", `${code}: Access-Control-Allow-Origin`);
      }
    }
    assert.equal(ctx.events.length, 0, "a refused request stored an event");
  },
};
