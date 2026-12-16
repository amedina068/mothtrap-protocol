import assert from "node:assert/strict";

export default {
  name: "fatal_error",
  description: "A PHP fatal error (the memory limit) makes one event with mechanism.synthetic true.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(event.level, "fatal");
    const [exception] = event.exceptions;
    assert.equal(exception.mechanism.synthetic, true);
    assert.equal(exception.mechanism.handled, false);
    assert.equal(exception.mechanism.type, "php.shutdown");
    assert.match(exception.message, /memory/i);
  },
};
