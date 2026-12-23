import assert from "node:assert/strict";
import { APP_PATH } from "../runner/outage.mjs";

export default {
  name: "app_path_single_send",
  capability: APP_PATH,
  description:
    "The SDK sends on the app path, for example in a PHP queue worker. The server answers 503 one time. The SDK sends one request and drops the batch. It never retries and never sleeps (PROTOCOL.md, section 7, \"The app path\"). The driver runs the SDK in its long-running mode.",
  faults: [{ status: 503, code: "cannot_store", retryAfter: 0 }],
  settleMs: 1500,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assert.equal(ctx.posts.length, 1, `an SDK on the app path never retries: expected 1 request, got ${ctx.posts.length}`);
    assert.equal(ctx.events.length, 0, "the SDK drops the batch");
  },
};
