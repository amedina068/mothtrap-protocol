import assert from "node:assert/strict";

export default {
  name: "uncaught_exit_flush",
  capability: "uncaught_exit",
  description:
    "A child process with the SDK ends with an exception that no code catches. The SDK sends the event before the process ends. The process keeps the exit code of the runtime (PROTOCOL.md, section 2, \"The end of a process\"). The driver also runs the child with no SDK and prints both exit codes.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.ok(["error", "fatal"].includes(event.level), `level is ${event.level}`);
    const [exception] = event.exceptions ?? [];
    assert.ok(exception, "the event has an exception");
    assert.match(exception.message ?? "", /uncaught_exit_flush/);
    assert.equal(exception.mechanism?.handled, false, "mechanism.handled is false");
    const { child_exit_code: code, native_exit_code: native } = ctx.output;
    assert.ok(Number.isInteger(native) && native !== 0, `native_exit_code is ${native}, expected a code that is not 0`);
    assert.equal(code, native, "the process with the SDK ends with the exit code of the runtime");
  },
};
