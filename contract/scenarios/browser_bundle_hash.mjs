import assert from "node:assert/strict";

export default {
  name: "browser_bundle_hash",
  description: "The same error in two builds with different bundle hashes makes one issue.",
  check(ctx) {
    assert.equal(ctx.events.length, 2);
    const files = ctx.eventData.map((event) => event.exceptions[0].frames[0].abs_path);
    assert.notEqual(files[0], files[1], "the two builds have different file names");
    assert.equal(ctx.issues.length, 1);
  },
};
