import assert from "node:assert/strict";

export default {
  name: "debug_ids",
  capability: "debug_ids",
  protocol: "1.4",
  description:
    "The app has two JavaScript files with a debug id, and throws from the first one. The event has the debug id of each file in its stack in debug_meta, and not the id of the second file (PROTOCOL.md, section 10, \"debug_meta\").",
  check(ctx) {
    const event = ctx.onlyEvent();
    assert.deepEqual(ctx.schemaErrors(), []);
    const expected = ctx.output.expect?.debug_ids ?? [];
    assert.ok(expected.length > 0, "the driver prints expect.debug_ids");
    const images = event.debug_meta?.images ?? [];
    assert.deepEqual(
      images.map((image) => image.debug_id).sort(),
      expected.map((file) => file.debug_id).sort(),
      "debug_meta has the ids of the files in the stack, and no other id",
    );
    const paths = new Set(
      [...(event.exceptions ?? []), event.stacktrace].flatMap((stack) => stack?.frames ?? []).map((frame) => frame.abs_path),
    );
    for (const image of images) {
      assert.equal(image.type, "sourcemap");
      assert.ok(paths.has(image.code_file), `${image.code_file} is the abs_path of a frame`);
      const { file } = expected.find((entry) => entry.debug_id === image.debug_id);
      assert.ok(image.code_file.endsWith(file), `${image.code_file} ends with ${file}`);
    }
  },
};
