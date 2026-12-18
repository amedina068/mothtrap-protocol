import assert from "node:assert/strict";
import { assertProtocolHeader, assertRateLimitHeaders, probe, rateLimits } from "../runner/probes.mjs";

export default {
  name: "server_item_results",
  description:
    "A batch with one valid event, an item with an id that is not a UUID, an item of an unknown type and an item with data that is not an object gets 202 with one result for each item, in order (PROTOCOL.md, section 6). The unknown type adds a Mothtrap-Rate-Limits entry with the reason unsupported, and the same Rustybar-Rate-Limits entry. A batch with no valid item gets 422 no_item_accepted. Both answers have the rate-limit headers.",
  check(ctx) {
    const mixed = probe(ctx, "mixed");
    assert.equal(mixed.status, 202, `the status is ${mixed.status}: ${JSON.stringify(mixed.response)?.slice(0, 300)}`);
    const body = mixed.response;
    assert.equal(body.protocol, assertProtocolHeader(mixed), "the body protocol is the header value");
    assert.ok(Number.isInteger(body.project_id), "project_id is a number");
    assert.equal(body.accepted, 1);
    assert.equal(body.rejected, 3);
    assert.equal(body.items.length, 4);
    assert.deepEqual(body.items[0], { id: mixed.batch.items[0].id, status: "accepted" });
    const codes = body.items.slice(1).map((item) => [item.status, item.error?.code]);
    assert.deepEqual(codes, [
      ["rejected", "invalid_item"],
      ["rejected", "unsupported_item_type"],
      ["rejected", "invalid_item"],
    ]);
    for (const item of body.items.slice(1)) {
      assert.ok(typeof item.error.message === "string" && item.error.message.length > 0, "a rejected item has a message");
    }
    assert.equal(body.items[2].id, mixed.batch.items[2].id, "a rejected item keeps its id");
    assertRateLimitHeaders(mixed);
    const limitsHeader = rateLimits(mixed);
    const limits = String(limitsHeader ?? "")
      .split(",")
      .map((entry) => entry.trim().split(":"));
    assert.ok(
      limits.some(
        ([seconds, types, scope, reason]) =>
          /^\d+$/.test(seconds) &&
          (types ?? "").split(";").includes("contract_unknown_type") &&
          scope === "server" &&
          reason === "unsupported",
      ),
      `Mothtrap-Rate-Limits has no unsupported entry for the type: ${limitsHeader}`,
    );

    const none = probe(ctx, "none_accepted");
    assert.equal(none.status, 422);
    assert.equal(none.response.error?.code, "no_item_accepted");
    assert.equal(none.response.accepted, 0);
    assert.equal(none.response.items[0].status, "rejected");
    assert.equal(none.response.items[0].error?.code, "invalid_item");
    assertRateLimitHeaders(none);

    assert.equal(ctx.events.length, 1);
  },
  checkServer(ctx) {
    assert.equal(ctx.stored[0].event.message, "Item results");
  },
};
