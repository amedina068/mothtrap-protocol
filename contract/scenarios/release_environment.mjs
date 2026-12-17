import assert from "node:assert/strict";

export default {
  name: "release_environment",
  description: "The event has the release and the environment of the app (RUSTYBAR_RELEASE and RUSTYBAR_ENVIRONMENT).",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(event.release, ctx.release);
    assert.equal(event.environment, ctx.environment);
  },
  checkServer(ctx) {
    const { event } = ctx.stored[0];
    assert.equal(event.release, ctx.release);
    assert.equal(event.environment, ctx.environment);
  },
};
