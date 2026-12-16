import assert from "node:assert/strict";

const ALLOW = [
  "accept",
  "accept-language",
  "content-type",
  "content-length",
  "host",
  "origin",
  "referer",
  "user-agent",
  "x-request-id",
  "x-forwarded-for",
];

export default {
  name: "request_allow_list",
  description:
    "A request with Authorization, Cookie and a custom header makes an event with only the allow-listed headers. The default body policy sends no body.",
  check(ctx) {
    const event = ctx.onlyEvent();
    const request = event.request;
    assert.ok(request, "the event has request data");
    for (const name of Object.keys(request.headers ?? {})) {
      assert.ok(ALLOW.includes(name.toLowerCase()), `the header ${name} is not in the allow list`);
    }
    assert.ok(Object.keys(request.headers ?? {}).length > 0, "the allow-listed headers are there");
    assert.equal(request.body, undefined);
    assert.equal(request.body_omitted, "policy");
    assert.equal(request.cookies, undefined);
    assert.doesNotMatch(request.url, /[?#]/, "the URL has no query string");
  },
};
