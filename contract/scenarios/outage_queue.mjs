import assert from "node:assert/strict";
import { assertAfterPause, assertSent, assertTexts, failedSend, PAUSE_MS, requestsOfOneFailure } from "../runner/outage.mjs";

export default {
  name: "outage_queue",
  capability: "background_queue",
  description:
    "A background sender has a request in progress. The server holds the request for 500 ms. During that time, the app captures 3 more messages with no flush. The request and its retries fail, so a pause starts. The SDK drops the messages that wait, and never sends them after the pause (PROTOCOL.md, section 7, \"The outage pause\"). Then the server is back.",
  pauseMs: PAUSE_MS,
  faults: (driver) => failedSend(driver).map((fault, index) => (index === 0 ? { ...fault, delayMs: 500 } : fault)),
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    const first = requestsOfOneFailure(ctx.driver);
    assertTexts(ctx.posts.slice(0, first), "outage first");
    assertSent(ctx.posts.slice(first), ["outage back"], "the SDK drops the items that wait when a pause starts");
    assertAfterPause(ctx.posts[first - 1], ctx.posts[first]);
  },
};
