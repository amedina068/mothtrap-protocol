import assert from "node:assert/strict";
import { assertPauseThenRecovery, PAUSE_MS } from "../runner/outage.mjs";

export default {
  name: "outage_redirect",
  capability: "outage_pause",
  description:
    "A proxy answers 302 with a Location. The SDK does not follow the redirect, does not retry and starts an outage pause (PROTOCOL.md, section 7, \"The outage pause\"). Then the server is back. The driver does the same steps as for outage_recovery.",
  pauseMs: PAUSE_MS,
  faults: [{ status: 302, html: true, location: "/api/ingest/v1/batch" }],
  check(ctx) {
    const followed = ctx.requests.filter((request) => !["POST", "OPTIONS"].includes(request.method));
    assert.equal(followed.length, 0, "the SDK follows no redirect");
    assertPauseThenRecovery(ctx, 302);
  },
};
