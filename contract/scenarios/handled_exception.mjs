import assert from "node:assert/strict";

export default {
  name: "handled_exception",
  description: "The app catches an exception and sends it with captureException. The event has mechanism.handled true.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const [exception] = event.exceptions;
    assert.match(exception.message, /handled_exception/);
    assert.equal(exception.mechanism?.handled, true);
  },
};
