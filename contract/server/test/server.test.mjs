import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { CONTROL_HEADERS, createReferenceServer, originAllowed, TEST_KEYS } from "../server.mjs";
import { fingerprintOf, javascriptModule, normalizeFunction } from "../grouping.mjs";

const reference = createReferenceServer();
let base;

before(async () => {
  base = await reference.listen();
});
after(() => reference.close());
beforeEach(() => fetch(`${base}/__control/reset`, { method: "POST", headers: CONTROL_HEADERS }));

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function event(overrides = {}) {
  return {
    timestamp: "2026-12-16T10:00:00.000Z",
    level: "error",
    platform: "php",
    message: { formatted: "Hello" },
    ...overrides,
  };
}

function batch(items, overrides = {}) {
  return {
    sent_at: "2026-12-16T10:00:00.250Z",
    sdk: { name: "mothtrap.test", version: "0.1.0" },
    items,
    ...overrides,
  };
}

function post(body, { key = TEST_KEYS.server, headers = {}, query = "", raw } = {}) {
  return fetch(`${base}/api/ingest/v1/batch${query}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
      ...headers,
    },
    body: raw ?? JSON.stringify(body),
  });
}

async function control(path, body) {
  const response = await fetch(`${base}/__control/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: CONTROL_HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.json();
}

describe("success", () => {
  test("a valid batch gets 202 with one result for each item", async () => {
    const response = await post(
      batch([
        { type: "event", id: uuid(1), data: event() },
        { type: "event", id: uuid(2), data: event({ message: { formatted: "Two" } }) },
      ]),
    );
    assert.equal(response.status, 202);
    const body = await response.json();
    assert.equal(body.protocol, "1.2");
    assert.equal(body.project_id, 1);
    assert.equal(body.accepted, 2);
    assert.deepEqual(
      body.items.map((item) => [item.id, item.status]),
      [
        [uuid(1), "accepted"],
        [uuid(2), "accepted"],
      ],
    );
    assert.equal(response.headers.get("mothtrap-protocol"), "1.2");
    assert.equal(response.headers.get("rustybar-protocol"), "1.2");
    assert.equal(response.headers.get("ratelimit-limit"), "1000");
    assert.equal(response.headers.get("ratelimit-remaining"), "998");
    assert.equal(response.headers.get("ratelimit-reset"), "0");
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.match(response.headers.get("access-control-expose-headers"), /retry-after/);
  });

  test("the trailing slash works", async () => {
    const response = await fetch(`${base}/api/ingest/v1/batch/`, {
      method: "POST",
      headers: { authorization: `Bearer ${TEST_KEYS.server}`, "content-type": "application/json" },
      body: JSON.stringify(batch([{ type: "event", id: uuid(1), data: event() }])),
    });
    assert.equal(response.status, 202);
  });

  test("a gzip body decodes", async () => {
    const raw = zlib.gzipSync(JSON.stringify(batch([{ type: "event", id: uuid(1), data: event() }])));
    const response = await post(null, { raw, headers: { "content-encoding": "gzip" } });
    assert.equal(response.status, 202);
  });

  test("a browser key in the query with text/plain works", async () => {
    const response = await fetch(
      `${base}/api/ingest/v1/batch?key=${TEST_KEYS.browser}&protocol=1.0`,
      {
        method: "POST",
        headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://shop.example" },
        body: JSON.stringify(batch([{ type: "event", id: uuid(1), data: event() }])),
      },
    );
    assert.equal(response.status, 202);
  });

  test("a duplicate id is accepted again and stored one time", async () => {
    const body = batch([{ type: "event", id: uuid(1), data: event() }]);
    await post(body);
    const second = await post(body);
    assert.equal(second.status, 202);
    const events = await control("events");
    assert.equal(events.length, 1);
    assert.equal(events[0].duplicates, 1);
  });

  test("an item with no id gets a random id", async () => {
    const response = await post(batch([{ type: "event", data: event() }]), {});
    // The strict mode needs an id. The lenient mode fills one, as the server does.
    assert.equal(response.status, 422);
    assert.equal((await response.json()).items[0].error.code, "invalid_item");
    await control("config", { strict: false });
    const lenient = await post({ sdk: { name: "curl", version: "1" }, items: [{ type: "event", data: { level: "error", message: { formatted: "Hi" } } }] });
    assert.equal(lenient.status, 202);
    const result = await lenient.json();
    assert.match(result.items[0].id, /^[0-9a-f-]{36}$/);
  });
});

describe("the preflight", () => {
  test("OPTIONS gets 204 with the CORS headers", async () => {
    const response = await fetch(`${base}/api/ingest/v1/batch`, { method: "OPTIONS" });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-methods"), "POST, OPTIONS");
    assert.equal(
      response.headers.get("access-control-allow-headers"),
      "authorization, content-type, content-encoding, mothtrap-protocol, rustybar-protocol",
    );
    assert.equal(response.headers.get("access-control-max-age"), "3600");
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
  });
});

describe("allowed origins", () => {
  const list = ["https://allowed.example", "https://*.allowed.example", "http://localhost:5173"];
  const send = (origin, { key = TEST_KEYS.originBrowser } = {}) =>
    post(batch([{ type: "event", id: uuid(1), data: event() }]), {
      key: null,
      query: `?key=${key}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8", ...(origin ? { origin } : {}) },
    });
  const preflight = (origin) =>
    fetch(`${base}/api/ingest/v1/batch?key=${TEST_KEYS.originBrowser}`, { method: "OPTIONS", headers: { origin } });

  test("the match rules", () => {
    assert.equal(originAllowed("https://allowed.example", list), true);
    assert.equal(originAllowed("HTTPS://Allowed.Example", list), true);
    assert.equal(originAllowed("https://allowed.example:443", list), true);
    assert.equal(originAllowed("https://shop.allowed.example", list), true);
    assert.equal(originAllowed("http://localhost:5173", list), true);
    assert.equal(originAllowed("https://a.b.allowed.example", list), false);
    assert.equal(originAllowed("https://allowed.example:8443", list), false);
    assert.equal(originAllowed("http://allowed.example", list), false);
    assert.equal(originAllowed("https://notallowed.example", list), false);
    assert.equal(originAllowed("http://localhost", list), false);
    assert.equal(originAllowed("null", list), false);
  });

  test("an allowed origin gets 202 and its own origin in the CORS header", async () => {
    const response = await send("https://shop.allowed.example");
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://shop.allowed.example");
    assert.equal(response.headers.get("vary"), "Origin");
  });

  test("another origin and a missing Origin get 403 origin_not_allowed with the * CORS header", async () => {
    for (const origin of ["https://other.example", null]) {
      const response = await send(origin);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, "origin_not_allowed");
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
    }
    assert.equal((await control("events")).length, 0);
  });

  test("a browser key with no list accepts each origin", async () => {
    const response = await send("https://other.example", { key: TEST_KEYS.browser });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
  });

  test("the preflight with the key in the query echoes only an allowed origin", async () => {
    const allowed = await preflight("https://allowed.example");
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://allowed.example");
    assert.equal(allowed.headers.get("vary"), "Origin");

    const refused = await preflight("https://other.example");
    assert.equal(refused.status, 403);
    assert.equal(refused.headers.get("access-control-allow-origin"), null);
    assert.equal((await refused.json()).error.code, "origin_not_allowed");
  });
});

describe("errors", () => {
  const cases = [
    ["unknown version", { path: "/api/ingest/v2/batch" }, 404, "unknown_version"],
    ["wrong method", { method: "PUT" }, 405, "method_not_allowed"],
    ["missing key", { key: null }, 401, "missing_key"],
    ["malformed key", { key: "mts_nothex" }, 401, "malformed_key"],
    ["a key with an unknown prefix", { key: "xxs_ffffffffffffffffffffffffffffffff" }, 401, "malformed_key"],
    ["unknown key", { key: "mts_ffffffffffffffffffffffffffffffff" }, 403, "invalid_key"],
    ["unknown key with the old prefix", { key: "rbs_ffffffffffffffffffffffffffffffff" }, 403, "invalid_key"],
    ["disabled key", { key: TEST_KEYS.disabledServer }, 403, "key_disabled"],
    ["server key in the query", { key: null, query: `?key=${TEST_KEYS.server}` }, 403, "key_in_query"],
    ["server key from a browser", { headers: { origin: "https://shop.example" } }, 403, "server_key_in_browser"],
    ["wrong media type", { headers: { "content-type": "application/xml" } }, 415, "unsupported_media_type"],
    ["unknown encoding", { headers: { "content-encoding": "compress" } }, 415, "unsupported_encoding"],
    ["a gzip header on a plain body", { headers: { "content-encoding": "gzip" } }, 415, "unsupported_encoding"],
    ["not JSON", { raw: "{nope" }, 400, "invalid_json"],
    ["no items", { body: { sdk: { name: "mothtrap.x", version: "1" }, sent_at: "2026-12-16T10:00:00Z" } }, 400, "invalid_batch"],
    ["an item with no data", { body: batch([{ type: "event", id: uuid(1) }]) }, 400, "invalid_batch"],
    ["no sdk in strict mode", { body: { sent_at: "2026-12-16T10:00:00Z", items: [{ type: "event", id: uuid(1), data: event() }] } }, 400, "invalid_batch"],
  ];

  for (const [name, options, status, code] of cases) {
    test(`${name} gets ${status} ${code}`, async () => {
      const body = options.body ?? batch([{ type: "event", id: uuid(1), data: event() }]);
      const response = await fetch(`${base}${options.path ?? "/api/ingest/v1/batch"}${options.query ?? ""}`, {
        method: options.method ?? "POST",
        headers: {
          "content-type": "application/json",
          ...(options.key === null ? {} : { authorization: `Bearer ${options.key ?? TEST_KEYS.server}` }),
          ...options.headers,
        },
        body: options.raw ?? JSON.stringify(body),
      });
      assert.equal(response.status, status);
      const json = await response.json();
      assert.equal(json.error.code, code);
      assert.ok(json.error.message.length > 0);
      assert.match(json.error.docs, new RegExp(`#${code}$`));
    });
  }

  test("more than 100 items gets 400 too_many_items", async () => {
    const items = Array.from({ length: 101 }, (_, n) => ({ type: "event", id: uuid(n), data: event() }));
    const response = await post(batch(items));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "too_many_items");
  });

  test("a body over the limit gets 413 body_too_large", async () => {
    await control("config", { maxBodyBytes: 1024 });
    const big = event({ extra: { text: "x".repeat(2000) } });
    const response = await post(batch([{ type: "event", id: uuid(1), data: big }]));
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error.code, "body_too_large");
  });

  test("a decoded body over the limit gets 413 body_too_large", async () => {
    await control("config", { maxBodyBytes: 1024 });
    const big = event({ extra: { text: "x".repeat(5000) } });
    const raw = zlib.gzipSync(JSON.stringify(batch([{ type: "event", id: uuid(1), data: big }])));
    assert.ok(raw.length < 1024);
    const response = await post(null, { raw, headers: { "content-encoding": "gzip" } });
    assert.equal(response.status, 413);
  });

  test("too many failures from one address gets 429", async () => {
    await control("config", { failureLimit: 2 });
    await post(batch([]), { key: "mts_ffffffffffffffffffffffffffffffff" });
    await post(batch([]), { key: "mts_ffffffffffffffffffffffffffffffff" });
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, "too_many_failures");
    assert.equal(response.headers.get("retry-after"), "60");
  });

  test("a full spool gets 429 spool_full", async () => {
    await control("config", { spoolFull: true });
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "30");
    assert.equal(response.headers.get("mothtrap-rate-limits"), "30::project:spool_full");
    assert.equal(response.headers.get("rustybar-rate-limits"), "30::project:spool_full");
  });
});

