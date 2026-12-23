import assert from "node:assert/strict";
import { assertNoPausedItem, assertStatuses, assertTexts, PAUSE_MS } from "../runner/outage.mjs";

export default {
  name: "outage_proxy_error",
  capability: "outage_pause",
  description:
    "A proxy answers 522 for a Mothtrap server that is down. This status is not in the retry table, so each SDK sends one request. But it is a 5xx, so the SDK starts an outage pause (PROTOCOL.md, section 7, \"The outage pause\"). The driver does the same steps as for outage_pause.",
  pauseMs: PAUSE_MS,
  faults: [{ status: 522, html: true }],
  settleMs: 1500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assertNoPausedItem(ctx);
    assertStatuses(ctx.posts, [522], "a 5xx that is not in the retry table gets no retry and starts a pause");
    assertTexts(ctx.posts, "outage first");
  },
};
