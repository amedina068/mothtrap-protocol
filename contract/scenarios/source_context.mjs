import assert from "node:assert/strict";

export default {
  name: "source_context",
  capability: "source_context",
  description:
    "A server SDK of any language throws an exception from a line of app code that has the text source_context. The throw frame has its source line, 1 to 5 lines before it and at most 5 lines after it (PROTOCOL.md, section 10). If the driver prints expect.context_line, the line must be the same, with no leading or trailing white space.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const [exception] = event.exceptions ?? [];
    assert.ok(exception?.frames?.length > 0, "the exception has frames");
    const context = exception.frames[0].context;
    assert.ok(context, "the throw frame has context");
    assert.equal(typeof context.line, "string", "context.line is a string");
    assert.match(context.line, /source_context/, "context.line is the line of the throw");
    const expected = ctx.output.expect?.context_line;
    if (expected !== undefined) assert.equal(context.line.trim(), String(expected).trim());
    assert.ok(Array.isArray(context.pre) && context.pre.length >= 1, "the frame has lines before its line");
    assert.ok(context.pre.length <= 5, `the frame has ${context.pre.length} lines before its line`);
    assert.ok((context.post ?? []).length <= 5, `the frame has ${(context.post ?? []).length} lines after its line`);
    for (const line of [...context.pre, context.line, ...(context.post ?? [])]) {
      assert.equal(typeof line, "string");
      assert.ok(line.length <= 1024, `a context line has ${line.length} characters`);
    }
    assert.deepEqual(ctx.schemaErrors(), []);
  },
};
