import assert from "node:assert/strict";

export default {
  name: "exception_basic",
  description:
    "An unhandled exception in app code makes one event. The issue has the title and the level. The throw frame has a line and its source line. No frame has in_app, because the app set no in-app rule.",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.ok(["error", "fatal"].includes(event.level), `level is ${event.level}`);
    const [exception] = event.exceptions;
    assert.ok(exception.type, "the exception has a type");
    assert.match(exception.message, /exception_basic/);
    assert.equal(exception.mechanism?.handled, false, "mechanism.handled is false");
    assert.ok(exception.frames.length > 0, "the exception has frames");
    const top = exception.frames[0];
    assert.ok(top.line >= 1, "the throw frame has a line");
    assert.ok(top.abs_path || top.file, "the throw frame has a path");
    if (event.platform === "php") {
      assert.match(top.context?.line ?? "", /throw/, "the throw frame has its source line");
    }
    for (const frame of exception.frames) {
      assert.equal(frame.in_app, undefined, "no frame has in_app by default");
    }
    assert.equal(ctx.issues.length, 1);
    assert.match(ctx.issues[0].title, /exception_basic/);
  },
};
