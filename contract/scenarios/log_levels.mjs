import assert from "node:assert/strict";

const LEVELS = ["debug", "info", "warning", "error", "critical", "fatal"];

export default {
  name: "log_levels",
  description: "The driver sends one message for each protocol level. Each event has its level.",
  check(ctx) {
    const levels = ctx.eventData.map((event) => event.level).sort();
    assert.deepEqual(levels, [...LEVELS].sort());
  },
  checkServer(ctx) {
    const levels = ctx.stored.map((entry) => entry.event.level).sort();
    assert.deepEqual(levels, [...LEVELS].sort(), "the stored levels");
  },
};
