import assert from "node:assert/strict";

export default {
  name: "frame_names",
  description:
    "Each frame has the function that holds its line (PROTOCOL.md, section 10). The driver prints the expected newest frames. For PHP, the oldest frame has no function.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const frames = event.exceptions[0].frames;
    const expected = ctx.output.expect?.frames;
    assert.ok(Array.isArray(expected) && expected.length > 0, "the driver prints expect.frames");
    expected.forEach((want, index) => {
      const got = frames[index];
      assert.ok(got, `frame ${index} exists`);
      if (want.function !== undefined) assert.equal(got.function, want.function, `function of frame ${index}`);
      if (want.line !== undefined) assert.equal(got.line, want.line, `line of frame ${index}`);
    });
    if (event.platform === "php") {
      assert.equal(frames.at(-1).function, undefined, "the oldest PHP frame has no function");
    }
  },
};
