import assert from "node:assert/strict";
import {
  assertAfterPause,
  assertNoPausedItem,
  failedSend,
  PAUSE_MS,
  requestsOfOneFailure,
  textsOf,
} from "../runner/outage.mjs";

export default {
  name: "outage_recovery",
  capability: "outage_pause",
  description:
    "The server returns during the pause. The probe succeeds, so normal operation starts again: the SDK sends each later message (PROTOCOL.md, section 7, \"The outage pause\"). The message that the app captured during the pause never arrives.",
  pauseMs: PAUSE_MS,
  faults: failedSend,
  check(ctx) {
    assert.equal(ctx.output.ok, true);
    assertNoPausedItem(ctx);
    const first = requestsOfOneFailure(ctx.driver);
    const later = ctx.posts.slice(first);
    assert.deepEqual(later.flatMap(textsOf), ["outage back 1", "outage back 2", "outage back 3"]);
    assert.ok(later.every((post) => post.status === 202), "the server accepts each message after the pause");
    assertAfterPause(ctx.posts[first - 1], later[0]);
    assert.equal(ctx.events.length, 3);
  },
};
