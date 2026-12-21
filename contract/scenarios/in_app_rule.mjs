import assert from "node:assert/strict";

export default {
  name: "in_app_rule",
  capability: "in_app_rule",
  description:
    "The app sets an explicit in-app rule: it includes the code of the driver and excludes a helper. A function of the driver calls the helper, and the helper throws. The driver prints expect.frames, newest first, each with in_app true or false and an optional function. The excluded frame has in_app false. The included frame has in_app true (PROTOCOL.md, section 10).",
  check(ctx) {
    const event = ctx.onlyEvent();
    const frames = event.exceptions?.[0]?.frames ?? [];
    const expected = ctx.output.expect?.frames;
    assert.ok(Array.isArray(expected) && expected.length > 0, "the driver prints expect.frames");
    assert.ok(expected.some((want) => want.in_app === true), "expect.frames has a frame with in_app true");
    assert.ok(expected.some((want) => want.in_app === false), "expect.frames has a frame with in_app false");
    expected.forEach((want, index) => {
      const got = frames[index];
      assert.ok(got, `frame ${index} exists`);
      if (want.function !== undefined) assert.equal(got.function, want.function, `function of frame ${index}`);
      assert.equal(got.in_app, want.in_app, `in_app of frame ${index} (${got.function ?? "?"})`);
    });
    for (const frame of frames) {
      assert.ok(frame.in_app === undefined || typeof frame.in_app === "boolean", "in_app is a boolean or missing");
    }
  },
};
