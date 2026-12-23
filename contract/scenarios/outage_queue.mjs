import assert from "node:assert/strict";
import { assertAfterPause, assertTexts, failedSend, PAUSE_MS, requestsOfOneFailure, textsOf } from "../runner/outage.mjs";

export default {
  name: "outage_queue",
  capability: "background_queue",
  description:
    "A background sender has a request in progress. The server holds the request for 500 ms. During that time, the app captures 3 more messages with no flush. The request and its retries fail, so a pause starts. The SDK drops the messages that wait, and never sends them after the pause (PROTOCOL.md, section 7, \"The outage pause\"). Then the server is back.",
  pauseMs: PAUSE_MS,
  faults: (driver) => failedSend(driver).map((fault, index) => (index === 0 ? { ...fault, delayMs: 500 } : fault)),
  check(ctx) {
    assert.equal(ctx.output.ok, true);
    const first = requestsOfOneFailure(ctx.driver);
    assertTexts(ctx.posts.slice(0, first), "outage first");
    assert.deepEqual(ctx.posts.slice(first).flatMap(textsOf), ["outage back"], "the SDK sends no item that waited");
    assertAfterPause(ctx.posts[first - 1], ctx.posts[first]);
  },
};
