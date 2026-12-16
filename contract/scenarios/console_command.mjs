import assert from "node:assert/strict";

export default {
  name: "console_command",
  description: "A failed console command makes one event with contexts.command and the command as the transaction.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(event.contexts?.command?.name, "contract:fail");
    assert.equal(event.transaction, "contract:fail");
  },
};
