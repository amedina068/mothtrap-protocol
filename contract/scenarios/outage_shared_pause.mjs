import assert from "node:assert/strict";
import { assertAfterPause, assertNoPausedItem, assertStatuses, PAUSE_MS, textsOf } from "../runner/outage.mjs";

const down = { status: 503, code: "cannot_store", retryAfter: 0 };

export default {
  name: "outage_shared_pause",
  capability: "shared_pause",
  description:
    "The processes of one app share the outage pause (PROTOCOL.md, section 7, \"The outage pause\"). One process sends and fails. Then 2 processes or more capture one message each at the same time: no request. After the pause, the same count of processes capture one message each at the same time: one process sends the probe. The server holds the probe for 500 ms and refuses it. After the new pause, one process sends, and the server accepts. The driver prints processes, the count of the processes that run at the same time.",
  pauseMs: PAUSE_MS,
  faults: [down, { ...down, delayMs: 500 }],
  settleMs: 1000,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    const { processes } = ctx.output;
    assert.ok(Number.isInteger(processes) && processes >= 2, `processes is ${processes}, expected 2 or more`);
    assertNoPausedItem(ctx);
    const texts = ctx.posts.flatMap(textsOf);
    assert.equal(ctx.posts.length, 3, `the processes share the pause, and one process sends the probe: expected 3 requests, got ${ctx.posts.length}: ${texts.join(", ")}`);
    assert.equal(texts[0], "outage first", "the first process sends before the pause");
    assert.match(texts[1], /^outage probe \d+$/, "one process sends the probe");
    assert.equal(texts[2], "outage back", "one process sends after the new pause");
    assertStatuses(ctx.posts, [503, 503, 202], "the server is back after the second pause");
    assertAfterPause(ctx.posts[0], ctx.posts[1]);
    assertAfterPause(ctx.posts[1], ctx.posts[2]);
  },
};
