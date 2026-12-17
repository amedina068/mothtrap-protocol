import assert from "node:assert/strict";

export default {
  name: "message_template",
  description: "A message with a placeholder makes an event with message.formatted and message.template.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(event.message.formatted, "Order 42 failed");
    assert.equal(event.message.template, "Order {order} failed");
  },
  checkServer(ctx) {
    const { event } = ctx.stored[0];
    assert.equal(event.message, "Order 42 failed");
    assert.equal(event.message_template, "Order {order} failed");
  },
};
