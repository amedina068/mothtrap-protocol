// A client with no SDK. It builds each batch by hand, as an SDK author does
// after a first read of protocol/PROTOCOL.md.
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";

const env = process.env;
const scenario = process.argv[2];

function event(fields) {
  return {
    timestamp: new Date().toISOString(),
    level: "error",
    platform: "other",
    release: env.RUSTYBAR_RELEASE,
    environment: env.RUSTYBAR_ENVIRONMENT,
    ...fields,
  };
}

async function send(events, { gzip = false } = {}) {
  const body = JSON.stringify({
    sent_at: new Date().toISOString(),
    sdk: { name: "rustybar.contract.reference", version: "0.1.0" },
    items: events.map((data) => ({ type: "event", id: randomUUID(), data })),
  });
  const response = await fetch(`${env.RUSTYBAR_URL}/api/ingest/v1/batch`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RUSTYBAR_SERVER_KEY}`,
      "content-type": "application/json",
      "rustybar-protocol": "1.0",
      "user-agent": "rustybar.contract.reference/0.1.0",
      ...(gzip ? { "content-encoding": "gzip" } : {}),
    },
    body: gzip ? gzipSync(body) : body,
  });
  return response.status;
}

const scenarios = {
  message_template: () =>
    send([event({ message: { formatted: "Order 42 failed", template: "Order {order} failed", params: [42] } })]),
  log_levels: () =>
    send(
      ["debug", "info", "warning", "error", "critical", "fatal"].map((level) =>
        event({ level, message: { formatted: `A ${level} message` } }),
      ),
    ),
  release_environment: () => send([event({ message: { formatted: "Release check" } })]),
  batching: () => send([1, 2, 3].map((n) => event({ message: { formatted: `Item ${n}` } }))),
  gzip: () => send([event({ message: { formatted: "Large" }, extra: { text: "x".repeat(1000), more: "y".repeat(1000) } })], { gzip: true }),
  fingerprint_override: () =>
    send([
      event({ message: { formatted: "First" }, fingerprint: ["contract-group"] }),
      event({ message: { formatted: "Second" }, fingerprint: ["contract-group"] }),
    ]),
};

// The server scenarios. Each probe is one hand-made request with the header
// x-contract-probe, so that a check can find the record of each probe.
const BATCH_URL = `${env.RUSTYBAR_URL}/api/ingest/v1/batch`;

function probe(name, { url = BATCH_URL, method = "POST", headers = {}, body } = {}) {
  return fetch(url, {
    method,
    headers: { "x-contract-probe": name, "rustybar-protocol": "1.0", ...headers },
    body,
  }).then((response) => response.status);
}

const json = (value) => JSON.stringify(value);
const bearer = (key) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
const oneEvent = (name, id = randomUUID()) =>
  json({
    sent_at: new Date().toISOString(),
    sdk: { name: "rustybar.contract.reference", version: "0.1.0" },
    items: [{ type: "event", id, data: event({ message: { formatted: `Probe ${name}` } }) }],
  });
const unknownKey = () => `rbs_${randomUUID().replaceAll("-", "")}`;

Object.assign(scenarios, {
  server_errors: async () => {
    const key = env.RUSTYBAR_SERVER_KEY;
    await probe("missing_key", { headers: { "content-type": "application/json" }, body: oneEvent("missing_key") });
    await probe("malformed_key", { headers: bearer("rbs_not-a-key"), body: oneEvent("malformed_key") });
    await probe("invalid_key", { headers: bearer(unknownKey()), body: oneEvent("invalid_key") });
    await probe("key_in_query", {
      url: `${BATCH_URL}?key=${key}&protocol=1.0`,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: oneEvent("key_in_query"),
    });
    await probe("server_key_in_browser", {
      headers: { ...bearer(key), origin: "https://app.example" },
      body: oneEvent("server_key_in_browser"),
    });
    await probe("unknown_version", {
      url: `${env.RUSTYBAR_URL}/api/ingest/v2/batch`,
      headers: bearer(key),
      body: oneEvent("unknown_version"),
    });
    await probe("method_not_allowed", { method: "GET", headers: { authorization: `Bearer ${key}` } });
    await probe("unsupported_media_type", {
      headers: { ...bearer(key), "content-type": "application/xml" },
      body: "<batch/>",
    });
    await probe("unsupported_encoding", {
      headers: { ...bearer(key), "content-encoding": "snappy" },
      body: oneEvent("unsupported_encoding"),
    });
    await probe("invalid_json", { headers: bearer(key), body: "{not json" });
    await probe("invalid_batch", { headers: bearer(key), body: json({ sdk: { name: "x" }, items: "none" }) });
    await probe("too_many_items", {
      headers: bearer(key),
      body: json({
        sent_at: new Date().toISOString(),
        sdk: { name: "rustybar.contract.reference", version: "0.1.0" },
        items: Array.from({ length: 101 }, (_, n) => ({
          type: "event",
          id: randomUUID(),
          data: event({ message: { formatted: `Too many ${n}` } }),
        })),
      }),
    });
    return 0;
  },
  server_key_disabled: async () => {
    await probe("disabled_server_key", {
      headers: bearer(env.RUSTYBAR_DISABLED_SERVER_KEY),
      body: oneEvent("disabled_server_key"),
    });
    await probe("disabled_browser_key", {
      url: `${BATCH_URL}?key=${env.RUSTYBAR_DISABLED_BROWSER_KEY}&protocol=1.0`,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: oneEvent("disabled_browser_key"),
    });
    return 0;
  },
  server_cors: async () => {
    await probe("preflight", {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization, content-type",
      },
    });
    await probe("browser_post", {
      url: `${BATCH_URL}?key=${env.RUSTYBAR_BROWSER_KEY}&protocol=1.0`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: oneEvent("browser_post"),
    });
    return 0;
  },
  server_item_results: async () => {
    const headers = bearer(env.RUSTYBAR_SERVER_KEY);
    const sdk = { name: "rustybar.contract.reference", version: "0.1.0" };
    await probe("mixed", {
      headers,
      body: json({
        sent_at: new Date().toISOString(),
        sdk,
        items: [
          { type: "event", id: randomUUID(), data: event({ message: { formatted: "Item results" } }) },
          { type: "event", id: "not-a-uuid", data: event({ message: { formatted: "Bad id" } }) },
          { type: "contract_unknown_type", id: randomUUID(), data: {} },
          { type: "event", id: randomUUID(), data: "not an object" },
        ],
      }),
    });
    await probe("none_accepted", {
      headers,
      body: json({
        sent_at: new Date().toISOString(),
        sdk,
        items: [{ type: "event", id: randomUUID(), data: "not an object" }],
      }),
    });
    return 0;
  },
  server_idempotency: async () => {
    const body = oneEvent("idempotency");
    const headers = bearer(env.RUSTYBAR_SERVER_KEY);
    await probe("first", { headers, body });
    await probe("second", { headers, body });
    return 0;
  },
});

const status = await scenarios[scenario]();
console.log(JSON.stringify({ ok: true, status }));
