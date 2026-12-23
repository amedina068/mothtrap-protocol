import assert from "node:assert/strict";
import { APP_PATH, assertAppTime } from "../runner/outage.mjs";

export default {
  name: "app_path_time_limit",
  capability: APP_PATH,
  description:
    "The SDK sends on the app path, for example in a PHP queue worker. The server does not answer. The app captures more items than one batch holds, then flushes. The app waits 2 seconds at most for all the batches together, and the SDK opens no second connection (PROTOCOL.md, section 7, \"The app path\"). The driver runs the SDK in its long-running mode, with the default timeouts. It prints captured and app_ms, the time of all the captures and the flush.",
  faults: [{ delayMs: 10_000 }, { delayMs: 10_000 }, { delayMs: 10_000 }],
  settleMs: 500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    const { captured } = ctx.output;
    assert.ok(Number.isInteger(captured) && captured > 100, `captured is ${captured}, expected more than 100`);
    assertAppTime(ctx);
    assert.equal(ctx.posts.length, 1, `a timeout starts a pause, so the SDK sends no second batch: expected 1 request, got ${ctx.posts.length}`);
  },
};
