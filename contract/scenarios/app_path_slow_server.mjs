import assert from "node:assert/strict";
import { APP_PATH, assertNoPausedItem, assertStatuses } from "../runner/outage.mjs";

export default {
  name: "app_path_slow_server",
  capability: APP_PATH,
  description:
    "The SDK sends on the app path. The server accepts the batch after 1.2 seconds. A flush of more than 1 second starts an outage pause, also when the server accepts it (PROTOCOL.md, section 7, \"The app path\"). The driver does the same steps as for outage_pause.",
  faults: [{ delayMs: 1200 }],
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assertNoPausedItem(ctx);
    assertStatuses(ctx.posts, [202], "a flush of more than 1 second starts a pause");
    assert.equal(ctx.events.length, 1, "the server keeps the first message");
    const { paused_ms: ms } = ctx.output;
    assert.ok(typeof ms === "number" && ms < 500, `the 3 captures and flushes of the pause took ${ms} ms`);
  },
};
