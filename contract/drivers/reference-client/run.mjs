// A client with no SDK. It builds each batch by hand, as an SDK author does
// after a first read of protocol/PROTOCOL.md.
import { randomBytes, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";

const env = process.env;
const scenario = process.argv[2];

function event(fields) {
  return {
    timestamp: new Date().toISOString(),
    level: "error",
    platform: "other",
    release: env.MOTHTRAP_RELEASE,
    environment: env.MOTHTRAP_ENVIRONMENT,
    ...fields,
  };
}

async function post(events, { gzip = false } = {}) {
  const body = JSON.stringify({
    sent_at: new Date().toISOString(),
    sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
    items: events.map((data) => ({ type: "event", id: randomUUID(), data })),
  });
  const response = await fetch(`${env.MOTHTRAP_URL}/api/ingest/v1/batch`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.MOTHTRAP_SERVER_KEY}`,
      "content-type": "application/json",
      "mothtrap-protocol": "1.1",
      "user-agent": "mothtrap.contract.reference/0.1.0",
      ...(gzip ? { "content-encoding": "gzip" } : {}),
    },
    body: gzip ? gzipSync(body) : body,
  });
  return response;
}

async function send(events, options) {
  return (await post(events, options)).status;
}

/**
 * The item types that the answer blocks (PROTOCOL.md, section 7). The client
 * reads Mothtrap-Rate-Limits first, and Rustybar-Rate-Limits of a server
 * older than v0.5.0 as a fallback. An empty type list blocks all types.
 */
function blockedTypes(response) {
  const value =
    response.headers.get("mothtrap-rate-limits") ?? response.headers.get("rustybar-rate-limits") ?? "";
  return value
    .split(",")
    .map((entry) => entry.trim().split(":"))
    .filter((parts) => parts.length >= 3)
    .flatMap(([, types]) => (types === "" ? ["*"] : types.split(";")));
}

/** Sends two events, one batch each. It does not send the second when the first answer blocks events. */
async function sendUntilBlocked() {
  const first = await post([event({ message: { formatted: "First" } })]);
  const blocked = blockedTypes(first);
  if (blocked.includes("event") || blocked.includes("*")) return first.status;
  return send([event({ message: { formatted: "Second" } })]);
}

/**
 * A browser client with the key that has allowed origins, on a page with an
 * origin that is not in the list. It sends three events, one batch each. On
 * 403 origin_not_allowed, it turns itself off and logs one error
 * (PROTOCOL.md, section 6). It prints the count of the logged errors.
 */
async function browserOriginNotAllowed() {
  let off = false;
  let sdkErrors = 0;
  const url = `${env.MOTHTRAP_URL}/api/ingest/v1/batch?key=${env.MOTHTRAP_ORIGIN_BROWSER_KEY}&protocol=1.1`;
  for (const n of [1, 2, 3]) {
    if (off) continue;
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://other.example" },
      body: JSON.stringify({
        sent_at: new Date().toISOString(),
        sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
        items: [
          { type: "event", id: randomUUID(), data: event({ platform: "javascript", message: { formatted: `Origin ${n}` } }) },
        ],
      }),
    });
    const body = await response.json().catch(() => null);
    if (response.status === 403 && body?.error?.code === "origin_not_allowed") {
      off = true;
      sdkErrors += 1;
    }
  }
  return { sdk_errors: sdkErrors };
}

const scenarios = {
  browser_origin_not_allowed: browserOriginNotAllowed,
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
  unsupported_type: sendUntilBlocked,
  unsupported_type_legacy_header: sendUntilBlocked,
  protocol_header: () => send([event({ message: { formatted: "Protocol header" } })]),
  fingerprint_override: () =>
    send([
      event({ message: { formatted: "First" }, fingerprint: ["contract-group"] }),
      event({ message: { formatted: "Second" }, fingerprint: ["contract-group"] }),
    ]),
};

// The server scenarios. Each probe is one hand-made request with the header
// x-contract-probe, so that a check can find the record of each probe.
const BATCH_URL = `${env.MOTHTRAP_URL}/api/ingest/v1/batch`;

function probe(
  name,
  { url = BATCH_URL, method = "POST", headers = {}, body, protocolHeader = true, protocolVersion = "1.1" } = {},
) {
  return fetch(url, {
    method,
    headers: { "x-contract-probe": name, ...(protocolHeader ? { "mothtrap-protocol": protocolVersion } : {}), ...headers },
    body,
  }).then((response) => response.status);
}

const json = (value) => JSON.stringify(value);
const bearer = (key) => ({ authorization: `Bearer ${key}`, "content-type": "application/json" });
const oneEvent = (name, id = randomUUID()) =>
  json({
    sent_at: new Date().toISOString(),
    sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
    items: [{ type: "event", id, data: event({ message: { formatted: `Probe ${name}` } }) }],
  });
const unknownKey = () => `mts_${randomUUID().replaceAll("-", "")}`;
// One release for each run of a deploy scenario.
const deployRelease = `contract-deploy@${randomUUID().slice(0, 8)}`;
const deployItem = (fields = {}) => ({
  type: "deploy",
  id: randomUUID(),
  data: { release: deployRelease, environment: env.MOTHTRAP_ENVIRONMENT, ...fields },
});
const deployBatch = (items) =>
  json({ sent_at: new Date().toISOString(), sdk: { name: "mothtrap.contract.reference", version: "0.1.0" }, items });

Object.assign(scenarios, {
  server_errors: async () => {
    const key = env.MOTHTRAP_SERVER_KEY;
    await probe("missing_key", { headers: { "content-type": "application/json" }, body: oneEvent("missing_key") });
    await probe("malformed_key", { headers: bearer("mts_not-a-key"), body: oneEvent("malformed_key") });
    await probe("invalid_key", { headers: bearer(unknownKey()), body: oneEvent("invalid_key") });
    await probe("key_in_query", {
      url: `${BATCH_URL}?key=${key}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: oneEvent("key_in_query"),
    });
    await probe("server_key_in_browser", {
      headers: { ...bearer(key), origin: "https://app.example" },
      body: oneEvent("server_key_in_browser"),
    });
    await probe("unknown_version", {
      url: `${env.MOTHTRAP_URL}/api/ingest/v2/batch`,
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
        sdk: { name: "mothtrap.contract.reference", version: "0.1.0" },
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
      headers: bearer(env.MOTHTRAP_DISABLED_SERVER_KEY),
      body: oneEvent("disabled_server_key"),
    });
    await probe("disabled_browser_key", {
      url: `${BATCH_URL}?key=${env.MOTHTRAP_DISABLED_BROWSER_KEY}&protocol=1.1`,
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
      url: `${BATCH_URL}?key=${env.MOTHTRAP_BROWSER_KEY}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: oneEvent("browser_post"),
    });
    return 0;
  },
  server_item_results: async () => {
    const headers = bearer(env.MOTHTRAP_SERVER_KEY);
    const sdk = { name: "mothtrap.contract.reference", version: "0.1.0" };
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
  server_legacy_key: async () => {
    await probe("legacy_server_key", {
      headers: bearer(env.MOTHTRAP_LEGACY_SERVER_KEY),
      body: oneEvent("legacy_server_key"),
    });
    await probe("legacy_browser_key", {
      url: `${BATCH_URL}?key=${env.MOTHTRAP_LEGACY_BROWSER_KEY}&protocol=1.1`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: oneEvent("legacy_browser_key"),
    });
    await probe("unknown_prefix", {
      headers: bearer(`xxs_${randomUUID().replaceAll("-", "")}`),
      body: oneEvent("unknown_prefix"),
    });
    return 0;
  },
  server_legacy_header: async () => {
    // A client of protocol 1.0: the old header name and the old SDK name.
    await probe("old_header_batch", {
      protocolHeader: false,
      headers: { ...bearer(env.MOTHTRAP_SERVER_KEY), "rustybar-protocol": "1.0" },
      body: json({
        sent_at: new Date().toISOString(),
        sdk: { name: "rustybar.contract.reference", version: "0.1.0" },
        items: [
          { type: "event", id: randomUUID(), data: event({ message: { formatted: "Probe old_header_batch" } }) },
          { type: "contract_unknown_type", id: randomUUID(), data: {} },
        ],
      }),
    });
    await probe("old_header_preflight", {
      method: "OPTIONS",
      protocolHeader: false,
      headers: {
        origin: "https://app.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization, content-type, rustybar-protocol",
      },
    });
    return 0;
  },
  server_allowed_origins: async () => {
    const url = `${BATCH_URL}?key=${env.MOTHTRAP_ORIGIN_BROWSER_KEY}&protocol=1.1`;
    const text = { "content-type": "text/plain;charset=UTF-8" };
    for (const [name, origin] of [
      ["allowed_origin", "https://allowed.example"],
      ["allowed_subdomain", "https://shop.allowed.example"],
      ["other_origin", "https://other.example"],
      ["deep_subdomain", "https://a.b.allowed.example"],
      ["http_scheme", "http://allowed.example"],
    ]) {
      await probe(name, { url, headers: { ...text, origin }, body: oneEvent(name) });
    }
    await probe("no_origin", { url, headers: text, body: oneEvent("no_origin") });
    for (const [name, origin] of [
      ["preflight_allowed", "https://allowed.example"],
      ["preflight_other_origin", "https://other.example"],
    ]) {
      await probe(name, {
        url,
        method: "OPTIONS",
        protocolHeader: false,
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-encoding",
        },
      });
    }
    return 0;
  },
  // The deploy scenarios of protocol 1.2. Each run uses a new release, so that
  // the deploys of older runs on a real server do not mix in.
  deploy_accepted: async () => {
    const started = new Date(Date.now() - 120_000).toISOString();
    await probe("deploy", {
      protocolVersion: "1.2",
      headers: bearer(env.MOTHTRAP_SERVER_KEY),
      body: deployBatch([
        deployItem({
          started_at: started,
          finished_at: new Date().toISOString(),
          name: "contract deploy",
          url: "https://ci.example.com/deploys/1",
        }),
      ]),
    });
    return 0;
  },
  deploy_with_commit: async () => {
    await probe("deploy_commit", {
      protocolVersion: "1.2",
      headers: bearer(env.MOTHTRAP_SERVER_KEY),
      body: deployBatch([
        deployItem({ commit: { sha: randomBytes(20).toString("hex"), repository: "mothtrap-contract/shop" } }),
      ]),
    });
    return 0;
  },
  deploy_browser_key_refused: async () => {
    const item = { type: "event", id: randomUUID(), data: event({ message: { formatted: "Probe browser_deploy" } }) };
    await probe("browser_deploy", {
      protocolVersion: "1.2",
      url: `${BATCH_URL}?key=${env.MOTHTRAP_BROWSER_KEY}&protocol=1.2`,
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://app.example" },
      body: deployBatch([item, deployItem()]),
      protocolHeader: false,
    });
    return 0;
  },
  deploy_duplicate_is_idempotent: async () => {
    const body = deployBatch([deployItem()]);
    const headers = bearer(env.MOTHTRAP_SERVER_KEY);
    await probe("deploy_first", { protocolVersion: "1.2", headers, body });
    await probe("deploy_second", { protocolVersion: "1.2", headers, body });
    return 0;
  },
  server_idempotency: async () => {
    const body = oneEvent("idempotency");
    const headers = bearer(env.MOTHTRAP_SERVER_KEY);
    await probe("first", { headers, body });
    await probe("second", { headers, body });
    return 0;
  },
});

// A scenario returns the last status, or an object with more output fields.
const result = await scenarios[scenario]();
console.log(JSON.stringify({ ok: true, ...(typeof result === "object" ? result : { status: result }) }));