describe("item results", () => {
  test("bad items get rejected and good items stay accepted", async () => {
    const response = await post(
      batch([
        { type: "event", id: uuid(1), data: event() },
        { type: "check_in", id: uuid(2), data: { monitor: "x" } },
        { type: "event", id: uuid(3), data: { level: "error" } },
      ]),
    );
    assert.equal(response.status, 202);
    const body = await response.json();
    assert.equal(body.accepted, 1);
    assert.equal(body.rejected, 2);
    assert.equal(body.items[1].error.code, "unsupported_item_type");
    assert.equal(body.items[1].error.path, "/items/1/type");
    assert.equal(body.items[2].error.code, "invalid_item");
    assert.match(body.items[2].error.message, /schema/);
    assert.equal(response.headers.get("mothtrap-rate-limits"), "86400:check_in:server:unsupported");
    assert.equal(response.headers.get("rustybar-rate-limits"), "86400:check_in:server:unsupported");
  });

  test("a batch with no accepted item gets 422 no_item_accepted", async () => {
    const response = await post(batch([{ type: "check_in", id: uuid(1), data: {} }]));
    assert.equal(response.status, 422);
    const body = await response.json();
    assert.equal(body.error.code, "no_item_accepted");
    assert.equal(body.items[0].status, "rejected");
    assert.equal(response.headers.get("mothtrap-protocol"), "1.2");
    assert.equal(response.headers.get("rustybar-protocol"), "1.2");
  });

  test("a browser key cannot send a deploy", async () => {
    await control("config", { supportedTypes: ["event", "deploy"] });
    const response = await post(batch([{ type: "deploy", id: uuid(1), data: { release: "1" } }]), {
      key: TEST_KEYS.browser,
    });
    assert.equal(response.status, 422);
    assert.equal((await response.json()).items[0].error.code, "item_type_not_allowed");
  });

  test("an item over 1 MiB gets item_too_large", async () => {
    const response = await post(
      batch([{ type: "event", id: uuid(1), data: event({ extra: { text: "x".repeat(1024 * 1024) } }) }]),
    );
    assert.equal(response.status, 422);
    assert.equal((await response.json()).items[0].error.code, "item_too_large");
  });

  test("an id that is not a UUID gets invalid_item", async () => {
    const response = await post(batch([{ type: "event", id: "ABC", data: event() }]));
    assert.equal(response.status, 422);
    assert.equal((await response.json()).items[0].error.code, "invalid_item");
  });
});

