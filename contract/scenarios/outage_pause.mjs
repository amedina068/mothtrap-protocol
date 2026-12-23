import assert from "node:assert/strict";
import { assertNoPausedItem, assertTexts, failedSend, PAUSE_MS, requestsOfOneFailure } from "../runner/outage.mjs";

export default {
  name: "outage_pause",
  capability: "outage_pause",
  description:
    "The first send fails with 503 and Retry-After: 0, and no retry remains. The SDK starts an outage pause (PROTOCOL.md, section 7, \"The outage pause\"). The app captures 3 more messages with one flush for each. The SDK drops them, opens no connection and does not hold the app. The driver prints paused_ms, the time of the 3 captures and flushes.",
  pauseMs: PAUSE_MS,
  faults: failedSend,
  settleMs: 500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assertNoPausedItem(ctx);
    const expected = requestsOfOneFailure(ctx.driver);
    assert.equal(ctx.posts.length, expected, `the SDK opens no connection during the pause: expected ${expected} requests, got ${ctx.posts.length}`);
    assertTexts(ctx.posts, "outage first");
    const { paused_ms: ms } = ctx.output;
    assert.ok(typeof ms === "number" && ms < 500, `the 3 captures and flushes of the pause took ${ms} ms`);
  },
};
