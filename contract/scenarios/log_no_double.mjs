import assert from "node:assert/strict";

export default {
  name: "log_no_double",
  description: "An exception that the exception handler reported and that the app also logged makes one event, not two.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.match(event.exceptions[0].message, /log_no_double/);
  },
};