describe("deploy items (protocol 1.2)", () => {
  const deploy = (overrides = {}) => ({ release: "shop@1.0.0", environment: "production", ...overrides });

  test("a server key sends a deploy, and the server keeps it apart from the events", async () => {
    const response = await post(
      batch([{ type: "deploy", id: uuid(1), data: deploy({ commit: { sha: "a1b2c3d", repository: "acme/shop" } }) }]),
    );
    assert.equal(response.status, 202);
    assert.equal((await response.json()).items[0].status, "accepted");
    const deploys = await control("deploys");
    assert.equal(deploys.length, 1);
    assert.equal(deploys[0].data.commit.sha, "a1b2c3d");
    assert.equal((await control("events")).length, 0);
  });

  test("a duplicate deploy id is accepted again and stored one time", async () => {
    const body = batch([{ type: "deploy", id: uuid(1), data: deploy() }]);
    await post(body);
    const second = await post(body);
    assert.equal(second.status, 202);
    const deploys = await control("deploys");
    assert.equal(deploys.length, 1);
    assert.equal(deploys[0].duplicates, 1);
  });

  test("a deploy that does not match the schema gets invalid_item", async () => {
    const response = await post(batch([{ type: "deploy", id: uuid(1), data: deploy({ commit: { sha: "HEAD" } }) }]));
    assert.equal(response.status, 422);
    const item = (await response.json()).items[0];
    assert.equal(item.error.code, "invalid_item");
    assert.equal(item.error.path, "/items/0/data/commit/sha");
  });

  test("a server that acts as protocol 1.1 refuses a deploy with unsupported_item_type", async () => {
    await control("config", { supportedTypes: ["event"], protocolVersion: "1.1" });
    const response = await post(batch([{ type: "deploy", id: uuid(1), data: deploy() }]));
    assert.equal(response.status, 422);
    assert.equal((await response.json()).items[0].error.code, "unsupported_item_type");
    assert.equal(response.headers.get("mothtrap-protocol"), "1.1");
    assert.equal(response.headers.get("mothtrap-rate-limits"), "86400:deploy:server:unsupported");
  });
});

