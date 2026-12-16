import assert from "node:assert/strict";

export default {
  name: "exception_chain",
  description: "An exception with a cause makes one event. The list is newest first: the caught exception, then its cause. The title comes from the caught exception.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.ok(event.exceptions.length >= 2, "the event has the exception and its cause");
    assert.match(event.exceptions[0].message, /outer/);
    assert.match(event.exceptions[1].message, /inner/);
    assert.match(ctx.issues[0].title, /outer/);
  },
};
