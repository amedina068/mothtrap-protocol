import assert from "node:assert/strict";

function walk(value, depth, visit) {
  visit(value, depth);
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) walk(child, depth + 1, visit);
  }
}

export default {
  name: "payload_budget",
  description:
    "The app attaches a very large value: deep, long strings, many keys. The SDK cuts it before it encodes: depth 5, 1,024 characters for each string, 100 keys for each object, 1 MiB for the event.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.equal(ctx.schemaErrors().length, 0);
    assert.ok(Buffer.byteLength(JSON.stringify(event)) <= 1024 * 1024);
    walk(event.extra, 1, (value, depth) => {
      assert.ok(depth <= 6, `extra has depth ${depth}`);
      if (typeof value === "string") assert.ok(value.length <= 1024 + 16, `a string has ${value.length} characters`);
      if (value && typeof value === "object") {
        assert.ok(Object.keys(value).length <= 101, `an object has ${Object.keys(value).length} keys`);
      }
    });
  },
};
