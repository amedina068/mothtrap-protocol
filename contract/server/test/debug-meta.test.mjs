// The debug ids of protocol 1.4 (PROTOCOL.md, section 10, "debug_meta"): the
// schema, and the scenario that each SDK runs.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import scenario from "../../scenarios/debug_ids.mjs";
import { validateBatch } from "../server.mjs";

const url = "https://shop.example.com/build/assets/app.js";
const image = { type: "sourcemap", code_file: url, debug_id: "85314830-023f-4cf1-a267-535f4e37bb17" };
const other = { ...image, code_file: "https://shop.example.com/build/assets/other.js", debug_id: "95314830-023f-4cf1-a267-535f4e37bb17" };

const event = (images) => ({
  timestamp: "2026-12-26T10:00:00.000Z",
  level: "error",
  platform: "javascript",
  exceptions: [{ type: "Error", message: "debug", frames: [{ abs_path: url, line: 1, column: 2 }] }],
  debug_meta: { images },
});

const errors = (images) =>
  validateBatch({
    sent_at: "2026-12-26T10:00:00.250Z",
    sdk: { name: "mothtrap.test", version: "0.1.0" },
    items: [{ type: "event", id: "00000000-0000-4000-8000-000000000001", data: event(images) }],
  }).map((error) => error.instancePath.replace("/items/0/data/debug_meta/", ""));

const check = (images) =>
  scenario.check({
    onlyEvent: () => event(images),
    schemaErrors: () => errors(images),
    output: { expect: { debug_ids: [{ file: "/build/assets/app.js", debug_id: image.debug_id }] } },
  });

describe("debug_meta (protocol 1.4)", () => {
  test("an image with a URL and a lowercase UUID is valid", () => {
    assert.deepEqual(errors([image]), []);
    assert.deepEqual(errors(Array(100).fill(image)), []);
  });

  test("the schema refuses a bad image and more than 100 images", () => {
    assert.deepEqual(errors([{ ...image, debug_id: image.debug_id.toUpperCase() }]), ["images/0/debug_id"]);
    assert.deepEqual(errors([{ ...image, code_file: `${url}${"x".repeat(1024)}` }]), ["images/0/code_file"]);
    assert.deepEqual(errors([{ ...image, type: "wasm" }]), ["images/0/type"]);
    assert.deepEqual(errors(Array(101).fill(image)), ["images"]);
  });

  test("the scenario passes only with the ids of the files in the stack", () => {
    check([image]);
    assert.throws(() => check([]), /the ids of the files in the stack/);
    assert.throws(() => check([image, other]), /the ids of the files in the stack/);
    assert.throws(() => check([{ ...image, code_file: `${url}?v=1` }]), /is the abs_path of a frame/);
  });
});
