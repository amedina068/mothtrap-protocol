import assert from "node:assert/strict";
import {
  assertAfterPause,
  assertNoPausedItem,
  assertTexts,
  failedSend,
  PAUSE_MS,
  requestsOfOneFailure,
  textsOf,
} from "../runner/outage.mjs";

export default {
  name: "outage_probe",
  capability: "outage_pause",
  description:
    "The server is still down after the pause. The first send after the pause is the probe: one request with no retry. The probe fails, so a new pause starts at once (PROTOCOL.md, section 7, \"The outage pause\"). The app captures 2 more messages in the new pause, and the SDK drops them.",
  pauseMs: PAUSE_MS,
  faults: (driver) => [...failedSend(driver), { status: 503, code: "cannot_store", retryAfter: 0 }],
  settleMs: 1500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    const probes = ctx.posts.filter((post) => textsOf(post).includes("outage probe"));
    assert.equal(probes.length, 1, `the probe is one request with no retry, got ${probes.length}`);
    assertNoPausedItem(ctx);
    const first = requestsOfOneFailure(ctx.driver);
    assert.equal(ctx.posts.length, first + 1, `a probe that fails starts a new pause: expected ${first} requests and 1 probe, got ${ctx.posts.length} requests`);
    assertTexts(ctx.posts.slice(0, first), "outage first");
    assertAfterPause(ctx.posts[first - 1], ctx.posts[first]);
  },
};
