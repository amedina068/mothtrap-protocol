import assert from "node:assert/strict";

export default {
  name: "unhandled_rejection",
  capability: "unhandled_rejection",
  description:
    "Node.js: a child process with the SDK rejects a promise, and no code handles the rejection. The SDK sends one event with mechanism.type onunhandledrejection and mechanism.handled false before the process ends. The process keeps the exit code of Node.js with no SDK (PROTOCOL.md, section 2, \"The end of a process\").",
  check(ctx) {
    const event = ctx.onlyEvent();
    const [exception] = event.exceptions ?? [];
    assert.ok(exception, "the event has an exception");
    assert.match(exception.message ?? "", /unhandled_rejection/);
    assert.equal(exception.mechanism?.type, "onunhandledrejection");
    assert.equal(exception.mechanism?.handled, false, "mechanism.handled is false");
    const { child_exit_code: code, native_exit_code: native } = ctx.output;
    assert.ok(Number.isInteger(native) && native !== 0, `native_exit_code is ${native}, expected a code that is not 0`);
    assert.equal(code, native, "the process with the SDK ends with the exit code of Node.js");
  },
};
