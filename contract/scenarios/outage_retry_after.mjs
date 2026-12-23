import assert from "node:assert/strict";
import { assertTexts, failedSend, PAUSE_MS, requestsOfOneFailure, sendsOnAppPath } from "../runner/outage.mjs";

/** The last failed answer. On the app path, the flush is also slow, and this must not make the pause shorter. */
const last = (driver) => ({
  status: 503,
  code: "cannot_store",
  retryAfter: 5,
  ...(sendsOnAppPath(driver) ? { delayMs: 1200 } : {}),
});

export default {
  name: "outage_retry_after",
  capability: "outage_pause",
  description:
    "The last failed answer has Retry-After: 5, and the pause is 2 seconds. The longer of the two waits wins (PROTOCOL.md, section 7, \"The outage pause\"), so the SDK sends nothing after 2.5 seconds. For a driver on the app path, the server also holds the answer for 1.2 seconds: the slow flush must not make the pause shorter. The driver does the same steps as for outage_recovery, and the SDK drops all the later messages.",
  pauseMs: PAUSE_MS,
  faults: (driver) => [...failedSend(driver).slice(1), last(driver)],
  settleMs: 500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    const expected = requestsOfOneFailure(ctx.driver);
    assert.equal(
      ctx.posts.length,
      expected,
      `the longer of the two waits wins, so the SDK sends nothing for 5 seconds: expected ${expected} requests, got ${ctx.posts.length} requests`,
    );
    assertTexts(ctx.posts, "outage first");
  },
};
