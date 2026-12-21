// The recording proxy of the real-server backend, in front of the reference
// server as a stand-in for a real server.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { gzipSync } from "node:zlib";
import { createReferenceServer, TEST_KEYS } from "../../server/server.mjs";
import { acceptedDeploys, acceptedEvents, protocolSkip, RealServerBackend, serverProtocol } from "../backends.mjs";
import { createRecordingProxy, redactKey } from "../proxy.mjs";

const upstream = createReferenceServer();
let proxy;
let base;

before(async () => {
  const url = await upstream.listen();
  proxy = createRecordingProxy({ upstream: url });
  base = await proxy.listen();
});
after(async () => {
  await proxy.close();
  await upstream.close();
});
beforeEach(() => proxy.reset());

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function batch(ids) {
  return JSON.stringify({
    sent_at: new Date().toISOString(),
    sdk: { name: "mothtrap.test", version: "0.1.0" },
    items: ids.map((value) => ({
      type: "event",
      id: value,
      data: { timestamp: new Date().toISOString(), level: "error", platform: "other", message: { formatted: "Hi" } },
    })),
  });
}

function post(body, { headers = {}, query = "" } = {}) {
  return fetch(`${base}/api/ingest/v1/batch${query}`, {
    method: "POST",
    headers: { authorization: `Bearer ${TEST_KEYS.server}`, "content-type": "application/json", ...headers },
    body,
  });
}

test("forwards a batch and records the request and the answer", async () => {
  const response = await post(gzipSync(batch([id(1)])), { headers: { "content-encoding": "gzip" } });
  assert.equal(response.status, 202);
  assert.equal((await response.json()).accepted, 1);
  const [record] = proxy.requests;
  assert.equal(record.status, 202);
  assert.equal(record.batch.items[0].id, id(1));
  assert.ok(record.decoded_bytes > record.raw_bytes);
  assert.equal(record.response.items[0].status, "accepted");
  assert.equal(record.response_headers["mothtrap-protocol"], "1.3");
  assert.equal(record.response_headers["rustybar-protocol"], "1.3");
  assert.equal(record.key_source, "header");
});

test("the records hold no key", async () => {
  await post(batch([id(2)]));
  await fetch(`${base}/api/ingest/v1/batch?key=${TEST_KEYS.browser}`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: batch([id(3)]),
  });
  const text = JSON.stringify(proxy.requests);
  assert.ok(!text.includes(TEST_KEYS.server));
  assert.ok(!text.includes(TEST_KEYS.browser));
  assert.equal(proxy.requests[0].headers.authorization, "Bearer mts_[redacted]");
  assert.equal(proxy.requests[1].query.key, "mtp_[redacted]");
  assert.equal(proxy.requests[1].key_source, "query");
  assert.equal(redactKey(TEST_KEYS.legacyServer), "rbs_[redacted]");
  assert.equal(redactKey(TEST_KEYS.legacyBrowser), "rbp_[redacted]");
  assert.equal(redactKey("not-a-key"), "[redacted]");
});

test("a status fault answers with no call to the server", async () => {
  proxy.addFaults([{ status: 503, code: "cannot_store", retryAfter: 2 }]);
  const first = await post(batch([id(4)]));
  assert.equal(first.status, 503);
  assert.equal(first.headers.get("retry-after"), "2");
  const second = await post(batch([id(4)]));
  assert.equal(second.status, 202);
  assert.deepEqual(
    proxy.requests.map((record) => record.status),
    [503, 202],
  );
  assert.equal(upstream.state.events.get(id(4)).duplicates, 0, "the server got the batch one time");
});

test("a dropResponse fault forwards the batch and closes the connection", async () => {
  proxy.addFaults([{ dropResponse: true }]);
  await assert.rejects(post(batch([id(5)])));
  assert.equal(upstream.state.events.has(id(5)), true);
  assert.equal(proxy.requests[0].dropped_response, true);
  assert.equal(proxy.requests[0].response.items[0].status, "accepted");
});

test("an html fault answers 200 with a page", async () => {
  proxy.addFaults([{ html: true }]);
  const response = await post(batch([id(6)]));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
});