describe("the names of protocol 1.0", () => {
  test("a server key and a browser key with the old prefixes get 202", async () => {
    const server = await post(batch([{ type: "event", id: uuid(1), data: event() }]), { key: TEST_KEYS.legacyServer });
    assert.equal(server.status, 202);
    const browser = await post(batch([{ type: "event", id: uuid(2), data: event() }]), {
      key: null,
      query: `?key=${TEST_KEYS.legacyBrowser}&protocol=1.0`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://shop.example" },
    });
    assert.equal(browser.status, 202);
    assert.equal((await control("events")).length, 2);
  });

  test("a server key with the old prefix in the query gets key_in_query", async () => {
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }]), {
      key: null,
      query: `?key=${TEST_KEYS.legacyServer}`,
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "key_in_query");
  });

  test("a request with Rustybar-Protocol and the old SDK name gets 202 with both header names", async () => {
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }], { sdk: { name: "rustybar.php", version: "0.1.0" } }), {
      headers: { "rustybar-protocol": "1.0" },
    });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("mothtrap-protocol"), "1.2");
    assert.equal(response.headers.get("rustybar-protocol"), "1.2");
    assert.match(response.headers.get("access-control-expose-headers"), /mothtrap-protocol.*rustybar-protocol/);
  });

  test("headerNames rustybar and protocolVersion 1.0 act as a server older than v0.5.0", async () => {
    await control("config", { headerNames: ["rustybar"], protocolVersion: "1.0", supportedTypes: [] });
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    assert.equal(response.status, 422);
    assert.equal((await response.json()).protocol, "1.0");
    assert.equal(response.headers.get("rustybar-protocol"), "1.0");
    assert.equal(response.headers.get("rustybar-rate-limits"), "86400:event:server:unsupported");
    assert.equal(response.headers.get("mothtrap-protocol"), null);
    assert.equal(response.headers.get("mothtrap-rate-limits"), null);
    assert.doesNotMatch(response.headers.get("access-control-expose-headers"), /mothtrap/);
    const preflight = await fetch(`${base}/api/ingest/v1/batch`, { method: "OPTIONS" });
    assert.equal(preflight.headers.get("access-control-allow-headers"), "authorization, content-type, content-encoding, rustybar-protocol");
  });

  test("the control API accepts the old header rustybar-control", async () => {
    const response = await fetch(`${base}/__control/requests`, { headers: { "rustybar-control": "1" } });
    assert.equal(response.status, 200);
  });
});

