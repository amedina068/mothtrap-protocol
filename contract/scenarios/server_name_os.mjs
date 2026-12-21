import assert from "node:assert/strict";

export default {
  name: "server_name_os",
  capability: "host_context",
  description:
    "A server SDK with the default options sends one message. The event has server_name, the host name of the machine, and the contexts os and runtime (PROTOCOL.md, section 10). The driver prints expect.server_name, the host name that the runtime gives.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(typeof event.server_name, "string", "the event has server_name");
    assert.ok(event.server_name.length > 0, "server_name is not empty");
    const expected = ctx.output.expect?.server_name;
    assert.ok(typeof expected === "string" && expected.length > 0, "the driver prints expect.server_name");
    assert.equal(event.server_name, expected.slice(0, 256));
    const os = event.contexts?.os;
    assert.ok(typeof os?.name === "string" && os.name.length > 0, "contexts.os.name is a string");
    if (os.version !== undefined) assert.equal(typeof os.version, "string", "contexts.os.version is a string");
    assert.ok(event.contexts?.runtime?.name, "contexts.runtime.name is there");
  },
};
