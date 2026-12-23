import assert from "node:assert/strict";
import { assertAfterPause, assertNoPausedItem, PAUSE_MS, textsOf } from "../runner/outage.mjs";

export default {
  name: "outage_foreign_refusal",
  capability: "outage_pause",
  description:
    "A proxy answers 404 with an HTML page, and 403 with an HTML page after the pause. The body has no Mothtrap error code, so the SDK does not turn off. It starts an outage pause each time (PROTOCOL.md, section 6, \"Errors\"). Then the server is back, and the SDK sends again.",
  pauseMs: PAUSE_MS,
  faults: [
    { status: 404, html: true },
    { status: 403, html: true },
  ],
  check(ctx) {
    assert.equal(ctx.output.ok, true);
    assertNoPausedItem(ctx);
    assert.deepEqual(ctx.posts.flatMap(textsOf), ["outage first", "outage probe", "outage back"]);
    assert.deepEqual(ctx.posts.map((post) => post.status), [404, 403, 202]);
    assertAfterPause(ctx.posts[0], ctx.posts[1]);
    assertAfterPause(ctx.posts[1], ctx.posts[2]);
  },
};
