// The exception tree of protocol 1.3 (PROTOCOL.md, section 10, "Linked
// exceptions and exception groups"): the schema fields and the rules that the
// reference server checks in code.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { CONTROL_HEADERS, createReferenceServer, exceptionTreeErrors, TEST_KEYS, validateBatch } from "../server.mjs";

const reference = createReferenceServer();
let base;
before(async () => {
  base = await reference.listen();
});
after(() => reference.close());

function batch(exceptions) {
  return {
    sent_at: "2026-12-16T10:00:00.250Z",
    sdk: { name: "mothtrap.test", version: "0.1.0" },
    items: [
      {
        type: "event",
        id: "00000000-0000-4000-8000-000000000001",
        data: { timestamp: "2026-12-16T10:00:00.000Z", level: "error", platform: "python", exceptions },
      },
    ],
  };
}

const group = () => [
  { type: "ExceptionGroup", message: "group", mechanism: { type: "excepthook", handled: false, exception_id: 0, is_exception_group: true } },
  { type: "ValueError", message: "first", mechanism: { type: "chained", source: "exceptions[0]", exception_id: 1, parent_id: 0 } },
  { type: "TypeError", message: "second", mechanism: { type: "chained", source: "exceptions[1]", exception_id: 2, parent_id: 0 } },
  { type: "OSError", message: "cause", mechanism: { type: "chained", source: "__cause__", exception_id: 3, parent_id: 0 } },
];

const paths = (errors) => errors.map((error) => error.instancePath);

describe("the exception tree (protocol 1.3)", () => {
  test("a group with members and a cause is valid", () => {
    assert.deepEqual(validateBatch(batch(group())), []);
  });

  test("a chain of protocol 1.2 with no ids is valid", () => {
    assert.deepEqual(validateBatch(batch([{ type: "LookupError", message: "outer" }, { type: "ValueError", message: "inner" }])), []);
  });

  test("the schema checks the types of the new fields", () => {
    const exceptions = group();
    exceptions[1].mechanism.parent_id = -1;
    exceptions[2].mechanism.source = "x".repeat(65);
    exceptions[0].mechanism.is_exception_group = "yes";
    const errors = paths(validateBatch(batch(exceptions)));
    assert.ok(errors.includes("/items/0/data/exceptions/1/mechanism/parent_id"), JSON.stringify(errors));
    assert.ok(errors.includes("/items/0/data/exceptions/2/mechanism/source"), JSON.stringify(errors));
    assert.ok(errors.includes("/items/0/data/exceptions/0/mechanism/is_exception_group"), JSON.stringify(errors));
  });

  test("an exception_id must be the position in the list", () => {
    const exceptions = group();
    exceptions[2].mechanism.exception_id = 7;
    assert.deepEqual(paths(exceptionTreeErrors({ exceptions })), ["/exceptions/2/mechanism/exception_id"]);
  });

  test("a parent_id must name an exception before this one", () => {
    const exceptions = group();
    exceptions[1].mechanism.parent_id = 1;
    delete exceptions[3].mechanism.parent_id;
    assert.deepEqual(paths(exceptionTreeErrors({ exceptions })), [
      "/exceptions/1/mechanism/parent_id",
      "/exceptions/3/mechanism/parent_id",
    ]);
  });

  test("the first exception has no parent_id, and each linked exception has a source", () => {
    const exceptions = group();
    exceptions[0].mechanism.parent_id = 0;
    delete exceptions[1].mechanism.source;
    assert.deepEqual(paths(exceptionTreeErrors({ exceptions })), [
      "/exceptions/0/mechanism/parent_id",
      "/exceptions/1/mechanism/source",
    ]);
  });

  test("the server refuses an event with a broken tree as invalid_item, in strict mode", async () => {
    const exceptions = group();
    exceptions[3].mechanism.parent_id = 5;
    const response = await fetch(`${base}/api/ingest/v1/batch`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TEST_KEYS.server}` },
      body: JSON.stringify(batch(exceptions)),
    });
    assert.equal(response.status, 422);
    const body = await response.json();
    assert.equal(body.items[0].error.code, "invalid_item");
    assert.equal(body.items[0].error.path, "/items/0/data/exceptions/3/mechanism/parent_id");
  });

  test("the server accepts a valid tree, and answers protocol 1.3", async () => {
    await fetch(`${base}/__control/reset`, { method: "POST", headers: CONTROL_HEADERS });
    const response = await fetch(`${base}/api/ingest/v1/batch`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TEST_KEYS.server}` },
      body: JSON.stringify(batch(group())),
    });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("mothtrap-protocol"), "1.3");
  });
});