test("the records have the schema errors of the batch", async () => {
  await post(JSON.stringify({ sdk: { name: "x" }, items: [{ type: "event", id: id(7), data: { level: "loud" } }] }));
  assert.ok(proxy.requests[0].schema_errors.length > 0);
});

test("acceptedEvents counts a duplicate id one time", () => {
  const record = (ids, statuses) => ({
    method: "POST",
    at: "2026-12-17T10:00:00.000Z",
    batch: { sdk: { name: "x" }, items: ids.map((value) => ({ type: "event", id: value, data: { n: value } })) },
    response: { project_id: 3, items: ids.map((value, n) => ({ id: value, status: statuses[n] })) },
  });
  const events = acceptedEvents([
    record([id(8), id(9)], ["accepted", "rejected"]),
    record([id(8)], ["accepted"]),
  ]);
  assert.equal(events.length, 1);
  assert.equal(events[0].id, id(8));
  assert.equal(events[0].duplicates, 1);
  assert.equal(events[0].project_id, 3);
});

test("the real-server backend skips a scenario that changes the server config", () => {
  const backend = new RealServerBackend({
    url: "http://127.0.0.1:1",
    serverKey: TEST_KEYS.server,
    browserKey: TEST_KEYS.browser,
    apiToken: "rbt_contract_token_value",
  });
  assert.match(backend.skipReason({ server: { rateLimitPerMinute: 2 } }), /control API/);
  assert.match(backend.skipReason({ needs: ["disabled_keys"] }), /disabled keys/);
  assert.equal(backend.skipReason({ faults: [{ dropResponse: true }] }), null);
  assert.equal(
    backend.redact(`token rbt_contract_token_value and key ${TEST_KEYS.server}`),
    "token [redacted] and key [redacted]",
  );
});

test("acceptedDeploys keeps the accepted deploy items, one for each id", () => {
  const record = (items, statuses) => ({
    method: "POST",
    at: "2026-12-17T10:00:00.000Z",
    batch: { sdk: { name: "x" }, items },
    response: { project_id: 4, items: items.map((item, n) => ({ id: item.id, status: statuses[n] })) },
  });
  const deploy = { type: "deploy", id: id(10), data: { release: "r1", environment: "production" } };
  const event = { type: "event", id: id(11), data: {} };
  const deploys = acceptedDeploys([
    record([event, deploy], ["accepted", "accepted"]),
    record([deploy], ["accepted"]),
    record([{ ...deploy, id: id(12) }], ["rejected"]),
  ]);
  assert.equal(deploys.length, 1);
  assert.equal(deploys[0].id, id(10));
  assert.equal(deploys[0].data.release, "r1");
  assert.equal(deploys[0].duplicates, 1);
  assert.equal(deploys[0].project_id, 4);
});

test("a scenario of a newer protocol is skipped on an older server", () => {
  assert.equal(protocolSkip({}, "1.1"), null);
  assert.equal(protocolSkip({ protocol: "1.2" }, "1.2"), null);
  assert.equal(protocolSkip({ protocol: "1.2" }, "1.10"), null);
  assert.match(protocolSkip({ protocol: "1.2" }, "1.1"), /protocol 1\.1\. The scenario needs protocol 1\.2/);
  assert.match(protocolSkip({ protocol: "1.2" }, null), /does not send its protocol version/);
  assert.match(protocolSkip({ protocol: "1.3" }, "1.2"), /protocol 1\.2\. The scenario needs protocol 1\.3/);
});

test("serverProtocol reads the protocol version of the server, also from an old server", async () => {
  assert.equal(await serverProtocol(base), "1.3");
  const old = createReferenceServer();
  const url = await old.listen();
  try {
    await fetch(`${url}/__control/config`, {
      method: "POST",
      headers: { "mothtrap-control": "1" },
      body: JSON.stringify({ headerNames: ["rustybar"], protocolVersion: "1.0" }),
    });
    assert.equal(await serverProtocol(url), "1.0");
  } finally {
    await old.close();
  }
});