describe("rate limits", () => {
  test("a batch larger than the bucket gets a partial take", async () => {
    await control("config", { rateLimitPerMinute: 2 });
    const items = [1, 2, 3].map((n) => ({ type: "event", id: uuid(n), data: event() }));
    const response = await post(batch(items));
    assert.equal(response.status, 202);
    const body = await response.json();
    assert.deepEqual(
      body.items.map((item) => item.status),
      ["accepted", "accepted", "rejected"],
    );
    assert.equal(body.items[2].error.code, "rate_limited");
    assert.equal(response.headers.get("ratelimit-remaining"), "0");
  });

  test("a batch with no token gets 429 with Retry-After", async () => {
    await control("config", { rateLimitPerMinute: 2 });
    await post(batch([1, 2].map((n) => ({ type: "event", id: uuid(n), data: event() }))));
    const response = await post(batch([{ type: "event", id: uuid(3), data: event() }]));
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, "rate_limited");
    const wait = Number(response.headers.get("retry-after"));
    assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 30);
    assert.equal(response.headers.get("mothtrap-rate-limits"), `${wait}::key:rate_limited`);
    assert.equal(response.headers.get("rustybar-rate-limits"), `${wait}::key:rate_limited`);
    assert.equal(response.headers.get("ratelimit-limit"), "2");
  });
});

describe("faults", () => {
  test("an injected status answers one time", async () => {
    await control("faults", [{ status: 503, code: "cannot_store", retryAfter: 2 }]);
    const first = await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    assert.equal(first.status, 503);
    assert.equal(first.headers.get("retry-after"), "2");
    const second = await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    assert.equal(second.status, 202);
  });

  test("a dropped answer keeps the items", async () => {
    await control("faults", [{ dropResponse: true }]);
    await assert.rejects(post(batch([{ type: "event", id: uuid(1), data: event() }])));
    assert.equal((await control("events")).length, 1);
  });

  test("an HTML answer has the HTML content type", async () => {
    await control("faults", [{ html: true }]);
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
  });
});

describe("the control API", () => {
  test("it records each request", async () => {
    await post(batch([{ type: "event", id: uuid(1), data: event() }]));
    const requests = await control("requests");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].status, 202);
    assert.equal(requests[0].key_source, "header");
    assert.equal(requests[0].batch.items[0].id, uuid(1));
  });

  test("it groups equal events into one issue", async () => {
    const data = event({ exceptions: [{ type: "RuntimeException", message: "x", frames: [{ function: "a", file: "app/A.php", line: 1 }] }] });
    for (const n of [1, 2, 3]) await post(batch([{ type: "event", id: uuid(n), data }]));
    const issues = await control("issues");
    assert.equal(issues.length, 1);
    assert.equal(issues[0].times_seen, 3);
    assert.equal(issues[0].title, "RuntimeException: x");
  });
});

