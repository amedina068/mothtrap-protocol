import assert from "node:assert/strict";

export default {
  name: "queue_overflow",
  capability: "queue_bound",
  description:
    "The app sets the queue bound of the SDK to a small number, for example 5. The server holds the first request for 2 seconds. During that time, the app captures 4 times the bound or more. The SDK drops the items over the bound, never throws and never blocks (PROTOCOL.md, section 2, \"The queue bound\"). The driver prints queue_size, captured and capture_ms, the time of all the captures.",
  faults: [{ delayMs: 2000 }],
  settleMs: 1000,
  check(ctx) {
    assert.equal(ctx.output.ok, true, "each capture returned with no error");
    const { queue_size: size, captured } = ctx.output;
    assert.ok(Number.isInteger(size) && size >= 1, `queue_size is ${size}`);
    assert.ok(Number.isInteger(captured) && captured >= size * 4, `captured is ${captured}, expected ${size * 4} or more`);
    assert.ok(
      typeof ctx.output.capture_ms === "number" && ctx.output.capture_ms < 1000,
      `the captures took ${ctx.output.capture_ms} ms. A full queue must not block the app.`,
    );
    assert.ok(ctx.events.length >= 1, "the SDK sent the items in the bound");
    assert.ok(
      ctx.events.length <= size,
      `the server got ${ctx.events.length} events, but the queue bound is ${size}`,
    );
    assert.equal(ctx.sentItems.length, new Set(ctx.sentItems.map((item) => item.id)).size, "no item was sent two times");
  },
};
