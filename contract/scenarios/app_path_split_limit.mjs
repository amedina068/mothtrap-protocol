import assert from "node:assert/strict";
import { APP_PATH, assertAppTime } from "../runner/outage.mjs";

export default {
  name: "app_path_split_limit",
  capability: APP_PATH,
  description:
    "The SDK sends on the app path. The app captures 10 messages and flushes one time. The server answers 413 after 700 ms. The SDK splits the batch, and the server does not answer the first half. The two halves use the same 2 seconds as the flush, so the app waits 2 seconds at most (PROTOCOL.md, section 7, \"The app path\"). The timeout starts a pause, so the SDK drops the second half. The driver prints captured and app_ms, the time of all the captures and the flush.",
  faults: [{ status: 413, code: "body_too_large", delayMs: 700 }, { delayMs: 10_000 }, { delayMs: 10_000 }],
  settleMs: 500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assert.equal(ctx.output.captured, 10, "the driver captures 10 messages");
    assertAppTime(ctx);
    assert.equal(
      ctx.posts.length,
      2,
      `the SDK sends the batch and the first half, then the pause drops the second half: expected 2 requests, got ${ctx.posts.length}`,
    );
  },
};
