import assert from "node:assert/strict";

export default {
  name: "vue_error_handler",
  description:
    "An error in a component makes an event with the component name and the lifecycle hook. The previous errorHandler of the app still runs.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const framework = event.contexts?.framework;
    assert.equal(framework?.name, "vue");
    assert.equal(framework.component, "CheckoutForm");
    assert.ok(framework.lifecycle, "the context has the lifecycle hook");
    assert.equal(event.exceptions[0].mechanism.type, "vue.error_handler");
    assert.equal(ctx.output.previous_handler_called, true);
  },
};
