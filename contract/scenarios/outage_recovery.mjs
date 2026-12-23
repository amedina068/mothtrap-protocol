import assert from "node:assert/strict";
import {
  assertAfterPause,
  assertNoPausedItem,
  assertSent,
  assertStatuses,
  failedSend,
  PAUSE_MS,
  requestsOfOneFailure,
} from "../runner/outage.mjs";

export default {
  name: "outage_recovery",
  capability: "outage_pause",
  description:
    "The server returns during the pause. The probe succeeds, so normal operation starts again: the SDK sends each later message (PROTOCOL.md, section 7, \"The outage pause\"). The message that the app captured during the pause never arrives.",
  pauseMs: PAUSE_MS,
  faults: failedSend,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assertNoPausedItem(ctx);
    const first = requestsOfOneFailure(ctx.driver);
    const later = ctx.posts.slice(first);
    assertSent(later, ["outage back 1", "outage back 2", "outage back 3"], "normal operation starts again after the probe");
    assertStatuses(later, [202, 202, 202], "the server accepts each message after the pause");
    assertAfterPause(ctx.posts[first - 1], later[0]);
    assert.equal(ctx.events.length, 3, `the server keeps the 3 messages after the pause, got ${ctx.events.length}`);
  },
};
