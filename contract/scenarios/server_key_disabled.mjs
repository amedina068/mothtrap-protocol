import assert from "node:assert/strict";
import { assertError, probe } from "../runner/probes.mjs";

export default {
  name: "server_key_disabled",
  description:
    "A disabled server key in the header and a disabled browser key in the query get 403 key_disabled (PROTOCOL.md, section 3).",
  needs: ["disabled_keys"],
  check(ctx) {
    assertError(probe(ctx, "disabled_server_key"), 403, "key_disabled");
    assertError(probe(ctx, "disabled_browser_key"), 403, "key_disabled");
    assert.equal(ctx.events.length, 0);
  },
};