/** A raw request, so that a test can set the Host header. */
function rawRequest(path, { method = "GET", headers = {} } = {}) {
  const url = new URL(path, base);
  return new Promise((resolve, reject) => {
    const request = http.request(url, { method, headers }, (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    request.on("error", reject);
    request.end();
  });
}

describe("the control API is for local test tools only (J11)", () => {
  test("a request without the control header gets 403 and no CORS header", async () => {
    const response = await fetch(`${base}/__control/requests`);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal((await response.json()).error.code, "control_header_required");
    const reset = await fetch(`${base}/__control/reset`, { method: "POST" });
    assert.equal(reset.status, 403);
  });

  test("a request with the control header gets no CORS header", async () => {
    const response = await fetch(`${base}/__control/requests`, { headers: CONTROL_HEADERS });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  });

  test("a preflight to the control API gets no CORS header", async () => {
    const response = await fetch(`${base}/__control/config`, {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "mothtrap-control",
      },
    });
    assert.notEqual(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("access-control-allow-headers"), null);
  });

  test("a Host that is not a loopback name gets 403 (DNS rebinding)", async () => {
    const response = await rawRequest("/__control/requests", {
      headers: { ...CONTROL_HEADERS, host: "rebind.evil.example" },
    });
    assert.equal(response.status, 403);
    const local = await rawRequest("/__control/requests", {
      headers: { ...CONTROL_HEADERS, host: `localhost:${new URL(base).port}` },
    });
    assert.equal(local.status, 200);
  });

  test("a refused key does not make the server read the body", async () => {
    const response = await post(batch([{ type: "event", id: uuid(1), data: event() }]), {
      key: "mts_99999999999999999999999999999999",
    });
    assert.equal(response.status, 403);
    const [record] = await control("requests");
    assert.equal(record.status, 403);
    assert.equal(record.raw_bytes, undefined);
  });

  test("the server keeps the newest maxRequests records", async () => {
    await control("config", { maxRequests: 3 });
    for (const n of [1, 2, 3, 4, 5]) await fetch(`${base}/nothing/${n}`);
    const requests = await control("requests");
    assert.deepEqual(
      requests.map((request) => request.path),
      ["/nothing/3", "/nothing/4", "/nothing/5"],
    );
  });
});

describe("the CLI (J11)", () => {
  const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url));
  const start = (args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [cli, "--port", "0", ...args]);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
        if (stdout.includes("\n")) child.kill("SIGTERM");
      });
      child.stderr.on("data", (chunk) => (stderr += chunk));
      child.on("exit", (code) => resolve({ code, stdout, stderr }));
    });

  test("it refuses a host that is not loopback", async () => {
    const result = await start(["--host", "0.0.0.0"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--allow-remote/);
    assert.equal(result.stdout, "");
  });

  test("--allow-remote accepts a host that is not loopback", async () => {
    const result = await start(["--host", "0.0.0.0", "--allow-remote"]);
    assert.match(result.stdout, /"url":"http:\/\/0\.0\.0\.0:\d+"/);
  });
});

describe("the grouping model", () => {
  test("the JavaScript module rule removes the content hash", () => {
    assert.equal(
      javascriptModule("https://shop.example.com/build/assets/app-3f9c2a1b.js?v=1"),
      "build/assets/app.js",
    );
  });

  test("PHP 8.4 closure names read as {closure}", () => {
    assert.equal(
      normalizeFunction("{closure:{closure:/srv/app/routes/web.php:13}:21}"),
      "{closure}",
    );
    assert.equal(
      normalizeFunction("Illuminate\\Pipeline\\Pipeline::{closure:Illuminate\\Pipeline\\Pipeline::carry():194}"),
      "Illuminate\\Pipeline\\Pipeline::{closure}",
    );
  });

  test("a custom fingerprint replaces the default", () => {
    const a = event({ fingerprint: ["checkout"], message: { formatted: "A" } });
    const b = event({ fingerprint: ["checkout"], message: { formatted: "B" } });
    assert.equal(fingerprintOf(a), fingerprintOf(b));
  });
});

describe("faults and state", () => {
  test("a faulted request keeps its batch in the record", async () => {
    await control("faults", [{ status: 503, code: "cannot_store" }]);
    await post(batch([{ type: "event", id: uuid(7), data: event() }]));
    const [request] = await control("requests");
    assert.equal(request.batch.items[0].id, uuid(7));
  });

  test("a delayed request does not store into the state after a reset", async () => {
    await control("faults", [{ delayMs: 300 }]);
    const pending = post(batch([{ type: "event", id: uuid(8), data: event() }])).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await control("reset", {});
    await pending;
    assert.equal((await control("events")).length, 0);
  });
});
