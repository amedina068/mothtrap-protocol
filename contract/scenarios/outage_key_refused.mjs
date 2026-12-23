import assert from "node:assert/strict";
import { PAUSE_MS } from "../runner/outage.mjs";

export default {
  name: "outage_key_refused",
  capability: "outage_pause",
  description:
    "Mothtrap refuses the key: 403 with the error code key_disabled. The SDK turns off (PROTOCOL.md, section 6, \"Errors\"). It is not an outage, so the SDK sends nothing after the time of a pause. The driver does the same steps as for outage_recovery.",
  pauseMs: PAUSE_MS,
  faults: [{ status: 403, code: "key_disabled" }],
  check(ctx) {
    assert.equal(ctx.output.ok, true, "the app works during an outage");
    assert.equal(ctx.posts.length, 1, `the SDK sends nothing after the refusal, got ${ctx.posts.length} requests`);
    assert.equal(ctx.posts[0].status, 403, "Mothtrap refuses the key");
  },
};
