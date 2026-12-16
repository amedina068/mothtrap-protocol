import assert from "node:assert/strict";

export default {
  name: "user_default",
  description: "The app has a user with an id, an email and a name. With the default options, the event has user.id only.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(String(event.user?.id), "42");
    assert.deepEqual(Object.keys(event.user).filter((key) => key !== "infer_ip"), ["id"]);
    assert.notEqual(event.user.infer_ip, true);
  },
};
