import assert from "node:assert/strict";

export default {
  name: "user_opt_in",
  description: "With the option to send the email on, the event has user.id and user.email.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(String(event.user?.id), "42");
    assert.equal(event.user.email, "ana@example.com");
  },
};
