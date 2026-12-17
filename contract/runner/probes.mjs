// Helpers for the server scenarios. Each probe of the reference-client driver
// sends the header x-contract-probe with its name.
import assert from "node:assert/strict";

/** The one record of the probe with this name. */
export function probe(ctx, name) {
  const found = ctx.requests.filter((request) => request.headers["x-contract-probe"] === name);
  assert.equal(found.length, 1, `expected 1 request of the probe ${name}, got ${found.length}`);
  return found[0];
}

/** A header of the answer. The records have lowercase header names. */
export function header(record, name) {
  const value = record.response_headers?.[name];
  return Array.isArray(value) ? value.join(", ") : value;
}

/** The values of a comma-separated header, lowercase, as a sorted list. */
export function headerList(record, name) {
  return [
    ...new Set(
      String(header(record, name) ?? "")
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].sort();
}

/** The answer is an error answer of PROTOCOL.md, section 6. */
export function assertError(record, status, code) {
  const name = record.headers["x-contract-probe"];
  assert.equal(record.status, status, `${name}: the status is ${record.status}, expected ${status}`);
  const error = record.response?.error;
  assert.ok(error, `${name}: the answer has no error object: ${JSON.stringify(record.response)?.slice(0, 200)}`);
  assert.equal(error.code, code, `${name}: the error code`);
  assert.ok(typeof error.message === "string" && error.message.length > 0, `${name}: the error has a message`);
  assert.ok(typeof error.docs === "string" && error.docs.length > 0, `${name}: the error has a docs URL`);
}

/** The rate-limit headers of section 7, on a 202, 422 or 429 answer. */
export function assertRateLimitHeaders(record) {
  const name = record.headers["x-contract-probe"];
  for (const field of ["ratelimit-limit", "ratelimit-remaining", "ratelimit-reset"]) {
    assert.match(String(header(record, field)), /^\d+$/, `${name}: ${field} is a whole number`);
  }
  assert.equal(header(record, "rustybar-protocol"), "1.0", `${name}: Rustybar-Protocol`);
}
